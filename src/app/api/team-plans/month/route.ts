import { NextRequest, NextResponse } from 'next/server';
import { AdminAuthError } from '@/lib/firebase-admin';
import { TeamPlansRefused } from '@/lib/dayPlansServer';
import { planRateMonth } from '@/lib/planRateServer';

/**
 * Team plans → Month: how many working days each person shared a plan for,
 * in one month. Guarded inside `planRateMonth()` by the same check as the
 * day view — `plans.viewAll`, or a Sales Manager for their own team.
 */
export async function GET(req: NextRequest) {
  try {
    const month = req.nextUrl.searchParams.get('month') ?? '';
    return NextResponse.json(await planRateMonth(req, month));
  } catch (e) {
    if (e instanceof AdminAuthError || e instanceof TeamPlansRefused) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    throw e;
  }
}
