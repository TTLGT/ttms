# Firestore Schema Guide — TTL TMS

> **Storage strategy:** Firestore for structured data and metadata.
> Firebase Storage for binary files (PDFs, images).
> Each Storage reference is a `storagePath` string **on the record itself** —
> `bolStoragePath`, `invoiceStoragePath`, `podStoragePath` and
> `driverLicenseStoragePath` on an order. The `documents` subcollection
> described further down was designed but never built; see the note there.

---

## Collection: `shippers`

Represents a Client / Shipper company.

```
shippers/{shipperId}
  id              : string          // auto Firestore doc ID
  companyName     : string
  contacts        : Contact[]       // see sub-type below
  defaultOrigin   : Address | null
  defaultDest     : Address | null
  notes           : string
  createdAt       : Timestamp
  updatedAt       : Timestamp
```

### Sub-type: `Contact`
```
  name    : string
  email   : string
  phone   : string
  role    : string   // e.g. "Billing", "Operations"
```

### Sub-type: `Address`
```
  street  : string
  city    : string
  state   : string   // 2-letter abbreviation
  zip     : string
  country : string   // ISO code: US (default; blank and "USA" read as US), CA, MX, GT, SV, HN, CR, NI, PA
                      // state is a code for US/CA and the written name elsewhere — see src/types/addressCountry.ts
```

### Website and social links — `webLinks` (2026-11-12)

On `parties`, `carriers` and `providers` alike: a list of
`{ kind, url }`, at most ten. `kind` is `website`, `linkedin`, `facebook`,
`instagram`, `x`, `youtube`, `tiktok`, `google` or `other` — a label for the
link and nothing more. `url` is always a full `http(s)://` address:
`cleanWebLinks()` in `src/types/webLinks.ts` drops anything else on save
(a `javascript:` link would run in whoever clicked it), and the page checks
again before drawing one. Absent on records from before, which read as no
links — no backfill. A provider's older single `website` is folded in as its
first link, and `website` is still written (the first website in the list)
for the directory search.

### A party's addresses — `addresses` (2026-11-06)

`parties/{id}.addresses` is a list of `PartyLocation` — an `Address` plus an
`id` (stable, unique within the party) and a `label` ("Plant 2", "" for none),
at most 40 — beside the party's main `address`. Types and every rule about
them are in `src/types/partyAddress.ts`.

- **A pickup or delivery address always belongs to the shipper or consignee
  at that stop.** The order forms (`StopPartyFields`) list the party's
  addresses to pick from, and an address typed on an order that the party
  does not have is added to it before the order saves
  (`linkStopAddresses()` → `POST /api/parties/{id}/addresses`). A save with
  an address and no party is refused. A city with no street — a quote's
  "Dallas, TX" — is not linked until the street is typed.
- **The order keeps its own copy** in `origin` / `destination` /
  `extraPickups` / `extraDeliveries`, like `driverPhone`: correcting a
  party's address never rewrites paperwork that went out.
- Adding is open to anybody who may **use** the party (an approval
  included); changing or removing one (`PUT`) is a party edit and strict.
  Both write the party's change log.
- `defaultOrigin` / `defaultDest` are what came before: still read
  (`savedLocations()` folds them in) and set to null the first time the list
  is saved. The BATS importers fold them in and null them the same way.
- **The BATS importers add every address a company was seen at** (2026-11-12),
  through `mergeImportedLocations()`. BATS does not tell a client from a
  shipper, so one company can turn up at many addresses across many loads;
  each goes on its list once, with an `imp_…` id worked out from the address.
  The main `address` (and `phone`, `email`) is filled from BATS only while it
  is blank, so a re-import never undoes a correction made in TTMS.
  `importedAddressIds : string[]` remembers every address an import has put
  forward for that party, so one somebody removed is not brought back by the
  next run. BATS orders carry only city, state and ZIP for a stop, so these
  addresses have no street until somebody types one.
- **An address typed with no party suggests who is there**
  (`suggestPartiesForAddress()`), matched in the browser over the parties the
  form already loaded — so it costs no reads, and only suggests records the
  person may use.

---

## Collection: `carriers`

Represents a Trucking Company / Owner-Operator.

```
carriers/{carrierId}
  id                    : string
  companyName           : string
  contactName           : string
  contactTitle          : string          // optional; one of CARRIER_CONTACT_TITLES ('Dispatcher', 'Owner', …) or ''
  email                 : string
  phone                 : string
  phoneRegion           : 'US'|'CA'|'MX'|'GT'   // absent = US; see phoneRegionOf()
  dispatcherPhoneRegion : 'US'|'CA'|'MX'|'GT'
  billingPhoneRegion    : 'US'|'CA'|'MX'|'GT'
  dot                   : string          // DOT number
  mc                    : string          // MC/FF number
  insuranceExpiration   : Timestamp       // drive the expiry-alert badge
  insuranceProvider     : string
  insurancePolicyNumber : string
  insuranceStoragePath  : string | null   // certificate of insurance in Storage, under carrier-insurance/
  insuranceCoverage     : number | null   // LIABILITY limit in whole USD (the name predates cargo); absent on carriers written before it existed
  insuranceCargoCoverage: number | null  // cargo limit in whole USD; absent on carriers written before it existed
  fmcsa                 : FmcsaCheck      // absent until first checked; SERVER-WRITTEN ONLY — see below
  isActive              : boolean
  notes                 : string
  createdAt             : Timestamp
  updatedAt             : Timestamp
```

> **`fmcsa`** is FMCSA's answer the last time anybody checked the carrier — authority, whether
> liability and cargo insurance are on file (in FMCSA's thousands of dollars), safety rating,
> out-of-service order, inspection rates, and the MC dockets registered to the DOT — plus
> `checkedAt` and `checkedByName`. Shape in `src/types/fmcsa.ts`. Only FMCSA's answer is stored;
> which parts count as a concern is decided on read by `fmcsaConcerns()`. Written only by
> `POST /api/carriers/{id}/fmcsa` (Admin SDK, needs `FMCSA_WEB_KEY`); `firestore.rules` refuses
> the field from the browser so nobody can mark a carrier checked. The order screens refresh a
> check older than a day by themselves; the carrier page waits for the button.
>
> `fmcsa.registry` is the second half of a check, from FMCSA's open data on data.transportation.gov
> (`src/lib/fmcsaRegistry.ts`): registered phone, email and officer, cargo types, the insurance
> policies on file (cancelled filings removed), pending cancellations, and suspension notices from
> the last year. It reads the **Motus** datasets — the older `ActPendInsur` stopped receiving
> filings when Motus launched on 2026-05-14. Daily, not live; null when the portal could not be
> reached, which never fails the check. The carrier page and order screens offer to fill the
> carrier's *blank* fields from it; nothing a broker typed is overwritten.
> Both Add Carrier forms start with an FMCSA lookup (`POST /api/fmcsa/lookup`, `carriers.edit`,
> writes nothing) that fills in name, DOT, MC and address, and refuses to fill when a carrier with
> the same DOT or any of its MCs is already here. The form then saves the carrier as usual and
> files the check against it.

> **Subcollection:** `carriers/{carrierId}/documents` — described here but never built, like the
> order-level one. The certificate of insurance is a Storage file instead, and the carrier document
> holds its path in `insuranceStoragePath`. Anything else a carrier needs to carry (a W-9, say)
> should follow the same shape rather than reviving the subcollection.

---

## Collection: `drivers`

The people a carrier sends. Each record belongs to exactly one carrier; a driver
who runs for two carriers is two records, because that is what a broker is
actually tracking — this carrier's roster, not a person's employment history.

```
drivers/{driverId}
  id                 : string
  carrierId          : string          // the carrier this driver runs for
  name               : string
  nameKey            : string          // name lowercased, for matching — see driverNameKey()
  phone              : string
  phoneRegion        : 'US'|'CA'|'MX'|'GT'   // absent = US; see phoneRegionOf()
  licenseNumber      : string          // CDL as printed; not validated, states differ
  licenseExpiration  : Timestamp | null
  licenseStoragePath : string | null   // under driver-licenses/, same prefix orders use
  isActive           : boolean         // false = retired; never deleted, so old loads still name them
  notes              : string
  createdAt          : Timestamp
  updatedAt          : Timestamp
```

**The order keeps its own `driverName` and `driverPhone`.** `orders.driverId`
is the link back to this record, and it is nullable: a one-off driver typed
straight onto a load is still valid, and every order predating this collection
has no link at all. The name and phone are copied onto the load on purpose — a
BOL, an agreement and a signed PDF record what was true on the day, so
correcting a typo in a driver's phone number must not rewrite paperwork that
has already left the building.

Gated by the **carrier** permissions (`carriers.view` / `carriers.edit`) rather
than ones of their own: a driver is part of the answer to "who is this carrier
and can they haul this", and a second pair of keys would mean re-granting every
role that can already open a carrier. Written from the browser through
`src/lib/drivers.ts`, like carriers and for the same reason — drivers are not
owned records, so there is no visibility union for a server to work out.

`scripts/backfill-drivers.js` seeds this collection from the drivers already
named on existing orders, grouping by carrier and normalized name, and sets
`driverId` on those orders (`--dry-run` first). It deliberately does not merge
"M. Delgado" into "Mike Delgado" — filing a licence against the wrong driver is
worse than a duplicate row somebody can retire.

---

## Collection: `orders`

Top-level freight order. A single client request. May be split into one or more suborders.

```
orders/{orderId}
  id              : string
  orderNumber     : string          // human-readable, sequential — see below, e.g. "TTL26000042"
  previousOrderNumber : string | null  // what it was called before numbering: BATS id, or "TTL-2026-4821"
  shipperId       : string          // → shippers/{shipperId}
  parentOrderId   : string | null   // null = primary order; set = suborder
  status          : OrderStatus
  commodity       : string          // one-line summary, DERIVED from commodities
  commodities     : CommodityItem[] // itemised freight — source of truth
  pieces          : number          // DERIVED: sum of commodities[].quantity
  weight          : number          // DERIVED: total lbs across commodities
  origin          : Address         // the FIRST pickup's address
  destination     : Address         // the FIRST delivery's address
  extraPickups    : OrderStop[]     // optional — pickups after the first; see "More than one pickup or delivery"
  extraDeliveries : OrderStop[]     // optional — deliveries after the first
  stopPartyIds    : string[]        // DERIVED on save: party ids at the extra stops, for array-contains
  routeMapUrl     : string          // Google Maps directions link through every stop; auto-built, editable
  laneMiles       : number | null   // distance of the whole trip, every stop in order; see below
  laneMilesSource : "estimate" | "routes" | null   // how laneMiles was obtained
  laneMilesAt     : Timestamp | null   // when laneMiles was worked out; see below
  pickupDate      : Timestamp | null
  deliveryDate    : Timestamp | null
  pickupDateEnd   : Timestamp | null   // last day of a pickup window; null/absent = single day
  deliveryDateEnd : Timestamp | null   // same, for delivery. pickupDate/deliveryDate stay the first day
  carrierId       : string | null   // → carriers/{carrierId}; null until assigned
  driverId        : string | null   // the drivers/{id} record, when picked from the carrier's list
  driverName      : string
  driverPhone     : string
  driverPhoneRegion : 'US'|'CA'|'MX'|'GT'  // copied from the driver record with the number
  driverLicenseStoragePath : string | null  // Firebase Storage path for DL upload
  agreedRate      : number          // USD
  brokerFee       : number          // USD
  carrierPay      : number          // USD — the carrier's WHOLE pay, services it arranges included
  carrierPayBreakdown? : boolean    // Dispatch Sheet shows pay line by line; absent = one total + all-inclusive note
  notes           : string          // INTERNAL — staff only, printed on nothing (see below)
  carrierInstructions?    : string  // dispatch sheet + BOL
  clientInstructions?     : string  // quote + client load confirmation; part of its fingerprint
  clientAddedInstructions?: ClientAddedInstruction[]  // SIGNING ROUTE ONLY, append-only
  createdBy       : string          // uid of the broker who created it
  brokerUid?      : string | null   // the owner the SA and Dispatch Sheet name as broker; absent/null = the creator.
                                    // Read through paperworkBrokerUid() — falls back when that person stops owning the load.
  brokerName?     : string          // the name beside brokerUid, set by the server, for the change log
  createdAt       : Timestamp
  updatedAt       : Timestamp
```

### Notes and special instructions (2026-10-14)

Three boxes, one per reader. Until 2026-10-14 there was one, `notes`, and it was
printed on the BOL, the invoice, the quote and both agreements — so a remark
meant for colleagues went to the carrier and the client.

| Field | Who reads it | Printed on |
|---|---|---|
| `notes` | staff only | nothing |
| `carrierInstructions` | the carrier | dispatch sheet (signing page + signed PDF), BOL |
| `clientInstructions` | the client | quote PDF, load confirmation (signing page + signed PDF) |
| `clientAddedInstructions` | staff | the order screen; each entry also on that signature's signed PDF |

`clientAddedInstructions` is what the client typed into the optional "Special
instructions for us" box when they signed: `{ text, signerName, at, version }`,
one entry per signature, appended by `POST /api/sign/[token]` in the signing
transaction and never rewritten. It is in `SIGNATURE_FIELDS` in
`src/lib/orderWrites.ts`, so no edit can touch it — staff change
`clientInstructions` beside it, and the order screen shows both together. The
same text is stored on the signing link as `signerInstructions` (and added to
the signed copy's fingerprint only when present, so older copies keep theirs),
and the signature's chat alert quotes it.

On the signing links the instructions are snapshotted as `specialInstructions`.
Links sent before the split carry `notes` instead — the order's notes as the
signer was shown them — and still show it under "Notes", because that is what
was signed. The client confirmation's section fingerprint is still keyed
`notes` (see `AgreementSection` in `src/lib/loadConfirmationServer.ts`), now
hashing `clientInstructions`.

Old orders' `notes` were not copied into either new field: nobody can tell
from the text which reader it was for.

### `orderNumber`

`TTL`, the year counted from 2000, then a six-digit sequence, zero-padded:
`TTL26000042`. The sequence restarts at 1 each January.

Because the year comes first and the sequence is a fixed width, sorting the
numbers as plain text puts them in creation order, across a year boundary
included — so a list can be ordered by order number with no extra field and no
parsing. Nothing in the code takes the number apart; treat it as opaque
outside `src/lib/orderNumber.ts`.

The `TTL` prefix earns its place on the carrier's side, where the number sits
among PO numbers, pro numbers and load numbers from every other broker they
haul for. It also keeps the value text rather than digits, so a spreadsheet
cannot reformat it into `2,026,000,042`.

The year is counted from 2000 rather than written out — 2026 is `26`. In 2100
it becomes `100` and the number grows a character rather than wrapping back to
`00` and colliding with 2000; the first load of 2100 is `TTL100000001`.

That century roll is the one place the plain-text sort gives out, since `100`
sorts ahead of `26` on the first character. Orders within a century still sort
correctly among themselves, and `createdAt` is on every order for a true
chronological sort.

The sequence lives in `counters/orderNumber-{year}` (`{ year, last, updatedAt }`)
and is advanced by a Firestore transaction in `/api/orders/number`. It has to
be a stored counter rather than "one past the highest number so far": that
query is one two brokers pressing Save in the same second can both answer with
the same value. The counter is **closed to the client SDK** — a client that
could write it could wind it back and put a number already printed on a rate
confirmation onto a second load.

A number is spent when it is drawn, so a save that fails afterwards leaves a
**gap in the sequence**. That is deliberate: reissuing the number would let two
loads carry one number across rate confirmations, BOLs and invoices, and gaps
cost nothing since the numbers still sort.

#### Imported and historical orders

Every order carries a sequence number, including the ones from BATS. Imported
orders used to put the BATS id in `orderNumber`; they now get a real sequence
number like any other, and the BATS id stays where it always was, in `batsId`.

`assignOrderNumbers()` in the import numbers each run **in creation order
within each year**, using `createdAt` — which for a BATS order is the BATS
order date (CSV column 7), not the day it was imported. Same-day ties are
broken by BATS id, which is itself sequential, because many exported rows carry
a date with no time.

Orders **already in Firestore** are numbered by
`scripts/backfill-order-numbers.js` (`--dry-run` first), which applies the same
rule across the whole collection at once. That is a separate pass rather than
part of the import because an import only sees the rows in one CSV: importing
2024 after 2023 would otherwise hand the older loads the higher numbers.

Two rules make all of this safe to re-run:

- **An issued number is never reissued.** Anything already matching the
  sequence format is left alone, by the import and the backfill alike. The
  number is on rate confirmations, BOLs and invoices that have left the
  building.
- `orderNumber` and `previousOrderNumber` are in the import's `PRESERVE` list,
  so a refresh cannot overwrite them.

Whatever an order was called before is kept in `previousOrderNumber` — a BATS
id, or one of the old random `TTL-2026-4821` numbers, which have no other home.

#### Which number a load is shown under

Having a sequence number is not the same as leading with it. **A BATS-era load
still goes by its BATS id** — on its header, in every list, and on the BOL,
invoice and rate confirmation that go out under it. The company worked those
loads under that number for years: it is what a carrier has in their file, what
a client puts on a remittance, and what a broker types into a search. A load
booked in TTMS leads with its sequence number.

`orderDisplayNumber()` in `src/types/order.ts` is that rule, and every screen
and document goes through it rather than reading `orderNumber` directly.
`orderAltNumber()` gives the load's other number, shown underneath — never
instead. The documents search matches on either, because staff search by both.

So two conventions run side by side, permanently. That is a split along a line
that already exists — the old system and this one — and it settles itself as
BATS-era loads close out.

### `laneMiles` and `laneMilesSource`

Distance between the order's two addresses. **Which method produced it is
recorded alongside the number**, because the two are not interchangeable — an
estimate must never be billed against.

| `laneMilesSource` | Method | Cost | Accuracy |
|---|---|---|---|
| `"estimate"` | Great-circle distance between the two ZIP centroids (US Census ZCTA table at `src/lib/data/zipCentroids.json`), times a circuity factor for roads not running straight. `src/lib/routeDistance.ts`. | Free, offline | ~5% typical; mountain lanes ~17% low |
| `"routes"` | Google Routes API, real road miles. `src/lib/routeDistanceGoogle.ts`. | **Billed per lookup** | Exact |
| `null` | Not worked out — no ZIP, or lane distances switched off. | — | — |

An admin picks the method for the whole company in Settings → Lane Distance;
it is stored in `appSettings/general` (below). The mode is read **server-side**
in `/api/route-distance` and never taken from the request, so a client cannot
run up a Routes bill by asking for it.

If Google Routes is selected but fails — no key, billing lapsed, an address it
cannot route — the order silently falls back to the free estimate, records
`"estimate"` as the source, and the form says so. Showing a rougher number
beats showing none.

Stored on the order rather than recomputed on read: it is looked up once, when
the order is created or first viewed without one. That keeps the figure a
broker quoted against fixed, and under Routes it is what stops every page view
from costing money.

`laneMilesAt` records **when the number itself was produced**, not when the
order was saved. The two only coincide under the estimate. Under Routes a lane
is answered out of `laneDistances` forever after its first lookup, so an order
created today can store a figure Google gave a year ago — and that is what the
date says. `/api/route-distance` returns it as `calculatedAt`, off the server
clock, taking the lane's own `lastRefreshedAt ?? createdAt` on a cache hit. An
admin recheck moves it with the mileage. It is null on orders written before
the field existed, which is why every screen hides the line rather than showing
a blank.

### More than one pickup or delivery

A load can stop at up to five pickups and five deliveries. The **first** of each
is still the order's own fields — `shipperId` / `shipperName` / `origin` /
`pickupDate` and `consigneeId` / `consigneeName` / `destination` /
`deliveryDate` — and any further ones are listed in `extraPickups` and
`extraDeliveries`:

```
OrderStop
  partyId    : string            // → parties/{partyId}
  partyName  : string
  address    : Address
  date       : Timestamp | null  // appointment, or first day of a window
  dateEnd    : Timestamp | null  // last day of the window
```

It is built that way, rather than as one list of every stop, so that every
query, index, dashboard view, PDF and import that reads the first-stop fields
keeps working on every order with no migration. Both lists are absent on a
load with one of each. Read the whole trip through `orderPickups()` /
`orderDeliveries()` in `src/types/order.ts`, never the two lists alone.

- **The route is driven in the order shown**: every pickup, then every
  delivery. The map link passes the stops in between as waypoints, and
  `laneMiles` is the sum of each leg, each looked up as an ordinary two-stop
  lane — so under Google Routes a leg already in `laneDistances` is not bought
  again, and a trip with a new leg waits for the button like a new lane does.
  If any leg is an estimate, the total is labelled one.
- **`stopPartyIds` exists so a party's page can find a load it is only the
  second pickup on.** Firestore cannot look inside a list of maps; it can ask
  `array-contains` of a list of ids. `src/lib/orderWrites.ts` works it out in
  the same write as the stops, and the browser cannot send it. It needs the
  `stopPartyIds` + `createdAt` index; until that is built the party page lists
  everything else and skips these.
- Search covers the extra stops' party names and cities too.

## Collection: `appSettings`

Company-wide settings, as a single document. One doc rather than one per
setting: there are few, they are read together, and one document is one read.

```
appSettings/general
  laneDistanceMode : "off" | "estimate" | "routes"   // default "estimate"
  dateFormat       : "d-mmm-yyyy" | "mm/dd/yyyy" | "dd/mm/yyyy"  // default "d-mmm-yyyy"
  celebrations     : boolean         // default true — see celebrationRuns below
  celebrationTemplates : {           // the wording of that post, edited by HR
    birthday    : string             // "Happy birthday to {names}."
    anniversary : string             // "Congratulations to {name} on {years} with us today."
  }
  clientPaymentMethods  : PaymentMethod[]   // how the client pays us — default []
  carrierPaymentMethods : PaymentMethod[]   // BATS "Carrier Pay Terms" — default []
  brokerFeeTermOptions  : PaymentMethod[]   // BATS "Broker Fee Terms" — default []
  presence         : boolean         // default true — the chat status and attendance check-in; see presence below
  plannerRollout   : {               // who has the new Planner (2026-11-24); absent = nobody
    stage        : 'nobody' | 'chosen' | 'optIn' | 'everyone'
    chosenEmails : string[]          // lower-cased, up to 200
  }
  updatedAt        : Timestamp
  updatedBy        : string          // email or uid of the admin who changed it
```

Readable by any allowed user — a broker's order form has to know whether to
show a distance. Written only through `PUT /api/app-settings`, admin-only, like
every other collection that shapes app behaviour. The default is `"estimate"`
and not `"routes"`: a default must never be the option that spends money.

`GET /api/app-settings` also returns `chosen` — which of these keys are
actually stored rather than running on their default. Settings Home uses it
for "decide whether reminder emails go out": off by default and off by choice
look the same otherwise, and only one of them is a decision.

`plannerRollout` is the exception to "readable by any allowed user": it is
read and written only through `/api/planner/rollout`, never `/api/app-settings`,
because it names people. Anybody gets the stage and whether **they** are
named; `settings.manage` gets the list (`?full=1`) and saves it, logged under
the `planner` area. It grants nothing — see `src/types/planner.ts`.

### Collection: `settingsChanges` — the settings change log (2026-11-23)

One document per save of a company setting: who, when, and what it was
before. Shown in Settings → Change log, and as the "Last changed by" line under
every Settings page title. Types in `src/types/settingsChange.ts`, writing and
reading in `src/lib/settingsChangeServer.ts`.

```
settingsChanges/{autoId}
  area:      'dateFormat' | 'presence' | 'reminderEmails' | 'sessionPolicy'
           | 'laneDistance' | 'paymentTerms' | 'celebrations' | 'quoteRates'
           | 'agreementTerms' | 'leadSources' | 'sites' | 'teams' | 'workGroups'
           | 'schedules' | 'holidays' | 'breakReminders' | 'backOnTime'
           | 'officeNetwork' | 'planner'
  summary:   string            // "Changed lane distance", "Added the site Zona 10"
  changes:   { field, from, to }[]   // words, ready to print; at most 30
  truncated: boolean           // more fields changed than were kept
  byUid, byEmail, byName: string
  at:        Timestamp
```

- **Server-written only.** No Firestore rule matches the collection, so the
  browser can neither read nor write it; `GET /api/settings-changes` is the
  only way in, and it narrows the entries to the areas the caller could change
  (`AREA_PERMISSIONS`). Nothing to deploy.
- **Append-only.** No route edits or deletes an entry.
- **Written beside every save**: in the same batch where the route makes one
  write (`app-settings`, `quote-rates`, the agreement terms, lead sources,
  sites, teams, work groups), and just after it where the write is inside a
  helper (the attendance settings). A save that changes nothing writes nothing.
- **Agreement terms keep both whole texts** (up to 20,000 characters each), so
  the change log can show the change as tracked changes. Everything else is
  diffed field by field into short words.
- **Not people.** Adding, removing and restoring people is `peopleEvents`;
  roles, permissions and details are not copied here, because a person's
  details carry payroll fields this log must never hold.
- Read newest first with one `orderBy('at')` (a single-field index Firestore
  keeps by itself), or by `area` alone with an equality filter — neither needs
  a composite index.
- **`settingsChangesLatest/{area}`** holds a copy of the newest entry for each
  area (who, when, the summary and `entryId`; not the before-and-after),
  written in the same batch as the entry. It is what the "Last changed by"
  line under every Settings page title reads — one document per area instead
  of a scan of the log on every page view. Closed to the browser the same way.

### `appSettings/quoteRates` — the quote calculator's rate card

A second document in the same collection, kept apart from `general` because
`general` is read on nearly every page and this one only by the calculator.
Types, defaults, validation and every bit of pricing maths are in
`src/types/quoteRates.ts`.

```
appSettings/quoteRates
  trucks : TruckType[]               // in the order the calculator lists them
    id      : string                 // stable slug — "flatbed"
    code    : string                 // "F", "L/RGN"
    name    : string
    pricing : "perMile" | "hourly" | "towing"
    perMile : { partial, ltl, tl }   // each { low, high } $/mile, or null = not offered
    hourly  : { low, high } | null   // $/hour — the Landoll
    towing  : { localUpToMiles, local, long } | null
              // each tier { hookup: {low, high}, includedMiles, perMile: {low, high} }
    limits  : { lengthFt, widthFt, heightFt, weightLb } | null  // null on any = not checked
    notes   : string
    market  : "van" | "reefer" | "flatbed" | null
  market : { van, reefer, flatbed, asOf: "YYYY-MM-DD", source }  // $/mile, broker to carrier
  targetBrokerFee : number           // default 500 — flags a quote under it, never refuses one
  ushipFeePercent : number | null    // pre-fills the uShip column
  updatedAt, updatedBy
```

**Absent until somebody saves it.** Until then `GET /api/quote-rates` answers
with `DEFAULT_QUOTE_RATES`, which are the old "Calculator" Google Sheet's
numbers, and says `isDefault: true` so the calculator can tell the broker so.

The per-mile rates are what the **client** is charged. The `market` figures
are DAT's free weekly national averages, which are what brokers pay
**carriers**, so the calculator compares them with driver pay, never with the
price. There is no free live source of lane rates; an admin types these in.

Read through `GET /api/quote-rates` (`orders.create`, `settings.manage` or
`quoteRates.manage`), written whole by `PUT` (`settings.manage` or
`quoteRates.manage`). Re-validated on read, so a hand edit in the Console that
breaks it puts the defaults on screen rather than a NaN in a quote. Nothing the
calculator works out is stored; "Apply to order" only fills the order form's
Total Tariff and Broker Fee.

### Price and Terms: `PaymentMethod`, `OrderPaymentTerms`, `ComplexTerms`

BATS's "Price and Terms" block, adapted. BATS's *Total Tariff* is `agreedRate`
here; *Carrier Pay* and *Broker Fee* are the fields of the same names.

```
PaymentMethod {                     // one option in Settings → Payment terms
  id        : string                // client-generated, stable across renames
  name      : string                // "COD - Cash", "Charge on Dispatch", "ACH"
  feeType   : "none" | "flat" | "percent"
  feeAmount : number                // dollars for flat, 3 = 3% for percent, 0 for none
  feePayer  : "client" | "carrier" | "company"   // the default; "company" = TTL absorbs it
}
```

Three lists of these, one per dropdown: `clientPaymentMethods` (how the client
pays us — not in BATS), `carrierPaymentMethods` (BATS *Carrier Pay Terms*) and
`brokerFeeTermOptions` (BATS *Broker Fee Terms*).

On the order:

```
clientPayment  : OrderPaymentTerms | null
carrierPayment : OrderPaymentTerms | null   // null while complex terms are on
brokerFeeTerms : OrderPaymentTerms | null   // null while complex terms are on
specialTerms   : string                     // free text, BATS "Special Terms"
clientFeeMode? : "included" | "additional"  // 2026-12-07; absent = "additional"
complexTerms   : ComplexTerms | null        // null unless enabled
  enabled, customerPaysBroker, customerPaysBroker2, customerPaysCarrier,
  carrierPaysBroker, brokerPaysCarrier       // each number | null (blank = nothing on that leg)
  legTerms?    : { [leg]: LegTerms }          // 2026-12-07; only legs somebody filled in
    methodId?, methodName?                    // copy of the option…
    feeType?, feeAmount?, feePayer?            // …fee and all, taken of this leg's amount
    when?        : "before_pickup" | "at_pickup" | "on_delivery" | "days_after_delivery" | "on_date"
    days?        : number                     // 1–365, with days_after_delivery
    date?        : "YYYY-MM-DD"               // with on_date
```

All optional — every order older than this has none of them.

An `OrderPaymentTerms` (`methodId`, `methodName`, `feeType`, `feeAmount`,
`feePayer`) is a **copy** of the option when it was picked, not a reference: an
admin changing a fee or removing an option does not rewrite loads already
booked. `feePayer` starts as the option's default and may be changed on the
load; the fee itself may not. A percentage fee is taken of `agreedRate` (client
side), `carrierPay` (carrier) or `brokerFee` (broker fee terms) — `feeBase()` —
and worked out when shown, so a corrected rate cannot leave a stale fee behind.

Complex terms replace the two terms dropdowns, as in BATS. "Remaining carrier
pay" is `carrierPay − (customerPaysCarrier + brokerPaysCarrier − carrierPaysBroker)`
and "remaining broker fee" is `brokerFee − (customerPaysBroker + customerPaysBroker2
+ carrierPaysBroker − brokerPaysCarrier)`; both are $0.00 when every dollar is
accounted for. See `src/types/paymentMethod.ts`.

`legTerms` says how and when each leg is paid. A leg's method is picked from
the list for whoever receives it (`LEG_METHOD_SIDE`: client methods for what the
client pays, Carrier Pay Terms for broker → carrier, Broker Fee Terms for
carrier → broker), and copies the option with its fee.
The client's legs print on the SA under each part ("Wire · Before pickup"),
which makes them part of the SA's `payment` fingerprint — changing one after
the SA is sent holds it. They are added to a part only when set, so a load
without them fingerprints as it always did. `cleanComplexTerms()` runs in the
form and in `orderWrites.ts`, and drops terms on a leg with no amount. The
carrier's side prints on the Dispatch Sheet (2026-12-07) through
`carrierPaymentDetails()` in `src/types/loadConfirmation.ts`: Carrier Pay Terms
and any fee the carrier pays on a plain load; on a complex load the legs that
touch the carrier (collected from the customer, paid by TTL, paid to TTL) with
method, timing and fee. Fees are worded as an amount and the method that causes
it ("$18.00 Quick pay fee (2%) off the total pay", "Includes $15.00 Card fee
(3%)"), never who pays; the customer's fees never reach the carrier, whose
collected amount simply includes them. Copied onto the carrier link as `payment`, and part of
the sheet's `pay` fingerprint only when it says anything, so sheets with no
carrier pay terms were not held when this shipped.

**Client payment fees** (`src/types/clientFees.ts`, the one definition). Only
fees the client pays count. On a complex load each client leg is charged its
own method's fee, or Client Payment Method's when it names none, taken of the
leg's amount; otherwise Client Payment Method's fee is taken of the price
before fees. `clientFeeMode` says where they go:

- `additional` (and absent) — **charged on top**. `agreedRate` is the price
  before fees. The SA names each fee with its method (on each part for a
  complex load) and shows "Total with fees" (`totalWithFees` on the link,
  outside the fingerprint because the rate and payment block it comes from
  are in it); the invoice lists each fee and adds it to TOTAL DUE. A plain
  load's SA wording is unchanged from before, so no sent SA was held.
- `included` — **in the Total Tariff**. The form saves `agreedRate` with the
  fees in it and nothing the client sees mentions one: Freight
  Transportation absorbs it, and a complex part prints with its fee in it.
  `subtotalOf()` takes them back out (a percentage is undone exactly), so
  nothing extra is stored.

The lists are validated by `validatePaymentMethods()` in the panel and again in
`PUT /api/app-settings`, under `settings.manage`.

### `CommodityItem`

One line of freight. A load is often a mix of objects of different sizes, so
weight and dimensions live per item rather than on the order.

```
{
  id            : string          // client-generated; React key only
  description   : string
  quantity      : number          // pieces on this line
  length        : number
  width         : number
  height        : number
  dimensionUnit : "in" | "ft" | "cm" | "m"
  weight        : number          // per PIECE, in weightUnit
  weightUnit    : "lb" | "kg"
}
```

Units are stored beside the numbers rather than normalised, so a dimension
reads back in the units it was quoted in. Convert with the helpers in
`src/types/order.ts` (`toInches`, `toPounds`, `itemWeightLb`, `itemVolumeFt3`).

`order.commodity`, `order.pieces` and `order.weight` are derived from this
array on every save and kept because order lists, the BOL/invoice PDFs and the
agreement emails read them directly. Orders written before this array existed
have no `commodities` field — read them through `orderCommodityItems(order)`,
which collapses the legacy fields into a single dimensionless line.

Each line may also carry `value` (`number | null`, USD) — the declared worth
of the goods on that line, for **all** its pieces (unlike `weight`, which is per
piece). `order.commodityValue` is their sum, derived on save like `pieces` and
`weight` (`totalCommodityValue`). Null or absent on either means nobody entered
one; it is never written as 0 for "unknown". It is not the rate.

On a load with more than one pickup or delivery, each line may also say where
it goes on and comes off: `pickupStop` and `deliveryStop` (`number | null`), a
position in `orderPickups()` / `orderDeliveries()` — 0 is the order's own
shipper or consignee, 1 the first of `extraPickups` / `extraDeliveries`, and so
on. Null or absent means nobody said. Positions rather than party ids because
one company can be two stops on a load and a typed-in stop has no id; the cost
is that removing a stop shifts the ones after it, so the order forms renumber
the lines when that happens (`remapItemStops`). Read them through
`itemStop()`, which answers 0 when there is only one stop of the kind and
treats a position past the end as unsaid. The BOL prints them as a "Picked up
at / Delivered to" column and lists what is loaded or unloaded at each stop.

### `OrderStatus` enum
```
"quote"          — initial quote, not yet accepted
"booked"         — client accepted the rate
"carrier_assigned" — RETIRED 2026-10-09; read as "booked", never written
"shipper_signed" — "Client Signed": Load Confirmation e-signed by the CLIENT,
                   or marked by hand by staff (change log names who)
"carrier_signed" — Carrier Agreement e-signed
"in_transit"     — picked up, en route
"delivered"      — delivered; awaiting BOL + invoice upload
"completed"      — client paid and driver paid (see Payments below)
"cancelled"
```

**Completed waits on payment** (2026-10-29). `updateOrderAsCaller()` refuses
`completed` until `paymentsMissing()` (`src/types/orderPayment.ts`) is empty,
and a delivered load moves there by itself when the last payment is recorded.
Loads already Completed before this are left as they are.

**The client signs first.** `shipper_signed` ranks *below* `carrier_signed` in
`STATUS_RANK` — the Carrier Agreement is not sent until the client has signed
the Load Confirmation, because a rate confirmation commits us to paying a
carrier for freight nobody has yet agreed to pay us for.

`shipper_signed` is a misnomer kept on purpose: live orders carry the string and
renaming a stored status is a migration, not a rename. It is shown as **Client
Signed**, the document goes to `clientId`, and it is stored in
`shipperSignedAt` / `shipperSignerName` / `shipperSignerIp`.

### Dispatching without the client's signature

The one way past that gate, held by admin and dispatch through the
`orders.waiveSignature` permission and grantable to anyone else individually.

| Field | Meaning |
|---|---|
| `signatureWaivedAt` | When the waiver was made. Non-null **is** the waiver. Never cleared. |
| `signatureWaivedByUid` / `signatureWaivedByName` | Who decided. |
| `signatureWaivedReason` | Free text, optional, capped at 500 characters. |
| `signatureWaived` | Boolean mirror of `signatureWaivedAt != null`. |

Written **only** by `POST /api/orders/{id}/waive-signature` through the Admin
SDK; `signatureRecordUnchanged()` in `firestore.rules` refuses all of them from
the client, alongside both sets of signature fields.

A waiver is **not** a signature. `shipperSignedAt` stays null, nothing is
fabricated on the audit trail, and the Load Confirmation can still be sent and
signed afterwards. Application code asks `clientSignatureSatisfied()` in
`src/types/order.ts` and never tests the fields directly.

`signatureWaived` exists solely because Firestore cannot ask "null **or**
absent" in one query, and the dashboard's unsigned-agreements figure is an
aggregation. It must be present on every order —
`scripts/backfill-signature-waived.js` puts it there.

### Suborders
A suborder is simply an `orders` document where `parentOrderId` is set to the primary order's ID.
This allows:
- Different carriers per suborder
- Different pickup/delivery dates
- Separate BOL per shipment leg

To fetch all suborders of a primary order:
```ts
query(collection(db, 'orders'), where('parentOrderId', '==', primaryOrderId))
```

> **Subcollection:** `orders/{orderId}/documents` — order-level docs (BOL, Invoice, Carrier Agreement, Shipper Agreement)

### Payments on an order — `paymentMarks` (2026-10-29)

Server-kept map on the order, written only by `POST/DELETE
/api/orders/{id}/payments` (`orders.payments` — admin and finance) and by the
driver's link. Each mark is `{ at (epoch ms), byUid, byName, via: 'staff' |
'driver', fileIds, note }`; `fileIds` are `orderFiles` of kind
`payment_proof`, which are kept when a mark is undone.

| Mark | Ordinary load | COD load |
|---|---|---|
| `clientPaid` | staff — the client paid us | the driver ("the client paid me in full", proof required) or staff |
| `driverPaid` | the driver or staff — **proof always required** | not needed: the COD payment was the driver's pay |
| `brokerPaid` | — | staff only — the carrier paid us our share |

A load is COD when its complex terms put money on Customer Pays Carrier, or
its Carrier Pay Terms option has "COD" in its name (`isCodLoad()`).

### The driver's reports — `driverProgress`, `driverLocation` (2026-10-29)

Server-kept, written only from the driver's link. `driverProgress` is a map
from step (`arrived_pickup`, `picked_up`, `in_transit`, `arrived_delivery`,
`delivered`) to `{ at (epoch ms), point: {lat, lng, accuracy} | null, photoId? }`.
`driverLocation` is the last location sent, `{ lat, lng, accuracy, at }`.
Picked up / In transit move the status to `in_transit` and Delivered to
`delivered` — forward only, and only once the load is at least Carrier Signed.

## Collection: `driverLinks` — the driver's link (2026-10-29)

`driverLinks/{token}`, token = 48 random hex characters. Closed to the client
SDK (no rule); read and written only by `/api/orders/{id}/driver-link` (staff)
and `/api/driver/{token}` (public). See `src/types/driverLink.ts`.

| Field | Type | Notes |
|---|---|---|
| `orderId`, `orderNumber` | string | |
| `carrierId` | string | the link stops working when the load's carrier changes |
| `driverName`, `driverPhone`, `driverPhoneRegion` | string | copied from the order when made; the phone (or the order's current one) opens it |
| `createdAt`, `expiresAt` | Timestamp | 45 days |
| `createdByUid`, `createdByName` | string | |
| `revokedAt` | Timestamp \| null | set by Switch off, or when a newer link is made |
| `accessKey` | string | set on the first right phone answer; the cookie carries it |
| `verifyFailures` | number | ten locks the link |
| `lastSentTo`, `lastSentAt` | string, Timestamp \| null | the last email |

Queried by `orderId ==` alone (automatic single-field index). Pictures from
the link land in `loadPhotos` with `uploadedByUid: ''` and `uploadedVia:
'driver'`; the Picked up and Delivered pictures (both required) are `proof`
pictures at the pickup and delivery stop, and `driverProgress[step].photoId`
points at them.

---

## Collection: `loadPhotos`

Pictures of a load — at pickup, in transit, at delivery, and of any damage.
An order has any number, so they are their own collection rather than a path on
the order. Top-level rather than `orders/{id}/photos` because the Documents
screen lists them across every load, and a collection-group query would need an
index scope the service account cannot create. Types: `src/types/loadPhoto.ts`.

| Field | Type | Notes |
|---|---|---|
| `orderId` | string | The load. The only link — no ownership is copied here. |
| `caption` | string | Optional, up to 300 characters. |
| `stage` | `commodity` \| `truck` \| `location` \| `proof` \| `other` | Shown as "Type". Chosen by the uploader, per picture, before it is saved — there is no default. `truck` is the driver's truck and trailer, which the SA review asks for. `proof` is evidence (damage, a broken seal). Pictures saved before 2026-10-21 carry the old list — `pickup`, `in_transit`, `delivery` read as Commodity, `damage` as Proof, `signed_sa` as Other (`normalizeStage()`); nothing was rewritten. An old `signed_sa` picture still counts as a signed SA — see below. A signed SA is now uploaded on the Documents tab, not as a picture. |
| `commodity` | string | The load's commodity summary, filled in by the server. No longer asked on upload; older pictures may name one commodity line. Copied, not linked. |
| `commodityKey` | string | `commodityKey(commodity)` — lower-cased, spaces collapsed. |
| `location` | string | Which stop it was taken at, e.g. `Pickup 2 — Acme Steel, Dallas, TX` (`photoLocationChoices()`), or `''`. Copied as text, not a stop index, because removing a stop shifts the ones after it. Absent on pictures saved before 2026-10-21; read as `''`. Always `''` on a commodity picture since 2026-11-10, which uses the two fields below instead. |
| `pickupAt` | string | Commodity pictures only: the pickup the freight leaves from, one of `photoLocationChoices(order, ['pickup'])`, or `''`. Added 2026-11-10; an older commodity picture's single `location` starting "Pickup" is read into it by `routeOf()`. The server clears it when the type is anything else. |
| `deliverTo` | string | Commodity pictures only: the delivery the freight goes to, the same way, from the `delivery` stops. An older `location` starting "Delivery" is read into it. |
| `commodityItemId` | string | Commodity pictures only: the freight line (`CommodityItem.id` in the order's `commodities`) the picture shows, or `''`. Added 2026-11-10. Set by "Add picture" on a line in the order's Freight section, or by "Which commodity?" in the tray and the viewer. The server keeps it only when the load has a line with that id, and then labels the picture with the line's description. **While linked, the picture's `commodity`, `pickupAt` and `deliverTo` are read from the line every time it is served** (`toLoadPhoto()` with the order) — the stored values are only a fallback for a line since deleted — so changing the line's stops in Freight moves its pictures with it. Absent on older pictures; those are matched to a line by `commodityKey` instead (`photosForItem()`). |
| `width`, `height` | number | Pixels of the stored picture. |
| `uploadedByUid`, `uploadedByName` | string | |
| `createdAt` | timestamp | Server time. |

**Closed to the browser** (`allow read, write: if false`). Visibility is the
parent order's, checked fresh on every read by `/api/orders/{id}/photos` and
`/api/documents/photos`. The files are `load-photos/{orderId}/{photoId}.jpg`
and `…_thumb.jpg`, **worked out from the two ids and never stored** — see
`loadPhotoPath()`. The browser shrinks every picture to 2560 px JPEG before
upload (Vercel refuses a body over 4.5 MB), which also applies the phone's
rotation and drops its GPS data.

Two fields on the order go with it, both written by the server only:

- `coverPhotoId` — the load's profile picture, shown beside its number in the
  order header and the orders list. The first picture uploaded becomes it;
  anybody who can see the load can change it. When it is removed, the oldest
  remaining picture takes over.
- `photoCount` — kept with `FieldValue.increment`. Absent means none.

Removing a picture is limited to its uploader and holders of `orders.viewAll`,
because a load photo is often the evidence in a damage claim. Queries use only
single-field indexes (`orderId ==`, `createdAt desc`) — nothing to deploy.

---

## Collection: `orderFiles`

Any other file on a load — receipts, scale tickets, customs papers, permits,
emails — any number, any type, up to 25 MB each. Shown under "Other files" on
an order's Documents tab. See `src/types/orderFile.ts`.

```
orderFiles/{fileId}                 // fileId is random, made by the browser
  orderId        : string
  name           : string           // as it was on the uploader's computer
  kind           : "signed_sa" | "signed_ca" | "carrier_invoice" | "bol_copy" | "client_invoice"
                 | "rate_confirmation" | "receipt" | "customs" | "permit" | "insurance"
                 | "correspondence" | "other"
  note           : string
  contentType    : string           // read off the stored object, not the request
  size           : number           // bytes, likewise
  uploadedByUid  : string
  uploadedByName : string
  createdAt      : Timestamp

  // signed_sa / signed_ca only — see "Verifying a signed copy" below
  review         : "pending" | "approved" | "rejected"   // absent = approved (before reviews)
  detected       : map | null       // what TTMS read off the PDF (signatureReader.ts)
  signature      : map | null       // signer, date, time, zone, IP, method, reference,
                                    // enteredByUid/Name/At, source: pdf | pdf_edited | typed
  reviewedByUid  : string
  reviewedByName : string
  reviewedAt     : Timestamp
  rejectReason   : string
```

The file is at `order-files/{orderId}/{fileId}`, worked out from the two ids
and never stored. That prefix is **create-only** in `storage.rules` — the
BOL/POD arrangement, used instead of the load-photo one because a Vercel
function refuses a body over 4.5 MB. The browser uploads, then
`POST /api/orders/{id}/files` checks `canSeeOrder()` and that the object is
really in that order's folder before writing the record (`create()`, so one
upload cannot be filed twice). Listing, signed links, edits and deletes go
through the same route; removing is the uploader or `orders.viewAll`. The
collection is closed to the client SDK. `orders.fileCount` counts them.
Adding and removing write the order's change log.

**The Signed SA slot.** `kind: "signed_sa"` is the client's agreement signed
some other way than the link — a scan, a PDF or a photo, PDFs and pictures
only (checked on registration). It is kept out of "Other files" and shown in
its own slot, in Client Confirmation and as **Signed SA** on the Documents tab
(`SignedSaUploads.tsx`); the upload disappears once the client e-signs.
`POST /api/orders/{id}/signed-sa-confirmation` (`orders.sendAgreement`) emails
the client that their acceptance is registered with those files attached, to
the SA's contact and CC list, and records it on the order as
`paperSaConfirmedAt` / `paperSaConfirmedTo` / `paperSaConfirmedByName`
(server-kept fields) and in the change log.

**The Signed Carrier Agreement slot** is the same for the carrier:
`kind: "signed_ca"`, shown in the Carrier section and as **Signed Carrier
Agreement** on the Documents tab. The confirmation route takes
`{ party: "carrier" }`, emails the carrier's address and the carrier review's
CC list (never the client — it quotes carrier pay), and records
`paperCaConfirmedAt` / `paperCaConfirmedTo` / `paperCaConfirmedByName`.
Moving a load to **Carrier Signed** by hand needs at least one `signed_ca`
file (`signedSaProof(orderId, 'carrier')`), enforced in `updateOrderAsCaller()`.

**The Carrier Invoice, BOL copy and invoice copy slots** (2026-10-28) are
three more kinds with places of their own, kept out of "Other files" and drawn
by `OrderFileSlot.tsx`. None is reviewed — they prove nothing TTMS acts on.
`carrier_invoice` is the carrier's bill to us: a row on the Documents tab and a
slot in the Carrier section, on any load with a carrier and on every BATS
load. `bol_copy` and `client_invoice` are the BOL and the client invoice as
they were sent from BATS, uploaded on the BOL and Invoice rows of a
`recordImport` load only. They are deliberately not written into
`bolStoragePath` / `invoiceStoragePath`: those are TTMS's generated documents,
which Generate overwrites. So the dashboard's "missing BOL" and "not invoiced"
counts still read only those two fields.

**Changing the client or carrier undoes their signature** (2026-10-13,
`planPartySwap()` in `src/lib/orderWrites.ts`, in the same save). The
previous party's e-signature fields and `paper*Confirmed*` come off the
order, and `clientChangedAt` / `carrierChangedAt` is stamped, after which
`signedSaProof()` and the confirmation email count only signed paper
uploaded since then. The status steps back only from that party's own
signed step: Client Signed → Booked; Carrier Signed → Client Signed, or
Booked when the client side was only a waiver. A load in transit or later
keeps its status. Assigning a first carrier changes nothing. A waiver is not
touched: it is a recorded decision about the load and is never cleared.

**A signed SA by hand.** Moving a load to Client Signed without an
e-signature needs at least one **approved** `orderFiles` of kind `signed_sa`
on it, or a `loadPhotos` picture of stage `signed_sa` saved before 2026-10-21
(Pictures no longer offer it), uploaded since the client last changed
(`signedSaProof()` in `src/lib/signedSaProof.ts`, two equality queries — no
composite index). `updateOrderAsCaller()` refuses
the move without one, and the change-log entry says it was by hand and on
what. The button is greyed out until then, from
`GET /api/orders/{id}/signed-sa-proof`, which also says how many wait.

### Verifying a signed copy

Every `signed_sa` / `signed_ca` upload arrives `pending`, whoever uploaded it.
A PDF is read on registration for its signature block (BATS SA, BATS dispatch
sheet, TTMS's own signed PDF) and the result kept as `detected`. The uploader
checks or types the details (`signature`); admin and dispatch
(`orders.verifyRecords`) open the file in the review window and approve or
refuse it — on the load, or in the "Signed copies to verify" block on
Approvals (`GET /api/signed-documents`). All of it goes through
`POST /api/orders/{id}/files/{fileId}/signature`.

Approval writes the signature onto the order, in the same transaction as the
change-log entry:

| Order field | Meaning |
|---|---|
| `clientSignatureRecord` / `carrierSignatureRecord` | The signer, date, time and printed zone, `signedAt` (epoch ms), IP, method, reference, the file it came from, who entered it and who approved it. Server-kept. |
| `clientSignatureRecorded` / `carrierSignatureRecorded` | Boolean mirrors, on every order, for the dashboard's unsigned count. |

Not `shipperSignedAt` / `carrierSignedAt`, which stay the e-signature audit
trail. A recorded client signature satisfies `clientSignatureSatisfied()`.
Refusing an approved copy, or removing it (only `orders.verifyRecords` may),
takes its record off the order.

### The Record import label

`recordImport: true` marks a load imported from BATS and never processed in
TTMS. Set by both importers and by `scripts/backfill-record-import.js`, which
also puts the two mirrors above on every order. Changed only through
`POST /api/orders/{id}/record-import` (`orders.verifyRecords`), which records
`recordImportChangedAt` / `recordImportChangedByName` and a change-log entry.
The importers `PRESERVE` it, so a re-import does not put back a label somebody
removed.

## Collection: `saRequests` — "Request SA"

A broker asking dispatch to send the Shipper Agreement (the client's load
confirmation) once the client has accepted the quote. One document per order,
id = the order's id, holding the current round. See `src/types/saRequest.ts`.

```
saRequests/{orderId}
  orderId, orderNumber, clientName : string
  status          : "open" | "sent" | "done" | "returned"
  note            : string           // the broker's note for dispatch
  requestedByUid, requestedByName : string
  requestedAt     : Timestamp
  checks          : { [key]: { byUid, byName, at } }   // dispatch's double check, SA_REVIEW_CHECKS
  sentAt, sentByName, sentTo        // set by send-shipper-agreement
  sentCc          : string[]         // who that send was copied to
  ccEmails        : string[]         // addresses the SA is copied to, max 5; set by dispatch
  doneAt, doneByUid, doneByName     // who closed it — shown to every reviewer
  returnedAt, returnedByName, returnReason
  returnedChecks  : string[]         // double-check keys dispatch marked wrong when sending back (2026-11-12)
  byReviewer      : boolean          // opened by admin/dispatch from Send for Client Signature, not asked for (2026-11-12)
  roundId         : string           // this round's id in rounds/ (absent before 2026-10-09)
  saVersion       : number | null    // the SA version this round sent
  dispatched      : SaReview | null  // the review facts, frozen at the first send
  sends           : [{ at, byName, sentTo, cc, version, kind }]   // every email this round made

saRequests/{orderId}/rounds/{roundId}     // the verification record, kept for good
  …a whole copy of the request above, plus
  kind            : "review" | "direct"   // direct = sent with no request open
  supersededAt    : Timestamp | null      // a newer round replaced it
  archivedAt      : Timestamp
```

- **The record** (`rounds/`) is why a new round can overwrite the request: the
  request is copied into its round, in the same write, when it is sent, done,
  sent back and replaced — a whole copy, never a merge, so an untick is not
  remembered as a tick. A send with no request open writes a `direct-{ms}`
  round with no ticks. `GET /api/orders/{id}/sa-rounds` lists them for anyone
  who can see the load; it is the "Verification record" button on the order.
  A request from before rounds existed is filed as `legacy-{requestedAt ms}`.
- **Asking** (`POST /api/orders/{id}/sa-request`, anyone who can see the load
  and holds `orders.create`) is refused while anything the SA prints is
  missing (`orderReadiness()`), moves the order `quote → booked` in the same
  transaction, adds every `orders.sendAgreement` holder who sees all loads to
  the order's discussion room (creating it if needed) and posts a line there —
  which is what puts it in their chat inbox with a notification.
- **Reviewing** (`PATCH`, `orders.sendAgreement`): ticks, "send back" (with a
  reason; the order returns to `quote`), and "mark done", which needs the SA
  sent and every applicable tick in place. Carrier ticks apply only once a
  carrier is on the load. `{ cc: [...] }` replaces the CC list.
- **Three ticks are gated on files** (`checkBlockedBy()`, read fresh by
  `saGateFactsFor()`): the driver's license (on the order or the driver
  record, not expired), at least one `truck` photo on the load, and a carrier
  operating at least six months (`fmcsa.registry.authorityGranted`, falling
  back to `dotAdded`; unknown is allowed). A tick the files contradict is
  refused, and one whose file later disappears stops counting.
- **CC** survives a new round, from either Request SA or a change reopening
  it, except when the client changed. The send route copies the email to it
  and names it in the change log, the room line and `clientAgreements.cc`.
- **Sending** is still `POST /api/orders/{id}/send-shipper-agreement`, which
  now refuses while an open request has unticked items, moves it to `sent`,
  and posts the e-signature link in the room.
- Listed for the Approvals screen by `GET /api/sa-requests` with single-field
  queries only (`status in`, `doneAt >=`, `requestedByUid ==`) — no composite
  index. Closed to the client SDK.

## Collection: `caRequests` — "Request Carrier Agreement"

The carrier's counterpart of `saRequests`, in the same shape (`party:
"carrier"`, plus `carrierName`), with its rounds at
`caRequests/{orderId}/rounds/{roundId}`. A broker asks from the Carrier
section once a carrier is on the load (`POST /api/orders/{id}/ca-request`);
admin and dispatch work `CA_REVIEW_CHECKS` — the carrier's contact and pay,
FMCSA authority, insurance, identity, age, equipment, stop details, driver,
license, truck pictures, payment setup — and send from the review.

- Both request routes are one module, `src/lib/agreementRequestRoutes.ts`,
  configured by party. Differences: asking for the carrier's needs a carrier
  and moves no status; sending it back moves nothing back.
- `POST /api/orders/{id}/send-agreement` refuses while an open carrier request
  has unticked items, copies `ccEmails`, numbers each carrier link
  (`version` on the token — the nth carrier link for the load), and records
  each send into the round (or a `direct-{ms}` round), as the SA's send does.
- **Resending** (2026-10-13) is the same route, offered as Resend on the
  order and on a review in `sent`. A carrier resend is a new link, so it sets
  `replacedAt` on every earlier carrier link that is unsigned and not
  revoked: the sign route and page refuse a replaced link, so only the newest
  — with the load as it is now — can be signed. A signed link is never
  marked. The route refuses once `carrierSignedAt` is set. A client resend
  is unchanged: the same link, seven more days (`kind: 'resend'`).
- **Changing the carrier** (`updateOrderAsCaller()`, same batch as the
  change) sets `revokedAt` and `revokedReason: 'carrier_changed'` on every
  unsigned carrier link for the load, and writes a change-log line saying so.
  A signed link is kept as it is: it is the record of what that carrier agreed.
  Staff still read every version — Preview or PDF — in the versions list.
- **Changing the load after the Dispatch Sheet went out** (2026-10-19,
  `planCarrierHold()` in `src/lib/carrierAgreements.ts`, same batch as the
  change). When a save changes anything the sheet prints — carrier, carrier
  pay, stops (full address and window), freight, accessorials, dock work,
  carrier instructions, the load's own carrier terms — the newest live
  carrier link gets `heldAt` and `pendingHash`; the sign route and page
  refuse it ("being updated… with a new link"). If the carrier had signed it,
  the order's `carrierSigned*` fields are cleared (the link keeps the
  signature and its PDF), which is what lets send-agreement send again. A
  fresh round opens with `reason: 'changed'`, posted in the load's room. The
  driver is deliberately not part of it. Each send since then stores
  `contentHash` + `sectionHashes` on the link; a link from before is compared
  against the order as it was before the save.
- The carrier items moved off the SA review on 2026-10-09. SA rounds from
  before keep their carrier ticks and still show them in the record.
- `GET /api/sa-rounds?party=carrier` is the carrier verification record;
  `GET /api/sa-requests` lists both kinds for Approvals.

## Collection: `carrierVettings` — proof the carrier was checked (2026-10-28)

The Supreme Court's 2026-05-14 ruling in *Montgomery v. Caribe Transport II*
lets a broker be sued under state law for negligently selecting a carrier. A
vetting record is the evidence for the defence: what TTMS knew about the
carrier at the moment it was hired, frozen. Types in
`src/types/carrierVetting.ts`, server in `src/lib/carrierVetting.ts`.

- **Taken** automatically after every Dispatch Sheet email
  (`trigger: 'dispatch_sheet'`, with its `dispatchVersion`), and by hand from
  **Vetting records** in the order's Carrier section (`'manual'`).
- **Holds** FMCSA's answer asked live at that moment (`fmcsaSource: 'live'`;
  `'stored'` when FMCSA was unreachable and the carrier's last check was kept
  instead), the concerns worked out from it, the carrier's details and
  certificate fields, the driver, licence and truck-picture facts, the load,
  and every Dispatch Sheet review check with who confirmed it and when.
- **Files**: a copy of the SaferWeb page and of the certificate of insurance
  under `carrier-vetting/{orderId}/{vettingId}/`, each with its SHA-256.
  A copy that failed is recorded in `fileErrors` rather than left as a gap.
- **`hash`** is a SHA-256 over the record (`vettingHashInput()`, keys sorted).
  The Carrier Selection File PDF re-checks it and both files on every print.
- **Never updated or deleted.** Written with `create()`; there is no route
  that changes one, and `firestore.rules` closes the collection. One equality
  filter on `orderId`, sorted in memory — no composite index.
- **Every PDF handed out is kept** in `carrierVettings/{id}/prints/{printId}`
  (who, when, SHA-256, what its integrity checks said), with the PDF itself at
  `carrier-vetting/{orderId}/{vettingId}/prints/{printId}.pdf`. It is saved
  before the download is answered; if it cannot be, the download is refused.
  The copy id is printed in each PDF's footer. A subcollection, so a print
  never changes the record or its hash.
- `GET`/`POST /api/orders/{id}/vetting`, `GET …/vetting/{vettingId}/pdf`,
  `GET …/vetting/{vettingId}/prints`,
  `GET …/vetting/{vettingId}/file?which=saferWeb|insurance|print&printId=`,
  all behind the load's own visibility. Shown from **Vetting records** in the
  Carrier section and as a row on the Documents tab.

### The signed SA as a PDF, and every version of it

Nothing new is stored. Each client link (`signing_tokens/{token}`) and each
version it replaced (`signing_tokens/{token}/versions/{n}`) already hold the
full copy the client was shown and, if signed, the signature. The PDF is drawn
from that copy on request by `src/lib/signed-agreement-pdf.tsx` through
`signFormData()` — the same mapping the signing page uses — so it can never
show what the order says today instead of what was signed.

- `GET /api/orders/{id}/agreements` lists every version on the load (both
  links if the client changed), for anyone who can see the load.
- `GET /api/orders/{id}/agreements/pdf?ref={token}~{n}` renders one; with no
  `ref`, the newest signed one. A ref from another load opens nothing.
  The versions list offers each one as **Preview** (drawn in the page by the
  browser's PDF viewer, from the same response) or **PDF** (saved).
- **A version that no longer counts is stamped VOID** — across every page,
  with a red notice saying why, and `VOID` in the file name. `voidNoteFor()`
  in `src/lib/signedAgreements.ts` is the one definition: a client version
  replaced by a revision, a link cancelled because the client or carrier
  changed, or a carrier link with a later carrier link on the load. Every
  render asks it — the staff download and preview, the signer's own
  download (`GET /api/sign/[token]/pdf`) and the signed-copy email. A copy
  already emailed before it was replaced cannot be changed; anything drawn
  since says VOID.
- `?party=carrier` on both does the same for the Carrier Agreement. Each
  carrier send is its own link, so its versions are its links in order (the
  token's `version`, or its place in the list for links sent before
  2026-10-09). The carrier's terms are copied onto each link as `termsText`
  when it is sent (since 2026-10-19), exactly as the client's are; an older
  link has none and shows `DEFAULT_CARRIER_TERMS` from
  `src/types/agreementTerms.ts`, on the signing page and the PDF alike.
- On signing, the signer — client or carrier — is emailed the PDF
  (`src/lib/signedAgreementEmail.ts`); a carrier's copy goes to the carrier's
  address and the link's own `cc`, never to the client.

### What the client's PDF adds from BATS (2026-10-13)

The Shipper Agreement PDF and the quote are laid out after the BATS Shipper
Agreement, in TTL's navy and red (`src/lib/pdfBrand.ts`, which also holds the
letterhead address). To print what BATS printed, a client send copies these
onto the link beside the rest of the snapshot. None of them is part of the
content fingerprint, so a change to any of them never holds a link for
review; links sent before they existed simply leave them off the PDF.

| Field | Meaning |
|---|---|
| `clientContactName` | The contact the agreement was sent to ("Attn:"). |
| `clientAddress` | The client party's `address`, as it stood at the send. |
| `clientPhone` / `clientPhoneRegion` | The client party's main phone and its country. |
| `orderCreatedAt` | The order's `createdAt` — BATS's "Order Date". |
| `firstAvailablePickup` | The order's `firstAvailablePickup`. |
| `photoId` | The load picture drawn on the PDF, or null. Chosen by `clientPhotoId()` in `src/lib/loadPhotosServer.ts`: the profile picture if the client may see it, otherwise the first Commodity picture, then any other eligible one. `truck`, `proof` (and the old `damage` and `signed_sa`) pictures are never shown to a client. Read from `loadPhotoPath()`, so it can only name a file in that order's own folder. |

`freight[]` lines also gain `vehicle` and `vin` when the line is a vehicle.
Those **are** in the fingerprint — the client is confirming which vehicle —
and are added only to lines that have them, so ordinary freight fingerprints
exactly as before. A vehicle load with a live link reads as a freight change
once, on its next save. The signing page shows them too.

A signed PDF also prints a QR code to its signing link and a SHA-256
"digital fingerprint" (`signatureFingerprint()` in
`src/lib/signedAgreements.ts`), worked out from the stored copy on every
render — nothing is stored for either.

### Signer device on an e-signature

`POST /api/sign/[token]` now records, beside name, IP and time, the signer's
user agent (capped at 500 characters) and a readable summary from
`describeDevice()`: `signerUserAgent` / `signerDevice` on the token, and
`shipperSignerUserAgent` / `shipperSignerDevice` or `carrierSigner…` on the
order. Absent on signatures made before 2026-10-08. Server-written only
(`SIGNATURE_FIELDS` in `orderWrites.ts`).

Since 2026-10-15 the signing page also asks the browser about itself and
sends it as `deviceHints` (`DeviceHints` in `src/types/saRequest.ts`): the
model where a Chromium browser gives one (Android mostly — iPhones never
do), whether it calls itself mobile, and the touch-point count that tells an
iPad from a Mac. The cleaned hints are kept on the token only, as
`signerDeviceHints`; the summary now names the kind of device —
"Chrome on an Android phone (model Pixel 8)", "Safari on an iPhone (model
not shared)", "Edge on a Windows computer". Older signatures keep the summary
they were recorded with ("Chrome on Windows"). It is the signer's browser
describing itself: evidence beside the IP, not proof of the hardware.

### Confirming who a signing link is for (2026-10-13)

A signing link no longer opens on the token alone. Before the agreement is
shown, the signer types an email or phone we hold for them — the way BATS did
it. `src/lib/signAccess.ts` is the one definition of a right answer:

- **Client (SA)**: the address the link was sent to, anybody on its `cc`, and
  every email and phone on the client's party, contacts included.
- **Carrier (CA)**: the address it was sent to, its `cc`, and the carrier's
  main, dispatcher and billing emails and phones.

The record is read at the moment of checking, not copied onto the link, so
links already in inboxes work and a corrected number is the one that counts.
Phones match the way the party phone search does (`phoneKeysFor()` /
`phoneSearchKeys()`), so formatting and country codes do not matter.

Two fields on `signing_tokens/{token}`, both server-written:

| Field | Meaning |
|---|---|
| `accessKey` | Random value made on the first right answer. A right answer sets it as two cookies, for 30 days: `ttms_sign_page` on `/sign/{token}` and `ttms_sign_access` on `/api/sign/{token}`. The names must differ — a response keeps one cookie per name. Absent until somebody answers. |
| `verifyFailures` | Wrong answers so far. At 10 the link stops asking. Sending the client's agreement again sets it back to 0; a carrier send is a new link anyway. |

`POST /api/sign/[token]/verify` checks the answer. The page, the signing
route and the signed-PDF download all require the cookie. The PDF route
answers a missing cookie the same way as an unsigned link. Not gated: a link
that is missing, withdrawn, replaced, or expired before it was signed, because
those pages show nothing about the load beyond an order number. Staff previews
on the order are unaffected.

### Accessorials on an order (2026-10-15)

`accessorials` — an array of keys from `ACCESSORIALS` in `src/types/order.ts`
(`ramps`, `winch`, `liftgate`, `tarps`, `pilot_car`…): what the load needs
beyond a truck and a driver. A list only, no prices. Ticked in the Freight
section of the new and edit forms; stored known keys only, in catalog order.
Absent on earlier loads, read through `orderAccessorials()`.

Printed on the BOL and copied, as labels, onto both signing links as
`accessorials` — the client's load confirmation (where it is part of the
`freight` fingerprint, so a change after sending holds the SA for review) and
the carrier's Dispatch Sheet — and shown on their signing pages and signed
PDFs. Renaming or removing a key is a migration: an unknown key is dropped
and stops printing. New keys are **appended**, never slotted in: the catalog
order is part of the SA's fingerprint.

### Additional services and the Total Tariff (2026-11-04)

Some accessorials are a service the client pays for on top of the move —
`PAID_SERVICES`: towing, cleaning, mechanic, auto parts, scaling, forklift,
crane, rigging, storage, lumper, pilot car, police escort, oversize permit
(police escort split out of "Pilot car / escort" on 2026-12-11 — the `pilot_car` key kept its
ticks and now reads "Pilot car"). The Freight form
draws them as a second group, **Additional Services**, and ticking one opens a
cost line in Price and Terms. Anything rarer is typed there by hand.

`serviceCharges` — an array of `{ service, label?, amount, arrangedBy, carrierAmount? }`.
`service` is a `PAID_SERVICES` key, or `'other'` with its own `label` (80
characters at most). `amount` is dollars or null for "not priced yet".
`arrangedBy` is `ttl`, `client`, `shipper`, `consignee` or `carrier` — whose
job it is — or null for not said yet (`shipper` and `consignee` added
2026-11-06). A line arranged by the client, the shipper or the consignee is
always $0 (`notOurCharge()`). A lumper, forklift, crane or rigging line used
at a dock takes its `arrangedBy` from who hires that help — see Loading and
Unloading below. At most 30 lines;
`cleanServiceCharges()` enforces the shape on every save. Read through
`serviceChargeLines()`, never the field directly: a paid service's line
counts only while its accessorial is ticked.

`carrierAmount` (2026-12-11) is what the **carrier** is paid for a line the
carrier arranges — kept on no other line, and absent (never 0) for "not
priced yet". It is separate from `amount`, the client's price, because the two
need not match. It is part of `carrierPay`: the carrier's Freight
Transportation is `carrierPay − Σ carrierAmount` (`carrierFreightPay()`), so a
load from before the field reads as all freight, exactly as it did.

- **The form types the carrier's Freight Transportation**, and saves
  `carrierPay` as that plus the carrier prices (`carrierPayOf()`). The box is
  labelled "Carrier Pay" until the carrier arranges a service. Everything
  that reads `carrierPay` (payments, COD, the payment split, DAT) is unchanged.
- **The Dispatch Sheet** prints either the breakdown (`carrierPayBreakdown`,
  `carrierChargeLines()`, copied onto the link as `charges`) or the one total
  with `carrierAllInclusiveNote()` under it (`payNote` on the link). The
  breakdown is part of the sheet's pay fingerprint, by key, appended only when
  printed. The client's SA is unchanged.
- **Labels are fingerprinted as first written** (`fingerprintLabel()`), so
  renaming "Pilot car / escort" held no sent SA and outdated no BOL.

- **`agreedRate` is worked out, not typed**: carrier pay + broker fee + the
  additional services (`agreedRateFrom()` in `PriceAndTermsSection.tsx`).
  Before 2026-11-04 the rate was typed and carrier pay was worked out from
  it; every load saved that way already adds up. A BATS import stored all
  three separately and may not — the edit form says so before a save
  rewrites the rate. "Carrier pay" here is the carrier's Freight
  Transportation: the carrier's price for a service it arranges is not added
  again, since the client's price for it already is. A Freight-only save that ticks or unticks a priced
  service shifts the rate on file by that cost.
- **The client sees two kinds of line**, on the SA (signing page and signed
  PDF) and the invoice: **Freight Transportation** — carrier pay and broker fee,
  always together, never apart — and each priced additional service, adding
  up to the total. `clientChargeLines()` is the one definition; it prints
  Freight Transportation as the rate less the services, so the lines always add
  up to the printed total. Client links carry them as `charges`.
- **The breakdown is part of the SA's `rate` fingerprint**, appended only
  when there is one, so changing a service's cost holds a sent SA. Links
  sent before it existed fingerprint as they did.
- **The carrier never sees the costs.** The Dispatch Sheet and the BOL print
  the names on their own "Additional services" line, apart from the
  equipment under "Accessorials", so a carrier does not read "Crane" as
  theirs to bring. On the client's SA that names line lists only services
  with no price, since the priced ones are in the breakdown. Only printing
  splits there: the freight fingerprints still hash the accessorial keys.
- **Who arranges each service is required** on the order form (it refuses
  to save without it) and is a line on the SA readiness checklist for any
  load with additional services, since a Freight-only edit can tick one
  without saying. It prints beside the service on the SA and the Dispatch
  Sheet — "Crane (arranged by TTL)" — and is part of both fingerprints
  (`serviceArrangerKeys()`), appended only once one is chosen.
- **A service the client arranges is always $0**, enforced by
  `cleanServiceCharges()` whatever was typed, and the SA and invoice print
  "Arranged by the client" where its price would be.
- Absent on every load from before it existed.

### Transport type on an order (2026-10-21)

`transportType` — the truck or trailer the load moves on ("Open car carrier",
"Flatbed"). Not a freight line's `vehicleType`, which is the vehicle being
shipped. Free text with suggestions (`TRANSPORT_TYPE_SUGGESTIONS`), because
the BATS import brought its own wording. **Required on a new order** —
`createOrderAsCaller()` refuses one without it, except a suborder, which
copies its parent's. Older loads may have `''`; `orderReadiness()` lists it as
missing, and the edit form asks for it whenever the Freight section is open.

Printed on the SA and the Dispatch Sheet (copied onto both signing links as
`equipment`, and part of both `freight` fingerprints — on the carrier's only
when set, so sheets sent before it existed are not held) and on the BOL.
Carrier links sent before 2026-10-21 carry none and show none.

### BOL fields on an order (2026-10-14)

Typed in the Bill of Lading card on the order and printed on the BOL. All
optional; absent on earlier loads, and an unset one prints as an empty box.

| Field | Meaning |
|---|---|
| `truckNumber`, `trailerNumber` | Unit numbers of the truck and trailer. |
| `freightChargeTerms` | `prepaid`, `collect`, `third_party`, or null. |
| `thirdPartyBillTo` | Who pays under 3rd-party terms, free text. Cleared when the terms are anything else. |
| `trailerLoadedBy` | Who loads: `shipper`, `consignee`, `driver` or `third_party`. Only `shipper` and `driver` before 2026-10-15. Edited in Loading and Unloading since 2026-11-06 — see below. |
| `trailerUnloadedBy` | Who unloads, same four values (2026-10-15). Also in Loading and Unloading. |
| | **Both fields may name several parties** (2026-11-12): one answer is still the bare string, two or more an array in catalog order (`DockAnswer`, `dockAnswerForSave()`). The single-answer shape is kept so no sent SA, Dispatch Sheet or BOL reads as changed. Read through `dockEndOf()`, never the field. Shipper and consignee together is warned about, not refused. `loadingHelp` / `unloadingHelp` apply whenever `third_party` is among them. |
| `loadingRoles` / `unloadingRoles` | Only while two or more parties share that end, else null (2026-11-12): `{ parties: { shipper?: { does, brings }, … }, notes }` — each party's job (required) and what they bring (optional), plus anything else. **Not printed.** `composeDockConditions()` builds `loadingConditions` / `unloadingConditions` from them ("Shipper: drives it on. Brings: forklift.", one line each) and the server rebuilds it on every save, so the paperwork, its fingerprints and the BOL banner still read only the conditions text. Left out of the change log; the conditions it produces are recorded. The conditions cap rose from 500 to 1,000 characters for this. |
| `freightCountedBy` | Who counts at pickup: `shipper`, `driver_pallets`, `driver_pieces`, `consignee` or `third_party`. The last two added 2026-10-15. |
| `deliveryCountedBy` | Who counts at delivery, the same four values as `trailerUnloadedBy` (2026-10-15). |
| `bolShowDockBoxes` | `true` prints every loading, unloading and count box on the BOL, answered or not, for a carrier or client who asks. Absent or `false` (the default) prints only the answers, and no section when there are none. |

### Loading and Unloading (2026-11-06)

Its own card on the order and its own section of the forms (`dock`), from
the quote on. `trailerLoadedBy` / `trailerUnloadedBy` above say who does the
work; when that is `third_party`, the order also says who:

| Field | Meaning |
|---|---|
| `loadingHelp`, `unloadingHelp` | `{ service, label?, hiredBy }` or null. `service` is `lumper`, `forklift`, `crane`, `rigging` or `other` (with a `label`, 60 characters at most); `hiredBy` takes the `arrangedBy` values. Null whenever that end is not `third_party`. |
| `loadingConditions`, `unloadingConditions` | Free text, 500 characters at most (2026-11-09): the conditions at that end, whatever the answer — who brings what, who pays, what the driver must do. Kept when the answer changes. Printed under the answer on the SA, the Dispatch Sheet and the BOL, and part of `bolFingerprint()`. A stopgap for a structured menu of roles per end. |

- **Both ends must be answered before the SA, the Dispatch Sheet or the BOL
  goes out** — and, for a 3rd party, what it is and who hires it, and since
  2026-11-09 the conditions at each answered end. The Dispatch Sheet's send
  route and the BOL's `bolBlockers()` (`loading` / `unloading` in
  `BOL_ALSO_PRINTS`) ask the same test. `dockEndProblem()` is the one test,
  read by `orderReadiness()` (so Request SA refuses) and by
  `send-shipper-agreement` (which refuses everything but a resend).
- **One fact, not two.** A lumper, forklift, crane or rigging crew ticks that
  additional service and sets its `arrangedBy` to `hiredBy`;
  `reconcileDockHelp()` does it on every create and update, moving
  `agreedRate` if the services' total changes. The forms show it the same
  way and lock those boxes. When both ends use the same service with
  different hirers there is one service line, arranged by TTL if either end
  is, else by the pickup's hirer; the dock lines still say each end exactly.
- Printed on the client's SA (`clientDockLines()`, part of the `freight`
  fingerprint once answered), the Dispatch Sheet and the BOL
  (`dockEndText()`, e.g. "3rd party: crane, hired by the consignee").

The four loading, unloading and count fields are also copied onto the
carrier's signing link as `dockWork` when the Dispatch Sheet is sent — worded
lines, only the ones answered (`dockWorkLines()` in `src/types/order.ts`) —
and shown on its signing page and signed PDF. A link sent earlier has none.

A 3rd party's `loadingHelp` / `unloadingHelp` may also carry `providerId` and
`providerName` — the provider picked from the directory (see `providers`
below). Neither is printed anywhere, and `bolFingerprint()` leaves them out,
so picking one holds no agreement and raises no BOL banner.

And on each line of `commodities`: `handlingUnits` (number or null),
`handlingUnitType` (`PLT`, `SKID`…) and `hazmat` (boolean). The BOL's declared
value is the sum of the lines' `value`.

## Collection: `providers` — 3rd-party providers (2026-11-06)

The company directory of lumpers, forklift and crane outfits, rigging crews,
pilot cars and the rest. Types and the whole policy in
`src/types/provider.ts`, server in `src/lib/providersServer.ts`, routes under
`/api/providers`. Shown at `/dashboard/providers`.

```
providers/{providerId}
  companyName, nameKey      : string   // nameKey: lower-case, unique (create refuses a second)
  services                  : ProviderService[]   // lumper, forklift, crane, rigging, pilot_car, permits, storage, towing, repair, tarping, other
  serviceNote               : string
  contactName, email, website, serviceArea, notes : string   // website: first website in webLinks
  webLinks                  : { kind, url }[]   // see "Website and social links" above
  phone, phone2             : string ; phoneRegion, phone2Region : PhoneRegion
  address                   : Address
  rates                     : { id, service, description, amount: number|null, unit }[]   // what they last quoted
  paymentCount, totalPaid   : number   // kept by the payment routes, in their transactions
  lastPaidOn                : 'YYYY-MM-DD' | null
  createdByUid, createdByName, createdAt, updatedAt

providers/{providerId}/payments/{paymentId}
  amount        : number
  paidOn        : 'YYYY-MM-DD'
  method        : comchek | efs | card | ach | zelle | check | cash | wire | other
  reference, notes : string
  service       : ProviderService | null
  orderId       : string | null   // linked only when the recorder can open the load
  orderNumber   : string          // as typed, or the load's number
  receipts      : { id, name, contentType, size, uploadedByUid, uploadedByName, uploadedAt }[]
  recordedByUid, recordedByName, createdAt
  voidedAt, voidedByUid, voidedByName, voidReason   // null until voided
providers/{providerId}/changes/{entryId}   // the change log, as for carriers
```

- **Everybody signed in reads every provider**, interns included — nobody
  owns a lumper crew. Adding, editing, seeing and recording payments and
  adding receipts need `orders.view` (everybody but interns). Voiding a
  payment needs `orders.payments` (admin, finance). No new permission key.
- **Closed to the browser.** No Firestore rule matches `providers`, and
  `provider-receipts/` has no storage rule; receipts are uploaded through the
  payment routes (pictures shrunk to JPEG in the browser first, 4 MB each,
  10 per payment) and read as signed links. Nothing to deploy.
- **A payment is never deleted.** A void keeps it, struck through, with who
  and why, and takes it out of the totals. A payment naming a load the
  recorder can open also writes a line on that load's change log.
- The directory is read whole (2,000 at most) and searched in the browser
  (`providerMatches()`): name, service, city, state, ZIP, street, phone digits,
  email, service area, notes.

## Agreement terms — general, per load, and the approval (2026-10-19)

The terms and conditions on the client's SA and on the carrier's Dispatch
Sheet. Types and the rules in `src/types/agreementTerms.ts`; writes in
`src/lib/termsChangeServer.ts`.

**General terms** live in `appSettings/agreementTerms`, edited in Settings →
Operations → Agreement Terms (two tabs):

| Field | Type | Notes |
|---|---|---|
| `client` | string | The SA's terms. Absent → `DEFAULT_CLIENT_TERMS`. |
| `updatedAt` / `updatedBy` | Timestamp / string | When the client terms were last saved. Bare names because they predate the carrier's. |
| `carrier` | string | The Dispatch Sheet's terms. Absent → `DEFAULT_CARRIER_TERMS`. |
| `carrierUpdatedAt` / `carrierUpdatedBy` | Timestamp / string | Same, for the carrier. |

**One load's own terms** are on the order, set from the Terms and Conditions
card on the order and nowhere else:

| Field | Type | Notes |
|---|---|---|
| `clientTerms` / `carrierTerms` | string \| null | Replaces the general terms on this load only. Null or absent: the load follows the general ones. Server-kept — an ordinary order edit cannot write them, and a new or copied order never carries them. |
| `clientTermsUpdatedAt` / `carrierTermsUpdatedAt` | Timestamp | When the above was last set. |
| `saRecipient` | map \| null | Who this load's SA is emailed to instead of the client's main contact: `{ clientId, name, email, setByName, setAt }`. Set by admin or dispatch on the SA review (sa-request PATCH, `sendTo`); server-kept. Ignored once the load has a different client. Absent or null: the main contact. "Also make this the client's main contact" edits the party instead and clears this. |

Every send copies the terms in force onto the signing link as `termsText`
(plus `termsFromOrder`), and the link keeps them. A load's own **client** terms
are part of the SA's fingerprint (`terms` in `sectionHashes`), so changing them
after the SA went out holds the link for review like a rate change. The section
is left out of the hash when the load has none, so no existing link reads as
changed. The carrier's are not fingerprinted: each Dispatch Sheet send is its
own link, and one already out keeps what it was sent with.

### Collection: `termsChangeRequests`

A change waiting for an admin. Somebody with `agreementTerms.manage` but not
`agreementTerms.approve` (dispatch, by default) proposes; an admin decides on
the Approvals screen. An admin's own edit applies at once. Closed in the rules;
read and written only through `/api/agreement-terms`, `/api/orders/{id}/terms`
and `/api/terms-requests`.

| Field | Type | Notes |
|---|---|---|
| `scope` | `'general'` \| `'order'` | Where it was made, and so what it changes. An order request only ever changes that order. |
| `party` | `'client'` \| `'carrier'` | |
| `orderId` / `orderNumber` | string \| null | For an order request. |
| `text` | string \| null | The proposed wording. Null on an order request: go back to the general terms. |
| `baseText` | string | What the proposer was looking at, so the approver is warned if the terms moved since. |
| `reason` | string | Optional, from the proposer. |
| `status` | `'pending'` \| `'approved'` \| `'denied'` \| `'withdrawn'` | A newer request from the same person for the same thing withdraws the older one. |
| `requestedByUid` / `requestedByName` / `requestedByEmail` / `requestedAt` | | |
| `decidedByUid` / `decidedByName` / `decidedAt` / `decisionNote` | | |

Order requests write a change-log entry when made, approved, turned down or
withdrawn. Queries are single-field only (`status`, `orderId`,
`requestedByUid`, `requestedAt`), so no composite index is needed.

## Collection: `changeOrders` — a broker's change to sent paperwork (2026-10-19)

`changeOrders/{orderId}`, one per load — the current one; a new submission
after a decision overwrites it, and every submission and decision is on the
order's change log. Types in `src/types/changeOrder.ts`; gate in
`updateOrderAsCaller()`; decisions in `src/lib/changeOrderDecisions.ts`.
Closed in `firestore.rules`.

Once the client's SA link (`clientAgreements/{orderId}`, not cancelled by a
change of client) or a live carrier link exists, a save by somebody without
`orders.applyChanges` (admin and dispatch have it) that changes anything
printed on that agreement is refused with `409 { needsChangeOrder, affects }`.
The browser asks for a reason and posts the same patch to
`POST /api/orders/{id}/change-order`, which runs every check a save runs and
then stores it instead of saving.

| Field | Type | Notes |
|---|---|---|
| `orderId`, `orderNumber`, `clientName` | string | |
| `status` | `pending` \| `approved` \| `rejected` \| `withdrawn` | one `pending` per load |
| `reason` | string | the broker's, required |
| `affects` | (`client` \| `carrier`)[] | which sent agreement it touches |
| `patch` | map | the save as it would have been written |
| `base` | map | the stored value of every key in `patch` when asked |
| `changes` | FieldChange[] | from → to, as the change log shows it |
| `requestedByUid` / `Name` / `Email`, `requestedAt` | | |
| `decidedByUid` / `Name`, `decidedAt`, `decisionNote` | | a note is required to turn one down |

`PATCH /api/orders/{id}/change-order` decides it. Approving refuses if any
`base` value has moved since, then saves `patch` as the approver through
`updateOrderAsCaller()` — so the client hold and the carrier hold above happen
as for any save — and marks it approved in the same batch, conditioned on its
update time. `GET /api/change-orders?box=incoming` is the pending ones an
approver can see (single-field query); `box=outgoing` the caller's own.

## Collection: `bolRequests` — BOLs waiting to be sent

One document per order, `bolRequests/{orderId}`. TTMS opens it, and
generates the BOL, the moment **both sides have signed**: the carrier
(e-signature, or Carrier Signed by hand) and the client (e-signature, a
waiver, or a signed SA uploaded for Client Signed by hand). Opened from the
signing route, the hand-signed order save and the waiver route, through
`openBolRequestIfSigned()` in `src/lib/bolRequests.ts`.

Admin and dispatch (`orders.sendAgreement`) choose who gets it — carrier,
client, each shipper, each consignee — from the Bill of Lading card on the
order, and see the list on Approvals. The browser sends only a role key
(`carrier`, `shipper:0`…); the address is looked up again on the server, so a
BOL can only reach somebody on the load.

| Field | Meaning |
|---|---|
| `orderId`, `orderNumber`, `clientName`, `carrierName` | Copied for the Approvals list. |
| `carrierId` | The carrier it was made for. A different carrier signing later opens a new round over this one. |
| `status` | `open` → `sent` → `done`. |
| `openedAt`, `openedBecause` | When, and which signature completed the pair. |
| `sends` | Every email: `{ at, byName, to: [{ label, email }] }`. |
| `doneAt`, `doneByName` | Who closed it. |

Closed to the client SDK (`allow read, write: if false`, the same as the
default deny). The BOL itself carries **no rates** since 2026-10-14 — it goes
to the shipper, consignee, carrier and client alike.

### Subcollection: `orders/{orderId}/bolVersions` — earlier BOLs (2026-10-28)

The current BOL is always `bols/{orderId}.pdf`, and generating it again
replaces that file. Saving the order never does (since 2026-10-29): the order
carries `bolFingerprint`, a hash of what the BOL on file printed, and the
order page shows "This BOL is out of date" when the load no longer matches it.
Only Generate/Regenerate and the second signature draw one. Before it does, `generateBol()` copies the old one to
`bol-versions/{orderId}/{versionId}.pdf` and writes one document here. If the
copy fails, the generate fails — the old BOL is never lost silently.

| Field | Meaning |
|---|---|
| `storagePath` | The kept PDF, never altered. Read only through `GET /api/orders/{id}/bol/versions?version=<id>`, which checks the order first and hands out a copy stamped VOID on every page (`src/lib/bolVoidStamp.ts`, since 2026-11-02) — never a link to the stored file, which would go out unstamped. |
| `generatedAt`, `generatedByName` | When the replaced BOL was drawn, and by whom (from the file's metadata; null for one drawn before 2026-10-28). |
| `replacedAt`, `replacedByName` | Who generated the BOL that replaced it — `TTMS` when a signature did. |
| `sends` | The emails that went out while it was current, copied from `bolRequests` — that request is replaced whole when a new carrier signs. |

Closed to the client SDK by the default deny. `bol-versions/` has no rule in
`storage.rules` on purpose: `bols/` is browser-writable, and a kept copy anybody
could overwrite is not a record. Shown as "Earlier BOLs" in the Bill of Lading
card. A BOL generated before this existed is kept from its next regenerate on;
nothing replaced earlier can be recovered.

## Collection: `datPosts` — Post to DAT (2026-12-04)

One document per order, `datPosts/{orderId}`: a broker's request for dispatch
to post the load on DAT, and what has been done about it since. It replaced a
WhatsApp template ("PLEASE POST TO DAT …"). Rules and wording in
`src/types/datPost.ts`, server in `src/lib/datPostsServer.ts`, routes
`/api/orders/{id}/dat-post` and `/api/dat-posts`. **TTMS does not post to DAT
itself** — that needs DAT's paid API; dispatch posts by hand from the card's
copy sheet.

Anybody with `orders.view` who can open the load asks, updates and asks for a
take-down. Admin and dispatch (`orders.sendAgreement`) answer: posted (per
truck type), updated, taken down, or sent back with a question.

| Field | Meaning |
|---|---|
| `orderNumber` | Copied for the Approvals list. |
| `status` | `to_post` → `posted`; `to_update` when the broker changes a live post; `needs_info` when dispatch asks a question; `to_remove` when the broker asks for it down; `removed` once it is off DAT (or withdrawn before it went up). |
| `asked` | Every line of the template as the broker wants it now — lane, pickup window (YYYY-MM-DD), full/partial, `equipment` (ids from `DAT_EQUIPMENT`, never renamed), length, weight, commodity, comments, extension, Reference ID, rate. |
| `live` | The same shape: what dispatch last confirmed is on DAT. The difference from `asked` is the update dispatch sees. Kept after a take-down, for the record. |
| `postedTypes` | Truck types confirmed up, so a two-type request can be ticked off one at a time. |
| `note`, `infoNote` | The broker's latest note; dispatch's question while `needs_info`. |
| `requestedByUid`, `requestedByName`, `requestedAt` | Who first asked. `requestedByUid` is also what "Copy from a previous load" and the remembered Reference ID query, by equality — no composite index. |
| `postedAt` | When `live` was last confirmed, or when the broker last said "still needed" — the clock for the "still needed?" nudge (`STILL_NEEDED_AFTER_DAYS`). |
| `closedAt` | When it came off DAT. The Approvals list shows the last fortnight. |
| `events` | `{ at, byName, text }`, the last `MAX_EVENTS`; each is also an entry ("DAT: …") in the order's change log. |

**"Covered" is not stored.** A post still up on a load that now has a carrier,
or was cancelled or completed, is worked out when read (`isCovered()`) and
goes to the top of dispatch's list as "take it down", so no route that assigns
a carrier has to know about DAT. Nor are "pickup date passed" and "still
needed?" — both are read off the dates.

Mirrored onto the order as **`datPost`** — `{ status, equipment, rate }`, or
null once off DAT — for the "On DAT" tag on the Orders list and the load's
header. Server-kept in `orderWrites.ts`, unrecorded in `recordHistory.ts`
(each step writes its own entry), and in the list projection.

Closed to the client SDK (`allow read, write: if false`, the same as the
default deny), so nothing needs deploying.

## Collection: `onboardingPrograms` — My onboarding (2026-11-05)

One document per person, **keyed by the lowercased email** (HR starts a
programme before the first day, when there is no uid yet — the same reason
attendance is keyed by email). Moved by `src/lib/emailChange.ts` when an
address changes. **No rule matches it**, so the browser can neither read nor
write it; everything goes through `/api/onboarding/*` and
`src/lib/onboardingServer.ts`. Types in `src/types/onboarding.ts`.

| Field | Type | Meaning |
|---|---|---|
| `email` | string | The document id, repeated |
| `track` | string | `broker`, `salesManager`, `intern`, `dispatch`, `finance`, `hr`, `adminAssistant`. Absent → worked out from the roles (`defaultTrack()`) |
| `startDate` | `YYYY-MM-DD` \| null | First day of training, office time. Absent → the person's own allowlist `startDate`, shown only to themselves and `onboarding.manage` |
| `mentorName` | string \| null | The experienced broker they are paired with. Free text |
| `done` | map stepId → `{ at, byUid, byName, note? }` | Ticked checklist steps. Step ids are in `src/lib/onboarding/checklist.ts` and are forever |
| `guides` | map guideId → `{ at, score?, total? }` | Finished guides, with the best quick-check score kept |
| `surveys` | map surveyId → `{ submittedAt, answers }` | Sent once each. **Readable only by `onboarding.manage` and the person** — stripped for a Sales Manager |
| `setupBy` | `{ uid, name, at }` | Who last changed track, start date or mentor |
| `createdAt`, `updatedAt` | ISO string | |

Who sees a programme: the person, `onboarding.manage` (admin and HR by
default), and a Sales Manager for their own team via `managedUids` /
`managedEmails`. Who ticks a step: `mayTick()`. No composite index.

## Collection: `agreements`

Tracks the e-sign lifecycle for both Carrier and Shipper agreements.

```
agreements/{agreementId}
  id              : string
  orderId         : string          // → orders/{orderId}
  type            : "carrier" | "shipper"
  status          : "pending" | "sent" | "signed" | "rejected"
  signerName      : string          // typed by the signer
  signerEmail     : string
  signerIp        : string          // captured at time of signing
  signerUserAgent : string          // browser/device info
  signedAt        : Timestamp | null
  sentAt          : Timestamp
  documentUrl     : string          // link to the agreement PDF in Storage
  signedDocumentStoragePath : string | null  // filled in after signing
  createdAt       : Timestamp
```

> The `signerIp` and `signedAt` fields are the legal audit trail required in Step 3 of the workflow.

---

## Subcollection: `documents` (shared pattern) — NOT IMPLEMENTED

> ⚠️ **This was designed and never built.** Nothing in the app reads or writes
> it, and no such document exists in Firestore. Attachments are Storage files
> whose paths sit directly on the order (`bolStoragePath`, `invoiceStoragePath`,
> `podStoragePath`, `driverLicenseStoragePath`).
>
> `firestore.rules` carried rules for this subcollection under `orders`,
> `parties`, `shippers` and `carriers` until they were removed — they granted
> every signed-in user read and write on a collection that has never held
> anything. If you build this for real, write the rules deliberately rather
> than reinstating those.
>
> The shape below is kept as a record of the intended design.

Intended for `orders/{orderId}/documents` and `carriers/{carrierId}/documents`.

```
documents/{documentId}
  id              : string
  type            : DocumentType
  fileName        : string          // original file name
  storagePath     : string          // Firebase Storage path
  downloadUrl     : string          // long-lived signed URL (or populated on demand)
  uploadedBy      : string          // uid
  uploadedAt      : Timestamp
  notes           : string
```

### `DocumentType` enum
```
"bol"               — Bill of Lading (driver uploads after delivery)
"bol_signed"        — Signed BOL returned by driver
"invoice"           — Carrier's invoice
"carrier_agreement" — Carrier rate confirmation / agreement
"shipper_agreement" — the CLIENT's load confirmation (name is historical)
"driver_license"    — Uploaded by broker at carrier-match step
"insurance_cert"    — Carrier insurance certificate
"other"
```

---

## Firebase Storage Bucket Layout

```
/driver_licenses/{orderId}/{fileName}
/bol/{orderId}/{fileName}
/invoices/{orderId}/{fileName}
/agreements/{agreementId}/{fileName}
/carrier_docs/{carrierId}/{fileName}
/avatars/{email}/{timestamp}.{ext}            profile photo an admin uploaded
/avatars/{email}/requested-{timestamp}.{ext}  one waiting on a profile request
/load-photos/{orderId}/{photoId}.jpg          a load picture (Admin SDK only)
/load-photos/{orderId}/{photoId}_thumb.jpg    its thumbnail
/carrier-vetting/{orderId}/{vettingId}/saferweb.html            SaferWeb copy (Admin SDK only)
/carrier-vetting/{orderId}/{vettingId}/insurance-certificate.*  certificate copy (Admin SDK only)
/carrier-vetting/{orderId}/{vettingId}/prints/{printId}.pdf      each Carrier Selection File handed out
/provider-receipts/{providerId}/{paymentId}/{receiptId}          a 3rd-party payment receipt (Admin SDK only)
```

An avatar path is stored on the record, never a download URL — URLs carry a
token and go stale, paths do not. `photoPath` on `allowedUsers/{email}` is the
one that is in use; it is mirrored onto `users/{uid}` so the sidebar, chat and
the directory can show it, and `AuthContext` keeps a live watch on that document
so a new photo appears without the person signing out. A `requested-` file is
pointed at by nothing until its request is approved.

---

## Firestore Indexes

### Required — the paginated list screens do not work without these

These live in **`firestore.indexes.json`** and are created by
**`node scripts/deploy-indexes.js`** (`--dry-run` first, `--list` to check
state). Like the rules, editing that file changes nothing until the script is
run — and unlike a missing rule, a missing index is not a slow query but a
failed one.

Every one of these implicitly ends in `__name__`. That is not decoration: the
cursor in `listVisibleOrdersPage` orders by `createdAt` **and** `__name__` so
that two orders sharing a timestamp — which a BATS import produces by the
hundred, because the export gives a whole day the same time — cannot straddle a
page boundary and be served twice or skipped.

| Collection | Fields to index (composite) | Use case |
|------------|------------------------------|----------|
| carriers | `isActive` ASC + `companyName` ASC | Browsing carriers with "show inactive" off |
| carriers | `isActive` ASC + `nameKey` ASC | Carrier name search with "show inactive" off |
| carriers | `isActive` ASC + `companyName` DESC | Browsing carriers Z–A with "show inactive" off |
| carriers | `isActive` ASC + `nameKey` DESC | Carrier name search Z–A with "show inactive" off |
| parties  | `roles` ARRAY + `nameKey` DESC | The Clients, Shippers and Consignees lists sorted Z–A |
| drivers  | `carrierId` ASC + `name` ASC | A carrier's drivers, on its Drivers tab and in the picker on a load |
| orders   | `carrierId` ASC + `createdAt` DESC | A carrier's loads; the driver prefill lookup |
| orders   | `clientId` ASC + `createdAt` DESC | A party's orders, as client |
| orders   | `consigneeId` ASC + `createdAt` DESC | A party's orders, as consignee |
| orders   | `parentOrderId` ASC + `bolStoragePath` ASC | Documents: bills of lading |
| orders   | `parentOrderId` ASC + `createdAt` DESC | The orders list; suborders; dashboard "booked today" and this month |
| orders   | `parentOrderId` ASC + `deliveredAt` DESC | Dashboard "delivered this week" and "delivered this month" |
| orders   | `parentOrderId` ASC + `driverLicenseStoragePath` ASC | Documents: driver licenses |
| orders   | `parentOrderId` ASC + `invoiceStoragePath` ASC | Documents: invoices |
| orders   | `parentOrderId` ASC + `podStoragePath` ASC | Documents: proofs of delivery |
| orders   | `parentOrderId` ASC + `status` ASC | Dashboard active / pending / unsigned / missing-document counts |
| orders   | `parentOrderId` ASC + `status` ASC + `assignedToUids` ARRAY | Book of business: one person's open loads, assigned to them |
| orders   | `parentOrderId` ASC + `status` ASC + `clientOwnerUids` ARRAY | Book of business: their open loads reached through a client they own |
| orders   | `parentOrderId` ASC + `status` ASC + `assignedToEmails` ARRAY | The same, for somebody set up who has never signed in |
| orders   | `parentOrderId` ASC + `status` ASC + `createdAt` DESC | The orders list with a status tab selected |
| orders   | `parentOrderId` ASC + `status` ASC + `deliveredAt` DESC | Was the dashboard "delivered today" card; nothing queries it since that became "delivered this week" (kept — the CLI deletes indexes missing from the file) |
| orders   | `parentOrderId` ASC + `status` ASC + `updatedAt` DESC | Dashboard "stale quotes" |
| orders   | `parentOrderId` ASC + `searchTerms` ARRAY + `createdAt` DESC | The Orders search box |
| orders   | `parentOrderId` ASC + `status` ASC + `searchTerms` ARRAY + `createdAt` DESC | Searching within a status tab |
| orders   | `shipperId` ASC + `createdAt` DESC | A party's orders, as shipper |
| orders   | `stopPartyIds` ARRAY + `createdAt` DESC | A party's orders, as a second or later pickup or delivery |
| messages (collection id, any conversation) | `searchTerms` ARRAY + `createdAt` DESC | The chat search box |
| replies (collection id, any conversation)  | `searchTerms` ARRAY + `createdAt` DESC | The same, reaching inside threads |
| messages (collection id, any conversation) | `contentKinds` ARRAY + `createdAt` DESC | The Files and links panel |
| replies (collection id, any conversation)  | `contentKinds` ARRAY + `createdAt` DESC | The same, reaching inside threads |

Anything not listed is single-field and automatic: the status-tab `count()`s,
carrier DOT/MC search, the carrier `count()`s, the analytics pickup-date range,
and the `array-contains` queries behind the broker visibility union — including
the ones behind `?owner=` on the Orders and Clients lists, which filter one
person's records in memory for exactly that reason.

The three book-of-business rows are the only ones on this list a *page* rather
than a list screen needs. Without them the two figures on a directory page fail
outright and the panel shows an error; everything else on that page still
renders.

### How the Orders search box works

Firestore has no substring search — no `LIKE '%morris%'` — so each order stores
`searchTerms`, an array of every prefix of every word in its number, party
names, lane and commodity (`orderSearchTerms` in `src/types/order.ts`, mirrored
in `scripts/backfill-order-search-terms.js`). A search is then one
`array-contains` lookup, which stays flat as the collection grows.

Consequences worth knowing:

- **Numbers match on any segment; words match on prefix.** TTL22001218 answers
  to "1218" and "2001" as well as "ttl22", because a carrier says "the load
  ending 1218" and a broker reads the last four off a rate confirmation. Names
  answer to prefixes only — "morr" finds Morris, "orris" does not — since a
  name is something people reliably start at the beginning of, and segmenting
  every commodity description would multiply the array for a case nobody types.
  Numbers are short, so segmenting them roughly doubles the stored fragments:
  about 62 per order to about 124, worst case 309.
- **Only the first typed word reaches the query.** `array-contains-any` is an
  OR, so "palm beach" through it would return everything matching *either* —
  wider than what was asked, not narrower. The remaining words are applied to
  the returned page, which means a page can come back shorter than its limit
  while more results exist. The Load more button stays until the cursor runs
  out.
- `searchTerms` is left out of the list projection and only fetched when a
  second word has to be checked against it, then stripped before the rows are
  sent. It is ~62 fragments per order and nothing displays it.
- **Anything that writes an order must refresh it.** Both save paths in
  `src/lib/orderWrites.ts` compute it in the same write, from the order as it
  will be once saved, because a patch is only part of one.

### How the party phone lookup works

A broker takes a call and types the number that rang in — the habit BATS built.
Firestore can only match a whole field value, so `4695769974` typed against a
`phone` saved as `+1 (469) 576-9974` matches nothing. Each party therefore
stores `phoneKeys`: both of its numbers reduced to digits by `phoneKeysFor()`
in `src/types/party.ts`. The lookup is then one `array-contains-any` query,
which needs no composite index — Firestore indexes array fields for those on
its own.

- **An array, not a field, because a party has two numbers.** `phone` and
  `phone2` both feed it, so either finds the record.
- **Several keys per number, since numbers gained a country.** A number is
  filed as its national form *and* its international one, because those are the
  two ways it gets typed: a Guatemalan client is `4874-0227` to whoever rings it
  weekly and `+502 4874 0227` to whoever copied it off an email. The old
  last-ten key is stored too — for a US number it already *is* the national
  form, so re-keying can only add matches, never remove one.
- **The search side offers every reading, because the box has no country.**
  `phoneSearchKeys()` turns what was typed into the digits as given, the last
  ten, each country code stripped, and each country code added, then matches on
  any of them. Capped at ten values: Firestore rejects a longer
  `array-contains-any`, and a query that throws is worse than one that looks
  under nine stones instead of ten.
- **Never a prefix.** A prefix search would turn the endpoint into a way to
  walk the customer list an area code at a time, which is exactly what the name
  endpoint refuses to be; seven digits is the floor and shorter input returns
  nothing.
- **The country is stored beside the number, never inferred.** `phoneRegion`
  and `phone2Region` on a party (and the equivalents on a carrier, a driver and
  an order's driver phone). Mexican and US numbers are both ten digits and
  Canada shares the US country code, so the digits cannot say which country
  they are — see the note at the top of `src/lib/phone.ts`. A record with no
  region reads as US via `phoneRegionOf()`, which is what every record written
  before the picker existed relies on.
- **Anything that writes a party's phone must refresh it.** `/api/parties`
  computes it on create; `updatePartyAsCaller()` (`src/lib/partyWrites.ts`)
  rebuilds it whenever a phone or its country is in the patch, from the record
  as it will be once saved. A party saved
  without it exists but cannot be found by phone, and nothing fails loudly —
  the same contract as `nameKey` and `carrierNameKey`.
- **The query runs server-side, at `POST /api/parties/by-phone`.** The number
  may sit on a record the caller cannot see, and answering "not on file" for
  one of those is how a duplicate of a colleague's client gets made. The route
  returns the matches they may use and a count of the ones they may not, with
  the owner's name to go and ask — never the record or its id. Near misses are
  logged to `partyAccessProbes` with `via: 'phone'`, beside the name probes.
- Existing parties predate the field; `scripts/backfill-party-phone-keys.js`
  fills them in (`--dry-run` first), and `scripts/backfill-phone-regions.js`
  stamps `US` on the numbers stored before a country could be chosen. Run the
  region one first, so the keys are rebuilt from a region the record carries.

**Adding an index is about adding a new *way of asking*, not a bigger
collection.** These serve the app at any size; a new filter or a new
sort column is what would need a seventeenth.

### Recommended — not currently required by any code path

| Collection | Fields to index (composite)                        | Use case                         |
|------------|----------------------------------------------------|----------------------------------|
| orders     | `carrierId` ASC + `status` ASC                     | Carrier load board               |
| orders     | `status` ASC + `pickupDate` ASC                    | Dispatch board                   |
| agreements | `orderId` ASC + `type` ASC                         | Agreement status per order       |
| carriers   | `insuranceExpiration` ASC                          | Expiry alert dashboard           |
| parties    | `assignedToUids` + `assignedToGroupIds` + `assignedToEmails` + `assignedToName` (all ASC, equality) | The "unowned" query in `listVisibleParties` |
| replies (collection id, any conversation) | `rootId` ASC + `createdAt` DESC | The replies under one message — see the chat section |

The order-visibility union in `listVisibleOrdersPage` — the path taken by
anyone who is not admin, dispatch or finance — is still single-field
`array-contains` / `array-contains-any` on `assignedToUids`,
`assignedToGroupIds`, `clientOwnerUids` and `clientOwnerGroupIds`. Those are
served by automatic indexes and need nothing composite, because that path
merges, sorts and pages **in memory** rather than in the query. It does so
deliberately: cursoring a four-way union would need an index per branch times
every filter, and a broker's own loads are a small enough set that it is not
worth it. See the comment on `listVisibleOrdersPage`.

There is no `firestore.indexes.json` in this repo. A missing-index error in the
console links straight to a one-click creator.

---

## Ownership

`parties` and `orders` are both owned records. Ownership is what decides who
can see them, so it is never writable from the browser — see
`/api/{orders,parties}/{id}/owners`, which is limited to admins and dispatchers.

| Field | On | Meaning |
|---|---|---|
| `assignedToUids` | both | Owners who have signed in |
| `assignedToGroupIds` | both | Owning work groups (teams do **not** own anything) |
| `assignedToEmails` | both | Owners who exist on the allowlist but have never signed in; converted to a uid at first sign-in |
| `assignedToName` | parties | The BATS rep name, when it matched nobody. Grants nothing |
| `assignedTo` | orders | The same, for orders |
| `clientOwnerUids` | orders | Mirror of the client party's owners — rules cannot query for it |
| `clientOwnerGroupIds` | orders | Mirror of the client party's owning groups |

An **unowned party** (every ownership field empty) is shared reference data
anyone may use. An **unowned order** is visible only to admin, dispatch and
finance — deliberately stricter, because an order is a live load with rates on
it. Both tests must check *all* the ownership fields, `assignedToEmails`
included, or a record held for a not-yet-signed-in rep reads as public.

### `ownerEvents` subcollection

`orders/{id}/ownerEvents` and `parties/{id}/ownerEvents` keep every owner a
record has ever had:

```
{ action: 'added' | 'removed' | 'changed',
  targetType: 'user' | 'group' | 'email' | 'text',
  targetId, targetLabel,        // label captured at write time
  actorUid, actorName, actorIp, // 'bats-import' for the opening entry
  at }
```

Closed to the client SDK entirely — read it through
`GET /api/{orders,parties}/{id}/owners`, which checks the caller against the
parent record first. A subcollection rather than an array field so the log
cannot be rewritten by a document update, and so a record changing hands for
years cannot grow its parent without bound.

### `changes` subcollection — the change log

`orders/{id}/changes`, `parties/{id}/changes` and `carriers/{id}/changes` keep
every change made to the record:

```
{ action: 'created' | 'updated' | 'event',
  summary,                       // a sentence for created/event; '' for a plain save
  fields: [{ field, from, to }], // stored values; Timestamps stay Timestamps
  actorUid, actorName, actorEmail,
  via: 'app' | 'signer',         // 'signer' = outside e-signer, actorUid ''
  at }
```

Written only by the server, in the same batch as the change (`src/lib/recordHistory.ts`).
Closed to the client SDK; read through `GET /api/{orders,parties,carriers}/{id}/history`,
which checks the reader may open the record and merges `ownerEvents` into the
same timeline. Long values are cut at 2,000 characters on the entry (the record
keeps the whole value). Single-field index on `at` only — no composite index.

---

## Access Control (invitation only)

Signing in with Google grants nothing on its own. An admin must first add the
person's email under **Settings → Add People**, which creates an
`allowedUsers/{email}` document — that document is what authorizes the account.
Email domain is no longer a grant, so external collaborators can be added and
a company address that was never invited is refused.

| Collection     | Role                                                                       |
|----------------|----------------------------------------------------------------------------|
| `allowedUsers` | The allowlist, keyed by lowercased email. Source of truth for roles. Readable by admins and HR, never client-writable. |
| `users`        | Live profile for someone who has actually signed in, keyed by uid. Provisioned server-side from the allowlist. |

**Changing someone's work email** (Settings → People, the editor, admins only)
moves the entry to `allowedUsers/{new}` and keeps the old address in
`previousEmails`, with `emailChangedAt` / `emailChangedBy`. Everything else
keyed by the address moves with it — attendance days, schedules, prefs and
devices, time off, corrections, profile requests, one-off celebration
reminders, a pending team lead, and pending `memberEmails` / `assignedToEmails`.
The list is `src/lib/emailChange.ts`; **anything new keyed by email belongs on
it.** A signed-in person keeps their uid only if the address was renamed on the
same Google account (Google Workspace admin console); the access history logs
it as `emailChanged` with `previousEmail`.

**Roles.** `isAdmin`, `isDispatcher`, `isFinance`, `isHr`, `isSalesManager`,
`isIntern`. Broker is derived — it is what someone has when none of them is set
(`isBroker()` in `src/lib/accessControl.ts`) — and is deliberately never stored.

**A role is a bundle of permissions, not the unit of access.** The catalog is
`src/types/permission.ts`: each role expands to a set of named permissions,
anything granted to one person individually sits in
`allowedUsers/{email}.grantedPermissions`, and the union is computed by
`effectivePermissions()` and written to `users/{uid}.permissions`. **That array
is what `firestore.rules` reads** — the rules do no role maths of their own.
Permissions only ever add: what a role grants cannot be taken away by leaving
it out of the grant list.

| Field | Where | Meaning |
|---|---|---|
| `grantedPermissions` | `allowedUsers` | The extras this person was given individually. |
| `permissions` | `users` | The effective list: roles expanded, grants folded in. Rewritten on every sign-in and every change to the entry. |
| `managedUids` / `managedEmails` | `users` | For a Sales Manager, everyone on the teams they lead. Empty for everybody else. |

`isHr` grants **read-only access to this directory and nothing else**. An HR
user opens Settings, sees the people list including the payroll fields below,
and can export it; they cannot grant a role, edit an entry, suspend, remove or
import. They see no more clients or loads than a plain broker — their role
grants no `.viewAll` of anything. It also has no custom claim: nothing in the
rules reads one, and it is enforced against `users/{uid}` instead.

`isIntern` is the one role that is **less** than a broker: the directory, chat
and `/dashboard/intern`, and nothing else unless it is granted one permission at
a time. It has to be stored rather than derived because "no roles set" already
means broker. It is also the only role `storage.rules` knows about, through an
`intern` custom claim — driver's licences are readable by every other staff
account, and an intern cannot open the load a licence belongs to.

`isSalesManager` is the only role a team's setup affects. They are a broker plus
an admin's powers over the people on the team they lead in Settings → Teams:
those people's records, details and permissions. The scope is a query, and rules
cannot query, so `src/lib/teamScope.ts` resolves it into the `managedUids` /
`managedEmails` mirror above and the rules test that — the same pattern as
`groupIds` for work groups, and `clientOwnerUids` on an order. Anything that
moves somebody between teams, changes a lead, or grants the role has to call
`syncManagedScopes()`.

An entry with `uid: null` is a pending invite — created, but the person has not
signed in yet.

**Flow.** `/api/auth/session` runs on every sign-in: it verifies the ID token,
requires an `allowedUsers` entry, provisions `users/{uid}` with the roles from
that entry, and mirrors them into custom claims. `AuthContext` signs the user
out if this call fails, so there is no signed-in state without a verified entry.

**Personal fields are not mirrored.** The allowlist entry also carries
`legalName`, `personalEmail`, `dateOfBirth` and `startDate`. Unlike the name,
phones, extension, site and team, these are **never** copied onto `users/{uid}`:
that document is readable by every signed-in user under `firestore.rules`, while
`allowedUsers` is readable only by admins and HR. Anything added to the mirror in
`/api/admin/users` or `src/lib/userImport.ts` is published to the whole company —
check before extending it.

**Look-and-feel choices.** `users/{uid}.preferences` is a map of `theme`
(`light` / `dim` / `dark` / `system`), `chatWallpaper`, `chatAlertStyle`
(`tickets` / `cards` / `timeline` — how load updates are drawn in chat; absent
reads as `tickets`) and `learnEnglish`, `planner` (`new` / `old` — this
person's own switch while the Planner is rolled out) and `toursSeen` (tour id →
version, written one tour at a time as `preferences.toursSeen.<id>` so one
tour never wipes another), each
optional — absent means never chosen. It is written only by
`PATCH /api/me/preferences`, which takes the uid off the ID token and accepts
only the keys `cleanPreferences()` in `src/types/userPreferences.ts` knows. The
browser keeps its own copy in localStorage, which is what paints the first
frame; `PreferenceSync` refills it from the account on a browser that lost it,
and copies a browser's older choices up to an account that has none. Because
every signed-in user can read this document, only cosmetic choices belong in
the map.

`timeZone` and `timeZoneCity` (2026-11-10) are the time zone somebody picked on
My profile — an IANA name like `Europe/London` and the city they chose it by —
for the clock change banner and the dashboard's US time zones section. Null or
absent means Automatic (the computer's own zone). Unlike the others they have
no localStorage copy and `PreferenceSync` does not touch them: they are read
straight off the live profile. The server accepts a zone only if `Intl` knows
it, and clearing one clears both.

`legalName` is the name as it appears on payroll and legal paperwork, for the
people whose everyday name is not the one on the form. It is one free-text field
rather than parts, because it exists to be copied verbatim onto a document.

**Bulk import.** Settings → Add People → Spreadsheet (`/api/admin/users/import`)
adds and updates entries from a CSV, matching on email. It never suspends or
deletes, and a blank cell never clears a stored value — see the header comment
in `src/lib/userImport.ts` for why. The column set is defined once in
`src/lib/userImportColumns.ts` and shared with the CSV export, so an export can
be edited and re-imported.

**Revocation** (Settings → trash icon) deletes both documents, clears the custom
claims, revokes refresh tokens and disables the Auth account. Firestore cuts off
on the next request; Storage relies on the claim, so it lags until the current
ID token expires (max one hour). **The profile photo is deliberately left in
Storage** — the removal record points at it, so the log shows a face and a
restore puts the photo back with the person.

**Removals are logged.** Before the entry is deleted, a copy of it plus
`removedAt`, `removedBy` and `removedByUid` is appended to `removedUsers` — the
only trace a removal leaves. The write happens **first** and a failure aborts the
removal, because an unlogged deletion is the gap the log exists to close.
Documents use generated ids, not the email, so removing the same person twice
keeps two rows rather than overwriting the first.

The log carries the departed person's date of birth and personal email, so
`firestore.rules` denies `removedUsers` to the client SDK outright; admins read
it through `GET /api/admin/users/removed`.

**A removal can be undone** (Settings → People → Removed People → *Put back*,
`POST /api/admin/users/restore`, `people.manage` only). It rebuilds
`allowedUsers/{email}` out of the archived row: name, phones, extension,
birthday, start date, site, team, roles, individual permissions and the photo.
Three deliberate differences from what was archived:

| Field | On restore | Why |
|---|---|---|
| `uid` | `null` | The `users/{uid}` profile was deleted with the account. An entry naming a uid with no profile behind it has no `permissions` array for the rules to read. It comes back as a pending invite and `/api/auth/session` provisions the profile at their next sign-in — Google hands the same account the same uid, so everything they own still names them. |
| `suspended` | `false` | An admin restoring somebody means "let them work", not "put them back behind the same locked door". |
| `siteId` / `teamId` | dropped if deleted meanwhile | A dangling id on a live entry renders as a blank where a place should be. |

`invitedAt` and `invitedBy` are kept as they were: when somebody joined is a
fact about them, and when a removal was undone is a fact about the removal —
recorded on the archive row as `restoredAt` / `restoredBy` / `restoredByUid`.

The archive row is **marked, never deleted**. A restored removal still reads
"removed on the 3rd, put back on the 5th", and the same row cannot be restored
twice (409). Restoring is refused outright if the address is live again.

**Retention is permanent, by decision of the business owner (2026-08-26).**
Removal records are never aged out, purged or trimmed. Nothing in the app
deletes from this collection and nothing should be added that does — not a
cleanup script, not a TTL policy, not a "tidy up old records" button. The log is
the only evidence a person was ever on the system and the only place their
details survive a mistaken removal, so shortening its life defeats both reasons
it exists. If a future legal obligation forces expiry, that is a decision for
the owner, not a maintenance task.

## Collection: `peopleEvents`

The access history: one append-only row each time somebody is **added**,
**removed** or **restored**. Shown in Settings → People → Access History.

`removedUsers` and this answer different questions, which is why both exist.
That one is the full archive of a single departure — who the person was, what
they could do. This one is the *sequence*, additions included: somebody added
in March, removed in June, put back in July and removed again in September is
four rows here and two there, and only these read as a story. An addition
leaves no record anywhere else at all.

| Field | Notes |
|---|---|
| `action` | `added` \| `removed` \| `restored` |
| `email` | The address, which is what stays constant across a removal |
| `name` | Their name **at that moment**, resolved on write — after a removal there is no entry left to look one up in |
| `roles` | Role labels held at that moment; empty means a plain broker |
| `actorEmail` / `actorUid` | The admin who did it |
| `source` | `settings`, `import` (a spreadsheet row) or `restore` |
| `removalId` | The `removedUsers` row behind a removal or restore; `null` on an add |
| `at` | Server timestamp |

Deliberately thinner than the removal log: no birthday, no personal email, no
phone. Those live in `removedUsers` and nowhere else, so there is one answer to
"where do a departed employee's details live".

Written only by `src/lib/peopleEvents.ts` through the Admin SDK, from
`/api/admin/users` (POST and DELETE), `/api/admin/users/restore` and
`src/lib/userImport.ts`. **A failed write never fails the operation** — the
opposite of the removal archive, which aborts a removal it cannot log. Each
event already has its own record elsewhere; refusing to add somebody because a
timeline write failed would be worse than a gap in the timeline.

`firestore.rules` denies the collection to the client SDK; admins read it
through `GET /api/admin/users/events`, which serves the most recent 500,
unfiltered — the panel filters in the browser, so no composite index is needed.

**Retention is permanent**, on the same standing decision as `removedUsers`. Do
not add a purge, a TTL or a delete path.

**The history starts the day it shipped (2026-09-22).** People already on the
system have no `added` row; they appear the first time something happens to
their access. The empty state says so.

## Collection: `profileUpdateRequests`

Somebody asking for one field on **their own** record to be corrected — a new
phone number, a misspelt name, a photo. Raised from **My profile**
(`/dashboard/profile`), decided in **Approvals** by whoever holds
`profile.decideUpdates`, which is admins and HR.

This exists because the access model deliberately gives nobody the ability to
write their own `allowedUsers` entry, which also left the person that entry is
about unable to correct it — and unable even to see the four payroll fields
(`legalName`, `personalEmail`, `dateOfBirth`, `startDate`) that are never
mirrored onto `users/{uid}`. `GET /api/me` serves those to the one caller they
belong to; this collection is how they get changed.

| Field | Notes |
|---|---|
| `subjectEmail`, `subjectUid`, `subjectName` | Whose record. Always the requester's own — the API takes it from the verified token, never from the body. |
| `field`, `fieldLabel` | One key from `PROFILE_FIELDS` in `src/types/profileUpdateRequest.ts`, plus its label snapshotted at the time. |
| `currentValue`, `requestedValue` | Both already normalised — a phone number goes through `normalizePhone` before it is stored, so the inbox compares like with like. `''` means "clear this". |
| `requestedRegion` | `'GT'` / `'MX'`, only for `phoneOther`. |
| `currentLabel`, `requestedLabel` | The words behind an id — office and team names. Absent for every other field, where the value already is the words. |
| `reason` | Free text from the requester, up to 500 characters. |
| `status` | `pending` → `approved` / `denied` / `withdrawn`. |
| `decidedByUid`, `decidedByName`, `decidedByIp`, `decidedAt`, `denyReason` | The trail. The IP comes from the request headers, never from the browser. |

**What can be asked for is closed.** `PROFILE_FIELDS` is the whole catalog, and
roles, individually granted permissions, suspension and the email address are
deliberately not in it. `lib/profileFields.ts` is the only thing that applies an
approved request, it accepts nothing outside that catalog, and it re-plans the
value at approval time rather than replaying it — an office named in a request
can be deleted before anybody decides it.

**Photos are uploaded before the request is raised**, to
`avatars/{email}/requested-{timestamp}.{ext}` — a request document cannot carry
a JPEG and the approver has to see the picture. Nothing points at the file until
approval; refusing or withdrawing deletes it, and approving deletes the photo it
replaced.

One pending request per person per field. A decided one does not block a new
one — asking again after a refusal is exactly what someone should be able to do.

Client writes are closed, like the two access-request collections. Reads are open
to the requester and to `profile.decideUpdates`; the app goes through
`/api/profile/requests` either way.

## Collections: `sites` and `teams`

Two pieces of reference data about people, both assignable from the People With
Access list, both **non-access-bearing**.

| Collection | Answers | Stored on the person as |
|---|---|---|
| `sites` | Where they sit — an office, terminal or yard. `{ name, address }` | `siteId` |
| `teams` | Who they report to. `{ name, leadUid, leadEmail }` — everyone on a team reports to its lead. | `teamId` |

Both are mirrored onto `users/{uid}` and both are cleared from every allowlist
entry and profile when the parent document is deleted (see the `DELETE` in
`/api/sites/[siteId]` and `/api/teams/[teamId]`). A team's lead is also cleared
when that person is removed from the system.

A lead is held as `leadUid` once they have signed in, and as `leadEmail` until
then — never both. `leadEmail` is drained into `leadUid` by
`claimPendingAssignments()` at first sign-in, the same way `memberEmails` is on
a work group, so an org chart can be built before the people in it have logged
in. Anything reading a lead should go through `findTeamLead()` in
`src/types/team.ts` rather than matching on one field.

**Teams are not work groups.** A team is an org chart; a `workGroups` document
is an access boundary that shares clients, shippers and consignees between its
members. Nothing in `firestore.rules` reads `teamId`, and nothing should start
to — recording that someone reports to a manager must never hand them that
manager's book of business. The two exist side by side on purpose.

Teams often line up with sites, because a team is frequently everyone in one
office, but they are separate fields: a team can span offices and an office can
hold several teams.

**Lockout protection.** `BOOTSTRAP_ADMIN_EMAILS` in `src/lib/accessControl.ts`
(mirrored in `firestore.rules`) is always allowed and always admin, so an empty
or damaged allowlist can never lock everyone out. Those accounts cannot be
removed or demoted through the UI. Run `node scripts/seed-allowed-users.js`
once when migrating an existing deployment onto the allowlist.

## Collection: `leadSources`

The managed list of places a client or a load can come from — a referral, a
load board, a campaign. Reference data, **non-access-bearing**: every signed-in
user can read the list, and only admins can change it, through
`/api/lead-sources` (the collection is closed to the client SDK).

| Field | Notes |
|---|---|
| `name` | What brokers see in the picker. |
| `nameKey` | `toSourceKey(name)` — lowercased, punctuation stripped. What the BATS import matches on. |
| `isActive` | `false` = retired: hidden from the pickers, still shown on records that carry it. |

Document ids are derived, not random: `ls-<nameKey with spaces hyphenated>`,
e.g. `ls-google-ads`. That lets the two importers, the API and the browser all
arrive at the same id for the same name without sharing a hashing
implementation, and makes a re-import idempotent.

**Orders and parties store only `sourceId`.** The label is resolved from this
list at render time, so renaming a source updates every screen at once instead
of requiring thousands of documents to be rewritten. Both also carry a
`sourceName` holding the raw text BATS supplied — a fallback label for imported
records whose source matched nothing on the list. The app never writes it.

**Who may set it is narrower than who may edit the record.** Anyone who can see
an order can edit it, but the source decides attribution, so changing it is
limited to admins and the record's own owners — `canEditSource()` in
`src/lib/accessControl.ts`, mirrored as `canEditSource()` in `firestore.rules`.
A record nobody owns can therefore only be attributed by an admin.

Deleting is refused by `/api/lead-sources/[sourceId]` while any order or party
still points at the source; retiring it is the intended path. This is
deliberately unlike `/api/sites`, which detaches users on delete: a site is an
attribute of a person and losing it costs little, whereas a lead source is the
evidence behind "this campaign brought in these loads".

## Security Rules (high-level intent)

- Only authenticated users with an `allowedUsers` entry (or a bootstrap admin address) may read/write any document.
- `allowedUsers` and `users` are never writable from the client — all changes go through the Admin SDK, so nobody can self-promote to admin.
- `agreements` documents may be written by unauthenticated signers **only** via a secure Cloud Function that validates a one-time token — never directly from the client SDK.
- Storage rules cannot read Firestore, so they gate on the `ttlAccess` custom claim that `/api/auth/session` stamps at sign-in.
- Because of that, the rules cannot tell one staff account from another. Order paperwork — `bols/`, `invoices/`, `pods/` — is therefore **write-only** in `storage.rules` and read only through `GET /api/orders/{id}/document`, which applies `canSeeOrder()` with the Admin SDK and returns a signed URL good for two hours. `driver-licenses/` stays readable to any allowlisted account on purpose: a licence is checked at pickup and delivery by people who are not on the load. `carrier-insurance/` is readable on the same argument — a certificate is the carrier's own document, with no rate or client on it — and both prefixes exclude interns, the one role that cannot open a load or a carrier at all.
- A `partyAccessRequests` approval takes one of two forms, `grantKind`. `once` (the default, and every request decided before the field existed) lends the record for a single order and then expires. `ownership` adds the requester to the party's owners via `changeOwners()` + `syncClientOwners()`, so they get every order it is the **client** on — admins and dispatchers only, and deliberately ignored by `approvedPartyIds()`/`findApproval()` so that removing them from the record actually removes their access.
- `orderAccessRequests` is the order-side twin of `partyAccessRequests`: same shape, same closed writes, same read rule. An approved one lends a read of one load for a period the approver picks — 24 hours through 30 days, or no expiry — applied in `/api/orders` only and invisible to `orderVisible()` in the rules. It can be revoked early from Approvals, and never makes the requester an owner. Expiry is enforced at read time via `isGrantLive()`, so a lapsed grant still stores `status: 'approved'`; nothing should read that field to decide access.
- Licences are found on the order they belong to. The company-wide licence listing on the Documents screen (`GET /api/documents/licenses`) was removed on 2026-10-06, so no listing reaches past `canSeeOrder()`.

---

## Collections: `conversations`, `conversations/*/replies`, `chatReads` (staff chat)

Chat between employees. It sits outside the ownership model entirely: everyone
on the allowlist is staff, so everyone can talk to everyone. Nothing here is
gated on `assignedToUids`, work groups or roles.

`src/types/conversation.ts` is the current truth for these shapes.

### `conversations/{conversationId}`

| Field | Type | Notes |
|---|---|---|
| `kind` | `'company' \| 'direct' \| 'group' \| 'record' \| 'notice'` | See below. `notice` is TTMS writing to one person — see `celebrationReminders` |
| `name` | string | Group rooms only; `''` for direct threads |
| `photoPath` | string \| null | Group rooms only: a picture for the room, as a storage path — see below |
| `memberUids` | string[] | Empty on the company room — see below |
| `createdBy` | string | uid, or `'system'` for the company room |
| `createdAt` / `updatedAt` | Timestamp | `updatedAt` is bumped by each message and is what the list is ordered by |
| `lastMessage` | `{ text, senderUid, senderName, at } \| null` | Denormalized preview |
| `mentionedAt` | `{ [uid]: Timestamp }` | When each person was last named with an @ here |
| `reactionPings` | `{ [uid]: ReactionPing }` | The last reaction on each person's own messages here |
| `threadPings` | `{ [uid]: ThreadPing }` | The last thread reply aimed at each person — see Threads below |
| `pinned` | `{ [messageId]: PinnedMessage }` | Messages pinned to the top of the room, max 10 — see below |
| `adminUids` | string[] | Group rooms only: who runs the room. Absent on rooms made before admins existed — see below |
| `policy` | `{ [key]: 'everyone' \| 'admins' }` | What the room lets everybody else do. Absent, or an absent key, means `everyone` |
| `mutedUntil` | `{ [uid]: millis }` | When each silenced person may write again. A past value is a lapsed mute |
| `recordType` / `recordId` / `recordLabel` | string | Record rooms only: which order the room is about, and what it is called |

Four shapes, one document type:

- **`company`** — the single room everyone is in, at the fixed document id
  `company`. Its `memberUids` is deliberately empty: listing every employee
  would have to be rewritten on every hire, and the rules grant this room on
  `kind` instead. It is created on demand by `GET /api/chat/conversations`,
  because there is no deployment step in this project that could run a
  migration.
- **`direct`** — two people, at the deterministic id `dm_<uidA>_<uidB>` with
  the uids sorted. Derived rather than random so two colleagues who open each
  other simultaneously land on one thread instead of two half-threads.
- **`group`** — a named room with an explicit membership, and the only kind
  that has admins. By default any member may rename it, give it a picture,
  change who is in it, or leave; its admins can narrow each of those. See
  **Who runs a room** below.
- **`record`** — the room about one order, at the derived id
  `rec_order_<orderId>`. Nobody is invited to it: anyone who can see the order
  is entitled to be in it, and pressing **Discuss** on the order is what joins
  them. That check is the union of order visibility, which no client-side query
  can express, so `POST /api/chat/conversations` with `{ kind: 'record' }` is
  the only way in — it runs `readOrder()` before the caller's uid goes anywhere
  near `memberUids`. Never renamed: it is titled from the order's display
  number, so two people looking for the conversation about a load arrive at the
  same name. It can be left, and pressing Discuss again rejoins it.

`pinned` is a **map keyed by message id, never an array**, and that is what
makes it safe to write from the browser: an array has to be written whole, so
the rule allowing it would be allowing any member to replace every pin in the
room. Written at `pinned.<messageId>` instead, one key at a time, so two people
pinning at once cannot lose each other's work. Anybody in the room may pin or
unpin anybody's message. The cap of 10 is enforced in `MAX_PINNED` and again in
`firestore.rules` — **keep the two in step**. `at` inside a pin is plain millis,
because Firestore refuses a server timestamp inside a map value.

`photoPath` is the room's own picture, drawn in place of the `#` in the
conversation list and at the top of the room. It is a **storage path, not a
download URL** — a URL carries a token that can be regenerated, so a stored one
goes stale — and every upload writes a new random name under the room's own
`chat/{conversationId}/` folder rather than overwriting the last one, because
the URL cache in `useStorageUrl` is keyed by path.

It is the one field on a conversation that a member can set but the rules do
not allow them to write. `PATCH /api/chat/conversations/{id}` stores it, and
checks first that the path is inside that room's own folder: storage rules
cannot read Firestore, so every staff account can read the whole `chat/` and
`driver-licenses/` prefixes, and an unchecked path would let a member set their
room's picture to any file in the bucket whose path they knew. See
`roomPhotoBelongsTo()` in `src/lib/chatServer.ts`.

`lastMessage` is a preview line and nothing is decided from it. It exists so a
list of a dozen conversations does not cost a dozen extra queries per page
load, and so the unread badge has a timestamp to compare against.

#### Who runs a room

`adminUids` names the people who run a named room. **Read it through
`roomAdminUids()` in `src/types/conversation.ts`, never directly**, because it
answers three cases the raw field does not: a room made since admins existed
names them outright; a room made before has no field at all and falls back to
its `createdBy`; and a room whose admins have all gone reads as empty, which
means everybody in it is an admin until somebody sorts it out.

Two invariants make that work, and `PATCH /api/chat/conversations/{id}` keeps
both rather than hoping for them:

- **`adminUids` never names somebody who is not in the room.** That is what
  lets an empty list mean "nobody left who runs this".
- **It is never empty while the room still has people in it.** The last admin
  cannot leave without naming a successor: `DELETE` answers `409` with
  `needsSuccessor` and the candidates, and the second call carries
  `successorUid` and promotes them in the same batch. The empty case is still
  handled because an account deleted in Settings → People never passes through
  that route.

`policy` is six switches, each `everyone` or `admins`: `post`, `membership`,
`details`, `files`, `links`, `pins`. **An absent key is `everyone`**, which is
why no room had to be backfilled. Where each one is enforced is not
interchangeable — `post`, `files`, `links` and `pins` live in
`firestore.rules`, because messages are written straight from the browser, and
`membership` and `details` live in the route, because those two already go
through it. The rules refuse all four fields to the client outright.

`mutedUntil` holds one deadline per silenced person. **A mute always has one.**
The expiry is applied where the mute is read — by `isMuted()` and by
`notMuted()` in the rules, both comparing against the current time — because
nothing in this project runs on a schedule, and a mute that outlived its own
deadline because a job did not fire is the worst failure it could have. It is
the same shape and the same reasoning as `isGrantLive()` on an order access
grant. Lifting a mute sets the value to `0` rather than deleting the key: it is
the record that it happened, and it costs one number.

The **Everyone room** has no membership array to name admins in, so
`policy.post` on it is decided by the `chat.announce` permission instead —
admin and HR by default, and grantable one person at a time in Settings →
People. It is the only key that reaches that room.

### `conversations/{conversationId}/messages/{messageId}`

| Field | Type | Notes |
|---|---|---|
| `text` | string | Max 4000 chars, enforced in the UI and again in the rules |
| `senderUid` | string | Pinned to the caller by the rules |
| `senderName` | string | Copied at send time, so an old message keeps the name that was on it |
| `createdAt` | Timestamp | Pinned to `request.time` by the rules |
| `deletedAt` | Timestamp \| null | Set when it is taken back |
| `deletedByUid` / `deletedByName` | string \| null | Set **only** when a room admin took back somebody else's message |
| `editedAt` | Timestamp \| null | Set when the sender corrects the wording |
| `mentions` | string[] | Uids named with an @ in this message |
| `replyTo` | `MessageQuote \| null` | The message this one answers, quoted above it |
| `attachments` | `Attachment[]` | Photos and files. A message may be nothing but these |
| `sticker` | `StickerRef` | Present only on a sticker message, which has no text and no files. A copy of the sticker (`id`, `path`, `name`, `width`, `height`), not a lookup — see `stickers` below |
| `gif` | `GifRef` | Present only on a GIF message, likewise on its own. Klipy's slug, title, the shown and preview addresses, and the size. The rules require both addresses to be on `klipy.com` — see GIFs below |
| `reactions` | `{ [key]: uid[] }` | Who reacted with what. Keys are ASCII — see `reactionKeyFor()` |
| `system` | boolean | Written by TTMS, not by a person — see below |

**System messages** carry `senderUid: 'system'`, `senderName: 'TTMS'` and
`system: true`, and only the server can write one: the rules pin `senderUid` to
the caller on every client write, and no Firebase uid is ever the string
`system`. They are the alerts a load's own room posts — carrier signed, BOL
added, status moved — written by `postOrderAlert()` in `src/lib/chatAlerts.ts`
from the routes where each event actually happens. Alerts are only written into
a record room that already exists: a room is created by somebody pressing
Discuss, and posting into one nobody has opened would write a document per order
into a conversation no one can read. The client draws them as a centred line
rather than a bubble, with no menu, no reactions and no thread.

The one browser-driven exception is `/api/orders/{orderId}/announce`, for the
three events a browser carries out directly against Firestore — status, carrier,
POD. **It takes an event name, never message text**: the server re-reads the
order and writes what it finds. A route that posted caller-supplied text would
let any member of staff make TTMS say anything, in a room people trust precisely
because a person did not write it.

A message can be corrected or taken back by its sender, and by nobody else. An
edit always stamps `editedAt`, and the thread shows "(edited)" beside it — the
original objection was that a message somebody has acted on should not
*silently* become something else, and the mark is what removes the silently. A
message that has been taken back is emptied rather than deleted, so the thread
does not reshuffle around a hole, and it cannot then be edited back into
existence.

**A room admin can take back somebody else's message — and only take it back.**
The rules let `text` go to empty down that branch and nowhere else, so it can
never become a way to rewrite what a colleague said; that is the line between
removing a message and putting words in somebody's mouth. The commonest reason
it is needed is a client's rate pasted into the wrong room, where the person
who has to act is whoever noticed rather than whoever typed it. The tombstone
reads "Removed by X" from `deletedByUid` / `deletedByName`, which the rules pin
to the caller: a bare "Message deleted" leaves the author assuming they did it
themselves or that the app lost it.

Attachments keep the **storage path**, never the download URL — a download URL
carries a token that can be regenerated, so a stored one goes stale. Paths are
`chat/{conversationId}/{uuid}-{name}` and are resolved at render time through
`lib/useStorageUrl.ts`, which caches per session.

**What protects an attachment, and what does not.** Storage rules cannot read
Firestore, so they cannot ask whether the fetcher is in the room. The bucket is
gated on the `ttlAccess` claim and nothing finer, so *any signed-in TTMS user who
knows a file's exact path can fetch it, private room or not*. Two things stand
between that and a leak: the path is only written on the message document, which
Firestore does gate on membership, and every path carries a random id so it
cannot be guessed or walked. The order paperwork used to sit on the
same footing and no longer does — it is served through an API route that checks
ownership first — but attachments were left alone deliberately: everyone on the
allowlist is staff, and staff can talk to staff, so the unguessable path is
doing real work here in a way it was not doing for a file named after an order
id. It is still weaker than the Firestore side. The fix, if it is ever wanted,
is the one the documents took: an API route that checks membership with the
Admin SDK and returns a short-lived signed URL, plus a `chat/` prefix in
`storage.rules` that no longer allows `read`. The 25 MB cap is enforced in
the browser only, for the same reason: tightening the blanket bucket rule would
touch every other upload in the app.

Reaction keys are plain ASCII rather than emoji, because an emoji as a
Firestore field name needs quoting on every path it appears in. The six quick
reactions keep their word keys (`up`, `done`, `question`, `eyes`, `thanks`,
`heart`); any other emoji is spelled as its code points in hex, `u` first and
joined by `_` — `u1f525` for 🔥, `u1f44d_1f3fd` for 👍🏽. `reactionKeyFor()` and
`reactionGlyph()` in `src/types/conversation.ts` are the two directions, and a
quick-row emoji picked from the full picker maps to its word key so it joins
the same count. Writes use `arrayUnion`/`arrayRemove` on a
dotted path so that several people reacting at once do not overwrite each other.
The rules let **any member** update `reactions` on **anybody's** message — that
is the point of a reaction — and check only that nothing else moved. Rules cannot
walk a map of arrays, so they do not prove the caller only added their own uid;
among trusted staff the worst case is a name appearing under a thumbs-up they did
not leave, and the check that matters is that no message text can be touched
down that branch.

`searchTerms` is what the chat search box looks up: the words of the message,
the sender's name as it stood, and any file names, lowercased and deduped. It
exists for the reason `orderSearchTerms` does — Firestore cannot look inside a
string, so the words are worked out on save and the search is an
`array-contains`. Four things about it are worth knowing:

- **Whole words, not fragments.** An order is filed under every fragment of
  every word, so "orris" finds Morris. A 4,000-character message treated the
  same way would produce hundreds of thousands of index entries and hit
  Firestore's limit of 40,000 per document. So chat search finds "invoice" and
  not "invoic", and the results panel says so when it finds nothing.
- **Anything that writes a message must write them.** `sendMessage` and
  `sendThreadReply` compute them; `editMessage` rebuilds them from the new text;
  `deleteMessage` sets them to `[]`, so a message somebody took back cannot be
  read out of a search result. The rules name `searchTerms` alongside `text` on
  every branch that can move it.
- **A message written before this existed has no such field at all**, and an
  `array-contains` query skips a document missing the field rather than failing.
  Until `scripts/backfill-chat-search-terms.js` has run, search finds only what
  has been said since, and nothing anywhere says why.
- **The search itself runs server-side**, at `GET /api/chat/search`. It spans
  rooms, which as a client query would mean a collection-group query over
  `messages` — and a collection-group rule cannot work out which conversation a
  document belongs to, so no rule could gate one. The route resolves the
  caller's rooms from their own uid and takes nothing about scope from the
  request. It searches rooms the caller is **in**: a record room nobody on that
  account has opened has no uid in `memberUids` and is not searched, even where
  the load itself is visible.

`contentKinds` is the same trick one floor over, and is what the **Files and
links** panel reads. It holds up to three words — `media`, `doc`, `link` —
worked out on save by `contentKindsFor()`, because Firestore can ask neither
whether `attachments` is non-empty nor whether `text` holds a link. The panel
is opened from the paperclip in the chat header on every kind of conversation,
and from a row in Room settings; `listSharedItems()` in `src/lib/chat.ts` runs
one `array-contains` per tab against both `messages` and `replies`, since a
file sent in a thread is a file the room was sent.

- It is a **coarse filter, not the answer.** The rows shown are read off the
  documents that came back, so a message edited to remove its link matches the
  query and contributes nothing. Tombstones are skipped on the way through.
- **Anything that writes a message must write it**, and on the same branches as
  `searchTerms`: `sendMessage` and `sendThreadReply` compute it, `editMessage`
  rebuilds it (a link can be typed in or out), `deleteMessage` empties it so a
  photo somebody took back stops being listed. The rules name it alongside
  `searchTerms` on every branch that can move either.
- **A message written before this existed has no such field**, and the query
  skips it rather than failing — `scripts/backfill-chat-content-kinds.js` fills
  them in. Each tab is bounded at 60 messages and says so when it truncates.

`replyTo` carries a **copy** of the quoted message rather than only its id.
Three reasons point the same way: a reply carried privately out of a room quotes
something the reader may have no permission to fetch; drawing twenty replies
would otherwise cost twenty extra reads; and the copy preserves what was
actually being answered. Where the original is still inside the loaded window of
the same conversation, the thread renders the live version instead — so deleting
a message does blank its quotes there. A quote that travelled into a direct
thread keeps its copy, because the original is in a room it has left.

`replyTo.fromConversationName` only appears on a private reply, and carrying it
across leaks nothing: a private reply can only be addressed to the person who
wrote the quoted message, and they were in that room by definition.

The rules do not validate `replyTo`. The message `create` rule does not restrict
extra fields, and the quote grants no access to anything — adding a check would
mean another production rules deploy for no security gain.

`mentionedAt` lives on the conversation rather than being read off the last
message, because a mention has to survive being talked over: someone asks you a
question, four more lines follow, and the @ mark must still be there when you
look. It is only ever bumped, never cleared — whether you have read past it is
decided by comparing it against your own read mark, exactly like ordinary
unread. The rules check it for type and nothing more: it drives a badge on the
reader's own screen, grants no access, and a stricter rule would be more
machinery to get wrong on a live database for no gain.

### `conversations/{conversationId}/memberEvents/{eventId}`

| Field | Type | Notes |
|---|---|---|
| `action` | `'created' \| 'added' \| 'removed' \| 'left' \| 'admin_added' \| 'admin_removed' \| 'muted' \| 'unmuted' \| 'policy'` | What happened |
| `uid` | string | Who it happened to. `''` on `policy`, which is about the room |
| `name` | string | Their name **as it stood then**, copied like `senderName` on a message |
| `byUid` | string | Who did it. The same person as `uid` for `left` and `created` |
| `byName` | string | Their name at the time |
| `at` | Timestamp | Server time |
| `until` | number \| null | `muted` only: when the mute was set to lift |
| `detail` | string \| null | `policy` only: which switch moved and to what, **already worded** |

What has been done to a room, and who did it. Its membership is the only thing
deciding who can read what is said in it, and by default any member may change
it — so "who took Tom out of this room, and when" has to be answerable a month
later. The same argument as `ownerEvents` one floor down, and the same shape: a
subcollection rather than an array on the room, because an array would be
rewritable by anything that can write the parent and a room running for years
would grow the document without bound.

The last five actions are not membership and live here anyway. Making somebody
an admin, muting them, or locking the room down are changes of the same weight
— they decide what colleagues may do in a shared space — and the question
somebody asks weeks later is one question, not two. A second collection would
answer half of it and order badly against the other half.

`detail` is written out as a sentence fragment rather than stored as a key and
a value, so a line about a switch that has since been renamed or retired still
reads as what it was. Everything else here copies its names for the same
reason.

**Group rooms only, deliberately.** A direct thread is defined by its two people
and cannot change, the company room has no membership to change, and a record
room is joined by whoever opens the load — a row per reader would record nothing
but who has looked at it. Room settings, where the history is shown, is itself
group-only.

Written only by `POST` and `PATCH /api/chat/conversations` and by `DELETE
/api/chat/conversations/{id}`, in the **same batch as the membership write and
the line announcing it** — a membership change that saved without its entry is
the silent one this trail exists to rule out. The rules let the room's members
read and close writes outright.

Each change also posts an ordinary system message into the room ("Erwin Dank
added Vivian De Leon."), drawn as the same centred line an order alert is. One
line per save rather than one per person: three lines in a row from TTMS reads
as an outage.

Two actions are the exception and post nothing. A `created` entry is silent
because the room is empty at that moment and an opening line naming the people
already in the header would say nothing. **A mute is silent because announcing
it is a punishment of its own** — "Vivian muted Tom until Friday" in front of
eleven colleagues is a different and much larger act than stopping Tom writing
for a day, and not the one the admin chose. It is still recorded here, which
every member can read, and the muted person is told plainly in their own
composer, so it is on the record and never a mystery to the one person it is
about.

Rooms that existed before this was recorded have no entries, and the panel says
so rather than showing an empty list.

No index is needed — the panel orders by `at` within one subcollection, which
automatic single-field indexes already cover.

### `chatReads/{uid}`

| Field | Type | Notes |
|---|---|---|
| `lastReadAt` | `{ [conversationId]: millis }` | How far this person has read each room |
| `threadReadAt` | `{ [rootMessageId]: millis }` | The same per thread — see below |
| `notify` | `{ [conversationId]: 'all' \| 'mentions' \| 'none' }` | How loud each room is for this person. An absent key is `all` |
| `pinnedConversations` | string[] | Rooms this person keeps at the top of their list, in the order they put them in — pinning appends, dragging a pinned row or the menu's Move up / Move down rewrites the array |
| `pinnedThreads` | string[] | The same for rows in the threads list, keyed by root message id |
| `favorites` | string[] | Conversations this person marked a favourite — what the Favorites chip shows |
| `lists` | `{ [listId]: { name, createdAt, conversationIds } }` | The filter groups this person made for themselves — see below |

One document per user rather than a marker per conversation: the unread badge
needs every conversation's state at once, and a live listener on one document
costs a fraction of one per room. It is the only chat document a user writes
about themselves, and it says nothing about access — only which conversations
still show a dot.

Everything here is a fact about the *reader*, not about the room, which is why
per-room notification settings, both pin lists and the filter chips live here
rather than on the conversation: two people in the same room want different things from it, and the
busiest room in the company is the one nobody may leave. It also means none of
those three features needed a rules change — this document is already the one
thing a user may write about themselves. `mentions` still lets an @, a reply in
a thread they are in, and a reaction on something they said through; only `none`
is silent. Opening a room marks it read whatever it is set to, so unmuting one
months later does not present the whole intervening conversation as unread.

**The filter chips** (`favorites` and `lists`) are the same bargain again. The
chip row above the conversation list — All, Favorites, Unread, Rooms, Loads,
then whatever lists somebody made — filters conversations the browser is
already holding. Nothing in it is a query, so a person can press every chip in
the row all day at no cost, and no chip may ever become a reason to fetch a
conversation that was not going to be fetched.

Favorites is its own field rather than one of the lists: it is always there,
cannot be renamed and cannot be deleted, so it has no name or creation date to
store. Lists are a map keyed by list id, not an array, so that adding one chat
to one list writes `lists.<id>.conversationIds` and nothing else — an array is
sent whole, and two tabs would overwrite each other's lists. `createdAt` is
what orders the chips, so the row does not reshuffle when somebody files a
chat.

An id in a list can outlive the conversation it names, and nothing tidies up
after a room somebody left. That is deliberate: a dead id draws nothing,
because a list is applied by filtering the live conversations, not by looking
each id up.

Lists are private to the person who made them. Putting a chat in one changes
nothing for anybody else in that chat, and nobody else can see the list exists.

`threadReadAt` is keyed on the message a thread hangs under, not on the room,
and that separation is the point. Opening a room marks the room read; if that
also cleared the threads inside it, every answer written under a message you had
scrolled past would vanish the moment you glanced at the room — which is the one
thing a thread exists to hold on to. An absent key reads as "never opened", so
the first reply to your message is unread.

### Why chat reads live from the client, when orders do not

Orders go through `/api/orders` because "mine, my groups', my clients'" cannot
be written as one query the rules would approve. Chat has no such problem:
"conversations I am a member of" is a single `array-contains` query and the
rules check exactly that. Reads and message sends therefore go direct over
`onSnapshot` — a round trip per message would lose the live updates that are
the point of a chat.

Creating a conversation and changing who is in it still go through
`/api/chat/conversations`, like every other structural write in this codebase.
Those decide who can see what.

**One composite index is required, and only since threads.** The conversation
query uses `array-contains` alone and is sorted in memory, and messages order by
`createdAt` within one subcollection — both covered by automatic single-field
indexes. Reading a thread is the exception: `rootId` equality plus an order on
`createdAt` is two fields, so it needs `rootId ASC + createdAt DESC` on the
`replies` collection id. Until it exists, opening a thread shows a message
saying so, and the browser console carries a one-click link to create it.

### Threads

A reply lives in `conversations/{conversationId}/replies/{replyId}` — a
collection beside the messages, not under them, and not a `rootId` field on the
messages themselves. Three reasons, all pointing the same way:

- Every message written before threads existed has no such field, and a
  Firestore equality query skips documents missing the field entirely. Filtering
  the room by `rootId == null` would have hidden the entire history, on a live
  database, with no way to test it first.
- A forty-reply thread would otherwise eat the room's 200-message loading
  window.
- The unread count is a `count()` aggregation over `messages`. Replies landing
  in it would be counted as things said in the room.

Under the conversation rather than under the message so that one query can reach
every reply in a room — which is what will let search find something said inside
a thread.

A reply is the same shape as a message plus `rootId`, and can be edited, deleted
and reacted to in the same ways. It carries no `replyTo`: there is no thread
inside a thread.

The message a thread hangs under carries the counters, written in the same batch
as the reply:

| Field | Type | Notes |
|---|---|---|
| `replyCount` | number | `increment(1)`, never decremented — a deleted reply leaves a tombstone the thread still shows |
| `lastReplyAt` | Timestamp | What "unread thread" is measured against |
| `replyUids` | string[] | Everyone who has replied; draws the faces, and tells the next reply who to notify |

The rules let **anyone in the conversation** move those three and nothing else.
The point of a thread is that other people answer your message, so a counter only
the sender could write is a counter that never moves. `text` is outside that
`hasOnly`, which is the check that matters.

**A thread reply deliberately touches neither `updatedAt` nor `lastMessage`.**
It does not move the room up anybody's list, does not rewrite the preview line,
and does not mark the room unread. Instead it writes `threadPings.{uid}` on the
conversation for the people the reply is *for*: whoever wrote the message,
whoever has already replied, and anyone named with an @ in the reply itself
(`threadFollowers` in `src/types/conversation.ts`). Everyone else in the room
learns about it only from the reply count under the message, which is exactly the
bargain a thread makes.

`threadPings` mirrors `reactionPings`: one slot per person, overwritten, driving
an interruption at the moment it lands rather than a list to be read back. It is
needed for the same reason — nobody holds a listener on the replies of a thread
they do not have open, so without a mark on the conversation the only person who
could learn of an answer is the one already reading it.


### `stickers/{stickerId}` and `chatLibraries/{uid}`

WhatsApp-style stickers: a picture sent as a message of its own. Types and the
reasoning are in `src/types/sticker.ts`; reads and writes in `src/lib/stickers.ts`.

**`stickers/{stickerId}`** is the company set — one shelf everyone picks from.

| Field | Type | Notes |
|---|---|---|
| `name` | string | 1–40 chars. What the picker's search matches |
| `path` | string | `stickers/{stickerId}.{webp,png,gif}` — the rules require the file to be named after the document |
| `contentType` | string | `image/webp` or `image/png` for a still, `image/gif` for an animated one |
| `width` / `height` | number | After resizing. Copied onto each message so the thread can hold the space |
| `animated` | boolean | A GIF, uploaded as it was so it still moves |
| `createdByUid` / `createdByName` | string | Pinned to the caller by the rules |
| `createdAt` | Timestamp | Pinned to `request.time` |

Anyone may add one. Only the person who added it, or someone holding
`chat.stickers.manage` (admin by default), may delete it. Nobody may edit one:
a sticker whose picture changed under messages already sent would be a
different sticker wearing the old one's id.

**Deleting a sticker takes it off the shelf. It does not unsend it.** Each
message carries its own copy (`sticker` above), and `storage.rules` allows no
delete or overwrite under `stickers/`, so the picture goes on showing in every
message it was sent in. A sticker that should not have been sent is taken back
message by message, like anything else said in a room.

Still pictures are resized in the browser to 512 px on the longest side and
saved as WebP. GIFs cannot be resized there without losing the animation, so
they go up unchanged. `storage.rules` caps the file at 2 MB and the type at
WebP, PNG, GIF or JPEG — enforced there, unlike chat attachments, because
nothing else shares the prefix.

**`chatLibraries/{uid}`** is one person's arrangement of that shelf. Readable
and writable by that person only. Absent until they first star something.

| Field | Type | Notes |
|---|---|---|
| `favorites` | string[] | Items, newest first. At most 500 (rules) |
| `folders` | `{ id, name, items: string[] }[]` | At most 30 (rules), 500 items each (browser) |
| `gifs` | `{ [slug]: GifRef }` | The details of every GIF the lists name, so the picker can draw favorites without asking Klipy. At most 1000 (rules). Dropped when nothing names it |
| `updatedAt` | Timestamp | |

An item is `s:<stickerId>` for a sticker or `g:<klipySlug>` for a GIF, so one
list holds both. Anything that no longer resolves — a sticker since removed — is
skipped on display and never cleaned up, because the person removing a sticker
cannot write other people's libraries.

A message's sticker counts as a **file** for a room's `policy.files`, in
`maySay()` and in the composer: a room that has kept pictures to its admins
has not asked for them to arrive by another door.

No composite index: the shelf is read whole, ordered by `createdAt`, which the
automatic single-field index covers.

**GIFs** come from Klipy and are not stored in Firestore or Storage at all. The
picker asks `GET /api/chat/gifs` (guarded by `requireCompanyUser`), which calls
Klipy with `KLIPY_API_KEY` from the server so the key never reaches a browser;
`src/lib/klipy.ts` holds the call, a ten-minute in-memory cache, and the
strictest `content_filter`. No `customer_id` is sent. A message keeps Klipy's
address rather than a copy, so a GIF Klipy removes stops showing and the
message falls back to its title. Klipy adverts (`type: "ad"` items) are dropped
server-side and never rendered. A GIF counts as a file for `policy.files`, the
same as a sticker.

### `presence/{uid}` — online status

Whether somebody is using TTMS and the status they chose, shown at the top of
a direct chat as **Online**, **Away**, **In a meeting · note**, **On break** or
**Last seen …**. One document per person.

| Field | Type | Notes |
|---|---|---|
| `lastActiveAt` | Timestamp | The last check-in during which they clicked, typed or scrolled |
| `lastBeatAt` | Timestamp | The last check-in of any kind — TTMS open, maybe untouched. Recent `lastBeatAt` with an old `lastActiveAt` reads as Away |
| `status` | `"busy"` \| `"meeting"` \| `"away"` \| null | Set from the sidebar clock. Absent or null means available |
| `statusNote` | string | Up to 80 characters |
| `onBreak` | boolean | Set by the clock's Break and Lunch buttons |

- **Readable by all staff, written only by the server** (`/api/attendance/*`).
  It was written from the browser until attendance arrived; it moved because
  the same check-in now also records attendance minutes, and only the server
  sees the network a request came from.
- **At most one check-in every five minutes per browser** — every tab shares
  one clock through localStorage. Sent when somebody has used TTMS in that
  time, and also while they are clocked in (as idle) so the day records idle
  minutes. Nothing at all from an idle browser that is clocked out.
- **Online is worked out when it is read**: a check-in in the last seven
  minutes (five plus slack). Nothing is ever written to say somebody left.
- **Somebody who hides their last seen** (profile page) has both times removed
  and none written after; their chosen status still shows.
- **Switched by `appSettings/general.presence`** (Settings → General →
  Online status, `presence.manage`: admin and HR). Off also stops attendance's
  active and idle minutes; the clock is unaffected.
- Cost at about 30 staff: roughly 6,500 writes a day (presence and the day
  record), plus one read per check-in per person watching that colleague.
- **Nothing from attendance is in here.** Clock times, lateness and absences
  are HR's and live in the closed collections below.

## Attendance

Clock in/out, breaks, schedules, time off and corrections. Types and the rules
for judging a day in `src/types/attendance.ts`; server code in
`src/lib/attendanceServer.ts`, `attendanceAdmin.ts` and `attendanceJobs.ts`.
**Every collection here is closed to the browser** (`allow read, write: if
false`) and reached only through `/api/attendance/*`, which decides who may see
whom: yourself always, everybody with `attendance.view` (admin, HR), and a
Sales Manager their own team. `attendance.manage` (admin, HR) sets things up
and decides requests. Times are epoch milliseconds set by the server; days are
**office** days (`America/Guatemala`, UTC−6, no daylight saving).

The **clock button is the record of hours**. Heartbeat activity is evidence
beside it, and idle time is shown but never subtracted.

### `attendanceDays/{email}_{YYYY-MM-DD}`

| Field | Type | Notes |
|---|---|---|
| `email`, `uid`, `name`, `date` | | `date` is the office date |
| `sessions` | `{ in: ClockDetails, out: ClockDetails \| null }[]` | One per clock-in. Clocking out and back in again the same day makes two |
| `breaks` | `{ kind: "break" \| "lunch", start, end \| null, earlyAt? }[]` | `earlyAt` is set when the break was ended ahead with "Back on time": when the button was pressed. `end` is then the break's scheduled end (start + its length from the break reminders), and may be a few minutes in the future until it passes |
| `firstActiveAt`, `lastActiveAt` | number \| null | From the heartbeat |
| `activeMinutes`, `idleMinutes` | number | Five per check-in |
| `measuredBy` | `{ system?: number, page?: number }` | Clocked-in check-ins measured on the whole computer (browser Idle Detection) vs the TTMS tab only |
| `activity` | `{ ordersCreated?, ordersUpdated?, statusChanges?, agreementsSent?, documentsUploaded?, messagesSent? }` | Counted in the browser and carried on the next check-in or clock action — reports, not audited figures |
| `corrections` | `DayCorrection[]` | Every change HR made, with before, after, who and why. Never removed |
| `finalized`, `summary` | boolean, `DaySummary` | Written by the nightly close. A finalized day's summary is what reports show |

`ClockDetails` records `at`, `ip`, `city` / `region` / `country` (from
Vercel's IP headers — the network's location, city-level at best), `provider`
(ipinfo, looked up at the clock only), `device` (`{ kind, os, browser }` from
the user-agent), `deviceId` (random, kept in the browser's localStorage),
`newDevice`, `office` (IP matched an office network), and `manual`
(`"correction"` or `"autoClose"` when nobody pressed a button).

### `attendanceSchedules/{email}` and `attendanceSchedules/_default`

`{ days: { mon…sun: { start: "08:00", end: "17:00" } | null }, holidayCountry: "GT" | "US", graceMinutes }`.
A person without their own follows `_default`; with neither, they are not
scheduled and are never late or absent. `_default` does not exist until HR
saves it.

### `timeOffRequests/{id}`

`{ email, name, from, to, kind, note, status: pending|approved|refused|withdrawn, createdAt, enteredByEmail, decidedAt, decidedByEmail, decidedByName, decisionNote }`.
Recorded by HR for somebody (`enteredByEmail` set) it is approved as written.
Nobody decides their own.

### `attendanceCorrections/{id}`

`{ email, name, date, clockIn: "HH:MM" | null, clockOut: "HH:MM" | null, breaks?: { kind, start: "HH:MM", end: "HH:MM" }[] | null, reason, status, … }`.
`breaks` absent or null leaves the day's breaks alone; a list — empty
included — replaces them all, and the `DayCorrection` then carries
`breaks: { before, after }`. Requests saved before breaks could be corrected
have no such field and read as "leave them alone".
Approval rewrites the day through `applyCorrection()` and appends a
`DayCorrection`; past days are re-judged at once, because the nightly close
only looks a week back.

### `holidayOverrides/{id}`

HR's changes to the calculated holidays in `src/types/holidays.ts`: **moved**
(`originalDate` + `movedTo`), **not observed** (`originalDate`, `movedTo:
null`), or **added** (`originalDate: null`, `movedTo`, `name`). The id of a
change to a calculated holiday is `{country}_{originalDate}`, so moving it
twice replaces the first move. Readable by any staff member through the API —
the Celebrations calendar uses it too.

### The rest

- `attendanceConfig/general` — `{ officeNetworks: { ip, label }[], alerts, alertAfterMinutes, reminders, backOnTime }`.
  `backOnTime` is `{ enabled, leadMinutes }` (3–5): the "Back on time"
  reminder during a break. Company-wide only; absent means off. A break ends
  its `minutes` after it started; lunch also never past its slot's `until`.
  The `lunch` slot here and on `attendancePrefs` is the only record of
  anybody's lunch time — the Lunch times panel (`PATCH
  /api/attendance/reminders`) moves it for everyone or several people at once.
  `reminders` is the company's break reminders — `clockIn`, `break`, `lunch`
  and `activePause`, each `{ enabled, at, until, minutes, days }`, once a day
  (`src/types/breakReminders.ts`). Of `clockIn` only `enabled` is read: it
  follows each person's schedule (start to end of shift; never on a day off,
  holiday or time off, pending included), and its times are unused. Absent
  means the defaults: clock-in on, break
  at 10:00 to be taken by 11:00, lunch 13:00–14:00, Mon–Fri; active pause
  off, 8:30 for 5 minutes when on. A kind missing from a stored document
  takes its default, which is how `clockIn` arrived with no backfill.
- `attendanceDevices/{email}` — `{ ids: string[] }`, the browsers somebody has clocked in from.
- `attendancePrefs/{email}` — `{ hideLastSeen, reminders? }`. `reminders`
  is a person's own break reminders, written only by `attendance.manage`
  through `PUT /api/attendance/reminders`; each kind present replaces the
  company's whole, each absent follows it. The person cannot write it —
  `PATCH /api/attendance/me` reads `hideLastSeen` alone.
- `attendanceAlerts/{date}_{email}` — the lock that stops a "not in yet" alert
  going twice; claimed with `create()`.

### The two scheduled jobs (`vercel.json`)

- `GET /api/attendance/cron/close` at `0 9 * * *` (3am office time): closes
  forgotten clock-outs at the last activity, records absences, stores each
  day's verdict. Re-checks the last 7 days every night; skips finalized days.
- `GET /api/attendance/cron/alerts` at `*/15 12-23 * * 1-6` (6am–6pm office
  time, Mon–Sat): posts "not in yet" into each recipient's own locked
  `notice_attendance_{uid}` room.

Both are authorized by `CRON_SECRET` alone. Neither grants or removes access —
they finish records and post notices — which is why they may run on a clock.

No composite indexes: every query is one field (`date` range, `status ==`,
`email ==`, `to >=`, `createdAt >=`).


## Collections: `celebrationReminderSettings`, `celebrationReminders`, `celebrationReminderRuns`

The birthday and anniversary layer of the Calendar (`/dashboard/calendar`;
the old `/dashboard/celebrations` redirects there) and the reminders set from
it. Public holidays on the same calendar are shown to everybody. Holidays
(Guatemala and US) are computed from rules in `src/types/holidays.ts` and
stored nowhere. Everything behind `people.view`
(admin and HR), because Settings → People already shows those dates under that
permission. The calendar shows the age somebody is turning and their years
with the company; the Everyone-room post still shows neither age nor date. See
`src/types/celebrationCalendar.ts` and `src/lib/celebrationReminders.ts`.

**All three are Admin SDK only, with no rule in `firestore.rules`** — so the
client SDK is refused on every one of them, and there should never be a rule.

```
celebrationReminderSettings/{uid}        // the caller's own standing rules
  leadDays  : { birthday: (0|1|7)[], anniversary: (0|1|7)[] }   // [] = none
  email     : boolean                    // default true
  chat      : boolean                    // default true
  updatedAt : Timestamp

celebrationReminders/{ownerUid_kind_email_date_lead}   // one-off; deleted once sent
  ownerUid     : string
  kind         : 'birthday' | 'anniversary'
  subjectEmail : string                  // the allowlist entry's id
  subjectName  : string                  // for the list; re-read when sent
  date         : string                  // YYYY-MM-DD, the day itself
  leadDays     : 0 | 1 | 7
  sendOn       : string                  // date − leadDays
  createdAt    : Timestamp

celebrationReminderRuns/{YYYY-MM-DD}_{uid}   // the lock, like celebrationRuns
  at : Timestamp
```

Sent by the Vercel cron `GET /api/celebration-calendar/cron` at `5 14 * * *`
(8:05am Guatemala), five minutes after the Everyone-room post. One email and
one chat message per person per morning, however many names are in it. The run
re-checks `people.view` at send time, so somebody who has left HR stops
receiving birthdays the day they move. A one-off whose person's date has since
been corrected on file is dropped rather than sent under the old date.

The chat message goes into a `notice` conversation at `notice_{uid}` — one
member, created by the server on first use, and born with every `policy` key
set to `admins`. Only a `group` has admins, so nobody can post, pin or change
anything in it, the member included. That uses rules that already exist; no
rules deploy was needed.

The one-off query is `sendOn <= today` — a single-field range, so no composite
index — which also catches up any morning the cron missed.

## Collection: `celebrationRuns`

One document per day the Everyone room has been congratulated, at
`celebrationRuns/{YYYY-MM-DD}` — the office's own date, not UTC. See
`src/types/celebration.ts` and `src/lib/celebrations.ts`.

```
celebrationRuns/2026-09-22
  at            : Timestamp        // when the post went out
  birthdays     : number           // how many people, not who
  anniversaries : number
```

**Written only by the Admin SDK, and closed to clients by default** — there is
no rule for this path and there should not be one. Nothing in the app reads it
back; it exists so a second invocation cannot post the same message twice.

The document id *is* the lock. `create()` rather than `set()`, so two
invocations racing each other both attempt the same id and exactly one wins —
Vercel invokes a cron at least once rather than exactly once, and a retry after
a timeout would otherwise wish the same person a happy birthday twice in the
same room. A run whose message then fails to write deletes its own claim, so a
retry five minutes later is not silently a no-op.

Counts rather than names, deliberately. Nothing reads this except somebody
working out why the room was quiet, and there is no reason to copy birthdays
into a second collection to answer that.

### What gets posted, and the privacy boundary it crosses

`dateOfBirth` and `startDate` live on `allowedUsers` and are deliberately never
mirrored onto `users/{uid}`, which every signed-in user can read — they are
admin-and-HR-only. Naming somebody in the Everyone room is a deliberate,
narrow loosening of that:

- A **birthday** post carries a name and nothing else. No date, no year, no age.
- A **work anniversary** carries a name and a count of completed years. The
  start date itself is never printed.
- Neither is posted for anybody suspended, anybody whose invite is still
  pending (`uid: null`), or anybody with the matching field set to `false`:

```
allowedUsers/{email}
  announceBirthday    : boolean?     // absent means yes
  announceAnniversary : boolean?     // absent means yes
```

**Absent means yes**, the same trick a room's `policy` keys use, which is what
let this ship onto live entries with no backfill. These two are the *only*
fields on an allowlist entry a person may write on their own record, through
`PATCH /api/me` — they grant nothing, are read by nothing but the daily post,
and the answer to "I would rather you did not" has to be actionable at the
moment somebody thinks of it rather than queued behind an approval. Everything
else on that entry still goes through `profileUpdateRequests`.

### What it is signed with, and who writes the words

The post is a system message — `senderUid: "system"`, which no account can hold
— carrying two fields the order alerts do not use:

```
conversations/company/messages/{id}
  senderName : "Total Transport Logistics"   // a label; the uid is still "system"
  systemKind : "announcement"                // vs "alert" (absent means "alert")
  celebrationCards : [                        // since 2026-11-17; absent on older posts
    { kind: "birthday",    names: ["Ana Cruz"],  years: 0, line: "Happy birthday to Ana Cruz." },
    { kind: "anniversary", names: ["Juan Diaz"], years: 1, line: "Congratulations to Juan Diaz on 1 year with us today." },
  ]
```

`celebrationCards` is what the room draws the post from: one cake-and-candles
card for all of the day's birthdays, then one "on the road" card (logo header,
dusk highway, a truck driving up to a route shield with the year count) per anniversary — `CelebrationPost.tsx`. It repeats
what `text` says and nothing more (names, a count of years, HR's rendered line;
never a date or an age). `text` is still written in full for the room list,
notifications, search and older posts, which keep the plain card.

`systemKind` decides the shape it is drawn in, not its wording: an `alert` is
the thin truncated pill a load status gets, an `announcement` is a card with the
sender written out and the full text. The distinction is stored rather than
inferred from the sender name, because the name is editable and the layout must
not be.

The wording lives in `appSettings/general.celebrationTemplates` and is edited in
Settings → Celebrations by anyone holding `celebrations.manage`
(admin and HR). Placeholders are `{names}`, `{firstNames}`, `{company}` for the
birthday line, and `{name}`, `{first}`, `{years}`, `{count}`, `{company}` for
the anniversary line. **An unrecognised placeholder is refused rather than
printed** — checked in the editor, again in `PUT /api/app-settings`, and again
when the message is built, because a template edited by hand in the Console has
been through neither of the first two.

### The schedule

A Vercel cron in `vercel.json` calls `GET /api/chat/celebrations` at `0 14 * * *`
— 14:00 UTC, which is 8am in Guatemala permanently, because Guatemala is UTC−6
year round and has not observed daylight saving since 2006. The route is
authorized by `CRON_SECRET` alone and **refuses every request when that variable
is unset**, rather than falling open.

This is the first thing in TTMS that runs on a clock, and it is not a precedent.
Mutes and order access grants both expire when they are *read*, because a grant
that outlived its deadline because a job did not fire is the worst failure
either could have. The worst failure this one can have is a quiet morning.

---

## Collection: `vocabulary`

One document per person using Learn English, at `vocabulary/{uid}`: which
words they have looked up and which they have marked as known. See
`src/types/vocabulary.ts`; the words themselves are `src/types/glossary.ts`.

```
vocabulary/{uid}
  words: {
    [glossaryId]: {
      count  : number       // times the meaning card was opened
      lastAt : Timestamp    // last time it was
      known  : boolean      // "I know this": no longer underlined
    }
  }
  updatedAt : Timestamp
```

**Read and written only through `/api/me/words`, keyed on the caller's own
uid.** There is no rule for this path and there should not be one — it is
closed to clients by default, like `celebrationRuns`. Nobody can read anybody
else's list through the app, admins included.

The route accepts only ids that exist in the glossary, so a glossary id is
**stored data**: renaming one orphans everybody's history for that word. Add
a new id instead. A word removed from the glossary is left in the document and
skipped when read.

Cost: one read when somebody with the mode on loads a page, and at most one
write every 15 seconds while they are looking words up. Whether the mode is on
is kept in the browser (`localStorage`), like the colour theme, and costs
nothing.

## Collection: `personalTasks` (My tasks and the Calendar)

Everybody's own to-do list and calendar, one subcollection per person at
`personalTasks/{uid}/items/{itemId}`. The parent document holds that
person's reminder settings and the layout of their board. See
`src/types/task.ts`.

```
personalTasks/{uid}
  reminderSettings : { email: boolean, chat: boolean }   // absent = both on
  game             : {                        // game mode; absent = never turned on
    enabled, theme,                           // theme: 'freight' | 'wizarding' | 'empire' |
                                              //        'fairy' | 'space' | 'pirate'
    xp, streak, longestStreak,
    lastActiveDate, lastCheckDate,            // office dates, 'YYYY-MM-DD'
    daily, weekly : { key, missions: [{ id, progress, done }], used, counts, activeDates },
    tasksDone, missionsDone,
    levelHistory  : [{ level, at }],
    log           : [{ at, label, xp }]       // the latest 60 XP changes
  }
  boardColumns     : [{ id, label, hidden }]   // board order; absent = the six defaults
                                               // 'todo' and 'done' are never hidden;
                                               // custom ids are 'c_' + 4–16 chars, up to 12
  colorLabels      : { yellow?, pink?, …, h90?, … }  // the person's names for the colours (tags); absent = the colour's own name.
                                             // An extra colour (h70…h310) exists while it has a name; clearing one moves its tasks to yellow
  streak           : {                        // the plain streak, game mode or not; absent = none yet
    current, longest, lastActiveDate,         // working days in a row something was finished
    day, todayTasks, todaySteps,              // counts for the office date in `day`
    totalTasks, totalSteps                    // all-time, first completions only
  }
  planning         : {                        // planning prompts (src/types/planning.ts); absent = never asked
    morning?, evening?, weekly?, monthly? : {
      taskId,                                 // the slot it made, or the item the person linked
                                              // ("Use one you have", PUT /api/me/planning);
                                              // moved to each repeat's copy
      snoozedUntil,                           // 'YYYY-MM-DD', office time: "Not now" until then
      off                                     // "Don't ask again"; turned back on from the Calendar page
    }
  }
  historySweptOn   : 'YYYY-MM-DD'             // office date of the last move to history
  todayPicks       : {                        // the Planner's Today's 3 (2026-11-24); absent = never picked
    date,                                     // 'YYYY-MM-DD', the browser's day; any other day reads as none
    ids                                       // up to 3 of the person's own task ids, in order
  }                                           // written only by PUT /api/me/tasks/today, which reads each id first
  dailyPlan        : {                        // the Planner's planning pop-up (2026-11-24, src/types/dailyPlan.ts);
                                              // absent, or from another day = not answered today
    date,                                     // 'YYYY-MM-DD', office time
    status,                                   // 'open' | 'snoozed' | 'planned' | 'one' | 'off'
    snoozes,                                  // times put off today: 15 min, then 5, then none
    snoozedUntil,                             // epoch ms, set by the server from `snoozes`
    plannedAt, full,                          // when the plan was made; whole-day rather than quick
    closedAt, closeSkipped                    // the close-of-day pop-up answered, or waved away
  }                                           // written only by PATCH /api/me/planner/day, in a transaction
  periodPlans      : {                        // week and month plans (2026-12-01, src/types/periodPlan.ts);
                                              // absent = never planned. Private like the list; read with it
    week, month : [                           // up to 4 plans each, newest period first
      { kind,                                 // 'week' | 'month'
        start,                                // the Monday of the week / the first of the month
        priorities: [{ id, title, done }],    // up to 3
        success, wentWell, inTheWay,          // optional lines, 300 characters each
        plannedAt }                           // ISO time of the last save
    ]
  }                                           // written only by PUT/PATCH /api/me/planner/period, in a transaction
  updatedAt        : Timestamp

personalTasks/{uid}/items/{itemId}
  kind      : 'task' | 'event'     // an event is calendar-only
  eventType : 'call' | 'online' | 'meeting' | 'focus' | 'planning' | 'training' | 'break' | 'activity' | 'other'
              // 'appointment' was dropped 2026-10-08; a stored one reads as 'other'
                                   // a label; 'other' on every task
  title     : string               // up to 200 characters
  notes     : string               // up to 4,000
  location  : string               // where, or a meeting link; up to 500
  status    : 'todo' | 'ready' | 'doing' | 'waiting' | 'review' | 'done' | 'c_…'
                                   // 'c_…' is a column the person added;
                                   // always 'todo' on an event. Hiding or
                                   // deleting a column moves its tasks to the
                                   // nearest showing column on its left
                                   // (PUT /api/me/tasks/columns)
  repeat    : 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'monthlyNth'
                                   // a task: one copy at a time (below). An event:
                                   // one document for the whole series, from `date`
                                   // A task: finishing one makes the next copy, due on
                                   // the next date that is today or later
  repeatDay : number | null        // a monthly item's day of the month
  repeatWeekday : number | null    // monthlyNth: 0 (Sunday) – 6
  repeatNths : number[]            // monthlyNth: 1–4, 5 = last ("2nd and 4th" = [2, 4])
  repeatUntil : 'YYYY-MM-DD' | null  // the last day it repeats on; every repeat has one
                                   // (a month by default); null when it does not repeat
  skipDates : string[]             // a repeating event's dates taken out of the series
  detachedFrom : string | null     // on the separate event made from one of them, or on the new
                                   // series "this and following" split off: the old series' id
  patternSlot : { date, time, endTime } | null
                                   // a repeating TASK moved "just this one": where it stood on its
                                   // pattern before; the next copy steps from here (onPattern()).
                                   // Null on events and on a copy where its pattern put it
  workFor   : { taskId, stepId } | null
                                   // events only: a WORK BLOCK, time set aside for one
                                   // of the person's own tasks (stepId: one of its
                                   // steps, or null for the whole task). Checked on
                                   // save (resolveWorkLink()). Any number per task.
                                   // Deleted with the task; a removed step's blocks
                                   // fall back to the task; a reschedule or a repeat's
                                   // next copy takes the blocks still ahead. Found by
                                   // an equality on workFor.taskId (auto index).
                                   // Absent reads null; no backfill
  nextId    : string | null        // the copy finishing this one made; set once
  xpEarned  : number               // game mode: taken back if it is reopened
  everDone  : boolean              // game mode: has counted toward missions
  suggestionId : string | null     // added from src/types/brokerSuggestions.ts
  planning  : 'morning' | 'evening' | 'weekly' | 'monthly' | null
                                   // a planning slot made by the planning card, or a
                                   // task/event the person linked as one (never by
                                   // title); server-set, carried onto each repeat,
                                   // cleared when another item is linked in its place
  priority  : 'low' | 'normal' | 'high'
  difficulty: 'trivial' | 'easy' | 'medium' | 'hard' | 'veryHard' | 'epic'   // game mode's measure and the only thing that sets XP; absent reads 'medium'
  color     : 'yellow' | 'pink' | 'blue' | 'green' | 'purple' | 'orange'
            | 'h70' | 'h90' | 'h110' | 'h274' | 'h292' | 'h310'
                                   // the h-values are extra colours a person added
                                   // (EXTRA_COLORS, a hue each; never renumber)
  date      : 'YYYY-MM-DD' | null  // the day a task is PLANNED for (calendar,
                                   // reminders, repeats); the day of an event
  time      : 'HH:MM' | null       // office time (UTC−6), the planned time
  dueDate   : 'YYYY-MM-DD' | null  // a task's deadline, kept apart from `date`;
                                   // null on events. Absent/null: `date` counts
                                   // as the deadline (deadlineOf()) — overdue,
                                   // queue order, Up next, game penalties
  dueTime   : 'HH:MM' | null       // time on the deadline; null without dueDate
  endTime   : 'HH:MM' | null       // events, and planning slots (follows the start
                                   // when it moves, keeping the length); null on other tasks
  reminders : ('start' | '10m' | '1h' | '1d' | '1w' | '<N>m')[]
                                   // without a time, only start/1d/1w, at 8am;
                                   // '<N>m' = a custom N minutes before (1–10080),
                                   // timed items only, at most 8 leads. A stored
                                   // '15m' (the old preset) reads as one of these

  order     : number               // position on the board and the sticky notes
  steps     : [{ id, title, done, date, status, xp, everDone }]
                                   // a task's checklist, up to 50; ids 's_' + 4–16
                                   // chars. date is 'YYYY-MM-DD' | null, a label
                                   // only (no reminder, no XP, never makes the task
                                   // overdue), shifted with the task on a repeat.
                                   // status is a board column the step was dragged
                                   // to on its own, or null (absent on older steps)
                                   // to hang under its task; 'done' iff ticked
                                   // when set, reset to null on a repeat's copy.
                                   // xp/everDone are server-set like the task's
                                   // own; [] on an event
  rank      : number | null        // place in the queue, lower first; null = not
                                   // placed, queued after the placed ones by due date
                                   // (PUT /api/me/tasks/queue renumbers the whole queue)
  contacts  : [{ email, name }]    // colleagues from the directory it is with, up to 5;
                                   // email lower-cased, name a copy taken when added
                                   // (the contact card looks the person up live).
                                   // Tells and grants the colleague nothing.
                                   // Carried onto a repeating task's next copy
  orders    : [{ id, number }]     // loads it is about, up to 3, drawn as links to
                                   // the order. Resolved when added through
                                   // /api/orders/lookup (access-checked); grants
                                   // nothing — the order page checks again when
                                   // opened. NOT carried onto a repeat's next copy
  createdAt, updatedAt : Timestamp
  doneAt    : Timestamp | null     // set when it goes to Done, cleared when it leaves
  outcome   : 'done' | 'notdone' | 'rescheduled' | null
                                   // how a closed task ended; all three are status
                                   // 'done'. Absent on a closed task reads 'done'
  rescheduledTo : 'YYYY-MM-DD' | null   // on a 'rescheduled' one: where it went
  rescheduledFrom : string | null  // on the copy a reschedule made: the original's id
  xpLost    : number               // game mode: what Not done cost, given back if undone
  archived  : boolean              // taken off My tasks by "Clear done"; still on the calendar

personalTasks/{uid}/history/{itemId}
  …the same fields as an item, same id, plus movedToHistoryAt : Timestamp
                                   // finished or past more than 90 days ago, moved out
                                   // once a day by GET /api/me/tasks; read only by the
                                   // Calendar paging back (GET /api/me/tasks/history)
```

Items saved before `eventType`, `location`, `reminders`, `steps`, `rank`,
`contacts` and `orders` existed read as `'other'`, `''`, `[]`, `[]`, `null`,
`[]` and `[]`; no backfill is needed.
A step saved before step dates existed reads as `date: null`.

**Read and written only through `/api/me/tasks`, keyed on the caller's own
uid** — the same arrangement as `vocabulary`. There is no rule for this path
and there should not be one. Nobody can read anybody else's list through the
app, admins included; it is a notepad, not a record of work.

The same items feed four views: a Kanban board (by `status`), sticky notes and
a table at `/dashboard/tasks`, and a month or week calendar at
`/dashboard/calendar`. Board and sticky notes share one `order`, a fraction
between neighbours so a drag is one write; when the gap between two
neighbours closes up, `POST /api/me/tasks/reorder` renumbers the group.

Cost: one read per item every time somebody opens either page, capped at
**1,000 items per person** (`MAX_TASKS_PER_PERSON`), plus one read of a count
aggregation per new item. "Clear done" on the board deletes finished tasks and
keeps events. No composite index is needed.

### `taskReminders/{uid}__{itemId}__{lead}` — the reminder queue

```
taskReminders/{uid}__{itemId}__{lead}
  uid    : string
  itemId : string
  lead   : 'start' | '10m' | '1h' | '1d' | '1w' | '<N>m'
  sendAt : Timestamp
```

One entry per reminder still to be sent, written by `syncReminderQueue()` in
the same batch as every save that changes a task's kind, status, date, time
or reminders, and cleared when the task is finished, deleted or cleared. Only
future times are queued.

`GET /api/task-reminders/cron` runs every five minutes (`vercel.json`) and asks
`sendAt <= now` — a single-field range on a top-level collection, so no index
to deploy. Each entry is claimed by deleting it on the condition it has not
changed since it was read, so an overlapping run cannot send it twice. Before
sending, the run re-reads the item (and skips it if the reminder no longer
matches), checks the person is still on the allowlist and not suspended, and
drops anything more than three hours late. One message per person per run, by
email and/or a post in their own `notice_tasks_{uid}` room ("Your reminders"),
separate from the celebration and attendance rooms. A run with nothing due
costs one read; 288 runs a day.

Lines in a `notice_tasks_{uid}` room are kept two weeks
(`TASK_NOTICE_KEEP_DAYS`). The first run after 09:00 UTC (3am office time)
deletes older ones from every such room: one read per room, plus one per line
deleted. The room document and its last-message preview stay.

Closed to clients by default: no rule for the path.

### Event invitations (fields on `personalTasks/{uid}/items/{itemId}`)

```
// On the organiser's event
invite          : boolean            // "Invite them" — the people in `contacts`
invitees        : [{ email, uid, name, response: 'pending' | 'accepted' | 'declined' }]  // server-kept
// On each invitee's copy, id inv_{organiserUid}_{eventId}
invitedBy       : { uid, email, name, eventId }
inviteResponse  : 'pending' | 'accepted'   // a declined copy is deleted
```

Absent on everything saved before 2026-11-04, which invites nobody. Written
only by `src/lib/taskInvitesServer.ts` (the copies and `invitees`) and by the
invitee's own PATCH (their answer). No new index: copies are found by id.

## Collection: `dayPlans` (Team plans on the Calendar)

A **copy** of what somebody planned for one day, made by their own act, for
their manager to read. Their `personalTasks` list stays private; nobody but
its owner reads it. See `src/types/dayPlan.ts`.

```
dayPlans/{uid}__{YYYY-MM-DD}
  uid, email, name : string                // the owner, as on the allowlist
  date             : 'YYYY-MM-DD'          // the day planned
  via              : 'morning' | 'evening' | 'manual'
  sharedAt         : Timestamp             // the latest share
  items            : [{ id, title, kind, eventType, start, end, busy }]
  busyIds          : string[]              // items the owner shows as "Busy"
```

- **Written** when the owner ticks a planning slot Done — the morning review
  shares that day, end-of-day planning the next working day — in
  `PATCH /api/me/tasks/{id}` after the save, best-effort; by "Share
  again" (`POST /api/me/plan`); and by "Share my plan" on the Planner's
  planning pop-up, through the same `POST /api/me/plan`, stored as `manual`.
  Each share replaces the day's document.
- **What is copied:** for each task planned for that day and each event
  falling on it, its title (or "Busy"), kind, event type and start/end time.
  No notes, steps, contacts, orders, status or XP. A "Busy" item's title is
  replaced before writing, so the copy never holds it.
- **Not live.** Ticking things off does not change it, and nothing records
  whether the plan was followed.
- **Read** only through `GET /api/team-plans?from=&to=` (at most 7 days):
  `plans.viewAll` (admin) sees everybody, a Sales Manager their team via
  `managedUids` / `managedEmails`. The owner reads their own through
  `GET /api/me/plan`. `allow read, write: if false` in `firestore.rules`.
- **The month report** (Team plans → Month, 2026-12-02) reads the same
  documents through `GET /api/team-plans/month?month=YYYY-MM`, same gate,
  and counts for each person how many of their working days that month had a
  document. Working days are the planning pop-up's rule (schedule, else the
  company default, else the standard week; minus holidays and approved or
  pending time off; nothing before the start date). Nothing is stored. It
  counts days **shared**, not planned, and `DAY_PLAN_DISCLOSURE` tells people
  it exists. Code in `src/lib/planRateServer.ts`.
- **Indexes:** none — `date ==` and the `date` range are single-field.
  Building a copy uses two single-field queries on the owner's items (`date
  ==` and `repeat in`).

## Collections: `salesTargets`, `salesDays` (brokers' daily numbers)

```
salesTargets/{uid}
  targets   : { calls, emails, leads, quotes, referrals }   // whole numbers, 0–500
  setByUid, setByName : string                               // the admin or Sales Manager
  updatedAt : Timestamp

salesDays/{uid}__{YYYY-MM-DD}                               // office date
  uid, date : string
  tallies   : { calls, emails, referrals }                   // the broker's taps, 0–2000
  targets?  : { calls, emails, leads, quotes, referrals }   // present only when the broker
                                                            // changed this one day's targets
  updatedAt : Timestamp
```

- No `salesTargets` document means the defaults in `src/types/salesDay.ts`.
- **Quotes made and new clients added are not stored**: they are counted on
  read from `orders` and `parties` created that office day (single-field
  `createdAt` ranges, no index needed).
- **Read** through `GET /api/me/sales-day` (the caller's own) and
  `GET /api/sales/daily?date=` (a Sales Manager's team, or everybody with
  `sales.viewAll`). **Written** by `POST /api/me/sales-day` (taps, one day's
  targets) and `PUT /api/sales/daily` (standing targets, `incentives.manage`
  plus admin or the person's Sales Manager). No Firestore rule matches either
  collection, so the browser can neither read nor write them.
- Keyed by uid, so a change of email address has nothing here to move.

## Collection: `clientSales` (leads and call history on a client)

```
clientSales/{partyId}                                       // the client's party id
  partyId, partyName : string                               // name as last written, for the board
  isLead     : boolean                                      // on somebody's My leads board
  stage      : 'found' | 'contacted' | 'quoted'             // never 'first load' — worked out
  brokerUid  : string | null                                // who works it; the board's query
  brokerName : string
  nextStep   : string                                       // ≤ 200 characters
  nextDue    : 'YYYY-MM-DD' | null                          // office date
  lost       : boolean
  lostReason : string
  wonAt      : string | null                                // ISO; first time TTMS saw a booked load
  lastContactAt, createdAt, updatedAt : string              // ISO

clientSales/{partyId}/activity/{id}                         // append-only
  kind   : 'call' | 'email' | 'note' | 'lead' | 'stage' | 'next' | 'lost' | 'reopened'
  text   : string                                           // ≤ 2000 characters
  stage  : 'found' | 'contacted' | 'quoted' | null          // for 'stage'
  at     : string                                           // ISO
  byUid, byName : string
```

- **A lead is a client record.** Nothing about the party changes; this sits
  beside it. Types and rules in `src/types/clientSales.ts`, server in
  `src/lib/clientSalesServer.ts`.
- **First load and Quoted are worked out**, never typed: any load for the
  client means Quoted, a booked one (past the quote, not cancelled) means
  First load. `wonAt` is stamped the first time TTMS reads a booked load, so
  the board can keep a won lead for 30 days without reading its loads again.
- **Who reads it:** the broker working the client (its owners, plus
  `brokerUid`), their Sales Manager (`managedUids`) and `sales.viewAll` —
  narrower than the party. Through `GET/POST /api/parties/{id}/sales` and
  `GET /api/sales/leads`. No Firestore rule matches it, so the browser can
  neither read nor write it.
- **Logging a call or an email** also adds one to the caller's own
  `salesDays` tally, in the same request.
- **Indexes:** none. The board is `brokerUid ==`; the history is `at` desc on
  a subcollection; the load check is `orders.clientId ==`. All single-field.
- Keyed by party id; people by uid. A change of email address has nothing
  here to move.

### Incentive goals counted by TTMS

Since 2026-11-25 a goal in `incentivePrograms/{YYYY-MM}.goals[]` may carry
`counter` (one of `GOAL_COUNTERS` in `src/types/incentive.ts`); absent or
null means typed by hand, as before. The count is never stored — it is
worked out when the month is read (`src/lib/incentiveCounts.ts`, two
single-field `createdAt` ranges over the month's orders and parties). A mark
on a counted goal may carry `corrected: true` with `value` and a required
`reason`, which replaces the count on the card and is logged in `events`
like any mark; `corrected: false` goes back to the count.

## Collection: `plannerNudgeRuns` (the Planner's 10:00 nudge)

```
plannerNudgeRuns/{YYYY-MM-DD}
  startedAt : Timestamp
```

The once-a-day lock for `GET /api/planner/cron/nudge` (`0 16 * * 1-5`, 10:00
in Guatemala), claimed with `create()` so a cron delivered twice nudges once —
the same trick as `celebrationRuns`. The nudge itself is a line in the
person's `notice_tasks_{uid}` room. No rule matches the collection, so the
browser can neither read nor write it. See `src/lib/plannerNudge.ts`.

## Collections: `itTickets`, `itTickets/*/messages`, `itTicketCounters` (IT support)

Issues anybody reports to IT, worked by the IT role account
(`it@totaltransportlogistics.us`) at `/dashboard/it-support`. Types in
`src/types/itTicket.ts`, server in `src/lib/itTicketsServer.ts`.

```
itTickets/{autoId}
  number            : number                 // shown as IT-0001, from itTicketCounters/counter
  title             : string                 // ≤ 140
  category          : 'problem' | 'access' | 'request' | 'equipment' | 'accounts' | 'other'
  priority          : 'low' | 'normal' | 'high' | 'urgent'
  status            : 'new' | 'in_progress' | 'waiting' | 'resolved' | 'closed'
  reporterUid, reporterEmail, reporterName : string
  page              : string                 // the TTMS page they came from, editable on the form
  device            : string                 // user agent + screen and window size
  needsIt           : boolean                // the last word is the reporter's; drives IT's badge
  reporterUnreadUid : string | null          // the reporter's uid while IT has said something unread
  messageCount, attachmentCount : number
  lastMessageText   : string                 // preview, ≤ 160; internal notes never land here
  lastMessageFromIt : boolean
  createdAt, updatedAt : Timestamp
  resolvedAt        : Timestamp | null       // set on resolved or closed, cleared on reopen

itTickets/{id}/messages/{autoId}
  kind        : 'message' | 'event'          // event = a status or priority change
  text        : string                       // ≤ 8000
  authorUid, authorName : string
  fromIt      : boolean
  internal    : boolean                      // IT-only note; never sent to the reporter
  attachments : [{ id, name, contentType, size, uploaderUid }]
  createdAt   : Timestamp

itTicketCounters/counter
  next        : number                       // the next ticket number
```

- **Closed to the browser.** No rule in `firestore.rules` matches any of the
  three, so every client read and write is refused (default deny). Everything
  goes through `/api/it-tickets`.
- **Who sees what** is decided from the verified email, never a parameter:
  `isItDesk()` (the IT account, by address — not a permission, so it cannot
  be granted) gets every ticket and the internal notes; anybody else only
  tickets where `reporterUid` is theirs, internal notes removed on the server.
  Somebody else's ticket answers 404, the same as a missing one.
- **Attachments** are uploaded from the browser to
  `it-tickets/{uploaderUid}/{fileId}` (storage.rules: create only, own uid
  only, ≤ 25 MB, no read) and recorded on the message once the server has
  found them at the caller's own path. Read only through the two-hour signed
  links `GET /api/it-tickets/{id}` hands back. An upload that is never sent
  stays in the bucket, readable by nobody.
- **Who changes what:** the reporter can reply (reopens a `waiting` or
  `resolved` ticket) and close their own; a `closed` ticket takes no more
  replies from them. Status, priority and category are the IT account's.
- **Telling people:** a new ticket or a reporter's reply emails the IT
  account (Resend, best-effort). IT's replies and status changes post into the
  reporter's own locked `notice_it_{uid}` chat room, "IT support".
- **Indexes:** none. The desk list is `orderBy('updatedAt')` (single field),
  a reporter's list is `reporterUid ==` sorted in memory, and the two nav
  badges are count aggregations on `needsIt ==` and `reporterUnreadUid ==`.
