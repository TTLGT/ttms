import { NextRequest, NextResponse } from 'next/server';
import { AdminAuthError } from '@/lib/firebase-admin';
import { can } from '@/lib/accessControl';
import { requireCaller, type Caller } from '@/lib/partyAccess';
import { getVisibleOrder } from '@/lib/orderAccess';
import { bringIntoOrderRoom } from '@/lib/saRequestsServer';
import { datPostRef, draftFor, previousPostsOf, saveDatStep, toDatPost } from '@/lib/datPostsServer';
import { orderDisplayNumber } from '@/types/order';
import { officeDay } from '@/types/fmcsa';
import {
  RATE_STEPS, blockingGaps, changedFields, cleanDetails, cleanNote, equipmentShort, isCovered, isDatEquipment, isUp,
  sameDetails, type DatPost, type DatPostDetails,
} from '@/types/datPost';

type RouteContext = { params: Promise<{ orderId: string }> };

/**
 * One load's DAT post — see src/types/datPost.ts.
 *
 * Anybody who can open the load and holds `orders.view` asks, updates and
 * asks for it to come down. Admin and dispatch (`orders.sendAgreement`, the
 * people who send the SA and the BOL) answer: posted, taken down, or sent
 * back with a question. Both checks are here, not only on the buttons.
 */

function fail(e: unknown) {
  if (e instanceof AdminAuthError) return NextResponse.json({ error: e.message }, { status: e.status });
  throw e;
}

const isDispatch = (c: Caller) => can(c.profile, 'orders.sendAgreement');
const mayAsk = (c: Caller) => isDispatch(c) || can(c.profile, 'orders.view');

const money = (n: number | null) => (n ? `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}` : 'no rate');
const types = (d: DatPostDetails) => d.equipment.map(equipmentShort).join(' and ');
const lane = (d: DatPostDetails) => `${d.originCity}, ${d.originState} → ${d.destCity}, ${d.destState}`;
const quoted = (note: string) => (note ? ` "${note}"` : '');

export async function GET(req: NextRequest, { params }: RouteContext) {
  const { orderId } = await params;
  try {
    const caller = await requireCaller(req);
    const order = await getVisibleOrder(caller, orderId);
    const snap = await datPostRef(orderId).get();
    const post = snap.exists ? toDatPost(snap.id, snap.data()!) : null;
    const o = order as { origin?: { city?: string; state?: string }; destination?: { city?: string; state?: string } };
    const key = (a?: { city?: string; state?: string }) => `${a?.city ?? ''}|${a?.state ?? ''}`.toLowerCase();
    const previous = mayAsk(caller)
      ? await previousPostsOf(caller, orderId, { o: key(o.origin), d: key(o.destination) })
      : [];
    return NextResponse.json({
      post,
      draft: mayAsk(caller) ? await draftFor(caller, order, previous) : null,
      previous,
      isDispatch: isDispatch(caller),
      mayAsk: mayAsk(caller),
      covered: isCovered(order),
      today: officeDay(),
    });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  const { orderId } = await params;
  try {
    const caller = await requireCaller(req);
    const order = await getVisibleOrder(caller, orderId);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const snap = await datPostRef(orderId).get();
    const post: DatPost | null = snap.exists ? toDatPost(snap.id, snap.data()!) : null;
    const now = Date.now();
    const orderNumber = orderDisplayNumber(order as never);
    const who = caller.displayName;
    const step = (next: Omit<DatPost, 'events' | 'orderId'>, event: string, chatLine: string, tellDispatch = false) =>
      saveDatStep({ caller, orderId, order, next, previousEvents: post?.events ?? [], event, chatLine, tellDispatch })
        .then((saved) => NextResponse.json({ post: saved, covered: isCovered(order) }));
    const base = (p: DatPost): Omit<DatPost, 'events' | 'orderId'> => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { events, orderId: _id, ...rest } = p;
      return { ...rest, orderNumber };
    };

    // ── The broker's side ────────────────────────────────────────────────
    if (body.action === 'ask' || body.action === 'raise') {
      if (!mayAsk(caller)) return NextResponse.json({ error: 'You cannot ask for DAT posts.' }, { status: 403 });
      if (order.status === 'cancelled' || order.status === 'completed') {
        return NextResponse.json({ error: 'This load has ended, so it cannot go on DAT.' }, { status: 409 });
      }
      let asked: DatPostDetails;
      if (body.action === 'raise') {
        // The quick +$250 / +$500 / +$1,000 on the card: an update with the
        // rate moved and nothing else, so it is the same path as the form.
        const by = Number(body.amount);
        if (!post || post.status === 'removed') return NextResponse.json({ error: 'There is no post to raise.' }, { status: 409 });
        if (!(RATE_STEPS as readonly number[]).includes(by)) return NextResponse.json({ error: 'Unknown amount.' }, { status: 400 });
        asked = { ...post.asked, rate: (post.asked.rate ?? 0) + by };
      } else {
        asked = cleanDetails(body.details);
      }
      const gaps = blockingGaps(asked);
      if (gaps.length) return NextResponse.json({ error: `Fill in: ${gaps.join(', ')}.`, missing: gaps }, { status: 400 });
      const note = cleanNote(body.note);
      // Dispatch recording a post they already put up — idea 8 on the plan:
      // straight to "On DAT", nothing for anybody to do.
      const already = body.alreadyPosted === true && isDispatch(caller);

      // A new post: nothing on file, or the last one is off DAT.
      if (!post || post.status === 'removed') {
        const next: Omit<DatPost, 'events' | 'orderId'> = {
          orderNumber, asked, note, infoNote: '',
          status: already ? 'posted' : 'to_post',
          live: already ? asked : null,
          postedTypes: already ? asked.equipment : [],
          requestedByUid: caller.uid, requestedByName: who, requestedAt: now, updatedAt: now,
          postedAt: already ? now : null, closedAt: null,
        };
        return step(next,
          already ? `${who} recorded it as already on DAT: ${types(asked)} · ${money(asked.rate)}`
            : `${who} asked for a post: ${types(asked)} · ${money(asked.rate)}`,
          already ? `${who} recorded this load as on DAT: ${types(asked)} · ${money(asked.rate)}.`
            : `${who} asked dispatch to post this load to DAT: ${lane(asked)} · ${types(asked)} · ${money(asked.rate)}.${quoted(note)}`,
          !already);
      }

      // Nothing on DAT yet: the request is simply rewritten.
      if (!post.live) {
        const next = { ...base(post), asked, note: note || post.note, infoNote: '',
          status: already ? 'posted' as const : 'to_post' as const,
          live: already ? asked : null, postedTypes: already ? asked.equipment : post.postedTypes.filter((t) => asked.equipment.includes(t)),
          postedAt: already ? now : null };
        return step(next, `${who} changed the request before it was posted`,
          `${who} changed the DAT request: ${types(asked)} · ${money(asked.rate)}.${quoted(note)}`, true);
      }

      // Up on DAT: what differs from the live post is the update.
      if (sameDetails(post.live, asked)) {
        const next = { ...base(post), asked, note: note || post.note, infoNote: '', status: 'posted' as const };
        return step(next, `${who} kept the post as it is`, `${who} kept the DAT post as it is.`);
      }
      const changes = changedFields(post.live, asked);
      const what = changes.map((c) => `${c.label} ${c.from} → ${c.to}`).join('; ');
      const next = { ...base(post), asked, note, infoNote: '',
        status: already ? 'posted' as const : 'to_update' as const,
        live: already ? asked : post.live,
        postedTypes: already ? asked.equipment : post.postedTypes,
        postedAt: already ? now : post.postedAt };
      return step(next,
        already ? `${who} updated it on DAT: ${what}` : `${who} asked for an update: ${what}`,
        already ? `${who} updated this load's DAT post: ${what}.`
          : `${who} asked dispatch to update this load's DAT post: ${what}.${quoted(note)}`,
        !already);
    }

    if (body.action === 'take_down' || body.action === 'still_needed') {
      if (!mayAsk(caller)) return NextResponse.json({ error: 'You cannot change DAT posts.' }, { status: 403 });
      if (!post || post.status === 'removed') return NextResponse.json({ error: 'This load is not on DAT.' }, { status: 409 });
      if (body.action === 'still_needed') {
        // "Still needed?" after a few days: yes. Restarts that clock and
        // nothing else; a raise or a new date goes through the form.
        return step({ ...base(post), postedAt: now }, `${who} confirmed the post is still needed`,
          `${who} confirmed this load still needs a truck on DAT.`);
      }
      const note = cleanNote(body.note);
      if (!isUp(post.status) && !post.live) {
        // Never went up: withdrawn, nothing for dispatch to take down.
        return step({ ...base(post), status: 'removed', closedAt: now, postedTypes: [] },
          `${who} withdrew the request`, `${who} withdrew the DAT request for this load.${quoted(note)}`);
      }
      return step({ ...base(post), status: 'to_remove', note }, `${who} asked for the post to come down`,
        `${who} asked dispatch to take this load off DAT.${quoted(note)}`, true);
    }

    // ── Dispatch's side ──────────────────────────────────────────────────
    if (!isDispatch(caller)) return NextResponse.json({ error: 'Admin and dispatch work DAT posts.' }, { status: 403 });
    if (!post) return NextResponse.json({ error: 'There is no DAT request on this load.' }, { status: 404 });

    if (body.action === 'posted') {
      if (post.status === 'removed' || post.status === 'to_remove') {
        return NextResponse.json({ error: 'This post was asked to come down.' }, { status: 409 });
      }
      const picked = Array.isArray(body.types) ? body.types.filter(isDatEquipment) : [];
      const confirmed = [...new Set([...post.postedTypes.filter((t) => post.asked.equipment.includes(t)), ...picked])]
        .filter((t) => post.asked.equipment.includes(t));
      const done = post.asked.equipment.every((t) => confirmed.includes(t));
      const wasUpdate = post.status === 'to_update' || (post.status === 'needs_info' && !!post.live);
      const next = { ...base(post), postedTypes: confirmed, infoNote: '',
        ...(done ? { status: 'posted' as const, live: post.asked, postedAt: now } : {}) };
      const these = picked.map(equipmentShort).join(' and ');
      if (!done) {
        const left = post.asked.equipment.filter((t) => !confirmed.includes(t)).map(equipmentShort).join(' and ');
        return step(next, `${who} posted ${these} on DAT`, `${who} posted this load on DAT as ${these}. ${left} still to go.`);
      }
      return step(next,
        wasUpdate ? `${who} updated it on DAT` : `${who} posted it on DAT as ${types(post.asked)}`,
        wasUpdate ? `${who} updated this load's DAT post. It now reads ${types(post.asked)} · ${money(post.asked.rate)}.`
          : `${who} posted this load on DAT as ${types(post.asked)} · ${money(post.asked.rate)}.`);
    }

    if (body.action === 'removed') {
      if (post.status === 'removed') return NextResponse.json({ post, covered: isCovered(order) });
      return step({ ...base(post), status: 'removed', postedTypes: [], closedAt: now }, `${who} took it off DAT`,
        `${who} took this load off DAT.`);
    }

    if (body.action === 'need_info') {
      const note = cleanNote(body.note);
      if (!note) return NextResponse.json({ error: 'Say what you need to know.' }, { status: 400 });
      if (post.status === 'removed') return NextResponse.json({ error: 'This post is closed.' }, { status: 409 });
      // Whoever asked may have left the room since; put them back before
      // the question is posted, or it lands where they cannot see it.
      if (post.requestedByUid) {
        await bringIntoOrderRoom(orderId, order, [post.requestedByUid], caller.uid).catch(() => {});
      }
      return step({ ...base(post), status: 'needs_info', infoNote: note }, `${who} asked for more information: ${note}`,
        `${who} needs more information before posting to DAT${post.requestedByName ? ` (${post.requestedByName})` : ''}: "${note}"`);
    }

    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  } catch (e) {
    return fail(e);
  }
}
