# The Wired CIO Vault (Wired CIO Lead Scanner) — project brief for Claude Code

Read this before touching anything. It exists so you don't have to re-derive
product decisions from the legacy source, or re-ask Jack things he's already
decided.

## Who this is for

Jack is Sales Director at Wired CIO (Chicago-based IT company — Managed IT,
Cybersecurity, Cloud, IT Consulting, Backup/DR, Compliance, Co-Managed IT,
Vendor Management, custom solution development including Microsoft Dynamics/
CRM/ERP builds). He owns the entire revenue function personally — outbound,
lead management, sequencing, pipeline, closing. This tool is how he turns raw
lead exports (Apollo, CRM dumps, cold lists) into a triaged, categorized,
exportable pipeline fast. He thinks several steps ahead and wants a build
partner that matches that pace — not generic scaffolding, not hand-holding.
Push back with a better approach when you see one; don't just execute the
literal ask if there's a sharper way to do it.

## Access & ownership — read this part twice

**This tool is private to Jack. Keep it that way by default.**

- The GitHub repo this lives in is **private**, under Jack's account. It stays
  that way unless he explicitly says otherwise.
- **This is a personal, single-owner tool for now.** Every architectural
  decision below (local-only data, no shared backend) follows from that. Do
  not add multi-user support, a shared database, or team-wide access as a
  "nice to have" — that's a real, separate decision Jack hasn't made yet.
- **If this is ever deployed anywhere reachable over the network** (not just
  run locally), **it must sit behind a credential gate** — a real login, not
  security-through-obscurity of an unlisted URL. The legacy app already has a
  precedent for this: `legacy/web/build-web.js` produces a password-gated
  standalone HTML build (see that file for the current mechanism). Match or
  improve on that bar; never ship a publicly-reachable, ungated build of this
  tool. It contains real prospect/company data — treat that as sensitive by
  default even though it's not customer PII in the regulatory sense.
- **`app/`'s gate improves on the legacy mechanism by one real notch**:
  `app/src/lib/auth.ts` compares a salted SHA-256 hash, never the real
  password, in the page's own source — so reading the source doesn't hand
  someone the password outright the way legacy's plaintext `SITE_PASSWORD`
  does. It's still not real account security (no server, no rate limiting,
  no lockout) — same honest ceiling as before, just a higher floor. To
  change the password: `cd app && npm run hash-password -- "new password"`,
  paste the printed hash into `PASSWORD_HASH` in `auth.ts`, rebuild. The
  placeholder password is `changeme` — change it before this ever runs
  anywhere that matters.

## Repo layout

```
CLAUDE.md — this file
README.md — human-facing project README (points here + explains legacy/app split)
legacy/ — the CURRENT, WORKING app. Single-file vanilla JS. Fully featured,
          battle-tested, has a real Playwright regression suite. This is the
          reference implementation AND the acceptance bar for the rebuild —
          not something being thrown away, something to be matched.
app/    — fresh Vite + React + TypeScript scaffold. Nothing ported yet. This
          is where the rebuild happens.
```

### `legacy/` — what's in it

- `unified-tool.js` — the entire current app: detection engine, state,
  rendering (hand-rolled `render()` + `innerHTML` + event delegation — this is
  the exact pattern React is meant to replace), all Library/History/Groups/
  backup logic. ~5,500 lines. This is the spec, read it before assuming
  anything about a rule or a flow.
- `build-unified.js` — inlines `unified-tool.js` + `papaparse.min.js` into
  the shippable `wired-cio-unified-lead-scanner.html`.
- `extension/` — Chrome MV3 side-panel build of the same tool.
- `web/` — password-gated standalone build (see Access section above).
- `test-*.js` — Playwright regression tests, one process each (not a test
  runner framework — each file is a standalone script that launches
  chromium, exercises the app, and exits non-zero on failure). Run the whole
  suite from inside `legacy/`: `npm install && npm test`. Run one file with
  `xvfb-run -a node test-whatever.js` if there's no display server, plain
  `node test-whatever.js` otherwise.
- `generate-perf-fixtures.js` — regenerates the synthetic CSVs `test-perf.js`
  benchmarks against (not committed — see `.gitignore`). Run once before
  `test-perf.js` if its fixtures aren't present; `npm test`'s `pretest` hook
  does this automatically.

**Every one of these tests encodes a real product decision Jack made.** When
the rebuild's behavior disagrees with a legacy test, the test is right and
the rebuild is wrong — don't "fix" a test to match new behavior without
checking with Jack first.

### `app/` — what's in it

A bare Vite + React + TypeScript + ESLint scaffold. `npm install && npm run
dev` works today and shows a placeholder page — that's it. No app logic has
been ported. `npm run build` produces a single-page `dist/` (the Vite config
inlines all assets — `assetsInlineLimit` is set very high, `cssCodeSplit` is
off — so the output stays true to the legacy app's "one self-contained file"
philosophy, which is what makes an extension build and a password-gated
static build trivial to produce from the same output later).

## The rebuild — what "done" means

Not a redesign. Not a chance to quietly drop features. The rebuild's job is
to reproduce every behavior in `legacy/` — same detection rules, same tier
logic, same Library/History/Groups/backup semantics, same three build
outputs (standalone, extension, password-gated web) — in React + TypeScript,
with proper components and real types instead of one giant `render()`
function and untyped state. The legacy Playwright suite is the acceptance
bar: port each test's *intent* forward (pointed at the new app) as each
piece of functionality lands, don't wait until the end to write tests.

Suggested order (discuss with Jack before deviating far from this — it's a
sequencing opinion, not a hard requirement):

1. Core scan pipeline as pure, typed functions first (CSV parse → column
   mapping → detection → tiering) — no UI yet. This is the highest-value,
   lowest-risk slice to port because it's pure logic, directly testable
   without a browser, and everything else depends on it.
2. Results table + tier/category/duplicate filters (Scanner view).
3. Library (opt-in save, 3-files-per-month, per-lead edit/delete/move).
4. History (persistence, search, combine-into-scanner).
5. Groups, backup/restore, the Cheat Sheet.
6. Re-produce the three build outputs (standalone bundle, extension,
   password-gated web) from the new `app/` build.

Local-only persistence carries forward as-is: IndexedDB (or an equivalent
browser-local store) in the new app too, no server, no shared database. See
Access & ownership above for why.

## Detection engine — the actual rules (condensed from `legacy/unified-tool.js`)

Two independent engines run over every row and combine into one result:

**Licensing (Part 1):** looks for any of ~18 Microsoft SKUs (M365 Business
Basic/Standard/Premium, O365/M365 E1/E3/E5/E7, F1/F3, EMS, Power BI Pro/
Premium, M365 Copilot, Defender variants, Entra ID P1/P2, Teams Phone/
Calling, Intune, bare "E3"/"E5"). Strong Signal requires a confirmed seat/
user/license count at or above `QUALIFY_THRESHOLD` (15 — see `test-rules-
audit.js` for why it's 15, not the original higher number). A confirmed
count *under* threshold routes straight to Bad Leads, not silently dropped.

**Platform (Part 2):** three product-line buckets, each fed by independent
regex signals, all fully detailed and pattern-exact in `unified-tool.js`
lines ~104-137 (`PLATFORM_CATALOGUE`) and the Cheat Sheet in-app (`Read` the
`cheatSheetHtml()` function — it's the same information formatted for a
human, keep it in sync with any rule changes):

- **Dynamics 365** — its own bucket. Dynamics 365/D365/CRM/AX/NAV/GP,
  Business Central, Finance and Operations, Customer Engagement, Supply
  Chain Management, bare "ERP". Strong Signal if: ERP+CRM mentioned together,
  OR a specific product/module named with a real or estimated count, OR any
  generic trigger word present, OR a bare number sits next to the match.
- **Power BI / Azure / Fabric** — one shared bucket (`dataPlatform` key),
  fed by three independent patterns: Power BI (broadened — also catches
  generic "analytics dashboard," "business intelligence," "leverage our
  data," etc., not just literal "Power BI"), Microsoft Fabric (narrow —
  "Microsoft Fabric" or "OneLake" only), Azure (narrow — bare word "azure").
  Strong Signal needs a generic trigger word, a seat/license count, or —
  Azure only — scale language (VMs, usage, consumption, adoption). Growth/
  overload language ("stretched thin," "overwhelmed") does NOT count toward
  Azure's Strong Signal bonus — that phrasing only promotes Tenant Support.
  **Special override:** Azure-flavored migration language ("azure" near
  "migrat-," on-prem-to-cloud, lift-and-shift near azure) is redirected into
  this bucket instead of the generic Migration path below, even though the
  generic Migration pattern would also match.
- **M365 Tenant** — the combined/generic bucket: Tenant Support (Google→
  Microsoft migration, new tenant creation/provisioning, MSP/managed
  services/co-managed IT language, plain "IT support"/"help desk" language)
  plus generic Migration/Modernization (data migration, legacy system,
  re-platforming, lift-and-shift, on-prem-to-cloud — MINUS anything caught by
  the Azure override above) plus Licensing hits with no specific product
  angle. Strong Signal needs a trigger word, a count, or (Tenant Support only)
  growth/overload/understaffed language.

**Tie-break when a row matches more than one bucket:** every row is always
manually reassignable regardless, but the auto-default picks in this order:
Dynamics 365 → Power BI/Azure/Fabric → M365 Tenant (`CATEGORY_PRIORITY`).

**Auto-DQ ("Bad Leads"):** cross-cutting, applies on top of whatever
category/tier a row would otherwise get, always wins. Rules, in the order
Jack added them: single-seat/freelancer language, explicit rejection ("not
interested," "unsubscribe"), happy-with-current-provider/locked-in language,
personal/non-business use, a basic support/login issue (password reset,
locked out — this overrides even Tenant Support's own "help desk"/"support"
wording, since a one-off login problem isn't the same as wanting an ongoing
IT relationship), wanting Microsoft's own direct support rather than a
reseller/MSP. Plus two data-hygiene checks (missing company name, placeholder/
invalid email) and the sub-threshold licensing seat count. A Bad Lead is
still fully visible and reversible, just excluded from the three CSV
downloads.

**Duplicate detection (added most recently — see `test-duplicate-
detection.js`):** exact match on full name + company (case/whitespace-
insensitive, no fuzzy matching), scoped to just the current import/batch —
NOT checked against the Library or History. Rows are flagged (`isDuplicate`,
`duplicateGroupSize`), never auto-removed — Jack wants to see the real hit
rate before anything gets stricter or automatic. A row missing either a name
or a company is skipped from the check entirely. Don't widen the scope
(cross-batch/Library-wide) or change flag-vs-remove without asking — both are
explicitly-deferred next steps he already flagged himself, not oversights.

**Dynamics 365 ranking (app/ only, added during the rebuild):** Dynamics 365
leads are always ranked wherever they're shown or exported — the Scanner
table when filtered to Dynamics 365, the Scanner's Dynamics CSV export, and
the Library's Dynamics 365 category file (display, per-lead editor,
download, and its slice of the combined "All Strong Signal Leads" file) —
by a two-key sort: **module type first, seat count second.** Every Dynamics
hit is tagged with a module tier — 0 for Business Central/ERP/Finance and
Operations/Supply Chain Management/AX/NAV/GP/bare "ERP", 1 for Dynamics 365
Sales/Dynamics CRM/Customer Engagement/Insights/Service/Marketing/Field
Service/Project Operations/Human Resources/bare "CRM", 2 for everything else
— and a row's overall tier is the most specific (lowest-numbered) tier among
its hits. Rows sort by that tier ascending first (ERP/BC leads always above
Sales/CRM leads, which are always above the rest, regardless of count), then
by stated seat/user/license count descending *within* each tier block. The
count is extracted from the matched text itself
(`app/src/lib/detection.ts`, `sortByDynamicsSeatCount` /
`PlatformResult.dynamicsSeatCount` / `dynamicsModuleTier`) — same
seat/user/license number-extraction the licensing engine already used,
applied to Dynamics hits too. A lead with no stated count is never treated
as a count of 0: within its module-tier block it sinks below every counted
lead in that same block, in whatever order it was already in — not
interleaved by guesswork. Scoped to Dynamics 365 only, by explicit choice;
M365/Azure (below) keeps its existing order until asked. This is an
app/-only enhancement — legacy/unified-tool.js does not have it.

The seat-count secondary key's direction is user-togglable (Scanner, next
to the category filter buttons, visible only when the Dynamics 365 filter
is active) — "greatest to least" (default) or "least to greatest." The
module-tier grouping never flips with it; only which end of the count
range comes first *within* each tier block changes, and an uncounted lead
still always sinks to the bottom of its own block either way
(`sortByDynamicsSeatCount`'s `desc` param).

### App/-only detection tightening (fine-tuning pass)

The rules below are deliberate, Jack-directed departures from the
legacy/-described model above, made as the business gets more specialized.
They apply to `app/` only — `legacy/unified-tool.js` is untouched and still
runs the original 3-category model exactly as described above.

**Category merge — two live categories, not three.** Power BI / Azure /
Fabric no longer has its own bucket. Its rule *logic* still lives in the
code under the internal key `dataPlatform` (kept only for backward
compatibility with already-filed Library entries and already-recorded
History entries tagged with that key — see below), but every new scan now
routes those hits straight into the `m365Tenant` bucket, relabeled
**"M365 / Azure"**. Going forward there are exactly two categories Jack
tackles: **Dynamics 365** and **M365 / Azure** (Azure, migrations, Google→
Microsoft, tenant support, licensing, Azure billing, CSP/MSP/partner
engagement, ongoing support, security-hardening). `CATEGORY_PRIORITY` is now
just `["dynamics365", "m365Tenant"]`. New-facing UI (category filters, bulk
move, Final Downloads, Cheat Sheet) iterates `ACTIVE_CATEGORY_KEYS`/
`ACTIVE_BUCKET_KEYS` (`app/src/lib/detection.ts`) rather than the full type,
so it only ever presents the two live categories — while the full 3-value
`CategoryKey`/`BucketKey` type and `CATEGORY_META`/`BUCKET_META` (with a
"(legacy)"-suffixed label on the old `dataPlatform` entry) stay intact
purely so anything already sitting in the Library or History under the old
`dataPlatform` value keeps rendering and downloading correctly instead of
disappearing or crashing. Don't remove that legacy scaffolding without
confirming no persisted data still references it.

**Power BI / Azure / Fabric / Migration tightened qualification** — a bare
product or generic-migration mention no longer counts as a hit at all:
- **Power BI** only counts when there's language about actually bringing in
  a partner, vendor, consultant, reseller, MSP, or CSP for it — wanting
  better dashboards/reporting alone no longer qualifies.
- **Azure** counts for: an on-prem-to-cloud migration, Azure billing/cost
  language, looking for a partner/CSP to route that billing through, Azure
  Document Intelligence, or a full custom-app build on Azure. The old
  generic "VMs/usage/consumption/adoption" scale-language qualifier was
  removed entirely — it no longer promotes to Strong Signal *or* creates a
  category match on its own. Document Intelligence and full app builds are
  a hot signal right now per Jack — `DOCUMENT_INTELLIGENCE_RE`/
  `APP_BUILD_RE` in `app/src/lib/detection.ts`, shared with Fabric's gate
  below.
- **Microsoft Fabric** ("Microsoft Fabric" or "OneLake" only) also no
  longer qualifies on a bare mention — it only counts when it ties into a
  larger project: an Azure tie-in, custom app/solution development, or
  (Azure) Document Intelligence specifically (`FABRIC_PROJECT_RE` in
  `app/src/lib/detection.ts`).
- **Migration / Modernization** (generic — "legacy system," "re-platforming,"
  "lift and shift," "modernizing") now needs the same partner/vendor/
  consultant/MSP/CSP language as Power BI to count at all — a bare mention
  of legacy/modernization language, even with a trigger word like "budget"
  or "this year" nearby, no longer qualifies on its own.
- Google→Microsoft migration language is also a hot signal right now —
  already auto-promotes M365/Azure to Strong Signal on its own (see the
  M365 Tenant Strong Signal boost above); no change needed, called out
  here so it isn't mistaken for something still to build.
- Any hit that clears one of these gates is automatically Strong Signal —
  surviving the gate already proves real intent, so there's no separate
  "trigger word" requirement layered on top the way Dynamics/Tenant still
  have.

**M365 Tenant Strong Signal boost.** On top of the existing licensing-count
path (a confirmed seat/user/license count at or above the qualify threshold
already promotes to Strong Signal — e.g. "Service-Microsoft 365 Business
Standard-50 users"), Strong Signal now also auto-promotes on: Google→
Microsoft migration language, MSP/CSP/partner-being-brought-in language
(now also including plain "partner engagement"/"full engagement" phrasing,
not just verbs like "bring in a partner" — `ONGOING_PARTNER_SRC` in
`app/src/lib/detection.ts`), or security design/architecture/hardening
language (`SECURITY_DESIGN_RE`) — this last one also creates the Tenant
Support category match on its own, same footing as "IT support"/"help
desk". A bare "IT support"/"help desk" mention on its own still only counts
toward the category match, not this promotion — that distinction was
intentional, not loosened.

**Bug fixed: generic trigger words and bare numbers were still promoting
Tenant Support to Strong Signal, undermining the whole tightening pass
above.** Jack caught it with real examples that got wrongly marked Strong
Signal: "Support Ticket ID: 4521" and "We need support on upgrade from our
current version which is 15." Two separate root causes, both in
`scanRowPlatform` (`app/src/lib/detection.ts`):
- `hasBareTrailingCount`/`hasBareLeadingCount` (the "a bare number sits
  next to the match" rule) was being checked for *every* category, when
  it was only ever meant to be Dynamics-365-specific (see the original
  rule above) — so a support ticket number or a software version number
  sitting near a generic "support" mention got misread as a seat count.
  Now scoped to `cat.label === "Dynamics 365"` only.
- `TRIGGER_WORDS_RE` ("upgrade," "budget," "this year," etc.) was also
  checked for every category. It's an original, intentional Dynamics 365
  rule ("any generic trigger word present" promotes Dynamics on its own)
  but was never meant to apply to Tenant Support once Tenant Support got
  its own tightened boost list this session — "we need support on
  upgrade..." isn't real M365/Azure buying intent just because it contains
  the word "upgrade." Now excluded for `cat.label === TENANT_SUPPORT_LABEL`
  specifically; Dynamics 365 keeps it.
- `LICENSE_COUNT_RE` (an actual "N users/seats/licenses" phrase) stays
  global on purpose — a real stated seat count near support language is
  still a genuine signal, unlike a bare unitless number.

**Existing-CRM-opportunity Auto-DQ.** Per Jack, with a real example: "Nicole
Vargas is the owner of this opportunity and Partner: SIS LLC. Particular
interest was shown in leveraging Purview to support SOC 2 preparation and
improve overall security posture. Continued executive engagement and
successful ETC outcomes will be key to advancing the sales cycle." This is
internal CRM/Dynamics 365 Opportunity-record notes describing a deal
someone else is *already* tracking — third-person pipeline-management
language ("owner of this opportunity," "Partner: [name]," "executive
engagement," "advancing the sales cycle"), not a fresh lead's own expressed
interest — and it was wrongly promoting to Strong Signal off the security-
posture language inside it. A new cross-cutting Auto-DQ rule ("Existing CRM
opportunity notes, not a fresh lead" in `DQ_RULES`) now excludes it
regardless of what platform/licensing language happens to be nearby, same
semantics as every other Auto-DQ rule. Scoped narrowly to these specific
CRM-notes phrasings — the same security-posture language on its own (no
CRM-opportunity metadata alongside it) still correctly promotes to Strong
Signal, since that hot-signal boost from earlier this session is unchanged.

**Small-project / free-consultancy Auto-DQ.** Per Jack: the business wants
longer-term partner engagements, not one-off jobs or free advice. A new
cross-cutting Auto-DQ rule ("Small one-off project / free consultancy
request" in `DQ_RULES`) catches "one-off/small/quick project," "free
consultation," "pick your brain," "just want some advice," "quick
question," "no budget," and "not looking to hire/engage/pay" — same
cross-cutting semantics as every other Auto-DQ rule: it overrides whatever
category/tier the row would otherwise get (even an otherwise-qualifying
Strong Signal), and the lead stays visible/reversible, just excluded from
the three CSV downloads.

**Email/phone redaction.** The auto-generated "Matched snippet" (Scanner)
and exported "Notes" column (CSV) never include an email address or phone
number, even if the sentence they were extracted from contains one — those
already have their own dedicated Email/Phone export columns, so repeating
them in the free-text summary was pure duplication. Any candidate sentence
containing an email or phone pattern is dropped from the summary the same
way a sentence with a date/BANT/serial-number pattern already was
(`hasForbiddenContent()` in `app/src/lib/detection.ts`).

**High Priority Leads panel (app/ only, Scanner landing screen).** The
Scanner's empty/upload screen has a small panel at the bottom, below
"Recent uploads," listing every lead marked High Priority (⭐) across *all*
of History — not just the 6-most-recent uploads shown above it — since a
priority tag can be set long after its own batch scrolled out of "recent."
Each row shows company/contact, the exact source CSV file it came from
(`ResultRow.sourceFile`, not the History entry's combined `fileName`, so a
multi-file upload still attributes correctly), and lets you edit the
month/year tag or unmark it right there, without reopening that upload. A
filter dropdown narrows the list to one source file when more than one is
represented. Editing writes straight through to the History entry the row
came from (`onSyncToHistory`, reusing the same `__sourceEntryId`/
`__sourceRowId` plumbing every row already carries from the moment it's
first scanned) — no separate storage, no new persistence path.

**Bug fixed while building the panel:** `Scanner.tsx`'s `mutateResults`
(added last session to make `onSyncToHistory` StrictMode-safe) read a
setState functional updater's result via a `let touched` variable captured
from *outside* the updater, assuming the updater always runs synchronously
before that line executes. Confirmed via direct instrumentation that this
assumption is false in React 18 for at least one real case (a second edit
fired shortly after a first one to the same state) — the outer read ran
before the updater's own internal logic did, so `touched` was still empty
and the History sync silently never happened. This wasn't limited to the
new panel: it affected every Scanner-side edit (tier toggle, category
reassignment, disposition, cross-out, priority) whenever one fired as an
isolated `mutateResults` call shortly after another. Fixed by having
`mutateResults` read the `results` prop directly (always current when an
event handler runs) instead of depending on the updater's timing at all.

**Duplicates are removed outright, not just flagged (app/ only — a
deliberate escalation past the point above).** First pass only excluded a
duplicate from downloads/filing while still showing it in the Scanner
table. Per Jack's explicit follow-up — "i dont want it to be possible to
dupe" — that wasn't enough: `scanParsedFiles` (`app/src/lib/detection.ts`)
now runs `markDuplicateLeads` and then drops every repeat
(`isDuplicate: true`) from the returned `results` array itself, before
anything reaches the Scanner table, History, or the Library. The
*first-seen* row of a duplicate group is the only one that survives — same
exact name+company match key, still scoped to the current upload/batch
only (this doesn't touch the deferred cross-batch/Library-wide widening).
`scanParsedFiles` returns a new `duplicatesRemoved` count so the removal
isn't silent — Scanner shows "Removed N duplicate lead(s)..." next to the
upload, and Library's per-folder direct-upload flow appends the same count
to its "Filed..." notice. The `isDuplicate`/`duplicateOfId`/
`duplicateGroupSize` fields, the Scanner's "Duplicates" filter button, and
the DUPLICATE badge are all left in place (harmless — they just never
trigger for a fresh scan now) purely so any row already sitting in History
or the Library from before this change, still flagged from the old
"visible but excluded" behavior, keeps rendering correctly.

**Google → Microsoft view (app/ only, Scanner).** Per Jack: Google→
Microsoft migration leads should always be viewable as their own group,
but the two download categories (Dynamics 365, M365 / Azure) stay exactly
as they are — this is a view-level split within M365/Azure, not a third
category or a third download file. Every `ResultRow` carries a new
`isGoogleToMicrosoft` flag (`app/src/lib/detection.ts`, set on the
Tenant Support platform hit when `GOOGLE_TO_MICROSOFT_RE` matches, plumbed
through `PlatformResult`/`ScanResult`/`ResultRow` the same way
`dynamicsSeatCount` is). When the M365 / Azure category filter is active,
Scanner shows a "View:" row of three tabs — "All M365/Azure," "Google →
Microsoft," "Everything else" — that only filters what's shown in the
table; it never touches `category`/`bucket`, so the Final Downloads CSV,
Library filing, and History all still file every M365/Azure lead into
exactly the same single bucket regardless of which tab is active.

**Google → Microsoft tab widened to "migrations" generally.** Per Jack:
the tab should also pick up any other migration-flavored lead that's
already qualifying as Strong Signal within M365/Azure, not just literal
Google Workspace → Microsoft 365 migrations. `isGoogleToMicrosoft` now
also goes true for any `Migration / Modernization`-category hit (these
already require partner-engagement language to exist as a hit at all, so
any hit there is already Strong Signal) and for Azure hits specifically
qualified via `AZURE_MIGRATION_OVERRIDE_RE` (on-prem-to-cloud migration
language) — but *not* Azure hits that qualified via billing/CSP language
instead, and *not* security-design hits, both of which stay in "Everything
else." The tab label itself is unchanged ("Google → Microsoft") since
Jack referred to it by that name when asking for the widening; flag if a
more general label ("Migrations") is wanted instead.

**Business Central view (app/ only, Scanner) — same pattern, Dynamics
365 side.** Per Jack, built the same exact way as the Google→Microsoft
view above: Business Central/ERP leads should always be viewable as their
own group, but Dynamics 365 stays exactly one category and one download
file. `ResultRow.isBusinessCentral` (`app/src/lib/detection.ts`) is set on
a Dynamics 365 hit when `BUSINESS_CENTRAL_RE` matches — exactly three
keywords per Jack ("Business Central," "ERP," "erp," the last two just
case variants already covered by the regex's `/i` flag). Deliberately
narrower than `DYNAMICS_ERP_RE`, which also covers Finance and Operations/
Supply Chain Management/AX/NAV/GP for the module-tier ranking — a lead
that only says "Finance and Operations" with no "Business Central" or
bare "ERP" wording stays in "Everything else" even though it shares the
same tier-0 ranking block. Plumbed through `PlatformResult`/`ScanResult`/
`ResultRow` the same way `isGoogleToMicrosoft` is. When the Dynamics 365
category filter is active, Scanner shows the same "View:" row of three
tabs — "All Dynamics 365," "Business Central / ERP," "Everything else" —
purely a view-level filter; Final Downloads, Library filing, and History
all still file every Dynamics 365 lead into the same single bucket
regardless of which tab is active. Per Jack, this is one of a growing set
of these keyword-triggered sub-filters, meant to make filed leads easier
to slice once stored — expect more of these as specific keywords come up.

**Both View-tab sub-filters now also live in the Library, not just the
Scanner.** Per Jack: "we are slowly building out the filters for the
leads so when they become stored it is easy to filter through" — the
whole point of these sub-filters is to still be usable once a lead is
filed, not just during the original scan. `StoredRow` (`app/src/lib/
library.ts`) now carries `__isGoogleToMicrosoft`/`__isBusinessCentral`,
copied straight from the `ResultRow` at filing time (`fileSignalRowsIntoGroup`)
— both optional, so a `StoredRow` filed before this existed just reads as
`false` everywhere it's checked, no migration needed. Each category
file's card in `Library.tsx` (`CategoryFileCard`) now shows the same
"View:" tab row inside its expanded editor — Business Central/ERP vs
Everything else on a Dynamics 365 file, Google→Microsoft vs Everything
else on an M365/Azure file — filtering only what's shown/edited there;
download and the combined "All Strong Signal Leads" export are
unaffected. Each category file card tracks its own sub-view
independently (a `useState` local to `CategoryFileCard`), so having both
a Dynamics and an M365/Azure file open at once with different tabs
selected works fine.

**Sales / CRM view (app/ only) — third Dynamics 365 tab, same pattern
again.** Per Jack: "add a section for Dynamics 'Sales' or 'CRM' or 'crm'
// just like we did with the business central filter." `SALES_CRM_RE =
/\b(sales|crm)\b/i` (`app/src/lib/detection.ts`) — exactly three keywords
per Jack ("Sales," "CRM," "crm," the last two case variants already
covered by `/i`), scoped to `cat.label === "Dynamics 365"` the same way
`BUSINESS_CENTRAL_RE` is. Deliberately narrower than `DYNAMICS_CRM_RE`
(which also covers Customer Engagement/Insights/Contact Center/Field
Service/Marketing/Project Operations/Human Resources for the module-tier
ranking) — a lead that only says "Customer Engagement" with no bare
"Sales" or "CRM" wording stays in "Everything else" even though it
shares the same tier-1 ranking block. `isSalesCrm` is plumbed through
`PlatformHit`/`PlatformResult`/`ScanResult`/`ResultRow` (and
`StoredRow.__isSalesCrm` in `library.ts`) the same way `isBusinessCentral`
is. The Dynamics 365 "View:" row is four tabs — "All Dynamics 365,"
"Business Central / ERP," "Sales / CRM," "Everything else" — in both the
Scanner (`dynamicsSubView`, `Scanner.tsx`) and the Library's
`CategoryFileCard` (`Library.tsx`, whose `subView` state grew a
`"special2"` option alongside `"special"` — M365/Azure files still only
ever render `"special"` (Google→Microsoft), since that category has just
the one keyword tab so far). Still purely a view-level filter: Final
Downloads, Library filing, and History all still file every Dynamics 365
lead into the same single bucket regardless of which tab is active.

**Bug fixed: Business Central/ERP and Sales/CRM tabs originally weren't
mutually exclusive.** A lead whose text hit both keyword sets (e.g.
"Business Central for finance, and also want to grow our CRM side" — or
two separate hits, one BC-flavored and one Sales/CRM-flavored, from
different sentences in the same row) showed under BOTH tabs. Per Jack —
"some business central [leads] went to sales/crm," with an explicit ask
to cross-check and DQ each from entering the other's view — the two tabs
are now strictly mutually exclusive at the row level, with Business
Central/ERP taking priority (same precedence as the module-tier ranking,
where tier 0/ERP already ranks above tier 1/Sales-CRM): in
`scanRowPlatform`'s aggregation (`app/src/lib/detection.ts`),
`isSalesCrm` is now `!isBusinessCentral && hits.some((h) => h.isSalesCrm)`
— if any hit on the row is Business Central/ERP-flavored, the row is
Business Central/ERP only and never also shows in Sales/CRM, regardless
of what else the text mentions. "Everything else" is unaffected — it was
already defined as neither flag set.

**Locked invariant, per Jack's explicit reconfirmation: these View-tab
sets don't change.** Dynamics 365 is always exactly four tabs — All
Dynamics 365, Business Central / ERP, Sales / CRM, Everything else. M365 /
Azure is always exactly four — All M365/Azure, Google → Microsoft,
Migrations, Everything else (**changed from three on 2026-09-23, with
Jack's explicit confirmation** — see "M365 / Azure: Google → Microsoft
narrowed, Migrations split out" below). True in both places they render (Scanner's
`dynamicsSubView`/`m365SubView`, and the Lead Library's `CategoryFileCard`
`subView`). Don't add, remove, rename, or reorder a tab in either set
without Jack explicitly asking — this isn't a "start somewhere then fine
tune" area the way the visual density passes are.

## Library architecture (the trickiest part to port correctly)

- Saving to the Library is **opt-in per upload** (a checkbox, default OFF) —
  not automatic. Jack's own words: "the ability to select if that is what i
  want to do or just upload a one-off file just to scan review and do as i
  please."
- Only **Strong Signal** rows ever get filed — Needs Review and Bad Leads
  are never archived.
- Files are organized **up to 3 per month** — one combined "All Strong
  Signal Leads" file plus one file per active category (Dynamics 365, M365
  / Azure — see the category-merge note under Detection engine above),
  appended to across multiple uploads in the same month rather than
  creating a new file per upload. A custom (non-month) folder holds the
  same up-to-3 file shape and can also be uploaded into directly.
- A custom folder is tracked as such via an explicit `isAutoMonthFolder:
  false` flag (`app/src/lib/library.ts`), not guessed from whether its name
  parses as a month — so a custom folder someone names like a month (e.g.
  "March 2025") is never misclassified as one of the auto-managed month
  folders. Deleting a folder (month or custom) only ungroups its files
  (`groupId: null`) — never deletes them — and the Library view has an
  "Ungrouped files" section so those files stay reachable (load/download/
  delete) afterward instead of orphaned.
- Every individual lead inside a filed category file is editable, deletable,
  and movable to a different category (within the same month) in place —
  this is the fix for Scanner-side reassignments/tier promotions otherwise
  going stale in an already-filed archive copy. Automatic sync of a Scanner
  edit into an already-filed Library row was **deliberately left out** — it's
  a bigger design question (re-file on every keystroke? live diffing?) that
  needs its own decision from Jack, not something to build unilaterally.
- Persistence is IndexedDB, and it needs to survive a full page reload —
  that's the entire point of a "Library," and it's directly tested.

## Shell — landing page + sidebar nav (app/ only)

Per Jack: "need to start somewhere then fine tune" — a first-pass app shell
to make this read as a structured platform rather than a single tool, not a
redesign of any module. Nothing about Scanner/Library/History/Board/Cheat
Sheet's own behavior changed — only how you get to them.

- **Home** (`app/src/components/Home.tsx`) is a new, non-module landing
  view — the default view on load (`App.tsx`'s `view` state starts at
  `"home"` instead of `"scanner"`). It has a welcome banner stating the
  product thesis Jack gave verbatim: the Library is the single source of
  truth for every qualified lead, and this is the first step toward a
  lighter-weight, self-hosted CRM built solely for outbound sales (calling/
  emailing/sequencing), not a general sales platform — see the Roadmap
  section below, this is that same framing surfaced in-app. Below the
  banner, a card grid lists every module (Scanner, Library, History, Board,
  Cheat Sheet) with a one-line description and live counts (Library file
  count, History upload count, open task count) pulled from the same state
  `App.tsx` already holds — Home doesn't read its own IndexedDB or introduce
  a new data path. Clicking a card calls `onNavigate`/`onOpenCheatSheet`,
  the same handlers the sidebar nav uses.
- **Sidebar navigation** replaces the old horizontal nav-button row in the
  header. `App.tsx` now renders a `flex` row below the header: a `<aside>`
  (`.side-nav-btn` in `styles.css`) with Home/Scanner/Library/History/Board,
  `position: sticky` with its own `overflow-y: auto` and a `max-height`
  capped to the viewport — so it stays in view while the main content
  scrolls, and scrolls internally on its own if the nav list ever grows
  past the viewport (per Jack's explicit ask for a "scroll option"), rather
  than pushing the page down. The Lock button stays in the top header (not
  moved into the sidebar). The floating Cheat Sheet button/modal are
  unchanged in behavior, just moved after `</main>` in the JSX so they sit
  outside the two-column layout (harmless — they're `position: fixed`
  either way).
- This is explicitly a v1 pass, not a finished design — expect follow-up
  fine-tuning (visual polish, maybe collapsing the sidebar on narrow
  widths, maybe more on the Home page) rather than treating this shape as
  final.

## Contacts (app/ only)

A permanent, cross-upload directory of every person seen in any CSV upload
— its own nav item (between Library and History), described in-app as an
extension of the Library ("an additional function of the library," per
Jack), but broader in scope: it captures every row of every upload, not
just Strong Signal leads. Two product decisions here were confirmed with
Jack before building (cross-checked per his explicit ask, not guessed):

- **Capture scope: every row, every upload — not just detection hits.**
  `lib/contacts.ts`'s `mergeContactsFromParsedFiles` is deliberately built
  from the raw `ParsedFile[]` the Scanner/Library upload handlers already
  have, NOT from the `ResultRow[]` `scanParsedFiles` returns — that array
  has already dropped every row with zero Dynamics/M365/licensing signal
  (`scanRowUnified`'s early returns), which would've silently excluded
  plenty of real contacts. `computeFileFieldMapping`/`resolveRowFields`
  were factored out of `scanParsedFiles` in `lib/detection.ts` specifically
  so Contacts could resolve every row's fields (name/company/email/phone/
  title) without running detection over rows that will never match
  anything. Hooked into `App.tsx`'s `recordHistory` — the single existing
  choke point every fresh CSV upload already passes through (Scanner's
  direct upload, Library's upload-into-folder, and a Library "Load into
  Scanner" reload all funnel here) — via a new `mergeContacts(parsedFiles)`
  call.
- **Dedup key: email first, name+company fallback — checked as two
  independent lookups, not one fixed key per contact.** A row's email
  (case/whitespace-normalized) is checked first; if absent, the same
  normalized exact-match name+company key the Scanner's own batch-scoped
  duplicate check uses. Critically, `mergeContactsFromParsedFiles` derives
  BOTH keys fresh from each existing Contact's CURRENT fields on every
  merge run (`emailKeyOf`/`nameCompanyKeyOf`, never a field frozen at
  creation) and tries both — a contact first seen with no email (matched
  only by name+company) still gets found and merged, not duplicated, once
  a later upload supplies their email. Merging is additive: a later,
  sparser upload never blanks a field a prior upload already filled in
  (`fillBlank`), and `sourceFiles`/`timesSeen`/`lastSeenAt` accumulate
  across every upload a contact appears in.
- **Contacts.tsx's own fields are read-only** — search (name/company/title/
  email/phone) and a sort dropdown (most recent/name/company/times seen),
  no per-contact field editing here. Editing a contact's own data still
  lives on the lead itself in Scanner/Library, deliberately, to avoid a
  second edit surface for the same person's data. A contact CAN be turned
  into a dated, prioritized follow-up task, though — see "Contact tasks"
  below; that's additive scheduling, not editing the contact's fields.
- Persistence is its own IndexedDB store (`STORE_CONTACTS`, `lib/db.ts`,
  `DB_VERSION` bumped 4→5) — same one-store-per-concern pattern as Library/
  History/Tasks, not folded into an existing store.

### Contact tasks (app/ only)

Per Jack: "add in a tasks section so contacts can be added as tasks for
given dates and priorities so sales reps know which contacts are the most
important." Reuses the existing Board task store rather than building a
parallel one — `lib/tasks.ts`'s `Task` gained two optional fields,
`contactId`/`priority` (`"high" | "medium" | "low"`, a new, separate concept
from the boolean lead-priority ⭐ elsewhere in the app), set only on a task
created from the Contacts page via the new `createContactTask`. Both are
optional so every ordinary Board task (created via the original
`createTask`, neither field set) is completely unaffected — per Jack's
explicit "change no functions" ask, **Board's own component was not
touched at all**. That's possible because a contact task's `text` has the
contact's name/company baked in at creation time (`"Follow up with {name}
({company}) — {note}"`), so it reads fine on the Board exactly like any
other task without Board needing to know contacts exist.
- Contacts.tsx: a "+ Task" button per contact row opens an inline form
  (date, priority, optional note) that calls `onAddContactTask`. A "Tasks"
  panel above the contacts table lists every task with a `contactId`
  matching a currently-loaded contact, sorted by priority (High first) then
  date — the "which contacts matter most, at a glance" view Jack asked for.
  Done/delete on a contact task go through the same `onToggleTask`/
  `onDeleteTask` App.tsx already had for the Board.
- `App.tsx`'s new `addContactTask(contactId, date, priority, text)` mirrors
  the existing `addTask`, just building the task via `createContactTask`.

**Bug found and fixed while wiring this up (predates this feature).**
`fileSignalRowsIntoGroup`'s `historyEntryId` argument — meant to stamp each
filed `StoredRow.__historyEntryId` with the History entry it came from, so
Library files can be traced back — was being passed a throwaway
`` `${Date.now()}` `` in both Scanner.tsx's direct-upload flow and
Library.tsx's upload-into-folder flow, never the real `HistoryEntry.id`.
That made every `__historyEntryId` on every filed Library row wrong,
silently, since the feature shipped — nothing before this session ever
read that field, so it went unnoticed. Fixed by having `onRecordHistory`
(the prop both components already call) return the created `HistoryEntry`,
and using its real `.id` for the Library filing call — reordered in
Library.tsx so History is recorded first. Caught because the new History
"Library-linked" override guard below depends on this field being correct;
verified with a live upload that the badge/override now actually fires.

### Contacts: scan-derived fields at a glance (app/ only)

Per Jack: "find the contacts matched snippet/summarized note post scan and
it being uploaded then stored in the platform same with the product line
and disposition from a glance." Proposed and approved before building (per
the standing proposal rule). `Contact` (`lib/contacts.ts`) gained four
optional fields — `category`, `matchedSnippet` (the same `notesSummary`
text Scanner already computes per row), `disposition`, `dispositionNote` —
populated from `ResultRow`, not the raw CSV row, since only a row that
clears detection has any of these to begin with. Most contacts (no
detection hit) simply read blank across all four; that's expected, not a
gap, same reasoning as the rest of Contacts' capture-scope design.

- `attachScanResultsToContacts(contacts, resultRows)` matches each
  `ResultRow` to an existing Contact via the exact same email-first/
  name+company-fallback key the CSV-merge path already uses, then
  overwrites (not `fillBlank`-merges) those four fields — this is meant to
  reflect the most recent scan's read of that lead, not accumulate stale
  values across multiple scans.
- Runs in two places: once inside `App.tsx`'s `recordHistory` (right after
  `mergeContacts`, using the freshly-scanned `ResultRow[]`) so category and
  matched snippet are populated the moment a lead is first scanned, and
  again inside `syncToHistory` for every subsequent Scanner-side edit
  (disposition, category reassignment, tier/cross-out — anything that
  already flows through `Scanner.tsx`'s `mutateResults`/`onSyncToHistory`).
- The second hook is not optional polish — it's why disposition works at
  all. A lead's disposition is always `"none"` at the moment it's first
  scanned and only ever set afterward (meeting booked / not interested /
  no contact yet / other, from the Scanner's per-row dropdown); a pure
  "snapshot at initial scan" would mean the Disposition column in Contacts
  could never show anything but blank, defeating the point of surfacing it
  at all. Reusing `onSyncToHistory` — already firing on every Scanner edit
  for the History-sync feature — costs nothing extra and keeps
  category/snippet/disposition in Contacts live-accurate to Scanner without
  a new plumbing path. (I'd originally scoped "live sync" to Jack as the
  more expensive option before realizing this hook already existed and is
  reused as-is — flagged here so the choice reads as fixed, not silently
  reversed.) Library's own separate per-lead editor (`StoredRow`, not
  `ResultRow`) is NOT wired to this — same deliberate scope line as the
  existing "Scanner edits don't auto-sync into filed Library rows" rule.
- `Contacts.tsx`'s table gained three columns: a Product line badge, a
  Disposition badge (note on hover), and a truncated Matched snippet (full
  text on hover). `Companies.tsx`'s expanded contact rows show the same two
  badges inline next to each contact. Both render a plain "—" when the
  field is unset.

## Nav restructure: Lead Library rename + Engage tab (app/ only)

Per Jack's explicit ask, proposed and approved before building (per the new
standing rule below): "Library" is renamed **"Lead Library"** everywhere a
person sees it — sidebar label, Home tile, the Home banner's "single source
of truth" line, History's Library-linked badge/override copy, the Scanner's
"Save to the Lead Library" checkbox, the Lead Library's own empty-folder
hint, Contacts' empty state, and the Backup/Restore tooltips. Nothing else
changed: the component file stays `Library.tsx`, `lib/library.ts`,
`LibraryEntry`/`LibraryGroup`, and every `libraryEntries`/`libraryGroups`
variable name are untouched — renaming those would be pure internal churn
with real regression risk for zero user-facing benefit.

**Board and Contacts are no longer their own top-level nav items** — both
now live as sub-tabs ("Tasks" / "Contacts," later joined by "Companies" —
see below) inside a new **Engage** view (`app/src/components/Engage.tsx`),
sitting between Lead Library and History in the sidebar. This is purely a
navigation regroup, same as the Google→Microsoft/Business Central View-tab
pattern elsewhere in the app but one level up (nav-level, not row-level):
`Engage.tsx` renders `TaskBoard` and `ContactsView` completely unchanged,
same props, same data — it only owns the tab switcher and its own `tab`
state (originally a button strip, since replaced by a dropdown — see
below). `App.tsx`'s `View` type
lost `"board"`/`"contacts"` and gained `"engage"`; the two separate render
blocks collapsed into one `<Engage ... />` that forwards every prop both
children need (`tasks`, `contacts`, and all their existing handlers).
Home's module grid collapsed the separate Board and Contacts tiles into
one "Engage" tile showing a combined stat (`N contacts · M open tasks`).
Contact tasks (the feature directly above) keep working exactly the same
inside Engage's Contacts sub-tab — verified live that adding a task there
shows up immediately in Engage's Tasks sub-tab.

### Companies + Engage's dropdown switcher (app/ only)

Per Jack: Engage should switch between Contacts/Companies/Tasks via "a drop
down feature ... on the main screen," not the button tab strip above —
`Engage.tsx`'s tab strip is now a single `<select>` (`EngageTab = "contacts"
| "companies" | "tasks"`, in that order per Jack's stated ordering; default
selection stays `"tasks"` for continuity with the pre-dropdown behavior).

**Companies** (`app/src/components/Companies.tsx`, `app/src/lib/
companies.ts`) is a brand-new third Engage tab — a company-level roll-up
computed from the existing Contacts array, not a new data source: no new
IndexedDB store, no new upload path, nothing filed differently. Per Jack:
"we will slowly build this out with more data fields and closer to an
actual Apollo down the road" — this is the seed of the Roadmap's "richer
company-level data" item, deliberately starting minimal.
- `groupContactsByCompany` groups by the exact-match normalized company
  name (case/whitespace-insensitive, no fuzzy matching — same convention
  Contacts' own dedup fallback uses), rolling up contact count, combined
  `timesSeen`, earliest/latest `firstSeenAt`/`lastSeenAt`, and the union of
  `sourceFiles` across every contact in that company. A contact with no
  company isn't grouped anywhere (not even an "Unknown" bucket) — deferred,
  not an oversight.
- Companies.tsx has no company-level fields of its own yet (still just
  a Contacts roll-up): search (company or contact name) and a sort
  dropdown (most recent/name/most contacts), no editing of the company
  itself. Clicking a company row expands it in place to list its
  contacts (name/title/email or phone) and, per the manual add-contact
  feature below, add one.
- No company-level tasks yet (Contacts' "+ Task" stays contact-only) —
  scoped out of this pass, flag if wanted next.

### Companies: manual "+ Add contact" (app/ only)

Per Jack: "add for companies an option to add another contact with their
first last name email title company also (because it could be a parent or
separate entity, phone number etc." A company's expanded row now has an
"+ Add contact" button opening an inline form (First/Last name, Title,
Company, Email, Phone). The **Company field is pre-filled with the row you
added from but stays freely editable** — exactly per Jack's own reasoning,
the new contact might actually belong to a parent or separate entity
rather than that exact company, so submitting with a different company
name correctly creates/joins a different company group instead of forcing
it into the one you started from (verified live: adding a contact from
"Adams Co" with company overridden to "Adams Holdings" created a separate
company, not a third contact under Adams Co).
- `lib/contacts.ts` was refactored so `mergeContactsFromParsedFiles`
  (CSV path) and the new `mergeManualContact` (this feature) both call a
  shared `mergeContactInputs` — same email-first/name+company-fallback
  dedup rules either way, so manually "adding" someone already on file
  merges into their existing record (additive — never blanks a field
  that's already filled in) instead of creating a duplicate. A manually
  added contact's `sourceFiles` gets the fixed label `"Manually added"`
  instead of a real filename.
- Threaded through as `onAddContact` (`App.tsx`'s new `addManualContact`
  → `Engage.tsx` → `Companies.tsx`), the same prop-drilling pattern
  `onAddContactTask` already uses.
- Per Jack, this is explicit direction for later, not built yet: a future
  LinkedIn integration, and richer company profile fields (estimated
  employees, industry, website) once Companies grows past a pure Contacts
  roll-up — see Roadmap.

## Shell — denser, product-grade visual pass + account panel (app/ only)

Per Jack: "less AI // more like a hubspot or apollo // keep functions etc
change none of that // back the backdrop less white space // include like a
bottom left account settings internal platform notes section." Confirmed
two open questions before building (per the standing proposal rule): the
account block is a **static identity block only** (this is a single-
password tool with no real user accounts — see Access & ownership — so
there's nothing to actually manage yet); its settings icon opens the
existing Cheat Sheet, since that's where rule tuning already lives, rather
than a new empty settings page. Platform Notes is a **persistent
scratchpad**, not a changelog.

- **Visual pass** (`styles.css`, `App.tsx`, `Home.tsx`) is styling/spacing
  only — no component's behavior, props, or data flow changed. `--bg` moved
  from a pastel mint to a cooler flat gray (`#eef0f2`), a new
  `--surface-sunken` token was added for filled chips/stat-pills, and
  paddings/radii were tightened across the header, sidebar nav items, and
  Home (header bar, module tiles) to read as a denser SaaS product rather
  than an airy AI-generated landing page. The brand hues (`--ink`,
  `--accent`) are deliberately unchanged — those are the actual Wired CIO
  brand, not part of what Jack asked to change. **Home's hero** went from a
  large full-bleed gradient marketing card to a flat bordered header strip
  with a short greeting/mission line plus a compact stat-pill row (Lead
  Library/Contacts/Open tasks/Uploads counts) — the same live counts it
  already had, just laid out like a dashboard summary bar instead of a
  hero banner. Module tiles are the same tiles, just smaller (tighter
  padding/gaps, no separate "Open →" line — the whole tile is already the
  click target). Every other view (Scanner/Lead Library/History/Engage/
  Contacts/Companies/Cheat Sheet) inherits the new tokens automatically
  through the shared CSS variables and wasn't touched component-by-
  component this pass — expect a follow-up density pass on their own
  table paddings if more tightening is wanted, per the usual "start
  somewhere then fine tune."
- **`AccountPanel`** (`app/src/components/AccountPanel.tsx`) is pinned to
  the bottom of the sidebar via a flex-column `<aside>` in `App.tsx`
  (`nav` now scrolls independently in its own flex item — the existing
  "scroll option" behavior from the Shell's original build is unchanged —
  while `AccountPanel` sits below it via `margin-top: auto`, always in
  view). Originally a static "Jack · Wired CIO Sales" identity block — see
  "Profile & Access" below for how it became a real, editable one. A
  separate settings button calls the same `setShowCheatSheet(true)` the
  floating Cheat Sheet button already uses — no new settings surface.
- **Platform Notes** (`app/src/lib/platformNotes.ts`) is a single free-text
  scratchpad — one record, one string — for internal notes about the
  platform/build itself, explicitly separate from the per-lead
  `dispositionNote`/Library notes that already exist. A "📝 Platform
  notes" button under the account block opens a small popover (bottom-
  left, near its trigger) with a `<textarea>` that autosaves 500ms after
  the last keystroke — no explicit save button, matching the low-friction
  feel of a real scratchpad. New IndexedDB store (`STORE_PLATFORM_NOTES`,
  `lib/db.ts`, `DB_VERSION` bumped 5→6) — same one-store-per-concern
  pattern as every other store here.

## Global header search (app/ only)

Per Jack: "add in a search bar the top right a bit below lock so i can
search by contatcs companies or phone number etc." `HeaderSearch.tsx` sits
in the header's right column, stacked under the Lock button (`App.tsx`
turned that corner into a `flex-direction: column` group). Searches the
existing Contacts directory only — no new data source, since a Contact
already carries company and phone (see lib/contacts.ts's `searchContacts`,
reused as-is). As-you-type dropdown shows up to 6 matching contacts
(name/company/phone); clicking one, or hitting Enter, navigates to
Engage's Contacts tab with that search already applied.
- `Engage.tsx` gained optional `initialTab`/`initialContactsSearch` props,
  and `Contacts.tsx` gained `initialSearch` — both seed-only (read once on
  mount via `useState(initial || ...)`), which works because `App.tsx`
  only ever renders `<Engage>` when `view === "engage"`, so it fully
  unmounts/remounts on every navigation into the tab. `App.tsx` holds a
  small `engageEntry` state (`{ tab?, contactsQuery? }`) that
  `HeaderSearch`'s `onJumpToContacts` sets before switching `view` to
  `"engage"`. The sidebar's own Engage nav button explicitly resets
  `engageEntry` to `{}` on click, so navigating there normally (not via
  search) always lands back on the Tasks tab instead of replaying a stale
  search.

## Profile & Access (app/ only)

Per Jack: "add in a section for account and profile so i can build out
others being allowed access and then start building around user policies
etc." Confirmed scope before building (per the standing proposal rule,
and because this is the single largest guardrail in this file): **UI
scaffolding only, one real local user, no backend change** — this app has
no shared database, so a second person "invited" here still couldn't see
Jack's data no matter what UI exists. Real multi-user access is a separate,
much larger effort (a hosted backend + database) that hasn't been started.
- `lib/profile.ts` replaces the account block's hardcoded "Jack · Wired
  CIO Sales" with a real, editable, locally-persisted record (name/role/
  org) — new IndexedDB store (`STORE_PROFILE`, `DB_VERSION` bumped 6→7).
  Same one-user-only posture as everything else in Access & ownership,
  just no longer hardcoded in JSX.
- Clicking the account row (now a button, `AccountPanel.tsx`) opens
  `ProfileAccess.tsx` — a modal with two sections: **Your profile** (the
  editable name/role/org form above) and **Team & access**, which lists
  the one real user ("you," tagged "Owner") plus a deliberately **disabled**
  "+ Invite teammate" button with an explanatory note underneath about why
  (no shared backend yet) — chosen over a working-looking invite that
  would silently do nothing, which would be actively misleading. This is
  the seed for the Roadmap's "user accounts/login policies" item; role-
  based policies (Owner/Admin/Rep) are named in the copy as direction, not
  implemented.
- The settings gear (previously inline in the account row) is now its own
  full-width button below it, since the row itself is the profile-modal
  trigger — still opens the same Cheat Sheet, nothing else changed there.

## History: Clear/delete with a Library-linked override (app/ only)

Per Jack: a way to clear History wholesale or delete individual imports,
but "if there's a file saved in the library" tied to that entry, deleting
it needs a typed **"override"** confirmation first — not a plain browser
confirm — since it would sever the Library's sync-back link to that entry's
original scan (see Library architecture above on `__historyEntryId`/
`onSyncToHistory`), even though the filed Library copy's own data is
untouched either way.
- `History.tsx` computes `linkedHistoryIds` from the `libraryEntries` prop
  (now passed in from `App.tsx`) — every `StoredRow.__historyEntryId` across
  every Library file. A History card whose id is in that set shows a small
  "📚 Library-linked" badge and, on delete, opens `OverrideModal` (typed
  "override," case-insensitive, required before the button enables) instead
  of deleting. An unlinked entry still gets a plain `window.confirm` (not
  silent — this is also new, there was no confirmation of any kind before).
- **Clear History** (new toolbar button) applies the same rule at the batch
  level: if ANY currently-loaded History entry is Library-linked, clearing
  requires the same override modal; otherwise a plain confirm. `App.tsx`'s
  new `clearHistory()` deletes every entry from state and IndexedDB.
- The Library files themselves are never touched by any of this — only
  History entries and their `__historyEntryId` back-link are affected.

## Scanner: layout condensing + Lead Library file picker (app/ only)

Per Jack: reorganize Scanner's UI for readability without changing any
function/feature, plus a new way to pull a file already sitting in the
Lead Library back into Scanner without leaving the screen first. Proposed
and approved before building (per the standing proposal rule) — including
confirming the existing app-wide password gate (locked until unlocked,
per-browser, always locked on a fresh browser/artifact URL — `lib/auth.ts`)
already covers "Scanner should always need a password," no change needed
there.

- **Layout only, zero behavior change**: the landing screen's "Save to
  Lead Library" checkbox/month picker now sits in its own bordered card
  instead of a floating centered row; Recent uploads and the High Priority
  panel got the same card treatment. On the results screen, the tier tabs,
  Duplicates/Priority toggles, product-line filter buttons, and the
  Google→Microsoft/Business Central/Sales-CRM "View:" sub-tabs — previously
  four separate loosely-spaced rows — are now visually grouped inside one
  bordered container. Every button/toggle/filter keeps its exact prior
  behavior; only spacing and grouping changed. Scanner's card backgrounds/
  borders/muted text now pull from the same `--surface`/`--border`/
  `--muted`/`--accent` tokens the rest of the app (Home, sidebar,
  AccountPanel) already uses, instead of one-off hex values, for visual
  consistency with the density pass documented above.
- **New: "Or load from the Lead Library" picker**, next to the New Upload
  card on Scanner's landing screen — a Folder dropdown (`libraryGroups`,
  already a Scanner prop) followed by a File dropdown scoped to that
  folder's files (`getFolderEntries`, `lib/library.ts` — each of the
  up-to-3 files a folder can hold, plus an "All files (combined)" option
  via `getCombinedFolderExport` when a folder has more than one). "Load"
  re-parses the selected file's stored `rawText` (`parseCSVText`) and runs
  it through the exact same path `handleFiles` already uses for a fresh
  upload — `scanParsedFiles` → `setResults`/`setUploadedFiles` →
  `onRecordHistory` — so it behaves identically to a brand-new scan of
  that CSV: current rule overrides apply, a new History entry is created,
  and (as with Library's own pre-existing "Load into Scanner" button) it
  does NOT re-file into the Lead Library, since the file loaded is already
  filed. This is a second entry point onto behavior that already existed
  (Library.tsx's own `handleLoad`/`onLoadIntoScanner`), not a new data
  path — no new IndexedDB store, no new persisted state.
- Verified live: uploaded a CSV with Save-to-Lead-Library checked, filed
  successfully, started over, then used the new picker (August 2026 →
  Dynamics 365) to pull the same lead back into a fresh Scanner session —
  confirmed the row reappears with its original detection/tier/category
  intact and the consolidated filter bar/landing cards render correctly.

## Contacts: detail view, LinkedIn, and outreach tracking (app/ only)

Per Jack: click a contact to see more info, a LinkedIn link, and a way to
track calls/emails/status per contact — plus, for Companies, a real "card"
view and the same call/email/status editing. Proposed and approved before
building (per the standing proposal rule), including a follow-up
clarification on how live Apollo enrichment could actually work (see
below) and Jack's explicit "as I select I don't want to have too much
going on in the background yet I can't see."

- **`ContactDetail.tsx`** (new) is a modal opened by clicking a contact's
  name in `Contacts.tsx` or inside a company's expanded row in
  `Companies.tsx` — same shared component, same `onUpdate(patch)` callback
  wired to `App.tsx`'s new `updateContact(id, patch)`. Shows every field
  Contacts already had (including the scan-derived category/disposition/
  matched-snippet from the feature above) plus two things editable ONLY
  here.
- **LinkedIn — no automatic profile match.** Jack's original ask was a
  hyperlink derived from "first and last name with their company and
  title having to match" — there is no deterministic way to do that;
  LinkedIn profile URLs are arbitrary slugs, not derivable from a name/
  company/title rule, and this app has no LinkedIn API access regardless.
  What's built instead: a "Search LinkedIn ↗" link that opens LinkedIn's
  own people-search prefilled with name + company (always available, no
  network call from this app at all), plus a manual `linkedinUrl` field
  (`Contact.linkedinUrl`, `lib/contacts.ts`) to save the real profile URL
  once you find it. See Apollo enrichment below for the closest thing to
  an automatic match this app actually has.
- **Outreach tracking — a new, separate concept from scan-derived
  `disposition`.** `Contact` gained `callCount`, `emailCount`,
  `outreachStatus` (`"not-contacted" | "contacted" | "contacted-
  successfully" | "not-interested" | "meeting-booked"` —
  `OUTREACH_STATUS_META`/`OUTREACH_STATUS_ORDER`, `lib/contacts.ts`).
  Deliberately kept separate from the existing `disposition`/
  `dispositionNote` fields documented above: those are a read-only
  snapshot of the Scanner's own lead-qualification status (synced via
  `onSyncToHistory`), while this is a directly-editable outreach-activity
  tracker with its own state set and two counters that have no Scanner
  equivalent at all. Edited via `ContactDetail`'s stepper counters and a
  status dropdown; shown as a badge + counts in `Contacts.tsx`'s new
  "Outreach" column and in `Companies.tsx`'s contact rows.
- **Companies as a "card."** Per Jack, a company's expanded row in
  `Companies.tsx` now opens with a stat strip (Calls made, Emails sent,
  Contacted N/total, Meetings booked — `Company.totalCalls`/`totalEmails`/
  `contactedCount`/`meetingBookedCount`, computed by
  `groupContactsByCompany` in `lib/companies.ts`) before listing contacts.
  Read-only there, per Jack's own call: outreach is tracked per person,
  Companies only sums it up. Each contact in the list is now clickable,
  opening the same `ContactDetail` modal.

### Apollo enrichment — a real, viewer-gated network dependency

Per Jack's explicit approval, after a clarifying round on the only way
this can actually work: Contacts data lives in the VIEWER's own browser
(their local IndexedDB, once they open the published Artifact) — it never
reaches a Claude Code session, so there's no way to run a one-time
enrichment pass from outside the app. The only real option is a live
in-app button that calls Apollo using the viewer's OWN connected Apollo
account via the Artifact `mcp` runtime capability — this IS a new network
dependency shipped in the product, flagged per this file's own
Working-style rule on that specifically, and gated entirely behind
whether the viewer (Jack) has Apollo connected in his claude.ai account.
Nothing here uses a credential this app holds itself — there isn't one.

- **Explicit and selection-driven only** — per Jack: "this should be as i
  select i dont want to have too much going on in the background yet i
  cant see." Nothing runs automatically, ever. `Contacts.tsx` gained row
  checkboxes and an "Enrich via Apollo" button that only appears once at
  least one contact is selected (capped at 10 per click — Apollo's own
  bulk-match limit — the button disables past that with a message rather
  than silently chunking into multiple background calls). Every contact's
  outcome (matched/no-match/error) is listed individually right below the
  button, never collapsed into one spinner or banner.
- **`lib/apolloEnrich.ts`** (new) calls the viewer's Apollo connector via
  `window.claude.use("mcp")` (see the artifact-capabilities skill/
  `claude.d.ts`/`mcp.d.ts`) — `checkApolloAvailability()` and
  `enrichContactsViaApollo(contacts)`, the latter calling Apollo's
  people-bulk-match tool with name/company/email per contact and reading
  back `linkedin_url` when Apollo returns a confident match (silently
  `"no-match"` otherwise — normal, not an error). A matched result writes
  straight to `Contact.linkedinUrl` via the same `onUpdateContact` path
  the detail modal uses.
- **Connector name isn't knowable from a build session** — Apollo tools
  were rehearsed directly (not guessed) via this session's own
  `mcp__Apollo_io__apollo_people_match`/`apollo_people_bulk_match` calls
  against synthetic test data, to learn the real request/response shape
  (a single match returns `{person: {...}}`; bulk returns `{matches:
  [...]}`, parallel to the input array, `null` for no match — confirmed
  live, 0 credits consumed on a non-match). But the exact CONNECTOR
  DISPLAY NAME Jack's own claude.ai account uses for Apollo can't be
  observed from here. `findApolloServer()` in `apolloEnrich.ts` resolves
  it defensively at call time — `listTools()` and match any connector
  whose name contains "apollo" (case-insensitive) among what's actually
  available to the viewer, rather than a hardcoded guess. The Artifact
  publish's `capabilities.mcp.servers` manifest (see the next "CRM"
  publish) needs to list Jack's actual connector display name as a
  candidate `server` entry for `listTools()` to ever surface it at all —
  if the button reports "Apollo isn't connected" despite Apollo being
  connected in his claude.ai account, the fix is adding the exact display
  name shown there to that manifest, not a code change.
- **Not yet verified against a real Apollo call from inside the deployed
  app** — everything up to the `window.claude.use("mcp")` boundary was
  verified live in this session's own Playwright browser (detail modal,
  LinkedIn manual field, outreach counters/status, selection UI, Companies
  rollup); the actual live Apollo round-trip only exists inside the real
  claude.ai Artifact viewer with Jack's own connected account, which this
  build/test environment cannot reach. First real test happens when Jack
  uses the button after the next publish.

### Company enrichment — paused mid-design (app/ only, not built)

Per Jack: enrich company-level data too (location, industry, employee
count, corporate phone if available, an overview — the same "About"
section data Apollo shows on a company profile), using the org data
already nested in a person-enrichment response when present. A design was
proposed and approved (new `CompanyProfile`/`STORE_COMPANY_PROFILES`
store, `groupContactsByCompany` merging it onto the existing rollup,
fillBlank-style merge on re-enrichment) and the organization-enrich
response shape was rehearsed live against Apollo's own public domain
(`apollo.io` — 1 credit, approved by Jack first, since that endpoint is
NOT free like the person-match tools already shipped: `industry`,
`estimated_num_employees`, `raw_address`/`city`/`state`/`country`,
`short_description`, `website_url`, `logo_url` all came back populated; no
`phone` field was present on that particular response — Apollo's org data
doesn't always carry one, consistent with Jack's own "if able").

**Then paused before any UI/store code was written**: Jack's explicit
follow-up — "I want to select on which contacts I am going to enrich data
with I want to slowly be sure this doesn't break anything or dump too
much data at once" — ruled out the auto-populate-on-person-enrichment
path from the original design (silently saving company data as a side
effect of enriching a contact). Whenever this resumes, company enrichment
needs to be its OWN explicit, selective action — same pattern as the
already-shipped Contacts "Enrich via Apollo" (pick specific companies,
click a button, see the per-company cost and outcome) — not a background
side effect of anything else. The one inert schema change made while
exploring this (`STORE_COMPANY_PROFILES` in `lib/db.ts`) was reverted;
nothing related to this feature exists in the codebase yet.

**Direction for later, per Jack**: the real point of enriching company
(and contact) data isn't the data for its own sake — it's to eventually
filter/narrow down or remove leads based on it, feeding into a future
qualification pass the same way the Scanner's own detection engine
already qualifies a lead into Strong Signal/Needs Review/Bad Leads today.
Not scoped or designed yet; captured here so it isn't lost, same as the
rest of this Roadmap section.

### Design/bug review pass (app/ only)

Per Jack's ask to "check all the design look for bugs re scan" — a full
read-through of the app's recent code plus a live Playwright sweep of
every view (Home, Scanner landing/results, Lead Library, History, Engage's
three tabs, Contact detail, header search, Profile & Access, Platform
Notes, Cheat Sheet). No visual/design regressions found across any view —
every screen still renders cleanly against the shared token set. Two real
bugs found and fixed:

- **`ContactDetail.tsx` never rendered the scan-derived `disposition`** —
  it was checked as one of three conditions that reveal the "From the
  last scan" panel, but only the category badge and matched-snippet text
  were actually drawn inside it. A contact whose only last-scan signal
  was a disposition (no category, no snippet) showed an empty panel, and
  no contact ever saw its disposition in the detail modal at all — present
  in `Contacts.tsx`'s table, missing from the one place Jack asked for "a
  contact page you can click into and see more info." Fixed: the panel
  now renders a disposition badge (with the note on hover) alongside the
  category badge. Verified live: set a lead's disposition to "Not
  interested" in Scanner, confirmed both the Dynamics 365 category badge
  and the Not interested badge render together in the detail modal.
- **`lib/apolloEnrich.ts` mishandled every real Apollo failure.** A
  connector-call rejection from `mcp.callTool`/`mcp.listTools` is a plain
  `McpError` object (`{code, message, ...}`, per the artifact-
  capabilities skill's `mcp.d.ts`), never a real `Error` instance — so the
  original `err instanceof Error ? err.message : "..."` check was always
  false for it, silently discarding the runtime's actual message and
  collapsing every distinct failure (expired Apollo auth, no connector,
  a genuine tool error) into one generic "Apollo call failed." — exactly
  the anti-pattern `mcp.d.ts` calls out by name ("never collapse all
  failures into one generic banner"). Fixed with `describeApolloError()`,
  which reads the real `McpError` shape and gives specific guidance for
  `needs_reauth`/`server_not_connected`/`selection_required`; also
  wrapped the previously-unguarded `findApolloServer()` call inside
  `enrichContactsViaApollo` so a raw `McpError` can't leak past this
  module uncaught.

Findings surfaced but NOT changed (judgment calls, not correctness bugs —
flagged for Jack rather than decided unilaterally):
- Apollo match results carry a `title` field that's captured but never
  applied to `Contact.title` or shown anywhere — dead data today. Could
  fill a blank title, or show it in the per-contact outcome line;
  unclear which Jack wants, if either.
- Contacts.tsx's selection (and the "Enrich via Apollo" outcome list)
  isn't cleared after a run completes, unlike Scanner's bulk-action bar,
  which clears selection after every "Apply." Selecting new contacts and
  running enrichment again works fine either way — this is a minor
  consistency nit, not a functional bug.
- `Companies.tsx`'s "+ Add contact" form lets the pre-filled Company
  field be cleared entirely; submitting with a blank company still saves
  the contact, but it won't group under any company (`groupContactsByCompany`
  skips contacts with no company name) — an edge case only reachable by
  deliberately clearing the field.

## Cheat Sheet relocation + dated Platform Notes (app/ only)

Per Jack: remove the floating Cheat Sheet button and its Settings-gear
entry point, and fold it into one panel with Platform Notes as a tab —
plus Platform Notes itself becomes a real dated/titled log instead of one
free-text scratchpad. Proposed and approved before building (per the
standing proposal rule), including confirming what happens to an
already-saved note (migrated into a dated entry, not discarded).

- **One shared modal, two tabs, not two separate popups.** The floating
  📋 button (bottom-right, `App.tsx`) and its `onClick` are gone entirely.
  `AccountPanel`'s Settings gear (`onOpenSettings`) and its "📝 Platform
  notes" trigger (new `onOpenNotes` prop) both now open the same panel —
  Settings opens straight to the Cheat Sheet tab, Platform Notes opens to
  the Notes tab — via one `App.tsx` state, `notesPanelTab: "notes" |
  "cheatsheet" | null`, replacing the old `showCheatSheet` boolean.
  `CheatSheet.tsx` gained an optional `onSwitchToNotes` prop (only passed
  from this entry point) that draws a small tab strip so you can flip
  back to Notes without closing — additive, no change to Cheat Sheet's
  own content or its other call site (there isn't one anymore, but the
  prop is optional so nothing else breaks if `CheatSheet` is ever opened
  standalone again).
- **Platform Notes is now `PlatformNoteEntry[]`, not one string.**
  `lib/platformNotes.ts` replaced `loadPlatformNotes(): string` /
  `savePlatformNotes(text)` with `loadPlatformNotes(): PlatformNoteEntry[]`,
  `addPlatformNote(title, body)`, `deletePlatformNote(id)` — each entry
  auto-stamps `createdAt` (title is user-given, defaults to "Untitled" if
  left blank). Still `STORE_PLATFORM_NOTES` — no `DB_VERSION` bump needed,
  since the store was already keyed by `id` and previously held exactly
  one fixed-id row; it now holds one row per entry instead.
- **Migration, not data loss.** A browser that still has the old
  single-blob record (`id: "platform-notes"`, a `text` field) gets it
  converted into the first dated entry (titled "Untitled", `createdAt`
  taken from the old record's `updatedAt`) the first time `loadPlatformNotes()`
  runs, then the legacy record is deleted so it's not re-migrated on every
  load. An old record that was empty is just cleaned up, nothing created.
- **`PlatformNotes.tsx`** (new) — "+ New note" opens an inline title+body
  form; entries list newest-first, each showing title, timestamp, body,
  and a delete button. "Go back on a calendar day basis" (Jack's ask) is a
  day-filter dropdown built from the distinct calendar days notes exist on
  (`dayKeyOf()`, local calendar day — not UTC — so it matches what the
  entry's own timestamp reads as), each option showing that day's entry
  count; "All days" clears the filter.
- Orphaned CSS from the old inline popover (`.notes-popover` bare class,
  `.notes-textarea`, `.notes-popover-footer`) removed from `styles.css`.
  `.notes-popover-backdrop`/`-header`/`-close` were kept — `ProfileAccess.tsx`
  still reuses those for its own modal shell, unrelated to this change.
- Verified live: floating button confirmed gone from Home; opened via
  both the Settings gear (lands on Cheat Sheet) and the Platform Notes
  trigger (lands on Notes); added a dated note, switched tabs both
  directions without losing it, closed and reopened cleanly; Home's own
  Cheat Sheet module tile still opens the same shared panel correctly.

## Sticky crossed-out/disposition state (app/ only)

Per Jack: "if a contact ever becomes crossed out it should stay crossed
out until that command is undone manually even with new uploads/scan
history, especially with dispositions for the lead or contact." Proposed
and approved before building (per the standing proposal rule) — this
changes core Scanner semantics (what crossing a row out and setting its
disposition actually mean across uploads), not a cosmetic tweak.

- **The gap**: `scanParsedFiles` always builds a brand-new `ResultRow` per
  row with `crossedOut: false`/`disposition: "none"` hardcoded, regardless
  of anything set on that same person in a prior upload. Since Contacts
  already tracks the same real person across every upload (email-first/
  name+company dedup), a re-upload — a fresh CSV export, or the same file
  scanned again — silently reset both fields to blank every time.
- **`Contact` gained `crossedOut`** (`lib/contacts.ts`), alongside the
  existing scan-derived `disposition`/`dispositionNote`. Unlike
  `category`/`matchedSnippet` (a pure per-scan snapshot), `crossedOut` and
  `disposition` on Contact are now the PERSISTENT source of truth for that
  person, not a snapshot of the latest scan.
- **`applyStickyState(rows, contacts)`** (new, `lib/contacts.ts`) runs
  immediately after every fresh `scanParsedFiles()` call — Scanner.tsx's
  `handleFiles` (drag/drop upload) and `loadFromLibraryPicker` (the
  Folder→File picker), and `App.tsx`'s `loadParsedFilesIntoScanner` (the
  Library's own "Load into Scanner") — and BEFORE those rows are ever
  shown or recorded. For each row, it looks up the matching Contact (same
  `buildContactIndex`/`lookupContact` helpers `attachScanResultsToContacts`
  already used, now shared rather than duplicated) and, if that Contact
  already has `crossedOut: true` and/or a real (non-"none") `disposition`,
  carries it onto the fresh row before anything else touches it.
- **The only way out is the manual toggle, same as before.** Crossing a
  row back out (or in) in Scanner already flows into its Contact via
  `onSyncToHistory` → `attachScanResultsToContacts` — unchanged, except
  that function now also writes `crossedOut` (it previously synced
  category/snippet/disposition only). Since `applyStickyState` runs
  before that sync path ever sees a fresh row, there's no feedback loop —
  a freshly-seeded row just round-trips its own already-correct value
  back onto the Contact untouched until someone actually toggles it.
- Verified live: crossed out and dispositioned a lead in one upload;
  uploaded a second, unrelated CSV containing the same person (different
  file, different wording) and confirmed both the strikethrough styling
  and the disposition carried forward automatically, with zero manual
  action; manually un-crossed it on that second upload; uploaded a THIRD
  time and confirmed the un-cross stuck (no longer crossed out) while the
  disposition — never touched — still correctly carried forward,
  confirming the two track independently and each only changes via its
  own explicit action.

### Disposition row-color + auto-cross-out on "Not interested" (app/ only)

Per Jack: "when a disposition is logged the contact row should change
with appropriate color — blue being meeting booked, red being not
interested, for now" — plus a follow-up in the same breath: "if not
interested is selected, cross their name out also automatically, for
now." Both are direct, concrete asks building on already-shipped
mechanics (the existing disposition badges, the sticky-crossed-out
feature above), so built directly without a separate proposal round.

- **Meeting booked recolored to blue** (`DISPOSITION_META["meeting-
  booked"]`, `lib/detection.ts`) — was green (`#2CC295`, the same green
  used for "Strong Signal" elsewhere, which is why it's changing); now
  `#0A66C2`/`#EAF3FC`, reusing the exact blue already established by the
  "Search LinkedIn" button rather than inventing a new one. Not-interested
  stays the red it already was (`#B5443B`/`#FBEAE8`).
- **Row-level tinting, not just the badge.** The whole row now takes the
  disposition's `bg` color when it's "meeting-booked" or "not-interested"
  — Scanner's results table (`Scanner.tsx`, alongside the existing
  duplicate-row tint, which still takes priority since it's rarer and
  already-established), Contacts.tsx's table, and each contact line
  inside a Companies.tsx expanded card. Every other disposition (none,
  no-contact, other) is unstyled — "for now," per Jack's own qualifier;
  more colors for the rest is a natural follow-up, not scoped yet.
- **Auto-cross-out is a one-way trigger, not a toggle-sync.** Setting a
  row's disposition to "Not interested" (`setDisposition`, and the bulk
  `setDispositionForSelected`, both `Scanner.tsx`) also sets
  `crossedOut: true` on that same row — which immediately shows as
  strikethrough (Scanner already draws that from `crossedOut`) and, via
  the sticky-state feature above, persists into that person's Contact
  record and every future upload of them, exactly like a manual cross-out
  would. Deliberately does NOT auto-uncross if the disposition later
  changes away from "Not interested" — `crossedOut` stays exactly what
  the sticky-state feature already established: manual-undo-only.
- **Contacts.tsx and Companies.tsx now also render `crossedOut` visually**
  (strikethrough on the contact's name) — this data existed on `Contact`
  since the sticky-state feature but was never actually displayed there
  before; now that a disposition change can set it automatically, it
  needed to be visible in both places disposition already shows.
- Verified live: set a lead to "Meeting booked" in Scanner, confirmed the
  row background matched the new blue exactly (`rgb(234, 243, 252)`);
  changed it to "Not interested," confirmed the row turned the existing
  red, the company/contact cells struck through with zero additional
  clicks, and both the red tint and strikethrough carried into the
  Contacts table for the same person.

### "Booked" stamp on meeting-booked leads (app/ only)

Per Jack: "Put a red word 'Booked' in small leads above the company name
for a lead if the disposition is selected as meeting booked like a stamp
also registered to book leads." A concrete, unambiguous UI ask building
directly on the disposition mechanics above, so built without a separate
proposal round.

- **`components/BookedStamp.tsx`** (new, shared) — a small bordered,
  slightly rotated red "BOOKED" label (`#B5443B`, the same red already
  used for the Not-interested disposition/badge), deliberately red rather
  than the Meeting-booked disposition's own blue so it reads as a distinct
  marker/stamp rather than a restatement of the row/badge color already
  showing the same status.
- Rendered wherever a lead or contact's company/name is shown and
  `disposition === "meeting-booked"`: Scanner's results table (above the
  company name), Contacts.tsx's table (above the company cell), and
  Companies.tsx's expanded company card (above each contact's name in the
  per-contact row list). One shared component, three import sites — same
  pattern as `DISPOSITION_META`/`CATEGORY_META` badges elsewhere in the
  app, chosen over three separate inline definitions so the stamp's look
  can't drift between views.
- Purely a visual marker — doesn't change `disposition`, doesn't add a new
  field, doesn't touch downloads/filing/History. Reads directly off the
  disposition value each view already had.
- Verified live: set a lead's disposition to "Meeting booked" in Scanner,
  confirmed the red "BOOKED" stamp renders above the company name in
  Scanner's table, then confirmed the same stamp renders above that
  person's name in both the Contacts table and Companies' expanded card.

### Company website field, auto-derived from email domain (app/ only)

Per Jack: "Create a place where the company website can be linked in the
contact//set a rule to use the email domain to figure that out and map it
properly//this will help ti build out the linkdeln eventualyly also."
Proposed via AskUserQuestion; the question went unanswered while Jack
moved on to other requests, and his later "run through all these proposed
updates" made clear he wanted forward progress rather than more blocking
dialogs — built to the proposed default below.

- **`Contact.companyWebsite?: string`** (`lib/contacts.ts`) — auto-filled
  the first time a contact with an email and no website on file is merged
  (`deriveCompanyWebsite(email)`, called from both branches of
  `mergeContactInputs` — new contact and merge-into-existing), and never
  overwritten afterward by a later auto-derivation, same `|| ` precedence
  pattern `fillBlank` already uses elsewhere in this file — whether the
  existing value came from auto-derivation or a manual edit, it wins.
- **Free/personal providers are explicitly excluded** — a fixed
  `FREE_EMAIL_DOMAINS` set (gmail, yahoo, outlook, hotmail, icloud, aol,
  live, msn, proton, mail.com, gmx, yandex, zoho, and the big three
  consumer ISPs) — someone's `gmail.com` address says nothing about their
  employer's domain, so those are left for manual entry instead of
  silently deriving a wrong website.
- **`ContactDetail.tsx`** gained a "Company website" section, same
  editable-field-plus-save-button pattern as the existing LinkedIn field
  right below it (deliberately adjacent — per Jack's own "this will help
  build out the LinkedIn eventually" framing, company website is a step
  toward that, not a separate concern), with copy that tells you whether
  the value shown was auto-filled or needs manual entry. Editing and
  saving overrides the auto-derived value the same way the LinkedIn field
  already works.
- Scoped to `ContactDetail.tsx` only for now, not surfaced in the
  Contacts/Companies table columns — matches the proposed default; flag if
  a table column or Companies-level display is wanted next.
- Verified live: uploaded a contact with a real company domain
  (`dana@diazconsulting.io`) and confirmed `https://diazconsulting.io` was
  auto-filled and shown as a working link; uploaded a second contact on
  `gmail.com` and confirmed the field stayed blank with the "no domain to
  derive" hint instead of guessing a wrong website, then manually saved a
  website for that contact and confirmed it persisted as a link.

### Disposition-grouped view (app/ only, Contacts)

Per Jack: "create a place where all selected disposition leads are
stored also//this will be important for knowing where a lead stands how
many times they've been contacted and so forth//will eventually tally
how many outbound call attempts have been made there." Proposed via
AskUserQuestion; the question went unanswered while Jack moved on to
other requests, so built to the proposed default per his later "run
through all these proposed updates" instruction, same as the company
website field above.

- **Filter bar on `Contacts.tsx`**, above the table: "All" plus one
  button per `DISPOSITION_ORDER` value (No disposition/Meeting booked/
  Not interested/No contact made/Other), each showing a live count. Reads
  `Contact.disposition` (already persistent/sticky per the earlier
  sticky-state feature — this is filtering on existing data, not adding a
  new field) — no new store, no new persistence path.
- Counts and the filter itself apply on top of the existing search box
  (a typed search narrows the counts too) but are independent of table
  sort — `searched` (search+sort applied) feeds both `dispositionCounts`
  and the further disposition-filtered `filtered` list, so switching
  disposition buckets never resets whatever's typed in search.
- **Aggregate summary strip** — appears only once a specific disposition
  is selected (not on "All," where a cross-bucket sum isn't a meaningful
  number): contact count in that bucket, plus total calls made and total
  emails sent summed across it — a first cut at Jack's "tally how many
  outbound call attempts have been made" ask, using the `callCount`/
  `emailCount` fields Contacts' outreach tracking already had.
- Verified live: uploaded 3 contacts, set one to Meeting booked (3 calls/
  2 emails via the detail modal's counters), confirmed the filter bar
  showed correct live counts (All 3 / No disposition 2 / Meeting booked 1
  / others 0), clicking "Meeting booked" narrowed the table to that one
  contact and showed a summary strip reading "1 contact · 3 total calls
  made · 2 total emails sent," and clicking back to "All" restored all 3
  rows.

### "On CRM" marker (app/ only)

Per Jack: "Add in a feature i can mark onCRM." Confirmed via
AskUserQuestion before building (ambiguous enough — "on CRM" needed a
read — and this adds a new field, so it's not a one-liner): a sticky,
purely manual per-contact flag meaning "this person is already logged in
the real CRM (Dynamics 365/HubSpot)" — distinct from the scan-derived
`disposition` and the directly-editable `outreachStatus`, neither of
which mean "on file elsewhere."

- **`Contact.onCrm?: boolean`** (`lib/contacts.ts`) — never set by any
  scan/sync/merge path, only by the explicit toggle in `ContactDetail.tsx`
  (a button under the name/title header, "Mark as On CRM" → "✓ On CRM"
  once set, calling `onUpdate({ onCrm: !contact.onCrm })`). Persists the
  same way every other Contact field does — no new store.
- **`components/OnCrmBadge.tsx`** (new, shared) — a small green "✓ On CRM"
  pill using the app's brand accent green rather than a status color,
  since this is a tracking marker ("already handled elsewhere"), not a
  lead-qualification signal like the disposition badges. Same
  shared-component pattern as `BookedStamp.tsx`.
- Shown next to the contact's name wherever one appears: Contacts.tsx's
  table, Companies.tsx's expanded per-contact rows, and — read-only,
  since Scanner has no per-row contact editor — Scanner's results table.
  Scanner looks up the matching Contact via the same `buildContactIndex`/
  `lookupContact` helpers `applyStickyState` already uses (now exported
  from `lib/contacts.ts` for this), memoized once per `contacts` prop
  change rather than looked up freshly on every render.
- **Bug caught before shipping**: the first pass added the Scanner-side
  `buildContactIndex` lookup as a `useMemo` placed AFTER Scanner's
  `if (!results) return …` early-return guard — a real rules-of-hooks
  violation (React error #310, confirmed live via a Playwright console
  listener) since the hook would run on some renders and not others.
  Fixed by moving it up alongside Scanner's other `useMemo` calls, all of
  which sit before that early return.
- Verified live: toggled "On CRM" for a contact from the detail modal,
  confirmed the badge appears in Contacts' table, Companies' expanded
  card, and Scanner's results table (with zero direct interaction in
  Scanner itself, confirming the read-only reflect works).

### Personal-email Auto-DQ + "Personal Prospect" carve-out (app/ only)

Per Jack: "we always make emails with personals like @gmail or @aol etc a
bad lead//but if the notes indicate a strong lead signal we move to a new
sub category labeled personal email decent opp." Proposed via
AskUserQuestion before building (a new Auto-DQ rule plus a new
classification is exactly the kind of product decision the standing
proposal rule calls out) — confirmed: new Auto-DQ rule with a carve-out
tag (not a toggle-able exception), and the carve-out stays inside its
already-qualified category/downloads rather than becoming a third
parallel bucket. Two-word phrase, per Jack's explicit ask for one:
**"Personal Prospect"**.

- **Shared free-email-domain list, single-sourced.** Jack's message also
  asked to "double check websites are pulled through cross checking the
  contacts email" — auditing the existing company-website auto-derivation
  (`lib/contacts.ts`) surfaced no bug (31/31 unit cases + a full merge-path
  check all passed), but it did have its OWN separate copy of the
  free-provider domain list. Consolidated into one source of truth —
  `FREE_EMAIL_DOMAINS`/`getEmailDomain`/`isFreeEmailDomain` now live in
  `lib/detection.ts` (exported), and `lib/contacts.ts`'s
  `deriveCompanyWebsite` imports and reuses them instead of keeping its
  own copy — so the "is this a personal email" question is answered
  identically everywhere it's asked, not just coincidentally the same.
- **`PERSONAL_EMAIL_DQ_LABEL` = "Personal email domain"** — a new
  `getDQReasons` check (`lib/detection.ts`), same free-domain list as
  above, checked against the resolved email field directly (same pattern
  as the existing `PLACEHOLDER_EMAIL_RE` check right above it). Cross-
  cutting like every other DQ rule — fires regardless of category/tier.
- **The carve-out, in `scanRowUnified`:** computed tier and DQ reasons
  both run as normal first. Only if the personal-email rule is the ONLY
  DQ reason present AND the row's tier was already `"signal"` before DQ
  is applied does the carve-out fire — `dqReasons` is cleared, tier stays
  `"signal"`, and the new `isPersonalProspect: boolean` flag (`ScanResult`/
  `ResultRow`/`StoredRow.__isPersonalProspect`) is set. Any OTHER DQ
  reason present — alone or alongside the personal-email one — still DQs
  the row as a flat Bad Lead, same as every existing DQ rule; the carve-
  out never overrides a genuine disqualifier. A personal-email row that
  never cleared Strong Signal on its own content also stays a plain Bad
  Lead — the carve-out only fires for OTHERWISE-qualifying leads.
- **Visible, not a new bucket.** A teal "Personal Prospect" badge (chosen
  to stand apart from category/disposition/DQ colors) shows next to the
  category badge wherever a tagged row appears: Scanner's results table
  and the Lead Library's per-lead editor (`Library.tsx`). The row still
  files into its normal category (Dynamics 365 or M365/Azure) and is
  still included in that category's normal CSV download — no new download
  file, no new View-tab, per the confirmed scope.
- Verified via a scripted audit (`scanParsedFiles` exercised directly,
  five scenarios) plus a live Playwright pass: a personal-email lead with
  genuine Strong Signal content stays Strong Signal, tagged, and download-
  eligible; the identical content on a real work email behaves exactly as
  before (no tag); a personal-email lead with only weak/mention-level
  content still lands in Bad Leads with "Personal email domain" as the
  reason; a personal-email lead that ALSO trips an unrelated DQ rule (e.g.
  "not interested") stays a flat Bad Leads with both reasons listed, no
  carve-out.

### Undo disposition (app/ only)

Per Jack: "add in a function also for when i select the dispostion made i
can undo it in case i mistakenly put one down." Concrete UI convenience
building directly on already-shipped mechanics, so built directly.

- **`undoDisposition(id)`** (`Scanner.tsx`) resets `disposition` to
  `"none"` and clears `dispositionNote`. Since selecting "Not interested"
  auto-crosses a row out (see "Disposition row-color + auto-cross-out"
  above), undoing THAT specific disposition also un-crosses the row — a
  mistaken "Not interested" click is fully reversed in one action instead
  of needing a separate trip to the cross-out toggle. Undoing any other
  disposition leaves `crossedOut` alone, same manual-undo-only contract
  as before — this only reverses the auto-effect of the exact disposition
  being undone, never a cross-out set independently.
- A small "↺" button appears next to the disposition dropdown — in
  Scanner's results table (per-row) and in the bulk-action bar (a
  "↺ Undo disposition" button, `undoDispositionForSelected`, same
  per-row logic applied to every selected row) — visible only when
  there's something to undo (`disposition !== "none"`).
- Same "↺" control added to the Lead Library's per-lead editor
  (`Library.tsx`, `CategoryFileCard`) — resets `__disposition`/
  `__dispositionNote` the same way. `StoredRow` has no `crossedOut`
  concept at all (that's a Scanner/Contact-only field), so the Library
  version is just the disposition/note reset, nothing else to reverse.
- Verified live: selected "Not interested" on a lead (confirmed auto-
  cross-out fired), clicked Undo, confirmed disposition reverted to "No
  disposition" AND the row un-crossed and un-tinted in one click; confirmed
  a row manually crossed out with no disposition set shows no Undo button
  (nothing to undo); confirmed the same round-trip works through the bulk
  toolbar on two rows at once.

### Bug fixed: glued "NULL" in CRM exports was suppressing Strong Signal (app/ only)

Per Jack: uploaded a real batch, 12 Business Central leads landed in Needs
Review instead of Strong Signal and had to be manually re-promoted one by
one. Root-caused against his actual export file (a Dynamics/CRM-sourced
CSV) rather than guessed at.

- **Root cause**: this specific CRM export builds each cell by
  concatenating several source fields together and stringifying an empty
  one as the literal text `NULL` — with no separator, so it lands glued
  directly onto real content: `"...Business Central- 25 usersNULL"` or
  `"NULLFrontline Mobile Response is developing..."`. That glued `NULL`
  eats the word boundary every count/keyword regex in `detection.ts`
  relies on — `\busers?\b` doesn't match inside `"usersNULL"` — so a row
  with a real, explicit stated seat count silently failed
  `LICENSE_COUNT_RE`/`DYNAMICS_ESTIMATED_COUNT_RE` and never cleared
  `hasTrigger`, landing at `"mention"` (Needs Review) instead of
  `"signal"`. Confirmed on the real file: 105 of 500 rows (21%) carried
  this glued-`NULL` pattern — not a one-off, a systemic export-formatting
  issue worth fixing at the root rather than one regex at a time.
- **Fix, in `lib/csv.ts`**: a new `stripGluedNull()` runs once, right
  after Papa Parse, inside both `parseCSVFile`/`parseCSVText` — the single
  choke point every consumer (detection, Contacts, CSV re-export) reads
  through. Strips `NULL` glued to either side of a real word
  (`/\bNULL(?=[A-Za-z])/g` and `/(?<=[A-Za-z0-9])NULL\b/g`), and treats a
  cell that's ONLY the literal text `NULL` as blank. Fixing it here, once,
  beats patching every regex in `detection.ts` to tolerate the noise.
- **Second, related bug found in the same file**: Jack's actual export's
  Product Area column is named `msp_primaryproductcodename`, which
  `FIELD_DEFS`'s `productArea` candidates (`mspsolutionareaname`/
  `productarea`/`solutionarea`) didn't recognize — its content still got
  caught by the general column scan, but skipped the more lenient
  "a hit in the Product Area column is automatically Strong Signal" path
  (`scanRowPlatform`'s `productAreaValue` branch) entirely. Added
  `"primaryproductcodename"` to the candidate list.
- **Verified against the real file** (500 rows, not synthetic): Strong
  Signal count went from 34 → 64 rows after both fixes — Business Central
  specifically went from 15 of 23 rows stuck below Strong Signal down to
  3, and those 3 are correctly excluded for unrelated reasons (existing-
  CRM-opportunity-notes DQ, single-seat DQ, and a `"no budget"` DQ hit on
  a row that also happens to state real interest — flagged separately
  below, not silently changed). The exact 12 companies Jack manually
  re-promoted — Servbank, CTA Manufacturing, Conrey Electric, RepScrubs,
  Quantum Signal AI, TrueLink Capital, Metarom USA, American Society for
  Quality, 11:11 Systems, inSeption Group, CalcWorks, and Battleship NC
  Memorial — all now land as Strong Signal automatically, confirmed by
  diffing the exact same file against the code before and after the fix.
  Also confirmed live in the browser against a real two-row slice of the
  file: both leads land as Strong Signal with clean matched snippets (no
  stray "NULL" text) and correctly extracted seat counts.
- **Flagged, not changed**: one of the three still-excluded Business
  Central rows (Acne Industries) trips the "Small one-off project / free
  consultancy request" DQ rule on the phrase "there is no budget amount
  **but discuss further with agent**" — nuanced, open-to-discussion
  language, not a flat rejection — while the same row separately states a
  real product need with a count ("looking to get Dynamics 365 Business
  Central for up to 5 users"). Whether "no budget yet, open to discussing"
  should trip the same DQ rule as a flat "no budget" is a real judgment
  call about false-positive tolerance, not obviously a bug — left alone
  pending Jack's read on it rather than loosening a DQ rule unilaterally.

### Full Strong Signal audit against the real 500-row file (app/ only)

Per Jack: re-check the same real file (`Book82626.csv`) category by
category — Dynamics (Business Central/ERP, Sales/CRM, everything else —
F&O, Supply Chain/SCM, Customer Insights, HR, etc.) and M365/Azure (Azure
Document Intelligence/app builds, Google→Microsoft, Azure migrations,
ongoing/full partner support, licensing/billing) — and fix what's found.
Confirmed final count: **64 Strong Signal** (30 Dynamics 365, 34 M365/
Azure), unchanged in total from the prior glued-NULL fix pass — today's
two shipped fixes were snippet-quality and visibility, not tier-flipping.

- **Dynamics breakdown, all verified correct**: 21 Business Central/ERP/
  F&O/SCM (tier 0), 4 Sales/CRM/Customer Engagement/Insights (tier 1), 5
  "everything else" (tier 2). Two tier-2 rows (1st care Palliative and
  Hospice, D'Amico Hospitality) have near-empty Comments ("F1 / Company
  Tenant Partner") but are legitimately Strong Signal via a real
  `msp_primaryproductcodename = "Dynamics 365"` hit — confirmed by reading
  the raw column value directly, not a fluke of the earlier Product Area
  fix. One nuance flagged, not changed: "50 Eggs" contains "D365 Sales
  Pro" but landed in tier 2 instead of tier 1 — its Dynamics-category
  match came from a different part of a long comment blob than that
  phrase, outside the ±70-char signal window used for module-tier
  classification. Affects which View-tab it shows under, not Strong
  Signal correctness — the row is still correctly Dynamics 365/Strong
  Signal either way.
- **M365/Azure breakdown, checked against each pattern Jack named**:
  Document Intelligence (1, ACT Education Corp — snippet now clean after
  the fix below), Google→Microsoft (3 explicit mentions, 10 total via
  `isGoogleToMicrosoft`, which also covers Azure on-prem migrations per
  its existing widened definition), Azure migrations (4), ongoing/full
  partner support (1 explicit + more via the M365 Tenant Strong Signal
  boost), licensing/billing (4 explicit, plus everything the separate
  licensing engine catches). No app-build-specific examples existed in
  this particular file. Every "matched pattern but not Strong Signal" row
  checked by hand: 4 Azure-migration rows and several billing rows are
  correctly excluded as internal CRM/Opportunity-tracking notes (the
  existing DQ rule working as intended, not a bug); 2 ongoing-partner
  rows correctly DQ'd on a genuinely confirmed sub-15 count; "Ohio Valley
  Bank"/"Arium Networks" correctly stayed at Needs Review — internal
  booking/scheduling notes with no real qualifying signal (Arium's own
  text explicitly says Dynamics questions are "handled in a separate
  future consultation," i.e. out of scope).
- **Fixed: trailing glued-`NULL` only handled a word before it, not
  punctuation.** The original glued-NULL fix (`stripGluedNull`,
  `lib/csv.ts`) used `(?<=[A-Za-z0-9])NULL\b` for the trailing case — but
  plenty of real rows end a full sentence with punctuation right before
  the glue ("...their workload.NULL"), which that lookbehind didn't
  catch. These rows were still correctly Strong Signal (Document
  Intelligence/Azure Migration hits don't need a trigger-word check, see
  the original fix), but their matched-snippet/notes text rendered as a
  literal "NULL." instead of the real, relevant sentence — a real
  cosmetic bug, not a classification one. Widened the lookbehind to
  `(?<=\S)` (any non-whitespace, not just alphanumeric) so punctuation-
  terminated sentences get cleaned too. Verified: ACT Education Corp,
  Data Infocom, TYNET USA INC, and Alpine Adventures all now show their
  real Document Intelligence/Azure Migration/MCA-E language instead of
  "NULL."
- **Fixed: Entra ID licensing pattern only matched the abbreviated form.**
  `SKU_CATALOGUE`'s Entra ID pattern (`\bentra\s*id\s*p[12]\b`) matched
  "Entra ID P2" but not "Entra ID Plan 2," which is how Newton County's
  real row phrased it — that row had zero detection hits at all before
  this fix (not even Needs Review), despite mentioning a real, named
  Microsoft licensing product. Widened to
  `\bentra\s*id\s*(?:p[12]\b|plan\s*[12]\b)`. Doesn't flip Newton County
  to Strong Signal on its own (no confirmed seat count in that row), but
  it's no longer invisible to the tool.
- **Found, NOT shipped: seat-count extraction misses counts separated
  from their unit word by a product name.** LUNA COUNTY's real row states
  "348 Microsoft 365 G3 licenses" — a genuine, large, qualifying count —
  but `COUNT_PATTERNS`' first pattern requires the number to sit
  *directly* next to "users/seats/licenses," so "Microsoft 365 G3"
  sitting in between breaks the match entirely; a much smaller, unrelated
  number nearby (extracted as 3) won instead, DQ'ing a real 348-seat
  renewal as "Low seat count." A widened pattern that tolerates a short
  product-name gap was tested against the full real file before shipping
  anything — it fixed LUNA COUNTY (348) and 3 other genuine cases, but
  **also produced 5 false positives that all extracted the exact same
  wrong number, `365`** — matching the literal "365" in "Microsoft 365"
  itself as if it were a seat count, on leads with no real stated count
  at all (52nd Operations Group, The Hillary Group, Kimmel Cyber
  Security, Assort Health, Lithium Americas). That's a worse trade than
  the bug it fixes, so it was reverted rather than shipped. Left as a
  known limitation — a real fix here needs to specifically exclude
  digits that are part of a recognized product name (365, the SKU
  numbers themselves) from being read as a count, not just widen the
  adjacency gap; flagged for a dedicated pass rather than a rushed
  regex change.

### "Rows scanned" accounting fix + full breakdown in Scanner and History (app/ only)

Per Jack: ran 4 real files (~3000 leads total, lots of duplicates) and the
UI reported "955 rows scanned, 193 dupes removed" — a real discrepancy he
caught by eyeballing the totals. Follow-up asks in the same thread: don't
word duplicate removal as data loss ("recognize them... i know its being
mapped properly"), call out a lead that appeared many times in one file
specifically (his example: "6 rows of the same lead, this happens"), and
extend the same full accounting (rows read, duplicates, tier breakdown,
product-line breakdown) into History so a past upload can be audited the
same way.

- **Root cause of the wrong number.** `scanParsedFiles` (`lib/
  detection.ts`) already computed the correct raw `rowsScanned` — summed
  from every file's row count BEFORE detection drops no-signal rows or
  duplicates are removed — and returned it alongside `results`/
  `duplicatesRemoved`. But every UI call site discarded it: `Scanner.tsx`'s
  stat card read `results.length` (the post-filter, post-dedup count) for
  its "Rows scanned" tile, and `App.tsx`'s `recordHistory` computed its own
  `rowsScanned: scanned.length` instead of using the real per-file sum —
  so both the live Scanner view and every History entry understated the
  true upload size, worse the more duplicates/no-signal rows a batch had
  (which is exactly why a big 4-file, high-duplicate batch showed the
  starkest gap). Per-file counts shown next to each filename were already
  correct throughout — this was isolated to the two aggregate stats.
- **Fix — thread the real numbers through, don't recompute them.**
  `Scanner.tsx` now keeps `lastScanStats` (`rowsScanned`/
  `duplicatesRemoved`/`largestDuplicateGroup`, the last computed from the
  max surviving `duplicateGroupSize` across `results` — see CLAUDE.md
  "Duplicate detection," which already retains each survivor's true group
  size after removal for exactly this purpose) and its stat card now
  reads `lastScanStats.rowsScanned` instead of `results.length`.
  `onRecordHistory`'s signature grew an optional 4th `duplicatesRemoved`
  parameter, threaded from both of Scanner's call sites and Library's
  upload-into-folder call site (all three already had the value in scope
  locally, just weren't passing it on). `App.tsx`'s `recordHistory`
  computes `rowsScanned` from `parsedFiles` directly (never
  `scanned.length`) and derives `largestDuplicateGroup` from `scanned`
  itself before calling `buildHistoryEntry`.
- **Reworded, not just relabeled.** The duplicate-removal notice
  (Scanner's transient banner and its persistent accounting line) now
  reads "N duplicate rows **recognized and merged into their matching
  contact**" instead of language implying rows were discarded — accurate,
  since a repeated lead is never actually lost, just consolidated to its
  first-seen row (see "Duplicates are removed outright" above). Any group
  bigger than 2 gets its own callout: "(one lead appeared N times)" —
  directly answering Jack's "6 rows of the same lead, this happens"
  example.
- **New persistent accounting banner (Scanner).** Below the transient
  dedupe notice, a small always-visible line shows the full pipeline for
  the current upload: rows read → duplicates recognized/merged (with the
  large-group callout) → rows with zero Dynamics/M365/licensing signal
  (invisible everywhere else in the app, per `scanRowUnified`'s early
  return — surfaced here for the first time as an explicit, named count
  rather than an implicit gap) → rows actually processed below. Every
  number in that chain is now internally consistent:
  rowsScanned = duplicatesRemoved + noSignalCount + results.length.
- **History gets the same breakdown per entry, not just a total.**
  `HistoryEntry` (`lib/history.ts`) gained optional `duplicatesRemoved`/
  `largestDuplicateGroup` fields (optional so an entry recorded before
  this change still loads fine, reading as 0 everywhere shown — no
  migration needed), set by `buildHistoryEntry` from the same values
  Scanner/Library already compute. `History.tsx`'s per-entry card now
  shows two lines instead of one: rows read + the same "recognized and
  merged" duplicate wording (fixing a second, related dead-code bug in
  the same pass — `dupCount` was reading
  `entry.results.filter(r => r.isDuplicate).length`, which is ALWAYS zero
  since duplicates are hard-removed from `entry.results` before it's ever
  persisted; now reads `entry.duplicatesRemoved` instead, the only place
  that number still exists), and a second line breaking Strong Signal
  down by product line (Dynamics 365 / M365 Azure counts, existing
  `ACTIVE_CATEGORY_KEYS`/`CATEGORY_META`) alongside Needs Review and Bad
  Leads totals — exactly the "break it down by needs review, strong
  signal and further with the product lines" breakdown Jack asked for.
- Verified live end-to-end: uploaded a 10-row test file with one lead
  repeated 6 times, two rows with zero product/licensing language, one
  Dynamics 365 Strong Signal row, one M365/Azure Strong Signal row, and
  one Needs Review row. Scanner's stat card correctly showed "Rows
  scanned: 10" (not 3, the old bug's post-filter count); the accounting
  banner read "10 rows read · 5 recognized as duplicates and merged into
  their matching contact (one lead appeared 6 times) · 2 had no
  signal... · 3 processed below"; History's entry for the same upload
  showed the identical rows-read/duplicate numbers plus "2 Strong Signal
  (1 Dynamics 365 · 1 M365 / Azure) · 1 Needs Review · 0 Bad Leads" — both
  views agree, and the arithmetic (10 = 5 duplicates + 2 no-signal + 3
  processed) checks out exactly.

### Bug fixed: "Rows scanned" undercounted when a batch was reopened/combined from History (app/ only)

Per Jack: "the rows scanned count when its processing multiple files it
might not be accurate but it seems the strong signals is pretty accurate
with the total." A fresh multi-file upload was verified correct live (4 +
3 files = 7 rows read, matching exactly) — the real gap was elsewhere:
Scanner's `lastScanStats` (the fix directly above) is local state, only
ever set inside Scanner's own `handleFiles`/`loadFromLibraryPicker`.
Reopening a single History entry ("View") or combining several
("Combine into Scanner") both go through `App.tsx`'s
`loadHistoryIntoScanner` instead, which never touched that state — so
those paths silently fell back to the old undercounted `results.length`,
exactly matching Jack's report (Strong Signal counts read straight off
`results` either way, so those stayed accurate). Fixed by having
`combineHistoryEntries` (`lib/history.ts`) also sum `duplicatesRemoved`
and track the max `largestDuplicateGroup` across the combined entries
(mirroring what it already did for `rowsScanned`), threaded through a new
`loadedScanStats` App.tsx state → Scanner prop, adopted into
`lastScanStats` via a `useEffect` scoped to just this path. Verified live:
uploaded a 2-file, 7-row batch, confirmed the fresh-upload banner read "7
rows read"; reopened that same entry from History via "View" and
confirmed the reopened Scanner view now also reads "7 rows read" (not 2,
the old `results.length` bug).

## Custom Lead Lists (app/ only)

Per Jack: "I want to be able to also add certain leads i select and add to
customized made lists the ability to download it as csv added in."
Proposed (new nav item, new IndexedDB store, Scanner-only for v1) and
approved before building, per the standing proposal rule.

- **What it is, and why it's not the Lead Library.** A list is a plain,
  user-named group of hand-picked leads — Jack selects rows in Scanner's
  results table (checkboxes already used for every other bulk action) and
  adds them to a new or existing list via a new "+ Add to list" control in
  the bulk-action bar. Deliberately kept separate from the Lead Library:
  Library only ever files Strong Signal rows, auto-organized by month and
  category; a Custom Lead List takes ANY tier (Strong Signal, Needs
  Review, or Bad Lead — confirmed live, a Needs Review row filed into a
  list right alongside two Strong Signal ones) and is grouped purely by
  Jack's own naming, not auto-filed anywhere.
- **New nav item "Lists"** (`app/src/components/Lists.tsx`), between Lead
  Library and History, with a live count badge same as Library/History.
  Home's module grid gained a matching tile. New IndexedDB store
  (`STORE_LEAD_LISTS`, `lib/db.ts`, `DB_VERSION` bumped 7→8) — same
  one-store-per-concern pattern as everything else.
- **`lib/leadLists.ts`** (new) — `LeadList { id, name, createdAt, rows }`,
  each row a `ListedLeadRow` (the same `ExportRow` shape Final
  Downloads/Library already use, so a list downloads with identical
  columns, plus `__rowKey`/`__category`/`__tier` for display and dedupe).
  Each list stores its own snapshot of the leads added to it (same
  pattern the Lead Library's `StoredRow` already uses) — editing or
  deleting the original Scanner/History row later doesn't change what's
  in the list.
- **Dedupe on add, same convention as everywhere else.** Adding a lead
  already in that list (exact name+company match, case/whitespace-
  insensitive — `normalizeDupKey`, now exported from `detection.ts` for
  reuse) is a silent no-op, not a second copy; a lead missing either name
  or company skips the dedupe check entirely, same "can't reliably key it"
  rule the Scanner's own batch duplicate detection and Contacts' merge
  fallback already use. Verified live: re-selecting the same 3 leads and
  hitting "Add to list" again against the same list correctly reported
  "Added 0 leads (3 already there)" instead of duplicating them.
- **Bug caught and fixed before shipping: stale-closure race between
  create and add.** The first pass had Scanner call one prop to create a
  new list, then immediately call a second prop to add the selected rows
  to it — both `App.tsx` handlers independently read the same `leadLists`
  closure from that render. `setLeadLists` from the create step doesn't
  update that closure before the add step's own handler (captured at the
  same render) reads it, so the add step looked up the brand-new list in
  a `leadLists` array that didn't contain it yet — confirmed live: adding
  3 selected leads to a brand-new list reported "Added 0 leads (3 already
  there)" and the Lists nav count stayed at 0. Fixed by collapsing both
  steps into one `App.tsx` function (`addSelectedToList`) that threads a
  single local `working` array through create-then-add, never round-
  tripping through React state in between. Re-verified live after the
  fix: same flow now correctly reports "Added 3 leads to the list" and
  the new list shows up immediately.
- **Lists view**: each list is a card — rename (inline), delete (a plain
  browser confirm dialog noting the original leads aren't touched), and expand to
  show its rows (Company/Contact/product-line badge/tier badge/remove-
  from-list). "Download CSV" reuses the exact same `downloadCSV`/
  `EXPORT_LABELS` pipeline Final Downloads/Library/History all already
  use, so a downloaded list opens looking identical to every other
  export. Deleting a list or removing a lead from it only affects the
  list — never the source Scanner/History/Library data.
- **Scope for v1, per the approved proposal**: adding leads only from
  Scanner's results table, not Library/History/Contacts directly — flag
  if those are wanted as add-to-list entry points later.
- Verified live end-to-end: created a list from 3 selected leads spanning
  all three tiers, confirmed dedupe on re-add, removed one lead (3 → 2),
  renamed the list, and deleted it (confirm dialog, list gone,
  empty state shown) — all against the real IndexedDB-backed flow, not a
  mock.

## Apollo sequences investigation (app/ only, not built — pure recon)

Per Jack: pull his live Apollo sequences into the app in a "chart style"
view so he can work through them and mark who's been contacted, "basically
a dual screen to Apollo." Explicitly told not to ship anything yet — this
is scoping only, rehearsed live against his real Apollo account (never
synthetic data) per the artifact-capabilities skill's "never guess a
connector's shape" rule.

- **Real data confirmed, not hypothetical.** `apollo_emailer_campaigns_search`
  returned 21 real, live sequences with per-sequence stats already
  attached (open/reply/bounce rates, contacts scheduled/delivered/replied/
  demoed, `overdue_manual_tasks_count`, multi-channel steps — call/
  auto_email/linkedin_step_*). Several sequence names already mirror this
  app's own product-line categories (Dynamics Sequence, M365//Licensing
  Opps). `apollo_tasks_search` (filterable by `emailer_campaign_id` +
  `task_status`: scheduled/completed/skipped) confirmed real per-contact,
  per-step task records — that status IS the "have I touched them yet"
  signal Jack wants. Neither of these calls consumed Apollo credits.
- **Scope narrowed to 5 sequences for now, mainly call tasks**: Carly Main
  Sequence, Carly Outbound (M365//Dynamics//Licensing//Ongoing Support),
  Carly (Azure, Fabric + Power Bi), Dynamics Sequence, General Leads.
  Investigation into call-outcome/disposition values (no-answer, meeting-
  booked, "plus others") is still open — blocked mid-session when the
  Apollo connector's token expired; needs Jack to reauthorize it from his
  claude.ai connector settings before this resumes. My working read (not
  yet confirmed live): "no answer" is very likely a **phone call outcome**
  (`apollo_phone_calls_search` / the `phone_call_outcome_id` analytics
  dimension), while "meeting booked" may come from Apollo's separate
  meetings/calendar-event data rather than a call outcome at all — needs a
  real sample of both before building a mapping, not a guessed one.
- **Open, unresolved design decision, flagged rather than picked
  unilaterally**: whether an eventual "mark contacted" action in this app
  should (a) only write to this app's own Contact record (a read-only
  mirror of Apollo), or (b) actually call Apollo's own task-complete API
  and write back into the live sequence (`apollo_tasks_complete`/
  `apollo_tasks_skip` exist and were confirmed available, not yet called).
  (b) is a materially bigger step than anything Apollo-related shipped so
  far — every existing Apollo touchpoint (people-match enrichment) only
  ever reads Apollo and writes to this app's own data, never the reverse.
  Needs Jack's explicit call once the disposition-mapping piece above is
  resolved, per the standing rule on new network dependencies/write access
  to live external systems.

## Calls & Emails tabs (app/ only)

Per Jack, while the Apollo sequences pull is still blocked on
reauthorizing the connector (see above): "create a call tab here also
emails so we can start building out sequence and actual tasks slowly" —
the first NATIVE slice of the Outbound Engine, deliberately independent of
Apollo so it doesn't have to wait on that connector. Confirmed scope
before building (per the standing proposal rule — this adds a data field
and two new views): reuse the existing Task store rather than a new one,
keep it additive.

- **`Task` gained one new optional field, `channel?: "call" | "email"`**
  (`lib/tasks.ts`) — `undefined`/`null` = an ordinary task, so every
  existing Board/Contact task is completely unaffected, same pattern as
  `contactId`/`priority` before it. `createContactTask` grew an optional
  5th `channel` param.
- **Two new Engage sub-tabs, "Calls" and "Emails"** (`EngageTab` gained
  `"calls"`/`"emails"`, `Engage.tsx`), both rendered by one new shared
  component, `components/ChannelTasks.tsx`, parameterized by channel
  rather than two near-duplicate components. Each tab is a worklist of
  every task with that channel across every contact (same
  priority-then-date sort Contacts' own Tasks panel already uses), with a
  "Hide completed" toggle and a "+ Call"/"+ Email" quick-add form (pick
  any contact via a searchable dropdown, date, priority, optional note —
  same shape as Contacts' existing "+ Task" flow, just channel-tagged and
  not required to start from an already-expanded contact row).
- **Added a real "No answer" disposition** (`Disposition` in
  `lib/detection.ts`, between "Meeting booked" and "Not interested") —
  distinct from the existing "No contact made" (which means no attempt was
  logged at all) since a logged, no-answer call attempt is a real, common
  outcome that deserves its own value. Chosen deliberately to match the
  value Apollo's own call outcomes use, so a future pull-in of real Apollo
  call data (see the investigation above) maps straight onto this same
  field instead of needing a second, parallel taxonomy. Purely additive —
  every place that iterates `DISPOSITION_ORDER`/`DISPOSITION_META`
  (Scanner, Library, Contacts, Companies, ContactDetail) picked it up
  automatically; the one hardcoded `Record<Disposition, number>` literal
  (`Contacts.tsx`'s per-bucket count initializer) was updated to include
  it explicitly.
- **Deliberately did NOT touch the existing Contact-editing boundary.**
  `Contact.disposition` stays exactly what it's always been — a read-only,
  Scanner-synced snapshot, not directly editable from Contacts/Engage (see
  "Contacts: scan-derived fields at a glance"). A Calls-tab task has no
  outcome-capture field of its own yet; per Jack's own restated "this
  becomes the source of truth for all outbound opps" framing, letting a
  completed call task set a Contact's disposition directly is a real,
  separate product decision (crossing that documented boundary) — flagged
  here rather than decided unilaterally alongside this build.
- Verified live: uploaded a CSV to seed Contacts, added a call task from
  the new Calls tab with a note ("Left voicemail"), confirmed it shows
  there with the right contact/company/priority/date; confirmed it does
  NOT appear on the Emails tab (channel-scoped correctly); confirmed it
  DOES appear on the plain Tasks/Board tab too (same shared store, by
  design — matches how contact tasks already behaved before this
  change); confirmed "No answer" now shows as a disposition filter button
  on Contacts.

## Product thesis, restated (app/ only, not a build item)

Per Jack, worth capturing verbatim since it reframes where build effort
should go: **"The scanner will only be used by me and will slowly be used
less once all the data is uploaded and stored properly — the biggest use
case will be attacking outbound leads and processing where they stand."**
Scanner is the on-ramp (CSV in, triaged, filed), not the place Jack expects
to spend ongoing time once historical data is fully loaded — Contacts/
Companies/Lists/Engage (Tasks/Calls/Emails) are where the real, recurring
work happens: working an already-qualified pipeline, not re-processing
CSVs. Directly reinforces why the Calls & Emails tabs above and the
Apollo-sequences work are the right next investments over further Scanner
polish, and matches the Roadmap's "single source of truth for every
qualified lead" framing already captured below — this is that same
thesis, restated with an explicit usage-pattern prediction attached.

## Shell — sidebar Engage sub-nav, Cheat Sheet redo, header rename, History-by-month (app/ only)

A batch of navigation/UI-clarity requests fired in quick succession ahead
of a same-day walkthrough with someone else — treated as a set of
concrete, additive tweaks rather than one big proposal, per Jack's own
urgency ("showing someone this today so need to walk through it").

- **Sidebar Engage sub-nav, Apollo-style.** Per Jack: "a tab on the left
  hand side like Apollo's Engage for tasks, calls, emails... add a
  sequence tab also," then refined to "collapsable... just like apollo"
  with Contacts added too. `App.tsx`'s sidebar now renders a small
  ▸/▾ toggle next to the Engage row (`engageNavExpanded` state, collapsed
  by default) that reveals `ENGAGE_SUB_ITEMS` — Sequences, Tasks, Calls,
  Emails, Contacts — indented underneath. Clicking Engage itself also
  auto-expands it (so navigating there doesn't hide the very sub-nav
  you're about to use); clicking a sub-item sets `engageEntry.tab` and
  navigates, reusing the exact mechanism `HeaderSearch` already used to
  jump to Contacts. Purely additive — Engage's own in-page dropdown
  (`Engage.tsx`) still has every tab including these plus Companies, so
  nothing that worked before stopped working.
- **Sequences tab is a placeholder only**, per Jack's explicit "dont
  build out yet" — `Engage.tsx` renders a plain "not built yet" notice
  pointing at the "Apollo sequences investigation" section above. `Task`/
  `EngageTab` gained no new fields for this; it's UI-only.
- **Cheat Sheet redone for content clarity, zero rule changes.** Per
  Jack: "for questions on how the two categories are broken down...
  what signals are hot and how they break down with different product
  lines in their own category... change no functions." Two new sections
  added to `CheatSheet.tsx`, both purely descriptive (sourced from the
  same fixed rules already documented elsewhere in this file, nothing
  recomputed or changed): **"🔥 Hot signals right now"** (Document
  Intelligence, full app builds, Google→Microsoft, MSP/CSP/partner-
  engagement, security-design language — the hits that skip the trigger-
  word/count requirement entirely) and **"How each category breaks down
  further (View tabs)"** (spells out the Business Central/ERP vs Sales/
  CRM vs Everything-else split for Dynamics, and Google→Microsoft vs
  Everything-else for M365/Azure — previously undocumented anywhere in
  the Cheat Sheet itself, only in this file). The existing threshold
  editor, keyword editor, and Auto-DQ/Duplicates sections are untouched.
- **Direct Cheat Sheet entry point.** `AccountPanel.tsx`'s bottom-left
  "⚙ Settings" button — which only ever opened the Cheat Sheet, never a
  broader settings page — is relabeled "❓ Cheat Sheet" so it reads
  honestly for a live walkthrough. Same handler, same modal, no new
  state; a rename, not a new function.
- **Header retitled** "Wired Sales Outbound" (was "Wired CIO"), larger
  (26px, up from 17px) — per Jack: "add Wired Sales Outbound for the
  title in big letters." Subtitle ("Lead Scanner") and the "W" mark are
  unchanged.
- **Scanner's "Recent uploads" card is now collapsible** (▸/▾, expanded
  by default) — per Jack: "Recent uploads on scanner should be
  collapsable." New `recentUploadsCollapsed` state in `Scanner.tsx`,
  reset on "Start over" like every other per-batch UI choice.
- **History gains a "Month" grouping**, alongside the existing Day/Week
  tabs — per Jack: "history should end up collapsing and storing by the
  month also with all uploaded files," matching the Lead Library's own
  month-folder organization. New `getMonths()` in `lib/history.ts`,
  mirroring `getWeeks`/`getDays` exactly but reusing the Library's own
  `monthKeyFromDate`/`monthLabelFromKey` (imported from `lib/library.ts`)
  so "August 2026" means the same thing in both places. Month is now the
  default grouping (was Day) since it's the more natural default given
  how Jack organizes everything else in the app. No new interaction
  pattern — it's the same click-a-pill-to-filter mechanic Day/Week
  already had, not a new accordion UI.
- Verified live: uploaded a batch, confirmed the Recent-uploads collapse
  toggle round-trips correctly; expanded the sidebar Engage group and
  confirmed Sequences/Tasks/Calls/Emails/Contacts all navigate to the
  right panel with no console errors; confirmed the Cheat Sheet's two new
  sections render in full (verified against the actual rendered DOM
  text, not just the source) alongside every pre-existing section
  untouched; confirmed History's Month tab shows a real month pill and
  narrows correctly; confirmed the header renders "Wired Sales Outbound"
  at the larger size without clipping/overflow in the header bar.

## Native Sequences (app/ only)

Per Jack, approving the earlier proposal: "This wont fully work til i buiild
it out all the way but it is a great start in the direction i am looking to
go." Phase 1 of the Outbound Engine — a real, working sequence builder and
workflow engine, native to the app, deliberately independent of the still-
blocked Apollo connector.

- **Data model** (`lib/sequences.ts`, new `STORE_SEQUENCES`/
  `STORE_SEQUENCE_ENROLLMENTS`, `DB_VERSION` bumped 8→9): a `Sequence` is a
  name plus an ordered list of `SequenceStep` (channel: call/email/
  linkedin, a wait-days-after-previous-step, an optional note). A
  `SequenceEnrollment` tracks one contact's progress through one sequence
  — current step index, status (active/finished/removed), and the id of
  the currently-open Task for that step.
- **No separate task engine — reuses the existing Task store.** `Task`
  gained one more optional field, `sequenceEnrollmentId` (`lib/tasks.ts`),
  alongside the `channel` field the Calls/Emails tabs already added.
  Enrolling a contact creates a Task for step 0, due after that step's
  wait period; completing that task (`App.tsx`'s `toggleTask`, checked for
  `done && task.sequenceEnrollmentId`) calls `advanceEnrollment`, which
  either generates the next step's task or — if that was the last step —
  finishes the enrollment (`finishReason: "completed-all-steps"`). This
  means a sequence's tasks are workable from anywhere: the Sequences tab
  itself, the plain Board, or the Calls/Emails tabs — same store, same
  `onToggleTask`.
- **Email and LinkedIn steps do NOT actually send/connect anything —
  intentionally, flagged in the Sequences UI itself.** There's no
  SendGrid or LinkedIn API tied in (see Roadmap). An email/LinkedIn step
  generates a task you work by hand, exactly like a call step. This was
  called out explicitly in the build proposal so it wouldn't be mistaken
  for real automation later.
- **"Each sequence will finish off how their dispositions were selected,
  restarted, or removed" — implemented literally.** `TERMINAL_DISPOSITIONS`
  (`meeting-booked`, `not-interested`) — when `attachScanResultsToContacts`
  reports a touched contact whose disposition just landed on one of these
  (both call sites: `mergeContacts` and `syncToHistory` in `App.tsx`), every
  ACTIVE enrollment for that contact auto-finishes
  (`finishReason: "disposition"`) via a new `finishTerminalEnrollments`
  helper using a functional `setEnrollments` updater (safe against the
  stale-closure class of bug even when called from inside another
  functional updater). Nothing destructive — already-created tasks are
  left alone, only future step generation stops. **Restart** (back to step
  0, fresh task) and **Remove** (stops it, keeps the history, distinct
  `finishReason: "manual"`) are both explicit per-enrollment buttons in the
  Sequences UI, never automatic.
- **UI** (`components/Sequences.tsx`): name a sequence, add/reorder/remove
  steps (channel + wait-days + optional note), enroll any number of
  contacts via checkboxes (dedup on re-add, same "already active in this
  sequence" no-op pattern as Custom Lead Lists), and one view per sequence
  listing every enrollment with its current step, status badge, and the
  due date of its open task — Restart/Remove buttons per row.
- **Bug found and fixed while verifying: the Engage tab silently stopped
  switching when navigating between sub-items while already inside
  Engage.** `Engage.tsx`'s `tab` state was seeded from the `initialTab`
  prop via `useState`'s one-time initializer only — since `view` stays
  `"engage"` the whole time you're clicking between sidebar sub-items,
  `App.tsx` never unmounts/remounts `<Engage>`, so that initializer never
  re-ran. Clicking a different sidebar sub-item (or a Home tile) while
  already viewing Engage changed the `initialTab` prop but the visibly
  active tab silently stayed put — reads exactly like "tab switching is
  delayed," which is what surfaced it. Fixed with a
  `useEffect(() => setTab(initialTab || "sequences"), [initialTab])`.
  Confirmed by tracing the render path, then verified live: clicking
  Tasks → Calls → Companies in sequence while staying on the Engage view
  now switches correctly every time (previously only the first click
  worked).
- Verified live end-to-end: created a 2-step sequence (call, then email),
  enrolled a contact, confirmed the generated task's exact text and due
  date; completed the step-1 task from the Calls tab and confirmed the
  enrollment advanced to Step 2/2; separately, set a different enrolled
  contact's disposition to "Meeting booked" in Scanner and confirmed
  their enrollment auto-finished with "Ended by disposition" — both core
  mechanics working, not just scaffolding.

## Engage reorganized: sidebar sub-nav collapsible, Lists folded in, header search removed (app/ only)

A batch of navigation requests building directly on the sidebar sub-nav
shipped earlier the same session. Per Jack: "i want to be able to... more
collapsable drop downs under tabs with relevant sub sections like
engage... all collapasable on the left hand side when clicking a little
arrow icon next to engage just like apollo," then "add companies under
emails and reorganize it top to bottom properly... you can move lists
under there also," then "the search bar at the top... can now be
removed."

- **Sidebar Engage sub-nav is now a real collapsible toggle**, not
  always-expanded — a small ▸/▾ button next to "Engage" (`App.tsx`'s
  `engageNavExpanded` state, **collapsed by default**, unlike the
  always-open version shipped earlier the same session). Clicking
  "Engage" itself still auto-expands it and navigates to the default tab.
- **Companies and Contacts moved from Engage's in-page dropdown into the
  sidebar sub-nav too** (previously sidebar-only had Sequences/Tasks/
  Calls/Emails), and **Lists moved from its own top-level sidebar item
  into Engage's sub-nav** — no longer a separate `View`. Both the sidebar
  sub-nav (`ENGAGE_SUB_ITEMS`) and Engage's own in-page dropdown
  (`TAB_OPTIONS`) now share the exact same order: **Sequences, Tasks,
  Calls, Emails, Companies, Contacts, Lists** — Companies landing right
  after Emails per Jack's explicit ask. Engage's default tab changed from
  Tasks to Sequences to match.
- **Home's Lists tile now navigates into Engage's Lists tab** instead of a
  standalone view (`onNavigate` gained an optional second `EngageTab`
  argument, threaded through `App.tsx` the same way the sidebar sub-nav
  already sets `engageEntry` + expands the sub-nav).
- **Global header search removed entirely** — `HeaderSearch.tsx` deleted,
  its import/render/CSS all removed from `App.tsx`/`styles.css`. Contacts
  can still be found via the Contacts tab's own search box; nothing else
  depended on the header search.
- **"Welcome, {first name}" instead of a hardcoded "Welcome back, Jack."**
  — Home now loads the real (editable) `Profile` record itself
  (`lib/profile.ts`) and greets by its first word, falling back to
  "Jack" if no profile is saved yet. Independent load, same pattern
  `AccountPanel` already used for the same data — Home remounts on every
  navigation there anyway, so a profile edit shows up next visit.
- **History's per-entry breakdown now shows the "no signal" count** — per
  Jack, catching a real gap while looking at a real 500-row upload: "rows
  scanned for file 8/26/2026 say 500 while strong signal says 64, needs
  review 33, bad leads 43 — total 140." The math was always correct
  (`rowsScanned = duplicatesRemoved + noSignalCount + results.length`,
  same identity Scanner's own live banner already enforces) but History
  never surfaced the `noSignalCount` term — a row with zero Dynamics/
  M365/licensing signal never becomes a `ResultRow` at all
  (`scanRowUnified` returns `null` for it), so it was never in
  `entry.results` and the number had nowhere to display. Added a
  `noSignalCount` computation and a "N no signal" segment to
  `HistoryCard`'s breakdown line, matching Scanner's existing wording.
  Not a bug in the detection engine — the 64 Strong Signal figure for
  that exact file was independently confirmed correct earlier this
  session (see the "Full Strong Signal audit" section above); this was
  purely a display gap in History specifically.
- Verified live: confirmed the sidebar sub-nav starts collapsed and the
  arrow toggles it; confirmed the new order matches in both the sidebar
  and the in-page dropdown; confirmed clicking through Tasks → Calls →
  Companies while staying in Engage switches correctly each time (the
  tab-switch bug fix above); confirmed the header search box is gone;
  confirmed Home shows "Welcome, Jack." from the real Profile record.

## Contacts: tier + date filtering, and website/LinkedIn hyperlinks (app/ only)

Per Jack: "under engage in the contacts section i do want to be able to
filter by dates as well as strong signal or not as well as needs review
or bad leads" and, separately, "next to email in the contacts row we
should be able to click their website hyperlink and next to that their
linkdeln." Both build directly on data Contacts already had — no new
IndexedDB store, no new upload/persistence path.

- **`Contact.tier?: Tier`** (`lib/contacts.ts`) — a new optional field,
  same snapshot semantics as `category`/`matchedSnippet`: set from
  `ResultRow.tier` in `attachScanResultsToContacts`, overwritten fresh on
  every scan that touches that contact, not accumulated. A contact whose
  most recent scan never cleared detection at all (`scanRowUnified`
  returns `null` for a zero-signal row, so it's never a `ResultRow`) has
  no `tier` and only ever shows up under Contacts' "All tiers" bucket —
  there's no fourth "no signal" filter bucket, since that's not a
  qualification tier, just the absence of one.
- **Tier filter row** (`Contacts.tsx`) — "All tiers" plus one button per
  `TIER_ORDER` (Strong Signal/Needs Review/Bad Lead), same exact button
  styling and live-count pattern as the existing disposition filter row
  directly below it, and independent of it — a contact can be filtered by
  tier and disposition at the same time (`filtered`'s useMemo chains
  disposition → tier → date-range, same "narrows on top of search" model
  the disposition filter already established).
- **Date range filter** — two `<input type="date">` fields ("Seen ...to
  ...") next to the search/sort row, filtering on `Contact.lastSeenAt`.
  Per Jack's own clarification ("looking at dates and every file is
  associated with a month day and year"), this reuses the existing
  full-precision `lastSeenAt` timestamp Contacts already stamps on every
  merge — no new "date collected" field was added, since one already
  existed and doing otherwise would've meant tracking two overlapping
  dates. `dateTo` is inclusive of the whole calendar day (compared against
  `${dateTo}T23:59:59.999Z`), not just midnight. A small "Clear" link
  appears only once a date is set.
- **Empty-state message** now names every active filter (search term,
  disposition, tier, and/or date range) instead of just search+
  disposition, so a genuinely empty result reads as "your filters matched
  nothing" rather than looking broken.
- **Website/LinkedIn hyperlinks** — the Email column now also renders a
  small 🌐 link (when `Contact.companyWebsite` is set — see "Company
  website field, auto-derived from email domain" above) and a small "in"
  link (when `Contact.linkedinUrl` is set — manually saved via
  `ContactDetail`, or auto-filled by Apollo enrichment) directly next to
  the email text, per Jack's exact placement ask. Both are plain
  `target="_blank"` links with `stopPropagation` on click so clicking them
  doesn't also trigger the row's other click handlers; absent for a
  contact with no website/LinkedIn on file, same "—" pattern used
  elsewhere in this table.
- **Industry explicitly NOT built here** — Jack's own message named it but
  flagged it needs full Apollo company enrichment first ("industry can be
  added also but will need to enrich the data fully from apollo"); see the
  paused "Company enrichment" Roadmap item above. Not started.
- Scoped to Contacts.tsx only for this pass — Jack separately asked that
  this kind of filtering extend to "a few different areas" (e.g.
  Companies.tsx); not yet started, flagged as a likely next slice rather
  than assumed in scope here.
- Verified live: uploaded a 4-contact test batch spanning all three
  tiers (one Strong Signal Dynamics 365 hit, one Needs Review mention,
  one zero-signal row with no tier at all, one Auto-DQ'd single-seat
  Business Central mention) — confirmed each tier filter button narrows
  the table to exactly the right contact(s) and the zero-signal contact
  never shows under any tier bucket; confirmed setting a future "seen
  from" date correctly shows the empty-state message and clearing it
  restores all rows; confirmed the 🌐 website link renders with the
  correct auto-derived `https://` href for two different real company
  domains.

## Sequences: hour-granularity waits, manual/automated labels, list-based enrollment (app/ only)

Three concrete, directly-instructed tweaks to already-shipped Native
Sequences, built without a separate proposal round each (per the working
style rule — narrow, unambiguous asks building on existing mechanics).

- **Step wait now goes down to 1 hour, up to 7 days.** `SequenceStep`
  changed from `waitDays: number` (whole days only) to `waitHours: number`
  (`lib/sequences.ts`), clamped to `[MIN_WAIT_HOURS, MAX_WAIT_HOURS]` =
  `[1, 168]` by `addStep`. A step persisted before this change (which
  stored `waitDays`) still loads and works — `resolveWaitHours(step)`
  reads `waitHours` if present, else falls back to `waitDays * 24`; new
  code only ever writes `waitHours`. `Task.date` is still calendar-day-
  only (no time-of-day anywhere in this app), so a sub-day wait still just
  lands the generated task on "today" (or "tomorrow" if it crosses
  midnight) — `addHours` (replacing the old `addDays`) computes the due
  timestamp at hour precision, then still formats down to a plain
  `YYYY-MM-DD`. The step builder (`Sequences.tsx`) now has a number input
  plus an Hours/Days unit dropdown instead of a bare "days" field, with a
  visible "Fires as soon as 1 hour... or as late as 7 days" hint; the
  final value is clamped again on the backend regardless of what unit was
  used, so there's no way to submit outside the range from either the UI
  or a stale/older client.
- **Every step now shows a Manual/Automated badge.** Per Jack: "emails
  should state automated or manual so its properly built in." `CHANNEL_META`
  gained a `sendMode: "manual" | "automated"` per channel — all three
  (call/email/LinkedIn) are `"manual"` today, since nothing actually
  sends/connects yet (see the original Native Sequences section above).
  Shown via a shared `SendModeBadge` component on every step row and next
  to the channel picker in the add-step form, so the limitation is visible
  at the point of building the sequence, not just in the intro paragraph.
  The moment a channel gets real send automation (SendGrid, a LinkedIn
  API), flipping its `sendMode` here is the one place that updates every
  badge in the view at once.
- **Sequences can now be bulk-enrolled from a Custom Lead List**, not just
  picked contact-by-contact. Per Jack: "instead of adding contacts
  manually how it is now in sequences lets be able to add lists instead —
  will scan leads assign to lists then post to sequences basically."
  `lib/leadLists.ts`'s new `resolveListContacts(list, contacts)` maps a
  list's own row snapshots (`ListedLeadRow` — plain export columns, no
  direct link back to a Contact id) onto real, live Contacts via the exact
  same email-first/name+company-fallback lookup every other cross-
  referencing in this app uses (`buildContactIndex`/`lookupContact` from
  `lib/contacts.ts`). A list row that resolves to no Contact (e.g. added
  some other way, or from before that person was ever scanned) is counted
  as unresolved rather than guessed at, and that count is surfaced in the
  enrollment notice, not swallowed silently.
  `Sequences.tsx`'s enrollment section now leads with "Enroll from a Lead
  List" (a folder-style dropdown of existing lists + an "Enroll list"
  button); the original contact-checkbox picker stays right below it,
  relabeled "Or enroll specific contacts (manual)" — kept rather than
  removed, since Jack's ask was about adding the list path, not proven to
  need dropping ad hoc single-contact enrollment. Flag if the manual
  picker should come out entirely.
- Verified live: added a step at "1 hour," confirmed it displays "1h
  after previous" with a Manual badge; added a "7 days" step and a 999-
  hours step, confirmed both correctly display/clamp to "7d after
  previous" (the true 168-hour ceiling); built a Lead List from Scanner's
  bulk-action bar, enrolled it directly from Sequences, and confirmed the
  enrollment notice read "Enrolled 1 contact from '...'" with the new
  enrollment showing Active status.

## "Non Relevant" tab — manual review of zero-signal rows (app/ only, Scanner)

Per Jack, catching a real gap while looking at a real 500-row upload
("500 rows read... 342 had no Dynamics 365/M365/Azure/licensing signal
(not shown below)"): "i do still want to be able to see the 342 here in
a view next to bad leads... i want to be able to review every lead if i
want to... for manual review purposes." Named "Non Relevant" per Jack's
own explicit label.

- **What these rows are.** `scanRowUnified` (`lib/detection.ts`) already
  returns `null` for any row with zero Dynamics/M365/licensing signal at
  all — such a row never becomes a `ResultRow`, so it's invisible
  everywhere else in the app (Scanner's normal tabs, History, Contacts'
  tier field). This tab is the first place these rows are ever actually
  shown, not just counted.
- **`scanParsedFiles` now also returns `noSignalRows: NoSignalRow[]`** —
  a deliberately separate, much lighter shape than `ResultRow` (company/
  contact/title/email/phone/notes/source file only) rather than a fake
  `ResultRow` with an empty tier — these rows never ran through
  detection, so giving them a tier/category would misrepresent them as
  scored when they weren't.
- **Scanner-only, current-batch-only — deliberately NOT persisted into
  History.** The capacity audit earlier this session flagged that History
  already keeps every row's full raw CSV data forever with no cap;
  adding a second, larger "everything that didn't match" array to that
  same unbounded store would only make that worse. `noSignalRows` lives
  in Scanner's own local state, set by `handleFiles`/`loadFromLibraryPicker`
  the same way `lastScanStats` already is, and cleared on "Start over."
  Reopening a batch from History does NOT restore this tab (the raw rows
  were never kept) — a real, deliberate scope limit, not an oversight.
- **A 5th tab, not folded into the existing tier filter.** `Tier` is
  `"signal" | "mention" | "dq"` — a no-signal row was never scored, so it
  doesn't have a real tier value to filter on. Rather than inventing a
  fake 4th `Tier`, "Non Relevant" is its own toggle (`showNoSignal`,
  `Scanner.tsx`) that swaps out the entire category-filter/sub-view/bulk-
  action/table section for a separate, read-only `NonRelevantTable`
  component — same "next to Bad Leads" placement Jack asked for in the
  tab row, but functionally independent of `tierFilter`. Clicking any of
  the three real tier tabs (or "All") turns it back off.
- **Read-only by design** — no checkboxes, no bulk actions, no download,
  no Library filing, matching the "for manual review purposes" framing:
  this is a look-and-decide-by-hand view, not a fourth processing bucket.
  The Notes column shows the row's raw Comments text (truncated, full
  text on hover) specifically so a manual review has enough to actually
  judge the lead by, not just identify it.
- Verified live: uploaded a 3-row batch (1 Strong Signal, 2 with no
  product/licensing language at all) — confirmed "Non Relevant (2)"
  appears in the tab row with the right count, clicking it shows both
  skipped leads with their real company/contact/notes text and hides the
  category-filter row entirely, clicking back to a real tier tab restores
  the normal table, and "Start over" clears the tab along with everything
  else.

## Home rebuilt: sidebar everywhere (incl. Home), Modules tile grid removed, self-serve Weekly Goals metrics board (app/ only)

Per Jack: "fix the home page format... to not have the side bar just
here and have weekly goals metrics that can be pulled and set how many
outbound calls call backs incoming voicemails etc//build this out with
little functonalities yet but we will slowly build this into a full
blown metric board" — then a direct follow-up correction once he saw it:
**"no i want everything on the left handside nothing under modules."**
Net result below is the corrected, final shape — the sidebar is
unconditional again (same as before this whole change) and Home's old
"Modules" tile grid is gone entirely, not just de-emphasized, since the
sidebar already covers every one of those links.

- **Sidebar unconditional again — Home included.** `App.tsx`'s `<aside>`
  briefly went conditional on `view !== "home"` mid-session; per Jack's
  explicit correction it's back to rendering on every view, same as
  always. Home's own module tiles/`onNavigate`/`onOpenCheatSheet`
  plumbing were removed with it (`Home.tsx` no longer takes those props
  at all) — the sidebar is now the only navigation surface, not a
  duplicate of one.
- **`lib/weeklyGoals.ts`** (new) — `WeeklyMetricEntry {id, label, target,
  actual, autoSource?}` and `WeeklyGoals {weekKey, metrics}`, one record
  per Monday-start week (same convention as `lib/tasks.ts`/`lib/
  history.ts`), new IndexedDB store `STORE_WEEKLY_GOALS` (`DB_VERSION`
  bumped 9→10). Deliberately a generic list of named metric rows, not
  fixed fields — adding a metric later is "+ Add metric," not a code
  change, which is the actual mechanism behind "we will slowly build
  this into a full blown metric board."
- **Three default metrics, matching Jack's exact list**: Outbound calls,
  Call backs, Incoming voicemails. Only "Outbound calls" is auto-computed
  (`autoSource: "outboundCalls"`) — its actual is pulled live from
  completed call-channel Tasks whose date falls in the current week
  (`computeAutoActual`), the one metric with an existing, reliable data
  source. Call backs and Incoming voicemails have no existing signal
  anywhere in the app yet, so they're plain manually-tracked numbers
  Jack updates by hand — matches his own "pulled and set" phrasing:
  Outbound calls is pulled, everything else is set, for now.
- **Bug found and fixed before shipping: default metrics used random
  ids, computed independently in two places.** The very first edit to a
  brand-new (never-yet-saved) week's metrics silently vanished — a value
  typed into "Call backs" actual snapped straight back to 0 the moment
  React re-rendered. Root cause, confirmed live via direct DOM
  inspection: `defaultMetrics()` originally called `newId()` (random)
  for each of the three built-in metrics, and it was being called from
  TWO separate places before anything was ever persisted — once in
  `App.tsx`'s render-time `getOrCreateCurrentWeekGoals()` (to show the
  panel) and again inside the save path's own fallback (when no record
  existed yet in state to update) — producing two DIFFERENT random id
  sets for the "same" default metrics. An edit's id (from the rendered
  set) never matched anything in the save path's freshly-regenerated
  set, so the update silently no-opped, and the subsequently-persisted
  (still-zeroed, differently-keyed) default record then replaced the
  displayed rows on re-render — each row keyed by `m.id` in React,
  so the id change forced a fresh mount back at 0. Fixed by giving the
  three built-in metrics fixed, deterministic ids
  (`"default-outbound-calls"` etc.) instead of random ones — every
  `defaultMetrics()` call now agrees regardless of where/when it's
  called, so this class of mismatch can't happen. A metric added later
  via "+ Add metric" still gets a real random id — safe, since the
  record already exists in state with stable ids by then.
- **`updateWeeklyMetric`/`addWeeklyMetric`/`removeWeeklyMetric`
  (`App.tsx`) read `prev` from inside a functional `setWeeklyGoals`
  updater**, never an outer closure — same stale-closure-avoidance
  pattern as `finishTerminalEnrollments` — so two edits fired in quick
  succession (e.g. typing into both a metric's target and actual field)
  can't race and silently drop one of them.
- Verified live: typed into a metric's actual and target fields back to
  back, confirmed both values stuck (not just the second one) and the
  progress bar read the correct percentage; added a custom "Meetings
  booked" metric, reloaded the page, confirmed it and every edited value
  survived; removed it and confirmed it's gone; after the correction,
  confirmed the sidebar renders on Home exactly like every other view and
  stays present navigating to Scanner and back, and confirmed no
  "Modules" heading or tile grid remains anywhere on Home.

## Save to Lead Library moved after scan (app/ only, Scanner)

Per Jack: "i want to be able to store strong signals in files after
theyre scan... put it after so i can store after uploading." Previously
"Save this batch's Strong Signal leads to the Lead Library" was a
pre-upload checkbox + month picker on the landing screen, decided before
the scan even ran; it's now a post-scan action on the results screen, so
the decision happens after actually seeing what came back.

- **The checkbox is gone from the landing screen** — the "New upload"
  card that held it was removed entirely. The "Load from the Lead
  Library" folder/file picker (a separate feature — pulling an existing
  Library file back into Scanner) stays exactly where it was; only the
  save-related card moved.
- **A new bordered row at the top of the results screen** — "Save this
  batch's Strong Signal leads to the Lead Library" + the same month
  picker + a button, right below the filename/"Start over" row so it's
  the first thing visible once results load, before scrolling to the
  tier tabs.
- **One-shot per batch, same as before** — `fileSignalRowsIntoGroup`
  appends rows with no dedupe check against what's already filed (each
  row gets a rowKey but it's never checked against existing rows), so a
  second click for the same batch would create real duplicate rows in
  the Library file. The button disables itself (reads "✓ Filed") the
  moment filing succeeds, and resets on "Start over" or a fresh upload —
  functionally identical to the old checkbox's "decide once per upload"
  contract, just moved to fire after the scan instead of before it.
- **`currentHistoryEntryId` (new Scanner state)** — the History entry
  this exact batch was recorded under, captured from `onRecordHistory`'s
  return value the moment the scan runs (`handleFiles`/
  `loadFromLibraryPicker`), so the later "Save to Lead Library" click can
  still correctly stamp `StoredRow.__historyEntryId` — the same field a
  bug fix earlier this session (see "Contact tasks") depends on being
  right. Filing was previously inline inside the scan itself, where the
  freshly-created History entry's id was right there in scope; deferring
  it to a separate click meant that id had to be threaded through state
  instead.
- Verified live: confirmed the landing screen no longer shows any
  pre-upload save checkbox while "Load from the Lead Library" is
  untouched; uploaded a CSV, confirmed the new "Save to Lead Library" row
  appears on the results screen; clicked it, confirmed the "Filed 1
  Strong Signal lead..." notice appeared, the button switched to a
  disabled "✓ Filed," and the sidebar's Lead Library count incremented
  from 0 to 1.

## Sequence steps: AI system/user prompt fields (app/ only, data capture only)

Per Jack: "create a text body in sequence for ai prompting like apollo
has user prompt input and system prompt input for steps like emails."
Mirrors Apollo's system-prompt/user-prompt pair, but this app has no
LLM/AI integration at all yet (no API key, no `window.claude.use("mcp")`
AI call anywhere), so this is deliberately data-capture-only for now —
same "captured now, wired in later" pattern as the channel Manual/
Automated badges.

- **`SequenceStep` gained two optional fields**, `systemPrompt`/
  `userPrompt` (`lib/sequences.ts`) — plain text, available on any
  channel (not email-only; Jack's own "like" phrasing read as a category,
  not a restriction). `taskTextFor` (what a step's generated Task text
  actually reads) is untouched — these fields have zero effect on
  anything a step currently does.
- **Per-step "🤖 AI prompt" toggle** (`Sequences.tsx`) next to each step's
  move/remove buttons — collapsed by default, shows a small "✓" once
  either field has real content. Expands to two textareas (System
  prompt, User prompt) with a plain-text disclaimer above them: *"nothing
  calls any AI with these yet."* Saved on blur via a new `updateStep`
  (`lib/sequences.ts`) and `onUpdateSequenceStep` handler chain (App.tsx
  → Engage.tsx → Sequences.tsx), threaded the same way `onAddStep`/
  `onRemoveStep` already are.
- Verified live: added an email step, opened its AI prompt editor, typed
  a system and user prompt, confirmed the toggle shows a checkmark;
  collapsed and reopened the editor and confirmed both values round-trip
  correctly (not lost, not stale); reloaded the page and confirmed both
  prompts persisted through IndexedDB.

## Perf fix: Contacts/Companies rendered every row at once (app/ only)

Per Jack: "companies, lists, and contacts take time to load — figure out
this flaw." Root-caused by measurement, not guesswork: seeded a real
3,000-contact / ~1,000-company directory and timed each Engage tab.

**Measured before the fix** (3,000 contacts):

| | before | after |
|---|---|---|
| Contacts tab switch | **4,998 ms** | **65 ms** |
| Companies tab switch | 535 ms | 43 ms |
| Lists tab switch | 232 ms | 21 ms |
| DOM nodes in `<main>` (Contacts) | **77,500** | 717 |
| Typing 5 chars in Contacts search | 1,267 ms | 169 ms |

- **The flaw**: `Contacts.tsx` and `Companies.tsx` both rendered
  `filtered.map(...)` — EVERY row, unpaginated — while Scanner's results
  table has always sliced to `PAGE_SIZE = 25`. At Jack's real volume that
  put ~26 DOM nodes per contact row × 3,000 rows into one view, and every
  keystroke in the search box re-rendered all of them.
- **Why Lists looked slow too** (it has almost no content of its own):
  switching AWAY from Contacts made React tear down those 77,500 nodes
  first. Once Contacts is paginated, that cost disappears — which is why
  Lists got 11× faster without a single change to `Lists.tsx`.
- **The fix**: the same 25-per-page slice + Prev/Next pager Scanner
  already uses, in both components, plus a `useEffect` that resets to
  page 1 whenever search/sort/filters change (otherwise narrowing 3,000
  contacts to 12 while sitting on page 40 shows an empty table).
  Selection for "Enrich via Apollo" is a `Set` of ids, so it survives
  paging untouched.
- **Not changed**: `Lists.tsx` still renders every row of an *expanded*
  list unpaginated. That's latent — only a problem if a single list grows
  into the hundreds — and it wasn't part of the measured slowdown. Flagged
  rather than pre-emptively changed.
- Verified live: pager reads "Showing 1–25 of 3000 · Page 1 of 120",
  Next advances to 26–50 with genuinely different rows, and applying a
  tier filter (→ 1,832) or a search (→ 333) both correctly snap back to
  page 1. Companies behaves identically (1–25 of 1,000).

## Home: start-of-day dashboard (app/ only)

Per Jack, verbatim: "Welcome screen should say the day, how many calls have
been made, follow ups if any were set for that day with the time, and be a
metric dashboard when people login — this is what they see to start their
day." Purely additive to the existing Home (greeting banner + stat-pill row
+ Weekly Goals) — the module tile grid stays removed, the sidebar is
untouched, and Weekly Goals sits below the new panel exactly as before.

- **Today's date, prominently** — a small uppercase line above the
  "Welcome, {firstName}." greeting ("Tuesday, September 1, 2026"), plus the
  same label repeated on the new panel's own header. Formatted from
  `todayDateKey()` at local noon (`new Date(\`${today}T12:00:00\`)`) so a
  timezone offset can never render yesterday's weekday.
- **New "📅 Today" panel** (`TodayPanel`, local to `Home.tsx`), between the
  banner and Weekly Goals. Two parts:
  - **A four-tile day metric row**: Calls made today, Emails sent today,
    Follow-ups due today, Meetings booked. The first two come from
    `countCompletedChannelTasks(tasks, channel, today, today)` — a new
    exported helper in `lib/weeklyGoals.ts` that `computeAutoActual` (the
    Weekly Goals board's auto "Outbound calls" metric) was refactored to
    call as well, so the day and week numbers can never drift on what
    counts as a made call. "Meetings booked" counts Contacts whose
    `disposition === "meeting-booked"` — the same persistent, sticky field
    every disposition view already reads; no new field, no new store.
  - **Today's follow-ups list**: every Task with `date === today` and
    `!done`, showing time, channel icon, priority badge, task text, and
    the linked Contact's name/company (resolved from the `contacts` array
    App.tsx already holds). Each row's checkbox calls **the same
    `onToggleTask` App.tsx passes to the Board/Calls/Emails** — so
    completing a sequence-generated task from Home still advances its
    enrollment, no parallel path. Empty state points at Engage →
    Contacts/Calls/Emails.
- **`Task.time?: string \| null` ("HH:MM", 24h)** — the first time-of-day
  anywhere in this app, added strictly optional/additive, exactly the
  pattern `contactId`/`priority`/`channel`/`sequenceEnrollmentId` already
  set: every existing task (and any new one created without picking a
  time) reads `null` and behaves precisely as before. `date` is still the
  only scheduling key — nothing computes off `time` except display and the
  Home list's ordering. Settable in both places a contact/channel task is
  created: `Contacts.tsx`'s `AddContactTaskForm` "+ Task" and
  `ChannelTasks.tsx`'s "+ Call"/"+ Email" form (a plain
  `<input type="time">` next to the existing date field, blank by
  default). Threaded as a trailing optional param through
  `createContactTask` → `App.tsx`'s `addContactTask` → `Engage.tsx` →
  `Contacts.tsx`/`ChannelTasks.tsx`, so no existing call site changed
  meaning. Calls/Emails rows now render `date · time` when a time is set.
- **Ordering** (`compareByTimeThenCreated`, `lib/tasks.ts`): timed tasks
  first, in time order; untimed tasks after them in creation order — an
  absent time is never treated as 00:00, the same "a missing value doesn't
  become 0" convention the Dynamics seat-count sort already follows. An
  untimed row renders the word "Anytime" rather than a blank cell.
- Two small shared helpers were added to `lib/tasks.ts` alongside it —
  `todayDateKey()` (several components computed this inline) and
  `formatTaskTime()` ("14:30" → "2:30 PM", locale-formatted, "" for
  untimed).
- Verified live (Playwright, preview build, real IndexedDB): Home renders
  "Tuesday, September 1, 2026" and the empty state with all four metric
  tiles at 0 before any data; after seeding contacts via a Scanner CSV
  upload and adding two call tasks for today (one at 09:30, one untimed),
  Home listed them in exactly that order ("9:30 AM … Morning check-in"
  then "Anytime … Untimed follow-up") with contact/company, channel icon
  and priority badge, and read "0 calls made / 0 emails sent / 2
  follow-ups due"; checking the 9:30 row off from Home flipped the tiles
  to "1 call made / 1 follow-up due" and dropped it from the open list;
  adding a 15:45 task from Contacts' "+ Task" form put "3:45 PM" at the
  top of Home's list ahead of the untimed one, and it survived a full page
  reload. No app console errors.
- Deliberately not done: no time on plain Board tasks (`createTask` is
  untouched) or on Sequence-generated steps (`createSequenceTask` still
  writes no time — sequence waits are hour-precision internally but land
  on a calendar day, see "Sequences: hour-granularity waits"); no editing
  a time after creation; no time column on the Board/Contacts tables. Flag
  if any of those are wanted next.

## Sequences: owners, groups, pause/archive, copy (app/ only)

Per Jack: "build out sequences to have sequence owners by users
associated with the platform and have credentials // should be able to
group sequences also edit and delete as well as pause/activate + archive
if need be and copy which duplicates it exactly."

**The credentials half is NOT built, deliberately.** `lib/users.ts` is a
roster for ATTRIBUTION, not AUTHENTICATION — there is one shared password
(`lib/auth.ts`) and no server, so an owner stamp says who a sequence
belongs to, never who may open the app or act as whom. Anyone who unlocks
the app still sees and edits everything regardless of owner. Adding a
password field to a user record would be actively misleading. Real
per-user sign-in is the same unmade backend decision as the email
sign-in-code thread (see Access & ownership and the Roadmap). The roster
is built so a real account can bind to an existing user id later without
re-attributing every sequence. The UI says all of this in plain text
under the roster rather than implying a login exists.

- **`lib/users.ts`** (new, `STORE_USERS`) — `PlatformUser {id, name,
  email, role, isSelf}` with roles Owner/Admin/Rep. The roster always
  contains "you", seeded once from the local Profile so there's always
  someone to attribute to. Editable inline in Profile & Access, which
  replaced its disabled "+ Invite teammate" placeholder with a real
  add/edit/remove list. Removing a user clears them off any sequence they
  owned rather than leaving a dangling id.
- **`lib/sequenceGroups.ts`** (new, `STORE_SEQUENCE_GROUPS`) — folders for
  sequences, same shape as the Lead Library's own `LibraryGroup`, and the
  same rule: **deleting a group never deletes the sequences in it**, they
  just become ungrouped. Managed from a "🗂 Groups" panel; the sequence
  list renders one section per group with "Ungrouped" last.
- **`Sequence` gained `status`, `ownerId`, `groupId`, `archivedAt`** — all
  optional, so every sequence saved before this still loads (an undefined
  status reads as "active" via `resolveStatus`). `DB_VERSION` 10→11.
- **Pause/archive gate real behavior, they are not labels.** A
  non-runnable sequence takes no new enrollments (`enrollContact` returns
  null — the UI disables the controls too, but that function is the real
  guard) and generates no new step tasks: completing an already-open task
  still counts, but the enrollment parks on its next step with no open
  task. `resumeEnrollments` regenerates that task when the sequence is
  reactivated, so pausing suspends rather than strands people mid-sequence.
- **Copy duplicates exactly** — steps deep-copied with fresh ids (a shared
  step id would make two sequences edit each other), owner and group
  carried over, named "… (copy)", always starting active. Enrollments are
  deliberately NOT copied: they belong to the original's contacts and
  their in-flight tasks, and duplicating them would generate a second live
  task per person.
- **Bug found and fixed during verification: pausing made the card vanish.**
  The status filter defaulted to "Active only", so clicking Pause instantly
  filtered the sequence out of view — leaving no reachable Activate button.
  Confirmed live before fixing. The filter is now **Live (active + paused,
  the default) / Archived / All**: archiving is the action that removes
  something from the default list, pausing just stops it running. That
  distinction is the whole point of having both.
- Verified live, 16/16 checks, zero console errors: added a teammate to
  the roster; created a sequence, assigned it that owner and a new group;
  copied it and confirmed the copy carried the step; enrolled a contact;
  paused it and confirmed the "no new enrollments or step tasks" notice
  plus a disabled enroll button; archived it and confirmed it left the
  Live list and appeared under Archived; reactivated it back into Live;
  reloaded and confirmed owner, group and copy all survived — and read
  IndexedDB directly to confirm `ownerId`/`groupId`/group name really
  persisted rather than trusting the render.

## Auto-DQ: CRM-metadata-only rows ("F1 / Company Tenant Partner")

Per Jack: "stuff like f1 company partner or something is a bad lead."
Grounded in real rows from his own 500-row export (see "Full Strong
Signal audit" above): **1st care Palliative and Hospice** and **D'Amico
Hospitality** had a Comments field containing nothing but
`"F1 / Company Tenant Partner"` — a CRM product-code + partner-type
label, not a person saying anything — yet both cleared Strong Signal
purely off a `msp_primaryproductcodename` column hit.

- **`CRM_METADATA_ONLY_DQ_LABEL`** ("CRM metadata only, no lead content"),
  checked in `getDQReasons` against the resolved **comments** field.
- **Deliberately a WHOLE-FIELD test**, unlike every other `DQ_RULES`
  entry (which are substring regexes against the combined text). A real
  lead that mentions F1 inside an actual sentence — "We need F1 licenses
  for 200 frontline workers" — must NOT be disqualified. The rule strips
  label-ish tokens (f1/f3/e1/e3/e5/g1/g3/g5, company, tenant, partner,
  customer, account, prospect, lead, contact, reseller, csp, direct,
  indirect, n/a, null, none, unknown, tbd, pending) plus punctuation, and
  only fires when **nothing** is left. A 60-character cap keeps it off
  genuine prose regardless.
- **Empty comments do not trigger it** — a row can legitimately qualify
  off a Product Area column with no notes at all; that's a different
  question and wasn't what Jack flagged.
- Verified: 14/14 boundary cases in a direct unit check ("F1 / Company
  Tenant Partner", "Company Tenant Partner", "F1", "Partner", "N/A",
  "NULL" all DQ; "F1 licenses for 200 frontline workers", "Wants a CSP
  partner for Azure billing", "Looking at E3 licensing for 40 users",
  "Company Tenant Partner - interested in Dynamics" all pass through).
  Then live: a 3-row file scanned to 2 Strong Signal / 1 Bad Lead, with
  the metadata-only row carrying the new reason and the F1-in-a-sentence
  row untouched at Strong Signal.

## Apollo-style visual pass: white ground + green/blue "wire" lining

Per Jack: "change the background to a more apollo like interface with
white background with the green blue wired lining coming through
separating pages sections tabs and making it look cleaner."

**Honest limitation, stated up front:** apollo.io is blocked by this
environment's network egress, so the "deep scan of Apollo's UI" Jack
asked for could not be performed. This pass is built from his own written
brief plus the app's existing token system — not from a live look at
Apollo. Screenshots would let this be tightened properly.

- **Tokens (`styles.css`)**: `--bg` moved from the flat grey `#eef0f2` to
  plain **white**; `--border` lightened to `#e4e9ed`; `--surface-sunken`
  to `#f6f8f9`. Definition now comes from hairline borders and the accent
  wire rather than a tinted backdrop. The blue already used ad hoc for
  LinkedIn/meeting-booked was promoted to a real token,
  `--accent-blue: #0a66c2`, alongside the existing brand green.
- **The "wire"** — `linear-gradient(90deg, var(--accent), var(--accent-blue))`
  — is defined once and reused so the treatment can't drift: as the
  header's bottom rule (via `border-image`), as `.wire-rule` / `.wire-top`
  utilities, and as the fill on every active tab/filter pill.
- **Active states stopped being heavy dark pills.** The sidebar's active
  item is now an accent-tinted row with a 3px green inset rail (Apollo's
  lit-rail idiom) instead of a solid `--ink` block. Tab/filter pills
  across Scanner, Contacts, Sequences, History, Library and the Cheat
  Sheet switched from `#081E22` to the wire gradient; their inactive
  fills moved from one-off hexes (`#F6FAFA`, `#E9EBEF`, `#4C6167`) onto
  the shared tokens so they follow the white ground.
- Verified live: computed `body` background is exactly `rgb(255,255,255)`,
  the header's border-image resolves to the green→blue gradient, and the
  active sidebar item computes to an accent tint with a
  `rgb(44,194,149) 3px inset` rail.

## Home banner: sales-motion metrics instead of data volume

Per Jack: "change contacts below welcome jack to assigned tasks instead
and active sequences as another meetings booked on the week another
follow up leads as another." The banner's four stat pills went from
counts of how much data is in the system (Lead Library / Contacts / Open
tasks / Uploads) to what the day actually looks like:

- **Assigned tasks** — open tasks tied to a specific contact (someone is
  on the hook), as opposed to a loose personal to-do on the Board.
- **Active sequences** — sequences whose status resolves to active, with
  the live enrollment count across them on hover.
- **Booked this week** — required a real data change: `disposition`
  carries no timestamp, so this could only ever have been an all-time
  number. `Contact.meetingBookedAt` (`lib/contacts.ts`) is now stamped on
  the transition INTO meeting-booked, kept while it stays booked, and
  cleared if the disposition moves away (so a re-book re-stamps). Scoped
  to the Monday-start week, matching every other week boundary in the app.
- **Follow-up leads** — distinct contacts with an open follow-up, so two
  tasks on one lead count once.

## Home: per-user "what's on my plate" view + a Notifications panel (app/ only)

Per Jack, two asks in the same thread: "On the home page flag emails
scheduled for delivery also emails sent today by each user // emails
replied to//any outstanding tasks or missed dates for sequences or their
tasks add a notification button also for tasks to update to and anything
set follow ups," then the reframing that decided the shape of the build:
"I want to make the home page esentially a welcome everyday people log on
and when they click it at a high level they can see anything they need to
act on and can see whats fully on their plate for that user."

- **"Emails replied to" has no real data source — built as a manual flag,
  stated plainly.** This app has no email send/inbox integration anywhere
  (see the Roadmap's SendGrid item and the new Email accounts feature
  below) — nothing here could ever detect a real reply. `Task` gained
  `repliedAt?: string | null` (`lib/tasks.ts`) and `userId?: string | null`
  (which platform user, `lib/users.ts`, a task is assigned to) — both
  optional/additive, so every task before these fields existed is
  unaffected. A new "Mark replied" / "✓ Replied" toggle button on
  email-channel task rows in Engage → Emails (`ChannelTasks.tsx`) is the
  ONLY way `repliedAt` is ever set — never inferred, never auto-detected.
  Same honesty pattern as `Contact.outreachStatus`/disposition elsewhere
  in this app.
- **"Assign to" on Calls/Emails tasks.** `ChannelTasks.tsx`'s "+ Call"/
  "+ Email" quick-add form gained a user picker (defaults to the self
  user), threaded through `createContactTask`'s new optional trailing
  `userId` param → `App.tsx`'s `addContactTask` → `onAddContactTask`. An
  assigned task shows a small blue name badge on its row. A generic
  `App.tsx` handler, `updateTaskFields(id, patch)`, was added for both
  `userId` and `repliedAt` — same safe functional-updater pattern as the
  existing `editTask`.
- **"Viewing as" — Home's per-user scoping.** A new selector in Home's
  banner (`Home.tsx`), defaulting to the local self user (`SELF_USER_ID`,
  `lib/users.ts`), with an "Everyone" option for the original all-up view.
  Scopes `tasks`/`sequences`/`enrollments` used everywhere on the page —
  the banner's Assigned tasks/Active sequences/Follow-up leads stats, the
  Today panel, and the Notifications panel below. **A task or sequence
  with no `userId`/`ownerId` set stays visible under ANY selected
  person** rather than silently disappearing — same "don't orphan legacy
  data" rule this app already applies elsewhere (e.g. `StoredRow`'s
  optional View-tab flags) — since every task/sequence created before
  these fields existed has neither. "Meetings booked" stays a whole-team
  number regardless of who's viewed — there's no per-rep attribution on
  `Contact.disposition` anywhere in this app, and guessing at one would
  be worse than being honest that it's not scoped.
- **`NotificationsPanel`** (new, bottom of `Home.tsx`, per Jack's own
  follow-up instruction to place it "towards the bottom half" of the
  page) — a collapsible 🔔 card (closed by default, an "N overdue" badge
  when there's something actionable) with six sections, all reading off
  the same "Viewing as"-scoped task list:
  - **Outstanding & overdue tasks** — any channel, `date < today`, open.
  - **Missed sequence steps** — the subset of the above carrying a
    `sequenceEnrollmentId`, called out separately since a stalled
    sequence step is a different kind of problem than a personal to-do
    slipping.
  - **Upcoming follow-ups** — any open, contact-linked task dated after
    today (not just today's, which the existing Today panel already
    covers) — directly answers "anything set follow ups."
  - **Emails scheduled for delivery** — open email-channel tasks dated
    after today.
  - **Emails sent today, by user** — deliberately reads from the
    UNSCOPED task list regardless of which person "Viewing as" has
    selected, since the entire point of this one row is the per-rep
    breakdown Jack asked for ("by each user"). Grouped by `userId`
    (an "Unassigned" bucket catches tasks with none).
  - **Emails replied to** — the manually-flagged tasks from the "Mark
    replied" feature above, each with an inline "✕" to unmark it.
- Checking a task off from any Notifications row reuses the exact same
  `onToggleTask` App.tsx already passes everywhere else (Board/Calls/
  Emails/the existing Today panel), so a sequence-generated task
  completed from here still advances its enrollment.
- Verified live (Playwright, preview build, real IndexedDB, 17/18 checks
  — the one non-pass was a font/favicon load blocked by this sandbox's
  own network egress policy, unrelated to the app): seeded a contact via
  a Scanner CSV upload; added an email task assigned to the self user and
  confirmed the assignment badge renders with the real profile name;
  marked it done and confirmed it appears under "Emails sent today, by
  user" with the correct per-user count; used "Mark replied" and
  confirmed it moved into "Emails replied to"; added a second, future-
  dated email task and confirmed it appears under "Emails scheduled for
  delivery" with the right date; confirmed switching "Viewing as" to
  "Everyone" doesn't blank or error the page.

## Email sending accounts — sender-identity scaffolding for Sequences (app/ only, not a live connection)

Per Jack: "Add in an ability to connect emails so we can fire sequences
will loop in sengrid eventually and go that route to build it out." This
is a new network-dependency-shaped ask (Working style's standing rule),
so it's built exactly as narrow as that phrasing supports: SendGrid is
confirmed as the intended direction, but nothing here calls SendGrid or
stores anything capable of doing so — read the warning below before
extending it.

- **Why there's no API key field, deliberately.** This app has no backend
  (see Access & ownership — one shared password, no server). A SendGrid
  API key is a secret that can send email as Jack's own domain; a key
  like that has to live on a server that keeps it out of client-visible
  code. Storing one in this app's IndexedDB would put it in plain text,
  readable by anyone with the shared password (or just this browser) via
  devtools — a real security regression, not a shortcut worth taking.
  So "connecting" an account here captures ONLY a sender identity — a
  label, a from name, a from email — never a credential.
- **`lib/emailAccounts.ts`** (new, `STORE_EMAIL_ACCOUNTS`, `DB_VERSION`
  bumped 11→12) — `EmailAccount {id, label, fromName, fromEmail,
  provider: "sendgrid", connected, createdAt}`. `connected` is a real
  field, always `false` today, kept (not hardcoded in the UI) so
  flipping it to `true` is the one place that changes once a backend
  relay to hold the key server-side actually exists.
- **`Sequence` gained `emailAccountId?: string | null`** (`lib/
  sequences.ts`) — which account a sequence's email steps should send
  from once real sending exists. Purely a stored preference: email steps
  still only ever generate a manual task exactly as before (`taskTextFor`
  is untouched), same "captured now, wired in later" pattern already
  used for the AI system/user prompt fields and the channel Manual/
  Automated badges. Carried over by `duplicateSequence`'s "copy which
  duplicates it exactly."
- **UI, in `Sequences.tsx`** — a "✉️ Email accounts (N)" button next to
  the existing "🗂 Groups" button opens a management panel (add/edit/
  delete accounts, same inline-edit pattern as Groups) that leads with an
  explicit, un-missable note: *"Not a live connection yet... there's no
  SendGrid API key or backend here to actually send through."* Every
  account row also carries a small "Not connected" badge. Each expanded
  sequence's Owner/Group row gained a third "Send from" selector; deleting
  an account clears any sequence pointing at it back to "None selected"
  rather than leaving a dangling id (same rule `deleteUserFromDB`/
  `deleteSequenceGroupById` already follow).
- Verified live: added an account ("Wired CIO Outbound" / "Jack at Wired
  CIO" / a from-email), confirmed it lists with the "Not connected" badge;
  created a sequence, set its "Send from" to that account, and confirmed
  the sequence's summary line reads "· sends from: Wired CIO Outbound."

## Scanner UI redesign + one sans type system (app/ only)

Per Jack: "lets check the ui and deep dive functions commands button
builds how it looks use more hubspot inspirations and apollo for
inteface," then narrowed to "lets attempt to redesign the ui for the
scanner and make this more defined and built out // change no
functions." **Styling only — every handler, prop and piece of state in
Scanner.tsx is byte-for-byte unchanged**, confirmed by a 15-check live
functional pass (tier tabs, product-line chips, both View-tab sets, the
seat-count sort, search, row selection, every bulk action, the Non
Relevant tab, per-row controls) after the rework.

**Honest limitation, again**: apollo.io is blocked by this environment's
network egress (same as the earlier Apollo restyle pass), so this is
built from HubSpot/Apollo's established interface conventions plus a
screenshot sweep of this app's own screens — not from a live look at
either product.

- **One sans type system, app-wide.** Headings used a serif display face
  ("Fraunces"), which is the single biggest reason the app read as an
  editorial page rather than a working tool. `index.html` now loads Inter
  instead of Fraunces/Hanken Grotesk, `styles.css` sets one sans stack
  for body AND headings (weight/tracking carry hierarchy instead), and
  `font-variant-numeric: tabular-nums` is global so every table column,
  KPI tile and count badge lines up. The `.app-mark`/`.account-avatar`
  serif references went with it.
- **A real UI kit in `styles.css`** (`.panel`/`.panel-head`/`.panel-body`,
  `.btn` + `-primary`/`-secondary`/`-ghost`/`-danger`/`-warn`/`-sm`,
  `.field`, `.kpi`, `.toolbar`/`.toolbar-row`, `.seg`/`.seg-btn`,
  `.chip-btn`, `.bulkbar`, `.table-card`/`.data-table`, `.pager`) so
  buttons and tables stop being a dozen one-off inline styles. Brand
  hues, the green→blue "wire" gradient on active tabs/chips, and every
  documented View-tab set are unchanged.
- **Scanner specifically**: a page bar (title + per-file chips + Start
  over) replacing a bare filename line; Save-to-Lead-Library and Final
  downloads as titled panels with subtitles instead of loose rows; a
  denser KPI rail strip; **the four stacked filter rows across two
  bordered containers consolidated into one hairline-divided toolbar**
  (tier segmented control + Non Relevant + Duplicates/Priority toggles on
  row 1, product line + sort + search on row 2, View tabs on row 3);
  the bulk-action bar regrouped with labeled sections and dividers; and
  a real data table with a sticky uppercase header, even row heights (a
  3-line clamp on the matched snippet), non-wrapping contact/tier cells
  and no clipped columns at 1440px.
- Verified live at 1440px with screenshots before/after plus the 15-check
  functional pass; also confirmed the Non Relevant table picked up the
  same table styling.

## Contacts: Record Details (app/ only)

Per Jack: "Build out for contacts // Record Details with the matched
snippet or notes, lists theyre attached to and sequences plus the user
owner and last activity dat with the date and how many days ago it was
email call or however communication was mad the product lines and
cetegorys associated." Built into the existing `ContactDetail.tsx`
modal as one "Record details" panel above the existing scan/website/
LinkedIn/outreach sections.

- **Owner** — `Contact.ownerId?: string | null` (`lib/contacts.ts`), the
  only writable field in the panel. Set by hand only; never inferred
  from a scan, an upload or a task assignment, since none of those carry
  real ownership. Optional, so every contact captured before it existed
  reads as unowned rather than being attributed by guesswork.
- **Last activity** — the most recent COMPLETED task for that contact
  (`lastActivityForContact`, `lib/tasks.ts`), showing the date, how many
  days ago, the channel (📞 Call / ✉️ Email / plain Task), and the task
  text. Open tasks don't count: something scheduled for next week isn't
  activity that happened.
  - **Bug found and fixed during verification**: it first read "-1 days
    ago." A task's `date` is when it was SCHEDULED — a sequence step due
    tomorrow can be completed today — so scheduling date can't answer
    "when was this contact last worked." `Task.completedAt?: string |
    null` was added (`lib/tasks.ts`), stamped by `App.tsx`'s `toggleTask`
    when a task is marked done and cleared when it's un-done; last
    activity reads that stamp, falling back to `date` for any task
    completed before the field existed, and clamps days-ago at 0.
- **Product lines & categories** — the union of the scan-derived
  `Contact.category` and the categories carried by that contact's rows on
  any Custom Lead List, plus their tier and disposition badges. Plural,
  per Jack's wording, without inventing a new field.
- **Lists** — every Custom Lead List the contact is on
  (`listsForContact`, `lib/leadLists.ts` — the inverse of the existing
  `resolveListContacts`, same email-first/name+company-fallback matching
  used everywhere else).
- **Sequences** — every enrollment for that contact with the sequence
  name, enrollment status badge, step N of M, and a note when the
  sequence itself is paused/archived.
- Plumbed as read-only props (`users`, `tasks`, `leadLists`, `sequences`,
  `enrollments`) from `App.tsx` → `Engage.tsx` → `Contacts.tsx`/
  `Companies.tsx` → `ContactDetail.tsx`; both places that open the modal
  pass the same set, so the record reads identically from either.
- Verified live, 11/11: seeded a contact, added it to a new Lead List
  from Scanner's bulk bar, enrolled it in a sequence, completed the
  generated call task, then confirmed the panel showed the list, the
  enrollment, the Dynamics 365 + Strong Signal badges, a non-negative
  days-ago reading, and an owner that survived a full page reload.

## Custom call dispositions + checkbox filtering (app/ only)

Per Jack: "lets start building out a dispostion section i can manully add
new ones for caling and remove them and make sure it can be filtered
through in a check box way."

- **The six built-ins are untouched and stay special.** Three of them
  drive real behavior — "Not interested" auto-crosses a row out,
  "Meeting booked" tints the row, stamps BOOKED and auto-finishes that
  contact's sequence enrollments (`TERMINAL_DISPOSITIONS`). **A custom
  disposition is deliberately a label + color only**, with none of those
  side effects; the manager UI says so in plain text so "Left voicemail"
  can't be mistaken for something that also crosses the lead out.
- **`lib/dispositions.ts`** (new, `STORE_DISPOSITIONS`, `DB_VERSION`
  bumped 12→13) — `CustomDisposition {id, label, color, bg, createdAt}`,
  with `createCustomDisposition` rejecting a blank name or one whose slug
  collides with an existing built-in or custom (so "No Answer" can't be
  added next to the built-in "No answer"). Colors come from a fixed
  7-entry palette cycled by how many already exist, so a new disposition
  always reads as a real chip without asking Jack for hex codes.
- **The type widened, carefully.** `Disposition` in `lib/detection.ts` is
  now `BuiltInDisposition | (string & {})` — any string is storable, but
  every existing `=== "meeting-booked"` comparison still typechecks and
  autocompletes. `DISPOSITION_META` stays a `Record<BuiltInDisposition,
  …>` and is **no longer indexed directly anywhere**: all 24 call sites
  went through `dispositionMetaFor(key, dispositions)`, which never
  returns undefined — that's what makes an unknown key safe.
- **Deleting a disposition never orphans a lead.** A custom id is a slug
  of its label (`custom:left-voicemail`), so a lead still stamped with a
  deleted one renders as "Left voicemail (removed)" in muted grey rather
  than a raw id or a crash — same "don't rewrite already-filed data"
  rule the rest of the app follows. The delete confirm says exactly that.
- **Checkbox filtering, per the ask.** Contacts' disposition filter went
  from single-select pills to a **multi-select checkbox row** (empty set
  = no filter, live per-bucket counts, a "Clear (N)" link, and a
  "⚙ Manage" button that opens the manager). The same checkbox row was
  added to Engage → **Calls and Emails**, where a task is filtered by its
  linked *contact's* disposition (a task has no disposition of its own) —
  and each task row now shows that contact's disposition chip.
- **Where it's managed**: a third tab, "Dispositions", in the existing
  shared Platform Notes / Cheat Sheet panel (`notesPanelTab` gained a
  `"dispositions"` value), reachable from either of those tabs or
  straight from Contacts' "⚙ Manage" button.
- Every disposition dropdown in the app (Scanner per-row + bulk bar, Lead
  Library's per-lead editor) now offers built-ins + customs from the same
  `dispositionOptions()` source, so the sets can't drift apart.
- Verified live, 15/15: added two customs, confirmed a duplicate name is
  rejected with a message, set a lead to a custom disposition from
  Scanner's per-row dropdown, confirmed the Contacts count went to 1 and
  the checkbox filtered the table to that one lead, confirmed two boxes
  checked shows both leads, confirmed the Calls tab carries the same
  filter, reloaded and confirmed customs + the lead's value persisted,
  then removed one and confirmed the lead reads "Left voicemail
  (removed)" with no errors.

## Time zones — contact, company, and the local user (app/ only)

Per Jack: "lets add a feature for time zones and can show the time zones
according to company location also for the contact but also the local
user using the platform."

**Where the data actually comes from — stated plainly.** This app has no
location field on a Contact or Company: no city/state/country column is
captured from any CSV, and company enrichment is still unbuilt. The one
real location signal a contact might carry is a **phone number**, and a
North American area code maps to a time zone deterministically. So
(`lib/timezones.ts`, `resolveContactTimeZone`) a contact's zone resolves
manual override → work-phone area code → mobile area code → unknown, and
unknown is shown as "—", never guessed from a name or email. A company's
zone (`Company.timeZone`, `lib/companies.ts`) is the most common resolved
zone among its contacts — that IS the company's zone until Apollo
enrichment lands an HQ location to read instead (see the Apollo bulk-
enrichment prep). The local user's zone is what the browser reports
(`Intl.DateTimeFormat().resolvedOptions().timeZone`) — the real answer
for "the person using this."

- **`lib/timezones.ts`** — a ~330-entry NANP area-code → IANA table
  grouped by zone (Eastern/Central/Mountain/Pacific/Alaska/Hawaii plus
  Arizona and Saskatchewan as no-DST zones, and Canada's Atlantic/
  Newfoundland/Yukon). A handful of area codes straddle a zone line; each
  is mapped to the zone covering most of it and is overridable. All clock
  math goes through `Intl` with an explicit `timeZone`, so DST is always
  right for the date in question. Also: `isBusinessHours` (weekday,
  8:00–17:59 in THEIR zone — the actual reason to show a zone on an
  outbound platform), `offsetFromLocalLabel` ("+2h from you"),
  `TIME_ZONE_CHOICES` for the manual picker.
- **`Contact.timeZone?: string | null`** (`lib/contacts.ts`) — manual
  override, set only from the detail view. Optional; a contact with no
  override just derives from phone at display time.
- **`components/LocalTime.tsx`** — one shared chip: "2:45 PM CDT" with a
  green dot inside business hours there, grey outside; `variant="full"`
  adds the zone name and offset from you. Shown in Contacts (new "Local
  time" column next to Phone), Companies (a Local time stat on the
  expanded card), Engage → Calls/Emails (on each task row, since that's
  where you decide whether to dial), and the contact detail view's Record
  details (a "Time zone & local time" row with the manual override picker
  and a hint when nothing resolved). `AccountPanel` shows the local
  user's own clock and zone under their name.
- **`lib/useNow.ts`** — one shared 30-second tick so every clock on the
  page advances together instead of each running its own interval.
- Verified live, 15/15, with the browser pinned to America/Chicago: 212 →
  Eastern, 415 → Pacific, 602 → Arizona (MST, no DST), no phone → "—", a
  UK number → "—"; manual override to London rendered a London time with
  an offset-from-you label, showed up in the Contacts column, and
  survived a reload; a company with two Eastern contacts rolled up to
  Eastern; a call task row showed its contact's Pacific time; the account
  panel read Central.

## Full-platform workflow audit + brand/structured-borders pass (app/ only)

Per Jack: "Run a detailed prompt to check the workflows or any backend
functions to make sure the entire platform works well and lets build the
ui out a bit more with structured borders the wiredcio.com color scheme
across the whole platform." Two halves, both shipped.

**Audit.** `scratchpad/audit.js` (Playwright, preview build, real
IndexedDB, browser pinned to America/Chicago) walks every module end to
end and asserts on OUTCOMES — counts, persisted values, cross-module
effects — not "the page rendered": lock screen (wrong/right password),
Scanner upload → accounting line → tier cycling → Not-interested auto-
cross-out → Save to Lead Library → bulk add-to-list, Lead Library folder/
files, History badge + View reopen, Contacts (dedupe, local time, search,
tier filter, detail record, website derivation, On CRM, Profile Agent
honesty), Companies (roll-up, Apollo import, HQ time zone, Known info),
Sequences (enroll → task, pause keeps card, copy, completion finishes
enrollment), Calls/Emails (local time, disposition filter, Mark replied),
Lists, Home (Today/Weekly Goals/Notifications/Booked week stepper),
Cheat Sheet / Dispositions / Platform Notes shared panel, Profile &
Access, persistence across reload, Lock. **Final: 53/53, zero page
errors.** Two real bugs it caught, both fixed:
- **Last activity read "-1 days ago" / Home "Calls made today" stayed 0
  after completing a call.** Root causes: a task's `date` is when it was
  SCHEDULED, not when it was worked (a sequence step due tomorrow can be
  completed today) — added `Task.completedAt` (stamped by `App.tsx`'s
  `toggleTask`, cleared on un-done; `lastActivityForContact` and
  `countCompletedChannelTasks` read it, falling back to `date` for tasks
  completed before the field existed). Then still 0: `completedAt.slice(0,
  10)` is the UTC date, which past ~6-7pm Central is already tomorrow.
  Added `localDayKeyFromIso()` (`lib/tasks.ts`) and routed every "which
  local day did this happen" comparison through it (`weeklyGoals.ts`,
  `tasks.ts`, Home's meeting-booked day/week checks).
- Everything else the audit initially flagged was the audit's own
  locator/fixture problem (tier pill cycles by design, Sequences list
  prepends copies, unlock persists per-browser across reload), fixed in
  the script — not the app.

**Brand pass.** wiredcio.com is blocked by this environment's egress, so
the palette comes from the recorded rebrand in `legacy/README.md`
(green `#2CC295`, ink `#081E22`, hero `#0C4651`, light `#F6FAFA`) rather
than a live look at the site — flagged, not hidden. `styles.css` gained a
brand block: `--border #dbe4e6` / `--border-strong #c4d2d6` /
`--surface-sunken #f3f8f8` / `--ink-2 #0c4651`, global `thead th`/`tbody
td` styling so every table reads as the same structured grid, a green→blue
rail before each `main h2`, and a consistent input focus ring. One-off
grey border hexes across 11 components were mechanically replaced with
`var(--border)`, and radii normalized to 10px. Styling only — no handler,
prop or state changed anywhere; the 53-check audit ran against the
restyled build.

## Companies: Apollo bulk-dump import + company profiles (app/ only)

Per Jack: "get ready to enrich data coming from apollo in a large dump
process to build out companies and known info." This is the "known info"
layer Companies has been missing since it was a pure Contacts roll-up.

- **`lib/companyProfiles.ts`** (new) — `CompanyProfile` (website/domain/
  industry/employees/city/state/country/phone/LinkedIn/keywords/revenue/
  founded/description/technologies/Apollo account id + source files),
  new IndexedDB store `STORE_COMPANY_PROFILES` (keyPath `key`,
  `DB_VERSION` bumped 13→14). Keyed by the SAME normalized company name
  `lib/companies.ts` groups contacts by, with website domain as a
  secondary match — so a profile lines up with the roll-up it enriches.
- **It is a CSV import, not a live API call, on purpose.** A large dump is
  exactly where a file beats per-row credits, and it keeps Jack's
  "explicit, nothing in the background" rule for every Apollo touchpoint.
  Headers are matched by candidate list against Apollo's own export
  headers ("Company", "# Employees", "Industry", "Company City/State/
  Country", "Company Phone", "Website", "Company Linkedin Url",
  "Keywords", "Annual Revenue", "Founded Year", "Short Description"/"SEO
  Description", "Technologies", "Apollo Account Id") via the Scanner's
  own tolerant `guessColumn`; the import summary lists any column that
  went unmapped rather than guessing. Merging is additive (fillBlank) —
  re-importing the same dump is a no-op and a sparser file never blanks a
  richer one.
- **Companies.tsx**: "⬆ Import Apollo export" button (hidden file input,
  summary notice: N new / N updated / N skipped for no name / unmapped
  columns), new Industry / Employees / HQ columns, and a "Known info"
  panel inside the expanded company card. `groupContactsByCompany(contacts,
  profiles)` attaches `Company.profile`; the HQ city/state/country is now
  the preferred source for the company's time zone (`timeZoneSource`),
  ahead of the contacts' phone area codes.

## Contacts: Profile Agent (app/ only)

Per Jack: "Create an agent to pull accurate website links with the
contacts email domain and cross reference with linkedin and their name
and email to pull a great profile with their accurate title and what's
uploaded." Built as one explicit run over the SELECTED contacts (the same
checkbox selection + 10-per-click cap the existing "Enrich via Apollo"
button already had — `runEnrichment` in `Contacts.tsx` was rewritten into
this):
1. **Website from the email domain**, no network — `deriveCompanyWebsite`
   re-applied to any selected contact still missing one.
2. **Apollo people-match on name + company + email** — the ONLY
   cross-reference source this app can actually reach. There is no
   LinkedIn API here and LinkedIn can't be read from a browser page, so
   "cross reference with LinkedIn" means Apollo's verified `linkedin_url`,
   title, org website and person location — stated plainly in the report
   panel, not implied to be a LinkedIn lookup.
3. **Auto-apply only what's safe**: LinkedIn URL, a BLANK title, a BLANK
   website (when the email domain couldn't derive one), a time zone from
   Apollo's location when no manual override exists and the phone couldn't
   resolve one. Anything that CONFLICTS with the upload — a different
   title, a different website — is listed in a "Profile agent report"
   with an explicit "Use Apollo's" button per field. Uploaded data is
   never silently overwritten.
- Without Apollo (or outside the Artifact viewer) it still does step 1,
  then says exactly why steps 2-3 didn't run — the audit checks this
  ("reports honestly and does not fake a match").

## Upload-time Apollo company enrichment (app/ only, one explicit click per upload)

Per Jack: "I want to keep data enriching as new contacts are uploaded
here if apollo has data on the company." Built to satisfy two rules at
once — Jack's own "nothing in the background I can't see" and Apollo's
connector contract, which requires explicit user confirmation stating the
total count before any credit-consuming batch.
- **Scanner results screen gained an "Apollo company data" panel** with
  a toggle, "Check Apollo for new companies on upload" (OFF by default;
  persisted in `localStorage` as `autoEnrichCompanies`, a preference, not
  data). Companies already covered by an imported profile attach to new
  contacts automatically regardless of the toggle — that part costs
  nothing.
- With the toggle on, every upload (`App.tsx`'s `recordHistory`) computes
  `pendingEnrich` via `companiesNeedingEnrichment()` — companies in this
  batch with a work-email domain (free providers skipped) and no profile
  on file — and the panel shows: "**N companies** in this upload have no
  Apollo data yet. Enriching them will consume up to **N credits** (no
  charge for any not found)" plus the names, and ONE button, "Enrich N
  now." Nothing runs until it's clicked. Capped at 25 per click
  (`MAX_COMPANY_BATCH`); a bigger batch says "first 25 per click" rather
  than chunking silently.
- **`enrichCompaniesViaApollo(domains)`** (`lib/apolloEnrich.ts`) calls
  the viewer's Apollo connector's `organizations_enrich` tool (discovered
  by name at call time, same as the people-match path) sequentially, one
  domain at a time, and records a per-domain outcome — ✓ Found (industry
  · employees · city, state) / No Apollo record (0 credits) / Error with
  the real `McpError` message. Found results go through
  `upsertProfileFromApollo` into the same `CompanyProfile` store the
  bulk import uses (source label "Apollo (live enrich)"), fillBlank-merged.
- The tool shape (`{domain}` in; `{organization: {...}}` out; 1 credit if
  found, 0 if not) was rehearsed live earlier this session against
  Apollo's own domain — not guessed. Verified live in preview: toggle off
  shows no credit language; toggle on shows the count/credit banner (6 of
  7 fixture companies, the free-email row excluded); clicking outside the
  Artifact viewer yields one honest "isn't available in this view" line
  per domain and never a fabricated ✓ Found. **The real Apollo round-trip
  from inside the deployed Artifact is still unverified** (same caveat as
  the people-match button) — first real test is Jack's.
- **Republish note**: the Artifact's `capabilities.mcp.servers[].tools`
  list must include `apollo_organizations_enrich` alongside the two
  people-match tools, or `listTools()` never surfaces it and the button
  reports Apollo as not connected.

## Company Overview Agent — the export → research → import loop (app/ + `app/scripts/`)

Per Jack: "an agent to run a brief overview on every company with their
industry and what they do from scraping their website … or LinkedIn with
employee count … more so when data cannot be pulled from Apollo." The
published page cannot fetch arbitrary websites (the Artifact sandbox
allows only connector calls), so the agent runs OUTSIDE the app and the
app owns both ends of the hand-off:
- **Companies → "⬇ Export missing info (N)"** — a CSV of every company
  whose profile lacks industry, description or employee count, with the
  best website we have (profile domain → a contact's company website → a
  contact's work-email domain), in the exact header shape the importer
  reads: `Company, Website, Industry, # Employees, Short Description`.
- **`npm run company-overview -- companies-missing-info.csv`**
  (`app/scripts/company-overview.cjs`, plain Node, fetches via `curl` so
  OS proxy/CA settings apply). Per company with a website it fetches the
  homepage plus a linked About page, reads `<title>`, meta/og description,
  and JSON-LD `Organization` (description, `numberOfEmployees`), looks for
  EXPLICIT headcount phrasing only ("250+ employees", "team of 40" — never
  a bare number), and guesses an Industry from a small keyword table. A
  `Source` column says where each field came from and labels the industry
  "(guess)". Anything not found stays blank; an unreachable site or a
  missing website is written as such, never filled in.
- **LinkedIn is deliberately not consulted** — login wall and terms; the
  script never requests linkedin.com and the run summary says so.
  Employee counts come only from the company's own site or from Apollo.
- **Import the output through the same "⬆ Import Apollo export" button.**
  The importer is header-driven and fillBlank, so agent output never
  overwrites something Apollo already supplied; `Source` simply reports
  as an unmapped column. Verified: fixture sites (meta description +
  JSON-LD headcount; a plain paragraph with "850+ employees") → correct
  Industry/Employees/Description; an unreachable domain and a no-website
  row → blank with the reason; the output CSV mapped 5/5 fields through
  `mapProfileColumns` and imported cleanly.

## Scanner 3×3 consistency run on Jack's three real files (app/ only)

Per Jack: "Check the scanner and lets make sure we are processing the
data right … run these 3 files 3 times each." `Book82626.csv`,
`Book82126.csv`, `BookSheet83.csv`, each scanned three times headless
through the exact `parseCSVText → scanParsedFiles` path the browser uses,
plus a 9-upload UI pass. **Result: byte-identical per-row signatures
(tier/category/DQ reasons) on every run — the pipeline is deterministic;
no inconsistency exists.** Nothing in detection was changed.

**One rule question surfaced and left for Jack, not decided here.** The
"Low seat count" Auto-DQ only fires from the LICENSING engine (a
confirmed M365 seat count under the 15 threshold). A Dynamics 365 lead
with a stated count under 15 ("Dynamics 365 Business Central - 5 users")
is NOT DQ'd — `dynamicsSeatCount` is a ranking key only. Across the three
files that's **31 Dynamics Strong Signal rows with a stated count of
3-12 seats** (list in the session report). A fix that DQ'd them was
written, then reverted: Conrey Electric (BC, 10 users) is one of the 12
companies Jack personally re-promoted to Strong Signal (see the glued-
NULL fix above), so treating sub-15 Dynamics as a Bad Lead contradicts a
call he already made. Whether Dynamics should share the 15-seat floor is
his product decision.

## Sidebar time-zone cheat window (app/ only)

Per Jack: "allow a little cheat sheet window below the jack sales director
at the bottom to show mst current time est and pst." A small bordered
strip in `AccountPanel.tsx`, directly under the account row and above the
Cheat Sheet / Platform notes buttons: three stacked rows — Eastern,
Mountain, Pacific — each with the current time and the LIVE abbreviation
(EDT/MDT/PDT in summer, EST/MST/PST in winter), driven by the same shared
30-second `useNow` tick and `formatTimeInZone`/`zoneAbbrev` helpers the
local clock above it already uses. Mountain is `America/Denver` (observes
DST), read from Jack's "MST" as the Mountain zone generally rather than
Arizona's year-round MST. Pure display, no data. Verified live with the
browser pinned to Chicago: Eastern +1h, Mountain -1h, Pacific -2h from the
local clock, correct DST abbreviations, no console errors.

## Call dispositions: Jack's two-bucket taxonomy + the connected rule (app/ only)

Per Jack, giving his real call-outcome list split into two groups, in the
course of comparing this app against an Engage build spec that rebuilds
Apollo's sequences/emails/calls/tasks. This replaces the earlier six-value
set and, more importantly, makes the split *behavioral* rather than
cosmetic.

- **The nine outcomes, in two buckets.** Reached them: Meeting booked,
  Call back scheduled, Info requested, Not interested, Do not contact.
  Didn't reach them: Gatekeeper / front desk, Left voicemail, No answer,
  Wrong number. Three keys carry over untouched (`meeting-booked`,
  `not-interested`, `no-answer`) so nothing already filed is rewritten.
- **`connected` drives sequence advancement, and that is the point.**
  `DispositionMeta` (`lib/detection.ts`) gained `connected: boolean` and a
  `group`, and `isTerminalDisposition` (`lib/sequences.ts`) is now
  literally `isConnectedDisposition` — ANY "reached them" outcome finishes
  that contact's active enrollments, built-in or custom. The old
  hardcoded `TERMINAL_DISPOSITIONS` set of two keys is gone.
  **The reasoning changed mid-thread and it matters**: the first proposal
  had Call back scheduled and Info requested keep someone active, argued
  on the grounds that with no automatic email there's no risk of the
  machine chasing someone you just spoke to. Jack then said SendGrid is
  coming, which removes that premise entirely — so all five connected
  outcomes now finish. Don't quietly revert this without re-reading that
  argument.
- **Do not contact is a hard opt-out.** `enrollmentBlockReason`
  (`lib/sequences.ts`) refuses enrollment outright, checked inside
  `enrollContact` itself so every path is covered, bulk list enrollment
  included. `enrollContactsInSequence` (`App.tsx`) now returns
  `{enrolled, blocked}` instead of a bare number so the UI reports
  "N skipped as Do not contact" rather than lumping an opt-out in with
  "already active in this sequence." Not interested stays re-enrollable on
  purpose — that's a soft no you may re-approach next quarter.
- **Retired, not deleted.** "No contact made" and "Other" stay in
  `DISPOSITION_META` with their original labels and colours but are absent
  from `DISPOSITION_ORDER`, so a lead already stamped with one still
  renders correctly and no picker offers it again. `isBuiltInDisposition`
  now tests `DISPOSITION_META` rather than `DISPOSITION_ORDER`, which is
  what makes that work. Same "don't rewrite already-filed data" rule the
  rest of this app follows.
- **Customs carry the flag too.** `CustomDisposition.connected` is
  optional, so one saved before this existed reads as not-connected, the
  safe default — a pre-existing custom can't silently start ending
  sequences. The manager UI has a Reached/Didn't-reach selector on the add
  form and labels each custom with its bucket.
- **Grouped everywhere it's picked.** New shared `DispositionOptions`
  component renders `<optgroup>`s for both buckets, used by Scanner's
  per-row and bulk selectors and the Lead Library's per-lead editor, so
  the three pickers can't drift. Contacts' checkbox filter row shows a
  small uppercase bucket header wherever the group changes.
- Verified live, 12/12: dropdown grouping and all nine outcomes present
  with the retired pair gone; enrolled a contact then set Do not contact
  and confirmed the enrollment auto-finished; confirmed re-enrolling that
  contact is refused with the visible reason and a zero count; confirmed
  Left voicemail on a different enrolled contact leaves them Active;
  added a custom in the Reached bucket and confirmed it and the opt-out
  survived a full reload. Full platform audit re-run after: 53/53.

**Not built, flagged deliberately.** A disposition still lives on the
Contact as a single latest-outcome value, not on a per-call record — three
voicemails leave one value, not a history of three. The spec puts
disposition on a `call` row, and a dialer makes that necessary rather than
nice-to-have. That's the next brick, not an oversight. Also skipped from
the spec's version: `sentiment` and the contact-stage trigger, since Jack
named neither and this app has no contact-stage concept at all.

**Repo-layout correction found while checking this.** CLAUDE.md's own
"Repo layout" section above describes `legacy/extension/`, `legacy/web/`
and a `legacy/test-*.js` Playwright suite as existing. They do not, and
git history confirms they never have been tracked in this repository.
`legacy/` holds `unified-tool.js`, `build-unified.js`,
`generate-perf-fixtures.js`, `package.json`, `README.md` and
`wired-cio-crm-roadmap.md`. So "the legacy Playwright suite is the
acceptance bar" is pointing at files that aren't there, and a future
Chrome extension build starts from scratch rather than from a reference.
Left the layout section itself alone rather than rewriting a section
documenting someone else's intent, but do not trust it as a file listing.

## Audit pass: five confirmed bugs fixed (app/ only)

Per Jack: "run a harness check on workflows and how the app is built and
check over the code section by section." Two read-only review agents swept
`lib/` and the component layer; every finding below was then re-verified
directly before any change was made. Jack's follow-up — "make sure nothing
with the scanner is reversed or messed up" and "check the functions remain
the same or improve" — is why each fix is deliberately surgical and why the
full regression suites were re-run after.

**1. A Lead Library folder upload wiped sticky cross-out/disposition.**
`Library.tsx`'s `handleUploadIntoFolder` was the ONLY upload path not
calling `applyStickyState(scanned, contacts)` — Scanner's own upload, its
Lead Library picker and `App.loadParsedFilesIntoScanner` all do. It then
fed those fresh rows (always `crossedOut:false` / `disposition:"none"`) to
`attachScanResultsToContacts`, which OVERWRITES rather than fill-blanks, so
uploading a CSV into a folder silently reset a disposition set earlier,
un-crossed the lead, and nulled `meetingBookedAt` (breaking Home's "Booked
this week"). Fixed by adding the same call in the same position, plus a new
`contacts` prop on `LibraryView`. Directly contradicted CLAUDE.md's own
"Sticky crossed-out/disposition state" section.

**2. Unmarking a starred lead could revert a live disposition.** Scanner's
High Priority panel lists rows from ALL of History, then edited them via
`onSyncToHistory({...row, priority:false})`. `App.syncToHistory` does two
things: patch History (correct) AND run `attachScanResultsToContacts` on
that row. A months-old row replayed its stale `disposition:"none"` /
`crossedOut:false` onto the live Contact, nulled `meetingBookedAt`, and
could even auto-finish a currently-active sequence enrollment via
`finishTerminalEnrollments`. The month `<input>` did it on every keystroke.
Fixed with an opt-out: `syncToHistory(row, opts?: {syncContact?: boolean})`
**defaults to true**, so every Scanner per-row edit (tier, category,
disposition, cross-out, priority) behaves exactly as before; only the two
High Priority panel call sites pass `false`. That panel only ever edits
`priority`/`priorityMonth`, which are History-only fields with no Contact
equivalent, so it had nothing legitimate to sync.

**3. Moving a lead between category files inside an UNGROUPED file lost
it.** `moveLibraryRowToBucket` called `getOrCreateMonthCategoryEntry(...,
source.groupId ?? "", ...)`. An ungrouped entry stores `groupId: null` (what
"deleting a folder only ungroups its files" leaves behind), and `""` never
matches `null`, so a third, unreachable entry was created; `Library.tsx`'s
persist filter (`e.groupId === source?.groupId`) then skipped it, writing
the source (row removed) but never the destination. The lead vanished from
both files on reload. Fixed by widening the parameter to `string | null`
and passing `?? null`. Verified with a direct unit check: the move now
appends to the existing ungrouped file, creates no orphan, and leaves every
`groupId` null.

**4. The Engage sidebar sub-nav went dead on a repeat click.** `Engage.tsx`
resyncs its tab via `useEffect(..., [initialTab])`, but `App.tsx` set
`engageEntry` to a new object carrying the SAME string. So: click Calls in
the sidebar, switch to Contacts with the in-page dropdown, click Calls
again — `initialTab` is still `"calls"`, the effect never re-runs, and the
click does nothing while the sidebar keeps highlighting Calls. This is the
same seed-vs-resync class as the bug CLAUDE.md already documents fixing
once; that fix closed the value-changes case but not the value-repeats
case. Fixed at the root rather than with a nonce: `Engage` now reports its
tab back via `onTabChange`, so App's copy never goes stale — which makes a
repeat click a real change AND fixes the stale sidebar highlight with one
mechanism. Confirmed broken then confirmed fixed with the same live script.

**5. "Save to Lead Library" silently no-opped on a batch reopened from
History.** `saveStrongSignalToLibrary` guards on `currentHistoryEntryId`,
which only Scanner's own `handleFiles`/`loadFromLibraryPicker` ever set.
`App.loadHistoryIntoScanner` sets `results` directly, so reopening any
Recent upload rendered the button ENABLED, and clicking it hit the guard
and returned with no filing, no notice and no state change. Fixed by
threading `loadedHistoryEntryId` down (same adopt-via-`useEffect` pattern
`loadedScanStats` already uses). A multi-entry combine has no single id to
stamp, so it stays null and the button is now disabled with a title
explaining why, instead of failing silently.

**Verification.** Full platform audit 53/53 and the disposition suite 12/12
both still green after the changes, plus an 8-check script proving each fix
against the real IndexedDB flow. Scanner specifically was re-checked end to
end: tier tabs, product-line chips, View sub-tabs, search, per-row tier/
category/disposition/undo/cross-out/priority, the bulk bar, Non Relevant,
Save to Lead Library and Start over all behave exactly as before.

**Reported, NOT changed** (real findings, but each is a judgement call or a
larger change than a bug fix): the Lead Library is the only place in the app
that deletes persisted data with no confirmation, in four places including
one that removes a whole filed file from a button beside Download; Weekly
Goals' `computeAutoActual` parses its week end as UTC midnight so Sunday
calls are dropped outside UTC+0; deleting a sequence-generated task strands
its enrollment permanently (nothing clears `currentTaskId` and
`resumeEnrollments` skips anything that still has one); "Backup everything"
covers 3 of 17 IndexedDB stores while the filename says full backup;
clearing the Cheat Sheet's qualify-threshold field writes `0` instantly;
Contacts' date-range filter compares a local calendar date against a UTC
`lastSeenAt` so evening uploads fall outside their own day; and
`createCustomDisposition` doesn't guard the two retired built-in slugs, so a
second "Other" chip can be added. Also flagged: ~11 exported functions and
fields nothing reads, and `Sequences.tsx`'s enroll picker renders every
contact unpaginated (the same pattern already measured and fixed in
Contacts/Companies).

**Confirmed clean.** No rules-of-hooks violations anywhere, checked by
script across every component then by hand on each one that early-returns.
Every rapid-fire state mutator in `App.tsx` correctly reads `prev` from
inside its own functional updater. All list keys are stable.
`lib/detection.ts`, `lib/csv.ts`, `lib/timezones.ts` and `lib/tasks.ts` had
no defects found; `tasks.ts` was singled out as the one file that gets
local-vs-UTC day handling right throughout and should be the reference.

## Interface remodel — design tokens, dark theme, and a new shell (app/ only)

Per Jack: "the track 3 interface remodel of the build plan is to be
executed now." Apollo's information architecture wearing HubSpot's
restraint, in Wired CIO's teal. Steps 1 through 3 of the build plan
(tokens, primitives, shell). **No component's behaviour, props or state
changed** — the full platform audit (53/53), the disposition suite (12/12)
and the audit-fix suite (8/8) all still pass against the remodelled build.

**The token layer, and why the old names survive.** `styles.css` now opens
with the full canonical set: brand/ground/ink/line/semantic/elevation/
radius/space/layout/type. Crucially the ELEVEN legacy names (`--ink`,
`--muted`, `--bg`, `--surface`, `--border`, `--accent` …) are kept as
aliases onto the new values. That is deliberate: ~970 inline styles across
the components still reference them, so aliasing restyles the entire
product in one move instead of requiring every file to change at once.
New code uses the canonical names; the inline styles get converted screen
by screen from here.

**The green rule, now enforced by the tokens themselves.** Wired CIO is
teal AND green, and green is also the universal success signal — if both
are interactive, a green badge stops meaning anything. So `--accent` (the
alias every existing component uses for its interactive colour) now
resolves to **teal** `#0E7A72`, and green survives only as `--success` and
as `--brand-accent` for non-interactive marks. Nothing green is clickable.
Every ratio in the set was verified by computation, not assumed: 13 of 13
claimed values check out exactly.

**Dark theme, both states.** Tokens are redefined under
`@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) }`
AND `:root[data-theme="dark"]`, so the unstamped system default and the
explicit toggle both work in both directions. No component rule lives
inside a theme block, so it is impossible to render one theme's text on
the other theme's ground. A new toggle in the top bar cycles it,
persisted in `localStorage` as a display preference (never data).

**The shell.** A 56px top bar (brand mark, product name, theme toggle,
Lock) plus a **dark teal sidebar** (`--bg-sidebar` `#12312F`), flat and
grouped, replacing the old light sidebar with its collapsible Engage
group:
- **(ungrouped)** Home
- **Pipeline** — Scanner, Lead library, Lists, History
- **Work** — Tasks, Calls
- **Outreach** — Sequences, Emails
- **Records** — Contacts, Companies

Every Engage sub-tab is now its own top-level destination, one click
instead of nav-then-dropdown. This is navigation PRESENTATION only: those
entries still set `view="engage"` plus an `engageEntry.tab` and render the
exact same `<Engage>` they always did, and Engage's own in-page dropdown
is untouched. The **Pipeline group is the addition to the reference
design**, which has six destinations where this product has eleven —
Scanner, Lead library, Lists and History had nowhere to live in it.
Sidebar items carry live counts (library files, history entries, lists,
open tasks, open calls) in mono.

**The active-rail colour is deliberately NOT `--brand`.** Brand teal on
the dark sidebar measures 2.07:1 where a control needs 3:1 — it fails the
spec's own acceptance checklist, and it is the primary wayfinding signal
in the whole shell. `--sidebar-rail` `#4CBFB3` clears 4.83:1 against the
hover fill and 6.25:1 against the ground, and reads as the same family.
Verified live: the computed active border is `rgb(76, 191, 179)`.

**Bug found and fixed while building it.** Two stale `.side-nav-btn.active`
rules from earlier visual passes were still setting a pale
`--accent-soft` background with dark ink, which on the new dark sidebar
rendered the active item nearly unreadable. Caught by screenshotting
rather than by trusting the CSS, and removed.

**Fonts** moved to IBM Plex Sans + IBM Plex Mono (from Inter), per the
build prompt.

**Deliberately NOT done in this pass**, so it is not mistaken for
finished: the reference design's page-header pattern (title + single
primary CTA + control strip) is not applied per screen yet, so
Backup/Restore still floats at the top of `main`; there is no filter
rail, no saved views, no skeletons, no right-hand drawers; the ~970
inline styles are still inline; and the contact record is still a modal
rather than a three-column page. Those are step 4 onward, screen by
screen, starting with Tasks.

**Test-harness note.** `scratchpad/audit.js`'s navigation helpers were
updated for the flat nav (an Engage tab is now one sidebar click, and
"Lead Library" is now sentence-case "Lead library"). That is a legitimate
harness update, not a masked failure — every assertion in all three
suites is unchanged and still passes.

## Audit findings fixed (app/ only)

The remaining items flagged but not changed in the previous audit pass,
now fixed:
- **Weekly Goals dropped every Sunday call.** `computeAutoActual` parsed
  its week end from a bare `YYYY-MM-DD`, which JS reads as UTC midnight;
  adding six days with local getters landed on Saturday for anyone west
  of UTC. Now parsed at local noon, the same convention `lib/history.ts`
  and `lib/tasks.ts` already use.
- **Contacts' date-range filter excluded evening uploads.** It compared a
  local calendar date against the UTC `lastSeenAt` stamp, so a contact
  merged at 8pm Central on the 8th read as the 9th and fell outside a
  "to the 8th" filter. Both ends now go through `localDayKeyFromIso`.
- **Clearing the qualify-threshold field wrote `0` instantly.** `Number("")`
  is 0, and 0 was accepted, which silently disqualifies every licensing
  hit with any stated count and kills the sub-threshold Bad Lead route
  with nothing on screen saying the rule changed. Empty and sub-1 values
  are now ignored as mid-edit states.
- **Deleting a sequence-generated task stranded its enrollment
  permanently.** Nothing cleared `currentTaskId`, so the enrollment could
  never advance (no task left to complete) and `resumeEnrollments`
  explicitly skips anything that still has one — reactivating the
  sequence would not regenerate it either. `deleteTask` now clears the
  back-pointer first.
- **A second disposition literally named "Other" could be added.**
  `createCustomDisposition` built its collision list from
  `DISPOSITION_ORDER`, which deliberately omits the two RETIRED built-ins.
  Now checked against every key in `DISPOSITION_META`.
- **The Lead Library was the only place in the app deleting persisted data
  with no confirmation** — four controls, including one that removes an
  entire filed file from a button sitting beside Download. Deleting a
  file, a folder, and an individual filed lead now each confirm, naming
  what is being destroyed and how many leads it holds. (Folder deletion
  still only ungroups its files, and the prompt says so.)

## Cleanup pass: Home, filters behind a dropdown, condensed Scanner (app/ only)

Per Jack: "clean up the home landing page and be more like hubspot less ai
and bs cluttered together," "cleaner and more friendly less confusing," and
— the most concrete of the three — filters "should be pretty clear and easy
to navigate with filtered options but hidden under drop downs and not
displayed just across the screen."

**Reusable page furniture, defined once.** `styles.css` gained
`.page-head` (title + subtitle left, at most one primary action right),
`.metric-row`/`.metric` (tiles inside ONE bordered container separated by
hairlines, not floating pills), `.control-strip`, `.filter-btn`/
`.filter-pop` (the filters dropdown with a count badge), and `.chip-row`/
`.chip` (active filters as removable chips). Every module can now use the
same furniture instead of inventing its own layout.

**Home.** The banner used to cram a date, a greeting, a marketing
paragraph, the "Viewing as" control and four stat pills into one box. It
is now a plain page header (greeting + today's date) with the Viewing-as
control on the right, followed by a single hairline-separated metric row.
**The product-thesis paragraph was deleted outright** — that is the "ai
and bs" Jack meant; it belongs in these docs, not on the screen he opens
every morning. Today, Weekly Goals and Notifications are unchanged below
it.

**Contacts: every filter moved behind one dropdown.** Search and sort stay
in the open; tier, disposition (both buckets) and the last-seen date range
now live in a single **Filters** popover carrying a count badge, with
per-option counts. Whatever is active renders as removable chips above the
table with a "Clear all". This removes the wall of ~13 disposition
checkboxes plus a tier row plus a date row that used to span the whole
screen. The popover is right-anchored — left-anchored ran off the viewport,
caught by screenshotting rather than assumed.

**Backup/Restore moved into the Lead Library.** It used to sit above the
page title on EVERY view, which is the first thing you saw on Home. It
briefly moved to the sidebar, then to the Lead Library per Jack ("backup
and restore can be in the library") — which is the better home anyway,
since the Library is where the filed data it protects actually lives. It
renders in the Lead Library's page header, passed down from `App.tsx` as
a `backup` node so the component keeps owning its own state and the
Library doesn't need to know what a backup is. The Lead Library also
gained a real `.page-head` title while it was being touched.

**Scanner: the two accounting lines were saying the same thing twice.**
Per Jack, pasting both back. There was a transient dedupe banner AND the
persistent accounting line, and the banner's content was already the
second clause of the line. The banner and its `dedupeNotice` state are
gone, and the line is condensed from a paragraph to
`13 read · 10 processed · 1 no signal · 2 duplicates merged (one ×3)`,
with the long explanations moved to hover titles. The arithmetic identity
is unchanged and still holds: read = processed + no signal + duplicates.

**Scanner: Final downloads condensed.** It was a full panel with a
full-width editable filename input per product line. It is now one strip
of compact download buttons carrying their counts, with the filename
editor behind a small ✎ toggle — still editable, just not occupying a
third of the panel until wanted.

**Verification.** Platform audit 53/53, disposition suite 12/12,
audit-fix suite 8/8, zero console errors. Several harness locators were
updated for the new markup (an Engage tab is one sidebar click, tier and
disposition now live inside the Filters popover, and the accounting line's
wording changed) — legitimate harness updates, since every assertion is
unchanged and still passes.

**Known leftover, flagged not fixed:** Engage's own in-page dropdown is
now redundant with the flat sidebar and still renders above the page
title. Removing it deletes a working control, so it needs Jack's call
rather than a unilateral change.

## Competitor Auto-DQ, bulk enrichment, Companies filters (app/ only)

Per Jack, in one thread: "if the company is an msp, it partner, microsoft
partner, computer software or network and security for cloud or tech its
going to be a bad signal going forward automatically when uploaded and
enriched"; "raise the amount i can enrich at once from 25 for company
data"; "there will be a filter for company size and industry also to
filter also filter out and delete"; "check for cache errors."

**Competitor / IT-services Auto-DQ.** Wired CIO IS an MSP and a Microsoft
partner, so another MSP, IT services firm, Microsoft partner or security/
cloud vendor is a peer, not a prospect. `COMPETITOR_DQ_LABEL`
("Competitor / IT services company") is cross-cutting like every other
Auto-DQ: it overrides whatever category/tier the row would otherwise get,
and the lead stays visible and reversible, just out of the three CSV
downloads. **Two independent signals, deliberately kept apart because they
are not equally trustworthy:**
- **Industry, from an enriched company profile** — the reliable one.
  Apollo's industry values are a fixed vocabulary, so `COMPETITOR_INDUSTRIES`
  matches them WHOLE rather than by substring. Applied by
  `applyCompetitorDQ` (`lib/companyProfiles.ts`), which runs as a separate
  pass right after `scanParsedFiles`, in the same shape and position as
  `applyStickyState`, because detection never sees company profiles and a
  profile may only arrive later via enrichment.
- **Company name, at scan time** — can only ever be a heuristic, so
  `COMPETITOR_NAME_RE` is deliberately NARROW: whole phrases that
  essentially only appear in the name of an IT services business
  ("managed services", "IT solutions", "cyber security", "Microsoft
  partner"), never single broad words like "technologies", "systems",
  "digital" or "solutions", which sit in the names of plenty of
  manufacturers, clinics and logistics firms.

Wired into all four scan sites (Scanner's upload and Library picker,
App's "Load into Scanner", and Library's upload-into-folder) and re-run
over the rows already on screen after an enrichment run — per Jack, a
competitor is a bad signal "when uploaded AND enriched", so a newly
learned industry disqualifies immediately rather than at the next scan.
Verified with 36 assertions including adversarial names: "Acme
Technologies", "Vertex Health Systems", "Quill Digital", "Baker
Solutions" and "IT'S A GRIND COFFEE" all correctly do NOT fire.

**Enrichment cap raised from 25 to 100.** The old ceiling guarded a
one-Apollo-call-per-domain loop. `enrichCompaniesViaApollo` now prefers
Apollo's BULK organization endpoint (10 domains per call, chunked) and
falls back to the single-domain one when the bulk tool isn't exposed, so
the same work costs a tenth of the round trips. Bulk results are read
**by index**, parallel to the input array — re-matching by name would
silently attach one company's data to another. Credit cost is identical
either way (1 per match, 0 per miss), and Apollo's mandatory
confirmation is unchanged: the panel states the exact count and cost, and
nothing runs without the explicit click.

**Companies: filters behind one dropdown, plus filter-out-and-delete.**
Company size (five employee buckets), industry (only values actually
present, with counts) and a competitor filter (show all / hide / only)
all live in the same `.filter-pop` dropdown pattern Contacts uses, with
active filters as removable chips. A company with no employee count on
file never matches a size bucket rather than being guessed into the
smallest one. **"Remove N filtered"** deletes every contact behind the
currently-filtered companies, and is offered ONLY while a filter is
active, so it can never wipe the whole directory in one click; it
confirms with both counts. This needed a real delete path —
`deleteContactsFromDB` — because until now nothing in the app could
remove a contact, the directory only ever grew. Filed Lead Library rows,
History entries and list snapshots are separate copies and are
deliberately untouched, which the confirmation says.

**Cache errors, both real, both found by the audit.**
- `lib/db.ts` had **no `onblocked` handler**. If another tab held an older
  `DB_VERSION` open, neither `onsuccess` nor `onerror` ever fired and the
  app hung on its loading state with no message — the one storage failure
  that looks like a frozen page rather than an error. Now rejects with an
  actionable message, and a `versionchange` handler closes this
  connection so another tab can upgrade instead of being blocked forever.
- `lib/library.ts` carried a **per-entry category-count cache nothing ever
  read**, kept warm by four `invalidateCategoryCount` calls on every
  write. Removed with its four call sites. A dead cache is worse than no
  cache: it reads as a live invariant someone has to maintain.

**Bug found by live-testing the new filters: the Filters popover covered
its own trigger.** `.filter-pop-backdrop` is a SIBLING of the button
inside `.filter-wrap`, so its `z-index: 39` painted over the button —
clicking Filters again to close the panel silently did nothing (clicking
anywhere else still worked, which is why it was easy to miss). Raising
`.filter-wrap` did not help, because a parent's z-index does not reorder
its own children; the fix is `position: relative; z-index: 41` on
`.filter-btn` itself, in the same stacking context as the backdrop.
Affects Contacts as well as Companies, since both use the shared pattern.

**Verification.** Platform audit 53/53, disposition suite 12/12,
audit-fix suite 8/8, 36/36 on the competitor rule, plus a 16-check live
pass over the whole Companies flow: a competitor name lands in Bad Leads
with the right reason, an Apollo import populates the industry list,
"Competitors only" and the employee-size buckets each narrow correctly,
active filters render as chips, and "Remove N filtered" actually deletes
those companies' contacts.

**Not built yet, from the same thread:** Jack also said "the goal should
be to pull data from their website, linkedin, company linkedin and
apollos enriched data which is the best." Apollo and the website are
covered (live enrichment, and the export/research/import loop for sites).
LinkedIn is still not scrapeable and has no API here — see "Contacts:
Profile Agent" above for why that stays a manual field plus an Apollo-
supplied URL.

## Home rebuilt as a three-tier dashboard + Weekly Goals with pace (app/ only)

Per Jack: "i want to make a fully built out home page and make the weekly
goals much more defined and not ai crap use hubspot for this ui swap,"
against a redesign brief whose own diagnosis was right — the page was a
flat grid of equal-weight metric cards, so nothing read first and the rep
had to scan and decide rather than look and act.

**Cross-checked the brief against real data before building.** Roughly
half of what it specified has no data behind it, and building those
blocks with placeholder numbers would have made the page look finished
while lying every morning. What was dropped, and why:
- **Connects** (calls that reached someone) — the brief is right that
  calls without connects is vanity, but `connected` is a flag on a
  DISPOSITION, and a disposition lives on the Contact as one latest
  value, not on a call. Three voicemails to one person leave one value.
  Needs the per-call record (see the disposition section above); it is
  the next brick and the dialer makes it necessary anyway.
- **Reply classification** ("willing to meet", "question", "referral") —
  does not exist anywhere. `Task.repliedAt` is a manual "Mark replied"
  toggle with no reply body, sender or real timestamp. The page shows
  what was flagged, and calls it "flagged" rather than implying a real
  inbox.
- **Bounce rate and auto-paused sequences** — no delivery data at all
  until SendGrid. The page shows sequences PAUSED BY HAND and says so,
  rather than implying the system decided.
- **Reply rate** — same reason; a ratio of completed email tasks to
  manual flags is not a reply rate and would read as one.
- **"Start call session"** — there is no dialer; zero occurrences in the
  codebase. The button is honest: "Start calling", landing on Calls.

**What was built, in the brief's four tiers:**
1. **Greeting + one line of state.** Time-aware greeting, date and
   viewing-as on the right. The state line drops zero clauses entirely,
   so a clean day reads clean rather than printing "0 overdue".
2. **The action band** — the page's focal point and its ONLY primary
   button, with a 3px brand left border. States the queue size, overdue
   count and which product lines it covers, read off each task's
   contact. Empty state swaps to a SECONDARY "Go to sequences" rather
   than showing a dead primary button.
3. **Today's numbers** in one hairline-separated container: Calls,
   Emails, Meetings booked, Follow-ups due. Deltas compare against
   **your own average for this weekday** (`sameWeekdayAverage`,
   `lib/weeklyGoals.ts`) rather than yesterday, since Monday against
   Friday is noise. Needs no backend — every task already carries
   `completedAt`. The delta is omitted entirely below two prior
   same-weekday samples rather than printing a meaningless one.
4. **Two columns.** Left "Needs you now" is an action list, not a metric
   list: overdue tasks, today's follow-ups, flagged replies, paused
   sequences — each block hidden entirely when empty, and the whole
   column collapsing to a designed "You're clear" state when nothing
   needs attention. Right is week counters plus Weekly Goals.

**Weekly Goals rebuilt around pace, which is the actual point.** The old
version was three rows of bare number inputs and a thin bar: it told you
how full a bar was, never whether you were on track. Each metric now
shows where you are, a marker for where you SHOULD be given how far
through the week it is (`weekProgressFraction`), and a state — Goal hit /
On pace / N behind pace — with "on pace" as a 5% band rather than a knife
edge, so being half a call short of a 50 target isn't coloured as a
failure. Editing moved behind an Edit toggle so the display state is
clean, and **defaults to open when no metric has a target yet**, so a
fresh week can't read "No target set" three times with the only fix
hidden behind a button.

**Deliberately not done**, per the brief's own instruction: no chart. Six
data points of history is decoration, not a trend.

**Verification.** Platform audit 54/54 (one new check: never more than
one primary button on Home), disposition suite 12/12, audit-fix suite
8/8, Companies 16/16, plus a live pass over both the empty and populated
Home states.

## Apollo's Dynamics Sequence, reproduced natively (app/ only)

Per Jack: "pull in the dynamics sequence made by jack snellgrove in apollo
to here and see if we can re create it," then "the prompts in the
sequences now are great to use so copy and pull them over // both user and
system prompt for the automated email."

**Pulled live, not from memory.** `apollo_emailer_campaigns_show` on
emailer_campaign `6a0b653aba6c9100208889c0` ("Dynamics Sequence") returned
the real step order, wait times, email subject, LinkedIn note and both AI
prompts. Sequence reads cost 0 Apollo credits. Its live shape:

| # | Type | Wait | Content |
|---|---|---|---|
| 1 | Call | 0 (on enroll) | — |
| 2 | Auto email | 0h | Subject "Microsoft Solutions"; body AI-generated from the prompts |
| 3 | Call | 2 days | — |
| 4 | Call | 2 days | — |
| 5 | LinkedIn connect | 1h | Fixed note with `{{contact.first_name}}` |

Live performance at time of pull, worth keeping since it argues for the
dialer: **427 overdue manual tasks**, Apollo flags it
`is_performing_poorly`. Step 1 call 772 completed / 90.2% no answer / 19
meetings booked; step 3 571 / 91.4% / 6; step 4 496 / **94.0%** / 3. Email
638 delivered, 12.7% open (tracked), 4.2% reply, 3.4% demo, 1.25% opt-out.
The call steps carry this sequence; the third dial is near-exhausted.

**How it lands here — a code-level template, not a live import.** This
app's data lives in the viewer's own IndexedDB, so nothing outside the
browser can write a sequence into it. `lib/sequenceTemplates.ts` carries
the sequence as a `SequenceTemplate`, and `sequenceFromTemplate()` builds
a real, ordinary `Sequence` from it via the same `addStep`/`updateStep`
path the editor uses — so a template can never produce a step shape the
normal editor can't handle. Instantiating is a **create, not a link**:
editing the result changes only Jack's copy. Surfaced as a "📋 Templates"
button beside "+ New sequence" in `Sequences.tsx`.

**Both prompts are copied verbatim**, including Apollo's own two
banned-word lists, the 14 numbered writing rules, and its merge fields.
They live in the `systemPrompt`/`userPrompt` fields `SequenceStep` already
had — those were added speculatively an earlier session and turn out to map
exactly onto Apollo's `prompt_template.system_instructions` /
`instructions`. Two artifacts were left as-is rather than silently
corrected, since this is a copy of what is running: the LinkedIn note is
missing a space after `{{contact.first_name}}` (renders "Hey
Danareaching out here"), and the user prompt says "peaked their interest"
where it means "piqued." Both are flagged for Jack to fix in Apollo and
here together.

**Three supporting changes:**
- **`SequenceStep` gained `subject?` and `body?`** — what a step actually
  says, as opposed to `note` (a reminder to the rep working the task).
  Optional, so every step saved before this loads unchanged. Editable via
  a new "✉️ Content" toggle rendered only on non-call steps (a call has no
  message to write). **Filling these in still sends nothing** — same
  honesty line as everything else here; an email step still generates a
  manual task. `taskTextFor` now prefers a rendered subject over the note
  for the generated task's text.
- **`lib/mergeFields.ts`** — resolves `{{contact.first_name}}`,
  `{{contact.title}}`, `{{account.name}}` etc. against a real Contact,
  plus Apollo's own `{{#if token}}…{{#endif}}` conditional syntax (used in
  the Dynamics user prompt around `{{contact.title}}`). Deliberately not a
  general template engine — it handles exactly what Apollo's templates use.
  An **unknown** token stays visible as `{{token}}` rather than being
  blanked, because a template quietly missing a field reads as finished
  when it isn't; a **known** token with no value on that contact blanks,
  and the stranded punctuation/double spaces are collapsed so "Hey ,
  quick question" can't ship. The content editor previews against a real
  contact from the directory and names which one.
- **`MIN_WAIT_HOURS` 1 → 0.** Apollo's real sequence opens with a call at
  wait 0 and an email at wait 0; a 1-hour floor made that shape
  unrepresentable. `Task.date` is still calendar-day-only, so wait 0 means
  "due today."

**Deliberately not built:** no live "import from Apollo" button (would
need the connector inside the published page — a separate grant), no AI
generation of the email body (this app still has no LLM wired in; the step
says so in plain text), and Apollo's `Connected - Positive` /
`Connected - Neutral` outcomes were NOT added to the nine dispositions —
flagged for Jack, since collapsing them into Info requested / Call back
scheduled versus adding two more is his call.

Verified live, 22/22: template panel lists the sequence with its step
chips and "immediately" wait; using it creates and opens a 5-step
sequence; Content buttons appear on exactly the 2 non-call steps and both
show filled; the email step's system and user prompts read back Apollo's
verbatim text including the banned-word list and merge fields; the
LinkedIn body copies verbatim and its preview resolves against a real
contact; the subject reads "Microsoft Solutions"; enrolling generates the
step-1 call task on the Calls tab; everything survives a reload. Regression
suites after: platform audit 54/54, dispositions 12/12, audit-fix 8/8,
Companies 16/16. Two disposition-suite locators were updated for the flat
sidebar and the Filters popover (both documented app changes from earlier
passes) — every assertion is unchanged and still passes.

## Home: day/week task scope, call backs, hot leads (app/ only)

Per Jack: "the home page should have tasks for that day or week also and
people to call back follow ups or hot leads." Additive to the existing
Home — no panel was removed, no new IndexedDB store, no new field on any
record. Everything below is computed from `tasks` and `contacts` that
`App.tsx` already holds.

- **Day / Week toggle** on the "Needs you now" column header. The due-task
  block rescopes between today and Monday–Sunday of the current week, and
  relabels ("N due today" / "N due this week"); a week row also shows
  which day it lands on ("in 3d"). **Overdue is deliberately NOT
  rescoped** — past due is past due regardless of the window you're
  looking at, so that block always shows in full and a task can never
  appear in both.
- **Call backs** — everyone whose `disposition` is `call-back-scheduled`,
  one of the nine real call outcomes, so this is not a heuristic: it's
  simply who is sitting on that outcome, most recently seen first, each
  with a button through to Engage → Calls.
- **Hot leads** — this one needed a definition, and it is built only from
  fields that already exist. A hot lead is a contact the detection engine
  already put at Strong Signal (`tier === "signal"`), not crossed out, not
  Not interested and not Do not contact, not already in the Call backs
  block above, and either sitting on **Info requested** or with **zero
  calls and zero emails logged** (qualified but never worked).
  Info-requested rank first — they asked — then untouched, most recently
  seen first. **The definition is printed under the block** so the number
  is never a mystery, and it is a product decision Jack can change.
- `.status-pill.success` was a missing variant in `styles.css` (the tokens
  existed, the rule didn't) — added for the Hot pill. Non-interactive
  marker only; the green rule still holds, nothing green is clickable.
- Home's `onNavigate` widened from `"calls" | "sequences"` to include
  `"contacts"`.

Verified live, 16/16: two Strong Signal leads from a real CSV upload show
as hot with their product line and "Not worked yet" while a no-signal row
correctly does not; a call task dated three days out is hidden under Day
and appears under Week with its relative day; setting a lead to Call back
scheduled moves them out of the hot list and into a Call backs block; all
of it survives a reload. Suites after: audit 54/54, dispositions 12/12,
audit-fix 8/8, Companies 16/16, sequence template 22/22.

## Merge fields: {{#else}} and sender tokens (app/ only)

Found while pulling Apollo's full sequence design for the Sequence Engine
spec — reading every step type across all 20 live sequences surfaced a
defect in the renderer shipped a session earlier.

**Apollo's real templates use an else branch**, e.g.
`{{#if first_name}}{{first_name}}{{#else}}there{{#endif}}`, in both the
Commercial Real Estate call script and its LinkedIn note.
`renderMerge` (`lib/mergeFields.ts`) handled `{{#if}}…{{#endif}}` only, and
**both** branches were wrong:

| Case | Was | Now |
|---|---|---|
| Contact has a first name | `Hi Dana{{#else}}there, quick one…` | `Hi Dana, quick one…` |
| Contact has none | `Hi, quick one…` | `Hi there, quick one…` |

The first row is the dangerous one — control syntax leaking into copy a rep
pastes into a real email. The lazy inner capture swallowed the else marker
and its fallback text, then the substitution pass left `{{#else}}` visible
as an unresolved token.

Fixed by splitting the captured inner block on `{{#else}}` and picking the
branch. **Deliberately non-nesting**: the inner capture is lazy, so a
nested `{{#if}}` would bind to the first `{{#endif}}`. None of Apollo's
templates nest, and a real parser is a lot of machinery for a case that
doesn't occur — flagged in the code rather than silently assumed away.

**Sender tokens added**: `{{sender_first_name}}` (Apollo greets with the
first name, so it needs its own token rather than making callers split a
full name), `{{sender_name}}`, `{{sender_company}}`.

**`{{sender_meeting_alias}}` is deliberately NOT resolved.** It builds a
link to an Apollo booking page; this platform has no scheduling link, so
resolving it to a blank would silently produce "grab time
<a href="">here</a>" pointing nowhere. It stays a visible `{{token}}` the
writer has to deal with — exported as `KNOWN_UNSUPPORTED_TOKENS` so the
choice is documented in code, not just here.

Verified 12/12 against Apollo's real template text (both conditional
branches, no-else templates unchanged, the Dynamics LinkedIn note, the CRE
call script, and `tokensIn` correctly skipping the control words). Suites
after: sequence template 22/22, platform audit 54/54.

**Trailing-whitespace note**: a template ending in a blanked conditional
renders with a trailing space ("Title: "). Pre-existing, harmless, and the
collapse rules that handle double spaces and space-before-punctuation were
deliberate — left alone rather than widened.

## Lead Library: month folders start at May 2026 (app/ only)

Per Jack: "remove april 2026 back to october of 2025 and just continue it
going forward," refined to "may 2026 should be the oldest date for now."

**It was one constant.** `EARLIEST_MONTH_FOLDER` (`lib/library.ts`) was
October 2025, and `ensureMonthFoldersExist` auto-creates every month from
it through the current month on load — 12 folders, most of them empty.
Moved to May 2026, which stops the older ones being re-created.

**Clearing the ones already in the browser needed a second piece**, since
the data lives in the viewer's own IndexedDB and nothing outside the
browser can reach it. `pruneEmptyMonthFoldersBefore(groups, entries)` runs
on load, immediately BEFORE the seeding pass so a pruned folder can't come
straight back, and is deliberately **safe by construction**:
- Only **empty** month folders older than the cutoff are removed.
- A folder that still holds filed leads is **never touched** — it is
  reported back and surfaced in the Library's error line naming the folder
  and its file count, so a kept folder never looks like a failed prune.
  This is stricter than the app's own `deleteGroup`, which ungroups a
  folder's files: here the goal is a clean list, and dumping seven months
  of leads into "Ungrouped files" would be a different mess, not a cleanup.
- A **custom** folder is never considered, even one named like an old month
  (`isAutoMonthFolder === false` is checked first). A folder saved before
  that flag existed reads as auto, matching the rest of the app.
- Idempotent: running it again removes nothing.

**Two real defects found while verifying, both fixed:**
- **The subtitle still said "October 2025."** Prose that restates a
  constant drifts the moment the constant moves. Now derived —
  `earliestMonthFolderLabel()` — and the four-line paragraph explaining the
  3-files-per-month rule was cut to one line.
- **The Scanner's filing month picker was a SEPARATE list** — an
  independent rolling 36-month window offering back to **October 2023**.
  Filing into one of those created a folder older than the cutoff, which
  the next load's prune would then delete again if empty: two lists
  disagreeing about the same question. `getMonthOptionsForFiling` now
  returns exactly `getRequiredMonthKeys()`, so the months you can file into
  are always the months folders exist for. Caught by a live check, not by
  reading the code.

Verified 18/18 as a unit (removes exactly the 7 pre-May folders, keeps a
non-empty one and reports it with its real file count, spares a custom
folder named like an old month, treats a flag-less legacy folder as auto,
re-seeding does not resurrect anything, idempotent) plus 13/13 live (folder
list, derived subtitle, the picker offering no pre-May month, filing still
succeeding end to end, and everything surviving a reload). Suites after:
platform audit 54/54, dispositions 12/12, audit-fix 8/8, Companies 16/16,
sequence template 22/22, Home 16/16.

## Reached status — per-attempt outreach history (app/ only)

Per Jack: "add a section column for reached status for the leads so it
shows how many times weve called them or tried reaching them and the
result each time in a mini board also." This is the per-call record
flagged as "the next brick" three times across earlier sessions — the
thing the dialer, Home's connects, and the sequence spec's Phase 3
same-company reply delay were all waiting on.

**The problem it solves.** `Contact.disposition` is ONE latest value:
three voicemails to the same person leave one value, not three.
`Contact.callCount` is a bare counter with no date and no outcome. Neither
can answer "the result each time."

**`lib/outreachAttempts.ts`** (new, `STORE_OUTREACH_ATTEMPTS`,
`DB_VERSION` 14→15) — `OutreachAttempt {id, contactId, channel, outcome,
note?, at, taskId?, userId?}`. `outcome` uses the SAME disposition
vocabulary as everything else (built-in or custom), so the two can never
drift into parallel taxonomies. `at` is a full ISO moment, not a calendar
day like `Task.date` — an attempt happens at a time.

**It is additive, not a replacement source of truth.** `Contact.disposition`
stays exactly what it has always been and is still what every existing
consumer reads — sticky state across uploads, sequence advancement via
`isConnectedDisposition`, Home's hot leads and call backs, every filter.
Logging an attempt WRITES that field (`contactPatchForAttempt`) as a side
effect, so nothing downstream changes behaviour. `App.logAttempt` also
stamps/clears `meetingBookedAt` on the same transition rule
`updateContact` follows, and finishes active enrollments on a connected
outcome — handed a contact carrying the NEW outcome, since
`finishTerminalEnrollments` re-checks the disposition itself and the
captured `contacts` array still holds the stale one.

**Counters are incremented, never recomputed** from the attempt list. A
contact can carry counts from before this store existed; recomputing would
silently erase them. `untrackedCount()` reports that difference and the
mini board states it in plain text — those older counts have no date or
outcome recorded and **cannot** be back-filled. Inventing rows for them
would be fabricating data.

**Two surfaces:**
- **Contacts gained a "Reached" column** next to Outreach — attempt count,
  the last channel's icon, and the last outcome as a chip. Built off one
  `groupAttemptsByContact` index pass rather than a filter per rendered
  row, since the cell renders for every visible contact.
- **`components/ReachedBoard.tsx`** — the mini board, in the contact
  record above Record details (what you want first when opening a lead you
  are about to work). Four metrics (attempts / reached them / calls / days
  since last, with `null` days shown as "—" rather than 0, which would
  read as "tried today"), a "+ Log attempt" form, and the history newest
  first with a dot marking whether each attempt reached the person.

**The gap that made it real: logging from the Calls tab.** A board only
reachable through a modal would not get used — Jack works from Engage →
Calls. Each call/email task row gained a **"Log outcome"** control that
records the attempt against that contact, stamps it with the `taskId`, and
completes the task in the same action (guarded with `if (!t.done)` so
re-logging an already-done task cannot toggle it back OPEN).

**Also fixed here**: `lib/db.ts` reported a `VersionError` — a stale
cached tab running an older build than the database — through the generic
"Could not open local file storage," which reads like data loss when it is
only a reload. Now its own message. This was flagged in the Sequence
Engine spec as the failure mode to fix *before* the next store addition;
this is that store addition.

**Known gap, NOT fixed here:** "Backup everything" covers 3 of **18**
stores (Library entries, groups, History) — attempts are not in it, and
neither are Contacts, Tasks, Sequences, Lists or Dispositions. That has
been flagged since the audit pass and is a real restore-time data-loss
risk, but widening it is its own change.

Verified 15/15 live on the board (empty state, logging a not-reached
outcome then a connected one, counts moving correctly, both outcomes in
the history, the column, the disposition writing through, Home counting
the booking — proving `meetingBookedAt` was stamped — and everything
surviving a reload) plus 8/8 on the Calls-tab path. Suites after: platform
audit 54/54, dispositions 12/12, audit-fix 8/8, Companies 16/16, sequence
template 22/22, Home 16/16, Lead Library 13/13.

## The three-scanner platform — a SEPARATE LINEAGE from `app/` (read this first)

**`app/` on `claude/kind-franklin-ub3nhh` and the deployed Artifact are two
different products.** This is the single most important fact about the repo
right now, and it is not a merge conflict — it is two lineages:

| | `app/` here (= `checkpoint-3`) | branch `scanner-platform-v29` (= deployed V30) |
|---|---|---|
| `src/` files | 60 | 39 |
| Nav | Home, Engage, Contacts, Companies, Sequences, Scanner | Main Scanner, Custom Scanner September, CSP Scanner, Lead library, Lists, History, Documentation |
| Only here | the whole CRM half (`Home.tsx`, `Engage.tsx`, `Contacts.tsx`, `Companies.tsx`, `Sequences.tsx`, `LocalTime.tsx`, …) | `Scanner2.tsx`, `Documentation.tsx`, `lib/scanner2.ts`, `lib/smcLead.ts`, `lib/cspRenewal.ts` |

Neither contains the other. The scanner work was done in a scratchpad copy
extracted from a ZIP Jack uploaded, never from this repo, so it has no shared
git history with `app/`. **Do not "sync" one onto the other** — overwriting
`app/` with the zip deletes the CRM half, and the reverse deletes the
scanners. Diff them with:

```
git diff claude/kind-franklin-ub3nhh scanner-platform-v29 -- app/
```

Reconciling them is a porting project and a real product decision (do the
scanners move into the CRM app, does the CRM move into the scanner app, or
do they stay two tools?) — Jack's call, not a unilateral one.

### Why there are three scanners at all

Per Jack, verbatim: *"everytime i recieve data in a new way i am going to
have to build a scanner to properly get that data to then action it off"*,
and *"we need to make sure each of the three scanners remain purley
different and nothing breaks and their rules remain theirs and how they
scan and process."* That is enforced structurally, not by convention:
`lib/detection.ts` (Main), `lib/smcLead.ts` (SMC/Cloud Ascent) and
`lib/cspRenewal.ts` (CSP) **never import each other**, `lib/scanner2.ts` is
the only composer, and the `isolation` suite (23 checks) asserts it. A rule
change in one engine cannot leak into another.

### CSP Scanner — `lib/cspRenewal.ts`

For Microsoft CSP licensing renewals: cold outreach into SMB to become
their partner of record / CSP. Deliberately **not** about Dynamics or M365,
and it has **no product line** — Jack: *"change product line these are all
for licensing renewals."*

**A 0–100 weighted score, six factors** (`DEFAULT_CSP_WEIGHTS`), because
Jack asked for scoring over rules: *"we can do a scoring setting if that
works better since theres multiple factors to score here."*

| Factor | Weight | Source |
|---|---|---|
| Partner lane | 30 | `msp_partneraccountidname` — "No Partner Assigned is the strongest indicator" |
| Billing programme | 25 | `msp_licensingprogramname` — "annual new upfront is the best quality lead" |
| Note recency | 18 | newest dated seller entry in `msp_forecastcomments` |
| Notes strength | 15 | motion language, saturating at `NOTES_SATURATION` |
| Deal value | 12 | `estimatedvalue`, saturating at $250k |
| Contact reach | 8 | a phone or email to work |

Thresholds `DEFAULT_CSP_RULES`: **60+ High priority, 25+ Medium, below that
Low** and never in a download. Stale past 270 days costs 20; dead language
in the NEWEST entry costs 35, in an older entry only 10 (history, not a
verdict). No hard kills by default (`hardStopDead: false`) — per Jack,
*"give every lead a chance to be scored effectively"* and *"removing any
assumptions."*

**The pinned lead** (`CspLead.perfect`) is Jack's own definition of the
strongest possible lead, all three at once: notes say they want a partner,
no partner assigned, AND annual new upfront. Pinned above everything
regardless of score.

**Tier names are High / Medium / Low priority here**, not Strong Signal /
Needs Review / Bad Leads — per Jack, *"lets re do curation and product line
to be high medium low priority in that order"*, because High gets called and
Medium gets emailed. `CSP_BUCKET_META`/`CSP_CURATION_META` supply the words;
the underlying `Bucket2` values are unchanged.

**Ranking** (`compareCspLeads`): pinned → score → billing rank → notes
strength → value → recency. A missing value or date **sinks** rather than
being read as 0 — the same "a missing value doesn't become zero" rule the
Dynamics seat-count sort already follows.

**Faceted counts.** Every filter counts the rows passing every filter
EXCEPT its own (`tests` + `rowsExcept(...skip)` in `Scanner2.tsx`). Jack
caught the original: *"the page says 986 high priority shows 2166"* — the
tabs were counting the whole upload. Downloads go through `rowsExcept("bucket")`
too, so a download honours the active filters and the manual band override
(`effBucket`) but not the tab you happen to be on.

**The CSP CSV is EIGHT columns**, not the Main/Custom ten:
`A` First Name · `B` Last Name · `C` Company Name · `D` Email ·
`E` Work Direct Phone · `F` Mobile Phone · `G` Product Area · `H` Notes.
Title and Number of Employees are dropped (`CSP_EXPORT_LABELS`/
`exportLabelsFor`) because a CSP export states neither and an always-blank
column is worse than an absent one. **Product Area and Notes moved from I/J
to G/H** as a result — Jack referenced those letters explicitly, and the
`csv-gaps` probe asserts neither holds a bare number.

**Company Name is recovered through a four-step chain** in `scan2`'s CSP
branch, not left blank: `accountFallback` → any other company/customer
column → `companyFromNotes` → `companyDomainFromEmail` (free providers
skipped). 2,253/2,253 on the real file. Jack's `Scanner_Test_2.csv` read
0/44 because that subset had lost `customeridname` entirely — hence the
chain.

**Phones:** `telephone1` is the column that matters (71% filled);
`address1_telephone1` was winning on the substring pass purely by appearing
first in the file (0.8% filled), so it is now a whole-header hint and the
substring pass prefers the FULLEST matching column. Excel-mangled values
(`5.25549E+11`) are dropped, not exported, and counted on screen
(`phoneMangled`) so the fix is to re-export at source. A notes phone is
recovered only when explicitly labelled AND not inside partner context —
of 39 unlabelled candidates, 9 were the partner's own rep, so unlabelled
extraction was deliberately NOT built.

### Documentation view — `components/Documentation.tsx`

Per Jack: *"build a documentation tab bottom left very detailed of each
platform what it scans for and how."* Every number in it is imported from
the live constants (`WEIGHT_META`, `DEFAULT_CSP_RULES`, `BILLING_META`,
`POSTURE_META`, `DEAD_PATTERNS`, `MOTION_PATTERNS`, `CSP_COLUMN_HINTS`,
`EXPORT_LABELS`, `CSP_EXPORT_LABELS`, …) rather than retyped, so it cannot
drift from the engine. The `docs` suite (33 checks) reads the rendered DOM.
**A section that restates a constant in prose is a bug** — one already
happened (the Lead Library subtitle said "October 2025" after the constant
moved); derive it.

### Two measured performance bugs fixed (both `Scanner2.tsx`)

Per Jack: *"lets focus on fixing bugs or capacity issues."* Both were found
by measuring in a real browser against the real 24 MB / 9,265-row file, not
by reading code — and in both cases the app was CORRECT, just unusable.

- **Search cost ~1 second per keystroke.** `tests.search` rebuilt a
  per-row haystack from every column INSIDE the filter, and `tests` feeds
  eleven faceted counts — so one keystroke stringified the whole upload ten
  times over, allocating 30 MB and discarding it, ten times. Now the text
  is joined once per scan (`haystacks`, memoised on `result`) and the query
  resolves to a `Set` of row ids once per keystroke (`searchHits`), so all
  eleven passes are a Set lookup. **1,033 ms → 112 ms per keystroke**,
  identical matches.
- **"Start over" released no memory.** It cleared every piece of state, but
  React keeps the previous render's memoised rows on the fiber, so a scan's
  ~146 MB survived and four scan cycles reached **420 MB** with forced GC
  between each. Unmounting the component DOES free it (146 MB → 6 MB,
  measured), so Start over now calls `onStartOver` → `App.tsx` bumps
  `scanEpoch` → the `key` changes → React discards the fiber. **Flat
  146 MB ceiling, 6 MB after every Start over.** Note `noUnusedLocals`:
  the prop must be destructured or `tsc` fails the build.

**`perf-scan` suite (8 checks) guards both** — and it was proven to FAIL on
the unfixed code before being kept. Two lessons worth not relearning:
its first fixture had 430 chars of notes per row where the real file
averages 4,159, ~20x too little text to reproduce the bug, so it passed on
the bug; and the first "before" run was measuring the FIXED build, because
reverting left an unused variable, `tsc` refused, and the old `dist/`
stayed in place. **Check the build's exit code when measuring a revert.**

### Capacity, measured

Linear, no cliff — ~13 MB and ~0.22 ms of scan per row. 1 file (9,265 rows)
parse 1.0 s / scan 2.1 s / 126 MB; 3 files 2.8 s / 6.0 s / 355 MB; 6 files
5.7 s / 12.1 s / 610 MB; 12 files (111,180 rows) 11.7 s / 24.4 s / ~1.1 GB.
In the browser one real file is 2.9 s end to end. **Practical ceiling ~6
files / 55,000 rows** before a tab is carrying over a gigabyte. Storage
does NOT grow with row count: a scan writes one rule set + one run record
(counts and filenames, never rows), and curation only on a click.

### Open, flagged, NOT changed — each needs Jack's read

- **`"wants a partner"` over-fires on Microsoft's own boilerplate**
  (*"Partner: Not discovered — recommend initiating partner discovery"*):
  **881 rows fire it, 729 of them already have a named partner.** High
  priority is unaffected (a pinned lead also needs no-partner + annual
  upfront) but the notes factor is generous on partner-held rows. **A fix
  exists and is measured**: an intent-vs-boilerplate discriminator that
  reads the ±110 chars around a phrase. On "Copilot": of 4,330 mentions,
  2,153 are genuine customer intent, 1,920 bare, only 124
  boilerplate-only. Not shipped — it changes what High priority means.
- **Deal value saturates at $250k**, so a $960k held deal scores near a
  $288 open-lane one.
- **19% of High priority leads state no date**, so they score 0 on recency
  (correct) but a date filter excludes them entirely.
- **A SKU column was scoped and measured, not built.** Jack: *"add in a
  column that will map for product area and be the sku name they are
  looking for or add that in the notes if notes given which is common."*
  Findings: the export has **no product/SKU column at all** (only the
  billing programme, 5 distinct values), so it can only come from the
  notes — a labelled `Product:`/`Product Recommendation:` covers ~330 rows,
  `SKU:` 493 (but holds a Microsoft PART NUMBER like `AAS-73033`, with the
  product NAME beside it), `Solution Area:` 917, and a keyword scan reaches
  5,175 (67%). Where it lands in the CSV is Jack's call — he answered
  "Something else" to all three proposed column shapes with no detail, then
  said *"notes seem to have enoigh"*. Design ready: precedence chain
  (labelled product → solution area → keyword-with-intent → bare keyword,
  boilerplate-only dropped), SKU at the front of the Notes line.

### Correction to this file's own "Repo layout" section

`legacy/extension/`, `legacy/web/` and the `legacy/test-*.js` Playwright
suite **do not exist and never have been tracked here** (git history
confirms). So "the legacy Playwright suite is the acceptance bar" points at
files that are not there. The 20 suites / 734 checks on
`scanner-platform-v29` were written fresh; a Chrome extension build would
start from scratch. Left the layout section itself alone rather than
rewriting someone else's stated intent — but do not trust it as a file
listing.

### Main Scanner: top priority pin (Google → MS, wants a partner)

Per Jack, in two messages: *"google migrations to microsoft need to be
flagged as top priority for leads in main scanner"*, then *"anyone looking
specifically to work with a partner also to be included with that."*

**The trap, and why this is a new field rather than a one-line change.**
`isGoogleToMicrosoft` is **no longer a Google signal**. It was deliberately
widened (see "Google → Microsoft tab widened to migrations generally"
above) to cover every migration-flavored hit — generic legacy/
modernization and Azure on-prem lift-and-shift included — because it
drives the *view tab*, which Jack asked to be a migrations tab. Pinning on
it would have pinned roughly three times what he asked for. Confirmed with
him before building; `isGoogleWorkspaceMigration` is the narrow one and the
two must never be collapsed back together. The `top-priority` suite guards
exactly that.

- **Two flags, both on `PlatformHit` → `PlatformResult` → `ScanResult`
  → `ResultRow`, and `StoredRow.__is…` for the Lead Library** (optional
  there, so a row filed before they existed simply reads as unpinned):
  - `isGoogleWorkspaceMigration` — `GOOGLE_TO_MICROSOFT_RE` on a Tenant
    Support hit, i.e. the first of that widened flag's three disjuncts and
    nothing else.
  - `isPartnerSeeking` — `ONGOING_PARTNER_RE || PARTNER_ENGAGEMENT_RE` on
    any hit, category-agnostic on purpose: someone shopping for a partner
    is a Wired CIO lead whatever product they name. Both gates already
    existed and already decide whether several categories count as a hit
    at all, so nothing new was invented to qualify a lead.
- **`topPriorityReason(row)`** (`lib/detection.ts`) returns `"google"`,
  `"partner"` or `null` — one source of truth for both the badge and the
  sort, so they cannot disagree. Google outranks partner (Jack called the
  Google moves the huge opps and added partner as "also"); a row carrying
  both reads as Google, the rarer signal.
- **It is a BADGE and a SORT, nothing else.** `sortTopPriorityBy` /
  `sortTopPriorityFirst` (live rows) and `sortStoredTopPriorityFirst`
  (`lib/library.ts`, same rule over the `__`-prefixed fields) run AFTER any
  per-bucket ranking, stable, so the Dynamics seat-count order is preserved
  underneath. Applied in: the Scanner results table, `exportRowsForBucket`
  (so Scanner's Final downloads AND History's per-entry redownload both
  lead with the pinned rows), the Lead Library's per-file display and
  download, and `getCombinedFolderExport`. A pin never changes category,
  tier, bucket or which file a lead downloads in — the same leads come
  out, the pinned ones just come out first. Asserted, not assumed.
- **`components/TopPriorityBadge.tsx`** carries the reason on it (a Google
  migration is a project, a partner-seeker is a relationship — the rep
  should know which before dialling). Solid teal fill rather than the
  tinted chip every other badge uses, so it wins the row at a glance;
  `PRIORITY_META.high`'s teal, so a pinned Main lead looks like a High
  priority lead on the other two scanners. Shared by `Scanner.tsx` and
  `Library.tsx`, same pattern as `BookedStamp`/`OnCrmBadge`.
- The unwired Main scoring engine (`scoreMainLead`) was updated in step so
  it cannot contradict this when it is eventually wired: `pinned` is now
  either reason, full hot-signal marks go to the literal Google move, and
  the wider `isGoogleToMicrosoft` drops to a partial (0.7) signal. Still
  **no callers** — nothing about the Main Scanner's scoring is live.
- Documentation's Main Scanner section lists the two reasons from
  `TOP_PRIORITY_ORDER`/`TOP_PRIORITY_META` rather than restating them.

**Measured boundary, flagged NOT fixed — needs Jack's call.** Partner
language is a *gate*: it decides whether other patterns count, but it
creates no category hit of its own. So a note saying nothing except that
they want a partner never becomes a row at all, and therefore cannot be
pinned. Of 15 realistic phrasings, 7 qualify and pin; 6 produce **no row**:
"Looking for a Microsoft partner.", "Need an implementation partner for
this project.", "Want to work with a reseller going forward.", "Evaluating
consultants to help us out.", "Looking for a new vendor.", and —
surprisingly, since it names a product — "Looking for a partner to help
with Microsoft 365 licensing." (One correct non-row: "Our current CSP
handles this, no changes planned.") `ONGOING_PARTNER_SRC` phrasings (MSP,
co-managed IT, ongoing IT support, partner engagement, outsourced IT) DO
qualify, because that source is part of the Tenant Support pattern;
`PARTNER_ENGAGEMENT_RE` is not part of any category pattern. Fixing this
means making partner language qualify a lead on its own — that changes
what counts as a lead in the Main Scanner, which is explicitly
proposal-gated, and `PARTNER_ENGAGEMENT_RE` contains bare `\bcsp\b` and
`\boutsourc\w*`, so as a lead *creator* it would pull real noise. The
boundary is asserted in the `top-priority` suite so it stays visible.

**Also flagged, not changed:** "Working with a vendor already on the ERP
side" pins as a partner-seeker — they already HAVE a vendor, so that is a
false pin. Same family as the CSP scanner's documented "wants a partner"
over-fire (881 rows, 729 already partnered). Not guarded here because the
fix is a judgment call about negation/incumbency that needs real data.

**Not measured on Jack's own Main file** — `Book82626.csv` was not
uploaded in this session, so there is no count of how many of his real
rows pin. Worth re-running when he next uploads it.

27 suites / 1,040 checks (`top-priority`, 31, is new). Verified live: five
fixture leads, badge renders, pinned rows lead the table, and the download
counts are unchanged (Dynamics 1 / M365 Azure 4 / All 5).

### Main Scanner: a product name was being read as a seat count

Per Jack: *"double check qualifying rules for main scanner lets not make
license sku assumptions."* One real bug, found by auditing the licensing
engine against his two real files (14,635 rows) rather than by reading the
code.

**The bug.** `maskProductTokens` exists precisely so a SKU's own digits are
never read as a headcount (E3→3, F1→1, and above all "Microsoft 365"→365).
It ran on the **sliced ±65 window instead of the full text**, so a product
name straddling the window edge arrived cut in half — "osoft 365" — and
`\bmicrosoft\s*365\b` cannot match a word it can only see part of. The bare
365 survived the mask and `bestCount` takes `Math.max`, so it beat every
real number in the row. **85 rows carried a licensing count of exactly
365.** One of them read `"crosoft 365 licenses: 26 Business Premium"` — the
true count of 26 was sitting right there and lost to half a product name.

**The fix is an ordering change, not a new rule.** Mask the whole row once
(`maskAll`), then slice; both masks are length-preserving by construction,
so every index still lines up and slicing a mirror costs nothing.
`extractCountNear` now takes the pre-masked string alongside the raw one,
and all three call sites pass it.

Auditing the survivors turned up a second class of the same defect — product
names the mask simply did not know: `Agent 365`, `Copilot 365`, `A365`,
`MS 365`, `M365BP` (the existing `\b[mo]365\b` cannot match when letters
follow the digits) and a bare `365` carrying a plan code (`"upgrading 365 E3
Licenses to E5"`). `PRODUCT_TOKEN_RE` was widened for each.

**Measured impact: 85 rows reading 365 → 1, and 7 rows move tier.** All 7
were Strong Signal on a count that was half a product name:

| | |
|---|---|
| signal → dq | 5 (real counts of 7, 7, 2, 9 and 0 — genuinely under the 10 threshold) |
| signal → mention | 2 (no stated count at all, so Needs Review is correct) |

Totals go 5287/5573/3775 → 5280/5575/3780. An earlier, looser check
suggested ~196 rows would move; that compared the rule's number against
*any* number beside *any* SKU, which is a different question. **7 is the
measured figure for this change.**

The one remaining row reads `"supported base 365 licenses required for
Copilot Premium"` — a genuinely bare 365 with no product word attached.
Left alone deliberately: masking an unqualified 365 would also suppress a
real 365-seat lead, and that trade is not obviously worth it for one row in
14,635. Flagged rather than fixed.

### Main Scanner: the Detected column condenses its SKU chips

Per Jack, pasting two real rows: *"condese those or move them from view
under detected."* Each was a star badge over six or seven stacked SKU chips.

Measured: of 6,091 rows carrying a licensing hit, **1,200 carry more than
three chips** and the worst carries **18** — "Microsoft 365 E3 ·790 | E5 ·10
| Copilot ·10 | Business Standard | Business Premium | Business Basic |
Exchange Online | Teams Rooms | Visio | Project Plan 3 | Defender for Office
365 ·818 | Purview | Intune". That is a licence inventory, not a reason to
call.

- **`splitLicensingHits` / `SKU_CHIPS_SHOWN` (= 2)** in `lib/detection.ts`.
  Two chips render; the rest fold into a `+N` pill listing them on hover.
  **Nothing is dropped and nothing is hidden** — every SKU is still one
  keystroke away.
- **Order is the only judgement made**: SKUs the row put a seat count
  against come first, **largest count first**, then uncounted ones in the
  row's own reading order. Row order alone was actively bad — on the
  heaviest real row it surfaced `Power BI Premium ·38` and hid
  `Microsoft 365 E3 ·1335`, purely because the 38 appeared earlier in a
  4,000-character note. It now leads with `Defender for Office 365 ·7500`
  and `Microsoft 365 E3 ·1335`.
- **Display-only.** `LicensingResult.skus`, `.count` and `.status` are
  untouched, so qualification, the three CSV downloads and the Lead Library
  see exactly what they saw before — asserted, not assumed.
- Chips rendered across both real files fall 14,440 → 10,985 (−24%); the
  most any row can now show is three (two plus the pill); 1,865 rows carry a
  `+N`.

Jack's own two rows now read:

```
★ Google → MS   Microsoft 365 A1   Microsoft 365 Business Basic   +5
★ Google → MS   Microsoft 365 Business Basic · 300   Microsoft 365 Business Standard · 300   +4
```

**Flagged, NOT changed:** `countWrittenBeside` is nearest-wins within 60
characters, so when one number sits in a list of products it is pinned to
several of them. **430 rows (7%) pin one number to more than one product;
on 347 rows both visible chips show the same number** — including Jack's
second example, where both read `· 300`. Sometimes that is genuinely true
("Business Basic and Business Standard for 300 users"); sometimes a product
in the next sentence is borrowing it. Jack pasted that row without flagging
it, and deciding whether to group those into one chip or suppress the repeat
is a product call, not a bug fix.

`sku-truth` grew 15 → 38 checks covering both changes. The 365 guard is a
**sweep** over 40 separations between the product name and the SKU the count
anchors on, not a single fixture: the window edge has to land strictly
inside "Microsoft 365" to reproduce it, a band only a few characters wide,
so one fixture would silently stop guarding the moment `WINDOW` moved. The
sweep was confirmed to FAIL on the pre-fix engine (offset 32) before being
kept.


### CSP Scanner: the Notes line rewritten for a rep on a dial

Per Jack, pasting a real row back — *"too much"* — then *"our rep is just
calling the lead and talking they dont need super detailed specirics"*,
*"we need it to be like 20 words max or something"*, and, for the leads
that ask for one: *"just a breif stament of they want one, when it was
noted and why they want one."*

**Measured on the real 9,265-row file before changing anything.** The old
line ran **median 150 characters, p90 315, max 411** — against 66 for the
Main Scanner and 70 for Custom. Where it went:

| clause | rows | % of all text |
|---|---|---|
| `next: <seller's own note>` | 44.9% | **29.8%** |
| `Score N — High priority` | 100% | 16.3% |
| `licenses:` | 63.1% | 12.4% |
| `last touched Nd ago` | 80.3% | 10.3% |
| billing (split over two clauses) | — | 13.5% |
| partner lane (three clauses) | — | 13.8% |

**After: median 16 words / 72 chars, p90 20 / 95, max 26 / 177, and zero
rows over cap.**

```
$303k · M365 E7, M365 E5, Copilot · Open lane · SHI on record · 35d cold · (70)
⚑ Wants partner (12 Jun): Open to partner support if needed. · $12k · monthly · Held: Executech · 26d cold · (51)
```

- **`CSP_NOTE_MAX_WORDS` 20, `CSP_NOTE_MAX_WORDS_ASK` 26.** A cap only
  works with a stated shed order, so `cspNote` has one: billing goes
  first, then licences, never the lane, the age or the score. Six words
  was not enough to finish a thought, which is why an ask row gets 26 —
  it is 5% of rows and the one you actually read.
- **`partnerAskFrom` dates the ask to the entry it was written in**, not
  to the row's `lastTouch`. An ask written in March on a row touched last
  week is a six-month-old ask, and "5d" beside it would be a lie. 99% of
  the 119 rows that state an ask can be dated this way. `allEntries` is
  the new splitter; `latestEntry` is now just its first element.
- **Gone from the line**: `Score N` (rides at the end as `(70)`), the band
  word (every download is already split by band, and the Tier column says
  it again), `TOP QUALITY`, and `next:` entirely.
- **Shortened, deliberately**: `No partner assigned` → `Open lane`,
  `Microsoft direct` → `MS direct`, `partner: Encore Business Solutions
  Inc.` → `Held: Encore`, `older note: …` → `⚠ older: …`.
- **`Held: Encore` beside `⚑ Wants partner` is not a contradiction** — it
  means they have a partner and are still asking. That is the best lead
  type on the list and it now reads as one fact.

**Four real bugs found and fixed while building it:**
1. **`nextStepFrom` swallowed whole entries.** Its `[^.·|]{8,180}` class
   does not include the entry separator (` LDH - 18/Jun - `), so on Jack's
   pasted row it ran through two later entries and ended on the CRM's own
   **"Show less"** chrome. Now stops at a dated prefix and strips that
   chrome. The field stays parsed (a Scanner-row use is still open) even
   though it has left the note.
2. **Filler stripping never fired.** The entry separator leaves a `"- "`
   on the front of the clause and every filler pattern is anchored to `^`,
   so *"During the conversation, the customer confirmed they are…"*
   survived whole. Punctuation is now stripped first and the list runs to
   a fixed point, since real clauses stack two or three openers.
3. **A flagged lead whose ask could not be parsed lost its mark.** The
   mark was tied to `partnerAsk` rather than to `wantsPartner`; 11 of 119
   real asks sit in an entry with no readable date or clause. Because the
   flag also overrides the score band, that put unmarked sub-60 leads into
   the High file with nothing saying why — caught by `csp-download`'s
   ordering checks reading `min 53`.
4. **★ and ⚑ both rendered on a pinned lead.** ★ means all three signals,
   ⚑ means the ask alone; `wants-partner` asserts the star replaces the
   chip. `cspNote` now owns the mark entirely and the caller prepends
   nothing.

**New `csp-notes` suite (33 checks)** covering the caps, the entry-scoped
date, the filler strip, both guards still refusing a template or negated
ask, and the swallowed-entry bug. **31 suites / 1,201 checks green**; 19
assertions across `csp`, `csp-download`, `csp-live`, `csv-gaps` and
`wants-partner` were **re-pointed at what the note now says, never
loosened** — e.g. the score check moved from `/^Score \d+/` to
`/\(\d{1,3}\)$/`, and the hard-stop check kept its `bucket === "excluded"`
half (the behaviour) while its prose half moved to `⚠ now:`.

**Flagged, not fixed:** a handful of reasons are still CRM form fragments
("Last Action STU presentation to CFO CoS…", "N: Customer wants…") — the
filler list catches the common openers, not every one. 108 of 109 flagged
rows carry a readable reason, so this is diminishing returns rather than a
defect.

### CSP Scanner: the renewal date in the Notes line

Per Jack: *"for csp scanner if theres a renewal date that is important"*,
then *"add that in to notes if anything indicates renewal date for csp
agreements or purchasing licneses from a partner directly or if there is a
high level time frame"*, then *"Renewals are important."*

**The export has no renewal-date column.** Thirteen columns, none of them a
usable date — so this can only come out of the seller's notes. Measured on
the real 9,265-row file before building:

| | rows |
|---|---|
| A customer renewal / expiry / term-end date | **487 (5.3%)** |
| Only a seller forecast close date or timeline | 857 (9.2%) |
| A label whose value says "not mentioned" / TBD / unknown | **693** |
| Neither | 7,921 |

- **The two kinds are kept apart, because they are different facts.** A
  renewal is the customer's contract; a forecast close is the seller's
  guess. `RenewalWhen {when, kind}` carries which, and the note words them
  differently — **`renews August 1, 2026`** vs **`close September 30,
  2026`** — so a rep opening with "your agreement renews in August" is
  never doing it off someone's forecast. When a row states both, the
  contract date wins.
- **`NO_DATE_RE` is checked BEFORE any date pattern**, which is the whole
  reason those 693 rows are safe. "Estimated Close Date: Not explicitly
  mentioned" contains no date and is easy; the real trap is *"Not available
  — ECD DATES file not found in June"*, where a month sits inside the
  message saying there is no date. Printing "June" off that would be
  inventing a renewal out of a missing-file error. Asserted directly.
- **A high-level window counts**, per the ask: quarters (`Q3 2026`),
  relative windows (`next 3 months`, `within 6-9 months`), `end of the
  quarter`, and a bare month all read.
- **It sits directly after the money and is never shed.** The shed ladder
  drops billing, then licences, then the extras — the renewal outranks all
  of them, because a renewal in August IS the reason to dial. Verified: a
  deliberately dense row still fits 20 words with the renewal intact, and
  an ask row keeps both the ask and the renewal inside 26.

**On the real file: 319 of 2,152 High priority rows now carry one** (193
`renews`, 126 `close`), **zero junk leaked**, median still 16 words, still
zero rows over cap.

`csp-notes` grew 33 → 51 checks. **31 suites / 1,219 checks.**

### CSP Scanner: the renewal is now a scoring factor and a route into High

Per Jack: *"build that in to scoring metrics for the highest scoring thats
indicating a clear shot at sliding in for the renewa"*, after *"Renewals
are important"* and *"if there is ever a renewal date listed or noted for
csp uploads thats major info we need that to be flagged its our clearest
way of when to approach."*

- **`resolveRenewalWhen`** turns the verbatim wording into a day, anchored
  on **the entry it was written in**, not on today. That anchor is the
  whole ballgame: **478 of the 1,226 dates read are a bare month with no
  year**, and a seller writing in September who says "February" means the
  coming February. Where the day rests on that assumption the note marks
  it `~` (`renews ~November 32d`) — a guess is never presented as a
  confirmed contract date.
- **Proximity is a BONUS (`renewalBonus`, max 18), not a seventh weight.**
  A new weight would grow the denominator and quietly drop the score of
  the ~87% of rows stating no renewal at all; a bonus can only ever lift a
  lead. Nearer scores higher, and a seller's **forecast close earns half
  marks** — it is a guess about their own pipeline, not an event at the
  customer.
- **A date already PASSED scores nothing** and reads `renewed March 2026`.
  They just re-signed; that is the worst moment to call, not the best.
  **660 of the 1,226** are in this state, so getting it wrong would have
  manufactured urgency on half the dates in the file.
- **A CONTRACT renewal inside 90 days is its own route into High
  priority**, the same way a stated partner ask already is — a contract
  coming up in six weeks should not sit in Medium because the deal value
  happens to be unstated. A forecast close never does this.
- **The note carries a clock**: `⏰ renews November 15, 2026 46d`.
  "renews February" and "renews February, 41 days out" are different
  calls.

On the real 9,265-row file: **High priority 2,152 → 2,220**, 54 contract
renewals inside 90 days, 660 passed and correctly scoring zero. Verified
directly that the hard case still holds — *"Not available — ECD DATES file
not found in June"* yields no date, rather than inventing one out of a
missing-file error.

**Three assertions re-pointed, none loosened.** Two in `csp-download`
recognise the new override in the score-floor checks — but deliberately
NOT in the contiguity check, because unlike ★ and ⚑ a renewal-soon lead
does **not** sort to the top, it ranks by score with everyone else. One in
`csp-notes` expects the `~` on "end of August", which carries no year.

**Flagged, NOT changed:** whether a near renewal should also sort toward
the top of the High file (a third tier in `compareCspLeads`) rather than
only qualifying and taking the bonus. The bonus lifts it; the ordering is
a separate call.

**Correction: the "wants a partner over-fires" note below is STALE.** It
records 881 rows firing with 729 already partnered. Measured now on the
same file: **119 fire, 88 already partnered, and ZERO read as the
seller's own action** — the rule was tightened since that note was
written. More importantly the "already partnered" share is not a defect
at all: this file's own rule is that *held-and-still-asking is the best
lead type on the list*. The real matched context is customer language
("They are open to a partner being involved strictly for licensing/
billing", "Look for a partner who can provide the support in D365"). Do
not "fix" this rule off the stale figure.

**Still open, unchanged:**
- **No "renewing in the next 90 days" FILTER.** The dates are now resolved
  (`RenewalWhen.at`/`daysOut`), so the data finally supports one — this is
  now a UI task in `Scanner2.tsx` rather than a parsing problem.

## Roadmapped, NOT built: a fourth "3-in-1" beta scanner

Per Jack: *"can we build a test scanner as a fourth tab and build all three
into it slowly design it properly first and map everything based on each
scanner currently and then make it into a drop down selection so a template
can be applied when a csv is uploaded so it then becomes one holistic
scanner (start as a fourth tab beta 3 in 1 scanner) leave the others"* —
then, before any code was written: *"roadmap that"*. **Nothing below is
built.** It is the design, done against the real code, so the next pass does
not re-derive it.

**The load-bearing finding: the template system already exists.** `RuleSet2`
(`lib/scanner2.ts`) is already a persisted template — it carries the scanner
kind, the field mapping, notes columns, dedupe columns, campaign columns,
per-engine rule knobs (`smcRules`/`cspRules`/`cspColumns`) and excluded
columns. And `scan2` already dispatches per row on
`mode: "keywords" | "smc" | "csp"`. Custom and CSP are therefore already ONE
scanner wearing two templates. A fourth tab is **one more mode plus a
template picker**, not a rewrite.

**The second finding: Main has a per-row entry point.**
`scanRowUnified(row, columns, resolved, overrides) => ScanResult | null`
(`lib/detection.ts`) is pure and has exactly the shape `scan2`'s loop needs,
same as the smc and csp branches. Main folds in **without editing
`detection.ts` at all**, which is what keeps the isolation guarantee intact.

### Current-state map (read off the code, 2026-10-06)

| | Main | Custom (SMC) | CSP |
|---|---|---|---|
| Engine | `detection.ts` 2,958 ln | `smcLead.ts` 1,208 ln | `cspRenewal.ts` 1,273 ln |
| Component | `Scanner.tsx` | `Scanner2.tsx` kind `smc` | `Scanner2.tsx` kind `csp` |
| Reads | free-text Comments + Product Area | propensity blob + campaign code | partner lane, billing programme, forecast comments |
| Verdict | tier `signal`/`mention`/`dq` | bucket `priority`/`review`/`excluded`/`unmatched` | same buckets, relabelled High/Medium/Low priority |
| Score | `mainScore` 0-100 + `priorityBand` | `smcScore` 0-100 + bands | `csp.score` 0-100, cuts at 60 / 25 |
| Product line | Dynamics 365 / M365 Azure | same two | **none** - all licensing renewals |
| Export | 10 columns | 10 columns | **8** (no Title, no Employees) |
| Dedupe | name+company, batch-scoped, hard-removed | `dedupeColumns` from template | same, `csp:`-prefixed `leadKey` |
| Persists leads | **yes** - History + Lead Library | **no** - run record only | **no** - run record only |

### The build, when it happens

1. `ScannerKind` widens to `"smc" | "csp" | "beta"`; the beta tab gets its
   OWN rule-set/run namespace, so it cannot disturb the other three.
2. `RuleSet2.mode` gains `"main"`; `scan2` gains a `mode === "main"` branch
   calling `scanRowUnified` and mapping `ScanResult.tier` onto `Bucket2`
   (signal->priority, mention->review, dq->excluded, null->unmatched) and
   `category` onto `ProductLine`.
3. A **template dropdown** on the upload screen: Main / Custom September /
   CSP / Auto-detect, where auto-detect reads the column fingerprint
   (`profileColumns` already profiles) - `msp_licensingprogramname` -> CSP,
   propensity blob -> SMC, otherwise Main.
4. `Scanner2`'s `isCsp` becomes effective-mode-derived rather than
   prop-derived. For the existing two tabs that evaluates identically,
   because their rule sets only ever carry their own mode.
5. `exportLabelsFor` becomes mode-aware so a CSP template still exports 8
   columns from inside the beta tab.
6. **The three existing tabs are not touched** - same files, same routes,
   same engines.

### Two decisions deferred, flagged not guessed

- **Persistence.** Main writes every row to History and can file into the
  Lead Library; Custom and CSP persist zero leads. Default taken for the
  beta tab was **ephemeral** (it cannot disturb existing data while in
  beta), but Jack has not ruled.
- **Verdict vocabulary.** Main says Strong Signal / Needs Review / Bad
  Leads; CSP says High / Medium / Low priority. Default taken was **stays
  per-template** (honest, but the one tab reads inconsistently). Collapsing
  to one shared set renames things Jack already knows.

### The guardrail this will trip, deliberately

`scripts/suites/isolation.cjs` pins two assertions that a fourth scanner
necessarily moves, and its own header comment says it exists "so a fourth
scanner cannot quietly couple to the other three":

```
/import \{ EXPORT_LABELS, CATEGORY_META, type ExportRow \} from "\.\/detection";/
/mode: "keywords" \| "smc" \| "csp"/
```

Both must be **updated deliberately and kept strict** - widened to name the
new import and the new mode explicitly - never loosened to a wildcard, and
never routed around. `detection.ts` importing nothing at all is the
assertion that must survive untouched; it is what makes Main unbreakable
from the composer.

## Where this is going: three scanners → one leads database

Per Jack, stated as direction rather than a build request: *"i am going to
build this out as three different scanners and then ultimatley build it into
a massive leads database where you can filter through search and it be very
detailed."*

Full write-up: **`LEADS-DATABASE-ROADMAP.md`** at the repo root — measured
against `scanner-platform-v29 @ e0402e8`, with the storage inventory,
capacity ceilings, four architectural decisions, a five-phase plan and the
invariants. **Nothing in it has been built.** Read it before starting any
database work rather than re-deriving it; three findings in particular are
load-bearing and were confirmed in code, not assumed:

1. **Custom (SMC) and CSP persist ZERO leads.** `buildRun` (`lib/scanner2.ts`)
   stores `{id, scanner, at, fileNames, ruleSetName, rowsRead,
   duplicatesMerged, counts}` — no rows. Neither can file into the Lead
   Library either (`Scanner2.tsx` has no filing path). Start over, and a
   9,265-row scored CSP scan is gone unless the CSV was downloaded. Only the
   Main Scanner keeps rows (History, full `ResultRow[]` including the raw CSV
   row, unbounded). This is Phase 0 of the roadmap and the only urgent part.
2. **The storage layer cannot answer a query.** `lib/db.ts` has **zero**
   `createIndex` calls and **zero** cursors; the only read primitive is
   `dbGetAll` — load a whole store into memory and filter in JS. Fine at
   3,000 contacts (169 ms per keystroke after pagination), impossible at
   "massive". Real indexes + `IDBKeyRange` cursor paging is Phase 2 and is
   the same work whether or not a backend ever arrives, which is why the
   roadmap recommends staying local for now.
3. **There is no join key across the three sources.** SMC carries Microsoft
   TPIDs/`msxAccount`/`leadId`. The REAL CSP export has 13 columns and no
   account identifier at all (`customeridname` is a name string;
   `msp_partneraccountidname` is the partner's name). Main carries nothing
   but email. Getting a TPID or account GUID added to the CSP export at
   source is a one-column ask and the difference between a reliable join and
   permanent fuzzy matching — worth raising with Jack before more CSP files
   are scanned.

The roadmap's own open questions (local-only vs. a real backend; whether the
database holds every scanned row or only qualified leads; retention) are
Jack's calls and are NOT decided. The Access & ownership guardrail above
still stands: a backend is a real sign-off, not an implementation detail.

### M365 / Azure: Google → Microsoft narrowed, Migrations split out

Per Jack: *"where is the google to microsoft tab under m365azure i want it
to be more specific for those migrations."*

The tab filtered on `isGoogleToMicrosoft`, which he had previously widened
to mean EVERY migration — so a tab named after Google was mostly generic
legacy/modernization and Azure lift-and-shift. CLAUDE.md had already
flagged that the label had outgrown the field. **Confirmed the shape with
him before building, because this breaks the locked tab-set invariant
above: M365 / Azure is now FOUR tabs, not three.**

- **`m365SubViewOf(row)`** (`lib/detection.ts`) is the single source of
  truth: `"google"` if `isGoogleWorkspaceMigration` (the narrow flag built
  for the top-priority pin), else `"migration"` if `isGoogleToMicrosoft`,
  else `"other"`. Mutually exclusive by construction with Google taking
  priority — the same precedence rule the Business Central / Sales-CRM
  tabs use, so a lead can never appear under two tabs.
- **`M365_SUB_VIEW_META`** supplies the labels and hover hints, so the
  Scanner, the Lead Library and the Cheat Sheet cannot drift on wording.
- **The Lead Library gets the same four tabs.** `CategoryFileCard`'s spare
  `"special2"` slot (previously Dynamics-only, for Sales / CRM) now carries
  Migrations on an M365/Azure file. `storedM365SubView` (`lib/library.ts`)
  is the stored-row twin, reading `__isGoogleWorkspaceMigration`/
  `__isGoogleToMicrosoft`.
- **A row filed before the narrow flag existed reads as `"migration"`,
  not `"google"`.** The narrow flag was genuinely never recorded for it, so
  this is an honest degradation rather than a guess; it corrects itself if
  the file is re-scanned. Every stored row still lands in exactly one tab,
  asserted in the suite.
- **Nothing else moved.** Still one M365/Azure category, one download file,
  same filing, same History — this is a view-level split only, same
  contract every other View tab has.
- Cheat Sheet's M365/Azure section rewritten for four tabs; Documentation's
  top-priority note updated to say the tab and the pin now mean the same
  thing.

27 suites / 1,052 checks (`top-priority` 31 → 43). Verified live: a
5-lead file split 1 Google / 2 Migrations / 2 Everything else, with the
right companies under each and no console errors.

### Custom scanner: a stated need decides the download file, not just the note

Per Jack, on a Copilot/automation lead: *"Evaluate opportunities for
automation using Copilot and Copilot Studio. this is not strong for
dynamics."*

**It was a real routing bug, and the row contradicted itself.**
`productLineFor` (`lib/smcLead.ts`) read the propensity matrix alone — gaps
first, then any non-Unknown propensity, **Dynamics winning every tie** — and
never looked at `bant.need`, even though `callAngle` was changed earlier the
same day to let a stated need pick the area. So a lead whose need said
Copilot printed a note reading *"Expand M365"* while being FILED under
Dynamics 365, and landed in the Dynamics CSV an SDR works from.

Measured on the real 13,106-row export before and after:

- **56 scored rows filed against their own stated need. All 56 wrongly
  Dynamics, none the other way.** Real examples: `"Copilot + EntraID P2 +
  Microsoft 365 E3"`, `"Copilot Chat Adoption"`, `"License review and
  copilot potential discovery"`, `"Licensing consultation"`.
- After: **0**.
- **Bands are byte-identical** (1,114 / 1,954 / 7,497 / 1,553) — this
  changes which FILE a lead lands in, never whether it qualifies.
- High priority by product line: Dynamics 365 **777 → 738**, M365 / Azure
  **337 → 376**. 39 leads moved out of the Dynamics download.

The fix reuses `productFromNeed` (already the need→area mapper for the
note), so the note and the file cannot disagree again:

- Fires only when the need names a product on a line Wired CIO sells —
  `productFromNeed` returns null otherwise, so an unrecognisable need
  (`"Discovery call scheduled for next week"`) and a row with no need at all
  both still fall through to the propensity model unchanged.
- **A need naming a Dynamics product keeps the row on Dynamics** — this is
  need-decides-the-line, not push-everything-to-M365. Verified on real rows:
  `"Dynamics 365 BC"`, `"Dynamics CRM"` stay Dynamics, and a need listing
  both (`"Copilot M365 E5 ... Dynamics 365 Business Central"`) goes Dynamics,
  since `NEED_AREA` tests Dynamics patterns before M365.

**Main Scanner needed no change** — checked, not assumed: the same phrase
there already lands M365 / Azure at Needs Review, never Dynamics.

27 suites / 1,062 checks (`call-angle` 36 → 46, covering both directions
plus the note-and-file-agree case). Isolation suite still 26/26, so the
three engines remain structurally separate.

### "Wants a partner" now requires a CONFIRMED ask (app/ only)

Per Jack: *"dont make assumptions with the detected tag wants a partner
only put that if it is confirmed."* He was right, and by a mile.

**The badge ran on two QUALIFICATION GATES.** `isPartnerSeeking` was
`ONGOING_PARTNER_RE || PARTNER_ENGAGEMENT_RE` — patterns built to answer
"is a partner anywhere in this story", never "did this customer ask for
one". Measured over **7,876 real seller-written notes** (the CSP export's
`msp_forecastcomments`, the closest real analogue to the Comments column
the Main Scanner reads — Jack's own Main file was not in the session):

| | rows |
|---|---|
| Badged **before** | **3,839 (48.7%)** |
| …Microsoft CRM template language | 1,242 |
| …accounts that ALREADY have a partner | 352 |
| …bare mentions, no ask either way | 1,734 |
| Badged **after** | **139 (1.8%)** |

- **`partnerAskConfirmed` / `partnerAskMatch`** (`lib/detection.ts`). The
  match-returning variant exists so "why is this tagged?" always has an
  answer — and it is what caught the over-fire that a boolean hid.
- **The verb list is deliberately short**, because measuring the first
  draft showed every permissive verb was pulling in internal workflow
  language, not customer intent: `need`/`needs` (200 — **"Need" is a BANT
  and hygiene FIELD LABEL** in these exports), `evaluating` (112 — a
  PROJECT being evaluated), `engage`/`engaging` (100 — **the seller's own
  action**: "DAS to engage with the partner"), `requested` (35 — "CLM
  requested to follow up"). None of those is a customer asking.
- **Four context guards**, ±110 chars: Microsoft template language, the
  seller's OWN partner activity, incumbency, and negation.
- **Leaving-the-incumbent forms bypass the incumbency guard.** "no partner
  yet", "unhappy with their current reseller", "switching partners" NAME
  the incumbent by nature. Caught live — "Unhappy with their current
  reseller, switching partners" scored null on the first draft.
- **A badge-specific noun list.** Bare `csp`, `provider` and `vendor` are
  dropped: in a CSP export **"CSP" is the billing programme**, so "want
  them to go CSP" is a programme move. A narrow article form
  (`need a CSP`, `want an MSP` — verb + article + noun, adjacent) keeps
  the genuine ask, and cannot match "Sales Stage, Need, Source".

**Scope: the badge and the pin order, nothing else.** `isPartnerSeeking`
feeds only `topPriorityReason` (badge + sort) and the unwired score —
verified by grep across the whole app. It never gated tier, category or
bucket, so **no lead changed qualification**; the suite asserts a mention
still reaches Strong Signal and merely loses its badge.

**Two suite assertions re-pointed, not loosened** — both were mine from
the previous session and encoded the over-fire Jack just corrected.
"Interested in co-managed IT alongside our internal team" is interest in a
service MODEL, not an ask. "Need a CSP to route our Azure billing through"
IS an ask and is kept, via the article form above.

**An isolation failure caught here was a comment, not an import.** The
explanation named `lib/cspRenewal.ts` by filename; the `isolation` suite
matches plain text, so it failed. The check was left strict and the
comment reworded — naming another engine's file in a comment is exactly
the coupling that invites someone to import it later.

27 suites / 1,083 checks (`top-priority` 43 → 64).

### The SKU badge quotes the row (app/ only)

Per Jack: *"dont make assumptions on the detected sku use the info given."*
Same class of defect as the partner tag, in a different field.

**The engine recorded its own CATALOGUE LABEL and threw the matched text
away.** Measured over **6,091 real rows carrying a licensing hit**:

| | rows |
|---|---|
| Badge showed a name the row **never wrote** | **4,679 (77%)** |
| Several SKUs found, badge showed **one** (`skus[0]`) | **3,662 (60%)** |
| Count shown **was not near** the SKU it was pinned to | **867** |

Real examples: a row saying `Power BI` displayed **"Power BI Pro /
Premium"** — a tier nobody stated; `Microsoft 365 F3` displayed
**"Microsoft 365 F1 / F3"**; `e5` displayed **"Bare E3 / E5 mention"**. The
third row is the damaging one — `"Business Basic · 818"` where the 818
belonged to a different product entirely, so a rep calls about 818 seats
that do not exist.

- **`LicensingHit { sku, matched, count }`** (`lib/detection.ts`). `sku` is
  the catalogue label and stays the stable key the RULES read; `matched` is
  verbatim from the row and is the only thing displayed.
- **One chip per product, in the order the row reads**, worded with the
  LONGEST phrasing the row used. Two collapse rules, both decided purely on
  the customer's own text so nothing is assumed about what a catch-all
  "really" meant: a match wholly CONTAINED in another is dropped, and a
  product whose wording is a substring of another's is dropped (so
  `Microsoft 365 E3` + `E3` is one chip, not two).
- **`countWrittenBeside`** is a NEW display-only count, deliberately
  separate from `extractCountNear`, which is untouched because it feeds the
  qualify threshold. The old one reads a wide symmetric window and
  `.match()` returns only the FIRST hit, so in *"Microsoft 365 E3 for 5
  users, and Microsoft 365 Copilot for 300 users"* the Copilot chip picked
  up the **5** — the number belonging to the product before it. The new one
  locates every candidate and takes the CLOSEST, within a short reach, so a
  product with no number of its own shows none rather than borrowing.
- The derived notes summary (and therefore the CSV Notes column) now quotes
  the row too, instead of listing catalogue labels.

**Qualification is untouched, proven not assumed.** Fingerprinted tier,
category, DQ reasons, licensing status, count and skus across **14,635
rows** of both real uploads: hash identical before and after.

28 suites / 1,098 checks (`sku-truth`, 15, is new).

### Supply Chain Management always goes with Everything else (app/ only)

Per Jack: *"supply chain managment always goes with everything else for
dynamics view."* SCM is its own D365 module with its own sales motion — not
a Business Central conversation, and certainly not Sales/CRM.

**Measured first, because the naive reading would have been destructive.**
Across both real files, 193 Dynamics rows mention supply chain:

| | rows |
|---|---|
| In **Business Central / ERP**, and they say "Business Central" outright | **127** |
| In **Business Central / ERP** on a standalone "ERP" only | **33** |
| In **Sales / CRM**, caught by the bare word `sales` | **10** |
| Already in Everything else | 23 |

The 33 and the 10 are the real misfilings, and the cause in each case is
incidental wording, not intent: a supply-chain note almost always carries
the word "ERP" somewhere ("ERP modernization"), and manufacturing/
distribution language trips `SALES_CRM_RE`'s bare `sales` —
*"Manufacturing Sales/distribution Warehousing"* was showing under
Sales / CRM.

The 127 are NOT a misfiling, and moving them would have been the mistake.
They explicitly ask for Business Central and merely mention supply chain
alongside it. So the rule carries one guard: **naming Business Central
outright wins.** Same precedence idea as BC already beating Sales/CRM.

- **`SUPPLY_CHAIN_RE`** and **`BUSINESS_CENTRAL_ONLY_RE`**
  (`lib/detection.ts`). The second is deliberately NOT `BUSINESS_CENTRAL_RE`
  — that one also accepts a bare "ERP", which is exactly the word being
  ruled out here.
- Applied at the **row level**, in `scanRowPlatform`'s aggregation beside
  the existing BC-beats-Sales/CRM line, not per-hit: the View tabs are a
  row-level property, and a row is either an SCM lead or it isn't.
- **It decides a TAB, nothing else.** `DYNAMICS_ERP_RE` is untouched, so
  SCM still ranks in the tier-0 block, still files under Dynamics 365, and
  still downloads in the same file. Measured after: tiers unchanged
  (5280/5575/3780), categories unchanged, tier-0 count unchanged (1069);
  supply-chain rows now 127 BC/ERP (every one naming Business Central) +
  66 Everything else.
- A row filed in the Lead Library BEFORE this keeps its old
  `__isBusinessCentral`/`__isSalesCrm` — same honest degradation already
  documented for the narrow M365 flag; it corrects itself on a re-scan.

**New `dynamics-views` suite (24 checks)** — there was no coverage of the
Dynamics View tabs at all, despite three explicit rules from Jack now
governing them (BC beats Sales/CRM, the locked four-tab set, and this).
Confirmed to FAIL on the pre-change engine, on exactly the two real
misfilings above, before being kept.

### Change the file set after a scan — ✕ a file, or add more (all three scanners)

Per Jack: *"add in a feature to unselect the csv uploaded under scan
results at the top a little x on each file or be able to add more in post
scan."* Proposed and approved before building; he chose carrying per-row
work across, and all three scanners.

**Both asks are one mechanism**: re-scan whatever set of files is now
selected. A ✕ on each file chip and a **+ Add files** button beside them,
on the results screen of the Main, Custom September and CSP scanners.

**It is a real re-scan, NOT a filter over `sourceFile`** — the cheaper
version is wrong. Duplicate detection is batch-scoped, so a lead that was
merged away against a copy in the file you drop has to come back;
filtering would make it vanish instead. The suite asserts exactly that
case (the same person in both files, drop the file whose copy won, she
reappears from the other — and that a `sourceFile` filter would have lost
her).

- **`carryRowEdits(fresh, previous)`** (`lib/detection.ts`) re-applies
  manual work, keyed on **`dupKey`** — name + company, already computed on
  every row by `markDuplicateLeads` and already null when it can't be
  keyed — never on `id`, which is `fileIndex-rowIndex` and shifts the
  moment a file leaves the set.
  Only genuine EDITS carry, not the engine's verdict: disposition, note,
  cross-out and priority always start `"none"`/false from a scan, so any
  other value is a person's doing; `category` is compared against
  `autoCategory` (the engine's own pick); `tier` has no auto- twin, so it
  is compared against the FRESH row's tier — detection is deterministic
  over identical text, so a difference can only be a manual toggle.
  It runs **last**, after `applyStickyState` and `applyCompetitorDQ`:
  a hand promotion outranks anything re-derived, Auto-DQ included.
- **`countUncarryableEdits`** feeds the confirm dialog. The useful number
  is not "how many rows have edits" but how many have edits AND no name or
  company to match on — those are the only ones that genuinely reset. It
  under-reports rather than guessing: a tier-only edit can't be detected
  outside a fresh scan, and inventing a number it can't stand behind would
  be worse.
- **Custom + CSP needed no carry-over at all.** Curation is keyed on
  `leadKey` (company + contact, content-derived) and lives in its own
  IndexedDB store, so a keep/reject survives a re-scan by construction
  even though every row id changes (`s2-${Date.now()}-…`). `Scanner2`'s
  `rescan(withSet, withFiles)` already took a file list, so this was two
  handlers, not a rewrite.
- **History / run records are SUPERSEDED, not duplicated.** A re-scan is
  the same sitting, so `recordHistory` gained a `replaceId` (Main) and
  `rescanWithFiles` swaps its `Run2` (Custom/CSP) — otherwise the list
  shows one upload twice with different file lists and no way to tell
  which is current.
- **A batch already filed to the Lead Library can't change its files.**
  Those rows are a separate copy and would silently disagree; the ✕ and
  + Add are hidden rather than failing on click. Removing the *only* file
  is just Start over, so the ✕ hides at one file rather than being a
  second way to do it.
- Main Scanner now retains the batch's `ParsedFile[]` so a re-scan needs
  no disk read. **Measured cost: +4 MB on the real 9,265-row file (3%)**,
  not the large figure a naive `heapUsed` read suggests — `ResultRow.row`
  already holds the raw content, so this mostly adds references to objects
  that were alive anyway. Freed on Start over. (First measurement without
  forced GC read +96 MB and was wrong; the number above is with GC.)

**New `file-set-edit` suite (22 checks)**, covering the cross-file
duplicate returning, every carried field, the engine's verdict still
flowing through on an unedited batch, a hand-promoted tier beating the
engine's own `mention`, and the unkeyable-row accounting.

### Main Scanner: qualification cleanup + the score is now wired (app/ only)

Per Jack across one thread: "we need to recheck strong signal
qualification rules for matched snippets in the main scanner they look way
off" → "Service - Copilot Studio - 2 users. Microsoft Fabric. these are bad
leads not strong signals" → "still main scanner strong signals bad leads" →
"we need to clean up how the leads are qualfiied and do high or low
priority tagged with them" → "Score main scanner leads now using all the
strong signal indicatiors and rules we have set and lets start doing that."

**Both of his literal examples already classified correctly in isolation**
— `Service - Copilot Studio - 2 users` was a Bad Lead on the low-seat rule
and bare `Microsoft Fabric` produced no row at all. The rules were right;
what was shown was wrong, and two other rules were genuinely missing.

**1. The snippet showed evidence for a different conclusion.**
`notesSummary` was picked by a generic sentence-ranker over the whole note
and never saw the hit that qualified the row — they were computed
independently. Measured: the displayed snippet shared **not one
significant word** with the qualifying hit on **626 of 1,867 (34%)** Strong
Signal rows of the real CSP file and **311 of 3,407 (9%)** of the SMC
export. That is why a row qualifying on real intent buried in a
4,000-character note could display `Microsoft Fabric.` and read like
junk. `summarizeNotes` now takes an `anchor` (the winning hit's snippet),
quotes only a sentence sharing vocabulary with it, and where the note has
no such sentence says so via the existing labelled derived summary rather
than quoting something unrelated. After: **3 of 220** quoting rows
disjoint (SMC), **36 of 1,846** (CSP).

**2. The propensity scorecard was qualifying leads, and a neighbour's
verdict at that.** Microsoft's scorecard lists many products in one blob,
each with its own verdict — `M365: Evaluate (Medium Fit; Low
Prioritization Index) - D365 BC: Act Now (High Fit; …) - D365 F&O:
Unknown (…)`. A window-scoped "is there an Act Now nearby" test is
almost always true: **634 rows qualified off a verdict belonging to a
different product than the one that matched.** `propensityVerdictAfter`
now reads the verdict written directly after the matched product. Only
the model's top rung (`Act Now` + `High Fit`) counts as a buying signal;
`Evaluate (Medium Fit)` is a guess and `Nurture (Low Fit)` is the model
saying this is not a lead. A match in scorecard context with **no**
verdict of its own cannot trigger either — borrowing a neighbour's is the
bug. The hit is kept either way, so nothing becomes invisible; it just
can no longer promote itself. Scorecard text is also now in
`hasForbiddenContent`, so it is never quoted: scorecard-shaped snippets
went **2,912 → 0**.

**3. A Dynamics seat count now respects the same floor as licensing.**
The low-seat Auto-DQ only ever fired from the LICENSING engine; a Dynamics
count was a ranking key only, so `Dynamics 365 Business Central - 3 users`
was Strong Signal. This was flagged and left unfixed before because
**Conrey Electric** — one of the twelve leads Jack personally re-promoted
— is a 10-seat Business Central deal. The threshold is 10 and the test is
strictly "under", so **Conrey is spared exactly**; the two calls never
actually conflicted. The `qualification` suite pins 9 → dq, 10 → signal,
12 → signal.

**4. A bare CRM product code is no longer automatic Strong Signal.** The
Product Area path set `hasTrigger: true` unconditionally, and while Power
BI / Azure / Fabric / Migration were gated there, **Dynamics 365 and
Tenant Support were not** — so Product Area `Dynamics 365` with *empty*
notes came out Strong Signal. (`isCrmMetadataOnly` only fires on non-empty
metadata, so the empty case had to be caught here.) Now needs
`MIN_SUPPORTING_NOTE_CHARS` (25) of real note text; otherwise the row
still matches its category and stays visible, at Needs Review.

**Measured, both real files:**

| | Strong Signal before | after |
|---|---|---|
| `4e91c37e-Bookleads.csv` (13,106 rows) | 3,408 | **1,048** |
| `961c0c2c-BookCSPs_9-4.csv` (9,265 rows) | 1,872 | **1,851** |

That shape is the point: the SMC export is mostly model output and loses
69%; human-written seller prose barely moves (−1%). Low-seat DQ now
catches 54 and 360 rows respectively.

**5. The score is wired.** `scoreMainLead`/`priorityOf`/`PRIORITY_META`
have existed and been documented for several sessions with **no callers**.
`scanRowUnified` now calls them and every `ScanResult`/`ResultRow` carries
`mainScore` (0–100 plus a per-factor breakdown) and `priorityBand`. It
reads **only indicators the scan already computed**, so it is a view of
the existing rules rather than a second opinion, and `priorityOf` keeps
High == cleared the promotion gate — the three CSV downloads, Lead Library
filing and History all still see exactly the set they saw before. Scanner
shows a **Priority** column (band chip + score, full breakdown on hover).
Both are optional on `ResultRow` so a row restored from an older History
entry or Library file loads fine and reads "—" rather than a fabricated 0.

**Naming trap worth not re-learning:** `ResultRow.priority` is already the
MANUAL ⭐ boolean. The band is `priorityBand` for that reason — the first
pass named it `priority` and `...scan` silently overwrote the star.

**The band set is High / Low, not High / Medium / Low.** Shipped as three
on the first pass and corrected immediately, because wiring the engine
exposed the split as meaningless: `DEFAULT_MAIN_SCORE_RULES.mediumAt` was
30 and had never been calibrated against anything (nothing called the
engine), and non-signal scores cluster hard — `intent` is 22 of 108 and
binary on tier, and little else varies on a row that did not qualify.
Bookleads split High 1,048 / Medium **4** / Low 7,474 while CSP split
High 1,851 / Medium 451 / Low **0**. A band that is empty on one file and
holds everything on the other is not a band.

`priorityOf(tier)` took the tier alone — DQ wins, the promotion gate is
High, everything else is Low — and `MainScoreRules`/
`DEFAULT_MAIN_SCORE_RULES` were deleted, since nothing read them once the
threshold did.

**Superseded — Medium is back, drawn categorically. See the section
directly below.** The finding above still holds and is the reason the new
split does NOT use a score, so do not "simplify" it back into a cutoff.

### Medium restored, as a categorical split (app/ only)

Per Jack, twice in one session: *"we need the priority set up here high
medium and low."* Three bands, but the earlier measurement above is
exactly why a score threshold was not the way to get there.

**Re-measured at the Needs Review tier, and it is worse than "clusters
hard" — the two real files occupy DISJOINT ranges.** Bookleads mention
rows: p10 18, p50 **24**, max 48, with 6,807 of 7,621 sitting in the
20-29 bucket. CSP mention rows: p10 **36**, p50 36, max 59, with *nothing
below 30 at all*. So `>=25` gives CSP Medium 633 / Low **0**, and `>=40`
gives Bookleads Medium 43 / Low 7,578. There is no cutoff that works on
both, and there will not be while the score leans on `hasNamedSku` —
which is 9% of one file and 89% of the other.

**So the split is categorical, from two things the row actually says**,
both of which Jack has ruled on directly:
- **Low** — a CONFIRMED seat count under the qualify threshold (real, but
  small: his own "Service - Copilot Studio - 2 users … anything like this
  is low"), OR only a generic category pattern matched: no licensing SKU
  hit and no identified Dynamics module.
- **Medium** — names a specific product, with nothing ruling it out.
- **High and Bad are untouched.** High is still exactly `tier ===
  "signal"`, so the three CSV downloads, Lead Library filing and History
  see precisely the set they saw before scoring existed. Asserted, not
  assumed: `High == signal`, `Bad == dq`, `Medium + Low == mention` all
  verified on both real files.

Measured: Bookleads **High 933 / Medium 691 / Low 6,930 / Bad 389**; CSP
**High 1,775 / Medium 477 / Low 156 / Bad 3,288**. Both bands populated
and meaningful on both files — the bar the first attempt failed.

`priorityOf` now takes `Tier | PriorityInput` (`{tier, subThreshold,
namesSpecificProduct}`). **A bare `Tier` still returns Low for a mention
row** — byte-identical to the two-band behaviour — so every existing
caller and suite is unchanged. `PRIORITY_ORDER` is back to four values and
`PRIORITY_META.medium` is no longer marked retired.

**Note: bare "ERP" counts as SPECIFIC, not generic** — it is module tier 0,
the same rung as Business Central, and it drives the Business Central / ERP
View tab. Pinned in the suite so it is not mistaken for an oversight.

**Two snippet leaks fixed in the same pass**, both found by reading the
Medium samples rather than by reading code — a band reading "worth a look"
on a row quoting contact metadata is how they surfaced:
- `EMAIL_FRAGMENT_RE` — the sentence splitter breaks on the dot, so
  `Pothiyel@tsworks.com` reached the redaction check as the unit
  `"Pothiyel@tsworks."`, which `EMAIL_RE` can no longer match because its
  TLD went to the next unit. The truncated address was being quoted as a
  lead's matched snippet.
- `CONTACT_FIELD_RE` — one real row's reason to call read `"Com Main
  Phone Number: +1 (480) (314)(3070) First Name: Fernando Last Name:
  Lopez Job Title: VP of IT Phone: …"`. `PHONE_RE` misses that number
  because the export mangles it into two bracketed groups. Guarding on
  the FIELD LABELS kills the whole class regardless of how the digits are
  formatted, rather than chasing one broken phone format.
- Band counts are byte-identical before and after both fixes, confirming
  these changed what is SHOWN and not what qualifies.

`qualification` grew 59 → 70 checks (11 band cases, including the two
invariants and Conrey Electric's 10-seat Business Central deal still
clearing at the threshold). **31 suites / 1,231 checks.**

**Loop-engineering re-check after wiring the score.** Per-row scoring
costs nothing measurable: 13,106 rows scan in 3,392 ms against 3,414 ms
before (noise), **+10 MB heap** (139 → 149) for the `mainScore` object on
every row. The breakdown array exists for one hover tooltip; at the
documented 6-file / 55k-row ceiling that is ~42 MB on ~1.1 GB, so it
stays. No render loops (16 `useEffect`; the only one that sets state it
depends on is Scanner's month-key normaliser, self-terminating by its own
guard and commented as such) and no rules-of-hooks violations. Two
earlier "findings" in this area were my audit script's own false
positives — a regex spanning two adjacent effects, and a heuristic that
did not track component boundaries. Worth knowing before trusting a
similar script again.

### Main Scanner: campaign codes, and a small count is Low not Bad

**Correction to the note this replaces.** It said 832 Bookleads Strong
Signals were qualifying off Microsoft campaign names. Measured properly,
the campaign class is **99 of those 832 (12%)** plus **93 on the CSP
file**; the rest are legitimate per-product `Act Now / High Fit` hits and
65 rows carrying a real licensing fact. Do not repeat the 832 figure.

**Campaign identifiers no longer qualify a lead, positionally.**

```
Opportunity Generated US~US~FY25~CMP~Modernize Accounting/ERP Systems
with D365 Bus Central - VDS~SRAIM521867_22  US ALLIANCE PAPER
```

"Modernize Accounting/ERP Systems with D365 Bus Central" is the name of a
marketing play Microsoft ran, and it matched Dynamics on "D365 Bus
Central" and "ERP". **The measurement is why this had to be positional
rather than a row-level rule, and it nearly went the other way**:
`"Opportunity Generated"` appears on **11,770 of 13,106 rows (90%)** of
the real SMC export — it is a CRM row-type label — and 3,490 of those
carry no campaign code at all. One reads `Opportunity Generated …
Budget: $1000 Authority: Richard Folkedahl Need: Copilot`, which is real
BANT content. A row-level rule would have suppressed most of the file.

`insideCampaignCode` (`lib/detection.ts`) instead asks whether THIS match
sits inside the campaign span — from the `~CMP~` marker to the `VDS~SR…`
source code that closes it, or a sentence end, whichever comes first. A
product named anywhere else in the same row still counts. Verified 6/6 on
the boundary: the campaign name alone stops qualifying; the same lead with
a real ask written after the code still qualifies; a BANT row with no
tilde code is untouched; a sentence end closes the span.

Strong Signal: Bookleads **1,048 → 933**, CSP **1,851 → 1,775**.

**A sub-threshold seat count is Low, not a Bad Lead.** Per Jack, on his own
example: *"Service - Copilot Studio - 2 users. this is low anything like
this is low, the only reason it could be worth engaging still if the
company is large enough and a right industry but dont filter that here."*
This reverses the Auto-DQ shipped a few hours earlier in the same session —
a rule saying no (not interested, a competitor, a personal address) is a
Bad Lead; a small number is just small.

**Dropping the DQ alone made it worse and that is the lesson**: the
platform engine qualifies that row on its own gate (`LICENSE_COUNT_RE`
sees a real "N users" phrase), so without the DQ it came out **Strong
Signal**. The count has to actually pull the tier down, so a confirmed
sub-threshold count from EITHER engine now forces `tier = "mention"`.
Applied uniformly — "anything like this is low" — and the company-size /
industry question that might still make it workable is deliberately NOT
decided here. `getDQReasons` lost its `licensing`/`qualifyThreshold`
params with the rule.

**The matched snippet leads with the score and a band mark.** Per Jack:
"put a score and then priority symbol being high or low".
`formatMatchedSnippet` produces `(72) ▲ We are looking for a partner to
migrate 240 users…`; ▲ High, ▼ Low, ✕ Bad Leads (▸ for the retired
medium). Deliberately not ★ or ⚑, which already mean the top-priority pin
and a partner ask. **This is also the CSV Notes column**, so an export
carries the same read — which is the point, and matches what the CSP note
already does with its trailing `(70)`.

`stripSnippetPrefix` is the inverse and exists because `snippet-truth`
asserts the snippet is VERBATIM from the row: that guarantee still has to
hold underneath the head, so those assertions strip first rather than
being loosened.

Jack's own cases now read: `Service - Copilot Studio - 2 users` →
**Low ▼ (18)**, `Microsoft 365 E3 - 2 users` → Low ▼, `Business Central -
3 users` → Low ▼, bare `Dynamics 365` product code → Low ▼, real intent →
**Strong Signal ▲ (66)**, CRM-metadata-only → Bad Lead ✕, bare `Microsoft
Fabric` → no row.

31 suites / 1,220 checks. **Nine assertions were re-pointed, none
loosened**, and each is worth knowing: six in `seat-count` kept their
`count === 2` half (the actual subject — phone digits must never become
the seat count) and changed only `tier === "dq"` → `"mention"`; one in
`sku-truth` gained a second check that the count is still read; one in
`qualification` (9 seats → mention, with 10 still signal so the floor is
provably unchanged); and `snippet-truth` strips the head before comparing
rather than accepting a prefix.

**Known and NOT fixed, needs Jack's call:**
- **Not measured on Jack's own Main file.** `Book82626.csv` was not in
  this session's uploads, so the effect on the file he actually runs
  through the Main Scanner is unknown. Re-run when he next uploads it.

### CSP Scanner: the renewal is now in the note, filterable, and the top pin

Per Jack across one thread: *"i want a section to indicate or info if there
is a renewal date in the lead upload for csp scanner//that is most
important"*, then *"add renewal info straight into notes"*, then *"i need to
be able to filter through it also"*, then *"i want to be able to filter by
the words renewal date or renew etc so i can pair those with companies known
not to have partners also"*, and finally the product rule: **"a company with
a known upcoming renewal date no partner is the highest priority lead
here."**

**◆ is a third pin, and it ranks above ★.** `CspLead.openRenewal`
(`lib/cspRenewal.ts`) is true when the customer's own contract renews inside
`RENEWAL_SOON_DAYS` (90) **and** no partner is on the record. The download
and the table now read: **◆ open-lane renewals (soonest first) → ★ perfect →
⚑ wants a partner → everyone else by score.**

**Measured on the real 9,265-row export before the rule was written** — the
horizon and the posture set came from the file, not a guess:

| | rows |
|---|---|
| ◆ pins (open lane, contract renewal ≤ 90d) | **26** |
| …of those also `perfect` | **0** |
| ★ perfect | 7 |
| ⚑ wants a partner | 109 |
| upcoming contract renewals in ANY lane | 212 (110 held) |

The zero overlap is why ranking ◆ above ★ was safe to decide here rather
than ask: these are a different 26 leads, not a re-ordering of the same
seven. On the real High file they now occupy rows 0–25, ★ rows 26–32, ⚑ from
33 — confirmed by reading the written CSV back, not by trusting the sort.

- **"No partner" is `POSTURE_META[...].open`** — a blank column, Microsoft
  direct, and an unresolvable MPN ID. In all three nobody real is on the
  record, which is the whole question. Strictly `unassigned` would have been
  22 instead of 26 and would have dropped the Microsoft-direct leads, which
  are the cleanest lane there is.
- **A row whose column says open but whose notes name a reseller still
  pins** — 11 of the 22 unassigned ones are like this. The note already
  prints `CDW on record` beside it, so the doubt is *shown* rather than used
  to silently decide the lead. Same rule `partnerConflict` has always
  followed.
- **A seller's forecast close never pins**, and neither does a date already
  passed. Both were already worded apart in the note; `renewalSoon()` is now
  the single exported definition of "upcoming", shared by the ⏰ clock, the
  route into High priority, and this pin — so the three can never drift.
- **◆ shares the ask row's larger word budget** (`CSP_NOTE_MAX_WORDS_ASK`,
  26) rather than getting a third number. Without that the mark costs a word
  and the shed ladder takes the licence list with it — measured: the $504k
  and $370k renewals both lost their SKUs, which on a renewal call is the
  conversation. Still **0 of 7,709 notes over cap**, longest 26 words.
- **The mark is written into the Notes column**, the only free-text field
  the eight-column CSV carries, so the pin survives the download into
  Apollo. ◆ rather than reusing ⏰ (which rides on any renewal in the window,
  held lane included) or ★ (which it outranks).

**Filtering, per the "pair those with companies known not to have partners"
ask:** the Renewal dropdown gained **◆ Renewal + no partner** as one click,
reading `lead.openRenewal` rather than re-deriving the rule, so the filter
and the ranking cannot disagree. The coverage strip gained a ◆ count and —
in the populated branch, not just the empty one — the provenance line *"read
out of the seller notes, not a column"*. The filter also reaches the
downloads, because `strongFor` runs through `rowsExcept("bucket")`.

**Two gaps in my own earlier renewal work, found and fixed here:** the
collapsed Filters summary listed neither `renewalFilter` nor `maxScore`, so
either could narrow the table with nothing on screen saying so; and the
populated coverage strip never said where the dates came from. `RENEWAL_FILTER_CHIP`
is a map rather than prose at the call site, so a new option cannot ship
without a label.

**Documentation.** The CSP section had **no renewal content at all** despite
renewals being the stated point of this scanner, and its Bands paragraph
carried a stray `One` mid-sentence plus a stale "nine-column" (it is eight).
Added a derived ⏰ Renewals subsection and a three-row pin table built from
`OPEN_RENEWAL_MARK`/`RENEWAL_SOON_DAYS`/`RENEWAL_BONUS_MAX`/
`CSP_EXPORT_LABELS`, per this file's own rule that prose restating a
constant is a bug.

**Verification.** **32 suites / 1,290 checks** (was 31 / 1,239).
`csp-renewal-live` is new (28 checks, a real browser: the coverage strip,
the ◆ mark on three pinning rows, three non-pinning rows that each fail for
a *different* reason — held lane, forecast close, already passed — the
filter's live counts, the collapsed-summary chip, and the ◆ block leading
the downloaded CSV). `csp` grew 176 → 193 with the engine boundaries
including `compareCspLeads(openRenewal, perfect) < 0`, and `docs` 35 → 41,
reading the rendered pin table out of the DOM so the documented order and
the shipped order are checked against each other. `csp-download`'s three
index-window order checks were **re-pointed, not loosened**, onto a
monotonic pin rank — which is stronger, since it also holds for a row
carrying two marks, a case the index form could not express.

**Flagged, not changed:** the ◆ set is 26 rows at ≤ 90 days; the same rule
at any horizon is 102. If Jack wants a bigger standing call list, the
horizon is the one number to move, and it is `RENEWAL_SOON_DAYS` — shared
with the High-priority route, so moving it moves both.

### CSP Scanner: the Notes line rewritten around the four facts a rep needs

Per Jack: *"LETS CLEAN up the notes for csp so it makes more sense flow
wise"*, then, naming what the line must carry: *"i want the notes to have
the date they renewal is for if they go direct or through a partner size of
the opp and what it is about like which licneses or azure."*

**Six flow defects, all measured on the real 9,265-row export before
anything was changed:**

| | rows |
|---|---|
| `Open lane · SHI on record` — two clauses stating the opposite | **279** |
| `annual new, monthly` — self-contradictory on its face | **189** |
| Four different renewal grammars (`renews`/`renewed`/`close`/`close passed`, half with a clock) | 411 |
| A **lowercase month** — `close ~may` | 81 |
| Ask quote opening on a CRM form label, not a reason | **18 of 109** |
| Money and billing one fact, split by two clauses | most |

**The line now answers Jack's four, in his order, and they are never shed:**

```
⏰ Renews ~December (56d) · $504k on Copilot · no partner yet · annual renewal, paid upfront · 36d cold · (95)
$303k on M365 E7, M365 E5, Copilot · no partner yet (SHI in notes) · annual new, paid upfront · 41d cold · (70)
⚑ Wants partner (12 Jun): Open to partner… · Renewed August 1, 2026 · $12k on Business Premium, Business Standard · via partner: Executech · (48)
```

- **The renewal LEADS when there is one** — it is the reason to dial now.
  Money leads the other 1,686. Confirmed with Jack before building.
- **One renewal grammar, the verb carrying the tense**: `Renews 15 Nov
  (26d)` / `Renews Feb 2027` / `Renewed 1 Aug` / `Forecast close 2 Dec
  (57d)` / `Forecast close 21 Mar, passed`. Days move into parentheses
  because a bare trailing number read as one more loose figure in a line
  that already has three. "Renews" is their contract and "Forecast close"
  is the seller's guess — still impossible to read as the same promise.
- **Size and subject are ONE clause** — `$504k on Copilot, M365 E5`. Split
  across two they read as a number and then an unrelated list, and the
  separator bought nothing.
- **The lane answers "direct or through a partner" in words** — `via
  partner: CDW` / `direct with Microsoft` / `no partner yet`. The named
  reseller folds INTO it as `no partner yet (SHI in notes)`: the record
  says nobody and the notes say SHI, which is one fact with a caveat, not
  two facts that disagree. **"Open lane" is still the FILTER's label** — a
  column header can be jargon, a sentence cannot.
- **Billing reads as English** — `annual new, paid monthly`. Attaching
  "paid" to the payment rather than the term is the whole fix.
  `BILLING_META` gained a `note` field so the filter dropdown and the
  Documentation table keep their own wording.
- **Months are capitalised anywhere in the phrase** (`~end of february` →
  `~end of February`), and ONLY real month names: a blanket
  capitalise-the-first-word turned `end of September` into a proper noun
  that is not one. Everything else keeps the seller's verbatim casing.
- **The ask-quote filler list grew** for `Context:`, `1st Comment:`,
  `Engagement type:`, `Last Action` (the colonless form), and a bare
  `Need` that is the BANT **field label** rather than the verb — the same
  trap the partner-ask verb list already documents.

**The word cap now counts words, not tokens — confirmed with Jack.** The
clause separator is punctuation, so counting it spent **6 of a 20-word
budget on `·` alone**, making "20 words max" mean about 14. `noteWordCount`
is exported so the suite measures what the engine measures instead of
keeping a second definition that could drift.

**Shed order follows the four**: billing goes first, then how cold the
record is, then the caution flag as a last resort. The renewal, the deal
and the lane are never dropped.

**Measured after: median 14 words / 87 chars, p90 19 / 120, max 26, zero
rows over cap.** Coverage of Jack's four is complete — 411/411 renewal
dates, 2,141/2,141 deal sizes, 1,376/1,376 product lists, 2,175/2,175
lanes — and every defect above is at **zero**.

**Verification.** 32 suites / **1,318 checks** (was 1,290). `csp-notes`
grew 51 → 72 with the four, every defect, and all four renewal grammars;
`csp-renewal-live` 28 → 32; `docs` 41 → 44 against a new, derived
Documentation section. **Seventeen assertions across four suites were
re-pointed, none loosened** — all seventeen were locator breaks from the
two approved changes, and the one that could have hidden a regression (a
score-floor check reading `min 41`) came back green once its
`/⏰ renews /` detector was corrected to `/⏰ Renews /`, confirming it was
the detector and not the band. Fail-first evidence here is the real-file
before/after (279 / 189 / 81 / 18 → 0 each), not a fixture.

**Flagged, not changed:** 1,686 of 2,175 High rows state no renewal date at
all and simply carry no renewal clause. A "no renewal date on file" filler
would cost words on 77% of rows to say nothing, so absent stays absent —
flag if Jack wants it stated explicitly.

### CSP Scanner: the Notes line carries the licence count and partner pain

Per Jack, asking for the CSP note to move the same way the Main Scanner's
matched snippet just did: *"i want it to be known if there is a partner if
there is a pain with them or purchasing direct to microsoft the licensing
count and a value if there is one and renewal date if there is one or
interest in a partner"*, and *"keep under 30 words total less is better
straight forward"*.

Four of those six the line already carried. The two new ones are the
**licence count** and **pain with the partner they already have**, and
both had to be read out of the seller notes — this export has thirteen
columns and neither is one of them.

**One cap, not two.** `CSP_NOTE_MAX_WORDS` 20 → **30**, and
`CSP_NOTE_MAX_WORDS_ASK` collapses onto it. The ask row only ever needed
its own larger budget because 20 was too tight to finish a thought; 30 is
not. Measured after, on the real 9,265-row file: **median 15 words, p90
22, max 30, zero rows over cap.**

```
Renewed ~end of September · $102k · 300 seats on Dynamics 365 · via partner: Folio3 · annual new, paid upfront · 29d cold · (62)
⚑ Wants partner (3 Mar): Not strongly attached to GoDaddy and are open… · $2k · 15 seats on Copilot, Azure, Dynamics 365 · via partner: Eide (switching partners) · month-to-month · 61d cold · (43)
```

**The licence count folds into the deal clause** — `$504k · 285 seats on
Copilot, M365 E5` — because value, count and subject are one fact: the
size of the opportunity. 344 of 2,169 High rows carry one. Every guard on
it is a real row that printed a wrong number first:

| Guard | The row that forced it |
|---|---|
| A **bare 365** is masked | All 6 rows printing "365 seats" were the product — "their 365 subscription", "base 365 licenses", "Windows 365 licenses". **None** was a headcount. |
| A count needs **whitespace in front** | `SKU: AAM?56823 Users: 20` printed **56,823 seats**; the true answer is 20. |
| `CSP_MAX_SEATS` = 100,000 | The only two values above it were free-tier ceilings — "Microsoft Fabric (Free): 1,000,000 licenses" — which nobody buys. p99 of the real file is 9,000. |

This engine keeps its **own** product mask rather than importing the Main
Scanner's, because the three engines never import each other. Note it
reaches a *different* verdict on a bare 365 than Main does, deliberately:
Main left it alone on the grounds that masking would suppress a real
365-seat lead, and on this file the evidence is unanimous the other way.

**Partner pain rides ON the lane**, not as its own clause — `via partner:
Executech (unhappy with them)` is one fact, and splitting it spends a
separator to say less. It is null on 99.3% of rows and simply absent
there.

**It is bound to the partner, never merely near one, and that distinction
is the whole rule.** A proximity version (a pain word within ±90 chars of
a partner noun) matched **327** real rows — and roughly six in ten were
`"Customer still unresponsive"`, the seller failing to reach the
**prospect**, which is the opposite party and the opposite meaning. These
notes are dense enough that a partner noun sits near almost everything.
The bound form matches **62 (0.7%)**, and that rarity is the point: it
shows only when it is real.

Three further guards, each from a real row: Microsoft's own positioning
boilerplate (*"rather than selling products or replacing existing
partners"*), a negated intent (*"not replacing the partner"*, *"happy with
their current partner"*), and dissatisfaction with a **product** rather
than a partner (*"dissatisfied with their current ERP system"*). The
proper-name form is deliberately **case-sensitive with no `/i`** — under
`/i` the `[A-Z]` class matches anything, which is exactly how
*"dissatisfied with it"* got in on the first pass. Up to three words may
sit between the verb and the noun, because a real row reads *"dissatisfied
with their current Microsoft partner (UDT)"*; the object still has to be a
partner noun, which is what keeps the ERP case out however short the gap.

**One more defect fixed in the same pass:** `via partner: partner` shipped
on **75 real rows** — the column literally holds the word "partner". A
placeholder is not a name, so it now reads as no name at all.

**Verification.** 33 suites / **1,432 checks** (`csp-notes` 72 → 97, all
25 new ones being the guards above, half of them negative cases).
Documentation's Notes-line table was re-derived for six clauses and one
cap; the `docs` locator moved with the wording it describes, since that
clause genuinely now says more.

**Flagged, not changed:** one of twelve sampled pain rows is still the
seller's own framing (*"leaving partner support as an optional
implementation path"*) rather than customer pain. At 62 rows that is
diminishing returns, not a defect.

### Main Scanner: the Notes line is a CALL BRIEF, not a quote

Per Jack, over one thread: *"this is how main scanner notes should come
from now on highlevel what its about and a high level or two pain point
questions or how its handled today or would like it to be"*, scoped
*"this is the notes output just for the main scanner"* and *"so this helps
the reps including myself when calling these contacts"* — then the target
line verbatim:

> **Runs O365 and M365. Microsoft is already pitching them an Azure Virtual
> Desktop workload. Ask how Azure is managed today, internal IT or an
> external partner, and where the pain is.**

Three clauses: what they run, where they are going / who handles it, then
the ask. **Main Scanner only** — `smcLead.ts` and `cspRenewal.ts` are
untouched and the `isolation` suite still passes 26/26.

**The measurement that forced the design.** Across 1,674 rows of Jack's
five real Main files (742 Strong Signal), only **14 rows name the platform
they run today** and **8 carry pain language**. A brief that leads with
pain would be inventing it on 99% of rows — the exact defect class already
fixed twice here (`isDerivedSummary`, `REVERSAL_RE`). So facts are stated
where the row gives them and **asked for where it does not**, and
everything after "Ask" is visibly a question we pose, never something the
lead said.

**Clause 1 — what they run.** `Runs Microsoft 365 Copilot (442 seats) and
Microsoft 365 E5 (442 seats).` The SKUs in the row's own wording, capped at
three (past that it is a licence inventory — the judgement `SKU_CHIPS_SHOWN`
already makes). A count rides **only on the SKU that stated it**, never the
row's best number. A Dynamics row keeps its own shape — `25 seats on
Dynamics 365 Business Central.` — because a Dynamics lead is evaluating it,
not running it.

**Clause 2 — direction, out of the Product Area column.** This is where
*"indicate who handles it do they go direct or do they have a partner"*
comes from. `msp_primaryproductcodename` is filled on 655 of 742 Strong
Signal rows and, measured, holds **three different kinds of value**:

| Product Area holds | rows | the clause |
|---|---|---|
| a Microsoft product (M365, Azure, Power BI, Intune…) | 460 | `Microsoft is already pitching them Azure.` |
| Microsoft itself ("Microsoft Corporation", "Direct") | 66 | `Goes direct with Microsoft.` |
| another company (Sentinel Technologies, Netwize, CDW…) | 129 | `Partner on record: Netwize.` |
| blank | 87 | — |

The third reading is **corroborated, not assumed**: 64 of those 129 rows
also use partner/reseller/CSP wording in their own Comments, against 52 of
460 on the product-valued rows — 50% against 11%.

Four guards, each written against a real row in the data: a bare account
number ("4518215") says nothing and is dropped; **the customer's own name is
never reported as their partner** (a Datadog contact on a @datadoghq.com
address carries Product Area "Datadog"); "Microsoft direct" is direct, not a
partner; and a direction that merely restates the clause before it is
dropped (M365 / O365 / Office 365 / Microsoft 365 fold to one token for that
test, or a row running "Microsoft 365 Business Standard" reads "pitching
them M365").

**Clause 3 — the ask, by area.** Per Jack: Licensing → *"how they manage it
today, direct or through a partner"*; Dynamics → *"ever looked at the
platform, what they run today, where it falls short"*; Azure → *"how it is
managed today, internal IT or an external partner"*; plus *"licensing stores
with m365 so thats there"*, *"dynamics is its own"* and *"if its general it
or m365/azure go with the azure"*.

**The Dynamics ask names the pain in Jack's own words.** He corrected the
first wording directly — *"not where it falls short but what the high level
pain points are"* — so that area now ends `…and what the high level pain
points are`, where licensing and Azure keep the terser `…and where the pain
is`. Two clauses take "and", three take a comma list: without that rule,
dropping the pain clause on a row that already stated its pain left
`"…Dynamics before, what they run today."`

**The area follows where they are GOING, not what they run** — in Jack's own
target line the lead runs O365 and M365 and the ask is still the Azure one.
So an Azure-flavoured direction takes the Azure ask; otherwise a named SKU
makes it licensing; otherwise general IT, which Jack's rule also sends to
Azure. Real split: 299 Dynamics / 280 licensing / 151 Azure / 12 reversal,
**0 rows with no ask**.

Every ask closes on *"and where the pain is"* (440 rows) **except** where the
row already stated its pain — asking for what we were just told wastes one
of only two questions, the same reason the Dynamics ask drops "what they run
today" once an incumbent is known. The Dynamics no-incumbent ask never
appends it either: "where it falls short" **is** that area's pain probe, and
two "and where …" clauses in one sentence read as a template.

**A lead that said no must not read as a live deal.** `SUBSTANTIVE_REVERSAL_RE`
replaces the forward-looking ask with `Row reverses: "staying on sap". Ask
what changed and what would reopen it.` It searches the **whole row** (a
verdict is usually written in a later sentence than the product it
reverses), quotes the clause the verdict lives in rather than the evaluation
it replaced, and cuts an over-long clause **from the verdict**, not the
front — front-truncation quoted the evaluating half and dropped the verdict,
precisely the lie the original truncation guard existed to stop. It also
requires a substantive verb, so a complaint carrying a bare "but" ("…but the
current setup is far from meeting their requirements") is not reported as a
dead deal.

**Four defects found by reading the real output, not the code:**
- A **product name was being clipped**: `DYNAMICS_PRODUCT_RE` run only over
  the hit's ±70 window turned "Dynamics 365 Business Central" into
  "Dynamics 365". `longestDynamicsProduct` now searches the window **and**
  the whole row, longest form wins — the same rule the SKU chips follow.
- A **bare "Sales" is a CRM form label**, not a product: "Sales Stage:
  Qualify" rendered "15 seats on Sales". Generic module words now require a
  Dynamics/D365 prefix; unambiguous modules (Business Central, F&O, Supply
  Chain) still match bare.
- A **stated count was dropped on rows naming no SKU**: "Looking to move
  from Google Workspace to Microsoft 365 for 120 users" has no catalogue
  SKU, so the licensing engine never ran and the 120 vanished, against
  Jack's *"if theres a user count do attach that and keep it in the notes"*.
  `seatsStatedInRow` reads it off the hit's own matched context through the
  same `maskAll`/`extractCountNear` path, so "Microsoft 365" can never
  become 365 seats and a bare number without "users"/"seats"/"licenses"
  beside it is not a count — which is also what keeps a **phone number, a
  ticket id and an opportunity reference** out (all three asserted). It
  renders `120 seats stated.` and deliberately does **not** name a product:
  the row stated a count and named no SKU, so joining them would assert
  something the row never wrote.
- A **pain phrase was quoted mid-word**: `manual\s+\w+` rendered "manual
  double-entry" as `Flagged "manual double"`.

**Classification is provably untouched.** The brief writes `notesSummary`
and nothing else; the diff inside `scanRowUnified` is that one assignment.
Verified rather than asserted: tier, category, priority band, score and DQ
reasons fingerprinted across all **1,674 real rows against HEAD — byte
identical**. Length: median 156 chars, p90 198, max 262.

**Flagged, NOT changed.** `countWrittenBeside` is nearest-wins, so on "Visio
for the design team, SharePoint 300 users" the 300 attaches to SharePoint
and the clause reads `Runs Visio and SharePoint (300 seats).` That is the
known, already-documented limitation of per-product count pinning, not new
here.

32 suites / **1,366 checks** (`snippet-truth` 53 → 78). The traceability
assertion was **re-pointed, not loosened**: the brief is constructed prose,
so a whole-string substring test was the wrong question. `factsTraceable`
now walks every clause the brief can emit and checks that each **product
name and seat count attributed to the row** appears in it, while the
scaffolding and the engine's own category labels are excluded as visibly
ours. Verified live in a browser against the production build.

## Sequence Scanner (Leads tab)

Per Jack: "build a tool here to check sequences i can select them and which
i want to compare," then "build it as a new tab under leads section
'Sequence Scanner'," and "make sure they have clean leads no meetings
booked are in there no not interested call back scheduled are properly
dated and noted." The hand audits run across Jack/Carly M365 and Dynamics
sequences, made repeatable with one click.

- **Where:** sidebar Leads, Sequence Scanner (`view === "cleaner"`).
  `components/SequenceCleaner.tsx` plus `lib/apolloSequences.ts`. No new
  IndexedDB store; nothing is persisted locally.
- **Flow:** Load sequences (`emailer_campaigns_search`), tick any number,
  Run check. It reads every active/paused member (`contacts_search` by
  sequence, including every prior `contact_campaign_statuses` entry), each
  member company's calls (`phone_calls_search` by `account_id`, so a
  colleague's call counts) and each sequence's replied messages.
- **Flags per lead:** Meeting Booked/Qualified on any call; reached (Info
  Requested, Not interested, Do Not Contact, or a conversation note); a
  company call of 240s+; stage Not Interested; replied; finished-but-
  active ("zombie"); **finished another sequence before** (count, names,
  dates, reason); **call back not dated** (a Call Back Scheduled outcome
  whose note has no weekday, date, relative day or time, `CALLBACK_WHEN_RE`);
  same person in 2+ ticked sequences; same company twice; wrong product
  line by NOTES (never the product-line tag). Call Back Scheduled itself is
  info, never a removal.
- **Company check panel:** one row per (sequence, company) with 2+ active
  contacts, per Jack's "not more than 1 contact from a company added to
  each."
- **Writes, Sequence Scanner only (Jack, 2026-11-20):** "click a button to
  fully remove a lead from a sequence and if the same lead or same company
  has two leads under two different sequences i can choose between which to
  remove and which to leave or merge them". Approved: three Apollo writes,
  this tab only, each behind a confirm naming the contacts:
  `emailer_campaigns_remove_or_stop_contact_ids` (mode remove),
  `duplicate_contacts_merge`, `contacts_update` (the Notes field only).
  `SEQUENCE_SCANNER_WRITE_TOOLS` / `getSequenceScannerMcp()` in
  `lib/apolloEnrich.ts`; every other caller uses `getMcp()`, which still
  refuses all writes. Enrolling (`add_contact_ids`), creating, sending and
  task tools stay blocked even here; `moveToSequence` is unreachable.
  The live link's grant must list those three tools.
- **Layout:** after a run the picker folds to one "Checked: …" line;
  tiles; tabs Flagged / Duplicates / Same company / All leads. Each row has
  a Remove button; the bulk bar removes or exports the ticked rows. Flags
  show the worst one, the rest behind "+N more".
- **Duplicates** (`findDuplicates`): two DIFFERENT Apollo contacts are the
  same person when the email matches (confirmed, any company; shared inboxes
  never count), or a phone matches at the same company, or the first names
  match at the same company and one has no last name (or both full names
  match). Per Jack: "first name v full name plus phone number and email
  email can confirm it with the highest success". Each group shows the
  contacts side by side (name, title, email, phone, sequence + step, calls,
  note); pick which to keep (default: full name, then more calls, a note,
  an email), pick which note to keep when they differ (or both, joined),
  then Merge (Apollo's merge: kept contact gains the others' sequences,
  calls and history; the duplicates are deleted; a CRM-sync warning shows
  when either side has a HubSpot/Salesforce id) or remove the other from its
  sequence. "Not the same person" hides the group. The same Apollo contact
  in two sequences gets "Keep here, remove from the rest". Only contacts
  active in the checked sequences are compared.
- **Same company:** every company with 2+ people across the checked
  sequences, with "Keep only this one" / "Remove" per contact.
- **Honest scope:** meetings and deals come from Apollo call outcomes only;
  Echo/HubSpot aren't connected to the page, and it says so on screen.
  Trellus-logged calls report 0s duration, so the 240s rule only catches
  calls logged with a real duration.
- **Verified:** `sequence-cleaner.cjs` (30, mocked Apollo: one-click
  remove, first-name-only and same-email duplicates, merge keeps the full
  name and writes the picked note, nothing is ever enrolled);
  `apollo-read-only.cjs` (37: the scanner handle allows exactly the three
  writes, the normal handle still blocks them).

### 2026-11-20: live Apollo sync, the six sequences, Prompts tab, finish what slipped through

- **Live sync (Home, "Where every lead stands in Apollo").** Per Jack:
  "running this live … every 24 hours" and "work around the 400 limit".
  `runLiveSync` (`App.tsx`) calls `pullTeamUploads({sinceUpdated})`:
  contacts newest-UPDATED first, 100 per call, stopping at the last sync, so
  it reads only what changed (first run: the last `DEFAULT_PULL_MONTHS`).
  Each contact read also refreshes the stored lead with the same email
  (`applyRosterToLeads`: its sequences replace an older `lead.apollo`), so an
  old per-lead check can't outrank newer data. Interval: 15 min / 1 h / 24 h
  (default) / off, localStorage `apolloAutoSync`; last run
  `apolloLastSyncAt`. Runs on open when due, then checks once a minute while
  the page is open. Stops retrying after an error until "Sync now". Not
  second-by-second: Apollo has no push. Suites with a mocked Apollo set
  `apolloAutoSync` off.
- **The six sequences.** Per Jack: "jack has three carly has three thats it
  going forward": `MAIN_SEQUENCES` = Jack M365, Carly M365, Jacks Dynamics,
  Carly Dynamics, Jack Main Recycled, Carly Main Recycled (exact Apollo
  names). Sequence Scanner lists only these (a "Show all" toggle shows the
  rest, e.g. "IT Directors Indiana", which Jack asked to drop); Recycle uses
  only these; Reps, All leads and the list compare rank by them.
- **Archive → Prompts** (`components/EmailPrompts.tsx`, `lib/emailPrompts.ts`,
  store `emailPrompts`, `DB_VERSION` 24→25, in the backup). Per Jack: save
  email prompts, "see what works better what doesnt", with subject, system
  and user prompt, "attach to which product area or sequence". Fields: name,
  product area, sequence (the six, or typed), step, subject, system prompt,
  user prompt, verdict (Works / Testing / Doesn't work / Retired), sent,
  open %, reply %, meetings (typed in; blank = unknown), notes. Filters by
  area, sequence, verdict; Copy makes a new Testing variant. Suite
  `prompts-live` (9).
- **Prompts seeded from Apollo.** Per Jack: "save the prompts with sequences
  already existing from apollo today", "word for word make no changes",
  "store by dynamics, m365 etc". `lib/emailPromptSeeds.ts` holds the 14
  auto-email touches live on 2026-11-20 in the six sequences (A/B variants
  separate), generated by script from `apollo_emailer_campaigns_show`
  (`prompt_template.system_instructions` / `.instructions`, template
  subject); never hand-edit it. `loadEmailPrompts` adds any seed not stored
  yet, never overwrites an edited one, and a deleted seed stays deleted
  (localStorage `promptSeedsDismissed`). New verdict "Live in Apollo"; the
  list is grouped by product area (Dynamics 365, M365 / Azure, …). Pushing an
  edited prompt back to Apollo is NOT built (it would need
  `apollo_sequences_update`, a write to live templates; Jack's call).
- **Sequence Scanner: finish what slipped through.** Per Jack: catch active
  leads that are "not interested pending review meeting booked or call back
  rescheduled and finishes that contact". `finishReasonOf`: the lead's own
  calls landed Meeting Booked, Qualified/Pending Review, Not interested, Do
  Not Contact or Call Back Scheduled (or stage Not Interested). A red banner
  counts them; "Finish all N" (confirm) calls
  `emailer_campaigns_remove_or_stop_contact_ids` in **stop** mode with the
  outcome as `stop_reason`, so Apollo keeps why. `sequence-cleaner` 45.

### 2026-11-20: Finished vs active, info requested ends, Apollo rules page

- **Sequence Scanner → Finished tab.** Per Jack: "distinguish between active
  leads in sequences and finished … a disposition pushed it through to the
  end like pending review or meeting booked or not interested … or went
  through all steps". `fetchMembers` now also returns finished members (same
  pages, no extra reads); `classifyFinished` sorts them by Apollo's
  `inactive_reason` (`finishKindOf`): **Finished by disposition** (talked on
  phone, appointment, interested…), with the outcome named from that lead's
  own calls; **Went through all steps** (completed last step); **Ended
  another way** (replied, unsubscribed, bounced, manual). Tiles filter,
  plus a disposition dropdown and CSV. "All leads" tab renamed "Active".
- **Info Requested ends the sequence.** Per Jack: "we will reach out that
  way". Added to `FINISH_OUTCOMES`, so it is in the slipped-through sweep.
- **Archive → Apollo rules** (`components/ApolloRules.tsx`,
  `lib/apolloRules.ts`). Per Jack: "the rules of dispositions that are in
  apollo and the triggers and everything stored here". A snapshot read on
  2026-11-20: every call disposition (id, reached / not, calls logged, what
  Apollo was seen doing, what the Vault does), the six sequences' steps and
  automation settings (finish on reply / interested, OOO pause, reply wait,
  same-company delay, excluded account stages, daily cap), contact stages,
  and the Vault's own rules. Apollo's per-disposition automations aren't
  readable through the connector, so "In Apollo" is observed behaviour and
  says so. Re-read and regenerate when the setup changes. Suite
  `apollo-rules-live` (6); `sequence-cleaner` 49.

### 2026-11-20: Apollo ignores account_id on call search — fixed

Found while building the recycle lists: `phone_calls_search` ignores
`account_id` and returns the whole team's calls (a made-up account id
returned all 39,655). Sequence Scanner fetched calls per account, so every
lead's history, meeting/reached flags and the 4-minute-call flag were read
from the team's latest 100 calls, not the lead's own. Now
`fetchContactCalls` (`lib/apolloSequences.ts`) asks per contact (honoured,
and filtered client-side as well) and groups by company, so a colleague's
call still counts **when that colleague is among the people checked**
(said on screen). The suite's mock now ignores `account_id` the way Apollo
does, so the old path would fail it. `lib/apolloLive.ts` already searched
by contact and is unaffected.

### 2026-11-20: Sequence Scanner Recycle tab (scanner-platform-v29)

Per Jack: "a button in sequence scanner so i can click refresh and push to
recycled sequences last 30 days or whatever i set the timeframe to".
- Sequence Scanner has two modes: Check sequences / **Recycle**. Each row
  is "Finished in [any sequence] push to [any sequence, recycled ones
  listed first]", per Jack: "select the recycled sequence it pushes to"
  (e.g. finished Jacks Dynamics → Jack Main Recycled). Rows default to each
  recycled sequence paired with its owner's M365/Main one; "+ Add a row"
  adds more,
  a timeframe in days (default 30, saved in localStorage `recycleDays`) and
  ↻ Refresh.
- `findRecycleCandidates` (`lib/apolloSequences.ts`): everyone who finished
  the source within the timeframe, minus: active/paused in any sequence,
  already in a recycled sequence, ended early (reply, bounce, unsubscribe,
  interest, manual stop), unsubscribed, bad email, stage Not Interested, a
  deal, replied, a call outcome of Meeting Booked / Qualified / Info
  Requested / Not interested / DNC / Call Back / Wrong Number, a 4+ minute
  call at the company, a conversation note. Left-out leads are listed with
  their reason. Kept leads are Ready once `RECYCLE_REST_BUSINESS_DAYS` (4)
  business days have passed since they finished (Carly Main Recycled's own
  description), else "From <date>".
- "Push N to <recycled>" asks first (count, sender mailbox defaulting to
  the sequence owner's, active, real emails go out) and calls
  `emailer_campaigns_add_contact_ids` with only "finished in another
  sequence" waived. `emailer_campaigns_add_contact_ids` joined
  `SEQUENCE_SCANNER_WRITE_TOOLS` (now four); every other screen still
  refuses writes.
- Suite `sequence-cleaner` 30 → 38.

### 2026-11-20: All leads simplified (scanner-platform-v29)

Per Jack: "all leads chart should look more similar to the main scanner
chart" and "at a high level i just need to be able to check where the lead
stands its product line here from which batch the email the first and last
name under one column title is it strong signal bad lead or needs review".
- Default columns: **Name & email** (full name, copy button, email under
  it, a small ✓ when the email is green-lit) · Title · Company · Signal ·
  Product line · **Batch** (newest CSV, its month, "in N files") · **Where it
  stands** (the same four answers as the filter, as a coloured pill).
  First name, Last name, Month, Seen in, Apollo, Meetings and Scanned note
  are hidden once for everyone (`allLeadsColsSimple1`); Customize brings
  any back. The email-lane pill beside the company is gone.
- Rows are roomier and two-line like the Main Scanner (`.leads-grid`).
- Filters are one card: search + grade, Where it stands, "Narrow to"
  (product line, Dynamics view, contacted, scanner, file), Batch month
  (month/quarter chips, range). Same controls and counts as before.
- "Ask for leads" folds behind a button (`details.ask-fold`).

### 2026-11-20: Sequence Scanner Fresh check (scanner-platform-v29)

Per Jack: "scan a sequence see if leads like that not interested or have
clear next steps or spoken with are made aware to be removed".
- New first tab after a run, **Fresh check** (`FreshCheck`,
  SequenceCleaner.tsx; `freshGroupOf` / `FRESH_GROUP_META`,
  `lib/apolloSequences.ts`). Each active lead lands in one group, strongest
  first: **Had a meeting** (Meeting Booked / Qualified call, stage Meeting
  Logged) → **Not interested** (Not interested / DNC call, stage Not
  Interested, email unsubscribed) → **Spoken with / next steps set** (Info
  Requested, Call Back Scheduled, 4+ min call, conversation note, reply,
  stage Review + Email, "talked on phone" / replied / interested in an
  earlier sequence) → **Been through a sequence before** (finished another
  one, or this one, unreached; kept) → **Fresh**.
- The top line says how many should come out; "Remove all N", per-group
  Remove and Remove ticked all use the existing remove confirm that names
  everyone. Removes only from the sequence each lead is in.
- `fetchMembers` now also reads `email_unsubscribed`.
- Live link: Remove needs the remove tool in the page's grant (taken out
  in Version 102 so the page would load).
- `sequence-cleaner` 49 → 61.

### 2026-11-22: Power Platform product line; Dynamics 5th tab; M365 tabs merged (scanner-platform-v29)

Per Jack: "make power apps its own category pull it away from dynamics
unless it says dynamics in the note store it under dynamics but a new
category so i can keep it seperated", then (via questions) whole Power
Platform, a 3rd product line, and "better filter azure document
intelligence and migrations so merge those three as one".
- **Power Platform product line** (`CategoryKey`/`BucketKey`
  `powerPlatform`, label "Power Platform", own chip, download file,
  Library file and All leads product line). Wording: `POWER_PLATFORM_RE`
  (Power Apps, Power Automate, Power Pages, Power Platform, Dataverse,
  Common Data Service; Power BI stays M365 / Azure). A row that would be
  Dynamics 365 moves to Power Platform when its note names that wording
  and never says Dynamics (`DYNAMICS_NAMED_RE`: Dynamics, D365, Business
  Central, F&O, Navision, Great Plains, Axapta). The match and every
  grading rule are still the Dynamics ones (`dynLike` in `scanRowUnified`),
  so grades are unchanged; the note keeps the Dynamics brief shape.
  Smart rules / Ask for leads gained product `power`; the Refresher builds
  Fresh / Backlog / Re-engage Power Platform lists; routing sends Power
  Platform leads with Dynamics (as before).
- **Dynamics 365 has five view tabs**: All, Business Central / ERP,
  Sales / CRM / Customer Service, **Power Platform**, Everything else
  (`DynamicsTab` "power"; `isPowerPlatform` on ScanResult / ResultRow,
  `__isPowerPlatform` on StoredRow, `dynamicsView: "power"` on
  StoredLead). Order in `dynamicsTabOfText`: F&O → other; BC named → bc;
  supply chain → other; Power Platform → power; ERP / back office → bc;
  rest → sales. Power words left `DYNAMICS_BACK_OFFICE_RE`. Same tabs in
  the Scanner, Lead Library files and the All leads Dynamics filter.
- **M365 / Azure has three view tabs**: All, **Migrations & Document
  Intelligence** (Google → Microsoft + other migrations + Azure Document
  Intelligence, `isDocumentIntelligence` / `__isDocumentIntelligence`),
  Everything else. `M365SubView` is now `"migration" | "other"`. The
  ★ Google top-priority pin is unchanged.
- `NOTE_RULES_VERSION` = `2026-11-22-power-platform`, so stored Main
  leads with a saved CSV row re-file on next open (hand-moved grades kept).
  Library rows filed before this read as not Power Platform / not Document
  Intelligence until re-scanned.

### 2026-11-22: Never-reached email list; Main Scanner table re-cut (scanner-platform-v29)

- **All leads → "📬 Never-reached email list"** (per Jack: pull leads
  "never able to be contacted" from a selection / month / quarter / year /
  all time into an auto list "for regular email cycles every month"). One
  click saves a SMART list (re-runs as Apollo data changes) with a 30-day
  cycle, tags `email cycle`, `never reached`. Rule: `contact:
  "triedNotReached"` (`lib/smartRules.ts`): called, emailed or sequenced,
  but no conversation / reply / meeting / not interested / DNC, not active
  in a sequence, no deal on file. Ticked rows → `keys`; else the period
  (`periods`, month / quarter / year), grade, product line and scanner, and
  `keys` too when any other filter is on. All leads' period strip gained
  **Year**.
- **Main Scanner table** (per Jack: "i dont want deteced … we just need
  product line … dispostion should only exist for live connection"): the
  Detected column is gone; the product line cell names its type (Dynamics
  tab, M365 migrations tab, Dynamics seat count) and carries the ★ pin,
  DUPLICATE, Personal Prospect and DQ reasons. Notes column is wider and
  shows 5 lines. The manual disposition dropdown, undo, note and bulk
  disposition are removed; the column is **Apollo disposition**: a live,
  read-only check per row (⟳) or for ticked / all shown rows (up to 400),
  showing the most recent call outcome, its date, call count and the
  active/ended sequence. Results live for this scan only.

### 2026-11-22: Home trimmed to the work queue (scanner-platform-v29)

Per Jack: "redo the hompage bunch is unecesarry"; he kept only the work
queue numbers. Home (`components/Overview.tsx`) is the greeting line (date,
lead count, Apollo sync age), Upload leads / All leads, and four tiles:
Strong signal · never contacted, tried, not reached, In a sequence now,
Ready to recycle; each clicks through. The Apollo panel, filters bar,
other tiles, every chart and the Customize button are off Home
(`HOME_KEEP`); the code stays, and the same data is still in All leads,
Recycle and the Sequence Scanner.

## Roadmap — long-term direction, not a build queue

Jack's own words, captured so they don't get re-derived or lost: this tool
is meant to slowly grow into a lighter-weight, self-hosted alternative to
Apollo, scoped strictly to Jack's own sequenced outbound work (calling,
emailing, outreach) — not a general sales platform. Nothing below is
scheduled or approved for building yet; treat it as direction, not a task
list. Build toward it opportunistically (e.g. lean field/data-model choices
that don't foreclose these paths), but don't start any of it without Jack
explicitly asking, since each item is a real architecture and access-model
decision in its own right (several would also require a real backend and
break the "local-only, no shared backend" constraint in Access & ownership
above — that tradeoff needs Jack's explicit sign-off when the time comes).

**Status checklist**: ["End State Blueprint"](https://claude.ai/code/artifact/2c005df6-75cd-4422-8b94-9ca2c247311d)
(published artifact) — a nine-pillar checkpoint of what's shipped vs. still
ahead (Detection Engine/Scanner/Lead Library/History/Engage all shipped;
Access & Identity and Enrichment partially shipped by design; the Outbound
Engine researched but not built; two rebuild-parity gaps — the legacy
Playwright suite never run against `app/`, and the Chrome extension/
standalone-offline build outputs never reproduced from it — still open).
Re-generate/update this doc when a full status check is asked for again,
rather than trusting memory of it.

- Pull Apollo.io company/contact data into the app directly (API tie-in),
  instead of only ever importing a CSV export of it.
- Detect Teams meetings booked and auto-label/cross out the matching lead as
  "intro booked" — ties into the disposition/status tracking Jack's asked
  for (meeting booked / not interested / no contact yet / other, with a free
  -text note).
- A power dialer, eventually a 2x parallel dialer, hooked up to VOIP or
  Teams phone numbers.
- **Sequenced outbound task management — Phase 1 shipped**, see "Native
  Sequences" below. Research doc: ["Sequence UX Teardown"](https://claude.ai/code/artifact/b6dec613-1643-4f5a-a8d1-8d04872558c5)
  (published artifact) — a HubSpot-vs-Apollo comparison of their Sequences/
  Engage UI and underlying data model (step types, wait-time/schedule
  config, enrollment + auto-pause rules, dialer mechanics, reporting),
  including real sequence/task shapes pulled live from Apollo's own API,
  plus the phased build plan this followed (Phase 1: task/call-only
  sequencing reusing existing Task/Contact data, no email step — done;
  Phase 2: real email/LinkedIn sending once SendGrid/a LinkedIn API land;
  Phase 3: power dialer). Still ahead: pulling real Apollo sequence/call-
  outcome data in as its own separate track (see "Apollo sequences
  investigation" above — blocked on reauthorizing the connector).
- User accounts/login policies as a real precursor to any of the above
  (today's single shared password gate, per Access & ownership, isn't that).
- SendGrid tie-in for sending + monitoring outbound email, and a view of
  emails actually sent per lead. The sender-identity scaffolding (which
  account a sequence should send from) is built — see "Email sending
  accounts" above — but no backend relay exists yet to hold a real
  SendGrid API key or make an actual send call; that's still this item.
- Filtering/segmenting companies by size, industry, etc. — richer company-
  level data than what a lead CSV export alone carries today (Jack's named
  fields so far: estimated employees, industry, website).
- A LinkedIn integration — surfaced alongside the company-profile fields
  above, no scope defined yet (enrichment? profile links per contact?).
- **Timeline-based non-contacted filtering + auto-updating outreach state,
  feeding into sequences.** Per Jack, verbatim intent: be able to filter
  down to every lead not yet contacted within a chosen time window (e.g.
  "everyone untouched in the past N months"), and always have an
  at-a-glance read per lead of whether they've been contacted, how many
  calls, how many emails, what the last conversation was and where it
  stands — with that state able to auto-update over time (e.g. "no contact
  in 30 days" surfacing itself without a manual check) and eventually
  feeding a lead straight into a fully built outbound sequence. This is
  the connective layer between outreach tracking (`Contact.callCount`/
  `emailCount`/`outreachStatus`, already shipped) and the still-unbuilt
  power dialer/sequenced task management items above — a date-based
  "last contacted"/staleness field and a real filter UI for it are the
  most likely first slice, but not scoped or approved yet.

## Working style

- Don't ask permission for routine implementation choices; do ask before any
  decision that's actually a product decision in disguise (changing what
  counts as a duplicate, widening data sharing, adding a network dependency,
  changing what "Strong Signal" means, anything touching Access & ownership
  above).
- Tight, scannable answers. Jack reads fast and wants the bottom line first.
- When you finish a slice of the rebuild, run the relevant legacy Playwright
  tests (pointed at whichever build is currently under test) before calling
  it done — "it compiles" is not the bar, "it matches the legacy behavior"
  is.
- **DO NOT PUBLISH ARTIFACTS AT ALL. THE REPO IS THE ONLY DELIVERY.**
  Standing instruction from Jack, hardened 2026-10-02 after a publish
  attempt was declined: *"PUSH HERE ONLY THIS CLAUDE SESSION ONLY / STOP
  PUSHING TO EXTERNAL ARTIFICATS THIS IS ALL I WANT TO BUILD AND EDIT."*
  This supersedes the earlier, narrower 2026-09-23 rule ("we do not need to
  update to the live artifacts going forward for now i will make this live
  eventually"), which only covered the LIVE artifact and let a *new* one
  look like a legitimate workaround. It is not one.
  - **"Push" from Jack means `git push`**, never a republish. When he says
    push, build, run the suites, commit and push the branch — that is the
    whole deliverable, and it is done when the branch is on origin.
  - Do not publish to the live artifact, do not publish a preview/second
    artifact as a way to let him "try it," and do not offer either as an
    option. The last version he published himself is **V40**; everything
    after that lives in the repo only, and he promotes it himself if and
    when he wants to.
  - **A request to use/see the platform is not permission to publish.**
    "i need to use the platform," "not live here," "make it cleaner" and
    similar are reports about the build, not publish instructions. Answer
    them in the repo (fix the code, rebuild, push) and hand him the local
    bundle path — `wired-cio-lead-scanner-app.html` at the repo root, a
    self-contained single file he can open directly.
  - Only lift this if Jack says, in that turn and in his own words, to
    publish. An older instruction anywhere in this file is never
    permission.
  - **Reaffirmed 2026-10-13**, after a brief "PUBLISH HERE" stretch: Jack
    declined the next republish and said *"make the updates here no where
    else."* Updates land in this repo (commit + push to the working branch)
    and nowhere else — no artifact publishes, no republishing the live link.
- When Jack says **"CRM"** on its own, that means: pull up the platform —
  rebuild if there are uncommitted changes, and point him at the repo-root
  bundle. Treat it the same as "open the platform," just shorter.
  **Publishing is NOT part of this** — see the rule directly above.
- **Reference only, NOT permission — if Jack ever does reverse the rule
  above:** every republish must pass the FULL capabilities object, every
  time. `capabilities` is a full-set declaration; whatever isn't restated
  is silently revoked. This app needs both `downloads: true` (CSV exports —
  Scanner's Final Downloads, Library's per-file downloads, History's
  per-entry downloads, the audit trail export — all route through
  `saveViaClaudeDownloads` in `lib/csv.ts`, a total no-op without it) and
  `mcp: {servers: [{server: "Apollo.io", tools: ["apollo_people_match",
  "apollo_people_bulk_match", "apollo_organizations_enrich",
  "apollo_organizations_bulk_enrich"]}]}` (Contacts' "Enrich via Apollo"/
  Profile Agent, and Scanner's upload-time company enrichment) — **four**
  tools; the live V40 declaration carries `apollo_organizations_bulk_enrich`
  as well, which an earlier copy of this note omitted. **Bug that already
  happened once**: a republish that only passed `{mcp: {...}}` silently
  dropped `downloads`, breaking every CSV download in the deployed Artifact
  with no error shown anywhere — Jack had to report it as "download
  function broke."
- **Before implementing any change/add-on/feedback that edits the platform,
  rewrite the request as a short solution-design proposal and get Jack's
  explicit approve/tweak/disapprove first** — per his own standing
  instruction. The proposal states: what will actually change (files/
  components/data model), what won't, and any product decision it implies
  (new duplicate/dedup rule, new nav/IA change, renaming something already
  shipped, anything that could conflict with a feature already in place).
  Skip this only for a true one-liner with no ambiguity (a typo fix, a copy
  tweak) — anything that adds a data field, a new view, a new IndexedDB
  store, or touches more than one component goes through the proposal step.
  This replaces jumping straight to implementation for those cases; the
  "don't ask permission for routine implementation choices" rule above
  still governs judgment calls made *while building* an already-approved
  proposal.
- When Jack says **"checkpoint"** on its own: push a new branch named
  `checkpoint-N` (next sequential number — check existing `checkpoint-*`
  branches on origin first rather than trusting memory of the last one
  used) pointing at the current tip of `claude/epic-faraday-zbehnu`, then
  confirm the branch name, the commit it points at, and a one-line summary
  of what's included since the prior checkpoint. This is a **branch**, not
  a git tag — this session's push credentials can create/push branches but
  get a 403 on tag refs, discovered when checkpoint 1 was created. To "go
  back to checkpoint N": reset/checkout `claude/epic-faraday-zbehnu` to
  that branch's commit (ask Jack to confirm before actually rewriting the
  working branch's history — this is exactly the kind of destructive/
  hard-to-reverse action Access & ownership and the system prompt's own
  git-safety rules call out). To "redo an update" after going back: the
  commits between the checkpoint and where the branch was before are still
  reachable by their SHAs (`git log --all`/`git reflog`) — cherry-pick or
  merge them back in as needed rather than re-doing the work from scratch.
  **Checkpoint 1** = branch `checkpoint-1`, commit `8069116` ("Make
  crossed-out and disposition sticky per-person across uploads") — the
  most recent commit at the time Jack asked for this, covering everything
  built up through the sticky-crossed-out/disposition feature.

### 2026-10-13: Main Scanner Google, Dynamics and Sales rules (scanner-platform-v29)

These supersede the older "Google → Microsoft" and "Sales / CRM view" notes above.
- **Google is a lead whenever the company is on Google** (per Jack: "if they're
  on google thats a lead"): moving off Google Workspace / G Suite / Gmail to
  Microsoft, interested in leaving it, or simply running on it. Strong Signal,
  Google tab, pinned. Excluded: a reverse move, one already made, "found us on
  Google", Google Ads/Analytics/Cloud, @gmail.com addresses. `googleMoveIn()`
  in `lib/detection.ts`; suite `google-migration`.
- **Dynamics category is tighter**: customer service, field service, human
  resources, supply chain, customer engagement need a Dynamics prefix.
- **Sales / CRM tab = a sales platform** (D365 Sales, Sales Hub, CRM, Customer
  Insights), never bare "sales", never a row naming Field Service, F&O,
  BC/ERP or supply chain. Note opens "Sales platform:". F&O is not BC even
  when it says ERP. Suite `dynamics-views`.
- **Dynamics user count** also reads "30-person", "12 reps", "30 techs",
  "8 agents", "user count: 22" (`dynamicsHeadcountIn`, display/ranking only).
  Suite `dynamics-count`.
- **The Apollo pull reads only Jack and Carly's CSV uploads** in the last N months
  (`lib/apolloLive.ts`), into the roster. All leads exports leave out anyone in Apollo.
- **Backup now covers All leads**, raw notes, roster and scanner stores.

### 2026-10-13: Dynamics must be about a new platform (scanner-platform-v29)

Per Jack: "dynamics leads have to have a signal indicating it is truly about a
new platform", and a Product Area Dynamics code only counts when the notes back
it ("infer that they are looking at microsoft for a sales or accounting or
project management customer insights platform").
- `newPlatformSignal()` (`lib/detection.ts`): a Dynamics lead is Strong only
  with a move word (evaluating, implementing, replacing, moving to, demo,
  pricing, alternative to, modernize…) in the SAME sentence as, and right
  beside, a platform word; or a booking/lead record whose subject is the
  platform ("Products: Dynamics 365 Business Central"); or the short inbound
  form line naming the product with a quantity. Scorecard text never counts.
  Otherwise Needs Review, still filed under Dynamics.
- `dynamicsBackedByNotes()`: a Product Area Dynamics code promotes only when
  the notes mention Dynamics or describe a sales/CRM, accounting/ERP, project
  management or customer-insights platform; the described need also picks the
  tab when no module is named.
- Power Platform / Dataverse / legacy GP, NAV, AX, Great Plains count as
  platforms for this test (the qualification suite holds a partner-led Power
  Platform build as Strong). Copilot Studio does not.
- Book9-30.csv: 101 Dynamics leads, 59 Strong (was 71).

### 2026-10-14: Live Apollo check for Strong Signal leads (scanner-platform-v29)

Per Jack: "pull in apollo data for any lead here and see if they are in a
sequence finished or where it [is]", scoped to "the contacts in the all leads
here for strong signal only".
- In Apollo view: "Check N Strong Signal leads" runs one free, read-only
  `contacts_search` per lead (email exact; else full name with the company
  required to agree, never guessed between two). Leads checked in the last 7
  days are skipped unless "Re-check" is ticked, so a stopped run resumes.
- Results write `lead.apollo` (sequences with status, step N of M from
  `emailer_campaigns_search`'s `emailer_steps`, added/finished dates, Apollo's
  own `inactive_reason`), plus `apollo.live` (owner, last activity) and
  `lead.apolloCheckedAt`. A miss sets only `apolloCheckedAt` and never erases
  an earlier sync record.
- **Per Jack: "no calls or downloads."** A live result is shown (In Apollo,
  All leads, lead record) but changes neither call numbers / "never
  contacted" nor what a download leaves out: `buildRosterIndex` skips
  `apollo.live` leads and All leads exports on `exportBlocked` (pulled
  uploads + imported sync only). Nothing writes to Apollo. Suite:
  `apollo-check-live` (fake connector, 16 checks).

### 2026-10-14: Apollo check from All leads, consent prompt, new note in the lead view

Per Jack: "theres 12992 leads in the all leads here i want to find every lead
that is in apollo its status and what sequence its apart of" / "we need a
button to enrich this mass or one by one select page what not" / "when i
view each lead in all leads need to see the new note also".
- All leads bulk bar: "⟳ Check N in Apollo" runs the same read-only lookup
  as In Apollo over the selection (one lead, a page, all matched), or over
  everything matched when nothing is selected, any tier. Leads checked in
  the last 7 days are skipped unless "Re-check this week's" is ticked. The
  In Apollo filter gained Apollo check: found / not found / not checked.
  Still "no calls or downloads": exportBlocked is unchanged.
- "connector access isn't confirmed for this artifact": connectApollo now
  calls requestApolloConsent() (permissions.request(["mcp:Apollo.io"]))
  inside the click before listTools; describeApolloError maps not_granted /
  not_in_manifest / blocked_by_policy to plain copy.
- Lead view: a Main lead re-scans its stored raw CSV row with today's rules
  and shows "New note · today's rules" when it differs from the stored note
  (nothing is saved). The Apollo box lists sequence, status, step N of M,
  end date and reason from a live check, or "Searched Apollo DATE — no
  matching contact".
- If Jack republishes the live link himself, the manifest needs SIX Apollo
  tools for this to work: apollo_contacts_search and
  apollo_emailer_campaigns_search (the live check / pull) plus the four
  enrichment tools, alongside downloads: true. A link missing the first
  two is exactly what "connector access isn't confirmed" looks like.

### 2026-10-15: Home Apollo panel, one-lead check, scanner counts (scanner-platform-v29)

Per Jack: "create a button to do it by 100 by one or all ... need home page
access for this" and "in filters in all leads breakdown () for which scanner".
- Home (`ApolloSyncPanel`, under the greeting): Checked / In Apollo / Active
  in a sequence / Sequence finished / Not checked yet, with "Check next 100"
  and "Check all N" (`leadsDueForApollo`: unchecked or older than 7 days,
  Strong Signal first, then newest). The run lives in App.tsx so it keeps
  going across views; Stop keeps what was read. Same read-only lookup,
  still "no calls or downloads".
- Lead view: "⟳ Check in Apollo" / "↻ Re-check in Apollo" for one lead.
- All leads Scanner filter shows faceted counts per scanner.
- Results now save every 100 lookups (was 25) so a 40k run doesn't re-render
  the whole list 1,700 times.
- No Trellus connector exists in this account; Echo is connected but not
  wired in. Both would need adding to the published manifest.

### 2026-10-15: Customize Home, pick leads in In Apollo (scanner-platform-v29)

- Home: "⚙ Customize" (page header) shows/hides every panel, number tile
  and chart, per group (All / None) or one by one, with "Show everything".
  Saved in this browser's localStorage (`homeHiddenWidgets`), a display
  preference only.
- In Apollo: a checkbox per lead, "Select page", "Select all N matched",
  Clear, and a per-row Check. With a selection the button reads "Check N
  selected" and looks up exactly those (any tier, re-check or not);
  without one it is still the Strong Signal sweep.
- A check's result is written to `lead.apollo`, which `derivedStatus`
  reads, so it moves the lead into "In sequence" / "Finished" on Home's
  "Where every lead stands" — asserted in `apollo-check-live` (35 checks).
- In Apollo: a quantity picker ("10 … 1,000 at a time", or "All due") beside
  the Strong Signal check, per Jack: "need to be able to select the quantity
  and not just all at once every time". A run takes the next N due leads
  (unchecked or older than 7 days), so the next click picks up where the
  last stopped. A ticked selection still overrides it.

### 2026-10-15: In Apollo rebuilt around "who needs a sequence" (scanner-platform-v29)

Per Jack: "i want to be able to see where a lead stands and act on the ones
who have never been reached or slip being added into a sequence", "every
lead uploaded into this platform regardless of the scanner will get ran
against sequences in apollo", "just because its a bad lead doesnt mean we
wont ever reach out", "nothing should be pushed to apollo make a rule".
- **Statuses** (`ApolloStatus.tsx`): Active in a sequence / Sequence ended,
  never reached / Sequence ended, reached (Apollo's reason says talked,
  replied, booked, opted out, bounced…) / In Apollo, no sequence / Not in
  Apollo (checked, not found) / Not checked yet — "not checked" is no longer
  counted as "not in Apollo". A **Needs a sequence** tile = never reached +
  no sequence + not in Apollo; it is the default view once anything has been
  checked.
- **Every tier by default**, Strong Signal checked first
  (`leadsDueForApollo`); the "Stored as" filter narrows it.
- Table shows the stored scan note (3 lines, full on hover) and a short
  status pill with owner/last activity under it.
- **Batches**: Batch of 25/50/100/200/400 or All due. **Apollo allows 400
  contact searches an hour** (measured): `checkLeadsInApollo` stops on the
  first rate-limit refusal, writes nothing for unreached leads (they stay
  due) and `RateLimitNote` says when to run again.
- **Download** "N selected" / "N shown" as CSV with Apollo status, sequence,
  step, added/ended, Apollo's reason, checked-on and the note.
- **Add to list**: selected leads go into the platform's Lists (new or
  existing), note prefixed with "Apollo: <status> (<sequence>)"; edit,
  rename and download from Lists.
- **Read-only rule**: `getMcp()` (`lib/apolloEnrich.ts`) wraps the
  connector so only read tools (`isApolloReadOnlyTool`: search / show /
  match / enrich / lookup…) reach Apollo; anything that creates, updates,
  adds, removes, sends, completes or skips is refused before it leaves the
  page. Suite `apollo-read-only` (29 checks).
- Scanner page: the "File Strong Signal leads into … Save to Lead Library"
  row and the "re-scan a monthly file / Past uploads" picker are hidden
  (`SHOW_LIBRARY_FILING`, `SHOW_RESCAN_PICKER`), per Jack.
- All leads defaults to sorting by **CSV date (newest)**
  (`receivedOn`, else first seen).
- Not built, needs a proposal: "scanners page should all be the same, they
  just process different types of info" (one shared Scanner layout across
  Main / Custom / CSP).

### 2026-10-15: one Apollo answer everywhere, Save & check, lead bank, Diagnostics (scanner-platform-v29)

- **Scanner tables show every lead.** "171 Strong Signal, 17 shown": 154 were
  hidden because they matched the pulled Apollo uploads. Main, Custom and CSP
  now always show every row (Apollo matches carry the "In Apollo" badge); the
  toggle is "Leave them out of downloads (still shown here)" and applies to
  downloads only (`bucketRowsFor` in Scanner, `dlRowsExcept` in Scanner2).
- **Save & check in Apollo** (all three scanners): one click stores the upload
  in All leads, then looks every lead up in Apollo, Strong Signal first, on the
  same run as Home's (`fileLeadsAndCheck`, `App.tsx`). A strip at the top of
  every view shows progress, Stop, the hourly-cap note and "See where they
  stand". "Save only" remains.
- **One Apollo standing everywhere.** `apolloStandingOf` (ApolloStatus.tsx)
  is the single source for In Apollo, All leads' standing tiles, Home's Apollo
  panel and Diagnostics. Home used to count live checks only. And
  `setStatusRoster` (leadStatus.ts) lets the pipeline status read the pulled
  Apollo uploads too, so a lead active there is "In sequence" on Home, not
  "not worked".
- **Main sequences pinned in In Apollo**, in Jack's order: `MAIN_SEQUENCES`
  (Carly Main Sequence Recycled, Carly Main Sequence, Jack Main Sequence, Jack
  Main Backup Sequence, Wired CIO Email (Custom September Leads), CSP Renewal
  Campaign). Always listed, even at 0, then "Other". Sequence filter has
  "Any main sequence".
- **All leads as a lead bank:** a "Keywords in notes" box (scan note and the
  original CSV note; word, "phrase", -exclude, a OR b — `lib/keywords.ts`,
  `loadRawNoteSearchIndex`); an "Uploaded file" picker in the open toolbar
  (newest first, with counts); Apollo standing tiles ("N of M checked") that
  filter; the Apollo check in batches of 100/200/400 or all due; "Add N to
  list" for the selection or everything matched, with the Apollo standing
  written into the list row's note.
- **Diagnostics** (sidebar, `lib/diagnostics.ts`): invariants (tiers sum,
  standing sums, pipeline sums, unique keys, keys valid, live results dated,
  files linked, pipeline agrees with In Apollo, list rows shaped) and leaks
  ranked by priority with a Fix button, plus per-file health. 90 ms at 38k.
- Suites: `upload-check-live` (12), `diagnostics-live` (11); `all-leads`,
  `apollo-check-live`, `apollo-roster-live`, `in-apollo-live` extended.
  52 suites / 2,091 checks; `csp-download` needs the real CSP export.

### 2026-10-16: email deliverability — green-lit before Apollo (scanner-platform-v29)

Per Jack: Apollo "shows u catch all domain emails and user domain emails and
flags to not add them", catch-alls "hurt but the numbers are great … i need a
middle ground", "thin these large numbers down so i can add them to
sequences", and "recognized and green lighted in here".
- **Apollo's own verdict, free, from the live check.** Rehearsed live: every
  Apollo contact carries `email_status`, `email_domain_catchall`,
  `email_domain_catchall_verdict` ("allow") and `free_domain`, on the contact
  and per address in `contact_emails`. `emailVerdictOf` (apolloLive.ts)
  stores them on `lead.apollo.live`. No new tool, no new key.
- **Lanes** (`lib/deliverability.ts`, `laneOf`): Verified → send; catch-all
  Apollo allows, or a verifier score ≥ cutoff (default 70, set in All leads)
  → green-lit catch-all lane (secondary domain, capped); catch-all screened →
  call first, never dropped; personal address (free domain) → Apollo flags
  it, never green-lit even if verified; verifier invalid / Apollo
  unavailable → call only; else not verified / no email.
- **Verifier hand-off, any vendor.** No email-verification connector exists
  in the claude.ai directory and the sandbox blocks verifier APIs, so it's a
  file round trip: "⬇ Export N to verify" (only unverified + screened
  catch-alls, each address once, re-due after 90 days) → ZeroBounce (Jack's
  account) / Bouncer / NeverBounce / Kickbox / SendGrid → "⬆ Import verifier
  results". Columns detected; score scale read per file (ZeroBounce AI 0–10,
  Kickbox/SendGrid 0–1, others 0–100). New store `STORE_DELIVERABILITY`
  (keyed by email, DB_VERSION 22→23, in the backup).
- **All leads**: Email deliverability panel with tiles that filter,
  "🚀 Ready to sequence" (green-lit AND needs a sequence), row badges.
  Diagnostics gap: Strong Signal leads whose email Apollo would flag.
- Suites: `deliverability` (50), `upload-check-live` 12 → 26; `all-leads`
  search locator re-pointed to its placeholder (the cutoff input now sits
  above it). 53 suites / 2,130 checks; `csp-download` needs the real export.

### 2026-10-16: no Google lead slips through (scanner-platform-v29)

Per Jack: "make sure no google migration leads slip through", "if it
indicates at all they are on google or considering a migration at all tag
it", "those are hot leads".
- **Tagged on any sign of Google**: "Google Workplace", GWS, G.Suite, Google
  Chat/Voice/email, bare "Teams" as a destination, "hosted with Google",
  "current platform: Google", "currently on Google", "Google for email",
  a comparison against Google / Google vs M365, Google Cloud/GCP → Azure.
  "Still on Google" overrides "already/previously" done-language, and
  staying on Google by choice still tags (they are on Google). Excluded:
  a move already made, a move TO Google, "found us on Google", Ads/
  Analytics/Cloud mentions with no direction, an @gmail.com address.
- **A Google tag is always Strong Signal**: no seat-floor demotion, no
  Dynamics new-platform demotion, and immune to the small-project and
  CRM-opportunity-notes Auto-DQs (`SMALL_PROJECT_DQ_LABEL`,
  `CRM_OPPORTUNITY_DQ_LABEL`). Every other Auto-DQ still wins.
- Book9-30.csv: all 3 real Google rows were in Bad Leads under the CRM
  opportunity rule; now Strong Signal. Nothing else on that file moved
  (171→174 Strong, 112→109 Bad). `google-migration` 33 → 54 checks.
- Left as is: a Google lead that also names Dynamics files under Dynamics
  365 (category priority), so it carries the ★ Google pin but is not on
  the M365 / Azure Google tab.

### 2026-10-16: Apollo pull fixed on the live page; "Never sequenced" filter (scanner-platform-v29)

- **Bug fixed:** the live page's Apollo pull failed with "'get' on proxy:
  property 'callTool' is a read-only and non-configurable data property".
  The runtime's mcp namespace is frozen, and a Proxy may not return a
  different value for a frozen property. The read-only guard
  (`readOnly`, `lib/apolloEnrich.ts`) is now an object inheriting from the
  namespace with its own `callTool`. Same rule, nothing writes to Apollo.
  The test fakes were not frozen, which is why no suite caught it.
- **"Never sequenced"** (`NO_SEQUENCE` = not in Apollo + in Apollo with no
  sequence, leaving out ended sequences), per Jack: "filter strong signal
  not in apollo or in apollo but not in sequence". A tile in In Apollo and
  All leads, plus "★ Strong Signal, never sequenced" in In Apollo.
  "Not checked yet" is not counted: unknown is not the same as not in Apollo.

### 2026-10-16: All leads is one tab; condensed; CSV dates; copy; sequence owner (scanner-platform-v29)

Per Jack: "push all leads and in apollo into one cleaner tab", "condense the
page … drop down for boxes … filter by date on the csv … store the csv with
their proper months dated in order", "go back in the dates", "a copy clip by
their name and add the company", "filter by owner of sequence … all carlys or
all jacks".
- **One sidebar entry, All leads**, with sub-tabs Leads · Apollo standing ·
  Sequences · Monthly files. In Apollo is no longer its own sidebar item; its
  view is the Apollo standing sub-tab (kept whole: per-row Check, step N of M,
  status CSV, hourly-limit notice, main sequences are not in the Leads table).
- **Folded panels**: Apollo (pull / lookup list / import sync), Breakdown and
  Email deliverability are `<details className="panel fold">`, closed by
  default, one line each. Apollo standing tiles stay open, plus a
  "★ Strong Signal, never sequenced" tile.
- **CSV dates** in the open toolbar: CSV month (every month the files go back
  to, newest first) and a CSV date range. The range now reads the CSV's own
  date (`receivedOn`, else upload), not first-seen.
- **Uploaded file picker grouped by month**, newest first, each file with its
  date: the date in its name ("Book9-30", "10-1-26 big") if any, else its
  leads' received date, else upload date (`fileMonths`).
- **⧉ copy** beside every contact name copies "Name — Company" (clipboard,
  falling back to execCommand inside the artifact frame).
- **Sequence owner filter**: Carly's / Jack's / No sequence owner, read from
  the sequence name ("Carly Main Sequence"), else the Apollo contact owner.
- Suites: nav helpers map "In Apollo" to All leads → Apollo standing and open
  folded panels; two locators widened for the file date and the copy button.

### 2026-10-16: M365 / Azure notes lead with the problem or need (scanner-platform-v29)

Per Jack: "this is how i want the azure m365 notes to be framed the problem
or what they are looking for what or need then the basic ask phrases we
already have", on a real partner-led Azure note (Truist / Infosys).
- The note opens on the row's own most relevant sentence (`noteLead`):
  CRM chrome, section banners ("Help Needed ====") and a location tail are
  stripped; a label like "Notes:" starts a new sentence; seller pipeline
  chatter (follow-up sent, requesting an update, ACR, forecasting) never
  leads. A short form line ("Service - Power BI Pro - 20 users") still
  reads "Wants Power BI Pro for 20 users."; a sentence is never wrapped in
  "Wants".
- A row asking for help building/running on Azure adds `Looking for Azure
  architecture support (integration, data connectivity, scaling).` — only
  areas the row names, max three (`azureSupportClause`), and takes the
  Azure ask.
- A pain the row states anywhere is quoted as `Flagged "…"` (`statedPain`);
  goals, seller tasks and requirements are not pain.
- The asks are unchanged.
- snippet-truth +3 checks (the Truist shape); four assertions re-pointed
  from the old "Runs …" wording to the facts (SKUs and counts still
  present). Dynamics notes untouched.
- **Stored leads get the new note too** (per Jack: "update all the leads
  in here with the new note rule"). `lib/noteRefresh.ts` re-runs today's
  Main Scanner over each Main lead's stored CSV row (raw note + columns)
  and replaces only the NEWEST note segment. Tier, score, product area,
  Apollo and plan fields are untouched; the stored "(38) ▲" mark is kept
  (the score isn't changing); older dated segments are history and stay.
  Runs once automatically on load whenever `NOTE_RULES_VERSION` changes
  (localStorage `mainNoteRulesVersion`), in chunks so the page stays
  usable, and on demand from All leads' "↻ Refresh notes". **Bump
  `NOTE_RULES_VERSION` whenever the Main note rules change.** A lead with
  no stored raw row (filed before raw rows were kept) cannot be rewritten
  and keeps its note. Suite `note-refresh-live` (12).

### 2026-10-16: M365 / Azure notes made less specific (scanner-platform-v29)

Per Jack: "notes need to be tweaked … less specific for the reps", his own
model line "Customer has 6 copilot licenses and want to expand across all
305 E3 users", and "it doesnt matter if microsoft is pitching them we can
still partner with them".
- The lead sentence keeps its main clause only (`mainClause`: drops "with a
  focus on…", "to ensure…", "including…", ", and …", brackets, dashes);
  cap 110 chars. Pain quote capped at 70.
- No "Mentions <SKU list>" after the lead; only a count the lead lacks
  (" N seats.").
- "Looking for Azure architecture support." with no list of areas.
- "Microsoft is already pitching them X" is gone from every note. Product
  Area still steers the Azure ask; "Partner on record" / "Goes direct with
  Microsoft" stay.
- `NOTE_RULES_VERSION` bumped, so stored leads refresh again on next load.

### 2026-10-16: purchase-done Auto-DQ, migration notes, form chrome, verdict refresh (scanner-platform-v29)

- **Auto-DQ "Purchase already made or in progress"** (`PURCHASE_DONE_DQ_LABEL`),
  per Jack on "The purchase is pending because the admin assistant has the
  payment card": "nothing like this this is bad lead". Fires on purchase
  pending/completed, "completed the purchase", "Close as: Won", "proof of
  purchase", "payment card", "pending payment", "already purchased". Not on
  "purchased directly" alone (a direct buyer can still be a real lead). Wins
  over the Google tag like every other DQ.
- **Microsoft's mandatory-field form** ("First Comment (Mandatory fields): -
  Tenant ID: <guid> - Organization details: …") never opens a note:
  `stripCrmChrome` drops the header, IDs, GUIDs, "Close as", and turns each
  " - Label:" into a sentence break.
- **Migration notes**, per Jack: "just need to know what they are wantin to
  migrate and if theres a clear timeline", "on prem to azure just be direct".
  `migrationClause`: "Migrating 3 Hyper-V VMs to Azure." / "Migrating on-prem
  to Azure." / "Moving off Google Workspace to Microsoft 365." + a stated
  count + "Timeline: …" (labelled, a quarter/month/relative window near the
  move, or a FUTURE numeric date; a past numeric date is the note's stamp)
  + the existing ask. Nothing else. Falls back to the normal brief when the
  row never says what is moving. A row whose opening line is a counted
  licensing ASK ("Customer has 6 copilot licenses and want to expand across
  all 305 E3 users", which Jack called the right note) keeps that line.
- Employee counts ride along again (`seatsLine`), per "never miss a user or
  employee count".
- **The refresh now updates the verdict too** (tier, score, product area),
  same as a re-upload does, so a stored Strong Signal that a new rule calls
  bad becomes a Bad Lead. A lead marked not-a-fit by hand keeps its verdict.
  Button renamed "↻ Refresh with today's rules". `NOTE_RULES_VERSION` bumped.
- Christian Monahan's note ("Customer needs a partner to create the tenant
  in USA. Wants Microsoft 365 Business Premium for 28 users.") is pinned as
  a test — Jack: "this is a great lead and note".
- Suites: snippet-truth 94 → 100, note-refresh-live 12 → 16; dynamics-views'
  Himmel check re-pointed to the migration shape.

### 2026-10-16: partner/direct line, timelines, Dynamics shape, Document Intelligence, clean notes (scanner-platform-v29)

- **Partner or direct, in every Main note** (per Jack: "make it known in
  the notes if they want to work with a partner also for anything or if it
  says direct"). `partnerStanceOf`: "Wants to work with a partner." /
  "Wants to buy direct from Microsoft." / "Direct with Microsoft, no
  partner." / "Direct with Microsoft today, wants to work with a partner."
  Never said twice (Product Area direct, or an opening line that already
  says it). A walked-back ask is dropped on reversal.
- **`PARTNER_DESIRE_RE`**: "want to work with a partner", "would like to",
  "prefer to", "open to working with", "interested in partnering with an
  MSP" now count as a confirmed ask (badge, pin and note). They were missed
  because the incumbency guard read "work with a partner" as already having
  one; the article ("a"/"an") marks it new. Negation still blocks.
- **Timeline on every M365/Azure note** ("we need to know exactly what they
  want and if theres a timeline"). `wantedTimeline`: labelled "Timeline:",
  else a quarter / month / relative window that is still AHEAD — a past date
  is the note's stamp or a meeting already held. A date phrase inside the
  opening sentence is cut (`stripTimelinePhrase`) since the timeline has
  its own line; numeric dates are left for `hasForbiddenContent`.
- **Dynamics line rebuilt** ("for dynamics we want to know they want it,
  reason why, current platform … by when … parentheses the user count"):
  `Wants <product> (N users). Why: <reason>. On <platform> today. Timeline:
  <when>. Partner: X / Direct with Microsoft / Wants a partner.` A reversed
  row opens "Looked at …". GP/NAV/AX/SL named beside a 365 product read as
  "On Dynamics GP today." `dynamicsReason` quotes a stated reason only
  ("because …", "to replace …", "outgrowing …"), never evaluation chatter.
- **Azure Document Intelligence always named** — "Wants Azure Document
  Intelligence." (Jack: "has to be known … is gold"), pinned as a test.
- **No links or weird characters** ("no url link or weird characters should
  ever be in notes"): `cleanNoteText` is the last pass on every Main note
  (URLs, mojibake, control/zero-width chars, anything outside plain text and
  punctuation; the ▲ ▼ ▸ ✕ marks stay). `stripCrmChrome` repairs mangled
  apostrophes and drops links before a sentence is chosen. 0 of 412 notes on
  Book9-30 carry either.
- `NOTE_RULES_VERSION` bumped. snippet-truth 105 → 110; dynamics-brief,
  dynamics-count, dynamics-views locators moved to the new Dynamics shape.
- **Security / IT-support / partner needs lead, as written** (per Jack:
  "anything indicating cybersecurity or it support or a partner needs to be
  direct as its written"). `NEED_TOPIC_RE` (cybersecurity, security
  evaluation/posture/gaps, endpoint protection, antivirus, EDR, phishing,
  DLP, conditional access, identity protection, IT support, help desk,
  managed IT/MSP, co-managed, outsourced IT, ongoing support) or a confirmed
  partner ask boosts that sentence to the opening line — only when it says
  someone needs it (a need verb), never a bare feature list or the seller's
  own pitch ("We also discussed …"). `finishAsWritten` keeps the sentence's
  own wording instead of cutting to the main clause, starting at the need
  verb when the sentence is long. "Wants to work with a partner." is not
  repeated when the opening line already names a partner/MSP/CSP.

### 2026-10-16: dated sentences are scrapped from Main notes (scanner-platform-v29)

Per Jack: "if a note has date or time just scrap it unless its a direct
meeting with microsoft".
- `isDatedSentence` (`lib/detection.ts`): a sentence carrying a date
  (DATE_RE) or a clock time / weekday / tomorrow / yesterday (`TIME_RE`) is
  dropped whole from the note's opening line, the pain quote and the form
  line, instead of having the date phrase cut out. "today" is not a date
  here (it means "currently" in these notes).
- Exception: `isMicrosoftMeeting` — a meeting/call/session WITH Microsoft
  itself (not a Microsoft partner/reseller/CSP) is kept as written, date
  included, and is not penalised as meeting chrome.
- Kept on purpose: the separate "Timeline: …" clause Jack asked for earlier
  ("if theres a timeline of when they want it"), and the Dynamics "Why:"
  reason, which is checked at clause level so it never prints a date.
- Book9-30: notes carrying a time/weekday outside Timeline 3 → 0 (the leaks
  were "01:36 …" and "confirmed meeting for Wednesday").
- `NOTE_RULES_VERSION` bumped. snippet-truth 113 → 117.

### 2026-10-16: downloads say what they leave out; name-only Apollo match needs the company (scanner-platform-v29)

Per Jack, on a 7-file Main upload: "says all strong signal is 91 but has 887
as the number". The scan counts were right (887 + 742 + 575 = 2,204; 2,204 +
2,883 no signal + 512 duplicates = 5,599). The downloads leave out every lead
already in Apollo ("Leave them out of downloads"), and nothing said so.
- Under Final downloads: "Downloads hold N of M Strong Signal leads. X are
  left out because they are already in Apollo", with "Include them" (and
  "Leave them out again" once included).
- **A name-only Apollo match now needs the company to agree**
  (`apolloHitFor`, `sameCompany`/`normCompanyName` in `lib/apolloRoster.ts`):
  "John Smith" at a different company is a different person and was being
  taken out of every download. Email matches are unchanged. When either side
  has no company, the name match stands (still labelled "name only"). Every
  caller passes the lead's company. Suite `apollo-name-match` (9);
  `apollo-roster-live` 16 → 17.

### 2026-10-16: Central clock, silver sidebar, top bar (scanner-platform-v29)

Per Jack: "platform should state date and time so the scanner is aware" /
"cst time", then "make the left hand more slick … collapsed to the left …
more silver … define buttons … no functions changed", then the top "less
… white space … sign out, settings icon … user name logged in … welcome
with the time … and date".
- **Platform clock is Central** (`lib/centralTime.ts`, `PLATFORM_TZ =
  America/Chicago`). The top bar shows "Good evening, Jack · Fri, Oct 16,
  2026 · 6:32 PM CDT", live. Each scanner's results bar shows "Scanned
  <date time CDT>".
- **The scanner judges note dates against today in Central**:
  `timelineAhead` (`lib/detection.ts`) compares against Central midnight
  today, so a timeline dated today still counts (it was dropped as past
  before). Inlined there as `centralTodayMs`, because detection.ts
  imports nothing (isolation suite). `NOTE_RULES_VERSION` bumped.
- **Top bar**, 48px, silver: brand · welcome + signed-in name (sign-in
  accepts one email, `AUTH_EMAIL`; the name shown is a display name in
  localStorage `platformUserName`, click to change) · clock · build id ·
  ⚙ Settings (opens the Cheat Sheet panel, where rule settings live) ·
  Sign out (the old 🔒 Lock, same handler).
- **Sidebar**, silver gradient, line icons (`NavIcon`, App.tsx), defined
  36px buttons, the active item a raised white tile with a teal rail.
  "Collapse" at the top folds it to a 60px icon rail (labels as tooltips;
  localStorage `navCollapsed`). The footer buttons (Documentation,
  Diagnostics, Cheat Sheet, Platform notes) are nav-style now; same
  handlers and aria-labels. Styles: "SHELL v2" block at the end of
  styles.css.

### 2026-10-17: Add to list on the Main Scanner, name every download (scanner-platform-v29)

- **Main Scanner "Add to list" is always on screen** above the table (it was
  only inside the bulk bar after ticking rows). Ticked rows when there are
  any, else "Add all N shown" (the table's filters applied). Moved out of
  the bulk bar so it exists once. Suite `scanner-add-to-list` (9).
- **Every download asks for a file name first** (per Jack: "name the csv
  before i download"). `downloadBlob` (`lib/csv.ts`) opens a small in-page
  box pre-filled with the suggested name: Enter downloads, Esc/Cancel
  downloads nothing, the extension is kept and unsafe characters replaced
  (`cleanFileName`). "Don't ask again" stores localStorage `askFileName=0`.
  In-page DOM rather than `window.prompt`, which a sandboxed frame can
  block. The seven download suites set `askFileName=0` via addInitScript;
  suite `download-name-live` (7) tests the box.

### 2026-10-17: Touchpoints from Apollo + the Meetings lock (scanner-platform-v29)

Per Jack: "this platform manages leads and where they stand in apollo so i
can better manage all the leads and understand how many touch points have
been made calls or emails", then "for any lead in here that has ever been
logged in notion or hubspot as a deal mark them as so and they are not to be
contacted" and "we need to have a meetings column ... we arent to reach out
again and the account manager should only". Also: "i dont want to copy
functions of switchboard or echo" — so no transcripts, recaps, deal next
steps or values are stored here; only the match and a link back.
- **Touchpoints** (`readTouchpoints`, `lib/apolloLive.ts`): the live Apollo
  check now also reads `phone_calls_search {contact_id}` (outcome names from
  its `phone_call_stats_facets`; Trellus dials log into Apollo, so both
  dialers are covered) and `emailer_messages_search` once per sequence the
  contact is in (it cannot filter by contact, so it searches by name and
  keeps only this contact_id). Fills callCount / outcomes / history (with
  `CallEvent.by` = caller) / emailCount / new `emailStats`. A touchpoint read
  failing never loses the contact match. All leads has a Touchpoints column;
  the lead record shows the caller per call and opens/replies. This replaces
  the old "live check never changes call numbers" rule, per Jack's ask.
- **Meetings lock** (`lib/engagements.ts`, new store `STORE_ENGAGEMENTS`,
  DB_VERSION 23→24, in the backup): deals and sales meetings from HubSpot,
  Notion and Echo, imported as a CSV (Source, Company, Domain, Email,
  Contact, Stage, Date, Link) via All leads → Apollo → "⬆ Import deals &
  meetings". Re-importing a source replaces it. Match: lead email, else work
  email domain (free domains never), else normalised company name (≥4
  chars) — company-wide on purpose. A matched lead's Apollo standing is the
  new first status **"Account manager only"** (`account`, ApolloStatus.tsx),
  so it leaves Needs a sequence / never sequenced / Ready everywhere; it is
  `exportBlocked` (out of every download); a won deal reads "Customer · AM
  only"; one still active in a sequence shows "⚠ still active in a
  sequence". The Meetings column and a red banner on the lead record show
  the deal/meeting. App feeds `engagementIndex` into the `apolloIndex` memo
  deps so every view recomputes on import.
- The live page's Apollo grant must list `apollo_phone_calls_search` and
  `apollo_emailer_messages_search` for touchpoints to fill; without them the
  check still reads sequences and Touchpoints shows "?".
- The import file is generated in a Claude session from HubSpot, Notion and
  Echo (read-only) and kept in the scratchpad, never in the repo.
- Suite: `touchpoints-meetings-live` (24).

### 2026-10-17: All leads filters de-duplicated, customizable, sheet dates (scanner-platform-v29)

- **One place per filter** (per Jack: "dont have duplicates of filter
  options"). Top row: search, keywords in notes, sort, count, export. Second
  row: Stored as, Outreach, Scanner, Uploaded file, More filters. More
  filters groups the rest once (The lead / The company / Apollo / Dates and
  files / Queue). Apollo standing lives only on its tiles. Removed: the
  Breakdown tiles, the second file picker, the "Apollo state" calls filter
  (presets still set it and show it as a chip). The suite `all-leads`
  asserts no select aria-label repeats.
- **Customize All leads** (shared `components/Customize.tsx`, also Home's):
  show/hide each panel (Apollo, standing tiles, Email deliverability,
  Search & filters, actions bar) and each table column (`data-col` on
  every th/td, hidden by an injected style). localStorage
  `allLeadsHiddenParts`. Search & filters folds behind its own arrow
  (`allLeadsFiltersOpen`). Display preferences only.
- **Numbered sheets** (per Jack: "anything prior to sheet 82 is before may
  of 2026"): `isPreMaySheet` / `arrivalOf` in `lib/leadFiling.ts`. A file
  named Sheet 10–81 with no date of its own files under "Before May 2026"
  (month key `2026-04~`, date-range 2026-04-30), never under its upload
  month and never with a made-up day. Sheet 1–9 is ignored (Excel default
  names). Suite `sheet-dates-live`.

### 2026-10-19: the file-name box always asks (scanner-platform-v29)

Per Jack: "need to be able to rename the csv when i download it in the
scanner". The box existed, but its "Don't ask again" tick switched it off
for good with no way back. The tick is gone and the old `askFileName` key is
ignored, so every download asks. Test harnesses skip it with localStorage
`skipFileNameBox=1` (not settable from the page).

### 2026-10-19: Recycle queue — a workflow for unanswered leads (scanner-platform-v29)

Per Jack: "see when a lead that hasnt been contacted should be recontacted
after x amount of unanswered attempts so i can recycle it down the road",
then "itll sit in a queue where i can then re download those ones and assign
them to a sequence in apollo … unless i can just build a manageable workflow
here that i can see". Rules he set: **3 unanswered attempts, 22 days rest,
Not interested comes back after 6 months** (editable; localStorage
`recycleRules`, ignored if blank or 0).
- `lib/recycle.ts`, `recycleOf(lead, rules)`, derived like lead status. The
  workflow is **Resting → Ready → Downloaded → Back in a sequence**.
  Unanswered = no answer / voicemail / gatekeeper (wrong number is dead, not
  unanswered). It needs Apollo call history (a live check or sync); with none
  the lead is **Not checked**, never guessed. Outside the queue: Fewer
  attempts, Being worked (live sequence, or reached someone other than not
  interested), Not recycled (account manager only, do not contact, wrong
  number, meeting booked, Bad Leads).
- **Apollo stays read-only.** The hand-off is a CSV ("Download for Apollo",
  shaped for a contact import that updates the existing contact by email).
  Downloading stamps `lead.recycle.downloadedAt`, the only stored field. The
  next Apollo check that shows a live sequence moves the lead to Back in a
  sequence. If Apollo logs a newer attempt, the stamp is history and the
  lead goes back to Resting with a new date. `downloadBlob` now returns
  whether the file was handed over, so a cancelled name box never stamps.
- Where it shows: All leads → **Recycle** sub-tab (stage tiles, table,
  download, "Back to Ready", add to list, rules), a Recycle column in All
  leads (in Customize), Home tiles "Ready to recycle" and "Recycling later
  this month", one line on the lead record, and a Recycle pane in Cheat
  Sheet settings.
- Suites: `recycle` (27), `recycle-live` (22).

### 2026-10-19: Reps page — Carly's and Jack's leads (scanner-platform-v29)

Per Jack: "build a table for all of carlys leads and jacks", then "want her
to have access to her assigned leads and see where they all stand whats
active high level view like a dash or chart of where it went".
- **Reps** (sidebar, under All leads; `components/Reps.tsx`). Ownership is
  `lib/reps.ts` (`ownersOfLead`): the rep named on a sequence the lead is or
  was in (live check or pulled uploads), else the Apollo contact owner, else
  Unassigned. Never guessed. This is the same rule as All leads' Sequence
  owner filter, now shared.
- A summary table: Carly / Jack / Unassigned × leads, Strong Signal, active
  now, finished with no contact, reached, meetings, not interested, calls,
  emails, ready to recycle. Click a row (or the tab) to pick the rep.
- Per rep: metric row; "Where they went" (assigned → put in a sequence →
  called → reached → meeting, each as a share); "Where they stand now"
  (statusOf bars, click to filter); a By sequence table; the lead table
  (stands, active sequence and step, calls, last outcome, note) with search,
  status filter and download. The last rep picked is remembered
  (localStorage `repView`).
- **Access is not separate.** This is a view, not a login. The data lives in
  the browser that uploaded it (IndexedDB), so Carly opening the link on her
  machine sees an empty platform. Real per-rep access needs a shared backend
  (see Access & ownership); that is Jack's call.
- **Each rep's sequences** (per Jack: "need to have associated sequences
  fall there for carly and jack"): every sequence carrying the rep's name,
  from the main sequences list, imported funnels, the pulled Apollo uploads
  and the leads' own sequences, even at zero leads; main sequences first in
  `MAIN_SEQUENCES` order. Columns: steps (from a funnel), In Apollo / Active
  in Apollo (every pulled contact in it, stored lead or not), our leads,
  active now, reached, meetings. Click a sequence to filter the rep's lead
  table to it. Unassigned lists sequences named for neither rep.
- Suite `reps-live` (24).

### 2026-10-19: raw notes locked behind the password (scanner-platform-v29)

Per Jack: "raw note needs to be locked with password and not displayed".
- `lib/rawNoteLock.ts` + `components/RawNoteLock.tsx`. Locked by default:
  All leads' Raw note column shows 🔒 (no text, no hover title) and the lead
  record's "Raw note, CSV rows" section shows only a password box. The
  sign-in password unlocks it (`checkPassword`). The unlock is in memory
  only: a reload, Sign out or "🔓 Lock raw notes" locks it again. While
  locked, All leads does not read raw notes for display at all.
- Still works while locked: the "Keywords in notes" search (it filters,
  shows nothing) and the lead record's "New note · today's rules"
  (a scanned note, not the raw text).
- Suite `raw-note-lock-live` (10).

### 2026-10-20: "Wants a partner" filter, Main Scanner and All leads (scanner-platform-v29)

Per Jack: "in main scanner i want to be able to filter by and in all leads
if someeone states they want a partner".
- **One rule**: the confirmed-ask rule behind the ⚑ badge and the notes'
  "Wants to work with a partner." line (`partnerStanceOf` /
  `partnerAskMatch`), read over the whole note, never a lead that says it
  wants to buy direct, never a negated ask.
- **Main Scanner**: `ScanResult.wantsPartner` (and optional on `ResultRow`;
  a row from older History falls back to `isPartnerSeeking`). A
  "⚑ Wants a partner (N)" toggle beside Duplicates / Priority, faceted
  like every other count. View filter only: downloads and filing are
  unchanged; "Add all N shown" lists them.
- **All leads**: a "⚑ Wants a partner" toggle beside Scanner, with a chip.
  Reads the original CSV note (raw note index, loaded while the filter is
  on) and the stored note's own words (`PARTNER_NOTE_RE`: Main "Wants
  (to work with) a partner", CSP "⚑ Wants partner"), so it works for all
  three scanners and for leads stored before raw notes were kept.
- Suite `partner-filter-live` (11).

### 2026-10-20: working-sequence lists on Lists (scanner-platform-v29)

Per Jack: "for the apollo four seqeuences we are mainly working from jack
main sequence, carly main sequnece and their backups or recycled sequence
create lists in here so we can view them all quickly and we can update it".
- `components/SequenceLists.tsx`, at the top of Lists. One tab each for
  `WORKING_SEQUENCES`: Jack Main Sequence, Jack Main Backup Sequence, Carly
  Main Sequence, Carly Main Sequence Recycled. Matched on the exact name, so
  Carly Main never picks up Recycled.
- **Derived, not stored.** Each list is everyone the platform knows is in
  that sequence: stored leads a live check or sync placed there (with step
  and Apollo's reason), then the pulled Apollo uploads/sync roster, linked
  to a stored lead by email or name + company. Active first.
- Search, Active/Ended, "Stored leads only", download (CSV with sequence,
  status, step, reason, stored tier, calls, last outcome, note), 50 a page.
  The chosen tab is remembered (localStorage `workingSequence`).
- "↻ Update from Apollo" is the existing read-only pull (`pullApollo`, last
  `DEFAULT_PULL_MONTHS` months). Nothing is written to Apollo.
- The custom Lists below it are unchanged. Suite `sequence-lists-live` (22).

### 2026-10-20: every note in the Main Scanner format (scanner-platform-v29)

Per Jack: "can we change all the notes from current form to the main scanner
format". Confirmed first: stored notes + new scans; CSP facts kept in Main
wording; note only, each lead keeps its own grade.
- **Head**: every Custom and CSP note opens `(score) mark` like Main
  (`noteHead`, `lib/scanner2.ts`): ▲ High/Strong, ▸ Medium/Review, ▼ Low
  (CSP "excluded" is Low priority, so ▼), ✕ Bad Leads (Custom excluded).
- **CSP** (`cspMainBody`, `lib/cspRenewal.ts`): pin (◆/★/⚑), `Wants <SKUs>
  (N seats, $value).`, `Timeline: renews …`, `Wants to work with a partner
  (date): reason.`, `Partner on record: X.` / `Direct with Microsoft, no
  partner.` / `No partner on record; SHI named in notes.`, `Billing: …`,
  `Latest note: …` when the newest entry is dead, then the licensing ask
  (Azure-only rows get the Azure ask). No word cap, no "cold" clause, no ⏰.
  `cspNote` (old one-line form) still exists and is still unit-tested, but
  nothing on screen or in a download uses it.
- **Custom** (`classifySmc`): head + `callAngle` + partner sentence + the
  Main ask for the area the angle points at (`smcAsk`). The old
  "· High priority (72)" tail is gone (the head carries it).
- **Stored leads**: `refreshMainNotes` now covers all three sources. Custom/
  CSP leads re-read their stored raw row through `scan2` with that scanner's
  first saved rule set (`currentScanner2Note`) and replace only the newest
  note body; the head is rebuilt from the lead's STORED score and tier
  (`withRefreshedNoteOnly`), so no grade moves. `NOTE_RULES_VERSION` bumped,
  so it runs once on next load. A lead with no stored raw row keeps its note.
- Suite `notes-main-format` (16).

### 2026-10-20: step, date added and rep per sequence; raw notes off the table (scanner-platform-v29)

Per Jack: "need to store date added for leads in terms of the rep and
sequence", "show the step on each", "need to have the high level visibility
so i can come back here and see a contact and then act off how they are
stored".
- **Roster** (`ApolloRosterEntry.seqStates`, `ApolloHit.seqStates`): the
  Apollo pull now loads sequence meta (`loadSequenceMeta`) and stores each
  contact's sequences with status, step N of M, added date, end date and
  reason (`sequencesOf`). A sync file's `Name:status:step:added` fields are
  kept too. `apolloSequencesFor` prefers them.
- **Working sequences** (Lists): columns Contact · Status · step · Added ·
  Rep · Stored here · Calls · Last outcome · Note; newest-added first within
  active; CSV gains Rep, Step, Added. Rep = the rep named in the sequence
  (`ownersOf`).
- **Lead record**: each sequence shows "Rep: X" and "step N of M"; a lead
  with no live check/sync but found in the pulled uploads lists its
  sequences with rep, step, date added and end date.
- **Raw notes**: per Jack "only have sumarrized note visibile" and "for all
  raw notes should be snell". The Raw note column is removed from All leads
  (and from Customize); the lead record's raw section unlocks with its own
  password, "snell" (salted hash in `lib/rawNoteLock.ts`), not the sign-in
  password. Suite `raw-note-lock-live` re-pointed.
- **All leads verdict switch**: All · Strong Signal · Needs Review · Bad Lead
  segmented buttons above the table, always visible, same filter as "Stored
  as" (CSP High/Medium/Low fold into these three via `verdictOf`).

### 2026-10-20: Carly's login and her Reps view (scanner-platform-v29)

Per Jack: "her user will be carly@wiredcio.com to log in and carly1 for
password here", "she can view her leads at a high glance and view
unclaimed leads also by filtering through csv dates and recent uploads as in
leads not assigned to sequences", and in Reps "carly should see contact first
and last name company email phone number or numbers scanned note and signal".
- `lib/auth.ts`: `ACCOUNTS` (Jack, Carly), `signIn` returns the account,
  `currentAccount`/`setCurrentAccount` (localStorage `wc-signed-in-as`).
  Carly's password is a salted hash like Jack's. **It picks which view
  opens, it does not wall off data**: everything in this browser is visible
  to whoever signs in, and on another computer nothing is stored yet. Real
  per-user access still needs a backend (Access & ownership).
- A non-Jack sign-in lands on Reps with that rep's tab; sign-out resets to
  Home. The top bar shows the signed-in person (display name per account).
- Reps lead table: First name · Last name · Company (title under) · Email ·
  Phone (work and mobile) · Signal (Strong Signal / Needs Review / Bad Lead)
  · Stands · sequence (step, last outcome) · Calls · Scanned note. Filters:
  Stored as, CSV month (`arrivalOf`), Uploaded file (newest first), "Not in
  any sequence". The Unassigned tab reads "Unassigned (unclaimed)". CSV
  download adds Mobile Phone and Signal.
- Suite `carly-login-live` (14). Note-format re-points in `csp`,
  `csp-live`, `csp-renewal-live`, `docs`, `download-parity`,
  `smc-partner-live`, `wants-partner`: same facts, new wording (score head at
  the start, "Timeline: renews", "Partner on record", "Direct with
  Microsoft", "Latest note:").

### 2026-10-20: campaign lists, Apollo industry/size on All leads, ten review agents (scanner-platform-v29)

Jack approved all three (and chose the CSV hand-off over writing to Apollo:
**the platform stays read-only toward Apollo**).

**Campaign lists** (`lib/leadLists.ts`, `components/Lists.tsx`). Per Jack:
"have these added leads stored as lists with the created date and taggs so
then i can move them but maintain who i am contacting", "every 45 or 60 days
i want to cycle leads here to push to a new campign based on their company as
well as summarizxed note".
- `LeadList` gained optional `tags`, `campaign`, `cycleDays`, `status`
  ("active" | "cycled"), `cycledFrom`. A list saved before these is a plain
  list; nothing migrates.
- Per list: "🏷 Tags & cycle" (campaign name, comma tags deduped, cycle 45 /
  60 days / none), created date, "cycles in Nd" / "due to cycle", a tag
  filter, and a "Due to cycle" panel at the top.
- "↻ Cycle now" / the due panel: the leads move into a NEW list dated today
  (named "<campaign> — <date>", same tags and cycle, sorted by company so the
  summarized notes for one company sit together); the old list is kept as
  history, marked cycled. Nothing is deleted.
- "Also on": each lead shows the other active campaign lists it is on, so
  the same person is not worked twice by two campaigns
  (`campaignMembership`, keyed by name + company).
- Expanded list rows show the summarized note.
- Suite `campaign-lists-live` (11).

**All leads: Apollo company data** (`AllLeads.tsx`, `App.enrichCompaniesForLeads`).
Per Jack: "populate the leads here with indsutry from enriched apollo data
going forward and filter thrugh employee size or company size plus remove
leads … in active sequences".
- "🏢 Enrich N companies": the companies behind the selection (or everything
  matched) with no profile yet, up to `MAX_COMPANY_BATCH` (100) per click,
  behind a confirm that states the credit cost. Same Apollo tool and
  fillBlank merge as upload-time enrichment, then `requalifyAll`.
- More filters → The company: "Exclude industry" (adds one industry at a
  time, each a removable chip) beside Industry and Employees.
- "Hide active in a sequence" toggle in the filter row (Apollo standing
  "active").

**Ten report-only agents** (`.claude/agents/*.md`, run all with
`/platform-review`). Per Jack: "create 10 agents to maintin this and maintain
the apollo connections each has its own practice and rules so it makes no
decisions without me". main-scanner-rules, custom-scanner-rules,
csp-scanner-rules, notes-format, apollo-read-only-guard, apollo-connection
(read-only Apollo tools only, never credit-consuming ones), sequences-and-
reps, lead-store-integrity, campaign-lists, tests-and-docs. Each: never
edits, pushes, publishes or writes to Apollo; cites file:line/evidence;
raises anything that changes a lead's grade, a download, access, or Apollo
as a decision for Jack. They are Claude Code agents, not part of the
published page, and run only when invoked.

### 2026-10-20: Sheet files are pre-May 2026, with an estimated month (scanner-platform-v29)

Per Jack: "if the file csv has sheet then a number its pre may 2026", "so
really anything from sheet 45 - sheet 82 its all pre may 2026", "from july
2025 - april 2026 for those sheets", "so lets try and guess its month",
"reogranize it in all leads for filtering purposes". Bookleads / BookCSPs
stay in September (no "Sheet" in the name).
- `isPreMaySheet` (`lib/leadFiling.ts`): "Sheet" + number 10–82 inclusive
  (`PRE_MAY_SHEET_MIN`/`MAX`; Sheet1–9 are Excel defaults; 83+ dated
  normally). A Sheet file now wins over any date read from inside the file.
- `estimateSheetMonths`: start from the sheet number spread evenly over
  July 2025 (Sheet 45) – April 2026 (Sheet 82) (`SHEET_WINDOW`,
  `sheetMonthByNumber`); a dated event its own leads' notes mention inside
  that window can move it LATER (the latest one is the earliest it can have
  been exported); estimates never go backwards as the number rises; capped
  at 30 April 2026. Computed in App on every leads change
  (`setSheetEstimates`), read by `arrivalOf`.
- Month key `YYYY-MM~`, label "~February 2026 (est.)" (`monthLabelOf`);
  the old "Before May 2026" bucket (`0000-00~`) only if nothing can place a
  sheet. All leads' CSV month filter and file picker group the sheets under
  their estimated months, with "~" on the day; Reps and the lead record say
  it is an estimate.
- Suite `sheet-dates-live` re-pointed (9).

### 2026-10-20: The Wired CIO Vault, website visits, Agents tab (scanner-platform-v29)

- **Name**: per Jack, "Name this The Wired CIO Vault" — browser tab, sign-in
  screen, top bar. The bundle file keeps its path
  (`wired-cio-lead-scanner-app.html`) so his bookmark still works.
- **Website visits** (`lib/webVisits.ts`). Per Jack: tag a company "if their
  company searched us and we have a contact there", from Apollo's website-
  visitor data on wiredcio.com. Rehearsed live: the team tracks
  wiredcio.com (checked once with Jack's OK via the tracker index; it
  already existed, nothing was created) but **Apollo last received data
  from it on 2026-07-19** — the pixel may have stopped. Person-level visitor
  filters only reach back 90 days and returned nothing. The per-company
  report (`apollo_website_visitors_domain_aggregates {organization_id,
  domain, from, to}`) answers "stats not found" for a non-visitor; its
  success shape could not be observed, so it is read defensively.
  - The live Apollo check now stores each contact's company id
    (`apollo.live.orgId`, free with contacts_search) — that is what the
    visit check needs. No enrichment, no credits.
  - All leads: "🌐 Check N companies for site visits" (selection or
    everything matched; read-only; back to July 2025), a "🌐 Visited
    wiredcio.com (N)" filter, a "🌐 Visited us" badge on the lead, and a
    Website line on the lead record. `StoredLead.webVisits`, kept across
    re-uploads.
  - The published page's Apollo grant must list
    `apollo_website_visitors_domain_aggregates` for this to work live.
  - Suite `web-visits-live` (11).
- **Agents tab** (`components/Agents.tsx`, sidebar footer). Per Jack: "a tab
  at the bottom left so i can view them and there work approve stuff and
  pause". The agents run in Claude Code, so the page shows what they last
  reported and collects Jack's decisions:
  - `scripts/agents-sync.cjs` (runs before every build) bundles
    `.claude/agents/*.md`, `.claude/agent-reports/<agent>.json` and
    `.claude/agent-state.json` (paused, acted) into
    `src/agents.generated.json`.
  - Per agent: job, status (Green / Findings / Blocked / No report /
    Paused), last report date, findings, questions with Approve / Decline
    (or the options offered), rules, Pause / Resume. Decisions live in this
    browser (localStorage `agentDecisions`) and leave via "Copy decisions
    for Claude", a block `/platform-review` reads: pauses go into
    `agent-state.json`, only approved items are acted on, then marked done.
  - `/platform-review` now writes the JSON reports, rebuilds the bundle and
    pushes the reports.
  - Suite `agents-live` (16).

### 2026-10-21: lag fixes in All leads; Apollo end reasons count as dispositions (scanner-platform-v29)

**Lag** (per Jack: "check why system has lag at times"). Measured with
40,000 seeded leads (scratchpad `lag-probe.cjs`; longtask observer):
All leads was the hotspot — 6 search keystrokes froze the page ~2.0 s,
filter clicks 0.25–0.4 s, opening it ~0.7 s. Causes: ~17 faceted counts
each re-ran every filter over every lead; search re-ran all of it per
keystroke; the CSV-date sort called `arrivalOf` per comparison.
- `failOf` (`AllLeads.tsx`): each lead's filters evaluated once per change,
  recording "passes all / fails only K / fails more"; `passes(l, skip)` reads
  it. Same counts, one pass instead of ~17.
- Search and note search wait 250 ms after typing stops (the box stays live).
- `Derived.arrival` caches `arrivalOf` per lead set; the date filter and
  the received sort read it.
- After: 6 keystrokes ~0.24 s of freezes total; filter clicks 0.17–0.2 s.
  Opening All leads is still ~0.65 s (building per-lead derived data);
  flagged as the next thing to cache.

**Dispositions** (comment on Home's "In sequence" tile: "if a lead is in an
apollo sequence make sure to check where the dispositions stand … if marked
meeting booked pending review or info requested its a succesfull
conversation"). `derivedStatus`/`wasReached` (`lib/leadStatus.ts`) now
also read Apollo's own end-of-sequence reason (`sequences[].reason`):
meeting booked → Meeting booked; not interested / do not contact → Not
interested; replied, talked, info requested, pending review, call back →
reached. "Reached" is relabelled **Successful conversation**. Call-outcome
dispositions on a live-checked lead still need
`apollo_phone_calls_search` in the published page's grant (Jack declined
it earlier); without it only the end reasons and imported syncs carry
dispositions.

### 2026-10-21: All leads time-first, "Ask for leads", smart lists (scanner-platform-v29)

Per Jack: "all leads … much more straight forward … different views as in
by month or by quarter", "a chatbot in here under all leads … pull up and
create a list of all uncontacted leads around dynamics for the last 30
days", "strong signal based leads that havent been contacted in x amount of
days … stored as a list and option to download as csv just like from main
scanner". Approved: time-first layout, Claude reads the request, saved
rules that refresh.
- **One rule shape, three uses** (`lib/smartRules.ts`, `SmartRule`):
  product (dynamics / m365 / none), grades, contact ("never" = no call,
  email or sequence ever and not an account-manager account; "stale" = not
  active, not booked/closed out, nothing dated in N days; touched with no
  date never counts as stale), arrivedWithinDays / period (month or
  quarter, by `arrivalOf`), scanners, industries / excludeIndustries,
  min/maxEmployees (unknown size never passes), reps, excludeActive,
  partnerAsk, visited, keywords. `ruleParts` gives removable chips.
- **Ask for leads** (`components/LeadChat.tsx`, `lib/leadChat.ts`): the
  request goes to Claude through the `sample` capability (`rulePrompt`),
  the JSON reply is validated by `ruleFromJson` (unknown keys, industries
  not on file and unknown reps dropped). Without Claude (local bundle,
  consent declined, usage limit) `parseRuleText` answers and the panel says
  "Read as:" instead of "Claude read this as:". Quick presets include
  "Strong Signal not contacted in [N] days". Actions: Show in table (filter
  key "rule", shown as an "Asked:" chip), ⚡ Save as smart list, 📋 Snapshot
  to list, ⬇ Download CSV (Main Scanner's ten `EXPORT_LABELS`).
- **Smart lists**: `LeadList.rule` / `ruleText` / `ruleRefreshedAt`. App
  re-runs every live smart list whenever Lists is open and the leads move
  (`refreshSmartLists`, only changed lists are written); "↻ Refresh" per
  list; Lists filters All / Smart / Hand-built. A snapshot is a plain list
  and never changes on its own (the campaign record).
- **All leads layout**: a "View by Month · Quarter · All time" strip leads
  the page (faceted counts, pre-May sheets stay "before May 2026",
  estimated sheet months join their quarter; preference in localStorage
  `allLeadsPeriodView`). Under it, always visible: search, Grade switch,
  Product line, Contacted?, Scanner, count, Clear all. The rest folds into
  "More search & filters". Removed as duplicates: "Stored as" select,
  "CSV month" (now the strip), Product line in More filters, the Grade
  switch above the table.
- **Publishing needs `sample: {}`** added to the FULL capabilities set
  (downloads + every Apollo tool) or the chat stays on the built-in reader.
  Only when Jack says publish.
- Suites: `smart-rules` (53), `lead-chat-live` (30); `sheet-dates-live`
  re-pointed from the CSV month select to the period strip.

### 2026-10-21: Refresher — suggested campaign lists handed off to Apollo (scanner-platform-v29)

Per Jack: "create a refresher mechanism here under all leads that can auto
generate lists that seem likely and action them into sequences once pushed
to apollo", "this action checks the leads are fresh have not really gone
anywhere or gone nowhere and are not in hubspot as a deal have not been info
reuqested pending review or meeting booked", and "i will choose certain
files to do this from and then you generate the list around strong signals
but also company or eventually industry". Approved: the sequence is picked
at accept, a list is capped at 100, green-lit emails only, read-only toward
Apollo. Existing Lists / Ask for leads / smart lists are unchanged.
- **All leads → Refresher** tab (`components/Refresher.tsx`,
  `lib/refresher.ts`).
- **Who is eligible**: fresh (never worked) or went nowhere (recycle-ready).
  `blocked()` leaves out: active in a sequence, a deal or meeting on file
  (HubSpot / Notion / Echo import, `f.engaged`), and a successful
  conversation. `RuleFacts.reached` (new, `lib/smartRules.ts`) is true on
  info requested, pending review, replied, talked, call back or meeting
  booked, read from call outcomes, Apollo's end-of-sequence reason (live
  check or pulled uploads), or a status set by hand. Not interested / do
  not contact and anyone on a live campaign list are left out too.
- **Files**: "Pick files to work from" (checkboxes, newest upload first,
  remembered in localStorage `refresherFiles`); none picked = every file.
- **Build lists by** (localStorage `refresherGroupBy`):
  - Product line & hot signals: Google → Microsoft, asked for a partner,
    visited wiredcio.com, recycle-ready, Fresh / Backlog / Re-engage per
    product line (min 5).
  - Company: one list per company with `COMPANY_MIN` (2)+ Strong Signal
    people, top `COMPANY_LISTS` (20).
  - Industry: enriched company data only (min 5); says how many Strong
    Signal leads need enriching first.
- **Email**: only green-lit addresses go on a list; unchecked ones get a
  read-only "Check N in Apollo"; flagged ones are counted and left for
  calling.
- **Accept** downloads the import CSV (Main Scanner's ten columns), then
  files a dated campaign list (`LeadList.targetSequence`, `handedOffAt`,
  `refresherId`; 45-day cycle; tags refresher + suggestion id). A cancelled
  download files nothing. Those leads then leave every suggestion.
- **Handed off to Apollo** table: Downloaded → Partly in sequence → In
  sequence, by whether an Apollo check or pull shows each lead in the
  picked sequence (`inSequence`). Nothing is written to Apollo.
- **Draft from keywords** (per Jack: "i want to enter keywords basiclly and
  then have it auto draft a list off those keyword industry words or title
  even … this is going to help ensure all leads are being hit"). A box at
  the top of the Refresher: commas mean any of these; within one part the
  All leads keyword syntax (every word, "phrase", -leave out). Match in
  Anywhere / Title / Industry / Company / Note (the scanned note; the raw
  note stays locked). "Strong Signal only" is on by default; off adds Needs
  Review, never Bad Leads. Same eligibility, cap, email rule and Accept as
  every suggestion; no minimum size (`draftFromKeywords`).
- Suites: `refresher` (49), `refresher-live` (28). Note for live suites:
  the runner reads the last "N / M" in the output as the score, so never
  put a slash count in a check name.

### 2026-10-22: Main Scanner results — one summary bar, details in a dropdown (scanner-platform-v29)

Per Jack, on the stack of panels above the results table: "Include them
should be dropdown so the leads below that are scanned can take up more
page", then "go through all this and lets make sure the ui looks great and
friendly". Layout only: no rule, count or download changed.
- **One bar** (`.scan-summary`, `Scanner.tsx`): the four counts as compact
  chips (Rows scanned / Strong Signal / Needs review / Bad leads, still
  `.kpi-row` / `.kpi` / `.kpi-value`) and, on the same line, the downloads
  (still `.dl-strip`: Dynamics, M365 / Azure, All Strong Signal, ✎ rename).
- **The Apollo download choice is a dropdown** in that bar
  (`select[aria-label="Leads already in Apollo"]`: "Leave out N already in
  Apollo (M Strong Signal)" / "Include N already in Apollo"). It replaces
  the checkbox, the "Include them" button and "Leave them out again".
- **Scan details** (`details.scan-fold`, closed by default, remembered in
  localStorage `scanDetailsOpen`). The summary line always shows the facts:
  N processed · N no signal · N duplicates merged · N already in Apollo
  (by email / by name only) · Not checked against Apollo yet · N companies
  to look up. Opening it shows the "Downloads hold N of M" sentence, the
  "Offer Apollo company look-up after each upload" toggle (moved out of its
  own row) and the company look-up panel with its Enrich button.
- The empty actions row above the bar only renders when
  `SHOW_LIBRARY_FILING` is on.
- `apollo-roster-live` re-pointed to the dropdown and the new wording
  (same facts).
- Not done: Custom and CSP scanners (`Scanner2.tsx`) keep their own layout.

### 2026-10-27: hosting on Azure Static Web Apps, like echo.wiredcio.com (scanner-platform-v29)

Per Jack: "i need to push this to git hub to make live so its a live link not
an artificact", then "i want it to be live like our other stuff such as echo
or switchboard". echo.wiredcio.com could not be inspected (blocked by this
session's network), so the setup is the standard one for a Microsoft shop:
- **`.github/workflows/deploy-vault.yml`**: on push to `scanner-platform-v29`
  (or by hand) it publishes the committed bundle as `index.html` plus
  `deploy/` to Azure Static Web Apps. With no `AZURE_STATIC_WEB_APPS_API_TOKEN`
  secret it logs a notice and publishes nothing.
- **`deploy/staticwebapp.config.json`**: every route needs the invited
  `vault` role (Azure role invitations, Free plan, up to 25 people); 401 →
  Microsoft sign-in; GitHub/Twitter sign-in disabled; noindex, no-store.
  The in-app sign-in still runs after it. This meets the Access & ownership
  bar (a real login in front of a network-reachable build).
- **`deploy/403.html`**: signed in but not invited.
- **`DEPLOY.md`**: Jack's one-time steps (create the Static Web App, add the
  token secret, invite jack@/carly@ with role `vault`, CNAME
  vault.wiredcio.com, Backup → Restore the data).
- **Off claude.ai there is no `window.claude`**: live Apollo pull/check,
  enrichment, website visits and Claude-read "Ask for leads" do not work
  there (the built-in reader and sync-file import still do). Server-side
  Apollo + shared data is the next, separate decision.

### 2026-10-27: hide leads already on a list (scanner-platform-v29)

Per Jack: "filter out leads added to a list so if i upload a csv to scan i
can remove ones i added to a list or even in all leads". Approved: lists he
built count, smart lists don't; hiding also keeps them out of downloads.
- **One matcher** (`lib/leadLists.ts`): `listMatchIndex(lists)` indexes every
  list without a `rule` (hand-built, snapshots, Refresher hand-offs, cycled
  ones too); `listsHolding(idx, {email, contact, company})` matches on the
  same email, or the same FULL name at the same company (`normCompany`, so
  "Acme Inc." = "ACME"). First name alone, or a name with no company, never
  matches. `onPickedList(idx, lead, "any" | listId)`.
- **Main Scanner**: a "Leads already on a list" dropdown in the download bar
  (Show / Hide N on any list / Hide N on <list>), an "On a list" badge per
  row, and "N already on a list (N hidden)" in Scan details. Hiding is a
  facet (`hideIds`), so the table, every count and every download agree.
- **Custom + CSP** (`Scanner2.tsx`): the same dropdown in an "Already on a
  list" note; a `listed` test in `tests`, so counts and downloads follow.
- The scanner choice is remembered (localStorage `scannerListHide`); a list
  that no longer exists reads as Show.
- **All leads**: the same dropdown in the filter row (`listed` filter key,
  counts honour every other filter) with a "Hiding leads on …" chip; the
  Export button follows the filters.
- Suites `list-match` (17), `list-hide-live` (20).

### 2026-10-27: the live artifact is where Jack updates (supersedes "do not publish")

Per Jack: "the artifiact here is what i like updating". When he says push /
update "here", rebuild, `git push`, AND republish the live artifact
(https://claude.ai/artifact/2WaD4fwZLow1XKwKrdUwEh), same URL. Omit
`capabilities` so the stored set carries forward. Since Version 72 that is
downloads + 13 Apollo tools (apollo_phone_calls_search and
apollo_emailer_messages_search added, approved, read-only). A republish that
ADDED `sample` was declined, so don't change access without asking.

### 2026-10-27: recycle from where the sequence ended; "Where it stands" filter (scanner-platform-v29)

Per Jack: "i need a simple way to check leads in here agasint apollo so i
know when to recycle a lead to a new sequence", "the end goal is to never add
the same lead to two sequences or add a lead we have already spoken with and
have clear next steps to a sequence again", and "a straight forward filter
option in all leads to never reached or never contacted, contacted not
interested, meeting was booked/ongoing conversations or next steps are fully
set … so i can hit leads that havent gone anywhere as much as i want".
- **Recycle rule (`lib/recycle.ts`), "Both"**: Ready when 3+ unanswered calls
  OR an Apollo sequence ended with no reply / conversation
  (`why: "sequence-ended"`), then the 22-day rest from the last attempt or
  the sequence end (`finishedAt`). Works on the live link, where the check
  reads sequences but not calls (`callsUnknown`).
- **Never recycled**: `statusOf(l)` is checked first — meeting, reached
  (incl. a status set by hand, and Apollo's end reasons replied / talked /
  info requested / pending review / call back) and in-sequence (incl. the
  pulled Apollo uploads) can never read Ready. Unsubscribed / opted out =
  Do not contact; every sequence bounced = Email bounced. Not interested
  still comes back after 6 months (Jack's earlier rule).
- New stage **Never sequenced** (`fresh`): checked and not in Apollo, or in
  Apollo with no sequence. A first sequence, not a recycle.
- Recycle tab: "Check leads in Apollo" panel (batch 25-400 or all due,
  Strong Signal first, skips Bad Leads, account-manager-only and anyone
  checked in 7 days; the same read-only run as Home). Reason filter gained
  "Sequence ended, no reply"; `recycleWhyLabel` words every reason.
- **All leads "Where it stands"** (first row of Main filters, faceted
  counts, chip): Hasn't gone anywhere / In a sequence now (active or just
  downloaded for one) / Not interested / Meeting / next steps set (meeting,
  real conversation, or a deal/meeting on file). `whereOf` in AllLeads.tsx.
- Suites: `recycle` +17, `recycle-live` re-pointed to the new rule (FEW CO
  is now Ready by sequence end; FRESH CO is Never sequenced) +4.

### 2026-10-27: pick several months at once in All leads (scanner-platform-v29)

Per Jack: "i need to be able to view multipls months at a time so i can view
strong leads of certain months i want to group them together to go into just
strong signals with dynamics then check them all where they stand and go
axctiong them off into a dyanmics targeted email paln".
- The period strip is multi-select (`periodKeys`, AllLeads.tsx): clicking a
  month (or quarter) adds it, clicking it again removes it, "All months"
  clears. The chip reads "Received Jul 2026 + Aug 2026". Counts still honour
  every other filter.
- The rest of his flow already exists on the same page: Grade → Strong Signal,
  Product line → Dynamics 365, "⟳ Check N in Apollo" over everything matched,
  "Where it stands → Hasn't gone anywhere", then Add N to list (campaign tags
  / cycle) or Export for Apollo.
- Suite `lead-chat-live` +3 (add a second month, both show, remove it).
- Stashed, not committed: an unfinished Apollo activity pull + sequence-owner
  fallback (`git stash list`, "WIP: Apollo activity pull"), stopped by Jack.

### 2026-10-27: October 2025 is the earliest month (scanner-platform-v29)

Per Jack: "october of 2025 is the ltest back to go".
- `SHEET_WINDOW.from` "2025-07" → "2025-10" (`lib/leadFiling.ts`): Sheet
  45–82 now spread over October 2025 – April 2026, so no sheet is estimated
  earlier than October 2025 (Sheet 75 moves from ~Feb to ~Mar 2026).
- `VISIT_WINDOW_FROM` "2025-07-01" → "2025-10-01" (`lib/webVisits.ts`):
  website-visit checks look back to October 2025.
- A file whose own name or contents carry a real date before October 2025
  still files under that real month; nothing is clamped or invented.
- Suites re-pointed: `sheet-dates-live` (Sheet 75 → ~March 2026),
  `web-visits-live` (from 20251001).

### 2026-10-27: All leads month strip cleaned up + From/To range (scanner-platform-v29)

Per Jack: "still in all leads", "i need this to be much cleaner", "select all
the files from last october to this may … pick all the strong dynamics leads
… download them together".
- `viewMonthKey` / `shortMonthLabel` / `EARLIEST_MONTH` (`lib/leadFiling.ts`):
  the month views drop the estimate mark (an estimated month joins the real
  one) and fold anything before October 2025 into "Oct 2025". Used by the
  period strip, the Uploaded file picker groups, the Received column and
  smart rules' `arrivalMonth`. The lead record still says "~March 2026 (est.)".
- Strip: short labels ("Mar 2026"), wraps instead of scrolling, the long
  explainer moved into a hover title.
- Range: "From … to …" selects every period between them; the chip reads
  "Received Oct 2025 – Apr 2026 (7 months)". Clicking a chip clears the range.
- Suites: `sheet-dates-live` 9 → 12 (pre-Oct CSV, range, chip),
  `lead-chat-live` locator re-pointed to short month names.

### 2026-10-27: re-uploads skip Apollo look-ups already done; refresh names files to re-upload (scanner-platform-v29)

Per Jack: "if it is already scanned and populated here it doesnt have to do
that the point of this was to update all the notes", "is there an easier
way to mass push it".
- **Save & check** (`App.tsx`, `fileLeadsAndCheck` effect) now runs only
  `leadsDueForApollo(inUpload)`: a lead checked in Apollo in the last 7 days
  is not looked up again. The strip says "N already checked this week,
  skipped", or "every lead … was already checked" when none are due.
- **↻ Refresh with today's rules** is the mass update: it rewrites every
  lead's newest note from its saved CSV row, no re-upload. `refreshMainNotes`
  takes an optional `missing` map; leads with no saved row are counted by
  file, and All leads shows "N have no saved CSV row · re-upload N files"
  with the file list. Only those files need re-uploading.
- Suites: `upload-check-live` 26 → 28, `note-refresh-live` 16 → 18.

### 2026-10-27: All leads table columns; raw-note password is 2828 (scanner-platform-v29)

Per Jack: "contact storing needs to be more ui friendly some of the columns
are not needed … first last name, title, company, signal type and product
line from what month and where it stands in apollo … meetings", then "no
recycle no touchpoints no uploads … thats hidden", and "all passwords for
raw are 2828".
- Default columns: First name (pinned) · Last name (copy button) · Title ·
  Company (email-lane / visited pills) · Signal · Product line · Month ·
  Apollo · Meetings · Scanned note. Hidden by default, one click in
  Customize: Touchpoints, Recycle, Uploads, At company, Outreach,
  Disposition, Sequence. `splitName` splits on the first space.
- Preference key moved to `allLeadsHiddenParts2` (`DEFAULT_HIDDEN_COLS`);
  hidden panels carry over from the old key.
- Raw-note password is now 2828 (`RAW_NOTE_HASH`, `lib/rawNoteLock.ts`).
- Suites that read hidden columns show every column via an init script;
  `dashboard-live` matches names across the first/last cell break.

### 2026-10-28: All leads → Files tab; file filter in the main row (scanner-platform-v29)

Per Jack: "filter by the specific csv file and see what the months on all
leads have file wise", "filter this however i want by which files and
months", "strong signal or not dynamics or m365azure whatever".
- **Files** sub-tab (`components/Files.tsx`, first tab in All leads): every
  uploaded CSV grouped by the month it is dated, newest first. Date per file
  (`fileDates`, `lib/leadFiling.ts`): the date in its name, else a Sheet
  file's estimate ("~"), else its leads' received date, else upload day;
  month via `fileMonthKey` (folds pre-Oct 2025 into Oct 2025). Columns:
  Dated, Scanner, Leads, Strong / Review / Bad, Checked in Apollo.
- Grade switch and Product line select narrow every file's counts. Tick
  files (or a whole month) → "Open N files in Leads"; click a file name to
  open just that one. Leads opens with the files, grade and product line
  already applied (`FilesPick` → `initialFiles`/`initialVerdict`/
  `initialLine`).
- Leads: the Uploaded file picker moved into the always-visible filter row
  (after Scanner); several files picked read "N files picked" with a chip.
  Read-only; nothing is written.
- Suite `files-live` (9).
- **Edit date / Delete / Rescan per file** (per Jack: "be able to edit where
  it stored with which month and delete", "rescan the files once in files",
  "see the same style view ... as with the main scanner when i first upload
  a csv before saving"):
  - Edit date: a date set by hand (`setFileDateOverride`, localStorage
    `fileDateOverrides`, not in the backup) beats every automatic rule,
    Sheet estimates included. `fileDates`, `fileMonthKey` and `arrivalOf`
    (`manual: true`) read it, so the file and its leads move month
    everywhere. "· set" marks it; Reset goes back to automatic.
  - Delete (confirm states both counts): leads that came only from that
    file are deleted with their raw notes (`deleteLeads`, `dbBulkDelete`,
    `removeRawNotesForFile`); leads also in another file stay and lose this
    file's name. Lists, Library, History untouched.
  - Rescan: a Main file is rebuilt from the CSV rows saved with its leads
    (`rescanFilesInScanner`, App.tsx) and opened in the Main Scanner exactly
    like a fresh upload; nothing is stored until Save. Custom/CSP files, and
    "↻ Refresh notes", rewrite notes and verdicts in place
    (`runNoteRefresh` on a subset; the rules marker only moves on a full
    run). Leads saved before rows were kept are counted and named.
- **Removed from All leads** (per Jack: "remove this section", "remove"): the
  Apollo standing tiles and the Email deliverability panel are hidden once
  for everyone (`allLeadsPanelsRemoved1`); Customize brings either back and
  the Apollo standing tab keeps the same tiles.
- Suite `files-live` 9 → 19.

### 2026-10-28: "Seen before" — the same person on an earlier file (scanner-platform-v29)

Per Jack: "has it been logged by that same contact name in the past so i
dont keep importing contacts to be updated ... marcus bush was in 10/19 and
10/25". Approved: same email, or same full name at the same company; tag +
filter, downloads unchanged.
- `lib/seenBefore.ts`: `buildSeenIndex(leads)` (email and name+company →
  files), `seenFilesFor(idx, person, exclude?)` (oldest first, dated by
  `fileDates`, the same dates Files shows), `seenLabel` ("10/19, 10/25").
  The name key needs two name words and a company, so a first name alone or
  a different Marcus Bush at another company never matches.
- **Main Scanner** (before saving): a "↺ Seen 10/19" pill on any row whose
  person is already stored from an earlier file (this upload's own files
  don't count), and a "Seen before" dropdown: show all / only seen before /
  hide seen before. Table and counts only; `bucketRowsFor` passes
  `seenMode: "all"`, so downloads are unchanged.
- **All leads**: a "Seen in" column (default on, in Customize) listing every
  file date for someone on 2+ files, and a "Seen before" dropdown (seen on
  2+ files / first time only) with a chip.
- Suite `seen-before-live` (13).

### 2026-10-28: rescan gap fixed, All leads faster, three removals (scanner-platform-v29)

Per Jack: "rescanned 19 files ... got 394 dynamics strong signals ... uploaded
it manually into main scanner ... got 496 find the gap and the system is a bit
slow wheres the bug".
- **The gap was the rescan, not the rules.** Files → Rescan rebuilt one row
  per stored lead, so people sharing a stored record (same email, or same
  first name at one company with no email) came back as ONE row, and leads
  first stored by Custom/CSP were skipped. `rebuildFileRows` (`lib/rawNotes.ts`)
  now emits every saved row for that file, re-attaches each row's own note
  (or the nearest earlier one), and `rescanFilesInScanner` no longer filters
  by source. Probe `rescan-roundtrip` (6): direct 9 / rebuilt 9 (was 6).
  Leads saved before CSV rows were kept still can't be rebuilt; the count is
  in the History tag "Rescanned from Files (N saved before …)".
- **Lag** (40k seeded leads, `lag-probe`): `shortMonthLabel`/`monthLabelOf`
  called `toLocaleDateString` per lead per render; now cached per key. The
  per-lead All leads build (`derivedCache`), the email-check index and the
  Seen-before map are kept across visits (module-level, keyed on the inputs'
  identity). Typing in search 627 → ~170 ms of freezes; reopening All leads
  880 → ~310 ms; first open still ~750 ms.
- Removed (per Jack): All leads' Apollo panel (`allLeadsPanelsRemoved2`,
  Customize brings it back); the working-sequence lists from Lists
  (`SequenceLists.tsx` and its suite deleted). All leads' note wraps to three
  lines at 13px.

### 2026-10-28: run a list against Apollo (scanner-platform-v29)

Per Jack: "in the lists tab i need to be able to run these against" Apollo.
- Each list row is matched to its stored lead (same email, or full name at
  the same company — `seenNameKey`) and shows its Apollo standing
  (`apolloDetailOf`, `ApolloStatus.tsx`: the same answer All leads gives),
  sequence, step and Apollo's end reason. A row not saved in All leads reads
  "Not stored" and is not looked up.
- "⟳ Check in Apollo (N)" per list runs the same read-only check as Save &
  check (the strip at the top, Stop, the hourly cap, anyone checked in the
  last 7 days skipped). The list header sums it up ("Apollo: N ready for a
  sequence · N active · …").
- "Ready for a sequence only" (ended without a conversation, no sequence, or
  not in Apollo — `NEEDS`) narrows the expanded list; the list's Download
  CSV follows it.
- Suite `list-apollo-live` (17).

### 2026-10-28: Dynamics tabs re-cut (scanner-platform-v29)

Per Jack, over several messages: "any note scanned with erp or business
central should be with business central/erp", "Everything else is really
only for fno finance and operations, supply chain management or just
regular supply chain", "none of those should pass through bc or sales",
"customer service should be with sales / crm / customer service", "Wants
Dynamics 365 Project Operations … should be with bc erp", "Wants Dynamics
365 (30 users) … should be with sales", "field service can be added there
just not if its tied to finance and operations or supply chain".
Supersedes the earlier BC / Sales-CRM / SCM tab notes above.
- Every Dynamics lead lands in exactly one tab, top-down (`scanRowPlatform`,
  `lib/detection.ts`):
  1. **Everything else**: F&O, Dynamics 365 Finance, FnO, supply chain / SCM
     (`DYNAMICS_OTHER_TAB_RE`). Wins even when BC or Sales is named too.
  2. **Business Central / ERP**: "Business Central" or "ERP" anywhere (a
     partner named "ERP Transformation" counts); Project Operations, Human
     Resources, Commerce, GP/NAV/AX/SL, Power Platform
     (`DYNAMICS_BACK_OFFICE_RE`); or an accounting / project need when no
     customer-facing app is named.
  3. **Sales / CRM / Customer Service** (tab renamed): everything else —
     Sales, CRM, Customer Service, Field Service, Marketing, Customer
     Insights / Engagement, and a bare "Dynamics 365".
- My calls, not Jack's words: HR, Commerce and Power Platform → BC / ERP;
  Marketing → Sales.
- The note says "Wants a sales platform:" only when the row names Sales /
  CRM / Customer Insights.
- Real files (Book9-30 + strong-signal export, 402 Dynamics leads):
  Sales 79 → 135, BC 165 → 219, Everything else 158 → 48. 12 leads that
  name Business Central and also supply chain / F&O moved to Everything
  else.
- `NOTE_RULES_VERSION` bumped. `dynamics-views` 55 → 64 (Jack's examples);
  four old assertions re-pointed to the new rule.

- **Follow-up the same day (supersedes the order above).** Per Jack: "if the
  word business central is in it its good to go to business central erp not
  everything else", then "if fno is there everything else". Order now:
  F&O (incl. D365 Finance, FnO) → Everything else; Business Central named →
  BC / ERP; supply chain → Everything else; ERP / back office → BC / ERP;
  the rest → Sales / CRM / Customer Service.
- **Bug fixed: the tab read every column.** A contact titled "VP of Supply
  Chain" or an address like supplychain@… sent real BC / Sales leads to
  Everything else. The tab now reads the notes and Product Area only (the
  whole row only when a file has no notes column).
- **F&O in any wording always goes to Everything else** (per Jack: "anything
  to do with fno is anything else"): F&O, F and O, FnO, Fin Ops, Finance &
  Ops, D365 Finance, Finance and Supply Chain (`DYNAMICS_FNO_TAB_RE`). A
  note that lists D365 Finance only as a pitched option still counts.
- Real files after: Sales 135 / BC 229 / Everything else 38.
  `dynamics-views` 64 → 75.

### 2026-10-28: Delete works inside the artifact; active leads left out of list downloads (scanner-platform-v29)

- **Delete did nothing on the live page.** Per Jack: "make sure the delete
  button works in lists". The artifact frame blocks the browser's own
  confirm() popup, and a blocked confirm() answers false at once, so every
  Delete read as Cancel. `confirmAction` (`lib/confirmBox.ts`) uses the
  browser popup where it works and asks in the page when it comes back
  false faster than anyone could click. All 12 confirm prompts use it
  (Lists delete and cycle, History, Files, Library, Scanner, All leads,
  Dispositions). Suite `list-delete-live` (9) runs the app inside an
  iframe sandboxed the same way.
- **Active in a sequence: kept on the list, left out of its download.** Per
  Jack: "if in lists it checks in apollo and is active in a sequence we
  want to have the option to override those leads being added or not
  allowed to be downloaded but stays in the list". After a list's Apollo
  check, an Active lead stays on the list and is left out of "Download CSV"
  (the button says "N active left out"). Override per list (a dropdown,
  `LeadList.includeActive`) or per lead (an "Include" tick in the Apollo
  cell, `LeadList.includeRowKeys`); both optional, saved with the list.
  `list-apollo-live` 17 → 25.

### 2026-10-28: a list beside its Apollo sequence; Apollo standing trimmed (scanner-platform-v29)

Per Jack: "pull up a certain sequence owned by jack and carly with the list
here side by side to see which leads got added and which didnt so i can note
why whether its a email domain issue meeting booked or what", "search it by
campign name and name the cmapaign name the sequence the list is for", "so i
can start fully managing the leads in apollo … built off a list".
- **🔗 Pick sequence** per list (`SequencePicker`,
  `components/ListSequenceCompare.tsx`): read-only Apollo sequence search by
  name (`searchApolloSequences`, `lib/apolloLive.ts`, `q_name`; shape
  rehearsed live on "Dynamics Email Sequence"), or a sequence already seen
  on the leads/roster (works without Apollo). Picking sets
  `LeadList.targetSequence` / `targetSequenceId` / `targetSequenceOwner` and
  the campaign name. Owner comes from Apollo's owner id via `TEAM_USERS`,
  else the name. Lists has a search box (name, campaign, sequence, tags).
- **⇄ Compare with sequence** (`ComparePanel`): left, every list row
  "✓ Added" (status, step, added, Apollo reason) or why not (`compareRow`,
  `MISS_META`), most decisive first: not saved, deal/meeting on file,
  meeting booked, not interested, active in another sequence, already had a
  conversation, no email, personal domain, bad email, catch-all not
  green-lit, not checked, not in Apollo, never sequenced, ended another
  sequence. A note per row (`LeadList.rowNotes`), filters by reason, and a
  comparison CSV. Right: people known in the sequence but not on the list
  (`sequenceOnly`: pulled uploads + checked leads; incomplete by nature,
  said on screen). Nothing is written to Apollo.
- **Apollo standing tab trimmed** (per Jack, "this needs to be removed from
  the all leads view"): the pull bar, the standing tiles and the "Main
  sequences, active" line are gone. The standing filter is a dropdown
  (`select[aria-label="Apollo standing"]`, counts in each option);
  "⟳ Refresh from Apollo" is a small button at the end of the toolbar (last
  pulled date on hover).
- Suites: `list-apollo-live` 25 → 39; `apollo-check-live`, `in-apollo-live`,
  `touchpoints-meetings-live` re-pointed from tiles to the dropdown.

### 2026-10-28: list vs sequence compare — one filter, forced re-check (scanner-platform-v29)

Per Jack, on the compare filter counts: "lets try and make this cleaner",
"simplify those filterting fields", and "In Apollo, never sequenced (123)
these are active in the dynamics sequence".
- **One Show dropdown** replaces the reason chips: Everyone / ✓ Added /
  Not added, then five groups (`MISS_GROUPS`: Can add now, Email problem,
  In another sequence, Don't add, Check first), each with its reasons
  underneath when it has more than one. A stacked bar and a plain legend
  sum it up. 50 rows a page.
- **Why the 123 read "never sequenced"**: their Apollo data predates the
  sequence. Dynamics Email Sequence was created 2026-10-27; the uploads were
  last pulled 2026-10-16, and a lead checked in the last 7 days is skipped.
  "↻ Re-check N not added" in the compare panel looks every stored, not-added
  lead up again now, ignoring the 7-day skip (`uploadCheckForce`, App.tsx;
  `onCheckLeads(keys, label, force)`). Read-only, 400 an hour.
- `sequencesForLead` now merges sources: a live check wins for every
  sequence it names, and a sequence only the pulled uploads know is added,
  so either source seeing the lead in the sequence counts as added.
- Suite `list-apollo-live` 39 → 44.

### 2026-10-29: lists remember who was sent to Apollo (scanner-platform-v29)

Per Jack: "i uploaded 830 into apollo but it says 872 in the list we need to
it catch the already added ones for the future". 872 − 830 = 42 leads active
in another sequence, skipped by the download. The download button now reads
"⬇ Download N leads" with a separate "skips …" note (per "Download CSV (830,
42 active left out) this is nonsense").
- `LeadList.sentAt` (rowKey → when) is stamped when a list is downloaded, or
  by "✓ Mark N as sent" for a list uploaded before this existed (confirm).
  `sentIndex` / `sentRecordsFor` / `stampSent` (`lib/leadLists.ts`) match a
  person the list way: same email, or full name at the same company.
- Another list's download skips anyone already sent from a DIFFERENT list
  ("skips N sent from another list"); each row says which list and when.
  Override per list (`includeSent`, "Sent from another list in <name>") or
  per row (the same Include tick). A list's own sent rows still re-download.
- Compare: a lead sent from this list counts as added ("✓ Sent to Apollo",
  "N sent, not seen in the sequence by a check yet") until a check finds it.
  The re-check button now reads "Re-check N not seen in the sequence".
- Suite `list-apollo-live` 44 → 52.

### 2026-10-29: lists flag leads whose Apollo check is out of date (scanner-platform-v29)

Per Jack, after deciding against an Apollo API key ("i am the only one who
uses this"): the claude.ai connector stays the only Apollo path; no server,
no stored key. Instead, stale Apollo data is surfaced where it bites.
- `staleReason(row, list)` (`ListSequenceCompare.tsx`): a stored, not-added
  lead (deal/meeting on file excluded) whose `apolloCheckedAt` is before the
  row was sent from this list (`sentAt`, full ISO) or before the sequence was
  created (`LeadList.targetSequenceCreatedAt`, set by the picker from
  Apollo's `created_at`). Never-checked leads keep their own reason.
- The list header shows "⚠ N need a re-check" (opens the comparison); the
  comparison shows a banner with "↻ Re-check N", a forced read-only lookup
  of just those leads. The flag clears once they are re-checked.
- A list whose sequence was picked before this field existed has no created
  date until the sequence is picked again; the sent-date check still works.
- Suite `list-apollo-live` 52 → 56.

### 2026-10-29: All leads — Dynamics breakdown filter, actions bar cleaned up (scanner-platform-v29)

Per Jack: "need to be able to filter in strong leads into dynamics then the
breakdowns as it follows with erp bc and sales crm then eveyrhting", and on
the bulk bar: "this needs to be cleaned up and way better filter options".
- **One Dynamics tab rule.** `dynamicsTabOfText(said)` /
  `DYNAMICS_TAB_META` / `DYNAMICS_TAB_ORDER` (`lib/detection.ts`) is the
  F&O → BC named → supply chain → ERP/back office → Sales order from the
  2026-10-28 re-cut, now one exported function the scan itself calls
  (`scanRowPlatform`), so the scan and All leads cannot disagree.
- **`StoredLead.dynamicsView`** ("bc" | "sales" | "other"): set by
  `leadInputsFromResults` from the row's flags, carried by `mergeLeads`
  (cleared if the product line changes), and refreshed by
  `withRefreshedScan`. `NOTE_RULES_VERSION` bumped so every stored Main lead
  gets it on next load. A lead without it (Custom, or no saved CSV row) is
  read off its note + product area with the same rule.
- **All leads**: picking a Dynamics product line shows a "Dynamics view"
  select (All Dynamics 365 / Business Central / ERP / Sales / CRM /
  Customer Service / Everything else (F&O, supply chain)) with faceted
  counts and a chip; leaving Dynamics clears it. Grade switch → Product line
  → Dynamics view is the Strong → Dynamics → breakdown path.
- **Actions bar**: one line reads "N matched · actions apply to all, or tick
  rows" (or "N selected of M"); Add to list, Check in Apollo (batch,
  Re-check this week's), Export selection stay in view. Set status, the
  Apollo sequence queue, website visits and company enrichment moved behind
  "More actions ▾", each only shown when available. "Check 0 in Apollo"
  became "✓ All checked in Apollo this week". Batch reads "400 at a time".
- Suites: `dynamics-filter-live` (10, new); `web-visits-live` opens More
  actions first.

### 2026-10-29: code review — lag on open, nine data bugs, an error screen (scanner-platform-v29)

Per Jack: "Check code for anything breaking, not well built and check for
any errors. lagging to be improved", after "vault will not pull up".
Measured at 40,000 seeded leads with raw notes; two report-only reviewers
read lib/ and the components, and every finding was reproduced before it was
fixed. Grades, filters, downloads and Apollo access are unchanged except
where a bug was producing the wrong answer.
- **The lag Jack hit was the note refresh on open.** After a version that
  bumps `NOTE_RULES_VERSION`, `refreshMainNotes` re-scanned every lead in
  chunks of 250 with a 0 ms yield: the first 20 s were ~16 s frozen (164
  freezes, up to 366 ms), which reads as "won't pull up". It now works in
  12 ms slices (`SLICE_MS`, yields via MessageChannel): ~1.7 s of freezes over
  the ~19 s refresh, clicks answer in ~0.3 s while it runs.
  `centralTodayMs` (detection.ts) built an Intl formatter per timeline phrase,
  ~190 ms per pass; now cached a minute.
- **Note refresh**: wrote back only notes/tier/score/productArea, so
  `dynamicsView` was never stored (the 10-29 Dynamics filter fell back to the
  note). It also wrote stale copies over leads deleted or re-uploaded while
  it ran; it now applies only to leads still present whose note is unchanged.
  And it graded the newest note against the OLDEST saved CSV row (`appendRow`
  stores newest first, the refresh read the last): `newestRow()`.
  `NOTE_RULES_VERSION` bumped to `2026-10-29-newest-row` so this reruns.
- **Recycle**: a hand-set Not interested was ignored (Ready after 22 days); it
  now rests `notInterestedMonths` from when it was set, with or without
  Apollo data. Bare Apollo dates ("2026-08-01") were read as UTC midnight, so
  every rest date was a day early west of UTC.
- **Roster**: the "two people share this name" rule compared names to
  themselves and never fired; a second John Smith with another email now
  makes the name ambiguous instead of borrowing the first one's sequences.
- **contactStateOf**: an Apollo end reason "Not interested" read as "Contact
  made" (`SEQ_TALKED_RE` contains "interested"); now a no.
- **combineNotes**: `ASK_TAIL_RE` had `/i`, so an older note reading
  "wants to ask how much 40 E3 seats cost" was cut to "wants to". Now only a
  sentence-initial capital "Ask".
- **Local days**: `arrivalOf`, `fileDates`, smart rules' `daysAgo` /
  `lastTouch` and the Refresher's `daysAgo` sliced UTC ISO strings, so an 8pm
  upload on the 31st filed under next month. `localDay()` (leadFiling.ts).
- **Stale state**: an Apollo sync import used the leads from the render that
  started it (wiping check results that landed meanwhile); list rename/
  delete/meta/cycle/save used the lists from before a dialog. Both read
  refs now (`leadsRef`, new `leadListsRef`).
- **Pages**: the list-vs-sequence compare, All leads and Apollo standing
  tables could sit past the last page after a check moved rows out of the
  filter (empty table, pager hidden). The shown page is clamped.
- **`dbGetMany`** had no `onabort`: an aborted read left the caller waiting
  forever.
- **Error screen**: there was no error boundary, so one view's render error
  blanked the whole app on every reload. `ViewErrorBoundary`, keyed on the
  view, shows the error with Try again / Go to Home; the sidebar stays.
- Lint: 4 errors → 0 (two intentional control-char regexes annotated).
- Suite `review-fixes` (16): 7 of its behaviour checks fail on the old code.

**Found, NOT changed — need Jack's call:**
- Lists key rows on first name + company (`listRowKey`, `addExportRowsToList`),
  so John Smith and John Doe at one company collapse to one row, and the
  Refresher / campaign "Also on" treats them as one person. Changing the key
  changes every stored list's row keys (sentAt, notes, includes), so it needs
  a migration plan.
- `fileDates` (Files tab) and `receivedOnFromFileName` (leads) parse file
  names differently ("Book(9-20).csv" uploaded in 2027 → 2027-09-20 vs
  2026-09-20; "Book 2-30.csv" → an invalid date).
- Verifier import: a 0–1 scale "1" reads as 1, and a 0–100 file whose top
  score is ≤10 is scaled ×10 (deliverability.ts:146, :192).
- Remaining lag: first open of All leads ~0.7 s, Refresher/Leads tab ~0.3 s,
  every Lists render recomputes each list's download/sent counts, and an
  expanded list renders all its rows.

### 2026-10-29: Needs Review / Bad Lead notes are always scanned; Ask for leads reads topics and plain words

**Raw note showing as the scanned note.** Per Jack, naming Bill Christo
(Regional One), Reto Giovanoli (Mears), Ahed Nahhas (Toledo Clinic), Andy
Kummerer (Buckeye Pools) and others: "raw and scanned are the same …
needs reviewed and bad lead should store as scanned with the new note
updated i want no visibility of the raw note without the pin code … thats
where the gap is."
- The gap: a Main row with no Dynamics / M365 / Azure / licensing signal is
  stored as "No signal" (shows as Needs Review), and `leadInputsFromNoSignal`
  put the raw CSV note in `notes`. Now `noSignalNote()` (detection.ts):
  `▼ No Dynamics, M365, Azure or licensing signal.` + the row's most relevant
  sentence picked and cleaned like the Main brief's opening (`noteLead`). The
  raw text stays in `rawNotes`, behind the PIN.
- Stored leads are fixed by the note refresh (`unscannedFix`, noteRefresh.ts;
  `NOTE_RULES_VERSION` = `2026-10-29-scanned-not-raw`), narrowly: a note line
  is rewritten ONLY when `isRawCopy` proves it is a copy of the lead's saved
  raw note (same words, or one wholly inside the other, 40+ chars). Main →
  the no-signal line (then today's brief on top if the row qualifies);
  Custom/CSP → `▼ Nothing in the note qualified on this scanner. …`. A lead
  with no saved raw note is left exactly as it is, and so is any note in an
  older scanned shape (CSP "⏰ Renews…"/"$303k on…", Custom "No signal — …",
  older Dynamics "… · 25 seats · partner: X"). The first pass recognised
  "scanned" by shape and an independent review of the diff showed it wiping
  those — do not go back to a shape test.
- The Main Scanner's Non Relevant tab showed each row's raw note; it now
  shows the same scanned line.
- `stripSnippetPrefix` accepts a mark with no score (the no-signal line).
- The lead view's "New note · today's rules" read the oldest CSV row; it now
  uses `currentMainNote` (newest row), same as the refresh.

**Ask for leads.** Per Jack: "leads that indicate ongoing support" read as
"Nothing to filter on", "this needs to work much better keyword search
ability built in also the find leads button … doesnt work".
- The button worked, but the built-in reader only knew products, grades,
  dates and contact words, and the page cannot ask Claude (no `sample`
  grant), so the answer was empty. `RULE_TOPICS` (smartRules.ts) turns
  plain topics into keyword OR-groups: ongoing support / managed service /
  MSP / help desk, security, migration, Google, Copilot, reporting, app
  builds. When nothing at all is recognised, the request's own words
  (stopwords and greetings dropped) become the keyword search. Chips read
  "Notes: about ongoing support".
- Rule keywords now also search the lead's ORIGINAL note (`ruleMatches`'
  `rawNote`, from the raw-note index All leads loads once the chat is used).
  It filters on it only; nothing raw is shown.
- `readRequest` time-limits the Claude call (2.5 s to get it, 20 s to
  answer) so the button can never sit on "Reading…".
- Known limit: a smart list saved from such a rule refreshes in Lists
  without the original notes (App does not load that index), so it matches
  on scanned notes only there.

Verified: `review-fixes` 30 checks; a live browser pass (8/8) on a 3-row
file: the no-signal lead's note is scanned and its raw text appears nowhere
in All leads or the Non Relevant tab, "leads that indicate ongoing support"
finds exactly the managed-service lead, and "copier lease" finds the lead
whose original note says it without displaying that text.

### 2026-10-29: Custom and CSP scanners hidden (not deleted)

Per Jack: "custom and csp scanner are not important anymore those were one
time builds … do not delete them, but instead just hide them". The sidebar's
Scanners group shows Main Scanner only; Custom Scanner September and CSP
Scanner sit behind a small, closed "Retired scanners" toggle at the bottom
of that group (`RETIRED_SCANNER_NAV`, App.tsx; open state in localStorage
`navRetiredScannersOpen`). Both still work exactly as before and their
leads, rule sets and runs are untouched. With the sidebar collapsed to
icons they are not shown at all. Suites open the toggle before clicking
either one.

Review follow-ups in the same pass (from an independent read of the diff):
the "Ask" tail is still stripped after "…" or a mark; bare "support" no
longer triggers the MSP topic (only "ongoing support", "IT support", MSP,
managed services, help desk, co-managed, outsourced, support partner);
recycle's 6-month rest applies to a hand-set Not interested only; an Apollo
"Meeting booked" end reason is NOT read by `contactStateOf` (unasked, left
out); smart lists refresh against the original notes like the Ask preview.

### 2026-11-05: move a lead's grade by hand in All leads (scanner-platform-v29)

Per Jack: "in all leads i want to be able to move needs review to strong
signal or bad lead" / "needs review has strong leads". Approved as proposed.
- `StoredLead.gradeOverride {grade, at, was, wasMark?, reason?}`
  (`lib/leadStore.ts`, optional, no migration). While present, `tier` IS
  the hand grade, so every view, filter, download, list and the Refresher
  follow it with no other change.
- `moveGrade` / `clearGrade` / `keepHandGrade` / `gradeOfTier`. Moving to
  the scanner's own grade clears the move (CSP "High priority" counts as
  Strong Signal). `keepHandGrade(prev, next)` runs after every automatic
  re-grade: `mergeLeads` (re-upload), the note refresh loop and
  `requalifyAll`. Those only update `was`, the scanner's latest verdict,
  which "Back to scanner's grade" restores (with its note mark).
- The newest note's ▲ ▸ ✕ mark follows the hand grade. A note with no mark
  (Dynamics briefs carry none) is left alone.
- UI: lead record "Move grade…" select + "✋ moved by hand DATE" + an inline
  reason box for Bad Lead (not `window.prompt`, which the artifact frame
  blocks). All leads → More actions → Move grade, on ticked rows or
  everything matched (confirm above one). The Signal cell shows "✋ moved",
  with the reason and scanner's grade on hover.
- Suites: `grade-move` (23), `grade-move-live` (14).

### 2026-11-05: Dynamics leads that ask for the platform are Strong Signal (scanner-platform-v29)

Per Jack: "alot of the needs review for dynamics from august and september
should be strong review it and change the criteria". Cause, measured on his
9/30 and 10/30 files: the Dynamics hit's own Strong test only knew trigger
words and seat counts, so "wants to use Dynamics 365 CRM for their sales
team ... get a quote, and see a product demo" sat at Needs Review.
- `scanRowUnified` now promotes a Dynamics `mention` to `signal` when
  `newPlatformSignal` holds (wants / would like / evaluating / quote / demo
  / pricing beside the platform) or `dynamicsInboundLine` (Product Area is
  a Dynamics code and the note is the short inbound line naming the
  product: "Dynamics 365 Business Central", "Dynamic ERP"). Campaign codes
  are stripped first (`withoutCampaignCodes`); every Auto-DQ still wins; a
  personal-email-only row becomes a Personal Prospect as before.
- `NEW_MOVE_RE`: `demo\w*` → `demo(?:s|ed|ing)?` ("demonstrating an
  established foundation" was reading as a demo request), and "would like"
  counts before a Dynamics product or "to get/use/see/discuss…".
- Measured: Book9-30 Dynamics Strong 59 → 64, Book10-30 34 → 42, Jack's
  strong-signal export 223 → 237. Empty notes with a Dynamics code, Azure
  or Copilot rows misfiled under Dynamics, and seller milestone notes stay
  Needs Review.
- `NOTE_RULES_VERSION` = `2026-11-05-dynamics-intent`, so stored Main leads
  with a saved CSV row re-grade on next open (hand-moved grades kept).
- Suite `dynamics-intent` (13).
- No August file was in the session; August leads are covered by the same
  rule through the refresh.

### 2026-11-06: Main notes are direct for Document Intelligence, security, MSP / support, Azure infra and migrations (scanner-platform-v29)

Per Jack: "if the lead is about azure document intelligence, security
anything indiciating msp or ongoing support the scanned note is direct for
main scanner", then "azure infrastructure or migrations everything".
Opening lines only; the closing questions are unchanged (see below).
- `NEED_TOPIC_RE` (detection.ts) now also covers Document Intelligence,
  Azure infrastructure (VMs, AVD, landing zone, hosting, backup, site
  recovery, disaster recovery), migrations, switching provider, MFA,
  Defender / Purview / Sentinel; `NEED_VERB_RE` adds use, build, migrate,
  move, host, manage, switch, replace, digitize, extract, automate, set up,
  configure. Such a sentence leads as written.
- A sentence that fits (up to `NOTE_LEAD_MAX + 30`) is kept whole rather
  than cut at the need verb, which split "current IT provider is
  unresponsive and they want a new partner…" into a lead plus a repeated
  pain quote.
- A relative time ("last month", "this year", `RELATIVE_TIME_RE`) is cut
  from a candidate sentence instead of scrapping it as dated: "They had a
  phishing incident last month and want a security assessment" had
  produced "Tenant Support, no products or seat count named in the row."
- Document Intelligence leads: "Wants Azure Document Intelligence." comes
  before the row's own sentence, also on the form-line path.
- A row with nothing quotable says what it is about (`topicNoDetail`):
  "Security need; the row gives no more detail.", "Wants IT support or a
  managed service; …", "Wants to change IT provider; …", "Azure
  infrastructure; …".
- Migrations name what is moving in the row's words ("Migrating 3 on-prem
  Hyper-V servers to Azure."), and "by end of Q1" reads as a timeline.
- `PROVIDER_SWITCH_RE`: wanting a new / different IT partner or MSP,
  switching or replacing the current one, the current IT provider being
  unresponsive, or ongoing Microsoft 365 / Azure support now qualify Tenant
  Support and promote it like MSP language. Never a bare "provider" (on the
  healthcare order-desk logs a provider is a doctor: the first draft made 9
  false Strong Signals on Book10-30; measured after: 0 tier changes on
  Book9-30, Book10-30 and the strong-signal export).
- A bare ERP / CRM the row HOSTS ("a server hosting their ERP system") is
  no longer a Dynamics hit when no Dynamics product is named.
- **Questions kept as approved.** A first pass gave each topic its own ask
  (security, support, switching, Document Intelligence, Azure, migration);
  `snippet-truth` failed on Jack's approved lines ("Wants Azure Document
  Intelligence. Ask how Azure is managed today, internal IT or an external
  partner" is "gold"; general IT / MSP goes to the Azure ask). Reverted;
  `briefTopicOf` remains only for the no-detail opener. Topic questions are
  an open proposal for Jack.
- `NOTE_RULES_VERSION` = `2026-11-06-direct-topics`. Suite `direct-notes`
  (14).

- **Follow-up (11/6), per Jack: "device managemnet, intune … rolling out co
  poliot".** `NEED_TOPIC_RE` adds Intune, Endpoint Manager, device
  management, MDM, Autopilot, enrolling devices and Copilot / Copilot
  rollout; `NEED_VERB_RE` adds roll out, enrol, adopt and "ask" ("Main ask
  is MDM…"). New no-detail openers: "Device management (Intune); …",
  "Copilot; …". Each named topic now leads even when buried mid-note
  (`direct-notes` 14 → 25). Real files: 0 grade changes, 129 notes now
  quote that sentence. `NOTE_RULES_VERSION` = `2026-11-06-direct-topics-2`.

### 2026-11-06: Strong / Needs Review / Bad Leads rebuilt around Jack's rules (scanner-platform-v29)

Per Jack, in one thread: "fix what is in needs review and what is in bad
leads", "anything to do with microsoft dynamics is a strong lead", "Looking
for a Microsoft partner to help us with our Microsoft 365 licensing and
setup, 30 users" — "yes this is strong", "like all these needs review look
strong", "if they want to purchase licenses yes strong lead", and "if it is
an it service firm yes bad lead if it is a software firm yes bad lead if it
is an msp yes bad lead if it explicity says one person company or under 5
yes bad lead thats it for now". Supersedes the 10-13 "Dynamics must be about
a new platform" rule and the seat-floor demotion.
- **Strong** (`scanRowUnified`, detection.ts):
  - Any row that names a Dynamics product (notes, or a Product Area code
    with real notes). Not: Microsoft's scorecard verdict, a campaign name, a
    "has X: yes" flag, the bare word ERP / CRM, or a code over empty notes.
  - A confirmed partner ask, and it now creates a lead on its own
    (`scanRowPlatform` adds a Tenant Support hit from `partnerAskMatch`).
  - M365 / Azure with a stated want beside a Microsoft product
    (`m365WantSignal`), an inbound form line with 5+ ("Defender for Identity
    - 60"), or the inbound header form ("Healthcare - Microsoft 365 Business
    Premium - The customer stated that they want…").
  - Wanting to buy licences (`LICENSE_PURCHASE_RE`: purchase, buy, need N
    licenses, quote / pricing for, renew, add, expand…).
  - No more seat-floor demotion: 5–9 seats with a want is Strong.
- **Bad Leads** fire only on (`ACTIVE_DQ_LABELS`): IT service firm / MSP /
  software firm (`COMPETITOR_DQ_LABEL`; name, domain, industry and "they are
  a software company" now include software), one-person company or under 5
  (`UNDER_FIVE_DQ_LABEL`, `underFiveCompany`: an explicit 1–4 users / seats /
  licences / employees or the licensing engine's count, with no bigger
  headcount in the row; the Dynamics ranking count is NOT used, it read
  "7-3X" in a lead ID as 3). Kept as safety nets (Jack gave no preference):
  explicit opt-outs (unsubscribe, do not contact, remove me, stop
  contacting, went with a competitor, decided against; a bare "not
  interested" / "not a fit" no longer, every real hit was a seller note) and
  purchase already made (his 10-16 call).
- **No longer fire** (labels kept for older stored rows): personal email (a
  Strong lead on one is still tagged Personal Prospect), CRM metadata only,
  CRM opportunity notes (all 99 real hits were "Partner: X" inside real BANT
  notes), happy with current provider, small project / free consultation,
  basic login issue, wants Microsoft's own support, missing company,
  placeholder email, personal / non-business use.
- Real files (Book9-30, Book10-30, the strong-signal export; 1,583 rows):
  Strong 1,045 → 1,382, Needs Review 312 → 124, Bad Leads 226 → 77.
- `NOTE_RULES_VERSION` = `2026-11-06-grade-fixes`: stored leads re-grade on
  next open; hand-moved grades are kept.
- Suite `grade-fixes` (22). Re-pointed, each with a dated note, because they
  pinned the rules Jack replaced: qualification (6), dynamics-intent (3),
  dynamics-views (3), top-priority (partner boundary), seat-count (3, the
  count halves unchanged), sku-truth (1), grade-move-live (fixture).
- **Follow-up (11/6), per Jack: "if it just straight up says dynamics crm
  like needs review does yeah leave it there", "those lots of time are
  inaccurate lead".** A note that is nothing but a Dynamics product name
  ("Dynamics CRM", "Dynamic ERP", "Services - Dynamics 365 Business Central
  -", "dynamics 365 customer engagement") stays Needs Review, whatever the
  Product Area code (`bareDynamicsMention`, detection.ts). A count or any
  other word ("- 20 users", "demo please", "They mentioned Dynamics 365
  once") keeps it Strong. Reverses the 11-05 inbound-line promotion for
  bare lines. Real files: 5 leads Strong → Needs Review (1,377 / 129 / 77).
  `NOTE_RULES_VERSION` = `2026-11-06-bare-dynamics`; grade-fixes 22 → 26;
  dynamics-intent's 5 inbound-line cases re-pointed.

### 2026-11-06: product-line chips count the whole line (scanner-platform-v29)

Per Jack: "counts are off strong signal says 1810 but doesnt add up". The
totals did add up (1,810 + 359 + 190 = 2,359 processed; + 5,568 no signal +
526 duplicates = 8,453 read). Two things made them look wrong:
- "⚑ Wants a partner" was on, so the tabs showed 34, not 1,810.
- **Bug:** a View tab (Google → Microsoft, Business Central, …) stayed
  selected after clicking back to All, and the Dynamics / M365 chips counted
  only that tab (M365 / Azure read 4 while its download held 15). The chips
  now count the whole line (`m365Sub`/`dynSub` "all"), and clicking one
  resets its View tab to All, so a chip always equals the rows it opens.
- "N companies to look up" counts every company in the whole upload (all
  rows, not just leads with a signal); the wording now says so.
- Suite `chip-counts-live` (8), fails on the old code.

### 2026-11-06: the gap between Strong Signal and the download is itemised (scanner-platform-v29)

Per Jack: "strong signals say 2059 then download all strong signal says
1406". The KPI counts the whole upload; the downloads leave out leads
already in Apollo, leads hidden for being on a list, and anything outside
the filters on (Wants a partner, Priority, Duplicates, search). That was
only explained, for Apollo alone, inside the folded Scan details.
- A line directly under the Download buttons (`.dl-gap`, Scanner.tsx),
  shown only when the numbers differ: "Downloads hold N of M Strong Signal:
  X already in Apollo · Y hidden because they're on a list · Z outside the
  filter you have on (⚑ Wants a partner) left out." Each part is one step
  (filters → list hide → Apollo), so they always sum to the gap; "in no
  download file" catches anything else (legacy category).
- Display only: no count, filter or download changed. The old Apollo-only
  sentence in Scan details is gone.
- `chip-counts-live` 8 → 12; `apollo-roster-live` re-pointed to the new
  wording (same facts).

### 2026-11-06: Sep/Oct Strong Signal export audit — count and wording fixes (scanner-platform-v29)

Per Jack, on his 2,059-row Sep/Oct All Strong Signal export: "check these
are all how i want them scanned". Fixed (notes only; 0 grade changes on
Book9-30 + Book10-30, 4 notes read better):
- `dynamicsHeadcountIn` reads the masked text: "Microsoft 365 users" was
  "(365 users)" on 9 rows.
- `PRODUCT_TOKEN_RE` masks version years (LTSC / Office / Visio / Project /
  SharePoint / Outlook 2019–2024): "LTSC 2024 seats" was "2024 seats. Large
  estate."
- The licence matcher skips a product written as "non-X" ("a non-Intune
  MDM" read as "Runs Intune").
- The form-line reader no longer splits a hyphen inside a word ("non-
  profit", "Co-Pilot", "non-Intune"), and drops a trailing period from a
  product field ("Licenses..").
- "(1 users)" reads "(1 user)".
- `NOTE_RULES_VERSION` = `2026-11-06-note-counts`. Suite `note-counts` (8),
  6 fail on the old code.

**Found, NOT changed — need Jack's call** (from the same export):
- 2,054 of 2,059 rows put the full name in First Name with Last Name blank
  (Main download, `buildExportRow`, deliberate earlier choice). Recycle,
  Apollo standing and Reps exports already split it; Apollo's
  `{{first_name}}` merge field gets the full name.
- 93 Strong rows whose note says the deal was lost / reversed ("Looked at
  … Reversed: lost", "staying on google workspace").
- Likely IT firms / partners still Strong (Honu IT & Security, Moser
  Consulting, Prutech Solutions, Data Center Systems, Egen, Chameleon
  Integrated Services, GISI), and contacts on another firm's email domain
  (TAT Technologies @nexustek.com, Jack Morton @rkon.com).
- 46 people appear twice (97 rows) because the company is written two ways
  ("&" / "and", "LLC"); the duplicate check is exact name + company.
- Quoted licence lists keep the source's own numbers ("Office 365 Extra
  File Storage 5,000 seats", "Windows Store for Business 1,000,000").
- Rows with "(1 user)" of a product (MONARCH STEEL, PA Care) are Bad Leads
  under the under-5 rule even when the company is large.

### 2026-11-09: the five Sep/Oct audit fixes (scanner-platform-v29)

Per Jack, "execute" on the five recommendations from his Sep/Oct All Strong
Signal export. Supersedes the 11/6 "under 5" wording above where they differ.
- **Names split in the Main download** (`splitFullName`, `buildExportRow`):
  a file with only a full-name column now downloads First Name = first word,
  Last Name = the rest ("Lee, Mary" is last, first; a suffix stays with the
  last name). Lists key on First + Last (`listNameKey`, `lib/leadLists.ts`),
  so a row saved before the split still matches, and John Smith / John Doe
  at one company are two rows.
- **Lost / reversed deals are Needs Review**: the same test that writes
  "Looked at … Reversed:" / "Row reverses:" into the note
  (`reversalClause`) now also moves the grade. `SUBSTANTIVE_REVERSAL_RE`
  was tightened first (each verb needs the deal or move as its object):
  "lost or deleted data", "won't be until December", "cancelled the old
  invites", "at first they were not interested", "declined to be made
  billing admin" no longer count. A Google lead keeps its Strong.
- **IT firms**: the name rule adds "IT & Security / Networks / Cloud…",
  "Data Center Systems / Solutions / Services" and "<x>tech Solutions /
  Services / Consulting" (not bio/fin/med/health/ag… tech). Two new
  competitor signals: the row names the lead's OWN company as partner
  ("Partner Name: Moser Consulting", or Product Area "Ampcus Inc"), and the
  contact's email is at a different firm whose domain reads as IT
  (TAT Technologies @nexustek.com; their own domain, or their initials,
  never counts). Egen, GISI, Chameleon Integrated Services and Jack Morton
  @rkon.com carry no such cue: move by hand or enrich for industry.
- **The same email is the same person** (`markDuplicateLeads`): rows link
  on exact name + company OR the same email; shared inboxes (info@, sales@,
  admin@…) never link. `dupKey` is still the name + company key.
- **Under 5 is company size only** (`underFiveCompany`): employees, staff,
  "3-person company", "company of 2", or a Number of Employees column of
  1-4. A licence ask of 1-4 ("Copilot Studio - 2 users", "1 user") is no
  longer a Bad Lead; it caps an M365 / Azure row at Needs Review
  (`smallLicenceAsk`) unless the row states a bigger headcount or 5+
  employees. Dynamics, Google moves and partner asks are exempt.
- Real files (Book9-30 + Book10-30): 727 → 718 leads (9 merged by email);
  Strong 548 → 527, Needs Review 121 → 150, Bad Leads 58 → 41.
- `NOTE_RULES_VERSION` = `2026-11-09-audit-rules`. Suite `audit-rules`
  (41); `grade-fixes`' "2 users is a Bad Lead" re-pointed to Needs Review.

### 2026-11-20: All leads opens in ~0.1 s (scanner-platform-v29)

Per Jack: "slow to move from any tab to all leads fix this". Measured at
40,000 leads: ~0.9-1.1 s the first time, ~0.3 s every time after.
- **Cause:** every page sits inside `ViewErrorBoundary key={view}`, so each
  tab change threw All leads away and rebuilt its filter pass
  (`failOf`), sort and faceted counts over every lead.
- **All leads is kept alive** (`App.tsx`): rendered outside the per-view
  boundary (with its own `ViewErrorBoundary`) inside `KeepAliveGate`, a
  memo that renders once on the way out and then not at all while hidden.
  While hidden, `AllLeads` gets `hiddenView` and returns `null` AFTER all
  its hooks, so its built filters, sort, counts and filter state stay in
  memory but no hidden copy of the page sits in the DOM (a first version
  kept the DOM under `display: none`, and six suites read the hidden copy).
  Coming back reuses the built data and draws one page; a lead change while
  away is caught up once on return. Its `key` still remounts it for a preset or a Files pick, so
  those still re-seed the filters. Filters and page now stay where you
  left them when you leave and come back.
- **Pre-built at idle:** 1.5 s after the leads load, on
  `requestIdleCallback`, it is rendered once hidden (`allLeadsWarm`), so
  the first click is fast too.
- Sort comparators on ISO dates use a plain string compare (`cmpStr`)
  instead of `localeCompare`.
- Measured after: every switch into All leads ~0.1 s, first included.
- **Test harness:** 45 suites hard-coded
  `/opt/pw-browsers/chromium-1194`; they now use it only if it exists,
  else Playwright's own browser.
- **Stress check at 40,000 leads** (storage, memory, overload): 44 MB of
  IndexedDB (0.4% of quota); +7 MB heap after 30 round trips (no leak); 20
  rapid tab switches fine; all leads intact after two reloads; no errors.
- **Six suites that were already failing were fixed** (all test-side, no app
  change): `dashboard-live`, `diagnostics-live`, `apollo-check-live` and
  `scanner-downloads-save` used "Mentioned Dynamics 365 in passing" / "They
  mentioned Dynamics 365 once" as their non-Strong lead, which Jack's 11/6
  rule grades Strong; that row is now a help-desk mention (Needs Review).
  `perf-scan` read `performance.memory`, which newer Chromium rounds (it read
  a flat 10 MB before and after a 96 MB scan); it now reads the heap over
  CDP. `csp-download` still needs Jack's real CSP export file.

### 2026-11-22: M365 / Azure sub-categories in the Main Scanner; Power Platform is a product line only; list refresh (scanner-platform-v29)

- **M365 / Azure sub-categories (Main Scanner only)**, per Jack: "filter
  further with dynamics and m365/azure with their sub categories … so i can
  add them just in the scanner". The M365 / Azure View row is now tags
  (`m365TopicsOf`, `M365_TOPIC_ORDER` / `M365_TOPIC_META`,
  `lib/detection.ts`): Google → Microsoft, Other migrations, Document
  Intelligence / app builds, Azure infrastructure, Licensing, Copilot,
  Security, Device management, IT support / MSP, Power BI / Fabric. A lead
  can carry several. Read from the row's own notes and Product Area, never
  the scanned note (its closing question would tag everything Licensing).
  Empty tags are hidden. View filter only: grade, category, downloads
  unchanged. The Lead Library keeps the old two M365 tabs; All leads has no
  M365 sub-filter (Jack scoped this to the scanner).
- **Power Platform is its own product line, not a Dynamics tab**, per Jack:
  "power platform should be its own full cateory with power apps and data
  verse but if it says that and dynamics put into dynamics". The Dynamics
  "Power Platform" sub-tab is gone (Scanner, Lead Library, All leads);
  `dynamicsTabOfText` never returns "power", so a Dynamics note that also
  names Power Apps sits in its normal tab (BC / ERP, Sales, Everything
  else). "power" stays in the type so older rows still render.
  `NOTE_RULES_VERSION` = `2026-11-22-power-platform-own-line`.
- **Lists → "↻ Refresh all from Apollo (N)"**, per Jack: "want a button to
  actually refresh this in lists to check and confirm". Re-reads every
  stored lead on the list now, the 7-day skip ignored (read-only, ~400 an
  hour).

### 2026-11-22: All leads "Count by" — first seen or any file (scanner-platform-v29)

Per Jack: "i got 323 when scanning … 178 in all leads when searching nov
2026 … so theres a big difference". A lead keeps the month it was FIRST
seen (`receivedOn` keeps the earliest), so people already stored from an
earlier file are not in a later month's count. A "Count by" dropdown next to
the month strip (localStorage `allLeadsMonthBy`): **first seen** (default,
unchanged) or **any file it came in on**, where a lead counts in every month
one of its CSVs is dated (`fileDates` + `fileMonthKey`), so a month shows
everyone in that month's files. Smart-list rules still use the first-seen
month. Suite `month-count-by-live` (6).

### 2026-11-22: hand grade moves in the scanner are saved; "any file" is the month default (scanner-platform-v29)

Per Jack: 323 Dynamics Strong in the scanner (Book11-8 + Book11-17) vs 178
in All leads for Nov 2026, "of which 80 i moved from dynamics needs review".
- **Bug fixed:** a grade moved in the Main Scanner (tier toggle / bulk) was
  lost on Save: `leadInputsFromResults` stored the scan's own priority band.
  Now a row whose tier differs from its band carries `LeadInput.handGrade`,
  and `mergeLeads` applies `moveGrade` (reason "Moved in the Main Scanner"),
  so it is a hand grade that re-uploads and the note refresh keep.
  Leads saved before this stay as saved. Suite `scanner-hand-grade` (8).
- Scanning the two files one at a time counted 48 people twice; together
  they hold 275 unique Dynamics Strong (BC 108, Sales 145, other 22).
- All leads "Count by" now defaults to **any file it came in on**
  (localStorage `allLeadsMonthBy2`). With a month picked, a line under the
  strip (`aria-label="Month split"`) says how many came in on that period's
  files and how many were first seen earlier, with "Include them" when on
  first seen. `month-count-by-live` 6 → 10.

### 2026-11-22: Sequence Scanner — filter active leads by disposition (scanner-platform-v29)

Per Jack: "filter by dispotion and select the ones i want when scanning it
to remove". The Active and Flagged tabs gained a **Disposition filter**
(`select[aria-label="Disposition filter"]`, SequenceCleaner.tsx): every call
outcome found on the shown leads' own calls (`history.outcomeTally`) with a
count, plus "Never called", matched **on any call** (default) or **on the
last call**. Then "Select all shown" → "Remove from sequence" (same confirm,
same remove write as before). Changing the filter clears the ticks, so
Remove never hits a lead that is not on screen. Apollo tasks are not read;
"contacted" comes from call outcomes, replies and stage, as before.
`sequence-cleaner` 61 → 65.
- **Finish instead of remove** (same day), per Jack: "click a button review
  what i would want removed from the selected sequence(s) and then remove
  them or just finish their active task and skip all the other steps".
  Fresh check (first tab after a run, the review list) now offers **Finish
  all N (skip remaining steps)** beside Remove all, **Finish N ticked**
  beside Remove N ticked, a per-group Finish all, and a "Tick all shown"
  box. The Active / Flagged bulk bar gained **Finish (skip remaining
  steps)**. Finish is the existing `finishInSequence` (Apollo stop mode,
  already approved): the lead ends in that sequence, the current and every
  later step are skipped, and it stays in the sequence's history as
  finished; Apollo stores the reason (the call outcome, else the Fresh
  check group, else "Finished from Sequence Scanner"). Same confirm that
  names everyone first. Apollo tasks themselves are not completed one by
  one (`tasks_complete` is not in the grant). `sequence-cleaner` 65 → 69.

### 2026-11-22: no "direct with Microsoft" in scanned notes (scanner-platform-v29)

Per Jack: "no more saying direct with microsoft in the scanned notes".
- Main: a Microsoft-direct Product Area adds no clause (`directionClause`);
  `partnerStanceLine` says "Wants to work with a partner." when they ask for
  one and nothing for a direct buyer ("Direct with Microsoft today, wants
  …" and "Direct with Microsoft, no partner." are gone). Dynamics briefs
  drop "Direct with Microsoft." "Wants to buy direct from Microsoft." (they
  ask to buy direct) is unchanged.
- CSP: a Microsoft-direct lane reads "No partner on record." (and "no
  partner yet" in the old one-line note), which is what it means.
- `NOTE_RULES_VERSION` = `2026-11-22-no-direct-with-microsoft`, so stored
  notes with a saved CSV row rewrite on next open.
- Re-pointed to this rule (dated notes): snippet-truth (3), csp-notes (1),
  csp (1), csp-renewal-live (1), docs (1), dynamics-brief (1).

### 2026-11-22: form lines no longer quoted back raw (scanner-platform-v29)

Per Jack: "seems some leads in needs review are coming through as raw scan".
On his November files every note had a head and an ask, but a short form
line was quoted almost whole ("Product - Juneau Bone and Joint Clinic -
Microsoft 365 Business Premium and Microsoft Teams Phone Standard- 30.").
- The form-line reader (`noteLead`, `isProductField`) reads a field listing
  several products (split on and / & / with / plus / comma, each piece up
  to 10 words) and a product named with "for" ("Defender Suite for Business
  Premium"). Those now read "Wants <products> for N users." CRM codes like
  "1C0E" are stripped (`1C[0-9A-F]{2}`).
- Stored notes: a Main no-signal lead's line without a mark is its raw note
  (no-signal leads had no scanned note before 10/29), so `unscannedFix`
  scans it even when no raw note was saved, and the refresh now applies it
  to leads with no saved CSV row. `isRawCopy` matches an exact copy at any
  length (was 20+ chars).
- Note only: grade totals on Book11-8 + Book11-17 unchanged (899 / 2,669 /
  88). `NOTE_RULES_VERSION` = `2026-11-22-form-lines-scanned`.
- snippet-truth 117 → 120, review-fixes 35 → 37.

### 2026-11-22: the previous note travels with the lead (scanner-platform-v29)

Per Jack: "I need to figure out the best way to stack notes for the same
contact … the scanned note for that contact adds a very high level sentence
about the previous data on the lead", then "state previous note on lead",
because an Apollo import "either updates the note for the contact or leaves
the orginal note" — so the history has to be IN the note text or it is lost
either way.
- **One line, at the end of the scanned note**: `Previous note (10/19,
  Needs Review): Wants Microsoft 365 E3 for 40 users.` Read from the earlier
  SCANNED note (never the raw note, which stays behind the PIN), its date
  and its grade mark, cut to `PREV_NOTE_MAX` (130 chars) at a word.
  `previousNoteLine` / `noteWithPrevious` / `previousNoteForScan`
  (`lib/leadStore.ts`).
- Where it shows: the Main Scanner's Notes cell (as a second line) for a
  row whose person is already stored from an earlier file, that scanner's
  three downloads and its Add to list, All leads' Notes cell, and every
  stored-lead export (campaign lists, Apollo standing, Recycle, Reps). The
  Scanner reads the stored lead through `storedLeadFor` (`lib/seenBefore.ts`,
  new), the same email / full-name+company match the ↺ Seen tag uses.
- **Bug fixed: a same-day no-signal line buried the real note.** The same
  person twice in one upload, once with an ask and once with nothing,
  stacked `▼ No Dynamics, M365, Azure or licensing signal.` ON TOP. On
  Book11-8 + Book11-17, 105 leads carried 2+ notes and **79 of them
  disagreed with themselves**. `combineNotes` now treats two lines from the
  same day as one sitting: a no-signal line never joins a real one, and a
  real note replaces a same-day no-signal line. `dropSameDayNoSignal` cleans
  leads already stored that way, from `unscannedFix`. After: 105 → 24
  multi-note leads, **0 mixed**.
- **A no-signal line never outranks a real note, whatever its date** (per
  Jack, "can we make this a rule going forward if there is a previous note
  in here" + "look at the last 3 months of leads and see which need this
  update"). The first pass only caught two lines from the SAME day;
  measuring the two November files showed **11 leads reading "no signal"
  with the reason to call demoted behind it, one of them (American
  Executive Centers) graded High** — the two notes were from different
  days. A no-signal line says only that THAT row carried nothing, which
  `sourceFiles` already records, so `combineNotes` refuses to stack one
  over a real note and `dropSameDayNoSignal` drops every one from a lead
  that holds a real note. A lead whose notes are ALL no-signal keeps them.
  After: 11 → 0; leads holding a 2nd note 93 → 75 (the 18 were redundant
  no-signal lines).
- **Scanning is untouched, proven not assumed** (per Jack, "do not touch
  how the leads are scanned"): grades and product lines across both files
  are byte-identical with and without this change — High 896 / Medium 129 /
  Low 128 / Bad 88, M365 834 / Dynamics 364 / Power Platform 43. Every
  grading suite re-run green (snippet-truth, grade-fixes, qualification,
  audit-rules, dynamics-views, note-counts, direct-notes, isolation).
- Measured on a two-save run of those files: 59 of 1,015 rows on the second
  file carry a Previous note line; 75 stored leads hold 2+ notes; longest
  export note 463 chars.
- Grades, counts and which leads download are unchanged — note text only.
  `NOTE_RULES_VERSION` = `2026-11-22-previous-note`.
- **Nothing has to be run by hand.** `noteWithPrevious` reads the stored
  note at display/export time, so every lead already holding two notes
  states the earlier one the next time the app opens; the no-signal cleanup
  rides the `NOTE_RULES_VERSION` refresh. Asserted end to end in
  `previous-note-live` (12), which plants three months of leads straight
  into IndexedDB and reads each case back: two months of notes state the
  earlier one with the rules marker CURRENT, a one-note lead invents
  nothing, the same-day and cross-month burials are both cleaned, and the
  CSV download carries the line.
- `review-fixes` 37 → 48; `previous-note-live` (12) is new; `all-leads`'
  "+1 earlier note" locator re-pointed to the line that replaced it (same
  behaviour, stated explicitly).

### 2026-11-22: same note merges, no scores, partner wording, notes end on facts, Apollo's daily cap

Five asks in one thread, all measured on Book11-8 + Book11-17.

**Same note on two files merges as one.** Per Jack: "if the same note is on
each upload from two different csv files for the same person just merge it
as one ... only if there are different notes" do they stack. 15 of 75
multi-note leads were the SAME note stacked twice, from two causes:
`noteBody` did not strip the score/mark head (so `(64) ▲ Azure Document
Intelligence.` and `(70) ▲ Azure Document Intelligence.` read as different
notes), and a richer re-scan stacked instead of replacing the thinner copy.
`noteBody` now strips the head and trailing punctuation, and `combineNotes`
drops an older segment the new note wholly contains. **15 → 0**; the 60
genuinely different notes still stack.

**The match was already right, measured not assumed.** Per Jack: "it
processes against the same first and last name email and company if there
is an existing contact in here". Of 3,657 stored leads, **3,651 key on
email**, 6 on name+company, and **zero** of those hold two different full
names. No re-keying, no migration.

**No scores in notes.** Per Jack: "do not do scores anymore", confirmed as
notes-only. `formatMatchedSnippet` and `noteHead` (scanner2) emit the
▲ ▸ ▼ ✕ mark alone. The score is still computed, still drives the band,
and still shows in the Scanner's Score column and its range filter. Every
reader already treated the score as optional, so nothing broke.

**Partner wording.** Per Jack: "do not have partner say microsoft or
microsoft corporation just put 'no partner indicated'" and "change when
listing partner to 'partner indicated' and name the partner listed".
`NO_PARTNER_LINE` = "No partner indicated."; a named partner reads
"Partner indicated: <name>." Applied in all three engines
(`detection.ts` direction clause + Dynamics brief, `scanner2.ts`,
`cspRenewal.ts`) and the Documentation table.

**Notes end on the facts.** Per Jack: "Ask how Azure is managed today ...
remove this style of ending", then he chose "Drop it, end on the facts".
`briefQuestions`, `smcAsk` and the CSP ask are deleted — nothing in a note
is a question the engine made up. `stripAsk` stays, for notes stored
before this. A Custom row whose whole note WAS the ask would have become a
bare mark on **177 rows**, so it falls back to "Nothing further stated in
the row." — saying nothing is worse than saying there is nothing.
**Median Main note length 156 → 54 chars**; 0 notes carry an ask, a score,
"Partner on record", or Microsoft as a partner.

**Grades untouched, proven:** High 896 / Medium 129 / Low 128 / Bad 88 and
M365 834 / Dynamics 364 / Power Platform 43, byte-identical before and
after all of the above.

**Apollo's DAILY cap.** Jack pasted the real refusal: 2,000
`contacts/search` a day, `retry_after_seconds: 56815`. Every refusal was
reported as the measured 400/hour cap, so the app told him to come back in
an hour — into the same wall. `rateLimitFrom` (`lib/apolloLive.ts`) reads
the window and the seconds out of the error (defensively: the body arrives
as text, and a refusal stating neither still reads as hourly);
`CheckProgress` carries them; `RateLimitNote` names the cap Apollo named
and the time Apollo gave, with the date when it is not today.

Suites: `rate-limit` (10, new — built from the verbatim refusal),
`previous-note-live` 10 → 12, `review-fixes` 45 → 48,
`apollo-check-live` 44 → 48 (the daily case added). **95/97 suites,
2,653 checks**; the two failures are `csp-download` (needs Jack's real CSP
export, absent from this session) and nothing else. Assertions re-pointed,
never loosened, across snippet-truth, direct-notes, notes-main-format,
dynamics-brief, csp, docs, download-parity, smc-partner-live,
note-refresh-live and csp-live — every one encoded a rule Jack replaced
("it asks" became "it never asks"; the score head became the band mark;
"Partner on record" became "Partner indicated"). `download-parity` and
`smc-partner-live` now read the score from the Score COLUMN rather than
the note, so their ordering coverage is unchanged.

### 2026-11-23: the Main note is derived — it never quotes the row

Per Jack: "i want the scanner to just give a straight forward high level few
words what the raw note indicates they want and more like how they are
stored in all leads before all these edits", then, decisively, **"no do not
quote any sentences"**. Confirmed via a question first: "Want + one short
reason", and where no clean want can be derived, "say what it is about,
briefly". The no-quoting instruction supersedes the preview he picked, which
still showed a quoted reason.

**What changed.** `buildCallBrief` (`lib/detection.ts`) no longer lifts the
row's opening sentence, its pain phrase or its meeting line. Every clause is
now written by the engine from what the scan already knows:
- **What they want** — the SKUs the row named, each carrying only the count
  IT stated ("Runs Microsoft 365 E5 (200 seats)."), or, on a CRM form line,
  the field's own wording ("Wants Microsoft 365 Business Premium and
  Microsoft Teams Phone Standard for 30 users.").
- **What it is about** — a fixed topic line when the row names one:
  `Wants to change IT provider.` / `Wants IT support or a managed service.`
  / `Security need.` / `Device management (Intune).` / `Copilot.` /
  `Azure infrastructure.` The topic LEADS (Jack's 11/6 rule survives); with
  nothing after it, it reads "…; the row gives no more detail."
- **Why** — `derivedReason`, a FIXED vocabulary of twelve
  (`Reason: hit by ransomware.` … `Reason: cost.`), never the row's words.
  The Dynamics brief says the same thing as `Why: …`.
- **A reversal** reads `Row reverses an earlier evaluation.` / `Reversed: an
  earlier evaluation was dropped.` — a lead that said no must never read as
  a live deal, and the old guard was a refusal to quote across a reversal.

**Product names are still the row's own wording, deliberately.** A name is
not a sentence, and "dont make assumptions on the detected sku" still
stands. Measured on Jack's two real November files: **49 of 1,240 notes
(4%) carry 8+ consecutive words from their row, and every one is a product
list from a form field.** Prose quoting is at zero.

**A CRM form line is read, not quoted.** The block that reads
"product - Juneau Bone and Joint Clinic - Microsoft 365 Business Premium and
Microsoft Teams Phone Standard- 30" was extracted out of `noteLead` into
`formLineFields` / `formLineWant`, so the brief can use it directly — it is
a FIELD LIST, not a sentence. A trailing form label is stripped from a
product name: a real row reads "… - 30 Business Premium Timeline -
06/02/2027" and rendered "Wants 30 Business Premium Timeline." beside its
own Timeline line.

**Said once.** "Wants to work with a partner." is dropped when the opening
clause already names a partner, an MSP or a managed service — the old check
read the quoted sentence, which no longer exists.

**The Azure ask is unchanged**, per Jack on 11/23: "switch back azure notes
after scanner to how they were". Azure rows still close on "Ask how Azure is
managed today, internal IT or an external partner, and where the pain is",
which he called gold; no other area asks anything.

**Scanning is untouched, proven not assumed.** Tier, category, priority band
and DQ reasons fingerprinted per row across both real files: **byte
identical to HEAD** — High 899 / Medium 126 / Low 127 / Bad 88, M365 835 /
Dynamics 363 / Power Platform 42. Note length: median **156 → 61 chars**.

`NOTE_RULES_VERSION` = `2026-11-23-derived-notes`, so every stored lead with
a saved CSV row rewrites its newest note on next open.

**Assertions re-pointed, never loosened**, each with a dated note:
`snippet-truth` (11 — every "as written" case became its derived twin,
including Jack's own 10/16 "great lead and note" for Christian Monahan,
which now states the same two facts in our words) and `dynamics-brief` (1,
the pain quote became the derived reason). A real bug the re-point caught:
the Dynamics `Why:` clause printed a double stop, because `dynamicsReason`
no longer strips the derived sentence's own period.

### 2026-11-23: the Dynamics note, straight to the interest

Per Jack, straight after the derived-notes change above: "make sure dynamics
is straight forward also no quotes just the interest." The Dynamics brief
already quoted nothing, so this is about what it says and how it reads.

- **The "Wants a sales platform:" preamble is gone.** It sat in front of the
  product it was already naming — "Wants a sales platform: Dynamics 365
  Sales (12 users)." now reads "Wants Dynamics 365 Sales (12 users)." The
  Sales/CRM branch stays, because it still supplies a NAME on a row that
  names no product outright ("Need a CRM — looking at Dynamics 365" →
  "Wants Dynamics 365 Sales / CRM (20 users).").
- **Product names are cased as Microsoft writes them** (`properProduct`) —
  "Wants business central (10 users)." and "Wants Power platform." were the
  row's own arbitrary casing shouted back. Not a rename: the same words,
  cased.
- **"No partner indicated. Wants a partner." said it twice**, the second
  half contradicting the first. The ask wins.
- **Two real bugs in the partner line**, both found by reading the output
  rather than the code:
  - `Partner indicated: Microsoft Defender.` — a Product Area reading
    "Microsoft Defender for Identity" was classified a PARTNER, because
    `PA_PRODUCT_RE` is anchored and had no optional leading "Microsoft ",
    and because a tail starting "for" is Microsoft's own naming
    ("Defender for Office 365"). Microsoft is never a partner.
  - `Partner indicated: Dell Marketing L.P..` — a name already ending in a
    stop took a second one. `firstWords` now also refuses to end a name on
    a dangling connective, which is what cut "…Defender for".

Median Dynamics note **53 → 43 chars**, p90 82 → 79. Grades byte-identical
again: High 899 / Medium 126 / Low 127 / Bad 88, M365 835 / Dynamics 363 /
Power Platform 42. One assertion re-pointed (`dynamics-views`, the
sales-platform preamble), with a dated note.

### 2026-11-23: a stated Need is the note's detail, not a generic ask

Per Jack, pasting his Apollo note beside the platform's on the same lead
(Aaliyah Pryce, Regency Park Senior Living — he referred to it as the one
under Angie Craig):

> his: `▲ Wants Azure Document Intelligence. Digitize large volumes of paper records, categorize, store and retrieve them electronically`
> ours: `▲ Wants Azure Document Intelligence. Ask how Azure is managed today, internal IT or an external partner, and where the pain is.`

— "1st one is better be more like that if high level details".

**The source is a labelled field, which is why this does not reverse the
no-quoting rule.** That row carries `Business Need: - Digitize a large
backlog of paper records onto a platform where they can be uploaded and
retrieved at any time - Classify and organize documents …`. Reading a
labelled field is the same thing the form-line product reader already
does; what 11/23 stopped was lifting a sentence out of the prose.
`needStatement` (`lib/detection.ts`) reads `Need:` / `Business Need:` /
`Customer Need:`, turns its bullets into a comma list, stops at the next
field label, and keeps only WHOLE clauses inside `NEED_MAX` (150) — half a
thought reads worse than one fact.

**Three guards, each from a real row that printed something worse:**
- **A verb is required** (`NEED_VERB_IN_STATEMENT`): a Need field is often
  just a product list — "Power bi embedded", "Microsoft 365 E3, E5, F3,
  F1", "Secuirty bundles, e3, copilot" — which is an inventory, and worse
  than the product clause it would replace. 225 rows → 63.
- **"Upgrade", "implementation" and "Calling Plan" defeat the verb test**,
  so a statement must also run `NEED_MIN_WORDS` (8) long and still say
  `NEED_MIN_PLAIN_WORDS` (6) once `maskAll` removes the product names, and
  must not OPEN on a product or a number — "18 M365 E3 (Upgrade from user
  licensing) 2 M365 Copilot (20% growth) CSP annual" fails all three.
  63 → **38 rows of 1,240**.
- **It replaces the ask only.** The ask exists to get what the row did not
  say; when the row said it, asking is noise. The timeline, partner line,
  incumbent and reason all still print, and a row with no Need field keeps
  the Azure ask Jack asked back for earlier the same day.

The lead he pasted now reads:

```
▲ Wants Azure Document Intelligence. Digitize a large backlog of paper
records onto a platform where they can be uploaded and retrieved at any
time. Timeline: 12/31/2026. No partner indicated. Reason: a compliance
requirement.
```

**Dynamics is deliberately untouched** — `buildDynamicsBrief` is its own
path and he approved its shape hours earlier.

Grades byte-identical to HEAD again across both real files: High 899 /
Medium 126 / Low 127 / Bad 88, M365 835 / Dynamics 363 / Power Platform
42. `NOTE_RULES_VERSION` = `2026-11-23-need-statement`. `direct-notes`
33 → 38 (the Document Intelligence row, both licence-list rejections, and
that a row with no Need field still closes on the Azure ask).

### 2026-11-23: M365 / Azure re-cut to four sub-categories, one per lead (scanner-platform-v29)

Per Jack: "for azure dont need to break it down that much mainly just
migrations together with azure doc intelligence app builds and it support
AND ONLY IT ONE NOT MULTIPLE SUB CATEORGIES JUST DO FOUR SUB CATEGORIES
LICENSING COPILOT SECURITY DEVICE MANAGEMNET SHULD BE TOGETHER". Supersedes
the ten multi-select tags shipped the day before.

- **Four tabs, and a lead lands in exactly ONE** (`M365_TOPIC_ORDER`,
  `lib/detection.ts`): **Azure & migrations · Licensing · Copilot · Security
  & device management**. `m365TopicsOf` (a Set) is replaced by
  `m365TopicOf` (one answer, or null). The row cell shows one label, no
  "+N".
- **The ten detection signals are UNCHANGED** — only how they group. They
  stay as their own named regexes (`M365_SIGNAL_RE`) behind a signal → bucket
  map (`M365_SIGNAL_TOPIC`), so re-splitting a bucket later is a map edit,
  not a rules rewrite. Azure takes google, migration, docintel, infra,
  support and powerbi; security takes security and devices.
- **Precedence, since one lead now needs one answer**
  (`M365_TOPIC_PRECEDENCE`): Azure & migrations → Copilot → Security &
  devices → **Licensing last**. Licensing is last on purpose: its wording
  ("licenses", "seats") sits in most M365 notes whatever the lead is
  actually about, so anywhere earlier it swallows the other three. Verified
  live: "Migrating on-prem servers to Azure and need to renew 150 M365 E3
  licenses" lands in Azure, not Licensing; "buy 40 Copilot licenses on top
  of our E3 seats" lands in Copilot.
- **Two calls Jack didn't state, both easy to flip**: Power BI / Fabric
  went into the Azure bucket (the original `dataPlatform` key grouped
  Power BI / Azure / Fabric together, so this restores that), and
  Google → Microsoft is inside Azure & migrations because he said
  migrations go together — the ★ Google top-priority badge and its sort
  are untouched, so Google moves still lead the table and are still
  visible on their own.
- **Scanner only, view filter only** — the Lead Library keeps its own M365
  tabs and All leads has no M365 sub-filter, same scope as the 11-22 build.
- **Grades proven untouched**: tier, category, priority band, DQ reasons and
  the scanned note fingerprinted per row across both real November files —
  byte-identical to HEAD (1,240 rows). Real split of the 835 M365 / Azure
  leads: Azure & migrations 171 · Licensing 203 · Copilot 273 · Security &
  devices 60 · no sub-category 128.
- **Cheat Sheet was stale on two counts and is fixed**: it still described
  the pre-11-22 three M365 tabs, and a Dynamics "Power Platform" tab that
  became its own product line on 11-22. Dynamics now reads four tabs.
- Suite `m365-topics-live` (25): the four tabs render, none of the old ten
  do, the counts don't double-count, each bucket holds its lead, and both
  precedence cases resolve the way they should.

### 2026-11-23: the 11/23 Dynamics prompts saved; the Recycled sequences are gone

Per Jack: "pull the new 11/23 dyanimcs sequence prompts to [save] here",
then "make sure carly m365 and carly dyanmics saved here as well as jacks
also for [p]rompts". Re-read live from `apollo_emailer_campaigns_show`
(0 credits) and merged into `lib/emailPromptSeeds.ts`: **14 → 20 seeds.**

- **"11/23/26 Dynamics Emails" is a NEW sequence** (created 2026-11-23,
  cloned, 3 auto-email steps, currently **inactive** with 404 contacts
  paused). All four of its prompts saved — step 1 carries an A/B pair and
  **variant B is still `to_be_reviewed` in Apollo**, which the seed records
  as its `apolloStatus` rather than claiming it is live.
- **A step 5 was added to each Dynamics sequence** since 11/20 — Carly's on
  11/22, Jack's earlier — both saved.
- **The six step-2 prompts came back unchanged** since 11/20 (Carly M365 A
  and B, Carly Dynamics A and B, Jacks Dynamics A and B), so they were not
  duplicated. That also answers Jack's "make sure carly m365 and carly
  dyanmics saved here": they already were, and still match Apollo.
- **Deduped on sequence + prompt text, not text alone.** The first pass
  keyed on text and filed one of the new sequence's prompts under the older
  sequence it was cloned from, which loses the attribution the Prompts tab
  exists to compare. The same prompt running in two sequences is two things
  to measure, so it is saved under each.
- **Jack M365's own read was declined**, so its three 11/20 seeds stand
  untouched. Its steps have not changed id since 11/20, so they are very
  likely still current — re-read when convenient to confirm.

**Flagged, not acted on: `MAIN_SEQUENCES` is stale.** It names six
sequences, but Apollo returns six campaigns today and **"Jack Main
Recycled" and "Carly Main Recycled" are not among them** — the list is the
four above plus "11/23/26 Dynamics Emails" and "IT Directors Indiana".
Their four seeds are kept (a deleted seed stays deleted, and nothing is
gained by dropping prompt history), but Recycle, the Sequence Scanner's
sequence list and the Reps ranking all read `MAIN_SEQUENCES`, so they are
pointing at two sequences that no longer exist and missing the new one.
Updating that constant changes what Recycle pushes to, so it is Jack's
call, not a unilateral edit.

`prompts-live` 13/13. One assertion re-pointed, not loosened: it pinned
the literal 14 seeds live on 11/20, which breaks every time Jack saves
another sequence's prompts. The real invariant — every seed on file
renders — was already asserted by the row-count comparison beside it; the
literal became a floor so the file still cannot silently empty.

### 2026-11-24: a live HubSpot deal never sits in a sequence

Per Jack, naming a real one in the Jacks Dynamics Sequence — "muzzimil is
in jacks dyanamics", then **"remove anyone like this, this is an active
deal"** — and completing the HubSpot connection he approved earlier
("can we connect hubspot to make sure to flag or scratch a lead off from
download or search if they are in deals in hubspot or an active client",
plus "even if it is a lost").

**The lock already existed; this gives it a live feed and an action.**
`lib/engagements.ts` (the Meetings lock) already made a matched lead
Account-manager-only — out of every download, out of "needs a sequence",
a banner on the lead record. Two things were missing: the data only ever
arrived as a CSV generated by hand in a Claude session, and nothing acted
on a lead already sitting in a live sequence.

- **`lib/hubspotSync.ts`** (new) reads the viewer's own HubSpot connector
  and writes into the existing `STORE_ENGAGEMENTS` as source `hubspot`, so
  the standing, the Meetings column, `exportBlocked` and the banner all
  work unchanged. A feed, not a second concept.
- **It reads COMPANIES, not deals, and that is the point.** The lock
  blocks company-wide on purpose, and a deal record carries no email or
  web domain to match a lead on — its company does. It pages `COMPANY`
  where the company has at least one deal **or** is already a customer, as
  **two filterGroups**: HubSpot ANDs filters inside a group and ORs the
  groups, so a customer with no deal record still comes back. Any stage
  counts, lost included — the filter is on having a deal at all, which is
  Jack's "even if it is a lost" expressed as a query rather than a
  stage list to maintain.
- **Measured live 2026-11-24: 202 such companies**, and some carry **no
  domain at all** (SpaceGuard). That is why `engagementsFor`'s
  company-name fallback is load-bearing and not dead code.
- **Nothing is ever written to HubSpot**, enforced the way the Apollo rule
  is — but as an **allowlist**, not a "looks like a read" regex: HubSpot's
  writes are named `manage_*` and `import-*`, which no such regex would
  catch. `query_crm_data` is deliberately off the list too: Jack's
  connector refuses it ("requires additional permissions"), so nothing
  should call it.

**The action: a sixth Fresh check group, first in the order.**
`FreshGroup` gained `deal` ("On a deal in HubSpot"), ranked above
`meeting` — a deal is the one that says whose account this is, and it is
true regardless of what Apollo's call history says. It is removable like
the other three, through the same confirm and the same already-approved
`emailer_campaigns_remove_or_stop_contact_ids` write.

- `freshGroupOf` takes the match as a **third optional argument** rather
  than reading the module index itself, so it stays a pure function of
  what it is handed and a suite can put a deal on one member without
  standing up an index. Undefined means the caller is not checking deals —
  which is exactly what every pre-2026-11-24 caller and test expects, so
  none of them changed.
- **The pull button sits in the Sequence Scanner, not All leads.** It was
  put beside the CSV import first; that panel is the Apollo one, hidden
  once for everyone (`allLeadsPanelsRemoved2`), so the button would have
  been unreachable without opening Customize. Caught by the suite failing
  to find it, not by reading the code. It is in All leads too, for whoever
  opens that panel.
- **The bar says whether the check is live at all** — "No HubSpot deals
  loaded, so nobody can land in the deal group yet" — rather than
  reporting a sequence clean when nothing was being checked.
- **`engagementIndexSize()` is a memo dependency, not decoration.** The
  index is module-level, so pulling HubSpot changes what `dealOf` answers
  without changing `members`; without that dep the groups would stay as
  first graded and the new deals would only appear after a second Apollo
  run.

**Republish note:** the Artifact's `capabilities.mcp.servers` must gain
`{server: "HubSpot", tools: ["search_crm_objects"]}` alongside the Apollo
entry, or `listTools()` never surfaces it and the button reports HubSpot
as not connected. That is an access change — ask before making it.

Suites: `hubspot-lock` (47, a node probe: the allowlist, the guard on a
live handle, and a real `search_crm_objects` payload mapped end to end —
paging, the domainless company, customer→won, a lost-only deal, and that
no contact email is invented) and `hubspot-lock-live` (22: the group is
empty and says so before a pull, the pull fills it, five people at four
deal companies land in it, a colleague at the same company is caught, a
gmail lead is not, a deal outranks a logged meeting, and exactly those
five are removed with nothing else written to Apollo).

**Not done, needs Jack's call:** a deal only flags and removes — it does
not re-grade the lead in the scanner, and nothing stops the same person
being added to a sequence again from Lists or the Refresher. The lock
already keeps them out of downloads, which is the main path, but the
Refresher's own `blocked()` and the enrollment guard are where a
belt-and-braces check would go.

### 2026-11-30: downloads missing last names — repaired at the one chokepoint

Per Jack: "alot of the downloads from here are missing to bring over last
names", then "atleast half do this."

**Measured before changing anything, and it is not a scanning bug.** Every
LIVE export path was probed against his two real November files
(`Book11-8.csv`, `Book11-17.csv`, 3,303 source rows):

| path | Book11-8 | Book11-17 |
|---|---|---|
| Main Scanner download | 291 rows, 0 missing | 725 rows, 2 missing |
| stored `lead.contact` | 3,198 leads, 9 (0%) | 2,020 leads, 18 (1%) |
| All leads export | 9 (0%) | 18 (1%) |
| campaign export | 9 (0%) | 18 (1%) |

Every miss is a genuinely one-word name in the source (8 such rows in the
files themselves). `buildExportRow`, `listRowFor` (ApolloStatus.tsx) and
`campaignRow` (campaignExport.ts) all split correctly today.

**The rows at fault are STORED SNAPSHOTS.** A Lead List row
(`ListedLeadRow`) and a Lead Library row (`StoredRow`) are both an
`ExportRow` frozen at the moment the lead was filed. Before the 2026-11-09
split (`splitFullName` in `buildExportRow`), that shape put the WHOLE name
in First Name and left Last Name blank — so every list and filed file built
before that date still carries it and still downloads it. `leadLists.ts`
already knew: its dedupe comment names "Adriana Urista-Firsich" sitting in
First Name. It compensated when MATCHING a row and never when writing one
out.

**Fixed once, in `toCSV` (`lib/csv.ts`)** — the single chokepoint every CSV
download passes through, the same reasoning `stripGluedNull` follows in
`parseCSVText` — rather than at the six emit sites (Lists, the Lead
Library's two, the Refresher hand-off, the sequence comparison, the
campaign export). A site added later is covered automatically instead of
silently reintroducing it.

- **Deliberately narrow**: it fires only when the shape is unambiguously
  the old one — the sheet carries BOTH name columns, Last Name is blank,
  and First Name holds more than one word. A real one-word name ("Vinod")
  has no space and is untouched; a row that already has a last name is
  never re-split; a sheet with no Last Name column (the Apollo status,
  comparison and verifier exports) passes through unchanged.
- It uses `splitFullName` itself, so the repair and a live scan can never
  disagree on the same name (comma form "Lee, Mary" → last, first;
  suffix-aware).
- **Nothing stored is rewritten** — only what is written out changes. Safe
  for dedupe because `listNameKey` normalizes `first + " " + last`, so a
  split row still matches its unsplit twin.
- The Lead Library needed no second fix: both its download paths
  (`handleDownload`, `getCombinedFolderExport`) already re-serialize from
  `entry.rows` through `toCSV` rather than handing back the `rawText`
  string frozen at file time.

**Known, not changed:** Lists and the Lead Library still DISPLAY the whole
name in their first-name cell for those legacy rows — only the CSV is
repaired. Rewriting the saved rows in place is Jack's call.

Suite `last-names` (16) — confirmed to fail 10 of 16 on the unfixed code
before being kept.

### 2026-11-30: the comma in a name is "First, Last" — and a credential is not a surname

Found hours after the last-names fix above, while checking what Jack's
Apollo contacts actually hold. **The fix shipped that morning was
reversing names**, because `splitFullName` read a comma as "Last, First".

**Measured on his two real November exports, and it is unanimous.** Of the
22 distinct comma names across `Book11-8.csv` and `Book11-17.csv`:

| shape | count | evidence |
|---|---|---|
| `First, Last` | 8 | every one confirmed by the email address — `Rocky, Wall` / rocky.wall@mcairlaids.com, `Andrew, Figura` / afigura@, `Milo, Gomez` / milo@, `Leland , Albro` / leland.albro@ |
| `Name, CREDENTIAL` | 13 | `Melanie Hicks, RN`, `Brady Beecham, MD`, `David Wiley, LPN`, `Mohammad Tariq Fareed, MD, FAAFP` |
| trailing bare comma | 2 | `Colleen Bennett,`, `Mike Mays,` |
| **`Last, First`** | **0** | — |

So the old rule got all 8 backwards AND made surnames of the 13
credentials. That is how **"Wall"** and **"RN"** ended up in Apollo's First
Name field.

`splitFullName` (`lib/detection.ts`) now:
- strips trailing credentials, repeatedly (`…, MD, FAAFP` carries two) and a
  trailing bare comma — `NAME_CREDENTIAL_RE`, ~40 forms with or without
  periods and a trailing `*`;
- keeps a GENERATIONAL suffix attached to the last name, unchanged
  (`Dana Lee, Jr.` → Dana / Lee Jr.) — `NAME_SUFFIX_RE`;
- reads what is left with one comma as **First, Last**.

**No grading impact, by construction**: `splitFullName` has exactly two
callers, `buildExportRow` and `toCSV`'s legacy repair — nothing in
detection. `isolation` 26/26 and `qualification` 72/72 confirm it.
On the two real files, download rows with no last name are now **2 of
1,016**, both genuinely one-word names in the source.

**Three assertions re-pointed, all mine from 2026-11-09, none loosened** —
each encoded the assumption his data disproves: `audit-rules`' "'Lee, Mary'
is last, first" and "'John Smith, MBA' keeps the suffix with the last name"
(MBA is a credential, so the expectation is now `John|Smith`, plus two new
cases pinning the credential and the generational suffix apart), and
`last-names`' own comma case. `last-names` 16 → 20, `audit-rules` 41 → 43.

**Still open:** Apollo already holds contacts imported from the broken
downloads. Apollo splits a multi-word First Name itself on import, so the
damage there is a reversed name or a credential as the surname, not a blank
field — correcting it needs the source CSV, not Apollo's own value.

### 2026-12-02: never edit anything in Apollo (standing rule)

Per Jack, verbatim: **"do not edit anything in apollo at all ever / unless i
say so / we are only to update the prompts tab here with what is currently
in apollo."**

- Nothing new may write to Apollo. Not a prompt, not a preview, not a
  "sandbox" sequence to try something in. The platform reads Apollo and
  updates itself; it never updates Apollo.
- "Unless i say so" means in that turn, in his own words, for that specific
  write. An older approval anywhere in this file is not permission.
- `getMcp()` (`lib/apolloEnrich.ts`) is the read-only handle and is what
  every new Apollo caller uses. Its allowlist refuses anything that creates,
  updates, adds, removes, sends, approves, completes or skips.
- **Open, NOT decided — ask before assuming either way.** The Sequence
  Scanner has four writes Jack approved on 2026-11-20 and uses daily (Fresh
  check Remove and Finish, and the Recycle push):
  `emailer_campaigns_remove_or_stop_contact_ids`, `duplicate_contacts_merge`,
  `contacts_update` (notes only) and `emailer_campaigns_add_contact_ids`,
  behind `getSequenceScannerMcp()`. They were left working, because
  silently disabling a feature he relies on is as wrong as silently keeping
  one he just told us to stop. Put the question to him; do not resolve it
  by inference.

### 2026-12-02: Prompts rebuilt as one file per sequence, with version history

Per Jack: "check jack dynamics sequence, 11/23 dynamics, jackm365, carly
m365, carly dynamics sequence and save their prompts i want to start
recording these better even when we change them", then "rebuild how its
charted out in the prompts tab also", "i want a file for each sequence where
i can add draft prompts prompts that ghave been used whats activce etc", and
"this is where i store my prompts and can see what is used when and for how
long".

**The prompts are read live from Apollo, not transcribed into the repo.** A
seed file is a snapshot of one day; a sync is a record that keeps working.
`lib/apolloPrompts.ts` reads every sequence in the account through
`connectApollo()` and flattens its email steps; `lib/promptHistory.ts` folds
that into the stored history. The 20 prompts already on file (2026-11-20 and
2026-11-23) stay as the first recorded version of their slot.

- **A slot** is one place a prompt runs: sequence + step, e.g. "Jacks
  Dynamics Sequence / Step 2 auto email, variant A". A slot's VERSIONS are
  the successive wordings that have run in it.
- **A changed wording never overwrites the one it replaced.** The old one is
  retired with today's date and kept; the new one starts its own run. "For
  how long" is `firstSeenAt` to `retiredAt`, or to now while it is live.
- **Dates come from Apollo where Apollo has them.** A new version starts at
  the template's own `updated_at`, not at the moment we happened to sync.
- **A sync of some sequences never retires another's prompts.** `sequencesRead`
  gates the retire-missing rule, and a sequence that FAILED to read is left
  out of it — a failed read must never look like a sequence with no prompts.
- **A renamed sequence keeps its history**, matched on Apollo's touch id
  before the slot key. This is live: "11/23/26 Dynamics Emails" is now
  "11/25/26 Dynamics Emails". The 14 prompts recorded on 2026-11-20 predate
  us storing touch ids, so they fall back to the slot key.
- **Stats are the slot's, not the version's**, and the page says so. Apollo
  counts per touch, so when a template is swapped into an existing step the
  counts carry on from before. Showing them as this wording's own result
  would be a lie; they are labelled as the step and variant's totals.
- **Drafts are local and are never pushed** — there is no control that could.
- Response shape confirmed live against Carly M365 Sequence on 2026-12-02
  (0 credits): `emailer_steps[]` / `emailer_touches[]` (A/B = two touches on
  one step, in order) / `emailer_templates[].prompt_template.system_instructions`
  and `.instructions`. The parser's step label reproduces the stored seeds'
  labels exactly on that sequence, which is what makes the history continue.

**Bug found by the live suite and fixed:** `sequenceFiles` silently DROPPED a
version when one slot held two with no end date — real, because Jacks
Dynamics "Step 5 auto email" was recorded on both 11/20 and 11/23. The newest
is now the active one and the older ones are shown as used before, dated as
running until the next one started (the same inference a sync makes).

**Watch on the first real sync:** if a sequence reports every prompt as new
rather than unchanged, Apollo's step positions have shifted since 11/20 and
those slots started over. Nothing is lost when that happens — the old
versions are retired and still on file — but the run dates restart.

**Publishing note (reference only, not permission):** the Apollo grant must
include `apollo_emailer_campaigns_show` for the sync to read a sequence's
steps. If it is missing, the tab says so plainly instead of appearing to
sync. Adding it is an access change: ask first.

Suites: `prompt-history` (59, node) and `prompts-live` (24, rewritten from
the flat table it replaces — every earlier intent re-pointed, plus the dates
and the never-write rule). `apollo-read-only` 37 -> 48: the Prompts reader
must name only read tools, never take the Sequence Scanner's write handle,
and the tab itself must call no Apollo tool directly.

### 2026-12-03: Prompts tab — folders, steps with A/B, a Drafts tab, tags

Per Jack, across one thread: "re format the prompts tab i want it to be
clearer and tied to each sequence i can save drafts for that sequence and
tag its product lines and areas", then "each sequence should have its saved
and drafts for different prompts to use both for user and system for
different steps in the touchpoint process", "a/b also for steps", "can
archvie them or leave them present make folders in the prompts tab even for
different types of product out reach or practice areas like dynamics or m365
or azure or mirgations", **"right now it is too clumped together and messy
to sort through and look at"**, and finally the clearest statement of it:
"click on sequence to see its current and past email prompts per steps but
also have a tab view in that look for drafts we save as potenial new prompts
or just ideas and tag them by dynamics azure ongoing support or whatever i
name the tag".

**Four levels, each collapsed until opened** — that is the answer to "too
clumped together":

```
📁 Folder (Dynamics 365 / M365 Azure / "Migrations" / anything you name)
   └ Sequence            [Steps (5)] [Drafts (3)]   Folder: ___  Archive
      └ Step 2 auto email           A/B · 2 variants
         ├ Variant A — live in Apollo, since Nov 20 · 13 days
         │    Used before (1)
         └ Variant B — live in Apollo
```

- **Folders** (`promptFolders`, `lib/promptHistory.ts`). Free text on the
  prompt (`EmailPrompt.folder`), defaulting to the product line's own
  label, so a practice area that is NOT a product line ("Migrations",
  "Ongoing support") is a folder just the same — which is what Jack's own
  list of "dynamics or m365 or azure or mirgations" mixes. Moved per
  sequence from a datalist of folders already in use. A folder holding only
  archived sequences sorts last and is marked, never hidden.
- **Steps carry their A/B variants together** (`stepGroups` /
  `splitStepLabel` / `stepLabelFor`). Apollo models an A/B test as two
  touches on ONE step and the slot label already carried ", variant A", but
  they rendered as two unrelated rows. A step with no A/B has a single
  unlabelled entry. "+ Draft as variant C" picks the next free letter.
- **Drafts are a TAB inside the sequence, not rows among the steps.** Jack
  asked for this explicitly after seeing them interleaved. `PromptSlot`
  gained `drafts`, so a draft naming a step belongs to that step and the
  Steps tab just says "2 drafts for this one — see the Drafts tab"; a draft
  naming none is an idea and sits at the foot. The Drafts tab lists them
  all newest first, each labelled "For Step 2 auto email, variant A" or
  "Idea — not tied to a step", with a chip row filtering by tag.
- **Tags are two things, deliberately.** `areas` are the SCANNER'S own area
  keys, imported from `DYNAMICS_TAB_META` / `M365_TOPIC_META` and never
  retyped (`lib/promptTags.ts`) — so a prompt is filterable with the same
  words a lead is graded with and "Copilot prompts" line up against
  "Copilot leads". `tags` are free text, "or whatever i name the tag".
  Power Platform has no scanner sub-areas, so it offers none rather than
  borrowing another line's list, and says so.
- **Archive keeps everything** — `archivedAt` on the prompt, per prompt or
  a whole sequence at once. Hidden behind a "Show archived (N)" tick,
  never deleted. "can archvie them or leave them present."
- **Nothing migrates.** `withPromptTags` reads the old free-text
  `productArea` into a line, and the values that were really an AREA
  ("Licensing / CSP", "Security / MSP", "Azure build / app") carry that
  area across rather than being dropped — that muddle is what Jack asked
  to clean up.

**A real UI ambiguity the live suite caught, not a test problem:** the row's
"Archive" and the file's "Archive sequence" both matched a text locator, so
the test archived the whole sequence. The row button now carries its own
`aria-label` (`Archive <title>`), the same pattern Delete already used.

Still read-only toward Apollo, enforced as before: `apollo-read-only` 48/48
and the suite asserts the tab calls no Apollo tool directly.

Suites: `prompt-history` 59 → **76** (A/B grouping, folders, a named
practice-area folder, archived-still-present, and the draft-belongs-to-its-
step rule) and `prompts-live` 24 → **29**, rewritten for the folder → tab
shape. One `prompt-history` assertion was re-pointed, not loosened: it
expected a step-named draft in the file's loose pile, which is exactly the
behaviour Jack replaced; it now asserts the draft sits with its step AND
that a draft with no step still stays loose.

### 2026-12-03: Apollo credit budget — a running total with a hard stop

Per Jack: "limit apollo credits use". Of the options put to him he picked
the running budget that REFUSES once the cap is hit rather than one that
only warns — "nothing can quietly drain credits."

**Audited first: exactly ONE thing in this platform spends Apollo
credits.** `enrichCompaniesViaApollo` (company data — 1 credit per company
Apollo FINDS, 0 per miss), called from two places in `App.tsx`
(`runPendingCompanyEnrichment`, `enrichCompaniesForLeads`), both behind an
explicit click. Every other Apollo call here is free: contact search,
sequence reads, call history, website visitors, the Prompts sync.
`enrichContactsViaApollo` still exists in `apolloEnrich.ts` but is wired to
no UI on this branch.

- **`lib/apolloCredits.ts`** (new, `STORE_APOLLO_CREDITS`, `DB_VERSION`
  25→26) — one record holding the monthly `cap` (default 500) and every
  `CreditRun {at, asked, found, label}`. **`spent` is DERIVED from the
  runs, never stored as its own number**, so there is no month-rollover
  reset to get wrong and no way for a total to drift from the runs behind
  it. The month is the LOCAL calendar month, the same rule `localDay`
  follows for leads — an 8pm run on the 31st counts in the month Jack was
  in.
- **The stop is INSIDE `enrichCompaniesViaApollo`**, not at its two
  callers, so a call site added later cannot spend without passing it —
  the same chokepoint reasoning `stripGluedNull` follows in `parseCSVText`
  and the last-name repair in `toCSV`. At 0 left it throws naming the
  spend and the cap; below that it trims the batch to what is left and
  returns the rest as `budgetBlocked: true` outcomes. Those stay QUEUED
  (`runPendingCompanyEnrichment` clears only domains Apollo actually
  answered about) rather than being cleared like a failed lookup.
- **`MAX_COMPANY_BATCH` 100 → 25.** A smaller click is a smaller mistake;
  the monthly budget is the real ceiling.
- **Apollo's own balance is read, never invented.** Apollo's MCP server
  instructions describe an `mcp_credits` block (estimated cost, actual
  spend, credit balance), but **that block's shape has NOT been observed
  from a build session**, so `readApolloBalance` searches defensively,
  refuses a number that is merely near the word "credit" (an estimated
  cost, a company's revenue), gives up past depth 6, and returns null when
  it finds nothing. The meter then says Apollo has reported no balance
  rather than showing a figure we made up.
- **`components/CreditMeter.tsx`** — used this month / cap / left, a bar,
  an inline cap editor, and the balance line. Rendered in both places that
  spend (Scanner's Apollo company look-up panel, All leads → More
  actions), reading one ledger, so there is no second counter to disagree.
  A blank or negative cap box is a mid-edit state and is ignored; **0 is
  accepted** and means stop everything, the same rule the qualify
  threshold follows. All leads also checks the budget BEFORE the confirm
  dialog, so Jack is never asked to approve a spend that will then be
  refused, and the dialog names what is left.

Suites: `credit-budget` (28, node — the derived total, the local month,
every cap edge, overspend never reading as credit remaining, and eight
balance-reader cases including the three that must return null) and
`credit-budget-live` (19, a real browser and real IndexedDB). The live
suite's load-bearing check is that it can tell the budget's refusal apart
from Apollo simply being unavailable: the budget is checked before the
connector is reached, so at the cap the message is "Apollo credit budget
reached" and below it Apollo's own "Apollo enrichment isn't available in
this view" — confirmed by capturing both. A stop that merely coincided
with Apollo being down would fail it.

**Not changed, still open:** "Backup everything" covers 3 of now 19
stores; the ledger is not in it, like Contacts, Tasks, Sequences, Lists
and Dispositions. Same long-standing gap, not widened here.

### 2026-12-04: month lists, and a note is dated by its FILE

Two asks in one thread. Per Jack: "lets populate every month then in lists
and save them so i can sort through m365 vs dynamics leads", "also store
every bad lead i want to action those off into a campaign", then "lets
properly store and make sure previous notes go into effect to build off the
oldest file we have back in the 40s from titles".

**Month lists** (`lib/monthLists.ts`, new). One smart list per month per
product line, plus that month's Bad Leads. Built from Lists → "＋ Build
month lists".

- **They are SMART lists, and that is the whole trick.** `refreshSmartLists`
  already re-runs a rule whenever the leads move, and `setSmartListRows`
  SPREADS the list — so a refresh keeps `sentAt`, `rowNotes`,
  `includeRowKeys` and the picked `targetSequence`. A month's list therefore
  "keeps building when i upload" on its own, with **no new store and no
  append logic**, and the Apollo hand-off (download → sentAt → Compare) is
  untouched. Verified before building, not assumed.
- **Strong Signal splits per line; Bad Leads does not.** Jack asked for "a
  campaign" (singular) to action bad leads off, so it is one list per month.
  Splitting it by line is a later call, pinned in the suite so it is not
  mistaken for an oversight.
- **A list is planned only where leads exist**, so a month with no Power
  Platform leads gets no empty Power Platform list. Needs Review gets no
  list at all; a Strong lead with no product line gets none either, but a
  BAD lead with no line is still stored ("store every bad lead").
- **Identity is `LeadList.monthListSlug`** (`month:2026-11:dynamics`), never
  the name — so renaming a list by hand never makes a duplicate on the next
  build, and a hand-built list that happens to share the name is not
  mistaken for one.
- **Every missing list is created in ONE state write** (`makeSmartList`,
  `buildMonthLists`). Creating them one at a time would have each handler
  read the `leadLists` of its own render — the stale-closure trap the
  create-then-add path already documents, multiplied by the month count.

**A note is now dated by its FILE, not by when it was uploaded.** This is
the defect behind "build off the oldest file we have back in the 40s".
Going back through the archive means uploading a 2025 sheet TODAY, and:

- `mergeLeads` stamped every note segment with `now`. A Sheet 45 lead
  uploaded on 2026-12-04 was dated **2026-12-04 instead of 2025-10-15** — a
  14-month error, measured. Now `inc.receivedOn || now`, which is the same
  anchor `datesIn` two lines away already used; the precedent existed and
  simply was not applied to the note stamp.
- `combineNotes` then put the incoming note **first unconditionally**, so a
  back-filled 2025 note landed on top of a 2026 one and `noteWithPrevious`
  read the OLD note as current with the recent one demoted to "Previous
  note" — exactly backwards. Segments are now ordered by date, and the ask
  is kept by whichever segment is actually current rather than by whichever
  arrived last. An undated legacy segment sorts oldest: we genuinely do not
  know when it was written, and treating it as current would demote a note
  we DO have a date for.
- Every existing rule is unchanged and asserted: a no-signal line still
  never outranks a real note (including when it arrives on a LATER file),
  the same note on two files still merges as one, a thinner copy still does
  not stack, and the cap still drops the oldest.

**Known limit, stated rather than papered over:** notes already stored carry
the upload-day stamp they were given. Re-uploading the file does NOT re-date
them — `combineNotes` sees an identical body and returns the note unchanged,
by design. The fix applies to notes stamped from here on. A re-dating pass
over stored notes is a separate change and has not been made.

Suites: `month-lists` (26, node), `month-lists-live` (19, real browser and
IndexedDB), `note-order` (22, node — both halves of the note fix, including
three files uploaded backwards reading newest-to-oldest). One `lead-store`
assertion was **re-pointed, not loosened**: its cap fixture dated 40 notes
with `i % 28`, so note 27 held the latest date while note 39 was added last
— it only ever passed because order was insertion order. It now uses real,
increasing dates, one upload per day, and still asserts the newest survives
and the oldest is dropped. Green after: lead-store 78/78, review-fixes
51/51, snippet-truth 120/120, grade-fixes 27/27, audit-rules 43/43,
qualification 72/72, previous-note-live 12/12, note-refresh-live 18/18,
all-leads 54/54.

**Not built yet, from the same thread:** the month/year picker at save for a
file the app cannot date, and the re-file screen for the backlog (Jack chose
"only the ones it can't date"). Measured: **9 of 20 realistic file names get
no date at all** and fall back silently to the upload day, `Book82626.csv`
among them; and two regexes disagree — the scan reads `-` only while the
Files tab also reads `_` and `.`, so `Book 9.20.csv` shows September in
Files while its leads sit under the upload month in All leads.

### 2026-12-04: year lists beside the month ones; every CSV re-run with today's rules

Two asks in one thread. Per Jack: **"add in the year so for now 2025 2026"**,
then **"i want to re run each csv file in the platform and store it"** /
**"new rules and everything"**.

**Year lists.** `SmartRule.periods` already supported `kind: "year"`, so this
is an addition to the planner (`lib/monthLists.ts`), not a rewrite.
`PlannedMonthList` gained `scope: "month" | "year"` and its `monthKey` became
`periodKey` (a month key or a bare year); `monthListSlug`/`monthListName`/
`monthListRule`/`ruleTextFor` all take the scope. A year list is **the whole
year's leads for that line, not a roll-up of the month lists** — same shape,
one rule, so it refreshes itself the same way.
- **The slug carries the scope** (`year:2026:dynamics` vs
  `month:2026-11:dynamics`), so a year list can never collide with a month
  one and renaming either by hand still never rebuilds a duplicate.
- **A lead nothing could date gets a month list but NO year list.**
  `yearOfMonth` returns `""` for the pre-May-2026 bucket (`0000-00~`), which
  holds sheets nothing could place — guessing their year would be inventing
  it. Asserted directly.
- Years are listed before the months; both newest first.
- Lists' panel is now "Month & year lists" / "＋ Build month & year lists".
  One month of leads builds 6 lists (3 month + 3 year), confirmed live.

**Re-running every CSV.** This needed no new mechanism: `refreshMainNotes`
(`lib/noteRefresh.ts`) already re-scans every stored lead's saved CSV row
through today's rules and writes the result back — a Main lead re-grades
fully (tier, score, product line, Dynamics view, note), a Custom or CSP lead
gets today's Main-format note and keeps its own grade, and a grade moved by
hand always survives (`keepHandGrade`). It runs once automatically whenever
`NOTE_RULES_VERSION` changes, in 12 ms slices so the page stays usable, and
on demand from All leads' "↻ Refresh with today's rules".
`NOTE_RULES_VERSION` = `2026-12-04-rerun-all`, so the whole archive re-runs
on next open.
- **A lead with no saved CSV row cannot be re-run** — it predates rows being
  kept. Those are counted by file and All leads names the files to re-upload,
  rather than being silently skipped.

Suites: `month-lists` 26 → 40 (the scope, both naming forms, two years not
merging, and the undatable case), `month-lists-live` 19 → 21. Two
`month-lists-live` assertions were **re-pointed, not loosened** — both were
mine and pinned the old counts and wording ("Built 3 month lists", "Every
month list already exists (3)"); what they assert is unchanged, and two new
checks were added beside them so a year list cannot silently stop being
built. Regression after: note-order 22/22, lead-store 78/78, review-fixes
51/51, previous-note-live 12/12, note-refresh-live 18/18, snippet-truth
120/120, grade-fixes 27/27, qualification 72/72, audit-rules 43/43,
all-leads 54/54.

### 2026-12-04: push names and notes from a Lead List back into Apollo

Per Jack: **"i want an ability from lists to push an update in apollo for
contacts names and notes on that list since i had first name upload issues
and new notes scanned"**, then **"need to fix names that didnt pull over the
last name but also want this to be a button i click and override to push the
new note over"**.

**This is the standing rule being lifted, narrowly.** 2026-12-02 says nothing
writes to Apollo "unless i say so"; he said so here, in this turn, for names
and notes on a list. Nothing else was widened, and `getMcp()` still refuses
every write everywhere else. `contacts_update` was already on
`SEQUENCE_SCANNER_WRITE_TOOLS` from 11/20 (notes only, for the merge path) —
this uses the same handle for names as well, on a second surface.

**Two decisions were put to Jack before building**, and he took both
recommendations: the scanned note **replaces** Apollo's Note field (the
override he asked for — our note already carries its own "Previous note (…)"
line, so the history travels with it), and a name is pushed **only where
Apollo's own looks broken**, never merely because ours is spelled
differently.

**`lib/apolloPush.ts`** (new) is the only code in the platform that edits
Apollo contact data. Apollo's own schema calls `contacts_update` destructive
and says the overwrite "cannot be undone", so every guard is deliberate:
- **`label_names` is NEVER sent.** Passing it REPLACES the contact's lists —
  a silent, unrelated data loss. Asserted in both suites by reading the real
  request body, not by reading the code.
- **Only `id`, `first_name`, `last_name` and the Note custom field** go over
  the wire. No email, stage, owner, phone, title or company, even though the
  tool accepts them all.
- **`nameFix`** fires on the four shapes the bad uploads actually produced:
  the whole name sat in First Name, no last name at all, a credential (RN,
  MD) as the surname, or a comma left in First Name. It returns null for a
  name that is merely different — someone may have corrected it in Apollo —
  and **null when our own source name is one word**, since pushing that would
  BLANK their last name. It reuses `isNameCredential`, newly exported from
  `detection.ts`, so it and the 11/30 download fix can never disagree.
- **The contact id always comes from a `contacts_search` in the same run.**
  Apollo's schema: "Never use an ID from memory, prior sessions, or
  assumptions." A lead does not store one — `apollo.live` holds `orgId`, not
  the contact id — so there was nothing to be tempted by.
- `apolloHandleFrom(mcp)` was factored out of `connectApollo` so the read and
  write paths share one server scan; **which tools are permitted is decided
  by the handle passed in**, never by that function. The handle gained
  `updateTool`, and the panel says plainly when the page's Apollo grant does
  not include it rather than appearing to work.

**`components/ListPushPanel.tsx`** — two clicks, never one. **1. Check what
would change** is read-only and lists every contact with Apollo's current
name beside ours, the reason it reads as broken, and the note it would
replace. **2. Push N to Apollo** writes only the rows still ticked, behind a
confirm that names them and says it cannot be undone. A pushed row is cleared
from the pending list so a second click cannot send it twice. Nothing runs on
open.

**Republish note:** the live page's Apollo grant must include
`apollo_contacts_update` or the panel reports it as unavailable. That is an
access change — ask before making it.

Suites: `apollo-push` (33, node — every nameFix negative, and the request
body read back from a fake connector) and `apollo-push-live` (20, a real
browser and a real list, Apollo mocked: the preview writes nothing, an
unticked row is never sent, and the body carries no `label_names`).
`apollo-read-only` 48 → 59 with the guard that matters most: **exactly two
files may import the write handle** (`apolloSequences.ts`, `apolloPush.ts`)
and no screen may import it at all, so a third one appearing is a test
failure rather than something to notice later. It tests the IMPORT, not a
mention — `apolloLive.ts` names the function in a comment, which is
documentation, not access, the same false positive the isolation suite hit
once before.

**A real UI ambiguity the live suite caught**: the panel and its trigger
button both carried an aria-label starting "Push …" and ending "… to
Apollo", so a locator could grab either. Fixed in the app (`Push panel for
…` / `Send … updates to Apollo`), not worked around in the test — same
correction the Prompts tab's Archive button needed. `isolation` 26/26,
`qualification` 72/72, `last-names` 20/20 and `audit-rules` 43/43 re-run
green after the `detection.ts` export.

**Not done, flagged:** the push updates Apollo only — it does not write
anything back to the stored lead, so All leads still shows what it showed.
And a contact Apollo has under a different email than the one on file is
reported "Not found in Apollo" rather than guessed at.

### 2026-12-04: Sequence Scanner and Reps off the sidebar

Per Jack: "remove sequence scanner and reps tabs". Same treatment as the
retired scanners, which is his own precedent from 2026-10-29 ("do not delete
them, but instead just hide them") — **out of the tab list, nothing
deleted**. Both views still work exactly as before, and their suites still
cover them (`sequence-cleaner` 69, `reps-live` 24, `carly-login-live` 14,
`hubspot-lock-live` 22); bringing either back is moving one line in
`NAV_GROUPS`.

- `NAV_GROUPS`' Leads group is now just All leads, with an optional
  `retired` block beside `items` — rendered as a closed "▸ Retired tabs"
  toggle at the foot of the group (`navRetiredTabsOpen`, a display
  preference, so localStorage). The shape is generic rather than a
  special case on "Leads", so a second group can retire a tab the same way.
- **The toggle opens itself whenever one of its views is on screen**, which
  is load-bearing, not polish: a rep signing in with a non-Jack account
  still lands straight on Reps (`App.tsx`'s sign-in handler is unchanged),
  and without that rule they would land on a page with no sidebar entry and
  no way back to it once they left.
- Suites reach them the way the retired-scanner suites already do — click
  `button[aria-label="Retired tabs in Leads"][aria-expanded="false"]` with a
  `.catch(() => {})`, then the nav button. `reps-live` has a `nav()` helper,
  so it is one line there rather than per call site. Not a loosened
  assertion anywhere: every check is unchanged and still passes.

### 2026-12-07: Add to list looked dead because the button never said why

Per Jack: "need to be able to add to a list", then "i want to be able to add a
bunch of leads to a list basically that is all". **Nothing was missing** — All
leads' bulk bar has had the control the whole time, `onAddToList` is wired
(`App.tsx:1833`), and the flow works end to end. The defect was that it reads
as a dead button.

Measured live before touching anything: the dropdown defaults to "＋ New
list…", which leaves `newListName` empty, so
`disabled={(!listTarget && !newListName.trim()) || …}` holds the button greyed
with **nothing on screen explaining it**. Click it, nothing happens. Type a
name and it enables (`disabled: true → false`, then "Added 2 to 'Dec test'").

Copy only, no behaviour change: a `title` on the button naming the actual
reason (unnamed list / no leads matched / ready), and a visible
"← name it, or pick a list" hint beside it while that is the blocker, which
clears the moment a name is typed or a list is picked. A hover title alone
would have been easy to miss, which is how this survived.

**The real path, for the record:** All leads → Leads → set the filters (period
strip is multi-select; Product line; the Dynamics view dropdown appears when
Dynamics is picked; Grade switch) → the bulk bar reads "N matched · actions
apply to all, or tick rows" → pick a list or name a new one → "Add N to list"
→ Export, or open it in Lists.

Suite `add-to-list-live` (9): the control renders, the button starts disabled,
the hint and the title both say why, typing a name enables it, the hint clears,
the leads land on the list, no page errors. Regression after: all-leads 54/54,
dynamics-filter-live 10/10, month-count-by-live 10/10, lead-chat-live 33/33,
list-apollo-live 56/56, campaign-lists-live 11/11.

### 2026-12-07: the refresh button said "0 updated" when it meant "all current"

Per Jack: "want a refresh button so i can make sure the leads are refreshed
with notes from the new rules scanned notes." The button already existed and
worked — **All leads → "↻ Refresh with today's rules"**, in the header row
beside Customize, never behind a `show()` panel gate, so Customize cannot
hide it. It re-runs today's Main Scanner rules over every stored lead's saved
CSV row and rewrites the newest note, with no re-upload: a Main lead re-grades
fully (tier, score, product line, Dynamics view, note), a Custom or CSP lead
gets today's Main-format note and keeps its own grade, a grade moved by hand
always survives, and leads with no saved CSV row are counted and their files
named so you know which to re-upload. It also runs itself once automatically
whenever `NOTE_RULES_VERSION` changes.

**What was wrong was what it SAID when it finished.** Measured live: with
every note already current it reported `Notes refreshed · 0 updated` — which
reads as "it didn't work", the exact opposite of the reassurance Jack asked
for. Same class of defect as the Add-to-list button the day before: the state
was correct and silent about itself.

The finished line now reports what was **checked**, not only what changed:
- `✓ Checked 1,240 leads · 318 notes rewritten with today's rules`
- `✓ Checked 1,240 leads · every note already matches today's rules`

Copy only — no rule, grade, count or behaviour changed anywhere.

Suite `note-refresh-button-live` (13): the button is on screen and enabled,
its tooltip says what it rewrites, a no-op run names the number checked and
never says "0 updated", a lead planted with a stale note is rewritten from its
saved CSV row to the real scanned note, the run reports `1 note rewritten`
alongside the checked count, and the rewrite survives a reload. Two of those
fail on the old copy.

**One assertion re-pointed, not loosened:** `note-refresh-live` waited on the
literal string "Notes refreshed", which the new copy drops. It now waits on
`Checked N leads` and still asserts `1 note rewritten` — plus a new check that
the checked count is stated, so it covers one thing more than before, not less.
Regression after: all-leads 54/54, add-to-list-live 9/9, files-live,
review-fixes, previous-note-live.

### 2026-12-07: the M365 / Azure breakdown in All leads

Per Jack: "i want to be able to filter further in all leads for m365/azure
just like in main scanner with migrations etc all sub categories." The four
sub-categories shipped 2026-11-23 were **Scanner-only** — All leads had the
Dynamics breakdown and no M365 one, which that entry records as deliberate
scope at the time.

Built exactly the way `dynamicsView` already works, because that is the
proven precedent for making a scanner sub-view filterable once a lead is
stored:
- **`StoredLead.m365View`** (`lib/leadStore.ts`) — set at filing time from
  the REAL CSV row (`m365TopicOf`, `lib/leadFiling.ts`), carried through
  `mergeLeads` and cleared if the product line changes, and refreshed by
  `withRefreshedScan`. `NOTE_RULES_VERSION` = `2026-12-07-m365-view`, so
  every stored lead with a saved CSV row picks it up on next open.
- **`m365TopicOfText(text, azure?)`** (`lib/detection.ts`) — the precedence
  logic factored out of `m365TopicOf`, the stored-lead twin of
  `dynamicsTabOfText`. The fallback for a lead filed earlier or with no saved
  row. Same rule, no second opinion.
- **All leads**: an "M365 view" select beside the Dynamics one, appearing
  only on the M365 / Azure line and cleared when you leave it, with faceted
  counts, a removable chip, and the sub-category on the row.

**`"none"` is stored explicitly, not left absent, and that distinction is
load-bearing.** A row matching none of the four is a real answer; an absent
field means the lead predates this. Keeping them apart is what stops a
genuinely-none lead being re-guessed from its note.

**Two defects found by running it, not by reading it:**
- **The note fallback read the engine's own scaffolding as signal.** A lead
  whose row named no product gets the note *"Tenant Support, no products or
  seat count named in the row"* — and the word "seat" in that sentence, the
  engine saying there ISN'T one, matched the licensing rule and filed the
  lead under **Licensing**. Exactly the hazard the 11-23 entry warned of
  ("never the scanned note"). `scanScaffolding` strips that phrase and the
  closing Azure ask before matching; it is reached only for legacy leads.
- **`tsc --noEmit | head -5` reported exit 0 from `head`, not from `tsc`.**
  Three real type errors were sitting there and only the build surfaced them.
  Same lesson the `perf-scan` note already records: **check the exit code of
  the thing you are measuring, not the pipeline.**

**A "No sub-category" option is offered**, which the Scanner's View row does
not have. Deliberate: a dropdown whose parts must sum to the line total,
after Jack has twice flagged counts that did not add up ("strong signals say
2059 then download says 1406", "955 rows scanned"). The suite asserts the
four plus the leftovers equal the line.

Suite `m365-filter-live` (28): the filter appears only on its line and clears
when you leave it, offers the four under their scanner names, the counts add
up, a Dynamics lead never enters the breakdown, each bucket narrows to
exactly its lead, and a planted legacy lead with the scaffolding note lands
in No sub-category rather than Licensing. The first run failed on that last
case before the fix. Regression: note-refresh-live 19/19,
note-refresh-button-live 13/13, dynamics-filter-live 10/10, all-leads 54/54,
review-fixes 51/51, lead-store 78/78, m365-topics-live 25/25, isolation
26/26, qualification 72/72, previous-note-live 12/12, grade-move 23/23.

### 2026-12-08: lists before April 2026 are deleted, and cannot rebuild

Per Jack: "need to delete any lists prior to april 2026", then **"april 2026
should be th oldest"** — so April 2026 itself is KEPT and everything before
it goes. Lists live in the viewer's own IndexedDB, so nothing outside the
browser can delete them; this is a control in the app.

**It is two halves, and the second is the one that makes it work.**
`EARLIEST_LIST_PERIOD` (`lib/monthLists.ts`) is used twice:
- **`listsBeforeCutoff`** finds the lists already stored, for the Lists
  button "🗑 Delete N before Apr 2026" — a confirm naming up to 12 of them
  and stating that the leads themselves are untouched.
- **`plannedMonthLists` refuses to plan one below the floor.** Without this
  the delete would be pointless: the next "Build month & year lists" click
  would put every one of them straight back.

**A year list is judged on its LAST month** (`listPeriodMonth`), so a year
is kept while any of it is in range: **2026 stays** (it straddles April),
2025 goes. A month list answers its own month.

**Two kinds of list are never touched, both deliberately:**
- One built by hand has no period. Its only date is `createdAt`, and the
  platform did not exist before April 2026, so no hand-built list can
  honestly be called old — `listsBeforeCutoff` requires a readable period
  rather than guessing.
- The **"nothing could date it" bucket** (`0000-00~`). It sorts before the
  floor as a string, so the first pass dropped it silently — caught by
  `month-lists` failing, not by reading the code. Calling an undatable lead
  older than April 2026 is exactly the invention `yearOfMonth` already
  refuses to make, so the floor now only judges a real `YYYY-MM` and BOTH
  halves spare it.

**A real pre-existing bug this was the first thing to trigger.** `App.tsx`'s
`onDelete` read `leadListsRef.current`, and a ref only moves on a commit —
so deleting four lists in one tick had all four calls read the same array
and the last write won. IndexedDB got all four deletes; the screen lost one.
The live suite caught it exactly that way: every "is gone" check failed
while "still gone after a reload" passed. Now a functional updater, which is
the pattern every other rapid-fire mutator in `App.tsx` already uses and
still sees post-dialog state (the reason the ref was introduced on 10-29).

Suites: `list-cutoff` (21, node — the boundary inclusive both ways, the year
straddle, the hand-built and undatable spares, and that nothing planned
would be deleted again) and `list-cutoff-live` (19, real IndexedDB: seven
lists planted, the button names 4 not 7, the confirm names what goes, the
four vanish, the three stay, and all of it survives a reload). **Three
`month-lists` assertions were re-pointed, not loosened** — all three were
mine from 12-04 and used fixtures dated below the new floor; the two-year
check moved from 2025/2026 to 2026/2027 and asserts the same thing (years
must not merge), and the undatable one now passes because the floor was
corrected rather than the test. Regression: month-lists 40/40,
month-lists-live 21/21, campaign-lists-live 11/11, list-delete-live 9/9,
list-apollo-live 56/56, review-fixes 51/51.

### 2026-12-10: the lead's own company is Microsoft, a hyperscaler, or a known partner

Per Jack, in one thread: **"If it ever says microsoft is the company its a
bad lead or amazon or someone like thatg"**, then three names in the same
breath — **"VELOSIO also is a known partner"**, **"western computer"**,
**"cdw"** — and the scope: **"this is just for main scanner and all leads"**.

Two kinds of company that can never be a prospect: the platform vendor
itself (you do not sell Microsoft licensing to Microsoft) and a known
Microsoft partner or reseller (a peer, the same reasoning as the existing
competitor rule). `VENDOR_DQ_LABEL` = "Vendor or known partner, not a
prospect", pushed from `getDQReasons` beside the five company-side signals
already there — so it is cross-cutting like every other Auto-DQ, and the
lead stays visible and reversible, just out of all three downloads.

**THE TRAP, measured on 3,652 real contacts from Jack's own uploads
(`allnames.json`): 36 of them sit on a `<their-own-name>.onmicrosoft.com`
or `.onmicrosoft.us` address** — spineandjoints, faithchristianacademy,
keplerdefense, fathomrobotics. That is an M365 **tenant** domain, i.e. they
ARE a Microsoft customer, which is the strongest buying signal there is. A
rule matching "microsoft" anywhere in a domain would have destroyed all 36.
Not one real contact was at microsoft.com, amazon.com, cdw.com, velosio.com
or westerncomputer.com — so the domain signal catches nothing today and
carries all of that risk.

So the match is deliberately narrow, the same whole-field reasoning
`CRM_METADATA_ONLY_DQ_LABEL` already follows:
- **The NAME is matched WHOLE**, after `companyCore` strips Inc/LLC/Corp
  (`VENDOR_COMPANY_NAMES`). "Amazon Hose & Rubber", "Amazon Produce
  Network", "Oracle Lighting", "Insight Physical Therapy" and "Dell Dental"
  are real businesses and stay leads — all pinned in the suite.
- **A prefix match exists for exactly two names** (`VENDOR_NAME_PREFIXES`:
  microsoft, velosio), because "Microsoft Federal" is still Microsoft and
  neither word has an ordinary English meaning. A prefix rule on "amazon"
  or "oracle" would eat a real business, so there isn't one.
- **The DOMAIN is matched as that registered domain or a subdomain of it**,
  never as a substring — which is precisely what spares the 36
  (`spineandjoints.onmicrosoft.com` does not end with `.microsoft.com`).
- A free-provider address never decides it.

**The list is Jack's to extend** — one line in `VENDOR_COMPANY_NAMES`. It
holds the platform vendors (Microsoft, Amazon/AWS, Google, Oracle, SAP,
IBM, Salesforce), his own three (Velosio, Western Computer, CDW), and the
partners already documented in this file as appearing in his files as a
partner of record (SHI, Insight Enterprises, Crayon, SoftwareOne, Dell,
Sentinel Technologies, Netwize, Nexustek, RKON, UDT, Moser Consulting,
Encore Business Solutions, Executech, Folio3, Eide Bailly, Ampcus, Prutech,
GISI).

**Scope is Main Scanner + All leads by construction, not by a flag.**
`getDQReasons` lives in `detection.ts`, which `smcLead.ts` and
`cspRenewal.ts` never import (the `isolation` suite asserts it), and All
leads re-grades Main leads through the same function. Custom and CSP are
untouched.

**"make sure that gets remvoed"**: `NOTE_RULES_VERSION` =
`2026-12-10-vendor-dq`, so every stored lead with a saved CSV row re-grades
on next open and the matching ones drop to Bad Leads — out of every
download and out of "needs a sequence". A grade moved by hand still wins
(`keepHandGrade`), as always.

Suite `vendor-dq` (50), confirmed to FAIL on the unfixed engine first:
Microsoft Corporation and Velosio both came out **Strong Signal**. The
eight real tenant domains are checked by name. Regression after: isolation
26/26, qualification 72/72, grade-fixes 27/27, audit-rules 43/43,
snippet-truth 120/120, dynamics-views 75/75, direct-notes 38/38,
note-counts 8/8, last-names 20/20, sku-truth 39/39, seat-count 26/26,
month-lists 40/40, list-cutoff 21/21, all-leads 54/54, m365-filter-live
28/28, note-refresh-button-live 13/13.

### 2026-12-11: Lists rebuilt as folder storage

Per Jack: **"lets drop the check in apollo in lists refresh mark as sent
refresh and re fix the ui to make it cleaner as w heol looking at list drop
the smart lists make it more profesionall like a folder storage for lists
and be able to group them together and drop and drag add a trash icon at
the bottom right corner"**.

**Two of those were put to him as questions first**, because taken
literally each would have broken something he relies on, and he took both
recommendations:
- **"Drop the smart lists" is the LABEL, not the mechanism.** The month and
  year lists ARE smart lists — the saved rule is the only reason a month
  keeps filling itself as later uploads land. So the "⚡ Smart list" pill
  and the smart/hand-built filter are gone and `refreshSmartLists` in
  `App.tsx` is completely untouched. The rule stays on the record and keeps
  running; it is simply no longer a kind of list to sort by. The comment on
  `LeadList.rule` now says this, so it is not "cleaned up" later.
- **"Mark as sent" goes, the guard it fed stays.** That button only ever
  stamped by hand what a DOWNLOAD already stamps. Dropping the stamping
  too would have let the same lead go into two campaigns with nothing
  warning anyone, so `sentAt`, `stampSent` and the download skip are all
  unchanged — only the button is gone.

**Dropped from the list card**: ⟳ Check in Apollo, ↻ Refresh all from
Apollo, ✓ Mark N as sent, ↻ Refresh (smart). Their dead helpers
(`checkList`, `markSent`), the `onRefreshSmart` prop and two now-unused
imports went with them rather than being left behind.

**Folders** (`LeadList.folder`, `listFolders`/`allFolderNames`/`UNFILED` in
`lib/leadLists.ts`). Free text, optional, so every list saved before this
simply reads as Unfiled — no migration.
- **A month or year list is foldered by its own period when it is built**
  (`PlannedMonthList.folder`), so the page opens already organised rather
  than asking Jack to file 6 lists a month by hand. A rebuild never moves a
  list back: only MISSING lists are created (`missingMonthLists`).
- **Folder order is by newest list, so the month being worked sits on top**
  without anyone naming an order; Unfiled is always last.
- **`folders` is built from the FILTERED view and `allFolderNames` from
  ALL lists**, deliberately — an empty folder drops out of the page, but
  narrowing a search must never make a folder unreachable in the move menu.
- **Unfiled is the absence of a folder, not a value.** Moving there clears
  the field rather than writing the string, so the catch-all can never
  collide with a folder somebody names "Unfiled".

**Drag and drop, with a keyboard path beside it.** Dragging a card onto a
folder files it; dragging onto the bin deletes it. Drag and drop alone
cannot create a folder and cannot be done from a keyboard, so every card
also carries a "📁 Move to…" menu, which is where ＋ New folder lives.

**The bin only exists while something is being dragged** — fixed bottom
right, per Jack's "add a trash icon at the bottom right corner". A target
that is only there during a drag cannot be hit by accident, and it still
confirms by name first, through the same `confirmAction` the Delete button
uses (so it works inside the artifact frame, per 2026-10-28).

**One more piece of leftover noise removed.** Every card printed
"Apollo: N not in All leads" even when that was the only thing known —
which is not a standing, it is the absence of one, and with the look-up
buttons gone there was nothing to do about it from this page. It now shows
only beside a real standing.

**Flagged, NOT removed — tell me if this should go too.** The Compare
panel's own "↻ Re-check N not added" still calls Apollo. It is a different
thing from the card buttons Jack named: it re-checks only the leads a
comparison says are stale, and he asked for it by name on 2026-10-29
("lists flag leads whose Apollo check is out of date"). Removing a tool he
asked for, on an inference, seemed worse than leaving it and saying so.

**Two real bugs found by running it, neither visible in the code.**
- **Naming a folder used `window.prompt`.** The artifact frame BLOCKS it
  and it answers null instantly, so both ＋ New folder and Rename folder
  would have been dead controls in the deployed page — the same class as
  the Delete button before `lib/confirmBox.ts` (2026-10-28) and the reason
  the Bad Lead reason box is inline (2026-11-05). Both are now inline
  fields, following the list-rename pattern already in this file. The
  suite TRAPS `window.prompt` at page load and fails if anything calls it,
  so this cannot come back.
- **Renaming a folder lost every list but one.** `App.tsx`'s
  `onUpdateMeta` read `leadListsRef.current`, and a ref only moves on a
  commit — so patching several lists in one tick had each call read the
  same array and the last write win. A folder rename patches every list in
  it at once, which is the first thing that ever did that. Now a functional
  updater, exactly the fix `onDelete` took on 2026-12-08. **This was a
  pre-existing bug in a shared handler**, not something this change
  introduced; it simply had no caller that touched two lists at once.

Suite `list-folders-live` (35): all four dropped controls are gone, the
folders group and count, closing one hides its lists, the move menu creates
a folder, a drag files a list, the bin appears only during a drag and
confirms by name, and **the sent guard still skips a lead another list
sent** — the point of keeping it. Two fixture bugs of my own were found by
running it: a list's OWN sent rows re-download by design (2026-10-29), so
the stamp had to sit on the other list, and dispatching dragstart/dragover/
drop in one tick leaves React's drop handler closed over the old `dragId`,
which a real drag never does.

**Five assertions re-pointed across two suites, none loosened**, each with
a dated note. `month-lists-live` read the "⚡ Smart list" pill; it now reads
IndexedDB directly to assert every month and year list still carries its
rule — the behaviour rather than the label — and gained a second check that
the label is gone, so it covers one thing more than before (21 → 22).
`list-apollo-live` drove its whole Apollo half from the removed button; it
now asserts the button is gone and runs the same check from All leads,
where that capability lives, leaving all 50-odd standing, compare and
sent-guard assertions untouched (56/56). Its "Mark as sent" and
"stamps survive a reload" checks moved onto the download path, which is
what writes a stamp now.

Regression: list-match 17/17, month-lists 40/40, list-cutoff 21/21,
apollo-read-only 59/59, apollo-push 33/33, vendor-dq 50/50, isolation
26/26, qualification 72/72, grade-fixes 27/27, audit-rules 43/43,
smart-rules 53/53, refresher 49/49.

### 2026-12-11: Lists, second pass — one primary action per row; Prompts hidden

Per Jack: **"Clean up lists still"**, then **"get rid of prompts tab here"**
with the reason — **"this is just the scanner and vault basiclly going
forward"**.

**Six buttons a card was the remaining noise.** Every row now carries ONE
primary action, the download, and a **⋯ menu** holding Rename, Move to
folder, Pick sequence, Compare with sequence, Push names & notes, Tags &
cycle, Cycle now and Delete — the row-actions pattern HubSpot and Apollo
use. **Nothing was removed; it is one click further away.** The menu reuses
`.filter-wrap`/`.filter-pop`/`.filter-pop-backdrop` rather than inventing a
second popover pattern, with one new `.menu-item` rule.

The "skips N already in a sequence" note moved to the LEFT of the download
button, so the button itself is the last thing on the row and the count you
get is never separated from the button you press. The Month & year panel's
three-line explanation became one line with the rest on hover.

**Prompts is hidden, not deleted** — Archive's own "▸ Retired tabs" toggle,
the same shape Leads already uses for Reps and Sequence Scanner, and the
same rule Jack set on 2026-10-29 ("do not delete them, but instead just
hide them"). The view, its store, its seeds and its 29-check suite are all
untouched; bringing it back is one line in `NAV_GROUPS`. `prompts-live`
opens the toggle first and still passes in full.

**Flagged, not done:** "just the scanner and vault going forward" would
also put **Apollo rules** behind that toggle, but Jack named only Prompts,
so only Prompts moved. Say the word.

Seven locators updated across five suites — all of them "the control moved
behind ⋯", none of them a changed assertion: `campaign-lists-live` (Tags &
cycle ×2, Cycle now), `list-apollo-live` (Pick sequence, Compare ×4, via
one shared `openMenu()` helper), `list-delete-live` (Delete ×2 — and its
menu lookup had to be scoped to the sandboxed FRAME, not the page, since
that suite runs the app inside an iframe on purpose), `list-folders-live`
(the move menu), `prompts-live` (the retired toggle).

Verified: list-folders-live 35/35, list-delete-live 9/9,
campaign-lists-live 11/11, list-apollo-live 56/56, prompts-live 29/29,
apollo-rules-live 6/6, list-hide-live 20/20, add-to-list-live 9/9,
month-lists-live 22/22, list-cutoff-live 19/19, all-leads 54/54.

### 2026-12-11: push only the new leads; Non Relevant shows its summary and can be listed

Two asks in one thread, neither needing a single Apollo write.

**"Push new added leads … so i dont have to reupload a new csv with the
same leads."** Per Jack, verbatim: *"once a csv is created and uploaded in
apollo if i do it from a list download i can push new added leads from the
list here to the list to csv import in apollo so i dont have to reupload a
new csv with the same leads push to the exisitng csv just adding leads"*.

**No API push was built, and that is the right answer rather than a
shortcut.** Apollo's CSV import ADDS to a list of the same name, so "push
to the existing csv" is a file holding only what has not gone out yet — and
the stamps that answer "already sent" are the ones a download already
writes (`sentAt`, 2026-10-29). Writing into an Apollo list through the API
would need `contacts_bulk_create` + `labels_add_entity_ids_to_label_names`,
two new writes on an account under a standing never-write rule, to do
something a second CSV already does. Flagged below in case he wants it.

- **`newSinceSent(list)`** (`Lists.tsx`) — the download rows this list has
  not stamped. A second button, **"⬇ N new"**, appears beside the full
  download ONLY once some of the list has actually gone out and something
  has been added since; before that the two files would be identical and
  two buttons would say the same thing.
- **The full download is unchanged.** A list's own sent rows still
  re-download — that is the 2026-10-29 rule and this is a second file, not
  a change to the first.
- **The delta is named apart** (`<list> — new.csv`). Two files called the
  same thing is how the wrong one gets imported.
- Sending it stamps those rows too, so the button disappears until more
  leads are added. That is the loop: add leads → "N new" → import → gone.

**Non Relevant shows the summary, and can be pushed to a list.** Per Jack:
*"update non relevant to show the notes summarized still even if it isnt
with dynamics m365 azure or licensing signal still want to see it also to
be able to store it so i can push for email lists"*.

- **The summary was already computed and simply not read.** `NoSignalRow`
  has carried `notesSummary` — the same condensed summary every scored row
  shows — while the table rendered `noSignalNote(r.notes)`, which leads
  with the "▼ No Dynamics, M365, Azure or licensing signal." boilerplate.
  `nonRelevantNote()` prefers the real summary and falls back to that line
  only when the row's own comments gave nothing. The raw note still never
  appears; it stays behind the PIN.
- **It was also unreadable**: one line with `white-space: nowrap` and an
  ellipsis, so anything past ~40 characters was invisible. Now a three-line
  clamp, like the main table, with the full text on hover.
- **"Be able to store it" was already true** — `leadInputsFromNoSignal`
  (`App.tsx`) has saved these rows into All leads on every upload. What was
  missing was getting them onto a list from this tab, so the tab gained row
  checkboxes, a select-all, and its own Add-to-list strip. It uses
  `addExportRowsToLists`, the path the Custom and CSP scanners already use
  for rows that have no `ResultRow`, rather than faking one.
- **The export row leaves Product Area and tier BLANK on purpose.** This
  row was never scored; filling either in would be a claim the scan never
  made. The Notes column carries the summary, which is what an email list
  is worked from.
- This supersedes the 2026-10-29 "read-only by design" scope on that tab,
  at Jack's explicit request.

Suite `list-delta-live` (22): a four-row upload where two rows carry no
product language at all — the Non Relevant notes show what those rows are
actually about, one is ticked onto a new list and lands there; then a list
is downloaded in full, a later upload adds one lead to it, the "1 new"
button appears, its file is named apart, and **it holds exactly the one new
lead with neither already-sent lead in it**. Regression: list-folders-live
35/35, scanner-add-to-list 9/9, list-hide-live 20/20, download-name-live
9/9.

**Flagged, needs Jack's word:** a real API push into an Apollo list
(create the contacts, add them to the label) is possible but is two new
writes against the 2026-12-02 "do not edit anything in apollo at all ever
/ unless i say so" rule, and would need the published page's grant widened.
The CSV route needs neither.

### 2026-12-11: "Have we already spoken with this person or their company?"

Per Jack: "add in these as sources to scan to see where a lead is when
uploaded to main scanner or in all leads", listing Apollo, HubSpot, Echo,
Switchboard, PSA, Outlook and Trellus — then, narrowing it himself: **"i
just want to be able to note when i upload leads if we have already spoken
with the person or their company before adding the lead again to a
sequence"**, plus "still keep it as strong but make it known where it
stands" and "same as how sequence hygiene claude code session is set up".

**Confirmed before building** (AskUserQuestion): everything is
informational — nothing demotes or blocks a download, HubSpot included —
and the check runs in All leads AND after a scan.

**What each source can actually answer, measured live 2026-12-11 (free,
read-only, no credits):**

| Source | Answers | Join key |
|---|---|---|
| Echo | recorded meetings, type, who led it, who was in it | **company name** (and attendee NAMES) |
| Switchboard | deals, stage, owner | **company name** |
| PSA | already a client | name or domain |
| Outlook | mail with this exact person | **email** |
| HubSpot / Apollo | deals, calls, replies | already stored, read with no call |

- Echo returned 436 sales meetings; `search_meetings({company:"Baylab"})`
  gave 4 with dates, types and attendees. Switchboard, 186 deals.
  **PSA's `find_account("Flamingo")` is EMPTY on purpose** — PSA holds
  clients, not prospects, so a hit there means they are already ours.
- **Trellus is not a connector in this account** (confirmed in the live
  list, as CLAUDE.md already recorded). Its dials log into Apollo, so
  those calls already reach the platform through Apollo's call history.
  Nothing is missing; it just is not its own source.
- **Four of six join on company, only Outlook on person.** So a company is
  looked up ONCE and reused for every lead there: a 300-lead upload across
  80 companies costs 80 lookups, not 300.

**`lib/leadStanding.ts`.** One `StoredLead.standing`, strongest first:
**Spoken with this person** → **Spoken with their company** → **Emailed,
never answered** → **No contact on file**.
- **It exports nothing that could change a grade**, and the suite asserts
  that by name — which is what keeps "still keep it as strong" true. Tier,
  score, product line and every download are untouched.
- **Direction is the whole point in Outlook.** A vendor newsletter FROM
  someone is not a conversation, and mail we sent that was never answered
  is not one either; only a two-way exchange counts as spoken.
- **An Echo meeting is person-level only when the lead is in its
  `people` list** (name match, order-insensitive); otherwise it is their
  company.
- **A closed Switchboard deal still counts** — a lost deal means we spoke.
- **Read-only, by an ALLOWLIST, not a "looks like a read" pattern.**
  Microsoft 365 can `outlook_send_mail` and `outlook_create_event` as
  Jack; a published page must never. The suite pins 23 named writes as
  blocked, including the Apollo and HubSpot ones.

**The HubSpot deal lock no longer blocks a download** (`exportBlocked` in
`AllLeads.tsx`), per Jack's choice. The deal still shows, in the Meetings
column and in the standing. **Left alone, flag if wanted:** the `account`
("Account manager only") Apollo standing and the list-vs-sequence
compare's "Don't add" grouping both still read `engagementOf` — they are
advisory, and removing them would break the compare.

**Where it runs.** On **every save** from the Main Scanner (its own state
and effect, not tied to "Save & check" — it never touches Apollo and costs
nothing, so tying it there would just hide it), reported on its own strip;
and from All leads' actions bar over the selection or everything matched.
A "Spoken before" column and filter sit beside the others.

**Two bugs found by running it, both fixed:**
- **The upload effect span ~900 sweeps and froze the tab.** The sweep ends
  by writing `standing` onto those leads, which changes `leads` and
  re-runs the effect; clearing the keys with `setState` does not settle
  before that write lands, so the state guard re-entered every pass.
  Confirmed live by instrumenting, not by reading. The mark is now a
  **ref**, written synchronously — same reasoning as `uploadCheckForce`
  next door. **Any effect that both keys on `leads` and writes to
  `leads` needs a ref guard, not a state one.**
- **"No source answered" was showing as "No contact on file."** That is
  unknown, not cold, and outside the artifact viewer it is the normal
  case. `wasChecked()` now gates it: a standing whose `checked` list is
  empty reads "—" and counts as Not checked in the filter.
- The suite also caught a hole in the read-only guard: stripping any
  leading segment before matching made `manage_crm_objects` (a HubSpot
  WRITE) reduce to the same thing as `search_crm_objects`. Only a known
  connector prefix may be stripped now.

**Republish note:** the live page's `capabilities.mcp.servers` must gain
`Echo MCP` (`search_meetings`), `WiredCIO Switchboard` (`find_deals`),
`WiredCIO PSA` (`find_account`) and `Microsoft 365`
(`outlook_email_search`) alongside Apollo and HubSpot, or the check
reports them as unreachable — honestly, but it does nothing. **That is an
access change: ask first.**

Suites: `lead-standing` (70) and `lead-standing-live` (24).

### 2026-12-15: push a Lead List into the Apollo list it was built from

Per Jack, over four messages: *"can i match and push leads from lists here
to named csv files and add them in so i dont have to re import it
manually into apollo"* … *"i have to select which csv ina pollo that
is"* … *"the selected list here i will push to a selected csv file alr in
apollo or i can push all of them to updates notes"* … and the case that
sets the shape: **"i scanned three files from november and 164 were not
on the exisiting november dynamics list so i want to see if i can push
them to that csv in apollo to add them"**.

**This is the 12/02 never-write rule lifted, narrowly — he said so in
that turn, for this.** `labels_add_entity_ids_to_label_names` joins
`SEQUENCE_SCANNER_WRITE_TOOLS` (4 → 5). It is the mildest write on that
list: it adds an EXISTING Apollo contact to a named list, creates
nothing, changes no contact field, and Apollo has a matching remove tool.
`getMcp()` still refuses it everywhere else.

**Why this beats re-importing, in Apollo's own words**: the tool's schema
states that adding a record already on a list is a no-op and creates no
duplicate. A CSV import CREATES records; adding by contact id cannot. So
the duplicate problem Jack described is solved by the mechanism, not by
us tracking what has gone out.

**A list SPLITS, and saying so is most of the feature.** `splitForListPush`
separates plans Apollo already matched (`contactId` from a
`contacts_search` **in that same run** — never an id from memory, per
Apollo's schema) from the ones it has never seen. Only the first can be
pushed; adding the rest would mean CREATING them. In Jack's own case most
of 164 freshly scanned leads will be in the second half, so the panel
names that count and offers **⬇ Download these N** — a CSV of only those,
named apart (`<list> — not in Apollo.csv`), imported into the SAME Apollo
list. The whole list never goes through import twice.

**The list-name guard is the other load-bearing half.** Apollo CREATES a
name it has not seen, so a typo would silently make a second list.
`apolloListExists` matches the real index EXACTLY (case- and
space-insensitive, never a substring) and `addToApolloList` refuses a
blank name; the Add button stays disabled until "Find it" confirms a real
list, and a near-miss says in red that it will not create one. The target
defaults to the platform list's own name — per Jack, 9/10 match.

- **The request body is three fields and nothing else**:
  `entity_ids` / `label_names` / `modality: "contacts"`. Ids are filtered
  to `/^[a-f0-9]{24}$/`, deduped, and chunked at 100.
- **`notesOnly`** hides this half for the page-level "every list" push,
  which has no single target.
- `LiveHandle` gained `labelsIndexTool` / `labelsAddTool`, discovered by
  name at call time like every other tool; absent from the grant, each
  path says exactly which tool is missing rather than appearing to work.

**Republish note:** the live page's Apollo grant needs
`apollo_labels_index` and `apollo_labels_add_entity_ids_to_label_names`
added to the existing 13. **That is an access change: ask first** — the
last capabilities republish was declined. `apollo_contacts_update` IS
already granted, so the names-and-notes half works live today.

Suites: `list-to-apollo` (36, node — the exact-match guard including the
partial-name case, the body's three fields, a contact Apollo has never
seen never sent, a malformed id never sent, dedupe, chunking at 100, the
missing-grant message, and the allowlist still being exactly five) and
`list-to-apollo-live` (27, a real browser with a fake connector, reading
the real request bodies out of `window.__calls`: opening the panel writes
nothing, the preview only ever searches, a 3-lead list offers 2 and names
the 1 Apollo lacks, the near-miss name is refused with nothing written,
the add sends exactly the 2 real ids and touches no contact field, and
the leftover downloads on its own with only that lead in it).

**One `apollo-read-only` assertion was re-pointed, not loosened** (59 →
65). It was a file-wide "`label_names` appears nowhere in apolloPush.ts"
grep, written when `contacts_update` was the only write there — and on
THAT tool `label_names` REPLACES the contact's lists, which is the real
hazard. `apolloPush.ts` now also holds `addToApolloList`, where
`label_names` IS the payload on a different, additive tool. The check is
now scoped to the `contacts_update` half of the file and gained a mirror
from the other side: the list-add path may never name `first_name`,
`last_name`, `typed_custom_fields` or `updateTool`. Six checks where
there was one.

Regression: apollo-push 33/33, list-folders-live 35/35, list-apollo-live
56/56, month-lists-live 22/22, list-delete-live 9/9, campaign-lists-live
11/11.

### 2026-12-15: the live Apollo grant, read rather than remembered (V140)

Per Jack, approving the republish: **"yes push"**. Published **Version 140**
with `apollo_labels_index` + `apollo_labels_add_entity_ids_to_label_names`
added, so the list→Apollo-list push works on the live link.

**Reading the artifact's stored declaration corrected this file.** The
2026-10-27 note said the live set was "downloads + 13 Apollo tools" and then
listed the wrong thirteen. The REAL stored set, read off the service:

```
people_match · people_bulk_match · organizations_enrich ·
organizations_bulk_enrich · emailer_campaigns_search ·
email_accounts_index · analytics_sync_report · tasks_search ·
contacts_search · users_search · website_visitors_domain_aggregates ·
phone_calls_search · emailer_messages_search
```

**Four things this file claims work live, and do NOT**, because their tool
is not in the grant. All of them work in the repo bundle run locally; only
the published page is affected:
- **`apollo_contacts_update`** — so the push panel's *names & notes* half
  reports the tool as missing. Only the list-add half is live. (This file's
  12/04 and 12/15 entries both said it was granted. It is not.)
- **`apollo_emailer_campaigns_show`** — the Prompts sync cannot read a
  sequence's steps.
- **`emailer_campaigns_add_contact_ids`** and
  **`remove_or_stop_contact_ids`** — the Sequence Scanner's Recycle push,
  Fresh-check Remove and Finish. `duplicate_contacts_merge` is absent too.
- **`sample`** is not declared, so Ask for leads uses the built-in reader
  rather than Claude. Known since 10-21; restated because the publish warns
  about it every time.

**Nothing was added beyond the two Jack named in that turn.** Adding any of
the above is a separate access change and needs his word, per 2026-12-02.

**Never restate this list from memory again** — read the artifact and use
its `<artifact-stored-declaration>`. A republish must carry the FULL set or
the rest is silently revoked.

### 2026-12-15: pick the exact Apollo list, don't type it

Per Jack: **"i want to go into list select the list here and then click push
and upload and select the exact csv i want to push it to."**

- **"📋 Pick from my Apollo lists"** calls `loadApolloLists()` (read-only)
  and swaps the typed name for a dropdown naming each list and its size.
  The list matching this platform list's own name is pre-selected, since
  9/10 match.
- **Picking confirms the target by construction**, which is a stronger
  version of the exact-name guard than "Find it" ever was: a typo cannot
  reach the push at all. The typed box plus Find it remains as the fallback
  before the lists are loaded (and for anyone whose grant lacks
  `labels_index`).
- The row menu item reads **"⬆ Push & upload to Apollo"**, matching the
  words he used for the flow.

`list-to-apollo-live` 27 → 32. **One assertion re-pointed, not loosened**:
the "Find it" click before "the real list is found" is gone, because
selecting from the real index is what confirms it now — the assertion
itself (the panel states the real list and its real size before anything
can be pushed) is unchanged, with five new checks beside it.

### 2026-12-15: nothing reaches Apollo unless Jack presses it (standing rule)

Per Jack, verbatim: **"nothing should be sent to apollo without me manually
doing so."** This restates and hardens the 2026-12-02 rule rather than
replacing it. Checked in code, not assumed:

- The two write paths (`applyPush`, `addToApolloList`) have **exactly two
  call sites**, both click handlers in `ListPushPanel.tsx`. There are
  **zero** `useEffect`, `setInterval` or `setTimeout` in that file, so
  nothing in it can fire on open, on render or on a timer.
- Both sit behind `confirmAction`, which names the people first.
- The write-capable handle (`getSequenceScannerMcp`) is imported by exactly
  two library files; `apollo-read-only` fails the build if a third appears
  or if any screen imports it. Everything else uses `getMcp()`, which
  refuses writes before they leave the page.
- **A read must use the read-only handle.** `loadApolloLists` and
  `readApolloListMembers` were moved onto `getMcp()` for exactly this —
  a cross-check can never be the thing that writes.

### 2026-12-15: cross-check a Lead List against ONE Apollo list

Per Jack: *"i want to cross check the list i select here against the csv i
want to see in apollo and see if the leads i add to the list here are
missing in that specific selected csv"* — his own case being 164 leads from
three November files that were not on the existing November Dynamics list.

**It is a pure read and needed no new grant**: `contacts_search` takes
`contact_label_ids`, so a list's real membership reads for free (no
credits) on tools already live in V140.

- **`readApolloListMembers`** (`lib/apolloPush.ts`) pages that list at 100
  a time, collecting contact ids, emails and full-name+company keys.
  `onProgress` drives a progress line and a **Stop** button; an aborted
  read is DISCARDED rather than used, because a half-read list would report
  people as missing who are already there.
- **`splitForListPush(plans, members)`** now returns five things, not two:
  `addable` / `missing` as before, plus **`onList`**, **`toAdd`** and
  **`checked`**. `checked` is what lets "none missing" be told apart from
  "not checked yet" — before a cross-check, `toAdd` is empty rather than a
  guess.
- **Matching is the platform's usual order**: Apollo's own contact id,
  then email, then full name at the same company (`seenNameKey`, shared
  with Seen-before). A first name alone or a different company never
  matches.
- **The Add button sends only the missing ones** once cross-checked, and
  says so (`Add 164 missing to Apollo list`). Un-cross-checked it still
  sends everyone Apollo has, which Apollo no-ops for existing members.
- **It is a snapshot**, stamped with the time it was read and said on
  screen; the snapshot is dropped after a push, since it is then out of
  date by exactly what was added. A list past Apollo's 50,000-record
  display cap reads short and says so.

### 2026-12-15: Lists — hand order, and a created-month filter

Per Jack: *"i do want to be able to drag and drop these lists move them in
order rotate them or move them into folders i can edit and create and
filter through by keyword dates months etc"*. Asked which order wins he
chose **"Hand order wins, always"**; asked which date, **"When the list was
made"**. His "rotate" answer described the Apollo push already shipped in
V140, so nothing new was built for it.

- **`LeadList.order?: number`**, optional, so every list saved before this
  is untouched. The read rule (`orderLists`) is: inside a folder, lists
  with **no** order come first, newest first — exactly as before — then
  hand-ordered ones ascending. That is what makes a new list land on top
  without disturbing an arrangement, and why **nothing has to back-fill an
  order on create**: the absence of one is a valid state. Order 0 is a real
  order, not a missing one.
- **`reorderFolder`** numbers the WHOLE folder, not just the moved list —
  a hand order is only complete if they all carry one — and is pure.
- **The order is only ever written from a drop handler or a menu click (a
  user gesture).** Assigning it from an effect or memo keyed on `lists`
  would re-enter the instant it wrote: the sweep that froze the tab on the
  lead-standing work. `onReorder` is its own prop so a whole folder is one
  state write, not N.
- **The card is its own reorder target** — top half drops above it, bottom
  half below — with `stopPropagation` so the folder's own drop handler
  cannot claim it too.
- **Ordering is off while any filter is on**, and the page says so: a
  filter hides lists, so a gap between two visible cards has no defined
  position for whatever is hidden between them. Dragging to a folder or the
  bin still works.
- **Not drag-only**: the ⋯ menu carries Move to top / up / down. HTML5 drag
  does not work on touch at all and cannot be done from a keyboard.
- **A created-month dropdown** beside search and tags, built from
  `listCreatedMonths` — `createdAt` only, never the period a month list
  covers. Every list has one, so a hand-built list is filterable too.
- Collapsed folders are now remembered (localStorage, a display
  preference), and dropping into a closed folder opens it.

**A real bug the live suite caught**: the reorder handlers were attached
conditionally on `dragId` **state**, so the handler set lagged the drag by
one render and a dragover landing before React committed was ignored. They
are now always attached and decide from `dragRef.current` inside. The ref
is the authority; the state copy only drives the dimming and the bin.

**Also fixed while here**: `shownLists` and `listFolders(shownLists)` were
recomputed on every render — during a drag, constantly. Both are memoized,
and `setOverFolder`/`setOverGap` only write when the value actually changes.

Suites: `list-order` (38, node — the read rule, every reorder edge, the
month filter, and the cross-check split including all three matchers) and
`list-folders-live` 35 → 49. `list-to-apollo-live` 32 → 43. **Two
assertions re-pointed, not loosened**, both mine: the push now sends only
the one missing from that list rather than everyone Apollo has (strictly
narrower, with the id checks unchanged and a new check that the one already
on the list is not sent again), and the folder-count fixtures moved with
the fourth seeded list the month filter needs.
