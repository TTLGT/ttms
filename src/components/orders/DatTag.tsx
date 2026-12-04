'use client';

import { Megaphone } from 'lucide-react';
import { isCovered, summaryTag, type DatPostSummary } from '@/types/datPost';

/**
 * "On DAT · RGN, SD · $6,000" under a load's status, on the Orders list and
 * the load's header — so nobody has to ask in the chat whether it is posted.
 * Read off the order's `datPost` mirror; draws nothing when it is not on DAT.
 * A link to the card when `href` is given.
 */
export default function DatTag({ summary, order, href }: {
  summary: DatPostSummary | null | undefined;
  order: { carrierId?: unknown; status?: unknown };
  href?: string;
}) {
  const tag = summaryTag(summary, isCovered(order));
  if (!tag) return null;
  const tone = tag.tone === 'green' ? 'bg-green-50 text-green-700 border-green-200'
    : tag.tone === 'red' ? 'bg-red-50 text-red-700 border-red-200'
    : 'bg-amber-50 text-amber-700 border-amber-200';
  const cls = `inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone}`;
  const body = <><Megaphone className="h-3 w-3" />{tag.text}</>;
  return href ? <a href={href} className={`${cls} hover:underline`}>{body}</a> : <span className={cls}>{body}</span>;
}
