// Sequence builder (beta) browser test with a fake window.claude (made-up data only). Run all: npm run e2e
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
    apollo_emailer_campaigns_show: (i) => {
      if (i.id === "eeeeeeeeeeeeeeeeeeeeeeee") return { emailer_campaign: { id: i.id, name: "Fresh Email Seq" }, emailer_steps: [{ id: "f1", position: 1, type: "auto_email", wait_time: 0, wait_mode: "day" }],
        emailer_touches: [{ id: "tf", emailer_step_id: "f1", emailer_template_id: "ef", status: "approved" }],
        emailer_templates: [{ id: "ef", subject: "Fresh hello", prompt_template: { system_instructions: "Fresh system", instructions: "Fresh user" } }] };
      if (i.id !== T) throw { code: "tool_error", message: "not found" };
      const sysA = window.__v2 ? "System A line one\nSystem A NEW line" : "System A line one\nSystem A line two";
      return {
        emailer_campaign: { id: T, name: "Target Emails (Dynamics)" },
        emailer_steps: [{ id: "s1", position: 1, type: "call", wait_time: 0, wait_mode: "day" }, { id: "s2", position: 2, type: "auto_email", wait_time: 1, wait_mode: "hour" }, { id: "s3", position: 3, type: "auto_email", wait_time: 2, wait_mode: "day" }],
        emailer_touches: [
          { id: "t2a", emailer_step_id: "s2", emailer_template_id: "e2a", status: "approved", unique_delivered: 120, unique_opened: 30, unique_replied: 6, unique_demoed: 2, open_rate: 0.25, reply_rate: 0.05 },
          { id: "t2b", emailer_step_id: "s2", emailer_template_id: "e2b", status: "approved", unique_delivered: "loading" },
          { id: "t3", emailer_step_id: "s3", emailer_template_id: "e3", status: "to_be_reviewed" }],
        emailer_templates: [
          { id: "e2a", subject: "Hello A", updated_at: "2026-11-01T00:00:00Z", prompt_template: { system_instructions: sysA, instructions: "User A" } },
          { id: "e2b", subject: "Hello B", prompt_template: { system_instructions: "System B", instructions: "User B" } },
          { id: "e3", subject: "Third", prompt_template: { system_instructions: "System C", instructions: "User C" } }],
      };
    },
    apollo_users_search: () => ({ pagination: { total_pages: 1 }, users: [{ id: "uJack", name: "Jack Tester" }, { id: "uCarly", name: "Carly Tester" }] }),
    apollo_emailer_campaigns_search: () => ({ pagination: { total_pages: 1 }, emailer_campaigns: [
      ...(window.__freshEmail ? [{ id: "eeeeeeeeeeeeeeeeeeeeeeee", name: "Fresh Email Seq", user_id: "uCarly", active: true, num_steps: 1, emailer_steps: [{ position: 1, type: "auto_email" }] }] : []),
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
    async listTools() { return { servers: ["Apollo.io", "HubSpot", "Echo MCP", "WiredCIO Switchboard", "WiredCIO PSA", "Microsoft 365"].map((s) => ({ server: s, authStatus: "connected", tools: [{ name: "x" }] })) }; },
    async callTool(server, tool, input) {
      sessionStorage.setItem("called", JSON.stringify(JSON.parse(sessionStorage.getItem("called") || "[]").concat(tool)));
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
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  const pg = await ctx.newPage();
  const errors = []; pg.on("pageerror", (e) => errors.push(e.message));
  await pg.addInitScript(() => { if (sessionStorage.getItem("mockdb")) return; sessionStorage.setItem("mockdb", JSON.stringify({ "data/users/u1/settings": { promptSequencesPinned: true, promptSequences: ["Jacks Dynamics Sequence", "Carly Dynamics Sequence", "11/23/26 Dynamics Emails", "Jack M365 Sequence", "Carly M365 Sequence", "Target Emails (Dynamics)"] } })); });
  await pg.addInitScript(mock);
  await pg.goto(path());
  const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) process.exitCode = 1; };
  const nav = (t) => pg.click(`button.nav-item:has-text("${t}")`);
  const T = "Target Emails (Dynamics)";
  const file = (n) => pg.locator(`button.prm-file:has-text("${n}")`);
  const shot = (n) => process.env.SHOTS ? pg.screenshot({ path: `${process.env.SHOTS}/${n}.png`, fullPage: !!process.env.FULL }) : null;
  await pg.waitForSelector(".nav-item");
  // Load the library once so "Copy steps from" has a real sequence shape to offer.
  await nav("Prompt library"); await pg.waitForSelector("button[data-act='prm-sync']:not([disabled])");
  await pg.click("button[data-act='prm-sync']"); await pg.waitForSelector(".toast:has-text('Read')", { timeout: 10000 });
  await nav("Sequence builder"); await pg.waitForSelector(".sb-shell");
  ok(await pg.isVisible(".nav-item:has-text('Sequence builder') .badge:has-text('beta')"), "Sequence builder sits under Prompts, marked beta");
  const edit = async (n) => pg.click(`.sb-step:nth-child(${n}) .sb-step-head`);
  const attr = (sel, a) => pg.$$eval(sel, (els, a) => els.map((e) => e.getAttribute(a)), a);
  const draftOpts = () => pg.$$eval("select[data-act='sb-open-draft'] option", (os) => os.map((o) => ({ v: o.value, t: o.textContent })));
  ok(await pg.locator(".sb-step").count() === 6, "starts from the 6 step mixed shape");
  ok(await pg.locator(".sb-edit").count() === 0, "steps start as one line each, nothing open");
  ok(await pg.isVisible(".sb-errs li:has-text('name')") && await pg.isDisabled("button[data-act='sb-create']"), "can't prepare without a name and prompts");
  await pg.click("button.gen-angle:has-text('CSP transfer & billing')");
  await pg.click("button.gen-angle:has-text('M365 licensing review')");
  await pg.fill("#sb-name", "CSP & Licensing Outbound"); await pg.press("#sb-name", "Tab");
  ok(await pg.isVisible(".sb-step:nth-child(1) .sb-missing:has-text('no subject')"), "the step line shows a missing subject");
  await edit(1);
  await pg.fill(".sb-step.editing input[data-k='subject']", "microsoft licensing"); await pg.press(".sb-step.editing input[data-k='subject']", "Tab");
  await pg.waitForSelector(".sb-shell p.ok:has-text('Ready')");
  ok(await pg.isEnabled("button[data-act='sb-create']"), "name, areas and a subject make it ready");
  ok(await pg.isVisible(".sb-step:nth-child(1) .sb-detail:has-text('microsoft licensing')"), "the subject shows on the step line");
  ok(JSON.stringify(await attr(".sb-step.email", "data-touch")) === JSON.stringify(["first", "second", "final"]), "email steps get first, second and final touchpoints");
  ok(await pg.isVisible(".sb-step:nth-child(5) .sb-day-n:has-text('Day 9')"), "the day timeline adds up the waits");
  // Only one step open at a time; each email step's prompt is built for its own touchpoint.
  await edit(6);
  ok(await pg.locator(".sb-edit").count() === 1 && await pg.isVisible(".sb-step:nth-child(6).editing"), "opening a step closes the other");
  await pg.click(".sb-step.editing button[data-act='sb-step-open']");
  const sysLast = await pg.inputValue(".sb-step.editing textarea[data-k='systemPrompt']");
  ok(sysLast.includes("last email in the sequence") && sysLast.includes("CSP transfer & billing"), "the last email's prompt is the final touchpoint, aimed at CSP");
  await pg.fill(".sb-step.editing textarea[data-k='userPrompt']", "Edited user prompt."); await pg.press(".sb-step.editing textarea[data-k='userPrompt']", "Tab");
  ok(await pg.isVisible(".sb-step.email .tag:has-text('Edited by hand')"), "a hand edit is marked");
  await pg.click(".sb-step.editing button.sb-done");
  ok(await pg.locator(".sb-edit").count() === 0, "Done closes the step");
  // Add, move and remove steps, with undo.
  await pg.selectOption("select[data-act='sb-add']", "auto_email");
  ok(await pg.locator(".sb-step").count() === 7 && await pg.isVisible(".sb-step:nth-child(7).editing"), "a step can be added, and opens for editing");
  ok(JSON.stringify(await attr(".sb-step.email", "data-touch")) === JSON.stringify(["first", "second", "third", "final"]), "touchpoints renumber when an email is added");
  await pg.click(".sb-step.editing button[data-act='sb-step-del']");
  ok(await pg.locator(".sb-step").count() === 6 && await pg.isVisible("button[data-act='sb-undo']"), "a step can be removed, with undo");
  await pg.click("button[data-act='sb-undo']");
  ok(await pg.locator(".sb-step").count() === 7, "undo brings it back");
  await edit(7); await pg.click(".sb-step.editing button[data-act='sb-step-del']");
  await edit(2); await pg.click(".sb-step.editing button[data-act='sb-step-move'][data-dir='-1']");
  ok(await pg.getAttribute(".sb-step:nth-child(1)", "data-type") === "call", "a step can move up");
  ok(await pg.getAttribute(".sb-step:nth-child(2)", "data-touch") === "first", "the moved email stays the first touchpoint");
  await pg.click(".sb-step.editing button[data-act='sb-step-move'][data-dir='1']");
  // LinkedIn note limit.
  await edit(5);
  await pg.fill(".sb-step.editing textarea[data-k='note']", "x".repeat(320)); await pg.press(".sb-step.editing textarea[data-k='note']", "Tab");
  ok(await pg.isVisible(".sb-errs li:has-text('300 characters')") && await pg.isDisabled("button[data-act='sb-create']") && await pg.isVisible(".sb-step:nth-child(5) .tag:has-text('Note too long')"), "a LinkedIn note over 300 characters blocks it");
  await pg.fill(".sb-step.editing textarea[data-k='note']", "Hi {{first_name}}, glad to connect."); await pg.press(".sb-step.editing textarea[data-k='note']", "Tab");
  // Options fold away but stay reachable.
  await pg.click(".sb-more summary");
  await pg.click("button[data-act='sb-opt'][data-k='sender'][data-v='carly']");
  ok(await pg.isVisible(".sb-more[open] .sb-opt") && await pg.isVisible(".sb-more summary:has-text('From Carly')"), "More options stay open while changing them");
  await pg.click("button[data-act='sb-opt'][data-k='sender'][data-v='jack']");
  // The payload Apollo would get.
  await pg.click(".sb-json summary");
  const payload = JSON.parse(await pg.textContent(".sb-json pre"));
  ok(payload.active === false && !payload.contact_ids && payload.emailer_steps.length === 6, "payload is switched off, enrolls nobody, has every step");
  const e = payload.emailer_steps.filter((s) => s.type === "auto_email");
  ok(e[0].emailer_touches[0].emailer_template.prompt_template.system_instructions.includes("first email in the sequence") && e[1].emailer_touches[0].type === "reply_to_thread", "each email carries its prompt and thread");
  ok(e[2].emailer_touches[0].emailer_template.prompt_template.instructions === "Edited user prompt.", "the hand edit is what Apollo would get");
  await pg.click(".sb-json summary");
  await shot("builder");
  // Prepare: confirm tick, then logged, not sent.
  await pg.click("button[data-act='sb-create']");
  ok(await pg.isVisible(".sb-confirm:has-text('switched off')") && await pg.isDisabled("button[data-act='sb-prepare']"), "confirm screen needs the tick");
  await pg.check(".sb-confirm input[data-act='sb-tick']");
  await pg.click("button[data-act='sb-prepare']");
  await pg.waitForSelector(".toast:has-text('Nothing was sent')");
  ok(await pg.isVisible(".sb-shell p:has-text('Last prepared')"), "prepared, and says so");
  // Copy the shape of a live sequence.
  await pg.click("button[data-act='sb-new']");
  ok((await draftOpts()).some((o) => o.t.includes("CSP & Licensing Outbound")), "the draft is saved in the list");
  await pg.selectOption("select[data-act='sb-start']", "copy:Target Emails (Dynamics)");
  ok(JSON.stringify(await attr(".sb-step", "data-type")) === JSON.stringify(["call", "auto_email", "auto_email"]), "copy keeps the live sequence's steps");
  ok(await pg.getAttribute(".sb-step:nth-child(2)", "data-wait-mode") === "hour", "and its waits");
  // Survives a reload.
  await pg.reload(); await pg.waitForSelector(".nav-item");
  await nav("Sequence builder"); await pg.waitForSelector("select[data-act='sb-open-draft']");
  const saved = (await draftOpts()).find((o) => o.t.includes("CSP & Licensing Outbound"));
  await pg.selectOption("select[data-act='sb-open-draft']", saved.v);
  ok(await pg.inputValue("#sb-name") === "CSP & Licensing Outbound" && await pg.locator(".sb-step").count() === 6, "the draft reloads with its steps");
  // Audit entry.
  await nav("Generator"); await pg.waitForSelector(".gaud");
  ok(await pg.isVisible(".gaud-row:has-text('Sequence prepared, not sent')"), "the Generation audit records it as prepared, not sent");
  // Delete takes two clicks.
  await nav("Sequence builder"); await pg.waitForSelector("button[data-act='sb-del']");
  await pg.click("button[data-act='sb-del']"); ok(await pg.isVisible("button[data-act='sb-del']:has-text('Delete?')"), "delete asks first");
  await pg.click("button[data-act='sb-del']");
  ok(!(await draftOpts()).some((o) => o.t.includes("CSP & Licensing Outbound")), "and then deletes");
  const called = await pg.evaluate(() => JSON.parse(sessionStorage.getItem("called") || "[]"));
  ok(!called.some((t) => /remove|add_contact|skip|complete|update|create|approve|enrich|match/.test(t)), "nothing was written to Apollo");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await b.close(); server.close();
})();
