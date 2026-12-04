/**
 * Month lists — one per month per product line, kept current by themselves.
 *
 * Per Jack, 2026-12-04: "i want all the leads for the same month of that
 * year to be its own list but broken into its product category for exmaple
 * m365 or for dynamics leads … and keeps building when i upload", then
 * "lets populate every month then in lists and save them so i can sort
 * through m365 vs dynamics leads", and "also store every bad lead i want to
 * action those off into a campaign".
 *
 * WHY THESE ARE SMART LISTS, NOT SNAPSHOTS. That is the whole trick and it
 * is the reason this needed no new store and no append logic:
 * `refreshSmartLists` (App.tsx) already re-runs a list's rule whenever the
 * leads move, and `setSmartListRows` spreads the list — so a refresh keeps
 * `sentAt`, `rowNotes`, `includeRowKeys` and the picked `targetSequence`.
 * A month's list therefore keeps building across later uploads on its own,
 * and the Apollo hand-off (download → sentAt → Compare) is untouched.
 *
 * A list is planned ONLY where leads for it actually exist, so a month with
 * no Power Platform leads gets no empty Power Platform list.
 */
import { PRODUCT_LABEL, type ProductKey, type SmartRule, type RuleFacts } from "./smartRules";
import { shortMonthLabel } from "./leadFiling";
import type { LeadList } from "./leadLists";
import type { StoredLead } from "./leadStore";

/** Tag on every list this module makes, so they can be told apart from a
 *  list Jack built by hand and re-found later. */
export const MONTH_LIST_TAG = "month list";
/** Second tag, so the two kinds filter apart in Lists' tag chips. */
export const SIGNAL_TAG = "strong signal";
export const BAD_TAG = "bad leads";

/** The product lines a month is split by. `none` is deliberately absent:
 *  a lead with no product line has nothing to sort into, and a list of
 *  them is not something to push at a sequence. */
export const MONTH_LIST_LINES: ProductKey[] = ["dynamics", "m365", "power"];

/** What a month list holds. Strong Signal is split per product line — that
 *  is the "m365 vs dynamics" sort Jack asked for. Bad Leads are ONE list
 *  per month, not split, because he asked for "a campaign" (singular) to
 *  action them off; splitting is a later call, not an assumption. */
export type MonthListKind = { grade: "strong"; line: ProductKey } | { grade: "bad" };

/** Per Jack, 2026-12-04: "add in the year so for now 2025 2026", and in his
 *  first answer "i upload excel csv that say the date with the month but at
 *  this point file for the year". So a month list and a YEAR list of the
 *  same shape, side by side — the year one is the whole year's leads for
 *  that line, not a roll-up of the month lists. */
export type ListScope = "month" | "year";

export interface PlannedMonthList {
  /** Stable identity: the same period + kind always produces this. */
  slug: string;
  name: string;
  scope: ListScope;
  /** A month key ("2026-11") or a year ("2026"). */
  periodKey: string;
  kind: MonthListKind;
  rule: SmartRule;
  ruleText: string;
  tags: string[];
  campaign: string;
  /** How many leads match it right now. Never 0 — see plannedMonthLists. */
  count: number;
}

export function monthListSlug(periodKey: string, kind: MonthListKind, scope: ListScope = "month"): string {
  return `${scope}:${periodKey}:${kind.grade === "bad" ? "bad" : kind.line}`;
}

/** The period as a person reads it: "Nov 2026" for a month, "2026" for a year. */
export function periodLabel(periodKey: string, scope: ListScope): string {
  return scope === "year" ? periodKey : shortMonthLabel(periodKey);
}

/** "Nov 2026 — Dynamics 365" / "2026 — Bad Leads". */
export function monthListName(periodKey: string, kind: MonthListKind, scope: ListScope = "month"): string {
  const p = periodLabel(periodKey, scope);
  return kind.grade === "bad" ? `${p} — Bad Leads` : `${p} — ${PRODUCT_LABEL[kind.line]}`;
}

export function monthListRule(periodKey: string, kind: MonthListKind, scope: ListScope = "month"): SmartRule {
  const periods = { kind: scope, keys: [periodKey] };
  return kind.grade === "bad"
    ? { periods, grades: ["bad"] }
    : { periods, grades: ["strong"], product: [kind.line] };
}

function ruleTextFor(periodKey: string, kind: MonthListKind, scope: ListScope): string {
  const p = periodLabel(periodKey, scope);
  const when = scope === "year" ? `during ${p}` : `in ${p}`;
  return kind.grade === "bad"
    ? `Every Bad Lead received ${when}`
    : `Strong Signal ${PRODUCT_LABEL[kind.line]} leads received ${when}`;
}

/** The year a month key belongs to, or "" when it is not knowable. The
 *  "before May 2026" bucket holds sheets nothing could place, so they have
 *  no year to file under — guessing one would be inventing it. */
export function yearOfMonth(monthKey: string): string {
  const m = /^(\d{4})-\d{2}/.exec(monthKey);
  return m && m[1] !== "0000" ? m[1] : "";
}

/**
 * Every month list that SHOULD exist, given the leads on file.
 *
 * Built from the same `RuleFacts` the rules themselves match on, so a
 * planned list can never disagree with what its own rule would return —
 * the count here is the count the list will hold.
 */
export function plannedMonthLists(leads: StoredLead[], facts: Map<string, RuleFacts>): PlannedMonthList[] {
  // scope -> periodKey -> kind slug -> count
  const tally = { month: new Map<string, Map<string, number>>(), year: new Map<string, Map<string, number>>() };
  const bump = (scope: ListScope, period: string, slug: string) => {
    if (!period) return;
    const t = tally[scope];
    let m = t.get(period);
    if (!m) { m = new Map(); t.set(period, m); }
    m.set(slug, (m.get(slug) ?? 0) + 1);
  };
  for (const l of leads) {
    const f = facts.get(l.key);
    if (!f || !f.arrivalMonth) continue;
    const slug = f.verdict === "bad" ? "bad"
      : f.verdict === "strong" && MONTH_LIST_LINES.includes(f.product) ? f.product
      : "";
    if (!slug) continue;
    bump("month", f.arrivalMonth, slug);
    bump("year", yearOfMonth(f.arrivalMonth), slug);
  }

  const ordered: MonthListKind[] = [
    ...MONTH_LIST_LINES.map((line) => ({ grade: "strong" as const, line })),
    { grade: "bad" as const },
  ];
  const out: PlannedMonthList[] = [];
  // Years first, then months — the year list is the one Jack works a whole
  // push from; both are newest first, which is how Lists already reads.
  for (const scope of ["year", "month"] as const) {
    for (const periodKey of [...tally[scope].keys()].sort().reverse()) {
      const kinds = tally[scope].get(periodKey)!;
      for (const kind of ordered) {
        const count = kinds.get(kind.grade === "bad" ? "bad" : kind.line) ?? 0;
        if (!count) continue; // never create an empty list
        out.push({
          slug: monthListSlug(periodKey, kind, scope),
          name: monthListName(periodKey, kind, scope),
          scope,
          periodKey,
          kind,
          rule: monthListRule(periodKey, kind, scope),
          ruleText: ruleTextFor(periodKey, kind, scope),
          tags: [MONTH_LIST_TAG, kind.grade === "bad" ? BAD_TAG : SIGNAL_TAG],
          campaign: periodLabel(periodKey, scope),
          count,
        });
      }
    }
  }
  return out;
}

/** A list this module already made, found by its slug. Matched on the slug
 *  rather than the name so renaming a list by hand never makes a duplicate
 *  appear on the next build. */
export function monthListSlugOf(l: LeadList): string | null {
  return typeof l.monthListSlug === "string" ? l.monthListSlug : null;
}

/** The planned lists that do not exist yet. */
export function missingMonthLists(planned: PlannedMonthList[], lists: LeadList[]): PlannedMonthList[] {
  const have = new Set(lists.map(monthListSlugOf).filter(Boolean) as string[]);
  return planned.filter((p) => !have.has(p.slug));
}
