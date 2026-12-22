// Month lists — one per month per product line, plus that month's Bad Leads.
// Per Jack 2026-12-04: "lets populate every month then in lists and save them
// so i can sort through m365 vs dynamics leads" + "also store every bad lead
// i want to action those off into a campaign".
import {
  plannedMonthLists, missingMonthLists, monthListSlug, monthListName,
  monthListRule, MONTH_LIST_TAG, BAD_TAG, SIGNAL_TAG, MONTH_LIST_LINES, yearOfMonth,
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
// October: 1 Power Platform strong, 1 M365 strong, 2 bad. The M365 one was
// added 2026-12-22 so October still HAS a list once Power Platform and Bad
// Leads stopped being built — otherwise the ordering check below would have
// had nothing to order.
lead("2026-10", "strong", "power");
lead("2026-10", "strong", "m365");
lead("2026-10", "bad", "m365");
lead("2026-10", "bad", "none");

const planned = plannedMonthLists(leads, facts);
const bySlug = new Map(planned.map((p) => [p.slug, p]));

/* ------------------------------------------- only real combinations */
ok("a month with no Power Platform leads gets no Power Platform list",
  !bySlug.has("month:2026-11:power"), [...bySlug.keys()].join(", "));
// Re-pointed 2026-12-22, per Jack ("delete any power platform related
// list"): Power Platform is dropped from the BUILD, not merely deleted
// once — a delete the next build undoes is not a delete. So the check is
// now that a month WITH a Power Platform lead still gets no list.
ok("  ...and October, which has one, does not either — it is no longer built",
  !bySlug.has("month:2026-10:power"), [...bySlug.keys()].join(", "));
ok("no empty list is ever planned", planned.every((p) => p.count > 0));

/* ---------------------------------------- strong splits, bad does not */
ok("Strong Signal is split per product line",
  bySlug.get("month:2026-11:dynamics")?.count === 2 && bySlug.get("month:2026-11:m365")?.count === 1,
  JSON.stringify(planned.map((p) => [p.slug, p.count])));
// Re-pointed 2026-12-22, per Jack ("delete bad leads and half baked
// lists"): Bad Leads is dropped from the build for the same reason. The
// `bad` KIND stays in the type and in monthListName/monthListRule, which
// the two checks below still cover, so a Bad Leads list already stored
// keeps rendering and refreshing.
ok("no Bad Leads list is planned at all",
  !planned.some((p) => p.slug.endsWith(":bad")), [...bySlug.keys()].join(", "));
ok("  ...and none per line either", !planned.some((p) => /:bad:/.test(p.slug)));

/* ---------------------------------------------- what never gets a list */
ok("a Needs Review lead is in no month list",
  (bySlug.get("month:2026-11:dynamics")?.count ?? 0) === 2, "the 3rd November Dynamics lead is review");
ok("a Strong lead with NO product line gets no list",
  !planned.some((p) => p.slug.endsWith(":none")) && !MONTH_LIST_LINES.includes("none" as ProductKey));
// Re-pointed 2026-12-22: bad leads get no list now, so a bad lead with no
// product line has nowhere to go either — asserted so the old behaviour
// cannot come back silently.
ok("  ...and a BAD lead with no product line gets none either",
  !planned.some((p) => p.slug.endsWith(":bad")));

/* ------------------------------------------------------- naming + tags */
ok("the name reads month then line", monthListName("2026-11", { grade: "strong", line: "dynamics" }) === "Nov 2026 — Dynamics 365",
  monthListName("2026-11", { grade: "strong", line: "dynamics" }));
ok("  ...and the bad list says so", monthListName("2026-11", { grade: "bad" }) === "Nov 2026 — Bad Leads");
ok("every month list carries the month-list tag", planned.every((p) => p.tags.includes(MONTH_LIST_TAG)));
// Re-pointed 2026-12-22: nothing is tagged BAD_TAG any more, since no bad
// list is built. The tag is kept in the module for lists already stored.
ok("  ...and a strong list carries the signal tag",
  bySlug.get("month:2026-11:dynamics")!.tags.includes(SIGNAL_TAG));
ok("  ...and nothing planned carries the bad tag",
  !planned.some((p) => p.tags.includes(BAD_TAG)));
ok("the campaign is the month, so a month's lists group",
  planned.filter((p) => p.scope === "month" && p.periodKey === "2026-11").every((p) => p.campaign === "Nov 2026"));
ok("newest month is planned first", (() => {
  const ms = planned.filter((p) => p.scope === "month");
  return ms[0].periodKey === "2026-11" && ms[ms.length - 1].periodKey === "2026-10";
})());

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

/* ====================== year lists ====================================== */
// Per Jack 12/4: "add in the year so for now 2025 2026", and in his first
// answer "at this point file for the year".
const years = planned.filter((p) => p.scope === "year");
const months = planned.filter((p) => p.scope === "month");
ok("a year list is planned alongside the month ones", years.length > 0 && months.length > 0,
  `${years.length} year, ${months.length} month`);
ok("2026 Dynamics holds the whole year, not one month",
  bySlug.get("year:2026:dynamics")?.count === 2, JSON.stringify(years.map((p) => [p.slug, p.count])));
// Re-pointed 2026-12-22: no bad list is built, so the span is checked on a
// line that is — M365 has one lead in each month, which is the same test of
// "a year gathers every month in it".
ok("  ...and a year list spans every month in it",
  bySlug.get("year:2026:m365")?.count === 2, "1 in November + 1 in October");
ok("the year list reads as the year", monthListName("2026", { grade: "bad" }, "year") === "2026 — Bad Leads",
  monthListName("2026", { grade: "bad" }, "year"));
ok("  ...and a month list still reads as the month",
  monthListName("2026-11", { grade: "bad" }, "month") === "Nov 2026 — Bad Leads");
ok("a year rule asks for the year, not a month",
  monthListRule("2026", { grade: "strong", line: "m365" }, "year").periods?.kind === "year");
ok("a year slug cannot collide with a month slug",
  monthListSlug("2026", { grade: "bad" }, "year") !== monthListSlug("2026-11", { grade: "bad" }, "month"));
ok("years are listed before months", planned[0].scope === "year" && planned[planned.length - 1].scope === "month");

// Two years of data. Re-pointed 2026-12-08: this used 2025-11, which the
// April 2026 floor now correctly refuses to plan (Jack: "april 2026 should
// be th oldest"). The assertion is unchanged — two years must not merge into
// one pile — so it moved to two years that are both in range.
lead("2027-02", "strong", "dynamics");
const twoYears = plannedMonthLists(leads, facts);
const yrs = [...new Set(twoYears.filter((p) => p.scope === "year").map((p) => p.periodKey))].sort();
ok("each year gets its own list, not one merged pile", yrs.join(",") === "2026,2027", yrs.join(","));
ok("  ...and the 2027 count did not absorb 2026",
  twoYears.find((p) => p.slug === "year:2026:dynamics")?.count === 2
  && twoYears.find((p) => p.slug === "year:2027:dynamics")?.count === 1);

/* ---- a lead with no knowable year gets no year list ------------------- */
ok("the before-May-2026 bucket has no year to file under", yearOfMonth("0000-00~") === "");
ok("  ...and a real month does", yearOfMonth("2026-03") === "2026");
ok("a lead nothing could date gets a month list but NO year list", (() => {
  const l3: StoredLead[] = [{ key: "u" } as StoredLead];
  const f3 = new Map<string, RuleFacts>([["u", { ...facts.get("k1")!, arrivalMonth: "0000-00~" }]]);
  const p3 = plannedMonthLists(l3, f3);
  return p3.length === 1 && p3[0].scope === "month";
})(), "guessing its year would be inventing one");

/* ---- the invariant again, now across both scopes --------------------- */
let drift2 = 0;
for (const p of twoYears) {
  const got = leads.filter((l) => { const f = facts.get(l.key); return !!f && ruleMatches(p.rule, l, f); }).length;
  if (got !== p.count) { drift2++; console.log(`      ${p.slug}: planned ${p.count}, rule returns ${got}`); }
}
ok("every planned count still equals what its own rule returns, year lists too", drift2 === 0, `${drift2} disagreed`);

console.log(`\n${pass}/${pass + fail} checks passed`);
if (fail) process.exit(1);
