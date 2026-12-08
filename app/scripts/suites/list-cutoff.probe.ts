// Lists before April 2026 are deleted, and cannot be rebuilt.
//
// Per Jack 2026-12-08: "need to delete any lists prior to april 2026", then
// "april 2026 should be th oldest" — so April 2026 itself is KEPT and
// everything before it goes.
//
// The half that matters most is the floor in plannedMonthLists: deleting a
// list without it would be pointless, because the next "Build month & year
// lists" click would put every one of them straight back.
import {
  EARLIEST_LIST_PERIOD, listPeriodMonth, listsBeforeCutoff,
  plannedMonthLists, monthListSlug,
} from "../../src/lib/monthLists";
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

const monthList = (period: string, line = "dynamics") =>
  list({ monthListSlug: `month:${period}:${line}`, name: `${period} — ${line}` });
const yearList = (year: string, line = "dynamics") =>
  list({ monthListSlug: `year:${year}:${line}`, name: `${year} — ${line}` });

/* --------------------------------------------------------- the cutoff */
ok("April 2026 is the floor", EARLIEST_LIST_PERIOD === "2026-04", EARLIEST_LIST_PERIOD);

// A month list answers its own month.
ok("a month list reads its own month", listPeriodMonth(monthList("2026-01")) === "2026-01");
// A year list answers its LAST month, so a year is kept while any of it is
// in range. This is the rule that spares 2026 and removes 2025.
ok("a year list reads its last month", listPeriodMonth(yearList("2026")) === "2026-12");

const all = [
  monthList("2025-10"), monthList("2025-12"), monthList("2026-01"),
  monthList("2026-03"), monthList("2026-04"), monthList("2026-05"),
  monthList("2026-11", "m365"),
  yearList("2025"), yearList("2026"),
  list({ name: "Hand-built campaign" }),          // no slug at all
];
const doomed = listsBeforeCutoff(all);
const names = new Set(doomed.map((l) => l.name));

ok("every month before April 2026 is caught",
  ["2025-10", "2025-12", "2026-01", "2026-03"].every((p) => names.has(`${p} — dynamics`)),
  [...names].join(" | "));
ok("April 2026 itself is KEPT — Jack's own boundary", !names.has("2026-04 — dynamics"));
ok("a month after the cutoff is kept", !names.has("2026-05 — dynamics"));
ok("a later month on another line is kept", !names.has("2026-11 — m365"));
ok("the 2025 year list goes", names.has("2025 — dynamics"));
ok("the 2026 year list STAYS — it straddles April", !names.has("2026 — dynamics"));
ok("a hand-built list is never touched", !names.has("Hand-built campaign"));
ok("exactly five lists are caught, nothing else", doomed.length === 5, String(doomed.length));

// A list with an unreadable or absent period must never be deleted: it is
// not evidence of being old, and guessing would destroy real work.
ok("a list with a junk slug is left alone",
  listsBeforeCutoff([list({ monthListSlug: "month::dynamics" })]).length === 0);
ok("a list with no createdAt is left alone",
  listsBeforeCutoff([list({ createdAt: undefined as unknown as string })]).length === 0);

/* ------------------------------- the floor, where lists are PLANNED */
const leads: StoredLead[] = [];
const facts = new Map<string, RuleFacts>();
let n = 0;
const lead = (month: string, verdict: Verdict = "strong", product: ProductKey = "dynamics") => {
  const key = `k${++n}`;
  leads.push({ key } as StoredLead);
  facts.set(key, {
    verdict, product, arrivalDate: `${month}-15`, arrivalMonth: month,
    industry: "", employees: null, owners: [],
    active: false, sequenced: false, touched: false, lastTouch: "",
    closedOut: false, engaged: false,
  } as RuleFacts);
};

lead("2025-11");           // before the floor
lead("2026-01");           // before the floor
lead("2026-04");           // the boundary month — must still be built
lead("2026-11", "strong", "m365");

const planned = plannedMonthLists(leads, facts);
const slugs = new Set(planned.map((p) => p.slug));

ok("no month list is planned before the floor",
  !slugs.has(monthListSlug("2025-11", { grade: "strong", line: "dynamics" })) &&
  !slugs.has(monthListSlug("2026-01", { grade: "strong", line: "dynamics" })),
  [...slugs].join(" | "));
ok("the 2025 YEAR list is not planned either",
  ![...slugs].some((s) => s.startsWith("year:2025:")));
ok("April 2026 IS still planned — the boundary is inclusive",
  slugs.has(monthListSlug("2026-04", { grade: "strong", line: "dynamics" }, "month")));
ok("a later month is still planned",
  slugs.has(monthListSlug("2026-11", { grade: "strong", line: "m365" }, "month")));
// A lead nothing could date lands in the "0000-00~" bucket, which sorts
// before the floor as a string. Calling it older than April 2026 is the same
// invention yearOfMonth refuses to make, so BOTH halves spare it.
lead("0000-00~");
ok("the undatable bucket is still planned — its age is unknown, not old",
  plannedMonthLists(leads, facts).some((p) => p.periodKey === "0000-00~"));
ok("  ...and its list is never deleted by the cutoff",
  listsBeforeCutoff([monthList("0000-00~")]).length === 0);

ok("the 2026 year list is still planned",
  [...slugs].some((s) => s.startsWith("year:2026:")));
// The whole point: delete then rebuild must not resurrect anything.
ok("nothing planned would be deleted again by the cutoff",
  listsBeforeCutoff(planned.map((p) => list({ monthListSlug: p.slug, name: p.name }))).length === 0);

console.log(`\nlist-cutoff: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
