import { adminDb } from './firebase-admin';
import { TEAMS_COLLECTION } from './accessControl';
import { loadOverrides, loadPeople, loadSchedules, scheduleFor } from './attendanceServer';
import { NO_TEAM_YET, TeamPlansRefused, teamPlanViewer, viewerSees } from './dayPlansServer';
import { officeToday } from '@/types/celebration';
import {
  STANDARD_SCHEDULE, TIME_OFF_COLLECTION, datesBetween, weekdayOf, type TimeOffRequest,
} from '@/types/attendance';
import { observedHolidaysInYear } from '@/types/holidays';
import {
  DAY_PLANS_COLLECTION, isPlanMonth, type PlanRatePerson, type PlanRateReply,
} from '@/types/dayPlan';

/**
 * The month report on Team plans: for each person the viewer may see, how
 * many of their working days that month had a plan shared. See
 * `PlanRatePerson` in src/types/dayPlan.ts for what it counts and why it
 * says "shared" rather than "planned".
 *
 * Reads: the allowlist, schedules, holiday overrides, time off that is
 * approved or pending, teams, and the month's `dayPlans` in one single-field
 * range — a few hundred documents for the whole company. Nothing stored.
 * Never reads anybody's task list.
 */
export async function planRateMonth(req: Request, month: string): Promise<PlanRateReply> {
  const viewer = await teamPlanViewer(req);
  if (!isPlanMonth(month)) throw new TeamPlansRefused('Pick a month.', 400);

  const today = officeToday();
  const first = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const through = first > today ? null : last < today ? last : today;

  const [people, schedules, overrides, timeOffSnap, teamsSnap, plansSnap] = await Promise.all([
    loadPeople(),
    loadSchedules(),
    loadOverrides(),
    // Pending counts as off, as it does for the pop-up: on those days it
    // did not ask, so nobody should be marked down for not answering.
    adminDb.collection(TIME_OFF_COLLECTION).where('status', 'in', ['approved', 'pending']).get(),
    adminDb.collection(TEAMS_COLLECTION).get(),
    through
      ? adminDb.collection(DAY_PLANS_COLLECTION).where('date', '>=', first).where('date', '<=', through).get()
      : null,
  ]);

  const visible = people.filter((p): p is typeof p & { uid: string } =>
    !!p.uid && !p.suspended && viewerSees(viewer, { uid: p.uid, email: p.email }));
  if (!viewer.seesAll && visible.every((p) => p.uid === viewer.uid)) {
    throw new TeamPlansRefused(NO_TEAM_YET, 403);
  }

  const shared = new Set<string>();
  for (const doc of plansSnap?.docs ?? []) {
    const d = doc.data();
    if (typeof d.uid === 'string' && typeof d.date === 'string') shared.add(`${d.uid}|${d.date}`);
  }

  const holidays = new Set(observedHolidaysInYear(y, overrides).map((h) => `${h.country}|${h.date}`));
  const timeOff = timeOffSnap.docs.map((d) => d.data() as TimeOffRequest);
  const dates = through ? datesBetween(first, through, 31) : [];

  const rows: PlanRatePerson[] = visible.map((p) => {
    const schedule = scheduleFor(p.email, schedules) ?? STANDARD_SCHEDULE;
    let workingDays = 0;
    let sharedDays = 0;
    const missed: string[] = [];
    for (const date of dates) {
      if (p.since && date < p.since) continue;
      if (!schedule.days[weekdayOf(date)]) continue;
      if (holidays.has(`${schedule.holidayCountry}|${date}`)) continue;
      if (timeOff.some((r) => r.email === p.email && r.from <= date && date <= r.to)) continue;
      const has = shared.has(`${p.uid}|${date}`);
      // Today is held against nobody until the day is over.
      if (date === today && !has) continue;
      workingDays++;
      if (has) sharedDays++;
      else missed.push(date);
    }
    return {
      uid: p.uid, email: p.email, name: p.name, teamId: p.teamId, photoPath: p.photoPath,
      workingDays, sharedDays, missed,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  const teamIds = new Set(rows.map((p) => p.teamId).filter(Boolean));
  return {
    month,
    through,
    today,
    people: rows,
    teams: teamsSnap.docs
      .filter((t) => teamIds.has(t.id))
      .map((t) => ({ id: t.id, name: String(t.data().name ?? '') }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}
