/*
 * The planning pop-up — step 2 of the Planner redesign (2026-11-24). This
 * file is the pure part: when the pop-up opens, how snoozing tightens, what a
 * suggestion is, and the questions "Plan my whole day" asks. No Firestore and
 * no React, so the route and the browser read the same rules.
 *
 * **It is the plan itself**, not a reminder to make one. The old planning
 * card (src/types/planning.ts) asks *when* somebody will plan and books a
 * slot; this one opens on the first page of the day with a plan ready to
 * accept — three things picked from the person's own list and from what is
 * waiting on them in TTMS — and saves it as Today's 3 in a few taps.
 *
 * **Never two pop-ups.** People on the new Planner get this one; everybody
 * else keeps the planning card. The dashboard layout decides which by
 * `plannerState()`, the same rule the sidebar uses.
 *
 * **It gets harder to put off, on purpose** (asked for: "we want planning in
 * people's faces"). The first snooze is 15 minutes, the second 5, and the
 * third time there is no snooze at all — "Just one thing" is the way back to
 * work. While snoozed, an orange bar with a countdown sits across every page.
 *
 * The day's answer is kept on the list's parent document as
 * `personalTasks/{uid}.dailyPlan` — as private as the list, and on the server
 * so that a reload, a second tab or another computer cannot reset the snooze
 * count. An answer from an earlier day reads as no answer.
 */

import { duplicateInput, occursOn, type PersonalTask, type PersonalTaskInput } from './task';
import type { PlanningKind } from './planning';

/** What the person has done about today's plan so far. */
export type DailyPlanStatus =
  /** Nothing yet: the pop-up opens. */
  | 'open'
  /** "Remind me in …": the bar counts down to `snoozedUntil`. */
  | 'snoozed'
  /** A plan was made — quick or whole-day. */
  | 'planned'
  /** "Just one thing": one task planned; the bar stays until Today's 3 has three. */
  | 'one'
  /** "I'm off today". */
  | 'off';

export interface DailyPlanState {
  /** `YYYY-MM-DD`, office time. */
  date: string;
  status: DailyPlanStatus;
  /** How many times today it was put off. Never goes down within a day. */
  snoozes: number;
  /** Epoch ms the snooze runs out at, when snoozed. */
  snoozedUntil: number | null;
  /** ISO time the plan was made. */
  plannedAt: string | null;
  /** The whole-day plan rather than the quick three. */
  full: boolean;
  /** ISO time the day was closed (or the close was waved away — see `closeSkipped`). */
  closedAt: string | null;
  /** "Not today" on the close-the-day pop-up: closed without going through it. */
  closeSkipped: boolean;
}

export function freshDailyPlan(date: string): DailyPlanState {
  return {
    date, status: 'open', snoozes: 0, snoozedUntil: null, plannedAt: null, full: false, closedAt: null, closeSkipped: false,
  };
}

const STATUSES: readonly DailyPlanStatus[] = ['open', 'snoozed', 'planned', 'one', 'off'];

/** The stored answer for `today`, or a fresh one when what is stored is from another day. */
export function readDailyPlan(raw: unknown, today: string): DailyPlanState {
  const r = (raw && typeof raw === 'object' ? raw : null) as Record<string, unknown> | null;
  if (!r || r.date !== today) return freshDailyPlan(today);
  const status = STATUSES.includes(r.status as DailyPlanStatus) ? (r.status as DailyPlanStatus) : 'open';
  const snoozes = typeof r.snoozes === 'number' && Number.isInteger(r.snoozes) ? Math.max(0, Math.min(r.snoozes, 9)) : 0;
  return {
    date: today,
    status,
    snoozes,
    snoozedUntil: typeof r.snoozedUntil === 'number' ? r.snoozedUntil : null,
    plannedAt: typeof r.plannedAt === 'string' ? r.plannedAt : null,
    full: r.full === true,
    closedAt: typeof r.closedAt === 'string' ? r.closedAt : null,
    closeSkipped: r.closeSkipped === true,
  };
}

// ── Snoozing ─────────────────────────────────────────────────────────────────

/**
 * How long each snooze lasts, in order. Its length is the number of snoozes
 * there are: once used up, the pop-up offers only "Just one thing".
 */
export const SNOOZE_MINUTES = [15, 5] as const;

/** The next snooze's length, or null when there is none left. */
export function nextSnoozeMinutes(snoozes: number): number | null {
  return snoozes < SNOOZE_MINUTES.length ? SNOOZE_MINUTES[snoozes] : null;
}

// ── When it opens ────────────────────────────────────────────────────────────

/**
 * Minutes before the end of somebody's shift that the same pop-up comes back
 * to close the day: 3:45 on a shift that ends at 4.
 */
export const CLOSE_DAY_BEFORE_END_MINUTES = 15;

/**
 * Office time from which somebody who has not planned gets a line in their
 * reminders room with a link that opens the pop-up. Sent once, by the
 * planner nudge cron (see vercel.json).
 */
export const PLAN_NUDGE_AT = '10:00';

/**
 * How the 10:00 line starts. The chat draws a line starting with exactly this
 * as a card with a "Plan my day" button (chatAlertCards.ts), so the two must
 * not drift apart.
 */
export const PLAN_NUDGE_LEAD = 'You haven’t planned today yet.';

/** What the pop-up should show right now, if anything. */
export type PopupMode = 'plan' | 'close' | null;

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** `HH:MM` minus some minutes, not below midnight. */
export function minusMinutes(hhmm: string, minutes: number): string {
  const t = Math.max(0, minutesOf(hhmm) - minutes);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/** The office time the close-the-day pop-up opens at, for this shift. */
export function closeDayAt(shift: { start: string; end: string }): string {
  return minusMinutes(shift.end, CLOSE_DAY_BEFORE_END_MINUTES);
}

/**
 * The whole rule for when the pop-up opens. `shift` null means today is not
 * a working day for this person (a day off on their schedule, a holiday, or
 * time off — pending counts, as it does for the clock-in reminder), and
 * nothing opens.
 *
 * - From the close time on, it closes the day — once, whether or not a plan
 *   was made (there is still a day to look back on). A day marked "off" is
 *   left alone.
 * - Before that, it plans the day until there is a plan, a "Just one
 *   thing", or an "I'm off today"; a running snooze holds it back.
 */
export function popupMode(
  state: DailyPlanState,
  shift: { start: string; end: string } | null,
  /** How many of Today's 3 are picked. Three picked on the Today tab is a plan made without the pop-up. */
  picks: number,
  nowTime: string,
  nowMs: number,
): PopupMode {
  if (!shift || state.status === 'off') return null;
  if (nowTime >= closeDayAt(shift)) return state.closedAt ? null : 'close';
  if (state.status === 'planned' || state.status === 'one' || picks >= 3) return null;
  if (state.status === 'snoozed' && state.snoozedUntil && nowMs < state.snoozedUntil) return null;
  return 'plan';
}

// ── Suggestions ──────────────────────────────────────────────────────────────

/**
 * Where a suggestion came from. `loads` and `clients` are the person's own
 * book (step 2 of the redesign); `queues` are the work their role decides —
 * reviews, approvals, payments, requests (step 3). A queue is offered as one
 * task for the whole queue ("Decide 2 time-off requests"), never one per
 * item: the plan is what to work on, and the queue's own screen is where the
 * items are.
 */
export type SuggestionKind =
  | 'sa'        // a booked load whose client has not signed
  | 'pickup'    // picking up today
  | 'delivery'  // delivering today
  | 'pod'       // delivered, no proof of delivery yet
  | 'quote'     // a quote nobody has touched in a week
  | 'quiet'     // a client with no load in three months
  | 'lead'      // a lead whose next step is due (step 4b)
  // ── queues (step 3) ──
  | 'reviews'      // SA and Dispatch Sheet reviews open (orders.sendAgreement)
  | 'bols'         // BOLs generated, not sent (orders.sendAgreement)
  | 'verify'       // signed copies to verify (orders.verifyRecords)
  | 'changes'      // change orders to decide (orders.applyChanges)
  | 'pickupsAll'   // every load picking up today (dispatch: orders.viewAll + orders.sendAgreement)
  | 'invoices'     // delivered loads with no invoice (orders.payments)
  | 'payments'     // delivered loads waiting on payments to close (orders.payments)
  | 'access'       // access requests on records the person decides
  | 'terms'        // terms changes to approve (agreementTerms.approve)
  | 'profile'      // profile changes to approve (profile.decideUpdates)
  | 'timeOff'      // time-off requests to decide (attendance.manage)
  | 'corrections'  // clock corrections to decide (attendance.manage)
  | 'onboarding'   // the person's own onboarding steps due
  | 'teamPlans';   // a Sales Manager's team plans, before the huddle

export type SuggestionGroup = 'queues' | 'loads' | 'clients' | 'learning';

export interface PlanSuggestion {
  /** Stable for the day: the kind plus the record's id. */
  id: string;
  kind: SuggestionKind;
  group: SuggestionGroup;
  /** What the task will be called. */
  title: string;
  /** Why it is suggested, in a few words. */
  why: string;
  /** Linked on the task when it is a load, so the task opens it. */
  order: { id: string; number: string } | null;
  /** Lower comes first. */
  rank: number;
}

/**
 * How urgent each kind is, for "Suggested 3" and the order within a group.
 * Something happening today beats paperwork; paperwork beats a nudge.
 */
export const SUGGESTION_RANK: Record<SuggestionKind, number> = {
  delivery: 1,
  pickupsAll: 1.5,
  pickup: 2,
  // Somebody is waiting on these: a broker cannot send the SA until it is reviewed.
  reviews: 2.2,
  changes: 2.4,
  verify: 2.6,
  timeOff: 2.8,
  sa: 3,
  bols: 3.2,
  access: 3.4,
  corrections: 3.6,
  profile: 3.8,
  terms: 3.9,
  pod: 4,
  invoices: 4.2,
  payments: 4.4,
  teamPlans: 4.6,
  quote: 5,
  onboarding: 5.5,
  // A follow-up the broker promised themselves, so ahead of a nudge.
  lead: 4.8,
  quiet: 6,
};

/**
 * The `suggestionId` a task made from one of these carries (G2 of the game
 * mode redesign, 2026-11-29): `plan_` and the kind, lowercased to fit the
 * id pattern tasks accept. It is what makes a suggested task count for game
 * mode's "suggested for your role" missions and earn the suggestion bonus,
 * the same as a broker idea does. The kind only — never the record — so the
 * id says what sort of work it was and nothing about whose.
 */
export function roleSuggestionId(kind: SuggestionKind): string {
  return `plan_${kind.toLowerCase()}`;
}

const ROLE_SUGGESTION_IDS: ReadonlySet<string> = new Set(
  (Object.keys(SUGGESTION_RANK) as SuggestionKind[]).map(roleSuggestionId),
);

export function isRoleSuggestionId(id: string | null | undefined): boolean {
  return !!id && ROLE_SUGGESTION_IDS.has(id);
}

/** Which group each kind is drawn under. */
export const SUGGESTION_GROUP_OF: Record<SuggestionKind, SuggestionGroup> = {
  sa: 'loads', pickup: 'loads', delivery: 'loads', pod: 'loads', quote: 'loads',
  quiet: 'clients', lead: 'clients',
  reviews: 'queues', bols: 'queues', verify: 'queues', changes: 'queues', pickupsAll: 'queues',
  invoices: 'queues', payments: 'queues', access: 'queues', terms: 'queues', profile: 'queues',
  timeOff: 'queues', corrections: 'queues', teamPlans: 'queues',
  onboarding: 'learning',
};

/** The order the groups are drawn in. */
export const SUGGESTION_GROUPS: readonly SuggestionGroup[] = ['queues', 'loads', 'clients', 'learning'];

export const SUGGESTION_GROUP_LABEL: Record<SuggestionGroup, string> = {
  queues: 'Waiting on you',
  loads: 'Found in your loads',
  clients: 'Clients to call',
  learning: 'Your onboarding',
};

/** At most this many onboarding steps are suggested at once: the next ones, not the whole programme. */
export const MAX_ONBOARDING_SUGGESTIONS = 2;

/** At most this many per group, so the pop-up stays a pop-up. */
export const MAX_SUGGESTIONS_PER_GROUP = 6;

/** A client is "gone quiet" after this many days without a load (the client type's Dormant). */
export const QUIET_AFTER_DAYS = 90;

/** At most this many of somebody's clients are checked for going quiet — two count reads each. */
export const MAX_CLIENTS_CHECKED = 60;

// ── "Plan my whole day" ──────────────────────────────────────────────────────

/**
 * The questions the whole-day plan asks, to catch what is not on anybody's
 * list. Each can offer some of the person's own suggestions under it
 * (`kinds`), and always has a box to type into. Every role has its own set;
 * `questionsFor()` picks one.
 */
export interface PlanQuestion {
  id: string;
  ask: string;
  hint: string;
  es: { ask: string; hint: string };
  kinds: SuggestionKind[];
}

export const BROKER_QUESTIONS: PlanQuestion[] = [
  {
    id: 'waiting',
    ask: 'Who is waiting to hear from you?',
    hint: 'Calls and emails you owe.',
    es: { ask: '¿Quién está esperando saber de ti?', hint: 'Llamadas y correos que debes.' },
    kinds: ['sa', 'pod'],
  },
  {
    id: 'quotes',
    ask: 'Which quotes need a nudge?',
    hint: 'Sent, no answer yet.',
    es: { ask: '¿Qué cotizaciones necesitan un empujón?', hint: 'Enviadas, sin respuesta todavía.' },
    kinds: ['quote'],
  },
  {
    id: 'new-business',
    ask: 'Where will new business come from today?',
    hint: 'Leads, referrals, a client to win back.',
    es: { ask: '¿De dónde saldrá el negocio nuevo hoy?', hint: 'Prospectos, referidos, un cliente que recuperar.' },
    kinds: ['lead', 'quiet'],
  },
  {
    id: 'promised',
    ask: 'What did you promise someone?',
    hint: 'The easy thing to forget.',
    es: { ask: '¿Qué le prometiste a alguien?', hint: 'Lo fácil de olvidar.' },
    kinds: [],
  },
];

const PROMISED: PlanQuestion = {
  id: 'promised',
  ask: 'What did you promise someone?',
  hint: 'The easy thing to forget.',
  es: { ask: '¿Qué le prometiste a alguien?', hint: 'Lo fácil de olvidar.' },
  kinds: [],
};

export const DISPATCH_QUESTIONS: PlanQuestion[] = [
  {
    id: 'risk',
    ask: 'Which loads could go wrong today?',
    hint: 'Late pickups, tight appointments, a driver not answering.',
    es: { ask: '¿Qué cargas podrían salir mal hoy?', hint: 'Recogidas tarde, citas ajustadas, un chofer que no contesta.' },
    kinds: ['pickupsAll', 'delivery', 'pickup'],
  },
  {
    id: 'carriers',
    ask: 'Which carriers need checking?',
    hint: 'Insurance, authority, a new truck.',
    es: { ask: '¿Qué transportistas hay que revisar?', hint: 'Seguro, autoridad, un camión nuevo.' },
    kinds: ['reviews'],
  },
  {
    id: 'paperwork',
    ask: 'What paperwork is still open?',
    hint: 'Signatures, PODs, BOLs.',
    es: { ask: '¿Qué papeleo sigue abierto?', hint: 'Firmas, POD, BOL.' },
    kinds: ['verify', 'bols', 'changes', 'pod'],
  },
];

export const FINANCE_QUESTIONS: PlanQuestion[] = [
  {
    id: 'owed',
    ask: 'Who owes us?',
    hint: 'Overdue, and about to be.',
    es: { ask: '¿Quién nos debe?', hint: 'Vencido, y por vencer.' },
    kinds: ['invoices'],
  },
  {
    id: 'paying',
    ask: 'Who are we paying?',
    hint: 'Carriers and drivers due.',
    es: { ask: '¿A quién le pagamos?', hint: 'Transportistas y choferes por pagar.' },
    kinds: ['payments'],
  },
  {
    id: 'closes',
    ask: 'What closes this week?',
    hint: 'Month-end, reconciliations.',
    es: { ask: '¿Qué se cierra esta semana?', hint: 'Cierre de mes, conciliaciones.' },
    kinds: [],
  },
];

export const HR_QUESTIONS: PlanQuestion[] = [
  {
    id: 'conversation',
    ask: 'Who needs a conversation?',
    hint: 'Check-ins, returns, worries.',
    es: { ask: '¿Quién necesita una conversación?', hint: 'Seguimientos, regresos, preocupaciones.' },
    kinds: [],
  },
  {
    id: 'due',
    ask: 'What is due this week?',
    hint: 'Payroll, schedules, paperwork.',
    es: { ask: '¿Qué vence esta semana?', hint: 'Planilla, horarios, papeleo.' },
    kinds: ['timeOff', 'corrections', 'profile'],
  },
  {
    id: 'team',
    ask: 'How is the team doing?',
    hint: 'What people told you.',
    es: { ask: '¿Cómo está el equipo?', hint: 'Lo que la gente te contó.' },
    kinds: [],
  },
];

export const ADMIN_QUESTIONS: PlanQuestion[] = [
  {
    id: 'yes',
    ask: 'What is waiting on your yes?',
    hint: 'Approvals, terms, change orders.',
    es: { ask: '¿Qué está esperando tu sí?', hint: 'Aprobaciones, términos, órdenes de cambio.' },
    kinds: ['access', 'terms', 'changes', 'verify', 'profile'],
  },
  {
    id: 'blocked',
    ask: 'What will block someone else today?',
    hint: 'The thing other people need from you first.',
    es: { ask: '¿Qué bloqueará hoy a otra persona?', hint: 'Lo que otros necesitan primero de ti.' },
    kinds: ['reviews', 'bols'],
  },
  PROMISED,
];

export const INTERN_QUESTIONS: PlanQuestion[] = [
  {
    id: 'learn',
    ask: 'What will you learn today?',
    hint: 'A guide, a step on My journey.',
    es: { ask: '¿Qué vas a aprender hoy?', hint: 'Una guía, un paso de Mi recorrido.' },
    kinds: ['onboarding'],
  },
  {
    id: 'shadow',
    ask: 'Who can you shadow?',
    hint: 'Sit with a broker or dispatch for an hour.',
    es: { ask: '¿A quién puedes acompañar?', hint: 'Siéntate una hora con un broker o con despacho.' },
    kinds: [],
  },
  PROMISED,
];

/** Everybody else's questions. */
export const GENERAL_QUESTIONS: PlanQuestion[] = [
  {
    id: 'waiting',
    ask: 'Who is waiting on you?',
    hint: 'Answers, approvals, something you said you would send.',
    es: { ask: '¿Quién está esperando algo de ti?', hint: 'Respuestas, aprobaciones, algo que dijiste que enviarías.' },
    kinds: [],
  },
  {
    id: 'blocked',
    ask: 'What will block someone else if it waits?',
    hint: 'The thing other people need from you first.',
    es: { ask: '¿Qué bloqueará a otra persona si espera?', hint: 'Lo que otros necesitan primero de ti.' },
    kinds: [],
  },
  {
    id: 'promised',
    ask: 'What did you promise someone?',
    hint: 'The easy thing to forget.',
    es: { ask: '¿Qué le prometiste a alguien?', hint: 'Lo fácil de olvidar.' },
    kinds: [],
  },
];

export const MANAGER_QUESTIONS: PlanQuestion[] = [
  {
    id: 'help',
    ask: 'Who on your team needs help today?',
    hint: 'A stuck load, a quiet week, a new broker.',
    es: { ask: '¿Quién de tu equipo necesita ayuda hoy?', hint: 'Una carga atorada, una semana floja, un broker nuevo.' },
    kinds: ['teamPlans', 'access'],
  },
  {
    id: 'unblock',
    ask: 'Which deal can you unblock?',
    hint: 'A quote, a price, a client who needs the manager.',
    es: { ask: '¿Qué negocio puedes destrabar?', hint: 'Una cotización, un precio, un cliente que necesita al gerente.' },
    kinds: ['quote'],
  },
  ...BROKER_QUESTIONS.filter((q) => q.id === 'new-business'),
  PROMISED,
];

/**
 * Which questions somebody is asked: the first role that fits, in this
 * order. A person with several roles gets the one closest to their day — a
 * Sales Manager is a broker too but leads first; dispatch comes before admin
 * because an admin who also dispatches is dispatching.
 */
export interface PlanRoles {
  isDispatcher?: boolean; isFinance?: boolean; isHr?: boolean; isSalesManager?: boolean;
  isAdmin?: boolean; isIntern?: boolean; broker: boolean;
}

/** The one role the pop-up plans for: the first that fits, in the order above. */
export type PlanRole = 'dispatch' | 'finance' | 'hr' | 'manager' | 'admin' | 'intern' | 'broker' | 'general';

export function planRoleOf(roles: PlanRoles): PlanRole {
  if (roles.isDispatcher) return 'dispatch';
  if (roles.isFinance) return 'finance';
  if (roles.isHr) return 'hr';
  if (roles.isSalesManager) return 'manager';
  if (roles.isAdmin) return 'admin';
  if (roles.isIntern) return 'intern';
  return roles.broker ? 'broker' : 'general';
}

const QUESTIONS_BY_ROLE: Record<PlanRole, PlanQuestion[]> = {
  dispatch: DISPATCH_QUESTIONS, finance: FINANCE_QUESTIONS, hr: HR_QUESTIONS, manager: MANAGER_QUESTIONS,
  admin: ADMIN_QUESTIONS, intern: INTERN_QUESTIONS, broker: BROKER_QUESTIONS, general: GENERAL_QUESTIONS,
};

export function questionsFor(roles: PlanRoles): PlanQuestion[] {
  return QUESTIONS_BY_ROLE[planRoleOf(roles)];
}

/**
 * What Today's 3 are *for*, said at the top of the pop-up — per role
 * (2026-12-01). The first wording was a broker's ("find clients, move loads or
 * bring in revenue") shown to HR and finance too, who then had to translate
 * it into their own day. The English is the key the Spanish dictionary looks
 * up (es-planner.ts), so a reworded line needs its entry reworded too.
 */
export const TODAYS_THREE_WHY: Record<PlanRole, string> = {
  broker: 'The three things today that find clients, move loads or bring in revenue.',
  manager: 'The three things today that help your team sell: a broker to unblock, a deal to push, new business of your own.',
  dispatch: 'The three things today that keep loads moving: the pickups, deliveries and paperwork that would hold someone up if they waited.',
  finance: 'The three things today that bring money in or pay it out on time: invoices, collections, carrier and driver payments.',
  hr: 'The three things today that look after people: requests to decide, conversations to have, deadlines payroll and schedules depend on.',
  admin: 'The three things today only you can decide or unblock, so nobody else is left waiting on you.',
  intern: 'The three things today that help you learn the job: a guide, a step on My journey, an hour beside someone who does it.',
  general: 'The three things today that matter most to your work and to the people waiting on you.',
};

/** Said after the role's line, the same for everybody. */
export const TODAYS_THREE_TAIL =
  'Choosing them first protects time for them. They go to the top of your Today tab and get the first free times on your calendar, before calls and requests fill the day.';

/** How long each thing is given when the pop-up places it on the day, unless changed. */
export const PLAN_ITEM_MINUTES = 30;

/** The lengths the times step offers per item (2026-12-01): a 5-minute email and a 2-hour carrier search are not the same half hour. */
export const PLAN_ITEM_LENGTHS = [15, 30, 45, 60, 90, 120] as const;

/**
 * Where Today's 3 go on the day. `first`: the first free time from now, which
 * is what it always did. `afternoon`: from AFTERNOON_FROM, for somebody whose
 * mornings go to calls and wants the three in a quieter stretch — anything
 * else planned still takes the first free time. Per browser, like the focus
 * timer: it is how somebody likes to work, not a rule anybody else reads.
 */
export type FocusPlacement = 'first' | 'afternoon';
export const AFTERNOON_FROM = '13:00';
export const FOCUS_PLACEMENT_KEY = 'ttms.plan.focusAt';

// ── How recent days went (2026-12-01) ─────────────────────────────────────────

/**
 * One past working day, as the list remembers it: tasks dated that day and
 * how they ended. A task moved on from it counts as not finished *that* day —
 * which is the honest reading when the question is "do I plan more than I
 * finish?". Planning slots and invitations are left out: they are not the
 * work being planned.
 */
export interface PastDay {
  date: string;
  total: number;
  done: number;
  moved: number;
}

/** How far back to look for days with something planned on them. */
export const RECENT_DAYS_LOOKBACK = 14;

/** The last `count` days before today with at least one task on them, newest first. */
export function recentDays(tasks: PersonalTask[], today: string, count = 3): PastDay[] {
  const from = plusDays(today, -RECENT_DAYS_LOOKBACK);
  const by = new Map<string, PastDay>();
  for (const t of tasks) {
    if (t.kind !== 'task' || t.planning || t.invitedBy || t.fromHistory || !t.date || t.date >= today || t.date < from) continue;
    const d = by.get(t.date) ?? { date: t.date, total: 0, done: 0, moved: 0 };
    d.total += 1;
    if (t.status === 'done' && t.outcome !== 'notdone' && t.outcome !== 'rescheduled') d.done += 1;
    if (t.outcome === 'rescheduled') d.moved += 1;
    by.set(t.date, d);
  }
  return [...by.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, count);
}

/**
 * Whether somebody has been planning more than they finish: three recent days,
 * each with at least `OVERPLAN_MIN_TASKS` on it and under `OVERPLAN_RATIO` of
 * them finished. Answers how many they typically finish, which is the number
 * the pop-up suggests aiming at. A gentle line, never a block: a heavy day
 * now and then is normal; three in a row is a habit worth seeing.
 */
export const OVERPLAN_MIN_TASKS = 4;
export const OVERPLAN_RATIO = 0.6;

export function overPlanning(days: PastDay[]): { typical: number } | null {
  if (days.length < 3) return null;
  if (!days.every((d) => d.total >= OVERPLAN_MIN_TASKS && d.done / d.total < OVERPLAN_RATIO)) return null;
  return { typical: Math.max(1, Math.round(days.reduce((n, d) => n + d.done, 0) / days.length)) };
}

function plusDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// ── Where a task already is (2026-11-30) ─────────────────────────────────────

/**
 * Asked for after the pop-up moved a past "Review my plan for today" onto
 * today beside today's own one, and picked a task already booked at 7:05 into
 * a fresh half hour. A task the pop-up offers is somewhere already, and what
 * putting it in today's plan should do depends on where:
 *
 * - `today`   — already on today. It stays as it is; a booked time is shown,
 *               never re-placed.
 * - `earlier` — left open on a day that has gone. Rescheduled (the record
 *               stays on its day, marked Rescheduled, and a copy carries on
 *               today with its steps and their progress), or copied.
 * - `later`   — planned for a day still to come. Moved, or copied.
 * - `undated` — no planned day, only a deadline. Given today.
 */
export type PlanSituation = 'today' | 'earlier' | 'later' | 'undated';

export function planSituation(t: Pick<PersonalTask, 'date'>, today: string): PlanSituation {
  if (!t.date) return 'undated';
  if (t.date === today) return 'today';
  return t.date < today ? 'earlier' : 'later';
}

/**
 * What planning it for today does to it. A copy leaves the original exactly
 * where it is — open, on its own day — which is the point of choosing one.
 */
export type PlanHandling = 'keep' | 'reschedule' | 'move' | 'copySteps' | 'copyBare';

/** The choices offered for a task in this situation, the default first. */
export function handlingsFor(situation: PlanSituation, hasSteps: boolean): PlanHandling[] {
  // Without steps the two copies are the same copy: offer it once.
  const copies: PlanHandling[] = hasSteps ? ['copySteps', 'copyBare'] : ['copyBare'];
  switch (situation) {
    case 'today': return ['keep'];
    case 'earlier': return ['reschedule', ...copies];
    case 'later': return ['move', ...copies];
    case 'undated': return ['move'];
  }
}

export const PLAN_HANDLING_LABEL: Record<PlanHandling, string> = {
  keep: 'Keep as it is',
  reschedule: 'Reschedule to today',
  move: 'Move to today',
  copySteps: 'Copy with its steps',
  copyBare: 'Copy without steps',
};

/**
 * The starting values for a copy of `t` planned for today: what it says,
 * never how far it got (`duplicateInput()`), as a one-off — copying one date
 * of a repeating task must not start a second series beside it. A deadline
 * already gone is left behind, or the copy would be late the moment it was
 * made.
 */
export function copyForToday(t: PersonalTask, today: string, withSteps: boolean): PersonalTaskInput {
  const base = duplicateInput(t);
  const keepDue = !!t.dueDate && t.dueDate >= today;
  return {
    ...base,
    kind: 'task',
    status: 'todo',
    date: today,
    time: null,
    endTime: null,
    dueDate: keepDue ? t.dueDate : null,
    dueTime: keepDue ? t.dueTime : null,
    repeat: 'none',
    repeatWeekday: null,
    repeatNths: [],
    repeatUntil: null,
    workFor: null,
    steps: withSteps ? base.steps : [],
  };
}

/** How far a task's steps have got, for the line under it: "3 steps · 1 done". */
export function stepsLine(t: Pick<PersonalTask, 'steps'>): string {
  const n = t.steps.length;
  if (!n) return '';
  const done = t.steps.filter((s) => s.done).length;
  return `${n} ${n === 1 ? 'step' : 'steps'}${done ? ` · ${done} done` : ''}`;
}

/**
 * The same task on different days: "Review my plan for today", "Plan for
 * tomorrow", a weekly report. Each copy belongs to its own day, so a copy
 * left open yesterday is not work to move onto today — it is a day to say
 * Done or Not done about — and what today needs is today's own copy.
 *
 * Grouped by the planning slot it is (`planning`) when it is one, and
 * otherwise by its title, spelled the same. The title only *groups* what is
 * already on the list, so it can be drawn together; it never links anything
 * to the planning card, which still knows a slot only by `planning` (see
 * `canBePlanningSlot()`). "Add one for today" makes a planning slot only for
 * a group that is one.
 */
export interface DayBoundGroup {
  key: string;
  title: string;
  /** The planning slot every copy is, when the group is one. */
  planning: PlanningKind | null;
  /** Copies on today, done or not. */
  todays: PersonalTask[];
  /** Copies still open on days that have gone, newest first. */
  earlier: PersonalTask[];
  /** Every copy in the group, any day — so nothing else offers one of them as a task of its own. */
  ids: string[];
}

/** Lower case, single spaces, no closing full stop — so "Plan for tomorrow." is "plan for tomorrow". */
export function titleKey(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!]+$/, '');
}

/**
 * Every group of copies on two or more days, and every planning slot. A task
 * closed as Rescheduled is the record a move left behind, not another day's
 * copy, so it never makes a group on its own.
 */
export function dayBoundGroups(tasks: PersonalTask[], today: string): DayBoundGroup[] {
  const by = new Map<string, PersonalTask[]>();
  for (const t of tasks) {
    if (!t.date || t.archived || t.fromHistory || t.invitedBy) continue;
    if (t.kind !== 'task' && !t.planning) continue;
    if (t.kind === 'task' && t.outcome === 'rescheduled') continue;
    const key = t.planning ? `p:${t.planning}` : `t:${titleKey(t.title)}`;
    by.set(key, [...(by.get(key) ?? []), t]);
  }
  const out: DayBoundGroup[] = [];
  for (const [key, list] of by) {
    const planning = list.find((t) => t.planning)?.planning ?? null;
    if (!planning && new Set(list.map((t) => t.date)).size < 2) continue;
    const onToday = (t: PersonalTask) => (t.kind === 'event' ? occursOn(t, today) : t.date === today);
    const todays = list.filter(onToday);
    const earlier = list
      .filter((t) => t.kind === 'task' && t.status !== 'done' && !!t.date && t.date < today)
      .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
    // The newest copy names the group, so a renamed slot reads as it is now.
    const newest = [...list].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))[0];
    out.push({ key, title: newest.title, planning, todays, earlier, ids: list.map((t) => t.id) });
  }
  return out;
}

/**
 * The one exception to "a day-bound copy is never moved": the monthly
 * planning slot. It plans a whole month, not a day, so missing its Friday is
 * not missing it — it can be done any day that is still in the month it sits
 * in. Past that month the next month's slot is the one that matters, so a move
 * there is refused (here for the buttons, and in the reschedule route).
 * Daily and weekly slots keep the rule: each day or week has its own copy.
 */
export function mayMoveDayBound(t: Pick<PersonalTask, 'planning' | 'date'>, to: string): boolean {
  return t.planning === 'monthly' && !!t.date && to.slice(0, 7) === t.date.slice(0, 7);
}

/**
 * Whether a group's card offers "Add one for today". Only the two daily
 * planning slots and same-title tasks are "one a day"; a week's or a month's
 * plan covers a period, so a missing one today is nothing missing. The
 * morning review is not offered once the morning is over (the planning
 * card's own MORNING_ASK_UNTIL).
 */
export function offersAddToday(group: DayBoundGroup, nowTime: string, morningUntil: string): boolean {
  if (group.todays.length) return false;
  if (group.planning === 'weekly' || group.planning === 'monthly') return false;
  if (group.planning === 'morning' && nowTime >= morningUntil) return false;
  return true;
}

/** The open task with this title nearest today — today's, then the next one ahead, then the latest behind. */
export function sameTitleTask(tasks: PersonalTask[], title: string, today: string): PersonalTask | null {
  const key = titleKey(title);
  const open = tasks.filter((t) => t.kind === 'task' && t.status !== 'done' && !t.archived && !t.invitedBy && titleKey(t.title) === key);
  const rank = (t: PersonalTask) => {
    const s = planSituation(t, today);
    return s === 'today' ? 0 : s === 'later' ? 1 : s === 'undated' ? 2 : 3;
  };
  return open.sort((a, b) => rank(a) - rank(b)
    || (rank(a) === 3 ? (b.date ?? '').localeCompare(a.date ?? '') : (a.date ?? '').localeCompare(b.date ?? '')))[0] ?? null;
}

/** How far ahead "Coming up" looks for tasks that could be brought forward. */
export const COMING_UP_DAYS = 14;
/** And at most how many it lists. */
export const MAX_COMING_UP = 8;

/** Fired by anything that changes the day's plan, so the bar and the pop-up re-read it. */
export const DAILY_PLAN_CHANGED_EVENT = 'ttms:daily-plan-changed';

/** Fired to open the pop-up on purpose (the bar's "Plan now", the 10:00 link). */
export const DAILY_PLAN_OPEN_EVENT = 'ttms:daily-plan-open';

/** `?plan=1` on any dashboard address opens the pop-up — what the 10:00 line links to. */
export const PLAN_NOW_PARAM = 'plan';
