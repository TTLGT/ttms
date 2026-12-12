# CLAUDE.md

Guidance for Claude Code when working in this repository.

## What this is

**TTMS** — an internal freight-brokerage transport management system for Total
Transport Logistics. Brokers create freight orders, assign carriers, send
agreements for e-signature, collect BOL/invoice, and close loads out.

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Tailwind 3 ·
Firebase (Firestore, Storage, Auth) · Resend for email · `@react-pdf/renderer`
for documents. Firebase project `ttms-59aa5`.

Human-facing docs: [`docs/admin-handbook.md`](docs/admin-handbook.md) (setup and
operations, written for non-technical staff too) and
[`docs/schema-guide.md`](docs/schema-guide.md) (data model).

## ⚠️ Read this before running anything

**There is no development environment.** `.env.local` points at the **live
production Firebase project**. `npm run dev` on this machine reads and writes
the real company's orders, carriers and clients. There is no staging copy.

What is in that project as of 2026-09-10 is a **small sample, not a full book**:
122 orders, 16 parties, 12 carriers, kept back when the BATS import was cleared
out. Two of those orders were entered by hand through the app and are the only
records carrying a carrier, a shipper and a consignee — the import linked none
of them — so they are the only ones that exercise the whole model. **Treat all
of it as production data anyway.** It is small and it is re-importable from
BATS, but it is still the live project the deployed site serves, and the
allowlist and settings alongside it are not re-creatable.

Consequences for you:

- **Never run a script in `scripts/` without `--dry-run` first.** Every writer supports it. Show the user the dry-run output and let them decide before applying.
- **Never write a throwaway script that mutates Firestore** to test something.
- Treat any operation touching `allowedUsers`, `users`, or Auth accounts as destructive — it can lock real people out of the system they work in.
- If asked to "add test data" or "reset the database", stop and confirm — that would hit production.

Standing up a dev Firebase project (or the Emulator Suite) is a known
outstanding task; see the Deployment section of the Admin Handbook.

## Commands

```bash
npm run dev      # dev server, port 3000
npm run build    # production build — THE gate before any push
npm run lint     # BROKEN: calls `next lint` (removed in Next 16); no eslint.config.js exists
npm start        # serve the production build
```

**There is no test suite, and `npm run lint` does not run.** `npm run build` is
the only automated check that exists. Run it before declaring any code change done, and report the real
result. Do not claim a change is verified on the strength of reading the diff.

`scripts/start-ttms.bat` is a double-click launcher for non-technical staff.
If you change startup requirements (new env var, new install step), update that
file's checks and its plain-language error messages too.

## Accounts

GitHub (org `TTLGT`), the Firebase Console (`ttms-59aa5`) and Vercel are all
reached by **signing in with Google as `it@totaltransportlogistics.us`** — a
role account, not a person. When giving setup or console instructions, say so
rather than implying separate per-service credentials.

**Vercel is set up and building.** Team `TTL IT's projects`, on the Pro plan,
with a project `ttms` connected to `TTLGT/ttms` that deploys on every push to
`main`. Do not create a second project. The site is live at
`https://ttms.totaltransportlogistics.us` — see the gotcha near the end of this
file.

**Firebase is on the Blaze pay-as-you-go plan** (moved 2026-09-10). It was on
Spark until then, and the swap is worth understanding rather than just noting,
because it changes what a read costs from "a step toward an outage" to "a
fraction of a cent".

Blaze keeps the same no-cost daily allowance — **50,000 document reads, 20,000
writes, 20,000 deletes** and 1 GiB stored — and bills only above it, at roughly
**$0.06 per 100,000 reads** (about half that if the database is single-region).
The difference is what happens at the cap: on Spark, requests started failing
with `resource-exhausted` until midnight Pacific, and nothing in this codebase
degrades gracefully when that happens — `/api/auth/session` needs a read to
check the allowlist, so the whole app locks everyone out rather than slowing
down. On Blaze it just carries on and costs pennies.

That is a real failure this project had, not a hypothetical: on 2026-09-09 five
views of the dashboard spent the day's 50,000 reads by mid-evening and nobody
could sign in. One card was reading the entire open-order book — about ten
thousand documents a mount — because roughly nine thousand imported BATS loads
were parked in `carrier_assigned` and still counted as open.

**Both halves of that are fixed.** The imported records were cleared down to a
small test sample on 2026-09-10 (`scripts/purge-records.js`, 28,739 documents
removed, leaving 122 orders / 16 parties / 12 carriers), and the dashboard card
went back to loading on its own because it now reads ~122 documents instead of
~10,000.

What to do about cost now:

- **Do not engineer around the read limit in code without asking.** It is a
  budget line, not a wall, and the app is nowhere near it — a working day of
  development runs in the low thousands of reads.
- **Do say plainly if the Usage tab shows reads climbing**, and name the query
  responsible. Reads scale with people-hours here, not page views: chat's
  `onSnapshot` listeners and `AuthContext`'s per-user listener are live for
  everyone signed in.
- **The thing actually worth watching is the number of open orders.** Several
  screens count or list them, and what made the dashboard safe again was the
  data shrinking, not the code changing. If open orders climb back into the
  thousands, those screens become expensive again.
- **The Firestore client cache is on disk** (2026-09-10). `src/lib/firebase.ts`
  calls `initializeFirestore` with `persistentLocalCache` and the *multi-tab*
  manager, not plain `getFirestore(app)`. The default was memory-only, so every
  full page reload re-read every watched document from the server — and
  `ChatProvider` sits in the dashboard layout, so its listeners start on every
  page, not just the chat one. Keep the multi-tab manager: with the single-tab
  default, persistence works in whichever tab claimed it first and fails in the
  rest, and people here keep chat open in one tab and work in another. It falls
  back to the memory cache when the browser refuses IndexedDB (a private
  window, site data blocked) and on the server, where client components are
  also rendered.
- **What that fixed, and what it did not.** It only helps documents the browser
  watches — the chat listeners and `AuthContext`'s own profile. It does nothing
  for the dashboard cards: those go through `/api/orders/summary` and the Admin
  SDK, server-side, where a browser cache cannot reach. The most expensive
  thing left on a dashboard load is the busiest-clients card, which reads one
  document per *open* order because "how many distinct clients" is not an
  aggregation Firestore offers — see `lib/orderSummary.ts`. That is another
  reason to watch the open-order count rather than the code.

**There is still no development environment** — see the warning at the top of
this file. The Emulator Suite is the outstanding task, and it matters more than
any of the above: essentially all usage of this project today is one person
building it, against live production data.

## Environment

Windows. The shell is PowerShell 5.1 by default — no `&&`, no ternary, no
`2>&1` on native executables. A Bash tool is also available and takes POSIX
syntax. Pick one per command and match its syntax.

All secrets live in `.env.local` (gitignored). Never print its values, never
write them into a file that is tracked, never include them in a commit,
artifact, or PR body. A service-account JSON also sits in the project root and
is gitignored — same rules.

## Architecture

```
src/app/          App Router. (auth)/login, dashboard/* (the app), sign/[token] (PUBLIC), api/*
src/components/   Reusable UI, grouped by feature
src/context/      AuthContext — session establishment
src/lib/          All business logic and data access
src/types/        One file per domain object, domain helpers alongside
```

`@/` aliases `src/`.

**Nothing is gated in a middleware layer.** The auth gate is client-side in
`src/app/dashboard/layout.tsx`. Server-side enforcement lives in the API route
guards and in Firestore/Storage rules. Don't assume a request has been checked
before it reaches a route.

There is no `middleware.ts` and no `proxy.ts` (Next 16's name for the same
file). There was one: it matched every request and returned `NextResponse.next()`
in every branch, so it enforced nothing while adding a hop to every page and API
request. It was deleted rather than fixed — the guards it would have duplicated
already live in the routes.

**If you add one back, it is a second gate, not the first.** The API guards and
the Firestore/Storage rules stay authoritative; a proxy cannot see the allowlist
without a Firestore read it is not able to make.

### Access control — the core invariant

Authenticating with Google grants **nothing**. An `allowedUsers/{email}`
document is the only thing that authorizes an account.

`AuthContext` → `POST /api/auth/session` → verify token → require
`allowedUsers` entry → provision `users/{uid}` → mirror roles into custom
claims. Any failure signs the user straight back out. Preserve that property:
**there must never be a signed-in state without a verified allowlist entry.**

- `allowedUsers/{email}` — the allowlist, keyed by lowercased email, source of truth for roles. `uid: null` = pending invite.
- `users/{uid}` — live profile, provisioned server-side.
- Neither is client-writable. All mutations go through the Admin SDK so nobody can self-promote.
- **A sign-in does not last for ever** (2026-11-20). Firebase alone keeps a
  browser signed in until Sign out is pressed, so `appSettings/general.sessionPolicy`
  (Settings → Security, `settings.manage`) sets an idle
  limit (default 3 hours, any TTMS tab — or, while clocked in, the whole
  computer through the attendance Idle Detection; one-minute warning) and a maximum age
  (default 7 days). The idle limit lives only in the browser (`SessionGuard`,
  shared through localStorage by `src/lib/sessionActivity.ts`); the maximum age
  is also refused by `/api/auth/session` from the token's `auth_time`, which
  the browser cannot move. Rules in `src/types/sessionPolicy.ts`. It guards
  against an unattended computer, not a removed person — the allowlist check
  and token revocation already cover that. A sign-out never clocks anyone out.
- **The address can change** (admins, Settings → People → a person's page): `src/lib/emailChange.ts` moves the entry and everything else keyed by email — attendance, pending assignments, team leads, requests. **Anything new keyed by email must be added to its list**, or it is left behind on the old address.

### Ability is a permission, not a role

`src/types/permission.ts` is the catalog. A **role** is a bundle that expands
to a set of permissions; individually **granted** permissions
(`allowedUsers/{email}.grantedPermissions`) are added on top; the union is
computed by `effectivePermissions()` and mirrored onto
`users/{uid}.permissions`.

**That mirrored array is what `firestore.rules` reads.** The rules do no role
maths any more — they test one array — which is why the duplication table below
got shorter rather than longer. Everything else asks `can(profile, 'orders.bol')`:
the API guard (`requirePermission(req, 'orders.bol')`), the nav, the screens.

- Permissions are **additive**. There is no deny. A permission a role grants
  cannot be unticked; remove the role instead.
- **Renaming a key is a migration**, not a rename — the old string is in live
  `grantedPermissions` arrays and matched by the rules.
- Adding a key to `ROLE_PERMISSIONS` widens an existing role at everyone's next
  sign-in. Say so out loud.
- The list is rewritten on every sign-in and on every change to an entry.
  `POST /api/admin/users/sync` rebuilds it for everybody at once — needed only
  after editing documents by hand in the Console.

Roles: `isAdmin`, `isDispatcher`, `isFinance`, `isHr`, `isSalesManager`,
`isIntern`. **Broker is derived, never stored** — `isBroker()` returns true when
none of them is set. Do not add an `isBroker` field; the file explains why (a
stored flag would permit an account that is neither a broker nor anything else,
a state the rules don't enforce).

**Intern is the one role that is *less* than a broker** — the directory, chat
and `/dashboard/intern` (guide, onboarding survey, task list, all placeholders
for now). It has to be a stored role for exactly that reason: "no roles set"
already means broker, and a broker holds the whole baseline. It is also the one
role `storage.rules` knows about, via an `intern` custom claim, because
driver's licences are otherwise readable by every staff account.

**Sales Manager is the only role a team's setup affects.** They are a broker
plus admin-level power over the people on the team they lead in Settings →
Teams: their records, their details, and the permissions they hold. For anybody
else, leading a team still grants nothing.

That scope is a query — "everyone whose `teamId` is a team I lead" — and rules
cannot query, so `src/lib/teamScope.ts` computes it and mirrors it onto the
manager's own profile as `managedUids` / `managedEmails`, the same way
`groupIds` works for work groups. **Anything that can move a person between
teams, change a team's lead, or grant the role must call `syncManagedScopes()`**
— the invite, the details patch, the role toggle, the CSV import, all three team
routes and first sign-in do. It recomputes every manager rather than working out
which one changed; both collections are tiny and a missed trigger leaves a
manager quietly seeing a former report's loads.

Deliberate limits on a Sales Manager, enforced in `/api/admin/users`: they
cannot add or remove people, cannot change a role, cannot grant a permission
they do not hold themselves, and can never delegate `people.manage` or
`settings.manage`. They also cannot read `allowedUsers` from the client — a rule
cannot narrow a collection read to one team, so they go through
`GET /api/admin/users`, which returns their team and nobody else.

`isHr` is the people directory and nothing else. It grants
no `.viewAll` of anything and deliberately has **no custom claim**. The payroll fields it exists to expose (`legalName`, `dateOfBirth`,
`personalEmail`, `startDate`) must never be mirrored onto `users/{uid}`, which
every signed-in user can read — check `MIRRORED_FIELDS` in `src/lib/userImport.ts`
and the `patch`/`privatePatch` split in `/api/admin/users` before adding a field.

The one thing HR can write is `profile.decideUpdates`: approving a change
somebody asked for on **their own** record. That is why the role is no longer
strictly read-only, and the boundary that keeps it safe is the catalog, not the
role — `PROFILE_FIELDS` in `src/types/profileUpdateRequest.ts` is the whole of
what can be requested, `src/lib/profileFields.ts` is the only thing that applies
one, and neither can reach a role, a granted permission, a suspension or the
email address. **Do not add any of those to that catalog.**

**Everybody can see their own record** at `/dashboard/profile`, payroll fields
included, served by `GET /api/me` — a rule cannot narrow a collection read to
one document, so the narrowing is the verified email off the ID token and there
is no parameter for whose record it is. Everything on that page is a *request*;
nothing there writes `allowedUsers`. Approving does, through the Admin SDK.
See `profileUpdateRequests` in the Schema Guide.

`sites` are reference data that grant nothing. `teams` grant nothing **except**
to a Sales Manager, for whom the team they lead is their scope — see above.
Nothing in the rules reads `teamId` itself; the membership is resolved
server-side into the `managedUids` mirror and the rules read that. Don't gate
anything on `teamId` directly. `workGroups` remains the general access
boundary, and is the right tool for sharing a book of business between people
who are not one manager's reports.

### Duplicated logic that must stay in sync

These exist in two places by necessity — security rules cannot import TypeScript.
Changing one without the other creates a silent security hole:

| `src/lib/accessControl.ts` | `firestore.rules` |
|---|---|
| `BOOTSTRAP_ADMIN_EMAILS` | `isBootstrapAdmin()` |
| `can()` | `can()` — both read `users/{uid}.permissions` |
| `viewablePartyRoles()` / `canOpenParty()` | `viewableKinds()` / `canOpenParty()` |
| `viewAllPartyRoles()` | `wholesaleKinds()` / `canSeeAllPartiesOfKind()` |
| `canSeeDirectory()` | `canSeeDirectory()` + the `allowedUsers` read rule |
| `canSeeParty()` | `partyVisible()` |
| `canSeeOrder()` | `orderVisible()` |
| `managesRecord()` | `managesRecord()` |
| `ROLE_PERMISSIONS` (pre-permission access) | `legacyList()` — transitional, see below |
| `NON_DELEGABLE` in `/api/admin/users` | the same array in `settings/people/page.tsx` |
| `isConversationMember()` in `src/types/conversation.ts` | `inConversation()` |
| `MAX_PINNED` in `src/types/conversation.ts` | the count in the `pinned` branch of the conversation update rule |
| `roomAdminUids()` in `src/types/conversation.ts` | `roomAdmins()` — the `createdBy` fallback, written out |
| `isRoomAdmin()` in `src/types/conversation.ts` | `isRoomBoss()` — including the `kind == 'group'` test |
| `roomAllows()` + the `RoomPolicy` keys | `roomAllows()` — the keys and the `everyone` default, written out |
| `isMuted()` / `mutedUntil` | `notMuted()` |
| `containsLink()` in `src/types/conversation.ts` | the link pattern in `maySay()`, in RE2 |
| `StickerRef` in `src/types/sticker.ts` | `stickerOk()` — the keys, the path pattern, the 40-char name |
| `MAX_STICKER_BYTES` + the accepted types in `src/types/sticker.ts` | the `stickers/` block in `storage.rules` |
| `MAX_LIBRARY_ITEMS` / `MAX_FOLDERS` / `MAX_LIBRARY_GIFS` in `src/types/sticker.ts` | the `chatLibraries` rule |
| `GifRef` + `isKlipyUrl()` in `src/types/gif.ts` | `gifOk()` — the keys, the Klipy-host pattern, the lengths |

The owner matcher is duplicated three ways for the same reason — plain node
scripts cannot import TypeScript either:

| `src/lib/ownerResolution.ts` | mirrored in |
|---|---|
| `resolveOwner()` + `loadOwnerDirectory()` | `scripts/import-bats.js`, `scripts/resolve-party-owners.js` |

| `src/types/leadSource.ts` | mirrored in |
|---|---|
| `toSourceKey()` + `leadSourceDocId()` | `scripts/import-bats.js` |

| `src/types/carrier.ts` | mirrored in |
|---|---|
| `carrierNameKey()` | `scripts/import-bats.js`, `scripts/backfill-carrier-name-keys.js` |
| `carrierNumber()` | `scripts/import-bats.js`, `scripts/backfill-carrier-numbers.js` |

| `src/types/driver.ts` | mirrored in |
|---|---|
| `driverNameKey()` | `scripts/backfill-drivers.js` |

| `src/types/party.ts` | mirrored in |
|---|---|
| `phoneKeysFor()` + `partyPhoneKeys()` | `scripts/import-bats.js`, `scripts/backfill-party-phone-keys.js` |

| `src/types/partyAddress.ts` | mirrored in |
|---|---|
| `streetKey()`, `sameAddress()`, `cleanAddress()`, `savedLocations()`, `importedLocationId()`, `mergeImportedLocations()` | `scripts/import-bats.js` — the ids must come out identical, or the two importers add one address twice |
| `countryCode()` / `regionIsCode()` in `src/types/addressCountry.ts` | `countryCode()` and the state rule in `cleanAddress()` in `scripts/import-bats.js` |

| `src/types/conversation.ts` | mirrored in |
|---|---|
| `chatSearchTerms()` | `scripts/backfill-chat-search-terms.js` |
| `contentKindsFor()` + `linksIn()` | `scripts/backfill-chat-content-kinds.js` |

| `src/lib/celebrations.ts` | mirrored in |
|---|---|
| `CelebrationRun` / `CelebrationOutcome` | `CelebrationRun` in `src/lib/appSettings.ts` — the browser needs the shape and must not pull in the Admin SDK |

| `src/lib/orderViews.ts` | mirrored in |
|---|---|
| the `unsigned` and `documents_missing` queries | `unsignedStat()` / `missingDocumentsStat()` in `src/lib/orderSummary.ts` |

| `nextMove()` in `src/types/loadsToMove.ts` | mirrored in |
|---|---|
| the late-date rule and the review steps | `orderNextSteps()` in `src/components/orders/orderNextSteps.ts` — the dashboard row and the order page's Next step card must not disagree about a load |
| every order field it reads | `MOVE_FIELDS` in `src/lib/loadsToMoveServer.ts` — the office's query selects only those, so a field missing there reads as absent |

| `createOrderAsCaller()` in `src/lib/orderWrites.ts` | mirrored in |
|---|---|
| `clientSignatureRecorded` / `carrierSignatureRecorded` written `false` on create | the new-order records in `src/lib/batsImport.ts` and `scripts/import-bats.js` |

| `src/types/order.ts` | mirrored in |
|---|---|
| `orderSearchTerms()` + `searchWords()` | `scripts/backfill-order-search-terms.js`, `scripts/import-bats.js` |
| `searchableValues()` | `SEARCHABLE_FIELDS` in `src/lib/orderWrites.ts` |

`orderSearchTerms` is what the Orders search box looks up. **Anything that
writes an order must refresh it** — `createOrderAsCaller()` and
`updateOrderAsCaller()` in `src/lib/orderWrites.ts` compute it in the same
write. An order saved without
it exists but cannot be found by searching, and nothing fails loudly.

**A dashboard card and the list it opens are one definition.** Each card links
to `/dashboard/orders?view=<id>`, and `src/lib/orderViews.ts` holds the filter
behind that id: the summary counts through `viewQuery()` and the Orders screen
lists through the same catalog, so a number cannot disagree with the loads it
opens. The ids, labels and sort table live in `src/types/orderView.ts` because
the browser needs them and that module must not pull in the Admin SDK.

Two views are the exception in the table above. "Missing either signature" and
"missing either document" are ORs, which Firestore will not serve from one
index — the list runs two queries and merges them, while the card counts by
inclusion–exclusion. **Change one and change the other**, or the card's number
stops matching its own list.

**Loads to move — the dashboard's follow-through card** (2026-12-03). Every
open load the reader can see, with its one next step and whose turn it is
(the broker, dispatch, finance, the client, the carrier or the driver), split
into Needs me / Waiting on others. It replaced the Needs Attention alerts
(`lib/alerts.ts`, deleted), which woke up only in the 48 hours before a pickup.
Rules in `src/types/loadsToMove.ts` (`nextMove()`, pure), rows built by
`buildLoadsToMove()` in `src/lib/loadsToMoveServer.ts` **inside the dashboard
summary**, card in `src/components/dashboard/LoadsToMoveCard.tsx`.

- **Cost is the reason it rides on the summary.** A broker's summary already
  holds every order they can see, so their rows cost no order reads. The office
  (`orders.viewAll`) gets counts instead, so for them it reads the open loads —
  one document each, capped at `MAX_LOADS_TO_MOVE` (200) — plus owner names.
  Both pay for the SA/Dispatch Sheet reviews (`getAll`, only for loads at that
  step) and the driver links of Carrier Signed loads. This is the read that
  grows with the open book; watch the open-order count, as above.
- **Narrower than the order page's card on purpose**: no client, carrier,
  FMCSA or readiness reads, which would be several per row per visit. Blank
  paperwork fields stay on the load, which a row opens.
- **"Needs me" is the job, not the visibility.** An owner step is the caller's
  when they own the load or its client (uid, group or pending email); a
  dispatch or finance step when they hold the permission that step's screen
  checks (`perm` on the step). **A load with no owner at all** gets "Give this
  load an owner" for `ownership.change` instead of its broker step, which
  would otherwise wait on nobody.
- **Buttons open the load where the work is done** (`moveHref()`: the review
  panels, `#carrier`, `#payments`, the Documents tab). Only a plain status move
  with no paperwork behind it (In Transit, Delivered, Completed) is pressed in
  the card, through the same `updateOrderStatus()` as the order page. **Do not
  copy a send or a request into the card** — those have dialogs and guards of
  their own.
- Snooze is per browser and per step (`ttms.loadsToMove.snoozed`, until the
  next office day); it records nothing.

A view is **bounded, not paged** — 200 rows. Sorting most of them in Firestore
would want a composite index per view, so `ORDER_VIEW_SORT_FIELDS` names only
the fields already carried by an index the counts use, and is `null` for the
four that could not have one for free. Those four come back in document order,
and the Orders screen says "200 of them" rather than "the most recent 200".
Adding a view means checking whether its query needs an index it does not have:
a missing one fails outright.

`carrierNameKey` is what the carriers list searches on. **Anything that writes a
carrier must write `nameKey` alongside `companyName`** — `src/lib/carrierWrites.ts`
and both BATS importers do. A carrier saved without one exists
but cannot be found by name, and one whose name changes without its key being
rewritten stays findable only under the name it used to have.

`phoneKeys` is what the party phone lookup searches on — the BATS habit of
typing the number that rang in. **Anything that writes a party's `phone` or
`phone2` must rewrite it** — `POST /api/parties` computes it,
`updatePartyAsCaller()` in `src/lib/partyWrites.ts` rebuilds it from the pair. Same failure mode as the two above: findable only
under the number it used to have, with nothing failing loudly.
`scripts/backfill-party-phone-keys.js` fills in the imported records.

Both carry "keep in sync" comments. **After editing either, deploy the rules
(below) — otherwise only half the change is live.**

`BOOTSTRAP_ADMIN_EMAILS` is the lockout escape hatch: those accounts are always
allowed and always admin even against an empty allowlist. Never remove that
mechanism or make those accounts demotable.

### API routes

Every route in `src/app/api/` guards itself as its first act, using a helper
from `src/lib/firebase-admin.ts`: `requireCompanyUser`, `requireAdmin`, or
`requirePermission(req, ['dispatcher'])`. **Any new route must do the same.** A
route without a guard is a data leak — there is no middleware backstop.

The sole exception is `POST /api/sign/[token]`, which is deliberately public.
It validates a one-time `signing_tokens/{token}` document (rejecting missing,
already-used, or expired) and records the signer's name, IP, user agent and
timestamp. **That is a legal audit trail — do not weaken those checks or drop
those fields.**

**The token is not the whole credential any more** (2026-10-13). Before the
agreement shows, the signer types an email or phone we hold for them, the way
BATS asked. `POST /api/sign/[token]/verify` checks it against
`src/lib/signAccess.ts` and sets a cookie scoped to that one link. The page,
the signing route and the PDF route below all require that cookie. Ten wrong
answers lock the link until the agreement is sent again. It is a speed bump
against a forwarded or leaked link, not a password, and it must never hint at
what is on file.

**The driver's link is the other public surface** (2026-10-29):
`/driver/[token]`, `POST /api/driver/[token]/verify` and `POST
/api/driver/[token]`. Same shape — a random token plus a cookie set by a
phone-number check, ten wrong answers lock it — see "The driver's link and
payments" below. It may only add facts about the trip (steps, pictures,
location, payment with proof); never let it edit an order field.

The second, beside it, is `GET /api/sign/[token]/pdf` — the signer's own copy
of what they signed (client or carrier), offered on the completion screen and
on every later visit to the link. Same credential (the token plus the access cookie), and narrower: it
answers only for a **signed, uncancelled** link, and only with the copy stored
on the link.
Do not let it answer for an unsigned or revoked link, and do not let it read
the order.

### Security rules do not deploy themselves

Editing `firestore.rules` / `storage.rules` and committing changes **nothing**.
Rules only take effect once uploaded as a ruleset with a release pointed at it.
This repo's rules once sat undeployed for five weeks while users saw "Missing or
insufficient permissions".

```bash
node scripts/check-rules.js               # COMPILE them — see below
node scripts/deploy-rules.js --dry-run
node scripts/deploy-rules.js
node scripts/rollback-rules.js --list
node scripts/rollback-rules.js --to <rulesetId>
```

`--dry-run` reports what it *would* upload and does **not** compile, so a syntax
error passes it cleanly and only surfaces on a real deploy — with the broken
rules already live. `scripts/check-rules.js` compiles both files by creating a
ruleset nothing points at and deleting it again; it never touches a release.
Run it before every deploy.

`firestore.rules` reads `users/{uid}.permissions`, and a profile written before
permissions existed has no such field. `legacyList()` in the rules gives those
profiles exactly the access their role flags used to imply, so the deploy order
does not matter and nobody is locked out waiting to sign in again. Once
everyone has signed in once (or `POST /api/admin/users/sync` has run), that
function and the `legacyProfile()` branch can be deleted.

If you edit a rules file, say plainly in your summary that it is not live until
that script is run.

**Composite indexes work the same way.** They live in `firestore.indexes.json`
and are created by `scripts/deploy-indexes.js`. A missing index is worse than a
missing rule: the query does not run slowly, it fails outright, so a page that
needs one is broken until the index reports `READY`.

```bash
node scripts/deploy-indexes.js --dry-run   # what is missing
node scripts/deploy-indexes.js             # create them
node scripts/deploy-indexes.js --list      # what exists, and its build state
```

**The service account cannot create indexes.** It can read them, and it can
deploy rules, but `roles/firebase.sdkAdminServiceAgent` does not carry
`datastore.indexes.create`, so the script above fails with "The caller does not
have permission" until somebody grants it Cloud Datastore Index Admin. Until
then, deploy them as a human instead — same file, no IAM change:

```bash
npx -y firebase-tools login
npx -y firebase-tools deploy --only firestore:indexes --project ttms-59aa5
```

`firestore.indexes.json` must list **every** index the project has, including
ones this app does not query — the CLI offers to delete anything present in
Firestore but absent from the file. The chat `replies` index is in there for
exactly that reason; do not tidy it out.

Adding a filter or a sort to a list screen usually needs a new index. Add it to
`firestore.indexes.json` and to the table in the Schema Guide, and say in your
summary that it is not live until the script is run.

Storage rules cannot read Firestore, so they gate on the `ttlAccess` custom
claim set at sign-in — which is why revoked access lags in Storage for up to an
hour. That's expected, not a bug to fix.

The same limit means the rules cannot ask who owns an order, so **`bols/`,
`invoices/` and `pods/` are write-only in `storage.rules`** and read only
through `GET /api/orders/{id}/document`, which applies `canSeeOrder()` with the
Admin SDK and signs a two-hour URL. Adding `read` back to those prefixes
reopens the hole silently — nothing in the app would fail. `driver-licenses/`
is deliberately readable by any allowlisted account; `needsOrderAccess()` in
`src/types/orderDocument.ts` is where that split is decided.

Licences are opened from the order they belong to. There used to be a
company-wide licence listing on the Documents screen
(`GET /api/documents/licenses`, redacting loads the caller could not see); it
was removed on 2026-10-06, so no listing reaches past `canSeeOrder()` any more.
Bringing one back means bringing back its redaction too.

**Load pictures go one step further than the BOL**: `load-photos/` has no
storage rule at all, not even the open write, and `loadPhotos` is closed in
`firestore.rules`. Uploads go through `POST /api/orders/{id}/photos`, which
checks `canSeeOrder()` before anything lands and names the file itself. The
bucket path is always `loadPhotoPath(orderId, photoId)` — never stored, never
taken from a request — which is what makes the browser-writable
`coverPhotoId` on an order harmless. See `loadPhotos` in the Schema Guide.

**On the order page, every way in goes through one store** (2026-11-16):
`src/components/photos/LoadPhotosContext.tsx`, held by the page rather than
the Pictures tab so unsaved pictures survive a tab switch. The header tile,
dropping or pasting anywhere on the page, the Pictures tab's boxes, a freight
line's button and "Add to load pictures" in the load's chat all call its
`addFiles()` / `choose()`. **Do not add a second upload path.** A picture is
never saved without a type a person chose; a preset (the Truck box, a freight
line) counts as choosing and saves at once, anything else waits in the tray.
Existing drop areas (Documents tab slots, the chat composer) win because they
`preventDefault()` first — keep that true of any new one. The chat hand-off
goes through `GET /api/orders/{id}/photos/from-chat`, which only serves a
picture from that load's own room to somebody in it.

### Data model

`parties` is the central record. The same party can be the client on one order,
the shipper on another, the consignee on a third — **the role lives on the
order, not on the party.** Ownership (`assignedToUids` / `assignedToGroupIds` /
legacy `assignedToName`) determines visibility; unowned parties are shared
reference data.

`drivers` hang off a carrier — one record per carrier per person, gated by the
**carrier** permissions rather than ones of their own. **An order keeps its own
`driverName` and `driverPhone`**; `driverId` is only a link back, and is null
for a one-off driver and for every load predating the collection. Do not make
the order read its driver through the record: a BOL, an agreement and a signed
PDF are what was true on the day, and correcting a phone number must not
rewrite paperwork that has already left the building. `scripts/backfill-drivers.js`
seeds the collection from drivers already named on orders.

`orders` follow `quote → booked → shipper_signed → carrier_signed →
in_transit → delivered → completed`, with `cancelled` a terminal side-exit
deliberately absent from `STATUS_RANK`. **`carrier_assigned` is retired**
(2026-10-09): a carrier is found whenever one is found, so it was never a step.
It stays in the type for old change-log entries, is read as `booked` through
`displayStatus()`, and `updateOrderAsCaller()` refuses to write it
(`LEGACY_STATUSES`). Booked → Client Signed may be pressed by hand for a client
who signed some other way, **only once a signed SA is uploaded to the load and
verified by admin or dispatch** (an approved `signed_sa` file — `signedSaProof()`,
enforced in `updateOrderAsCaller()`, not just on the button; pictures stopped
counting on 2026-10-28 because they are never reviewed). That moves the status only —
the carrier agreement still asks `clientSignatureSatisfied()`. `parentOrderId` set
means a suborder — its own carrier, dates and BOL.

**The client signs before the carrier does**, and `POST
/api/orders/{id}/send-agreement` refuses until they have: a rate confirmation
commits us to paying a carrier for freight nobody has yet agreed to pay us for.
The one way past is `POST /api/orders/{id}/waive-signature`, gated on
`orders.waiveSignature` — admin and dispatch by default. Ask
`clientSignatureSatisfied()` in `src/types/order.ts`; never read the fields.

`shipper_signed` is a misnomer kept deliberately. The document is the **client's**
load confirmation — it quotes `agreedRate`, which is what the client pays us —
and for years it was emailed to `shipperId`, putting our client's rate in a
facility's inbox. The recipient and the wording are fixed; the stored status
string, the token `type`, and `shipperSignedAt` / `shipperSignerName` /
`shipperSignerIp` are not, because live orders and live signing links carry
them. Renaming a stored status is a migration, not a rename.

A waiver is **not** a signature: `shipperSignedAt` stays null and the
confirmation can still be sent and signed afterwards. `signatureWaivedAt` is the
record, never cleared. `signatureWaived` is a boolean mirror that exists only
because Firestore cannot ask "null or absent" in one query and the dashboard's
unsigned count is an aggregation — it must be on every order, which is what
`scripts/backfill-signature-waived.js` is for.

**Orders are owned records, and closed by default.** Two independent routes in:
the order's own `assignedToUids` / `assignedToGroupIds`, and the owners of its
client, mirrored onto the order as `clientOwnerUids` / `clientOwnerGroupIds`.
That mirror exists because rules cannot query — a `get()` on the client party
per order would exceed the 20-document-access limit on any list — so
`syncClientOwners()` refreshes it whenever a client changes hands. An order
with **no** owner is visible only to admin/dispatch/finance; this is
deliberately stricter than a party, where unowned means shared reference data.

Reads go through `/api/orders`, never the client SDK: the union of "mine, my
groups', my clients'" cannot be expressed as one client-side query the rules
would approve. `listOrders()` / `getOrder()` in `src/lib/orders.ts` are the
single choke point every order-reading page uses.

**Chat is the largest deliberate exception to that.** The other is
`AuthContext`, which keeps an `onSnapshot` on the signed-in user's own
`users/{uid}` so a photo, name or permission changed by an admin lands without
a sign-out. Same argument, more narrowly: one document, addressed by the
caller's own uid, on a collection the rules already open to every signed-in
user — there is no query for a rule to fail to express. It is not a second
gate; `/api/auth/session` is still the only thing that verifies the allowlist
entry.

 `src/lib/chat.ts` reads
Firestore live from the browser over `onSnapshot`, and messages are written
straight from the client under the rules. That is safe here and is not safe for
orders because "conversations I am a member of" is a single `array-contains`
query the rules can check exactly, whereas the order union cannot be expressed
as one query at all. Creating a conversation and changing who is in it still go
through `/api/chat/conversations`. Chat crosses none of the ownership
boundaries: everyone on the allowlist is staff, and staff can talk to staff.
Nothing else in the app should copy the live-read pattern without the same
argument.

**Searching chat is the one read that does not go direct**, through
`GET /api/chat/search` and `src/lib/chatSearch.ts`. A search spans rooms, so as
a client query it would be a collection-group query over `messages` — and a
collection-group rule has no way to work out which conversation a document
belongs to, so there is no rule that could gate one. The route works out which
rooms the caller is in from their own uid and never takes that list from the
request. The one thing it accepts is `room`, from the magnifier in a chat's
header, to search inside a single conversation — and that only narrows:
`searchableRoom()` checks membership, and a room the caller is not in answers
with nothing.

What it searches is `searchTerms`, a list of the words in each message worked
out on save — the same trick as `orderSearchTerms`, because Firestore cannot
look inside a string. Three things follow, and all three fail quietly:

- **Anything that writes a message must write its terms.** `sendMessage` and
  `sendThreadReply` do; `editMessage` rebuilds them; `deleteMessage` empties
  them, so a message somebody took back cannot be read out of the results.
- **Whole words, not fragments**, unlike an order — a 4,000-character message
  indexed by every fragment would blow Firestore's 40,000 index entries per
  document. So chat search finds "invoice" and not "invoic", and the empty
  state on the results panel says so.
- A message written before this existed has no such field, and an
  `array-contains` query **skips** a document missing the field rather than
  failing. `scripts/backfill-chat-search-terms.js` is what fills them in.

**Every conversation's files and links are listed in one panel**, opened from
the paperclip in the chat header (every kind of conversation) and from a row in
Room settings. `listSharedItems()` in `src/lib/chat.ts` reads it, and it leans
on the same trick as search one paragraph up: Firestore cannot ask whether an
array is non-empty or whether a string holds a link, so `contentKindsFor()`
works the answer out on save and files it as `contentKinds` — `media`, `doc`,
`link` — which an `array-contains` can reach.

- **Anything that writes a message must write its kinds.** `sendMessage` and
  `sendThreadReply` do; `editMessage` rebuilds them, because a link can be
  typed into a message or out of one; `deleteMessage` empties them, so a photo
  somebody took back stops being listed.
- The field is a **coarse filter, not the answer**. What the panel shows is
  read off the document that came back, so a message edited to drop its link
  matches the query and contributes no rows. Tombstones are skipped on the way
  through for the same belt-and-braces reason search does it.
- A message written before this existed has no such field and an
  `array-contains` **skips** it rather than failing.
  `scripts/backfill-chat-content-kinds.js` fills them in, and until it has run
  the panel shows only what has been sent since.
- It needs a composite index per collection (`contentKinds` + `createdAt`) on
  both `messages` and `replies` — a file sent in a thread is a file the room
  was sent, so both are read. A missing index fails the query outright.

**A room can be governed, and half of that lives in the rules because it has
to.** A `group` room names its `adminUids` and carries a `policy` of six
switches (`post`, `membership`, `details`, `files`, `links`, `pins`), each
`everyone` or `admins`, plus `mutedUntil` — one deadline per silenced person.
**Every key is optional and absent means `everyone`**, which is what let this
ship onto live rooms with no backfill and no deploy order.

The split in where each switch is enforced is not arbitrary and must be kept:

- `post`, `files`, `links`, `pins` and every mute are enforced in
  `firestore.rules` (`maySay()`, `notMuted()`, `roomAllows()`), because
  messages are written from the browser. A check that lives only in the
  composer is a suggestion.
- `membership` and `details` are enforced in
  `PATCH /api/chat/conversations/{id}`, which is the only thing allowed to
  write `memberUids`, `adminUids`, `policy` or `mutedUntil` at all.

Two invariants the rules lean on, kept by that route rather than hoped for:
**`adminUids` never names a non-member**, so an empty list means "nobody left
who runs this" and opens the room to everybody in it; and **it is never empty
while the room has members** — the last admin cannot leave without naming a
successor (`DELETE` answers 409 with the candidates). A room from before this
existed has no `adminUids` at all and falls back to `createdBy`; the route
normalises it on the first save.

**A mute always has a deadline**, applied when it is read rather than by
anything scheduled — there is no scheduler here, and the worst failure this
could have is a mute that outlived its clock because a job did not fire. Same
shape and same reason as `isGrantLive()` on an order access grant. Never add a
mute with no expiry.

The **Everyone room** has no membership to name admins in, so `policy.post` on
it is gated by the `chat.announce` permission — admin and HR by default. It is
the only policy key that reaches that room, and the route reads nothing else
from the body for it.

A **room admin can take back somebody else's message**, and only take it back:
the rules let `text` go to empty and nowhere else down that branch, so it can
never become a way to rewrite what a colleague said. The tombstone records
`deletedByUid` / `deletedByName` and says "Removed by X", because an author who
sees a bare "Message deleted" assumes they did it themselves.

Changes to any of this write a `memberEvents` entry beside the membership ones
and post one line in the room — **except a mute, which is recorded but never
announced.** Saying "Vivian muted Tom until Friday" in front of eleven
colleagues is a larger and different act from stopping Tom writing for a day,
and not the one the admin chose.

### Celebrations — the one thing here that runs on a clock

TTMS posts one message in the Everyone room at **8am Guatemala time** on the
days somebody has a birthday or a work anniversary. `src/types/celebration.ts`
decides who and what it says and is pure — no Firestore, no clock;
`src/lib/celebrations.ts` reads, decides whether to write, and writes.

**This crosses a privacy boundary on purpose, and the narrowness is the
feature.** `dateOfBirth` and `startDate` are payroll fields: admin-and-HR-only,
deliberately never mirrored onto `users/{uid}`. So:

- **A birthday post carries a name and nothing else** — no date, no year, no
  age. Do not add one. A work anniversary adds a count of completed years,
  which is the point of saying it; the start date itself is still never printed.
- **Anybody can take themselves out**, per kind, from their own profile page.
  `announceBirthday` / `announceAnniversary` on the allowlist entry, where
  **absent means yes** — the same trick as a room's `policy` keys, and what let
  this ship with no backfill.
- **Those two fields are the only thing on an allowlist entry a person may
  write on their own record**, through `PATCH /api/me`. That is not a hole in
  "nobody edits their own entry": they grant nothing, nothing but the daily post
  reads them, and an opt-out that waits two days in an approval queue arrives
  after the birthday. **Do not widen that route.** It reads exactly two keys by
  name, uses the verified email off the ID token, and uses `update` rather than
  `set` so it can never bring an allowlist document into existence.
- Nobody suspended and nobody whose invite is still pending is ever named.

**The schedule is a Vercel cron**, `0 14 * * *` in `vercel.json` — 14:00 UTC is
8am in Guatemala permanently, because Guatemala is UTC−6 year round with no
daylight saving. The route is authorized by `CRON_SECRET` alone and **refuses
every request when it is unset**, rather than falling open.

**Two things are load-bearing and easy to break:**

- **`celebrationRuns/{YYYY-MM-DD}` is the lock, and the id is the whole
  mechanism.** Vercel invokes a cron at least once, not exactly once, so
  `create()` — not `set()` — is what stops a retry congratulating the same
  person twice. A run whose message then fails deletes its own claim.
- **The date is the office's, not the server's.** Everything works on
  `YYYY-MM-DD` strings taken through `officeToday()`. `yearsSince()` in
  `src/types/allowedUser.ts` answers a similar question and is deliberately not
  reused: it reads `new Date()`, which on Vercel is UTC, and this runs at 2pm
  UTC. Around New Year those are different days.

**It is also not a precedent.** Everything else in this codebase avoids the
clock on purpose — a mute and an order access grant both expire when they are
*read*, because a grant that outlived its deadline because a job did not fire
is the worst failure either could have. That argument does not reach here: the
worst failure this one has is a quiet morning. Do not read it as permission to
put access on a schedule.

**Celebration reminders are the second clock.** Birthdays and work
anniversaries are a layer of the Calendar (`/dashboard/calendar`) drawn only
for `people.view` (admin and HR) — no new permission, because Settings →
People already shows those dates under it. It used to be its own page;
`/dashboard/celebrations` now redirects. The layer comes only from
`/api/celebration-calendar`, which refuses everybody else, and the page does
not ask for it without the permission — so the gate is the route, not what the
page hides. **Never copy a birthday into the personal task list**, which is
private and never re-checked when somebody leaves HR. The public holidays
(`src/types/holidays.ts`) are on the same calendar for everybody. It shows the age somebody is turning and their years with the company;
that is fine *there* because of who is reading, and must never leak into the
Everyone-room post, which stays name-only. It lists everyone, including people
who opted out of the post (marked "Not announced"): that opt-out is about being
named in public, not about HR knowing. Reminders (standing rules per kind, and
one-offs) go out at 8:05am by email and into a `notice` chat room only TTMS can
write in. The run re-checks the permission at send time. See
`celebrationReminders` in the Schema Guide.

**Admin and HR get a heads-up first** (2026-11-05): `CelebrationHeadsUp` in the
dashboard layout, a card in the middle of the screen on the first page load of
a day with somebody to congratulate, for `celebrations.manage` only. It shows
the cron's own preview (who will be named and the exact message), links to the
wording in Settings, and can be put off to later that day. Dismissing and
snoozing are per browser (localStorage), like the break reminders; nothing is
recorded. It reads the preview only while there is something to ask about.

**It is signed by the company, not by TTMS**, and that is a second shape of
system message rather than a different string. `systemLine()` takes a
`senderName` and a `systemKind`; `SYSTEM_SENDER_UID` never changes, so the name
is a label and can never become an identity. An `announcement` is drawn by
`SystemMessage.tsx` as a card with the sender written out and the text
in the normal text size — the `alert` shape is an 11px grey pill (it wraps now,
since 2026-10-19, but still reads as a notice, not a greeting). **Add a new kind rather than restyling
either**, and keep both inert: no thread, no menu. "Happy birthday" belongs
to colleagues, and the post exists to prompt it, not to stand in for it.
**The one exception is reactions on the celebrations post** (2026-11-17): a
reaction there tells the people it congratulates (`notifyUids` on
`toggleReaction()`), never the system sender. Load alerts stay inert.

**The post @mentions whoever it congratulates** (2026-11-17): `systemLine()`
takes `mentions` and writes them on the message plus `mentionedAt.<uid>` on the
room in the same commit, exactly as a person's mention, so their badge reads
"@" and a room turned down to mentions still notifies them. Each card carries
`uids` beside `names`; the greeting button seeds `@DisplayName` from the chat
profile so the greeting is a mention too.

**Since 2026-11-17 the celebrations post draws as picture cards**
(`src/components/chat/CelebrationPost.tsx`): birthdays as "cake and candles",
each work anniversary as "on the road" (the full logo on a white header band,
then a dusk highway where a truck drives past pennants and stops under a
red-and-navy route shield carrying the year count). It reads `celebrationCards` on the message, built by
`celebrationCards()` in `src/types/celebration.ts` from the same templates as
the text, so the two cannot disagree; without that field (older posts, every
other announcement) the plain card is drawn. The card's button only puts a
greeting in the reader's own box (`seed` on `MessageComposer`) and hides where
they cannot write — the post itself stays inert.

**The wording is HR's, not the code's.** Two templates in
`appSettings/general.celebrationTemplates`, edited in the same panel, gated on
`celebrations.manage` — a permission held by admin and HR. Their shapes differ
for a reason and must not be made uniform: the birthday line is **one line for
everybody** (`{names}` is a joined list) because two birthdays differ only in
the name, while the anniversary line is **one per person** because the number of
years is not the same for each of them.

- **An unknown placeholder is refused, never printed.** `{Name}` for `{name}`
  would otherwise go out to the whole company, once, reading exactly like that.
  `validateTemplate()` is the single definition, run in the editor so somebody
  is told before they save, again in `PUT /api/app-settings`, and **again when
  the message is built** — a document edited by hand in the Console has been
  through neither of the first two, and the default wording going out is a far
  better failure than a literal brace.
- **Pluralisation is the code's job.** `{years}` renders "1 year" / "3 years",
  so no editor can produce "1 years". `{count}` is the bare number for a
  message written in another language.

**`celebrations.manage` opens a Settings page to a non-admin**, like several
narrow permissions do now — see "Settings" below. A page reached on a narrow
permission **must filter its own panels** (Settings → General does, for HR's
Online status): a control drawn for somebody whose save will 403 is worse than
one that is hidden.

Wording note: this is the **one place TTMS is allowed to sound pleased.** Every
other automated line (`src/lib/chatAlerts.ts`) is a flat statement of fact, and
for a good reason — but a congratulation that reads like a status change tells
eleven colleagues the company could not be bothered.

**An approved access request lends visibility that the rules cannot see.**
`partyAccessRequests` and `orderAccessRequests` each grant a read that
`canSeeParty()` / `canSeeOrder()` know nothing about — the grant is applied in
the API layer only, because a rule cannot run the query it needs. That is sound
only while parties and orders are never read through the client SDK. Anything
that starts reading them in the browser bypasses both grants.

The two differ in what approval buys, and the difference is deliberate. A party
approval has two forms, chosen by the approver: `once` is spent on one order and
expires, keeping the audit trail one-to-one with the orders it authorized;
`ownership` instead adds the requester to the party's owners through
`changeOwners()` — writing an `ownerEvents` entry like any other change of
hands — and then runs `syncClientOwners()`, which is what carries the party's
orders with it. Only admins and dispatchers may grant that form, matching
`/api/parties/{id}/owners`. **An `ownership` request is excluded from
`approvedPartyIds()` and `findApproval()` on purpose**: it never expires, so
counting it as a loan would mean removing the person from the record took
nothing away.

An **order** approval runs on a clock the approver picks (`expiresAt`, or null
for no expiry) and is revocable early from the Approvals screen, because there
is nothing for it to be spent on. It is never ownership: the requester cannot
reassign the load and does not appear as an owner on it. Ownership of a *load*
is not requestable at all — only of the client, through the form above, which
then carries its orders.

**A lapsed order grant still reads `status: 'approved'`.** Expiry is applied
when the grant is read, not by a scheduled job — there is no scheduler here,
and a grant that outlived its clock because a cron did not fire is the worst
failure this could have. `isGrantLive()` in `src/types/orderAccessRequest.ts`
is the only correct test; anything that reads `status` directly to decide
access is a bug.

Ownership changes only through `/api/{orders,parties}/{id}/owners`, which is
**admin and dispatcher only** and writes an `ownerEvents` subcollection entry in
the same batch. Every owner a record has ever had is kept, including the
original BATS name as a `text` target that grants nothing. Ownership fields are
closed to client writes in the rules — before that, any broker could claim any
unowned client and lock everyone else out, untraceably.

### Change log — every change to an order, a party or a carrier

Each order, client/shipper/consignee and carrier keeps a history of every
change — who, when, which fields, from what to what — in a `changes`
subcollection, shown as the **Change log** (a History tab on orders and
carriers, a section at the foot of a party). Types and wording in
`src/types/recordHistory.ts`; writing and reading in `src/lib/recordHistory.ts`.
Not to be confused with `/dashboard/changes`, which is the history of the
*code* (`src/types/changelog.ts` — note the case: on Windows the two names are
the same file, which is why this one is called `recordHistory`).

- **The browser no longer writes `orders`, `parties` or `carriers` at all.**
  `firestore.rules` is `allow write: if false` on all three. Saves go through
  `POST /api/orders`, `PATCH /api/orders/{id}`, `PATCH /api/parties/{id}`,
  `POST /api/carriers`, `PATCH /api/carriers/{id}`, which do in
  `src/lib/{order,party,carrier}Writes.ts` what the rules used to — read the
  header of `orderWrites.ts` for the table — and write the entry **in the same
  batch** as the change. A log the browser writes is one the browser can skip;
  that is the whole reason for the move. Do not reopen a client write path.
- **Anything new that writes one of these records writes an entry with it** —
  `writeChange()` into the same batch or transaction, or `updateWithHistory()`
  for a plain update. The BOL, invoice, waiver, both agreement emails, the
  e-signature (in its transaction, as an `outside signer`), photos, the cover
  picture, party approvals and FMCSA checks all do.
- **Ownership is not copied in.** `ownerEvents` is already written atomically
  with each owner change; `readHistory()` merges it into the same timeline.
- Not recorded: derived fields (`UNRECORDED_FIELDS`), the BATS import and the
  scripts in `scripts/` (bulk Admin SDK writes), and drivers, which are still
  written from the browser under `carriers.edit`.
- **There is still no delete** for any of the three, and the rules now refuse
  one from the browser outright. When one is built it is a route that writes an
  entry first; the subcollection survives its parent, since Firestore does not
  cascade deletes.

Someone who exists on the allowlist but has never signed in can still be
assigned records and added to work groups: there is no uid yet, so the
assignment is held in `assignedToEmails` / `memberEmails` and converted by
`claimPendingAssignments()` at first sign-in. Those fields must be part of every
"is this unowned?" test — miss one and the record reads as public.

> `docs/schema-guide.md` still documents a top-level `shippers` collection.
> That was replaced by `parties` in commit `660d057`. `src/types/party.ts` and
> `src/types/order.ts` are the current truth. Prefer the types over that doc.

### Attendance — the clock, and HR's record of it

Clock in/out, breaks, schedules, holidays, time off and corrections, with a
report for HR at `/dashboard/attendance` and everybody's own on their profile.
Pure rules in `src/types/attendance.ts`; server code in
`src/lib/attendanceServer.ts` (who sees whom, the heartbeat, the clock, the
report), `attendanceAdmin.ts` (schedules, holidays, requests) and
`attendanceJobs.ts` (the two crons). See Attendance in the Schema Guide.

- **It is HR data, closed to the browser.** Every attendance collection is
  `allow read, write: if false` and read only through `/api/attendance/*`.
  `canSeePerson()` is the whole visibility rule: yourself, `attendance.view`
  (admin, HR), and a Sales Manager their own team via `managedUids`. **Nothing
  from it may be mirrored onto `users/{uid}` or `presence/{uid}`**, both of
  which every staff member reads. Presence says only what a colleague would
  see across the office.
- **The clock button is the record of hours.** The heartbeat's active and idle
  minutes are evidence shown beside it; idle is never subtracted. Every time
  is set by the server — the clock route takes no time from the browser and no
  parameter for whose clock it is.
- **"Back on time" is the one clock action that writes a time other than
  now** — and it is still the server's: the break's start plus its length
  from the break reminders, never a time from the request, refused outside
  the window HR set (`attendanceConfig/general.backOnTime`, off by default).
  **Lunch never ends past the end of the person's lunch slot** (`until`) —
  out at 1:10 on a 1–2 lunch is back on time at 2:00, not 2:10;
  `backOnTimeWindow()` is the one definition.
  The break's `end` is then briefly in the future, with `earlyAt` recording
  the press; `pendingReturn()` is that state, and a new break, a clock-out and
  `summarizeDay()` all respect it. Undo reopens the break until its end.
- **Lunch time is the `lunch` slot of the break reminders** — there is no
  separate record. Settings → Lunch and breaks → Lunch times moves it for everyone
  or for several people at once (`moveLunch()`, `PATCH
  /api/attendance/reminders`), writing the same company setting and
  per-person overrides the Break reminders panel does.
- **A correction can replace the day's breaks** (`breaks` on the request,
  the whole list). `breakSpansFrom()` in `attendance.ts` refuses one outside
  the clocked day or overlapping another.
- **`summarizeDay()` is the single definition** of late, early, absent and
  hours. The report runs it live on any day not yet closed; the nightly job
  runs it once and stores `summary`. Do not compute a verdict anywhere else.
- **Office time is a fixed UTC−6** (`OFFICE_UTC_OFFSET_MINUTES`), for the same
  reason the celebrations cron is: Guatemala has no daylight saving. It is the
  one number that breaks if the office moves.
- **Nobody is late or absent without a schedule.** The company default
  (`attendanceSchedules/_default`) does not exist until HR saves it, so this
  shipped without marking the whole company absent on its first night.
- **Every change to a day keeps the original** in `corrections`, with who and
  why. Nobody decides their own time off or correction.
- **The heartbeat now goes through the server** (`POST /api/attendance/beat`),
  which writes presence and the day. It used to be a browser write; the
  `presence` rule is now closed to the client.
- **While clocked in, "active" is the whole computer** where the browser
  allows it: the Idle Detection API (Chrome and Edge), in
  `src/lib/idleDetection.ts`. It says only whether there was keyboard or mouse
  input anywhere in the last minute and whether the screen is locked. **Only
  while clocked in** — outside work hours the heartbeat counts TTMS alone, so
  an open tab in the evening does not watch somebody's home computer. Keep
  that line. Permission is the Chrome/Edge policy `IdleDetectionAllowedForUrls`,
  which the Google Admin console does **not** offer for Chrome browsers
  (checked 2026-09-28) — `scripts/allow-idle-detection.bat`, run once per PC
  as administrator, writes it for both browsers. Anywhere it is not set, the
  every Clock in shows TTMS's own explanation first (`IdleExplainer` in
  `AttendanceContext.tsx` — "please click Allow") until it is allowed, and its
  button raises the browser's box; people click Block on a pop-up they did not
  expect. After a Block no site can ask again (browser rule), so the
  explanation switches to how to re-enable it in Site settings. Each day records which way it
  was measured in `measuredBy`.
- **Work counts** (`activity`) are counted in the browser by `trackActivity()`
  and carried on the next check-in or clock action, so they cost no writes.
  Anything new worth counting calls it once, after the thing succeeded.
- **The internet provider comes from ipinfo**, which means each clock action's
  IP address is sent to ipinfo.io — chosen deliberately, clock actions only,
  never the heartbeat. `IPINFO_TOKEN` is optional (keyless works, rate-limited).
- **Third and fourth clocks, and still not a precedent.** (The fifth is task
  reminders — see My tasks and the Calendar below.) The nightly close
  (3am office time) and the "not in yet" alerts (every 15 minutes, office
  hours) finish records and post notices; they grant and remove nothing. The
  rule that access never runs on a clock is untouched.
- **Break reminders are not a clock.** The 7am "time to clock in", the 10am
  break, 1pm lunch and the
  optional once-a-day active pause (`src/types/breakReminders.ts`, drawn by
  `BreakReminder.tsx` in the dashboard layout) are worked out in the browser
  from the clock state it already holds — no cron, no reads per check. So
  nobody without TTMS open is reminded, which is fine because the clock is in
  TTMS. Clock-in goes only to somebody not in yet today, from the start of
  their shift: `clockState()` works out `dueAt` with `summarizeDay()` from
  their schedule (standard week if none is set), holidays and time off —
  pending counts — and only before the day's first clock-in, so only those
  page loads pay the reads. The rest go only to somebody clocked in. A tab
  whose state is for an earlier day re-reads it every half hour until fresh. They record nothing: "Start break" is the ordinary
  clock action, and dismissals live in localStorage. Company settings are
  `attendanceConfig/general.reminders`; one person's are on
  `attendancePrefs/{email}.reminders`, which `clockState()` already reads.
  Only `attendance.manage` writes either — **do not let `PATCH
  /api/attendance/me` read that key**, or people could switch their own off.
  The pause shows three exercises a day from a fixed, hand-written bilingual
  list (`src/types/pauseExercises.ts`). It is health advice to the whole
  company: keep it written and read, never generated.
- **`attendance.view` and `attendance.manage` widened HR** when they were added.
  **What is recorded is written out for staff** in
  `src/components/attendance/AttendancePolicy.tsx`. Record something new and
  that text changes the same day.

### My tasks and the Calendar — everybody's own list

Every allowlisted person, interns included, has a private list of tasks and
events at `personalTasks/{uid}/items`, shown as a board, sticky notes and a
table at `/dashboard/tasks` and by month or week at `/dashboard/calendar`.
Types and pure rules in `src/types/task.ts`; server in
`src/lib/personalTasksServer.ts` and `src/lib/personalTaskReminders.ts`.

- **Nobody else can see it, admins included.** Read and written only through
  `/api/me/tasks`, keyed on the uid off the ID token, with no rule for the
  path — the same arrangement as `vocabulary`. It is a notepad, not a record
  of work: nothing may read it to report on somebody. Assigning work to
  someone else would be a different feature.
- **Team plans are a copy the person hands over, not a window in**
  (2026-11-04, asked for when the company went fully remote). Ticking the
  morning review Done shares that day's plan, end-of-day planning the next
  working day's, into `dayPlans/{uid}__{date}` — titles and times only — and
  a notice says so. Admins (`plans.viewAll`) and Sales Managers (their team,
  via `managedUids`) read those copies on the Calendar's Team plans tab
  (Agenda, Table, Timeline, Week) through `/api/team-plans`. The owner sees
  exactly what was shared on their own Calendar and can mark any item Busy.
  **Team plans → Month** (2026-12-02) counts, per person, the working days
  that had a plan shared (`src/lib/planRateServer.ts`, same gate). It counts
  *shared*, not *planned* — keeping a plan private reads as a miss, and every
  screen says so — and the disclosure was widened the same day to name it.
  `publishDayPlan()` in `src/lib/dayPlansServer.ts` is the **only** code
  that reads a list for somebody else's benefit, and only on its owner's own
  request. **Never make the copy live or add whether items were done** —
  that turns a plan into a performance measure, the thing the list
  deliberately is not. Change what is copied and change
  `DAY_PLAN_DISCLOSURE` the same day.
- **Event invitations are the one write into somebody else's list**
  (2026-11-04). An event with "Invite them" on (`invite`) puts a copy on the
  list of each colleague in its With box, at `inv_{organiserUid}_{eventId}`,
  marked `invitedBy`; answers are kept on the organiser's `invitees`.
  `syncInvites()` in `src/lib/taskInvitesServer.ts` rewrites every copy after
  each create, save, one-date detach and delete of the event, and **anything
  new that changes an event must call it too**, or invitees keep the old
  time. A copy is refused every edit but its answer, colour and reminders
  (PATCH), cannot be detached or dragged, and deleting it is declining it; a
  decline is never undone by a later edit. Notices go to the private
  `notice_tasks_{uid}` room, never email. The copy carries no orders.
  Nothing here reads anybody's own items — only the copy at that fixed id.
- **The board's columns are per person** (`boardColumns` on the parent
  document; six built-ins plus up to twelve of their own, in their order).
  A status is any string `isTaskStatus()` accepts, not a fixed list.
  **Hiding or deleting a column moves its tasks** to the nearest showing
  column on its left, server-side in `PUT /api/me/tasks/columns`;
  `placeOf()` draws the same step back for anything caught in between. To do
  and Done can never be hidden — new tasks land in one, and the other is what
  stops reminders.
- **A closed task says how it ended, and is never thrown away for it.**
  `outcome` is Done, Not done or Rescheduled — all three are status `done`,
  so everything that asks "is it finished?" is unchanged. Not done is a
  choice in the editor's status box; in game mode it costs half the task's
  worth (`notDonePenalty()`), stored as `xpLost` and given back if it is
  reopened or marked Done. Only Done earns XP or moves a streak. Reschedule
  (`POST /api/me/tasks/{id}/reschedule`) closes the task on its day as
  Rescheduled and carries a copy on from the new day with its progress, so a
  day can be looked back on. **"Clear done" archives (`archived`) rather than
  deletes**: off My tasks, still on the calendar. Deleting is one task at a
  time, from the task. Archived tasks still count toward the 1,000-item cap
  and are read with the list.
- **Nothing repeats for ever.** Every repeating task and event has a
  `repeatUntil`; a month after its start is the default and the most the
  editor suggests, and going longer shows `REPEAT_ADVICE`, which argues
  against it. `repeatEnd()` is the one rule: a repeat saved without an end
  gets a month, so one is never stored without. Past it, `nextOccurrence()`
  makes no copy and `occurrencesBetween()` draws nothing. Planning slots get
  a month too; when it runs out the card asks again, which is the renewal.
- **Very old work moves to history** (`personalTasks/{uid}/history`, same
  ids): anything finished or past more than `HISTORY_AFTER_DAYS` (90) ago,
  once a day, from the first `GET /api/me/tasks` (`sweepToHistory()`, using
  the list it already read — only the moves are writes). Never moved: anything
  open, a repeating event series, a repeating task that has not made its next
  copy. The Calendar fetches history a month at a time, and only for months
  before the cutoff (`GET /api/me/tasks/history`); it is drawn read-only
  (`fromHistory`, never stored). This is what keeps the list read the size of
  the present now that finished tasks are kept.
- **Repeating tasks make their next copy when finished**, in the PATCH
  route's transaction — no clock. `nextId` on the finished one is the guard
  against a second copy; missed dates are skipped (`nextOccurrence()`).
- **Game mode is private** (`personalTasks/{uid}.game`, rules in
  `src/types/taskGame.ts`). XP moves only as a side effect of saving a task,
  in the same transaction; there is no route that sets it. Penalties are
  applied on the first `GET /api/me/tasks` of an office day, **and only
  under Hard rules** (2026-11-25): Gentle is the default and charges
  nothing, never drops a level and earns streak shields; Hard is opt-in.
  Anything into or out of Hard waits for the next working day
  (`pendingChange`), each day is charged by the rules it was played under
  (`rulesHistory`, `rulesOn()`), and leaving Hard means a 14-day wait to
  return. Keep all of that in `GameTurn` — a route that changed the rules
  directly would let somebody leave Hard to dodge the evening's charges.
  **No
  leaderboard** — a ranked private notepad is a performance measure, which the
  list deliberately is not. **The theme dresses the whole page** while game
  mode is on, set in `src/components/tasks/taskSkins.ts`: a dark banner with
  line artwork (`taskSkinArt.ts`, plain SVG strings) carrying the level and
  XP (dark in every app theme), the game's streak on its own card beside
  Up next (`StreakCard`, in the theme's accent), and the rest of the page as a room
  in the theme's colours that **follows the app theme** — a pale wash in
  light, slate in dim, deep in dark. `roomCss()` writes all three as CSS
  keyed on `html.dark` / `html.dark.dim`, so the right one is there on the
  first frame; it retints only the neutral greys toward the banner's ground,
  and status colours keep the app theme's own meaning. Pale accents are
  darkened for words in the light room (`--tt-accent-ink`). Buttons and column
  rules take the theme's accent. Freight is the default. A theme may change
  how the board looks and never what it says — column names, statuses and
  priorities are the same under every one.
- **The game's streak counts Monday to Friday only** and is frozen on
  Guatemalan holidays and on any day covered by the person's own
  `timeOffRequests` that are pending or approved (`offDaysFor()` in
  `src/lib/taskGameServer.ts`). That is a read of HR data, but only the
  person's own requests, server-side, to decide their own streak — nothing
  about time off is copied onto the game state or shown on the board.
- **Up next, the queue, steps and focus.** The card at the top of the page is
  `upNextTask()` — the closest deadline, not the queue's #1, on purpose. The
  queue's numbers are positions, from `rank` via `byQueue()`; moving a task
  sends the whole queue to `PUT /api/me/tasks/queue`. Steps live on the task
  as an array and pay `STEP_XP` once each in game mode, with the same
  take-back-on-untick shape as a task. Their names follow the theme
  (`step`/`steps` in `taskSkins.ts`) and only the words change. Focus mode is
  per browser (`ttms.tasks.focus`) and its timer is never saved.
  The Path view (`TaskPath.tsx`) is the same queue drawn as a road, steps as
  a numbered line inside each card; it reads `byQueue()` like everything else.
- **The plain streak runs with game mode off** (`personalTasks/{uid}.streak`,
  `src/types/taskStreak.ts`): the game's calendar, no penalties, first
  completions only, a task or a step. It is written only by the PATCH that
  finishes something; GET works out a broken one on read and spends a
  time-off query only when it would otherwise look broken.
- **An event's `eventType` is a label.** A "company activity" is only on the
  calendar of the person who added it. A calendar the company shares would
  need its own answer to who may post on it.
- **Dates and times are office time** (UTC−6), like celebrations and
  attendance, because the reminder run has no browser time zone to go by.
- **Reminders are the fifth clock.** `taskReminders/{uid}__{itemId}__{lead}`
  is a queue the run can ask "what is due by now?" as a single-field range —
  indexed by Firestore automatically, where a collection-group query over the
  items would need a hand-deployed index. **Anything that writes a task's
  `kind`, `status`, `date`, `time` or `reminders` must call
  `syncReminderQueue()` in the same batch**, and deleting a task must clear
  its slots; otherwise a finished task still reminds, or a moved call rings at
  the old time. The run claims each entry with a delete conditioned on its
  update time (at-least-once crons), re-checks the allowlist before sending,
  drops anything over three hours late, and posts into a separate
  `notice_tasks_{uid}` room — never the celebration one. It grants and removes
  nothing. **Lines in that room are deleted after two weeks**
  (`TASK_NOTICE_KEEP_DAYS`, 2026-12-08) to save storage: the same cron's first
  run after 09:00 UTC (3am office) calls `trimTaskNotices()`. Only the chat
  lines go — the tasks, events and the room itself stay. The Planner nudge
  and event invitations share the room, so they are trimmed too.
- **Reminder emails are off company-wide unless an admin turns them on**
  (2026-11-05): `appSettings/general.reminderEmails`, Settings → General →
  Reminder emails, `settings.manage`. **Absent means off.** It covers both
  calendar reminder runs — these and the birthday/anniversary ones —
  applied over each person's own email tick by `reminderEmailsAllowed()` in
  `src/lib/reminderEmailsServer.ts`, so nobody's own choice is rewritten. The
  panels hide the Email tick while it is off (`useReminderEmails()`); the cron
  check is the gate, the hidden tick is only what is drawn.

- **Planning prompts** (`src/types/planning.ts`, `PlanningPrompt.tsx` in the
  dashboard layout) ask somebody to pick a time for four kinds of planning and,
  in one click, add it as a task with a reminder at that time: a **morning
  review** of today's plan, **end-of-day** planning for tomorrow, **weekly** on
  Friday and **monthly** on the last Friday (`monthlyNth`), both movable on the
  card (weekday, and for monthly which one of the month). Weekly and monthly
  are only asked from noon on that Friday (`isPlanningAskDay()`), never on the
  same morning card as the daily ones. The two
  daily ones are one-offs unless the person ticks "every weekday", because
  people plan at different times; weekly and monthly start ticked to repeat
  but can be unticked for just this week or month. A one-off covers its own
  day, so the card asks again on its next ask day. The morning one is not asked after 1pm.
  - A slot keeps an `endTime` (the length picked on the card), as any task
    may; the PATCH route shifts it when the start moves, and unlike other
    tasks a slot's end is never cleared by a null.
  - "Your day" on the card comes from `GET /api/me/planning/day`: the caller's
    own shift (their schedule, the company default, or 7am–4pm weekdays when HR
    has set neither — `PLANNING_FALLBACK_SHIFT`) and the timed items that day. It moves things with ordinary task
    saves. A task with a time and no end counts as 30 minutes there.
  - **A missed slot stays on the list as an ordinary task** (overdue, tickable
    Done or Not done, never deleted). A missed repeating one gets its next copy
    from the planning GET (`carryOn()`), so the slot and its reminders continue.
  - `personalTasks/{uid}.planning` only remembers the task it made and whether
    to ask. **"Use one you have"** on the card points it at a task or event the
    person already has instead (`PUT /api/me/planning`), marking that item's
    `planning` field so it is treated exactly like a made slot. The person
    picks it — never recognise one by its title; `canBePlanningSlot()` is the
    whole of the eligibility test. "Not now" waits until the next day, Monday or first of the month;
    "Don't ask again" holds until it is turned back on from the Calendar page.
  - **The PATCH route moves the pointer to each repeat's copy** — drop that and
    the card asks people who already have the slot. GET is one read plus a
    read or two per kind; keep it off the full list, since it runs on every
    page load.
- **Events repeat too, and differently from tasks.** A repeating task is still
  one copy at a time, made when it is finished. A repeating event is one
  document standing for its series: the calendar lays it out over the days on
  screen (`occurrencesBetween()`), only the **next** occurrence's reminders are
  queued, and the reminder run re-queues the series each time it claims one —
  stale ones included, or a series would stop after a cron outage. Editing or
  deleting the event changes them all. **Changing one date asks how far it
  reaches** (2026-11-06), Google style — dragging it, stretching it, or saving
  it from the editor (which opens on the date clicked): *This event*, *This and
  following events*, *All events* (`SeriesScope`, `SeriesChoice.tsx`,
  `changeSeries()` in `src/lib/personalTasks.ts`). *This event* takes it out
  (`POST /api/me/tasks/{id}/detach`): the date goes on the series'
  `skipDates` and a separate one-off event carrying `detachedFrom` is
  written, in one transaction, re-queueing both. *Following* and *all* are
  `POST /api/me/tasks/{id}/series`: "all" shifts the start, end and
  `skipDates` by the same days (`shiftedRepeat()`), "following" ends the
  series the day before and writes a new series from the moved date (also
  carrying `detachedFrom`, for the record — it is a series, so it asks again).
  Other edits from the editor are then an ordinary PATCH on whichever item
  the answer left. A change to the pattern itself offers no "this event". A
  separate event is in no series, so changing it later asks nothing. Anything
  that lays out or reminds about a series must honour `skipDates` —
  `occurrencesBetween()` does.
- **A repeating task asks too, with two answers**: *Just this one* or *This
  and the ones after it* — never "all", because its earlier copies are
  finished tasks, the record of what was done when. "Just this one" is
  `moveScope: 'this'` on the PATCH, which stores `patternSlot` (where the
  copy stood before its first such move); the next copy steps from there at
  that time, through `onPattern()`. **Anything that steps a repeating task on
  must read it through `onPattern()`** — the PATCH and the planning card's
  `carryOn()` do — or a one-off move carries on into every week after.
  `syncReminderQueue()` therefore needs the repeat fields as well as the
  others, and so does anything that calls it for an event.
- **The Calendar's week view is an hour grid on desktop** (`TaskWeekGrid.tsx`),
  Google style: pull an event's bottom edge to change its length, drag a block
  to another day or time, double-click to add an event. One save on release,
  never one per pixel. A date of a series is asked about first (`SeriesChoice.tsx`). A task has a start and an
  end like an event (`time` / `endTime`, the block it takes; `dueDate` /
  `dueTime` is the separate deadline). One with no end yet is drawn 30
  minutes tall, and pulling its edge gives it one. Phones keep the per-day list.
- **A task can have any number of work blocks** — events carrying
  `workFor: { taskId, stepId }` (`WorkLink` in `src/types/task.ts`), so a
  step can have time of its own too. A block is an ordinary event in every
  other way (drag, stretch, repeat, detach, reminders, history), which is the
  point: the calendar machinery has one copy. Made from the task editor
  ("Schedule a work block", or the calendar-plus on a step) or from any
  event's "Work block for" box, which can also make a new task. The link is
  kept honest server-side and **anything that replaces a task with a copy
  must carry its blocks**: the delete route deletes them, a removed step's
  fall back to the task (PATCH), and a reschedule or a repeating task's next
  copy takes the ones still ahead (`carryBlocks()` / `blockStillAhead()`),
  leaving past ones as the record. (The planning card's `carryOn()` does not:
  a planning slot is itself the block.)
- **`monthlyNth`** is "the 1st Tuesday", "the 2nd and 4th Wednesday", "the last
  Friday": `repeatWeekday` (0–6) and `repeatNths` (1–4, 5 = last).
  `repeatFields()` is the one place the stored repeat fields are worked out.

### The Planner — My tasks and the Calendar as one page (2026-11-24)

The redesign agreed on 2026-11-24 has seven steps; **steps 1–6 are built**:
the Planner at `/dashboard/planner` with Today, Tasks and Calendar tabs, the
rollout switch, the Today tour, and the onboarding updates for it (step 1);
the planning pop-up (step 2, below); suggestions and questions for every role
(step 3, below); brokers' daily targets and numbers (step 4a, below);
leads plus Incentives goals TTMS counts (step 4b, below); the new Tasks
tab and side-panel editor (step 5, below); and the lighter Calendar tab
(step 6, below); and game mode 2.0 (step 7): Gentle and Hard (see My tasks
above), XP for the day with its rewards, and the Today scene (below). Still
to come: the Broker dashboard. Pure rules in `src/types/planner.ts`;
browser side `src/lib/planner.ts`.

- **It reaches people a few at a time.** `appSettings/general.plannerRollout`
  (Settings → Planner, `settings.manage`) has four stages; each person's own
  switch is `preferences.planner`. `plannerState()` is the one rule — the
  sidebar, the old pages and the Planner all ask it. Read only through
  `/api/planner/rollout`, never `/api/app-settings`, because it names people:
  everybody else learns the stage and whether *they* are named.
- **It is not access.** Every tab reads the caller's own list through the same
  `/api/me/tasks` routes. Who has which page decides what is drawn.
- **The old pages are wrappers now.** The screens live in
  `src/components/tasks/MyTasksScreen.tsx` and
  `src/components/calendar/CalendarScreen.tsx` (with `embedded` for the tabs);
  `/dashboard/tasks` and `/dashboard/calendar` wrap them in `OldPlannerPage`,
  which sends a Planner user to the matching tab and shows everybody offered it
  the "Try the new Planner" banner. Going back can file an IT ticket with what
  did not work.
- **One copy of the list per page.** The Planner wraps its tabs in
  `PersonalTasksProvider`, and `usePersonalTasks()` uses that copy when there
  is one, so switching tabs reads nothing again. Only the open tab is mounted,
  so a game notice shows once.
- **Your day on the Today tab is the Calendar's own grid** (2026-12-01):
  `TaskWeekGrid` with one column (`onPhones`, `workHours`, `firstHour`), the
  editor save and the series question shared with the Calendar tab through
  `editAsk()` / `editedSeriesStart()` in `SeriesChoice.tsx`. Rows on the tab
  drag onto it in the tray's format. **Do not give it drop or stretch logic
  of its own** — a rule fixed in one copy would be missing from the other.
- **Today's 3** is `personalTasks/{uid}.todayPicks` (`PUT /api/me/tasks/today`,
  which reads each id from the caller's own list first). A pick from another
  day reads as none.
- **Quick add** (`src/types/quickAdd.ts`) reads dates, times, `!urgent`,
  `#load` and `@person` in English and Spanish, shows what it understood as
  chips, and saves through the ordinary create route. **It never reads a
  numeric date like 3/4** — the same ambiguity `parseDateInput()` refuses.
  `#` resolves through the access-checked `/api/orders/lookup`; `@` only
  against the directory the person already sees, and only an unambiguous
  match.
- **Tours** (`PlannerTour.tsx`) are drawn over the page by `data-tour`
  attributes, never change it, and are recorded per account in
  `preferences.toursSeen.<id>` at the version in `PLANNER_TOURS` — bump it to
  bring a changed tour back. Finishing ticks that tour's My journey step
  (`TOUR_TICKS`: `d2-planner-tour` for Today, `w2-leads-tour` for My leads,
  none for the pop-up).
  **Rename a `data-tour` target and change the tour the same day.**
- **The Today drawing and guide section** (`planner-today` in
  `screens/taskScreens.tsx`, the `planner-today` section of the My tasks guide)
  change with the Today tab, like every other guide.
- Spanish for all of it: `src/lib/i18n/es-planner.ts`.

**The planning pop-up (step 2).** `src/components/planner/PlanningPopup.tsx`
in the dashboard layout, rules in `src/types/dailyPlan.ts`, the day's answer
on `personalTasks/{uid}.dailyPlan` through `/api/me/planner/day`.

- **Never two pop-ups.** Planner users get this; everybody else keeps
  `PlanningPrompt`, which now asks by itself only with `auto` (the layout
  passes `plannerLoaded && !planner.on`) and still opens on purpose from the
  Calendar's "Set a time" for both.
- **It is the plan**, saved as ordinary task saves: a picked suggestion is
  created as a task dated today (with its load linked), a picked task is
  moved to today (a repeating one with `moveScope: 'this'`), each gets
  `PLAN_ITEM_MINUTES` in the next free slot, then Today's 3, then an optional
  share, then the answer. `DAILY_PLAN_CHANGED_EVENT` makes an open task store
  read itself again.
- **A task is offered as where it already is** (2026-11-30, `planSituation()`
  and `handlingsFor()` in `dailyPlan.ts`). Booked today keeps its slot, shown
  and never re-placed; left open on an earlier day is rescheduled through the
  reschedule route (default) or copied with or without its steps
  (`copyForToday()`, a one-off); planned later is moved or copied, from the
  folded Coming up list or by typing its name (`sameTitleTask()`).
  **Same task on different days** (`dayBoundGroups()`: a planning slot, or one
  title on two or more dates) is a card: old open copies are closed Done or
  Not done on their own day, never moved onto today, and "Add one for today"
  makes a planning slot through `POST /api/me/planning` — only for a group
  whose copies carry `planning`. The title only groups for drawing; it never
  links anything to the planning card.
- **Closing the day uses the same treatment**: each row is Done, Not done or
  Tomorrow, and Tomorrow is the reschedule route (today's copy stays marked
  Rescheduled, tomorrow's keeps its steps and progress). Same-task-each-day
  rows get no Tomorrow — **except the monthly planning slot, which may move to
  any day still in its own month** (`mayMoveDayBound()`, also refused past the
  month by the reschedule route; 2026-11-30). The rows are fixed when the card opens, so a closed
  one stays on it showing how it ended.
- **More than the 3** (2026-11-30): once Today's 3 is full, a tap puts a
  task in `also` — planned for today and timed like the 3, but not saved
  into `todayPicks`. **Today's 3 stays three**; do not raise
  `MAX_TODAY_PICKS` to plan a fuller day. The full editor (`TaskEditor
  layout="panel"`) opens over the pop-up for a new task or event and from
  the pencil on any task row; what it saves is saved at once, like anywhere
  else, and a task for today or with no day joins the plan. Rows from an
  earlier day offer Done / Not done in place (closed on that day, with an
  Undo). Anything saved straight away fires `DAILY_PLAN_CHANGED_EVENT` on
  the way out, even if no plan is saved.
- **Today plans too**: "Plan my day" on the Today tab fires
  `DAILY_PLAN_OPEN_EVENT`, and an on-demand open no longer needs a shift on
  record (only the automatic open does). Today also has "Add with details" /
  "Add an event" (the editor dated today), **Also today** (the rest of
  today's open tasks), and **Left open on earlier days** — Done, Not done, or
  To today through the reschedule route; same-task-each-day rows get no To
  today.
- **Snoozing is the server's count**: 15 minutes, then 5, then only "Just one
  thing" (`SNOOZE_MINUTES`). The length comes from `snoozes`, never the
  request. An orange bar counts down across every page while snoozed; after
  "Just one thing" a bar stays until Today's 3 has three.
- **It opens only on a working day** — `dueToday()` in
  `attendanceServer.ts` (exported for this): schedule, holidays, time off,
  pending included. "I'm off today" therefore always means "nothing on
  record", and says so. It waits while somebody is typing in a form.
- **Suggestions are the caller's own work and nothing wider**
  (`src/lib/plannerSuggestionsServer.ts`, `GET /api/me/planner/suggestions`):
  open top-level loads assigned to them or whose client they own, through
  existing indexes, each re-checked with `canSeeOrder()`; an admin is offered
  their own loads, not the company's. Clients gone quiet are two `count()`s
  each over `clientId + createdAt`, for at most 60 clients. Nothing is stored.
- **Every role's queues (step 3)** are `src/lib/plannerQueuesServer.ts`:
  one suggestion per queue ("Decide 2 time-off requests"), never one per
  item, and never naming whose. **Each queue is asked only behind the
  permission its own screen checks** (`orders.sendAgreement`,
  `orders.verifyRecords`, `canApplyOrderChanges()`, `orders.payments`,
  `canApproveTerms()`, `profile.decideUpdates`, `attendance.manage`), and
  access requests go through `pendingForDecider()`, the Approvals screen's
  own function. **Add a queue there behind its screen's gate, or not at
  all.** Mostly `count()`s; overdue invoices reuse the dashboard's
  `viewQuery('overdue_invoices')` so the number matches the card. HR never
  sees their own time off or correction counted. Onboarding steps are the
  person's own, in their first 90 days, through `myProgram()`.
- **Questions per role**: `questionsFor()` in `dailyPlan.ts` picks the first
  role that fits — dispatch, finance, HR, Sales Manager, admin, intern,
  broker, everybody else.
- **Sharing is the last step and the person's choice** ("Share my plan" or
  "Keep it to myself"), through `POST /api/me/plan`. The preview shows
  everything `publishDayPlan()` copies — the whole day, not only the 3 —
  and `DAY_PLAN_DISCLOSURE` names the pop-up. Change what is copied and
  change both the same day.
- **Closing the day** opens `CLOSE_DAY_BEFORE_END_MINUTES` before the shift
  ends: tick, move to the next working day, a receipt, "Plan next week" on
  Fridays (the old card's weekly kind, via `PLANNING_ASK_EVENT`).
- **The first screen is short on purpose** (2026-12-01). Shown: the role's
  own line on what Today's 3 are for (`TODAYS_THREE_WHY`, picked by
  `planRoleOf()`, the same resolver as `questionsFor()`), how the last
  working day went, the suggested 3, this week's priorities, what is already
  on today and what is late. Everything else TTMS found — role queues, loads,
  clients, day-bound cards, Coming up — is under **Show more**. A picked task
  from another day shows its handling as one line; the copy choices are behind
  **Change**. Do not unfold it again: ten groups made "Use these 3" the way to
  close the pop-up rather than a choice.
- **Each planned item has a length** (`PLAN_ITEM_LENGTHS`, default
  `PLAN_ITEM_MINUTES` or the task's own), and Today's 3 can go "In the
  afternoon" (`AFTERNOON_FROM`, remembered per browser under
  `FOCUS_PLACEMENT_KEY`). A time picked by hand is pinned and the rest are
  placed round it.
- **How recent days went** is read off the list (`recentDays()`,
  `overPlanning()` in `dailyPlan.ts`): tasks dated each past day and how they
  ended, nothing stored. Three days in a row of at least four tasks with
  under 60% finished shows a line suggesting a shorter list. It is advice,
  never a limit, and it never leaves the person's own screen.
- **A suggestion picked on the whole-day questions keeps its load and its
  `suggestionId`**, the same as on the first screen. Until 2026-12-01 only
  the title was kept.
- **The 10:00 nudge is the sixth clock** (`src/lib/plannerNudge.ts`,
  `GET /api/planner/cron/nudge`, `0 16 * * 1-5`): one line in
  `notice_tasks_{uid}` for Planner users working today with no plan, locked
  per day by `plannerNudgeRuns/{date}`. It grants nothing. The line starts
  with `PLAN_NUDGE_LEAD`, which `chatAlertCards.ts` draws as a card with a
  "Plan my day" button linking `?plan=1` — keep the two in step.
- The pop-up tour is `POPUP_TOUR` (`PLANNER_TOURS.popup`); it records seen
  but does not tick "Take the Planner tour", which is the Today tab's.
- Not built yet, on purpose: targets for roles other than brokers,
  "Not planned yet" on Team plans, and Settings for the
  pop-up's times — the times are constants in `dailyPlan.ts` for now.

**Week and month plans (2026-12-01, board cards #153 and #152).** Rules in
`src/types/periodPlan.ts`, the guided flow in
`src/components/planner/PeriodPlanFlow.tsx` (mounted in the dashboard layout
for Planner users, opened by `PERIOD_PLAN_OPEN_EVENT`), writes through
`/api/me/planner/period`.

- **Month → week → day.** A plan is up to three priorities (`MAX_PRIORITIES`)
  in the person's own words, ticked done by them. The month's are offered when
  the week is planned; the week's open ones are offered by the daily pop-up,
  at most one (`MAX_PRIORITIES_IN_SUGGESTED`) in the suggested 3, ranked by
  `WEEK_PRIORITY_RANK` — after a delivery or pickup today, ahead of the
  paperwork. A priority is not a task and nothing infers it done from the
  list. **A priority with an open task of the same title on any day is not
  offered** (2026-12-08) — that task is its work, and offering the priority
  made a second one. The flow fires `PERIOD_TASKS_MADE_EVENT` after making
  its tasks so a pop-up open underneath reads its list again.
- **Private, like the list.** `personalTasks/{uid}.periodPlans`, read with
  `GET /api/me/tasks` (no extra read), written only by the route above, in a
  transaction. Never copied into a shared day plan and read by no manager
  screen. Sharing priorities would be its own decision with its own
  disclosure.
- The flow: which period → look back (tick last time's priorities, the
  list's counts, two optional lines) → look ahead (meetings and deadlines) →
  priorities → for a week, a day and length per priority, made as ordinary
  tasks in that day's first free time. Finishing it ticks an open "Plan next
  week" / "Plan next month" slot Done. The planning slots and their card are
  unchanged: they say when to plan, this is the planning.
- Opened from the Today tab's priorities card (`data-tour="priorities"`), the
  pop-up's "no priorities this week" line, and Friday's close of the day
  (Plan next week; Plan next month on the month's last Friday).
- Plans are kept `KEEP_PLANS` (4) per kind and saved from the previous
  period to two months (weeks) or three months ahead (`periodInRange()`).

**Brokers' daily numbers (step 4a, 2026-11-25).** Rules in
`src/types/salesDay.ts`, server `src/lib/salesDayServer.ts`, screens in
`src/components/planner/SalesTargets.tsx` and
`src/components/calendar/TeamNumbers.tsx`.

- **Who sees them: the broker, their Sales Manager (`managedUids`), and
  `sales.viewAll`** — a new permission (approved 2026-11-25), admin by
  default, in no role bundle, so it widened nobody. Not the office: this is
  not Incentives, which is public. `maySee()` is the one rule. Closed to the
  browser — no rule matches `salesTargets` or `salesDays`.
- **Only people who make calls have numbers** — `hasSalesDay()`: brokers
  (no role), Sales Managers and admins (Operations, added 2026-11-30).
  Everybody else is answered `{ day: null }` and nothing is drawn, the Calls
  pill included. `sellsLoads()` is narrower and still decides role missions
  and picking up an unworked lead — an admin makes calls but is not dealt
  broker missions. The +1 buttons name one (`TAPPED_METRIC_ONE`: "+1 Cold
  call"); the plural labels stay on totals.
- **Tapped vs counted, and it says which.** Calls, emails, referrals are taps
  (`/api/me/sales-day`, ±1, never below zero). Quotes made (top-level orders
  `createdBy` the person today) and new clients added (client parties they
  own created today) are worked out on read from one `createdAt` range each,
  never stored or typed. Keep the labels saying "counts itself".
- **Standing targets are set by an admin for anybody and a Sales Manager for
  their own team, under `incentives.manage`** (`maySetTargets()`), from Team
  plans → Numbers. The broker changes one day's in the whole-day plan's
  targets step; the standing ones are untouched.
- The Today card, the "Calls n/m" pill at the foot of every page (Planner
  users who sell) and the close of day all share one answer through
  `SALES_DAY_CHANGED_EVENT`. The Today tour has a step for the card
  (`PLANNER_TOURS.today` is 2).

**Leads, and Incentives goals TTMS counts (step 4b, 2026-11-25).** Leads:
`src/types/clientSales.ts`, `src/lib/clientSalesServer.ts`, the "Sales
activity" section on a client's page (`ClientSalesCard`) and Clients → My
leads (`LeadsBoard`, `?tab=leads`). Counted goals: `GOAL_COUNTERS` in
`src/types/incentive.ts`, counted in `src/lib/incentiveCounts.ts`.

- **A lead is a client record**, and nothing about the party changed. The
  stage, next step and every logged call, email and note live beside it in
  `clientSales/{partyId}` (+ `activity`), closed to the browser — no rule.
  **Only the broker working it** (the party's owners plus `brokerUid`),
  **their Sales Manager and `sales.viewAll`** see that side; somebody who
  can open the client otherwise (dispatch, an approval) is answered
  `{ visible: false }` and sent nothing else. Same three as the daily
  numbers; `maySee()` / `seesEveryone()` from `salesDayServer.ts` are reused,
  not copied.
- **Only Found, Contacted and Quoted are stored.** Any load for the client
  reads as Quoted, a booked one as First load (`leadColumn()`); `wonAt` is
  stamped the first time a read sees it, and the board drops a won lead after
  `WON_SHOWN_DAYS`. After the first load the strip on the client page is the
  client type from `clientSnapshot.ts` — never stored, nobody moves it.
- **Logging a call or an email counts on the caller's own today's targets**
  (`tap()` in the same request). Never on the broker's: it was the caller's
  call.
- A lead's next step due today is a pop-up suggestion (`lead` kind, the
  Clients to call group) — one `brokerUid ==` query, no loads read.
- **A counted goal never replaces typed figures.** `counter` on the goal,
  chosen per goal and switchable back at any time; typed marks stay stored
  under it. The count is worked out when the month is read, never stored
  (`applyCounts()` / `effectiveMark()`), and **every route that returns
  progress must return it counted** — `getMonth()` and `recordMark()` do.
- **A correction is a mark** with `corrected: true` and a required `reason`,
  through the same route, logged in the same `events`; the card says
  "Corrected by X · TTMS counted N". `corrected: false` is "Go back to TTMS's
  count". A plain `value` on a counted goal with no correction is refused.
  Who may correct is who may record (`incentives.record`, a Sales Manager for
  their team) — no new permission.
- "Loads they created" is `createdBy` on a top-level order, the same rule as
  Quotes made on today's targets, so the day and the month agree. Adding a
  counter is a line in `GOAL_COUNTERS` and a branch in `countMonth()`;
  counter ids are stored on goals, so never rename one.
- **My leads has its own tour** (`LEADS_TOUR` in `PlannerTour.tsx`, tour id
  `leads`), the Planner's machinery reused: it starts on the first visit,
  replays from the ? beside the tabs, and waits for the board to load
  (`onLoaded`) so the board and card steps are not skipped.
- Not built, on purpose: the Broker dashboard, and a
  separate "check-ins with existing clients" target.

**The Tasks tab and the side panel (step 5, 2026-11-25).**
`src/components/planner/TasksTab.tsx`, `src/components/tasks/TaskList.tsx`,
`DayChips.tsx`, and `TaskEditor`'s `layout="panel"`.

- **Planner only.** The old My tasks page keeps `MyTasksScreen` and the
  window editor unchanged, so going back to the old pages gives back exactly
  what people knew.
- **One editor, two layouts.** The panel is the same component, fields,
  checks and save as the window — the form is built from named pieces and
  the two layouts only order them differently. **Do not fork it**: a rule
  added to one layout's copy would be missing from the other. Up front: title,
  When, Deadline, Urgent, steps (an event: title, date, where, with); the rest
  under More, which opens by itself on an item that already uses any of it.
- **No data changed.** When is `date`/`time`/`endTime`, Deadline is
  `dueDate`/`dueTime`, Urgent is `priority: 'high'` (what `!urgent` sets),
  and the List's order is the queue's `rank` through `rankQueue()`. The panel
  draws no priority box and no queue number; a task that was Low stays Low
  until somebody ticks Urgent off it, which makes it Normal.
- **Urgent is a flag, never a re-sort.** The List's order is the person's.
- **The Planner shows priority as Urgent or nothing, everywhere** (decided
  2026-11-25): the shared Board, Sticky notes, Table and focus views ask
  `useUrgentOnly()` (`src/components/tasks/UrgentOnly.tsx`), which the Tasks
  tab turns on and the old page never does. Priority sets no XP — difficulty
  does — so hiding Low costs game mode nothing. An Eisenhower-style
  "Important" tick was considered and left out for now; if it comes back it
  is a second flag, not more levels.
- **One add box** is `QuickAdd.tsx`, shared with the Today tab (`tourId`
  names its tour target; `extra` carries the colour being filtered on). The
  Board's per-column add and the notes' add tile stay.
- With game mode on the List is drawn as `TaskPath`. Focus mode is the same
  `TaskFocus`, and shares its localStorage key with My tasks.
- Tour `tasks` (`TASKS_TOUR`, five steps), no My journey tick of its own.
  Guide section `planner-tasks` with the `planner-tasks` drawing.

**The Calendar tab (step 6, 2026-11-25).** `CalendarScreen` with
`embedded` (the Planner) draws the same calendar lighter; without it (the old
`/dashboard/calendar`) nothing changed.

- **Layers** is one menu holding the same layer switches. **Settings** is a
  side panel holding three panels the side column used to carry — reminder
  delivery, `MySharedPlanPanel`, the celebration reminder rules — unchanged.
  The side column is the mini month, the tray, the chosen day,
  `PlanningPanel` and (admin, HR) upcoming celebrations. **Keep the planning
  times in the column**: moved behind Settings they went unseen, and seeing
  and setting them in a click is the panel's whole point (2026-11-30).
- **The tray** (`ScheduleTray.tsx`) lists open tasks with no time, in queue
  order, and only starts a drag in the calendar's own format
  (`TASK_DRAG_TYPE` + `OCCURRENCE_DRAG_TYPE`). The drop is the calendar's
  ordinary handler, so a repeating task still asks how far the move reaches.
  **Do not give the tray its own drop logic.** Work blocks still exist, from
  the editor, for a task that needs several sittings.
- Items open in the side-panel editor. Tour `calendar` (`CALENDAR_TOUR`),
  guide section `planner-calendar` in the Calendar guide.

**XP for the day, and its rewards (step 7, 2026-11-25).** Rules in
`src/types/taskGame.ts`; drawing in `src/components/tasks/GameRewards.tsx`
and `TaskGame.tsx`.

- **Planning, closing the day and a seller's taps pay XP**, under Gentle and
  Hard alike: `PLAN_XP` (one thing / the 3 / the whole day — planning more
  later the same day pays only the difference), `CLOSE_DAY_XP`, `TAP_XP` per
  call, email or referral **capped at `TAP_XP_CAP` a day** because they are
  self-reported, and `ALL_TARGETS_XP` once a day when every target is met.
  Each is recorded on `game.day` (reset by date) so it pays once however
  many tabs answer. Taps pay from the day's total, never per tap, so a mis-tap
  taken back takes its XP with it.
- **Paid where it is earned, in the same write.** `PATCH /api/me/planner/day`
  runs the `GameTurn` inside its own transaction; `/api/me/sales-day` and a
  call logged on a client's page call `rewardSalesDay()` after the tap,
  best-effort — a tap never fails because of the game. Closing the day also
  re-checks a seller's targets, because quotes and new clients count
  themselves without a tap. There is still no route that sets XP.
- **`GAME_MOVED_EVENT`** carries those replies to the page: the task store
  takes the new state, and `GameEventsLayer` in the dashboard layout — the
  only thing that draws them — shows the toasts over any page, above the
  pop-up. Task saves keep their own `GameFeedback`; do not route them
  through the layer as well, or every toast shows twice.
- `DAY_BADGES` (days planned, days closed, days with every target met) sit
  beside `HARD_BADGES` in `badges`; ids are stored, never rename one.
  `badgeLabel()` names either kind.
- On Today, with game mode on: `GameScene` (below), "+N XP" on each open pick (`taskXp()`, the number that will
  land), a "Done" stamp on a pick ticked on this visit, and `Confetti` when
  the third is — never on loading a day already done. The stamp says "Done"
  in every theme. The close-of-day receipt adds XP today, level and streak;
  "Close my day" now records the close before drawing it, and an empty day
  closes as skipped and earns nothing. Motion stops under
  `prefers-reduced-motion`.
- Tour `game` (`GAME_TOUR`, three steps on the Tasks tab), shown the first
  time game mode is on there and only once the Tasks tour has been seen, so
  the two never start together. No My journey tick.
- **The Today scene** (`GameScene` in `GameRewards.tsx`, drawing in
  `gameSceneArt.ts`, ported from the demo approved on 2026-11-24): each
  theme's animated picture and vehicle — truck, broom, carriage, dragonfly,
  rocket, galleon — with the level, XP, streak and today's XP over it and the
  route along the bottom: a start and one stop per pick, lit as each is
  finished, the vehicle travelling to it. That row is the "journey map". It is
  plain canvas: it stops while off screen or in a hidden tab, and draws one
  still frame under `prefers-reduced-motion`. Every colour is fixed, like the
  banner. Stop names and the route chip ("On the road · 1 of 3") are scene
  captions in `SCENE_THEMES`; nothing a button or status says changes by
  theme.
- **One unlock per theme at `UNLOCK_LEVEL` (5)** — a reefer trailer, a golden
  broom, black sails — drawn on the vehicle. `hasUnlock()` works it out from
  `levelHistory`, which survives a level-down, so it is never stored and
  never taken away. The level-up card names it the time it is reached.

**The game mode redesign (G1–G5, agreed 2026-11-29).** Game mode had no home
— its missions, badges and rules were folded under a button in the Tasks
tab's banner. Five steps: G1 home, G2 new missions (three a day — plan, work,
role — with role missions from the pop-up's suggestion engine replacing
`BROKER_SUGGESTIONS`, one swap a day, a weekly bounty, trivial tasks capped),
G3 collection (about eight cosmetic unlocks per theme, badge art, a shorter
level curve), G4 monthly chapter route maps, G5 feel (setup on switching on,
level-up reveal, flying XP, weekly recap, sounds off by default, per
computer). **G1–G5 are built — the redesign is finished.**

- **The Game mode button is in the Planner's tab bar** (`GameModeSwitch.tsx`),
  and turning it on opens Missions.
- **Missions is a fourth tab, drawn only while game mode is on**
  (`MissionsTab.tsx`); `?tab=missions` otherwise opens Today. **It is called
  Missions in every theme, with no themed word under it** (the user's
  decision). Game *content* — level titles, the unlock, scene captions — stays
  the theme's; buttons, statuses and navigation never change by theme.
- It reads nothing new and moves no rule: the game state rides on the list
  the Planner already holds, and every change goes through
  `saveGameOptions` / `create` as before. The pieces are the old folded
  panel's, exported from `TaskGame.tsx`.
- **The Tasks tab keeps its banner (`GameBar`).** G1 swapped it for a slim
  strip and the user asked for it back the same day — do not take it out
  again. Calendar gets `GameStrip` (level, XP, streak, missions left, opens
  Missions); Today gets `TodayMissions` under the scene and no strip, since
  the scene carries the level.
- The game tour (`game`, version 3) is on the Missions tab now.
- **Missions are dealt by slot (G2)** — `MissionSlot` on every `MissionDef`:
  a day gets one `plan`, one `work` and one `role`; a week one `bounty` and
  two `week`. A finished mission is replaced from its own slot, except the
  bounty (one a week). `dealSlot()` never deals one the counts already meet,
  or one action would pay twice. Retire a mission with `retired: true`, never
  by deleting it: its id may be on a live set. `added` is still counted but
  no mission asks for it — adding tasks is too easy to farm.
- **Role missions are for sellers only** (2026-11-30). Only the broker
  suggestions are good enough yet to build a daily mission on, so the `role`
  slot — and any mission counting `suggested`, `w_sugg5` included — is dealt
  only when `playsRoleMissions()` says so, which is `sellsLoads()` today.
  Everybody else gets the `focus` slot: Today's 3 missions (`picked`, bumped
  when a finished task is in that day's `todayPicks`). `GameTurn` takes
  `seller` as a required argument because any turn can deal a new day's
  missions; an open role mission already held by a non-seller is replaced in
  place (`dropRoleMissions()`), not as their swap. When another role's
  suggestions are good enough, widen `playsRoleMissions()`.
- **Trivial tasks past `TRIVIAL_MISSION_CAP` (3) a day** still earn their XP
  and keep the streak, but count toward no mission.
- **One swap a day**: `swap` on `PUT /api/me/tasks/game` → `swapMission()`.
  It deals and pays nothing, so the "no route sets XP" rule holds.
- **Role missions count tasks made from suggestions.** A task from a planning
  suggestion carries `suggestionId: roleSuggestionId(kind)` (`plan_` + the
  kind, lowercased) — the pop-up and Missions → Side missions both set it —
  and `isSuggestionId()` is what the task routes accept. That widened the
  suggestion bonus (+15) to the pop-up's suggested tasks, on purpose. The id
  names the kind of work, never the record.
- Side missions read `GET /api/me/planner/suggestions` once when the tab
  opens, never on a timer. Brokers and Sales Managers still get the
  hand-written `BROKER_SUGGESTIONS` under "More ideas for brokers".
- **The level curve is shorter (G3)** — level 5 in about a week, 30 in a
  little over a year. **Every threshold is at or below the old one**, so the
  retune only ever moved people up; keep that true of any later one. A state
  from before carries no `curve`; its first turn fills in `levelHistory` and
  says so once (`catchUpCurve()`, `CURVE_VERSION`). **Hard keeps level-downs**
  from penalties, "like real life"; Gentle keeps its floor.
- **The collection (G3)** is eight things for the Today scene, one every few
  levels (`COSMETICS`): a flag, the vehicle's own unlock at level 5, a trail,
  a burst at each stop, shooting stars, a companion, stop lights and a glow.
  Same kinds in every theme, named and coloured by it (`extras` / `look` in
  `SCENE_THEMES`). Worked out from `reachedLevel()` — never stored, never
  taken away by a level-down. `cosmeticsOff` hides one; that option moves no
  XP. The extras sit on each vehicle through `anchor()` in
  `gameSceneArt.ts`: change a vehicle's position and change its anchor.
- **Milestone badges** (`MILESTONE_BADGES`: tasks, missions, longest streak)
  count totals the state already kept, so they arrived for existing players
  on their next turn. Medals are `BadgeMedal` in `BadgeArt.tsx`; the metal is
  the badge's rank in its family. Badge ids are stored — never rename one.
- **Chapters are monthly (G4)** — `src/types/gameChapters.ts`, drawn by
  `ChapterMap.tsx` at the top of Missions. Each office month is a route of
  `CHAPTER_STOPS` stops named by the theme; XP **gained** that month walks it
  (`walkChapter()`, called from `award()`), and the last stop pays
  `CHAPTER_BONUS_XP` once and records the month in `chaptersDone`. A penalty
  never walks anybody back. The bonus is awarded with `walks = false` so it
  cannot move the chapter it pays for. Like all XP it moves only as a side
  effect of a save — no route sets the chapter.
- **The feel (G5).** Turning game mode on from the Planner opens
  `GameSetup` over Missions (theme, Gentle or Hard, sounds); every choice is
  the ordinary options save, so Hard still waits for the next working day.
  `GameFeedback` plays one sound per batch of events and flies the XP gained
  up the screen; the level-up card is a reveal with confetti. **Sounds are
  per computer** (`src/lib/gameSounds.ts`, localStorage, off by default) —
  never put the switch on the account: on at home is not on in the office.
  They are synthesised with Web Audio; no files. `WeeklyRecap` draws
  `lastWeek`, which `ensureWeek()` closes on the first turn of a new week;
  it shows only when that is the week just gone, until closed (per
  browser). Everything that moves stops under `prefers-reduced-motion`.

### Shipper and consignee addresses — never an address on its own (2026-11-06)

A pickup or delivery address always belongs to the shipper or consignee at
that stop. A party has its main `address` plus `addresses` (a list, each with
an id and a label); `src/types/partyAddress.ts` holds the matching and the
list rules, `StopPartyFields` is the one block every order form uses for
who-and-where, and `linkStopAddresses()` adds a newly typed address to its
party before the order saves — a failure stops the save. Typing an address
with no party picked suggests who is there, from the parties the form already
loaded. See "A party's addresses" in the Schema Guide.

- **The order still keeps its own copy** of the address, for the driver
  phone's reason. Never make it read the party's address live.
- `POST /api/parties/{id}/addresses` (add) is open to anybody who may *use*
  the party, an approval included — wider than editing it, on purpose, or a
  broker using someone else's shipper could not save the order. `PUT` (edit,
  remove) is a strict party edit.
- `defaultOrigin` / `defaultDest` are folded in by `savedLocations()` and
  cleared on the list's first save. Do not write new code against them.
- **Addresses can be abroad** (2026-11-12): US, Canada, Mexico, Guatemala,
  El Salvador, Honduras, Costa Rica, Nicaragua, Panamá —
  `src/types/addressCountry.ts` is the one list. No country, or `USA`, reads
  as the US, so nothing needed a backfill. `state` is a code for US/Canada and
  the name elsewhere (`regionIsCode()`). The country is written after an
  address only when it is not the US (`withCountry()`), so US paperwork and the
  Google lane cache keys are unchanged. Two places are different addresses in
  different countries (`sameAddress()`). The free mileage estimate refuses a
  foreign leg (`outside_us`) instead of reading its postal code as a US ZIP;
  Google Routes handles them. Central America's postal code is optional
  (`postalRequired`), including in `orderReadiness()`. The time zone badge
  places a Mexican stop by state, then by city in the border municipalities
  that kept US daylight saving and in Bahía de Banderas (`MX_CITY_ZONE` in
  `src/lib/timeZones.ts`).
- **An incomplete address is a warning, never a refusal**
  (`incompleteAddressWarning()`, 2026-11-12): the order forms ask through
  TTMS's own dialog (`useIncompleteAddressPrompt()`, not the browser's
  `confirm()`) and save on "Save anyway".

### Client contacts, billing and client type (2026-11-11)

Every party has `contacts` beyond its main contact — title, email, phone,
the addresses they work at, and four ticks: decision maker, **signs the SA**,
billing, load updates (`Contact` in `src/types/party.ts`, edited in
`PartyContactsCard`). A client also has `paymentTerms`, `creditClient`,
`billingNotes` and `updatePrefs`. The server cleans all of them in
`updatePartyAsCaller()`.

- **Who gets the SA is `saContactIndex()`** — the contact ticked "Signs the
  SA", else the first *imported* contact (no `id`) with an email, else the
  main email. `clientContactOf()`, the review's "update the client" path and
  the BOL's party address all read it. Contacts added from the card always
  carry an `id`, so adding a Finance person never moves the SA by accident.
  Do not go back to "first contact with an email".
- **`creditClient` is admin and finance only** (`orders.payments`), checked
  on the server.
- **Client type is worked out when read, never stored**
  (`src/types/clientSnapshot.ts`, `GET /api/parties/{id}/snapshot`): prospect,
  new, potentially recurrent, recurrent, occasional, dormant, with the
  thresholds as named constants. The route reads one document per order of
  that client (an equality query, so it needs no index). It counts loads the
  caller cannot open, but returns only totals, never a load.
- `toVisibleParty()` lists every field the browser receives. **A new party
  field must be added there** or no screen will see it — `contacts` and the
  phone regions were missing until this change.
- On the order: `loadType`, `quoteDate`, `clientBudget` (General). The
  budget is never printed on anything that leaves the company.

### 3rd-party providers — a directory everybody reads (2026-11-06)

`/dashboard/providers`: lumpers, forklifts, cranes, rigging crews, pilot cars
and the rest — services, location, contacts, prices, and every payment TTL
makes them with its receipts. `src/types/provider.ts` (the policy),
`src/lib/providersServer.ts`, `/api/providers`; `providers` in the Schema
Guide. Picked on an order under Loading and Unloading (`ProviderPicker`,
stored as `providerId` / `providerName` on `loadingHelp` / `unloadingHelp`).

- **No ownership.** Everybody signed in reads all of them; `orders.view`
  (everybody but interns) adds, edits and records payments; `orders.payments`
  voids one. Closed to the browser — no Firestore rule and no storage rule
  match `providers` or `provider-receipts/`, so nothing needs deploying.
- **Payments are append-only.** A void keeps the record with who and why.
  Do not add a delete.
- **The provider link is never printed** and is left out of
  `bolFingerprint()`, so choosing one holds no SA and raises no BOL banner.
  Keep it out of every fingerprint.

### Quote calculator — a scratch pad, priced from an admin's rate card

`/dashboard/quote-calculator`, and the same component over the order form from
a button in Price and Terms (new and edit). Distance from two ZIPs or typed,
freight in any unit, a fit check against each truck, then price, driver pay,
broker fee and a uShip column. Pure maths in `src/types/quoteRates.ts`; the
rate card is `appSettings/quoteRates`, edited in Settings → Quote rates under
`quoteRates.manage` (admin only by default). See the Schema Guide.

- **Nothing it works out is stored.** "Apply to order" fills Total Tariff and
  Broker Fee in the form, and the broker saves the order as usual — so the
  change log and every order-write rule apply unchanged.
- **The ZIP lookup is never `manual`.** Under Google Routes a new lane waits
  for the "Look up with Google" button, exactly as on the order form. Do not
  make typing a ZIP reach Google.
- **Rates are the client's price; the market figures are carrier pay.** DAT's
  weekly national averages are typed in by hand — there is no free feed — and
  are only ever compared with driver pay. Do not turn them into a price.
- The dialog is portalled to `<body>`: inside the order `<form>`, Enter in any
  calculator box would save the order.

### Request SA — a quote's next step is a request to dispatch

The button after a quote reads **Request SA**, not "→ Booked". It opens an
`saRequests/{orderId}` (see the Schema Guide and `src/types/saRequest.ts`),
moves the order to the stored status `booked`, and puts admin and dispatch
into the load's discussion room with a line saying so. They work it from the
order — `SaRequestPanel`: facts TTMS checks (fields via `orderReadiness()`,
insurance date, FMCSA concerns, a carrier phone that differs from FMCSA's)
beside `SA_REVIEW_CHECKS` a person ticks — then send the SA, then mark it done.
Every reviewer sees every tick and who closed it; Approvals lists them.

- **`orderReadiness()` is the one definition of "complete"** for the SA and
  the BOL: the quote checklist, the quote PDF's "still need" list, the request
  guard and the review all read it. Add a line to either PDF, add it there.
- **The review gate is in the send route**, not only the button: an open
  request with unticked items makes `send-shipper-agreement` answer 409.
- **Request SA again** (2026-11-10): past the quote, a broker can ask again
  when no review is open — after dispatch sent an update back, or on a load
  that never had one (a signature from an uploaded copy has no link for a
  change to hold). It moves no status; only cancelled and completed refuse.
- **No SA goes out without a review** (2026-11-12). "Send for Client
  Signature" on Client Confirmation opens one (`POST sa-request` with
  `start`, admin and dispatch only, `byReviewer: true`) and tells the load's
  owners in its room; it no longer emails anything. The send route refuses a
  first link with no open or sent review, and any non-resend with an SA field
  missing. A resend of a link already out is unchanged.
- **Sent back means a list, not just a note** (2026-11-12). `saFixList()` in
  `src/types/saRequest.ts` is the one definition: what TTMS finds wrong now
  (empty SA fields, ticks the files refuse, accessorial and provider gaps)
  plus the items the reviewer marked (`returnedChecks`). The broker sees it in
  the review with Fix links, gets it as a line in the load's room — chat only,
  no email — and so does **every owner of the load** (`assignedToUids` plus
  the members of its work groups), brought into the room first; they also
  get the line when dispatch starts a review. The broker has Request SA again there — on a Quote too, since a first
  request sent back un-books the load. An update (`changed`) sent back does
  **not** un-book it.
- **Two ticks are decided by the order, like the license**: Payment terms
  needs a client payment method, Loading and unloading needs both ends
  answered (`checkBlockedBy()`, facts from `saGateFactsFor()`).
- **The signing link is posted in the load's room** on purpose (asked for);
  a signature records IP and device, so a staff member signing from it would
  not pass for the client.
- The e-signature now also records the signer's device. Same rule as the
  rest of that route: a legal audit trail — do not drop the fields.

### Request Carrier Agreement — the same review, for the carrier

**On screen, on the PDF and on the signing page it is called the Dispatch
Sheet**; the emails to the carrier still say "Rate Confirmation" (renamed 2026-10-13 from "Carrier Agreement (CA/RateCon)" /
"Rate Confirmation"); its buttons and the versions list still say "Rate Con"
(`AGREEMENT_BUTTON`), and its chat notices "Rate confirmation"
(`agreementSentAlert()`). The code and the stored values keep the old names —
`carrier_agreement`, `signed_ca`, `caRequests`, `ca-request` — because live
tokens, files and requests carry them; renaming those is a migration.

The Carrier Agreement (rate confirmation) has the SA's whole review: a broker
asks from the Carrier section, admin and dispatch work a carrier checklist
(`CA_REVIEW_CHECKS` in `src/types/saRequest.ts`), send it from the review,
mark it done, and every round is kept in its own verification record.
`caRequests/{orderId}` beside `saRequests/{orderId}`; every helper takes the
`party` (`client` | `carrier`) it is for, and both request routes are one
module, `src/lib/agreementRequestRoutes.ts`. **No Rate Con goes out without a
review either** (2026-11-16): the Dispatch Sheet box has no direct send — admin
and dispatch get "Send for Carrier Signature", which opens the review (`start`,
now accepted for either party), and a broker gets Request Rate Con in the same
spot. `send-agreement` refuses a first link to the current carrier with no
open or sent review; a resend to the same carrier is unchanged. **The carrier checks live only on
the carrier's review now** — the SA review is about the client. Asking for the
carrier's moves no status, and its send still waits on
`clientSignatureSatisfied()`.

The hand-signed side matches the client's too: a `signed_ca` file slot in the
Carrier section and on Documents, a confirmation email to the carrier
(`signed-sa-confirmation` with `party: 'carrier'`), and **Carrier Signed by
hand only once a `signed_ca` file is on the load** — enforced in
`updateOrderAsCaller()`, the same as Client Signed.

### Services the carrier arranges — priced on the carrier's side (2026-12-11)

A pilot car, police escort or permit the **carrier** books is paid to the carrier
inside carrier pay. Each such `serviceCharges` line carries `carrierAmount`
beside the client's `amount` (they may differ). Rules in `src/types/order.ts`
(`carrierFreightPay()`, `carrierChargeLines()`, `carrierAllInclusiveNote()`).

- **`carrierPay` stays the carrier's whole pay.** The form types the carrier's
  Freight Transportation and saves `carrierPayOf()`; the Total Tariff is that
  freight + fee + the client's service prices, so the SA did not change.
  Anything that splits carrier pay against the rate must use
  `carrierFreightPay()`, or a carrier-arranged service is counted twice.
- **The Dispatch Sheet breaks pay down only when `carrierPayBreakdown`** is
  ticked; otherwise one total and a note naming the services it covers. Only
  the carrier's own figures, never the client's price.
- **What TTL keeps on such a service is broker fee** (the office's rule,
  2026-12-11): the client's price less the carrier's (`serviceMargin()`).
  `brokerFee` on the order is the **whole** fee, that included, so every
  reader of it needed no change. The Total Tariff is therefore freight +
  (broker fee − margin) + the client's service prices — the margin is
  already inside the service's price. The forms hold the fee *less* the
  margin as state (`brokerFeeBase()` on load, `brokerFeeOf()` on save) and
  the Broker Fee box shows and takes the whole fee, so raising a service's
  price raises the fee with it. The carrier never sees any of this.
- **The complex-terms balance** (`ComplexBalance.tsx`) checks the client's
  parts against the price before fees, the carrier against carrier pay, and
  TTL against the broker fee plus what it pays on for services it
  arranges (`brokerServiceShares()`). Fees TTL or the carrier absorb
  (`absorbedFees()`) are shown, never counted as an imbalance.
- **Fingerprints hash labels as first written** (`fingerprintLabel()`). Renaming
  a stored accessorial's label means a line in `FINGERPRINTED_LABEL`, or every
  sent SA pricing it is held and every BOL printing it reads as outdated.

### Carrier vetting records — proof the carrier was checked (2026-10-28)

Since *Montgomery v. Caribe Transport II* (Supreme Court, 2026-05-14) a broker
can be sued under state law for negligently choosing a carrier. A vetting
record (`carrierVettings`, `src/types/carrierVetting.ts`) is the evidence:
FMCSA asked **live** at the moment of hiring, the carrier's details and
insurance, copies of the SaferWeb page and the certificate, and every review
check with who confirmed it. The Carrier Selection File PDF prints one.

- **Taken after every Dispatch Sheet email**, best-effort; a failure posts in
  the load's room asking for one by hand. Anything new that hires a carrier
  another way should take one too (`takeCarrierVetting()`).
- **Evidence is append-only.** No route updates or deletes a record or its
  files; do not add one. A correction is a new record.
- **`hash` must keep matching.** It is taken over the record exactly as
  stored (`vettingHashInput()`). Adding a field to new records is fine;
  rewriting old ones — even a "harmless" backfill — breaks their hash and
  the PDF will say the record was altered.
- **Every PDF handed out is kept**, byte for byte, in the record's `prints`
  before the download is answered — no copy leaves TTMS unrecorded. Keep the
  save ahead of the response.
- **The PDF prints only what the record holds.** Never fill it from the live
  carrier or a current FMCSA answer: it is what we knew then.

### Change orders — editing a load after its paperwork went out

Two halves, both 2026-10-19. See `changeOrders` in the Schema Guide.

- **The Dispatch Sheet is held like the SA.** A save that changes anything
  the sheet prints holds the carrier's newest live link, clears a carrier
  e-signature that no longer matches, and reopens the carrier review with
  `reason: 'changed'` (`planCarrierHold()`, `src/lib/carrierAgreements.ts`,
  same batch as the save). Before this, a carrier could sign a pay the load
  no longer carried. The driver is deliberately not part of the fingerprint.
  A carrier swap also opens the review and says so in the room.
- **A broker's edit to sent paperwork is a change order, not a save.**
  Without `orders.applyChanges` (admin and dispatch — this widened dispatch),
  `updateOrderAsCaller()` refuses such a save with `ChangeOrderNeeded`;
  `saveOrderPatch()` in `src/lib/orders.ts` asks for a reason through
  `ChangeOrderPrompt` (dashboard layout) and files the same patch. Doing it
  at that one door is why no edit screen knows about change orders —
  **keep every order edit going through `saveOrderPatch()`**.
- **Approval is an ordinary save as the approver**, so both holds and the
  change log happen exactly as if dispatch had typed it. It refuses when a
  field in the patch has moved since (`base`), rather than quietly undoing
  somebody's newer edit.
- `canApplyOrderChanges()` also reads the role bundle, because a
  dispatcher's mirrored permission list gains the key only at their next
  sign-in. Drop that once everybody has signed in or the sync has run.
- Only e-signature links count as "sent". An SA or sheet signed on paper
  with no link out does not trigger a change order.

### Terms and conditions — general, per load, approved by an admin

The SA and the Dispatch Sheet each have general terms (Settings → Agreement
terms, `appSettings/agreementTerms`) and a load can have its own
(`clientTerms` / `carrierTerms` on the order, from the Terms and Conditions
card on the order — **that load only**). See `src/types/agreementTerms.ts` and
`termsChangeRequests` in the Schema Guide.

- **`agreementTerms.manage` proposes; `agreementTerms.approve` (admin) decides.**
  A dispatcher's save files a `termsChangeRequest` and changes nothing; an
  admin's applies at once. `src/lib/termsChangeServer.ts` is the only writer of
  either, and the order fields are `SERVER_KEPT_FIELDS` in `orderWrites.ts` —
  keep them there, or an ordinary order edit skips the approval.
- **Every send reads `termsForOrder()`**, never the setting directly, and
  copies the result onto the link as `termsText`. Carrier links carry it since
  2026-10-19; older ones fall back to `DEFAULT_CARRIER_TERMS`, so editing that
  constant rewrites what old Dispatch Sheets say.
- A load's own client terms are the SA's `terms` fingerprint section, left out
  of the hash when empty so no live link reads as changed.

### The BOL — generated on the second signature, sent by a person

Generating a BOL (`orders.bol`) is in the broker baseline since 2026-10-14,
so everybody but interns has it — **limited to loads they can see**:
`POST /api/orders/{id}/bol` runs `getVisibleOrder()` after the permission.
Drop that check and any broker can draw any load's BOL by naming its id.

When both sides have signed, TTMS generates the BOL and opens a
`bolRequests/{orderId}` for admin and dispatch to choose recipients and send
it — see `src/types/bolRequest.ts`. Anything new that records a signature
calls `openBolRequestIfSigned()` after it, swallowed: a signature must never
fail because of the BOL.

**A BOL is never drawn with a blank where a required field goes** (2026-11-09).
`generateBol()` refuses with `BolNotReady` while `bolBlockers()` in
`src/types/orderReadiness.ts` lists anything — the BOL column plus the SA
lines the BOL also prints. Every path obeys it: the button (409 with the
list, shown in red on the BOL card with links that outline the fields on the
edit screen via `?missing=`), sending a BOL never drawn, and the automatic
one on the second signature, which still opens the request and tells the
load's room what to fill in.

**The BOL prints no rates.** It is emailed to every party on the load; the
rates are on the agreements, each to its own party. (The declared value it
prints is the goods' worth, summed from the freight lines' `value`.)

It is TTMS's own card layout (`src/lib/bol-pdf.tsx`) carrying what the
office's paper Straight Bill of Lading asked for: truck and trailer number,
freight charge terms and a 3rd-party bill-to, and the trailer-loaded /
freight-counted boxes (typed in the Bill of Lading card on the order,
`BolDetailsFields`), plus handling units and hazmat per freight line. Any of
them left unset prints as an empty box for a pen. None is on the client's
load confirmation, so editing them never holds an SA.

**Nothing redraws a BOL behind anybody's back** (2026-10-29). It is drawn
when both sides have signed and when somebody presses Generate/Regenerate —
never on a save. Each BOL stores `bolFingerprint` (what it printed); the
order page compares it with the load through `bolOutdated()` and shows a
banner saying it needs regenerating. `bolFingerprint()` in
`src/types/bolRequest.ts` must list every field `bolBuffer()` prints, or
changing that field will not raise the banner. Regenerating keeps the one
it replaces (`orders/{id}/bolVersions`, "Earlier BOLs").
### The driver's link and payments — what Completed waits on (2026-10-29)

A page the driver opens from a text or email (`/driver/[token]`, English or
Spanish) to tap Arrived at pickup, Picked up, In transit, Arrived at delivery
and Delivered, add pictures, send their location (a Google Maps link on the
load and in its room), and say they were paid. Made, copied, emailed and
switched off from the Carrier section (`DriverLinkCard`). Types in
`src/types/driverLink.ts`, server in `src/lib/driverLinksServer.ts`;
`driverLinks` in the Schema Guide.

- **Opened with the driver's phone**, the signing link's speed bump
  (`hasSignAccess()` reused, its own cookies). One live link per load: a new
  one revokes the old, and a carrier change kills it.
- **Steps move the status forward only, and only from Carrier Signed up**
  (`stepStatus()`): a driver's tap is not a rate confirmation. Picked up
  and Delivered each need a picture (`STEP_PHOTO`, refused server-side
  without one), filed as a `proof` load photo at that stop — usually the
  signed BOL. The page's picture buttons open the phone camera
  (`capture`) beside a pick-from-gallery one. Every write carries a
  change-log entry with `via: 'driver'`.
- **Completed waits on payment.** `paymentMarks` (`src/types/orderPayment.ts`)
  — client paid and driver paid, or on COD client-paid-the-driver and broker
  paid. `paymentsMissing()` is the one definition; `updateOrderAsCaller()`
  refuses `completed` without it and `settlementStatus()` moves a delivered
  load there by itself. **Paying the driver always needs a proof file**,
  whoever records it. Staff record under `orders.payments` (admin, finance —
  this widened finance). `driverProgress`, `driverLocation`, `paymentMarks`
  are `SERVER_KEPT_FIELDS`.
- COD is read from the order (`isCodLoad()`): Customer Pays Carrier in
  complex terms, or "COD" in the Carrier Pay Terms name.

### Post to DAT — the WhatsApp template, as a request on the load (2026-12-04)

Brokers used to type a twelve-line template into a WhatsApp group and send it
all again to change one number. Now a **Post to DAT** card in the load's
Carrier section (`DatPostCard`) fills the template in from the load
(`draftFromOrder()`); dispatch works it from the card or the "DAT posts" block
on Approvals, which counts toward the nav badge. Rules in
`src/types/datPost.ts`, server in `src/lib/datPostsServer.ts`; `datPosts` in
the Schema Guide.

- **TTMS never posts to DAT itself.** That is DAT's paid API and a contract.
  Dispatch pastes from the copy sheet ("Copy and next" walks the lines in
  DAT's order; numbers copy bare, days as MM/DD on purpose — DAT's format) and
  presses Posted. If API access arrives, `asked` is what would be sent.
- **Two copies: `asked` and `live`.** An update is a new `asked`, and
  `changedFields()` between them is all dispatch is shown. The quick
  +$250/+$500/+$1,000 are the same update with only the rate moved.
- **Rate/Trip, Reference ID and the extension are required** (the office's
  call, 2026-12-04; `blockingGaps()`). The rate starts as the quote's
  `carrierPay` — never `agreedRate`, which would advertise our margin — and
  is typed when there is none. The Reference ID is the broker's choice (name
  or initials): never guessed, remembered from their last post. The comments
  always start with "EXT nnn", from their profile's extension.
- **Asks: `orders.view`. Answers: `orders.sendAgreement`** (admin and
  dispatch). No new permission, so nobody was widened. Both are checked in the
  route, not only on the buttons.
- **"Covered", "pickup passed" and "still needed?" are worked out on read**,
  never stored or scheduled — no clock, and no carrier-assigning route has to
  know about DAT. Keep it that way.
- Every step writes an order change-log entry and a line in the load's room;
  asking brings admin and dispatch into the room, like an SA request. The
  order's `datPost` mirror (the "On DAT" tag) is server-kept.
- "Copy for WhatsApp" prints the old template word for word, while people move
  over. Spanish in `src/lib/i18n/es-dat.ts`.

### Signed copies and BATS imports — verified, then recorded

A signed SA or Carrier Agreement made somewhere other than TTMS's link — the
BATS e-signed PDFs of imported loads, a scan of paper — is uploaded into the
Signed SA / Signed Carrier Agreement slot by **anybody who can open the load**,
and counts for **nothing** until somebody with `orders.verifyRecords` (admin
and dispatch; added 2026-10-28, widening dispatch) has opened it and approved
it. Types and the whole flow in `src/types/signatureRecord.ts`.

- **Every signed upload arrives `review: 'pending'`** (`POST /files`), and the
  uploader's admin and dispatch are brought into the load's room and told.
  A file from before reviews has no `review` and reads as approved
  (`reviewOf()`); `PATCH /files/{id}` refuses re-kinding into or out of a
  signed slot, which is what keeps that absence from being manufactured.
- **TTMS reads the signature block off a PDF on its own server**
  (`src/lib/signatureReader.ts`, pdf.js via `unpdf`, in
  `serverExternalPackages`). Nothing is sent anywhere — same reasoning as the
  glossary not being a translation service. It knows the BATS SA ("Digital
  Signature Certificate"), the BATS dispatch sheet ("Carrier Acceptance and
  Signature") and TTMS's own signed PDF, and the printed order number, which
  the review compares with the load. A scan yields nothing and is typed by
  hand. **A reading is never a record**: it only pre-fills the form.
- **Approval is the only write of the signature**:
  `POST /api/orders/{id}/files/{fileId}/signature` (`save` by anybody who can
  open the load while pending; `approve`/`reject` by `orders.verifyRecords`)
  writes `clientSignatureRecord` / `carrierSignatureRecord` and its mirror
  flag in one transaction with the change-log entry. Both are server-kept in
  `orderWrites.ts`. **They are deliberately not `shipperSignedAt` & co.** —
  those are the e-signature audit trail TTMS captured itself; a recorded
  signature is what a person read off somebody else's paperwork, and every
  screen says "recorded from a signed copy". If the party already e-signed,
  approval files the copy and leaves the e-signature as the record.
- **A recorded client signature satisfies `clientSignatureSatisfied()`**, so
  it opens the carrier agreement like an e-signature or a waiver. Only a
  verified copy is attached to the acceptance email, and only somebody who
  verifies may remove a verified copy — which removes the signature recorded
  from it.
- **The dashboard's unsigned count excludes recorded signatures** through
  `clientSignatureRecorded` / `carrierSignatureRecorded == false`, the same
  mirror trick as `signatureWaived`: every order must carry both, which
  `createOrderAsCaller()`, both importers and
  `scripts/backfill-record-import.js` see to. Until that script has run the
  card reads 0.
- **The "Record import" label** is `recordImport: true` on an order, set by
  both importers and by the backfill on every order with a `batsId`, and
  shown on the load and the orders list. Only `orders.verifyRecords` takes it
  off or puts it back (`POST /api/orders/{id}/record-import`, logged).
  Importers `PRESERVE` it and the records, so a re-import never relabels a
  load or drops a signature.
- **A Carrier Agreement is verified only on a load with a carrier** — the
  approve route answers 409 without `carrierId`, and so does Carrier Signed by
  hand. BATS loads have none, so the review window's first step
  (`SignedCopyCarrierStep.tsx`) reads the carrier and driver off the dispatch
  sheet (`detected.carrier`; the sheet prints no MC or DOT), lists matching
  carriers already in TTMS (`GET /files/{id}/carrier`, by MC/DOT, else a
  `nameKey` prefix), and only when none match asks FMCSA by name
  (`searchCarriersByName()`, QCMobile `/name/`). Picking one opens Add Carrier
  with that DOT already looked up, so the usual FMCSA check and its "already
  in TTMS" test run. Linking is the ordinary order save. Like every FMCSA call
  it fails from the Guatemala office (FMCSA blocks non-US addresses) and works
  on the live site.
- **A refusal reaches the uploader**: they are brought into the load's room and
  the line names them; their Approvals list shows the reason. A verifier's own
  fresh upload opens with the "I opened this file" box ticked — one click.
- The queue is the "Signed copies to verify" block on Approvals
  (`GET /api/signed-documents`, single-field queries, every row re-checked
  with `canSeeOrder()`), and it counts toward the nav badge.

### Clock changes and US time zones — worked out in the browser (2026-11-10)

A banner on the dashboard for the week before and after a clock change, and a
permanent, folded "US time zones" section at its foot (meant for the Broker
Dashboard when it exists): a US map coloured by time zone with each zone's gap
to the reader, and a time converter. Rules in `src/types/clockChange.ts`,
pieces in `src/components/timeZones/`, the two dashboard parts in
`src/components/dashboard/ClockChangeBanner.tsx` and `TimeZonesSection.tsx`.

- **Nothing is hard-coded about when clocks change.** The dates come from the
  browser's own time zone data (`Intl`), one day at a time. If a country
  changes its rules, the next browser update carries it. Do not replace this
  with a table of dates.
- **Every gap is measured from the reader**, in their zone: a city picked on
  My profile (`preferences.timeZone`, see `src/lib/useMyTimeZone.ts`), else the
  computer's. Guatemala and Chiapas (Mexico City time, no DST since 2022) see
  the US changes only; the UK also sees its own, on different Sundays.
- **It is a reminder, not a clock.** No cron, no read, no write except the
  picked zone. Closing, snoozing and folding are per browser (localStorage),
  like the birthday banner. Attendance, celebrations and task reminders stay
  on office time whatever anybody picks.
- **The map has a Live time view** (2026-12-01), switched above it and
  remembered per browser: every zone's clock ticking, from the computer's
  clock and `Intl` (`wallClock()`, `useNow()`, which stops in a hidden tab).
  Still no read. "Use this computer's time" on the dashboard section measures
  from the detected zone over the profile pick, per browser; the pick and the
  banner are untouched.
- The map is `src/lib/data/usStates.json` (US Census shapes via us-atlas,
  public domain, ~100 KB), fetched only when a map is on screen. How it was
  made is in the header of `UsTimeZoneMap.tsx`. Split states are coloured by
  their majority zone, and the map says so.

### Learn English — underlines that never touch the page

A per-browser switch at the foot of the sidebar (`LearnContext`) that underlines
words from a hand-written glossary (`src/types/glossary.ts`, ~160 terms, Spanish
beside each) and shows a meaning card on hover, tap or selection.
`/dashboard/words` is the person's own list, stored in `vocabulary/{uid}`
through `/api/me/words` — see the Schema Guide.

**`LearnLayer` never changes the DOM, and must not start to.** Wrapping a word
in a `<span>` splits a text node React owns: React then updates a node that is
no longer on screen, and throws when it later removes it. The underline is the
CSS Custom Highlight API (`::highlight(ttms-learn)` in `globals.css`) and the
hover test is `caretPositionFromPoint` against the same Ranges. Mark anything
that should not be underlined with `data-learn-skip`.

**The glossary is deliberately not a translation service.** Machine
translation gets freight words wrong ("consignee", "lane"), costs money, and
would send whatever was on screen — rates, client names — to a third party. If
sentence translation is ever added, it is an admin setting that defaults to
off, chosen server-side, like lane distances.

### Spanish — the English stays, the Spanish is added

A per-person switch at the foot of the sidebar (`SpanishContext`, saved as
`preferences.spanish` like the theme). English remains the app's language;
with the switch on, headings and paragraphs get a Spanish line under them
(`<Bi>` / `<Es>` in `src/components/spanish/Es.tsx`, one teal-italic style
everywhere so the Spanish reads as its own layer) and small things — buttons,
tabs, column headings, badges, dropdowns, placeholders — get a Spanish bubble
on hover, drawn by `SpanishTips`. No second line on small things: it breaks
buttons and tables.

The bubble **reads what is on screen** and looks it up, so it needs no tagging
and covers text built at run time (`{saving ? 'Saving…' : 'Save'}`, a status
from a stored value). `data-es="…"` is only for when the visible text is not
the dictionary key. The lookup falls back to lower case, for CSS-uppercased
headings and stored lowercase statuses.

- **The Spanish is hand-written in `src/lib/i18n/es.ts` (plus `es-more.ts`, the
  text that lives in code rather than markup — merged in, `es.ts` wins), keyed
  by the English as shown.** Rewording English drops its Spanish until the entry is reworded
  too. Never a translation service, for the glossary's reason.
- **Address the reader as `tú`, never `usted`** — the office's choice
  (2026-11-05). Buttons stay infinitives ("Guardar").
- **Only the app's own words.** Names, notes, chat — anything somebody typed —
  is never translated. Nor are PDFs or emails that leave the company.
- The dictionary is a dynamic import, downloaded only with the switch on.
- Covers everything under `src/app/dashboard`, `src/components` and
  `src/context` as of 2026-11-05. Not the login page, `sign/[token]` or
  `driver/[token]` — those are outside the switch (the driver page has its own
  English/Spanish strings). Text built at run time from pieces (`Showing
  ${n}…`) has no Spanish unless someone added an `<Es>` for it by hand.
- **New UI text should be wrapped as it is written, with its entry added** —
  `<Bi>` for a heading or sentence, `data-es` for a button or label. Text
  left unwrapped simply shows no Spanish.

### Change history — the IT account's record of every change

`/dashboard/changes` lists every commit to this repo, searchable by word, by
type and by date range, for **`it@totaltransportlogistics.us` only** — an
address test (`canSeeChangelog()` in `src/types/changelog.ts`), deliberately
not a permission, so it cannot be granted from Settings. Served whole by
`GET /api/changelog`; it costs no Firestore reads.

- **The record is `src/lib/data/changelog.json`, a committed file.**
  `scripts/update-changelog.js` runs as `prebuild`, so every `npm run build`
  adds any commit it has not seen. It only ever adds: Vercel clones about ten
  commits deep, and a file rebuilt from that would shrink on every deploy.
- So **after a commit, the next local build leaves that file modified.**
  That is expected; commit it with the next change. Vercel adds the newest
  commits to its own copy at build time either way.
- The type (New, Change, Fix, Security, Maintenance) is guessed from the
  commit title by `changeTypeOf()` at read time, not stored. Commit titles are
  what the page shows — write them as plain sentences, as now.

### IT support — tickets only the IT account reads

Anybody, interns included, reports an issue at `/dashboard/it-support` (title,
type, how stuck they are, description, screenshots and documents). The same
page is the IT account's desk: every ticket, filters, priorities, replies,
internal notes. Types in `src/types/itTicket.ts`, server in
`src/lib/itTicketsServer.ts`; `itTickets` in the Schema Guide.

- **The desk is an address test (`isItDesk()`), not a permission**, for the
  Change history's reason: it must not be grantable from Settings. Admins do
  not see other people's tickets.
- **Closed to the browser.** No rule matches `itTickets`, so Firestore refuses
  every client read and write; `/api/it-tickets` is the only way in, and it
  decides desk-or-reporter from the verified email. **Internal notes are
  removed on the server** for anybody but the desk — never filter them in
  the page.
- **Attachments** are create-only in `it-tickets/{uid}/` (own uid only, no
  read) and served only as signed links from `GET /api/it-tickets/{id}`. Do
  not add `read` to that storage rule: a screenshot can show anything.
- Notifications are best-effort and must never fail a save: email to the IT
  account for new tickets and replies, and a line in the reporter's own
  `notice_it_{uid}` room for IT's answers.

### My onboarding — the 90-day programme and the Learn library

`/dashboard/onboarding`, for everybody, interns included (it replaced the
intern-only area on 2026-11-05; `/dashboard/intern` redirects, and the
`intern.section` permission now gates nothing but stays in the catalog
because it is stored). Four tabs: **My journey** (the person's own 90 days),
**Learn** (searchable guides), **Surveys**, and **Team progress** for
`onboarding.manage` and Sales Managers. Types in `src/types/onboarding.ts`,
server in `src/lib/onboardingServer.ts`, `onboardingPrograms` in the Schema
Guide.

- **Content is data, kept apart from drawing.** Every word of the guides is in
  `src/lib/onboarding/guides/*.ts`, the checklist in `checklist.ts`, the
  surveys in `surveys.ts` — all written in English and Spanish side by side
  (`{ en, es }`, shown through `T` / `EsLine`, not the `src/lib/i18n`
  dictionary). The "screenshots" are **drawings** in
  `src/components/onboarding/screens/`, referred to by id, with numbered
  markers a step points at (`spot`). Drawings, not screenshots, because a
  screenshot shows real loads and rates, goes stale and ignores the theme.
  **When a screen in TTMS changes, update its drawing and the guide text the
  same day** — the guides are what new hires are trained from. A real image
  can replace a drawing through `SCREENSHOTS`, made-up data only.
- **Ids are forever**: checklist step ids, guide ids and survey question ids
  are the keys ticks, finished guides and answers are stored under.
- **Tracks**: Broker and Sales Manager are written (`TRACKS_WRITTEN`). Intern,
  Dispatch, Finance, HR and Admin Assistant exist so people can be put on
  them; they get the company-wide steps and a note until their steps are
  added with `tracks: [...]`.
- **Who ticks**: `mayTick()` — the new hire their own (`owner: 'you'`),
  `onboarding.manage` anything, a Sales Manager the team-lead and mentor
  steps for their team. A step with `guide` or `survey` ticks itself when
  that is done. The route checks again.
- **Survey answers are HR's.** Only the person and `onboarding.manage` read
  them; `withoutAnswers()` strips them for a Sales Manager and for every list.
  The page tells the new hire so before they type. Do not widen that.
- `onboarding.manage` is admin and HR by default (**this widened HR**,
  2026-11-05); grant it to the trainer one person at a time.
- Numbers in the sales guides (calls a day, a ramp) are **starting points for a
  team lead**, and the text says so. Keep it that way — a new hire reads any
  number on that page as a rule. The damages guide is general practice for
  Dispatch to correct to TTL's own procedure.

### Settings — one page per setting, one way to save (2026-11-23)

Settings is a side menu grouped by topic (People & access, Company, Sales &
orders, Team life, Data & history) with **one setting per page**, each at its
own address (`/dashboard/settings/<id>`). It replaced seven tabs, one of which
("Operations") held ten unrelated panels.

- **`src/components/settings/settingsSections.ts` is the one description of
  Settings.** Every page is an entry there: its label, group, blurb, search
  keywords, the change-log areas behind its "Last changed" line, an optional
  risk chip, and **`access()`** — who may open it (`edit`, `view` or false).
  The side menu, Home, the search box, "See it as another role", the
  sidebar's Settings link (`canOpenSettings()` in the dashboard layout) and the
  redirects from old addresses all read it. **A new page is an entry there
  plus its route folder.** The layout refuses a page whose `access()` is
  false; the routes behind it check again — `access()` decides what is drawn,
  never what is allowed.
- **Old addresses keep working.** `/settings/organization`, `/operations`,
  `/attendance` and `/data` are `LegacyRedirect`, which reads the old `#anchor`
  and replaces the address with the page that holds it (`LEGACY_ANCHORS`).
  The People page does the same for `#add-people` and friends.
- **Saving works one way on every page** — `src/components/settings/kit/SaveBar.tsx`.
  A panel holds its change as a draft and registers it with
  `useSaveBarEntry({ dirty, problem, save, discard })`; the bar at the foot of
  the page saves every dirty panel in order, Ctrl+S included, and asks before a
  link or a reload throws a draft away. `save` may return an undo, offered for
  ten seconds; an undo is an ordinary save of the old value, so it is logged
  too. **Outside Settings there is no provider** and the hook reports
  `active: false` — the panels that also appear on Attendance → Setup and the
  order page (`TermsEditor`) draw their own buttons then. Keep both paths
  working. Adding or deleting an item in a list (a site, a lead source, a
  person) and uploading a photo stay one-press actions that name what they do.
- **Everything about one person is on their page**
  (`/settings/people/[email]`, `PersonPage.tsx`): details, roles and extra
  permissions, team and site, suspend and remove, and their access history.
  The People list only finds and exports people. The role tab shows
  `AbilityList` — what the person will be able to do, what the change adds and
  takes away, sensitive abilities flagged — before Save. The details save
  (`PATCH /api/admin/users` with `details`) replaces the whole block, so
  anything that changes one field of it sends the rest through `detailsOf()`
  in `src/lib/personDetails.ts` (the Teams org chart does).
- **Previews never cost anything.** The lane distance calculator is arithmetic
  in the browser and never calls Google; the work-group preview
  (`GET /api/work-groups/[id]/reach`) is three count aggregations run only when
  a group is opened for editing, never on Home. Keep both true.
- **Search can stage, never save.** `SETTINGS_ACTIONS` ("Turn off reminder
  emails") open a page with `?stage=key:value`; the panel reads it once with
  `useStagedAction()` into its draft, and the person still presses Save.
- **The settings change log** is `settingsChanges` — see the Schema Guide.
  Every route that saves a company setting calls `logSettingsChange()` from
  `src/lib/settingsChangeServer.ts`, in the same batch where it can. **A new
  setting's route must log too**, and its area must be added to
  `SETTINGS_AREAS` and `AREA_PERMISSIONS` in `src/types/settingsChange.ts`
  (readers are whoever may change it). It is closed to the browser by having
  no rule at all. Not to be confused with the order/party/carrier change log
  (`changes` subcollections) or the code's Change history.
- The Spanish for these screens is `src/lib/i18n/es-settings.ts`, merged in
  `es.ts`.

## Conventions

- **Comments explain why, not what.** This codebase is unusually well commented on non-obvious decisions, and that is the main reason it is handoverable. Match that density. When you make a non-obvious call, leave the reasoning.
- Data access belongs in `src/lib/`, never inline in a page component.
- **Every date shown on screen goes through `src/lib/dateFormat.ts`** — in a component, via `useDateFormatters()`. The format is a company-wide setting (`appSettings/general.dateFormat`, Settings → General → Date format), so a page that formats its own dates silently ignores the setting. That is exactly what the old per-page `formatDate` copies did. The PDFs, the agreement emails and the public `sign/[token]` page deliberately stay on the spelled-out "March 4, 2020": they leave the company, and a slashed date is two different days depending on the reader.
- **Phone numbers are typed into `src/components/PhoneField.tsx`, and shown through `src/components/PhoneValue.tsx`.** The field carries the country beside the number (US, Mexico, Canada, Guatemala — `RECORD_PHONE_REGIONS` in `src/lib/phone.ts`, defaulting to US); the display dials it and offers a copy button. **The country is never guessed from the digits** — Mexican and US numbers are both ten digits and Canada shares the US country code, so the field a number was typed into is the only thing that says which country it is. A record with no region reads as US through `phoneRegionOf()`; do not read the raw field. Adding a country is an entry in `REGIONS`, a branch in the format switch, and a line in each table below it.
- **Dates are typed into `src/components/DateField.tsx`, never `<input type="date">`.** A native date input takes its format from the browser's language, which is neither the setting nor anything the app can read. `DateField` keeps the same `YYYY-MM-DD` in/out contract, so it drops straight in, and its calendar button still opens the native picker. `parseDateInput()` in `dateFormat.ts` resolves a typed `3/4/2020` using the company setting, and refuses it as ambiguous when the setting is the spelled-month one — same rule as the spreadsheet importer, for the same reason.
- Types in `src/types/`, one file per domain object, with domain helpers (`toNameKey`, `partyDisplayName`, `isUnowned`, `isBroker`) beside them.
- **Dark mode needs no `dark:` classes.** `tailwind.config.ts` points the pale backgrounds, the dark inks, the hairlines and `bg-white` at CSS variables that `html.dark` redefines, so plain `bg-white` / `text-gray-700` / `bg-red-50` already work in both themes. Only the families listed there are mapped. A colour family not on that list, an inline hex, or an SVG attribute stays the same in dark mode. The choice (default light) is set from the sidebar footer and saved on the account as `users/{uid}.preferences.theme`, with localStorage as the copy the boot script reads before sign-in; `PreferenceSync` keeps the two in step. The chat wallpaper and the Learn English switch work the same way. See `src/types/userPreferences.ts`.
- Tailwind only; brand colors are `brand-*` tokens in `tailwind.config.ts`. Rajdhani is the display face for TTMS branding, Inter for body.
- `lucide-react` for icons. No emoji in UI chrome.
- User-facing copy is plain and specific — see the Settings panel descriptions for the established voice.

## Known gotchas

- `@react-pdf/renderer` is in `serverExternalPackages` in `next.config.ts`. Removing it breaks the build.
- Resend is lazily initialized on purpose, so a missing `RESEND_API_KEY` fails at send time rather than crashing the build.
- Order lane distances have **two methods behind one admin setting** (`appSettings/general.laneDistanceMode`, Settings → Lane distance): `estimate` (default) is free and offline — ZIP centroids in `src/lib/data/zipCentroids.json` plus a circuity factor, `src/lib/routeDistance.ts`, ~5% typical error and ~17% on mountain lanes; `routes` is the Google Routes API, exact but **billed per lookup**, `src/lib/routeDistanceGoogle.ts`, needs `GOOGLE_MAPS_API_KEY`. `off` hides distances entirely.
  - The mode is read server-side in `/api/route-distance` and **never taken from the request** — a client that could name its own method could run up a Routes bill.
  - The default is `estimate` on purpose: a default must never be the option that spends money.
  - Distances are looked up once and stored on the order (`laneMiles` + `laneMilesSource`). Don't add code that re-derives them on render — under `routes` that bills on every page view.
  - An estimate is labelled as one everywhere it appears. Keep it that way; it must never be billed per mile against.
- **The public address lives in `src/lib/appUrl.ts`, nowhere else.** `APP_URL` reads `NEXT_PUBLIC_APP_URL` and falls back to `PRODUCTION_APP_URL`; `signUrl(token)` builds every e-sign link. That constant and the DNS record must match exactly, character for character — a link built from the wrong one 404s on a legal signature page. Don't reintroduce an inline `process.env.NEXT_PUBLIC_APP_URL ?? '...'`; that duplication is what the module replaced.
  - `ttms.totaltransportlogistics.us` **resolves and serves the app** (checked 2026-09-09: CNAME to `c8d7304de8e54a70.vercel-dns-017.com`, valid certificate, `http` redirects to `https`). E-sign links built from `APP_URL` reach a real page now.
  - `NEXT_PUBLIC_APP_URL` is `http://localhost:3000` in `.env.local` and **should stay that way on every staff machine** — only the Vercel deployment carries the real address. A developer machine that sets the production host would mail carriers links to a site it cannot itself change.
  - `NEXT_PUBLIC_*` is inlined at **build** time, not read at run time. Setting it on the host after a deploy changes nothing until the next build — which is why the fallback is the production host rather than localhost.
  - Documents that **leave the company** — the BOL and invoice PDFs, and the two agreement email footers — deliberately show the public site `totaltransportlogistics.us`, not this subdomain. A carrier holding an invoice cannot sign in to a staff tool, so printing its address there is noise.
- **It is deployed on Vercel and live at `https://ttms.totaltransportlogistics.us`** (DNS added and verified 2026-09-09). A push to `main` builds and goes live for the whole company within minutes, so **a push to `main` is a production release**; say so before pushing. The repo side is done: security headers in `next.config.ts`, the address centralised in `src/lib/appUrl.ts`, [`docs/deployment.md`](docs/deployment.md) as the runbook.
  - **Firebase → Authentication → Settings → Authorized domains** holds both `ttms.totaltransportlogistics.us` and the fallback `ttms-iota.vercel.app` (confirmed 2026-09-09). Firebase refuses to sign anyone in on a host it has not been told about, and the failure is silent — the Google popup opens and closes with no error on the page — so that list is still the first thing to check if anyone reports it.
  - **`ttms` with two t's is the agreed spelling** (2026-09-08), and the record that exists at Namecheap is the two-t one; `tms.totaltransportlogistics.us` has no record and should not be given one. A Vercel project card was showing a one-t `tms.` variant; if that reappears it is the thing to change, not the code.
  - **`vercel.json` exists for one reason: the crons.** Vercel's Next.js defaults are otherwise correct and each route declares its own `maxDuration`, so nothing else belongs in it. It declares `GET /api/chat/celebrations` at `0 14 * * *` and `GET /api/celebration-calendar/cron` at `5 14 * * *` — see the Celebrations section below — and the two attendance jobs, `GET /api/attendance/cron/close` at `0 9 * * *` and `GET /api/attendance/cron/alerts` at `*/15 12-23 * * 1-6` — see Attendance — and `GET /api/task-reminders/cron` at `*/5 * * * *`, around the clock — see My tasks and the Calendar — and `GET /api/planner/cron/nudge` at `0 16 * * 1-5` — see The Planner. All share `isCron()` in `src/lib/cronAuth.ts`. Adding a build setting, a rewrite or a header there is almost certainly the wrong file; headers live in `next.config.ts`.
  - **`CRON_SECRET` must be set on Vercel** or the daily post never happens. The route refuses every request without it, deliberately — an endpoint that writes to the whole company must not fall open because a variable is missing. It is set in Vercel → Settings → Environment Variables and nowhere else; Vercel sends it on every scheduled call by itself. It is not in `.env.local` and does not need to be.
  - Deliberately absent: no `.github/workflows/` (Vercel builds on push), no Hosting block in `firebase.json`.
- Firestore composite indexes are listed in `docs/schema-guide.md`. A missing-index error links to a one-click creator in the Console.

## Git

Commit straight to `main` and push. **No feature branches, no PRs** — this is a
solo repo and the code is reviewed in the editor, so a branch only adds a merge
step. (This replaced an earlier "branch off main, PR back into it" rule.)

Do not commit or push unless asked. Never commit `.env.local` or the
service-account JSON.
