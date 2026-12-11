'use client';

import { DollarSign, Info } from 'lucide-react';
import { ACCESSORIALS, ACCESSORIAL_HELP, ACCESSORIAL_LABEL, isPaidService, type Accessorial } from '@/types/order';
import { Bi } from '@/components/spanish/Es';

/**
 * What the load needs beyond a truck and a driver, as tick boxes, in the
 * Freight section of the new and edit forms. The value is kept in catalog
 * order so a save never reads as a change merely because of the order in
 * which the boxes were ticked.
 *
 * Drawn in two groups: equipment the truck brings, and services somebody is
 * paid for (PAID_SERVICES), each of which opens a cost line in Price and
 * Terms. The grouping is display only — both print the same way.
 */
/**
 * An (i) beside an option that is easy to mix up with another — Pilot car and
 * Police escort — explaining it on hover, or on focus from the keyboard.
 * Nothing for any other option. Also drawn on the Price and Terms line.
 */
export function AccessorialHelp({ a }: { a: Accessorial }) {
  const help = ACCESSORIAL_HELP[a];
  if (!help) return null;
  return (
    <span className="group relative inline-flex" tabIndex={0} aria-label={help}>
      <Info className="h-3.5 w-3.5 text-gray-400 group-hover:text-brand-600 group-focus:text-brand-600" aria-hidden />
      <span role="tooltip"
        className="pointer-events-none absolute left-1/2 top-full z-20 mt-1.5 hidden w-64 -translate-x-1/2 rounded-lg border border-gray-200 bg-white p-2.5 text-xs font-normal leading-snug text-gray-700 shadow-lg group-hover:block group-focus:block">
        {help}
      </span>
    </span>
  );
}

export default function AccessorialsField({ value, onChange, locked = [] }: {
  value: Accessorial[];
  onChange: (v: Accessorial[]) => void;
  /**
   * Services the Loading and Unloading answers need — dockLinkedServices().
   * Drawn ticked and cannot be unticked here: the save would tick them again
   * (reconcileDockHelp()), so a box that let go would only mislead.
   */
  locked?: readonly Accessorial[];
}) {
  const toggle = (a: Accessorial) => {
    if (locked.includes(a)) return;
    const on = new Set(value);
    if (on.has(a)) on.delete(a); else on.add(a);
    onChange(ACCESSORIALS.filter((x) => on.has(x)));
  };
  const box = (a: Accessorial) => {
    const fixed = locked.includes(a);
    return (
      <label key={a} className="flex items-center gap-2 text-sm text-gray-700"
        title={fixed ? 'Needed for loading or unloading — change it in Loading and Unloading' : undefined}>
        <input type="checkbox" checked={fixed || value.includes(a)} disabled={fixed} onChange={() => toggle(a)}
          className="rounded border-gray-300 text-brand-600 focus:ring-brand-400" />
        {ACCESSORIAL_LABEL[a]}
        <AccessorialHelp a={a} />
        {fixed && <span data-es className="text-[11px] text-gray-500">(loading / unloading)</span>}
      </label>
    );
  };
  const grid = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1.5';

  return (
    <div className="border-t border-gray-100 pt-4 space-y-4">
      <div>
        <p data-es className="text-sm font-medium text-gray-700">Accessorials</p>
        <p className="text-xs text-gray-500 mb-2">
          <Bi>What the truck or the stops need for this load. Printed on the BOL, the client&apos;s SA and the carrier&apos;s
          Dispatch Sheet. Anything not listed goes in the special instructions.</Bi>
        </p>
        <div className={grid}>{ACCESSORIALS.filter((a) => !isPaidService(a)).map(box)}</div>
      </div>
      <div>
        <p data-es className="text-sm font-medium text-gray-700 flex items-center gap-1">
          <DollarSign className="w-3.5 h-3.5 text-gray-500" aria-hidden />
          Additional Services
        </p>
        <p className="text-xs text-gray-500 mb-2">
          <Bi>Services the client pays for on top of the move. Ticking one opens a line for its cost in Price and
          Terms, which is added to the Total Tariff. A service not listed can be added there by hand.</Bi>
        </p>
        <div className={grid}>{ACCESSORIALS.filter(isPaidService).map(box)}</div>
      </div>
    </div>
  );
}
