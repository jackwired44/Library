// Writes stay safe (v79): Apply saves after every batch, a reload mid-write keeps what was written, another check
// can't be opened while Apply writes, Re-add reports Apollo's skips, Move and Re-add follow the latest write, Apollo gets
// the same finish reason History shows, and the saved log keeps every write past 2,000 entries. Fake window.claude, made-up data only.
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
    contact("c4", "Delta", "Delta LLC", "delta.example", { statuses: [{ emailer_campaign_id: OTHER, emailer_campaign_name: "Other Seq", status: "active", current_step_position: 2, added_at: "2026-11-01T00:00:00Z" }], over: { contact_stage_id: "6a73bd924f135d0014ac11a0" } }),
  ];
  const tools = {
    apollo_emailer_campaigns_search: () => ({ pagination: { total_pages: 1 }, emailer_campaigns: [
      { id: T, name: "Target Emails (Dynamics)", active: false, num_steps: 2, emailer_steps: [{ position: 1, type: "auto_email" }, { position: 2, type: "auto_email" }], unique_delivered: 0 },
      { id: OTHER, name: "Other Seq", active: true, num_steps: 3, emailer_steps: [{ position: 1, type: "call" }, { position: 2, type: "auto_email" }, { position: 3, type: "call" }] },
      { id: CALLSEQ, name: "Dynamics Call Seq", active: true, num_steps: 2, emailer_steps: [{ position: 1, type: "call" }, { position: 2, type: "call" }] }] }),
    apollo_contacts_search: (i) => {
      if (i.contact_ids) {
        // Live re-read: anyone written out of the target since shows as finished there.
        const out = new Set(JSON.parse(sessionStorage.getItem("outT") || "[]"));
        const live = JSON.parse(JSON.stringify(people.filter((p) => i.contact_ids.includes(p.id))));
        for (const c of live) if (out.has(c.id)) c.contact_campaign_statuses[0] = { ...c.contact_campaign_statuses[0], status: "finished", inactive_reason: "manually finished", finished_at: "2026-12-04T15:00:00Z" };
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
    // Writes: window.__gate = "stop" holds the next stop call forever (a write still in flight). Apollo's state is kept in sessionStorage.
    apollo_emailer_campaigns_remove_or_stop_contact_ids: async (i) => {
      writes.push(["remove", i]);
      if (window.__gate && window.__gate === i.mode) { window.__gate = null; await new Promise(() => {}); }
      if (i.emailer_campaign_ids[0] === T) { const out = new Set(JSON.parse(sessionStorage.getItem("outT") || "[]")); i.contact_ids.forEach((c) => out.add(c)); sessionStorage.setItem("outT", JSON.stringify([...out])); }
      return { ok: true };
    },
    apollo_emailer_campaigns_add_contact_ids: (i) => {
      writes.push(["add", i]);
      const skip = (window.__skipAdd || []).filter((c) => i.contact_ids.includes(c));
      if (i.id === T) { const out = new Set(JSON.parse(sessionStorage.getItem("outT") || "[]")); i.contact_ids.filter((c) => !skip.includes(c)).forEach((c) => out.delete(c)); sessionStorage.setItem("outT", JSON.stringify([...out])); }
      return { contacts: [], skipped_contact_ids: skip.length ? { contacts_unsubscribed: skip } : {} };
    },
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
  // This test was written when a call-summary reading finished people on its own; keep that setting here (the default now sends them to Review).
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
  pg.on("dialog", (d) => d.accept());
  await pg.addInitScript(mock);
  await pg.goto(path());
  const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) process.exitCode = 1; };
  const nav = (t) => pg.click(`button.nav-item:has-text("${t}")`);
  const T = "aaaaaaaaaaaaaaaaaaaaaaaa", CALLSEQ = "cccccccccccccccccccccccc";
  const writes = (kind) => pg.evaluate((k) => window.__writes.filter((x) => x[0] === k).map((x) => x[1]), kind);
  const runIds = () => pg.evaluate(() => Object.keys(JSON.parse(sessionStorage.getItem("mockdb") || "{}")).filter((k) => /\/run__/.test(k)).map((k) => k.split("run__")[1]).sort());
  const outCount = async () => { const t = await pg.textContent("summary:has-text('Finished or out of the sequence')").catch(() => ""); const m = /: (\d+)/.exec(t || ""); return m ? Number(m[1]) : 0; };
  const panel = async (name) => { await pg.click(`button.person:has-text('${name}')`); await pg.waitForSelector(".drawer"); };
  const closePanel = () => pg.click(".drawer button[aria-label='Close']");
  const confirm = async (tick) => { await pg.waitForSelector(".confirm"); if (tick) await pg.click(".confirm input[data-act='confirm-ack']"); await pg.click(".confirm button[data-act='do-confirm']"); };
  const openCheck = async (id) => { await nav("Run a check"); await pg.click(`button[data-act='open-run'][data-id='${id}']`); await pg.waitForSelector(".buckets", { timeout: 10000 }); };
  const histRows = async () => { await nav("History"); await pg.waitForFunction(() => !/Loading history/.test(document.body.innerText) && (document.querySelector(".hist-table") || /Nothing has been written/.test(document.body.innerText)), null, { timeout: 10000 }); return pg.$$eval(".hist-table tbody tr", (r) => r.map((x) => x.textContent.replace(/\s+/g, " "))); };

  await nav("Settings");
  await pg.waitForSelector(`input[data-prod='dynamics'][data-id='${CALLSEQ}']`);
  await pg.check(`input[data-prod='dynamics'][data-id='${CALLSEQ}']`);
  await pg.waitForTimeout(700);
  // Two checks of the same sequence: A (older), then B.
  for (let i = 0; i < 2; i++) {
    await nav("Run a check");
    await pg.selectOption("#seq-pick", T);
    await pg.click("text=Start check");
    await pg.waitForSelector(".buckets", { timeout: 20000 });
  }
  const [idA, idB] = await runIds();
  ok(idA && idB && idA !== idB, `two checks saved (${idA}, ${idB})`);

  // In B: Gamma is Remove (enrollment deleted), Alpha has a note of her own.
  await pg.click(".bucket.b-REMOVE");
  await panel("Gamma Test"); await pg.click(".drawer button[data-act='dmode'][data-v='remove']"); await closePanel();
  await panel("Alpha Test"); await pg.fill("#d-note", "Wrong company"); await pg.dispatchEvent("#d-note", "change"); await closePanel();
  await nav("Apply");
  await pg.click("button[data-kind='removeHere']");
  await pg.evaluate(() => { window.__gate = "stop"; });
  await confirm(true);
  await pg.waitForFunction(() => window.__writes.filter((x) => x[0] === "remove").length === 2, null, { timeout: 5000 });
  ok((await writes("remove"))[0].mode === "remove", "Gamma's Remove went first; a Finish call is now in flight");
  const warned = await pg.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
  ok(warned, "closing the page mid-write asks first");
  await nav("Run a check");
  await pg.click(`button[data-act='open-run'][data-id='${idA}']`);
  await pg.waitForTimeout(300);
  ok(await pg.isVisible("text=Writing to Apollo for this check"), "opening another check mid-write is refused, with the reason");
  await nav("Review");
  ok(await outCount() === 1, `the check being written stays open (Finished or out: ${await outCount()})`);

  // Reload while the Finish call is still in flight: what was already written is kept.
  await pg.reload();
  await pg.waitForSelector("text=Past checks", { timeout: 10000 });
  ok(!(await pg.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })), "no close warning when nothing is being written");
  await openCheck(idB);
  ok(await outCount() === 1, `after a reload mid-Apply, Gamma (already removed) is still in Finished or out (${await outCount()})`);
  let hist = await histRows();
  ok(hist.some((r) => /Gamma Test/.test(r) && /Done/.test(r)), `History kept Gamma's removal from the first batch (${hist.length} rows)`);
  await openCheck(idB);
  await nav("Apply");
  ok(await pg.isVisible("button[data-kind='removeHere']:has-text('Finish 3')"), "Gamma is off the to-do list, so nobody is sent twice");

  // Finish the rest. Alpha's own note goes to Apollo; the others get the general note. History matches.
  await pg.click("button[data-kind='removeHere']");
  await confirm(false);
  await pg.waitForFunction(() => /Taken out/.test(document.body.innerText), null, { timeout: 8000 });
  const stops = (await writes("remove")).filter((w) => w.mode === "stop");
  const alphaCall = stops.find((w) => w.contact_ids.includes("c1"));
  ok(stops.length === 2 && alphaCall && alphaCall.contact_ids.length === 1 && alphaCall.stop_reason === "Wrong company", `Alpha's note is sent as her own finish reason, in her own call (${JSON.stringify(stops)})`);
  ok(stops.some((w) => w.contact_ids.join() === "c2,c4" && /contact already made/.test(w.stop_reason)), "the others share one call with the general reason");

  // Re-add Beta and Gamma. Apollo skips Beta (unsubscribed): Beta stays out and the log says why.
  await pg.evaluate(() => { window.__skipAdd = ["c2"]; });
  const reCard = ".card:has-text('Re-add anyone removed by mistake')";
  await pg.click(`${reCard} label:has-text('Beta Test') input`);
  await pg.click(`${reCard} label:has-text('Gamma Test') input`);
  await pg.click("button[data-kind='reAdd']");
  await confirm(false);
  await pg.waitForFunction(() => /Re-added: 1 /.test(document.body.innerText), null, { timeout: 8000 });
  await pg.evaluate(() => { window.__skipAdd = []; });
  ok(await pg.isVisible(`${reCard} label:has-text('Beta Test')`), "Beta, skipped by Apollo, is still offered for re-add");
  ok(!(await pg.isVisible(`${reCard} label:has-text('Gamma Test')`)), "Gamma, added back, is not");
  ok(await pg.isVisible("text=Apollo didn't add them: unsubscribed"), "the log shows Apollo's reason for skipping Beta");
  await nav("Review");
  ok(await outCount() === 3, `Beta stays in Finished or out; Gamma is back (${await outCount()})`);

  // Gamma is active here again: a Move must not add them elsewhere until they're out of this sequence.
  await pg.click(".bucket.b-REMOVE");
  await panel("Gamma Test");
  await pg.click(".drawer button[data-act='choose'][data-v='move']");
  await pg.selectOption("#d-move", CALLSEQ);
  await closePanel();
  await nav("Apply");
  await pg.click("button[data-kind='moveTo']");
  await confirm(false);
  await pg.waitForFunction(() => /Moved:/.test(document.body.innerText), null, { timeout: 8000 });
  ok(!(await writes("add")).some((w) => w.id === CALLSEQ), "after a re-add, Move refuses to add Gamma elsewhere while still active here");
  ok(await pg.isVisible("text=Not moved: remove them from this sequence first"), "and says why");
  await pg.click("button[data-kind='removeHere']");
  await confirm(true);
  await pg.waitForFunction(() => /Taken out: 1/.test(document.body.innerText), null, { timeout: 8000 });
  ok(await pg.isVisible(`${reCard} label:has-text('Gamma Test')`), "removed a second time, Gamma is offered for re-add again");
  ok((await pg.$$(`${reCard} label:has-text('Gamma Test')`)).length === 1, "once, not once per removal");
  await pg.click("button[data-kind='moveTo']");
  await confirm(false);
  await pg.waitForFunction(() => window.__writes.some((x) => x[0] === "add" && x[1].id === "cccccccccccccccccccccccc"), null, { timeout: 8000 });
  ok(true, "now out here, Gamma moves");

  // Check A: Beta is set to Move, then live status shows Apollo already finished Beta here. Move works for them.
  await openCheck(idA);
  await pg.click(".bucket.b-REMOVE");
  await panel("Beta Test");
  await pg.click(".drawer button[data-act='choose'][data-v='move']");
  await pg.selectOption("#d-move", CALLSEQ);
  await closePanel();
  await pg.click("button[data-act='check-live']");
  await pg.waitForSelector("button[data-act='check-live']:has-text('Live')", { timeout: 10000 });
  await nav("Apply");
  const addsBefore = (await writes("add")).length;
  await pg.click("button[data-kind='moveTo']");
  await confirm(false);
  await pg.waitForFunction((n) => window.__writes.filter((x) => x[0] === "add").length > n, addsBefore, { timeout: 8000 }).catch(() => {});
  const lastAdd = (await writes("add"))[addsBefore];
  ok(lastAdd && lastAdd.id === CALLSEQ && lastAdd.contact_ids.join() === "c2", `someone Apollo already finished here can be moved (${JSON.stringify(lastAdd)})`);
  ok(!(await pg.isVisible("text=Not moved: remove them from this sequence first")), "no 'remove them first' for them");

  // A long log: 2,100 newer writes and 600 failures after B's own. Nobody B finished comes back.
  await openCheck(idB);
  await nav("Review");
  const outB = await outCount();
  await pg.evaluate((id) => {
    const m = JSON.parse(sessionStorage.getItem("mockdb"));
    const k = `data/users/u1/dec__${id}`, d = m[k];
    for (let i = 0; i < 2100; i++) d.log.push({ at: `2026-12-05T10:${String(i % 60).padStart(2, "0")}:00.000Z`, uid: `filler${i}`, name: `Filler ${i}`, contactId: `f${i}`, action: "finished in Other Seq", ok: true, msg: "", reason: "" });
    for (let i = 0; i < 600; i++) d.log.push({ at: "2026-12-05T11:00:00.000Z", uid: `bad${i}`, name: `Bad ${i}`, contactId: `b${i}`, action: "removed (stop)", ok: false, msg: "error", reason: "" });
    sessionStorage.setItem("mockdb", JSON.stringify(m));
  }, idB);
  await pg.reload();
  await pg.waitForSelector("text=Past checks", { timeout: 10000 });
  await openCheck(idB);
  if (!(await pg.isVisible(".out-list button.person >> nth=0"))) await pg.click("summary:has-text('Finished or out of the sequence')");
  await pg.click(".out-list button.person >> nth=0");
  await pg.waitForSelector(".drawer #d-note");
  await pg.fill("#d-note", "Saved again"); await pg.dispatchEvent("#d-note", "change");
  await pg.waitForTimeout(500);
  const saved = await pg.evaluate((id) => { const m = JSON.parse(sessionStorage.getItem("mockdb")); const d = m[`data/users/u1/dec__${id}`]; return { inline: d.log.length, parts: d.logN || 0, meta: (m[`data/users/u1/run__${id}`].chunks || {}).dl || 0 }; }, idB);
  ok(saved.parts >= 5 && saved.inline === 0 && saved.meta === saved.parts, `the long log is saved in parts (${JSON.stringify(saved)})`);
  await pg.reload();
  await pg.waitForSelector("text=Past checks", { timeout: 10000 });
  await openCheck(idB);
  ok(await outCount() === outB && outB === 4, `after saving a 2,700-entry log, everyone B finished is still out (${await outCount()} of ${outB})`);
  await nav("Apply");
  ok(!(await pg.isVisible("button[data-kind='removeHere']")), "and nobody is offered to Finish again");
  ok(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
  await b.close(); server.close();
})();
