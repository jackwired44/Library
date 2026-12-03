// The Apollo credit budget. Per Jack, 2026-12-03: "limit apollo credits
// use" — a running total with a HARD STOP, not a warning.
import {
  emptyLedger, monthKeyOf, spentInMonth, creditsLeft, withRun, withCap,
  readApolloBalance, DEFAULT_CREDIT_CAP, type CreditLedger,
} from "../../src/lib/apolloCredits";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d = "") => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log(`  FAIL ${n}${d ? " — " + d : ""}`); } };

const now = new Date();
const iso = (d: Date) => d.toISOString();
const thisMonth = (day = 5) => iso(new Date(now.getFullYear(), now.getMonth(), day, 12, 0, 0));
const lastMonth = (day = 5) => iso(new Date(now.getFullYear(), now.getMonth() - 1, day, 12, 0, 0));

// --- the month is LOCAL, not UTC ------------------------------------------
ok("the month key is the local calendar month", monthKeyOf(new Date(2026, 11, 31, 20, 0, 0)) === "2026-12",
  monthKeyOf(new Date(2026, 11, 31, 20, 0, 0)));
ok("  ...so an 8pm run on the 31st counts in the month Jack was in",
  monthKeyOf(new Date(2026, 0, 31, 23, 30, 0)) === "2026-01");

// --- spend is DERIVED, so there is no rollover to get wrong ---------------
let l: CreditLedger = emptyLedger();
ok("a fresh ledger has spent nothing", spentInMonth(l) === 0);
ok("  ...and starts on the default cap", l.cap === DEFAULT_CREDIT_CAP);
ok("  ...so everything is available", creditsLeft(l) === DEFAULT_CREDIT_CAP);

l = withRun(l, { at: thisMonth(), asked: 10, found: 4 });
l = withRun(l, { at: thisMonth(), asked: 10, found: 6 });
ok("a run's spend is the companies Apollo FOUND, not the ones asked about", spentInMonth(l) === 10, String(spentInMonth(l)));
ok("  ...and that is what comes off the budget", creditsLeft(l) === DEFAULT_CREDIT_CAP - 10);

l = withRun(l, { at: lastMonth(), asked: 400, found: 400 });
ok("last month's spend does not count against this month", spentInMonth(l) === 10, String(spentInMonth(l)));
ok("  ...but it is still on the record", l.runs.length === 3);

// --- a miss is free -------------------------------------------------------
const missOnly = withRun(emptyLedger(), { at: thisMonth(), asked: 25, found: 0 });
ok("a run where Apollo found nothing costs nothing", spentInMonth(missOnly) === 0);

// --- the cap --------------------------------------------------------------
ok("the cap can be set", withCap(emptyLedger(), 120).cap === 120);
ok("a cap of 0 is meaningful — stop everything", withCap(emptyLedger(), 0).cap === 0);
ok("  ...and at 0 nothing is left", creditsLeft(withCap(emptyLedger(), 0)) === 0);
ok("a blank box is a mid-edit state, not an instruction", withCap(emptyLedger(), NaN).cap === DEFAULT_CREDIT_CAP);
ok("  ...and so is a negative one", withCap(emptyLedger(), -5).cap === DEFAULT_CREDIT_CAP);
ok("a fractional cap is floored, never rounded up", withCap(emptyLedger(), 10.9).cap === 10);

// --- overspend can never read as credit remaining -------------------------
const over = withRun(withCap(emptyLedger(), 10), { at: thisMonth(), asked: 50, found: 40 });
ok("spending past the cap leaves 0, never a negative", creditsLeft(over) === 0, String(creditsLeft(over)));
ok("  ...and the real spend is still reported honestly", spentInMonth(over) === 40);

// --- Apollo's own balance: read, never invented ---------------------------
// Apollo's MCP server instructions describe an `mcp_credits` block but its
// exact shape has NOT been observed from a build session, so the reader is
// deliberately defensive and must return null rather than guess.
ok("a balance inside a credits block is read",
  readApolloBalance({ mcp_credits: { estimated_cost: 10, credit_balance: 8421 } }) === 8421);
ok("  ...under any of the names Apollo might use",
  readApolloBalance({ mcp_credits: { credits_remaining: 77 } }) === 77);
ok("  ...and nested inside a payload", readApolloBalance({ payload: { data: { mcp_credits: { balance: 12 } } } }) === 12);
ok("  ...and a flat credit_balance number", readApolloBalance({ credit_balance: 55 }) === 55);
ok("a response with no credits block reports NO balance, not a made-up one",
  readApolloBalance({ organizations: [{ name: "Acme", estimated_num_employees: 40 }] }) === null);
ok("  ...and an unrelated number near the word credit is not a balance",
  readApolloBalance({ mcp_credits: { estimated_cost: 10 } }) === null);
ok("  ...nor is a company's own revenue figure", readApolloBalance({ organization: { annual_revenue: 900000 } }) === null);
ok("  ...and a null payload is just null", readApolloBalance(null) === null);
// A cyclic or very deep object must not hang the enrichment run.
const deep: Record<string, unknown> = {}; let cur = deep;
for (let i = 0; i < 40; i++) { const next: Record<string, unknown> = {}; cur.next = next; cur = next; }
cur.mcp_credits = { balance: 1 };
ok("a very deep object is given up on rather than walked forever", readApolloBalance(deep) === null);

// --- the per-click ceiling ------------------------------------------------
// Imported separately so a change to MAX_COMPANY_BATCH has to be deliberate.
const { MAX_COMPANY_BATCH } = await import("../../src/lib/apolloEnrich");
ok("the per-click ceiling is 25, lowered from 100 per Jack", MAX_COMPANY_BATCH === 25, String(MAX_COMPANY_BATCH));

console.log(`\n${pass}/${pass + fail} checks passed`);
if (fail) process.exit(1);
