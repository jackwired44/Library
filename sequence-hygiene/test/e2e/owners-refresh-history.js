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
    apollo_users_search: () => ({ pagination: { total_pages: 1 }, users: [{ id: "uJack", name: "Jack Tester" }, { id: "uCarly", name: "Carly Tester" }] }),
    apollo_emailer_campaigns_search: () => ({ pagination: { total_pages: 1 }, emailer_campaigns: [
      ...(window.__newSeq ? [{ id: "dddddddddddddddddddddddd", name: "Brand New Sequence", user_id: "uCarly", active: true, num_steps: 1, emailer_steps: [{ position: 1, type: "call" }] }] : []),
      { id: T, user_id: "uJack", name: "Target Emails (Dynamics)", active: false, num_steps: 2, emailer_steps: [{ position: 1, type: "auto_email" }, { position: 2, type: "auto_email" }], unique_delivered: 0 },
      { id: OTHER, user_id: "uCarly", name: "Other Seq", active: true, num_steps: 3, emailer_steps: [{ position: 1, type: "call" }, { position: 2, type: "auto_email" }, { position: 3, type: "call" }] },
      { id: CALLSEQ, user_id: "uJack", name: "Dynamics Call Seq", active: true, num_steps: 2, emailer_steps: [{ position: 1, type: "call" }, { position: 2, type: "call" }] }] }),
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
  const errors = []; pg.on("pageerror", (e) => errors.push(e.message));
  await pg.addInitScript(() => sessionStorage.getItem("seeded") || (sessionStorage.setItem("noActor", "1"), sessionStorage.setItem("seeded", "1")));
  await pg.addInitScript(mock);
  await pg.goto(path());
  const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) process.exitCode = 1; };
  const nav = (t) => pg.click(`button.nav-item:has-text("${t}")`);
  const opts = async () => (await pg.$$eval("#seq-pick option", (o) => o.map((x) => x.textContent))).filter((x) => !x.startsWith("Choose"));
  // First open: asked who is using it, and only the team is offered.
  await pg.waitForSelector(".actor-pick", { timeout: 15000 });
  const people = await pg.$$eval(".actor-pick .actor-btns button", (x) => x.map((y) => y.textContent.trim()));
  ok(people.length === 2 && /Jack/.test(people[0]) && /Carly/.test(people[1]), "asks who is using it, offering only Jack and Carly " + JSON.stringify(people));
  await pg.click(".actor-pick button:has-text('Carly')");
  ok(await pg.isVisible(".side-actor >> text=Carly"), "bottom left shows who is using it");
  await nav("Run a check");
  await pg.waitForSelector("#seq-pick option[value='bbbbbbbbbbbbbbbbbbbbbbbb']", { state: "attached" });
  ok(JSON.stringify(await opts()) === JSON.stringify(["Other Seq"]), "Carly lands on her own sequences " + JSON.stringify(await opts()));
  const owners = await pg.$$eval("select[data-act='owner-view'] option", (o) => o.map((x) => x.textContent));
  ok(owners.length === 3 && /Mine \(Carly\)/.test(owners.join()) && /Jack's/.test(owners.join()) && /Both/.test(owners.join()), "sequence filter is Mine / Jack's / Both " + JSON.stringify(owners));
  ok(!(await pg.isVisible(".owner-switch")), "no person strip across the top");
  // Switch user, remembered across reloads.
  await pg.click("button[data-act='actor-change']");
  await pg.click(".actor-pick button:has-text('Jack')");
  await pg.reload(); await pg.waitForSelector(".side-actor");
  ok(!(await pg.isVisible(".actor-pick")) && await pg.isVisible(".side-actor >> text=Jack"), "the chosen person is remembered");
  await nav("Run a check"); await pg.waitForSelector("#seq-pick option[value='aaaaaaaaaaaaaaaaaaaaaaaa']", { state: "attached" });
  const jack = await opts();
  ok(jack.length === 2 && jack.every((n) => n !== "Other Seq"), "Jack sees his sequences " + JSON.stringify(jack));
  await pg.selectOption("select[data-act='owner-view']", "team");
  ok((await opts()).length === 3, "Both shows Jack's and Carly's");
  // Sources collapse.
  await pg.click("button[data-act='toggle-sources']");
  ok(!(await pg.isVisible(".side-conn li")), "sources collapse");
  await pg.click("button[data-act='toggle-sources']");
  ok(await pg.isVisible(".side-conn li"), "and open again");
  // A sequence created in Apollo after the page loaded.
  await pg.evaluate(() => { window.__newSeq = true; });
  await pg.click("button[data-act='load-seqs']");
  await pg.waitForSelector("text=new sequence from Apollo: Brand New Sequence", { timeout: 10000 });
  ok((await opts()).includes("Brand New Sequence"), "Refresh from Apollo picks up the new sequence");
  // Remove with a typed reason; History shows it with who did it.
  await pg.selectOption("#seq-pick", "aaaaaaaaaaaaaaaaaaaaaaaa");
  await pg.click("text=Start check");
  await pg.waitForSelector(".buckets", { timeout: 20000 });
  await nav("Apply");
  await pg.click("button[data-kind='removeHere']");
  ok(await pg.isVisible(".confirm >> text=Why:"), "confirm shows each person's reason");
  await pg.fill(".confirm input[data-act='apply-reason']", "Already talking to them");
  await pg.click(".confirm button[data-act='do-confirm']");
  await pg.waitForSelector("text=already done in Apollo", { timeout: 10000 });
  const rm = (await pg.evaluate(() => window.__writes)).filter((x) => x[0] === "remove");
  ok(rm.length === 1 && rm[0][1].mode === "stop" && rm[0][1].stop_reason === "Already talking to them", "Finish is the default and the typed reason goes to Apollo: " + JSON.stringify(rm[0] && rm[0][1]));
  await nav("History");
  await pg.waitForSelector("text=Removed and other changes");
  ok(await pg.isVisible("td:has-text('Target Emails (Dynamics)')"), "the check is listed");
  ok((await pg.$$("td.why:has-text('Already talking to them')")).length >= 1, "each removal shows the reason");
  ok((await pg.$$(".hist-table td:has-text('Jack')")).length >= 1, "each removal shows who did it");
  ok(await pg.isVisible(".hist-table >> text=Beta Test"), "removed people are listed by name");
  await pg.fill("#hist-q", "beta");
  await pg.waitForTimeout(400);
  const n = await pg.$$eval(".hist-table tbody tr", (r) => r.length);
  ok(n === 1, `search narrows to one person (${n})`);
  await pg.reload(); await pg.waitForSelector(".nav-item"); await nav("History");
  await pg.waitForSelector("text=Removed and other changes");
  ok((await pg.$$("td.why:has-text('Already talking to them')")).length >= 1, "history survives a reload");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await b.close(); server.close();
})();
