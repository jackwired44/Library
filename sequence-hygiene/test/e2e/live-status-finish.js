// Live status re-read + "select everyone in this check" + Finish. Fake window.claude, made-up data only.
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
  // Written when a call-summary reading finished people on its own; keep that setting here (the default now sends them to Review).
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
  await pg.click("text=Start check");
  await pg.waitForSelector(".buckets", { timeout: 20000 });
  const nav = (t) => pg.click(`button.nav-item:has-text("${t}")`);
  ok(await pg.isVisible("button[data-act='check-live']:has-text('Check live status in Apollo')"), "Review offers a live status check");
  ok((await pg.evaluate(() => window.__writes.length)) === 0, "nothing written yet");
  await pg.click("button[data-act='check-live']");
  await pg.waitForSelector("button[data-act='check-live']:has-text('Live')", { timeout: 10000 });
  ok((await pg.evaluate(() => window.__liveReads)) === 1, "one read for everyone in the check");
  ok((await pg.evaluate(() => window.__writes.length)) === 0, "live status check writes nothing");
  const inBuckets = [];
  for (const bk of ["REMOVE", "REVIEW", "KEEP", "CONFLICTS"]) { await pg.click(`.bucket.b-${bk}`); inBuckets.push(...await pg.$$eval("table.grid tbody button.person", (e) => e.map((x) => x.textContent))); }
  ok(!inBuckets.includes("Alpha Test") && inBuckets.length === 3, `Alpha (finished in Apollo) leaves the buckets (${inBuckets})`);
  ok(await pg.isVisible("summary:has-text('Finished or out of the sequence: 1')"), "Finished or out list shows Alpha");
  await pg.click("summary:has-text('Finished or out of the sequence')");
  ok(await pg.isVisible(".out-list tr:has-text('Alpha Test') >> text=Since check"), "Alpha listed as finished since the check, with Apollo's reason");
  await pg.click(".bucket.b-REMOVE");
  ok(await pg.isVisible("button[data-act='select-everyone']:has-text('(3)')"), "Select everyone counts 3 (Alpha already out)");
  await pg.click("button[data-act='select-everyone']");
  ok(await pg.isVisible("text=3 selected across every bucket"), "3 selected across every bucket");
  await pg.click(".bucket.b-KEEP");
  ok(await pg.isVisible("text=3 selected across every bucket"), "selection survives switching buckets");
  await pg.selectOption("#bulk-action", "remove");
  ok((await pg.$eval("#bulk-mode", (e) => e.value)) === "finish", "Finish is the default");
  await pg.click("button[data-act='bulk-apply']");
  await nav("Apply");
  ok(!(await pg.isVisible("text=Check live status first?")), "no nudge once live status was read");
  ok(await pg.isVisible("text=already out of this sequence in Apollo, left as is"), "Apply says who is left as is");
  await pg.click("button[data-act='ask-confirm'][data-kind='removeHere']");
  await pg.click(".confirm button[data-act='do-confirm']");
  await pg.waitForSelector("text=What was written");
  const w = await pg.evaluate(() => window.__writes);
  const here = w.filter((x) => x[1].emailer_campaign_ids[0] === "aaaaaaaaaaaaaaaaaaaaaaaa");
  ok(here.length === 1 && here[0][1].mode === "stop", `one Finish (stop) call on the checked sequence (${JSON.stringify(w)})`);
  ok(JSON.stringify([...here[0][1].contact_ids].sort()) === JSON.stringify(["c2", "c3", "c4"]), `finished c2, c3, c4 only (${here[0][1].contact_ids})`);
  ok(!w.some((x) => x[1].contact_ids.includes("c1")), "nothing written for Alpha, already finished");
  ok(!w.some((x) => x[1].emailer_campaign_ids[0] === "bbbbbbbbbbbbbbbbbbbbbbbb"), "nothing written to Other Seq, Delta already finished there");
  ok(await pg.isVisible("td:has-text('Finished in sequence')"), "written log says Finished in sequence, not removed (stop)");
  await nav("Review");
  const after = [];
  for (const bk of ["REMOVE", "REVIEW", "KEEP", "CONFLICTS"]) { await pg.click(`.bucket.b-${bk}`); after.push(...await pg.$$eval("table.grid tbody button.person", (e) => e.map((x) => x.textContent))); }
  ok(after.length === 0, `everyone finished is out of the buckets (${after})`);
  ok(await pg.isVisible("summary:has-text('Finished or out of the sequence: 4')"), "all 4 now in Finished or out");
  await pg.waitForFunction(() => !document.querySelector(".apply-prog, [data-applying]") && /Taken out/.test(document.body.innerText), null, { timeout: 5000 }).catch(() => {});
  await pg.reload();
  await pg.waitForSelector("button:has-text('Open')", { timeout: 5000 });
  await pg.click("button:has-text('Open')");
  await pg.waitForSelector(".buckets");
  ok(await pg.waitForSelector("summary:has-text('Finished or out of the sequence: 4')", { timeout: 5000 }).then(() => true, () => false), `they stay there after a reload (${await pg.$$eval('summary', (e) => e.map((x) => x.textContent.slice(0, 60)).join(' / '))})`);
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await b.close(); server.close();
})();
