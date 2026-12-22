// Auto-built lists are deleted and stay gone; a list's rows refresh with
// today's rules.
//
// Per Jack 2026-12-22: "delete any power platform related list", "delete bad
// leads and half baked lists", "keep just what i have created myself delete
// the assumed list", and "add a feature to click refresh leads with current
// main scanner rules so i can add old leads to a list refresh the text and
// notes then download".
//
// The half that matters most, same lesson as the April 2026 cutoff: a delete
// the next build undoes is not a delete. Power Platform and Bad Leads are
// dropped from plannedMonthLists, not merely removed once.
import { autoBuiltLists, plannedMonthLists, MONTH_LIST_LINES } from "../../src/lib/monthLists";
import { refreshListRows, type ListedLeadRow } from "../../src/lib/leadLists";
import type { RuleFacts, ProductKey } from "../../src/lib/smartRules";
import type { Verdict } from "../../src/lib/leadStatus";
import type { LeadList } from "../../src/lib/leadLists";
import type { StoredLead } from "../../src/lib/leadStore";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d = "") => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log(`  FAIL ${n}${d ? " — " + d : ""}`); } };

/* ------------------------------------------------------------- fixtures */
const list = (over: Partial<LeadList>): LeadList => ({
  id: over.monthListSlug || over.name || "x",
  name: "L", createdAt: "2026-12-01T12:00:00.000Z", rows: [], ...over,
} as LeadList);

/* ------------------------------------------- what counts as auto-built */
const mixed = [
  list({ monthListSlug: "month:2026-11:dynamics", name: "Nov 2026 — Dynamics 365" }),
  list({ monthListSlug: "month:2026-11:power", name: "Nov 2026 — Power Platform" }),
  list({ monthListSlug: "month:2026-11:bad", name: "Nov 2026 — Bad Leads" }),
  list({ monthListSlug: "year:2026:m365", name: "2026 — M365 / Azure" }),
  list({ name: "My Q1 push" }),                                    // hand-picked
  list({ name: "Saved search", rule: { grades: ["strong"] }, ruleText: "strong leads" }),
  list({ name: "Refresher hand-off", refresherId: "sug-1", tags: ["refresher"] }),
  list({ name: "Empty one I made" }),                              // 0 rows, his
];
const doomed = autoBuiltLists(mixed);
const gone = new Set(doomed.map((l) => l.name));

ok("a Power Platform list is caught", gone.has("Nov 2026 — Power Platform"));
ok("a Bad Leads list is caught", gone.has("Nov 2026 — Bad Leads"));
ok("a month list is caught", gone.has("Nov 2026 — Dynamics 365"));
ok("a year list is caught", gone.has("2026 — M365 / Azure"));
ok("a hand-picked list is NEVER caught", !gone.has("My Q1 push"));
ok("a saved search is NEVER caught — he typed it", !gone.has("Saved search"));
// These carry the record of who was already pushed to Apollo. Losing one
// means the same person can go into a sequence twice.
ok("a Refresher hand-off is NEVER caught", !gone.has("Refresher hand-off"));
ok("an empty list of his own is left alone", !gone.has("Empty one I made"));
ok("exactly four are caught, nothing else", doomed.length === 4, String(doomed.length));

/* ------------------------- Power Platform and Bad Leads stop being built */
const facts = new Map<string, RuleFacts>();
const leads: StoredLead[] = [];
const seed = (key: string, verdict: Verdict, product: ProductKey) => {
  leads.push({ key } as StoredLead);
  facts.set(key, { verdict, product, arrivalMonth: "2026-11" } as RuleFacts);
};
seed("a", "strong", "dynamics");
seed("b", "strong", "m365");
seed("c", "strong", "power");
seed("d", "bad", "dynamics");
seed("e", "bad", "m365");

const planned = plannedMonthLists(leads, facts);
const slugs = planned.map((p) => p.slug);
ok("Dynamics is still built", slugs.includes("month:2026-11:dynamics"));
ok("M365 is still built", slugs.includes("month:2026-11:m365"));
ok("Power Platform is NOT built — a delete it undoes is not a delete",
  !slugs.some((s) => s.endsWith(":power")), slugs.join(" | "));
ok("Bad Leads is NOT built", !slugs.some((s) => s.endsWith(":bad")), slugs.join(" | "));
ok("the year lists follow the same rule",
  slugs.includes("year:2026:dynamics") && !slugs.some((s) => s.startsWith("year:") && (s.endsWith(":power") || s.endsWith(":bad"))));
ok("MONTH_LIST_LINES is the two live lines",
  MONTH_LIST_LINES.join(",") === "dynamics,m365", MONTH_LIST_LINES.join(","));
// The real invariant: delete then rebuild must not resurrect anything.
ok("nothing rebuilt would be deleted again",
  autoBuiltLists(planned.map((p) => list({ monthListSlug: p.slug, name: p.name })))
    .filter((l) => /:(power|bad)$/.test(l.monthListSlug!)).length === 0);

/* ------------------------------------------- refreshing a list's rows */
const row = (over: Partial<ListedLeadRow>): ListedLeadRow => ({
  "First Name": "Dana", "Last Name": "Reed", Title: "IT Director",
  "Company Name": "Acme", Email: "dana@acme.com", "Work Direct Phone": "555-0100",
  "Mobile Phone": "", "Number of Employees": "40",
  "Product Area": "Dynamics 365", Notes: "▲ Old note from the day it was added.",
  __rowKey: "k1", __tier: "signal", ...over,
} as ListedLeadRow);

{
  const rows = [row({})];
  const r = refreshListRows(rows, () => ({
    notes: "▲ Wants Business Central (25 users).", productArea: "Dynamics 365", tier: "signal",
  }));
  ok("the note is rewritten with today's rules",
    r.rows[0].Notes === "▲ Wants Business Central (25 users).", r.rows[0].Notes);
  ok("the row counts as changed", r.changed === 1, String(r.changed));
  ok("nothing is reported unmatched", r.unmatched === 0);
}

{
  // A contact detail off the CSV he chose is never overwritten by another
  // upload's — only filled in when the row is blank.
  const r = refreshListRows([row({})], () => ({
    notes: "▲ New.", title: "VP of Everything", email: "other@acme.com", mobilePhone: "555-9999",
  }));
  ok("a title already on the row is NOT overwritten", r.rows[0].Title === "IT Director", r.rows[0].Title);
  ok("an email already on the row is NOT overwritten", r.rows[0].Email === "dana@acme.com", r.rows[0].Email);
  ok("a BLANK field is filled in", r.rows[0]["Mobile Phone"] === "555-9999", r.rows[0]["Mobile Phone"]);
}

{
  // A row from before the 11/30 name split holds the whole name in First
  // Name. The same splitFullName the download repair uses fixes it here, so
  // the two can never disagree.
  const r = refreshListRows([row({ "First Name": "Dana Reed", "Last Name": "" })], () => ({ notes: "▲ New." }));
  ok("a legacy whole-name row is split", r.rows[0]["First Name"] === "Dana" && r.rows[0]["Last Name"] === "Reed",
    `${r.rows[0]["First Name"]}|${r.rows[0]["Last Name"]}`);
  const one = refreshListRows([row({ "First Name": "Cher", "Last Name": "" })], () => ({ notes: "▲ New." }));
  ok("a genuinely one-word name is left alone", one.rows[0]["First Name"] === "Cher" && one.rows[0]["Last Name"] === "");
}

{
  // No stored lead = nothing to read a fresh note from. The row must be
  // left exactly as it is, never blanked.
  const rows = [row({})];
  const r = refreshListRows(rows, () => undefined);
  ok("a row with no stored lead is untouched", r.rows[0] === rows[0]);
  ok("it is reported as unmatched", r.unmatched === 1 && r.changed === 0);
}

{
  // Already current: no change, and the same object back, so nothing
  // downstream re-renders or re-saves for nothing.
  const rows = [row({})];
  const r = refreshListRows(rows, () => ({ notes: rows[0].Notes, productArea: "Dynamics 365", tier: "signal" }));
  ok("an already-current row reports no change", r.changed === 0);
  ok("an unchanged row keeps its identity", r.rows[0] === rows[0]);
}

{
  // A CSP lead's tier wording has no three-value key, so the badge is left
  // as it was rather than guessed into one of three.
  const r = refreshListRows([row({ __tier: "signal" })], () => ({ notes: "▲ New.", tier: undefined }));
  ok("an unmappable tier leaves the badge alone", r.rows[0].__tier === "signal");
}

{
  // The row key is identity — sentAt, rowNotes and includeRowKeys are all
  // keyed on it. A refresh must never move it.
  const r = refreshListRows([row({})], () => ({ notes: "▲ New.", productArea: "M365 / Azure" }));
  ok("__rowKey survives a refresh", r.rows[0].__rowKey === "k1");
  ok("the product line moves with the rules", r.rows[0]["Product Area"] === "M365 / Azure");
}

console.log(`\nlist-cleanup: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
