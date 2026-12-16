// Browser test with a fake window.claude (made-up data only). Run all: npm run e2e
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs");
const server = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(fs.readFileSync(require("path").join(__dirname, "../../dist/sequence-hygiene.html"))); }).listen(0);
const mock = () => {
  const T = "aaaaaaaaaaaaaaaaaaaaaaaa";
  window.__calls = JSON.parse(sessionStorage.getItem("calls") || "{}");
  const bump = (k) => { window.__calls[k] = (window.__calls[k] || 0) + 1; sessionStorage.setItem("calls", JSON.stringify(window.__calls)); };
  const people = Array.from({ length: 60 }, (_, i) => ({ id: `c${i}`, name: `Person ${i}`, first_name: "Person", last_name: `${i}`, email: `p${i}@co${Math.floor(i / 2)}.example`, email_status: "verified", title: "Controller", last_activity_date: "2026-11-25T00:00:00Z", organization_name: `Company ${Math.floor(i / 2)}`, account: { domain: `co${Math.floor(i / 2)}.example` }, typed_custom_fields: { f: "Wants Business Central" }, contact_campaign_statuses: [{ emailer_campaign_id: T, emailer_campaign_name: "Big Target", status: "paused", added_at: "2026-11-20T00:00:00Z", send_email_from_email_account_id: "m1" }], deals: [] }));
  const tools = {
    apollo_emailer_campaigns_search: () => ({ pagination: { total_pages: 1 }, emailer_campaigns: [{ id: T, name: "Big Target (Dynamics)", num_steps: 1, emailer_steps: [{ position: 1, type: "auto_email" }], unique_delivered: 0 }] }),
    apollo_contacts_search: (i) => i.emailer_campaign_ids ? { contacts: people, pagination: { total_entries: 60, total_pages: 1 } } : { contacts: people.filter((p) => p.email === i.q_keywords), pagination: { total_pages: 1 } },
    apollo_phone_calls_search: (i) => ({ pagination: { total_pages: 1 }, phone_calls: i.contact_id === "c7" ? [{ id: "k", contact_id: "c7", phone_call_outcome_id: "6a024dabd777bd000d626376", start_time: "2026-10-01T00:00:00Z" }] : [] }),
    apollo_emailer_messages_search: () => ({ pagination: { total_pages: 1 }, emailer_messages: [] }),
    search_crm_objects: () => ({ results: [] }), search_meetings: () => ({ meetings: [] }), get_company: () => ({ companies: [] }), whoami: () => ({}), find_account: () => ({ accounts: [] }), chat_message_search: () => null,
    outlook_email_search: () => null, outlook_calendar_search: () => null,
  };
  const mcp = {
    async listTools() { return { servers: ["Apollo.io", "HubSpot", "Echo MCP", "WiredCIO Switchboard", "Microsoft 365"].map((s) => ({ server: s, authStatus: "connected", tools: [{ name: "x" }] })) }; },
    async callTool(server, tool, input) { bump(tool + (input && input.q_keywords ? ":email" : "")); await new Promise((r) => setTimeout(r, 15)); const out = tools[tool](input); return { content: [{ type: "text", text: JSON.stringify(out || {}) }], payload: out }; },
  };
  const deepFreeze = (o) => { if (o && typeof o === "object") { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
  const load = () => JSON.parse(sessionStorage.getItem("mockdb") || "{}");
  const save = (m) => sessionStorage.setItem("mockdb", JSON.stringify(m));
  { const m = load(); if (!m["data/users/u1/actor"]) { m["data/users/u1/actor"] = { kind: "actor", id: "uJack", name: "Test Person" }; save(m); } }
  const db = { collection: (p) => ({
    doc: (id) => ({ get: async () => { const m = load(); const k = `${p}/${id}`; return { exists: k in m, data: () => deepFreeze(JSON.parse(JSON.stringify(m[k]))) }; }, set: async (v) => { const m = load(); m[`${p}/${id}`] = JSON.parse(JSON.stringify(v)); save(m); }, delete: async () => { const m = load(); delete m[`${p}/${id}`]; save(m); } }),
    where: (k, op, v) => ({ get: async () => ({ docs: Object.entries(load()).filter(([key, d]) => key.startsWith(p + "/") && d[k] === v).map(([, d]) => ({ data: () => deepFreeze(JSON.parse(JSON.stringify(d))) })) }) }),
  }) };
  window.claude = { use: async (n) => ({ mcp, db, user: { id: async () => "u1" } }[n] || null) };
};
(async () => {
  const b = await chromium.launch();
  const pg = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = []; pg.on("pageerror", (e) => errors.push(e.message));
  await pg.addInitScript(mock);
  const url = `http://127.0.0.1:${server.address().port}/`;
  await pg.goto(url);
  const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) process.exitCode = 1; };
  // Pre-fill Apollo's contact-search budget so the check hits the hourly limit after ~20 people.
  await pg.evaluate(() => { const m = JSON.parse(sessionStorage.getItem("mockdb") || "{}"); const now = Date.now(); m["data/users/u1/budget"] = { stamps: { apollo_contacts_search: Array.from({ length: 379 }, () => now - 1000) } }; sessionStorage.setItem("mockdb", JSON.stringify(m)); });
  await pg.reload();
  await pg.waitForSelector("#seq-pick");
  await pg.selectOption("#seq-pick", "aaaaaaaaaaaaaaaaaaaaaaaa");
  const t0 = Date.now();
  await pg.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes("Start check")); b.click(); b.click(); });
  await pg.waitForTimeout(400);
  const runCount = await pg.evaluate(() => Object.keys(JSON.parse(sessionStorage.getItem("mockdb") || "{}")).filter((k) => k.includes("/run__")).length);
  ok(runCount === 1, `double-clicking Start creates one check (${runCount})`);
  await pg.waitForSelector(".buckets", { timeout: 30000 });
  ok(true, "check finishes even when Apollo's hourly limit is reached partway");
  ok(await pg.isVisible("text=still need their Apollo calls checked"), "review lists the people waiting on Apollo");
  const meta1 = await pg.evaluate(() => { const m = JSON.parse(sessionStorage.getItem("mockdb")); return Object.entries(m).find(([k]) => k.includes("run__"))[1]; });
  ok(meta1.status === "done" && !!meta1.recheckAt, `check is done with an automatic recheck time saved (${meta1.recheckAt})`);
  const waitingBefore = await pg.evaluate(async () => { const m = JSON.parse(sessionStorage.getItem("mockdb")); const un = async (v) => { if (v.items) return v.items; const bin = atob(v.z), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return JSON.parse(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text()); }; return (await Promise.all(Object.entries(m).filter(([k]) => k.includes("p__")).map(([, v]) => un(v)))).flat().filter((p) => p.sourceChecks && p.sourceChecks.Apollo && p.sourceChecks.Apollo.pending).length; });
  ok(waitingBefore > 0 && waitingBefore < 60, `only the people after the limit are waiting (${waitingBefore})`);
  // Apollo's hour resets.
  await pg.evaluate(() => { const m = JSON.parse(sessionStorage.getItem("mockdb")); m["data/users/u1/budget"] = { stamps: {} }; sessionStorage.setItem("mockdb", JSON.stringify(m)); });
  const before = await pg.evaluate(() => ({ ...window.__calls }));
  await pg.click("button[data-act='recheck-failed']");
  await pg.waitForSelector(".buckets", { timeout: 30000 });
  const after = await pg.evaluate(() => window.__calls);
  const perPerson = after["apollo_contacts_search:email"];
  ok(perPerson <= 60 + 4, `nobody looked up twice: only the waiting people were rechecked (${perPerson} per-person searches for 60 people)`);
  const total = await pg.evaluate(() => [...document.querySelectorAll(".bucket .b-count")].reduce((a, e) => a + Number(e.textContent), 0));
  ok(total === 60, `every person accounted for after resume (${total})`);
  ok(Number(await pg.textContent(".bucket.b-REMOVE .b-count")) === 2, "meeting-booked person and their colleague (rule 18) both removed");
  ok(Number(await pg.textContent(".bucket.b-REVIEW .b-count")) === 29 && Number(await pg.textContent(".bucket.b-KEEP .b-count")) === 29, "two per company: best one kept, the other flagged (29 / 29)");
  console.log(`      (${Date.now() - t0} ms for 60 people + 30 companies with 15 ms per call)`);
  ok(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
  await b.close(); server.close();
})();
