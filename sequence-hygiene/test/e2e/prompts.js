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
  ok(await pg.isVisible(".nav-group:has-text('Clean sequences')") && await pg.isVisible(".nav-group:has-text('Prompts')"), "sidebar groups the cleaner and the prompt tools");
  await nav("Prompt library");
  await pg.waitForSelector(".prm-folders");
  ok(await file("Jacks Dynamics Sequence").count() === 1, "saved Apollo copies show up before any sync");
  ok(await pg.isVisible(".credit-pill:has-text('0 Apollo credits used')"), "states that no Apollo credits are used");
  await pg.waitForSelector("button[data-act='prm-sync']:not([disabled])");
  await pg.click("button[data-act='prm-sync']");
  await pg.waitForSelector(".toast:has-text('Read 1 sequence from Apollo')", { timeout: 10000 });
  ok(await pg.isVisible(".prm-new li:has-text('Other Seq')"), "Apollo sequence with email steps, not in the library, is offered");
  await pg.click(".prm-new li:has-text('Other Seq') button[data-act='prm-hideseq']");
  ok(!(await pg.isVisible(".prm-new")), "Not this one hides it");
  // A sequence made in Apollo after the page loaded: Refresh all picks it up, Add to library reads its prompts.
  await pg.evaluate(() => { window.__freshEmail = true; });
  await pg.click("button[data-act='prm-sync']");
  await pg.waitForSelector(".prm-new li:has-text('Fresh Email Seq')", { timeout: 10000 });
  ok(true, "Refresh all re-reads the sequence list and finds the new Apollo sequence");
  await pg.click(".prm-new li:has-text('Fresh Email Seq') button[data-act='prm-addseq']");
  await pg.waitForSelector(".toast:has-text('Refreshed Fresh Email Seq from Apollo')", { timeout: 10000 });
  ok(await pg.isVisible("button[data-act='prm-sync-one'][data-v='Fresh Email Seq']"), "added sequence opens with Refresh this sequence");
  await pg.click("button[data-act='prm-sync-one']");
  await pg.waitForSelector(".toast:has-text('Refreshed Fresh Email Seq from Apollo · no changes')", { timeout: 10000 });
  ok(true, "Refresh this sequence re-reads just that sequence");
  await pg.evaluate(() => { window.__freshEmail = false; });
  await pg.click("button[data-act='prm-home']");
  await file(T).click();
  ok(await pg.isVisible(".prm-row.thin:has-text('Call')"), "non-email steps show as thin rows");
  ok(await pg.isVisible(".prm-row:has-text('Step 2') >> text=2 variants (A/B)"), "a step row shows how many variants are live");
  await pg.click(".prm-row:has-text('Step 2')");
  ok(await pg.isVisible(".prm-subject:has-text('Hello A')") && await pg.isVisible(".prm-statline >> text=25%"), "opening a step shows variant A with step totals");
  await pg.click("button[data-act='prm-open'][data-k$='systemPrompt']");
  await shot("1-library");
  await pg.click("button[data-act='prm-var']:has-text('Variant B')");
  ok(await pg.isVisible(".prm-subject:has-text('Hello B')"), "variant tabs switch to B");
  ok(await pg.isVisible(".prm-step.open >> text=No numbers from Apollo yet"), "'loading' numbers read as unknown, not 0");
  await pg.click("button[data-act='prm-var']:has-text('Variant A')");
  await pg.click(".prm-step.open button[data-act='prm-copy'][data-f='systemPrompt']");
  await pg.waitForSelector(".toast:has-text('Copied.')");
  ok(await pg.evaluate(() => navigator.clipboard.readText()) === "System A line one\nSystem A line two", "Copy puts the exact prompt on the clipboard");
  // Edit a copy: side by side, autosaves.
  await pg.click(".prm-step.open button[data-act='prm-from']");
  await pg.waitForSelector(".prm-editor");
  ok(await pg.isVisible(".ed-cols-h:has-text('Live in Apollo')"), "editor shows live and draft side by side");
  await pg.fill(".prm-editor input[data-k='title']", "Shorter opener");
  await pg.fill(".prm-editor textarea[data-k='userPrompt']", "User A, shorter. Let's leverage this.");
  await pg.waitForSelector("#prm-saved:has-text('Saved')"); await pg.waitForTimeout(700);
  await pg.evaluate(() => window.scrollTo(0, 0)); await shot("2-editor");
  await pg.click(".prm-editor button[data-act='prm-status'][data-v='ready']");
  ok(await pg.isVisible(".prm-check.warn >> text=leverage"), "copy check flags a banned word");
  ok(await pg.isVisible(".ed-label:has-text('User prompt') .tag:has-text('Changed')"), "changed field is marked");
  await pg.click(".prm-editor .card-foot button[data-act='prm-close']");
  ok(await pg.isVisible(".prm-dcard:has-text('Shorter opener') >> text=Ready"), "Drafts tab lists the draft with its status");
  ok(await pg.isVisible(".prm-dcard:has-text('Shorter opener') >> text=changed: User prompt"), "draft card says which field changed");
  await pg.evaluate(() => window.scrollTo(0, 0)); await shot("3-drafts");
  // Apollo's wording changes: old kept, draft's comparison stays frozen.
  await pg.evaluate(() => { window.__v2 = true; });
  await pg.click("button[data-act='prm-sync']");
  await pg.waitForSelector(".toast:has-text('1 changed (old wording kept)')", { timeout: 10000 });
  await pg.click("button[data-act='prm-tab'][data-v='steps']");
  if (!(await pg.isVisible(".prm-step.open"))) await pg.click(".prm-row:has-text('Step 2')");
  await pg.click(".prm-step.open button:has-text('1 older wording')");
  ok(await pg.isVisible("button[data-act='prm-tab'][data-v='archived'][aria-selected='true']"), "older wording link opens the Archived tab");
  await pg.click(".prm-past button:has-text('Compare with')");
  ok(await pg.isVisible(".diff-add:has-text('System A NEW line')") && await pg.isVisible(".diff-del:has-text('System A line two')"), "compare shows exactly which lines changed");
  await pg.click("button[data-act='prm-tab'][data-v='steps']");
  if (!(await pg.isVisible(".prm-step.open"))) await pg.click(".prm-row:has-text('Step 2')");
  // Generator.
  await pg.click(".prm-step.open .prm-live button[data-act='gen-from']");
  await pg.waitForSelector(".gen-shell", { timeout: 8000 }).catch((e) => { console.log("PAGEERRORS", errors.join(" | ")); throw e; });
  await pg.click("button.gen-angle:has-text('Business Central / ERP')");
  ok(await pg.isVisible(".gen-out pre:has-text('Focus for this version (Wired CIO: Business Central / ERP)')"), "generator adds the service focus to the system prompt");
  ok(await pg.isVisible(".gen-out pre:has-text('System A NEW line')"), "generator keeps the starting prompt's own rules");
  await pg.click("button[data-act='gen-opt'][data-k='length'][data-v='short']");
  await pg.hover(".gen-opts .info[aria-label='What Length means']");
  ok(await pg.isVisible(".info-tip:has-text('50 to 70 words, in two short paragraphs.')") && await pg.isVisible(".info-tip:has-text('70 to 90 words')") && await pg.isVisible(".info-tip:has-text(\"The starting prompt's own limit\")"), "the i next to Length explains Short, Standard and As is in words");
  ok(await pg.isVisible(".gen-out pre:has-text('between 50 and 70 words')"), "length option lands in the prompt");
  ok(await pg.isVisible(".gen-line:has-text('Broad (generic)') button.gen-angle:has-text('Microsoft partner (all of Microsoft)')"), "broad angles are offered");
  ok(!(await pg.isVisible(".gen-rules-b")), "rules panel starts collapsed");
  await pg.click("button[data-act='gen-rules']");
  ok(await pg.isVisible(".gen-rules-sec:has-text('Business Central / ERP') li:has-text(\"Who it's for: Owners, CFOs\")"), "rules panel lists the picked angle's audience");
  ok(await pg.locator(".gen-build").first().locator("li").count() === 12 && await pg.isVisible(".gen-build li:has-text('3. ### Focus for this version')") && await pg.isVisible(".gen-build li:has-text('1. Area wording, in place')"), "rules panel shows the prompt structure block by block");
  ok(await pg.locator(".gen-build li.off:has-text('5. Touchpoint')").count() === 1, "a skipped block is greyed with its reason");
  ok(await pg.isVisible(".gen-rules-sec:has-text('Focus') li:has-text('Tie the email to this area only')"), "rules panel shows the single-area focus rule");
  ok(await pg.isVisible(".gen-rules-sec:has-text('Writing rules') li:has-text('No dashes of any kind')"), "rules panel shows the always-on writing rules");
  await pg.click("button.gen-angle:has-text('M365 ongoing support')");
  ok(await pg.locator("button.gen-angle.on").count() === 2 && await pg.isVisible("text=2 picked"), "several angles can be picked at once");
  ok(await pg.isVisible(".gen-rules-sec:has-text('Focus') li:has-text('Lead with the one area that best fits')") && await pg.locator(".gen-rules-t:has-text('M365 ongoing support')").count() === 1, "rules panel switches to the several-area rule and lists each angle");
  await pg.click("button[data-act='gen-rules']");
  ok(!(await pg.isVisible(".gen-rules-b")), "rules panel collapses");
  await pg.click("button[data-act='gen-rules']");
  ok(await pg.isVisible(".gen-out pre:has-text('Wired CIO: Business Central / ERP + M365 ongoing support')") && await pg.isVisible(".gen-out pre:has-text('Lead with the one area that best fits')"), "picking several builds one combined focus");
  await pg.click("button.gen-angle:has-text('M365 ongoing support')");
  ok(await pg.locator("button.gen-angle.on").count() === 1 && await pg.isVisible(".gen-out pre:has-text('Focus for this version (Wired CIO: Business Central / ERP)')"), "unpicking one goes back to a single focus");
  // Build the user prompt from parts of other prompts.
  await pg.click("button[data-act='gen-build-on']");
  ok(await pg.inputValue("#gen-part-0") === "User A", "building starts from the starting prompt's user prompt");
  const src = await pg.$$eval("select[data-act='gen-part-src'] optgroup[label^='Target Emails'] option", (os) => (os.find((o) => /variant B/.test(o.textContent)) || {}).value);
  await pg.selectOption("select[data-act='gen-part-src']", src);
  await pg.click(".gen-src-part:has-text('User B') button[data-act='gen-part-add']");
  ok(await pg.inputValue("#gen-part-1") === "User B", "a paragraph from another variant goes in word for word");
  await pg.fill("#gen-part-0", "User A, aimed at Business Central"); await pg.waitForTimeout(600);
  ok(await pg.isVisible(".gen-out pre:has-text('User A, aimed at Business Central')") && await pg.isVisible("text=· edited"), "an added part can be edited and the output follows");
  await pg.click("button[data-act='gen-part-move'][data-i='1'][data-v='-1']");
  const up = await pg.$$eval(".gen-out .gen-field:has-text('User prompt') pre", (es) => es.map((e) => e.textContent).join("\n\n"));
  ok(up.indexOf("User B") > 0 && up.indexOf("User B") < up.indexOf("User A, aimed") && up.startsWith("Angle for this email: Business Central / ERP."), "parts reorder, angle line stays on top");
  // The generated version shows read only until Edit is clicked.
  ok(await pg.locator(".gen-out .gen-opart").count() === 0 && await pg.isVisible(".gen-out button[data-act='gen-copy-part'][data-k='userPrompt']:has-text('Copy full user prompt')") && await pg.isVisible(".gen-out button[data-act='gen-copy-part'][data-k='systemPrompt']"), "generated version is read only with copy buttons for each prompt");
  await pg.click(".gen-out button[data-act='gen-edit']");
  ok(await pg.isVisible("#gen-ov-system") && await pg.isVisible(".gen-out button[data-act='gen-edit-done']"), "Edit opens edit mode");
  // Edit or swap a paragraph right in the generated version.
  ok(await pg.locator(".gen-out .gen-opart").count() === 2 && await pg.isVisible(".gen-out .gen-angle-line"), "generated version lists each paragraph under the angle line");
  await pg.click(".gen-out .gen-opart >> nth=0 >> button[data-act='gen-opart-edit']");
  await pg.fill("#gen-out-part-0", "User B, tweaked in place"); await pg.waitForTimeout(600);
  await pg.click(".gen-out .gen-opart >> nth=0 >> button[data-act='gen-opart-edit']");
  ok(await pg.isVisible(".gen-out .gen-opart pre:has-text('User B, tweaked in place')") && await pg.inputValue("#gen-part-0") === "User B, tweaked in place", "a paragraph edits in the generated version and the builder follows");
  await pg.click(".gen-out .gen-opart >> nth=1 >> button[data-act='gen-opart-swap']");
  await pg.selectOption(".gen-out .gen-opart select[data-act='gen-part-src']", src);
  await pg.click(".gen-out .gen-src-part:has-text('User B') button[data-act='gen-part-swapin']");
  const sw = await pg.$$eval(".gen-out .gen-opart pre", (es) => es.map((e) => e.textContent));
  ok(sw[1] === "User B" && !sw.some((t) => /aimed at Business Central/.test(t)) && await pg.isVisible("text=Paragraph 2 swapped"), "swap replaces that paragraph word for word from another prompt");
  await pg.click(".gen-out button[data-act='gen-opart-add']");
  ok(await pg.isVisible("#gen-out-part-2"), "+ Paragraph opens a blank one for writing");
  await pg.click(".gen-out .gen-opart >> nth=2 >> button[data-act='gen-part-del']");
  ok(await pg.locator(".gen-out .gen-opart").count() === 2, "a paragraph can be removed");
  // Who it is from.
  await pg.click(".gen-out button[data-act='gen-edit-done']");
  ok(!(await pg.isVisible("#gen-ov-system")) && await pg.locator(".gen-out .gen-opart").count() === 0, "Done editing goes back to the read only view");
  await pg.click("button[data-act='gen-opt'][data-k='sender'][data-v='carly']");
  ok(await pg.isVisible(".gen-out pre:has-text('Introduce the sender as Carly from Wired CIO')"), "picking Carly states her as the sender");
  await pg.click("button[data-act='gen-opt'][data-k='sender'][data-v='both']");
  ok(await pg.isVisible(".gen-out pre:has-text('both Jack')") && await pg.isVisible(".gen-out pre:has-text('{{sender_first_name}} from Wired CIO')"), "Both uses the sending mailbox's name");
  await pg.click("button[data-act='gen-opt'][data-k='sender'][data-v='jack']");
  ok(await pg.isVisible(".gen-out pre:has-text('Introduce the sender as Jack from Wired CIO')"), "picking Jack states him as the sender");
  await pg.click("button[data-act='gen-build-off']");
  ok(await pg.isVisible(".gen-out pre:has-text('User A')") && !(await pg.isVisible(".gen-out pre:has-text('User B')")), "switching back uses the starting prompt's user prompt");
  await pg.evaluate(() => window.scrollTo(0, 0)); await shot("4-generator");
  await pg.click("button[data-act='gen-save']");
  await pg.waitForSelector(".gen-saved");
  ok(await pg.isVisible("button[data-act='gen-save']:has-text('Save changes')") && await pg.isVisible("button[data-act='gen-save-new']"), "saving keeps you in the Generator, and the next save updates the same draft");
  await pg.click("button[data-act='gen-open-lib']");
  await pg.waitForSelector(".prm-dcard");
  ok(await pg.isVisible(".prm-dcard strong:has-text('Business Central / ERP · Step 2 · Automatic email')"), "saving files it in the Prompt library as a named draft");
  await pg.click(".prm-dcard:has-text('Business Central / ERP · Step 2') button[data-act='gen-from']");
  await pg.waitForSelector(".gen-saved");
  ok(await pg.isVisible(".toast:has-text('Opened the draft')") && await pg.isVisible(".gen-chips:has-text('Business Central / ERP')"), "a draft opens back in the Sequence Generator with its angle");
  // Generation audit: saving keeps an entry with what it was aimed at and who made it.
  await nav("Generator"); await pg.waitForSelector(".gaud");
  ok(await pg.locator(".gaud-row").count() === 1 && await pg.isVisible(".gaud-row .status-pill:has-text('Business Central / ERP')") && await pg.isVisible(".gaud-row .gaud-by:has-text('Saved as draft')"), "saving adds an audit entry tagged with its angle");
  // Push to Apollo: planned and logged, never sent.
  await pg.click(".gen-out button[data-act='push-open']");
  ok(await pg.isVisible(".push-dlg .status-pill:has-text('Pushing is off')") && await pg.isVisible(".push-dlg select[data-act='push-step']"), "push opens with pushing switched off");
  ok(await pg.isVisible(".push-dlg .push-diff .diff-add") && await pg.isDisabled(".push-dlg button[data-act='push-go']"), "replace shows what's in Apollo against this version, and needs the confirm tick");
  await pg.click(".push-dlg button[data-act='push-mode'][data-v='add']");
  ok(await pg.isVisible(".push-var.new:has-text('Variant C · new')") && await pg.isVisible(".push-dlg input[data-act='push-hold']"), "add as new variant offers the next letter and the hold option");
  await pg.click(".push-dlg button[data-act='push-mode'][data-v='replace']");
  await pg.check(".push-dlg input[data-act='push-confirm']");
  ok(await pg.isVisible(".push-confirm:has-text('replace variant A')") && await pg.isEnabled(".push-dlg button[data-act='push-go']:has-text('Push and replace')"), "the confirm names the exact target and unlocks the button");
  await pg.click(".push-dlg button[data-act='push-go']");
  ok(!(await pg.isVisible(".push-dlg")) && await pg.locator(".gaud-row").count() === 2 && await pg.isVisible(".gaud-row .gaud-by:has-text('Push prepared, not sent')"), "push is saved to the audit and nothing is sent");
  await pg.click(".gaud-row:has-text('Push prepared') button[data-act='gaud-open']");
  ok(await pg.isVisible(".gaud-push:has-text('replace variant A')") && await pg.isVisible(".gaud-push:has-text('Not sent')"), "the audit entry records the push target");
  await pg.click(".gaud-row:has-text('Push prepared') button[data-act='gaud-open']");
  await pg.click(".gaud-row:has-text('Saved as draft') button[data-act='gaud-open']");
  ok(await pg.isVisible(".gaud-b pre:has-text('Focus for this version (Wired CIO: Business Central / ERP)')") && await pg.isVisible(".gaud-b pre:has-text('Angle for this email: Business Central / ERP')"), "the audit entry keeps the exact system and user prompts");
  // Persistence.
  await pg.reload(); await pg.waitForSelector(".nav-item"); await pg.evaluate(() => { window.__v2 = true; }); await nav("Prompt library"); await pg.waitForSelector(".prm-folders");
  await file(T).click();
  await pg.waitForSelector("text=Live from Apollo just now", { timeout: 10000 });
  ok(true, "opening a sequence after a reload re-reads it from Apollo (real time)");
  await pg.click("button[data-act='prm-tab'][data-v='drafts']");
  ok(await pg.locator(".prm-dcard").count() === 2, "both drafts survive a reload");
  ok(await pg.isVisible(".prm-dcard:has-text('Business Central') .tag:has-text('Business Central / ERP')"), "generated draft remembers its angle");
  await nav("Generator"); await pg.waitForSelector(".gaud-row");
  ok(await pg.locator(".gaud-row").count() === 2 && await pg.isVisible(".gaud-row .gaud-by:has-text('Saved as draft')"), "the audit survives a reload");
  await nav("Prompt library"); await pg.click("button[data-act='prm-tab'][data-v='drafts']");
  // Archive a draft, then restore it.
  await pg.click(".prm-dcard:has-text('Business Central') button[data-act='prm-darch']");
  ok(await pg.locator(".prm-dcard").count() === 1 && await pg.isVisible("button[data-act='prm-tab'][data-v='archived']:has-text('Archived (2)')"), "archiving a draft moves it to Archived");
  await pg.click("button[data-act='prm-tab'][data-v='archived']");
  ok(await pg.isVisible(".prm-sec:has-text('Used before in Apollo (1)')") && await pg.isVisible(".prm-dcard:has-text('Business Central') >> text=Restore"), "Archived holds the older Apollo wording and the archived draft");
  await pg.click(".prm-dcard:has-text('Business Central') button[data-act='prm-darch']");
  await pg.click("button[data-act='prm-tab'][data-v='drafts']");
  ok(await pg.locator(".prm-dcard").count() === 2, "restore puts the draft back in Drafts");
  // Folders: cards per folder, a new folder, moving a sequence into it.
  await pg.click("button[data-act='prm-home']");
  ok(await pg.isVisible(".prm-folder:has-text('Dynamics 365') button.prm-seqcard:has-text('Jacks Dynamics Sequence')") && await pg.isVisible(".prm-folder:has-text('M365 / Azure') button.prm-seqcard:has-text('Jack M365 Sequence')"), "Dynamics and M365 sequences sit in their own folder cards");
  ok(await pg.isVisible(`button.prm-seqcard:has-text("${T}") >> text=2 drafts`), "a sequence card counts in use, drafts and archived");
  await pg.fill("#prm-folder-name", "Testing"); await pg.click("button[data-act='prm-newfolder']");
  ok(await pg.isVisible(".prm-folder:has-text('Testing') >> text=Empty"), "a new folder can be added");
  await file(T).click();
  await pg.selectOption("select[data-act='prm-folder']", "Testing");
  await pg.click("button[data-act='prm-home']");
  ok(await pg.isVisible(`.prm-folder:has-text('Testing') button.prm-seqcard:has-text("${T}")`), "a sequence moves to another folder");
  await pg.reload(); await pg.waitForSelector(".nav-item"); await nav("Prompt library"); await pg.waitForSelector(".prm-folders");
  ok(await pg.isVisible(`.prm-folder:has-text('Testing') button.prm-seqcard:has-text("${T}")`), "folder choice survives a reload");
  await file(T).click(); await pg.click("button[data-act='prm-tab'][data-v='drafts']");
  // Delete is two clicks.
  await pg.click(".prm-dcard:has-text('Shorter opener') button[data-act='prm-del']");
  ok(await pg.locator(".prm-dcard").count() === 2, "first click only asks to confirm");
  await pg.click(".prm-dcard:has-text('Shorter opener') button[data-act='prm-del']");
  ok(await pg.locator(".prm-dcard").count() === 1, "second click deletes");
  // Custom angle.
  await nav("Generator"); await pg.waitForSelector(".gen-shell");
  await pg.click("button[data-act='gen-angles-edit']"); await pg.click("button[data-act='angle-new']");
  await pg.fill(".angle-form input[data-k='name']", "Test angle"); await pg.click("button[data-act='angle-save']");
  await pg.click("button[data-act='gen-angles-edit']");
  ok(await pg.isVisible("button.gen-angle:has-text('Test angle')"), "a new angle can be added");
  // One way only.
  const called = await pg.evaluate(() => JSON.parse(sessionStorage.getItem("called") || "[]"));
  ok(called.includes("apollo_emailer_campaigns_show") && !called.some((t) => /remove|add_contact|skip|complete|update|create|approve|enrich|match/.test(t)), "only read tools were called " + JSON.stringify([...new Set(called)]));
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await b.close(); server.close();
})();
