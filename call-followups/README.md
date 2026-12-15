# Call Follow-ups

A standalone tool, separate from the Wired CIO Lead Scanner (which is
archived). Pick a rep, one or more call dispositions (default **Info Requested**) and
a day or date range, pull every matching Apollo call, open the Trellus
recording if needed, and click **Draft** to get the follow-up email written
from what was said on the call. **Create Outlook draft** puts it in your
Outlook Drafts folder. It never sends.

## Dispositions

The Dispositions picker lists every call disposition set up in your Apollo
account, read live from Apollo (0 credits) the first time you open it and
refreshed on every pull, so a disposition added in Apollo shows up without
a code change. Tick as many as you want; nothing ticked means any
disposition. They're grouped the way calls actually go: **Reached them**
(Meeting Booked, Call Back Scheduled, Info Requested, Qualified, Not
interested, Do Not Contact), **Didn't reach them** (Gatekeeper, Left
Voicemail, No Answer, Wrong Number) and **Other** (No Disposition, plus
anything a new name doesn't match). Grouping is by name; ids are Apollo's.

## Where the call content comes from

**The full Trellus transcript is the only call source.** Jack: "this should
read and summarize the actual call not just the summary." The Trellus AI
summary that Trellus writes into the Apollo call note is never shown,
never sent to Claude and never used by the template. Each source has one
job:

- **Trellus**: the raw transcript, rebuilt from `turnData` as
  `[mm:ss] PROSPECT: …` / `[mm:ss] REP: …`, plus Trellus's disposition.
- **Apollo**: the call, the disposition, and the contact (name, company,
  email, title). Never the note text.
- **Outlook**: whether we've emailed them before, and whether a follow-up
  already went out. Only Outlook emails count as sent follow-ups.

Opening a call pulls its transcript. If Trellus has none, or the prospect
never spoke (voicemail, no answer), nothing is drafted from the call: it
becomes a **cold email** instead. Your own pasted notes or a pasted
transcript still work and are used first. Claude is asked to return the 3
to 5 transcript lines that drove the email, word for word with timestamps,
shown under the body. Without Claude a transcript can't be drafted, so the
panel says so instead of falling back to anything.

**Follow-up or cold email.** The draft panel's Email switch: *From the
call* (follow-up when the prospect spoke, cold when they didn't), *Follow-up*,
or *Cold email*, for any disposition. Jack: "some of these i have not spoken
with the prospect … and want to click info requested or the disposition i
choose so i can try and reach them." The cold prompt never claims they
asked for anything. When Outlook shows an earlier email to them, it's
written as a second touch.

**Ending.** *From the call* (confirm a date if they gave one, else open
ended), *Open ended* (reach out if it's worth talking through, or send a
better time to call), *Confirm the date* (restates the agreed date, never
invents one).

**Three ways in.** Refresh today, a date range (Pull calls), or one call
at a time: paste a Trellus link in "Just off a call?" and press Draft. It
pulls that call's transcript, takes who it was with from Trellus (name,
company, email when Trellus has them), and drafts straight away. A link for
a call already pulled opens that row. The To field is editable when there's
no email on file.

**Contacted column.** Two lines per lead: the Outlook follow-up ("Followed
up" after the call, "Emailed before call" for an earlier email, or "No
follow-up in Outlook"), and Apollo sequence cold emails with the count and
last date. Sequence emails never count as a follow-up.

**Newest call wins.** A contact's newest call decides, whatever its
disposition and even past the range end. An older call for the same
person is marked superseded and drops off "Owe an email" (Derrick: Info
Requested yesterday, DQ today, used to show yesterday's call).

**Switchboard.** Switchboard holds Trellus call recaps under Prospecting,
but its connector only exposes them nested under a deal (`get_deal` →
`cold_calls`), with no lookup by call, contact or date. Leads without a
deal have nothing there. It would work as a source once the connector
gets a cold-call lookup tool returning the transcript.

## The email

Always this structure, in plain text, 60 to 120 words:

1. `Hi {First}, following up after our call.`
2. A high-level recap of what you talked about.
3. What you agreed to as next steps, only what's in the call notes.
4. `If any questions come up in the meantime, feel free to reach out.`

Lowercase 2 to 5 word subject, no links, no em dashes or exclamation
points, and Jack's banned-word list is checked after writing (one automatic
rewrite if anything slips). Drafted by Claude on the viewer's own account
through the Artifact `sample` capability. Without it, a labeled
**Template draft** fills the same structure from the call notes.

## Runtime capabilities (restate ALL of them on every publish)

- `mcp`: Apollo.io `apollo_phone_calls_search`, `apollo_users_api_profile`,
  `apollo_users_search`, `apollo_contacts_activity_history`; Microsoft 365
  `outlook_create_draft`, `outlook_email_search`, `get_granted_scopes`;
  Trellus `trellus_get_session`, `trellus_bootstrap`. No send tool, ever.
  `get_granted_scopes` and `trellus_bootstrap` are the connection agent's
  health probes.
- `sample`: Claude drafting.
- `db` + `user`: statuses, drafts and pasted notes saved under the
  viewer's private path, so they follow you across devices. Outside a
  claude.ai viewer the page falls back to this browser's IndexedDB.

Apollo's call search has no outcome or date filter, so the page reads
newest-first and stops at the first page older than the range start
(capped at 60 pages, with a warning if hit). Call reads cost 0 credits.

## Quick Follow-up page

A second build of the same code: one box, paste the Trellus link, press
Draft (or Enter). Same draft panel, same transcript-only rules, same saved
prompts and per-user storage as the full tool. `npm run build:quick`
writes `dist-quick/index.html`, published as its own Artifact. Test:
`node scripts/quick/quick-ui.cjs` against `vite preview --outDir dist-quick
--port 4175`. Capabilities: Apollo.io `apollo_users_api_profile` (sign-in
check), Microsoft 365 `outlook_create_draft` and `get_granted_scopes`,
Trellus `trellus_get_session` and `trellus_bootstrap`, plus `sample`, `db`
and `user`.

## Connection agent

Bottom left. On open and every 5 minutes it makes one real, read-only call
to each connector (Apollo `apollo_users_api_profile`, Microsoft 365
`get_granted_scopes` checking Mail.Read and Mail.ReadWrite, Trellus
`trellus_bootstrap`) and shows Healthy / Broken / Not set up with the
response time, the error, and the exact fix. A light listing check runs
every minute in between. Click the header to expand details; "Run check"
reruns it now. Trellus must be added in claude.ai (Settings, Connectors,
Add custom connector, `https://mcp.trellus.ai/rpt/mcp`, named Trellus);
`claude mcp add` only registers it in a local Claude Code.

## Access

No sign-in screen, per Jack. The artifact is private to the owner's
claude.ai account, and that login is the access control. Anyone it is
shared with from the page's Share menu can open it, so share deliberately.

**Carly Parks uses it too (per Jack).** Each person's follow-ups, drafts,
Sent history and edited prompt live under their own private db path
(`data/users/<their id>`), invisible to everyone else, Jack included, and
vice versa. For Carly to save anything she needs to be shared at
**Contributor** (or Editor) from the Share menu, not view-only, and have
her own Apollo and Microsoft 365 connectors connected in claude.ai. Her
Apollo, Outlook and Claude calls all run as her. "Me" in the Rep picker is
whoever is signed in; drafts sign off with the caller's first name.

## Develop and test

```
npm install
npm run dev
npm test          # builds, runs both suites
```

`scripts/suites/followups.cjs` is the unit suite (note parsing, local-day
date ranges, call selection, one row per contact, sticky merge, banned
words, email structure). `followups-ui.cjs` drives the built page in
Chromium with Apollo, Outlook and Claude mocked in the shapes observed
from the live connectors. It needs Playwright resolvable from this folder.

## Sent tracking and email history

- **Sent** on a row records the send (time + subject), drops it from the
  queue, and becomes that contact's last email touchpoint. Undo for 8s.
- After every pull (and on **Check emails**) the page reads, per contact,
  Apollo's activity history (emails anyone on the team sent from Apollo,
  Carly included) and the viewer's own Outlook (emails to their address).
  Another rep's Outlook mailbox is not visible from this connector.
  An email found AFTER the call marks the follow-up sent automatically
  ("Found in Outlook/Apollo" in the sent log). Read only.
- Carly Parks is pinned in the Rep picker; the full rep list loads on open.

## Editable prompt

**✎ Prompt** edits the writing instructions (structure, style, example),
with `{{placeholders}}` filled per call. Saved to the viewer's private db
path (`setting_writing_instructions`). The rules Jack made non-negotiable
(no dashes, no user counts, never mention notes/Apollo, banned words) are
`ALWAYS_RULES` and are appended to every prompt regardless of edits.

## Trellus transcripts

**Live path: Trellus's official connector** (`https://mcp.trellus.ai/rpt/mcp`,
OAuth with each person's own Trellus sign-in, `rpt:read`). Each person adds
it in claude.ai, Settings, Connectors, named exactly **Trellus**. Opening a
call's draft calls `trellus_get_session` with the id from the Apollo
recording link (phone numbers redacted), saves the transcript on the row,
drafts from it, and shows Apollo's disposition beside Trellus's (Match or
Different). Pasted notes still win. `lib/trellus.ts` reads the record in
camelCase or snake_case, from the payload, structured content or JSON text,
because the connector's exact wrapping had not been observed from a viewer
when this shipped. `trellus-connector/` in this repo is a self-hosted
fallback that is no longer needed.

Older notes:

Apollo holds none. The Trellus Call Data API does: the id in the
`app.trellus.ai/transcripts?id=` link Apollo stores IS the Trellus
`session_id`; `GET https://rpt-2.trellus.ai/session` with `x-session-id`
and `x-proto-as-json: true` returns `turnData.texts/isCustomers/starts`.
Verified live. The published page can't call it (no Trellus connector), so
in the page the transcript is still pasted.

## Follow-up board

**Board** tab: everyone emailed (Sent button, or found in Outlook/Apollo)
plus anyone added by hand (**+ Add to board**), one card per person, in
four columns: Emailed, waiting · Next touch set · They replied · Closed.
Drag a card or use its menu to move it. Each card has a next-touch date
(red **Due** when today or past), a note, and the last email. Hand-added
people never appear in the call queue and can be removed. Same private
per-person storage as the queue.
