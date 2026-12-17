import { NextRequest, NextResponse } from 'next/server';
import { FieldValue, adminDb, AdminAuthError, requirePermission, requireCompanyUser } from '@/lib/firebase-admin';
import { DEFAULT_APP_SETTINGS, isDateFormat, isLaneDistanceMode } from '@/types/appSettings';
import {
  DEFAULT_CELEBRATION_TEMPLATES,
  validateTemplate,
  type CelebrationTemplates,
} from '@/types/celebration';
import type { Permission } from '@/types/permission';
import { readClientPaymentMethods, readPaymentMethods, validateSideMethods } from '@/types/paymentMethod';
import { isIdleMinutes, isMaxDays, readSessionPolicy } from '@/types/sessionPolicy';
import { logSettingsChange } from '@/lib/settingsChangeServer';
import { AREA_LABEL, type SettingsArea } from '@/types/settingsChange';

const DOC = adminDb.collection('appSettings').doc('general');

/**
 * Company-wide settings. Readable by anyone with access — a broker's order
 * form has to know whether to show a lane distance — but writable only by an
 * admin, like every other collection that shapes how the app behaves.
 */
export async function GET(req: NextRequest) {
  try {
    await requireCompanyUser(req);
  } catch (e) {
    if (e instanceof AdminAuthError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const snap = await DOC.get();
  const stored = snap.exists ? snap.data() : null;

  return NextResponse.json({
    settings: {
      laneDistanceMode: isLaneDistanceMode(stored?.laneDistanceMode)
        ? stored.laneDistanceMode
        : DEFAULT_APP_SETTINGS.laneDistanceMode,
      dateFormat: isDateFormat(stored?.dateFormat)
        ? stored.dateFormat
        : DEFAULT_APP_SETTINGS.dateFormat,
      celebrations: typeof stored?.celebrations === 'boolean'
        ? stored.celebrations
        : DEFAULT_APP_SETTINGS.celebrations,
      // Per template, not all-or-nothing: an entry that somehow holds a good
      // birthday line and a bad anniversary one should keep the good half.
      celebrationTemplates: readTemplates(stored?.celebrationTemplates),
      clientPaymentMethods:  readClientPaymentMethods(stored?.clientPaymentMethods),
      carrierPaymentMethods: readPaymentMethods(stored?.carrierPaymentMethods),
      brokerFeeTermOptions:  readPaymentMethods(stored?.brokerFeeTermOptions),
      presence: typeof stored?.presence === 'boolean'
        ? stored.presence
        : DEFAULT_APP_SETTINGS.presence,
      reminderEmails: typeof stored?.reminderEmails === 'boolean'
        ? stored.reminderEmails
        : DEFAULT_APP_SETTINGS.reminderEmails,
      sessionPolicy: readSessionPolicy(stored?.sessionPolicy),
    },
    // Whether the Google Routes option can actually work, so the Settings page
    // can warn before an admin picks a mode that would silently do nothing.
    // Reports only that a key exists — never any part of its value.
    routesKeyConfigured: Boolean(process.env.GOOGLE_MAPS_API_KEY),
    // Which settings somebody has actually chosen, as opposed to running on
    // the default. Settings → Home uses it for "decide whether reminder
    // emails go out" — off by default and off by choice look the same
    // otherwise, and only one of them is a decision.
    chosen: stored ? Object.keys(DEFAULT_APP_SETTINGS).filter((k) => k in stored) : [],
  });
}

/**
 * Which keys in this document each permission may write.
 *
 * Several owners, not one. `settings.manage` is how the company works — lane
 * mileage, the date format; `celebrations.manage` is what the company says on
 * somebody's birthday, which is HR's and is deliberately not bundled with the
 * rest. An admin holds all of them, so nothing changes for them.
 *
 * Each entry is a list of permissions, any one of which will do. Lane mileage
 * and payment terms name a narrow permission beside `settings.manage` so
 * finance can own them without the rest of the tab; the broad one still
 * reaches them, so nobody granted it by hand lost anything in the split.
 *
 * The guard is per key rather than per request, so a body naming one of each
 * has to satisfy both. Nothing sends such a body today — each panel posts only
 * what it changed — but a request that could get one key in on the strength of
 * another is the kind of hole nobody finds by using the screen.
 */
const SETTING_OWNERS: { permission: readonly Permission[]; keys: string[] }[] = [
  { permission: ['settings.manage'],                        keys: ['dateFormat'] },
  { permission: ['settings.manage', 'laneDistance.manage'], keys: ['laneDistanceMode'] },
  { permission: ['settings.manage', 'paymentTerms.manage'], keys: ['clientPaymentMethods', 'carrierPaymentMethods', 'brokerFeeTermOptions'] },
  { permission: ['celebrations.manage'],                    keys: ['celebrations', 'celebrationTemplates'] },
  { permission: ['settings.manage', 'presence.manage'],     keys: ['presence'] },
  { permission: ['settings.manage'],                        keys: ['reminderEmails'] },
  { permission: ['settings.manage'],                        keys: ['sessionPolicy'] },
];

/** Stored wording, with the default substituted for anything unusable. */
function readTemplates(raw: unknown): CelebrationTemplates {
  const stored = (raw ?? {}) as Partial<CelebrationTemplates>;
  const pick = (kind: keyof CelebrationTemplates): string => {
    const text = typeof stored[kind] === 'string' ? stored[kind] : '';
    return validateTemplate(kind, text) === '' ? text.trim() : DEFAULT_CELEBRATION_TEMPLATES[kind];
  };
  return { birthday: pick('birthday'), anniversary: pick('anniversary') };
}

export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => ({}));

  // Read before the guard, because the guard depends on what is being written.
  // Nothing is written before every permission it needs has been checked.
  const needed = SETTING_OWNERS
    .filter((owner) => owner.keys.some((key) => key in body))
    .map((owner) => owner.permission);

  if (needed.length === 0) {
    return NextResponse.json({ error: 'No setting was named.' }, { status: 400 });
  }

  let caller;
  try {
    for (const permission of needed) caller = await requirePermission(req, permission);
  } catch (e) {
    if (e instanceof AdminAuthError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  /**
   * One setting per request, named in the body. Each panel sends only what it
   * changed, and a field left out is left alone — a panel that posted the
   * whole document would overwrite a setting it had loaded before someone else
   * changed it.
   */
  const patch: Record<string, unknown> = {};

  if ('laneDistanceMode' in body) {
    const mode = body.laneDistanceMode;
    if (!isLaneDistanceMode(mode)) {
      return NextResponse.json({ error: 'Unknown lane distance mode.' }, { status: 400 });
    }
    if (mode === 'routes' && !process.env.GOOGLE_MAPS_API_KEY) {
      return NextResponse.json(
        { error: 'GOOGLE_MAPS_API_KEY is not set on the server, so Google Routes cannot be used yet.' },
        { status: 400 },
      );
    }
    patch.laneDistanceMode = mode;
  }

  if ('dateFormat' in body) {
    if (!isDateFormat(body.dateFormat)) {
      return NextResponse.json({ error: 'Unknown date format.' }, { status: 400 });
    }
    patch.dateFormat = body.dateFormat;
  }

  if ('celebrations' in body) {
    if (typeof body.celebrations !== 'boolean') {
      return NextResponse.json({ error: 'Celebrations must be on or off.' }, { status: 400 });
    }
    patch.celebrations = body.celebrations;
  }

  if ('celebrationTemplates' in body) {
    const raw = body.celebrationTemplates;
    if (!raw || typeof raw !== 'object') {
      return NextResponse.json({ error: 'The message wording is missing.' }, { status: 400 });
    }

    // Checked again here rather than trusted from the editor. The panel
    // validates as somebody types so they are told before they save, but the
    // browser is not where a rule lives, and this document is read straight
    // into a message that goes to the whole company.
    const templates: CelebrationTemplates = { birthday: '', anniversary: '' };
    for (const kind of ['birthday', 'anniversary'] as const) {
      const text = typeof raw[kind] === 'string' ? raw[kind] : '';
      const problem = validateTemplate(kind, text);
      if (problem) return NextResponse.json({ error: problem }, { status: 400 });
      templates[kind] = text.trim();
    }
    patch.celebrationTemplates = templates;
  }

  if ('presence' in body) {
    if (typeof body.presence !== 'boolean') {
      return NextResponse.json({ error: 'Online status must be on or off.' }, { status: 400 });
    }
    patch.presence = body.presence;
  }

  if ('reminderEmails' in body) {
    if (typeof body.reminderEmails !== 'boolean') {
      return NextResponse.json({ error: 'Reminder emails must be on or off.' }, { status: 400 });
    }
    patch.reminderEmails = body.reminderEmails;
  }

  // Both halves together, from the fixed lists only — a typed "1" would sign
  // the whole company out every minute.
  if ('sessionPolicy' in body) {
    const raw = body.sessionPolicy ?? {};
    if (!isIdleMinutes(raw.idleMinutes) || !isMaxDays(raw.maxDays)) {
      return NextResponse.json({ error: 'Pick a sign-out time from the list.' }, { status: 400 });
    }
    patch.sessionPolicy = { idleMinutes: raw.idleMinutes, maxDays: raw.maxDays };
  }

  // Each side is saved whole, as one list: the panel edits a list, and a
  // patch per entry would need ids the server trusts to address them by.
  for (const [side, key] of [['client', 'clientPaymentMethods'], ['carrier', 'carrierPaymentMethods'], ['brokerFee', 'brokerFeeTermOptions']] as const) {
    if (!(key in body)) continue;
    // The client's list must keep every built-in method — see
    // BUILT_IN_CLIENT_METHODS.
    const checked = validateSideMethods(side, body[key]);
    if ('error' in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
    patch[key] = checked.methods;
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: 'No setting was named.' }, { status: 400 });
  }

  // Read what is there now, so the change log can say what it was. One read
  // on a save that happens a few times a month.
  const before = (await DOC.get()).data() ?? {};

  const batch = adminDb.batch();
  batch.set(
    DOC,
    {
      ...patch,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: caller?.email ?? caller?.uid ?? 'unknown',
    },
    { merge: true },
  );

  // One entry per setting touched, in the same batch as the save — a setting
  // that changed without its entry is the gap this log exists to close.
  if (caller) {
    for (const [area, keys] of Object.entries(KEY_AREAS) as [SettingsArea, string[]][]) {
      const touched = keys.filter((k) => k in patch);
      if (touched.length === 0) continue;
      await logSettingsChange({
        area,
        summary: `Changed ${AREA_LABEL[area].toLowerCase()}`,
        caller,
        before: Object.fromEntries(touched.map((k) => [k, before[k] ?? defaultFor(k)])),
        after: Object.fromEntries(touched.map((k) => [k, patch[k]])),
        labels: KEY_LABELS,
      }, batch);
    }
  }

  await batch.commit();

  return NextResponse.json({ settings: patch });
}

/** Which change-log area each stored key belongs to. */
const KEY_AREAS: Partial<Record<SettingsArea, string[]>> = {
  dateFormat:     ['dateFormat'],
  laneDistance:   ['laneDistanceMode'],
  paymentTerms:   ['clientPaymentMethods', 'carrierPaymentMethods', 'brokerFeeTermOptions'],
  celebrations:   ['celebrations', 'celebrationTemplates'],
  presence:       ['presence'],
  reminderEmails: ['reminderEmails'],
  sessionPolicy:  ['sessionPolicy'],
};

/** The stored keys, as the log prints them. */
const KEY_LABELS: Record<string, string> = {
  dateFormat:            'Date format',
  laneDistanceMode:      'Lane distance',
  clientPaymentMethods:  'Client payment method',
  carrierPaymentMethods: 'Carrier pay terms',
  brokerFeeTermOptions:  'Broker fee terms',
  celebrations:          'Post the message',
  celebrationTemplates:  'Wording',
  presence:              'Online status',
  reminderEmails:        'Reminder emails',
  sessionPolicy:         'Sign-out timer',
};

/**
 * What a key read as before anybody saved it, so the first change to a setting
 * reads "Estimate → Google Routes" rather than "— → Google Routes".
 */
function defaultFor(key: string): unknown {
  return (DEFAULT_APP_SETTINGS as unknown as Record<string, unknown>)[key] ?? null;
}
