import { NextRequest, NextResponse } from 'next/server';
import { AdminAuthError, requireCompanyUser } from '@/lib/firebase-admin';
import { GameOptionRefused, setGameOptions } from '@/lib/taskGameServer';
import { isCosmeticId, isGameRules, isGameTheme } from '@/types/taskGame';
import { sellsLoads } from '@/types/salesDay';

/**
 * Game mode on or off, Gentle or Hard, and which theme its level titles come from — the
 * caller's own, keyed on the uid off the ID token. See src/types/taskGame.ts.
 *
 * XP itself is never written from here. It moves only as a side effect of
 * saving a task, so there is no request that can simply set it.
 */
export async function PUT(req: NextRequest) {
  try {
    const { uid, email, entry } = await requireCompanyUser(req);
    const body = await req.json().catch(() => ({}));
    const game = await setGameOptions(uid, email, sellsLoads(entry), {
      enabled: typeof body?.enabled === 'boolean' ? body.enabled : undefined,
      theme: isGameTheme(body?.theme) ? body.theme : undefined,
      rules: isGameRules(body?.rules) ? body.rules : undefined,
      // A mission id to swap for another of its kind (G2). Only an id; the engine decides what comes back.
      swap: typeof body?.swap === 'string' && /^[a-z0-9_]{1,40}$/.test(body.swap) ? body.swap : undefined,
      // Show or hide one collection item (G3) — drawing only.
      cosmetic: isCosmeticId(body?.cosmetic?.id) && typeof body?.cosmetic?.on === 'boolean'
        ? { id: body.cosmetic.id, on: body.cosmetic.on } : undefined,
    });
    return NextResponse.json({ game });
  } catch (e) {
    if (e instanceof GameOptionRefused) return NextResponse.json({ error: e.message }, { status: 409 });
    if (e instanceof AdminAuthError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    throw e;
  }
}
