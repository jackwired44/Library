// Month lists — one per month per product line, plus that month's Bad Leads.
// Per Jack 2026-12-04: "lets populate every month then in lists and save them
// so i can sort through m365 vs dynamics leads" + "also store every bad lead
// i want to action those off into a campaign".
import {
  plannedMonthLists, missingMonthLists, monthListSlug, monthListName,
  monthListRule, MONTH_LIST_TAG, BAD_TAG, SIGNAL_TAG, MONTH_LIST_LINES,
} from "../../src/lib/monthLists";
import { ruleMatches, type RuleFacts, type ProductKey } from "../../src/lib/smartRules";
import type { Verdict } from "../../src/lib/leadStatus";
import type { LeadList } from "../../src/lib/leadLists";
import type { StoredLead } from "../../src/lib/leadStore";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d = "") => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log(`  FAIL ${n}${d ? " — " + d : ""}`); } };

/* ----------------------------------------------------------- fixtures */
const leads: StoredLead[] = [];
const facts = new Map<string, RuleFacts>();
let n = 0;
function lead(month: string, verdict: Verdict, product: ProductKey): string {
  const key = `k${++n}`;
  leads.push({ key } as StoredLead);
  facts.set(key, {
    verdict, product,
    arrivalDate: `${month}-15`, arrivalMonth: month,
    industry: "", employees: null, owners: [],
    active: false, sequenced: false, touched: false, lastTouch: "",
    closedOut: false, engaged: false,
  });
  return key;
}

// November: 2 Dynamics strong, 1 M365 strong, 1 bad, 1 needs-review,
// 1 strong with no product line. NO Power Platform at all.
lead("2026-11", "strong", "dynamics");
lead("2026-11", "strong", "dynamics");
lead("2026-11", "strong", "m365");
lead("2026-11", "bad", "dynamics");
lead("2026-11", "review", "dynamics");
lead("2026-11", "strong", "none");
// October: 1 Power Platform strong, 2 bad.
lead("2026-10", "strong", "power");
lead("2026-10", "bad", "m365");
lead("2026-10", "bad", "none");

const planned = plannedMonthLists(leads, facts);
const bySlug = new Map(planned.map((p) => [p.slug, p]));

/* ------------------------------------------- only real combinations */
ok("a month with no Power Platform leads gets no Power Platform list",
  !bySlug.has("month:2026-11:power"), [...bySlug.keys()].join(", "));
ok("  ...and October, which has one, does", bySlug.has("month:2026-10:power"));
ok("no empty list is ever planned", planned.every((p) => p.count > 0));

/* ---------------------------------------- strong splits, bad does not */
ok("Strong Signal is split per product line",
  bySlug.get("month:2026-11:dynamics")?.count === 2 && bySlug.get("month:2026-11:m365")?.count === 1,
  JSON.stringify(planned.map((p) => [p.slug, p.count])));
ok("Bad Leads is ONE list for the month, not split by line",
  bySlug.get("month:2026-10:bad")?.count === 2, "October has a bad m365 and a bad no-line lead");
ok("  ...so there is no per-line bad list", !planned.some((p) => /:bad:/.test(p.slug)));

/* ---------------------------------------------- what never gets a list */
ok("a Needs Review lead is in no month list",
  (bySlug.get("month:2026-11:dynamics")?.count ?? 0) === 2, "the 3rd November Dynamics lead is review");
ok("a Strong lead with NO product line gets no list",
  !planned.some((p) => p.slug.endsWith(":none")) && !MONTH_LIST_LINES.includes("none" as ProductKey));
ok("  ...but a BAD lead with no product line is still stored",
  bySlug.get("month:2026-10:bad")?.count === 2, "Jack: \"store every bad lead\"");

/* ------------------------------------------------------- naming + tags */
ok("the name reads month then line", monthListName("2026-11", { grade: "strong", line: "dynamics" }) === "Nov 2026 — Dynamics 365",
  monthListName("2026-11", { grade: "strong", line: "dynamics" }));
ok("  ...and the bad list says so", monthListName("2026-11", { grade: "bad" }) === "Nov 2026 — Bad Leads");
ok("every month list carries the month-list tag", planned.every((p) => p.tags.includes(MONTH_LIST_TAG)));
ok("  ...and the two kinds tag apart",
  bySlug.get("month:2026-11:dynamics")!.tags.includes(SIGNAL_TAG) && bySlug.get("month:2026-11:bad")!.tags.includes(BAD_TAG));
ok("the campaign is the month, so a month's lists group", planned.filter((p) => p.monthKey === "2026-11").every((p) => p.campaign === "Nov 2026"));
ok("newest month is planned first", planned[0].monthKey === "2026-11" && planned[planned.length - 1].monthKey === "2026-10");

/* --- THE INVARIANT: a planned count is what its own rule returns ------ */
// This is the one that matters. The plan is tallied straight from the facts
// while the list is filled by running the rule, so the two could drift and
// a list would quietly hold a different set than the plan promised.
let drift = 0;
for (const p of planned) {
  const got = leads.filter((l) => { const f = facts.get(l.key); return !!f && ruleMatches(p.rule, l, f); }).length;
  if (got !== p.count) { drift++; console.log(`      ${p.slug}: planned ${p.count}, rule returns ${got}`); }
}
ok("every planned count equals what its own rule returns", drift === 0, `${drift} disagreed`);

/* ---------------------------------------------------- the rule shape */
const r = monthListRule("2026-11", { grade: "strong", line: "m365" });
ok("a strong rule pins month, grade and line",
  r.periods?.keys[0] === "2026-11" && r.periods.kind === "month" && r.grades?.[0] === "strong" && r.product?.[0] === "m365");
const rb = monthListRule("2026-11", { grade: "bad" });
ok("a bad rule pins month and grade, and NO product line", rb.grades?.[0] === "bad" && rb.product === undefined,
  "splitting bad leads by line is a later call, not an assumption");

/* ------------------------------------------- building is idempotent */
const existing: LeadList[] = planned.map((p) => ({
  id: p.slug, name: p.name, createdAt: "", rows: [], monthListSlug: p.slug,
}));
ok("a second build creates nothing", missingMonthLists(planned, existing).length === 0);
ok("a month list renamed by hand is NOT rebuilt",
  missingMonthLists(planned, existing.map((l) => ({ ...l, name: "My own name" }))).length === 0,
  "identity is the slug, never the name");
ok("a hand-built list of the same name does not count as one",
  missingMonthLists(planned, [{ id: "x", name: "Nov 2026 — Dynamics 365", createdAt: "", rows: [] }]).length === planned.length);
ok("only the missing ones come back",
  missingMonthLists(planned, existing.slice(1)).length === 1 && missingMonthLists(planned, existing.slice(1))[0].slug === planned[0].slug);

/* ------------------------------------------------------------- slugs */
ok("a slug is stable for the same month and kind",
  monthListSlug("2026-11", { grade: "strong", line: "dynamics" }) === monthListSlug("2026-11", { grade: "strong", line: "dynamics" }));
ok("  ...and differs per line and per grade",
  new Set([
    monthListSlug("2026-11", { grade: "strong", line: "dynamics" }),
    monthListSlug("2026-11", { grade: "strong", line: "m365" }),
    monthListSlug("2026-11", { grade: "bad" }),
    monthListSlug("2026-10", { grade: "bad" }),
  ]).size === 4);

/* --------------------------------------------------- no leads at all */
ok("no leads means no lists, not an empty one", plannedMonthLists([], new Map()).length === 0);
ok("a lead with no arrival month is skipped rather than guessed at", (() => {
  const l2: StoredLead[] = [{ key: "z" } as StoredLead];
  const f2 = new Map<string, RuleFacts>([["z", { ...facts.get("k1")!, arrivalMonth: "" }]]);
  return plannedMonthLists(l2, f2).length === 0;
})());

console.log(`\n${pass}/${pass + fail} checks passed`);
if (fail) process.exit(1);
