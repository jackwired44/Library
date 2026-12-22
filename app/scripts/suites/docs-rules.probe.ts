// The Documentation tab's rule list cannot fall behind the engine.
//
// Per Jack 2026-12-22: "add rules and a documentation tab fully built here".
// CLAUDE.md's own rule for that page is that prose restating a constant is a
// bug, so the Bad Lead half renders BAD_LEAD_RULES rather than a retyped
// copy. This is the other half of that promise: every reason the engine can
// actually put on a lead has to be one the page documents.
//
// It works by SCANNING real rows through the real engine, not by reading the
// source, so a rule added to getDQReasons and not to BAD_LEAD_RULES fails
// here rather than quietly going undocumented.
import { scanParsedFiles, BAD_LEAD_RULES, RETIRED_DQ_LABELS, ACTIVE_DQ_LABELS, QUALIFY_THRESHOLD } from "../../src/lib/detection";
import { parseCSVText } from "../../src/lib/csv";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d = "") => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log(`  FAIL ${n}${d ? " — " + d : ""}`); } };

const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
const scan = (rows: [string, string, string, string][]) => {
  const csv = ["Company,Full Name,Email,Comments"]
    .concat(rows.map((r) => r.map(q).join(","))).join("\n");
  return scanParsedFiles([parseCSVText("Book12-22.csv", csv)]);
};

/* Every live rule, each with a row written to trip exactly it. */
const CASES: { label: string; row: [string, string, string, string] }[] = [
  { label: "Purchase already made or in progress",
    row: ["Acme Foods", "Ada Brant", "ada@acmefoods.com", "Wants Dynamics 365 Business Central for 40 users. The purchase is pending because the admin assistant has the payment card."] },
  { label: "One-person company or under 5",
    row: ["Dale Consulting", "Cara Dale", "cara@daleconsulting.com", "We are a 3 person company, looking at Dynamics 365 Business Central."] },
  { label: "Not interested / explicit rejection",
    row: ["Bridge Co", "Ben Cole", "ben@bridgeco.com", "Wants Dynamics 365 Business Central for 60 users. Please unsubscribe me from all further contact."] },
  { label: "Competitor / IT services company",
    row: ["Northwind Managed Services", "Dana Reed", "dana@northwindms.com", "Wants Dynamics 365 Business Central for 50 users."] },
  { label: "Vendor or known partner, not a prospect",
    row: ["Velosio", "Evan Shaw", "evan@velosio.com", "Wants Dynamics 365 Business Central for 50 users."] },
];

const documented = new Set(BAD_LEAD_RULES.map((r) => r.label));
const seen = new Set<string>();

for (const c of CASES) {
  const { results } = scan([c.row]);
  const row = results[0];
  ok(`"${c.label}" still fires`, !!row && row.dqReasons.includes(c.label),
    row ? row.dqReasons.join(" | ") || "(no reasons)" : "(no row at all)");
  if (row) for (const r of row.dqReasons) seen.add(r);
  ok(`  ...and lands in Bad Leads`, !!row && row.tier === "dq", row?.tier);
  ok(`  ...and the page documents it`, documented.has(c.label));
}

/* The guard that matters: nothing the engine emitted is missing from the
   page, and nothing the page claims is live has been retired. */
const undocumented = [...seen].filter((r) => !documented.has(r));
ok("every reason the engine produced is on the page", undocumented.length === 0, undocumented.join(" | "));
ok("the page claims no rule that has been retired",
  !BAD_LEAD_RULES.some((r) => RETIRED_DQ_LABELS.includes(r.label)),
  BAD_LEAD_RULES.filter((r) => RETIRED_DQ_LABELS.includes(r.label)).map((r) => r.label).join(" | "));
ok("the active set and the page agree on the DQ_RULES half",
  BAD_LEAD_RULES.filter((r) => ACTIVE_DQ_LABELS.has(r.label)).length === ACTIVE_DQ_LABELS.size,
  `${BAD_LEAD_RULES.length} documented vs ${ACTIVE_DQ_LABELS.size} active`);
ok("a retired reason really is retired",
  RETIRED_DQ_LABELS.length > 0 && !RETIRED_DQ_LABELS.some((l) => ACTIVE_DQ_LABELS.has(l)),
  RETIRED_DQ_LABELS.join(" | "));

/* The seat boundary the page now states, MEASURED rather than assumed.
   The first draft of this section said "a confirmed seat count under
   QUALIFY_THRESHOLD is Low priority" — and so did the page's own
   side-by-side table, from well before this session. Both were wrong: 9
   seats comes out High. QUALIFY_THRESHOLD (10) gates the licensing
   engine's own verdict inside scanRowLicensing; what actually holds an
   M365 / Azure lead back is a licence ask of 1 to 4 seats. These pin the
   real line so neither claim can drift back. */
const ask = (n: number) => scan([["Steady Co", "Finn Park", "finn@steadyco.com",
  `Looking at Microsoft 365 Business Standard for ${n} users.`]]).results[0];
const four = ask(4), five = ask(5);
ok("a 4-seat licence ask does not clear", !!four && four.tier === "mention", four?.tier);
ok("  ...and is Low priority, never a Bad Lead", !!four && four.priorityBand === "low" && four.tier !== "dq", four?.priorityBand);
ok("5 seats clears — that is the real boundary", !!five && five.tier === "signal", five?.tier);
ok("  ...and is High", !!five && five.priorityBand === "high", five?.priorityBand);
const nine = ask(9);
ok(`a count of 9, under QUALIFY_THRESHOLD (${QUALIFY_THRESHOLD}), still clears`,
  !!nine && nine.tier === "signal",
  "the threshold is NOT the Low-priority floor; the page must not say it is");
const dyn = scan([["Steady Co", "Finn Park", "finn@steadyco.com",
  "Looking at Dynamics 365 Business Central for 3 users."]]).results[0];
ok("Dynamics is exempt from the small-ask rule", !!dyn && dyn.tier === "signal", dyn?.tier);

console.log(`\ndocs-rules: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
