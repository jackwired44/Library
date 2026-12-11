// Run: node --test sequence-hygiene/test
// Connector-layer tests with a fake connector. Every id and value below is made up.
const test = require("node:test");
const assert = require("node:assert/strict");
globalThis.SH_RULES = require("../src/rules.js");
require("../src/collect.js");
const C = globalThis.SH_COLLECT;
const { DEFAULTS } = require("../src/config.js");
const cfg = JSON.parse(JSON.stringify(DEFAULTS));
const O = cfg.outcomes;

const fakeCol = (handler) => ({ cfg, call: async (key, tool, input) => ({ payload: handler(key, tool, input) }) });
const person = (over = {}) => ({ apolloId: "c1", email: "pat@acme.example", lastActivity: "2026-11-25T00:00:00Z", enrollments: [], deals: [], customText: "", ...over });

test("collector: a slow-down from Outlook is retried and then fails as an Outlook error, never as Apollo's hourly limit", async () => {
  let n = 0;
  const mcp = { callTool: async () => { n += 1; throw { code: "tool_error", message: 'RATE_LIMITED {"retryAfterSeconds": 0}' }; } };
  const col = new C.Collector({ mcp, store: null, cfg });
  await assert.rejects(col.call("m365", "outlook_email_search", { sender: "acme.example" }), (e) => !(e instanceof C.BudgetHit) && /Microsoft 365/.test(e.message));
  assert.ok(n >= 2, `retried before giving up (${n} attempts)`);
});

test("collector: Apollo's hourly limit becomes a BudgetHit, and later calls to that tool stop without asking Apollo", async () => {
  let n = 0;
  const mcp = { callTool: async () => { n += 1; throw { code: "tool_error", message: "maximum number of api calls ... RATE_LIMIT retry_after_seconds: 2400" }; } };
  const col = new C.Collector({ mcp, store: null, cfg });
  await assert.rejects(col.call("apollo", "apollo_phone_calls_search", {}), (e) => e instanceof C.BudgetHit);
  await assert.rejects(col.call("apollo", "apollo_phone_calls_search", {}), (e) => e instanceof C.BudgetHit);
  assert.equal(n, 1);
});

test("fast check: a call found in the written summaries replaces its counted outcome instead of adding a second call", async () => {
  const col = fakeCol(() => ({ phone_calls: [{ id: "L", contact_id: "c1", phone_call_outcome_id: O.noAnswer, duration: 0 }],
    faceting: { phone_call_stats_facets: [{ value: O.meetingBooked, count: 2 }, { value: O.noAnswer, count: 3 }] } }));
  const noted = { id: "N1", contactId: "c1", outcomeId: O.meetingBooked, durationSec: 0, summary: "Spoke with Pat, meeting booked", at: "2026-11-20T00:00:00Z" };
  const p = person();
  await C.apolloPerson(col, p, { fast: true, dupLookup: false, notes: new Map([["c1", [noted]]]), flags: new Map() });
  const booked = p.calls.filter((c) => c.outcomeId === O.meetingBooked);
  assert.equal(booked.length, 2, "two meeting-booked calls in Apollo, two in the result");
  assert.ok(booked.some((c) => c.id === "N1"), "the real noted call is kept");
});

test("fast check: running a person twice gives the same result (no stacking)", async () => {
  const col = fakeCol(() => ({ phone_calls: [], faceting: { phone_call_stats_facets: [{ value: O.notInterested, count: 1 }] } }));
  const p = person();
  const opts = { fast: true, dupLookup: false, notes: new Map(), flags: new Map([["c1", [{ id: "m1", replied: true }]]]) };
  await C.apolloPerson(col, p, opts);
  const first = JSON.stringify([p.calls.length, p.emails.length, p.duplicateRecords.length, p.rejected]);
  await C.apolloPerson(col, p, opts);
  assert.equal(JSON.stringify([p.calls.length, p.emails.length, p.duplicateRecords.length, p.rejected]), first);
});

test("fast check: no activity on record means no call lookup; a saved result is reused only for the same activity", async () => {
  let calls = 0;
  const col = fakeCol(() => { calls += 1; return { phone_calls: [], faceting: { phone_call_stats_facets: [] } }; });
  await C.apolloPerson(col, person({ lastActivity: null }), { fast: true, dupLookup: false });
  assert.equal(calls, 0);
  const cache = new Map([["c1", { lastActivity: "2026-11-25T00:00:00Z", longest: null, facets: [{ value: O.meetingBooked, count: 1 }] }]]);
  const p = person();
  await C.apolloPerson(col, p, { fast: true, dupLookup: false, callCache: cache });
  assert.equal(calls, 0, "same last activity: saved result reused");
  assert.equal(p.calls.filter((c) => c.outcomeId === O.meetingBooked).length, 1);
  await C.apolloPerson(col, person({ lastActivity: "2026-11-29T00:00:00Z" }), { fast: true, dupLookup: false, callCache: cache });
  assert.equal(calls, 1, "newer activity: looked up again");
});

test("credits: no tool this page calls can spend Apollo credits, and a credit tool is refused before it reaches Apollo", async () => {
  for (const m of C.MANIFEST) for (const tool of m.tools) assert.ok(!C.CREDIT_TOOL_RE.test(tool), `${tool} looks like a credit tool`);
  let n = 0;
  const col = new C.Collector({ mcp: { callTool: async () => { n += 1; return {}; } }, store: null, cfg });
  for (const tool of ["apollo_people_match", "apollo_people_bulk_match", "apollo_organizations_enrich", "apollo_mixed_people_api_search"]) {
    await assert.rejects(col.call("apollo", tool, {}), /spends Apollo credits/);
  }
  assert.equal(n, 0);
});

test("company check: a non-prospect PSA account counts as a client, a prospect does not, and a Teams message from someone there is contact", async () => {
  const calls = [];
  const col = { cfg, call: async (key, tool, input) => {
    calls.push(tool);
    if (tool === "find_account") return { payload: { accounts: [
      { id: "a1", name: "Acme Works", domain: "@acme.example", status: "active" },
      { id: "a2", name: "Acme Works", domain: "acme.example", status: "prospect" },
      { id: "a3", name: "Someone Else", domain: "other.example", status: "active" }] } };
    if (tool === "chat_message_search") return { blocks: [
      { id: "t1", summary: "Can we talk Business Central?", createdDateTime: "2026-12-01T15:00:00Z", from: { displayName: "Pat Test", email: "Pat@acme.example" }, webUrl: "https://teams.example/t1" },
      { id: "t2", summary: "unrelated", from: { displayName: "Jack", email: "jack@ourco.example" } }, { moreResults: false }] };
    return { payload: {}, blocks: [] };
  } };
  const company = { key: "acme works", name: "Acme Works", domain: "acme.example", emails: new Set(["pat@acme.example"]), people: [] };
  const f = await C.companySources(col, company, cfg, null, {});
  const psa = f.sources.filter((s) => s.source === "PSA");
  assert.equal(psa.length, 1); assert.equal(psa[0].kind, "client"); assert.match(psa[0].reason, /active/);
  const teams = f.sources.filter((s) => s.source === "Teams");
  assert.equal(teams.length, 1); assert.equal(teams[0].kind, "contact"); assert.match(teams[0].reason, /Business Central/);
  assert.equal(f.checks.PSA.state, "checked"); assert.equal(f.checks.Teams.state, "checked");
});

test("company check: a light check skips PSA and Teams", async () => {
  const calls = [];
  const col = { cfg, call: async (key, tool) => { calls.push(tool); return { payload: {}, blocks: [] }; } };
  const company = { key: "acme works", name: "Acme Works", domain: "acme.example", emails: new Set(["pat@acme.example"]), people: [] };
  const f = await C.companySources(col, company, cfg, null, { light: true });
  assert.ok(!calls.includes("find_account") && !calls.includes("chat_message_search"));
  assert.ok(f.checks.PSA.skipped && f.checks.Teams.skipped);
});

test("not-read list: Trellus, PSA and Teams are no longer listed as unread", () => {
  const names = C.ALWAYS_UNAVAILABLE.map((u) => u.source).join(" ");
  assert.ok(!/Trellus|PSA|Teams/.test(names));
});

test("credits: an Apollo tool not on the allow-list is refused, even with an innocent name", async () => {
  let n = 0;
  const col = new C.Collector({ mcp: { callTool: async () => { n += 1; return {}; } }, store: null, cfg });
  await assert.rejects(col.call("apollo", "apollo_some_new_tool", {}), /isn't one of the free Apollo tools/);
  assert.equal(n, 0);
  for (const tool of C.MANIFEST[0].tools) assert.ok(C.APOLLO_ALLOWED.has(tool));
});

test("credits: if Apollo reports a credit spend, Apollo calls stop for the rest of the check", async () => {
  let n = 0, tripped = null;
  const mcp = { callTool: async () => { n += 1; const payload = { contacts: [], mcp_credits: { estimated_cost: 1, actual_spend: 2 } }; return { payload, content: [{ type: "text", text: JSON.stringify(payload) }] }; } };
  const col = new C.Collector({ mcp, store: null, cfg });
  col.onCredit = (tool, spent) => { tripped = { tool, spent }; };
  await col.call("apollo", "apollo_contacts_search", {});
  assert.deepEqual(tripped, { tool: "apollo_contacts_search", spent: 2 });
  await assert.rejects(col.call("apollo", "apollo_contacts_search", {}), /credit/);
  assert.equal(n, 1);
  assert.equal(C.creditsSpent({ mcp_credits: { actual_spend: 0 } }), 0);
  assert.equal(C.creditsSpent({}), 0);
});

test("duplicate lookup: a recent 'no second record' is reused, an old one or a changed email is looked up again", async () => {
  let n = 0;
  const col = fakeCol((key, tool) => { if (tool === "apollo_contacts_search") n += 1; return { contacts: [] }; });
  const fresh = new Map([["c1", { dupNoneAt: Date.now() - 86400000, dupEmail: "pat@acme.example" }]]);
  const base = { fast: true, dupLookup: true, dupReuseMs: 7 * 86400000, callCache: new Map(), callCacheOut: new Map() };
  await C.apolloPerson(col, person({ lastActivity: null }), { ...base, dupCache: fresh });
  assert.equal(n, 0, "reused");
  const old = new Map([["c1", { dupNoneAt: Date.now() - 9 * 86400000, dupEmail: "pat@acme.example" }]]);
  const out = new Map();
  await C.apolloPerson(col, person({ lastActivity: null }), { ...base, dupCache: old, callCacheOut: out });
  assert.equal(n, 1, "looked up again after 7 days");
  assert.ok(out.get("c1").dupNoneAt > Date.now() - 5000, "the new result is saved");
  await C.apolloPerson(col, person({ lastActivity: null, email: "new@acme.example" }), { ...base, dupCache: fresh });
  assert.equal(n, 2, "a changed email is looked up");
  await C.apolloPerson(col, person({ lastActivity: null }), { ...base, dupCache: fresh, dupReuseMs: 0 });
  assert.equal(n, 3, "0 days means every check");
});
