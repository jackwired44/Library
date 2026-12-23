// What "Refresh notes" on a list actually does to a lead seen several times.
//
// Per Jack 2026-12-23, after refreshing his April / June / July Dynamics
// lists: does the newest note stay on top, does an outdated note get
// today's style, and what reaches the download when one prospect has three
// notes from three months?
//
// Answered by running the real refresh over a real multi-note lead rather
// than by reading the code, because the answer turns on which segment
// withRefreshedScan rewrites and what noteWithPrevious carries out.
import { noteSegments, noteWithPrevious, combineNotes, NOTE_SEP } from "../../src/lib/leadStore";
import type { StoredLead } from "../../src/lib/leadStore";
import { currentMainScan, withRefreshedScan } from "../../src/lib/noteRefresh";
import { DEFAULT_RULE_OVERRIDES } from "../../src/lib/detection";
import type { RawNotes, RawRowRecord } from "../../src/lib/rawNotes";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d = "") => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log(`  FAIL ${n}${d ? " — " + d : ""}`); } };

/* A prospect seen three times: April, June, July. Every note is in an
   OUTDATED style — the old "· 25 seats · partner: X" shape, with a score
   in the mark, which the engine stopped writing in November. */
const APRIL = "(61) \u25B2 Dynamics 365 Business Central \u00b7 25 seats \u00b7 partner: Encore";
const JUNE  = "(58) \u25B2 Dynamics 365 Business Central \u00b7 30 seats \u00b7 wants a partner";
const JULY  = "(64) \u25B2 Dynamics 365 Business Central \u00b7 40 seats \u00b7 partner: Encore \u00b7 budget approved";

const stored = [
  `2026-07-14 · ${JULY}`,
  `2026-06-02 · ${JUNE}`,
  `2026-04-09 · ${APRIL}`,
].join(NOTE_SEP);

const raw: RawNotes = {
  key: "ada@acmefoods.com",
  segments: [{
    at: "2026-07-14T12:00:00.000Z", file: "Book7-14.csv",
    text: "Looking at Dynamics 365 Business Central for 40 users, budget approved for this year, and want a partner to run it.",
  }],
  rows: [{
    at: "2026-07-14T12:00:00.000Z", file: "Book7-14.csv",
    fields: {
      Company: "Acme Foods", "Full Name": "Ada Brant", Title: "IT Director",
      Email: "ada@acmefoods.com", Comments: "",
    },
  }],
};

const lead: StoredLead = {
  key: "ada@acmefoods.com", contact: "Ada Brant", company: "Acme Foods",
  email: "ada@acmefoods.com", title: "IT Director", notes: stored,
  tier: "Strong Signal", score: 64, productArea: "Dynamics 365",
  source: "main", sourceFiles: ["Book4-09.csv", "Book6-02.csv", "Book7-14.csv"],
  firstSeenAt: "2026-04-09T12:00:00.000Z", lastSeenAt: "2026-07-14T12:00:00.000Z",
} as unknown as StoredLead;

/* ───────────────────────────── 1. order ─────────────────────────────── */
const segsBefore = noteSegments(lead.notes);
ok("three notes are stored", segsBefore.length === 3, String(segsBefore.length));
ok("the NEWEST is first, oldest last",
  segsBefore[0].date === "2026-07-14" && segsBefore[2].date === "2026-04-09",
  segsBefore.map((s) => s.date).join(" > "));
// Jack asked for "the order of april to now". It runs the other way: the
// note a rep reads first is the most recent one.
ok("so the timeline reads now -> April, not April -> now",
  segsBefore[0].date > segsBefore[1].date && segsBefore[1].date > segsBefore[2].date);

/* ─────────────────────── 2. what the refresh rewrites ───────────────── */
const scan = currentMainScan(raw, DEFAULT_RULE_OVERRIDES);
ok("the saved CSV row re-scans", !!scan, "no scan from the stored row");
const after = withRefreshedScan(lead, scan!);
const segsAfter = noteSegments(after.notes);

ok("still three notes, none lost", segsAfter.length === 3, String(segsAfter.length));
ok("the dates are untouched",
  segsAfter.map((s) => s.date).join(",") === "2026-07-14,2026-06-02,2026-04-09",
  segsAfter.map((s) => s.date).join(","));

ok("the NEWEST note is rewritten in today's style",
  segsAfter[0].text !== JULY && /Wants/i.test(segsAfter[0].text),
  segsAfter[0].text);
ok("  ...and today's style carries no score in the mark",
  !/^\(\d+\)/.test(segsAfter[0].text), segsAfter[0].text);

// THE ANSWER TO HIS QUESTION. Only segment 0 is touched.
ok("the June note keeps its OLD wording, verbatim", segsAfter[1].text === JUNE, segsAfter[1].text);
ok("the April note keeps its OLD wording, verbatim", segsAfter[2].text === APRIL, segsAfter[2].text);

/* ───────────────── 3. what actually reaches the download ────────────── */
const exported = noteWithPrevious(after.notes);
ok("the download leads with the refreshed newest note",
  exported.startsWith(segsAfter[0].text), exported.slice(0, 120));
ok("  ...and carries ONE previous note, the June one",
  /Previous note \(6\/2/.test(exported), exported.slice(0, 260));
// The second real finding: a third note never leaves the platform.
ok("  ...and the April note is NOT in the download at all",
  !exported.includes("25 seats"), exported.slice(0, 300));
ok("  ...so a 3-note lead exports 2 of its 3 notes",
  (exported.match(/Previous note \(/g) || []).length === 1, exported);

/* ─────────── 4. a lead whose ONLY note is old refreshes fully ───────── */
{
  const oldOnly: StoredLead = { ...lead, notes: `2026-04-09 · ${APRIL}` };
  const got = withRefreshedScan(oldOnly, scan!);
  const s = noteSegments(got.notes);
  ok("a single outdated note IS rewritten in today's style",
    s.length === 1 && s[0].text !== APRIL && /Wants/i.test(s[0].text), s[0]?.text);
  ok("  ...keeping its original April date", s[0].date === "2026-04-09", s[0].date);
}

/* ───────── 5. a newer note arriving later still sorts to the top ─────── */
{
  const merged = combineNotes(lead.notes, "\u25B2 Wants Dynamics 365 Business Central (60 users).", "2026-12-20T12:00:00.000Z");
  const s = noteSegments(merged);
  ok("a December note lands on top of the July one", s[0].date === "2026-12-20", s.map((x) => x.date).join(" > "));
  ok("  ...and the older ones keep their order below it",
    s[1].date === "2026-07-14" && s[2].date === "2026-06-02", s.map((x) => x.date).join(" > "));
}

/* ───────── 6. back-filling an OLD file does not demote the newest ────── */
{
  const merged = combineNotes(lead.notes, "\u25B2 Wants Dynamics 365 Business Central (12 users).", "2026-05-01T12:00:00.000Z");
  const s = noteSegments(merged);
  ok("a back-filled May note slots between June and April, not on top",
    s[0].date === "2026-07-14" && s[2].date === "2026-05-01" && s[3].date === "2026-04-09",
    s.map((x) => x.date).join(" > "));
}

console.log(`\nnote-timeline: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
