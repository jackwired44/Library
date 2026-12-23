// Follow-ups (v79): background reads never write over newer edits, and a failed save shows.
// Fake window.claude, made-up data only.
// 1. The Outlook/Apollo email-history check that runs after a pull is slow; a Sent clicked while it
//    runs must stay Sent.
// 2. A pull that runs while a row is marked Sent keeps the Sent.
// 3. A save that fails shows as not saved with a Retry, and Retry stores it.
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs");
const server = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(fs.readFileSync(require("path").join(__dirname, "../../dist/sequence-hygiene.html"))); }).listen(0);
const url = () => `http://127.0.0.1:${server.address().port}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mock = () => {
  const now = Date.now();
  const iso = (h) => new Date(now - h * 3600e3).toISOString();
  const JACK = "68bf4ba5f68a0600194acd11", CARLY = "6a738903389433001cdab5da", ID_OK = "ab".repeat(24);
  const contact = (id, first, company, email) => ({ id, first_name: first, last_name: "Test", name: `${first} Test`, title: "Controller", organization_name: company, email, time_zone: "America/Chicago", typed_custom_fields: {} });
  const calls = [{ id: "k1", user_id: JACK, contact_id: "q1", phone_call_outcome_id: "o-info", start_time: iso(2), note_text: `Jack reached Nina about Dynamics. SUMMARYMARKER.\nRecording: https://app.trellus.ai/transcripts?id=${ID_OK}`, caller_name: "Jack Test", contact: contact("q1", "Nina", "Nordic Mfg", "nina@nordic.test") },
    // Carly's call with no caller name: the follow-up must still be written as Carly, from the call's user id.
    { id: "k2", user_id: CARLY, contact_id: "q2", phone_call_outcome_id: "o-info", start_time: iso(3), note_text: `Carly reached Rita.\nRecording: https://app.trellus.ai/transcripts?id=${ID_OK}`, caller_name: null, contact: contact("q2", "Rita", "Rio Foods", "rita@rio.test") }];
  const facets = [{ value: "o-info", display_name: "Info Requested ", count: 1 }];
  window.__calls = [];
  const sc = { apollo_emailer_campaigns_search: () => ({ pagination: { total_pages: 1 }, emailer_campaigns: [] }), apollo_users_search: () => ({ pagination: { total_pages: 1 }, users: [{ id: JACK, name: "Jack Test" }] }) };
  const mcp = {
    async listTools() {
      return { servers: [
        { server: "Apollo.io", authStatus: "connected", tools: [{ name: "apollo_phone_calls_search" }, { name: "apollo_users_api_profile" }, { name: "apollo_users_search" }, { name: "apollo_contacts_activity_history" }, { name: "apollo_emailer_campaigns_search" }] },
        { server: "Microsoft 365", authStatus: "connected", tools: [{ name: "outlook_create_draft" }, { name: "outlook_email_search" }, { name: "get_granted_scopes" }] },
        { server: "Trellus", authStatus: "connected", tools: [{ name: "trellus_get_session" }, { name: "trellus_bootstrap" }] },
        ...["HubSpot", "Echo MCP", "WiredCIO Switchboard"].map((s) => ({ server: s, authStatus: "connected", tools: [{ name: "x" }] })),
      ] };
    },
    async callTool(server, tool, input) {
      window.__calls.push({ server, tool, input });
      const wrap = (p) => ({ content: [{ type: "text", text: JSON.stringify(p) }], payload: p });
      if (sc[tool]) return wrap(sc[tool](input));
      if (tool === "get_granted_scopes") return wrap({ grantedScopes: ["Mail.Read", "Mail.ReadWrite"] });
      if (tool === "trellus_bootstrap") return wrap({ timezone: "America/Chicago" });
      if (tool === "apollo_users_api_profile") return wrap({ id: JACK, first_name: "Jack", last_name: "Test" });
      if (tool === "apollo_phone_calls_search" && window.__slowPull) await new Promise((r) => setTimeout(r, window.__slowPull));
      if (tool === "apollo_phone_calls_search") return wrap({ pagination: { per_page: input.per_page, total_pages: 1 }, phone_calls: calls, faceting: { phone_call_stats_facets: facets } });
      if (tool === "apollo_contacts_activity_history") return wrap({ activities: [] });
      if (tool === "outlook_email_search") { const ms = window.__slowOutlook || 0; if (ms) await new Promise((r) => setTimeout(r, ms)); return wrap([]); }
      if (tool === "trellus_get_session") return wrap({ sessionId: ID_OK, startedAt: Math.floor(now / 1000) - 7200, duration: 140, userLog: { disposition: "Info Requested " }, turnData: { texts: ["Hello.", "Hi Nina, Jack here.", "Our month end close takes three weeks in Sage.", "Send me a Business Central outline and call me after the 15th."], isCustomers: [true, false, true, true], starts: [0, 5, 10, 20] } });
      throw { code: "tool_error", message: "unexpected tool " + tool };
    },
  };
  const sample = async () => ({ text: "", truncated: false });
  // Like the real one: a second Claude call while one is running is refused as rate limited.
  let inFlight = 0; window.__rateLimited = 0;
  const one = async (fn) => { if (inFlight > 0) { window.__rateLimited++; throw { code: "rate_limited", message: "Too many requests" }; } inFlight++; try { await new Promise((r) => setTimeout(r, 300)); return fn(); } finally { inFlight--; } };
  sample.json = async (prompt) => one(() => sampleJson(prompt));
  const sampleJson = (prompt) => { if (/next_follow_up/.test(prompt)) return { next_follow_up: null, details: [] }; window.__prompts = (window.__prompts || []).concat(prompt); return { subject: "business central follow up", body: "Hi Nina,\n\nThanks for taking the time to talk today. Month end close in Sage takes three weeks today.\n\nFor next steps, I will send the outline and call after the 15th.\n\nJack" }; };
  const docs = { _m: JSON.parse(sessionStorage.getItem("mockdb") || "{}"), has(k) { return k in this._m; }, get(k) { return this._m[k]; }, set(k, v) { this._m[k] = v; sessionStorage.setItem("mockdb", JSON.stringify(this._m)); }, delete(k) { delete this._m[k]; sessionStorage.setItem("mockdb", JSON.stringify(this._m)); }, entries() { return Object.entries(this._m); } };
  if (!docs.has("data/users/u1/actor")) docs.set("data/users/u1/actor", { kind: "actor", id: JACK, name: "Jack Test" });
  const snap = (key) => ({ id: key.split("/").pop(), exists: docs.has(key), data: () => JSON.parse(JSON.stringify(docs.get(key))) });
  const query = (p, pred) => ({ get: async () => ({ docs: docs.entries().filter(([k, d]) => k.startsWith(p + "/") && k.split("/").length === p.split("/").length + 1 && pred(d)).map(([k]) => snap(k)) }), limit: () => query(p, pred) });
  const db = { collection: (p) => ({
    doc: (id) => ({ get: async () => snap(`${p}/${id}`), set: async (v) => { if (window.__failSave && /^fu_/.test(id)) throw new Error("Storage is full."); docs.set(`${p}/${id}`, JSON.parse(JSON.stringify(v))); }, delete: async () => { docs.delete(`${p}/${id}`); } }),
    where: (k, op, v) => query(p, (d) => d[k] === v), limit: () => query(p, () => true),
  }) };
  const user = { id: async () => "u1" };
  const permissions = { state: async () => "granted", request: async () => ({}) };
  window.claude = { use: async (n) => ({ mcp, sample, db, user, permissions }[n] || null) };
};
let b;
(async () => {
  b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 950 }, timezoneId: "America/Chicago" });
  await ctx.addInitScript(mock);
  const pg = await ctx.newPage();
  const errors = []; pg.on("pageerror", (e) => errors.push(e.message));
  pg.on("dialog", (d) => d.accept());
  const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) process.exitCode = 1; };
  const stored = (id) => pg.evaluate((id) => { const m = JSON.parse(sessionStorage.getItem("mockdb") || "{}"); const k = Object.keys(m).find((x) => x.endsWith("/fu_" + id)); return k ? m[k] : null; }, id);
  await pg.goto(url());
  await pg.waitForSelector('.nav-item[data-v="followups"]');
  await pg.click('.nav-item[data-v="followups"]');
  await pg.waitForSelector('button:has-text("Pull calls")', { timeout: 10000 });
  await sleep(500);

  // 1. Slow email-history check; Sent clicked while it runs.
  await pg.evaluate(() => { window.__slowOutlook = 2500; });
  await pg.click('button:has-text("Pull calls")');
  await pg.waitForSelector('tr[aria-label="Nina Test"]', { timeout: 10000 });
  await pg.locator('tr[aria-label="Nina Test"] button:has-text("Sent")').click();
  await sleep(300);
  ok((await stored("k1"))?.status === "sent", "Sent is stored right away");
  await sleep(6000); // the history check finishes for both rows
  ok((await stored("k1"))?.status === "sent", "the email-history check that was running keeps the Sent");
  const followed = await pg.locator('button:has-text("Follow-up completed")').innerText();
  ok(/\(1\)/.test(followed), "the row stays under Follow-up completed (" + followed + ")");
  await pg.evaluate(() => { window.__slowOutlook = 0; });

  // 2. A slow pull while Nina is marked Sent.
  await pg.locator('button:has-text("Follow-up completed")').click(); await sleep(300);
  await pg.locator('tr[aria-label="Nina Test"] button:has-text("Undo")').click(); await sleep(400);
  ok((await stored("k1"))?.status !== "sent", "Undo puts Nina back on the owed list");
  await pg.locator('button:has-text("Owe an email")').click(); await sleep(300);
  await pg.evaluate(() => { window.__slowPull = 2500; });
  await pg.click('button:has-text("Pull calls")'); await sleep(400);
  await pg.locator('tr[aria-label="Nina Test"] button:has-text("Sent")').click();
  await sleep(300);
  const ninaNow = await stored("k1");
  await sleep(5000);
  await pg.evaluate(() => { window.__slowPull = 0; });
  ok(ninaNow?.status === "sent" && (await stored("k1"))?.status === "sent", "a pull that was running keeps a Sent made during it");

  // 3. A failed save shows, and Retry stores it.
  await pg.evaluate(() => { window.__failSave = true; });
  await pg.locator('button:has-text("Follow-up completed")').click(); await sleep(300);
  await pg.locator('tr[aria-label="Nina Test"] button:has-text("Undo")').click(); await sleep(600);
  const warn = pg.locator('[data-testid="fu-unsaved"]');
  ok(await warn.count() === 1 && /isn't saved/.test(await warn.innerText()), "a failed save says the follow-up isn't saved");
  ok((await stored("k1"))?.status === "sent", "the store still has the old row");
  await pg.evaluate(() => { window.__failSave = false; });
  await warn.locator('button:has-text("Retry save")').click(); await sleep(600);
  ok(await warn.count() === 0, "Retry save clears the warning");
  ok((await stored("k1"))?.status !== "sent", "Retry save stores the row");
  const sent = await pg.evaluate(() => window.__calls.filter((c) => /send|create_draft/.test(c.tool)).length);
  ok(sent === 0, "nothing is sent or drafted in Outlook");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await b.close(); server.close();
})().catch(async (e) => { console.log("FAIL  crashed " + e.message); process.exitCode = 1; if (b) await b.close(); server.close(); });
