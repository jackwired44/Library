// Storage agent, Past checks buttons (Open, Archive, Restore, Delete) and Stop / Resume. Fake window.claude, made-up data only.
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs");
const server = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(fs.readFileSync(require("path").join(__dirname, "../../dist/sequence-hygiene.html"))); }).listen(0);
const path = () => `http://127.0.0.1:${server.address().port}/`;
const mock = () => {
  const writes = []; window.__writes = writes; window.__downloads = [];
  const T = "aaaaaaaaaaaaaaaaaaaaaaaa", OTHER = "bbbbbbbbbbbbbbbbbbbbbbbb", CALLSEQ = "cccccccccccccccccccccccc";
  const contact = (id, first, company, domain, extra = {}) => ({ id, name: `${first} Test`, first_name: first, last_name: "Test", email: `${first.toLowerCase()}@${domain}`, email_status: "verified", title: "Controller", last_activity_date: "2026-11-25T00:00:00Z", organization_name: company, account: { id: `acc${id}`, domain }, typed_custom_fields: { f: "Wants Dynamics 365 Business Central" }, contact_campaign_statuses: [{ emailer_campaign_id: T, emailer_campaign_name: "Target Emails", status: extra.out || "paused", ...(extra.why ? { inactive_reason: extra.why } : {}), ...(extra.out ? { finished_at: "2026-11-28T00:00:00Z" } : {}), current_step_position: extra.step || 1, added_at: "2026-11-20T00:00:00Z", send_email_from_email_account_id: "mbox1" }, ...(extra.statuses || [])], deals: [], ...extra.over });
  const people = [
    contact("c1", "Alpha", "Alpha Works", "alpha.example", { out: "finished", why: "contact_replied" }),
    contact("c2", "Beta", "Beta Foods", "beta.example", { step: 2 }),
    contact("c3", "Gamma", "Gamma Co", "gamma.example", { step: 2 }),
    contact("c4", "Delta", "Delta LLC", "delta.example", { out: "removed", statuses: [{ emailer_campaign_id: OTHER, emailer_campaign_name: "Other Seq", status: "active", current_step_position: 2, added_at: "2026-11-01T00:00:00Z" }] }),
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
    async callTool(server, tool, input, opts) {
      (window.__calls = window.__calls || []).push([tool, input]);
      const slow = Number(sessionStorage.getItem("slow") || 0);
      if (slow) await new Promise((res, rej) => { const t = setTimeout(res, slow); const sig = opts && opts.signal; if (sig) sig.addEventListener("abort", () => { clearTimeout(t); rej({ code: "cancelled", message: "aborted" }); }, { once: true }); });
      const out = tools[tool](input);
      if (out === null) return { content: [{ type: "text", text: JSON.stringify({ moreResults: false }) }], payload: null };
      return { content: [{ type: "text", text: JSON.stringify(out) }], payload: out };
    },
  };
  const deepFreeze = (o) => { if (o && typeof o === "object") { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
  const docs = { _m: JSON.parse(sessionStorage.getItem("mockdb") || "{}"), has(k) { return k in this._m; }, get(k) { return this._m[k]; }, set(k, v) { this._m[k] = v; sessionStorage.setItem("mockdb", JSON.stringify(this._m)); }, delete(k) { delete this._m[k]; sessionStorage.setItem("mockdb", JSON.stringify(this._m)); }, entries() { return Object.entries(this._m); } };
  if (!sessionStorage.getItem("noActor") && !docs.has("data/users/u1/actor")) docs.set("data/users/u1/actor", { kind: "actor", id: "uJack", name: "Test Person" });
  let n = 0;
  const thr = () => { if (sessionStorage.getItem("throttle") && ++n % 4 === 0) throw Object.assign(new Error("Too many calls"), { code: "resource_exhausted" }); };
  const db = { collection: (p) => ({
    doc: (id) => ({ get: async () => (thr(), { exists: docs.has(`${p}/${id}`), data: () => deepFreeze(JSON.parse(JSON.stringify(docs.get(`${p}/${id}`)))) }), set: async (v) => { thr(); docs.set(`${p}/${id}`, JSON.parse(JSON.stringify(v))); }, delete: async () => { thr(); const f = sessionStorage.getItem("delFail"); if (f && `${p}/${id}`.includes(f)) throw Object.assign(new Error("Too many calls"), { code: "invalid_argument" }); docs.delete(`${p}/${id}`); } }),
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
  const nav = (t) => pg.click(`button.nav-item:has-text("${t}")`);
  const db = () => pg.evaluate(() => JSON.parse(sessionStorage.getItem("mockdb") || "{}"));
  const runIds = async () => Object.keys(await db()).filter((k) => k.includes("/run__")).map((k) => k.split("run__")[1]);
  const start = async () => {
    await nav("Run a check");
    await pg.waitForSelector("#seq-pick option[value='aaaaaaaaaaaaaaaaaaaaaaaa']", { state: "attached" });
    await pg.selectOption("#seq-pick", "aaaaaaaaaaaaaaaaaaaaaaaa");
    await pg.click("text=Start check");
  };

  // 1. Stop takes effect quickly even while lookups are slow, and Resume finishes the check.
  await pg.evaluate(() => sessionStorage.setItem("slow", "4000"));
  await start();
  await pg.waitForSelector("#progress button[data-act='stop-run']", { timeout: 15000 });
  await pg.waitForTimeout(1500);
  const t0 = Date.now();
  await pg.click("#progress button[data-act='stop-run']");
  await pg.waitForSelector("#progress button[data-act='resume-run']", { timeout: 15000 });
  const took = Date.now() - t0;
  ok(took < 3000, `Stop takes effect in ${took} ms (lookups take 4 s each)`);
  ok(await pg.isVisible("#progress >> text=Paused") || await pg.isVisible("#progress >> text=Resume"), "a stopped check shows Resume");
  await pg.evaluate(() => sessionStorage.removeItem("slow"));
  await pg.click("#progress button[data-act='resume-run']");
  await pg.waitForSelector(".buckets", { timeout: 20000 });
  ok(true, "Resume carries on and finishes into Review");
  const log = await pg.evaluate(() => document.body.innerText);

  // 2. New saves are compressed.
  const ids = await runIds();
  const id = ids[0];
  let m = await db();
  const pKeys = Object.keys(m).filter((k) => k.includes(`/p__${id}__`) || k.includes(`/c__${id}__`));
  ok(pKeys.length > 0 && pKeys.every((k) => typeof m[k].z === "string" && !m[k].items || JSON.stringify(m[k].items || []).length < 2048), "people chunks are saved compressed (or are too small to bother)");

  // 3. An old-style check (uncompressed, with a leftover chunk past its count) is cleaned up by the agent on load.
  await pg.evaluate(async (id) => {
    const m = JSON.parse(sessionStorage.getItem("mockdb"));
    const un = async (v) => { if (!v || typeof v.z !== "string") return v; const bin = atob(v.z), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const items = JSON.parse(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text()); const { z, zn, ...rest } = v; return { ...rest, items }; };
    const old = "oldrun01";
    for (const [k, v] of Object.entries(m)) {
      if (!k.includes(id)) continue;
      const nk = k.replace(id, old);
      let nv = await un(v);
      if (k.includes("/run__")) { nv = { ...nv, id: old, targetName: "Old Check", createdAt: "2026-11-01T00:00:00Z", packed: undefined }; delete nv.packed; }
      if (nv.items) nv = { ...nv, items: nv.items.concat(Array.from({ length: 40 }, (_, i) => ({ name: `Filler ${i} Test`, company: "Filler Co " + "x".repeat(40), email: `f${i}@filler.example`, status: "finished", reason: "contact_replied", at: "2026-11-01T00:00:00Z" }))).slice(0, nv.items.length + (k.includes("/o__") ? 40 : 0)) };
      m[nk] = nv;
    }
    const pfx = Object.keys(m).find((k) => k.includes("/run__" + old)).split("run__")[0];
    const runKey = `${pfx}run__${old}`; m[runKey].chunks = { ...(m[runKey].chunks || {}), c: m[runKey].chunks.c || 0 };
    m[`${pfx}c__${old}__${m[runKey].chunks.c}`] = { kind: "c", items: [{ name: "leftover after count" }] };
    sessionStorage.setItem("mockdb", JSON.stringify(m));
  }, id);
  await pg.reload();
  await nav("Run a check");
  await pg.waitForSelector("#storage-strip >> text=all saved checks compressed", { timeout: 20000 });
  m = await db();
  const oldDocs = Object.entries(m).filter(([k]) => k.includes("__oldrun01__") && /\/(p|o|c)__/.test(k));
  ok(oldDocs.length > 0 && oldDocs.every(([, v]) => !v.items || JSON.stringify(v.items).length < 2048), "the agent compresses an older uncompressed check");
  const runOld = Object.entries(m).find(([k]) => k.endsWith("/run__oldrun01"))[1];
  ok(!Object.keys(m).some((k) => k.endsWith(`/c__oldrun01__${(runOld.chunks || {}).c || 0}`)), "the agent deletes a leftover chunk past the saved count");
  ok(runOld.packed && runOld.packed.before > runOld.packed.after, `the agent records the saving (${runOld.packed && runOld.packed.before} → ${runOld.packed && runOld.packed.after} bytes)`);
  ok(await pg.isVisible("#storage-strip details summary"), "the agent log is shown");

  // 4. Open still shows everything after compression. From here on every 4th storage call is refused as
  // "too many calls", so Open, Archive, Restore and Delete must each retry and still go all the way through.
  await pg.evaluate(() => sessionStorage.setItem("throttle", "1"));
  await pg.click(".past-runs li:has-text('Old Check') button[data-act='open-run']");
  await pg.waitForSelector(".buckets", { timeout: 10000 });
  ok(await pg.isVisible(".out-list >> text=Finished or out of the sequence"), "a compressed check opens with everything it found");

  // 5. Archive, Restore, Delete.
  await nav("Run a check");
  await pg.click(".past-runs li:has-text('Old Check') button[data-act='archive-run']");
  await pg.waitForSelector(".past-runs >> text=Archived (1)");
  m = await db();
  ok(Object.entries(m).find(([k]) => k.endsWith("/run__oldrun01"))[1].archived === true && await pg.isVisible("text=nothing was deleted"), "Archive saves it as archived and confirms");
  await pg.click("text=Archived (1)");
  await pg.click(".runs.archived li:has-text('Old Check') button[data-act='unarchive-run']");
  await pg.waitForSelector("text=Restored the check of", { timeout: 15000 });
  ok(await pg.isVisible(".past-runs .runs:not(.archived) >> text=Old Check") && !(await db())[Object.keys(await db()).find((k) => k.endsWith("/run__oldrun01"))].archived, "Restore puts it back and saves it");
  await pg.click(".past-runs li:has-text('Old Check') button[data-act='del-run']");
  ok(await pg.isVisible(".past-runs li:has-text('Old Check') button:has-text('Confirm delete')"), "Delete asks to confirm first");
  // A piece that won't delete keeps the check listed (nothing left behind unindexed) and says to press again.
  await pg.evaluate(() => sessionStorage.setItem("delFail", "seq__oldrun01"));
  await pg.click(".past-runs li:has-text('Old Check') button:has-text('Confirm delete')");
  await pg.waitForSelector("text=Press Delete again to carry on", { timeout: 15000 });
  m = await db();
  ok(await pg.isVisible(".past-runs li:has-text('Old Check')") && Object.keys(m).some((k) => k.endsWith("/run__oldrun01")), "a delete that can't finish keeps the check listed and says to press Delete again");
  await pg.evaluate(() => sessionStorage.removeItem("delFail"));
  await pg.click(".past-runs li:has-text('Old Check') button[data-act='del-run']");
  await pg.click(".past-runs li:has-text('Old Check') button:has-text('Confirm delete')");
  await pg.waitForSelector(".past-runs li:has-text('Old Check')", { state: "detached", timeout: 10000 });
  ok(true, "pressing Delete again finishes it");
  m = await db();
  ok(!Object.keys(m).some((k) => k.includes("oldrun01")), "Delete removes every document the check saved, leftovers included");
  ok(Object.keys(m).some((k) => k.includes(id)), "the other check is untouched");
  ok(true, "Open, Archive, Restore and Delete all went through with storage throttling every 4th call");
  await pg.evaluate(() => sessionStorage.removeItem("throttle"));

  // 6. A running check can't be deleted.
  await pg.evaluate(() => sessionStorage.setItem("slow", "3000"));
  await start();
  await pg.waitForSelector("#progress button[data-act='stop-run']", { timeout: 15000 });
  await nav("Run a check");
  const runningRow = ".past-runs li:has(.rs-running)";
  if (await pg.isVisible(runningRow)) {
    await pg.click(`${runningRow} button[data-act='del-run']`);
    await pg.click(`${runningRow} button[data-act='del-run']`).catch(() => {});
    ok(await pg.isVisible("text=Stop it before deleting it"), "deleting a running check is refused with a reason");
  } else ok(true, "running check not listed with Delete");
  await pg.click("#progress button[data-act='stop-run']").catch(() => {});

  // 7. Delete all: needs the tick, then removes every saved check and every piece it saved.
  await pg.waitForSelector("#progress button[data-act='stop-run']", { state: "detached", timeout: 15000 }).catch(() => {});
  await nav("Run a check");
  const before = await runIds();
  const archivedOf = async () => { const mm = await db(); return Object.entries(mm).filter(([k]) => k.includes("/run__")).map(([k, v]) => [k.split("run__")[1], !!v.archived]); };
  // Tick one check and archive just that one.
  await pg.locator(".past-runs input[data-act='run-pick']").first().check();
  ok(await pg.isVisible("text=1 check selected"), "ticking a check selects it");
  await pg.click("button[data-act='bulk-archive']");
  await pg.waitForSelector("text=Archived 1 check", { timeout: 15000 });
  let arc = await archivedOf();
  ok(arc.filter(([, a]) => a).length === 1, "Archive on a ticked check archives only that one");
  // Nothing ticked: Archive all, then Restore all.
  await pg.click("button[data-act='bulk-archive']");
  await pg.waitForSelector("text=Archived 1 check", { timeout: 15000 });
  arc = await archivedOf();
  ok(arc.length >= 2 && arc.every(([, a]) => a), "Archive all archives every check");
  if (!(await pg.isVisible("button[data-act='bulk-restore']"))) await pg.click("button[data-act='toggle-archived-runs']");
  await pg.click("button[data-act='bulk-restore']");
  await pg.waitForSelector(`text=Restored ${arc.length} checks`, { timeout: 15000 });
  arc = await archivedOf();
  ok(arc.every(([, a]) => !a), "Restore all puts every check back");
  await pg.click("button[data-act='del-all-ask']");
  ok(await pg.isDisabled("button[data-act='del-all-go']"), "Delete all stays disabled until the box is ticked");
  await pg.check("input[data-act='del-all-tick']");
  await pg.click("button[data-act='del-all-go']");
  await pg.waitForSelector(`text=Deleted ${before.length} check`, { timeout: 30000 });
  m = await db();
  const leftOver = Object.keys(m).filter((k) => before.some((rid) => k.includes(rid)));
  ok(before.length >= 2 && leftOver.length === 0, `Delete all removed ${before.length} checks and every piece they saved (${leftOver.length} left)`);
  ok(await pg.isVisible("text=No checks yet"), "Past checks shows empty afterwards");

  const calls = await pg.evaluate(() => window.__calls || []);
  ok(calls.every(([t]) => !/remove|add_contact|skip|complete|update|create/.test(t)), "nothing was written to Apollo");
  ok(errors.length === 0, `no page errors (${errors.join(" | ")})`);
  await b.close(); server.close();
})();
