// Downloads must carry the last name.
// Per Jack (2026-11-30): "alot of the downloads from here are missing to
// bring over last names" … "atleast half do this."
//
// Measured first: every LIVE path already splits correctly on both real
// November files (0-1% missing, all genuinely one-word source names). The
// rows at fault are stored ExportRow snapshots written before the
// 2026-11-09 split fix, when buildExportRow put the whole name in First
// Name. Lead Lists and the Lead Library hold them frozen and still
// download them in that shape today.
//
// Repaired once in toCSV, the single chokepoint every download passes
// through, rather than at the six emit sites. Nothing stored is rewritten.
import { toCSV } from "../../src/lib/csv";
import { EXPORT_LABELS, splitFullName } from "../../src/lib/detection";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d = "") => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log(`  FAIL ${n}${d ? " — " + d : ""}`); } };

const row = (first: string, last: string, extra: Record<string, unknown> = {}) => ({
  "First Name": first, "Last Name": last, Title: "VP", "Company Name": "Acme", Email: "a@acme.com",
  "Work Direct Phone": "", "Mobile Phone": "", "Number of Employees": "", "Product Area": "", Notes: "n", ...extra,
});
// The CSV's data lines, each split on the first two commas only.
const names = (csv: string) => csv.split("\n").slice(1).filter(Boolean).map((l) => {
  const m = /^("(?:[^"]|"")*"|[^,]*),("(?:[^"]|"")*"|[^,]*),/.exec(l);
  const un = (s: string) => (s.startsWith('"') ? s.slice(1, -1).replace(/""/g, '"') : s);
  return [un(m![1]), un(m![2])];
});

// --- the legacy shape, which is the whole bug -----------------------------
let out = names(toCSV([row("Adriana Urista-Firsich", "")], EXPORT_LABELS));
ok("a stored row with the whole name in First Name downloads split", out[0][0] === "Adriana" && out[0][1] === "Urista-Firsich", JSON.stringify(out[0]));

out = names(toCSV([row("Mary Anne Van Der Berg", "")], EXPORT_LABELS));
ok("everything after the first word is the last name", out[0][0] === "Mary" && out[0][1] === "Anne Van Der Berg", JSON.stringify(out[0]));

// 2026-11-30, same day: re-pointed from "the comma form reads last, first".
// That was my own assumption, not a decision of Jack's, and it is wrong for
// his data. Of the 22 distinct comma names across his two real November
// files, 8 are "First, Last" — every one confirmed against the email
// address — 13 are a professional credential, and NOT ONE is "Last, First".
out = names(toCSV([row("Rocky, Wall", "")], EXPORT_LABELS));
ok("the comma form reads first, last", out[0][0] === "Rocky" && out[0][1] === "Wall", JSON.stringify(out[0]));

out = names(toCSV([row("Melanie Hicks, RN", "")], EXPORT_LABELS));
ok("a professional credential is dropped, not made the surname", out[0][0] === "Melanie" && out[0][1] === "Hicks", JSON.stringify(out[0]));

out = names(toCSV([row("Mohammad Tariq Fareed, MD, FAAFP", "")], EXPORT_LABELS));
ok("two credentials are both dropped", out[0][0] === "Mohammad" && out[0][1] === "Tariq Fareed", JSON.stringify(out[0]));

out = names(toCSV([row("Mike Mays,", "")], EXPORT_LABELS));
ok("a trailing bare comma is dropped", out[0][0] === "Mike" && out[0][1] === "Mays", JSON.stringify(out[0]));

out = names(toCSV([row("Dana Lee, Jr.", "")], EXPORT_LABELS));
ok("a suffix stays with the last name", out[0][0] === "Dana" && out[0][1] === "Lee Jr.", JSON.stringify(out[0]));

// --- what must NOT be touched ---------------------------------------------
out = names(toCSV([row("Vinod", "")], EXPORT_LABELS));
ok("a genuine one-word name is left exactly as it is", out[0][0] === "Vinod" && out[0][1] === "", JSON.stringify(out[0]));

out = names(toCSV([row("Mary Anne", "Lee")], EXPORT_LABELS));
ok("a row that already has a last name is never re-split", out[0][0] === "Mary Anne" && out[0][1] === "Lee", JSON.stringify(out[0]));

out = names(toCSV([row("Dana Lee", "   ")], EXPORT_LABELS));
ok("a whitespace-only last name counts as blank", out[0][0] === "Dana" && out[0][1] === "Lee", JSON.stringify(out[0]));

// A sheet without both name columns must pass through untouched — the
// status, comparison and verifier exports all have their own shapes.
const other = ["Company Name", "First Name", "Notes"] as const;
const csvOther = toCSV([{ "Company Name": "Acme", "First Name": "Dana Lee", Notes: "n" }], other);
ok("a sheet with no Last Name column is untouched", csvOther.includes("Dana Lee"), csvOther);

// --- it agrees with the live path -----------------------------------------
for (const whole of ["Adriana Urista-Firsich", "Rocky, Wall", "Dana Lee, Jr.", "Melanie Hicks, RN", "Mary Anne Van Der Berg", "Vinod"]) {
  const [f, l] = splitFullName(whole);
  const got = names(toCSV([row(whole, "")], EXPORT_LABELS))[0];
  ok(`"${whole}" splits the same way a live scan does`, got[0] === f && got[1] === l, `${JSON.stringify(got)} vs ${JSON.stringify([f, l])}`);
}

// --- the rest of the row is unharmed --------------------------------------
const full = toCSV([row("Dana Lee", "")], EXPORT_LABELS);
ok("every column is still written", full.split("\n")[0].trim() === EXPORT_LABELS.join(","), full.split("\n")[0]);
ok("the other fields come through", full.includes("a@acme.com") && full.includes("Acme") && full.includes("VP"));

// Mixed rows: only the legacy-shaped one moves.
out = names(toCSV([row("Dana Lee", ""), row("Sam", "Ortiz"), row("Vinod", "")], EXPORT_LABELS));
ok("in a mixed sheet only the legacy row moves", JSON.stringify(out) === JSON.stringify([["Dana", "Lee"], ["Sam", "Ortiz"], ["Vinod", ""]]), JSON.stringify(out));

console.log(`\nlast-names: ${pass} / ${pass + fail}`);
if (fail) process.exit(1);
