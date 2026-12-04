'use client';

import { auth } from './firebase';
import type { DatPost, DatPostDetails, DatPostRow, PreviousPost } from '@/types/datPost';

/** DAT post requests from the browser. See src/types/datPost.ts. */

async function authHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Not signed in');
  return { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' };
}

async function unwrap<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

export interface DatPostState {
  post: DatPost | null;
  draft: DatPostDetails | null;
  previous: PreviousPost[];
  isDispatch: boolean;
  mayAsk: boolean;
  covered: boolean;
  /** YYYY-MM-DD, office time — for "pickup date passed". */
  today: string;
}

export async function getDatPost(orderId: string): Promise<DatPostState> {
  return unwrap(await fetch(`/api/orders/${orderId}/dat-post`, { headers: await authHeaders() }));
}

export type DatAction =
  | { action: 'ask'; details: DatPostDetails; note?: string; alreadyPosted?: boolean }
  | { action: 'raise'; amount: number }
  | { action: 'take_down'; note?: string }
  | { action: 'still_needed' }
  | { action: 'posted'; types: string[] }
  | { action: 'removed' }
  | { action: 'need_info'; note: string };

export async function datPostAction(orderId: string, body: DatAction): Promise<{ post: DatPost; covered: boolean }> {
  return unwrap(await fetch(`/api/orders/${orderId}/dat-post`, {
    method: 'POST', headers: await authHeaders(), body: JSON.stringify(body),
  }));
}

export async function listDatPosts(): Promise<{ rows: DatPostRow[]; isDispatch: boolean }> {
  return unwrap(await fetch('/api/dat-posts', { headers: await authHeaders() }));
}
