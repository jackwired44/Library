// Documentation tab: renders every section, reads rules and sources live, writes nothing. Fake window.claude, made-up data only.
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs");
const server = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(fs.readFileSync(require("path").join(__dirname, "../../dist/sequence-hygiene.html"))); }).listen(0);
const path = () => `http://127.0.0.1:${server.address().port}/`;
const mock = () => {
  const writes = []; window.__writes = writes; window.__downloads = [];
  const T = "aaaaaaaaaaaaaaaaaaaaaaaa", OTHER = "bbbbbbbbbbbbbbbbbbbbbbbb", CALLSEQ = "cccccccccccccccccccccccc";
  const contact = (id, first, company, domain, extra = {}) => ({ id, name: `${first} Test`, first_name: first, last_name: "Test", email: `${first.toLowerCase()}@${domain}`, email_status: "verified", title: "Controller", last_activity_date: "2026-11-25T00:00:00Z", organization_name: company, account: { id: `acc${id}`, domain }, typed_custom_fields: { f: "Wants Dynamics 365 Business Central" }, contact_campaign_statuses: [{ emailer_campaign_id: T, emailer_campaign_name: "Target Emails", status: "paused", current_step_position: extra.step || 1, added_at: "2026-11-20T00:00:00Z", send_email_from_email_account_id: "mbox1" }, ...(extra.statuses || [])], deals: [], ...extra.over });
  const people = [
    contact("c1", "Alpha", "Alpha Works", "alpha.example"),
    contact("c2", "Beta", "Beta Foods", "beta.example", { step: 2 }),
    contact("c3", "Gamma", "Gamma Co", "gamma.example", { step: 2 }),
    contact("c4", "Delta", "Delta LLC", "delta.example", { statuses: [{ emailer_campaign_id: OTHER, emailer_campaign_name: "Other Seq", status: "active", current_step_position: 2, added_at: "2026-11-01T00:00:00Z" }] }),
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
      (window.__calls = window.__calls || []).push([tool, input]);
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
  await pg.click('button.nav-item:has-text("Documentation")');
  await pg.waitForSelector(".docs");
  for (const h of ["What it is", "Screens", "How a check runs", "Buckets", "Rules", "Sources", "Prompts", "Safety and Apollo", "Data and privacy", "Not built yet", "Download the build", "What's changed"]) ok(await pg.isVisible(`.doc-sec h2:text-is("${h}")`), `section: ${h}`);
  const ruleRows = await pg.$$eval(".doc-rules tbody tr", (r) => r.length);
  const ruleTotal = Number((await pg.textContent(".doc-facts li:nth-child(2) strong")).trim());
  ok(ruleRows === ruleTotal && ruleRows > 10, `every rule is listed, read live (${ruleRows})`);
  ok(await pg.isVisible("#doc-sources >> text=Apollo") && await pg.isVisible("#doc-sources >> text=only after you confirm"), "sources list Apollo and flag its write tools");
  ok(await pg.isVisible("#doc-what >> text=Apollo credits used"), "0 credits stated");
  // turning a rule off shows on the docs page
  await pg.click('button.nav-item:has-text("Rules")');
  await pg.click(".rule:has-text('Replied') .switch");
  await pg.click('button.nav-item:has-text("Documentation")');
  ok(await pg.isVisible(".doc-rules tr.off:has-text('Replied')"), "a rule switched off reads as Off here");
  await pg.click('.doc-toc a:has-text("What\'s changed")');
  await pg.waitForTimeout(600);
  ok(await pg.isVisible("#doc-changes >> text=v24"), "table of contents jumps to the changelog");
  ok(await pg.isVisible("#doc-finishing >> text=A guess never finishes a lead") && await pg.isVisible(".doc-toc >> text=How a finish is protected"), "Documentation explains how a finish is protected (v76 to v79)");
  // Download the build: three zips, each a real zip that opens, with START-HERE.md and the source files
  ok(await pg.$$eval("#doc-build [data-act=zip-dl]", (b) => b.length) === 3, "three zip downloads offered");
  for (const v of ["whole", "cleaner", "prompts"]) await pg.click(`#doc-build [data-act=zip-dl][data-v=${v}]`);
  const zips = await pg.evaluate(() => window.__downloads.map((d) => ({ filename: d.filename, bytes: Array.from(d.data) })));
  ok(zips.length === 3 && zips.every((z) => /^sequence-hygiene-(whole|cleaner|prompts)-\d{4}-\d{2}-\d{2}\.zip$/.test(z.filename)), "each saves as a dated .zip");
  const fsx = require("fs"), osx = require("os"), px = require("path"), { spawnSync } = require("child_process");
  const names = {};
  for (const z of zips) {
    const f = px.join(fsx.mkdtempSync(px.join(osx.tmpdir(), "shdoc-")), z.filename); fsx.writeFileSync(f, Buffer.from(z.bytes));
    const r = spawnSync("python3", ["-I", "-c", "import sys,zipfile,json;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(json.dumps(z.namelist()))", f], { encoding: "utf8" });
    names[z.filename.split("-")[2]] = r.status === 0 ? JSON.parse(r.stdout) : [];
    if (process.env.ZIP_OUT && z.filename.includes("-whole-")) fsx.copyFileSync(f, process.env.ZIP_OUT);
    if (z.filename.includes("-whole-")) {
      const sh = spawnSync("python3", ["-I", "-c", "import sys,zipfile;print(zipfile.ZipFile(sys.argv[1]).read('START-HERE.md').decode())", f], { encoding: "utf8" }).stdout;
      ok(/switched off \(PUSH_ENABLED = false/.test(sh) && /\| Trellus \|/.test(sh) && /Teams/.test(sh) && /## Workflows/.test(sh) && /"downloads":true/.test(sh) && !/NOT built/.test(sh) && /How a finish is protected/.test(sh) && /Bring back/.test(sh), "START-HERE covers workflows, every source and the capabilities, and says Push is built and off");
    }
  }
  ok(["src/followups.bundle.js", "scripts/benchmark.js", "scripts/sourceFiles.js", "followups/vite.config.ts", "followups/index.html", "followups/package-lock.json", ".gitignore"].every((f) => names.whole.includes(f)), "whole build zip has every project file, the Follow-ups bundle included");
  ok(names.whole.includes("START-HERE.md") && names.whole.includes("src/app.js") && names.whole.includes("build.js") && names.whole.includes("test/zip.test.js"), `whole build zip opens and has everything (${names.whole.length} files)`);
  ok(names.cleaner.includes("src/rules.js") && !names.cleaner.includes("src/promptSeeds.js"), "Cleaner zip has the rules, not the prompts");
  ok(names.prompts.includes("src/promptSeeds.js") && !names.prompts.includes("src/rules.js"), "Prompts zip has the prompts, not the rules");
  ok(Object.values(names).every((n) => !n.some((x) => /CLAUDE\.md|dist\//.test(x))), "no repo-wide CLAUDE.md or built page inside");
  if (process.env.SHOTS) { await pg.screenshot({ path: process.env.SHOTS + "/docs.png" }); }
  const calls = await pg.evaluate(() => window.__calls || []);
  ok(calls.every(([t]) => !/remove|add_contact|skip|complete|update|create/.test(t)), "nothing was written to Apollo");
  ok(errors.length === 0, `no page errors (${errors.join(" | ")})`);
  await b.close(); server.close();
})();
