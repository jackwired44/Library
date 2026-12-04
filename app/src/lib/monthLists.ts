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

export interface PlannedMonthList {
  /** Stable identity: the same month + kind always produces this. */
  slug: string;
  name: string;
  monthKey: string;
  kind: MonthListKind;
  rule: SmartRule;
  ruleText: string;
  tags: string[];
  campaign: string;
  /** How many leads match it right now. Never 0 — see plannedMonthLists. */
  count: number;
}

export function monthListSlug(monthKey: string, kind: MonthListKind): string {
  return kind.grade === "bad" ? `month:${monthKey}:bad` : `month:${monthKey}:${kind.line}`;
}

/** "Nov 2026 — Dynamics 365" / "Nov 2026 — Bad Leads". */
export function monthListName(monthKey: string, kind: MonthListKind): string {
  const m = shortMonthLabel(monthKey);
  return kind.grade === "bad" ? `${m} — Bad Leads` : `${m} — ${PRODUCT_LABEL[kind.line]}`;
}

export function monthListRule(monthKey: string, kind: MonthListKind): SmartRule {
  const periods = { kind: "month" as const, keys: [monthKey] };
  return kind.grade === "bad"
    ? { periods, grades: ["bad"] }
    : { periods, grades: ["strong"], product: [kind.line] };
}

function ruleTextFor(monthKey: string, kind: MonthListKind): string {
  const m = shortMonthLabel(monthKey);
  return kind.grade === "bad"
    ? `Every Bad Lead received in ${m}`
    : `Strong Signal ${PRODUCT_LABEL[kind.line]} leads received in ${m}`;
}

/**
 * Every month list that SHOULD exist, given the leads on file.
 *
 * Built from the same `RuleFacts` the rules themselves match on, so a
 * planned list can never disagree with what its own rule would return —
 * the count here is the count the list will hold.
 */
export function plannedMonthLists(leads: StoredLead[], facts: Map<string, RuleFacts>): PlannedMonthList[] {
  // monthKey -> kind slug -> count
  const tally = new Map<string, Map<string, number>>();
  const bump = (month: string, slug: string) => {
    let m = tally.get(month);
    if (!m) { m = new Map(); tally.set(month, m); }
    m.set(slug, (m.get(slug) ?? 0) + 1);
  };
  for (const l of leads) {
    const f = facts.get(l.key);
    if (!f || !f.arrivalMonth) continue;
    if (f.verdict === "bad") bump(f.arrivalMonth, "bad");
    else if (f.verdict === "strong" && MONTH_LIST_LINES.includes(f.product)) bump(f.arrivalMonth, f.product);
  }

  const out: PlannedMonthList[] = [];
  // Newest month first, which is the order Lists already shows things in.
  for (const monthKey of [...tally.keys()].sort().reverse()) {
    const kinds = tally.get(monthKey)!;
    const ordered: MonthListKind[] = [
      ...MONTH_LIST_LINES.map((line) => ({ grade: "strong" as const, line })),
      { grade: "bad" as const },
    ];
    for (const kind of ordered) {
      const count = kinds.get(kind.grade === "bad" ? "bad" : kind.line) ?? 0;
      if (!count) continue; // never create an empty list
      out.push({
        slug: monthListSlug(monthKey, kind),
        name: monthListName(monthKey, kind),
        monthKey,
        kind,
        rule: monthListRule(monthKey, kind),
        ruleText: ruleTextFor(monthKey, kind),
        tags: [MONTH_LIST_TAG, kind.grade === "bad" ? BAD_TAG : SIGNAL_TAG],
        campaign: shortMonthLabel(monthKey),
        count,
      });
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
