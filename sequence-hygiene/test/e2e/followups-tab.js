// Follow-ups tab: the Call Follow-ups tool (followups/) embedded in Sequence Control. Fake
// window.claude, made-up data only. Checks it mounts, drafts from a Trellus transcript, keeps its
// state across Sequence Control re-renders, saves its rows apart from checks, and leaves
// Sequence Control's own styles alone.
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
      if (tool === "apollo_phone_calls_search") return wrap({ pagination: { per_page: input.per_page, total_pages: 1 }, phone_calls: calls, faceting: { phone_call_stats_facets: facets } });
      if (tool === "apollo_contacts_activity_history") return wrap({ activities: [] });
      if (tool === "outlook_email_search") return wrap([]);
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
    doc: (id) => ({ get: async () => snap(`${p}/${id}`), set: async (v) => { docs.set(`${p}/${id}`, JSON.parse(JSON.stringify(v))); }, delete: async () => { docs.delete(`${p}/${id}`); } }),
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
  await pg.goto(url());
  await pg.waitForSelector('.nav-item[data-v="followups"]');
  const btnBg = () => pg.evaluate(() => { const g = (sel) => { const e = document.querySelector(sel); if (!e) return "none"; const c = getComputedStyle(e); return [c.backgroundColor, c.color, c.fontFamily, c.fontSize, c.borderRadius].join(","); }; return [g("body"), g(".pagebar h1"), g(".nav-item"), g(".card")].join(" | "); });
  const before = await btnBg();
  ok(await pg.locator('.nav-item[data-v="followups"]').innerText() === "Follow-ups", "Follow-ups tab is in the menu");
  await pg.click('.nav-item[data-v="followups"]');
  await pg.waitForSelector('button:has-text("Pull calls")', { timeout: 10000 });
  ok(await pg.evaluate(() => !!document.querySelector(".cfu-host") && !!document.querySelector(".cfu-host").shadowRoot), "the tool mounts in its own shadow root");
  await sleep(800);
  const conns = await pg.locator('aside[aria-label="Connection health"]').innerText();
  ok(/Apollo\s*Healthy/.test(conns) && /Outlook\s*Healthy/.test(conns) && /Trellus\s*Healthy/.test(conns), "connection agent reads Apollo, Outlook and Trellus healthy");
  ok(await pg.evaluate(() => getComputedStyle(document.querySelector(".cfu-host").shadowRoot.querySelector(".fu-conns")).position) === "static", "connection panel sits in the tab, not fixed over the menu");
  await pg.click('button:has-text("Pull calls")'); await sleep(1500);
  ok(/Nina Test/.test(await pg.locator("main").innerText()), "pulls the call for Nina");
  await pg.locator('tr[aria-label="Nina Test"] button:has-text("Draft")').click(); await sleep(1500);
  const get = await pg.evaluate(() => window.__calls.filter((c) => c.tool === "trellus_get_session"));
  ok(get.length === 1 && get[0].input.session_id === "ab".repeat(24), "opening the call pulls its Trellus transcript");
  const prompt = await pg.evaluate(() => (window.__prompts || []).join("\n"));
  ok(/three weeks in Sage/.test(prompt) && !/SUMMARYMARKER/.test(prompt), "draft is written from the transcript, never the Apollo note summary");
  const body = pg.locator('textarea[aria-label="Body"]');
  ok((await body.inputValue()).includes("Hi Nina"), "draft body is filled");
  // A Sequence Control re-render while typing must not touch the tool.
  await body.fill("EDITED BODY KEEP");
  const hostBefore = await pg.evaluate(() => { window.__host = document.querySelector(".cfu-host"); return true; });
  // The open draft covers the page, so trigger the re-render the way a background check would.
  await pg.evaluate(() => document.querySelector('[data-act="toggle-sources"]').click()); await sleep(300);
  await pg.evaluate(() => document.querySelector('[data-act="toggle-sources"]').click()); await sleep(300);
  ok(hostBefore && await pg.evaluate(() => document.querySelector(".cfu-host") === window.__host && window.__host.isConnected), "re-renders keep the same mounted tool");
  ok(await body.inputValue() === "EDITED BODY KEEP", "typed draft text survives a re-render");
  await pg.click('button[aria-label="Close"]').catch(() => {}); await sleep(400);
  // Away and back.
  await pg.click('.nav-item[data-v="history"]'); await sleep(500);
  ok(await pg.evaluate(() => !document.querySelector(".cfu-host") && !window.__host.isConnected), "leaving the tab takes the tool off the page");
  await pg.click('.nav-item[data-v="followups"]'); await sleep(500);
  ok(/Nina Test/.test(await pg.locator("main").innerText()), "coming back shows the same pulled calls");
  // A follow-up is written as the rep who made the call.
  await pg.selectOption('select[aria-label="Rep"]', "6a738903389433001cdab5da"); await sleep(400);
  await pg.click('button:has-text("Pull calls")'); await sleep(1500);
  ok(/Rita Test/.test(await pg.locator("main").innerText()) && /by Carly/.test(await pg.locator('tr[aria-label="Rita Test"]').innerText()), "Carly's call shows by Carly, read from the call's user id");
  await pg.evaluate(() => { window.__prompts = []; });
  await pg.locator('tr[aria-label="Rita Test"] button:has-text("Draft")').click(); await sleep(1500);
  const from = await pg.locator(".fu-from").innerText();
  const p2 = await pg.evaluate(() => (window.__prompts || []).join("\n"));
  ok(/Written as Carly, who made this call/.test(from) && /This was Carly's call/.test(from), "the draft panel says it's written as Carly and that Outlook saves to your mailbox");
  ok(/You are Carly/.test(p2) && /REP is Carly/.test(p2) && !/You are Jack/.test(p2), "the draft prompt is written as Carly, not as the signed-in rep");
  await pg.click('button[aria-label="Close"]').catch(() => {}); await sleep(400);
  // Storage: rows tagged so Sequence Control's own reads never see them, and the reverse.
  const stored = await pg.evaluate(() => Object.entries(JSON.parse(sessionStorage.getItem("mockdb") || "{}")).filter(([k]) => /\/fu_/.test(k)).map(([, v]) => v));
  ok(stored.length >= 1 && stored.every((v) => v.kind === "fu"), "follow-up rows are saved with kind fu");
  await pg.click('.nav-item[data-v="check"]'); await sleep(500);
  const after = await btnBg();
  ok(after === before, "Sequence Control's own styles are unchanged " + (after === before ? "" : before + " => " + after));
  const sent = await pg.evaluate(() => window.__calls.filter((c) => /send|create_draft/.test(c.tool)).length);
  ok(sent === 0, "nothing is sent or drafted in Outlook without a click");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await b.close(); server.close();
})().catch(async (e) => { console.log("FAIL  crashed " + e.message); process.exitCode = 1; if (b) await b.close(); server.close(); });
