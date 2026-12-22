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
    apollo_emailer_campaigns_show: (i) => {
      if (i.id === "eeeeeeeeeeeeeeeeeeeeeeee") return { emailer_campaign: { id: i.id, name: "Fresh Email Seq" }, emailer_steps: [{ id: "f1", position: 1, type: "auto_email", wait_time: 0, wait_mode: "day" }],
        emailer_touches: [{ id: "tf", emailer_step_id: "f1", emailer_template_id: "ef", status: "approved" }],
        emailer_templates: [{ id: "ef", subject: "Fresh hello", prompt_template: { system_instructions: "Fresh system", instructions: "Fresh user" } }] };
      if (i.id === "ffffffffffffffffffffffff") return { emailer_campaign: { id: i.id, name: "New Year Seq" }, emailer_steps: [{ id: "n1", position: 1, type: "auto_email", wait_time: 0, wait_mode: "day" }],
        emailer_touches: [{ id: "tn", emailer_step_id: "n1", emailer_template_id: "en", status: "approved" }],
        emailer_templates: [{ id: "en", subject: "New year hello", prompt_template: { system_instructions: "NY system", instructions: "NY user" } }] };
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
          { id: "e2a", subject: "Hello A", updated_at: "2026-11-01T00:00:00Z", prompt_template: { system_instructions: sysA, instructions: "User A. We also manage Microsoft 365 licensing for teams like theirs." } },
          { id: "e2b", subject: "Hello B", prompt_template: { system_instructions: "System B", instructions: "User B" } },
          { id: "e3", subject: "Third", prompt_template: { system_instructions: "System C", instructions: "User C" } }],
      };
    },
    apollo_users_search: () => ({ pagination: { total_pages: 1 }, users: [{ id: "uJack", name: "Jack Tester" }, { id: "uCarly", name: "Carly Tester" }] }),
    apollo_emailer_campaigns_search: () => ({ pagination: { total_pages: 1 }, emailer_campaigns: [
      ...(window.__freshEmail ? [{ id: "eeeeeeeeeeeeeeeeeeeeeeee", name: "Fresh Email Seq", user_id: "uCarly", active: true, num_steps: 1, emailer_steps: [{ position: 1, type: "auto_email" }] }] : []),
      ...(window.__newYearSeq ? [{ id: "ffffffffffffffffffffffff", name: "New Year Seq", user_id: "uJack", active: false, num_steps: 1, emailer_steps: [{ position: 1, type: "auto_email" }] }] : []),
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
  // Fake Claude for mock drafts: follows the new-year flow only when the prompt asks for it.
  const sample = async (input) => {
    window.__mockAsks = (window.__mockAsks || 0) + 1;
    const first = (/=== USER PROMPT ===[\s\S]*?Hi (\w+)/.exec(input) || /Name: (\w+)/.exec(input) || [, "there"])[1];
    const ny = /year (?:is )?wrapping up|going into the new year/.test(input);
    return { text: ny
      ? `Hi ${first},\n\nIt's Jack from Wired CIO, getting back in touch after trying you by phone. The year is wrapping up and a new one is starting, so I wanted to get back in touch now.\n\nFor a team like yours, month end can drag on across separate tools. Business Central puts finance and inventory in one system, set up around how your team works.\n\nIs a new ERP like Business Central something you're looking at for the new year?`
      : `Hi ${first},\n\nJack from Wired CIO here. We help companies with Microsoft 365 licensing.\n\nWorth a call.\n\nBest,\nJack` };
  };
  window.claude = { use: async (n) => ({ mcp, db, user, downloads, sample }[n] || null) };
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
  ok(await pg.isVisible(".nav-group:has-text('Clean sequences')") && await pg.isVisible(".nav-group:has-text('Prompts')"), "sidebar groups the cleaner and the prompt tools");
  // Generator: refresh beside Start from, collapsed subject, custom length, section editing, A/B pair; and the collapsible menu.
  await pg.evaluate(() => { window.__newYearSeq = true; });
  await nav("Generator"); await pg.waitForSelector(".gen-shell");
  ok(await pg.isVisible(".gen-step button[data-act='prm-sync']:has-text('Refresh from Apollo')"), "Start from has a refresh button");
  await pg.waitForSelector(".gen-step button[data-act='prm-sync']:not([disabled])");
  await pg.click(".gen-step button[data-act='prm-sync']");
  await pg.waitForSelector(".toast:has-text('Read')", { timeout: 10000 });
  ok(await pg.isVisible(".gen-shell"), "refresh re-reads the sequences and stays on the Generator");
  // A new sequence that isn't live yet and isn't in the Prompt library shows in Start from and can be started from.
  const refOpt = await pg.$eval("select[data-act='gen-base']", (s) => { const o = [...s.options].find((x) => x.value === "ref:close-ms-support-dynamics"); return o ? `${o.parentElement.label}|${o.textContent}` : ""; });
  ok(/^Saved references\|Close out · Microsoft support \+ Dynamics/.test(refOpt), `Start from lists the saved reference (${refOpt})`);
  { const before = await pg.$eval("select[data-act='gen-base']", (s) => s.value);
    await pg.selectOption("select[data-act='gen-base']", "ref:close-ms-support-dynamics"); await pg.waitForTimeout(300);
    ok(/both sides of Microsoft/.test(await pg.textContent("body")), "starting from the reference builds from its user prompt");
    await pg.selectOption("select[data-act='gen-base']", before); await pg.waitForTimeout(300); }
  const nyOpt = await pg.$eval("select[data-act='gen-base']", (s) => { const o = [...s.options].find((x) => x.value === "addseq:New Year Seq"); return o ? o.textContent : ""; });
  ok(/not live yet/.test(nyOpt), "Start from lists a new, not yet live sequence that isn't in the library");
  await pg.selectOption("select[data-act='gen-base']", "addseq:New Year Seq");
  await pg.waitForSelector(".toast:has-text('Added New Year Seq')", { timeout: 10000 });
  const nyState = await pg.$eval("select[data-act='gen-base']", (s) => ({ label: s.selectedOptions[0] && s.selectedOptions[0].parentElement.label, text: s.selectedOptions[0] && s.selectedOptions[0].textContent }));
  ok(/New Year Seq · not live yet/.test(nyState.label || "") && /New year hello/.test(nyState.text || ""), "picking it reads it from Apollo, adds it to the library and starts from its email prompt");
  const baseVal = await pg.$eval("select[data-act='gen-base']", (s) => [...s.options].find((o) => o.textContent.includes("Hello A")).value);
  await pg.selectOption("select[data-act='gen-base']", baseVal);
  await pg.click("button.gen-angle:has-text('Business Central / ERP')");
  await pg.waitForSelector(".gen-out pre");
  // Focus: aimed at Business Central, the starting prompt's M365 pitch comes out and the Focus check says so.
  ok(await pg.isVisible(".gen-focus:has-text('Took out 1 sentence')") && !(await pg.isVisible(".gen-out pre:has-text('Microsoft 365 licensing')")), "aimed at Business Central, the starting prompt's M365 pitch is taken out and listed");
  ok(await pg.isVisible(".gen-out pre:has-text('### Topic for this version: Business Central / ERP')") && await pg.isVisible(".gen-out pre:has-text('Angle for this email: Business Central / ERP.')"), "the topic leads the system prompt and the user prompt says what the whole email is about");
  await pg.click(".gen-focus summary");
  ok(await pg.isVisible(".gen-focus-list li:has-text('Microsoft 365 licensing')"), "the Focus check lists what was taken out");
  await pg.check("input[data-act='gen-keep-base']");
  await pg.waitForSelector(".gen-focus:has-text('keeping every sentence')");
  ok(await pg.isVisible(".gen-out pre:has-text('Microsoft 365 licensing')"), "Keep every sentence puts it back");
  await pg.uncheck("input[data-act='gen-keep-base']");
  await pg.waitForSelector(".gen-focus:has-text('Took out 1 sentence')");
  // New year intro, one separate draft per angle.
  await pg.click("button[data-act='gen-opt'][data-k='timing'][data-v='newYear']");
  await pg.click("button[data-act='gen-opt'][data-k='touch'][data-v='first']");
  ok(await pg.isVisible(".gen-out pre:has-text('that is the reason for writing now')") && await pg.isVisible(".gen-out pre:has-text('Introduce yourself and Wired CIO plainly')") && !(await pg.isVisible(".gen-out pre:has-text('Write the email in this order')")) && await pg.isVisible(".gen-out pre:has-text('Angle for this email: Business Central / ERP.')"), "new year intro: timing and touch are set in the system prompt, and the user prompt keeps its own structure");
  ok(await pg.isVisible(".gen-bench summary:has-text('Benchmarks')"), "every build shows its benchmarks");
  // Make it a sequence: the follow ups and close out are built from this email, right here.
  await pg.click("button[data-act='gen-seq-start']");
  ok(await pg.locator(".gen-seq-tab").count() === 4 && await pg.isVisible(".gen-seq-tab.on:has-text('Follow up')") && await pg.isVisible("button[data-act='gen-save']:has-text('4 drafts')"), "Make it a sequence: four steps as tabs, step 2 open");
  ok(await pg.isVisible(".gen-seq-step pre:has-text('not sure if you saw my last email')") && await pg.isVisible(".gen-bench summary:has-text('Sequence benchmarks')"), "step 2 is built from the first email as a follow up, with sequence benchmarks");
  await pg.click(".gen-seq-tab:has-text('Close out')");
  ok(await pg.isVisible(".gen-seq-step pre:has-text('No questions.')") && await pg.isVisible(".gen-seq-step pre:has-text(\"I don't want to be a pest\")"), "the close out ends on a statement");
  await pg.click(".gen-seq-tab:nth-of-type(3)");
  await pg.selectOption(".gen-seq-step select[data-act='gen-seq-aim-add']", "lic");
  ok(await pg.isVisible(".gen-seq-step pre:has-text('a licensing review finds the right fit')") && await pg.isVisible(".gen-seq-step p:has-text('tie back')"), "a step can take its own angle and still tie back to the first email");
  // A step can be aimed at several areas, added and removed.
  await pg.selectOption(".gen-seq-step select[data-act='gen-seq-aim-add']", "csp");
  ok(await pg.locator(".gen-seq-chip").count() === 2 && await pg.isVisible(".gen-seq-step pre:has-text('whichever of these fits them best')"), "a step can be aimed at two areas at once");
  await pg.click(".gen-seq-chip:has-text('CSP') button[data-act='gen-seq-aim-del']");
  ok(await pg.locator(".gen-seq-chip").count() === 1, "an area can be taken off a step");
  // Each step can change its own settings.
  await pg.selectOption(".gen-seq-set select[data-k='sender']", "carly");
  await pg.selectOption(".gen-seq-set select[data-k='cta']", "statement");
  await pg.selectOption(".gen-seq-set select[data-k='length']", "custom:40-55");
  ok(await pg.isVisible(".gen-seq-step pre:has-text('as Carly from Wired CIO')") && await pg.isVisible(".gen-seq-step pre:has-text('Keep the email between 40 and 55 words')") && await pg.isVisible(".gen-seq-step pre:has-text('leaving the door open. No question.')"), "a step takes its own From, Length and Close");
  await pg.click("button[data-act='gen-seq-same']");
  ok(!(await pg.isVisible(".gen-seq-step pre:has-text('Keep the email between 40 and 55 words')")), "Use the first email's settings puts them back");
  await pg.click("button[data-act='gen-seq-add']");
  ok(await pg.locator(".gen-seq-tab").count() === 5 && await pg.isVisible(".gen-seq-tab:nth-of-type(5):has-text('Close out')"), "+ Add step adds a follow up before the close out");
  await pg.click("button[data-act='gen-seq-list']");
  ok(await pg.locator(".gen-seq-copy-list li").count() === 5 && await pg.isVisible(".gen-seq-copy:has-text('10 left to copy')"), "Copy for Apollo lists every step with its two prompts");
  await pg.click(".gen-seq-copy-list li:nth-child(5) button[data-k='userPrompt']");
  const clip = await pg.evaluate(() => navigator.clipboard.readText());
  ok(/No questions\./.test(clip) && !/System prompt:/.test(clip) && await pg.isVisible(".gen-seq-copy-list li:nth-child(5) button.ok:has-text('User prompt')") && await pg.isVisible(".gen-seq-copy:has-text('9 left to copy')"), "each prompt copies on its own, exactly as Apollo takes it, and is ticked");
  // A/B/C tests per step, and tone.
  await pg.click(".gen-seq-tab:nth-of-type(2)");
  await pg.click("button[data-act='gen-seq-var-add'][data-v='B']");
  ok(await pg.isVisible(".gen-seq-var .seg-btn.on:has-text('B · Observation first')") && await pg.isVisible(".gen-seq-step pre:has-text('Delivery: leads with one plain observation')") && await pg.isVisible(".gen-bench summary:has-text('Version B benchmarks')"), "+ B test makes a version with the same outline, delivered another way, and it meets its benchmarks");
  await pg.selectOption(".gen-seq-var select[data-act='gen-seq-delivery']", "personal");
  await pg.selectOption(".gen-seq-var select[data-act='gen-seq-tone']", "direct");
  ok(await pg.isVisible(".gen-seq-step pre:has-text('Delivery: reads as a personal note')") && await pg.isVisible(".gen-seq-step pre:has-text('Tone: direct and brief')"), "B's delivery and tone can be changed");
  await pg.click("button[data-act='gen-seq-var-add'][data-v='C']");
  ok(await pg.locator(".gen-seq-var .seg-btn[data-v='C']").count() === 1 && await pg.locator(".gen-seq-var .seg-btn[data-v='cmp']").count() === 1, "a C test can be added too, and the versions compared");
  await pg.click(".gen-seq-var .seg-btn:has-text('Compare')");
  ok(await pg.locator(".gen-cmp-col").count() === 3 && await pg.isVisible(".gen-cmp-col:has-text('Direct and brief')") && await pg.isVisible(".gen-cmp-col:has-text('Changed in the user prompt')") && await pg.isVisible(".gen-cmp-col .diff-add"), "Compare shows A, B and C side by side with tone, delivery and what changed");
  await pg.click(".gen-seq-var .seg-btn:has-text('A · as built')");
  ok(!(await pg.isVisible(".gen-seq-step pre:has-text('Delivery:')")), "A stays as built");
  if (!(await pg.isVisible(".gen-seq-copy-list"))) await pg.click("button[data-act='gen-seq-list']");
  ok(await pg.locator(".gen-seq-copy-list li").count() === 7 && await pg.isVisible(".gen-seq-copy-list li:has-text('Follow up · B')"), "Copy for Apollo lists B and C under their step");
  // Layout: fold a section, and drag the split.
  const aim = pg.locator(".gen-setup .gen-step").nth(1);
  await aim.locator(".ui-fold").first().click();
  ok(!(await aim.locator(".gen-angle").first().isVisible()), "a setup section folds away");
  await aim.locator(".ui-fold").first().click();
  ok(await aim.locator(".gen-angle").first().isVisible(), "and opens again");
  const w0 = await pg.$eval(".gen-setup", (e) => e.getBoundingClientRect().width);
  const sp = await pg.$eval(".gen-split", (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: Math.min(r.bottom - 20, Math.max(r.top + 20, innerHeight / 2)) }; });
  await pg.mouse.move(sp.x, sp.y); await pg.mouse.down(); await pg.mouse.move(sp.x - 120, sp.y, { steps: 5 }); await pg.mouse.up();
  const w1 = await pg.$eval(".gen-setup", (e) => e.getBoundingClientRect().width);
  ok(w1 < w0 - 60, `dragging the split resizes the columns (${Math.round(w0)} to ${Math.round(w1)})`);
  await pg.dblclick(".gen-split");
  // Saving keeps the sequence together in the Prompt library, and it opens back with every step.
  const setCount = () => pg.evaluate(async () => { const un = async (d) => { if (!d || typeof d.z !== "string") return d && Array.isArray(d.items) ? d.items : [d]; const bin = atob(d.z), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return JSON.parse(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text()); }; const all = (await Promise.all(Object.values(JSON.parse(sessionStorage.getItem("mockdb") || "{}")).map(un))).flat().filter((d) => d && d.seqSet && !d.archivedAt); return { n: all.length, sets: new Set(all.map((d) => d.seqSet)).size, steps: all.map((d) => d.seqStep).sort().join(",") }; });
  await pg.click("button[data-act='gen-save']:has-text('Save sequence · 7 drafts')");
  await pg.waitForSelector(".gen-saved");
  let c = await setCount();
  ok(c.n === 7 && c.sets === 1 && c.steps === "1,2,2,2,3,4,5" && await pg.isVisible(".gen-saved:has-text('as 7 drafts')"), "Save sequence files every step and its tests, in order, as one sequence, and stays in the Generator");
  await pg.click("button[data-act='gen-open-lib']");
  await pg.waitForSelector(".prm-seqset");
  ok(await pg.isVisible(".prm-seqset:has-text('Sequence · 5 emails · 2 A/B tests')") && await pg.locator(".prm-seqset .prm-dcard").count() === 7, "the Prompt library shows the sequence as one group, step by step");
  await pg.click(".prm-seqset-h button[data-act='gen-from']");
  await pg.waitForSelector(".gen-seq-tab");
  ok(await pg.locator(".gen-seq-tab").count() === 5 && await pg.isVisible("button[data-act='gen-save']:has-text('Save changes')"), "Open sequence in Generator brings back all five steps");
  await pg.click(".gen-seq-tab:nth-of-type(2)");
  ok(await pg.locator(".gen-seq-var .seg-btn[data-v='C']").count() === 1 && await pg.isVisible(".gen-seq-var .seg-btn:has-text('B · Personal note')"), "and each step's A/B tests");
  await pg.click(".gen-seq-tab:nth-of-type(2)");
  await pg.fill("#gen-seq-dir", "we also train their team"); await pg.press("#gen-seq-dir", "Tab");
  await pg.click("button[data-act='gen-save']");
  await pg.waitForSelector(".toast:has-text('Updated the sequence')");
  c = await setCount();
  ok(c.n === 7 && c.sets === 1, "Save changes updates the same drafts, with no copies");
  await pg.click("button[data-act='gen-new']");
  ok(!(await pg.isVisible(".gen-saved")) && await pg.locator(".gen-seq-tab").count() === 0, "Start a new one clears the link to the saved drafts");
  await pg.click("button[data-act='gen-seq-start']"); await pg.click("button[data-act='gen-seq-add']");
  await pg.click("button[data-act='gen-seq-stop']");
  ok(await pg.locator(".gen-seq-tab").count() === 0 && await pg.isVisible("button[data-act='gen-save']"), "One email goes back to a single email");
  await pg.click("button.gen-angle:has-text('Dynamics 365 Sales / CRM')");
  await pg.waitForSelector("button[data-act='gen-save-each']:has-text('One draft per angle (2)')");
  await pg.click("button[data-act='gen-save-each']");
  await pg.waitForSelector(".toast:has-text('Saved 2 drafts, one per angle')", { timeout: 5000 });
  const each = await pg.evaluate(async () => { const un = async (d) => { if (!d || typeof d.z !== "string") return d && Array.isArray(d.items) ? d.items : [d]; const bin = atob(d.z), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return JSON.parse(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text()); }; return (await Promise.all(Object.values(JSON.parse(sessionStorage.getItem("mockdb"))).map(un))).flat().filter((d) => d && d.status === "working" && !d.abVariant && /Business Central|Sales \/ CRM/.test(d.title || "")).map((p) => ({ t: p.title, u: p.userPrompt || "" })); });
  ok(each.length >= 2 && each.some((d) => /Angle for this email: Business Central/.test(d.u) && !/Angle for this email: Dynamics 365 Sales/.test(d.u)) && each.some((d) => /Angle for this email: Dynamics 365 Sales \/ CRM/.test(d.u) && !/Angle for this email: Business Central/.test(d.u.split("\n\n")[0])), "one draft per angle: each is aimed fully at its own area " + JSON.stringify(each.map((d) => d.t)));
  await nav("Generator"); await pg.waitForSelector(".gen-shell");
  await pg.click("button.gen-angle:has-text('Dynamics 365 Sales / CRM')");
  await pg.click("button[data-act='gen-opt'][data-k='touch'][data-v='']");
  await pg.click("button[data-act='gen-opt'][data-k='timing'][data-v='']");
  // Mock drafts: written from this version for three made-up contacts, scored, and compared with the starting prompt.
  await pg.click("button[data-act='gen-opt'][data-k='timing'][data-v='newYear']");
  await pg.click("button[data-act='gen-mock']");
  await pg.waitForSelector(".gen-mock-group:has-text('This version') .gen-mock-avg", { timeout: 10000 });
  ok(await pg.locator(".gen-mock-group:has-text('This version') .gen-mock-card").count() === 3 && /\d+(\.\d)?\/10 average/.test(await pg.locator(".gen-mock-group:has-text('This version') .gen-mock-avg").innerText()), "mock drafts: three made-up contacts, each written and rated");
  ok(await pg.locator(".gen-mock-card:has-text('Dana') li.ok:has-text('Brings in the new year')").count() === 1, "each draft is checked against how the prompt was built (the new year)");
  await pg.click("button[data-act='gen-mock-base']");
  await pg.waitForSelector(".gen-mock-group:has-text('Starting prompt as is') .gen-mock-avg", { timeout: 10000 });
  const avgs = await pg.$$eval(".gen-mock-avg", (els) => els.map((e) => parseFloat(e.textContent)));
  ok(avgs.length === 2 && avgs[0] > avgs[1] && await pg.locator(".gen-mock-group:has-text('Starting prompt as is') li.no:has-text('Brings in the new year')").count() > 0, "compare: the starting prompt as is scores lower and shows what it misses " + avgs.join(" vs "));
  await pg.click("button[data-act='gen-opt'][data-k='timing'][data-v='']");
  ok(await pg.isVisible(".gen-mock:has-text('The prompt changed since these were written')"), "changing a setting marks the mock drafts as out of date");
  await pg.click("button[data-act='gen-mock-clear']");
  ok(!(await pg.isVisible(".gen-rules-b")), "How it's built and the rules starts collapsed");
  ok(await pg.locator("#gen-extra").count() === 0 && !(await pg.isVisible("text=Anything else for the AI")), "Anything else for the AI is gone");
  ok(!(await pg.isVisible("#gen-subject")) && await pg.isVisible(".gen-subj-d summary:has-text('keeps \"Hello A\"')"), "subject is collapsed and says what it keeps");
  await pg.click(".gen-subj-d summary");
  ok(await pg.isVisible("#gen-subject"), "subject opens to edit");
  await pg.click("button[data-act='gen-opt'][data-k='length'][data-v='custom']");
  ok(await pg.isVisible(".gen-out pre:has-text('between 60 and 80 words')"), "custom length starts at 60 to 80 words");
  await pg.fill("#gen-len-min", "40"); await pg.press("#gen-len-min", "Tab");
  await pg.waitForSelector(".gen-out pre:has-text('between 40 and 80 words')");
  ok(await pg.isVisible(".gen-chip:has-text('40–80 words')"), "a custom word count lands in the prompt and the summary");
  // Timing.
  await pg.click("button[data-act='gen-opt'][data-k='timing'][data-v='newYear']");
  ok(await pg.isVisible(".gen-out pre:has-text('going into the new year')") && await pg.isVisible(".gen-out pre:has-text('Never as a deadline')") && await pg.isVisible(".gen-chip:has-text('New year')"), "Timing: New year frames it around going into the new year, never as pressure");
  await pg.click("button[data-act='gen-opt'][data-k='timing'][data-v='custom']");
  await pg.fill("#gen-timing-text", "as teams settle their 2027 plans");
  await pg.waitForSelector(".gen-out pre:has-text('Timing: as teams settle their 2027 plans.')", { timeout: 5000 });
  ok(true, "Timing: your own wording goes into the prompt");
  await pg.click("button[data-act='gen-opt'][data-k='timing'][data-v='']");
  ok(!(await pg.isVisible(".gen-out pre:has-text('Timing:')")), "Timing: None adds nothing");
  // Edit section by section.
  await pg.click(".gen-out button[data-act='gen-edit']");
  ok(await pg.isVisible("#gen-ov-system"), "Edit opens the whole system prompt");
  await pg.click("button[data-act='gen-sys-mode'][data-v='sec']");
  ok(await pg.locator(".gen-sec").count() > 5 && await pg.isVisible(".gen-sec.focus:has-text('Focus · Who this is for')"), "section by section lists each part and each focus line");
  const i = await pg.$$eval(".gen-sec textarea", (ts) => ts.findIndex((t) => t.value.startsWith("Who this is for:")));
  await pg.fill(`#gen-sec-${i}`, "Who this is for: CFOs, edited section."); await pg.waitForTimeout(800);
  await pg.click(".gen-out button[data-act='gen-edit-done']");
  ok(await pg.isVisible(".gen-out pre:has-text('Who this is for: CFOs, edited section.')") && await pg.isVisible(".gen-ov-note:has-text('Edited by hand')"), "a section edit lands in the prompt");
  ok(await pg.isVisible(".gen-out pre:has-text('System A line one')"), "the rest of the prompt is untouched");
  await pg.click("button[data-act='gen-rebuild']");
  // A/B pair: B changes one setting.
  await pg.click("button[data-act='gen-ab-on']");
  ok(await pg.isVisible(".gen-ab-test:has-text('How it closes: Question vs')"), "A/B pair defaults to testing the close");
  await pg.click("button[data-act='gen-ab-val'][data-k='cta'][data-v='soft']");
  const testing = await pg.textContent(".gen-ab-row");
  ok(/Testing/.test(testing) && await pg.isVisible("button[data-act='gen-ab-view'][data-v='B']"), "the output shows A, B and A vs B");
  await pg.click("button[data-act='gen-ab-view'][data-v='B']");
  ok(await pg.isVisible("h2:has-text('Generated version B')"), "Version B shows");
  const bSys = await pg.textContent(".gen-out .gen-read:has-text('System prompt') pre");
  await pg.click("button[data-act='gen-ab-view'][data-v='A']");
  const aSys = await pg.textContent(".gen-out .gen-read:has-text('System prompt') pre");
  ok(aSys !== bSys && aSys.split("\n").filter((l) => !bSys.includes(l)).length === 1, "A and B differ in exactly one line");
  await pg.click("button[data-act='gen-ab-view'][data-v='diff']");
  ok(await pg.locator(".gen-out .diff-add").count() >= 1 && await pg.isVisible(".prm-check:has-text('Copy check, B')"), "A vs B shows the difference and checks both");
  await pg.click("button[data-act='gen-ab-key'][data-v='length']");
  ok(await pg.isVisible(".gen-ab-test:has-text('Length:')"), "B can test length instead");
  await pg.click("button[data-act='gen-ab-key'][data-v='cta']");
  await pg.click(".gen-out button[data-act='gen-save']");
  await pg.waitForSelector(".toast:has-text('Saved A and B as two drafts')");
  await pg.click("button[data-act='prm-tab'][data-v='drafts']").catch(() => {});
  await nav("Generator"); await pg.waitForSelector(".gaud-row");
  ok(await pg.locator(".gaud-row .status-pill:has-text('A/B · A')").count() === 1 && await pg.locator(".gaud-row .status-pill:has-text('A/B · B')").count() === 1, "the audit keeps both versions of the pair");
  const drafts = await pg.evaluate(async () => { const un = async (d) => { if (!d || typeof d.z !== "string") return d && Array.isArray(d.items) ? d.items : [d]; const bin = atob(d.z), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return JSON.parse(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text()); }; return (await Promise.all(Object.values(JSON.parse(sessionStorage.getItem("mockdb"))).map(un))).flat().filter((d) => d && d.abVariant); });
  ok(drafts.length === 2 && drafts[0].abPair === drafts[1].abPair && drafts.some((d) => d.abVariant === "A") && drafts.some((d) => d.abVariant === "B"), "saving makes two linked drafts, A and B");
  // Collapsible menu.
  await pg.click("button[data-act='side-mini']");
  ok(await pg.isVisible(".shell.mini") && !(await pg.isVisible(".nav-item span:has-text('Generator')")), "the menu collapses to icons");
  const w = await pg.$eval(".main", (e) => e.getBoundingClientRect().width);
  ok(w > 1300, "the page gets the width");
  await pg.reload(); await pg.waitForSelector(".nav-item");
  ok(await pg.isVisible(".shell.mini"), "collapsed menu is remembered");
  await pg.click("button[data-act='side-mini']");
  ok(!(await pg.isVisible(".shell.mini")) && await pg.isVisible(".nav-item span:has-text('Generator')"), "and expands again");
  const called = await pg.evaluate(() => JSON.parse(sessionStorage.getItem("called") || "[]"));
  ok(!called.some((t) => /remove|add_contact|skip|complete|update|create|approve|enrich|match/.test(t)), "only read tools were called");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await b.close(); server.close();
})();
