// Browser test with a fake window.claude (made-up data only). Run all: npm run e2e
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs");
const server = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(fs.readFileSync(require("path").join(__dirname, "../../dist/sequence-hygiene.html"))); }).listen(0);
const path = () => `http://127.0.0.1:${server.address().port}/`;
const mock = () => {
  const writes = []; window.__writes = writes; window.__downloads = [];
  const T = "aaaaaaaaaaaaaaaaaaaaaaaa", OTHER = "bbbbbbbbbbbbbbbbbbbbbbbb", CALLSEQ = "cccccccccccccccccccccccc";
  const stepOf = { c1: 2 }; const contact = (id, first, company, domain, extra = {}) => ({ id, name: `${first} Test`, first_name: first, last_name: "Test", email: `${first.toLowerCase()}@${domain}`, email_status: "verified", title: "Controller", last_activity_date: "2026-11-25T00:00:00Z", organization_name: company, account: { id: `acc${id}`, domain }, typed_custom_fields: { f: "Wants Dynamics 365 Business Central" }, contact_campaign_statuses: [{ emailer_campaign_id: T, emailer_campaign_name: "Target Emails", status: "paused", added_at: "2026-11-20T00:00:00Z", send_email_from_email_account_id: "mbox1", current_step_position: stepOf[id] || 1 }, ...(extra.statuses || [])], deals: [], ...extra.over });
  const people = [
    contact("c1", "Alpha", "Alpha Works", "alpha.example"),
    contact("c2", "Beta", "Beta Foods", "beta.example"),
    contact("c3", "Gamma", "Gamma Co", "gamma.example"),
    contact("c4", "Delta", "Delta LLC", "delta.example", { over: { contact_campaign_statuses: [{ emailer_campaign_id: T, emailer_campaign_name: "Target Emails", status: "finished", inactive_reason: "talked on phone", added_at: "2026-11-20T00:00:00Z" }] } }),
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
    apollo_phone_calls_search: (i) => { window.__personCalls = window.__personCalls || []; if (i.contact_id && !window.__rl) { window.__rl = true; throw { code: "tool_error", message: "RATE_LIMIT per minute, retry_after_seconds: 1" }; } if (i.contact_id) window.__personCalls.push(i); return tools.__calls(i); },
    __calls: (i) => i.q_keywords ? ({ pagination: { total_pages: 1 }, phone_calls: i.q_keywords === "spoke" ? [
      { id: "kx", contact_id: "colleagueA", phone_call_outcome_id: "66203bd7183e31042298047d", duration: 0, start_time: "2026-08-01T15:00:00Z", note_text: "Jack spoke with Ann about Business Central. Ann said they are evaluating partners.\nCalled +15555550111 (WORK). Recording: https://app.trellus.ai/transcripts?id=fakeA", contact: { id: "colleagueA", name: "Ann Other", title: "CFO", organization_name: "Alpha Works", email: "ann@alpha.example" }, account: { domain: "alpha.example" } }] : [] }) : ({ pagination: { total_pages: 1 }, phone_calls: i.contact_id === "c2" ? [
      { id: "k1", contact_id: "c2", phone_call_outcome_id: "66203bd7183e31042298047d", duration: 0, start_time: "2026-11-10T15:00:00Z", caller_name: "Jack", note_text: "Jack spoke with Beta about Business Central. Beta said they are evaluating vendors and asked for pricing.\nCalled +15555550100 (MOBILE). Recording: https://app.trellus.ai/transcripts?id=fake1" },
      { id: "k2", contact_id: "SOMEONE_ELSE", phone_call_outcome_id: "6a024dabd777bd000d626376", duration: 300 }] : [], faceting: { phone_call_stats_facets: i.contact_id === "c3" ? [{ value: "6a024dabd777bd000d626376", display_name: "Meeting Booked", count: 1 }, { value: "66203bd7183e31042298047d", display_name: "No Answer", count: 4 }] : [] } }),
    apollo_emailer_messages_search: (i) => { window.__msgCalls = window.__msgCalls || []; window.__msgCalls.push(i); return { pagination: { total_pages: 1 }, emailer_messages: i.emailer_campaign_id === OTHER && (i.emailer_message_stats || [])[0] === "replied" ? [{ id: "m-c1", contact_id: "c1", status: "completed", replied: true, subject: "Quick question" }] : [] }; },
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
  const T = "aaaaaaaaaaaaaaaaaaaaaaaa", OTHER = "bbbbbbbbbbbbbbbbbbbbbbbb";
  await nav("Run a check");
  await pg.waitForSelector(`#seq-pick option[value='${T}']`, { state: "attached" });
  // Queue: pick Target, add it; pick Other, add it; start runs Target then Other.
  await pg.selectOption("#seq-pick", OTHER);
  await pg.click("button[data-act='queue-add']");
  ok((await pg.$$(".queue-list li")).length === 1, "a sequence can be queued");
  await pg.selectOption("#seq-pick", T);
  await pg.click("text=Start check");
  await pg.waitForSelector(".buckets", { timeout: 20000 });
  const count = async (k) => Number(await pg.textContent(`.bucket.b-${k} .b-count`));
  const total = (await count("REMOVE")) + (await count("REVIEW")) + (await count("KEEP")) + (await count("CONFLICTS"));
  ok(total === 3, `finished person (Delta) not checked: ${total} people in the results`);
  ok(/Finish/.test(await pg.textContent(".bucket.b-REMOVE")) && !/Remove/.test(await pg.textContent(".buckets")), "the take-out bucket is called Finish");
  await pg.click("button.person:has-text('Beta Test')");
  const when = await pg.$$eval(".drawer .findings .why-when", (x) => x.map((y) => y.textContent));
  ok(when.some((t) => /Nov 10, 2026 · \d+d ago/.test(t)), "each Why shows when it happened: " + when.join(" | "));
  await pg.click(".drawer button[aria-label='Close']");
  const personCalls = await pg.evaluate(() => (window.__personCalls || []).filter((x) => x.contact_id));
  ok(personCalls.every((x) => x.per_page === 1 && x.sort_by_field === "duration"), "one fast call lookup per person");
  ok(!personCalls.some((x) => x.contact_id === "c4"), "no Apollo calls spent on the finished person");
  const msgs = await pg.evaluate(() => window.__msgCalls || []);
  ok(msgs.length > 0 && msgs.every((x) => x.emailer_campaign_id && !x.q_keywords), "emails read in bulk per sequence, never per person");
  ok(await pg.isVisible("tbody tr:has-text('Alpha Test') >> text=Replied"), "bulk reply attached to the right person");
  ok(await pg.isVisible("tbody tr:has-text('Gamma Test')"), "Gamma is a remove");
  await pg.click("button.person:has-text('Gamma Test')");
  ok(await pg.isVisible(".drawer >> text=Meeting booked"), "meeting booked counted from the outcome totals");
  await pg.click(".drawer button[aria-label='Close']");
  // Step filter
  await pg.click("button[data-act='toggle-filters']");
  const opts = await pg.$$eval("#f-step option", (o) => o.map((x) => x.textContent));
  ok(opts.some((t) => /Step 2 \(1\)/.test(t)) && opts.some((t) => /Step 1 \(/.test(t)), "step filter lists the steps with counts: " + opts.join(" | "));
  await pg.selectOption("#f-step", "2");
  const shown = await pg.$$eval("tbody button.person", (x) => x.map((y) => y.textContent.trim()));
  ok(shown.length === 1 && /Alpha/.test(shown[0]), "filtering to step 2 shows only Alpha: " + shown.join(","));
  // The next queued sequence checks in the background and never replaces the review in progress:
  // it opens only when you click Next sequence.
  await pg.waitForSelector(".next-strip.ready:has-text('Other Seq is checked')", { timeout: 30000 });
  ok(/Target Emails/.test(await pg.textContent(".pagebar h1 + p")), "first check stays open while the next one checks");
  ok(await pg.isVisible("tbody button.person:has-text('Alpha')"), "and its people are still on screen");
  ok(await pg.isVisible("button[data-act='open-run']:has-text('Next sequence')"), "review offers Next sequence once the next check is done");
  await pg.click("button[data-act='open-run']:has-text('Next sequence')");
  await pg.waitForFunction(() => /Other Seq/.test(document.querySelector(".side-run .run-name")?.textContent || ""), null, { timeout: 20000 });
  await pg.waitForSelector(".buckets", { timeout: 20000 });
  ok(!(await pg.isVisible("text=Next in the queue")), "queue is empty after the last one");
  // A short Apollo limit was waited out: the first check finished without pausing.
  ok(await pg.evaluate(() => window.__rl === true), "a short Apollo limit happened during the first check and was waited out");
  // Re-check the same sequence: saved call results and bulk reads are reused.
  const before = await pg.evaluate(() => ({ calls: (window.__personCalls || []).length, msgs: (window.__msgCalls || []).length }));
  await pg.click('button.nav-item:has-text("Run a check")');
  await pg.selectOption("#seq-pick", T);
  await pg.click("text=Start check");
  await pg.waitForFunction(() => /Target Emails/.test(document.querySelector(".side-run .run-name")?.textContent || "") && document.querySelector(".buckets"), null, { timeout: 20000 });
  await pg.waitForTimeout(500);
  const after = await pg.evaluate(() => ({ calls: (window.__personCalls || []).length, msgs: (window.__msgCalls || []).length }));
  ok(after.calls === before.calls, `re-check reused saved call results (${after.calls - before.calls} new call lookups)`);
  ok(after.msgs === before.msgs, `re-check reused the bulk email read (${after.msgs - before.msgs} new reads)`);
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await b.close(); server.close();
})();
