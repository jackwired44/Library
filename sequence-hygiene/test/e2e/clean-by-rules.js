// Browser test with a fake window.claude (made-up data only). Run all: npm run e2e
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs");
const server = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(fs.readFileSync(require("path").join(__dirname, "../../dist/sequence-hygiene.html"))); }).listen(0);
const path = () => `http://127.0.0.1:${server.address().port}/`;
const mock = () => {
  const writes = []; window.__writes = writes; window.__downloads = [];
  const T = "aaaaaaaaaaaaaaaaaaaaaaaa", OTHER = "bbbbbbbbbbbbbbbbbbbbbbbb", CALLSEQ = "cccccccccccccccccccccccc";
  const contact = (id, first, company, domain, extra = {}) => ({ id, name: `${first} Test`, first_name: first, last_name: "Test", email: `${first.toLowerCase()}@${domain}`, email_status: "verified", title: "Controller", last_activity_date: "2026-11-25T00:00:00Z", organization_name: company, account: { id: `acc${id}`, domain }, typed_custom_fields: { f: "Wants Dynamics 365 Business Central" }, contact_campaign_statuses: [{ emailer_campaign_id: T, emailer_campaign_name: "Target Emails", status: "paused", added_at: "2026-11-20T00:00:00Z", send_email_from_email_account_id: "mbox1" }, ...(extra.statuses || [])], deals: [], ...extra.over });
  const people = [
    contact("c1", "Alpha", "Alpha Works", "alpha.example"),
    contact("c2", "Beta", "Beta Foods", "beta.example"),
    contact("c3", "Gamma", "Gamma Co", "gamma.example"),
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
    apollo_tasks_search: (i) => {
      const all = [];
      if (i.emailer_campaign_id === T) { for (const c of ["c1", "c2", "c3", "c4"]) all.push({ id: `t-${c}`, type: "phone_call", status: "scheduled", due_date: "2026-11-20", adherence_status: "open", contact: { id: c, name: `${c} Test` }, sequence: { id: T, name: "Target", step_position: 1 } }); return { tasks: all, pagination: { page: 1, per_page: 100, total_entries: 4, total_pages: 1 } }; }
      for (let n = 0; n < 150; n++) all.push({ id: `task${n}`, type: n < 120 ? "phone_call" : "linkedin_step_message", status: "scheduled", due_date: "2026-11-1" + (n % 9), adherence_status: n < 60 ? "overdue" : "open",
        contact: { id: `p${n}`, name: `Person ${n}` }, sequence: { id: i.emailer_campaign_id, name: "Other Seq", step_position: n < 120 ? 1 : 3 } });
      all.push({ id: "stray", type: "phone_call", contact: { id: "zz", name: "Stray" }, sequence: { id: "nope", step_position: 1 } });
      const per = i.per_page, page = i.page;
      return { tasks: all.slice((page - 1) * per, page * per), pagination: { page, per_page: per, total_entries: all.length, total_pages: Math.ceil(all.length / per) } };
    },
    apollo_tasks_skip: (i) => { writes.push(["skip", i]); if (i.id === "task5") throw { code: "tool_error", message: "Task controlled by a workflow approval" }; return { task: { id: i.id, status: "skipped" } }; },
  };
  const mcp = {
    async listTools() { return { servers: ["Apollo.io", "HubSpot", "Echo MCP", "WiredCIO Switchboard", "Microsoft 365"].map((s) => ({ server: s, authStatus: "connected", tools: [{ name: "x" }] })) }; },
    async callTool(server, tool, input) {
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
  const errors = []; pg.on("pageerror", (e) => errors.push(e.message)); pg.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await pg.addInitScript(mock);
  await pg.goto(path());
  const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) process.exitCode = 1; };
  const nav = (t) => pg.click(`button.nav-item:has-text("${t}")`);
  const T = "aaaaaaaaaaaaaaaaaaaaaaaa";
  const metric = async (k) => Number(await pg.textContent(`.metric:has(.metric-k:text-is("${k}")) .metric-v`));
  // No check yet: the screen offers to run the rules, and that button lands on Run a check with this sequence picked.
  await nav("Skip steps");
  await pg.waitForSelector(`select[data-act='skip-seq'] option[value='${T}']`, { state: "attached" });
  await pg.selectOption("select[data-act='skip-seq']", T);
  await pg.waitForSelector(".skip-table");
  ok(await pg.isVisible(".rules-card >> text=Run the rules on this sequence"), "offers to run the rules first");
  await pg.click("button[data-act='skip-run-check']");
  ok((await pg.inputValue("#seq-pick")) === T, "Run a check opens with this sequence picked");
  await pg.click("text=Start check");
  await pg.waitForSelector(".buckets", { timeout: 15000 });
  // Back on Skip steps: rule removes are marked and can be picked in one click.
  await nav("Skip steps");
  await pg.click("button[data-act='skip-load']");
  await pg.waitForSelector(".skip-table");
  ok(await pg.isVisible(".rules-card >> text=Pick the 3 to finish"), "rules card counts the 3 to finish with open tasks");
  ok(await pg.isVisible(".skip-table >> text=3 to finish"), "step row shows how many the rules finish");
  await pg.click("button[data-act='skip-pick-rules']");
  ok(await metric("Picked") === 3, "picks exactly the rule removes");
  await pg.click("button[data-act='skip-expand'] >> nth=0");
  ok((await pg.$$(".skip-names .tag.bad")).length === 3, "each rule remove tagged on its row");
  await pg.click("button[data-kind='skipRemove']");
  ok(await pg.isVisible(".confirm >> text=Take 3 people out"), "confirm lists them");
  await pg.click(".confirm button[data-act='do-confirm']");
  await pg.waitForTimeout(500);
  const rem = (await pg.evaluate(() => window.__writes)).filter((x) => x[0] === "remove");
  ok(rem.length === 1 && rem[0][1].contact_ids.slice().sort().join() === "c1,c2,c3" && rem[0][1].mode === "stop", "one call finishing c1, c2, c3 (Finish is the default): " + JSON.stringify(rem[0] && rem[0][1]));
  ok(await metric("Open tasks") === 1, "only the keeper's task is left");
  ok(await pg.isVisible(".rules-card >> text=3 already taken out"), "rules card counts them as taken out");
  ok(!(await pg.isVisible("text=were read")), "no stale 'reported vs read' note");
  await nav("Apply");
  ok((await pg.$$("input[data-act='readd-pick']")).length === 3, "Apply can re-add the 3 taken out from Skip steps");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await b.close(); server.close();
})();
