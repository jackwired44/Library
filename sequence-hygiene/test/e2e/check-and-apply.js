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
    contact("c4", "Delta", "Delta LLC", "delta.example", { statuses: [{ emailer_campaign_id: OTHER, emailer_campaign_name: "Other Seq", status: "active", current_step_position: 2, added_at: "2026-11-01T00:00:00Z" }], over: { contact_stage_id: "6a73bd924f135d0014ac11a0" } }),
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
  await nav("Settings");
  await pg.waitForSelector("input[data-prod='dynamics'][data-id='cccccccccccccccccccccccc']");
  await pg.check("input[data-prod='dynamics'][data-id='cccccccccccccccccccccccc']");
  await pg.waitForTimeout(700);
  ok(await pg.isVisible("text=Saved"), "settings autosave");
  await nav("Run a check");
  await pg.selectOption("#seq-pick", "aaaaaaaaaaaaaaaaaaaaaaaa");
  ok(await pg.isVisible(".checklist >> text=email only"), "target recognized as email-only");
  ok(await pg.isVisible(".checklist >> text=Dynamics Call Seq"), "call sequence from settings shown");
  await pg.click("text=Start check");
  await pg.waitForSelector(".buckets", { timeout: 15000 });
  await nav("Run a check");
  await pg.selectOption("#seq-pick", "aaaaaaaaaaaaaaaaaaaaaaaa");
  await pg.click("text=Start check");
  await pg.waitForSelector(".buckets", { timeout: 15000 });
  const count = async (b) => Number(await pg.textContent(`.bucket.b-${b} .b-count`));
  ok(await count("REMOVE") === 3, `REMOVE = 3 (got ${await count("REMOVE")})`);
  ok(await count("CONFLICTS") === 1, "CONFLICTS = 1");
  ok(await count("KEEP") === 0, "KEEP = 0");
  ok(/1 follow up or disposition/.test(await pg.textContent(".bucket.b-CONFLICTS")), "CONFLICTS tab counts the Follow Up stage lead");
  await pg.click(".bucket.b-CONFLICTS");
  ok(await pg.isVisible("tr.fu-row:has-text('Delta Test') >> .tag.fu:has-text('Follow Up stage')"), "Follow Up stage lead is highlighted with a tag");
  await pg.click(".bucket.b-REMOVE");
  ok(!(await pg.isVisible("button[data-act='fu-toggle']:has-text('(1)')")), "REMOVE has no follow up leads");
  await pg.click("button[data-act='fu-toggle']");
  ok(await pg.isVisible("text=Nobody here with these filters."), "Follow up filter narrows REMOVE to none");
  await pg.click("button[data-act='fu-toggle']");
  ok(await pg.isVisible("tbody tr:has-text('Alpha Test') >> text=Ann Other"), "colleague's real conversation (Trellus summary) removes Alpha Works (rule 18)");
  ok(!(await pg.isVisible("text=Microsoft 365 outlook_email_search")), "Outlook throttling was waited out, not reported as not checked");
  ok(await pg.isVisible("tbody >> text=Company already engaged"), "Gamma removed by company-level Echo meeting (rule 18)");
  await pg.click("button.person:has-text('Beta Test')");
  ok(await pg.isVisible(".drawer >> text=asked for pricing"), "Trellus summary overrides No Answer");
  ok(await pg.isVisible(".drawer >> text=Trellus recording and transcript"), "Trellus link shown");
  const callStat = await pg.textContent(".drawer .stat:has-text('Calls')");
  ok(/Calls\s*1\s*1 connected/.test(callStat), `other contact's call rejected (${callStat})`);
  await pg.click(".drawer button[aria-label='Close']");
  // one-click decision
  await pg.click("tr:has-text('Gamma Test') button.q-keep");
  ok(await pg.isVisible("tr:has-text('Gamma Test') button.q-keep.on"), "one-click Keep sets the decision");
  await pg.click("tr:has-text('Gamma Test') button.q-remove");
  ok((await pg.textContent("tr:has-text('Gamma Test') button.q-remove")).trim() === "Finish", "the per-person button says Finish");
  let dispoSeen = false;
  for (const b of ["REMOVE", "REVIEW", "KEEP", "CONFLICTS"]) { await pg.click(`.bucket.b-${b}`); if (await pg.locator(".grid .last-dispo").count()) { dispoSeen = true; break; } }
  ok(dispoSeen, "the most recent call disposition shows under status");
  await pg.click(".bucket.b-KEEP");
  ok(await pg.isVisible("button[data-act='finish-shown']") || (await pg.locator(".grid tbody tr td.cb").count()) === 0, "Finish all shown is offered where people aren't set to Finish");
  await pg.click(".bucket.b-REMOVE");
  // rules page: switching rule 18 off moves Gamma out of REMOVE, back on restores it
  await nav("Rules");
  ok(await pg.isVisible(".rule:has-text('Company already engaged') >> text=2 contacts"), "rule shows its hit count");
  await pg.click(".rule:has-text('Company already engaged') .switch");
  await pg.waitForTimeout(100);
  await nav("Review");
  ok(await count("REMOVE") === 1, `switching rule 18 off re-checks the run (REMOVE ${await count("REMOVE")})`);
  await nav("Rules");
  await pg.click(".rule:has-text('Company already engaged') .switch");
  await nav("Review");
  ok(await count("REMOVE") === 3, "switching it back on restores it");
  ok(!(await pg.isVisible("text=Contacts CSV")) && !(await pg.isVisible("text=Touchpoints CSV")), "CSV download buttons are off for now");
  ok(await pg.isVisible(".side >> text=Waiting on Apollo"), "Trellus follows Apollo (not allowed yet here, so Trellus waits)");
  ok(await pg.isVisible("[title*='not a HubSpot or Apollo field']"), "Status says where it comes from");
  await nav("Apply");
  ok(await pg.isVisible("text=Nothing has been written to Apollo yet"), "summary before anything is written");
  await pg.click("text=Finish 4…");
  ok(await pg.isVisible(".confirm >> text=Beta Test"), "confirm lists every contact");
  ok((await pg.evaluate(() => window.__writes.length)) === 0, "nothing written before confirm");
  await pg.click(".confirm >> text=Finish them");
  await pg.waitForSelector("text=What was written");
  const w = await pg.evaluate(() => window.__writes);
  ok(w.length === 1 && w[0][1].mode === "stop" && w[0][1].contact_ids.length === 4, `one call, Finish (stop) by default, 4 contacts (${JSON.stringify(w)})`);
  ok(await pg.isVisible("text=Re-add anyone removed by mistake"), "re-add offered");
  ok(await pg.isVisible("text=4 people already done in Apollo"), "removed people come off the to-do list");
  ok(!(await pg.isVisible("text=Finish 4…")), "no second Finish button for the same people");
  await nav("Review");
  ok(await pg.isVisible("summary:has-text('Finished or out of the sequence: 4')"), "Review moves people taken out into Finished or out");
  await nav("Apply");
  await pg.reload();
  await pg.waitForSelector("text=Past checks");
  const persisted = await pg.waitForSelector("button:has-text('Open')", { timeout: 5000 }).then(() => true, () => false);
  if (!persisted) console.log("DEBUG", JSON.stringify(await pg.textContent('.content')).slice(0, 800), await pg.evaluate(() => Object.keys(JSON.parse(sessionStorage.getItem('mockdb') || '{}')).join(',')));
  ok(persisted, "check persisted across reload");
  // Recheck finished: switch to today's default (a summary reading alone goes to Review), then look at who was finished.
  await pg.evaluate(() => { const m = JSON.parse(sessionStorage.getItem("mockdb") || "{}"); m["data/users/u1/settings"] = { ...(m["data/users/u1/settings"] || {}), inferredFinish: "review" }; sessionStorage.setItem("mockdb", JSON.stringify(m)); });
  await pg.reload();
  await pg.waitForSelector("button:has-text('Open')", { timeout: 5000 });
  await pg.click("button:has-text('Open')");
  await pg.waitForSelector(".buckets");
  if (!(await pg.isVisible(".recheck-bar"))) await pg.click("summary:has-text('Finished or out of the sequence')");
  const bar = await pg.textContent(".recheck-bar").catch(() => "");
  ok(/to look at again/.test(bar), `the Recheck bar counts who to look at again (${bar.replace(/\s+/g, " ").slice(0, 160)})`);
  const checkRows = await pg.$$eval(".out-table tbody tr", (rs) => rs.filter((r) => /Check/.test(r.textContent)).map((r) => r.textContent));
  ok(checkRows.length >= 1 && checkRows.some((t) => /Beta Test/.test(t) && /Evidence dated/.test(t)), `Beta, finished on a summary reading, is flagged Check with the evidence date (${checkRows.map((t) => t.slice(0, 60))})`);
  ok(await pg.isVisible(".out-table >> text=Holds up"), "people finished on a logged outcome hold up");
  await pg.click(".recheck-bar input[data-act='out-recheck']");
  const shown = await pg.$$eval(".out-table tbody tr", (rs) => rs.map((r) => r.textContent));
  ok(shown.length >= 1 && shown.every((t) => /Check|Wouldn't finish today/.test(t)), `Only ones to recheck hides the rest (${shown.length})`);
  const pickAll = await pg.$("button[data-act='bring-pick-flagged']");
  if (pickAll) { await pickAll.click(); ok(await pg.$eval("button[data-kind='bringBack']", (e) => !e.disabled), "Pick all to recheck picks them for Bring back"); }
  ok((await pg.evaluate(() => window.__writes.filter((x) => x[0] === "add").length)) === 0, "nothing is brought back without the confirm");
  ok(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
  await b.close();
  server.close();
})();
