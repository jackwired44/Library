# Sequence Hygiene

A standalone tool, separate from the Lead Scanner app in this repo. Pick an Apollo sequence (or queue
several) and it checks every live contact in it, person and company, against Apollo, HubSpot, Echo,
Switchboard and Outlook. Each contact lands in REMOVE / REVIEW / KEEP / CONFLICTS with the reason, you
decide Remove or Keep, and nothing is written back to Apollo until you confirm a list naming every
affected contact.

It runs as a private claude.ai Artifact (published at the link in your Artifacts gallery, "Sequence
Hygiene"). Every call goes through the viewer's own claude.ai connectors (the Artifact `mcp`
capability), so the tool holds no credentials. Run state, decisions and saved lookups live in the
Artifact's database under the viewer's private path.

## Screens

- **Run a check**: pick a sequence, or add several to the queue. Only people still active or paused in
  the sequence are checked; anyone already finished is skipped.
- **Review**: buckets, reasons, per-person detail with every touchpoint. Filters: status, rule, source,
  step in this sequence, other sequences (active in another now / been in another before / never),
  last-touch dates. One-click Remove/Keep, bulk actions. Status is the tool's own reading: the furthest
  contact found across every source, not a HubSpot or Apollo field.
- **Apply**: shows progress while it writes, and anyone already done drops off the list. Stop or remove people in the checked sequence, finish them in other sequences, move them,
  re-add anyone removed by mistake. Every write asks first and lists everyone.
- **Skip steps**: a sequence's open tasks grouped by step. Pick a whole step, all overdue, or people one
  by one, then complete that step (only for steps really done; Apollo moves them to the next step and
  can send its automatic email), skip it, or take people out. If a rules check of that sequence is open, its
  removes are tagged and can be picked in one click.
- **History**: every check run, and everyone removed, finished, skipped, completed or re-added, with the
  reason recorded at the time (a typed reason, or the person's own note or rule reason). Searchable.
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
   HubSpot contact check alongside.
4. **Companies**: Switchboard, Echo, HubSpot company and deals, Outlook mail and calendar, colleagues'
   calls and stages (rule 18).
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
- `src/demo.js`: made-up example data, shown only when no connector is reachable.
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
    apollo_emailer_campaigns_add_contact_ids, apollo_tasks_search, apollo_tasks_skip, apollo_tasks_complete, apollo_users_search
  - HubSpot: search_crm_objects
  - Echo MCP: search_meetings
  - WiredCIO Switchboard: get_company
  - WiredCIO PSA: whoami
  - Microsoft 365: outlook_email_search, outlook_calendar_search
- `db: {}`, `user: {}`, `downloads: true`

Leaving any of these out of a republish silently removes it.

No prospect data belongs in this folder.
