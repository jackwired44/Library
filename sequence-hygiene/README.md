# Sequence Control

A standalone tool, separate from the Lead Scanner app in this repo. Pick an Apollo sequence (or queue
several) and it checks every live contact in it, person and company, against Apollo, HubSpot, Echo,
Switchboard, Outlook and Teams chats. Each contact lands in FINISH / REVIEW / KEEP / CONFLICTS with the reason, you
decide Finish or Keep, and nothing is written back to Apollo until you confirm a list naming every
affected contact.

It runs as a private claude.ai Artifact, "Sequence Control" (renamed from Sequence Hygiene in v56):
https://claude.ai/artifact/BJKUzohgPfJYEeA5XJRdJa. Every call goes through the viewer's own claude.ai connectors (the Artifact `mcp`
capability), so the tool holds no credentials. Run state, decisions and saved lookups live in the
Artifact's database under the viewer's private path.

## Screens

- **Follow-ups (v60, under Calls)**: the Call Follow-ups tool, built in from `followups/` (its own
  README has the full detail). Pick a rep, dispositions and dates, pull the calls from Apollo, and Draft
  writes the follow-up from the full Trellus transcript, never the summary Trellus leaves in the Apollo
  call note. **Create Outlook draft** saves a draft on a click; there is no send tool. Since v61 it is
  one view: step 1 Pick the calls, step 2 Follow-ups with Owe an email / Follow-up completed tabs and a
  List or Board layout. Each call shows contact (name, title, company), the call (time, disposition,
  rep), earlier Outlook and Apollo emails, a "said I'd follow up" date (Due once past), and the call's
  Trellus link (a paste box when it has none; a pasted link sticks across pulls). Follow-up history keeps
  every send, searchable, with Open in Outlook from the sent message's own link. The old stage board is gone. Since v62 the "said I'd follow up" time defaults to one hour after the call ended (start plus Trellus talk time, capped at end of that day; shown Overdue once past), their Outlook replies are read (sender search, read only), and Claude (`sample`) reads the transcript, the sent email and replies for a Next follow-up date and a Dates & details list. Every item carries its exact quote and is dropped unless that quote is found word for word in a source; a next follow-up set by hand is never replaced. It re-reads only when a transcript, send or reply changes it. A Connections panel (the sources agent) makes one real read-only call to Apollo,
  Outlook and Trellus on open and every 5 minutes, with the fix for anything broken. It renders in a
  shadow root kept alive across re-renders, so a draft in progress survives a check running in the
  background, and its styles and Sequence Control's never touch. Its rows are saved privately with
  `kind: "fu"`, apart from checks. Trellus must be added in claude.ai (Settings, Connectors, Add custom
  connector, `https://mcp.trellus.ai/rpt/mcp`, named exactly **Trellus**).
- **Run a check**: pick a sequence, or add several to the queue. Only people still active or paused in
  the sequence are checked; anyone already finished is skipped.
- **Live Prompt library (v43)**: "↻ Refresh all from Apollo" re-reads the sequence list first, then the steps and live
  prompts of every library sequence (any Show view). Each sequence has "↻ Refresh this sequence" and a "Live from
  Apollo N min ago" line; opening one re-reads it when its last read is over 5 minutes old. Apollo sequences with
  email steps not in the library are listed with Add to library (`promptSequencesAdded`) or Not this one
  (`promptSequencesHidden`). Read tools only, 0 credits. Test: `test/e2e/prompts.js`.
- **Follow up highlight (v42)**: in a check, anyone with the Apollo Follow Up stage or a logged call
  disposition (any outcome except No answer) gets a tinted row and a tag per stage/disposition (×count).
  Each bucket tab shows how many; the "Follow up or disposition" button and filter show only them.
  Highlight only: buckets and rules are unchanged. `R.followUpMarks`. Test: `test/e2e/check-and-apply.js`.
- **Past checks (Run a check)**: the card collapses (remembered per browser), and each check can be
  archived. Archive only hides it: everything the check found stays, it still opens from "Archived (N)",
  and Restore puts it back. Delete is still the only thing that removes a check. A running check can't
  be archived. Test: `test/e2e/past-checks-archive.js`.
- **Prompt library folders (v25)**: folder cards (Dynamics 365, M365 / Azure, plus any you add) holding a
  card per sequence with in use / drafts / archived counts. A sequence opens to In use, Drafts and Archived
  tabs. Archived = older Apollo wordings (automatic, never deleted) + archived drafts (restorable).
  Folder choice per sequence and custom folders live in `prmmeta` (`seqFolder`, `folders`). Local only.
- **Documentation tab**: the whole build explained in-app (screens, how a check runs, buckets, rules and
  sources read live, prompts, safety, data, not built yet, changelog). Test: `test/e2e/docs.js`.
- **Download the build (Documentation)**: three zips (whole build, Cleaner only, Prompts only) of the
  source embedded in the page by `build.js` (`<script id="sh-source">`), each with a START-HERE.md for a
  new Claude Code session. Since v75 the whole build is every project file, 1:1 with what git tracks
  (`scripts/sourceFiles.js` walks the folder, skipping node_modules, dist and .git; `test/zip.test.js`
  fails if the two ever differ), including the generated `src/followups.bundle.js`, so it rebuilds and
  passes `npm test` straight from the unzipped folder. Its START-HERE.md is generated from the live code:
  the workflows (check phases, buckets, every screen), every source with its tools, all rules, and the
  exact capabilities JSON for a publish. Only the whole build rebuilds alone. Zips include the prompt wording (keep
  private), never prospect data, CLAUDE.md or dist/. Zip writer: `src/zip.js`, test `test/zip.test.js`.
- **Already out of the sequence (Review)**: people Apollo had already finished, removed or failed before
  the check aren't checked, but Review lists them with their Apollo status, step, date and Apollo's own
  reason (or "Apollo gave no reason"). Checks run before this was added only show the count.
  Removals made from Skip steps now record a reason in History too.
- **Product: one or both**: each sequence's product is `dynamics`, `m365` or `both`, ticked as chips (at least one stays on) and saved per sequence in settings (`seqProducts`; unset = guessed from the name, and a name mentioning both starts as both). With `both`, rule 17 counts either product's keywords and rules 13 and 14 use the union of both products' live call sequences (`R.productsOf`, `R.callSeqsOf`); each product's list is resolved on its own (picked in Settings, else automatic) before combining, and Run a check shows both lists. Review has a Product bar to change an already-run check: any newly added call sequence is read first (free), then everyone is re-sorted with no per-person Apollo calls; your own decisions stay. In Pick several, a ticked sequence with no product must get one before the run starts.
- **Several sequences at once (Run a check)**: "Pick several" swaps the sequence dropdown for a checkbox list. "Check N sequences" queues them with a shared group id and runs them back to back; the next one starts in the background as soon as the previous finishes, and the finished one opens in Review straight away (a pause at Apollo's hourly limit resumes on its own, then chaining continues). Each sequence is its own check, with the product guessed from its name, every step, and everyone. An estimate (sum of Apollo's `unique_scheduled`, about one call per person, about 400 calls an hour) shows how long it will take. There's no hard cap; more sequences only take longer, they're not less accurate. Review shows a tab per sequence in the group, with per-bucket counts saved on each run record (`meta.buckets`) and totals across the group. Apply stays per sequence.
- **Last batch added (Run a check)**: "Who to check" is Everyone (default) or Last batch added. Last batch
  added reads the sequence once (free, 0 credits), groups people by their added date (gaps under 30 minutes
  chain into one batch), and shows the newest batch's size, time, who added it and how many are still active
  or paused. "Yes, check this batch" limits the check to them; "No, show the one before" steps back a batch.
  Combines with the step filter and carries into the queue. `findBatches`/`inBatch` in `src/rules.js`.
- **Step filter (Run a check)**: "Steps to check" lists each step of the picked sequence. Leave it on
  All steps, or pick one or more steps and only people sitting on those steps are checked. Everyone else
  is dropped right after the snapshot, before any per-person or per-company lookup, so the check is faster
  and spends fewer of Apollo's hourly calls. A check costs 0 Apollo credits either way. The picked steps
  travel with the queue and show on the check ("Step 2 only"). Test: `test/e2e/step-filter.js`.
- **Moving between sequences (v49)**: `loadRun` reads a check's saved parts in parallel (`loadChunks` asks for every chunk at once), finished checks stay in an in-memory `RUN_CACHE` (live objects, so edits made while viewing are kept), and the other finished checks in a group prefetch quietly. Opening shows "Opening…" at once. The next queued or grouped sequence starts in the background when a check finishes (`startQueued(true)`; `runPipeline(d)` only touches the screen when `S.data === d`, and auto-resume/recheck timers are per check). Review shows "Checking next: … N%", then "Next sequence" once it's done. If you applied changes in another check after this one read Apollo, Review says so and offers Check live status. The FINISH bucket's internal key is still `REMOVE` (saved run records use it).
- **Wrong number** never takes anyone out: it counts as a touch, like a voicemail (rule 1; the old Remove/Review setting is ignored).
- **Review**: buckets, reasons, per-person detail with every touchpoint. Filters: status, rule, source,
  step in this sequence, other sequences (active in another now / been in another before / never),
  last-touch dates. One-click Finish/Keep, bulk actions. Each Why shows its date and days ago (`whenOf` in `src/app.js`; rules 12 to 14 read "Added", rule 11 "Ended"; undated findings such as a stage or email status show none). Status is the tool's own reading: the furthest
  contact found across every source, not a HubSpot or Apollo field.
- **Check live status in Apollo** (Review toolbar): re-reads everyone in the check from Apollo (one contacts search per 100 people, read only, 0 credits) and overlays the result. Anyone already finished, and anyone you finish or remove here, leaves the four buckets and stays in the **Finished or out** list (marked Since check, click a name for their panel). Saved with the check. **Select everyone in this check** selects everyone across all four buckets who is still in the sequence, for one Finish or Remove.
- **Bring back to active** (Finished or out list, and each finished person's panel, since v77): puts anyone finished or taken out of the checked sequence (by this tool, or already in Apollo before the check) back in as active, with `apollo_emailer_campaigns_add_contact_ids` and their original mailbox. Confirm screen with the exact names and a required tick; Apollo starts them at step 1. Opt-outs, bounces (`R.bringBackBlock`) and anyone with no mailbox on record can't be picked. Apollo's `skipped_contact_ids` show as failures with the reason (`R.skippedContacts`). Logged as `re-added` with reason "Brought back by Jack" in History; anyone in the check returns to the buckets. The list also shows the finished date, Apollo's reason and Last contacted (`totals.lastTouchKind`). Checks run before v77 have no contact id or mailbox saved for people already out: run the check again to bring them back.
- **Apply**: shows progress while it writes, and anyone already done drops off the list, and anyone Apollo already shows finished or out of this sequence is left as is (nothing written). Take people out of the checked sequence as **Finish** (Apollo stop: steps stop, history stays; the default) or **Remove** (enrollment deleted, needs a confirm tick), choose Keep active / Finish / Remove for each of their other sequences (the person's panel shows every sequence with Active/Paused and step, or Finished), move them,
  re-add anyone removed by mistake. Every write asks first and lists everyone.
- **Skip steps**: a sequence's open tasks grouped by step. Pick a whole step, all overdue, or people one
  by one, then complete that step (only for steps really done; Apollo moves them to the next step and
  can send its automatic email), skip it, or take people out. If a rules check of that sequence is open, its
  removes are tagged and can be picked in one click.
- **History**: every check run, and everyone removed, finished, skipped, completed or re-added, with the
  reason recorded at the time (a typed reason, or the person's own note or rule reason). Searchable.
- **Navigation** is grouped: Clean sequences (Run a check, Review, Apply, Skip steps, History), Calls
  (Follow-ups), Prompts (Prompt library, Sequence Generator), Setup (Rules, Settings,
  Documentation).
- **Prompt library**: pick one of the rep's sequences on the left; the right shows it as its steps in
  order. Calls and LinkedIn are thin rows; each email step is one collapsed row ("Step 2 · Automatic
  email · after 1 hour · 2 variants (A/B) · live since Nov 1 · 1 draft"). Open a step for variant tabs
  A | B, each with its subject, system and user prompt (expand, Copy) and the step's totals on one line
  (Apollo counts per step, not per wording, and the screen says so). **Edit a copy** opens a draft made
  from that exact live wording in a full-panel editor: live on the left (read only), the draft on the
  right, each changed field marked, Working/Ready status, a copy check for Jack's banned and pressure
  words (lines that tell the AI what to avoid are skipped), and it saves as you type. The draft keeps a
  frozen copy of what it started from, so "changed" stays honest after Apollo moves on. A **Drafts (n)**
  tab lists every draft by step with where it came from, what changed, Open / Duplicate / Delete (two
  clicks). "↻ Sync from Apollo" reads every sequence in the Show view (`apollo_emailer_campaigns_show`,
  free, read only). A changed wording never overwrites the old one: it moves to "Used before" with the
  dates it ran, and Compare shows which lines changed.
- **Generator layout (v50)**: setup on the left in four ruled sections (Tune options as labelled rows,
  compact angle cards with the full audience on hover); the generated version on the wider right, with a
  header that stays put while you scroll: what it's aimed at, From, Touch, Length and Close as chips, then
  Edit / Copy all / Push to Apollo / Save as draft. Prompts read in normal type, wrapped.
- **Sequence builder (v54 to v74, removed in v75)**: the beta tab is gone; whole sequences are built in the
  Sequence Generator ("Make it a sequence"). `src/seqbuild.js`, its unit tests and the screen code
  stay in place, unreachable, so the tab can come back if wanted. Saved builder drafts (`seqdraft__<id>`) stay stored
  and untouched; the old screen code in `src/app.js` is unreachable. `CREATE_ENABLED` stays `false`.
- **Apollo credits & call budget (v53)**: `collect.js` refuses known credit tools (`CREDIT_TOOL_RE`) and any
  Apollo tool not in `APOLLO_ALLOWED` (the manifest list). A response carrying an `mcp_credits` spend trips
  `creditTrip`: Apollo reads stop for that check and the app shows a banner. Duplicate lookups reuse a "no
  second record" result for `dupReuseDays` (7) per contact and email. `test/e2e/apollo-budget.js` measures a
  60-person check (about 2 Apollo calls per person on a first check, about 4 in total on a re-check within the
  hour) and fails if a credit tool is ever called.
- **Why & Date bar (v59)**: above the Review list. Why: pick one or more reasons (what put them in this bucket, grouped by `R.whyLabel`, e.g. "Call outcome: Not interested", "Deal: Closed lost", plus call dispositions logged on them, e.g. "Call logged: Wrong number"), then Only these or Hide these. Date: Last touch or Why date, by Last 7/30/90 days, this month, last month, a picked month, or custom dates, then Only this range or Hide this range (`R.dateWindow`, local time). Filters only; no bucket or rule changes. Test: `test/e2e/why-date-filter.js`.
- **Review (v52)**: neutral colours (colour only as small markers); "Take out" is now "Finish"; Finish all N
  shown; each row shows the most recent call disposition (`R.lastDisposition`, No answer included) and, under
  Last touch, the Why date when it differs from the last touch (`whyGap`).
- **Generator (v51)**: Refresh from Apollo beside Start from (read only, 0 credits). Length takes a custom
  word range. Subject sits folded in one line until opened. "Anything else for the AI" is gone: press Edit and
  change the prompt whole, or section by section (each part of the starting prompt and each line of the focus
  block is its own box). **A/B pair**: B copies A and changes exactly one setting (angle, From, Touchpoint,
  Length, close or subject); the output shows A, B, or A vs B (diff plus a copy check on both); Save makes two
  linked drafts (`abPair`, `abVariant`, `abTesting`) shown together in Drafts; the audit logs both. The left
  menu collapses to an icon rail (`«`), remembered per browser.
- **Compare, saved references, layout (v75)**: on a step with a B or C, the A/B/C bar has **Compare**:
  the versions side by side, each with its tone (and who it suits), how it sounds, its delivery, how much
  of A it keeps (`G.sameAs`) and every sentence that differs from A. **Saved references**
  (`src/references.js`, `window.SH_REFERENCES`) are prompts kept to build new ones from; they show as a
  Saved references group in Start from and the paragraph picker, and `promptById` finds them. The first is
  Carly's New Year close out covering ongoing Microsoft support and platforms like Dynamics. **Layout**
  (`layoutPass` in `src/app.js`): a fold arrow on every card, Generator setup section and prompt box,
  resizable prompt boxes, and a draggable split between the Generator's columns (double click resets,
  arrow keys move it), all kept in `localStorage` (`sh-layout-v1`). **Benchmarks** check each step against
  its own Close and Touch (`benchmarkSequence(steps, area, meta)`), so a step set to end on a statement is
  never flagged for having no question. Close outs that add areas name the first email's area once, then
  "as well as" the new ones. **Polish**: on a later step the header chips show that step's own settings, the left
  side reads "Tune the first email" and hides the single-email A/B pair, step settings read "As step 1 (…)",
  and benchmarks list what to look at first with the met ones folded.
- **A/B/C tests and tone (v74)**: per step `vars` {B, C} of {delivery, tone, ov} (`firstVars` for step 1), built by `G.variantOf` over the step's A (`DELIVERIES`, `TONES`, `applyTone`), checked by `G.benchmarkVariant` (keeps at least 75% by `G.sameAs`, changes at least 4 spots). Saved drafts carry `seqVariant`/`seqVarDelivery`/`seqVarTone`/`seqTone`.
- **Per-step settings (v73)**: each later step has `angleIds` (several areas, `stepAngles` in `followOn`) and `set` {sender, touch, timing, length, cta}, applied by `G.adjustStep` on top of `followOn`/`retouchSystem`. Saved as `seqAngleIds`/`seqSettings`. `LATER_OPENS` varies later openings for long sequences.
- **Sequence Generator (v72)**: "Make it a sequence" turns the Generator's version into step 1 and builds each later email from it with `followOn` (`src/generator.js`): the same paragraphs, merge fields and rules, with the touch sentence, focus, open, Mention line, a new assumption (`MATERIAL[...].next` then `.later`) and the close moved on per step. The last step is the close out (statement, no question, rules adjusted). A step's own angle (`stepAngle`) ties back to step 1's area. `retouchSystem` swaps the system prompt's Touchpoint line. State is `S.gen.seq`; "Copy for Apollo" (each prompt copied on its own, ticked) and "Save sequence" (one draft per step, linked by `seqSet`/`seqStep`, plus `seqAngleId`/`seqDirection`). Saving stays in the Generator (`saveGenToLibrary`); `openInGenerator` reopens a draft or a whole saved sequence from the Prompt library (`S.gen.from`), and the next save updates those drafts in place. The Sequence builder uses the same `followOn` for later email steps (`SB.buildStep`). `benchmark` / `benchmarkSequence` define what a build must include; `scripts/benchmark.js` runs every style and is part of `npm test`.
- **Format kept, area reworded in place (v71)**: the Generator never changes the user prompt's structure. `weave` in `src/generator.js` rewrites only the spots that name the area, from `MATERIAL` (worded like the live Dynamics, M365 and Wired Solutions Outbound sequences): the "For this email focus on our reason for reaching out to be around" sentence, the "around" tail of the Mention line, the second paragraph's assumption, and the End with question (or closing statement). Timing adds a few words to those same lines (`TIMING_PLAN` `focus`, `mention`, `ask`); a Touchpoint rewords the call-attempts sentence. A live prompt gets no angle line; old angle lines and focus sentences are cleaned out (`cleanOld`). `emailPlan` is no longer used.
- **Email flow and mock drafts (v69)**: picking Timing or a Touchpoint makes the Generator write the email's order (`emailPlan` in `src/generator.js`): greeting and intro (first touch, or getting back in touch when the starting prompt mentions earlier outreach), the timing as the reason for writing, one problem from the area that fits, and a closing question about that area (`ASKS`) for the timing window. The starting prompt's own flow sentences (`FLOW_RE`) are removed and listed in the Focus check. "Test with mock drafts" sends the filled prompt to Claude (`sample`) for three made-up contacts (`MOCK_CONTACTS`) and scores each email with `scoreDraft` against the settings that were picked; "Compare with the starting prompt" runs the same contacts and checks on the prompt as it is in Apollo. Nothing is saved or sent.
- **Generator focus (v67)**: aiming at an area rebuilds the prompt for it. A `### Topic for this version` block leads the system prompt; the user prompt opens with the area's audience, problems, value and question; starting-prompt sentences that pitch another area are removed (identity lines and "never use" lists always stay; system-prompt rules stay). Areas: Dynamics, M365, CSP/billing, Azure, Google, managed IT, security, backup, automation, and the broad "all of Microsoft" pitch (`AREAS` / `ANGLE_AREAS` in `src/generator.js`; custom angles are placed by their own words, Microsoft partner removes nothing). Fixed templates lose their copy-verbatim lines. The Focus check lists every removal; "Keep every sentence" (`keepBase`) turns it off. New year timing is the reason for reaching out and is tied to the area's value; First touch introduces the sender. "One draft per angle" saves a separate draft per picked angle.
- **Generator**: 1) start from any live prompt, a draft, or blank; 2) aim it at one or more angles (Broad:
  Dynamics 365 any module, Microsoft partner whole ecosystem, M365 ongoing support; Dynamics 365:
  Business Central/ERP, Sales/CRM, F&O; M365/Azure: licensing/CSP, Azure migration, Google to Microsoft,
  Azure apps/Document Intelligence; Wired CIO services: Managed, Co-Managed, Security & compliance,
  Backup & DR, Custom builds & automation); 3) tune length, close, subject, an extra note. It adds one
  delimited "Focus for this version" block to the system prompt and an angle line to the user prompt,
  keeping the starting prompt's own rules; regenerating replaces the block instead of stacking it.
  Several angles make one combined block that tells the AI to lead with the area that best fits each
  person and mention one other at most. 4) Optionally build the user prompt part by part: pick any live
  prompt or draft, click Add on any paragraph (user or system prompt) to take it word for word, then edit,
  reorder or remove parts; the angle line stays on top. The generated version itself also lists the user
  prompt paragraph by paragraph with Edit, Swap (replace it word for word with a paragraph from any live
  prompt or draft) and Remove, plus "+ Paragraph", so it can be tuned before saving. "From" picks the
  sender (Jack, Carly, or Both); Both tells the AI to introduce the sender as `{{sender_first_name}}`,
  which Apollo fills from whichever mailbox sends. No
  AI runs here and nothing is sent anywhere: Apollo's AI writes the email from the prompt. Angles are
  editable (add, edit, remove, restore starters) and saved per user (`prmangles`). Save as draft opens
  it in the editor. Model: `src/generator.js`.
- **Strictly one way, per Jack (2026-12-02): "do not edit anything in apollo at all ever / unless i say
  so / we are only to update the prompts tab here with what is currently in apollo."** Nothing in Prompt
  library or Generator writes to Apollo, both say "0 Apollo credits used", and the browser test fails if
  any write or credit tool is called. Push to Apollo is built in the Generator but switched off (`PUSH_ENABLED = false`):
  it plans a replace or a new A/B variant, logs it to the Generation audit, and writes nothing. Turning it on
  needs `apollo_sequences_update` in the manifest and Jack's OK. Shows and
  syncs only six sequences (`promptSequences` in config): Jacks Dynamics, Carly Dynamics, 11/23/26
  Dynamics Emails, Jack M365, Carly M365, Wired Solutions Outbound (Carly Only). Starts from their 20 prompts copied word for word on
  2026-11-23 (`src/promptSeeds.js`); a stored or deleted seed is never re-added.
- **Who's using it**: asked when the tool opens (Jack or Carly, set in `team` in config), shown bottom
  left with Change. Every History entry and every check records that name. A label for the audit trail,
  not a login: anyone who can open the page can pick either name.
- **Show** (next to each sequence picker): Mine / the other person's / Both, by the sequence's Apollo owner.
  "↻ Refresh" picks up sequences created since the page loaded (also automatic after 10 minutes).
- **Sources** (bottom left) collapses; the choice is remembered.
- **Rules** and **Settings**: every rule with an on/off switch and its settings; sources; call sequences.

## How a check runs (and why it is built this way)

Apollo allows about 400 calls an hour per tool, shared across the whole account (other tools and other
sessions count too). The check is shaped around that:

1. **Snapshot** of the sequence (contacts search, 100 per page), with each person's sequences, stage,
   deals and opt-outs in the same read.
2. **Bulk reads, once per check**: call summaries where someone was reached (Trellus summaries live in
   Apollo call notes), and replies / bounces / unsubscribes / spam blocks across every sequence.
   Saved for 6 hours and reused by resumes and later checks.
3. **People**: one Apollo call per person, returning their longest call plus a count of every outcome.
   Skipped for anyone with no activity on record. Each result is saved and reused until that person's
   Apollo activity changes. Older duplicate contact records are looked up only on lists of 150 or fewer.
   HubSpot contact check alongside (HubSpot contacts are read 100 to a search before the people phase; if that fails, one search per person).
4. **Companies**: Switchboard, Echo, HubSpot company and deals, Outlook mail and calendar, Teams chats (one search per company domain; personal domains per person; Teams has its own lane of 2 apart from Outlook), colleagues'
   calls and stages (rule 18). Every deal (HubSpot, Switchboard, Apollo) is read one by one and shown as Open or
   Closed won / Closed lost with its date: the close date when closed, the date it opened when open (v57). HubSpot's
   expected close date on an open deal is never shown as a close. Buckets don't change on it; Jack decides.
5. **When Apollo's limit hits**: short waits (per-minute) are waited out. A real hourly limit does not
   stop the check: those people are marked as waiting, everything else still runs, the check finishes
   into Review, and the waiting people are rechecked automatically when the limit resets (or with the
   Recheck button).

If no call sequences are picked in Settings, the product's other active call sequences are used for
rules 13 and 14 (shown on the Run a check screen).

## Files

- `src/rules.js`: the rules engine. Pure functions: adapters (raw connector payload to normalized
  shape), the rules, statuses, totals, touchpoints, action planning, CSV.
- `src/collect.js`: connector calls, Apollo rate handling, the per-person and per-company checks, bulk reads.
- `src/app.js`: run orchestration (checkpointed, resumable, rechecks), saved lookups, the screens.
- `src/config.js`: default settings (outcome and stage ids, keyword lists, free domains, budgets). Editable in Settings.
- `src/prompts.js`: the Prompts model. Pure functions: read one sequence's email prompts, fold a sync into
  the history (retire, never overwrite), group into files, steps and A/B variants. `src/promptSeeds.js`: the 2026-11-23 copies.
- `src/demo.js`: made-up example data, shown only when no connector is reachable.
- `followups/`: the Follow-ups tab's source (React + TypeScript, from the Call Follow-ups tool). `npm install`
  then `npm run build:embed` there writes `src/followups.bundle.js` (generated, committed so `node build.js`
  needs no dependencies). `npm test` there runs its own unit and browser suites against its standalone page.
- `test/prompts.test.js`: Prompts model tests (retire not overwrite, renames, failed reads, A/B, seeds).
- `src/generator.js` / `test/generator.test.js`: the Sequence Generator model and its tests (focus block, area rewording, follow-on steps, per-step settings, A/B/C variants and tone, benchmarks).
- `src/references.js`: saved reference prompts listed in Start from.
- `scripts/benchmark.js`: runs every seed and angle through the Generator and checks the house rules; part of `npm test`.
- `src/seqbuild.js` / `test/seqbuild.test.js`: the Sequence builder model (presets, touchpoints, the Apollo payload and its checks). Unreachable since v75 (tab removed); kept with its tests.
- `scripts/sourceFiles.js`: the file list `build.js` embeds for the Documentation zips (every project file, 1:1 with git).
- `test/rules.test.js`: unit tests, one per rule and per source, including the traps. Made-up data only.
- `test/e2e/*.js`: browser tests. Each serves the built page with a fake `window.claude` (made-up data
  only) and drives it in headless Chromium: checks, apply, skip steps, clean by rules, queue, step and
  other-sequence filters, saved lookups, Apollo limits mid-check.

## Commands

```bash
cd sequence-hygiene && npm test
```

```bash
cd sequence-hygiene && npm run e2e
```

```bash
cd sequence-hygiene && npm run build
```

`npm run e2e` builds first and needs Playwright with Chromium (`require("playwright")` must resolve).
`npm run check` runs both test sets. `npm run build` writes `dist/sequence-hygiene.html`, which is what
gets published.

## Publishing

Republish `dist/sequence-hygiene.html` to the same Artifact URL, always with the full capabilities set:

- `mcp` with these servers and tools:
  - Apollo.io: apollo_emailer_campaigns_search, apollo_contacts_search, apollo_phone_calls_search,
    apollo_emailer_messages_search, apollo_emailer_campaigns_remove_or_stop_contact_ids,
    apollo_emailer_campaigns_add_contact_ids, apollo_tasks_search, apollo_tasks_skip, apollo_tasks_complete, apollo_users_search,
    apollo_emailer_campaigns_show, apollo_users_api_profile, apollo_contacts_activity_history
  - HubSpot: search_crm_objects
  - Echo MCP: search_meetings
  - WiredCIO Switchboard: get_company
  - Microsoft 365: outlook_email_search, outlook_calendar_search, chat_message_search, outlook_create_draft,
    get_granted_scopes
  - Trellus: trellus_get_session, trellus_bootstrap
- `db: {}`, `user: {}`, `downloads: true`, `sample: {}` (Follow-ups drafts with Claude)

The Follow-ups tools are listed in `FOLLOWUPS_MANIFEST` in `src/collect.js`.

Leaving any of these out of a republish silently removes it.

No prospect data belongs in this folder.

### Inferred readings and Recheck finished (v78)
A finish that rests only on an inferred reading (a call summary, or a 2 to 4 minute no-note call, or a colleague's summary spread to the company) goes to REVIEW marked "Check before finishing" (`inferredFinish: "review"` in config.js; Settings, rule 2, can switch it to "finish"). Summary sentences that say something did not happen are set aside (`NEGATED_RE`, `OTHER_PERSON_RE` in rules.js), Wrong number never reads the summary, and bounces, verifications and no-reply senders count as auto-replies (`SYSTEM_SENDER_RE`). The Finished or out list has a Recheck column: today's rules rerun over everyone this tool finished (Holds up / Check / Wouldn't finish today, with the evidence date), with Only ones to recheck, Newest evidence first and Pick all to recheck feeding Bring back.

