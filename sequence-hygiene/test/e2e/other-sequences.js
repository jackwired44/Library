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
  const errors = []; pg.on("pageerror", (e) => errors.push(e.message));
  await pg.addInitScript(mock);
  await pg.goto(path());
  const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) process.exitCode = 1; };
  await pg.click('button.nav-item:has-text("Run a check")');
  await pg.waitForSelector("#seq-pick option[value='aaaaaaaaaaaaaaaaaaaaaaaa']", { state: "attached" });
  await pg.selectOption("#seq-pick", "aaaaaaaaaaaaaaaaaaaaaaaa");
  await pg.click("text=Start check");
  await pg.waitForSelector(".buckets", { timeout: 20000 });
  await pg.click(".bucket.b-CONFLICTS");
  ok(await pg.isVisible("tbody tr:has-text('Delta Test') >> .tag.warn:has-text('Active in Other Seq')"), "badge shows the other active sequence");
  await pg.click("button[data-act='toggle-filters']");
  const opts = await pg.$$eval("#f-other option", (o) => o.map((x) => x.textContent));
  ok(opts.some((t) => /Active in another now \(1\)/.test(t)), "filter counts: " + opts.join(" | "));
  await pg.selectOption("#f-other", "none");
  ok((await pg.$$("tbody button.person")).length === 0, "filtering to never-in-another hides Delta");
  await pg.selectOption("#f-other", "");
  // The person's panel: every sequence with where they stand, and a choice per sequence.
  await pg.click("tbody button.person:has-text('Delta Test')");
  const panel = ".drawer .seq-choice";
  ok(await pg.isVisible(`${panel} tr:has-text('Other Seq') >> text=Active · step 2`), "other sequence shows Active and its step");
  ok(await pg.isVisible(`${panel} tr:has-text('Nurture Seq') >> text=Paused · step 1`), "paused sequence shows its step");
  ok(await pg.isVisible(`${panel} tr:has-text('Old Seq') >> text=Finished`), "a past sequence shows Finished");
  ok(await pg.isVisible(`${panel} tr.here >> text=Paused`), "the checked sequence shows its own status");
  // Keep only in Other Seq: out of this one (Finish), finished in Nurture Seq.
  await pg.click(`${panel} tr:has-text('Other Seq') button[data-act='keep-only']`);
  ok(await pg.isVisible(`${panel} tr.here >> text=Will finish`), "keep only elsewhere takes them out here as Finish");
  ok(await pg.isVisible(`${panel} tr:has-text('Other Seq') button.seg-btn.on:has-text('Keep active')`), "kept active where chosen");
  ok(await pg.isVisible(`${panel} tr:has-text('Nurture Seq') button.seg-btn.on:has-text('Finish')`), "the rest set to Finish");
  // Switch: Remove from Nurture Seq, Remove here.
  await pg.click(`${panel} tr:has-text('Nurture Seq') button.seg-btn:has-text('Remove')`);
  await pg.click(".drawer button[data-act='dmode'][data-v='remove']");
  ok(await pg.isVisible(".drawer >> text=Can't be undone"), "remove warns it can't be undone");
  await pg.click(".drawer button[aria-label='Close']");
  ok(await pg.isVisible("tbody tr:has-text('Delta Test') .out-sum >> text=Remove from 1 other"), "row summarises the choice");
  await pg.click('button.nav-item:has-text("Apply")');
  await pg.click("button[data-kind='finishElsewhere']");
  ok(await pg.isVisible(".confirm >> text=Remove from Nurture Seq"), "confirm names the sequence and mode");
  ok(await pg.isDisabled(".confirm button[data-act='do-confirm']"), "a Remove needs the tick first");
  await pg.click(".confirm input[data-act='confirm-ack']");
  ok(!(await pg.isDisabled(".confirm button[data-act='do-confirm']")), "tick unlocks it");
  await pg.click(".confirm button[data-act='do-confirm']");
  await pg.waitForSelector("text=What was written");
  let w = await pg.evaluate(() => window.__writes);
  ok(w.length === 1 && w[0][1].mode === "remove" && w[0][1].emailer_campaign_ids[0] === "eeeeeeeeeeeeeeeeeeeeeeee" && w[0][1].contact_ids.join() === "c4", "one call: remove Delta from Nurture Seq only, Other Seq untouched: " + JSON.stringify(w));
  await pg.click("button[data-kind='removeHere']");
  await pg.click(".confirm input[data-act='confirm-ack']");
  await pg.click(".confirm button[data-act='do-confirm']");
  await pg.waitForTimeout(400);
  w = await pg.evaluate(() => window.__writes);
  const here = w.filter((x) => x[1].emailer_campaign_ids[0] === "aaaaaaaaaaaaaaaaaaaaaaaa");
  ok(here.some((x) => x[1].mode === "remove" && x[1].contact_ids.includes("c4")), "Delta removed here as chosen");
  ok(here.some((x) => x[1].mode === "stop"), "everyone else defaults to Finish");
  ok(!w.some((x) => x[1].emailer_campaign_ids[0] === "bbbbbbbbbbbbbbbbbbbbbbbb"), "nothing written to the sequence kept active");
  await pg.click('button.nav-item:has-text("Review")');
  ok(!(await pg.isVisible("tbody button.person:has-text('Delta Test')")), "Delta, taken out, leaves the buckets");
  await pg.click("summary:has-text('Finished or out of the sequence')");
  await pg.click(".out-list button.person:has-text('Delta Test')");
  ok(await pg.isVisible(`${panel} tr:has-text('Nurture Seq') >> text=Removed by Sequence Control`), "panel shows what was written");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await b.close(); server.close();
})();
