/**
 * One canonical shape for the phone numbers a person can have.
 *
 * Numbers used to be stored exactly as they were typed, which meant the same
 * line could sit in the directory three ways — `4699354100`, `(469) 935-4100`,
 * `+1 469-935-4100` — depending on who entered it and whether it came in
 * through the form or a spreadsheet. Normalising on the way in fixes that at
 * every entry point at once, and is why this lives in `lib/` rather than in
 * either caller: the CSV importer, the add form and the row editor must agree,
 * or an import would "update" a number that was already right.
 *
 * The rule for what is accepted is **digit count and nothing else**. A number
 * that is the right length is reformatted; anything else is left blank and
 * reported back rather than stored half-read. There is no attempt to validate
 * area codes or check that a line exists — a real number that this refused
 * would be worse than a wrong one it let through, because the admin can see a
 * wrong number and fix it, and cannot see a number that was silently dropped.
 *
 * The region is always told to this file, never guessed from the digits. That
 * was already deliberate — a Guatemala number typed into the US column is a
 * mistake worth surfacing, not one to absorb — and Mexico makes it structural:
 * Mexican and US numbers are **both ten digits**, so no amount of inspecting
 * the digits could tell those two apart. The field a number was typed into is
 * the only thing that says which country it is.
 *
 * Adding a country is three edits and no migration: an entry in REGIONS, a
 * branch in the format switch, and a line in each of the label/name/example/
 * code/length tables below the compiler will demand anyway. Then add it to
 * whichever list should offer it — RECORD_PHONE_REGIONS for a client, carrier
 * or driver, OTHER_PHONE_REGIONS for a colleague's home-country line.
 * Nothing else needs to know.
 */

export type PhoneRegion = 'US' | 'CA' | 'MX' | 'GT' | 'GB';

/**
 * The countries a record's phone number can be in — a client, a shipper, a
 * consignee, a carrier, a driver.
 *
 * Wider than the staff list below because it answers a different question.
 * That one is "where is this colleague from"; this one is "where is this
 * company", and the company is a freight brokerage running cross-border, so
 * Mexico and Canada are ordinary rather than exceptional.
 *
 * The order is the order the picker offers them in: the two we have most of,
 * then the two we do not.
 */
export const RECORD_PHONE_REGIONS: PhoneRegion[] = ['US', 'MX', 'CA', 'GT'];

/**
 * What a record's phone starts on.
 *
 * US, and it must stay a country we have far more of than any other: it is the
 * value every number typed by somebody who never looks at the picker will get,
 * and a default that is usually wrong is worse than no picker at all.
 */
export const DEFAULT_RECORD_REGION: PhoneRegion = 'US';

/** Narrow an unknown — a Firestore field, a request body — to a real region. */
export function isPhoneRegion(value: unknown): value is PhoneRegion {
  return value === 'US' || value === 'CA' || value === 'MX' || value === 'GT'
    || value === 'GB';
}

/**
 * The region to use for a stored value that has none.
 *
 * Every record written before the picker existed is in this position, and so
 * is anything a script wrote. They are US numbers — see the backfill — so this
 * is not a guess so much as the fact, but it is written down in one place
 * rather than defaulted separately at each of the dozen read sites.
 */
export function phoneRegionOf(value: unknown): PhoneRegion {
  return isPhoneRegion(value) ? value : DEFAULT_RECORD_REGION;
}

/**
 * The countries the *second* number can be in.
 *
 * A person has a US work line, stored on its own, and at most one other
 * number — their home-country line. That second number is one field with the
 * country recorded beside it (`phoneOther` + `phoneOtherRegion`) rather than
 * one field per country: a field per country would grow with every hire from
 * somewhere new, and would leave everyone else with a row of empty boxes.
 */
export type OtherPhoneRegion = 'US' | 'GT' | 'MX' | 'GB';

/**
 * The order the picker offers them in.
 *
 * The US is here (2026-12-01) for a colleague with a second US line — a
 * personal mobile beside the work number, or a remote hire who lives in the
 * States. It is still "the other number", not a second work line: the work
 * phone keeps its own field and its own column.
 */
export const OTHER_PHONE_REGIONS: OtherPhoneRegion[] = ['US', 'GT', 'MX', 'GB'];

/**
 * The spreadsheet column each country's second number is written under.
 *
 * The same as PHONE_LABEL for every country but the US, whose PHONE_LABEL is
 * the *work* line's column. A second US number needs a heading of its own, or
 * an export would put it under "Work phone (US)" and a re-import would
 * overwrite the work number with it.
 */
export const OTHER_PHONE_COLUMN: Record<OtherPhoneRegion, string> = {
  US: 'Other US phone',
  GT: 'Guatemala phone',
  MX: 'Mexico phone',
  GB: 'UK phone',
};

/**
 * What the picker starts on for someone who has no second number yet.
 * Guatemala only because it is the one the company has most of; it carries no
 * other meaning, and a blank number is stored blank whatever this says.
 */
export const DEFAULT_OTHER_REGION: OtherPhoneRegion = 'GT';

const REGIONS: Record<PhoneRegion, {
  /** Country calling code, without the `+`. */
  code: string;
  /** How many digits the number has once the country code is off the front. */
  nationalLength: number;
  /** What to call it when telling an admin why theirs was not accepted. */
  label: string;
  /**
   * Prefixes that used to sit between the country code and the number and no
   * longer do. See the note above `normalizePhone` for why they still arrive.
   */
  legacyPrefixes?: string[];
  /**
   * True where the national number can never start with 0, because 0 is the
   * trunk prefix in front of it. Needed only where a short number plus that
   * prefix adds up to the full length — see GB.
   */
  noLeadingZero?: boolean;
}> = {
  US: { code: '1',   nationalLength: 10, label: 'a 10-digit US number' },
  // Canada shares the North American plan with the US: same +1, same ten
  // digits, same grouping. Nothing about dialling it differs, and it is a
  // separate region only because the record should say which country the
  // company is in — a broker arranging a Toronto delivery wants to know.
  CA: { code: '1',   nationalLength: 10, label: 'a 10-digit Canada number' },
  GT: { code: '502', nationalLength: 8,  label: 'an 8-digit Guatemala number' },
  MX: {
    code: '52', nationalLength: 10, label: 'a 10-digit Mexico number',
    // Until 2019 a Mexican mobile was dialled as +52 **1** and the number from
    // abroad, or 044/045 and the number from inside Mexico. Those prefixes were
    // abolished, but they are still sitting in every contact card and call log
    // saved before then — which is exactly where a number gets copied from. The
    // digits after them are the number we want, so they are dropped rather than
    // counted.
    legacyPrefixes: ['1', '044', '045'],
  },
  // The UK, for a colleague's home line only — it is in OTHER_PHONE_REGIONS,
  // not RECORD_PHONE_REGIONS, because no client or carrier is there.
  //
  // At home a UK number is written with a leading 0 (`07700 900123`), the
  // trunk prefix, which is dropped when dialling from abroad — and is just as
  // often left in as `+44 (0)7700 900123`. Both arrive by copy and paste, so
  // the 0 is taken off like Mexico's old prefixes rather than counted.
  //
  // Ten digits after the 0 is every mobile and almost every landline. A
  // handful of small rural exchanges have nine, and those are refused — said
  // out loud under the field, per the rule at the top of this file, rather
  // than stored half-read.
  GB: {
    code: '44', nationalLength: 10, label: 'a 10-digit UK number',
    legacyPrefixes: ['0'],
    // A nine-digit number typed with its 0 (`01632 96011`) is ten digits and
    // would pass the count with the 0 still on the front — stored as a number
    // that dials nowhere. No UK number starts with 0 once the trunk 0 is off,
    // so that shape is refused instead.
    noLeadingZero: true,
  },
};

export interface PhoneResult {
  /** The canonical form, or '' when the input could not be read as a number. */
  value: string;
  /**
   * True only when there was something in the field that did not come out as a
   * number. An empty field is not a rejection — most people have one of the two
   * numbers, not both, and a blank must never read as an error.
   */
  rejected: boolean;
  /** What was typed, trimmed, so a caller can quote it back in the message. */
  raw: string;
}

/**
 * `+1 (469) 935-4100` for the US and Canada, `+(502) 4874-0227` for Guatemala,
 * `+(52) 55 1234-5678` for Mexico.
 *
 * One rule across all four: the `+` is always followed by the country code.
 * North American numbers put theirs outside the brackets and the *area* code
 * inside, which is how anybody here writes one; the other two put the country
 * code in the brackets, which is how those are written at home.
 *
 * The US form used to be `+(469) 935-4100` — a `+` with no country code after
 * it, and the area code sitting where `(52)` sits on a Mexican number. It read
 * as though 469 were a country code, and a carrier in Monterrey could not dial
 * it as printed. Changed once Canada and Mexico became ordinary rather than
 * exceptional on these records.
 *
 * Mexican grouping is presentation only, but it is not uniform: four area
 * codes are two digits and every other one is three, so a flat 3-3-4 split
 * would print a Mexico City number as `551 234-5678` — visibly wrong to the
 * person whose number it is. The four are listed below and nothing else needs
 * to know about them; the digits stored are the same either way.
 *
 * Changing any of this changes it everywhere, but it will not retroactively
 * restyle numbers already in Firestore — those take the next save or a
 * re-import of the exported list.
 */

/**
 * The Mexican area codes that are two digits rather than three: Mexico City
 * (55 and 56), Guadalajara (33) and Monterrey (81). This is the whole list —
 * it is fixed by the national numbering plan, not a sample.
 */
const MX_TWO_DIGIT_AREAS = ['55', '56', '33', '81'];

function format(national: string, region: PhoneRegion): string {
  switch (region) {
    // One case for both: see the note beside CA in REGIONS.
    case 'US':
    case 'CA':
      return `+1 (${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`;
    case 'MX': {
      // `55 1234 5678` behind a two-digit area code, `998 123 4567` behind a
      // three-digit one — the eight or seven digits left over are split the
      // way they are written locally, not into fixed-width groups.
      const area = MX_TWO_DIGIT_AREAS.includes(national.slice(0, 2)) ? 2 : 3;
      const mid  = area === 2 ? 4 : 3;
      return `+(52) ${national.slice(0, area)} ${national.slice(area, area + mid)}`
        + `-${national.slice(area + mid)}`;
    }
    case 'GT':
      return `+(502) ${national.slice(0, 4)}-${national.slice(4)}`;
    case 'GB':
      // London and the other `2x` cities (Southampton, Coventry, Belfast,
      // Cardiff) are written `20 7946 0018`; mobiles and everywhere else
      // `7700 900123`. Presentation only — the digits stored are the same.
      return national.startsWith('2')
        ? `+(44) ${national.slice(0, 2)} ${national.slice(2, 6)} ${national.slice(6)}`
        : `+(44) ${national.slice(0, 4)} ${national.slice(4)}`;
  }
}

/**
 * Read whatever was typed into the canonical form for `region`.
 *
 * Accepts the number with or without its country code, and with any
 * punctuation or spacing around it — brackets, dashes, dots, a leading `+`, or
 * the `00` international prefix. Everything that is not a digit is thrown away
 * before the count is taken, so `(469) 935-4100` and `469.935.4100` are the
 * same input.
 *
 * A region's obsolete dialling prefixes are dropped too, on their own or behind
 * the country code, so Mexico's `+52 1 442 755 9621` and `044 442 755 9621`
 * both come out as the same ten digits as `442 755 9621`. Only a prefix that
 * leaves exactly the right number of digits behind is taken off, so this cannot
 * eat the front of a real number: `1 442 755 9621` is eleven digits and loses
 * its `1`, while a genuine ten-digit number starting `1` is already the right
 * length and is left alone.
 *
 * A trailing extension (`935-4100 x12`) is *not* stripped: it would push the
 * count over and be rejected, which is the right outcome. Extensions have
 * their own field, and quietly discarding the `12` would store a number that
 * does not reach the person.
 */
export function normalizePhone(value: unknown, region: PhoneRegion): PhoneResult {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return { value: '', rejected: false, raw: '' };

  const { code, nationalLength, legacyPrefixes = [], noLeadingZero } = REGIONS[region];

  let digits = raw.replace(/\D/g, '');
  // `00` is how the rest of the world writes `+`, and it turns up on numbers
  // copied out of a phone's call log.
  if (digits.startsWith('00')) digits = digits.slice(2);

  // Everything that can sit in front of the number: the country code, an
  // obsolete prefix, or both together. Longest first, so `521` is tried before
  // the `1` that is also the front of it.
  const prefixes = [
    ...legacyPrefixes.map((p) => code + p),
    code,
    ...legacyPrefixes,
  ].sort((a, b) => b.length - a.length);

  // Strip one only when what is left is exactly the right length — so a US
  // number that happens to start with 1 is not shortened into nonsense.
  for (const prefix of prefixes) {
    if (digits.length === prefix.length + nationalLength && digits.startsWith(prefix)) {
      digits = digits.slice(prefix.length);
      break;
    }
  }

  if (digits.length !== nationalLength) return { value: '', rejected: true, raw };
  if (noLeadingZero && digits.startsWith('0')) return { value: '', rejected: true, raw };
  return { value: format(digits, region), rejected: false, raw };
}

/** The label the spreadsheet columns, the importer and the handbook all use. */
export const PHONE_LABEL: Record<PhoneRegion, string> = {
  US: 'Work phone (US)',
  CA: 'Canada phone',
  GT: 'Guatemala phone',
  MX: 'Mexico phone',
  GB: 'UK phone',
};

/**
 * What the second number's box is called on the forms, where the country sits
 * in a picker beside it rather than in the label. The per-country labels above
 * are still what the spreadsheet columns and the importer's messages use — a
 * file has one column per country, so there the country *is* the heading.
 */
export const OTHER_PHONE_LABEL = 'Other phone';

/** The country names the picker shows. */
export const PHONE_REGION_NAME: Record<PhoneRegion, string> = {
  US: 'United States',
  CA: 'Canada',
  GT: 'Guatemala',
  MX: 'Mexico',
  GB: 'United Kingdom',
};

/** An example of the accepted shape, for placeholders and error messages. */
export const PHONE_EXAMPLE: Record<PhoneRegion, string> = {
  US: '+1 (469) 935-4100',
  CA: '+1 (416) 555-0142',
  GT: '+(502) 4874-0227',
  MX: '+(52) 55 1234-5678',
  GB: '+(44) 7700 900123',
};

/** The country code a region's stored numbers carry, without the `+`. */
export const PHONE_COUNTRY_CODE: Record<PhoneRegion, string> = {
  US: '1',
  CA: '1',
  GT: '502',
  MX: '52',
  GB: '44',
};

/** How many digits a region's number has once its country code is off. */
export const PHONE_NATIONAL_LENGTH: Record<PhoneRegion, number> = {
  US: 10,
  CA: 10,
  GT: 8,
  MX: 10,
  GB: 10,
};

/** Narrow an unknown — a Firestore field, a request body — to a real region. */
export function isOtherPhoneRegion(value: unknown): value is OtherPhoneRegion {
  return value === 'US' || value === 'GT' || value === 'MX' || value === 'GB';
}

/**
 * The second number and the country it belongs to, read off any record that
 * carries one — an allowlist entry, a profile, a removed-user archive.
 *
 * Everything that reads that number goes through here because of `phoneGt`,
 * the field it used to live in when Guatemala was the only option. Entries
 * saved since hold `phoneOther` + `phoneOtherRegion`; entries nobody has
 * touched still hold the old field, and reading both is why the change needed
 * no database migration in order to be correct.
 * `scripts/migrate-phone-other.js` moves the stragglers across when someone is
 * ready to run it — this reads either shape before that and after it.
 *
 * Every write clears `phoneGt` in the same operation, so a record never holds
 * two answers and a number that was deliberately emptied cannot be brought
 * back by the old field.
 */
export function otherPhone(record: {
  phoneOther?: string | null;
  phoneOtherRegion?: string | null;
  phoneGt?: string | null;
}): { value: string; region: OtherPhoneRegion } {
  const current = (record.phoneOther ?? '').trim();
  const legacy  = (record.phoneGt ?? '').trim();
  return {
    value: current || legacy,
    // A legacy number has no region field and needs none: Guatemala was the
    // only country that field could hold.
    region: isOtherPhoneRegion(record.phoneOtherRegion) ? record.phoneOtherRegion : 'GT',
  };
}

/**
 * The one-line warning to show under a field while it holds something that
 * will not be saved, or '' when there is nothing to say. Shared so the add
 * form and the row editor cannot drift into wording it two different ways.
 */
/** "a 10-digit US number" and the like, for a message about one that was refused. */
export function phoneShape(region: PhoneRegion): string {
  return REGIONS[region].label;
}

export function phoneHint(value: unknown, region: PhoneRegion): string {
  const { rejected } = normalizePhone(value, region);
  if (!rejected) return '';
  return `That is not ${REGIONS[region].label} — it will be left blank. Example: ${PHONE_EXAMPLE[region]}`;
}

/**
 * How the importer explains a number it could not read. `kept` is true when the
 * person already has a number on file: a bad cell never overwrites one, so
 * "left blank" would be a lie on an update.
 */
export function phoneSkipMessage(
  raw: string, region: PhoneRegion, kept: boolean,
  /** The column it came from, when that is not PHONE_LABEL[region] — see OTHER_PHONE_COLUMN. */
  column: string = PHONE_LABEL[region],
): string {
  const tail = kept
    ? 'so their existing number was kept'
    : 'so it was left blank';
  return `${column} “${raw}” is not ${REGIONS[region].label}, ${tail}.`;
}

/**
 * A number the browser can actually dial.
 *
 * What is stored is the readable form — `+1 (469) 935-4100` — so the digits are
 * pulled back out and the country code put on the front, which is the only
 * shape a phone app takes reliably. The prefix test is safe in both
 * directions: a ten-digit US number never starts with 1, and a national
 * Guatemalan or Mexican number that happens to start with its own country
 * code still comes out the right length.
 *
 * Lives here rather than beside one of the directory views because both of
 * them dial the same numbers, and a second copy could drift.
 */
export function telHref(value: string, region: PhoneRegion): string {
  const digits = value.replace(/\D/g, '');
  const code   = PHONE_COUNTRY_CODE[region];
  return `tel:+${digits.startsWith(code) ? digits : code + digits}`;
}
