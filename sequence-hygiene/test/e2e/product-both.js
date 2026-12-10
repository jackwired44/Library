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
      { id: T, name: "Target Emails (Dynamics)", active: false, num_steps: 2, emailer_steps: [{ position: 1, type: "auto_email" }, { position: 2, type: "auto_email" }], unique_delivered: 0, unique_scheduled: 300 },
      { id: OTHER, name: "Other Seq", active: true, unique_scheduled: 250, num_steps: 3, emailer_steps: [{ position: 1, type: "call" }, { position: 2, type: "auto_email" }, { position: 3, type: "call" }] },
      { id: CALLSEQ, name: "Dynamics Call Seq", active: true, num_steps: 2, emailer_steps: [{ position: 1, type: "call" }, { position: 2, type: "call" }] }] }),
    apollo_contacts_search: (i) => {
      if (i.emailer_campaign_ids && i.emailer_campaign_ids[0] === T) return { contacts: people, pagination: { total_entries: 4, total_pages: 1 } };
      if (i.emailer_campaign_ids && i.emailer_campaign_ids[0] === OTHER) { const o = contact("c9", "Omega", "Omega Inc", "omega.example"); o.contact_campaign_statuses = [{ emailer_campaign_id: OTHER, emailer_campaign_name: "Other Seq", status: "active", added_at: "2026-11-21T00:00:00Z", current_step_position: 1 }]; return { contacts: [o], pagination: { total_entries: 1, total_pages: 1 } }; }
      if (i.emailer_campaign_ids) return { contacts: [], pagination: { total_entries: 0, total_pages: 1 } };
      return { contacts: people.filter((p) => p.email === i.q_keywords), pagination: { total_pages: 1 } };
    },
    apollo_phone_calls_search: (i) => { window.__personCalls = window.__personCalls || [];  if (i.contact_id) window.__personCalls.push(i); return tools.__calls(i); },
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
    outlook_email_search: () => { return null; },
    outlook_calendar_search: () => null,
    apollo_emailer_campaigns_remove_or_stop_contact_ids: (i) => { writes.push(["remove", i]); return { ok: true }; },
    apollo_emailer_campaigns_add_contact_ids: (i) => { writes.push(["add", i]); return { contacts: [] }; },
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
  const T = "aaaaaaaaaaaaaaaaaaaaaaaa", OTHER = "bbbbbbbbbbbbbbbbbbbbbbbb";
  const on = (sel) => pg.$$eval(`${sel} .chip-btn.on`, (x) => x.map((y) => y.textContent.replace("✓", "").trim()).join("+"));
  await pg.click('button.nav-item:has-text("Run a check")');
  await pg.waitForSelector(`#seq-pick option[value='${T}']`, { state: "attached" });
  await pg.selectOption("#seq-pick", T);
  const chips = ".row-gap:has(button[data-act='pick-product'])";
  ok((await on(chips)) === "Dynamics 365", "product guessed from the name: Dynamics 365");
  await pg.click("button[data-act='pick-product'][data-v='m365']");
  ok((await on(chips)) === "Dynamics 365+M365 / Azure", "both can be ticked");
  const cl = (await pg.textContent(".checklist")).replace(/\s+/g, " ");
  ok(/Live call sequences, both products/.test(cl) && /Dynamics 365: Dynamics Call Seq/.test(cl) && /M365 \/ Azure: none found/.test(cl), "the check lists the live call sequences for each product: " + cl.slice(0, 160));
  await pg.click("button[data-act='pick-product'][data-v='dynamics']");
  ok((await on(chips)) === "M365 / Azure", "either can be unticked");
  await pg.click("button[data-act='pick-product'][data-v='m365']");
  ok((await on(chips)) === "M365 / Azure", "the last one can't be unticked");
  await pg.click("button[data-act='pick-product'][data-v='dynamics']");
  await pg.waitForTimeout(900);
  // Remembered per sequence
  await pg.reload();
  await pg.click('button.nav-item:has-text("Run a check")');
  await pg.waitForSelector(`#seq-pick option[value='${T}']`, { state: "attached" });
  await pg.selectOption("#seq-pick", T);
  ok((await on(chips)) === "Dynamics 365+M365 / Azure", "the choice is remembered for that sequence after a reload");
  await pg.click("text=Start check");
  await pg.waitForSelector(".product-bar", { timeout: 20000 });
  ok((await on(".product-bar")) === "Dynamics 365+M365 / Azure", "Review shows the check's product");
  const before = await pg.evaluate(() => (window.__personCalls || []).length);
  await pg.click(".product-bar button[data-v='m365']");
  await pg.waitForSelector("text=Product set to Dynamics 365.", { timeout: 10000 });
  ok((await on(".product-bar")) === "Dynamics 365", "product edited on Review");
  ok((await pg.evaluate(() => (window.__personCalls || []).length)) === before, "editing re-sorts from what was read: no new per-person Apollo calls");
  await pg.waitForTimeout(900);
  await pg.click('button.nav-item:has-text("Run a check")');
  ok((await on(chips)) === "Dynamics 365", "the edit is remembered for the next check");
  // Several at once: a sequence with no product can't start until one is set
  await pg.click("button[data-act='multi-toggle']");
  await pg.check(`input[data-act='multi-seq'][data-id='${OTHER}']`);
  ok(await pg.isDisabled("button[data-act='multi-start']") && await pg.isVisible("text=Pick a product for “Other Seq”"), "no product guessed: start waits for one");
  await pg.click(`.multi-list button[data-act='multi-product'][data-id='${OTHER}'][data-v='m365']`);
  await pg.click(`.multi-list button[data-act='multi-product'][data-id='${OTHER}'][data-v='dynamics']`);
  ok((await on(`.multi-list li:has(input[data-id='${OTHER}'])`)) === "Dynamics 365+M365 / Azure", "both set per sequence in the list");
  ok(!(await pg.isDisabled("button[data-act='multi-start']")), "start enabled once it has a product");
  ok((await pg.evaluate(() => window.__writes.length)) === 0, "nothing written to Apollo");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await b.close(); server.close();
})();
