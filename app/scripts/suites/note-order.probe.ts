// A note is dated by its FILE, and the timeline is ordered by that date.
//
// Per Jack 2026-12-04: "lets properly store and make sure previous notes go
// into effect to build off the oldest file we have back in the 40s from
// titles". Going back through the old archive means uploading a 2025 file
// TODAY — so a note stamped with the upload moment lands on top of a 2026
// note and reads as current. Both halves are checked here: the stamp, and
// the ordering that stamp has to drive.
import { combineNotes, noteSegments, noteWithPrevious } from "../../src/lib/leadStore";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d = "") => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log(`  FAIL ${n}${d ? " — " + d : ""}`); } };

const NEW = "▲ Wants Dynamics 365 Business Central (40 users).";
const OLD = "▲ Wants Microsoft 365 E3 for 25 users.";

/* ---------- the defect: back-filling an old file on top of a new note ---- */
// Nov 2026 note already stored; then Sheet 45 (Oct 2025) is uploaded today.
const after = combineNotes(`2026-11-17 · ${NEW}`, OLD, "2025-10-15");
const segs = noteSegments(after);
ok("the older file's note goes UNDERNEATH, not on top",
  segs[0].text.includes("Business Central"), segs.map((s) => `${s.date}|${s.text.slice(0, 28)}`).join("  ·  "));
ok("  ...and it is still kept, not dropped", segs.length === 2 && segs[1].text.includes("E3"));
ok("  ...dated by its own file, not by today", segs[1].date === "2025-10-15", segs[1].date);
ok("  ...and the newest keeps the newest date", segs[0].date === "2026-11-17");
ok("so the reader sees the RECENT note as current",
  /Business Central/.test(noteWithPrevious(after).split("Previous note")[0]));
ok("  ...and the old one as the previous note",
  /Previous note \([^)]*\): .*E3/.test(noteWithPrevious(after)), noteWithPrevious(after));

/* ---------- the normal direction still works ---------------------------- */
const fwd = noteSegments(combineNotes(`2025-10-15 · ${OLD}`, NEW, "2026-11-17"));
ok("a NEWER file still lands on top", fwd[0].text.includes("Business Central") && fwd[0].date === "2026-11-17");
ok("  ...with the older underneath", fwd[1].date === "2025-10-15");

/* ---------- a first note is dated by its file too ----------------------- */
ok("a lead's first note carries its file's date",
  noteSegments(combineNotes("", OLD, "2025-10-15"))[0].date === "2025-10-15");

/* ---------- same day is one sitting ------------------------------------- */
const same = noteSegments(combineNotes(`2026-11-17 · ${OLD}`, NEW, "2026-11-17"));
ok("two notes on the same day keep the incoming one newest",
  same[0].text.includes("Business Central"), same.map((s) => s.text.slice(0, 24)).join(" | "));

/* ---------- the ask belongs to whichever note is current ---------------- */
const ASK = "▲ Wants Azure Document Intelligence. Ask how Azure is managed today, internal IT or an external partner, and where the pain is.";
const olderArrives = combineNotes(`2026-11-17 · ${ASK}`, OLD, "2025-10-15");
ok("the CURRENT note keeps its ask even when an older note arrives after it",
  /Ask how Azure is managed/.test(noteSegments(olderArrives)[0].text), noteSegments(olderArrives)[0].text.slice(0, 80));
const newerArrives = combineNotes(`2025-10-15 · ${ASK}`, NEW, "2026-11-17");
ok("  ...and an note that stops being current loses it",
  !/Ask how Azure is managed/.test(noteSegments(newerArrives)[1]?.text || ""), noteSegments(newerArrives)[1]?.text);

/* ---------- an undated legacy segment sorts oldest ---------------------- */
const legacy = noteSegments(combineNotes(OLD, NEW, "2026-11-17"));
ok("an undated note written before dating existed sorts oldest",
  legacy[0].date === "2026-11-17" && legacy[legacy.length - 1].date === "",
  legacy.map((s) => `${s.date || "(none)"}`).join(" , "));
ok("  ...rather than being treated as current", legacy[0].text.includes("Business Central"));

/* ---------- rules that must NOT have changed ---------------------------- */
const NOSIG = "▼ No Dynamics, M365, Azure or licensing signal.";
ok("a no-signal line still never outranks a real note",
  combineNotes(`2026-11-17 · ${NEW}`, NOSIG, "2026-12-01") === `2026-11-17 · ${NEW}`);
ok("  ...even arriving on a LATER file", !/No Dynamics/.test(combineNotes(`2025-10-15 · ${NEW}`, NOSIG, "2026-12-01")));
ok("a lead whose notes are all no-signal keeps them",
  /No Dynamics/.test(combineNotes(`2025-10-15 · ${NOSIG}`, NOSIG, "2026-11-17")));
ok("the same note on two files still merges as one",
  noteSegments(combineNotes(`2026-11-17 · ${NEW}`, NEW, "2025-10-15")).length === 1);
ok("  ...and a thinner copy of it does not stack",
  noteSegments(combineNotes(`2026-11-17 · ${NEW}`, "Wants Dynamics 365 Business Central", "2025-10-15")).length === 1);
ok("nothing incoming leaves the note alone", combineNotes(`2026-11-17 · ${NEW}`, "", "2025-10-15") === `2026-11-17 · ${NEW}`);

/* ---------- three files, out of order ----------------------------------- */
// Uploaded newest first, then the archive backwards — the real backfill.
let n = combineNotes("", "▲ Nov note.", "2026-11-17");
n = combineNotes(n, "▲ Sheet 60 note.", "2026-01-20");
n = combineNotes(n, "▲ Sheet 45 note.", "2025-10-15");
const three = noteSegments(n);
ok("three files uploaded backwards still read newest to oldest",
  three.map((s) => s.date).join(",") === "2026-11-17,2026-01-20,2025-10-15", three.map((s) => s.date).join(","));
ok("  ...with the newest still the one a rep reads first", three[0].text.includes("Nov note"));

console.log(`\n${pass}/${pass + fail} checks passed`);
if (fail) process.exit(1);
