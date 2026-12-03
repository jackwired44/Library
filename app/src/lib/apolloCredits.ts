/**
 * Apollo credit budget — a running total with a HARD STOP.
 *
 * Per Jack, 2026-12-03: "limit apollo credits use". Of the options put to
 * him he picked the running budget that REFUSES once the cap is hit rather
 * than one that only warns — "nothing can quietly drain credits".
 *
 * Exactly ONE thing in this platform spends Apollo credits:
 * enrichCompaniesViaApollo (company data — 1 credit per company Apollo
 * FINDS, 0 per miss). Every other Apollo call here is a read: contact
 * search, sequence reads, call history, website visitors, the Prompts
 * sync. So the budget sits on that one function, and it sits INSIDE it
 * rather than at its two callers, so a call site added later cannot
 * bypass it — the same reasoning stripGluedNull follows in parseCSVText.
 *
 * `spent` is DERIVED from the recorded runs, never stored as its own
 * number. That means there is no month-rollover reset to get wrong and no
 * way for a total to drift from the runs behind it.
 */
import { dbGet, dbPut, STORE_APOLLO_CREDITS } from "./db";

export const CREDIT_LEDGER_ID = "apollo-credits";
/** A month's budget until Jack sets his own. */
export const DEFAULT_CREDIT_CAP = 500;
/** Runs older than this many months are dropped; the last two months are
 *  always kept whole, so the current month's total can never lose a run. */
const KEEP_MONTHS = 2;
const MAX_RUNS = 1000;

export interface CreditRun {
  /** Full ISO moment the run finished. */
  at: string;
  /** Domains asked about. */
  asked: number;
  /** Companies Apollo found — this IS the credits, 1 each. */
  found: number;
  /** What it was for, for the record ("Scanner upload", "All leads"). */
  label?: string;
}

export interface CreditLedger {
  id: typeof CREDIT_LEDGER_ID;
  /** Credits allowed per calendar month. */
  cap: number;
  runs: CreditRun[];
  /** Apollo's OWN reported balance, when a response carried one. Never
   *  computed from our spend — this is what Apollo said, or nothing. */
  balance: number | null;
  balanceAt: string | null;
}

export function emptyLedger(): CreditLedger {
  return { id: CREDIT_LEDGER_ID, cap: DEFAULT_CREDIT_CAP, runs: [], balance: null, balanceAt: null };
}

/** Local calendar month, not UTC — an 8pm run on the 31st belongs to the
 *  month Jack was in, which is the same rule localDay follows for leads. */
export function monthKeyOf(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function monthOfIso(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : monthKeyOf(d);
}

export function spentInMonth(l: CreditLedger, month = monthKeyOf()): number {
  return l.runs.reduce((n, r) => (monthOfIso(r.at) === month ? n + Math.max(0, r.found || 0) : n), 0);
}
export function creditsLeft(l: CreditLedger): number {
  return Math.max(0, (l.cap || 0) - spentInMonth(l));
}

export function withRun(l: CreditLedger, run: CreditRun): CreditLedger {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - KEEP_MONTHS);
  const keep = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}`;
  const runs = [run, ...l.runs]
    .filter((r, i) => i < MAX_RUNS || monthOfIso(r.at) >= keep)
    .slice(0, MAX_RUNS);
  return { ...l, runs };
}

/** A cap of 0 is meaningful (stop everything); a blank or negative one is
 *  a mid-edit state, not an instruction, so it is ignored — the same rule
 *  the Cheat Sheet's qualify threshold follows. */
export function withCap(l: CreditLedger, cap: number): CreditLedger {
  if (!Number.isFinite(cap) || cap < 0) return l;
  return { ...l, cap: Math.floor(cap) };
}

/**
 * Apollo's own credit balance, read out of a tool response.
 *
 * Apollo's MCP server instructions say a credit-consuming response "may
 * include an mcp_credits block (estimated cost, actual spend, and credit
 * balance)". That block's exact shape has NOT been observed from this
 * session, so this searches defensively rather than asserting a path, and
 * returns null when it finds nothing — the UI then says Apollo reported
 * no balance instead of showing a number we made up.
 */
const BALANCE_KEYS = ["credit_balance", "credits_remaining", "remaining_credits", "credits_left", "balance"];
export function readApolloBalance(payload: unknown, depth = 0): number | null {
  if (!payload || typeof payload !== "object" || depth > 6) return null;
  if (Array.isArray(payload)) {
    for (const v of payload.slice(0, 50)) {
      const hit = readApolloBalance(v, depth + 1);
      if (hit !== null) return hit;
    }
    return null;
  }
  const obj = payload as Record<string, unknown>;
  for (const [k, v] of Object.entries(obj)) {
    if (/credit/i.test(k)) {
      if (typeof v === "number" && Number.isFinite(v) && /balance|remaining|left/i.test(k)) return v;
      if (v && typeof v === "object") {
        const block = v as Record<string, unknown>;
        for (const bk of BALANCE_KEYS) {
          const n = block[bk];
          if (typeof n === "number" && Number.isFinite(n)) return n;
        }
      }
    }
  }
  for (const v of Object.values(obj)) {
    const hit = readApolloBalance(v, depth + 1);
    if (hit !== null) return hit;
  }
  return null;
}

export async function loadCreditLedger(): Promise<CreditLedger> {
  try {
    const row = (await dbGet(STORE_APOLLO_CREDITS, CREDIT_LEDGER_ID)) as CreditLedger | undefined;
    if (!row) return emptyLedger();
    return { ...emptyLedger(), ...row, runs: Array.isArray(row.runs) ? row.runs : [] };
  } catch {
    return emptyLedger();
  }
}

export async function saveCreditLedger(l: CreditLedger): Promise<void> {
  try { await dbPut(STORE_APOLLO_CREDITS, l); } catch { /* a failed write must never swallow a spend report */ }
}
