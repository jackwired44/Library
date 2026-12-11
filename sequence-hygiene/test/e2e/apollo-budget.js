// Browser test with a fake window.claude (made-up data only). Run all: npm run e2e
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs");
const server = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(fs.readFileSync(require("path").join(__dirname, "../../dist/sequence-hygiene.html"))); }).listen(0);
const path = () => `http://127.0.0.1:${server.address().port}/`;
const mock = () => {
  const writes = []; window.__writes = writes; window.__downloads = [];
  const T = "aaaaaaaaaaaaaaaaaaaaaaaa", OTHER = "bbbbbbbbbbbbbbbbbbbbbbbb", CALLSEQ = "cccccccccccccccccccccccc";
  const N = 60;
  const contact = (i) => {
    const id = `p${i}`, domain = `co${i % 45}.example`;
    // A third never touched (no activity), the rest touched at various dates.
    const last = i % 3 === 0 ? null : `2026-${String(9 + (i % 3)).padStart(2, "0")}-${String(1 + (i % 27)).padStart(2, "0")}T00:00:00Z`;
    return { id, name: `Person${i} Test`, first_name: `Person${i}`, last_name: "Test", email: `person${i}@${domain}`, email_status: "verified", title: "Controller", last_activity_date: last, organization_name: `Company ${i % 45}`, account: { id: `acc${i % 45}`, domain }, typed_custom_fields: { f: "Wants Dynamics 365 Business Central" }, contact_campaign_statuses: [{ emailer_campaign_id: T, emailer_campaign_name: "Target Emails", status: "active", added_at: "2026-11-20T00:00:00Z", send_email_from_email_account_id: "mbox1", current_step_position: 1 + (i % 2) }], deals: [] };
  };
  const people = Array.from({ length: N }, (_, i) => contact(i));
  window.__N = N;
  const tools = {
    apollo_emailer_campaigns_search: () => ({ pagination: { total_pages: 1 }, emailer_campaigns: [
      { id: T, name: "Target Emails (Dynamics)", active: true, num_steps: 2, emailer_steps: [{ position: 1, type: "auto_email" }, { position: 2, type: "call" }], unique_delivered: 0 },
      { id: CALLSEQ, name: "Dynamics Call Seq", active: true, num_steps: 2, emailer_steps: [{ position: 1, type: "call" }, { position: 2, type: "call" }] }] }),
    apollo_contacts_search: (i) => {
      if (i.emailer_campaign_ids && i.emailer_campaign_ids[0] === T) { const per = Number(i.per_page || 100), pg = Number(i.page || 1); return { contacts: people.slice((pg - 1) * per, pg * per), pagination: { total_entries: N, total_pages: Math.ceil(N / per) } }; }
      if (i.emailer_campaign_ids) return { contacts: [], pagination: { total_entries: 0, total_pages: 1 } };
      if (i.contact_ids) return { contacts: people.filter((p) => i.contact_ids.includes(p.id)), pagination: { total_pages: 1 } };
      return { contacts: people.filter((p) => p.email === i.q_keywords), pagination: { total_pages: 1 } };
    },
    apollo_phone_calls_search: (i) => { window.__pc = (window.__pc || []).concat(JSON.stringify(Object.keys(i).sort())); return ({ pagination: { total_pages: 1 }, phone_calls: [], faceting: { phone_call_stats_facets: [] } }); },
    apollo_emailer_messages_search: () => ({ pagination: { total_pages: 1 }, emailer_messages: [] }),
    apollo_users_search: () => ({ pagination: { total_pages: 1 }, users: [{ id: "uJack", name: "Jack Tester" }] }),
    apollo_tasks_search: () => ({ pagination: { total_pages: 1 }, tasks: [] }),
    apollo_emailer_campaigns_show: () => ({ emailer_campaign: { id: T, name: "Target Emails (Dynamics)" }, emailer_steps: [], emailer_touches: [], emailer_templates: [] }),
    search_crm_objects: () => ({ results: [], total: 0 }),
    search_meetings: () => ({ meetings: [] }),
    get_company: () => ({ matches: 0, companies: [] }),
    whoami: () => ({}),
    find_account: () => ({ accounts: [] }),
    chat_message_search: () => null,
    outlook_email_search: () => null,
    outlook_calendar_search: () => null,
  };
  const mcp = {
    async listTools() { return { servers: ["Apollo.io", "HubSpot", "Echo MCP", "WiredCIO Switchboard", "WiredCIO PSA", "Microsoft 365"].map((s) => ({ server: s, authStatus: "connected", tools: [{ name: "x" }] })) }; },
    async callTool(server, tool, input) {
      window.__count = window.__count || {}; const k = `${server}|${tool}`; window.__count[k] = (window.__count[k] || 0) + 1;
      if (!tools[tool]) throw { code: "tool_error", message: `no mock for ${tool}` };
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
  const T = "aaaaaaaaaaaaaaaaaaaaaaaa";
  await pg.click(`button.nav-item:has-text("Run a check")`);
  await pg.waitForSelector(`#seq-pick option[value='${T}']`, { state: "attached" });
  await pg.selectOption("#seq-pick", T);
  await pg.evaluate(() => { window.__count = {}; });
  await pg.click("text=Start check");
  await pg.waitForSelector(".buckets", { timeout: 60000 });
  const count = await pg.evaluate(() => window.__count);
  const apollo = Object.entries(count).filter(([k]) => k.startsWith("Apollo.io|"));
  const total = apollo.reduce((n, [, v]) => n + v, 0);
  const N = await pg.evaluate(() => window.__N);
  console.log(`Apollo calls for a ${N}-person check: ${total} (${(total / N).toFixed(2)} per person)`);
  for (const [k, v] of apollo.sort((a, b) => b[1] - a[1])) console.log(`  ${k.split("|")[1]}: ${v}`);
  const others = Object.entries(count).filter(([k]) => !k.startsWith("Apollo.io|"));
  console.log(`Other sources: ${others.map(([k, v]) => `${k.split("|")[1]} ${v}`).join(", ")}`);
  ok(!apollo.some(([k]) => /enrich|_match|reveal|mixed_|people_api_search|create|validation|agent_/.test(k)), "no Apollo tool that can spend credits was called");
  // First check: one duplicate lookup per person, one call lookup per person with activity, plus shared reads.
  ok(total <= N + (N - Math.ceil(N / 3)) + 20, `a first check stays within its per-person budget (${total} for ${N})`);
  const never = Math.ceil(N / 3);
  const pc0 = await pg.evaluate(() => window.__pc || []);
  const perPerson = pc0.filter((k) => k.includes("contact_id")).length;
  ok(perPerson === N - never, `people with no activity on record get no call lookup (${perPerson} per-person call lookups, ${N - never} people with activity)`);
  const pc = await pg.evaluate(() => window.__pc || []); const by = {}; pc.forEach((k) => { by[k] = (by[k] || 0) + 1; }); console.log("phone call lookups by input:", JSON.stringify(by));
  // A second check of the same sequence soon after: saved call results and "no duplicate" results are reused.
  await pg.click(`button.nav-item:has-text("Run a check")`);
  await pg.waitForSelector(`#seq-pick option[value='${T}']`, { state: "attached" });
  await pg.selectOption("#seq-pick", T);
  await pg.evaluate(() => { window.__count = {}; window.__pc = []; });
  await pg.click("text=Start check");
  await pg.waitForFunction(() => window.__count && Object.keys(window.__count).length > 0, null, { timeout: 20000 });
  await pg.waitForSelector(".buckets", { timeout: 60000 });
  await pg.waitForTimeout(1500);
  const c2 = await pg.evaluate(() => window.__count);
  const total2 = Object.entries(c2).filter(([k]) => k.startsWith("Apollo.io|")).reduce((n, [, v]) => n + v, 0);
  console.log(`Second check of the same sequence: ${total2} Apollo calls`);
  for (const [k, v] of Object.entries(c2).filter(([k]) => k.startsWith("Apollo.io|")).sort((a, b) => b[1] - a[1])) console.log(`  ${k.split("|")[1]}: ${v}`);
  ok(total2 <= Math.ceil(total / 4), `a re-check soon after uses far fewer Apollo calls (${total2} vs ${total})`);
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await b.close(); server.close();
})();
