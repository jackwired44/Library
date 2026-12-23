// Run a check: the step filter checks only people on the picked steps. Fake window.claude, made-up data only.
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs");
const server = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(fs.readFileSync(require("path").join(__dirname, "../../dist/sequence-hygiene.html"))); }).listen(0);
const path = () => `http://127.0.0.1:${server.address().port}/`;
const mock = () => {
  const writes = []; window.__writes = writes; window.__downloads = [];
  const T = "aaaaaaaaaaaaaaaaaaaaaaaa", OTHER = "bbbbbbbbbbbbbbbbbbbbbbbb", CALLSEQ = "cccccccccccccccccccccccc";
  const contact = (id, first, company, domain, extra = {}) => ({ id, name: `${first} Test`, first_name: first, last_name: "Test", email: `${first.toLowerCase()}@${domain}`, email_status: "verified", title: "Controller", last_activity_date: "2026-11-25T00:00:00Z", organization_name: company, account: { id: `acc${id}`, domain }, typed_custom_fields: { f: "Wants Dynamics 365 Business Central" }, contact_campaign_statuses: [{ emailer_campaign_id: T, emailer_campaign_name: "Target Emails", status: "paused", current_step_position: extra.step || 1, added_at: "2026-11-20T00:00:00Z", send_email_from_email_account_id: "mbox1" }, ...(extra.statuses || [])], deals: [], ...extra.over });
  const people = [
    contact("c1", "Alpha", "Alpha Works", "alpha.example"),
    contact("c2", "Beta", "Beta Foods", "beta.example", { step: 2 }),
    contact("c3", "Gamma", "Gamma Co", "gamma.example", { step: 2 }),
    contact("c4", "Delta", "Delta LLC", "delta.example", { statuses: [{ emailer_campaign_id: OTHER, emailer_campaign_name: "Other Seq", status: "active", current_step_position: 2, added_at: "2026-11-01T00:00:00Z" }] }),
  ];
  const tools = {
    apollo_emailer_campaigns_search: () => ({ pagination: { total_pages: 1 }, emailer_campaigns: [
      { id: T, name: "Target Emails (Dynamics)", active: false, num_steps: 2, emailer_steps: [{ position: 1, type: "auto_email" }, { position: 2, type: "auto_email" }], unique_delivered: 0 },
      { id: OTHER, name: "Other Seq", active: true, num_steps: 3, emailer_steps: [{ position: 1, type: "call" }, { position: 2, type: "auto_email" }, { position: 3, type: "call" }] },
      { id: CALLSEQ, name: "Dynamics Call Seq", active: true, num_steps: 2, emailer_steps: [{ position: 1, type: "call" }, { position: 2, type: "call" }] }] }),
    apollo_contacts_search: (i) => {
      if (i.emailer_campaign_ids && i.emailer_campaign_ids[0] === T) return { contacts: people, pagination: { total_entries: 4, total_pages: 1 } };
      if (i.emailer_campaign_ids) return { contacts: [], pagination: { total_entries: 0, total_pages: 1 } };
      return { contacts: people.filter((p) => p.email === i.q_keywords), pagination: { total_pages: 1 } };
    },
    apollo_phone_calls_search: (i) => i.q_keywords ? ({ pagination: { total_pages: 1 }, phone_calls: i.q_keywords === "spoke" ? [
      { id: "kx", contact_id: "colleagueA", phone_call_outcome_id: "66203bd7183e31042298047d", duration: 0, start_time: "2026-08-01T15:00:00Z", note_text: "Jack spoke with Ann about Business Central. Ann said they are evaluating partners.\nCalled +15555550111 (WORK). Recording: https://app.trellus.ai/transcripts?id=fakeA", contact: { id: "colleagueA", name: "Ann Other", title: "CFO", organization_name: "Alpha Works", email: "ann@alpha.example" }, account: { domain: "alpha.example" } }] : [] }) : ({ pagination: { total_pages: 1 }, phone_calls: i.contact_id === "c2" ? [
      { id: "k1", contact_id: "c2", phone_call_outcome_id: "66203bd7183e31042298047d", duration: 0, start_time: "2026-11-10T15:00:00Z", caller_name: "Jack", note_text: "Jack spoke with Beta about Business Central. Beta said they are evaluating vendors and asked for pricing.\nCalled +15555550100 (MOBILE). Recording: https://app.trellus.ai/transcripts?id=fake1" },
      { id: "k2", contact_id: "SOMEONE_ELSE", phone_call_outcome_id: "6a024dabd777bd000d626376", duration: 300 }] : [] }),
    apollo_emailer_messages_search: () => ({ pagination: { total_pages: 1 }, emailer_messages: [] }),
    search_crm_objects: () => ({ results: [], total: 0 }),
    search_meetings: (i) => ({ meetings: (!i.company && (!i.track || i.track === "Sales")) || /gamma/i.test(i.company || "") ? [{ id: "m1", title: "Gamma Co: Discovery", company: "Gamma Co.", track: "Sales", type: "Discovery", started_at: "2026-09-01T15:00:00Z", people: ["Someone Else"], url: "https://echo.example/m/m1" }] : [] }),
    get_company: () => ({ matches: 0, companies: [] }),
    whoami: () => ({}),
    find_account: () => ({ accounts: [] }),
    chat_message_search: () => null,
    outlook_email_search: () => { if (!window.__throttled) { window.__throttled = true; throw { code: "tool_error", message: 'RATE_LIMITED: Microsoft Graph is rate limiting requests. {"retryAfterSeconds": 1}' }; } return null; },
    outlook_calendar_search: () => null,
    apollo_emailer_campaigns_remove_or_stop_contact_ids: (i) => { writes.push(["remove", i]); return { ok: true }; },
    apollo_emailer_campaigns_add_contact_ids: (i) => { writes.push(["add", i]); return { contacts: [] }; },
  };
  const mcp = {
    async listTools() { return { servers: ["Apollo.io", "HubSpot", "Echo MCP", "WiredCIO Switchboard", "Microsoft 365"].map((s) => ({ server: s, authStatus: "connected", tools: [{ name: "x" }] })) }; },
    async callTool(server, tool, input) {
      (window.__calls = window.__calls || []).push([tool, input]);
      const out = tools[tool](input);
      if (out === null) return { content: [{ type: "text", text: JSON.stringify({ moreResults: false }) }], payload: null };
      return { content: [{ type: "text", text: JSON.stringify(out) }], payload: out };
    },
  };
  const deepFreeze = (o) => { if (o && typeof o === "object") { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
  const docs = { _m: JSON.parse(sessionStorage.getItem("mockdb") || "{}"), has(k) { return k in this._m; }, get(k) { return this._m[k]; }, set(k, v) { this._m[k] = v; sessionStorage.setItem("mockdb", JSON.stringify(this._m)); }, delete(k) { delete this._m[k]; sessionStorage.setItem("mockdb", JSON.stringify(this._m)); }, entries() { return Object.entries(this._m); } };
  if (!sessionStorage.getItem("noActor") && !docs.has("data/users/u1/actor")) docs.set("data/users/u1/actor", { kind: "actor", id: "uJack", name: "Test Person" });
  // This test was written when a call-summary reading finished people on its own; keep that setting here (the default now sends them to Review).
  if (!docs.has("data/users/u1/settings")) docs.set("data/users/u1/settings", { kind: "settings", inferredFinish: "finish" });
  const db = { collection: (p) => ({
    doc: (id) => ({ get: async () => ({ exists: docs.has(`${p}/${id}`), data: () => deepFreeze(JSON.parse(JSON.stringify(docs.get(`${p}/${id}`)))) }), set: async (v) => { docs.set(`${p}/${id}`, JSON.parse(JSON.stringify(v))); }, delete: async () => { docs.delete(`${p}/${id}`); } }),
    where: (k, op, v) => ({ get: async () => ({ docs: [...docs.entries()].filter(([key, d]) => key.startsWith(p + "/") && d[k] === v).map(([, d]) => ({ data: () => deepFreeze(JSON.parse(JSON.stringify(d))) })) }) }),
  }) };
  const user = { id: async () => "u1" };
  const downloads = { save: async (r) => { window.__downloads.push(r); return {}; } };
  window.claude = { use: async (n) => ({ mcp, db, user, downloads }[n] || null) };
};
(async () => {
  const b = await chromium.launch();
  const pg = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = []; pg.on("pageerror", (e) => errors.push(e.message));
  await pg.addInitScript(mock);
  await pg.goto(path());
  const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) process.exitCode = 1; };
  await pg.click('button.nav-item:has-text("Run a check")');
  await pg.waitForSelector("#seq-pick option[value='aaaaaaaaaaaaaaaaaaaaaaaa']", { state: "attached" });
  await pg.selectOption("#seq-pick", "aaaaaaaaaaaaaaaaaaaaaaaa");
  ok(await pg.isVisible(".step-pick button.on:has-text('All steps')"), "defaults to all steps");
  ok(await pg.isVisible(".step-pick >> text=1 · Automatic email") && await pg.isVisible(".step-pick >> text=2 · Automatic email"), "one chip per step, with its type");
  await pg.click(".step-pick button:has-text('2 · Automatic email')");
  ok(await pg.isVisible(".step-pick button.on:has-text('2 · Automatic email')") && !(await pg.isVisible(".step-pick button.on:has-text('All steps')")), "picking a step turns All off");
  ok(await pg.isVisible(".step-pick >> text=people sitting on step 2"), "explains what will be checked");
  if (process.env.SHOTS) await pg.screenshot({ path: process.env.SHOTS + "/step-filter.png" });
  await pg.click("text=Start check");
  await pg.waitForSelector(".buckets", { timeout: 15000 });
  const names = await pg.$$eval("tbody tr", (rs) => rs.map((r) => r.textContent));
  const has = (n) => names.some((t) => t.includes(n));
  ok(has("Beta Test") && has("Gamma Test"), "people on step 2 are checked");
  ok(!has("Alpha Test") && !has("Delta Test"), "people on step 1 are not in the results");
  const calls = await pg.evaluate(() => window.__calls);
  const perPerson = calls.filter(([t, i]) => t === "apollo_phone_calls_search" && i && i.contact_id).map(([, i]) => i.contact_id);
  ok(!perPerson.includes("c1") && !perPerson.includes("c4"), `no per-person Apollo lookups for skipped people (${[...new Set(perPerson)].join(",")})`);
  ok(await pg.isVisible(".side-run >> text=Step 2 only"), "the open check says which step it covered");
  ok(calls.every(([t]) => !/remove|add_contact|skip|complete|update|create/.test(t)), "nothing was written to Apollo");
  // picking another sequence resets the filter
  await pg.click('button.nav-item:has-text("Run a check")');
  await pg.selectOption("#seq-pick", "bbbbbbbbbbbbbbbbbbbbbbbb");
  ok(await pg.isVisible(".step-pick button.on:has-text('All steps')"), "a new sequence starts on all steps");
  await pg.click(".step-pick button:has-text('1 · Call')");
  await pg.click(".step-pick button:has-text('3 · Call')");
  ok(await pg.isVisible(".step-pick >> text=people sitting on steps 1, 3"), "more than one step can be picked");
  await pg.click(".step-pick button:has-text('All steps')");
  ok(await pg.isVisible(".step-pick button.on:has-text('All steps')"), "All steps clears the filter");
  ok(errors.length === 0, `no page errors (${errors.join(" | ")})`);
  await b.close(); server.close();
})();
