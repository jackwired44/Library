// Skip steps writes stay safe (v79): Remove needs the delete tick, a task with no Apollo contact is reported, History is
// saved as each write lands (a reload mid-run keeps it), and two runs saving History together keep both. Fake window.claude, made-up data only.
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs");
const server = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(fs.readFileSync(require("path").join(__dirname, "../../dist/sequence-hygiene.html"))); }).listen(0);
const path = () => `http://127.0.0.1:${server.address().port}/`;
const mock = () => {
  const writes = []; window.__writes = writes; window.__downloads = [];
  window.__held = new Promise((r) => { window.__release = r; });
  const T = "aaaaaaaaaaaaaaaaaaaaaaaa", OTHER = "bbbbbbbbbbbbbbbbbbbbbbbb", CALLSEQ = "cccccccccccccccccccccccc";
  const contact = (id, first, company, domain, extra = {}) => ({ id, name: `${first} Test`, first_name: first, last_name: "Test", email: `${first.toLowerCase()}@${domain}`, email_status: "verified", title: "Controller", last_activity_date: "2026-11-25T00:00:00Z", organization_name: company, account: { id: `acc${id}`, domain }, typed_custom_fields: { f: "Wants Dynamics 365 Business Central" }, contact_campaign_statuses: [{ emailer_campaign_id: T, emailer_campaign_name: "Target Emails", status: "paused", added_at: "2026-11-20T00:00:00Z", send_email_from_email_account_id: "mbox1" }, ...(extra.statuses || [])], deals: [], ...extra.over });
  const people = [
    contact("c1", "Alpha", "Alpha Works", "alpha.example"),
    contact("c2", "Beta", "Beta Foods", "beta.example"),
    contact("c3", "Gamma", "Gamma Co", "gamma.example"),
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
    // window.__hold() makes the next writes wait until window.__release() (a write still in flight).
    apollo_emailer_campaigns_remove_or_stop_contact_ids: async (i) => { writes.push(["remove", i]); if (window.__holdRemove) await window.__held; return { ok: true }; },
    apollo_emailer_campaigns_add_contact_ids: (i) => { writes.push(["add", i]); return { contacts: [] }; },
    apollo_tasks_search: (i) => {
      const all = [];
      if (i.emailer_campaign_id === T) { for (const c of ["c1", "c2", "c3", "c4"]) all.push({ id: `t-${c}`, type: "phone_call", status: "scheduled", due_date: "2026-11-20", adherence_status: "open", contact: { id: c, name: `${c} Test` }, sequence: { id: T, name: "Target", step_position: 1 } }); }
      else {
        for (let n = 0; n < 6; n++) all.push({ id: `task${n}`, type: "phone_call", status: "scheduled", due_date: "2026-11-12", adherence_status: "open", contact: { id: `p${n}`, name: `Person ${n}` }, sequence: { id: i.emailer_campaign_id, name: "Other Seq", step_position: 1 } });
        all.push({ id: "nocontact", type: "phone_call", status: "scheduled", due_date: "2026-11-12", adherence_status: "open", contact: null, sequence: { id: i.emailer_campaign_id, name: "Other Seq", step_position: 1 } });
      }
      return { tasks: all, pagination: { page: 1, per_page: 100, total_entries: all.length, total_pages: 1 } };
    },
    apollo_tasks_complete: (i) => { writes.push(["complete", i]); return { task: { id: i.id, status: "completed" } }; },
    apollo_tasks_skip: async (i) => { writes.push(["skip", i]); if ((window.__holdSkip || []).includes(i.id)) await window.__held; if (i.id === window.__hang) await new Promise(() => {}); return { task: { id: i.id, status: "skipped" } }; },
  };
  const mcp = {
    async listTools() { return { servers: ["Apollo.io", "HubSpot", "Echo MCP", "WiredCIO Switchboard", "Microsoft 365"].map((s) => ({ server: s, authStatus: "connected", tools: [{ name: "x" }] })) }; },
    async callTool(server, tool, input) {
      const out = await tools[tool](input);
      if (out === null) return { content: [{ type: "text", text: JSON.stringify({ moreResults: false }) }], payload: null };
      return { content: [{ type: "text", text: JSON.stringify(out) }], payload: out };
    },
  };
  const deepFreeze = (o) => { if (o && typeof o === "object") { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
  const docs = { _m: JSON.parse(sessionStorage.getItem("mockdb") || "{}"), has(k) { return k in this._m; }, get(k) { return this._m[k]; }, set(k, v) { this._m[k] = v; sessionStorage.setItem("mockdb", JSON.stringify(this._m)); }, delete(k) { delete this._m[k]; sessionStorage.setItem("mockdb", JSON.stringify(this._m)); }, entries() { return Object.entries(this._m); } };
  if (!sessionStorage.getItem("noActor") && !docs.has("data/users/u1/actor")) docs.set("data/users/u1/actor", { kind: "actor", id: "uJack", name: "Test Person" });
  const db = { collection: (p) => ({
    doc: (id) => ({ get: async () => (id === "histmeta" && window.__slowHist ? await new Promise((r) => setTimeout(r, 400)) : null, { exists: docs.has(`${p}/${id}`), data: () => deepFreeze(JSON.parse(JSON.stringify(docs.get(`${p}/${id}`)))) }), set: async (v) => { docs.set(`${p}/${id}`, JSON.parse(JSON.stringify(v))); }, delete: async () => { docs.delete(`${p}/${id}`); } }),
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
  pg.on("dialog", (d) => d.accept());
  await pg.addInitScript(mock);
  await pg.goto(path());
  const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) process.exitCode = 1; };
  const nav = (t) => pg.click(`button.nav-item:has-text("${t}")`);
  const T = "aaaaaaaaaaaaaaaaaaaaaaaa", OTHER = "bbbbbbbbbbbbbbbbbbbbbbbb";
  const writes = (kind) => pg.evaluate((k) => window.__writes.filter((x) => x[0] === k).map((x) => x[1]), kind);
  const histRows = async () => { await nav("History"); await pg.waitForFunction(() => !/Loading history/.test(document.body.innerText) && (document.querySelector(".hist-table") || /Nothing has been written/.test(document.body.innerText)), null, { timeout: 10000 }); return pg.$$eval(".hist-table tbody tr", (r) => r.map((x) => x.textContent.replace(/\s+/g, " "))); };
  const openSkip = async () => {
    await nav("Skip steps");
    await pg.waitForSelector(`select[data-act='skip-seq'] option[value='${OTHER}']`, { state: "attached" });
    await pg.selectOption("select[data-act='skip-seq']", OTHER);
    await pg.waitForSelector(".skip-table");
    if (!(await pg.$("input[data-act='skip-one'][data-id='task0']"))) await pg.click("button[data-act='skip-expand'] >> nth=0");
  };
  const pick = async (...ids) => { for (const id of ids) await pg.click(`input[data-act='skip-one'][data-id='${id}']`); };

  // Remove (delete the enrollment) needs the tick. A task with no Apollo contact isn't counted and is reported.
  await openSkip();
  await pick("task0", "nocontact");
  await pg.selectOption("select[data-act='skip-mode']", "remove");
  await pg.click("button[data-kind='skipRemove']");
  await pg.waitForSelector(".confirm");
  ok(await pg.isVisible(".confirm >> text=Take 1 person out"), `the count leaves out the task with no contact (${(await pg.textContent(".confirm h2")).trim()})`);
  ok(await pg.isVisible(".confirm >> text=with no Apollo contact is left as is"), "and the confirm says so");
  ok(await pg.isVisible(".confirm input[data-act='confirm-ack']"), "Remove shows the delete tick");
  ok(await pg.$eval(".confirm button[data-act='do-confirm']", (e) => e.disabled), "Remove them is off until ticked");
  await pg.$eval(".confirm button[data-act='do-confirm']", (e) => { e.disabled = false; e.click(); });
  await pg.waitForTimeout(300);
  ok((await writes("remove")).length === 0, "nothing is deleted without the tick, even if the button is forced");
  if (!(await pg.isVisible(".confirm"))) await pg.click("button[data-kind='skipRemove']");
  await pg.click(".confirm input[data-act='confirm-ack']");
  await pg.click(".confirm button[data-act='do-confirm']");
  await pg.waitForFunction(() => window.__writes.some((x) => x[0] === "remove"), null, { timeout: 5000 });
  const rm = await writes("remove");
  ok(rm.length === 1 && rm[0].mode === "remove" && rm[0].contact_ids.join() === "p0", `after the tick, one Remove for exactly that person (${JSON.stringify(rm)})`);
  await pg.waitForTimeout(300);
  ok(await pg.isVisible("text=No Apollo contact on this task"), "the task with no contact is listed as not taken out, with the reason");
  await pg.selectOption("select[data-act='skip-mode']", "finish");

  // Skip 4 tasks; the last one never returns. Reload mid-run: the 3 already skipped are in History.
  await pg.click("button[data-act='skip-clear']");
  if (!(await pg.$("input[data-act='skip-one'][data-id='task1']"))) await pg.click("button[data-act='skip-expand'] >> nth=0");
  await pick("task1", "task2", "task3", "task4");
  await pg.click("button[data-kind='skipTasks']");
  await pg.evaluate(() => { window.__hang = "task4"; });
  await pg.click(".confirm button[data-act='do-confirm']");
  await pg.waitForFunction(() => window.__writes.filter((x) => x[0] === "skip").length === 4, null, { timeout: 5000 });
  await pg.waitForTimeout(600);
  ok(await pg.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }), "closing the page mid-run asks first");
  await pg.reload();
  await pg.waitForSelector("button.nav-item:has-text('History')", { timeout: 10000 });
  let hist = await histRows();
  const skipped = hist.filter((r) => /Person [123]/.test(r) && /Skipped step/i.test(r));
  ok(skipped.length === 3, `after a reload mid-run, History has the 3 tasks already skipped (${skipped.length}: ${hist.map((r) => r.slice(0, 60)).join(" | ")})`);
  ok(hist.some((r) => /Unknown contact/.test(r) && /No Apollo contact on this task/.test(r)), "and the task with no contact, as failed");

  // An Apply and a Skip steps run that save History at the same time both keep their entries.
  await pg.reload();
  await nav("Run a check");
  await pg.waitForSelector(`#seq-pick option[value='${T}']`, { state: "attached" });
  await pg.selectOption("#seq-pick", T);
  await pg.click("text=Start check");
  await pg.waitForSelector(".buckets", { timeout: 20000 });
  await nav("Apply");
  await pg.evaluate(() => { window.__holdRemove = true; window.__holdSkip = ["task5"]; });
  await pg.click("button[data-kind='removeHere']");
  await pg.click(".confirm button[data-act='do-confirm']");
  await pg.waitForFunction(() => window.__writes.some((x) => x[0] === "remove"), null, { timeout: 5000 });
  await openSkip();
  await pick("task5");
  await pg.click("button[data-kind='skipTasks']");
  await pg.click(".confirm button[data-act='do-confirm']");
  await pg.waitForFunction(() => window.__writes.some((x) => x[0] === "skip" && x[1].id === "task5"), null, { timeout: 5000 });
  await pg.evaluate(() => { window.__slowHist = true; window.__release(); });
  await pg.waitForTimeout(3500);
  await pg.reload();
  await pg.waitForSelector("button.nav-item:has-text('History')", { timeout: 10000 });
  hist = await histRows();
  ok(hist.some((r) => /Person 5/.test(r) && /Skipped step/i.test(r)), `the Skip steps entry is kept (${hist.length} rows)`);
  ok(hist.filter((r) => /c\d Test|Alpha Test|Beta Test|Gamma Test|Delta Test/.test(r) && /Apply/.test(r)).length >= 1, "and so are the Apply entries");
  ok(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
  await b.close(); server.close();
})();
