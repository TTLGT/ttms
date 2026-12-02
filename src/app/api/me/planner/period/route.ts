import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { AdminAuthError, FieldValue, adminDb, requireCompanyUser } from '@/lib/firebase-admin';
import { taskOwnerDoc } from '@/lib/personalTasksServer';
import { officeToday } from '@/types/celebration';
import {
  MAX_PERIOD_TEXT, cleanPeriodPlans, cleanPriorities, isPeriodKind, isPeriodStart, periodInRange, planFor, withPlan,
  type PeriodPlan,
} from '@/types/periodPlan';

/**
 * The caller's week and month plans — see src/types/periodPlan.ts.
 *
 * Same shape as every /api/me route: the uid off the ID token, no parameter
 * for whose plans. Stored on the list's parent document, so it is exactly as
 * private as the list, and read with the list by `GET /api/me/tasks` — this
 * route only writes.
 *
 * `PUT { kind, start, priorities, success, wentWell, inTheWay }` saves the
 * whole plan for one period, replacing what was there. Priority ids sent
 * back keep their ticks; a new one gets an id here.
 *
 * `PATCH { kind, start, id, done }` ticks one priority, from the Today tab.
 *
 * Both are a transaction on the one document, because the Today tab and the
 * flow can both be open, and a tick saved in one must not be undone by the
 * other's whole-plan save landing a second later.
 */

function newId(): string {
  return randomUUID().replace(/-/g, '').slice(0, 12);
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, MAX_PERIOD_TEXT) : '';
}

export async function PUT(req: NextRequest) {
  try {
    const { uid } = await requireCompanyUser(req);
    const body = await req.json().catch(() => ({}));
    const kind = body?.kind;
    const start = typeof body?.start === 'string' ? body.start : '';
    if (!isPeriodKind(kind) || !isPeriodStart(kind, start)) {
      return NextResponse.json({ error: 'Which week or month is this plan for?' }, { status: 400 });
    }
    if (!periodInRange(kind, start, officeToday())) {
      return NextResponse.json({ error: `That ${kind} is too far from today to plan. Pick another.` }, { status: 400 });
    }
    const priorities = cleanPriorities(body?.priorities, newId);
    if (!priorities.length) {
      return NextResponse.json({ error: 'Name at least one priority.' }, { status: 400 });
    }

    const ref = taskOwnerDoc(uid);
    const plans = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const stored = cleanPeriodPlans(snap.data()?.periodPlans);
      const before = planFor(stored, kind, start);
      // A priority ticked elsewhere since the flow opened stays ticked.
      const merged = priorities.map((p) => ({ ...p, done: p.done || !!before?.priorities.find((b) => b.id === p.id)?.done }));
      const plan: PeriodPlan = {
        kind,
        start,
        priorities: merged,
        success: str(body?.success),
        wentWell: str(body?.wentWell),
        inTheWay: str(body?.inTheWay),
        plannedAt: new Date().toISOString(),
      };
      const next = withPlan(stored, plan);
      tx.set(ref, { periodPlans: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return next;
    });
    return NextResponse.json({ plans });
  } catch (e) {
    if (e instanceof AdminAuthError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { uid } = await requireCompanyUser(req);
    const body = await req.json().catch(() => ({}));
    const kind = body?.kind;
    const start = typeof body?.start === 'string' ? body.start : '';
    const id = typeof body?.id === 'string' ? body.id : '';
    if (!isPeriodKind(kind) || !isPeriodStart(kind, start) || !id || typeof body?.done !== 'boolean') {
      return NextResponse.json({ error: 'Which priority?' }, { status: 400 });
    }
    const ref = taskOwnerDoc(uid);
    const plans = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const stored = cleanPeriodPlans(snap.data()?.periodPlans);
      const plan = planFor(stored, kind, start);
      if (!plan || !plan.priorities.some((p) => p.id === id)) throw new Gone();
      const next = withPlan(stored, {
        ...plan,
        priorities: plan.priorities.map((p) => (p.id === id ? { ...p, done: body.done } : p)),
      });
      tx.set(ref, { periodPlans: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return next;
    });
    return NextResponse.json({ plans });
  } catch (e) {
    if (e instanceof Gone) return NextResponse.json({ error: 'That priority is no longer in the plan. Reload the page.' }, { status: 404 });
    if (e instanceof AdminAuthError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}

class Gone extends Error {}
