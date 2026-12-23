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

test("company check: PSA is not asked, and a Teams message from someone there is contact", async () => {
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
  assert.ok(!calls.includes("find_account"), "PSA is no longer a source");
  assert.equal(f.sources.filter((s) => s.source === "PSA").length, 0);
  const teams = f.sources.filter((s) => s.source === "Teams");
  assert.equal(teams.length, 1); assert.equal(teams[0].kind, "contact"); assert.match(teams[0].reason, /Business Central/);
  assert.equal(f.checks.PSA, undefined); assert.equal(f.checks.Teams.state, "checked");
});

test("company check: a light check skips Teams", async () => {
  const calls = [];
  const col = { cfg, call: async (key, tool) => { calls.push(tool); return { payload: {}, blocks: [] }; } };
  const company = { key: "acme works", name: "Acme Works", domain: "acme.example", emails: new Set(["pat@acme.example"]), people: [] };
  const f = await C.companySources(col, company, cfg, null, { light: true });
  assert.ok(!calls.includes("find_account") && !calls.includes("chat_message_search"));
  assert.ok(f.checks.Teams.skipped);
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

test("deals: HubSpot and Switchboard deals each say open or closed, with when", async () => {
  const col = { cfg, call: async (key, tool, input) => {
    if (tool === "get_company") return { payload: { companies: [{ name: "Acme Works", domain: "acme.example", deals: [
      { id: "s1", name: "Acme BC", stage: "Closed Lost", closed_on: "2026-05-02T00:00:00Z" },
      { id: "s2", name: "Acme Azure", stage: "Proposal", created_at: "2026-08-20T00:00:00Z" }] }] } };
    if (tool === "search_crm_objects" && input.objectType === "DEAL") {
      assert.equal(input.filterGroups[0].associatedWith[0].objectIdValues[0], 77);
      return { payload: { urlTemplate: "https://hs.example/deal/{id}", results: [
        { id: 9, properties: { dealname: "Acme M365", dealstage: "closedwon", hs_is_closed: "true", hs_is_closed_won: "true", closedate: "2026-03-04T15:00:00Z" } },
        { id: 10, properties: { dealname: "Acme Renewal", dealstage: "qualified", hs_is_closed: "false", closedate: "2027-01-01T00:00:00Z", createdate: "2026-10-01T00:00:00Z" } }] } };
    }
    return { payload: {}, blocks: [] };
  } };
  const bulk = { hubspot: { byKey: new Map([["acme works", [{ id: 77, name: "Acme Works", key: "acme works", domain: "acme.example", lifecycle: "lead", numDeals: 2, link: "https://hs.example/co/77" }]]]), byDomain: new Map() } };
  const company = { key: "acme works", name: "Acme Works", domain: "acme.example", emails: new Set(["pat@acme.example"]), people: [] };
  const f = await C.companySources(col, company, cfg, bulk, {});
  const hs = f.sources.filter((s) => s.source === "HubSpot").map((s) => s.reason);
  assert.deepEqual(hs, ['HubSpot deal "Acme M365": Closed won Mar 4, 2026 (stage: closedwon)', 'HubSpot deal "Acme Renewal": Open, opened Oct 1, 2026 (stage: qualified)']);
  const sb = f.sources.filter((s) => s.source === "Switchboard").map((s) => s.reason);
  assert.deepEqual(sb, ['Switchboard deal "Acme BC": Closed lost May 2, 2026 (stage: Closed Lost)', 'Switchboard deal "Acme Azure": Open, opened Aug 20, 2026 (stage: Proposal)']);
});

test("deals: a HubSpot contact's deals are read with their status, not just counted", async () => {
  const col = { cfg, call: async (key, tool, input) => {
    if (input.objectType === "CONTACT") return { payload: { urlTemplate: "https://hs.example/c/{id}", results: [{ id: 5, properties: { email: "pat@acme.example", lifecyclestage: "lead", num_associated_deals: "1" } }] } };
    if (input.objectType === "DEAL") return { payload: { results: [{ id: 11, properties: { dealname: "Acme CRM", dealstage: "closedlost", hs_is_closed: "true", hs_is_closed_won: "false", closedate: "2025-12-09T00:00:00Z" } }] } };
    return { payload: {} };
  } };
  const p = person();
  await C.hubspotPerson(col, p);
  assert.equal(p.deals.length, 1);
  assert.equal(R2().dealReason(p.deals[0]), 'HubSpot deal "Acme CRM": Closed lost Dec 9, 2025 (stage: closedlost)');
});
function R2() { return globalThis.SH_RULES; }

test("follow-ups tab: its extra tools spend no Apollo credits and include no send tool", () => {
  const all = C.FOLLOWUPS_MANIFEST.flatMap((m) => m.tools.map((t) => [m.server, t]));
  for (const [server, tool] of all) {
    if (server === "Apollo.io") assert.ok(!C.CREDIT_TOOL_RE.test(tool), `${tool} looks like a credit tool`);
    assert.ok(!/send|forward|reply|delete|update|create_event|_create$|add_|remove|skip|complete/.test(tool) || tool === "outlook_create_draft", `${tool} writes`);
  }
  assert.ok(all.some(([s, t]) => s === "Trellus" && t === "trellus_get_session"));
});

test("HubSpot contacts are looked up 100 to a search, and a person is matched from that batch", async () => {
  const calls = [];
  const col = { cfg, call: async (key, tool, input) => {
    calls.push(input);
    if (input.objectType === "CONTACT") {
      const vals = input.filterGroups[0].filters[0].values;
      assert.equal(input.filterGroups[0].filters[0].operator, "IN");
      assert.ok(vals.length <= 100);
      const results = vals.filter((v) => v === "pat@acme.example").map(() => ({ id: 5, properties: { email: "Pat@Acme.example", lifecyclestage: "customer", num_associated_deals: "0" } }));
      return { payload: { urlTemplate: "https://hs.example/c/{id}", results, total: results.length } };
    }
    return { payload: {} };
  } };
  const emails = Array.from({ length: 250 }, (_, i) => `p${i}@co.example`).concat(["PAT@acme.example", "pat@acme.example"]);
  const pre = await C.hubspotContactsByEmail(col, emails);
  assert.equal(calls.length, 3, "251 distinct emails take 3 searches");
  const p = person();
  await C.hubspotPerson(col, p, pre);
  assert.equal(calls.length, 3, "no extra search for the person");
  assert.ok(p.clientFlags.some((f) => /Customer/.test(f.reason)), "the customer found in the batch is flagged");
  const q = { ...person(), email: "nobody@else.example", clientFlags: [] };
  await C.hubspotPerson(col, q, pre);
  assert.equal(calls.length, 3); assert.equal(q.clientFlags.length, 0, "someone not in HubSpot gets no search and no flag");
});

test("a HubSpot batch cut short is refused, so the check falls back to one search per person", async () => {
  const col = { cfg, call: async () => ({ payload: { results: [{ id: 1, properties: { email: "a@x.example" } }], total: 5 } }) };
  await assert.rejects(C.hubspotContactsByEmail(col, ["a@x.example", "b@x.example"]), /part of a batch/);
});

test("Teams searches run in their own lane, apart from Outlook mail and calendar", async () => {
  const live = { mail: 0, chat: 0, maxMail: 0, maxChat: 0 };
  const mcp = { callTool: async (server, tool) => {
    const k = tool === "chat_message_search" ? "chat" : "mail";
    live[k]++; live[k === "chat" ? "maxChat" : "maxMail"] = Math.max(live[k === "chat" ? "maxChat" : "maxMail"], live[k]);
    await new Promise((r) => setTimeout(r, 15)); live[k]--;
    return { content: [{ type: "text", text: "{}" }], payload: {} };
  } };
  const col = new C.Collector({ mcp, store: { get: async () => null, set: async () => {} }, cfg });
  await Promise.all([...Array(6)].map(() => col.call("m365", "outlook_email_search", { query: "*" })).concat([...Array(6)].map(() => col.call("m365", "chat_message_search", { query: "*" }))));
  assert.equal(live.maxMail, 2); assert.equal(live.maxChat, 2);
});

test("Teams is searched once per company domain, and only people at that domain count", async () => {
  const asked = [];
  const col = { cfg, call: async (key, tool, input) => {
    if (tool === "chat_message_search") {
      asked.push(input.sender);
      return { payload: {}, blocks: [
        { id: "m1", from: { email: "lee@acme.example", displayName: "Lee" }, summary: "Can you send the quote?", createdDateTime: "2026-12-01T00:00:00Z" },
        { id: "m2", from: { email: "sam@other.example", displayName: "Sam" }, summary: "Not them", createdDateTime: "2026-12-01T00:00:00Z" }] };
    }
    return { payload: {}, blocks: [] };
  } };
  const company = { key: "acme works", name: "Acme Works", domain: "acme.example", emails: new Set(["pat@acme.example", "lee@acme.example", "kim@acme.example"]), people: [] };
  const f = await C.companySources(col, company, cfg, {}, {});
  assert.deepEqual(asked, ["acme.example"], "one search for three people");
  const teams = f.sources.filter((s) => s.source === "Teams");
  assert.equal(teams.length, 1); assert.match(teams[0].reason, /Lee messaged us on Teams/);
  asked.length = 0;
  const free = { key: "gmail person", name: "Solo", domain: "gmail.com", emails: new Set(["a@gmail.com", "b@gmail.com"]), people: [] };
  await C.companySources(col, free, cfg, {}, {});
  assert.deepEqual(asked, ["a@gmail.com", "b@gmail.com"], "a personal domain is searched person by person");
});

test("v79: the bulk stage read never counts a colleague at Review + Email as company engaged", async () => {
  const asked = [];
  const reviewId = Object.keys(cfg.removeStages).find((id) => cfg.removeStages[id] === "Review + Email");
  const liveId = Object.keys(cfg.removeStages).find((id) => cfg.removeStages[id] !== "Review + Email");
  const col = fakeCol((key, tool, input) => {
    asked.push(...input.contact_stage_ids);
    return { contacts: [
      { id: "a1", name: "Alice", email: "alice@acme.example", organization_name: "Acme", contact_stage_id: reviewId, account: { name: "Acme", domain: "acme.example" } },
      { id: "a2", name: "Al", email: "al@acme.example", organization_name: "Acme", contact_stage_id: liveId, account: { name: "Acme", domain: "acme.example" } }] };
  });
  const r = await C.bulkStageContacts(col, cfg);
  assert.ok(!asked.includes(reviewId), "Review + Email is not asked for");
  const hits = r.byDomain.get("acme.example") || [];
  assert.deepEqual(hits.map((h) => h.fromPersonId), ["a2"]);
});

test("v79: a Switchboard room that is inactive, or a won't stage, does not make the company a client", async () => {
  const col = { cfg, call: async (key, tool) => {
    if (tool === "get_company") return { payload: { companies: [{ name: "Acme Works", domain: "acme.example", deals: [
      { id: "s1", name: "Old room", stage: "Proposal", room_status: "inactive" },
      { id: "s2", name: "Paused", stage: "Proposal - won't proceed yet" },
      { id: "s3", name: "Live room", stage: "Onboarding", room_status: "active" }] }] } };
    return { payload: {}, blocks: [] };
  } };
  const company = { key: "acme works", name: "Acme Works", domain: "acme.example", emails: new Set(["pat@acme.example"]), people: [] };
  const f = await C.companySources(col, company, cfg, {}, {});
  const sb = f.sources.filter((s) => s.source === "Switchboard");
  assert.deepEqual(sb.map((s) => s.kind), ["contact", "contact", "client"]);
});
// ---------- v79 (sources) ----------
const R = globalThis.SH_RULES;
const teamsAndMailCol = (asked) => ({ cfg, call: async (key, tool, input) => {
  if (tool === "chat_message_search") {
    asked.push(["teams", input.sender]);
    const all = [
      { id: "t1", from: { email: "pat@acme-corp.example", displayName: "Pat" }, summary: "Can we talk Business Central?", createdDateTime: "2026-12-01T00:00:00Z" },
      { id: "t2", from: { email: "lee.b@gmail.com", displayName: "Lee" }, summary: "Send the quote please", createdDateTime: "2026-12-02T00:00:00Z" },
      { id: "t3", from: { email: "stranger@gmail.com", displayName: "Stranger" }, summary: "Not them", createdDateTime: "2026-12-02T00:00:00Z" }];
    return { payload: {}, blocks: all.filter((m) => input.sender.includes("@") ? m.from.email === input.sender || m.from.email.startsWith("stranger") : m.from.email.endsWith("@" + input.sender)) };
  }
  if (tool === "outlook_email_search") {
    asked.push(["mail", input.sender]);
    const all = [
      { id: "o1", sender: "pat@acme-corp.example", from: { emailAddress: { address: "pat@acme-corp.example", name: "Pat" } }, subject: "Re: Dynamics", receivedDateTime: "2026-12-01T00:00:00Z" },
      { id: "o2", sender: "lee.b@gmail.com", from: { emailAddress: { address: "lee.b@gmail.com", name: "Lee" } }, subject: "Re: pricing", receivedDateTime: "2026-12-02T00:00:00Z" }];
    return { payload: {}, blocks: all.filter((m) => m.sender === input.sender) };
  }
  return { payload: {}, blocks: [] };
} });

test("Teams: the company domain is searched once, then each address off that domain by exact sender", async () => {
  const asked = [];
  const company = { key: "acme works", name: "Acme Works", domain: "acme.example", emails: new Set(["kim@acme.example", "pat@acme-corp.example", "lee.b@gmail.com"]), people: [] };
  const f = await C.companySources(teamsAndMailCol(asked), company, cfg, {}, {});
  assert.deepEqual(asked.filter((a) => a[0] === "teams").map((a) => a[1]), ["acme.example", "pat@acme-corp.example", "lee.b@gmail.com"]);
  const teams = f.sources.filter((s) => s.source === "Teams");
  assert.equal(teams.length, 2, "Pat at a second domain and Lee on gmail both count; the stranger does not");
  assert.ok(teams.some((s) => /Pat messaged us/.test(s.reason)) && teams.some((s) => /Lee messaged us/.test(s.reason)));
});

test("Outlook: the company domain is searched, then each address off that domain, so their mail is read", async () => {
  const asked = [];
  const company = { key: "acme works", name: "Acme Works", domain: "acme.example", emails: new Set(["kim@acme.example", "pat@acme-corp.example", "lee.b@gmail.com"]),
    people: [{ uid: "u1", email: "pat@acme-corp.example" }, { uid: "u2", email: "lee.b@gmail.com" }, { uid: "u3", email: "kim@acme.example" }] };
  const f = await C.companySources(teamsAndMailCol(asked), company, cfg, {}, {});
  assert.deepEqual(asked.filter((a) => a[0] === "mail").map((a) => a[1]), ["acme.example", "pat@acme-corp.example", "lee.b@gmail.com"]);
  assert.equal((f.personMail.u1 || []).length, 1, "Pat's mail from the second domain is read");
  assert.equal((f.personMail.u2 || []).length, 1, "Lee's gmail is read");
});

test("a personal email with no company name gets their own entry: Outlook and Teams are checked for them alone", async () => {
  const people = [
    { apolloId: "a1", email: "jo@gmail.com", domain: "gmail.com", company: "", companyKey: "", first: "Jo", last: "Test", name: "Jo Test" },
    { apolloId: "a2", email: "kim@acme.example", domain: "acme.example", company: "Acme Works", companyKey: "acme works", first: "Kim", last: "Test", name: "Kim Test" }];
  const comps = C.companiesOf(people, cfg);
  const solo = comps.find((c) => c.id === "e:jo@gmail.com");
  assert.ok(solo && solo.personOnly, "the gmail person is not skipped");
  assert.deepEqual([...solo.emails], ["jo@gmail.com"]);
  const asked = [];
  const col = { cfg, call: async (key, tool, input) => {
    asked.push(tool);
    if (tool === "chat_message_search") return { payload: {}, blocks: [{ id: "t9", from: { email: "jo@gmail.com", displayName: "Jo" }, summary: "Following up on Azure", createdDateTime: "2026-12-03T00:00:00Z" }] };
    return { payload: {}, blocks: [] };
  } };
  const f = await C.companySources(col, solo, cfg, { hubspot: { byKey: new Map([["", [{ id: "h", name: "Blank", lifecycle: "customer" }]]]), byDomain: new Map() } }, {});
  assert.ok(asked.includes("outlook_email_search") && asked.includes("chat_message_search"));
  assert.ok(!asked.includes("get_company") && !asked.includes("search_meetings"), "no company lookups with no company");
  assert.equal(f.sources.length, 0, "nothing filed under a blank company");
  assert.equal((f.personTeams.a1 || []).length, 1, "Jo's Teams message is kept as theirs");
  const res = R.evaluateRun({ cfg, now: Date.parse("2026-12-10T00:00:00Z"), target: { id: "T", name: "T" }, sequences: {}, product: "m365",
    people: [{ apolloId: "a1", uid: "a1", email: "jo@gmail.com", domain: "gmail.com", company: "", companyKey: "", name: "Jo Test", enrollments: [], deals: [], customText: "", teamsMessages: f.personTeams.a1 }], colleagues: [], companySources: [] });
  assert.ok(res.people[0].findings.some((x) => x.source === "Teams" && /Messaged us on Teams/.test(x.reason)), "it becomes a finding for Jo");
});

test("guessProduct: whole words only, so Enterprise and Interpreting are not Dynamics", () => {
  assert.equal(C.guessProduct("Microsoft 365 Enterprise"), "m365");
  assert.equal(C.guessProduct("Enterprise Outbound"), "");
  assert.equal(C.guessProduct("Interpreting Services Q1"), "");
  assert.equal(C.guessProduct("Enterprise M365 Outreach"), "m365");
  assert.equal(C.guessProduct("Dynamics Sequence"), "dynamics");
  assert.equal(C.guessProduct("Dynamics 365 Sales"), "dynamics");
  assert.equal(C.guessProduct("ERP Outbound"), "dynamics");
  assert.equal(C.guessProduct("CRM and Microsoft 365"), "both");
  assert.equal(C.guessProduct("M365//Dynamics//Licensing"), "both");
});

test("HubSpot pre-batch on a resumed recheck pass starts at the cursor, same as the pass itself", () => {
  assert.deepEqual(C.peopleLeft(5, null, 2), [2, 3, 4]);
  assert.deepEqual(C.peopleLeft(5, [4, 1, 3], 2), [3], "people already rechecked are not read again");
  assert.deepEqual(C.peopleLeft(3, [2, 0], 0), [2, 0]);
});

test("v79 review: product names with no spaces still read as Dynamics", () => {
  const C = globalThis.SH_COLLECT;
  assert.equal(C.guessProduct("Dynamics365 Outbound"), "dynamics");
  assert.equal(C.guessProduct("D365Sales"), "dynamics");
  assert.equal(C.guessProduct("BusinessCentral Q1"), "dynamics");
  assert.equal(C.guessProduct("ERPs and CRMs"), "dynamics");
  assert.equal(C.guessProduct("Microsoft 365 Enterprise"), "m365");
  assert.equal(C.guessProduct("Dynamics365+M365"), "both");
});
