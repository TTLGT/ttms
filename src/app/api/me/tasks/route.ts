import { NextRequest, NextResponse } from 'next/server';
import { AdminAuthError, FieldValue, adminDb, requireCompanyUser } from '@/lib/firebase-admin';
import { officeToday } from '@/types/celebration';
import {
  QUEUE_BATCH_ITEMS,
  resolveWorkLink,
  sweepToHistory,
  syncReminderQueue,
  taskItems,
  taskOwnerDoc,
  toReminderSettings,
  toTask,
} from '@/lib/personalTasksServer';
import { gameClock, gameFrom, liveStreakFor, runDailyCheck, writeGame } from '@/lib/taskGameServer';
import { isSuggestionId } from '@/types/brokerSuggestions';
import { readTodayPicks } from '@/types/planner';
import { cleanPeriodPlans } from '@/types/periodPlan';
import { organizerFrom, syncInvitesQuietly } from '@/lib/taskInvitesServer';
import { GameTurn, type GameEvent, type GameState } from '@/types/taskGame';
import { sellsLoads } from '@/types/salesDay';
import { MAX_TASKS_PER_PERSON, cleanBoardColumns, cleanColorLabels, cleanTaskInput, defaultColorFor, repeatEnd, repeatFields, type WorkLink } from '@/types/task';

/**
 * The caller's own task list and calendar — see src/types/task.ts.
 *
 * Same shape as /api/me/words: the list is the uid off the verified ID token,
 * and there is no parameter for whose list it is. Nobody else's list is
 * reachable from here, admins included.
 */
export async function GET(req: NextRequest) {
  try {
    const { uid, email, entry } = await requireCompanyUser(req);
    // The whole list, in one read per item. It is capped at
    // MAX_TASKS_PER_PERSON, and every view needs all of it: the board, the
    // notes and the table sort it differently, and the calendar pages months.
    // The settings, the board's columns and the colour names ride along so the page needs no
    // second request.
    const [snap, owner] = await Promise.all([taskItems(uid).get(), taskOwnerDoc(uid).get()]);
    let tasks = snap.docs.map(toTask);
    // Once a day, what is long over moves to history, so this read stays the
    // size of the present rather than of everything ever done.
    const today = officeToday();
    if (owner.data()?.historySweptOn !== today) {
      const moved = await sweepToHistory(uid, snap.docs, tasks, today);
      if (moved.size) tasks = tasks.filter((t) => !moved.has(t.id));
    }
    // Game mode's first look of the day — overdue and streak penalties, new
    // missions — happens here, because this is the read every visit makes.
    // Any other read that day skips it without a transaction.
    const [{ game, events }, streak] = await Promise.all([
      runDailyCheck(uid, email, sellsLoads(entry), gameFrom(owner), tasks),
      liveStreakFor(owner, email),
    ]);
    return NextResponse.json({
      tasks,
      settings: toReminderSettings(owner.data()?.reminderSettings),
      columns: cleanBoardColumns(owner.data()?.boardColumns),
      colorLabels: cleanColorLabels(owner.data()?.colorLabels),
      // The Planner's Today's 3 — see /api/me/tasks/today. Only today's; an
      // older pick reads as none so nobody has to clear yesterday's.
      todayPicks: readTodayPicks(owner.data()?.todayPicks),
      // Week and month priorities (src/types/periodPlan.ts): on the same
      // document, so the Today tab and the pop-up get them for no extra read.
      periodPlans: cleanPeriodPlans(owner.data()?.periodPlans),
      game,
      events,
      streak,
    });
  } catch (e) {
    if (e instanceof AdminAuthError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    throw e;
  }
}

export async function POST(req: NextRequest) {
  try {
    const { uid, email, entry } = await requireCompanyUser(req);
    const input = cleanTaskInput(await req.json().catch(() => ({})));

    if (!input.title) {
      return NextResponse.json({ error: 'Give it a title.' }, { status: 400 });
    }
    const kind = input.kind ?? 'task';
    if (kind === 'event' && !input.date) {
      return NextResponse.json({ error: 'An event needs a date.' }, { status: 400 });
    }
    const repeat = input.repeat ?? 'none';
    if (repeat !== 'none' && !input.date) {
      return NextResponse.json({ error: 'A repeating task needs a planned date to repeat from.' }, { status: 400 });
    }
    const repeating = {
      ...repeatFields(repeat, input.date ?? null, input),
      // Nothing repeats for ever; a month when none was given. See REPEAT_ADVICE.
      repeatUntil: repeatEnd(repeat, input.date ?? null, input.repeatUntil, null),
    };
    const suggestionId = kind === 'task' && isSuggestionId(input.suggestionId) ? input.suggestionId! : null;
    // A work block names one of the caller's own tasks, checked here; a link
    // to anything else is refused rather than quietly dropped, because the
    // person picked a task and would otherwise get a block for nothing.
    let workFor: WorkLink | null = null;
    if (kind === 'event' && input.workFor) {
      workFor = await resolveWorkLink(uid, input.workFor);
      if (!workFor) {
        return NextResponse.json({ error: 'The task this block is for no longer exists. Pick another.' }, { status: 400 });
      }
    }

    const items = taskItems(uid);
    // An aggregation, so this costs one read however long the list is.
    const count = await items.count().get();
    if (count.data().count >= MAX_TASKS_PER_PERSON) {
      return NextResponse.json({
        error: `Your list is full (${MAX_TASKS_PER_PERSON} items). Clear out some finished ones first.`,
      }, { status: 409 });
    }

    const status = kind === 'event' ? 'todo' : (input.status ?? 'todo');
    const ref = items.doc();
    const batch = adminDb.batch();
    batch.set(ref, {
      kind,
      title:     input.title,
      notes:     input.notes ?? '',
      status,
      priority:  input.priority ?? 'normal',
      difficulty: input.difficulty ?? 'medium',
      color:     input.color ?? defaultColorFor(kind),
      date:      input.date ?? null,
      time:      input.time ?? null,
      // Events and tasks both take a block of time: the start and end are
      // when it is on the calendar. A task's deadline is dueDate/dueTime.
      endTime:   kind === 'event'
        ? (input.endTime ?? null)
        : (input.time && input.endTime && input.endTime > input.time ? input.endTime : null),
      // A deadline is a task's; an event simply happens on its day.
      dueDate:   kind === 'task' ? (input.dueDate ?? null) : null,
      dueTime:   kind === 'task' && input.dueDate ? (input.dueTime ?? null) : null,
      eventType: kind === 'event' ? (input.eventType ?? 'other') : 'other',
      location:  input.location ?? '',
      reminders: input.reminders ?? [],
      repeat,
      ...repeating,
      nextId:    null,
      xpEarned:  0,
      everDone:  false,
      suggestionId,
      // A step born ticked is just written down, not done today: it earns
      // nothing and never will (`everDone`), the same as a task added as Done.
      steps:     kind === 'event' ? [] : (input.steps ?? []).map((st) => ({ ...st, xp: 0, everDone: st.done })),
      rank:      kind === 'event' ? null : input.rank ?? null,
      contacts:  input.contacts ?? [],
      // Only an event invites; the people are the "With" box above.
      invite:    kind === 'event' && input.invite === true,
      invitees:  [],
      orders:    input.orders ?? [],
      workFor,
      // The browser works out where a new card goes (the bottom of its column)
      // because it is the one holding the column. Absent, the clock stands in:
      // it is always larger than anything orderBetween() hands out, so a task
      // added from elsewhere lands last.
      order:     input.order ?? Date.now(),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      doneAt:    status === 'done' ? FieldValue.serverTimestamp() : null,
    });
    // Same batch, so an item never exists without the reminders it was saved with.
    syncReminderQueue(batch, uid, {
      kind, status, date: input.date ?? null, time: input.time ?? null, reminders: input.reminders ?? [],
      repeat, ...repeating,
    }, ref.id);
    await batch.commit();

    // "Add N tasks" missions. A transaction of its own after the task exists
    // rather than one around both: the count above is an aggregation, which a
    // transaction cannot hold, and a mission a click short is the worst case.
    // An event is not a task to plan, and a task added already finished earns
    // nothing here — finishing it is where the XP is.
    let game: GameState | null = null;
    let events: GameEvent[] = [];
    if (kind === 'task' && status !== 'done') {
      const { today, now } = gameClock();
      const owner = taskOwnerDoc(uid);
      ({ game, events } = await adminDb.runTransaction(async (tx) => {
        const stored = gameFrom(await tx.get(owner));
        if (!stored.enabled) return { game: null, events: [] as GameEvent[] };
        const turn = new GameTurn(stored, today, now, undefined, sellsLoads(entry));
        turn.onTaskAdded();
        const out = turn.finish();
        writeGame(tx, uid, out.state);
        return { game: out.state, events: out.events };
      }));
    }

    // On the invitees' calendars as soon as it is on the organiser's.
    if (kind === 'event' && input.invite) await syncInvitesQuietly(organizerFrom(uid, email, entry), ref.id);

    return NextResponse.json({ task: toTask(await ref.get()), game, events }, { status: 201 });
  } catch (e) {
    if (e instanceof AdminAuthError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    throw e;
  }
}

/**
 * "Clear done": takes every finished task off My tasks in one go — and
 * keeps it. It is marked `archived`, which the board, the notes and the table
 * leave out, while the calendar still shows it on its day as Done, Not done
 * or Rescheduled: looking back at what happened on a day is the point of a
 * calendar, and a clear that deleted would take that away. Deleting a task is
 * still there, one at a time, from the task itself. Events are not touched.
 *
 * Kept as DELETE so an older page in an open tab still clears its board.
 */
export async function DELETE(req: NextRequest) {
  try {
    const { uid } = await requireCompanyUser(req);
    if (req.nextUrl.searchParams.get('status') !== 'done') {
      return NextResponse.json({ error: 'Only finished tasks can be cleared in bulk.' }, { status: 400 });
    }

    const snap = await taskItems(uid).where('status', '==', 'done').get();
    const done = snap.docs.filter((d) => d.data().kind !== 'event' && d.data().archived !== true);
    // The task and its queue slots each, against Firestore's 500 per batch. A
    // finished task has nothing queued, but the slots are cleared anyway in
    // case one was left by an older save.
    for (let i = 0; i < done.length; i += QUEUE_BATCH_ITEMS) {
      const batch = adminDb.batch();
      for (const d of done.slice(i, i + QUEUE_BATCH_ITEMS)) {
        batch.update(d.ref, { archived: true, updatedAt: FieldValue.serverTimestamp() });
        syncReminderQueue(batch, uid, null, d.id, undefined, toTask(d).reminders);
      }
      await batch.commit();
    }
    return NextResponse.json({ archived: done.map((d) => d.id) });
  } catch (e) {
    if (e instanceof AdminAuthError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    throw e;
  }
}
