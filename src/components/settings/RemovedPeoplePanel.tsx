'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { listRemovedUsers, restoreRemovedUser } from '@/lib/allowedUsers';
import { downloadCsv, toCsv } from '@/lib/csv';
import { OTHER_PHONE_COLUMN, PHONE_LABEL, otherPhone } from '@/lib/phone';
import { useDateFormatters } from '@/lib/useDateFormatters';
import { isRestored, removedUserName, removedUserRoles } from '@/types/removedUser';
import type { RemovedUser } from '@/types/removedUser';
import type { Site } from '@/types/site';
import type { Team } from '@/types/team';
import { UserAvatar } from './UserAvatar';
import AbilityList from './AbilityList';
import { ConfirmDialog, EmptyState, Loading, SettingsCard } from './kit/ui';
import { effectivePermissions } from '@/types/permission';

/**
 * The removal log — who was taken off the system, when, and by whom.
 *
 * It has a page of its own now (Settings → Removed people), so it loads when
 * that page is opened and at no other time.
 *
 * Putting somebody back shows what comes back first — their roles, what those
 * let them do, any extra permissions, their site and team — because restoring
 * an admin hands back the whole system, and the confirm box is the last place
 * to notice that.
 */

/** `YYYY-MM-DD HH:mm` for the CSV, which Excel parses as a real datetime. */
function csvWhen(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
         `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function RemovedPeoplePanel({
  sites,
  teams,
  onRestored,
}: {
  sites: Site[];
  teams: Team[];
  /**
   * Called after somebody is put back, so the access list above this panel
   * shows them again without a reload. The panel cannot refresh that list
   * itself — it does not own it.
   */
  onRestored: () => void;
}) {
  const { formatCalendarDate, formatDateTime } = useDateFormatters();
  /** `null` when the row predates the field or the write never landed. */
  const formatWhen = (iso: string | null) => formatDateTime(iso, 'date unknown');

  const [users, setUsers]         = useState<RemovedUser[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading]     = useState(false);
  const [error, setError]         = useState('');
  /** The removal id currently being put back, so only its button spins. */
  const [restoring, setRestoring] = useState<string | null>(null);
  /**
   * A restore that would not go through. Kept apart from `error`, which means
   * "the log itself could not be read" and replaces the whole panel with a
   * retry — a failed restore must not take the list it happened in off screen.
   */
  const [restoreError, setRestoreError] = useState('');
  /** The row whose "what comes back" box is open. */
  const [asking, setAsking] = useState<RemovedUser | null>(null);

  const siteName = (id: string | null | undefined) =>
    sites.find((s) => s.id === id)?.name ?? null;
  // A team deleted after the person was removed resolves to nothing, which is
  // the honest answer — the archive keeps the id, not a name that may have
  // been renamed since.
  const teamName = (id: string | null | undefined) =>
    teams.find((t) => t.id === id)?.name ?? null;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await listRemovedUsers();
      setUsers(data.users);
      setTruncated(data.truncated);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the removal log.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  /**
   * Put one person back from their removal record.
   *
   * Confirmed in words rather than with a bare "are you sure": restoring hands
   * somebody the roles they had, which on an admin is the whole system, and
   * the dialog is the last place to notice that before it happens.
   *
   * The row is updated in place rather than dropped from the list. A restore
   * does not undo the removal — it is another thing that happened, and the log
   * says both.
   */
  async function handleRestore(u: RemovedUser) {
    setAsking(null);
    setRestoring(u.id);
    setRestoreError('');
    try {
      await restoreRemovedUser(u.id);
      // Marked here as well as on the server, so the button turns into
      // "restored" without a second round trip for the whole log.
      setUsers((prev) =>
        (prev ?? []).map((row) =>
          row.id === u.id ? { ...row, restoredAt: new Date().toISOString() } : row,
        ),
      );
      onRestored();
    } catch (e) {
      setRestoreError(e instanceof Error ? e.message : 'Could not put them back.');
    } finally {
      setRestoring(null);
    }
  }

  function handleExport() {
    if (!users) return;

    const header = [
      'Name', 'Full legal name', 'Email', 'Personal email', PHONE_LABEL.US,
      OTHER_PHONE_COLUMN.US, PHONE_LABEL.GT, PHONE_LABEL.MX, PHONE_LABEL.GB, 'Extension', 'Site', 'Team',
      'Date of birth', 'Start date',
      'Roles held',
      'Was suspended', 'Added', 'Added by', 'Last sign-in', 'Removed', 'Removed by',
      'Put back', 'Put back by',
    ];

    const rows = users.map((u) => {
      const roles = removedUserRoles(u);
      // A column per country, matching the main export — the archive is read
      // back the same way, by a person looking for one number.
      const other = otherPhone(u);
      return [
        removedUserName(u),
        u.legalName ?? '',
        u.email,
        u.personalEmail ?? '',
        u.phone ?? '',
        other.region === 'US' ? other.value : '',
        other.region === 'GT' ? other.value : '',
        other.region === 'MX' ? other.value : '',
        other.region === 'GB' ? other.value : '',
        u.extension ?? '',
        siteName(u.siteId) ?? '',
        teamName(u.teamId) ?? '',
        u.dateOfBirth ?? '',
        u.startDate ?? '',
        // Same convention as the main export: Broker is the absence of the
        // others, so it is spelled out rather than left blank.
        roles.length > 0 ? roles.join(', ') : 'Broker',
        u.wasSuspended ? 'Yes' : 'No',
        csvWhen(u.invitedAt),
        u.invitedBy ?? '',
        csvWhen(u.lastLoginAt),
        csvWhen(u.removedAt),
        u.removedBy,
        // Blank on a removal that still stands, which is what a reader
        // scanning the column is looking for.
        csvWhen(u.restoredAt ?? null),
        u.restoredBy ?? '',
      ];
    });

    const stamp = new Date().toISOString().slice(0, 10);
    downloadCsv(`removed-people-${stamp}.csv`, toCsv([header, ...rows]));
  }

  return (
    <SettingsCard
      padded={false}
      description="Removing someone deletes their entry — this log is the only record that they were ever here, and the one place to put them back with everything they had."
      aside={
        users !== null ? (
          <span className="text-sm font-semibold tabular-nums text-gray-600">
            {users.length}
            {truncated && '+'}
          </span>
        ) : null
      }
    >
      {loading ? (
        <Loading />
      ) : error ? (
        <div className="py-12 text-center">
          <p className="text-sm text-gray-500">{error}</p>
          <button data-es
            onClick={load}
            className="mt-3 text-xs font-medium text-brand-700 hover:text-brand-800 underline"
          >
            Try again
          </button>
        </div>
      ) : !users || users.length === 0 ? (
        <EmptyState art="people" title="Nobody has been removed yet" />
      ) : (
        <>
          <div className="px-6 py-3 bg-gray-50 border-b border-gray-100 flex items-center justify-between gap-3 flex-wrap">
            <p className="text-xs text-gray-500">
              {users.length} removal{users.length === 1 ? '' : 's'}, newest first
              {truncated && (
                <span className="ml-2 text-amber-600">
                  · only the most recent {users.length} are shown
                </span>
              )}
            </p>
            <button data-es
              onClick={handleExport}
              title="Download the removal log as a CSV that opens in Excel"
              className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 transition"
            >
              <Download size={13} />
              Export CSV
            </button>
          </div>

          {/* Two entries abreast from lg up. A removal is a short record —
              a name and a date — so a single column left most of the width
              empty and made a long log longer to scroll than it needs to
              be. The separators are drawn per entry rather than with
              divide-y, which only knows about rows: border-t on every
              entry except the two that make up the first row, and a left
              edge on the right-hand column. Below lg it is one column
              again and the same rules draw the same list as before. */}
          {restoreError && (
            <p className="border-b border-red-100 bg-red-50 px-6 py-2.5 text-xs text-red-700">
              {restoreError}
            </p>
          )}

          <ul className="grid lg:grid-cols-2">
            {users.map((u) => {
              const roles = removedUserRoles(u);
              const name  = removedUserName(u);
              const back  = isRestored(u);
              return (
                <li
                  key={u.id}
                  className="px-6 py-4 border-t border-gray-100 first:border-t-0 lg:[&:nth-child(2)]:border-t-0 lg:even:border-l lg:even:border-gray-100"
                >
                  <div className="flex items-start justify-between gap-4">
                    {/* The photo survives the removal — see RemovedUser.photoPath.
                        Greyed unless they have been put back, because this is a
                        record of somebody who is gone and a full-colour face
                        among the live cards above reads as though they are not.
                        Rows archived before the photo was kept fall back to the
                        initial, exactly as they did before. */}
                    <UserAvatar
                      photoPath={u.photoPath}
                      fallback={name.charAt(0).toUpperCase()}
                      muted={!back}
                      size={40}
                      expandable
                      name={name}
                    />

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-gray-700 truncate">{name}</p>
                      {name !== u.email && (
                        <p className="text-xs text-gray-500 truncate">{u.email}</p>
                      )}

                      <p className="text-xs text-gray-500 truncate">
                        {[
                          roles.length > 0 ? roles.join(', ') : 'Broker',
                          siteName(u.siteId),
                          teamName(u.teamId) ? `Team ${teamName(u.teamId)}` : null,
                          u.extension ? `ext. ${u.extension}` : null,
                          u.phone ? `US ${u.phone}` : null,
                          otherPhone(u).value
                            ? `${otherPhone(u).region} ${otherPhone(u).value}`
                            : null,
                        ].filter(Boolean).join(' · ')}
                      </p>

                      {/* Kept because they are what an admin needs if the
                          removal turns out to have been a mistake and the
                          person has to be set up again. */}
                      {(u.personalEmail || u.legalName || u.startDate || u.dateOfBirth) && (
                        <p className="text-xs text-gray-500 truncate">
                          {[
                            u.legalName ? `legally ${u.legalName}` : null,
                            u.personalEmail,
                            u.startDate ? `started ${formatCalendarDate(u.startDate)}` : null,
                            u.dateOfBirth ? `b. ${formatCalendarDate(u.dateOfBirth)}` : null,
                          ].filter(Boolean).join(' · ')}
                        </p>
                      )}

                      <p className="text-[11px] text-gray-400 mt-1">
                        Added {formatWhen(u.invitedAt)}
                        {u.invitedBy ? ` by ${u.invitedBy}` : ''}
                        {u.uid === null && ' · never signed in'}
                      </p>
                    </div>

                    <div className="text-right flex-shrink-0">
                      <p className="text-xs font-medium text-red-600">
                        Removed {formatWhen(u.removedAt)}
                      </p>
                      <p className="text-[11px] text-gray-400 mt-0.5 break-all">
                        by {u.removedBy}
                      </p>
                      {u.wasSuspended && (
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          was suspended first
                        </p>
                      )}

                      {/* Either the button or what happened to it. A row that
                          has been put back keeps saying so rather than going
                          quiet, so the log reads as a sequence: removed on the
                          3rd, back on the 5th. */}
                      {back ? (
                        <p className="mt-2 text-[11px] font-medium text-green-700">
                          Put back {formatWhen(u.restoredAt ?? null)}
                          {u.restoredBy ? ` by ${u.restoredBy}` : ''}
                        </p>
                      ) : (
                        <button
                          onClick={() => setAsking(u)}
                          disabled={restoring !== null}
                          title={`Put ${name} back with the roles and details they had`}
                          className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-medium text-gray-600 transition hover:border-green-200 hover:bg-green-50 hover:text-green-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <RotateCcw size={12} />
                          {restoring === u.id ? 'Putting back…' : 'Put back'}
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {asking && (
        <RestoreDialog
          user={asking}
          siteName={siteName(asking.siteId)}
          teamName={teamName(asking.teamId)}
          busy={restoring === asking.id}
          onCancel={() => setAsking(null)}
          onConfirm={() => void handleRestore(asking)}
        />
      )}
    </SettingsCard>
  );
}

/** "What comes back", before anything does. */
function RestoreDialog({
  user, siteName, teamName, busy, onCancel, onConfirm,
}: {
  user: RemovedUser;
  siteName: string | null;
  teamName: string | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const roles = removedUserRoles(user);
  const held = useMemo(() => new Set(effectivePermissions(user, user.grantedPermissions ?? [])), [user]);
  const extras = (user.grantedPermissions ?? []).length;
  return (
    <ConfirmDialog
      open
      title={`Put ${removedUserName(user)} back?`}
      body="They can sign in as soon as you say yes, with everything below exactly as it was when they were removed."
      confirmLabel="Put them back"
      busy={busy}
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-gray-500">Roles</dt>
        <dd className="font-medium text-gray-900">{roles.length ? roles.join(', ') : 'Broker'}</dd>
        <dt className="text-gray-500">Extra permissions</dt>
        <dd className="text-gray-900">{extras ? `${extras} given one at a time` : 'None'}</dd>
        <dt className="text-gray-500">Site</dt>
        <dd className="text-gray-900">{siteName ?? '—'}</dd>
        <dt className="text-gray-500">Team</dt>
        <dd className="text-gray-900">{teamName ?? '—'}</dd>
        <dt className="text-gray-500">Details and photo</dt>
        <dd className="text-gray-900">As they were</dd>
      </dl>
      <div className="mt-4 max-h-64 overflow-y-auto rounded-lg border border-gray-200 p-3">
        <AbilityList held={held} who={removedUserName(user)} compact />
      </div>
    </ConfirmDialog>
  );
}
