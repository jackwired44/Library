// Bring back to active: finished people (before the check, or since) go back in only after the confirm tick. Fake window.claude, made-up data only.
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
    contact("c5", "Eps", "Eps Inc", "eps.example", { statuses: [], over: { last_activity_date: "2026-10-14T00:00:00Z", contact_campaign_statuses: [{ emailer_campaign_id: T, emailer_campaign_name: "Target Emails", status: "finished", inactive_reason: "Finished all steps", finished_at: "2026-11-02T00:00:00Z", added_at: "2026-10-01T00:00:00Z", current_step_position: 2, send_email_from_email_account_id: "mbox2" }] } }),
    contact("c6", "Zeta", "Zeta Co", "zeta.example", { statuses: [], over: { email_unsubscribed: true, contact_campaign_statuses: [{ emailer_campaign_id: T, emailer_campaign_name: "Target Emails", status: "finished", inactive_reason: "contact_unsubscribed", finished_at: "2026-11-03T00:00:00Z", added_at: "2026-10-01T00:00:00Z", send_email_from_email_account_id: "mbox1" }] } }),
    contact("c7", "Eta", "Eta LLC", "eta.example", { statuses: [], over: { contact_campaign_statuses: [{ emailer_campaign_id: T, emailer_campaign_name: "Target Emails", status: "finished", inactive_reason: "Finished all steps", finished_at: "2026-11-04T00:00:00Z", added_at: "2026-10-01T00:00:00Z" }] } }),
    contact("c4", "Delta", "Delta LLC", "delta.example", { statuses: [{ emailer_campaign_id: OTHER, emailer_campaign_name: "Other Seq", status: "active", current_step_position: 2, added_at: "2026-11-01T00:00:00Z" },
      { emailer_campaign_id: "eeeeeeeeeeeeeeeeeeeeeeee", emailer_campaign_name: "Nurture Seq", status: "paused", current_step_position: 1, added_at: "2026-11-02T00:00:00Z" },
      { emailer_campaign_id: "dddddddddddddddddddddddd", emailer_campaign_name: "Old Seq", status: "finished", inactive_reason: "Finished all steps", finished_at: "2026-10-01T00:00:00Z", added_at: "2026-09-01T00:00:00Z" }] }),
  ];
  const tools = {
    apollo_emailer_campaigns_search: () => ({ pagination: { total_pages: 1 }, emailer_campaigns: [
      { id: T, name: "Target Emails (Dynamics)", active: false, num_steps: 2, emailer_steps: [{ position: 1, type: "auto_email" }, { position: 2, type: "auto_email" }], unique_delivered: 0 },
      { id: OTHER, name: "Other Seq", active: true, num_steps: 3, emailer_steps: [{ position: 1, type: "call" }, { position: 2, type: "auto_email" }, { position: 3, type: "call" }] },
      { id: CALLSEQ, name: "Dynamics Call Seq", active: true, num_steps: 2, emailer_steps: [{ position: 1, type: "call" }, { position: 2, type: "call" }] },
      { id: "eeeeeeeeeeeeeeeeeeeeeeee", name: "Nurture Seq", active: true, num_steps: 2, emailer_steps: [{ position: 1, type: "auto_email" }, { position: 2, type: "auto_email" }] }] }),
    apollo_contacts_search: (i) => {
      if (i.contact_ids) {
        // Live re-read: since the check ran, Alpha was finished in the target and Delta finished in Other Seq.
        window.__liveReads = (window.__liveReads || 0) + 1;
        const live = JSON.parse(JSON.stringify(people.filter((p) => i.contact_ids.includes(p.id))));
        for (const c of live) {
          if (c.id === "c1") c.contact_campaign_statuses[0] = { ...c.contact_campaign_statuses[0], status: "finished", inactive_reason: "manually finished", finished_at: "2026-12-04T15:00:00Z" };
          if (c.id === "c4") c.contact_campaign_statuses = c.contact_campaign_statuses.map((s) => s.emailer_campaign_id === OTHER ? { ...s, status: "finished", inactive_reason: "manually finished" } : s);
        }
        return { contacts: live, pagination: { total_entries: live.length, total_pages: 1 } };
      }
      if (i.emailer_campaign_ids && i.emailer_campaign_ids[0] === T) return { contacts: people, pagination: { total_entries: people.length, total_pages: 1 } };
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
  const errors = []; pg.on("pageerror", (e) => errors.push(e.message));
  await pg.addInitScript(mock);
  await pg.goto(path());
  const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) process.exitCode = 1; };
  const adds = () => pg.evaluate(() => window.__writes.filter((x) => x[0] === "add"));
  await pg.click('button.nav-item:has-text("Run a check")');
  await pg.waitForSelector("#seq-pick option[value='aaaaaaaaaaaaaaaaaaaaaaaa']", { state: "attached" });
  await pg.selectOption("#seq-pick", "aaaaaaaaaaaaaaaaaaaaaaaa");
  await pg.click("text=Start check");
  await pg.waitForSelector(".buckets", { timeout: 20000 });
  ok(await pg.isVisible("summary:has-text('Finished or out of the sequence: 3')"), "3 already finished before the check are listed");
  await pg.click("summary:has-text('Finished or out of the sequence')");
  const eps = ".out-list tr:has-text('Eps Test')";
  ok(await pg.isVisible(`${eps} >> text=Finished all steps`), "Apollo's reason shows");
  ok(await pg.isVisible(`${eps} td:has-text('Nov 2, 2026')`), "the finished date shows");
  ok(await pg.isVisible(`${eps} td:has-text('Oct 14, 2026')`), "the last contacted date shows");
  ok(await pg.$eval(".out-list tr:has-text('Zeta Test') input[data-act='bring-pick']", (e) => e.disabled), "an unsubscribed person can't be picked");
  ok(await pg.isVisible(".out-list tr:has-text('Zeta Test') >> text=Can't bring back"), "and the row says why");
  ok(await pg.$eval(".out-list tr:has-text('Eta Test') input[data-act='bring-pick']", (e) => e.disabled), "someone with no mailbox on record can't be picked");
  ok(await pg.$eval("button[data-kind='bringBack']", (e) => e.disabled), "Bring back is off until someone is picked");
  await pg.click(`${eps} input[data-act='bring-pick']`);
  await pg.click("button[data-kind='bringBack']");
  await pg.waitForSelector(".confirm");
  ok(await pg.isVisible(".confirm >> text=Eps Test"), "the confirm lists the exact person");
  ok(await pg.$eval(".confirm button[data-act='do-confirm']", (e) => e.disabled), "confirm is off until the tick");
  ok((await adds()).length === 0, "nothing written before the tick");
  await pg.click(".confirm input[data-act='confirm-ack']");
  await pg.click(".confirm button[data-act='do-confirm']");
  await pg.waitForFunction(() => /Brought back to active/.test(document.body.innerText), null, { timeout: 5000 });
  let a = await adds();
  ok(a.length === 1 && a[0][1].id === "aaaaaaaaaaaaaaaaaaaaaaaa" && JSON.stringify(a[0][1].contact_ids) === '["c5"]' && a[0][1].send_email_from_email_account_id === "mbox2" && a[0][1].status === "active",
    `one add: Eps, own mailbox, active (${JSON.stringify(a)})`);
  ok(!(await pg.isVisible(eps)), "Eps leaves the Finished list");
  ok(await pg.isVisible("text=Brought back to active from here: Eps Test"), "and is listed as brought back");
  // Someone finished in Apollo since the check: bring back from their panel, and they return to the buckets.
  await pg.click("button[data-act='check-live']");
  await pg.waitForSelector("button[data-act='check-live']:has-text('Live')", { timeout: 10000 });
  if (!(await pg.isVisible(".out-list tr:has-text('Alpha Test')"))) await pg.click("summary:has-text('Finished or out of the sequence')");
  await pg.click(".out-list tr:has-text('Alpha Test') button.person");
  await pg.waitForSelector(".drawer .out-panel");
  ok(await pg.isVisible(".drawer .out-panel >> text=manually finished"), "the panel shows why they finished");
  ok(await pg.isVisible(".drawer .out-panel >> text=Nov 25, 2026"), "and when they were last contacted");
  await pg.click(".drawer button[data-act='bring-one']");
  await pg.waitForSelector(".confirm");
  ok((await adds()).length === 1, "still nothing new written before the tick");
  await pg.click(".confirm input[data-act='confirm-ack']");
  await pg.click(".confirm button[data-act='do-confirm']");
  await pg.waitForFunction(() => /Brought back to active: 1/.test(document.body.innerText), null, { timeout: 5000 });
  a = await adds();
  ok(a.length === 2 && JSON.stringify(a[1][1].contact_ids) === '["c1"]' && a[1][1].send_email_from_email_account_id === "mbox1" && a[1][1].status === "active", `Alpha added back with their mailbox (${JSON.stringify(a[1])})`);
  ok(!(await pg.isVisible(".drawer .out-panel")), "the panel no longer says finished");
  await pg.click("button[data-act='close']").catch(() => pg.keyboard.press("Escape"));
  const inBuckets = [];
  for (const bk of ["REMOVE", "REVIEW", "KEEP", "CONFLICTS"]) { await pg.click(`.bucket.b-${bk}`); inBuckets.push(...await pg.$$eval("table.grid tbody button.person", (e) => e.map((x) => x.textContent))); }
  ok(inBuckets.includes("Alpha Test"), `Alpha is back in Review (${inBuckets})`);
  await pg.waitForTimeout(300);
  await pg.reload();
  await pg.waitForSelector("button:has-text('Open')", { timeout: 5000 });
  await pg.click("button:has-text('Open')");
  await pg.waitForSelector(".buckets");
  const re = [];
  for (const bk of ["REMOVE", "REVIEW", "KEEP", "CONFLICTS"]) { await pg.click(`.bucket.b-${bk}`); re.push(...await pg.$$eval("table.grid tbody button.person", (e) => e.map((x) => x.textContent))); }
  ok(re.includes("Alpha Test"), "after a reload Alpha is still back in Review");
  ok(await pg.isVisible("summary:has-text('Finished or out of the sequence: 2')"), `after a reload the list has the 2 who can't come back (${await pg.$$eval('summary', (e) => e.map((x) => x.textContent.slice(0, 50)).join(' / '))})`);
  await pg.click('button.nav-item:has-text("History")');
  ok(await pg.isVisible("text=Brought back by Jack"), "History records each bring back with the reason");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await b.close(); server.close();
})();
