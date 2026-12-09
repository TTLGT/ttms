import { NextRequest, NextResponse } from 'next/server';
import { isCron } from '@/lib/cronAuth';
import { isTrimRun, runTaskReminders, trimTaskNotices } from '@/lib/personalTaskReminders';

/**
 * Reminders people set on their own tasks and events. Called by nothing but
 * the Vercel cron declared in vercel.json, every five minutes around the
 * clock — a reminder is for whenever somebody set it, not office hours, and a
 * run with nothing due costs one read.
 */

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  if (!isCron(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const run = await runTaskReminders();
  // Once a night (3am office time) the same run also clears reminder lines
  // older than two weeks. Its own try: a failed clean-up must not make the
  // reminders run look failed, and tomorrow's run tries again.
  let trimmed: { rooms: number; deleted: number } | { error: true } | null = null;
  if (isTrimRun()) {
    trimmed = await trimTaskNotices().catch((e) => {
      console.error('Task notice clean-up failed', e instanceof Error ? e.message : e);
      return { error: true as const };
    });
  }
  // Counts only. What people are being reminded about stays out of the log.
  return NextResponse.json({ ...run, trimmed });
}
