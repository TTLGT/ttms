import { NextRequest, NextResponse } from 'next/server';
import { AdminAuthError, FieldValue, adminDb, requireCompanyUser } from '@/lib/firebase-admin';
import {
  QUEUE_BATCH_ITEMS, blocksQuery, nextCopyData, resolveWorkLink, syncReminderQueue, taskItems, taskOwnerDoc, toTask,
} from '@/lib/personalTasksServer';
import { gameClock, gameFrom, offDaysFor } from '@/lib/taskGameServer';
import { isSuggestionId } from '@/types/brokerSuggestions';
import { GameTurn, addDays, daysBetween, type GameEvent, type GameState } from '@/types/taskGame';
import { sellsLoads } from '@/types/salesDay';
import { readTodayPicks } from '@/types/planner';
import {
  blockStillAhead, cleanTaskInput, nextOccurrence, onPattern, outcomeOf, repeatEnd, repeatFields,
  type PatternSlot, type PersonalTask, type TaskOutcome, type TaskStep,
} from '@/types/task';
import { shiftedEnd } from '@/types/planning';
import { cleanTaskStreak, recordTaskProgress, type TaskStreak } from '@/types/taskStreak';
import { publishDayPlan } from '@/lib/dayPlansServer';
import { normalizeEmail } from '@/lib/accessControl';
import { fullName } from '@/types/allowedUser';
import { nextWorkingDay } from '@/types/dayPlan';
import {
  hasInvites, organizerFrom, recordAnswer, syncInvitesQuietly, tellOrganizer,
} from '@/lib/taskInvitesServer';

class Refused extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/**
 * One item on the caller's own list. The path is always under their own uid,
 * so a task id belonging to somebody else simply is not found.
 *
 * A transaction rather than a batch, because finishing a task can do three
 * things that must land together or not at all: the task itself, the next
 * copy of a repeating one, and the person's XP.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ taskId: string }> },
) {
  try {
    const { uid, email, entry } = await requireCompanyUser(req);
    const { taskId } = await params;
    const ref = taskItems(uid).doc(taskId);
    const owner = taskOwnerDoc(uid);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const input = cleanTaskInput(body);
    // A repeating task moved on the calendar says how far the move reaches —
    // see SeriesScope. Absent (the board, the table, anything that did not
    // ask) leaves where the pattern stands as it was.
    const moveScope = body.moveScope === 'this' || body.moveScope === 'following' ? body.moveScope : null;
    if ('title' in input && !input.title) {
      return NextResponse.json({ error: 'Give it a title.' }, { status: 400 });
    }
    // An id not in the catalog would earn the bonus for nothing it names.
    if (input.suggestionId && !isSuggestionId(input.suggestionId)) delete input.suggestionId;
    const { today, now } = gameClock();

    let result: {
      nextId: string | null; game: GameState | null; events: GameEvent[]; streak: TaskStreak | null; blockIds: string[];
      share: { date: string; via: 'morning' | 'evening' } | null;
      /** An invitee accepted: the organiser is told after the save. */
      answered?: PersonalTask | null;
    };
    const me = organizerFrom(uid, email, entry);
    // Whether this save is to an event that invites (or did): read off what
    // was sent and what the transaction found, so no extra read is spent.
    let inviting = false;
    try {
      result = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) throw new Refused('That item no longer exists.', 404);
        const ownerSnap = await tx.get(owner);
        const current = toTask(snap);

        // Somebody else's event, on this list because they were invited. Only
        // the answer, the colour and the reminders are theirs to change; the
        // rest follows the organiser (src/lib/taskInvitesServer.ts).
        if (current.invitedBy) {
          const allowed = new Set(['color', 'order', 'rank', 'reminders', 'inviteResponse']);
          if (Object.keys(input).some((k) => !allowed.has(k))) {
            throw new Refused(`Only ${current.invitedBy.name} can change this event. You can accept or decline it, and change its colour and reminders.`, 409);
          }
          // Declining takes it off the list, so it goes through DELETE.
          if (input.inviteResponse === 'declined') throw new Refused('To decline, use Decline.', 400);
          const apply = input.inviteResponse ? await recordAnswer(tx, current, me, input.inviteResponse) : null;
          const copyUpdate: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
          if (input.color) copyUpdate.color = input.color;
          if (typeof input.order === 'number') copyUpdate.order = input.order;
          if (input.reminders) copyUpdate.reminders = input.reminders;
          if (input.inviteResponse) copyUpdate.inviteResponse = input.inviteResponse;
          apply?.();
          tx.update(ref, copyUpdate);
          if (input.reminders) syncReminderQueue(tx, uid, { ...current, reminders: input.reminders }, taskId, undefined, current.reminders);
          return {
            nextId: null, game: null, events: [], streak: null, blockIds: [], share: null,
            answered: apply ? current : null,
          };
        }
        inviting = hasInvites({ invite: input.invite ?? current.invite, invitees: current.invitees });

        const kind = input.kind ?? current.kind;
        const date = 'date' in input ? input.date ?? null : current.date;
        if (kind === 'event' && !date) throw new Refused('An event needs a date.', 400);
        const repeat = input.repeat ?? current.repeat;
        if (repeat !== 'none' && !date) throw new Refused('A repeating task needs a planned date to repeat from.', 400);

        const update: Record<string, unknown> = { ...input, updatedAt: FieldValue.serverTimestamp() };
        // An answer is an invitee's; on one's own item it means nothing.
        delete update.inviteResponse;
        // Only an event invites; one turned into a task stops (and the sync
        // after the save takes it off everybody's calendar).
        if (kind === 'task' && (current.invite || 'invite' in input)) update.invite = false;
        // A work block's link, checked like a new one (see the create route).
        // Only an event is a block: one turned into a task loses it.
        if (kind === 'event' && input.workFor) {
          const link = await resolveWorkLink(uid, input.workFor, tx);
          if (!link) throw new Refused('The task this block is for no longer exists. Pick another.', 400);
          update.workFor = link;
        } else if (kind === 'task' && (current.workFor || 'workFor' in input)) {
          update.workFor = null;
        }
        // An event has nothing to finish and no end time is meaningful on a task;
        // turning one into the other tidies both rather than leaving stale fields.
        // An event repeats as a series rather than by copies — see TASK_REPEATS.
        if (kind === 'event') { update.status = 'todo'; update.dueDate = null; update.dueTime = null; }
        // A deadline time means nothing without its day.
        if (kind === 'task' && !('dueDate' in input ? input.dueDate : current.dueDate)) update.dueTime = null;
        // A task is a block of time like an event: start and end are when it
        // is on the calendar, and the deadline is dueDate/dueTime. An end after
        // the start that was sent is taken (the editor, the resize handle); a
        // null sent clears it; otherwise the end follows the start, keeping the
        // length — a drag on the calendar sends only the start. A planning
        // slot never loses its end to a null: its length is what the planning
        // card picked, and "Your day" counts on it.
        if (kind === 'task') {
          update.eventType = 'other';
          const time = 'time' in input ? input.time ?? null : current.time;
          update.endTime = time && input.endTime && input.endTime > time
            ? input.endTime
            : 'endTime' in input && !input.endTime && !current.planning
              ? null
              : shiftedEnd(current.time, current.endTime, time);
        }
        // Where a repeating task's pattern stands (PersonalTask.patternSlot).
        // "Just this one" remembers where the copy was before its first such
        // move — a second keeps the first, which is still where the pattern
        // has it; "this and following" lets the pattern go with the copy.
        // Moved back to exactly that place, it is on its pattern again.
        const newTime = 'time' in input ? input.time ?? null : current.time;
        const newEnd = kind === 'task' ? (update.endTime as string | null) : ('endTime' in input ? input.endTime ?? null : current.endTime);
        const moved = date !== current.date || newTime !== current.time || newEnd !== current.endTime;
        let slot: PatternSlot | null = current.patternSlot;
        if (kind !== 'task' || repeat === 'none') slot = null;
        else if (moved && moveScope === 'this' && !slot && current.date) {
          slot = { date: current.date, time: current.time, endTime: current.endTime };
        } else if (moved && moveScope === 'following') slot = null;
        if (slot && slot.date === date && slot.time === newTime && slot.endTime === newEnd) slot = null;
        if (JSON.stringify(slot) !== JSON.stringify(current.patternSlot)) update.patternSlot = slot;

        // Worked out again whenever anything it depends on was sent; otherwise
        // kept. A monthly task's day comes from where its pattern has it, so
        // moving one copy off the 15th does not make it a 17th-of-the-month task.
        const touched = ['date', 'repeat', 'repeatWeekday', 'repeatNths'].some((k) => k in input);
        const repeating = touched
          ? repeatFields(repeat, slot?.date ?? date, {
            repeatWeekday: 'repeatWeekday' in input ? input.repeatWeekday : current.repeatWeekday,
            repeatNths: 'repeatNths' in input ? input.repeatNths : current.repeatNths,
          })
          : { repeatDay: current.repeatDay, repeatWeekday: current.repeatWeekday, repeatNths: current.repeatNths };
        const { repeatDay } = repeating;
        Object.assign(update, repeating);
        // Every repeat has an end. One saved before ends existed gets a month
        // from here, on whatever save comes first. See REPEAT_ADVICE.
        const repeatUntil = repeatEnd(
          repeat, date, 'repeatUntil' in input ? input.repeatUntil : undefined, current.repeatUntil,
        );
        update.repeatUntil = repeatUntil;

        const status = (update.status as string | undefined) ?? current.status;
        const finishing = kind === 'task' && status === 'done' && current.status !== 'done';
        const reopening = current.status === 'done' && status !== 'done';
        if (finishing) update.doneAt = FieldValue.serverTimestamp();
        if (reopening) update.doneAt = null;

        // How it ended (TASK_OUTCOMES). Closing without saying is Done; a
        // closed task keeps its outcome until it is told another one; reopening
        // clears it, and brings back a task "Clear done" took off the board.
        const wasOutcome = outcomeOf(current);
        const outcome: TaskOutcome | null = kind === 'task' && status === 'done'
          ? input.outcome ?? wasOutcome ?? 'done'
          : null;
        update.outcome = outcome;
        if (outcome !== 'rescheduled') update.rescheduledTo = null;
        if (reopening) update.archived = false;
        // Only Done earns; only Not done costs. Each is given back when it stops being true.
        const gainsDone = outcome === 'done' && wasOutcome !== 'done';
        const losesDone = wasOutcome === 'done' && outcome !== 'done';
        const gainsNotDone = outcome === 'notdone' && wasOutcome !== 'notdone';
        const losesNotDone = wasOutcome === 'notdone' && outcome !== 'notdone';

        // Steps: what was sent, with the server's own fields carried over from
        // the stored step of the same id. An event has nothing to finish.
        const newlyDone: TaskStep[] = [];
        const unticked: TaskStep[] = [];
        let steps = current.steps;
        if (kind === 'event') {
          if (current.steps.length) update.steps = [];
          steps = [];
        } else if (input.steps) {
          const storedSteps = new Map(current.steps.map((st) => [st.id, st]));
          steps = input.steps.map((st) => {
            const was = storedSteps.get(st.id);
            const step = { ...st, xp: was?.xp ?? 0, everDone: was?.everDone ?? false };
            if (step.done && !was?.done) newlyDone.push(step);
            if (!step.done && was?.done) unticked.push(step);
            return step;
          });
          update.steps = steps;
        } else {
          delete update.steps;
        }
        if (kind === 'event') update.rank = null;

        // This task's work blocks, read only when this save can change them:
        // a step that is removed hands its blocks back to the task, and the
        // next copy of a repeating task takes the blocks still to come. Read
        // here because a transaction does all its reads before any write.
        const removedSteps = new Set(
          kind === 'task' && input.steps ? current.steps.filter((st) => !steps.some((n) => n.id === st.id)).map((st) => st.id) : [],
        );
        const mayCopy = kind === 'task' && status === 'done' && current.status !== 'done' && !current.nextId && repeat !== 'none';
        const blocks = removedSteps.size || mayCopy ? (await tx.get(blocksQuery(uid, taskId))).docs : [];

        const merged = { ...current, ...input, kind, date, repeat, ...repeating, repeatUntil, status, steps, patternSlot: slot } as PersonalTask;

        // Counted once ever, in both the game and the plain streak, so ticking
        // a box on and off cannot pad either.
        const firstTasks = gainsDone && !current.everDone ? 1 : 0;
        const firstSteps = newlyDone.filter((st) => !st.everDone).length;
        if (gainsDone) update.everDone = true;
        for (const st of newlyDone) st.everDone = true;

        // Game mode. A task that has counted toward missions once never does
        // again, so ticking one on and off cannot farm them; its own XP is
        // taken back on reopening and paid again on finishing, which nets out.
        // A step works the same way, for a smaller sum.
        const stored = gameFrom(ownerSnap);
        const storedStreak = cleanTaskStreak(ownerSnap.data()?.streak);
        const gameMoves = stored.enabled && (
          gainsDone || (losesDone && current.xpEarned > 0)
          || gainsNotDone || (losesNotDone && current.xpLost > 0)
          || newlyDone.length > 0 || unticked.some((st) => st.xp > 0));
        const progress = firstTasks + firstSteps > 0;
        // The person's days off, read only when a streak can actually move
        // today — so an ordinary status change pays for no query.
        const needOffDays = (gameMoves && (gainsDone || newlyDone.length > 0) && stored.lastActiveDate !== today)
          || (progress && storedStreak.lastActiveDate !== today);
        const offDays = needOffDays ? await offDaysFor(email, today, tx) : undefined;

        let game: GameState | null = null;
        let events: GameEvent[] = [];
        if (gameMoves) {
          const turn = new GameTurn(stored, today, now, offDays, sellsLoads(entry));
          if (gainsDone) {
            // One of today's Today's 3 counts for the focus missions.
            const picks = readTodayPicks(ownerSnap.data()?.todayPicks);
            const picked = picks?.date === today && picks.ids.includes(taskId);
            update.xpEarned = turn.onTaskDone(merged, !current.everDone, picked);
          } else if (losesDone && current.xpEarned > 0) {
            turn.onTaskReopened(merged.title, current.xpEarned);
            update.xpEarned = 0;
          }
          if (gainsNotDone) {
            update.xpLost = turn.onTaskNotDone(merged);
          } else if (losesNotDone && current.xpLost > 0) {
            turn.onNotDoneWithdrawn(merged.title, current.xpLost);
            update.xpLost = 0;
          }
          for (const st of newlyDone) st.xp = turn.onStepDone(st.title);
          for (const st of unticked) {
            turn.onStepUndone(st.title, st.xp);
            st.xp = 0;
          }
          ({ state: game, events } = turn.finish());
        }

        // Null when nothing was finished: the page keeps the streak it has,
        // which GET worked out with the person's time off in hand.
        const streak = progress
          ? recordTaskProgress(storedStreak, today, offDays, { tasks: firstTasks, steps: firstSteps })
          : null;
        // One write to the owner for both, only when either moved.
        if (game || progress) {
          tx.set(owner, { ...(game ? { game } : {}), ...(progress ? { streak } : {}) }, { merge: true });
        }

        // A repeating task makes its next copy the first time it is finished.
        // `nextId` remembers that it has, so reopening and finishing it again
        // does not make a second; the copy stays even if this one is reopened.
        let nextId: string | null = null;
        const nextDate = finishing && !current.nextId ? nextOccurrence(merged, today) : null;
        if (nextDate) {
          const nextRef = taskItems(uid).doc();
          nextId = nextRef.id;
          update.nextId = nextId;
          // From where the pattern has it: a copy moved "just this one" does
          // not hand its odd day and time on to the next.
          const from = onPattern({
            ...merged,
            repeat,
            ...repeating,
            // The copy keeps the block's length; see the endTime rule above.
            endTime: (update.endTime as string | null | undefined) ?? null,
            planning: current.planning,
          });
          tx.set(nextRef, nextCopyData(from, nextDate));
          syncReminderQueue(tx, uid, {
            kind: 'task', status: 'todo', date: nextDate, time: from.time, reminders: merged.reminders,
          }, nextId);
          if (current.planning) {
            tx.set(owner, { planning: { [current.planning]: { taskId: nextId } } }, { merge: true });
          }
        }

        // One write per block whatever changed, so a block of a removed step
        // that is also still ahead lands on the copy, as the task's.
        const blockIds: string[] = [];
        for (const b of blocks) {
          const block = toTask(b);
          if (!block.workFor) continue;
          const stepId = block.workFor.stepId && removedSteps.has(block.workFor.stepId) ? null : block.workFor.stepId;
          const carried = nextId && blockStillAhead(block, today) ? nextId : block.workFor.taskId;
          if (stepId === block.workFor.stepId && carried === block.workFor.taskId) continue;
          tx.update(b.ref, { workFor: { taskId: carried, stepId }, updatedAt: FieldValue.serverTimestamp() });
          blockIds.push(b.id);
        }

        // The queue is rebuilt from what the item will be after this save, in the
        // same transaction — so ticking a task Done cancels its reminders, and moving
        // it to another day moves them with it. A drag that changes only `order`
        // touches none of the fields a reminder depends on and skips it.
        tx.update(ref, update);
        if (['kind', 'status', 'date', 'time', 'reminders', 'repeat', 'repeatWeekday', 'repeatNths', 'repeatUntil'].some((k) => k in input)
          || ['kind', 'status', 'date', 'time'].some((k) => k in update)) {
          syncReminderQueue(tx, uid, {
            kind,
            status,
            date,
            time: 'time' in input ? input.time ?? null : current.time,
            reminders: input.reminders ?? current.reminders,
            repeat,
            ...repeating,
            repeatUntil,
            skipDates: current.skipDates,
          }, taskId, undefined, current.reminders);
        }
        // Finishing the morning review shares that day's plan; finishing the
        // end-of-day planning shares the next working day's. Only Done does —
        // Not done or Rescheduled is no finished plan. See src/types/dayPlan.ts.
        const share = gainsDone && date && (current.planning === 'morning' || current.planning === 'evening')
          ? { date: current.planning === 'morning' ? date : nextWorkingDay(date), via: current.planning }
          : null;
        return { nextId, game, events, streak, blockIds, share };
      });
    } catch (e) {
      if (e instanceof Refused) return NextResponse.json({ error: e.message }, { status: e.status });
      throw e;
    }

    // After the save, never inside it, and swallowed: ticking a task must not
    // fail because the copy for the manager could not be written. The person
    // can share again from the Calendar.
    let shared: string | null = null;
    if (result.share) {
      try {
        await publishDayPlan(
          { uid, email: normalizeEmail(email), name: (entry ? fullName(entry) : '') || normalizeEmail(email) },
          result.share.date, result.share.via,
        );
        shared = result.share.date;
      } catch (e) {
        console.error('[day plan] share after planning failed', e);
      }
    }

    // Invitees' copies follow the organiser's event, after the save and
    // before it is read back so the reply carries the fresh invitee list.
    if (inviting) await syncInvitesQuietly(me, taskId);
    if (result.answered && input.inviteResponse) await tellOrganizer(result.answered, me.name, input.inviteResponse);

    const [task, next, blocks] = await Promise.all([
      ref.get(),
      result.nextId ? taskItems(uid).doc(result.nextId).get() : Promise.resolve(null),
      Promise.all(result.blockIds.map((id) => taskItems(uid).doc(id).get())),
    ]);
    return NextResponse.json({
      task: toTask(task),
      next: next ? toTask(next) : null,
      // Blocks this save re-pointed, for the page to draw without a reload.
      blocks: blocks.filter((b) => b.exists).map(toTask),
      game: result.game,
      events: result.events,
      streak: result.streak,
      // The day whose plan this save shared, for the page to say so.
      sharedPlan: shared,
    });
  } catch (e) {
    if (e instanceof AdminAuthError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    throw e;
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ taskId: string }> },
) {
  try {
    const { uid, email, entry } = await requireCompanyUser(req);
    const { taskId } = await params;
    const me = organizerFrom(uid, email, entry);
    // Read first, for the two kinds of item a delete reaches beyond this list.
    const snap = await taskItems(uid).doc(taskId).get();
    const item = snap.exists ? toTask(snap) : null;

    // Deleting an invitation is declining it: the organiser sees the answer,
    // and later edits to the event do not put it back.
    if (item?.invitedBy) {
      let answered = false;
      await adminDb.runTransaction(async (tx) => {
        const apply = await recordAnswer(tx, item, me, 'declined');
        apply?.();
        answered = !!apply;
        tx.delete(snap.ref);
        syncReminderQueue(tx, uid, null, taskId, undefined, item.reminders);
      });
      if (answered) await tellOrganizer(item, me.name, 'declined');
      return NextResponse.json({ deleted: taskId, blocks: [] });
    }

    // Deleting something already gone is not an error: two tabs, one click each.
    // Its reminders go with it, or a deleted call would still ring. XP a
    // finished task earned stays earned — deleting is tidying, not undoing.
    //
    // A task's work blocks go with it: time set aside for work that no longer
    // exists is clutter on the calendar, and the editor says so before the
    // click. The block and its queue slots each, `QUEUE_BATCH_ITEMS` at a time
    // against Firestore's 500 per batch; the task itself goes in the last batch, so a
    // failure part way leaves it there to delete again rather than orphans.
    const blocks = (await blocksQuery(uid, taskId).get()).docs;
    for (let i = 0; i < blocks.length; i += QUEUE_BATCH_ITEMS) {
      const chunk = adminDb.batch();
      for (const b of blocks.slice(i, i + QUEUE_BATCH_ITEMS)) {
        chunk.delete(b.ref);
        syncReminderQueue(chunk, uid, null, b.id, undefined, toTask(b).reminders);
      }
      await chunk.commit();
    }
    const batch = adminDb.batch();
    batch.delete(taskItems(uid).doc(taskId));
    syncReminderQueue(batch, uid, null, taskId, undefined, item?.reminders);
    await batch.commit();
    // An event that invited people is cancelled for all of them.
    if (hasInvites(item)) await syncInvitesQuietly(me, taskId, item);
    return NextResponse.json({ deleted: taskId, blocks: blocks.map((b) => b.id) });
  } catch (e) {
    if (e instanceof AdminAuthError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    throw e;
  }
}
