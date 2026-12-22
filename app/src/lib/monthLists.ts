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
 *  them is not something to push at a sequence.
 *
 *  12/22, per Jack: "delete any power platform related list". Power Platform
 *  is dropped from the BUILD as well as deleted, because deleting alone
 *  would be pointless — the next "Build month & year lists" click would put
 *  every one of them straight back. Same reasoning as EARLIEST_LIST_PERIOD
 *  below. `"power"` is still a real ProductKey everywhere else in the app;
 *  it is only no longer a month list. One word to put back. */
export const MONTH_LIST_LINES: ProductKey[] = ["dynamics", "m365"];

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
  /** 12/11: the folder it is filed into when built — its own period, so a
   *  month's three or four lists arrive grouped. Jack can drag it elsewhere
   *  afterwards and a rebuild never moves it back (only MISSING lists are
   *  created; see missingMonthLists). */
  folder: string;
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
 * The oldest period a list is kept for. Per Jack, 2026-12-08: "need to
 * delete any lists prior to april 2026", then "april 2026 should be th
 * oldest" — so April 2026 itself stays and everything before it goes.
 *
 * It is used TWICE on purpose: `plannedMonthLists` will not build a list
 * older than this, and `listsBeforeCutoff` finds the ones already stored.
 * Deleting without the first half would be pointless — the next "Build
 * month & year lists" click would put every one of them straight back.
 */
export const EARLIEST_LIST_PERIOD = "2026-04";

/** The month a list covers, for the cutoff test. A month list answers its
 *  own month; a YEAR list answers its last month, because a year is kept
 *  while any part of it is in range (2026 straddles April, so it stays).
 *  A list with no period — one built by hand — has only its created date,
 *  which is the only date it can honestly be judged on. */
export function listPeriodMonth(l: LeadList): string {
  const slug = monthListSlugOf(l);
  const m = slug ? /^(month|year):([^:]+):/.exec(slug) : null;
  if (m) return m[1] === "year" ? `${m[2]}-12` : m[2];
  return typeof l.createdAt === "string" ? l.createdAt.slice(0, 7) : "";
}

/** Every stored list whose period ends before `cutoff` (default April 2026).
 *  A list with no readable period is never returned — it is not evidence of
 *  being old, and guessing would delete something Jack built by hand. */
export function listsBeforeCutoff(lists: LeadList[], cutoff = EARLIEST_LIST_PERIOD): LeadList[] {
  return lists.filter((l) => {
    const p = listPeriodMonth(l);
    return !!p && /^\d{4}-\d{2}$/.test(p) && p < cutoff;
  });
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
    // The floor, applied where the list is PLANNED rather than where it is
    // written, so neither a month nor a year list can be rebuilt after the
    // cleanup removes it. A year is kept while any of it is in range, so
    // 2026 survives (it straddles April) and 2025 does not.
    // Only a genuinely dated month is judged. The "nothing could date it"
    // bucket ("0000-00~") sorts before the floor as a string, which would
    // drop it silently — but calling an undatable lead older than April
    // 2026 is the same invention yearOfMonth already refuses to make. It
    // keeps its month list; listsBeforeCutoff spares it for the same reason.
    if (/^\d{4}-\d{2}$/.test(f.arrivalMonth) && f.arrivalMonth < EARLIEST_LIST_PERIOD) continue;
    bump("month", f.arrivalMonth, slug);
    bump("year", yearOfMonth(f.arrivalMonth), slug);
  }

  // 12/22, per Jack: "delete bad leads and half baked lists". Bad Leads is
  // dropped from the build for the same reason Power Platform is — a delete
  // the next build undoes is not a delete. The `bad` KIND stays in the type
  // and in monthListName/monthListRule on purpose: a Bad Leads list already
  // stored still renders and still refreshes, exactly the way a stored row
  // under a retired flag does everywhere else in this app.
  const ordered: MonthListKind[] = MONTH_LIST_LINES.map((line) => ({ grade: "strong" as const, line }));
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
          folder: periodLabel(periodKey, scope),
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

/**
 * Every list the PLATFORM built, as opposed to one Jack made.
 *
 * 12/22, per Jack: "keep just what i have created myself delete the assumed
 * list". The marker is `monthListSlug`, which only this module's build pass
 * ever writes — so this can never return a list he hand-picked in the
 * Scanner, saved from "Ask for leads", or accepted from the Refresher.
 * Those three all stay, which is what he asked for; the Refresher ones in
 * particular carry the record of who was already pushed to Apollo.
 */
export function autoBuiltLists(lists: LeadList[]): LeadList[] {
  return lists.filter((l) => !!monthListSlugOf(l));
}

/** The planned lists that do not exist yet. */
export function missingMonthLists(planned: PlannedMonthList[], lists: LeadList[]): PlannedMonthList[] {
  const have = new Set(lists.map(monthListSlugOf).filter(Boolean) as string[]);
  return planned.filter((p) => !have.has(p.slug));
}
