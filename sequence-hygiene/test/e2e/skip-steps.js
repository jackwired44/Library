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
    apollo_tasks_complete: (i) => { writes.push(["complete", i]); return { task: { id: i.id, status: "completed" } }; },
    apollo_tasks_skip: (i) => { writes.push(["skip", i]); if (i.id === "task5") throw { code: "tool_error", message: "Task controlled by a workflow approval" }; return { task: { id: i.id, status: "skipped" } }; },
  };
  const mcp = {
    async listTools() { return { servers: ["Apollo.io", "HubSpot", "Echo MCP", "WiredCIO Switchboard", "WiredCIO PSA", "Microsoft 365"].map((s) => ({ server: s, authStatus: "connected", tools: [{ name: "x" }] })) }; },
    async callTool(server, tool, input) {
      const out = tools[tool](input);
      if (out === null) return { content: [{ type: "text", text: JSON.stringify({ moreResults: false }) }], payload: null };
      return { content: [{ type: "text", text: JSON.stringify(out) }], payload: out };
    },
  };
  const deepFreeze = (o) => { if (o && typeof o === "object") { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
  const docs = { _m: JSON.parse(sessionStorage.getItem("mockdb") || "{}"), has(k) { return k in this._m; }, get(k) { return this._m[k]; }, set(k, v) { this._m[k] = v; sessionStorage.setItem("mockdb", JSON.stringify(this._m)); }, delete(k) { delete this._m[k]; sessionStorage.setItem("mockdb", JSON.stringify(this._m)); }, entries() { return Object.entries(this._m); } };
  if (!sessionStorage.getItem("noActor") && !docs.has("data/users/u1/actor")) docs.set("data/users/u1/actor", { kind: "actor", id: "uJack", name: "Test Person" });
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
  await pg.click('button.nav-item:has-text("Skip steps")');
  await pg.waitForSelector("select[data-act='skip-seq'] option[value='bbbbbbbbbbbbbbbbbbbbbbbb']", { state: "attached" });
  await pg.selectOption("select[data-act='skip-seq']", "bbbbbbbbbbbbbbbbbbbbbbbb");
  await pg.waitForSelector(".skip-table");
  const metric = async (k) => Number(await pg.textContent(`.metric:has(.metric-k:text-is("${k}")) .metric-v`));
  ok(await metric("Open tasks") === 150, "all pages read, stray task from another sequence dropped");
  ok(await metric("Overdue") === 60, "overdue counted");
  const rows = await pg.$$eval(".skip-table tbody tr:not(.sub-row)", (r) => r.map((x) => x.innerText.replace(/\s+/g, " ").trim()));
  ok(rows.length === 2 && /Step 1 Call 120 60/.test(rows[0]) && /Step 3 LinkedIn message 30/.test(rows[1]), "grouped by step: " + rows.join(" | "));
  await pg.click("input[data-act='skip-group'] >> nth=0");
  ok(await metric("Picked") === 120, "ticking step 1 picks all 120");
  await pg.click("input[data-act='skip-group'] >> nth=0");
  ok(await metric("Picked") === 0, "unticking clears it");
  await pg.click("button[data-act='skip-expand'] >> nth=1");
  await pg.click("input[data-act='skip-one'][data-id='task121']");
  await pg.click("input[data-act='skip-one'][data-id='task122']");
  ok(await metric("Picked") === 2, "one-by-one picks");
  await pg.click("button[data-act='skip-clear']");
  await pg.click("button[data-act='skip-all-overdue']");
  ok(await metric("Picked") === 60, "pick all overdue");
  await pg.click("button[data-act='skip-clear']");
  await pg.click("button[data-act='skip-all']");
  ok(await metric("Picked") === 150, "pick all");
  await pg.click("button[data-act='skip-clear']");
  await pg.click("input[data-act='skip-group'] >> nth=0");
  await pg.fill("input[data-act='skip-note']", "Clearing step 1");
  await pg.dispatchEvent("input[data-act='skip-note']", "change");
  await pg.click("button[data-kind='skipTasks']");
  ok(await pg.isVisible(".confirm >> text=Skip 120 tasks"), "confirm states the count");
  ok((await pg.$$(".confirm .names li")).length === 120, "confirm lists every task");
  ok(await pg.evaluate(() => window.__writes.length) === 0, "nothing written before confirming");
  await pg.click(".confirm button[data-act='do-confirm']");
  await pg.waitForSelector(".toast", { timeout: 15000 });
  const skips = (await pg.evaluate(() => window.__writes)).filter((x) => x[0] === "skip");
  ok(skips.length === 120 && skips.every((x) => x[1].note === "Clearing step 1") && new Set(skips.map((x) => x[1].id)).size === 120, "120 skip calls, each once, with the note");
  ok(skips.every((x) => Number(x[1].id.slice(4)) < 120), "only step-1 tasks skipped");
  ok(await metric("Open tasks") === 31, "skipped tasks leave the list; the failed one stays");
  ok(await pg.isVisible("text=Task controlled by a workflow approval"), "failure shown in the log");
  ok(await metric("Picked") === 1, "failed task stays picked to retry");
  await pg.click("button[data-act='skip-clear']");
  if (!(await pg.$("input[data-act='skip-one'][data-id='task125']"))) await pg.click("button[data-act='skip-expand'] >> nth=1");
  await pg.click("input[data-act='skip-one'][data-id='task125']");
  await pg.click("input[data-act='skip-one'][data-id='task126']");
  await pg.click("button[data-kind='skipRemove']");
  ok(await pg.isVisible(".confirm >> text=Take 2 people out"), "take-out confirm");
  await pg.click(".confirm button[data-act='do-confirm']");
  await pg.waitForTimeout(500);
  const rem = (await pg.evaluate(() => window.__writes)).filter((x) => x[0] === "remove");
  ok(rem.length === 1 && rem[0][1].emailer_campaign_ids[0] === "bbbbbbbbbbbbbbbbbbbbbbbb" && rem[0][1].contact_ids.join() === "p125,p126", "one call for exactly those 2 people in that sequence: " + JSON.stringify(rem[0] && rem[0][1]));
  ok(await metric("Open tasks") === 29, "their tasks leave the list");
  // Complete: same pick, its own confirm warning about the next step's auto email, apollo_tasks_complete only.
  await pg.click("input[data-act='skip-one'][data-id='task127']");
  await pg.click("input[data-act='skip-one'][data-id='task128']");
  await pg.click("button[data-kind='completeTasks']");
  ok(await pg.isVisible(".confirm >> text=Complete 2 tasks"), "complete confirm states the count");
  ok(await pg.isVisible(".confirm >> text=automatic email"), "complete confirm warns the next step can send an email");
  const before = (await pg.evaluate(() => window.__writes)).length;
  await pg.click(".confirm button[data-act='cancel-confirm'] >> nth=-1");
  ok((await pg.evaluate(() => window.__writes)).length === before, "cancel writes nothing");
  await pg.click("button[data-kind='completeTasks']");
  await pg.click(".confirm button[data-act='do-confirm']");
  await pg.waitForFunction(() => window.__writes.filter((x) => x[0] === "complete").length === 2, null, { timeout: 15000 });
  const comp = (await pg.evaluate(() => window.__writes)).filter((x) => x[0] === "complete");
  ok(comp.map((x) => x[1].id).sort().join() === "task127,task128" && comp.every((x) => x[1].note === "Clearing step 1"), "complete called once each for exactly the picked tasks, with the note");
  ok((await pg.evaluate(() => window.__writes)).filter((x) => x[0] === "skip").length === 120, "complete never calls skip");
  await pg.waitForTimeout(300);
  ok(await metric("Open tasks") === 27, "completed tasks leave the list");
  ok(await pg.isVisible("text=Completed step"), "log shows completed");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await b.close(); server.close();
})();
