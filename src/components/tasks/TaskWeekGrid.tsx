'use client';

import { useEffect, useRef, useState, type DragEvent, type PointerEvent, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import {
  EVENT_TYPE_LABEL,
  formatTime,
  outcomeOf,
  repeatText,
  type PersonalTask,
  type PersonalTaskInput,
} from '@/types/task';
import { addMinutes, shiftedEnd } from '@/types/planning';
import { EVENT_ICON, NOTE_STYLE, OCCURRENCE_DRAG_TYPE, OUTCOME_ICON, OUTCOME_STYLE, TASK_DRAG_TYPE } from './taskStyle';
import { asksSeries, seriesAsk, type SeriesAsk } from './SeriesChoice';

/**
 * Days as an hour grid, Google Calendar style: timed items drawn as blocks
 * as tall as they last, untimed ones in a row across the top. A week, four
 * days or one — the grid draws whatever `days` it is given.
 *
 * - **Pull the bottom edge** of an event (or a planning slot, the one kind of
 *   task with an end) to change how long it lasts, in quarter hours. It is
 *   saved when the pointer is let go — one write, not one per pixel.
 * - **Drag a block** to another day or time; it keeps its length. Dropped in
 *   the All day row it loses its time and becomes all day. While it is held, a
 *   copy of it is drawn at the quarter hour it would land on, with the times,
 *   and the original is dimmed — the same answer the drop will give, because
 *   both ask `landingStart()`.
 * - **Click** an empty spot to add an event there, an hour long. The hour it
 *   would make is outlined under the pointer, so the spot is chosen before
 *   the click rather than corrected after it. One click, as Google does it: a
 *   click on empty grid had nothing else to do but select the day, and it
 *   still does that too.
 *
 * A date of a repeating event or task can be dragged and pulled too, but the
 * page is asked first (`onAskSeries`, which opens SeriesChoice): this one, this
 * and the ones after it, or all of them. A task
 * has a start time but no end, so it is drawn half an hour tall and has no
 * edge to pull.
 *
 * Desktop only. Seven hour-columns do not fit a phone, which keeps the list.
 * The one exception is `onPhones`: the Today tab draws a single day, and one
 * column fits any screen.
 */

/**
 * The zoom steps, smallest first. Pixels per hour: 48 makes a quarter hour
 * 12px — a target a mouse can hit; 72 gives a half-hour block room for its
 * times, and the steps above that are for reading long names, which wrap
 * instead of being cut off from the second step up.
 */
export const ZOOM_STEPS = [
  { hourPx: 48,  text: 'text-[11px]', slotText: 'text-[10px]', icon: 10, label: '100%' },
  { hourPx: 72,  text: 'text-xs',     slotText: 'text-xs',     icon: 12, label: '150%' },
  { hourPx: 96,  text: 'text-sm',     slotText: 'text-xs',     icon: 13, label: '200%' },
  { hourPx: 120, text: 'text-sm',     slotText: 'text-sm',     icon: 14, label: '250%' },
] as const;
export const MAX_ZOOM = ZOOM_STEPS.length - 1;
const SNAP = 15;
/** How tall a timed task (no end) is drawn, and an event with no end. */
const NO_END_MINUTES = 30;
/** Where the grid opens, scrolled: the start of the office day. */
const FIRST_HOUR_SHOWN = 7;

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const toHhmm = (total: number) => {
  const t = Math.max(0, Math.min(total, 23 * 60 + 59));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
const snap = (min: number) => Math.round(min / SNAP) * SNAP;

/**
 * Has an end the person can pull: anything with a start. A task with no end
 * yet is drawn NO_END_MINUTES tall, and pulling it gives it one.
 */
function stretchable(t: PersonalTask): boolean {
  return !!t.time;
}

function endMinutes(t: PersonalTask): number {
  const start = minutesOf(t.time!);
  const end = t.endTime ? minutesOf(t.endTime) : start + NO_END_MINUTES;
  return end > start ? end : start + NO_END_MINUTES;
}

interface Placed { task: PersonalTask; start: number; end: number; lane: number; lanes: number }

/**
 * Side by side where they overlap: each run of overlapping blocks is split
 * into as many lanes as it needs at its busiest, and each block takes the
 * first lane free when it starts.
 */
function layOut(items: PersonalTask[], endOf: (t: PersonalTask) => number): Placed[] {
  const sorted = items
    .map((task) => ({ task, start: minutesOf(task.time!), end: endOf(task) }))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Placed[] = [];
  let cluster: Placed[] = [];
  let clusterEnd = -1;
  const close = () => {
    const lanes = Math.max(1, ...cluster.map((p) => p.lane + 1));
    for (const p of cluster) p.lanes = lanes;
    out.push(...cluster);
    cluster = [];
  };
  for (const s of sorted) {
    if (s.start >= clusterEnd && cluster.length) close();
    const laneEnds: number[] = [];
    for (const p of cluster) laneEnds[p.lane] = Math.max(laneEnds[p.lane] ?? 0, p.end);
    let lane = 0;
    while (laneEnds[lane] !== undefined && laneEnds[lane] > s.start) lane++;
    cluster.push({ ...s, lane, lanes: 1 });
    clusterEnd = Math.max(clusterEnd, s.end);
  }
  if (cluster.length) close();
  return out;
}

export default function TaskWeekGrid({
  days, today, selected, items, itemsOn, extrasOn, untimedChip, onSelect, onOpen, onUpdate, onAdd, onAskSeries, nowMinutes,
  zoom = 0, forText, onPhones = false, firstHour = FIRST_HOUR_SHOWN, workHours = null, windowClass,
}: {
  days: string[];
  today: string;
  selected: string;
  /** Every item, to find the one being dropped. */
  items: PersonalTask[];
  itemsOn: (date: string) => PersonalTask[];
  /** Holidays and celebrations for the top row. */
  extrasOn: (date: string) => ReactNode[];
  untimedChip: (t: PersonalTask, date: string) => ReactNode;
  onSelect: (date: string) => void;
  /** `date` is the day it was opened on — which date of a series. */
  onOpen: (t: PersonalTask, date?: string) => void;
  onUpdate: (id: string, input: PersonalTaskInput) => void;
  onAdd: (initial: PersonalTaskInput) => void;
  /** A change to one date of a series, to be confirmed. Absent: series dates cannot be dragged or pulled. */
  onAskSeries?: (ask: SeriesAsk) => void;
  /** The office clock in minutes, for the red line on today. Null before mount. */
  nowMinutes: number | null;
  /** An index into ZOOM_STEPS: taller hours, larger type, and above 0 a taller window and wrapped names. */
  zoom?: number;
  /** What a work block is for, as words for its hover title; '' for anything else. */
  forText?: (t: PersonalTask) => string;
  /** Drawn on phones too. Only for a grid of one day or two — a week does not fit. */
  onPhones?: boolean;
  /** The hour the window opens scrolled to. The Today tab passes the start of the person's shift. */
  firstHour?: number;
  /** The working hours, in minutes, tinted on every column. Null draws no band. */
  workHours?: { start: number; end: number } | null;
  /** The scrolling window's height classes, in place of the calendar's. */
  windowClass?: string;
}) {
  const step = ZOOM_STEPS[Math.max(0, Math.min(zoom, MAX_ZOOM))];
  const HOUR_PX = step.hourPx;
  const wrapNames = zoom > 0;
  const scroller = useRef<HTMLDivElement>(null);
  const shownPx = useRef<number | null>(null);
  // Where in the block it was picked up, so a drop puts the block's top where
  // the block's top was dragged to, not where the pointer was. Zeroed at the
  // start of every drag, so a chip picked up from the top row does not
  // inherit the offset of the last block that was dragged.
  const grabOffset = useRef(0);
  const [over, setOver] = useState<string | null>(null);
  /**
   * What is being dragged, and which date of it. The drop can read this off
   * the drag itself, but a dragover cannot — browsers hide the payload until
   * the drop — so the preview needs its own copy. Null for a drag that began
   * outside the grid.
   */
  const [dragging, setDragging] = useState<{ task: PersonalTask; date: string } | null>(null);
  /** Where the drag preview is drawn: a day and a start minute. */
  const [landing, setLanding] = useState<{ date: string; start: number } | null>(null);
  /** The empty slot under the pointer, which a double-click would fill. */
  const [hoverSlot, setHoverSlot] = useState<{ date: string; start: number } | null>(null);
  // Keyed by date as well: a series is one item on several days, and only the
  // date being pulled should grow while the pointer is down.
  const [stretch, setStretch] = useState<{ id: string; date: string; end: number } | null>(null);

  // Opens at the start of the office day. A zoom after that keeps the hour
  // that was at the top of the window there, rather than jumping back to 7am
  // from wherever somebody had scrolled to.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const before = shownPx.current;
    shownPx.current = HOUR_PX;
    el.scrollTo({ top: before === null ? firstHour * HOUR_PX - 8 : (el.scrollTop * HOUR_PX) / before });
    // Only a zoom: `firstHour` is where it opens, handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [HOUR_PX]);

  // The start of the shift can arrive after the grid has drawn (the Today tab
  // reads it from the server). Move to it once, when it does — unless the
  // person has already scrolled, which says where they want to be.
  const openedAt = useRef(firstHour);
  useEffect(() => {
    const el = scroller.current;
    if (!el || firstHour === openedAt.current) return;
    const untouched = Math.abs(el.scrollTop - (openedAt.current * HOUR_PX - 8)) < 4;
    openedAt.current = firstHour;
    if (untouched) el.scrollTo({ top: firstHour * HOUR_PX - 8 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstHour]);

  const endOf = (t: PersonalTask, date: string) =>
    (stretch?.id === t.id && stretch.date === date ? stretch.end : endMinutes(t));
  const isSeries = asksSeries;
  const ask = (a: SeriesAsk | null) => { if (a) onAskSeries?.(a); };

  const accepts = (e: DragEvent) => e.dataTransfer.types.includes(TASK_DRAG_TYPE);

  /** How long it keeps when moved. An untimed item is given an hour of room, as before. */
  const movedLength = (t: PersonalTask | undefined) => (t?.time ? endMinutes(t) - minutesOf(t.time) : 60);
  /** How tall it will be drawn once it lands: an untimed task gets a time and no end. */
  const drawnLength = (t: PersonalTask | undefined) => (t?.time ? endMinutes(t) - minutesOf(t.time) : NO_END_MINUTES);

  /** The start minute a drop at this pointer would give. Shared by the preview and the drop. */
  const landingStart = (e: DragEvent<HTMLDivElement>, length: number) => {
    const top = e.clientY - e.currentTarget.getBoundingClientRect().top - grabOffset.current;
    return Math.max(0, Math.min(snap((top / HOUR_PX) * 60), 24 * 60 - Math.min(length, 24 * 60 - SNAP)));
  };

  /** The start a double-click here would give. Shared by the hover outline and the double-click. */
  const slotStart = (e: { clientY: number; currentTarget: HTMLElement }) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    return Math.min(snap(Math.floor((y / HOUR_PX) * 60 / SNAP) * SNAP), 23 * 60);
  };

  const endDrag = () => {
    setOver(null);
    setLanding(null);
    setDragging(null);
  };

  const dropOn = (date: string, e: DragEvent<HTMLDivElement>, withTime: boolean) => {
    if (!accepts(e)) return;
    e.preventDefault();
    endDrag();
    const t = items.find((i) => i.id === e.dataTransfer.getData(TASK_DRAG_TYPE));
    if (!t) return;
    // Which date of a series was picked up; for anything else, its own date.
    const from = e.dataTransfer.getData(OCCURRENCE_DRAG_TYPE) || t.date || date;
    if (!withTime) {
      // The All day row is where untimed items live, so a timed one dropped
      // there loses its time (and its end with it) — the same save as
      // clearing the time in the editor. It used to change the day only, so
      // the block went straight back into the hours and the drop looked
      // ignored. An untimed chip moved along the row just changes day.
      const untime = t.time ? { time: null, endTime: null } : {};
      if (isSeries(t)) {
        if (from !== date || t.time) ask(seriesAsk('move', t, { date: from, newDate: date, ...untime }));
      } else if (t.date !== date || t.time) onUpdate(t.id, { date, ...untime });
      return;
    }
    const start = landingStart(e, movedLength(t));
    const time = toHhmm(start);
    if (from === date && t.time === time) return;
    // Keeps its length: the end moves with the start. Sent only when there is
    // one, so dropping a task with no end does not read as clearing it.
    const endTime = t.time && t.endTime ? shiftedEnd(t.time, t.endTime, time) ?? undefined : undefined;
    if (isSeries(t)) {
      ask(seriesAsk('move', t, { date: from, newDate: date, time, ...(endTime !== undefined ? { endTime } : {}) }));
      return;
    }
    onUpdate(t.id, { date, time, ...(endTime !== undefined ? { endTime } : {}) });
  };

  /** Pull the bottom edge. Pointer capture keeps the drag even when the pointer leaves the block. */
  const startStretch = (t: PersonalTask, date: string, e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const startMin = minutesOf(t.time!);
    const from = endMinutes(t);
    let end = from;
    const move = (ev: globalThis.PointerEvent) => {
      end = Math.max(startMin + SNAP, Math.min(snap(from + ((ev.clientY - startY) / HOUR_PX) * 60), 24 * 60 - 1));
      setStretch({ id: t.id, date, end });
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      if (end === from) { setStretch(null); return; }
      if (isSeries(t)) {
        // Asked first; whichever answer comes back is what gets drawn.
        ask(seriesAsk('resize', t, { date, endTime: toHhmm(end) }));
        setStretch(null);
        return;
      }
      setStretch(null);
      onUpdate(t.id, { endTime: toHhmm(end) });
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };

  // Inline rather than a class: Tailwind only builds class names it can read
  // whole in the source, and the column count varies.
  const cols = 'grid';
  const colStyle = { gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))` };
  const blockText = step.text;

  return (
    <div className={onPhones ? '' : 'hidden md:block'}
      // Every drag in the grid passes through here: the blocks below and the
      // untimed chips the calendar draws in the top row. Capture runs before
      // the block's own handler sets its offset; the bubble runs after the
      // payload is set, which is the one moment outside a drop it can be read.
      onDragStartCapture={() => { grabOffset.current = 0; setHoverSlot(null); }}
      onDragStart={(e) => {
        const t = items.find((i) => i.id === e.dataTransfer.getData(TASK_DRAG_TYPE));
        if (t) setDragging({ task: t, date: e.dataTransfer.getData(OCCURRENCE_DRAG_TYPE) || t.date || '' });
      }}
      onDragEnd={endDrag}
    >
      {/* Day names, and the row for whatever has no time. */}
      <div className={`${cols} border-b border-gray-100`} style={colStyle}>
        <div />
        {days.map((date) => (
          <div key={date} className={`flex items-center gap-1.5 border-l border-gray-100 px-1.5 py-1.5 ${
            date === selected ? 'bg-brand-50/60' : ''
          }`}>
            <button type="button" onClick={() => onSelect(date)} className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400">
                {WEEKDAY_SHORT[new Date(`${date}T00:00:00Z`).getUTCDay()]}
              </span>
              <span className={`flex h-6 min-w-[1.5rem] items-center justify-center rounded-full px-1 text-xs ${
                date === today ? 'bg-brand-600 font-semibold text-white' : 'text-gray-600'
              }`}>
                {Number(date.slice(8))}
              </span>
            </button>
            <button type="button" aria-label="Add on this day" title="Add on this day"
              onClick={() => { onSelect(date); onAdd({ date, kind: 'task' }); }}
              className="ml-auto rounded p-0.5 text-gray-400 hover:bg-gray-200 hover:text-gray-700">
              <Plus size={13} />
            </button>
          </div>
        ))}
      </div>
      <div className={`${cols} border-b border-gray-200`} style={colStyle}>
        <div data-es className="px-1 py-1 text-right text-[10px] text-gray-400">All day</div>
        {days.map((date) => (
          <div key={date}
            onClick={() => onSelect(date)}
            onDragOver={(e) => { if (accepts(e)) { e.preventDefault(); setOver(`${date}-top`); setLanding(null); } }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => dropOn(date, e, false)}
            className={`min-h-[2rem] min-w-0 space-y-1 border-l border-gray-100 p-1 ${
              over === `${date}-top` ? 'ring-2 ring-inset ring-brand-400' : ''
            }`}>
            {extrasOn(date)}
            {itemsOn(date).filter((t) => !t.time).map((t) => untimedChip(t, date))}
          </div>
        ))}
      </div>

      <div ref={scroller} className={`overflow-y-auto ${windowClass ?? (zoom > 0 ? 'h-[calc(100vh-16rem)] min-h-[34rem]' : 'h-[34rem]')}`}>
        <div className={`${cols} relative`} style={{ ...colStyle, height: 24 * HOUR_PX }}>
          <div className="relative">
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className={`absolute right-1.5 -translate-y-1/2 ${zoom > 1 ? 'text-xs' : 'text-[10px]'} text-gray-400`} style={{ top: h * HOUR_PX }}>
                {h === 0 ? '' : formatTime(`${String(h).padStart(2, '0')}:00`).replace(':00', '')}
              </div>
            ))}
          </div>
          {days.map((date) => {
            const placed = layOut(itemsOn(date).filter((t) => !!t.time), (t) => endOf(t, date));
            const ghost = landing?.date === date ? landing : null;
            const ghostEnd = ghost ? Math.min(ghost.start + drawnLength(dragging?.task), 24 * 60) : 0;
            const slot = !ghost && !stretch && hoverSlot?.date === date ? hoverSlot : null;
            return (
              <div key={date}
                className={`relative border-l border-gray-100 ${date === selected ? 'bg-brand-50/40' : ''}`}
                onClick={(e) => {
                  onSelect(date);
                  // A click that landed on a block was the block's (it stops
                  // the click itself); only empty grid makes an event.
                  if (e.target !== e.currentTarget) return;
                  const start = slotStart(e);
                  onAdd({ date, kind: 'event', time: toHhmm(start), endTime: addMinutes(toHhmm(start), 60) });
                }}
                onMouseMove={(e) => {
                  // Only over empty grid: a block under the pointer opens on a
                  // click, so outlining a slot there would promise something
                  // that does not happen.
                  if (e.target !== e.currentTarget) {
                    if (hoverSlot) setHoverSlot(null);
                    return;
                  }
                  const start = slotStart(e);
                  if (hoverSlot?.date !== date || hoverSlot.start !== start) setHoverSlot({ date, start });
                }}
                onMouseLeave={() => setHoverSlot(null)}
                onDragOver={(e) => {
                  if (!accepts(e)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  // Fires many times a second; only a new quarter hour re-renders.
                  const start = landingStart(e, movedLength(dragging?.task));
                  if (landing?.date !== date || landing.start !== start) setLanding({ date, start });
                }}
                // Not cleared on dragleave: moving onto a block inside the
                // column fires one, and the preview would flicker. Entering
                // another column replaces it; the top row and the end of the
                // drag clear it.
                onDrop={(e) => dropOn(date, e, true)}
              >
                {workHours && workHours.end > workHours.start && (
                  <div aria-hidden className="pointer-events-none absolute inset-x-0 bg-brand-50/50"
                    style={{ top: (workHours.start / 60) * HOUR_PX, height: ((workHours.end - workHours.start) / 60) * HOUR_PX }} />
                )}
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className="pointer-events-none absolute inset-x-0 border-t border-gray-100" style={{ top: h * HOUR_PX }} />
                ))}
                {date === today && nowMinutes !== null && (
                  <div className="pointer-events-none absolute inset-x-0 z-20 border-t-2 border-red-500"
                    style={{ top: (nowMinutes / 60) * HOUR_PX }} />
                )}
                {slot && (
                  <div aria-hidden
                    className={`pointer-events-none absolute inset-x-0.5 z-0 flex items-start gap-1 rounded border border-dashed border-brand-400 bg-brand-50/70 px-1.5 py-0.5 font-medium text-brand-700 ${step.slotText}`}
                    style={{ top: (slot.start / 60) * HOUR_PX, height: HOUR_PX }}
                  >
                    <Plus size={step.icon} className="mt-px flex-shrink-0" />
                    {formatTime(toHhmm(slot.start))} – {formatTime(toHhmm(Math.min(slot.start + 60, 24 * 60 - 1)))}
                  </div>
                )}
                {ghost && (
                  <div aria-hidden
                    className={`pointer-events-none absolute inset-x-0.5 z-40 overflow-hidden rounded border-2 border-brand-500 px-1.5 py-0.5 ${blockText} leading-tight shadow-md ${
                      dragging ? NOTE_STYLE[dragging.task.color].chip : 'bg-brand-50'
                    }`}
                    style={{ top: (ghost.start / 60) * HOUR_PX, height: Math.max(((ghostEnd - ghost.start) / 60) * HOUR_PX, 18) }}
                  >
                    {dragging && <span className="block truncate font-medium">{dragging.task.title}</span>}
                    <span className="block truncate font-semibold">
                      {formatTime(toHhmm(ghost.start))} – {formatTime(toHhmm(ghostEnd))}
                    </span>
                  </div>
                )}
                {placed.map(({ task: t, start, end, lane, lanes }) => {
                  const series = isSeries(t);
                  // History is a record: opened to read, never moved or stretched.
                  // An invitation moves when its organiser moves it, never from here.
    const movable = !t.fromHistory && !t.invitedBy && (!series || !!onAskSeries);
                  const done = t.kind === 'task' && t.status === 'done';
                  const outcome = outcomeOf(t);
                  const EventIcon = t.kind === 'event' ? EVENT_ICON[t.eventType]
                    : outcome && outcome !== 'done' ? OUTCOME_ICON[outcome] : null;
                  const height = Math.max(((end - start) / 60) * HOUR_PX, 18);
                  return (
                    <div key={t.id}
                      role="button"
                      tabIndex={0}
                      draggable={movable}
                      onDragStart={(e) => {
                        grabOffset.current = e.clientY - e.currentTarget.getBoundingClientRect().top;
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData(TASK_DRAG_TYPE, t.id);
                        e.dataTransfer.setData(OCCURRENCE_DRAG_TYPE, date);
                        e.dataTransfer.setData('text/plain', t.title);
                      }}
                      onClick={(e) => { e.stopPropagation(); onOpen(t, date); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') onOpen(t, date); }}
                      title={`${t.kind === 'event' ? `${EVENT_TYPE_LABEL[t.eventType]}: ` : ''}${t.title}${series ? ` (${repeatText(t)})` : ''}${forText?.(t) ?? ''}`}
                      className={`absolute z-10 overflow-hidden rounded border border-white/60 px-1.5 py-0.5 ${blockText} leading-tight shadow-sm ${
                        NOTE_STYLE[t.color].chip
                      } ${t.inviteResponse === 'pending' ? 'outline-dashed outline-1 outline-gray-500' : ''} ${movable ? 'cursor-grab' : 'cursor-pointer'} ${outcome ? OUTCOME_STYLE[outcome] : ''} ${
                        stretch?.id === t.id && stretch.date === date ? 'z-30 ring-2 ring-brand-400' : ''
                      } ${dragging?.task.id === t.id && dragging.date === date ? 'opacity-40' : ''}`}
                      style={{
                        top: (start / 60) * HOUR_PX,
                        height,
                        left: `calc(${(lane / lanes) * 100}% + 2px)`,
                        width: `calc(${100 / lanes}% - 4px)`,
                      }}
                    >
                      {/* Zoomed in, the name wraps over as many lines as the
                          block has room for; the block's overflow clips the rest. */}
                      <span className={`flex gap-1 font-medium ${wrapNames ? 'items-start' : 'items-center'}`}>
                        {EventIcon && <EventIcon size={step.icon} className={`flex-shrink-0 ${wrapNames ? 'mt-0.5' : ''}`} />}
                        <span className={wrapNames ? 'min-w-0 break-words' : 'truncate'}>{t.title}</span>
                      </span>
                      {height > (wrapNames ? 36 : 28) && (
                        <span className="block truncate opacity-75">
                          {formatTime(toHhmm(start))} – {formatTime(toHhmm(end))}
                        </span>
                      )}
                      {stretchable(t) && !done && movable && (
                        <div
                          aria-label="Drag to change how long it lasts"
                          title="Drag to change how long it lasts"
                          onPointerDown={(e) => startStretch(t, date, e)}
                          onClick={(e) => e.stopPropagation()}
                          className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize hover:bg-black/10"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
