// Sequence Control: page state, run orchestration and rendering.
(function () {
  const R = window.SH_RULES, C = window.SH_COLLECT, D = window.SH_CONFIG.DEFAULTS, P = window.SH_PROMPTS, G = window.SH_GEN, SB = window.SH_SEQBUILD;
  // If Apollo ever reports a credit spend from one of our calls, every collector stops Apollo reads and this banner says so.
  C.Collector.prototype.onCredit = function (tool, n) { S.creditAlert = { tool, n, at: new Date().toISOString() }; try { render(); } catch { /* render not ready yet */ } };
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = (u) => (typeof u === "string" && /^https:\/\//i.test(u) ? u : null);
  const link = (u, text, cls = "") => (safeUrl(u) ? `<a class="${cls}" href="${esc(u)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));
  const fmtDate = (s) => { const t = R.toMs(s); return t ? new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "—"; };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const timeAgo = (iso) => { const m = Math.round((Date.now() - (R.toMs(iso) || Date.now())) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : fmtDate(iso); };
  // History stores Apollo's mode ("removed (stop)"); show what it means.
  const actionLabel = (a) => (a === "removed (stop)" ? "Finished in sequence" : a === "removed (remove)" ? "Removed from sequence" : a || "");
  const peopleN = (n) => (n === 1 ? "1 person" : `${n} people`);
  const initials = (n) => (n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join("");
  const CHUNK = 15;
  const PARALLEL = 6; // people or companies in flight at once; each source's own cap (Apollo 4, Outlook 2) still applies
  const SAVE_EVERY_MS = 6000; // progress is saved every few seconds, not after every person
  const SHARED_TTL = 20 * 60000; // lists every check reads the same way are reused for 20 minutes in this tab
  const TAB_ID = `tab-${Math.random().toString(36).slice(2)}`;
  const ACTIONS = { remove: "Finish", keep: "Keep", move: "Move to another sequence", followup: "Follow up manually", skip: "Skip for now" };
  const BUCKETS = ["REMOVE", "REVIEW", "KEEP", "CONFLICTS"];
  const BUCKET_INFO = {
    REMOVE: { title: "Finish", help: "Contact made, or a hard block: finish them in this sequence" },
    REVIEW: { title: "Review", help: "No contact, but you should decide" },
    KEEP: { title: "Keep", help: "Safe to sequence" },
    CONFLICTS: { title: "Conflicts", help: "Being worked somewhere else" },
  };
  const PHASES = [
    ["sequences", "Read your Apollo sequences"], ["snapshot", "Read everyone in the sequence"], ["colleagues", "Read your live call sequences"], ["bulk", "Read call summaries (Trellus included) and email replies, bounces and unsubscribes in bulk"],
    ["people", "Check each person: Apollo calls and dispositions, Trellus summaries, email, duplicates, HubSpot"], ["companies", "Check each company: Apollo calls and Trellus summaries for anyone there, Apollo stages, Switchboard, Echo, HubSpot, Outlook, Teams"], ["done", "Done"],
  ];
  const CONNECTOR_INFO = {
    "Apollo.io": { short: "Apollo", what: "Contacts, sequences, calls, emails, stages, deals. Also where removals are written." },
    "HubSpot": { short: "HubSpot", what: "Lifecycle stage and deals on the contact and company." },
    "Echo MCP": { short: "Echo", what: "Recorded sales and delivery meetings, matched by company name." },
    "WiredCIO Switchboard": { short: "Switchboard", what: "Deals, proposals and client rooms for the company." },
    "Microsoft 365": { short: "Outlook", what: "Anyone at the company writing to you in Outlook or Teams, and calendar meetings with them." },
  };

  const S = {
    view: "check", demo: false, mcp: null, perms: null, store: null, persistent: false, uid: null,
    servers: {}, permStates: {}, cfg: clone(D), sequences: null, seqLoading: false,
    runs: [], data: null, result: null, decisions: {}, actionLog: [],
    filters: { bucket: "REMOVE", keep: "", q: "", status: "", rule: "", source: "", step: "", other: "", followup: "", live: "", from: "", to: "", minDays: "", maxDays: "", sort: "lastTouch", dir: "desc", why: [], whyMode: "in", dateOn: "last", datePreset: "", dateMonth: "", dateMode: "in" },
    showFilters: false, selected: new Set(), detail: null, progress: null, collector: null, toast: "", confirm: null, limit: 300,
    owners: {}, ownerView: (() => { try { return localStorage.getItem("ownerView") || "all"; } catch { return "all"; } })(), seqLoadedAt: 0,
    history: null, historyQ: "", historySeq: "", applyReason: "", actor: null, actorAsk: false, actorOther: "",
    sourcesOpen: (() => { try { return localStorage.getItem("sourcesOpen") !== "0"; } catch { return true; } })(),
    sideMini: (() => { try { return localStorage.getItem("sideMini") === "1"; } catch { return false; } })(),
    pastOpen: (() => { try { return localStorage.getItem("pastOpen") !== "0"; } catch { return true; } })(), archivedOpen: false,
    newRun: { seqId: "", product: "", steps: [], batch: null, groupId: null }, batchPeek: null, multi: null, queue: [], applying: false, live: null, selAcross: false, saved: "", pendingDelete: null, ruleOpen: new Set(), readd: new Set(), bringBack: new Set(),
    bulk: { action: "remove", moveTo: "", note: "", mode: "finish", others: "leave", keepOnly: "" },
    // Skip steps screen: open tasks of one sequence, grouped by step.
    // Prompts screen: Apollo's email prompts per sequence, every wording they replaced, and drafts. Read only.
    prompts: null, prm: { sel: "", q: "", line: "", archived: false, syncing: null, open: new Set(), variant: {}, tab: "steps", editId: "", savedNote: "", meta: null, dismissed: new Set(), steps: {}, readAt: {}, last: null, pendingDel: "", seqFolder: {}, folders: [], newFolder: "" },
    angles: null, anglesRemoved: [], gen: { baseId: "", angleIds: [], parts: null, partSrc: "", editPart: -1, swapPart: -1, sender: "", touch: "", length: "", cta: "question", timing: "", timingText: "", keepBase: false, mock: null, extra: "", subject: "", editAngles: false, angleEdit: null, pendingDel: "", rulesOpen: false, auditQ: "", auditOpen: "", override: {}, editing: false, sysSec: false, lenMin: 60, lenMax: 80, subjOpen: false, ab: false, abKey: "cta", abVal: "", abView: "A", abOverride: {}, seq: null, seqAt: 0, seqEdit: false, from: null }, gaudit: null, push: null,
    sb: { draft: null, list: null, open: new Set(), confirm: false, tick: false, dirty: false },
    storage: { busy: null, stop: false, log: [], quota: null, deleting: null, skip: new Set(), gone: new Set(), bulk: null, bulkAsk: false, bulkTick: false, sel: new Set() },
    skip: { seqId: "", loading: false, loaded: null, err: "", progress: "", overdueOnly: false, open: new Set(), sel: new Set(), note: "", mode: "finish", running: null, log: [], takenOut: new Set() },
  };

  // ---------- storage ----------
  function memoryStore() {
    const m = new Map();
    return { async get(id) { return m.has(id) ? clone(m.get(id)) : null; }, async set(id, v) { m.set(id, clone(v)); }, async del(id) { m.delete(id); }, async lease() { return true; },
      async listRuns() { return [...m.values()].filter((v) => v.kind === "run").map(clone); },
      async listKind(kind) { return [...m.values()].filter((v) => v.kind === kind).map(clone); },
      async getRaw(id) { return m.has(id) ? clone(m.get(id)) : null; }, async setRaw(id, v) { m.set(id, clone(v)); } };
  }
  // Saved lists (the people in a check, call-sequence rosters, caches) are gzip-compressed before they are
  // written: about a sixth of the size. Reads unpack them, and older uncompressed documents still read as they are.
  const PACK_MIN = 2048;
  // Only the large lists: a check's people, call-sequence rosters, companies, statuses and calendar, plus
  // history and the shared caches. Prompts stay as they are: small, and saved on every keystroke.
  const PACK_KINDS = new Set(["p", "c", "co", "o", "lv", "cal", "hist", "bulkc", "bulkf", "cc", "dl"]);
  const CAN_PACK = typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined";
  async function gzip64(str) {
    const buf = new Uint8Array(await new Response(new Blob([str]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  async function gunzip64(b64) {
    const bin = atob(b64), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  }
  async function packDoc(v) {
    if (!CAN_PACK || !v || !Array.isArray(v.items) || !PACK_KINDS.has(v.kind)) return v;
    const json = JSON.stringify(v.items);
    if (json.length < PACK_MIN) return v;
    const { items, ...rest } = v;
    return { ...rest, z: await gzip64(json), zn: items.length };
  }
  async function unpackDoc(d) {
    if (!d || typeof d.z !== "string" || d.items) return d;
    const { z, zn, ...rest } = d;
    return { ...rest, items: JSON.parse(await gunzip64(z)) };
  }
  const isQuota = (e) => !!e && (e.code === "quota_exceeded" || /storage limit|quota/i.test(e.message || ""));
  function dbStore(db, uid) {
    const col = db.collection(`data/users/${uid}`);
    const queue = new Map();
    // Writes to one document go out in the order they were made. Compression happens inside the queue, so a
    // later save can never land before an earlier one that took longer to compress.
    const write = (id, make) => { const prev = queue.get(id) || Promise.resolve(); const p = prev.then(async () => col.doc(id).set(await make())); queue.set(id, p.catch(() => {})); return p; };
    return {
      // Snapshots from the store are frozen, so every read is copied before anything can change it.
      async get(id) { const s = await col.doc(id).get(); return s.exists ? unpackDoc(clone(s.data())) : null; },
      async set(id, v) { const body = clone(v); return write(id, () => packDoc(body)); },
      // The storage agent reads and writes documents as stored, to measure and compress them.
      async getRaw(id) { const s = await col.doc(id).get(); return s.exists ? clone(s.data()) : null; },
      async setRaw(id, v) { return write(id, async () => v); },
      async del(id) { await col.doc(id).delete(); },
      async lease(id, holder, ttlMs) { try { const r = await col.doc(id).acquire({ holder, ttlMs }); return !!r.acquired; } catch { return true; } },
      async listRuns() { const snap = await col.where("kind", "==", "run").get(); return snap.docs.map((d) => clone(d.data())); },
      async listKind(kind) { const snap = await col.where("kind", "==", kind).get(); return Promise.all(snap.docs.map((d) => unpackDoc(clone(d.data())))); },
    };
  }
  async function saveChunks(prefix, runId, items) {
    const n = Math.ceil(items.length / CHUNK);
    for (let i = 0; i < n; i++) await S.store.set(`${prefix}__${runId}__${i}`, { kind: prefix, items: items.slice(i * CHUNK, (i + 1) * CHUNK) });
    await trimTail(`${prefix}__${runId}`, n);
    return n;
  }
  // A list saved again shorter than before leaves its old last chunks behind, read by nothing. Delete them.
  async function trimTail(base, from) {
    let removed = 0;
    for (let i = from; i < from + 5000; i++) {
      const d = await withRetry(() => S.store.getRaw(`${base}__${i}`)).catch(() => null);
      if (!d) break;
      await withRetry(() => S.store.del(`${base}__${i}`)); removed++;
    }
    return removed;
  }
  // Works through `order` with `size` in flight. A slow lookup no longer holds up the rest of its batch.
  // onDone runs after each item; checkpoint(cursor) every few seconds and at the end, where cursor is how
  // many items from the start are all finished (a resume starts there). The first error stops new work,
  // lets what's in flight finish, saves, then is thrown.
  async function runPool(order, start, size, work, { onDone, checkpoint }) {
    const fin = new Uint8Array(order.length); for (let k = 0; k < start; k++) fin[k] = 1;
    let ptr = start, cursor = start, err = null, last = Date.now(), saving = null, count = start;
    const save = async (force) => {
      if (saving) { await saving; if (!force) return; }
      if (!force && Date.now() - last < SAVE_EVERY_MS) return;
      last = Date.now();
      saving = checkpoint(cursor).finally(() => { saving = null; });
      await saving;
    };
    const worker = async () => {
      while (!err && ptr < order.length) {
        const j = ptr++;
        try { await work(order[j], j); } catch (e) { err = err || e; return; }
        fin[j] = 1; count++;
        while (cursor < order.length && fin[cursor]) cursor++;
        if (onDone) onDone(order[j], j, count);
        try { await save(false); } catch (e) { err = err || e; return; }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(size, order.length - start)) }, worker));
    try { await save(true); } catch (e) { err = err || e; }
    if (err) throw err;
  }
  const SHARED_READS = new Map();
  // A list every check reads the same way (a call sequence's roster, every Echo meeting, HubSpot clients,
  // the calendar), reused for SHARED_TTL so checks run back to back don't read it again. Logged when reused.
  async function shared(key, read, label) {
    const hit = SHARED_READS.get(key);
    if (hit && Date.now() - hit.at < SHARED_TTL) { logLine(`Reused ${label} read ${Math.max(1, Math.round((Date.now() - hit.at) / 60000))} min ago`); return hit.value; }
    const value = await read();
    SHARED_READS.set(key, { at: Date.now(), value });
    return value;
  }
  // Reads run a few at a time: hundreds at once trips the store's rate limit and the whole open fails.
  async function mapLimit(items, size, fn) {
    const out = new Array(items.length); let i = 0;
    const worker = async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } };
    await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
    return out;
  }
  async function saveChunk(prefix, runId, items, i) { await S.store.set(`${prefix}__${runId}__${i}`, { kind: prefix, items: items.slice(i * CHUNK, (i + 1) * CHUNK) }); }
  async function loadChunks(prefix, runId, n) {
    const docs = await mapLimit(Array.from({ length: n }, (_, i) => i), 4, (i) => withRetry(() => S.store.get(`${prefix}__${runId}__${i}`)));
    const out = [];
    for (const d of docs) if (d && d.items) out.push(...d.items);
    return out;
  }

  // Live sequence statuses are small, so they're saved 200 people to a doc rather than CHUNK.
  const LIVE_PER = 200;
  async function saveLive(runId, entries) {
    const n = Math.ceil(entries.length / LIVE_PER);
    for (let i = 0; i < n; i++) await S.store.set(`lv__${runId}__${i}`, { kind: "lv", items: entries.slice(i * LIVE_PER, (i + 1) * LIVE_PER) });
    await trimTail(`lv__${runId}`, n);
    return n;
  }
  async function loadLive(runId, n) { return loadChunks("lv", runId, n); }
  const OUT_HERE = (st) => !!st && !["active", "paused"].includes(st);

  // Closing or reloading the page mid-write would stop it partway: ask first.
  window.addEventListener("beforeunload", (e) => {
    if (!S.applying && !(S.skip && S.skip.running)) return;
    e.preventDefault(); e.returnValue = "Sequence Control is still writing to Apollo.";
  });

  // ---------- boot ----------
  async function boot() {
    render();
    const claude = window.claude;
    const [mcp, db, user, perms] = claude && claude.use ? await Promise.all(["mcp", "db", "user", "permissions"].map((n) => claude.use(n))) : [null, null, null, null];
    S.mcp = mcp; S.perms = perms;
    if (db && user) {
      try { S.uid = await user.id(); } catch { S.uid = null; }
      if (S.uid) { S.store = dbStore(db, S.uid); S.persistent = true; } else S.store = memoryStore();
    } else S.store = memoryStore();
    if (!mcp) { loadDemo(); return; }
    try { const saved = await S.store.get("settings"); if (saved) S.cfg = mergeCfg(saved); } catch { /* first visit */ }
    try { const a = await S.store.get("actor"); if (a && a.name) S.actor = { id: a.id || null, name: a.name }; } catch { /* first visit */ }
    if (!S.actor) S.actorAsk = true;
    else if (S.actor.id && !(() => { try { return localStorage.getItem("ownerView"); } catch { return null; } })()) S.ownerView = S.actor.id;
    await refreshConnectors();
    await refreshRuns();
    render();
    setTimeout(() => storageAgent("on load"), 4000);
    // Ask for every source once, up front, so a run never stops to ask halfway through.
    if (S.perms && C.MANIFEST.some((m) => S.permStates[m.server] === "prompt")) await allowAll();
    loadSequences();
  }
  function mergeCfg(saved) {
    const c = { ...clone(D), ...saved, budgets: clone(D.budgets) };
    c.keywords = { ...clone(D.keywords), ...(saved.keywords || {}) };
    c.callSequences = { ...clone(D.callSequences), ...(saved.callSequences || {}) };
    c.allStages = { ...clone(D.allStages), ...(saved.allStages || {}) };
    // The Prompts list is set in code; a saved copy only wins when deliberately pinned.
    if (!saved.promptSequencesPinned) c.promptSequences = clone(D.promptSequences);
    return c;
  }
  function loadDemo() {
    S.demo = true;
    const demo = window.SH_DEMO.build();
    S.cfg.callSequences = demo.callSequences;
    S.data = { ...demo, companyFound: {} };
    S.sequences = demo.sequences;
    S.runs = [demo.meta];
    evaluate();
    S.view = "review";
    render();
  }
  async function refreshConnectors() {
    try {
      const res = await S.mcp.listTools();
      S.servers = {};
      for (const m of C.MANIFEST) {
        const s = (res.servers || []).find((x) => x.server === m.server);
        S.servers[m.server] = !s ? "missing" : s.authStatus === "needs_reauth" ? "reauth" : s.tools && s.tools.length ? "listed" : "missing";
      }
    } catch { S.servers = {}; }
    if (S.perms) {
      for (const m of C.MANIFEST) {
        try { S.permStates[m.server] = await S.perms.state(`mcp:${m.server}`); } catch { S.permStates[m.server] = "unavailable"; }
      }
    }
  }
  // Trellus has no connector of its own. Its AI summary and recording link are written into each
  // Apollo call note, so Trellus is live in this tool exactly when Apollo is.
  function trellusState() {
    const a = connState("Apollo.io");
    if (a.key === "ok") return { key: "ok", label: "Connected via Apollo", title: "Trellus summaries and recording links are read from Apollo call notes." };
    if (a.key === "demo") return { key: "demo", label: "Example data", title: "" };
    return { key: a.key, label: "Waiting on Apollo", title: "Trellus is read through Apollo call notes, so it works once Apollo is allowed." };
  }
  function connState(server) {
    if (S.demo) return { key: "demo", label: "Example data" };
    const listed = S.servers[server];
    const perm = S.permStates[server];
    if (listed === "missing") return { key: "bad", label: "Not connected", fix: "Add it in claude.ai Settings → Connectors." };
    if (listed === "reauth") return { key: "bad", label: "Reconnect needed", fix: "Reconnect it in claude.ai Settings → Connectors." };
    if (perm === "denied") return { key: "bad", label: "Turned off for this page", fix: "Use Manage permissions to turn it back on." };
    if (perm === "granted") return { key: "ok", label: "Allowed" };
    return { key: "ask", label: "Not allowed yet", fix: "Allow it so checks can use it." };
  }
  async function allowAll() {
    if (!S.perms) { S.toast = "This view can't ask for permissions. Open the page in claude.ai."; render(); return; }
    const names = C.MANIFEST.filter((m) => S.permStates[m.server] !== "granted").map((m) => `mcp:${m.server}`);
    try { await S.perms.request(names.length ? names : undefined); } catch { /* request never rejects on a "no" */ }
    await refreshConnectors(); render();
  }
  async function managePerms() {
    if (!S.perms) return;
    try { await S.perms.manage(); } catch { S.toast = "Open the artifact's Permissions menu in claude.ai to change this."; }
    await refreshConnectors(); render();
  }
  async function refreshRuns() {
    // A failed reload keeps the list you were looking at; a just-deleted check never reappears from a stale read.
    try { S.runs = (await withRetry(() => S.store.listRuns())).filter((r) => !S.storage.gone.has(r.id)).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "")); }
    catch (e) { if (!S.runs) S.runs = []; S.toast = S.toast || `Couldn't refresh Past checks (${(e && e.message) || e}).`; }
    S.runsLoaded = true;
    for (const id of [...S.storage.sel]) if (!S.runs.some((r) => r.id === id)) S.storage.sel.delete(id);
  }

  // ---------- storage agent ----------
  // Keeps the tool's database small without losing anything: it compresses every saved check that isn't
  // compressed yet, and deletes leftover chunks nothing reads. It runs on load, after each check, and when a
  // save fails because storage is full. Deleting a whole check stays your call (Delete on Past checks).
  const RUN_PREFIXES = ["p", "c", "co", "o", "lv", "cal", "dl"];
  const runDocIds = (r) => [...RUN_PREFIXES.flatMap((pf) => Array.from({ length: (r.chunks || {})[pf] || 0 }, (_, i) => `${pf}__${r.id}__${i}`)), `seq__${r.id}`, `dec__${r.id}`];
  const docBytes = (d) => (d ? JSON.stringify(d).length : 0);
  function storageLog(t) { S.storage.log = S.storage.log.concat(`${new Date().toLocaleTimeString()}  ${t}`).slice(-40); }
  const busyRun = (r) => isLive(r) || liveElsewhere(r) || (S.collector && S.runningData && S.runningData.meta.id === r.id);
  // The check open in Review can be saving at any moment (Check live status, Apply, Bring back), so the agent leaves it alone.
  const heldRun = (r) => busyRun(r) || !!(S.data && S.data.meta && S.data.meta.id === r.id);
  async function withRetry(fn) {
    for (let a = 0; ; a++) {
      try { return await fn(); }
      catch (e) { if (a < 3 && e && (e.code === "resource_exhausted" || e.code === "unavailable")) { await sleep(1500 * (a + 1) + Math.random() * 800); continue; } throw e; }
    }
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function compactRun(r0) {
    // Read the saved record fresh: the list on screen can be older than a save that just added chunks.
    const fresh = await withRetry(() => S.store.get(`run__${r0.id}`));
    if (!fresh || heldRun(r0)) return null;
    const r = { ...r0, chunks: fresh.chunks || {} };
    let before = 0, after = 0, packed = 0;
    await mapLimit(runDocIds(r), 3, async (id) => {
      if (S.storage.stop || S.storage.skip.has(r.id)) return;
      const raw = await withRetry(() => S.store.getRaw(id));
      if (!raw) return;
      const b = docBytes(raw); before += b;
      if (Array.isArray(raw.items)) {
        const z = await packDoc(raw);
        if (S.storage.skip.has(r.id)) return;
        if (z !== raw) { await withRetry(() => S.store.setRaw(id, z)); packed++; after += docBytes(z); return; }
      }
      after += b;
    });
    if (S.storage.stop || S.storage.skip.has(r.id) || heldRun(r)) return null;
    // Only past a known count. Read again, so a chunk saved while this ran is never taken for a leftover.
    const now = await withRetry(() => S.store.get(`run__${r.id}`));
    if (!now || heldRun(r)) return null;
    let orphans = 0;
    for (const pf of RUN_PREFIXES) {
      const n = (now.chunks || {})[pf];
      if (typeof n === "number") orphans += await trimTail(`${pf}__${r.id}`, n);
    }
    return { before, after, packed, orphans };
  }
  async function storageAgent(reason) {
    if (S.demo || !S.persistent || !S.store || !S.store.getRaw || S.storage.busy) return;
    const todo = S.runs.filter((r) => !heldRun(r) && !S.storage.skip.has(r.id) && r.status !== "running" && !(r.packed && r.packed.v === 1));
    if (!todo.length) { if (reason === "quota") { S.storage.quota = "Every saved check is already compressed. Delete older checks you no longer need on Past checks to free more space."; render(); } return; }
    S.storage.busy = { done: 0, total: todo.length, reason }; S.storage.stop = false;
    storageLog(`Compressing ${plural(todo.length, "saved check")} (${reason})`);
    render();
    let freed = 0, orph = 0;
    for (const r of todo) {
      if (S.storage.stop) break;
      try {
        const res = await compactRun(r);
        if (!res) { if (S.storage.stop) break; S.storage.busy.done += 1; continue; }
        const meta = await S.store.get(`run__${r.id}`);
        if (meta && !S.storage.skip.has(r.id) && !heldRun(r)) { meta.packed = { v: 1, at: new Date().toISOString(), before: res.before, after: res.after }; await withRetry(() => S.store.set(`run__${r.id}`, meta)); }
        freed += Math.max(0, res.before - res.after); orph += res.orphans;
        storageLog(`${r.targetName}: ${mb(res.before)} → ${mb(res.after)}${res.orphans ? `, ${res.orphans} leftover chunks removed` : ""}`);
      } catch (e) { storageLog(`${r.targetName}: couldn't compress (${(e && e.message) || e})`); }
      S.storage.busy.done += 1; render();
    }
    const stopped = S.storage.stop;
    S.storage.busy = null; S.storage.stop = false;
    storageLog(stopped ? "Stopped. Already compressed checks stay compressed." : `Done. Freed about ${mb(freed)}${orph ? ` and ${orph} leftover chunks` : ""}.`);
    if (reason === "quota") S.storage.quota = stopped ? "Compression stopped before it finished." : `Freed about ${mb(freed)}. Press Resume on the check to carry on.`;
    await refreshRuns(); render();
  }
  const mb = (b) => b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
  // Deletes every document a check saved, a few at a time, with progress. The run record goes last, so an
  // interrupted delete can simply be pressed again.
  // A piece that still won't delete after retries keeps the run record, so nothing is left behind unindexed:
  // the check stays on the list and pressing Delete again finishes the job.
  async function purgeRun(r) {
    S.storage.skip.add(r.id);
    const ids = runDocIds(r);
    S.storage.deleting = { id: r.id, done: 0, total: ids.length + 1 }; render();
    let failed = 0;
    await mapLimit(ids, 4, async (id) => {
      try { await withRetry(() => S.store.del(id)); } catch { failed++; }
      S.storage.deleting.done++; if (S.storage.deleting.done % 10 === 0) render();
    });
    for (const pf of RUN_PREFIXES) { try { await trimTail(`${pf}__${r.id}`, (r.chunks || {})[pf] || 0); } catch { failed++; } }
    if (failed) { S.storage.deleting = null; throw new Error(`${plural(failed, "saved piece")} couldn't be removed yet`); }
    await withRetry(() => S.store.del(`run__${r.id}`));
    S.storage.gone.add(r.id);
    S.storage.deleting = null;
  }
  async function loadSequences() {
    if (S.seqLoading || S.demo || !S.mcp) return;
    S.seqLoading = true; render();
    const col = new C.Collector({ mcp: S.mcp, store: S.store, cfg: S.cfg });
    const before = S.sequences ? new Set(Object.keys(S.sequences)) : null;
    try {
      await col.loadBudget(); S.sequences = await C.listSequences(col); S.seqLoadedAt = Date.now();
      try { S.owners = { ...S.owners, ...(await C.listUsers(col)) }; } catch { /* names are a nicety; ids still group */ }
      await col.saveBudget();
      if (before) {
        const fresh = Object.values(S.sequences).filter((s) => !before.has(s.id) && !s.archived);
        S.toast = fresh.length ? `${plural(fresh.length, "new sequence")} from Apollo: ${fresh.map((s) => s.name).join(", ")}.` : "Sequences are up to date with Apollo.";
      }
    } catch (e) { S.toast = `Couldn't load your Apollo sequences: ${e.message}`; }
    S.seqLoading = false; render();
  }
  // ----- whose sequences are shown -----
  const ownerName = (id) => (S.owners[id] || "").trim() || "Unknown owner";
  const firstName = (id) => ownerName(id).split(" ")[0];
  // The people who use this tool (Settings → team). Matched to Apollo users by name for their ids.
  function team() {
    return (S.cfg.team || []).map((name) => {
      const n = name.trim().toLowerCase();
      const hit = Object.entries(S.owners).find(([, v]) => (v || "").trim().toLowerCase() === n) || Object.entries(S.owners).find(([, v]) => (v || "").toLowerCase().split(" ")[0] === n.split(" ")[0]);
      return { id: hit ? hit[0] : `name:${name}`, name: hit ? hit[1] : name };
    });
  }
  function ownerChoices() {
    const n = {};
    for (const s of Object.values(S.sequences || {})) if (!s.archived && s.owner) n[s.owner] = (n[s.owner] || 0) + 1;
    return team().map((t) => ({ id: t.id, count: n[t.id] || 0 }));
  }
  // Whose sequences show: one person, or "team" (both). An id that owns nothing here falls back to the team.
  function seqInView(sid) {
    const s = S.sequences && S.sequences[sid];
    if (!s) return true;
    const ids = team().map((t) => t.id);
    const owns = (id) => Object.values(S.sequences).some((x) => x.owner === id && !x.archived);
    if (S.ownerView !== "team" && S.ownerView !== "all" && owns(S.ownerView)) return s.owner === S.ownerView;
    return !ids.some(owns) || ids.includes(s.owner);
  }
  function viewSeqs() {
    const all = S.sequences ? Object.values(S.sequences).filter((s) => !s.archived && seqInView(s.id)) : [];
    return all.sort((a, b) => a.name.localeCompare(b.name));
  }
  function ownerSwitch() {
    const ch = ownerChoices().filter((o) => o.count);
    if (!ch.length) return "";
    const mine = S.actor && S.actor.id;
    const tn = Object.fromEntries(team().map((t) => [t.id, t.name.split(" ")[0]]));
    const label = (id) => (id === mine ? `Mine (${tn[id]})` : `${tn[id]}'s`);
    const sel = ch.some((o) => o.id === S.ownerView) ? S.ownerView : "team";
    return `<label class="owner-pick"><span>Show</span><select class="input sm" data-act="owner-view" aria-label="Whose sequences to show">${ch.map((o) => `<option value="${esc(o.id)}" ${sel === o.id ? "selected" : ""}>${esc(label(o.id))} · ${o.count}</option>`).join("")}${ch.length > 1 ? `<option value="team" ${sel === "team" ? "selected" : ""}>Both</option>` : ""}</select></label>`;
  }
  function actorPicker() {
    const people = team();
    return `<div class="scrim"></div><div class="confirm actor-pick" role="dialog" aria-modal="true" aria-label="Who is using Sequence Control"><h2>Who's using Sequence Control?</h2>
      <p class="muted">Every check and every change to Apollo is saved to History under this name. You can switch at the bottom left.</p>
      <div class="actor-btns">${people.map((p) => `<button class="btn lg" data-act="set-actor" data-id="${esc(p.id)}" data-name="${esc(p.name)}">${esc(p.name)}</button>`).join("")}</div>
      ${S.actor ? `<div class="card-foot"><button class="btn ghost" data-act="actor-cancel">Cancel</button></div>` : ""}</div>`;
  }
  async function setActor(id, name) {
    S.actor = { id: id || null, name };
    S.actorAsk = false;
    if (id) { S.ownerView = id; try { localStorage.setItem("ownerView", id); } catch { /* preference only */ } }
    try { await S.store.set("actor", { kind: "actor", id: id || null, name, at: Date.now() }); } catch { /* still used for this visit */ }
    render();
  }
  function seqRefresh() {
    const ago = S.seqLoadedAt ? Math.round((Date.now() - S.seqLoadedAt) / 60000) : null;
    const when = ago == null ? "" : ago < 1 ? " Last read just now." : ` Last read ${ago} min ago.`;
    return `<button class="btn sm ghost seq-refresh" data-act="load-seqs" ${S.seqLoading ? "disabled" : ""} title="Pick up sequences created in Apollo since this list was read.${when}">${S.seqLoading ? "Refreshing…" : "↻ Refresh"}</button>`;
  }

  // ----- history: every write this tool makes, kept across checks -----
  const HIST_PER = 400, HIST_MAX = 6000;
  // One load at a time: two writes finishing together share it, so neither overwrites the other's history.
  let histLoading = null;
  function loadHistory() {
    if (S.history || S.demo || !S.store) { if (!S.history) S.history = []; return Promise.resolve(); }
    if (!histLoading) histLoading = loadHistoryNow().finally(() => { histLoading = null; });
    return histLoading;
  }
  async function loadHistoryNow() {
    let items = [];
    try { const m = await S.store.get("histmeta"); if (m && m.n) items = await loadList("hist", m.n); } catch { /* first visit */ }
    // Writes made before history existed live only in each check's own log; fold them in once.
    const seen = new Set(items.map((h) => `${h.at}|${h.contactId}|${h.action}`));
    for (const r of S.runs || []) {
      try {
        const dec = await S.store.get(`dec__${r.id}`);
        for (const l of await loadDecLog(r.id, dec)) {
          const k = `${l.at}|${l.contactId}|${l.action}`;
          if (seen.has(k)) continue; seen.add(k);
          items.push({ at: l.at, name: l.name, contactId: l.contactId, action: l.action, ok: l.ok, msg: l.msg || "", reason: l.reason || "", sent: l.sent || "", sequenceId: r.targetId, sequenceName: r.targetName, runId: r.id, via: "Apply" });
        }
      } catch { /* skip that check */ }
    }
    S.history = items.sort((a, b) => (b.at || "").localeCompare(a.at || ""));
  }
  // History writes go one after another, so two runs finishing together can't save over each other.
  let histQueue = Promise.resolve();
  function recordHistory(entries) {
    const run = histQueue.then(() => recordHistoryNow(entries));
    histQueue = run.catch(() => {});
    return run;
  }
  async function recordHistoryNow(entries) {
    if (!entries.length || S.demo || !S.store) return;
    const by = S.actor ? S.actor.name : "";
    entries = entries.map((e) => ({ ...e, by: e.by || by, viewer: S.uid || null }));
    await loadHistory();
    // The same write can already be here, folded in from the check's own log: keep this fuller copy, once.
    const key = (h) => `${h.at}|${h.contactId}|${h.action}`, fresh = new Set(entries.map(key));
    S.history = entries.concat(S.history.filter((h) => !fresh.has(key(h)))).slice(0, HIST_MAX);
    try { const n = await saveList("hist", S.history, HIST_PER); await S.store.set("histmeta", { kind: "histmeta", n, at: Date.now() }); }
    catch (e) { S.toast = `Written to Apollo, but the history couldn't be saved: ${e.message}`; }
  }
  const guessProduct = C.guessProduct;
  // Saves a growing write log to History as it goes, not only at the end. Calls overlap safely: entries
  // logged while a save is in flight go out in the next one, so a reload loses at most the newest few.
  function historyFlusher(log, start, toHist) {
    let flushed = start, flushing = null;
    const flush = () => {
      if (flushing) return flushing;
      flushing = (async () => {
        while (flushed < log.length) { const fresh = log.slice(flushed); flushed = log.length; await recordHistory(fresh.map(toHist)); }
      })().catch(() => {}).finally(() => { flushing = null; if (flushed < log.length) flush(); });
      return flushing;
    };
    // Waits for everything logged so far to be saved.
    flush.all = async () => { while (flushing || flushed < log.length) await flush(); };
    return flush;
  }
  // The product a sequence is aimed at: what you set for it, else a guess from its name.
  const productFor = (seq) => (seq && (S.cfg.seqProducts || {})[seq.id]) || (seq ? guessProduct(seq.name) : "");
  const PRODUCT_LABEL = { dynamics: "Dynamics 365", m365: "M365 / Azure", both: "Dynamics 365 + M365 / Azure" };
  const productLabel = (p) => PRODUCT_LABEL[p] || "No product set";
  // Tick or untick one product. At least one stays on.
  function toggleProduct(cur, v) {
    const on = new Set(R.productsOf(cur));
    if (on.has(v)) { if (on.size > 1) on.delete(v); } else on.add(v);
    return on.size === 2 ? "both" : [...on][0] || "";
  }
  function productChips(product, act, extra = "", disabled = false) {
    const on = new Set(R.productsOf(product));
    return `<div class="chips" role="group" aria-label="Product">${[["dynamics", "Dynamics 365"], ["m365", "M365 / Azure"]].map(([v, l]) => `<button class="chip-btn ${on.has(v) ? "on" : ""}" data-act="${act}" data-v="${v}" ${extra} aria-pressed="${on.has(v)}" ${disabled ? "disabled" : ""}>${on.has(v) ? "✓ " : ""}${l}</button>`).join("")}</div>`;
  }
  function rememberProduct(seqId, product) {
    if (!seqId || !product) return;
    S.cfg.seqProducts = { ...(S.cfg.seqProducts || {}), [seqId]: product };
    cfgChanged({ reeval: false });
  }
  const EMAIL_TYPES = new Set(["auto_email", "manual_email"]);
  // Live call sequences for a product: the ones picked in Settings, or else every active, unarchived
  // sequence with a call step whose name matches the product (never the sequence being checked).
  const hasCallStep = (seq) => (seq.steps || []).some((s) => /call/i.test(s.type || ""));
  // Each product on its own: the ones you picked in Settings, else found automatically. With both, the two lists are combined,
  // so a product with nothing picked still gets its automatic call sequences.
  function callSequencesFor(product, targetId) {
    const ids = new Set(); let auto = false; const byProduct = {};
    for (const p of R.productsOf(product)) {
      let list = (S.cfg.callSequences[p] || []).filter((id) => id !== targetId), a = false;
      if (!list.length) { list = Object.values(S.sequences || {}).filter((s) => s.id !== targetId && s.active && !s.archived && hasCallStep(s) && R.productsOf(productFor(s)).includes(p)).map((s) => s.id); a = list.length > 0; }
      byProduct[p] = { ids: list, auto: a }; auto = auto || a; list.forEach((id) => ids.add(id));
    }
    return { ids: [...ids], auto, byProduct };
  }
  const isEmailOnly = (seq) => seq && seq.steps && seq.steps.length > 0 && seq.steps.every((s) => EMAIL_TYPES.has(s.type));
  const seqName = (id) => (S.sequences && S.sequences[id] ? S.sequences[id].name : (S.data && S.data.sequences && S.data.sequences[id] ? S.data.sequences[id].name : id));

  // Settings changes save shortly after, and re-check the open run right away.
  let saveTimer = null;
  function cfgChanged({ reeval = true } = {}) {
    if (reeval && S.result) { for (const [k, v] of Object.entries(S.decisions)) if (v.auto) delete S.decisions[k]; evaluate(); }
    if (S.demo) { render(); return; }
    clearTimeout(saveTimer);
    S.saved = "Saving…";
    saveTimer = setTimeout(async () => {
      try { const c = clone(S.cfg); delete c.budgets; await S.store.set("settings", c); S.saved = "Saved"; }
      catch (e) { S.saved = ""; S.toast = `Couldn't save settings: ${e.message}`; }
      renderSaved();
    }, 500);
    render();
  }

  // ---------- saved across checks: bulk reads (6 hours) and each person's call result ----------
  const BULK_TTL = 3600000; // replies and bounces from the last hour must not be missed
  async function saveList(prefix, items, per) {
    const n = Math.ceil(items.length / per);
    for (let i = 0; i < n; i++) await S.store.set(`${prefix}__${i}`, { kind: prefix, items: items.slice(i * per, (i + 1) * per) });
    await trimTail(prefix, n);
    return n;
  }
  async function loadList(prefix, n) {
    const out = [];
    for (let i = 0; i < n; i++) { const doc = await S.store.get(`${prefix}__${i}`); if (doc && doc.items) out.push(...doc.items); }
    return out;
  }
  async function loadCallCache() {
    if (S.callCache) return S.callCache;
    const meta = await S.store.get("callcache");
    const items = meta ? await loadList("cc", meta.n || 0) : [];
    S.callCache = new Map(items.map((x) => [x.id, x]));
    return S.callCache;
  }
  async function saveCallCache(fresh) {
    if (!fresh || !fresh.size) return;
    const cache = await loadCallCache();
    for (const [id, v] of fresh) cache.set(id, { ...(cache.get(id) || {}), ...v, id });
    fresh.clear();
    // Keep the most recent 3,000 people so the saved data stays small.
    const items = [...cache.values()].sort((x, y) => (y.at || 0) - (x.at || 0)).slice(0, 3000);
    const n = await saveList("cc", items, 80);
    await S.store.set("callcache", { kind: "callcache", n, at: Date.now() });
  }

  // Apollo's hourly limit: remember when it resets so the waiting people are rechecked then.
  function noteWait(meta, e) { meta.recheckAt = new Date(Math.max(R.toMs(meta.recheckAt) || 0, e.resumeAt)).toISOString(); }

  // ---------- bulk reads shared by every person and company in a check ----------
  async function readBulk(col, d, markDown) {
    const saved = await S.store.get("bulkcache");
    if (saved && Date.now() - (saved.at || 0) < BULK_TTL) {
      d.bulkCalls = C.bulkCallsFromItems(await loadList("bulkc", saved.nCalls || 0));
      d.flags = new Map();
      for (const it of await loadList("bulkf", saved.nFlags || 0)) { if (!d.flags.has(it.cid)) d.flags.set(it.cid, []); d.flags.get(it.cid).push(it.email); }
      d.bulkRead = true; d.meta.bulkMissing = false;
      logLine(`Using call summaries and email replies read ${Math.round((Date.now() - saved.at) / 60000)} min ago`);
      return;
    }
    const lbl1 = "Reading Apollo calls where someone was reached (dispositions and Trellus summaries)";
    let okCalls = false, okFlags = false;
    try { setProgress(lbl1, 0, 1); d.bulkCalls = await C.bulkCalls(col, S.cfg, (n) => setProgress(lbl1, n, n)); okCalls = true; }
    catch (e) {
      if (e instanceof C.Stopped) throw e;
      if (e instanceof C.BudgetHit) { noteWait(d.meta, e); logLine(`Call summaries wait for Apollo's hourly limit; everything else carries on`); }
      else if (!markDown(e)) logLine(`Call summaries couldn't be read in bulk: ${e.message}`);
    }
    const lbl2 = "Reading email replies, bounces and unsubscribes across your sequences";
    try { setProgress(lbl2, 0, 1); d.flags = await C.bulkMessageFlags(col, Object.keys(d.sequences || {}), (n) => setProgress(lbl2, n, n)); okFlags = true; }
    catch (e) {
      if (e instanceof C.Stopped) throw e;
      if (e instanceof C.BudgetHit) { noteWait(d.meta, e); logLine(`Email replies wait for Apollo's hourly limit; everything else carries on`); }
      else if (!markDown(e)) logLine(`Email replies couldn't be read in bulk: ${e.message}`);
    }
    d.bulkRead = true;
    d.meta.bulkMissing = !(okCalls && okFlags);
    if (okCalls && okFlags) {
      try {
        const nCalls = await saveList("bulkc", d.bulkCalls.items || [], 50);
        const fl = []; for (const [cid, arr] of d.flags) for (const email of arr) fl.push({ cid, email });
        const nFlags = await saveList("bulkf", fl, 200);
        await S.store.set("bulkcache", { kind: "bulkcache", at: Date.now(), nCalls, nFlags });
      } catch (e) { logLine(`Couldn't save the bulk reads for reuse: ${e.message}`); }
    }
  }

  // ---------- run pipeline ----------
  async function startRun() {
    // Starting the picked sequence removes it from the queue if it was waiting there.
    S.queue = S.queue.filter((q) => q.seqId !== S.newRun.seqId);
    const seq = S.sequences && S.sequences[S.newRun.seqId];
    if (!seq || S.starting || S.collector) return;
    S.starting = true; render();
    try { await startRunInner(seq); } finally { S.starting = false; render(); }
  }
  // background: start without replacing the check on screen (the next sequence checks while you review).
  async function startRunInner(seq, nr = S.newRun, background = false) {
    if (S.applying && !background) { S.toast = WRITING_WAIT; render(); return; }
    if (!(await S.store.lease(`start__${seq.id}`, TAB_ID, 15000))) { S.toast = "A check of this sequence is starting in another tab or window."; return; }
    await refreshRuns();
    if (S.runs.some((r) => r.targetId === seq.id && liveElsewhere(r))) { S.toast = "A check of this sequence is already running in another tab or window."; render(); return; }
    if (S.perms && C.MANIFEST.some((m) => S.permStates[m.server] === "prompt")) await allowAll();
    const product = nr.product || productFor(seq);
    const id = `${Date.now().toString(36)}`;
    const meta = {
      kind: "run", id, createdAt: new Date().toISOString(), targetId: seq.id, targetName: seq.name,
      product, targetEmailOnly: isEmailOnly(seq), targetEverSent: (seq.delivered || 0) > 0,
      phase: "sequences", cursor: 0, status: "running", notChecked: [], counts: {}, chunks: {},
      callSequences: callSequencesFor(product, seq.id).ids, by: S.actor ? S.actor.name : "",
      // Only people sitting on these step numbers are checked. null = every step.
      steps: (nr.steps || []).length ? [...nr.steps].sort((a, b) => a - b) : null,
      // Only people added to the sequence in this batch are checked. null = everyone.
      batch: nr.batch && nr.batch.seqId === seq.id ? nr.batch : null,
      // Checks started together (several sequences picked at once) share a group, so Review can switch between them.
      groupId: nr.groupId || null,
    };
    await S.store.set(`run__${id}`, meta);
    const nd = { meta, sequences: S.sequences, people: [], colleagues: [], companyFound: {} };
    RUN_CACHE.set(id, { data: nd, decisions: {}, actionLog: [] });
    if (!background) { S.data = nd; S.result = null; S.decisions = {}; S.actionLog = []; S.selected.clear(); S.selAcross = false; }
    S.progress = null;
    await refreshRuns();
    runPipeline(nd);
  }
  // Opened checks stay in memory, so switching between sequences (group tabs, Past checks) is instant
  // after the first open. Entries hold the live objects, so edits made while viewing are kept.
  const RUN_CACHE = new Map();
  // Opened checks stay in memory so switching is instant, but only the last few: each can be thousands of people.
  function trimRunCache() {
    const keep = new Set([S.data && S.data.meta && S.data.meta.id, S.runningData && S.runningData.meta.id].filter(Boolean));
    for (const k of [...RUN_CACHE.keys()]) { if (RUN_CACHE.size <= 5) break; if (!keep.has(k)) RUN_CACHE.delete(k); }
  }
  function cacheCurrent() {
    if (S.data && S.data.meta && !S.demo) RUN_CACHE.set(S.data.meta.id, { data: S.data, decisions: S.decisions, actionLog: S.actionLog });
  }
  async function loadRun(id) {
    const hit = RUN_CACHE.get(id);
    if (hit) { RUN_CACHE.delete(id); RUN_CACHE.set(id, hit); return hit; }
    const meta = await withRetry(() => S.store.get(`run__${id}`));
    if (!meta) return null;
    const ch = meta.chunks || {};
    const [seqDoc, people, colleagues, coItems, alreadyOut, liveItems, dec] = await Promise.all([
      withRetry(() => S.store.get(`seq__${id}`)), loadChunks("p", id, ch.p || 0), loadChunks("c", id, ch.c || 0), loadChunks("co", id, ch.co || 0),
      loadChunks("o", id, ch.o || 0), loadLive(id, ch.lv || 0), withRetry(() => S.store.get(`dec__${id}`)),
    ]);
    const companyFound = {};
    for (const it of coItems) if (it) companyFound[it.id] = it.found;
    const entry = {
      data: { meta, sequences: (seqDoc && seqDoc.sequences) || S.sequences || {}, people, colleagues, companyFound, alreadyOut, live: liveItems.length ? Object.fromEntries(liveItems) : null },
      decisions: (dec && dec.decisions) || {}, actionLog: await loadDecLog(id, dec),
    };
    // Only finished checks are kept: a running one changes underneath.
    if (meta.status === "done") { RUN_CACHE.set(id, entry); trimRunCache(); }
    return entry;
  }
  // Load the other finished checks in a group quietly, so their tabs open at once.
  function prefetchGroup(meta) {
    if (!meta || !meta.groupId || S.demo) return;
    const ids = S.runs.filter((r) => r.groupId === meta.groupId && r.id !== meta.id && r.status === "done" && !RUN_CACHE.has(r.id)).map((r) => r.id);
    (async () => { for (const id of ids) { try { await loadRun(id); } catch { /* opened normally later */ } } })();
  }
  const WRITING_WAIT = "Writing to Apollo for this check. Open another check once it finishes.";
  async function openRun(id) {
    if (S.data && S.data.meta && S.data.meta.id === id && S.view === "review" && S.result) return;
    // A write in progress records into the open check: it stays open until the write ends.
    if (S.applying && !(S.data && S.data.meta && S.data.meta.id === id)) { S.toast = WRITING_WAIT; render(); return; }
    cacheCurrent();
    // The check running right now is opened as the live object the pipeline is filling in.
    const live = S.runningData && S.runningData.meta.id === id ? RUN_CACHE.get(id) || { data: S.runningData, decisions: {}, actionLog: [] } : null;
    if (!live && !RUN_CACHE.has(id)) { const r = S.runs.find((x) => x.id === id); S.opening = { id, name: r ? r.targetName : "" }; render(); }
    let entry;
    try { entry = live || (await loadRun(id)); }
    catch (e) { S.toast = `Couldn't open this check: ${(e && e.message) || e}. Try Open again.`; entry = null; }
    finally { S.opening = null; }
    if (!entry) { if (!S.toast) S.toast = "That check is no longer saved."; render(); return; }
    const meta = entry.data.meta;
    if (S.readyNext === id) S.readyNext = null;
    S.data = entry.data; S.decisions = entry.decisions; S.actionLog = entry.actionLog;
    S.selected.clear(); S.selAcross = false; S.result = null;
    if (!S.collector) S.progress = null;
    if (meta.status === "done") { evaluate(); saveBucketCounts(); S.view = "review"; } else S.view = "check";
    scheduleAutoResume();
    scheduleRecheck();
    render();
    prefetchGroup(meta);
  }

  function setProgress(label, done, total) { S.progress = { ...(S.progress || {}), label, done, total, waiting: null, stepAt: (S.progress && S.progress.label === label) ? S.progress.stepAt : Date.now() }; renderProgress(); }
  setInterval(() => {
    if (!S.collector) return;
    renderProgress();
    const el = $("#next-strip"); if (el) el.outerHTML = nextStrip();
  }, 5000);
  const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`; };
  function startEta(from) { S.eta = { t0: Date.now(), from }; }
  function etaText(p) {
    if (!S.eta || !p.total || p.done <= S.eta.from) return "";
    const rate = (p.done - S.eta.from) / (Date.now() - S.eta.t0);
    if (!rate) return "";
    const mins = Math.ceil((p.total - p.done) / rate / 60000);
    return mins <= 1 ? "about a minute left" : `about ${mins} minutes left`;
  }
  function logLine(t) {
    S.progress = S.progress || { log: [] };
    S.progress.log = (S.progress.log || []).concat(`${new Date().toLocaleTimeString()}  ${t}`).slice(-80);
    renderProgress();
  }
  const companiesOf = (people) => C.companiesOf(people, S.cfg);

  async function runPipeline(d = S.data) {
    const meta = d.meta;
    // One tab at a time per check: a second tab running the same check doubles every call and
    // gets both throttled.
    const holder = TAB_ID;
    if (!(await S.store.lease(`lock__${meta.id}`, holder, 90000)) || !(await S.store.lease(`seqlock__${meta.targetId}`, holder, 90000))) {
      S.toast = "This check is already running in another tab or window. Close the other one, or wait for it to finish.";
      render(); return;
    }
    const col = new C.Collector({ mcp: S.mcp, store: S.store, cfg: S.cfg });
    col.onWait = (t) => { logLine(t); S.progress = { ...(S.progress || {}), waiting: t, waitingAt: Date.now() }; renderProgress(); };
    S.collector = col; S.runningData = d;
    const beat = setInterval(() => { S.store.lease(`lock__${meta.id}`, holder, 90000); S.store.lease(`seqlock__${meta.targetId}`, holder, 90000); meta.heartbeat = Date.now(); S.store.set(`run__${meta.id}`, meta).catch(() => {}); }, 30000);
    meta.heartbeat = Date.now();
    S.progress = { label: "Starting", done: 0, total: 1, log: [] };
    meta.status = "running"; meta.resumeAt = null; meta.error = null;
    render();
    await col.loadBudget();
    const markDown = (e) => {
      if (!(e instanceof C.SourceDown)) return false;
      if (!meta.notChecked.some((x) => x.source === e.source)) { meta.notChecked.push({ source: e.source, reason: e.message }); logLine(`Not checked: ${e.message}`); }
      return true;
    };
    try {
      if (meta.phase === "sequences") {
        setProgress("Reading your Apollo sequences", 0, 1);
        d.sequences = await C.listSequences(col);
        await S.store.set(`seq__${meta.id}`, { kind: "seq", sequences: d.sequences });
        meta.phase = "snapshot"; await S.store.set(`run__${meta.id}`, meta);
      }
      if (meta.phase === "snapshot") {
        const label = `Reading everyone in “${meta.targetName}”`;
        setProgress(label, 0, 1);
        const people = await C.sequenceContacts(col, meta.targetId, (n, t) => setProgress(label, n, t));
        for (const p of people) {
          const st = p.enrollments.find((e) => e.sequenceId === meta.targetId) || {};
          p.targetContactId = p.apolloId; p.targetMailbox = st.mailbox || null; p.targetStatus = st.status || ""; p.addedAt = st.addedAt || null;
          p.targetStep = st.step ?? null;
          p.targetReason = st.reason || ""; p.targetFinishedAt = st.finishedAt || null;
        }
        // Anyone already finished, failed or removed in this sequence is out of it already: nothing to clean.
        const live = people.filter((p) => !p.targetStatus || ["active", "paused"].includes(p.targetStatus));
        meta.counts.alreadyOut = people.length - live.length;
        // Keep who was already out and Apollo's own reason, so Review can show why instead of just a count.
        const out = people.filter((p) => !live.includes(p)).map((p) => ({ name: p.name, company: p.company, email: p.email, link: p.link, status: p.targetStatus, reason: p.targetReason, at: p.targetFinishedAt, step: p.targetStep,
          contactId: p.apolloId || null, mailbox: p.targetMailbox || null, lastActivity: p.lastActivity || null, unsubscribed: !!p.unsubscribed }));
        d.alreadyOut = out;
        meta.chunks.o = out.length ? await saveChunks("o", meta.id, out) : 0;
        if (meta.counts.alreadyOut) logLine(`${plural(meta.counts.alreadyOut, "contact")} already finished or out of the sequence, not checked again`);
        people.length = 0; people.push(...live);
        if (meta.batch) {
          // Batch filter: only people added in the confirmed batch, before any per-person lookup.
          const inB = people.filter((p) => R.inBatch(p.addedAt, meta.batch));
          meta.counts.otherBatches = people.length - inB.length;
          logLine(`Checking the batch added ${batchWhen(meta.batch)}: ${plural(inB.length, "contact")} still active or paused${meta.counts.otherBatches ? `, ${meta.counts.otherBatches} added at other times skipped` : ""}`);
          people.length = 0; people.push(...inB);
        }
        if (meta.steps && meta.steps.length) {
          // Step filter: skip everyone on other steps before any per-person or per-company lookup runs.
          const want = new Set(meta.steps.map(Number));
          const onStep = people.filter((p) => p.targetStep != null && want.has(Number(p.targetStep)));
          meta.counts.otherSteps = people.length - onStep.length;
          if (meta.counts.otherSteps) logLine(`${plural(meta.counts.otherSteps, "contact")} on other steps, skipped (checking ${stepsText(meta.steps)} only)`);
          people.length = 0; people.push(...onStep);
        }
        d.people = people;
        meta.counts.people = people.length;
        meta.snapshotAt = new Date().toISOString();
        meta.chunks.p = await saveChunks("p", meta.id, people);
        meta.phase = "colleagues"; await S.store.set(`run__${meta.id}`, meta);
        logLine(`${plural(people.length, "contact")} in the sequence`);
      }
      if (meta.phase === "colleagues") {
        const all = [];
        for (const sid of (meta.callSequences || []).filter((x) => x !== meta.targetId)) {
          const label = `Reading the call sequence “${seqName(sid)}”`;
          setProgress(label, 0, 1);
          const ppl = await shared(`roster:${sid}`, () => C.sequenceContacts(col, sid, (n, t) => setProgress(label, n, t)), `the call sequence “${seqName(sid)}”`);
          all.push(...ppl.map((p) => ({ ...p, customText: "" })));
        }
        d.colleagues = all;
        meta.chunks.c = await saveChunks("c", meta.id, all);
        meta.phase = "bulk"; meta.cursor = 0; await S.store.set(`run__${meta.id}`, meta);
        if (!(meta.callSequences || []).length) logLine("No live call sequence picked for this product, so rules 13 and 14 were skipped");
      }
      if (meta.bulkMissing) d.bulkRead = false;
      if (meta.phase === "bulk" || (meta.phase === "people" && !d.bulkRead)) {
        // Read once, then every person's check looks things up here instead of asking Apollo again.
        await readBulk(col, d, markDown);
        if (meta.phase === "bulk") { meta.phase = "people"; meta.cursor = 0; await S.store.set(`run__${meta.id}`, meta); }
      }
      if (meta.phase === "people") {
        const ppl = d.people;
        const callCacheOut = new Map();
        // Saved call results are only trusted while the snapshot (which carries each person's last activity) is fresh.
        const snapFresh = meta.snapshotAt && Date.now() - R.toMs(meta.snapshotAt) < 3600000;
        const personOpts = { fast: true, dupLookup: ppl.length <= (S.cfg.dupLookupMax ?? 150), notes: d.bulkCalls && d.bulkCalls.byContact, flags: d.flags, callCache: snapFresh ? await loadCallCache() : new Map(), callCacheOut, dupCache: await loadCallCache(), dupReuseMs: (S.cfg.dupReuseDays ?? 7) * 86400000 };
        d.callCacheOut = callCacheOut;
        // HubSpot contacts for everyone left to check, 100 to a search. If that fails, each person is searched on their own.
        let hsPre = null;
        const hsTodo = C.peopleLeft(ppl.length, meta.retryList, meta.cursor).map((k) => ppl[k] && ppl[k].email).filter(Boolean);
        try { if (hsTodo.length) hsPre = await C.hubspotContactsByEmail(col, hsTodo); }
        catch (e) { if (e instanceof C.Stopped) throw e; hsPre = null; }
        const checkPerson = async (p) => {
          p.sourceChecks = p.sourceChecks || {};
          // Every pass starts from the snapshot, so a retry or resume never stacks deals or flags twice.
          if (!p._base) p._base = clone({ enrollments: p.enrollments || [], deals: p.deals || [], customText: p.customText || "", unsubscribed: !!p.unsubscribed, callOptedOut: !!p.callOptedOut, stageId: p.stageId || null });
          Object.assign(p, clone(p._base), { clientFlags: [] });
          // Apollo and HubSpot for one person run side by side.
          await Promise.all([
            C.apolloPerson(col, p, personOpts).then(() => {
              // Replies, bounces and call summaries come from the bulk read; if it couldn't happen, this person isn't fully checked yet.
              p.sourceChecks.Apollo = meta.bulkMissing
                ? { state: "error", pending: true, reason: "Email replies and call summaries waiting for Apollo's hourly limit" }
                : { state: "checked" };
            }, (e) => {
              if (e instanceof C.Stopped) throw e;
              if (e instanceof C.BudgetHit) { noteWait(meta, e); p.sourceChecks.Apollo = { state: "error", pending: true, reason: `Apollo check waiting for its hourly limit (resets ${new Date(e.resumeAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })})` }; return; }
              if (!markDown(e)) p.sourceChecks.Apollo = { state: "error", reason: e.message };
            }),
            C.hubspotPerson(col, p, hsPre).then(() => { p.sourceChecks["HubSpot contact"] = { state: "checked" }; }, (e) => { if (e instanceof C.BudgetHit || e instanceof C.Stopped) throw e; if (!markDown(e)) p.sourceChecks["HubSpot contact"] = { state: "error", reason: e.message }; }),
          ]);
        };
        // A recheck pass only revisits people whose Apollo or HubSpot lookup failed.
        const order = meta.retryList || ppl.map((_, k) => k);
        const label = meta.retryList ? "Rechecking people Apollo couldn't reach" : "Checking each person";
        startEta(meta.cursor);
        setProgress(label, meta.cursor, order.length);
        const dirtyP = new Set();
        await runPool(order, meta.cursor, PARALLEL, (k) => checkPerson(ppl[k]), {
          onDone: (k, j, n) => { dirtyP.add(Math.floor(k / CHUNK)); setProgress(label, n, order.length); },
          checkpoint: async (cursor) => {
            const cs = [...dirtyP]; dirtyP.clear();
            for (const c of cs) await saveChunk("p", meta.id, ppl, c);
            if (callCacheOut.size >= 40) await saveCallCache(callCacheOut);
            meta.cursor = cursor;
            await S.store.set(`run__${meta.id}`, meta); await col.saveBudget();
          },
        });
        await saveCallCache(callCacheOut);
        if (meta.retryList) {
          meta.retryList = null;
          // Company call summaries were missing on the first pass: run the company checks again now they're read.
          if (meta.companiesNeedBulk) { meta.companiesNeedBulk = false; meta.phase = "companies"; meta.cursor = 0; meta.chunks.co = 0; }
          else meta.phase = "done";
        }
        else { meta.phase = "companies"; meta.cursor = 0; }
        await S.store.set(`run__${meta.id}`, meta);
      }
      if (meta.phase === "companies") {
        const comps = companiesOf(d.people);
        let cal = null;
        try {
          startEta(0);
          cal = await loadCalendar(meta);
          if (!cal) {
            setProgress("Reading your Outlook calendar (once per check)", 0, 1);
            cal = await shared("calendar", () => C.calendarIndex(col, S.cfg, (n, t) => setProgress("Reading your Outlook calendar (once per check)", n, t)), "your Outlook calendar");
            await saveCalendar(meta, cal);
          } else logLine("Using the Outlook calendar already read for this check");
        } catch (e) { if (e instanceof C.BudgetHit || e instanceof C.Stopped) throw e; if (!markDown(e)) meta.notChecked.push({ source: "Outlook calendar", reason: e.message }); }
        const bulk = {};
        try { setProgress("Reading every Echo meeting", 0, 1); bulk.echo = await shared("echo", () => C.bulkEcho(col, (n) => setProgress("Reading every Echo meeting", n, n)), "every Echo meeting"); }
        catch (e) { if (e instanceof C.BudgetHit || e instanceof C.Stopped) throw e; if (!markDown(e)) logLine(`Echo bulk read failed, checking company by company: ${e.message}`); }
        try { setProgress("Reading HubSpot clients and deal companies", 0, 1); bulk.hubspot = await shared("hubspot", () => C.bulkHubspot(col), "HubSpot clients and deal companies"); }
        catch (e) { if (e instanceof C.BudgetHit || e instanceof C.Stopped) throw e; if (!markDown(e)) logLine(`HubSpot bulk read failed, checking company by company: ${e.message}`); }
        if (!d.bulkRead) await readBulk(col, d, markDown);
        bulk.calls = d.bulkCalls || null;
        if (meta.bulkMissing) meta.companiesNeedBulk = true;
        // A company pass replaces whatever the last one couldn't reach.
        meta.notChecked = meta.notChecked.filter((x) => !["Apollo stages (company)", "Apollo calls (company)"].includes(x.source));
        if (!bulk.calls && !meta.notChecked.some((x) => x.source === "Apollo calls (company)")) meta.notChecked.push({ source: "Apollo calls (company)", reason: "Couldn't read call summaries in bulk" });
        try { setProgress("Reading Apollo contacts in contact-made stages", 0, 1); bulk.stages = await C.bulkStageContacts(col, S.cfg); }
        catch (e) {
          if (e instanceof C.Stopped) throw e;
          if (e instanceof C.BudgetHit) { noteWait(meta, e); meta.companiesNeedBulk = true; meta.notChecked.push({ source: "Apollo stages (company)", reason: "Waiting for Apollo's hourly contact-search limit; rechecked automatically" }); }
          else if (!markDown(e)) meta.notChecked.push({ source: "Apollo stages (company)", reason: e.message });
        }
        const coItems = await loadChunks("co", meta.id, (meta.chunks && meta.chunks.co) || 0);
        if (!meta.coRetryList) coItems.length = Math.min(coItems.length, meta.cursor);
        // Companies where every person is already a remove don't need the slow lookups.
        const pre = R.evaluateRun({ cfg: S.cfg, now: Date.now(), target: { id: meta.targetId, name: meta.targetName }, sequences: d.sequences, product: meta.product, targetEmailOnly: meta.targetEmailOnly, people: d.people.map((p) => ({ ...p, uid: p.apolloId })), colleagues: d.colleagues || [], companySources: [] }).people;
        const preRemove = new Set(pre.filter((p) => p.bucket === "REMOVE").map((p) => p.uid));
        const checkCompany = async (c) => {
          let found;
          try { found = await C.companySources(col, c, S.cfg, bulk, { light: c.people.every((pp) => preRemove.has(pp.uid)) }); }
          catch (e) { if (e instanceof C.BudgetHit || e instanceof C.Stopped) throw e; found = { sources: [], personMeetings: {}, personMail: {}, checks: { Companies: { state: "error", reason: e.message } } }; }
          for (const [k, chk] of Object.entries(found.checks || {})) if (chk.state === "error" && /not connected|Reconnect|Add it|turned off|Allow it|blocks/.test(chk.reason || "")) markDown(new C.SourceDown(k, "down", chk.reason));
          if (cal) {
            for (const pp of c.people) {
              for (const ev of cal.byEmail.get(pp.email) || []) (found.personMeetings[pp.uid] = found.personMeetings[pp.uid] || []).push({ title: ev.subject, at: ev.at, link: ev.link, source: "Outlook calendar", type: "Calendar meeting" });
            }
            if (c.domain) for (const ev of cal.byDomain.get(c.domain) || []) {
              const withPerson = ev.attendees.some((a) => c.emails.has(a));
              if (!withPerson) found.sources.push({ companyKey: c.key, domain: c.domain, kind: "contact", reason: `Calendar meeting “${ev.subject}” with someone at ${c.domain}`, source: "Outlook calendar", at: ev.at, link: ev.link });
            }
            found.checks["Outlook calendar"] = { state: "checked" };
          }
          // Keep each company's saved record well under the database's per-document size.
          found.sources = (found.sources || []).slice(0, 30);
          for (const k of ["personMeetings", "personMail"]) for (const uid of Object.keys(found[k] || {})) found[k][uid] = found[k][uid].slice(0, 10);
          d.companyFound[c.id] = found;
          return { id: c.id, found };
        };
        startEta(meta.cursor);
        // A recheck pass revisits only the companies the final audit found unchecked.
        const coOrder = meta.coRetryList || comps.map((_, k) => k);
        const coLabel = meta.coRetryList ? "Rechecking companies the audit found unchecked" : "Checking each company";
        if (meta.coRetryList) for (const k of coOrder) coItems[k] = undefined;
        setProgress(coLabel, meta.cursor, coOrder.length);
        const dirtyC = new Set();
        await runPool(coOrder, meta.cursor, PARALLEL, async (k) => { coItems[k] = await checkCompany(comps[k]); }, {
          onDone: (k, j, n) => { dirtyC.add(Math.floor(k / CHUNK)); setProgress(coLabel, n, coOrder.length); },
          checkpoint: async (cursor) => {
            const cs = [...dirtyC]; dirtyC.clear();
            for (const c of cs) await saveChunk("co", meta.id, coItems, c);
            meta.chunks.co = Math.max(meta.chunks.co || 0, Math.ceil(coItems.length / CHUNK));
            meta.cursor = cursor;
            await S.store.set(`run__${meta.id}`, meta); await col.saveBudget();
          },
        });
        meta.coRetryList = null;
        // Overseer: before anything goes to Review, every company must have a result. Any that don't
        // (an error that wasn't a source being down) are checked once more.
        if (!meta.coAudited) {
          meta.coAudited = true;
          const gaps = comps.map((c, k) => { const f = d.companyFound[c.id]; return !f || (f.checks && f.checks.Companies && f.checks.Companies.state === "error") ? k : -1; }).filter((k) => k >= 0);
          if (gaps.length) {
            meta.coRetryList = gaps; meta.cursor = 0;
            await S.store.set(`run__${meta.id}`, meta);
            logLine(`Audit: ${gaps.length} ${gaps.length === 1 ? "company" : "companies"} had no result. Checking them again before Review.`);
            clearInterval(beat);
            S.collector = null; S.runningData = null;
            return runPipeline(d);
          }
        }
        meta.phase = "done";
        // Overseer: a person with no Apollo or HubSpot result at all (not because the source is down) counts as failed too.
        const unchecked = (p) => { const sc = p.sourceChecks || {}; return (!sc.Apollo && !col.down.apollo) || (!sc["HubSpot contact"] && !col.down.hubspot); };
        const failedIdx = d.people.map((p, k) => (personFailed(p) || unchecked(p) ? k : -1)).filter((k) => k >= 0);
        const coGaps = companiesOf(d.people).filter((c) => !d.companyFound[c.id]).length;
        meta.audit = { at: new Date().toISOString(), people: d.people.length, companies: companiesOf(d.people).length, peopleGaps: failedIdx.length, companyGaps: coGaps };
        logLine(failedIdx.length || coGaps ? `Audit: ${plural(failedIdx.length, "person")} and ${coGaps} ${coGaps === 1 ? "company" : "companies"} still without a full result` : `Audit passed: all ${plural(d.people.length, "person")} and ${meta.audit.companies} companies have a result from every source that was reachable`);
        const waiting = meta.recheckAt && R.toMs(meta.recheckAt) > Date.now();
        if (failedIdx.length && waiting) logLine(`${plural(failedIdx.length, "person")} wait for Apollo's hourly limit. Everyone else is checked; they're rechecked automatically at ${new Date(meta.recheckAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} while this page is open.`);
        else if (failedIdx.length && !meta.autoRetried) {
          meta.autoRetried = true; meta.retryList = failedIdx; meta.phase = "people"; meta.cursor = 0;
          await S.store.set(`run__${meta.id}`, meta);
          logLine(`${plural(failedIdx.length, "person")} couldn't be checked in Apollo. Rechecking them now.`);
          clearInterval(beat);
          S.collector = null; S.runningData = null;
          return runPipeline(d);
        }
      }
      meta.status = "done"; meta.finishedAt = new Date().toISOString();
      await S.store.set(`run__${meta.id}`, meta); await col.saveBudget();
      logLine("Check finished");
      const cached = RUN_CACHE.get(meta.id);
      if (S.data === d) {
        // Automatic choices are worked out again from the final results; anything you chose yourself stays.
        for (const [k, v] of Object.entries(S.decisions)) if (v.auto) delete S.decisions[k];
        evaluate(); saveBucketCounts();
        S.view = "review";
      } else {
        // Finished while you were reviewing another check: count its buckets for its tab, leave the screen alone.
        if (cached) for (const [k, v] of Object.entries(cached.decisions)) if (v.auto) delete cached.decisions[k];
        meta.buckets = bucketCountsOf(computeResult(d).people, []);
        await S.store.set(`run__${meta.id}`, meta);
        S.readyNext = meta.id;
        S.toast = `Check of “${meta.targetName}” finished. It's ready to review.`;
      }

    } catch (e) {
      if (e instanceof C.BudgetHit) { meta.status = "paused"; meta.resumeAt = new Date(e.resumeAt).toISOString(); logLine(`Paused at Apollo's limit. Resume after ${new Date(e.resumeAt).toLocaleTimeString()}.`); }
      else if (e instanceof C.Stopped) { meta.status = "paused"; logLine("Stopped. Progress is saved; resume any time."); }
      else if (isQuota(e)) { meta.status = "error"; meta.error = "Storage is full, so this check couldn't save its progress. The storage agent is compressing your saved checks now. Press Resume when it says it's done."; meta.quota = true; logLine("Storage full: handed to the storage agent"); }
      else { meta.status = "error"; meta.error = e.message || String(e); logLine(`Stopped on an error: ${meta.error}`); }
      try { await S.store.set(`run__${meta.id}`, meta); await col.saveBudget(); if (d.callCacheOut) await saveCallCache(d.callCacheOut); } catch { /* keep going */ }
    }
    clearInterval(beat);
    S.collector = null; S.runningData = null;
    await refreshConnectors();
    await refreshRuns();
    setTimeout(() => storageAgent(meta.quota ? "quota" : "after a check"), meta.quota ? 0 : 3000);
    scheduleAutoResume(d);
    scheduleRecheck(d);
    render();
    // The next sequence (picked together, or queued) checks in the background while you review this one.
    if (meta.status === "done" && S.queue.length && !S.collector && !S.starting) await startQueued(true);
  }
  // Starts the first queued sequence. background: keep whatever check is on screen.
  async function startQueued(background) {
    const n = S.queue.shift();
    const seq = n && S.sequences && S.sequences[n.seqId];
    if (!seq) { render(); return; }
    const nr = { seqId: n.seqId, product: n.product, steps: n.steps || [], batch: n.batch || null, groupId: n.groupId || null };
    S.starting = true; render();
    try { await startRunInner(seq, nr, background); } finally { S.starting = false; render(); }
  }
  // Per-bucket counts live on the run record, so the group switcher in Review can show them without opening each check.
  function bucketCountsOf(people, actionLog) {
    const out = (p) => { const last = actionLog.filter((l) => l.ok && l.uid === p.uid && (l.action.startsWith("removed (") || l.action === "re-added")).pop(); return last ? last.action.startsWith("removed (") : OUT_HERE(p.targetStatus); };
    const b = {};
    for (const k of BUCKETS) b[k] = people.filter((p) => p.bucket === k && !out(p)).length;
    return b;
  }
  function saveBucketCounts() {
    if (!S.result || !S.data || S.demo) return;
    const meta = S.data.meta, b = bucketCountsOf(S.result.people, S.actionLog);
    if (JSON.stringify(meta.buckets || {}) === JSON.stringify(b)) return;
    meta.buckets = b;
    S.store.set(`run__${meta.id}`, meta).then(refreshRuns).then(render).catch(() => {});
  }
  // A check paused at Apollo's hourly limit picks itself back up when the limit resets.
  // Timers are per check, so a check finishing in the background keeps its own timer while you review another.
  const resumeTimers = new Map(), recheckTimers = new Map();
  function scheduleAutoResume(d = S.data) {
    const meta = d && d.meta;
    if (!meta || S.demo) return;
    clearTimeout(resumeTimers.get(meta.id)); resumeTimers.delete(meta.id);
    if (meta.status !== "paused" || !meta.resumeAt || S.runningData === d) return;
    const wait = Math.max(0, R.toMs(meta.resumeAt) - Date.now()) + 5000;
    resumeTimers.set(meta.id, setTimeout(() => {
      resumeTimers.delete(meta.id);
      if (meta.status !== "paused") return;
      if (S.collector) { meta.resumeAt = new Date(Date.now() + 60000).toISOString(); scheduleAutoResume(d); return; }
      runPipeline(d);
    }, wait));
  }

  // A finished check with people waiting on Apollo's limit rechecks just those people when it resets.
  function scheduleRecheck(d = S.data) {
    const meta = d && d.meta;
    if (!meta || S.demo) return;
    clearTimeout(recheckTimers.get(meta.id)); recheckTimers.delete(meta.id);
    if (meta.status !== "done" || !meta.recheckAt || S.runningData === d) return;
    if (!d.people.some(personFailed)) return;
    const wait = Math.max(0, R.toMs(meta.recheckAt) - Date.now()) + 5000;
    recheckTimers.set(meta.id, setTimeout(() => {
      recheckTimers.delete(meta.id);
      if (S.collector) { meta.recheckAt = new Date(Date.now() + 60000).toISOString(); scheduleRecheck(d); return; }
      meta.recheckAt = null; recheckFailed(d);
    }, wait));
  }
  const personFailed = (p) => Object.entries(p.sourceChecks || {}).some(([k, v]) => (k === "Apollo" || k === "HubSpot contact") && v && v.state === "error");
  async function recheckFailed(d = S.data) {
    const meta = d.meta;
    const list = d.people.map((p, k) => (personFailed(p) ? k : -1)).filter((k) => k >= 0);
    if (!list.length || S.collector) return;
    meta.retryList = list; meta.phase = "people"; meta.cursor = 0; meta.status = "running";
    await S.store.set(`run__${meta.id}`, meta);
    if (S.data === d) S.view = "check";
    runPipeline(d);
  }

  // The calendar index is saved with the check, so a resume never reads the whole calendar again.
  async function saveCalendar(meta, cal) {
    const events = new Map();
    for (const list of cal.byEmail.values()) for (const ev of list) events.set(ev.id, { id: ev.id, subject: ev.subject, at: ev.at, link: ev.link, attendees: ev.attendees });
    const items = [...events.values()];
    const per = 150;
    for (let i = 0; i * per < items.length; i++) await S.store.set(`cal__${meta.id}__${i}`, { kind: "cal", items: items.slice(i * per, (i + 1) * per) });
    meta.chunks.cal = Math.ceil(items.length / per) || 0;
    await trimTail(`cal__${meta.id}`, meta.chunks.cal);
    meta.calendarRead = true;
    await S.store.set(`run__${meta.id}`, meta);
  }
  async function loadCalendar(meta) {
    if (!meta.calendarRead) return null;
    const byEmail = new Map(), byDomain = new Map();
    for (let i = 0; i < (meta.chunks.cal || 0); i++) {
      const d = await S.store.get(`cal__${meta.id}__${i}`);
      for (const ev of (d && d.items) || []) for (const a of ev.attendees || []) {
        if (!a.includes("@") || C.OWN_DOMAINS.includes(a.split("@")[1])) continue;
        if (!byEmail.has(a)) byEmail.set(a, []); byEmail.get(a).push(ev);
        const dm = a.split("@")[1]; if (!byDomain.has(dm)) byDomain.set(dm, []); if (!byDomain.get(dm).includes(ev)) byDomain.get(dm).push(ev);
      }
    }
    return { byEmail, byDomain };
  }

  // ---------- evaluate ----------
  function evaluate() {
    S.result = computeResult(S.data);
    for (const p of S.result.people) if (!S.decisions[p.uid]) S.decisions[p.uid] = { action: defaultAction(p), auto: true };
  }
  function computeResult(d) {
    const meta = d.meta;
    const companySources = [];
    const personExtra = {};
    for (const found of Object.values(d.companyFound || {})) {
      companySources.push(...(found.sources || []));
      for (const [uid, ms] of Object.entries(found.personMeetings || {})) (personExtra[uid] = personExtra[uid] || { meetings: [], mail: [] }).meetings.push(...ms);
      for (const [uid, ms] of Object.entries(found.personMail || {})) (personExtra[uid] = personExtra[uid] || { meetings: [], mail: [] }).mail.push(...ms);
      for (const [uid, ms] of Object.entries(found.personTeams || {})) (personExtra[uid] = personExtra[uid] || { meetings: [], mail: [] }).teams = ((personExtra[uid].teams) || []).concat(ms);
    }
    if (d.companySources) companySources.push(...d.companySources);
    const unavailable = C.ALWAYS_UNAVAILABLE.concat(meta.notChecked || []);
    const people = d.people.map((p0) => {
      const p = withLive(p0, d.live, meta);
      const ex = personExtra[p.apolloId] || { meetings: [], mail: [] };
      const checks = { ...(p.sourceChecks || {}) };
      for (const [cid, found] of Object.entries(d.companyFound || {})) {
        if (!companyMatches(cid, p)) continue;
        for (const [src, chk] of Object.entries(found.checks || {})) checks[src] = chk;
      }
      for (const u of meta.notChecked || []) checks[u.source] = { state: "error", reason: u.reason };
      return { ...p, uid: p.apolloId, meetings: (p.meetings || []).concat(ex.meetings), outlookMail: (p.outlookMail || []).concat(ex.mail), teamsMessages: ex.teams || [], sourceChecks: checks, notChecked: unavailable.map((u) => u.source) };
    });
    // A check started before any call sequence was picked uses today's Settings, so rule 13 still applies
    // (it only needs history already collected). Rule 14 needs the call sequence's contacts, read at check time.
    const callSeqs = meta.callSequences && meta.callSequences.length ? meta.callSequences : R.callSeqsOf(S.cfg, meta.product);
    const cfg = { ...S.cfg, callSequences: { ...S.cfg.callSequences, [meta.product]: callSeqs } };
    const res = R.evaluateRun({ cfg, now: Date.now(), target: { id: meta.targetId, name: meta.targetName }, sequences: d.sequences, product: meta.product, targetEmailOnly: meta.targetEmailOnly, people, colleagues: d.colleagues || [], companySources, isOut });
    return { people: res.people, ctx: { cfg, sequences: d.sequences, target: { id: meta.targetId, name: meta.targetName } }, unavailable };
  }
  // Overlay the last "Check live status" read on what the check saw: each re-read contact record's
  // enrollments replace the stored ones, and the checked sequence's status/step come from them.
  function withLive(p, live, meta) {
    if (!live) return p;
    const ids = p.apolloIds && p.apolloIds.length ? p.apolloIds : [p.apolloId];
    if (!ids.some((id) => live[id])) return p;
    const enrollments = (p.enrollments || []).filter((e) => !live[e.apolloContactId || p.apolloId]).concat(ids.flatMap((id) => live[id] || []));
    const tid = p.targetContactId || p.apolloId;
    const st = enrollments.find((e) => e.sequenceId === meta.targetId && e.apolloContactId === tid) || enrollments.find((e) => e.sequenceId === meta.targetId);
    if (!st) return { ...p, enrollments, targetStatus: "removed", targetStep: null, targetReason: "No longer in this sequence", targetFinishedAt: null, live: true };
    return { ...p, enrollments, targetStatus: st.status || p.targetStatus, targetStep: st.step ?? p.targetStep, targetReason: st.reason || "", targetFinishedAt: st.finishedAt || null, live: true };
  }
  // Re-read everyone in this check from Apollo: which sequences they're active, paused or finished in now.
  // READ ONLY, 0 credits: one contacts search per 100 people.
  async function checkLive() {
    if (!S.data || S.live) return;
    // Bound to the check it started in, in case another check is opened while it reads.
    const data = S.data, meta = data.meta;
    if (S.demo) { S.toast = "This is example data. Live status reads your real Apollo account."; render(); return; }
    const ids = data.people.flatMap((p) => (p.apolloIds && p.apolloIds.length ? p.apolloIds : [p.apolloId]));
    S.live = `Reading ${plural(ids.length, "contact")} from Apollo…`; render();
    const col = new C.Collector({ mcp: S.mcp, store: S.store, cfg: S.cfg });
    try {
      await col.loadBudget();
      const map = await C.liveEnrollments(col, ids, (n, t) => { S.live = `Read ${n} of ${t} from Apollo…`; const el = $("#live-prog"); if (el) el.textContent = S.live; });
      await col.saveBudget();
      data.live = map;
      meta.liveAt = new Date().toISOString();
      meta.chunks = meta.chunks || {};
      meta.chunks.lv = await saveLive(meta.id, Object.entries(map));
      await S.store.set(`run__${meta.id}`, meta);
      await refreshRuns();
      if (S.data === data) {
        evaluate();
        const out = S.result.people.filter((p) => OUT_HERE(p.targetStatus)).length;
        S.toast = `Live from Apollo: ${peopleN(S.result.people.length - out)} still active or paused here, ${peopleN(out)} already finished or out.`;
      } else S.toast = `Live status saved for “${meta.targetName}”.`;
    } catch (e) {
      S.toast = e instanceof C.BudgetHit ? `Apollo's hourly limit is used up. Try again after ${new Date(e.resumeAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.` : `Couldn't read live status: ${e.message || e}`;
    }
    S.live = null; render();
  }
  function companyMatches(cid, p) {
    if (cid.startsWith("e:")) return cid.slice(2) === p.email && !p.companyKey && (R.isFree(p.domain, S.cfg) || !p.domain);
    if (cid.startsWith("d:")) return cid.slice(2) === p.domain && !R.isFree(p.domain, S.cfg);
    return cid.slice(2) === p.companyKey && (R.isFree(p.domain, S.cfg) || !p.domain);
  }
  function defaultAction(p) { return p.bucket === "REMOVE" || p.bucket === "CONFLICTS" ? "remove" : p.bucket === "KEEP" ? "keep" : "skip"; }
  // The check a write belongs to, fixed when the write starts. Opening another check meanwhile can't move its results.
  function writeCtx() { return { id: S.data.meta.id, meta: S.data.meta, data: S.data, decisions: S.decisions, log: S.actionLog, people: S.result ? S.result.people : [] }; }
  const openCtx = () => (S.data && S.data.meta ? { id: S.data.meta.id, meta: S.data.meta, decisions: S.decisions, log: S.actionLog } : null);
  // The written log says who was finished, so every write that went through is kept. Past LOG_INLINE entries
  // the oldest failures go first, and the log is saved in parts of LOG_PER (dl__<run>__<i>) beside the choices.
  const LOG_INLINE = 2000, LOG_PER = 500, LOG_FAILED_KEEP = 500;
  function keepLog(log) {
    if (log.length <= LOG_INLINE) return log;
    let drop = log.filter((l) => !l.ok).length - LOG_FAILED_KEEP;
    return drop > 0 ? log.filter((l) => l.ok || drop-- <= 0) : log;
  }
  async function loadDecLog(id, dec) {
    if (dec && dec.logN) return loadChunks("dl", id, dec.logN);
    return (dec && dec.log) || [];
  }
  async function saveDecisions(ctx = openCtx()) {
    if (!ctx || S.demo) return;
    try {
      const log = keepLog(ctx.log);
      const n = log.length > LOG_INLINE ? Math.ceil(log.length / LOG_PER) : 0;
      for (let i = 0; i < n; i++) await S.store.set(`dl__${ctx.id}__${i}`, { kind: "dl", items: log.slice(i * LOG_PER, (i + 1) * LOG_PER) });
      await S.store.set(`dec__${ctx.id}`, { kind: "dec", decisions: ctx.decisions, log: n ? [] : log, logN: n });
      const chunks = ctx.meta.chunks = ctx.meta.chunks || {}, had = chunks.dl || 0;
      if (had !== n) { chunks.dl = n; await S.store.set(`run__${ctx.id}`, ctx.meta); if (had > n) await trimTail(`dl__${ctx.id}`, n); }
    } catch (e) { S.toast = `Couldn't save your choices: ${e.message}`; render(); }
  }

  // ---------- filtering ----------
  function rows() {
    if (!S.result) return [];
    const f = S.filters;
    const q = R.lc(f.q);
    let list = S.result.people.filter((p) => p.bucket === f.bucket && !isOut(p));
    if (f.bucket === "KEEP" && f.keep) list = list.filter((p) => p.keepGroup === f.keep);
    if (q) list = list.filter((p) => [p.name, p.email, p.company, p.title].some((x) => R.lc(x).includes(q)));
    if (f.status) list = list.filter((p) => p.status === f.status);
    if (f.rule) list = list.filter((p) => p.findings.some((x) => String(x.rule) === f.rule));
    if (f.source) list = list.filter((p) => p.findings.some((x) => x.source === f.source));
    if (f.followup === "any") list = list.filter((p) => marksOf(p).any);
    if (f.followup === "stage") list = list.filter((p) => !!marksOf(p).followStage);
    if (f.followup === "dispo") list = list.filter((p) => marksOf(p).dispositions.length);
    if (f.step !== "") list = list.filter((p) => String(p.targetStep ?? "") === f.step);
    if (f.other === "active") list = list.filter((p) => (p.totals.activeElsewhere || []).length);
    if (f.other === "past") list = list.filter((p) => (p.totals.pastSequences || []).length);
    if (f.other === "any") list = list.filter((p) => (p.totals.activeElsewhere || []).length || (p.totals.pastSequences || []).length);
    if (f.other === "none") list = list.filter((p) => !(p.totals.activeElsewhere || []).length && !(p.totals.pastSequences || []).length);
    const whySel = f.why || [];
    if (whySel.length) { const set = new Set(whySel); const hit = (p) => R.whyKeys(p, S.cfg).some((k) => set.has(k.key)); list = list.filter((p) => (f.whyMode === "out" ? !hit(p) : hit(p))); }
    const win = dateWin();
    if (win) { const at = (p) => (f.dateOn === "why" ? whyAt(p) : R.toMs(p.totals.lastTouch)); list = list.filter((p) => { const i = R.inWindow(at(p), win); return f.dateMode === "out" ? !i : i; }); }
    if (f.minDays !== "") list = list.filter((p) => p.totals.daysSince != null && p.totals.daysSince >= Number(f.minDays));
    if (f.maxDays !== "") list = list.filter((p) => p.totals.daysSince != null && p.totals.daysSince <= Number(f.maxDays));
    const key = { name: (p) => R.lc(p.name), company: (p) => R.lc(p.company), status: (p) => R.STATUS_RANK[p.status], sequences: (p) => p.totals.sequences,
      step: (p) => (p.totals.furthest ? p.totals.furthest.step : -1), touches: (p) => p.totals.touchpoints, lastTouch: (p) => R.toMs(p.totals.lastTouch) || 0 }[f.sort] || (() => 0);
    return list.slice().sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * (f.dir === "asc" ? 1 : -1); });
  }
  const marksOf = (p) => R.followUpMarks(p, S.cfg);
  // The date behind Why: the finding shown in the Why column.
  const whyAt = (p) => { const f0 = p.findings.find((x) => x.reason === p.primaryReason); return f0 && f0.at ? R.toMs(f0.at) || 0 : 0; };
  // An old saved From / To with no preset still means a custom range.
  const datePresetOf = (f) => f.datePreset || (f.from || f.to ? "custom" : "");
  const dateWin = () => { const f = S.filters; return R.dateWindow({ preset: datePresetOf(f), month: f.dateMonth, from: f.from, to: f.to }); };
  function quickFilters(inBucket, bucketTitle) {
    const f = S.filters, sel = new Set(f.why || []);
    const counts = new Map();
    for (const p of inBucket) for (const k of R.whyKeys(p, S.cfg)) { const c = counts.get(k.key) || { ...k, n: 0 }; c.n++; counts.set(k.key, c); }
    for (const k of sel) if (!counts.has(k)) counts.set(k, { key: k, label: k.startsWith("c:") ? `Call logged: ${k.slice(2)}` : k.slice(2), group: k.startsWith("c:") ? "call" : "why", n: 0 });
    const chip = (c) => `<button class="chip-t why-chip ${sel.has(c.key) ? "on" : ""}" data-act="why-toggle" data-k="${esc(c.key)}" aria-pressed="${sel.has(c.key)}">${esc(c.label)} <span class="n">${c.n}</span></button>`;
    const group = (g) => [...counts.values()].filter((c) => c.group === g).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
    const whyG = group("why"), callG = group("call");
    const open = !!S.showWhy;
    const preset = datePresetOf(f);
    const seg = (act, cur, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="seg-btn ${cur === v ? "on" : ""}" data-act="${act}" data-v="${v}" aria-pressed="${cur === v}">${l}</button>`).join("")}</div>`;
    return `<div class="qf">
      <div class="qf-row">
        <span class="qf-h">Why</span>
        ${seg("why-mode", f.whyMode || "in", [["in", "Only these"], ["out", "Hide these"]])}
        <button class="btn sm ${open ? "active" : ""}" data-act="why-open" aria-expanded="${open}">${sel.size ? `${sel.size} picked` : "Pick reasons"}</button>
        ${sel.size ? `<button class="link" data-act="why-clear">Clear</button>` : ""}
        <span class="qf-sep"></span>
        <span class="qf-h">Date</span>
        <select class="input sm" id="f-dateon" data-act="filter" data-k="dateOn" aria-label="Date of">${[["last", "Last touch"], ["why", "Why date"]].map(([v, l]) => `<option value="${v}" ${f.dateOn === v ? "selected" : ""}>${l}</option>`).join("")}</select>
        <select class="input sm" id="f-datepreset" data-act="filter" data-k="datePreset" aria-label="Date range">${[["", "Any time"], ["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"], ["this-month", "This month"], ["last-month", "Last month"], ["month", "Pick a month"], ["custom", "Custom dates"]].map(([v, l]) => `<option value="${v}" ${preset === v ? "selected" : ""}>${l}</option>`).join("")}</select>
        ${preset === "month" ? `<input class="input sm" type="month" id="f-month" data-act="filter" data-k="dateMonth" value="${esc(f.dateMonth)}" aria-label="Month">` : ""}
        ${preset === "custom" ? `<input class="input sm" type="date" id="f-from" data-act="filter" data-k="from" value="${esc(f.from)}" aria-label="From"><span class="muted small">to</span><input class="input sm" type="date" id="f-to" data-act="filter" data-k="to" value="${esc(f.to)}" aria-label="To">` : ""}
        ${preset ? seg("date-mode", f.dateMode || "in", [["in", "Only this range"], ["out", "Hide this range"]]) : ""}
      </div>
      ${open ? `<div class="qf-panel">
        <div class="qf-group"><div class="qf-gh">Why they're in ${esc(bucketTitle)}</div><div class="chips">${whyG.length ? whyG.map(chip).join("") : `<span class="muted small">No reasons here.</span>`}</div></div>
        ${callG.length ? `<div class="qf-group"><div class="qf-gh">Call dispositions logged on them</div><div class="chips">${callG.map(chip).join("")}</div></div>` : ""}
        <p class="muted small">Pick one or more. ${f.whyMode === "out" ? "Anyone with any picked reason is hidden." : "Shows anyone with any picked reason."} Counts are for this bucket.</p>
      </div>` : ""}
    </div>`;
  }
  function marksHtml(m) {
    if (!m.any) return "";
    const bits = [];
    if (m.followStage) bits.push(`<span class="tag fu" title="Apollo contact stage">${esc(m.followStage)} stage</span>`);
    for (const d of m.dispositions) bits.push(`<span class="tag fu" title="Call disposition logged in Apollo${d.at ? `, last ${esc(fmtDate(new Date(d.at).toISOString()))}` : ""}">${esc(d.label)}${d.count > 1 ? ` ×${d.count}` : ""}</span>`);
    return `<div class="fu-marks">${bits.join("")}</div>`;
  }
  const activeFilterCount = () => ["status", "rule", "source", "step", "other", "followup", "live", "minDays", "maxDays"].filter((k) => S.filters[k] !== "").length;

  // ---------- CSV ----------
  async function download(filename, text) {
    const dl = window.claude && window.claude.use ? await window.claude.use("downloads") : null;
    if (!dl) { S.toast = "Downloads aren't available in this view. Open the page in claude.ai."; render(); return; }
    try { await dl.save({ filename, data: text }); } catch (e) { if (e && !["cancelled", "declined"].includes(e.code)) { S.toast = `Download failed: ${e.message || e.code}`; render(); } }
  }
  const exportScope = () => { const all = S.result ? S.result.people : []; return S.selected.size ? all.filter((p) => S.selected.has(p.uid)) : all; };
  const slug = (s) => R.lc(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "run";
  function exportContacts() {
    const cols = R.CONTACT_COLS.concat([{ label: "Your choice", get: (p) => ACTIONS[(S.decisions[p.uid] || {}).action] || "" }, { label: "Your note", get: (p) => (S.decisions[p.uid] || {}).note || "" }]);
    download(`sequence-hygiene-${slug(S.data.meta.targetName)}-contacts.csv`, R.toCsv(exportScope(), cols));
  }
  function exportTouches() {
    const out = [];
    for (const p of exportScope()) for (const t of R.touchpoints(p, S.result.ctx)) out.push({ ...t, name: p.name, email: p.email, company: p.company });
    download(`sequence-hygiene-${slug(S.data.meta.targetName)}-touchpoints.csv`, R.toCsv(out, R.TOUCH_COLS));
  }

  // ---------- applying ----------
  function plan() {
    const meta = S.data.meta;
    const chosen = {};
    for (const p of S.result.people) { const dd = S.decisions[p.uid]; if (dd) chosen[p.uid] = dd; }
    const full = R.planActions(S.result.people, chosen, { id: meta.targetId, name: meta.targetName }, { targetEverSent: meta.targetEverSent });
    // Anyone already written to Apollo comes off the to-do lists, so a second click can't send them again.
    const okLog = S.actionLog.filter((l) => l.ok);
    const has = (uid, action) => okLog.some((l) => l.uid === uid && l.action === action);
    const out = { ...full, done: { removeHere: 0, finishElsewhere: 0, moveTo: 0 } };
    for (const [k, isDone] of [["removeHere", (x) => isRemoved(x.uid)], ["finishElsewhere", (x) => has(x.uid, otherLabel(x))], ["moveTo", (x) => has(x.uid, `moved to ${seqName(x.sequenceId)}`)]]) {
      out[k] = full[k].filter((x) => !isDone(x)); out.done[k] = full[k].length - out[k].length;
    }
    return out;
  }
  const otherLabel = (x) => `${x.mode === "remove" ? "removed from" : "finished in"} ${seqName(x.sequenceId)}`;
  const modeWord = (m) => (m === "remove" ? "Remove" : "Finish");
  // Removed from the checked sequence, and not re-added since.
  function isRemoved(uid, log = S.actionLog) {
    const last = log.filter((l) => l.ok && l.uid === uid && (l.action.startsWith("removed (") || l.action === "re-added")).pop();
    return !!last && last.action.startsWith("removed (");
  }
  // Out of the checked sequence: Apollo shows them finished/removed (live status), or this tool finished or removed them.
  // They leave the four buckets and stay in the "Finished or out" list.
  // The latest write from here wins: brought back (re-added) means in, whatever Apollo said at the check.
  function broughtBack(uid, log = S.actionLog) {
    const last = log.filter((l) => l.ok && l.uid === uid && (l.action.startsWith("removed (") || l.action === "re-added")).pop();
    return !!last && last.action === "re-added";
  }
  const isOut = (p) => !broughtBack(p.uid) && (OUT_HERE(p.targetStatus) || isRemoved(p.uid));
  function outEntry(p) {
    const lg = S.actionLog.filter((l) => l.ok && l.uid === p.uid && l.action.startsWith("removed (")).pop();
    const more = { key: p.uid, contactId: p.targetContactId || p.apolloId || null, mailbox: (lg && lg.mailbox) || p.targetMailbox || null,
      lastTouch: (p.totals && p.totals.lastTouch) || p.lastActivity || null, lastTouchKind: (p.totals && p.totals.lastTouchKind) || "", unsubscribed: !!p.unsubscribed, byTool: !!lg,
      // Recheck: run today's rules over someone this tool finished. "holds" = they'd still be finished;
      // "check" = only an inferred reading (a call summary, a no-note call) says they were reached; "no" = today's rules keep them.
      recheck: lg ? (p.bucket === "REMOVE" || p.bucket === "CONFLICTS" ? "holds" : p.inferredOnly ? "check" : "no") : "",
      evidenceAt: whyAt(p) ? new Date(whyAt(p)).toISOString() : null, evidence: p.primaryReason || "" };
    if (lg && !OUT_HERE(p.targetStatus)) return { uid: p.uid, name: p.name, company: p.company, email: p.email, link: p.link, status: lg.action === "removed (remove)" ? "removed" : "finished", reason: `${lg.action === "removed (remove)" ? "Removed" : "Finished"} by Sequence Control${lg.reason ? `: ${lg.reason}` : ""}`, at: lg.at, step: p.targetStep, here: true, ...more };
    return { uid: p.uid, name: p.name, company: p.company, email: p.email, link: p.link, status: p.targetStatus || (lg ? "finished" : "out"), reason: p.targetReason || (lg ? "Finished by Sequence Control" : ""), at: p.targetFinishedAt || (lg && lg.at) || null, step: p.targetStep, here: true, ...more };
  }
  // People out before the check carry no uid: they are keyed by their Apollo contact id.
  const beforeKey = (x) => (x.contactId ? `o:${x.contactId}` : "");
  function beforeEntries() {
    return ((S.data && S.data.alreadyOut) || []).map((x) => ({ ...x, key: beforeKey(x), uid: beforeKey(x) || null, lastTouch: x.lastActivity || null, lastTouchKind: "" }))
      .filter((x) => !(x.key && broughtBack(x.key)));
  }
  // Everyone in the Finished or out list, by key, with why they can't come back (null when they can).
  function outEntries() {
    const since = S.result ? S.result.people.filter(isOut).map(outEntry) : [];
    return since.concat(beforeEntries());
  }
  function bringBackWhyNot(x) {
    const block = R.bringBackBlock(x);
    if (block) return block;
    if (!x.contactId) return "No Apollo contact id on record. Run the check again to bring them back.";
    if (!x.mailbox) return "No original mailbox on record";
    return null;
  }
  function applyProgress(n) {
    S.applying.done += n;
    const el = $("#apply-run"); if (el) el.textContent = `${S.applying.label} ${Math.min(S.applying.done, S.applying.total)} of ${S.applying.total}…`;
  }
  const DEFAULT_FINISH_REASON = "Sequence Control: contact already made or blocked";
  const batchesOf = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
  // Splits items into groups that share one Apollo call, keeping first-seen order.
  const groupBy = (items, keyOf) => { const m = new Map(); for (const it of items) { const k = keyOf(it); if (!m.has(k)) m.set(k, []); m.get(k).push(it); } return [...m.entries()]; };
  async function execute(kind) {
    if (S.demo) { S.toast = "This is example data. Nothing was written."; S.confirm = null; render(); return; }
    if (S.applying) return;
    const ctx = writeCtx(), meta = ctx.meta, log = ctx.log, people = ctx.people, pl = plan();
    // Deleting an enrollment always needs the tick on the confirm screen.
    const deleting = (kind === "removeHere" ? pl.removeHere : kind === "finishElsewhere" ? pl.finishElsewhere : []).some((x) => x.mode === "remove");
    if (deleting && !S.confirmAck) { render(); return; }
    const col = new C.Collector({ mcp: S.mcp, store: S.store, cfg: S.cfg });
    const total = { removeHere: pl.removeHere.length, finishElsewhere: pl.finishElsewhere.length, moveTo: pl.moveTo.length }[kind] || 0;
    const label = { removeHere: "Taking out", finishElsewhere: "Updating", moveTo: "Moving" }[kind] || "Working";
    S.applying = { kind, done: 0, total, label, runId: ctx.id }; S.confirm = null; S.confirmAck = false; render();
    const logStart = log.length;
    const typed = S.applyReason.trim(); S.applyReason = "";
    const why = (it) => typed || it.note || it.reason || "";
    // What Apollo gets as the finish reason. Batches share one reason, so Apollo and History always match.
    const sentFor = (it, mode) => (mode !== "stop" ? "" : kind === "removeHere" ? typed || it.note || DEFAULT_FINISH_REASON : typed || it.reason || "Sequence Control");
    const personOf = (uid) => people.find((x) => x.uid === uid);
    const record = (items, action, ok, msg, extra = {}) => { for (const it of items) log.push({ at: new Date().toISOString(), uid: it.uid, name: it.name, company: it.company, email: it.email, contactId: it.contactId, action, ok, msg, reason: why(it), ...(typeof extra === "function" ? extra(it) : extra) }); };
    const flush = historyFlusher(log, logStart, (l) => ({ at: l.at, name: l.name, company: l.company || "", email: l.email || "", contactId: l.contactId, action: l.action, ok: l.ok, msg: l.msg || "", reason: l.reason || "", sent: l.sent || "",
      sequenceId: meta.targetId, sequenceName: meta.targetName, runId: meta.id, via: "Apply" }));
    // After every batch: who was written is saved with the check and in History, so a reload can't lose it.
    const persist = async () => { await saveDecisions(ctx); await flush.all(); };
    try {
      if (kind === "removeHere") {
        for (const mode of ["remove", "stop"]) {
          for (const [sent, group] of groupBy(pl.removeHere.filter((x) => x.mode === mode), (x) => sentFor(x, mode))) {
            for (const b of batchesOf(group, 50)) {
              const extra = (it) => ({ mailbox: (personOf(it.uid) || {}).targetMailbox || null, sent });
              try { await C.removeOrStop(col, b.map((x) => x.contactId), meta.targetId, mode, sent); record(b, `removed (${mode})`, true, "", extra); }
              catch (e) { record(b, `removed (${mode})`, false, e.message, extra); }
              applyProgress(b.length);
              await persist();
            }
          }
        }
      }
      if (kind === "finishElsewhere") {
        for (const [, items] of groupBy(pl.finishElsewhere, (it) => `${it.sequenceId}|${it.mode}|${sentFor(it, it.mode)}`)) {
          const sid = items[0].sequenceId, mode = items[0].mode, sent = sentFor(items[0], mode);
          for (const b of batchesOf(items, 50)) {
            try { await C.removeOrStop(col, b.map((x) => x.contactId), sid, mode, sent); record(b, otherLabel(b[0]), true, "", { sent }); }
            catch (e) { record(b, otherLabel(b[0]), false, e.message, { sent }); }
            applyProgress(b.length);
            await persist();
          }
        }
      }
      if (kind === "moveTo") {
        // Out of this sequence already: finished or removed by this tool (and not brought back since), or out in Apollo.
        const outHere = (it) => { const p = personOf(it.uid); return isRemoved(it.uid, log) || (!!p && OUT_HERE(p.targetStatus) && !broughtBack(it.uid, log)); };
        const ready = [];
        for (const it of pl.moveTo) {
          if (!outHere(it)) { record([it], "move", false, "Not moved: remove them from this sequence first (step 1)"); continue; }
          if (!it.mailbox || !it.sequenceId) { record([it], "move", false, "No sending mailbox on record for this contact"); continue; }
          ready.push(it);
        }
        for (const [, items] of groupBy(ready, (it) => `${it.sequenceId}|${it.mailbox}`)) {
          const sid = items[0].sequenceId, mailbox = items[0].mailbox;
          for (const b of batchesOf(items, 50)) {
            try {
              const res = await C.addToSequence(col, b.map((x) => x.contactId), sid, mailbox, "active");
              const skipped = R.skippedContacts((res && res.payload) || {});
              for (const it of b) record([it], `moved to ${seqName(sid)}`, !skipped.has(it.contactId), skipped.has(it.contactId) ? `Apollo skipped this contact: ${skipped.get(it.contactId)}` : "");
            } catch (e) { record(b, `moved to ${seqName(sid)}`, false, e.message); }
            applyProgress(b.length);
            await persist();
          }
        }
      }
    } finally {
      await persist();
      const fresh = log.slice(logStart);
      if (fresh.some((l) => l.ok)) S.lastApply = { at: new Date().toISOString(), runId: meta.id, name: meta.targetName };
      const okN = new Set(fresh.filter((l) => l.ok).map((l) => l.uid)).size, badN = new Set(fresh.filter((l) => !l.ok).map((l) => l.uid)).size;
      S.toast = `${{ removeHere: "Taken out", finishElsewhere: "Other sequences updated", moveTo: "Moved" }[kind] || "Done"}: ${peopleN(okN)}${badN ? ` · ${badN} failed (see below)` : ""}.`;
      S.applying = false; render();
    }
  }
  // The latest removal of each person still out of the checked sequence: one row per person.
  function reAddable(log = S.actionLog) {
    const last = new Map();
    for (const l of log) if (l.ok && l.action.startsWith("removed (")) last.set(l.uid, l);
    return [...last.values()].filter((l) => isRemoved(l.uid, log));
  }
  async function reAdd(uids) {
    if (S.demo) { S.toast = "This is example data. Nothing was written."; S.confirm = null; render(); return; }
    if (S.applying) return;
    const ctx = writeCtx(), meta = ctx.meta, log = ctx.log;
    const col = new C.Collector({ mcp: S.mcp, store: S.store, cfg: S.cfg });
    const statuses = ctx.people.map((p) => p.targetStatus).filter(Boolean);
    const status = statuses.filter((s) => s === "active").length >= statuses.length / 2 ? "active" : "paused";
    const want = new Set(uids);
    const logs = reAddable(log).filter((l) => want.has(l.uid));
    S.applying = { kind: "reAdd", done: 0, total: logs.length, label: "Re-adding", runId: ctx.id }; S.confirm = null; render();
    const logStart = log.length;
    const push = (l, ok, msg) => log.push({ at: new Date().toISOString(), uid: l.uid, name: l.name, company: l.company || "", email: l.email || "", contactId: l.contactId, mailbox: l.mailbox || null, action: "re-added", ok, msg, reason: "Re-added after removal" });
    const flush = historyFlusher(log, logStart, (l) => ({ at: l.at, name: l.name, company: l.company, email: l.email, contactId: l.contactId, action: "re-added", ok: l.ok, msg: l.msg || "", reason: l.reason, sequenceId: meta.targetId, sequenceName: meta.targetName, runId: meta.id, via: "Apply" }));
    const persist = async () => { await saveDecisions(ctx); await flush.all(); };
    try {
      for (const [mailbox, items] of groupBy(logs, (l) => l.mailbox || "")) {
        if (!mailbox) { items.forEach((l) => push(l, false, "No original mailbox on record")); continue; }
        for (const b of batchesOf(items, 50)) {
          try {
            const res = await C.addToSequence(col, b.map((l) => l.contactId), meta.targetId, mailbox, status);
            // Apollo can skip someone (opt-out, an enrollment rule): they stay out, and the log says why.
            const skipped = R.skippedContacts((res && res.payload) || {});
            for (const l of b) skipped.has(l.contactId) ? push(l, false, `Apollo didn't add them: ${skipped.get(l.contactId)}`) : push(l, true, `Back in at step 1 (${status})`);
          } catch (e) { b.forEach((l) => push(l, false, e.message)); }
          applyProgress(b.length);
          await persist();
        }
      }
    } finally {
      await persist();
      const fresh = log.slice(logStart), okN = fresh.filter((l) => l.ok).length;
      S.toast = `Re-added: ${peopleN(okN)}${fresh.length - okN ? ` · ${fresh.length - okN} not added (see below)` : ""}.`;
      S.applying = false; render();
    }
  }

  // Bring people back into the checked sequence as active: anyone finished or taken out, by this tool or in Apollo.
  // Only after the confirm screen and its tick. Apollo starts them at step 1 and still refuses opt-outs.
  async function bringBack(keys) {
    if (S.applying) { S.toast = "Wait for the write that is running to finish."; render(); return; }
    if (S.demo) { S.toast = "This is example data. Nothing was written."; S.confirm = null; render(); return; }
    const meta = S.data.meta, all = outEntries();
    const items = keys.map((k) => all.find((x) => x.key === k)).filter(Boolean);
    const col = new C.Collector({ mcp: S.mcp, store: S.store, cfg: S.cfg });
    const logStart = S.actionLog.length;
    S.applying = { kind: "bringBack", done: 0, total: items.length, label: "Bringing back" }; S.confirm = null; S.confirmAck = false; render();
    const push = (x, ok, msg) => S.actionLog.push({ at: new Date().toISOString(), uid: x.key, name: x.name, company: x.company || "", email: x.email || "", contactId: x.contactId, mailbox: x.mailbox, action: "re-added", ok, msg, reason: "Brought back by Jack", via: "bring back" });
    const groups = {};
    for (const x of items) { const why = bringBackWhyNot(x); if (why) push(x, false, why); else (groups[x.mailbox] = groups[x.mailbox] || []).push(x); }
    try {
      for (const [mailbox, group] of Object.entries(groups)) {
        for (let i = 0; i < group.length; i += 50) {
          const b = group.slice(i, i + 50);
          try {
            const res = await C.addToSequence(col, b.map((x) => x.contactId), meta.targetId, mailbox, "active");
            const skipped = R.skippedContacts((res && res.payload) || {});
            for (const x of b) skipped.has(x.contactId) ? push(x, false, `Apollo didn't add them: ${skipped.get(x.contactId)}`) : push(x, true, "Back in as active at step 1");
          } catch (e) { b.forEach((x) => push(x, false, e.message)); }
          applyProgress(b.length);
        }
      }
    } finally {
      const fresh = S.actionLog.slice(logStart);
      await saveDecisions();
      await recordHistory(fresh.map((l) => ({ at: l.at, name: l.name, company: l.company, email: l.email, contactId: l.contactId, action: "re-added", ok: l.ok, msg: l.msg || "", reason: l.reason, sequenceId: meta.targetId, sequenceName: meta.targetName, runId: meta.id, via: "Bring back" })));
      const okN = fresh.filter((l) => l.ok).length, badN = fresh.length - okN;
      S.toast = `Brought back to active: ${peopleN(okN)}${badN ? ` · ${badN} not added (see What was written on Apply)` : ""}.`;
      S.applying = false; saveBucketCounts(); render();
    }
  }

  // ---------- skip steps ----------
  // Two quick actions on a sequence's open tasks: skip the step, or take the person out of the sequence.
  // Everything else about a task (editing, completing, reassigning) stays in Apollo.
  function demoTasks(seqId) {
    const names = ["Avery Lindqvist", "Bruno Okafor", "Chen Duarte", "Dana Whitcombe", "Eli Navarro", "Farah Quist", "Gus Ambrose", "Hana Petrov", "Ines Calloway", "Jonah Reyes", "Kit Morrow", "Lena Osei"];
    const seq = (S.sequences || {})[seqId] || { name: "Example sequence" };
    const plan = [[1, "phone_call"], [1, "phone_call"], [1, "phone_call"], [1, "phone_call"], [1, "phone_call"], [3, "phone_call"], [3, "phone_call"], [4, "phone_call"], [6, "linkedin_step_message"], [6, "linkedin_step_message"], [6, "linkedin_step_message"], [1, "phone_call"]];
    return plan.map(([step, type], i) => R.adaptApolloTask({ id: `demo-task-${i}`, type, status: "scheduled", due_date: `2026-11-${String(10 + i).padStart(2, "0")}`, adherence_status: i < 8 ? "overdue" : "open",
      contact: { id: `demo-contact-${i}`, name: names[i] }, sequence: { id: seqId, name: seq.name, step_position: step } }, seqId));
  }
  async function loadSkipTasks() {
    const sk = S.skip;
    if (!sk.seqId || sk.loading || sk.running) return;
    Object.assign(sk, { loading: true, err: "", loaded: null, sel: new Set(), open: new Set(), takenOut: new Set(), progress: "Reading open tasks…" });
    render();
    if (S.demo) { const tasks = demoTasks(sk.seqId); sk.loaded = { tasks, total: tasks.length, dropped: 0, at: Date.now() }; sk.loading = false; render(); return; }
    const col = new C.Collector({ mcp: S.mcp, store: S.store, cfg: S.cfg });
    try {
      await col.loadBudget();
      const r = await C.sequenceTasks(col, sk.seqId, (n, total) => { sk.progress = `Read ${n} of ${total} open tasks…`; const el = $("#skip-prog"); if (el) el.textContent = sk.progress; });
      sk.loaded = { ...r, at: Date.now() };
      await col.saveBudget();
    } catch (e) {
      sk.err = e instanceof C.BudgetHit ? `Apollo's hourly limit for reading tasks is used up. Try again after ${new Date(e.resumeAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.` : `Couldn't read the tasks: ${e.message || e}`;
    }
    sk.loading = false; render();
  }
  // The rules check for this same sequence, if one is open: who the rules say to remove or review.
  function skipRules() {
    const sk = S.skip;
    if (!S.result || !S.data || S.data.meta.targetId !== sk.seqId) return null;
    const by = new Map();
    for (const p of S.result.people) {
      if (p.bucket !== "REMOVE" && p.bucket !== "REVIEW" && p.bucket !== "CONFLICTS") continue;
      const f = p.findings.find((x) => x.effect === (p.bucket === "REMOVE" ? "remove" : p.bucket === "REVIEW" ? "review" : "conflict"));
      by.set(p.targetContactId || p.apolloId, { bucket: p.bucket, name: p.name, reason: f ? f.reason : "" });
    }
    return { by, at: S.data.meta.finishedAt || S.data.meta.createdAt };
  }
  const RULE_TAG = { REMOVE: ["bad", "Rules: remove"], REVIEW: ["warn", "Rules: review"], CONFLICTS: ["warn", "Rules: conflict"] };
  const skipSelected = () => (S.skip.loaded ? S.skip.loaded.tasks.filter((t) => S.skip.sel.has(t.id)) : []);
  const uniqueBy = (arr, k) => { const seen = new Set(); return arr.filter((x) => (seen.has(x[k]) ? false : (seen.add(x[k]), true))); };
  async function runSkip(kind) {
    const sk = S.skip, items = skipSelected();
    if (sk.running) return;
    // Deleting enrollments always needs the tick on the confirm screen.
    if (kind === "skipRemove" && sk.mode === "remove" && !S.confirmAck) { render(); return; }
    S.confirm = null; S.confirmAck = false;
    if (!items.length) { render(); return; }
    if (S.demo) { S.toast = "This is example data. Nothing was written."; render(); return; }
    const seq = (S.sequences || {})[sk.seqId] || { name: sk.seqId };
    const col = new C.Collector({ mcp: S.mcp, store: S.store, cfg: S.cfg });
    const rules = skipRules();
    const reasonFor = (it) => sk.note.trim() || ((rules && rules.by.get(it.contactId)) || {}).reason || (kind === "skipRemove" ? "Removed from Sequence Control" : "");
    const logStart = sk.log.length;
    // Each write goes to History as it lands, not only when the whole run ends.
    const flush = historyFlusher(sk.log, logStart, (l) => ({ at: l.at, name: l.name, contactId: l.contactId, action: l.action, ok: l.ok, msg: l.msg, reason: l.reason, step: l.step, sequenceId: sk.seqId, sequenceName: seq.name, via: "Skip steps" }));
    const log = (it, action, ok, msg) => { sk.log.push({ at: new Date().toISOString(), name: it.name, contactId: it.contactId, step: it.step, typeLabel: it.typeLabel, action, ok, msg: msg || "", reason: reasonFor(it) }); flush(); };
    const doneIds = new Set();
    await col.loadBudget();
    const taskWrite = kind === "skipTasks" || kind === "completeTasks";
    const verb = kind === "completeTasks" ? ["Completing", "Completed", "Complete", "completed"] : ["Skipping", "Skipped", "Skip", "skipped"];
    if (taskWrite) {
      sk.running = { kind, done: 0, total: items.length, stop: false }; render();
      const note = sk.note.trim();
      let i = 0;
      const worker = async () => {
        while (i < items.length && !sk.running.stop) {
          const it = items[i++];
          try { await (kind === "completeTasks" ? C.completeTask : C.skipTask)(col, it.id, note); log(it, `${verb[1]} step ${it.step ?? "?"}`, true); doneIds.add(it.id); }
          catch (e) {
            if (e instanceof C.BudgetHit) { sk.running.stop = true; sk.err = `Stopped at Apollo's hourly limit. ${items.length - doneIds.size} not ${verb[3]} yet; they stay selected so you can run it again after ${new Date(e.resumeAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`; break; }
            log(it, `${verb[2]} step ${it.step ?? "?"}`, false, e.message);
          }
          sk.running.done += 1;
          const el = $("#skip-run"); if (el) el.textContent = `${verb[0]} ${sk.running.done} of ${sk.running.total}…`;
        }
      };
      await Promise.all([worker(), worker(), worker()]);
    } else if (kind === "skipRemove") {
      const people = uniqueBy(items.filter((x) => x.contactId), "contactId");
      const mode = sk.mode === "remove" ? "remove" : "stop";
      sk.running = { kind, done: 0, total: people.length, stop: false }; render();
      // A task with no Apollo contact can't be taken out: say so for each one rather than dropping it.
      for (const it of items.filter((x) => !x.contactId)) log(it, "Remove from sequence", false, "No Apollo contact on this task");
      for (let b = 0; b < people.length; b += 50) {
        const batch = people.slice(b, b + 50);
        try {
          await C.removeOrStop(col, batch.map((x) => x.contactId), sk.seqId, mode, sk.note.trim() || "Removed from Sequence Control");
          for (const it of batch) { log(it, mode === "stop" ? "Finished in sequence" : "Removed from sequence", true); for (const t of items) if (t.contactId === it.contactId) doneIds.add(t.id); }
        } catch (e) {
          if (e instanceof C.BudgetHit) { sk.err = `Stopped at Apollo's hourly limit. Run it again after ${new Date(e.resumeAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`; break; }
          for (const it of batch) log(it, "Remove from sequence", false, e.message);
        }
        sk.running.done += batch.length;
      }
      // Their other open tasks in this sequence go with them.
      const gone = new Set(people.filter((p) => items.some((t) => doneIds.has(t.id) && t.contactId === p.contactId)).map((p) => p.contactId));
      for (const t of sk.loaded.tasks) if (gone.has(t.contactId)) doneIds.add(t.id);
      for (const id of gone) sk.takenOut.add(id);
      // If the rules check for this sequence is open, log it there too so Apply knows (and can re-add).
      if (S.result && S.data && S.data.meta.targetId === sk.seqId) {
        for (const p of S.result.people) {
          const id = p.targetContactId || p.apolloId;
          if (gone.has(id)) S.actionLog.push({ at: new Date().toISOString(), uid: p.uid, name: p.name, contactId: id, action: `removed (${mode})`, ok: true, msg: "From Skip steps", reason: sk.note.trim() || "Removed from Sequence Control (Skip steps)", mailbox: p.targetMailbox });
        }
        await saveDecisions();
      }
    }
    await col.saveBudget().catch(() => {});
    await flush.all();
    sk.loaded.handled = (sk.loaded.handled || 0) + sk.loaded.tasks.filter((t) => doneIds.has(t.id)).length;
    sk.loaded.tasks = sk.loaded.tasks.filter((t) => !doneIds.has(t.id));
    for (const id of doneIds) sk.sel.delete(id);
    const ok = taskWrite ? doneIds.size : uniqueBy(items.filter((t) => doneIds.has(t.id)), "contactId").length;
    S.toast = taskWrite ? `${verb[1]} ${plural(ok, "task")} in Apollo.` : `Took ${peopleN(ok)} out of “${seq.name}”.`;
    sk.running = null; render();
  }

  // ---------- icons ----------
  const ICONS = {
    doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/>',
    check: '<path d="M4 12.5l5 5L20 6.5"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    play: '<path d="M7 5l12 7-12 7z"/>', review: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 13h8M8 17h5"/>',
    send: '<path d="M4 12l16-8-6 16-2.5-6.5z"/>', rules: '<path d="M6 4h9l3 3v13H6z"/><path d="M9 10h6M9 14h6M9 18h4"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
    filter: '<path d="M4 6h16M7 12h10M10 18h4"/>', download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
    alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.5v.5"/>', plug: '<path d="M9 3v5M15 3v5M7 8h10v4a5 5 0 01-10 0zM12 17v4"/>',
    minus: '<path d="M5 12h14"/>', prompt: '<path d="M5 5h14v10H9l-4 4z"/><path d="M9 9h6M9 12h4"/>', skip: '<path d="M5 5l9 7-9 7z"/><path d="M18 5v14"/>',
    mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="1.5"/><path d="M4 7l8 6 8-6"/>',
    phone: '<path d="M6 4h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 4 6a2 2 0 0 1 2-2z"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    layers: '<path d="M12 4l8 4-8 4-8-4z"/><path d="M4 12l8 4 8-4M4 16l8 4 8-4"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>', spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  };
  const icon = (k, cls = "") => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[k] || ""}</svg>`;

  // ---------- rendering ----------
  function render() {
    const el = $("#app");
    if (!el) return;
    const banners = `${S.demo ? demoBanner() : ""}${S.creditAlert ? `<div class="alert">${icon("alert")}<div><strong>Apollo reported ${S.creditAlert.n} credit${S.creditAlert.n === 1 ? "" : "s"} spent by ${esc(S.creditAlert.tool)}</strong><span>This tool should never spend credits, so Apollo reads were stopped for this check. Nothing else will be spent. Tell Claude which check this was.</span></div><button class="icon-btn" data-act="credit-x" aria-label="Dismiss">${icon("x")}</button></div>` : ""}${S.toast ? `<div class="toast" role="status">${icon("check")}<span>${esc(S.toast)}</span><button class="icon-btn" data-act="toast-x" aria-label="Dismiss">${icon("x")}</button></div>` : ""}`;
    const overlays = `${S.detail ? drawer() : ""}${S.confirm ? confirmBox() : ""}${S.actorAsk && !S.demo ? actorPicker() : ""}${S.push ? pushPanel() : ""}`;
    // Follow-ups is its own app in a kept-alive element. While it's open, a re-render (a check
    // running in the background ticks this often) updates everything around it and leaves it
    // untouched, so a draft being typed never loses focus or text.
    const shell = el.querySelector(":scope > .shell");
    if (S.view === "followups" && shell && el.querySelector("#cfu-slot")) {
      shell.className = `shell ${S.sideMini ? "mini" : ""}`;
      shell.querySelector("aside.side").outerHTML = sidebar();
      const pb = shell.querySelector(".pagebar"); if (pb) pb.outerHTML = pagebar();
      const bn = el.querySelector("#cfu-banners"); if (bn) bn.innerHTML = banners;
      [...el.children].forEach((c) => { if (c !== shell) c.remove(); });
      el.insertAdjacentHTML("beforeend", overlays);
      return;
    }
    const tw = el.querySelector(".table-wrap"), scroll = tw ? tw.scrollTop : 0;
    const db = el.querySelector(".drawer-body"), dscroll = db ? db.scrollTop : 0;
    el.innerHTML = `<div class="shell ${S.sideMini ? "mini" : ""}">${sidebar()}<div class="main">${pagebar()}<div class="content">${S.view === "followups" ? `<div id="cfu-banners">${banners}</div>` : banners}${
      S.view === "check" ? viewCheck() : S.view === "review" ? viewReview() : S.view === "apply" ? viewApply() : S.view === "skip" ? viewSkip() : S.view === "rules" ? viewRules() : S.view === "history" ? viewHistory() : S.view === "prompts" ? viewPrompts() : S.view === "generator" ? viewGenerator() : S.view === "builder" ? viewBuilder() : S.view === "docs" ? viewDocs() : S.view === "followups" ? viewFollowups() : viewSettings()}</div></div></div>${overlays}`;
    if (S.view === "followups") mountFollowUps();
    const tw2 = el.querySelector(".table-wrap"); if (tw2) tw2.scrollTop = scroll;
    const db2 = el.querySelector(".drawer-body"); if (db2) db2.scrollTop = dscroll;
    // The page header stays on top while scrolling; panels that stick sit right under it.
    const pb = document.querySelector(".pagebar"); if (pb) document.documentElement.style.setProperty("--pagebar-h", `${pb.offsetHeight}px`);
    layoutPass(el);
  }
  // ---------- Layout: fold any section, resize any box, drag the Generator's split. Remembered per browser. ----------
  const UI_KEY = "sh-layout-v1";
  const UI = (() => { try { const x = JSON.parse(localStorage.getItem(UI_KEY) || "{}"); return { fold: x.fold || {}, h: x.h || {}, split: x.split || 0 }; } catch { return { fold: {}, h: {}, split: 0 }; } })();
  const saveUI = () => { try { localStorage.setItem(UI_KEY, JSON.stringify(UI)); } catch { /* layout is a convenience; nothing breaks without it */ } };
  // A section's name: its heading's own words, without the help popover inside it.
  const keyText = (n) => { if (!n) return ""; const c = n.cloneNode ? n.cloneNode(true) : n; if (c.querySelectorAll) c.querySelectorAll(".info, .ui-fold, [role='tooltip'], .info-pop").forEach((x) => x.remove()); return String(c.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60); };
  const foldBtn = (key, folded, label) => `<button type="button" class="ui-fold" data-fold="${esc(key)}" aria-expanded="${!folded}" title="${folded ? "Show" : "Hide"} ${esc(label)}">${folded ? "▸" : "▾"}</button>`;
  /** After each render: fold buttons on sections, saved box sizes, and the Generator's split. */
  function layoutPass(root) {
    const view = S.view;
    const mark = (box, head, key, label) => {
      if (!box || !head || box.dataset.foldKey) return;
      box.dataset.foldKey = key; head.classList.add("ui-fold-head");
      head.insertAdjacentHTML("afterbegin", foldBtn(key, !!UI.fold[key], label));
      box.classList.toggle("ui-folded", !!UI.fold[key]);
    };
    // Cards with a heading (not the Generator's output, whose header stays pinned).
    root.querySelectorAll(".content section.card:not(.gen-out)").forEach((c) => {
      const head = c.querySelector(":scope > .card-head") || c.querySelector(":scope > .gen-out-head") || c.querySelector(":scope > h2, :scope > h3");
      if (head) mark(c, head, `${view}:card:${keyText(head.querySelector("h2, h3") || head)}`, keyText(head.querySelector("h2, h3") || head));
    });
    // Generator setup steps, and every prompt field.
    root.querySelectorAll(".gen-setup .gen-step").forEach((st) => {
      const h = st.querySelector(".gen-step-h") || st.querySelector("h3");
      if (h) mark(st, h, `${view}:step:${keyText(st.querySelector("h3"))}`, keyText(st.querySelector("h3")));
    });
    root.querySelectorAll(".gen-field").forEach((f) => {
      const h = f.querySelector(".gen-field-h"); if (!h) return;
      const where = f.closest(".gen-seq-step") ? `seq${S.gen.seqAt}` : "out";
      mark(f, h, `${view}:field:${where}:${keyText(h.firstChild && h.firstChild.nodeType === 3 ? { textContent: h.firstChild.textContent } : h)}`, "this box");
    });
    // Resizable boxes keep the size you gave them.
    root.querySelectorAll(".content .prm-pre, .content textarea.input").forEach((b, i) => {
      const f = b.closest(".gen-field, .field, .prm-block, .card");
      const k = `${view}:box:${keyText(f && (f.querySelector(".gen-field-h, span, h3, h2") || f)) || i}`;
      b.dataset.rk = k; b.classList.add("ui-resize");
      if (UI.h[k]) b.style.height = `${UI.h[k]}px`;
    });
    // The Generator's two columns: a handle between them, dragged to give either side more room.
    const shell = root.querySelector(".gen-shell");
    if (shell && !shell.querySelector(":scope > .gen-split")) {
      const left = shell.querySelector(":scope > .gen-setup");
      if (left) { left.insertAdjacentHTML("afterend", `<div class="gen-split" role="separator" aria-orientation="vertical" tabindex="0" title="Drag to resize. Double click to reset."></div>`); }
      if (UI.split) shell.style.setProperty("--gen-left", `${UI.split}px`);
    }
  }
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest(".ui-fold"); if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const k = b.dataset.fold, box = b.closest("[data-fold-key]"); if (!box) return;
    const now = !UI.fold[k]; if (now) UI.fold[k] = true; else delete UI.fold[k]; saveUI();
    box.classList.toggle("ui-folded", now); b.textContent = now ? "▸" : "▾"; b.setAttribute("aria-expanded", String(!now)); b.title = `${now ? "Show" : "Hide"} ${b.title.replace(/^(Show|Hide) /, "")}`;
  }, true);
  document.addEventListener("pointerup", () => {
    let changed = false;
    document.querySelectorAll(".ui-resize[data-rk]").forEach((b) => { const h = parseInt(b.style.height, 10); if (h && UI.h[b.dataset.rk] !== h) { UI.h[b.dataset.rk] = h; changed = true; } });
    if (changed) saveUI();
  });
  document.addEventListener("pointerdown", (ev) => {
    const sp = ev.target.closest(".gen-split"); if (!sp) return;
    ev.preventDefault();
    const shell = sp.closest(".gen-shell"), x0 = shell.getBoundingClientRect().left;
    const move = (e) => { const w = Math.max(280, Math.min(e.clientX - x0, shell.clientWidth - 420)); UI.split = Math.round(w); shell.style.setProperty("--gen-left", `${UI.split}px`); };
    const up = () => { document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); saveUI(); };
    document.addEventListener("pointermove", move); document.addEventListener("pointerup", up);
  });
  document.addEventListener("dblclick", (ev) => { const sp = ev.target.closest(".gen-split"); if (!sp) return; UI.split = 0; saveUI(); sp.closest(".gen-shell").style.removeProperty("--gen-left"); });
  document.addEventListener("keydown", (ev) => {
    const sp = ev.target.closest && ev.target.closest(".gen-split"); if (!sp || !["ArrowLeft", "ArrowRight"].includes(ev.key)) return;
    const shell = sp.closest(".gen-shell"), cur = UI.split || shell.querySelector(".gen-setup").getBoundingClientRect().width;
    UI.split = Math.max(280, Math.min(cur + (ev.key === "ArrowRight" ? 40 : -40), shell.clientWidth - 420)); shell.style.setProperty("--gen-left", `${UI.split}px`); saveUI(); ev.preventDefault();
  });
  // ----- Follow-ups (Call Follow-ups, built from followups/ into followups.bundle.js) -----
  let cfuHost = null;
  function viewFollowups() {
    if (!window.SH_FOLLOWUPS) return `<section class="card"><p class="muted">The Follow-ups tab didn't load with this build.</p></section>`;
    return `<div id="cfu-slot"></div>`;
  }
  function mountFollowUps() {
    const slot = $("#cfu-slot");
    if (!slot || !window.SH_FOLLOWUPS) return;
    if (!cfuHost) { cfuHost = document.createElement("div"); cfuHost.className = "cfu-host"; window.SH_FOLLOWUPS.mount(cfuHost); }
    slot.appendChild(cfuHost);
  }
  function renderProgress() { const el = $("#progress"); if (el) el.outerHTML = progressCard(); }
  function renderSaved() { const el = $("#saved"); if (el) el.textContent = S.saved; }

  function sidebar() {
    const counts = S.result ? Object.fromEntries(BUCKETS.map((b) => [b, S.result.people.filter((p) => p.bucket === b).length])) : null;
    const pl = S.result ? plan() : null;
    const toWrite = pl ? pl.removeHere.length + pl.finishElsewhere.length + pl.moveTo.length : 0;
    const items = [
      { group: "Clean sequences" },
      ["check", "play", "Run a check", S.collector ? `<span class="badge live">running</span>` : ""],
      ["review", "review", "Review", counts ? `<span class="badge">${counts.REMOVE + counts.REVIEW + counts.CONFLICTS}</span>` : "", !S.result],
      ["apply", "send", "Apply", toWrite ? `<span class="badge">${toWrite}</span>` : "", !S.result],
      ["skip", "skip", "Skip steps", S.skip.running ? `<span class="badge live">running</span>` : ""],
      ["history", "clock", "History", ""],
      { group: "Calls" },
      ["followups", "send", "Follow-ups", ""],
      { group: "Prompts" },
      ["prompts", "prompt", "Prompt library", S.prompts ? `<span class="badge quiet">${S.prompts.filter(P.isActive).length} live</span>` : ""],
      ["generator", "spark", "Sequence Generator", ""],
      { group: "Setup" },
      ["rules", "rules", "Rules", `<span class="badge quiet">${R.RULES.length - (S.cfg.disabledRules || []).length} on</span>`],
      ["settings", "gear", "Settings", ""],
      ["docs", "doc", "Documentation", ""],
    ];
    const meta = S.data && S.data.meta;
    const conns = C.MANIFEST.map((m) => { const st = connState(m.server); return `<li><span class="dot d-${st.key}"></span>${esc(CONNECTOR_INFO[m.server].short)}<span class="conn-st">${esc(st.label)}</span></li>`; }).join("")
      + (() => { const st = trellusState(); return `<li title="${esc(st.title)}"><span class="dot d-${st.key}"></span>Trellus<span class="conn-st">${esc(st.label)}</span></li>`; })();
    const needAllow = !S.demo && C.MANIFEST.some((m) => connState(m.server).key === "ask");
    return `<aside class="side"><div class="brand"><span class="mark" aria-hidden="true">${icon("check")}</span><div class="brand-t"><div class="title">Sequence Control</div><div class="by">Wired CIO</div></div><button class="side-mini-btn" data-act="side-mini" aria-label="${S.sideMini ? "Expand the menu" : "Collapse the menu"}" title="${S.sideMini ? "Expand the menu" : "Collapse the menu to make the page wider"}" aria-expanded="${!S.sideMini}">${S.sideMini ? "»" : "«"}</button></div>
      <nav class="nav" aria-label="Main">${items.map((it) => it.group ? `<div class="nav-group">${esc(it.group)}</div>` : (([v, ic, label, badge, off]) => `<button class="nav-item ${S.view === v ? "on" : ""}" data-act="view" data-v="${v}" ${off ? "disabled" : ""} title="${esc(label)}">${icon(ic)}<span>${label}</span>${badge}</button>`)(it)).join("")}</nav>
      ${meta ? `<div class="side-run"><div class="eyebrow">Open check</div><div class="run-name">${esc(meta.targetName)}</div><div class="run-meta">${esc(runStatusText(meta))}</div></div>` : ""}
      <div class="side-conn"><button class="eyebrow src-toggle" data-act="toggle-sources" aria-expanded="${S.sourcesOpen}">Sources <span class="src-sum">${S.sourcesOpen ? "▾" : `▸ ${C.MANIFEST.filter((m) => connState(m.server).key === "ok").length}/${C.MANIFEST.length} on`}</span></button>${S.sourcesOpen ? `<ul>${conns}</ul>` : ""}${needAllow ? `<button class="btn sm block" data-act="allow-all">${icon("plug")}Allow all sources</button>` : ""}</div>
      ${S.demo ? "" : `<div class="side-actor"><span class="avatar sm">${esc(initials(S.actor ? S.actor.name : "?"))}</span><div><div class="eyebrow">Using as</div><div class="actor-name">${esc(S.actor ? S.actor.name : "Not chosen")}</div></div><button class="link" data-act="actor-change">Change</button></div>`}</aside>`;
  }
  const isLive = (r) => !!(S.collector && S.runningData && S.runningData.meta.id === r.id);
  const liveElsewhere = (r) => r.status === "running" && !isLive(r) && r.heartbeat && Date.now() - r.heartbeat < 120000;
  const stepsText = (steps) => (steps && steps.length ? `${steps.length === 1 ? "step" : "steps"} ${steps.join(", ")}` : "all steps");
  function seqSteps(seq) {
    if (!seq) return [];
    if (seq.steps && seq.steps.length) return [...seq.steps].sort((a, b) => a.position - b.position);
    return Array.from({ length: seq.numSteps || 0 }, (_, i) => ({ position: i + 1, type: "" }));
  }
  function runStatusText(r) {
    const t = runStatusCore(r);
    const b = r.batch ? `Batch added ${batchWhen(r.batch)} · ` : "";
    return r.steps && r.steps.length ? `${b}${stepsText(r.steps)[0].toUpperCase()}${stepsText(r.steps).slice(1)} only · ${t}` : `${b}${t}`;
  }
  function runStatusCore(r) {
    if (liveElsewhere(r)) return "Running in another tab or window.";
    if (r.status === "running" && !isLive(r)) return "Interrupted before it finished. Resume to pick up where it stopped.";
    if (r.status === "done") return `${plural(r.counts && r.counts.people != null ? r.counts.people : 0, "contact")} · checked ${fmtDate(r.finishedAt || r.createdAt)}`;
    if (r.status === "paused") return r.resumeAt && R.toMs(r.resumeAt) > Date.now()
      ? `Paused at Apollo's hourly limit. Resumes on its own at ${new Date(r.resumeAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} while this page is open.`
      : "Paused. Resume to pick up where it stopped.";
    if (r.status === "error") return "Stopped on an error";
    return "Running";
  }
  function pagebar() {
    const titles = {
      check: ["Run a check", "Pick an Apollo sequence. Every contact, and their company, is checked against every rule."],
      review: ["Review", S.data ? `${S.data.meta.targetName} · decide Finish or Keep for each person` : ""],
      apply: ["Apply", "Nothing has been written to Apollo yet. Each step asks you to confirm, with every contact listed."],
      skip: ["Skip steps", "Pick a sequence, see its open tasks by step, and skip a step or take people out. Everything else stays in Apollo."],
      rules: ["Rules", "What gets someone removed, flagged or kept. Changes apply to the open check right away."],
      docs: ["Documentation", "What this tool does, how each screen works, and what's been built."],
      settings: ["Settings", "Sources and live call sequences. Apollo credits used by this tool: none. It only reads your own Apollo records, and anything that would spend credits is blocked."],
      prompts: ["Prompt library", "Each rep's sequences step by step, with the live system and user prompt on every email step, and the drafts you're working on."],
      generator: ["Sequence Generator", "Build a first email prompt aimed at a Dynamics, M365/Azure or Wired CIO service angle, then the follow ups and close out from it, and save them as drafts."],
      builder: ["Sequence builder", "Turn an area like CSP or licensing into a whole sequence, with a prompt on every email step."],
      history: ["History", "Every check you've run, and everyone removed, finished, skipped or re-added, with why."],
      followups: ["Follow-ups", "Calls by rep, disposition and date, each drafted into a follow-up email from the Trellus transcript. Create Outlook draft only saves a draft; nothing is ever sent from here."],
    };
    const [t, sub] = titles[S.view];
    let right = "";
    if (S.view === "review" && S.result) {
      const pl = plan();
      right = `<button class="btn primary" data-act="view" data-v="apply">${icon("send")}Review and apply${pl.removeHere.length ? ` (${pl.removeHere.length})` : ""}</button>`;
    }
    if (S.view === "builder") right = `<button class="btn" data-act="view" data-v="generator">${icon("spark")}Generator</button>`;
    if (S.view === "generator") right = `<button class="btn" data-act="view" data-v="prompts">${icon("prompt")}Prompt library</button>`;
    if (S.view === "prompts") right = `<button class="btn primary" data-act="prm-sync" ${S.prm.syncing || S.demo || !S.mcp ? "disabled" : ""} title="${S.demo ? "Example data: nothing to sync." : "Re-reads your sequence list from Apollo (so a sequence you just made shows up), then the live prompts of every sequence in the library. Read only, 0 credits."}">${S.prm.syncing || S.seqLoading ? "Refreshing…" : "↻ Refresh all from Apollo"}</button>`;
    if (S.view === "rules" || S.view === "settings") right = `<span class="saved" id="saved" aria-live="polite">${esc(S.saved)}</span>`;
    return `<header class="pagebar"><div class="pb-text"><h1>${esc(t)}</h1>${sub ? `<p>${esc(sub)}</p>` : ""}</div><div class="pb-actions">${right}</div></header>`;
  }
  const demoBanner = () => `<div class="banner">${icon("alert")}<div><strong>Example data.</strong> Every person and company here is made up. Open this page in claude.ai to check a real Apollo sequence through your own connectors. Nothing here writes anywhere.</div></div>`;

  // ----- Run a check -----
  function viewCheck() {
    const seqs = viewSeqs();
    const pick = S.sequences && S.sequences[S.newRun.seqId];
    const product = S.newRun.product || productFor(pick);
    const callPick = pick ? callSequencesFor(product, pick.id) : { ids: [], auto: false };
    const callSeqs = callPick.ids.map(seqName);
    const running = S.collector != null;
    const conns = C.MANIFEST.map((m) => connState(m.server));
    const notReady = conns.filter((c) => c.key !== "ok").length;
    const unfinished = pick ? S.runs.find((r) => r.targetId === pick.id && r.status !== "done" && !r.demo && !r.archived) : null;
    const checklist = pick ? [
      [true, "Sequence", `${pick.numSteps} steps · ${isEmailOnly(pick) ? "email only" : "mixed channels"} · ${pick.delivered ? "has sent, so removals stop people and keep their history" : "never sent, so removals take people out cleanly"}`, ""],
      [callSeqs.length > 0, product === "both" ? "Live call sequences, both products" : "Live call sequence", product === "both" && callPick.byProduct
        ? ["dynamics", "m365"].map((p) => { const bp = callPick.byProduct[p] || { ids: [] }; return `${p === "m365" ? "M365 / Azure" : "Dynamics 365"}: ${bp.ids.length ? bp.ids.map(seqName).join(", ") + (bp.auto ? " (found automatically)" : "") : "none found"}`; }).join(" · ")
        : callSeqs.length ? `${callSeqs.join(", ")}${callPick.auto ? " (found automatically; pick your own in Settings)" : ""}` : "None found for this product, so rules 13 and 14 are skipped.", callSeqs.length ? "" : `<button class="link" data-act="view" data-v="settings">Pick in Settings</button>`],
      [notReady === 0, "Sources", notReady === 0 ? "All allowed" : `${plural(notReady, "source")} not allowed yet`, notReady === 0 ? "" : `<button class="link" data-act="allow-all">Allow all</button>`],
    ] : [];
    return `<div class="grid-2">
      <section class="card hero-card">
        ${S.demo ? `<p class="muted">Not available with example data.</p>` : `
        <div class="seq-head"><label class="lbl" for="seq-pick">${S.multi ? "Which sequences?" : "Which sequence?"}</label>${S.sequences ? `<div class="seq-tools">${ownerSwitch()}${seqRefresh()}<button class="btn sm ${S.multi ? "active" : ""}" data-act="multi-toggle" aria-pressed="${!!S.multi}" ${running || S.starting ? "disabled" : ""}>${S.multi ? "Pick one" : "Pick several"}</button></div>` : ""}</div>
        ${S.multi && S.sequences ? multiPicker(seqs, running) : S.sequences ? `<select id="seq-pick" class="input xl" data-act="pick-seq"><option value="">Choose an Apollo sequence…</option>${seqs.map((s) => `<option value="${esc(s.id)}" ${s.id === S.newRun.seqId ? "selected" : ""}>${esc(s.name)}${s.active ? "" : " (inactive)"}</option>`).join("")}</select>`
          : `<div class="input xl ghosted">${S.seqLoading ? "Loading your sequences…" : `<button class="link" data-act="load-seqs">Load my sequences</button>`}</div>`}
        ${pick && !S.multi ? `<div class="row-gap mt"><span class="lbl inline-lbl">Product</span>${productChips(product, "pick-product")}<span class="muted small">One or both. Remembered for this sequence; you can change it on Review too.</span></div>
          ${batchPicker(pick)}
          ${stepPicker(pick)}
          <ul class="checklist">${checklist.map(([ok, k, v, act]) => `<li class="${ok ? "ok" : "warn"}">${icon(ok ? "check" : "alert")}<div><strong>${k}</strong><span>${esc(v)}</span>${act}</div></li>`).join("")}</ul>
          <p class="note">Only people still active or paused in the sequence are checked. A check uses 0 Apollo credits: every lookup is a free read. Each person takes about one Apollo call, plus a few shared bulk reads per check. Apollo allows about 400 calls an hour, so a big sequence may pause at that limit and pick up on its own where it stopped.</p>` : ""}
        ${(pick && !S.multi) || S.queue.length ? `<div class="queue"><div class="queue-head"><span class="lbl inline-lbl">Queue</span>${pick && !S.queue.some((q) => q.seqId === pick.id) && !(running && S.runningData && S.runningData.meta.targetId === pick.id) ? `<button class="btn sm" data-act="queue-add">${running ? "Check this one next" : "＋ Add to queue"}</button>` : ""}</div>
          ${S.queue.length ? `<ol class="queue-list">${S.queue.map((q, i) => `<li><span>${esc(seqName(q.seqId))}</span><span class="muted small">${productLabel(q.product)}${q.steps && q.steps.length ? ` · ${esc(stepsText([...q.steps].sort((a, b) => a - b)))}` : ""}${q.batch ? ` · batch added ${esc(batchWhen(q.batch))}` : ""}</span><button class="icon-btn" data-act="queue-del" data-i="${i}" aria-label="Remove ${esc(seqName(q.seqId))} from the queue">${icon("x")}</button></li>`).join("")}</ol><p class="muted small">The first opens in Review when it's done. The next one checks in the background while you review, and Next sequence opens it.</p>` : `<p class="muted small">Add sequences here to check them one after another.</p>`}</div>` : ""}
        ${S.multi ? "" : `${unfinished ? `<div class="resume-box">${icon("play")}<div><strong>This sequence has a check in progress.</strong><span>${esc(phaseLabel(unfinished))}. Resuming keeps everything already checked, so it's much faster than starting over.</span></div></div>` : ""}
        <div class="card-foot">${unfinished ? `<button class="btn ghost" data-act="start-run" ${running || !product ? "disabled" : ""}>Start over</button><button class="btn primary lg" data-act="resume-run" data-id="${esc(unfinished.id)}" ${running ? "disabled" : ""}>${icon("play")}Resume check</button>`
          : `<button class="btn primary lg" data-act="start-run" ${!pick || running || !product || S.starting ? "disabled" : ""}>${icon("play")}${S.starting ? "Starting…" : "Start check"}</button>`}</div>`}`}
      </section>
      <div class="stack">${S.progress || (S.data && S.data.meta.status !== "done" && !S.demo) ? progressCard() : ""}${pastRuns()}</div></div>`;
  }
  // Several sequences at once: each gets its own check, run one after another, and Review switches between them.
  function multiPicker(seqs, running) {
    const picked = S.multi;
    const ids = [...picked].filter((id) => S.sequences[id]), n = ids.length;
    // Apollo's "scheduled" count is the best free estimate of who's still active. About one Apollo call per person.
    const est = ids.reduce((a, id) => a + (S.sequences[id].scheduled || 0), 0);
    const hrs = Math.ceil(est / 380);
    const noProd = ids.filter((id) => !productFor(S.sequences[id]));
    return `<div class="multi-pick">
      <div class="multi-tools"><span class="muted small">${n ? `${n} picked` : "Tick the sequences to check"}</span>${n ? `<button class="link" data-act="multi-clear">Clear</button>` : ""}</div>
      <ul class="multi-list">${seqs.map((s) => { const on = picked.has(s.id); const prod = productFor(s);
        return `<li class="${on ? "on" : ""}"><label><input type="checkbox" data-act="multi-seq" data-id="${esc(s.id)}" ${on ? "checked" : ""}><span class="ml-name">${esc(s.name)}${s.active ? "" : ` <span class="muted">(inactive)</span>`}</span></label>${on ? productChips(prod, "multi-product", `data-id="${esc(s.id)}"`) : `<span class="muted small">${esc(productLabel(prod))}</span>`}</li>`; }).join("")}</ul>
      ${n > 1 && est ? `<div class="batch-box ${hrs > 1 ? "warn" : "ok"}">${icon(hrs > 1 ? "alert" : "check")}<div><strong>About ${peopleN(est)} across ${n} sequences</strong><span>${hrs > 1 ? `That's more than Apollo's hourly limit (about 400 calls), so this takes about ${hrs} hours. It pauses at the limit and carries on by itself while this page is open. Results are just as accurate; it only takes longer.` : "Fits inside one hour of Apollo calls."} Estimate from Apollo's scheduled count, so the real number may differ.</span></div></div>` : ""}
      ${noProd.length ? `<p class="warn small">Pick a product for ${noProd.map((id) => `“${esc(S.sequences[id].name)}”`).join(", ")} before starting.</p>` : ""}
      <p class="note">Each sequence gets its own check, run one after another without waiting. Everyone still active or paused is checked, on every step. Set the product for each ticked sequence: Dynamics 365, M365 / Azure, or both. It's remembered per sequence. The first opens in Review as soon as it's done while the rest keep checking in the background. Each sequence gets a tab with its own Finish, Review, Keep and Conflicts, and you apply each one on its own. Apollo's hourly limit is shared, so a long list may pause and pick up on its own.</p>
      <div class="card-foot"><button class="btn primary lg" data-act="multi-start" ${n < 1 || noProd.length || running || S.starting ? "disabled" : ""}>${icon("play")}${S.starting ? "Starting…" : n > 1 ? `Check ${n} sequences` : "Start check"}</button></div>
    </div>`;
  }
  // "Who to check": everyone, or only the last batch added (read from Apollo, confirmed by you first).
  const fmtWhen = (iso, withDay = true) => new Date(iso).toLocaleString([], withDay ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } : { hour: "numeric", minute: "2-digit" });
  function batchWhen(b) {
    const sameDay = new Date(b.from).toDateString() === new Date(b.to).toDateString();
    if (b.from === b.to) return fmtWhen(b.from);
    return sameDay ? `${fmtWhen(b.from)} to ${fmtWhen(b.to, false)}` : `${fmtWhen(b.from)} to ${fmtWhen(b.to)}`;
  }
  const batchBy = (b) => (b.by || []).map((id) => (S.cfg.users || {})[id]).filter(Boolean).join(", ");
  function batchPicker(pick) {
    const chosen = S.newRun.batch && S.newRun.batch.seqId === pick.id ? S.newRun.batch : null;
    const pk = S.batchPeek && S.batchPeek.seqId === pick.id ? S.batchPeek : null;
    const head = `<span class="lbl inline-lbl">Who to check</span><div class="chips" role="group" aria-label="Who to check">
        <button class="chip-btn ${!chosen && !pk ? "on" : ""}" data-act="batch-all" aria-pressed="${!chosen && !pk}">Everyone</button>
        <button class="chip-btn ${chosen || pk ? "on" : ""}" data-act="batch-peek" aria-pressed="${!!(chosen || pk)}" ${pk && pk.loading ? "disabled" : ""}>Last batch added</button></div>`;
    let body = `<p class="muted small">Checks everyone active or paused in the sequence.</p>`;
    if (chosen) {
      body = `<div class="batch-box ok">${icon("check")}<div><strong>Checking the batch added ${esc(batchWhen(chosen))}</strong><span>${peopleN(chosen.live)} still active or paused, of ${chosen.count} added${batchBy(chosen) ? ` by ${esc(batchBy(chosen))}` : ""}. Everyone added at other times is skipped.</span>
        <div class="row-gap mt"><button class="link" data-act="batch-change">Change</button></div></div></div>`;
    } else if (pk && pk.loading) {
      body = `<p class="muted small">Reading who's in the sequence and when they were added… (free read, 0 credits)</p>`;
    } else if (pk && pk.error) {
      body = `<div class="batch-box warn">${icon("alert")}<div><strong>Couldn't read the sequence</strong><span>${esc(pk.error)}</span><div class="row-gap mt"><button class="btn sm" data-act="batch-peek">Try again</button></div></div></div>`;
    } else if (pk && !(pk.batches || []).length) {
      body = `<p class="muted small">Apollo has no added date for anyone in this sequence, so there's no batch to pick. Check everyone instead.</p>`;
    } else if (pk) {
      const b = pk.batches[pk.idx];
      const older = pk.idx + 1 < pk.batches.length;
      body = `<div class="batch-box">${icon("search")}<div><strong>${pk.idx === 0 ? "Last batch added" : `Batch ${pk.idx + 1} back`}: ${plural(b.count, "contact")}, ${esc(batchWhen(b))}${batchBy(b) ? ` by ${esc(batchBy(b))}` : ""}</strong>
        <span>${peopleN(b.live)} still active or paused would be checked. Is this the batch you mean?</span>
        <div class="row-gap mt"><button class="btn sm" data-act="batch-yes">Yes, check this batch</button>${older ? `<button class="btn sm ghost" data-act="batch-older">No, show the one before</button>` : `<span class="muted small">No earlier batch.</span>`}${pk.idx > 0 ? `<button class="link" data-act="batch-newer">Back to newer</button>` : ""}</div></div></div>`;
    }
    return `<div class="step-pick mt">${head}${body}</div>`;
  }
  async function peekBatches(seq) {
    S.batchPeek = { seqId: seq.id, loading: true, idx: 0, batches: null, error: null };
    S.newRun.batch = null; render();
    try {
      const col = new C.Collector({ mcp: S.mcp, store: S.store, cfg: S.cfg });
      const people = await C.sequenceContacts(col, seq.id);
      if (S.batchPeek && S.batchPeek.seqId === seq.id) S.batchPeek.batches = R.findBatches(people, seq.id);
    } catch (e) {
      if (S.batchPeek && S.batchPeek.seqId === seq.id) S.batchPeek.error = (e && e.message) || "Apollo couldn't be reached.";
    }
    if (S.batchPeek && S.batchPeek.seqId === seq.id) S.batchPeek.loading = false;
    render();
  }
  function stepPicker(pick) {
    const steps = seqSteps(pick);
    if (!steps.length) return "";
    const on = new Set(S.newRun.steps || []);
    const all = on.size === 0;
    return `<div class="step-pick mt"><span class="lbl inline-lbl">Steps to check</span>
      <div class="chips" role="group" aria-label="Steps to check">
        <button class="chip-btn ${all ? "on" : ""}" data-act="pick-step" data-v="all" aria-pressed="${all}">All steps</button>
        ${steps.map((st) => `<button class="chip-btn ${on.has(st.position) ? "on" : ""}" data-act="pick-step" data-v="${esc(st.position)}" aria-pressed="${on.has(st.position)}">${esc(st.position)}${st.type ? ` · ${esc(typeText(st.type))}` : ""}</button>`).join("")}
      </div>
      <p class="muted small">${all ? "Checks everyone active or paused in the sequence." : `Checks only people sitting on ${esc(stepsText([...on].sort((a, b) => a - b)))}. Everyone else is skipped before any lookups, so the check is faster and uses fewer of Apollo's hourly calls.`}</p></div>`;
  }
  function phaseLabel(r) {
    const n = r.counts && r.counts.people;
    if (r.phase === "people" && r.retryList) return `Rechecking ${r.cursor || 0} of ${r.retryList.length} people Apollo couldn't reach`;
    if (r.phase === "people") return `${r.cursor || 0} of ${n || "?"} people checked`;
    if (r.phase === "companies") return `All ${n || ""} people checked; companies ${r.cursor ? `${r.cursor} done` : "next"}`;
    return "Just started";
  }
  function progressCard() {
    const meta = (S.runningData || S.data) && (S.runningData || S.data).meta;
    if (!meta) return `<div id="progress"></div>`;
    const p = S.progress || {};
    const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
    const idx = PHASES.findIndex(([k]) => k === meta.phase);
    const running = !!S.collector;
    return `<section class="card" id="progress" aria-live="polite"><div class="card-head"><div><h2>${esc(meta.targetName)}</h2><p class="muted">${esc(runStatusText(meta))}</p></div>
      ${running ? `<button class="btn" data-act="stop-run">Stop</button>` : meta.status !== "done" ? `<button class="btn primary" data-act="resume-run" data-id="${esc(meta.id)}">${icon("play")}Resume</button>` : ""}</div>
      ${meta.status === "error" ? `<div class="alert">${icon("alert")}<div><strong>Stopped on an error</strong><span>${esc(meta.error)}</span><span class="muted">Resume picks up where it stopped.</span></div></div>` : ""}
      <ol class="phases">${PHASES.slice(0, -1).map(([k, label], i) => {
        const state = meta.status === "done" || i < idx ? "done" : i === idx ? (running ? "now" : "paused") : "todo";
        return `<li class="ph-${state}"><span class="ph-dot">${state === "done" ? icon("check") : ""}</span><div><span>${esc(label)}</span>${state === "now" ? `<div class="bar"><span style="width:${pct}%"></span></div><small>${esc(p.label || "")} · ${p.done || 0} of ${p.total || 0}${etaText(p) ? ` · ${etaText(p)}` : ""}${p.stepAt ? ` · on this step ${ago(p.stepAt)}` : ""}</small>${p.waiting && Date.now() - p.waitingAt < 130000 ? `<div class="waiting">${icon("alert")}${esc(p.waiting)}</div>` : ""}` : ""}</div></li>`;
      }).join("")}</ol>
      ${(p.log || []).length ? `<details class="log-wrap"><summary>Activity log</summary><pre class="log">${esc(p.log.join("\n"))}</pre></details>` : ""}</section>`;
  }
  function pastRunRow(r, running) {
    const archived = !!r.archived, live = isLive(r) || liveElsewhere(r);
    const pickable = !r.demo && !busyRun(r) && !S.storage.bulk;
    return `<li class="${S.storage.sel.has(r.id) ? "picked" : ""}"><div class="run-main">${!S.demo && S.persistent ? `<input type="checkbox" class="run-pick" data-act="run-pick" data-id="${esc(r.id)}" ${S.storage.sel.has(r.id) ? "checked" : ""} ${pickable ? "" : "disabled"} aria-label="Select ${esc(r.targetName)}">` : ""}<span class="run-dot rs-${esc(r.status === "running" && !isLive(r) ? "paused" : r.status)}"></span><div><div class="run-title">${esc(r.targetName)}</div><div class="muted small">${fmtDate(r.createdAt)} · ${esc(runStatusText(r))}${r.packed && r.packed.after ? ` · ${mb(r.packed.after)} saved` : ""}${S.storage.deleting && S.storage.deleting.id === r.id ? ` · deleting ${S.storage.deleting.done} of ${S.storage.deleting.total}…` : ""}</div>${r.status === "error" ? `<div class="err small">${esc(r.error)}</div>` : ""}</div></div>
        <div class="run-actions">${r.status === "done" ? `<button class="btn sm" data-act="open-run" data-id="${esc(r.id)}">Open</button>` : r.demo || archived ? "" : `<button class="btn sm" data-act="resume-run" data-id="${esc(r.id)}" ${running ? "disabled" : ""}>Resume</button>`}${r.demo ? "" : `${live ? "" : `<button class="btn sm ghost" data-act="${archived ? "unarchive-run" : "archive-run"}" data-id="${esc(r.id)}">${archived ? "Restore" : "Archive"}</button>`}<button class="btn sm ${S.pendingDelete === r.id ? "danger" : "ghost"}" data-act="del-run" data-id="${esc(r.id)}">${S.pendingDelete === r.id ? "Confirm delete" : "Delete"}</button>`}</div></li>`;
  }
  function storageStrip() {
    if (S.demo || !S.persistent) return "";
    const st = S.storage, saved = S.runs.reduce((a, r) => a + ((r.packed && r.packed.after) || 0), 0);
    const was = S.runs.reduce((a, r) => a + ((r.packed && r.packed.before) || 0), 0);
    const left = S.runs.filter((r) => !heldRun(r) && r.status !== "running" && !(r.packed && r.packed.v === 1)).length;
    const line = st.busy ? `Storage agent: compressing saved checks, ${st.busy.done} of ${st.busy.total}…`
      : left ? `Storage agent: ${plural(left, "saved check")} not compressed yet.`
      : saved ? `Storage agent: all saved checks compressed. ${mb(saved)} in use${was > saved ? `, down from ${mb(was)}` : ""}.` : "Storage agent: nothing to compress.";
    return `<div class="storage-strip${st.quota ? " warn" : ""}" id="storage-strip">${icon("check")}<div><strong>${esc(line)}</strong>${st.quota ? `<span>${esc(st.quota)}</span>` : ""}
      ${st.log.length ? `<details><summary>Agent log</summary><pre class="log">${esc(st.log.join("\n"))}</pre></details>` : ""}</div>
      <div class="run-actions">${st.busy ? `<button class="btn sm" data-act="storage-stop">${st.stop ? "Stopping…" : "Stop"}</button>` : left ? `<button class="btn sm" data-act="storage-run">Compress now</button>` : ""}${st.quota && !st.busy ? `<button class="icon-btn" data-act="storage-x" aria-label="Dismiss">${icon("x")}</button>` : ""}</div></div>`;
  }
  // Bulk actions on Past checks. Ticked checks if any are ticked, otherwise all of them. A running check is
  // never included. Delete needs a confirm tick; History of applied changes is stored separately and stays.
  const bulkTargets = () => {
    const ok = S.runs.filter((r) => !r.demo && !busyRun(r));
    const picked = ok.filter((r) => S.storage.sel.has(r.id));
    return picked.length ? picked : ok;
  };
  function deleteAllBar() {
    if (S.demo || !S.persistent) return "";
    const st = S.storage;
    if (st.bulk) return `<div class="storage-strip warn" id="delete-all">${icon(st.bulk.action === "delete" ? "x" : "check")}<div><strong>${st.bulk.action === "delete" ? "Deleting" : st.bulk.action === "archive" ? "Archiving" : "Restoring"} checks: ${st.bulk.done} of ${st.bulk.total} done${st.bulk.name ? ` (now: ${esc(st.bulk.name)})` : ""}…</strong>${st.bulk.action === "delete" ? "<span>Each check is removed completely before the next one starts.</span>" : ""}</div>
      <div class="run-actions"><button class="btn sm" data-act="bulk-stop">${st.bulk.stop ? "Stopping…" : "Stop"}</button></div></div>`;
    const ok = S.runs.filter((r) => !r.demo && !busyRun(r));
    if (!ok.length) return "";
    const list = bulkTargets(), n = list.length, picked = ok.some((r) => st.sel.has(r.id));
    const what = picked ? plural(n, "selected check") : `all ${plural(n, "check")}`;
    if (st.bulkAsk) {
      const kept = S.runs.length - ok.length;
      return `<div class="storage-strip warn" id="delete-all">${icon("x")}<div><strong>Delete ${what}${!picked && list.some((r) => r.archived) ? ", archived ones included" : ""}?</strong>
      <span>Everything they found is deleted and can't be brought back. History of changes you applied stays.${!picked && kept ? ` ${plural(kept, "running check")} ${kept === 1 ? "is" : "are"} left alone.` : ""}</span>
      <label class="check"><input type="checkbox" data-act="del-all-tick" ${st.bulkTick ? "checked" : ""}> I understand this deletes ${plural(n, "check")} for good</label></div>
      <div class="run-actions"><button class="btn sm danger" data-act="del-all-go" ${st.bulkTick ? "" : "disabled"}>Delete ${n}</button><button class="btn sm ghost" data-act="del-all-cancel">Cancel</button></div></div>`;
    }
    const toArchive = list.filter((r) => !r.archived).length, toRestore = list.filter((r) => r.archived).length;
    const dis = st.deleting ? "disabled" : "";
    return `<div class="bulk-runs"><span class="muted small">${picked ? `${plural(n, "check")} selected` : "Nothing selected: buttons act on every check"}</span>
      <button class="link" data-act="run-pick-all">${picked ? "Clear selection" : `Select all (${ok.length})`}</button>
      <span class="spacer"></span>
      ${toArchive ? `<button class="btn sm ghost" data-act="bulk-archive" ${dis}>${picked ? `Archive ${toArchive}` : `Archive all (${toArchive})`}</button>` : ""}
      ${toRestore && (picked || S.archivedOpen) ? `<button class="btn sm ghost" data-act="bulk-restore" ${dis}>${picked ? `Restore ${toRestore}` : `Restore all (${toRestore})`}</button>` : ""}
      <button class="btn sm ghost" data-act="del-all-ask" ${dis}>${picked ? `Delete ${n}` : `Delete all (${n})`}</button></div>`;
  }
  async function bulkRun(action) {
    let list = bulkTargets();
    if (action === "archive") list = list.filter((r) => !r.archived);
    if (action === "restore") list = list.filter((r) => r.archived);
    if (!list.length) return;
    if (action === "delete") { if (S.storage.busy) S.storage.stop = true; for (const r of list) S.storage.skip.add(r.id); }
    S.storage.bulkAsk = false; S.storage.bulkTick = false;
    S.storage.bulk = { action, done: 0, total: list.length, name: "", stop: false };
    render();
    const failed = [];
    let done = 0;
    for (const r of list) {
      if (S.storage.bulk.stop) break;
      S.storage.bulk.name = r.targetName || ""; render();
      try {
        if (action === "delete") {
          await purgeRun(r); RUN_CACHE.delete(r.id);
          if (S.data && S.data.meta.id === r.id) { S.data = null; S.result = null; S.progress = null; }
        } else {
          const meta = await withRetry(() => S.store.get(`run__${r.id}`));
          if (!meta) throw new Error("no longer saved");
          meta.archived = action === "archive"; meta.archivedAt = meta.archived ? new Date().toISOString() : null;
          await withRetry(() => S.store.set(`run__${r.id}`, meta));
          if (S.data && S.data.meta.id === r.id) Object.assign(S.data.meta, { archived: meta.archived, archivedAt: meta.archivedAt });
        }
        done++; S.storage.sel.delete(r.id);
      } catch (e) { S.storage.deleting = null; failed.push(r.targetName || r.id); if (isQuota(e)) storageAgent("quota"); }
      S.storage.bulk.done++; render();
    }
    const stopped = S.storage.bulk.stop;
    S.storage.bulk = null;
    const verb = action === "delete" ? "Deleted" : action === "archive" ? "Archived" : "Restored";
    S.toast = `${verb} ${plural(done, "check")}.${action === "archive" ? " Nothing was deleted." : ""}${failed.length ? ` ${plural(failed.length, "check")} couldn't finish (${failed.join(", ")}); try again to carry on.` : ""}${stopped ? " Stopped before the rest." : ""}`;
    await refreshRuns(); render();
  }
  function pastRuns() {
    const running = S.collector != null;
    const shown = S.runs.filter((r) => !r.archived), archived = S.runs.filter((r) => r.archived);
    const open = S.pastOpen;
    const count = shown.length ? `<span class="count-pill">${shown.length}</span>` : "";
    const body = !S.runsLoaded && !S.demo ? `<p class="muted">Loading your saved checks…</p>`
      : `${shown.length ? `<ul class="runs">${shown.map((r) => pastRunRow(r, running)).join("")}</ul>`
        : `<div class="empty-state">${icon("review")}<p>${archived.length ? "No active checks. Archived ones are below." : "No checks yet. Each one is saved here so you can come back to it."}</p></div>`}
      ${archived.length ? `<div class="archived-runs"><button class="link archived-toggle" data-act="toggle-archived-runs" aria-expanded="${S.archivedOpen}">${S.archivedOpen ? "▾" : "▸"} Archived (${archived.length})</button>
        ${S.archivedOpen ? `<ul class="runs archived">${archived.map((r) => pastRunRow(r, running)).join("")}</ul><p class="muted small">Archived checks keep everything they found. Restore one to put it back in the list.</p>` : ""}</div>` : ""}`;
    return `<section class="card past-runs"><div class="card-head"><button class="collapse-head" data-act="toggle-past-runs" aria-expanded="${open}"><span class="chev">${open ? "▾" : "▸"}</span><h2>Past checks</h2>${count}</button></div>
      ${open ? storageStrip() + deleteAllBar() + body : ""}
      ${!S.persistent && !S.demo ? `<p class="warn small">Checks aren't being saved in this view. They'll be lost when the page closes.</p>` : ""}</section>`;
  }

  // People already finished, removed or failed in Apollo before the check: not checked, but shown with Apollo's reason.
  const OUT_STATUS = { finished: "Finished", failed: "Failed", removed: "Removed", stopped: "Stopped", bounced: "Bounced", replied: "Replied", unsubscribed: "Unsubscribed" };
  function readableReason(r) {
    const t = String(r || "").trim();
    if (!t) return "";
    return /[_]/.test(t) || t === t.toLowerCase() ? t.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : t;
  }
  function alreadyOutPanel() {
    const list = outEntries();
    const sinceN = list.filter((x) => x.here).length;
    const back = S.actionLog.filter((l) => l.ok && l.action === "re-added" && l.via === "bring back");
    const backN = new Set(back.map((l) => l.uid)).size;
    const savedBefore = (S.data && S.data.alreadyOut) || [];
    const n = sinceN + Math.max(0, ((S.data && S.data.meta.counts && S.data.meta.counts.alreadyOut) || 0) - (savedBefore.length - beforeEntries().length));
    if (!n && !backN) return "";
    if (!list.length && !backN) return `<p class="muted small out-note">${plural(n, "contact")} were already finished or out of this sequence in Apollo and weren't checked. This check ran before reasons were saved; run it again to see why.</p>`;
    const byStatus = list.reduce((m, x) => m.set(x.status || "out", (m.get(x.status || "out") || 0) + 1), new Map());
    const q = (S.outQ || "").trim().toLowerCase();
    const flagged = list.filter((x) => x.recheck === "check" || x.recheck === "no");
    let rows = q ? list.filter((x) => `${x.name} ${x.company} ${x.email} ${x.reason} ${x.status}`.toLowerCase().includes(q)) : list;
    if (S.outRecheck) rows = rows.filter((x) => x.recheck === "check" || x.recheck === "no");
    if (S.outRecheck || S.outByDate) rows = rows.slice().sort((a, b) => (R.toMs(b.evidenceAt || b.lastTouch) || 0) - (R.toMs(a.evidenceAt || a.lastTouch) || 0));
    const sel = [...S.bringBack].filter((k) => list.some((x) => x.key === k && !bringBackWhyNot(x)));
    const name = (x) => esc(x.name || x.email || "Unknown");
    const pick = (x) => {
      const why = bringBackWhyNot(x);
      if (!x.key) return `<td></td>`;
      return `<td class="pick"><input type="checkbox" data-act="bring-pick" data-key="${esc(x.key)}" aria-label="Bring back ${name(x)}" ${why ? `disabled title="${esc(why)}"` : ""} ${!why && S.bringBack.has(x.key) ? "checked" : ""}></td>`;
    };
    const lastCell = (x) => (x.lastTouch ? `${esc(fmtDate(x.lastTouch))}${x.lastTouchKind ? `<div class="sub">${esc(x.lastTouchKind)}</div>` : ""}` : "—");
    const RECHECK = { holds: ["Holds up", "", "Today's rules would still finish them."], check: ["Check", "warn", "Only a reading of a call summary or a no-note call says they were reached. Look at the date and the summary."], no: ["Wouldn't finish today", "bad", "Today's rules keep them. Bring them back if that's right."] };
    const recheckCell = (x) => {
      if (!x.recheck) return `<td class="muted small">${x.here ? "Not finished here" : "Before this check"}</td>`;
      const [label, cls, tip] = RECHECK[x.recheck];
      return `<td><span class="tag ${cls}" title="${esc(tip)}">${label}</span>${x.recheck !== "holds" && x.evidence ? `<div class="sub" title="${esc(x.evidence)}">${esc(x.evidence.slice(0, 90))}</div>` : ""}${x.evidenceAt ? `<div class="sub">Evidence dated ${esc(fmtDate(x.evidenceAt))}</div>` : ""}</td>`;
    };
    const recheckBar = list.some((x) => x.recheck) ? `<div class="bulkbar recheck-bar"><span><strong>Recheck finished:</strong> ${flagged.length ? `${plural(flagged.length, "contact")} to look at again (${flagged.filter((x) => x.recheck === "no").length} wouldn't finish today, ${flagged.filter((x) => x.recheck === "check").length} rest on a summary reading).` : "Everyone finished here still holds up under today's rules."}</span>
        <label class="inline"><input type="checkbox" data-act="out-recheck" ${S.outRecheck ? "checked" : ""}> Only ones to recheck</label>
        <label class="inline"><input type="checkbox" data-act="out-bydate" ${S.outByDate || S.outRecheck ? "checked" : ""} ${S.outRecheck ? "disabled" : ""}> Newest evidence first</label>
        ${flagged.some((x) => x.key && !bringBackWhyNot(x)) ? `<button class="btn sm" data-act="bring-pick-flagged">Pick all ${flagged.filter((x) => x.key && !bringBackWhyNot(x)).length} to recheck</button>` : ""}</div>` : "";
    const canN = list.filter((x) => x.key && !bringBackWhyNot(x)).length;
    return `<details class="out-list" ${S.outOpen ? "open" : ""} data-act="out-toggle"><summary><strong>Finished or out of the sequence: ${list.length}</strong> <span class="muted">${[...byStatus].map(([k, v]) => `${v} ${esc((OUT_STATUS[k] || k).toLowerCase())}`).join(" · ")}.${sinceN ? ` ${plural(sinceN, "contact")} finished or taken out since the check ran${S.data.meta.liveAt ? ` (live ${esc(timeAgo(S.data.meta.liveAt))})` : ""}.` : ""} They stay here, out of the buckets. Open to see who, why and when they were last contacted, or to bring someone back.</span></summary>
      ${list.length > 8 ? `<label class="search out-search">${icon("search")}<input id="out-q" data-act="out-q" value="${esc(S.outQ || "")}" placeholder="Search name, company or reason" aria-label="Search people already out"></label>` : ""}
      ${recheckBar}
      ${canN ? `<div class="bulkbar bring-bar"><span>${sel.length ? `${plural(sel.length, "contact")} picked` : "Pick anyone to put back in this sequence as active."}</span><button class="btn" data-act="ask-confirm" data-kind="bringBack" ${sel.length && !S.applying ? "" : "disabled"}>Bring back ${sel.length || ""} to active…</button>${sel.length ? `<button class="link" data-act="bring-clear">Clear</button>` : ""}</div>` : ""}
      <div class="table-wrap"><table class="mini out-table"><thead><tr><th class="pick"><span class="vh">Bring back</span></th><th>Person</th><th>Status in Apollo</th><th>Why (Apollo's reason)</th><th>Finished</th><th>Last contacted</th><th>Recheck</th></tr></thead><tbody>
      ${rows.slice(0, 500).map((x) => `<tr data-key="${esc(x.key || "")}">${pick(x)}<td><strong>${x.here ? `<button class="person" data-act="open" data-uid="${esc(x.uid)}">${name(x)}</button>` : x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">${name(x)}</a>` : name(x)}</strong>${x.company ? `<div class="sub">${esc(x.company)}</div>` : ""}</td><td>${esc(OUT_STATUS[x.status] || x.status || "Out")}${x.here ? ` <span class="tag ok">Since check</span>` : ""}${x.step != null ? `<div class="sub">at step ${esc(x.step)}</div>` : ""}${bringBackWhyNot(x) && x.key ? `<div class="sub muted">Can't bring back: ${esc(bringBackWhyNot(x))}</div>` : ""}</td><td class="why">${x.reason ? esc(readableReason(x.reason)) : `<span class="muted">Apollo gave no reason</span>`}</td><td class="nowrap">${x.at ? esc(fmtDate(x.at)) : "—"}</td><td class="nowrap">${lastCell(x)}</td>${recheckCell(x)}</tr>`).join("")}
      </tbody></table></div>${rows.length > 500 ? `<p class="muted small">Showing 500 of ${rows.length}. Search to narrow it.</p>` : ""}
      ${backN ? `<p class="muted small">Brought back to active from here: ${esc([...new Map(back.map((l) => [l.uid, l])).values()].map((l) => `${l.name} (${fmtDate(l.at)})`).join(", "))}. Anyone who was in this check is back in Review.</p>` : ""}</details>`;
  }

  // Badges for other sequences: active now is a warning, past ones are listed on hover.
  function otherSeqTags(p) {
    const act = (p.totals && p.totals.activeElsewhere) || [], past = (p.totals && p.totals.pastSequences) || [];
    let out = "";
    for (const e of act) out += ` <span class="tag warn" title="${esc(`${e.status === "active" ? "Active" : "Paused"} in ${e.name}${e.step ? `, step ${e.step}` : ""}`)}">${e.status === "active" ? "Active" : "Paused"} in ${esc(e.name)}${e.step != null ? ` · step ${esc(e.step)}` : ""}</span>`;
    if (past.length) out += ` <span class="tag" title="${esc(past.map((e) => `${e.name}: ${e.reason || e.status}${e.finishedAt ? ` (${fmtDate(e.finishedAt)})` : ""}`).join("\n"))}">Been in ${past.length === 1 ? esc(past[0].name) : `${past.length} other sequences`}</span>`;
    return out;
  }

  // ----- Review -----
  // Everyone in the check who can still be taken out: not already finished in Apollo, not already taken out here.
  const everyone = () => (S.result ? S.result.people.filter((p) => !isOut(p)) : []);
  const everyoneN = () => everyone().length;
  function liveBar() {
    const at = S.data && S.data.meta.liveAt;
    const seg = "";
    const btn = S.live ? `<span class="muted small" id="live-prog">${esc(S.live)}</span>`
      : `<button class="btn" data-act="check-live" ${S.collector ? "disabled" : ""} title="Re-reads everyone in this check from Apollo: which sequences they're active, paused or finished in right now. Read only, uses no credits.">${icon("clock")}${at ? `Live ${esc(timeAgo(at))} · refresh` : "Check live status in Apollo"}</button>`;
    return seg + btn;
  }
  // Product on an open check: editable. Re-sorts from what was already read; a newly added live call sequence is read first (free).
  function productBar() {
    if (!S.data || S.demo) return "";
    const m = S.data.meta;
    return `<div class="product-bar"><span class="lbl inline-lbl">Product</span>${productChips(m.product, "rv-product", "", !!S.collector || !!S.prodBusy)}<span class="muted small">${S.prodBusy ? esc(S.prodBusy) : "Change it if this sequence's aim changes. Rule 17 and the live call sequences follow it, and everyone is sorted again."}</span></div>`;
  }
  async function changeRunProduct(product) {
    const d = S.data, meta = d && d.meta;
    if (!meta || !product || product === meta.product || S.collector || S.prodBusy) return;
    const ids = callSequencesFor(product, meta.targetId).ids;
    const missing = ids.filter((id) => !(meta.callSequences || []).includes(id));
    if (missing.length) {
      S.prodBusy = `Reading ${plural(missing.length, "call sequence")} from Apollo (free, 0 credits)…`; render();
      try {
        const col = new C.Collector({ mcp: S.mcp, store: S.store, cfg: S.cfg });
        const add = [];
        for (const sid of missing) add.push(...(await C.sequenceContacts(col, sid)).map((p) => ({ ...p, customText: "" })));
        d.colleagues = (d.colleagues || []).concat(add);
        meta.chunks.c = await saveChunks("c", meta.id, d.colleagues);
      } catch (e) {
        S.prodBusy = null; S.toast = `Product not changed: Apollo couldn't be read (${(e && e.message) || "unknown error"}).`; render(); return;
      }
    }
    meta.product = product; meta.callSequences = ids;
    await S.store.set(`run__${meta.id}`, meta);
    rememberProduct(meta.targetId, product);
    for (const [k, v] of Object.entries(S.decisions)) if (v.auto) delete S.decisions[k];
    evaluate(); saveBucketCounts(); await saveDecisions();
    S.prodBusy = null; S.toast = `Product set to ${productLabel(product)}. Everyone was sorted again.`;
    await refreshRuns(); render();
  }
  // Checks started together: one tab per sequence, each with its own bucket counts. Apply stays per sequence.
  function groupTabs() {
    const g = S.data && S.data.meta.groupId;
    if (!g) return "";
    const runs = S.runs.filter((r) => r.groupId === g).sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
    const waiting = S.queue.filter((q) => q.groupId === g);
    if (runs.length + waiting.length < 2) return "";
    const cur = S.opening ? S.opening.id : S.data.meta.id;
    const SHORT = { REMOVE: "Finish", REVIEW: "Review", KEEP: "Keep", CONFLICTS: "Conflicts" };
    const tab = (r) => {
      const on = r.id === cur, b = r.buckets;
      const p = S.progress || {}, liveRun = isLive(r);
      const sub = r.status !== "done" ? esc(liveRun ? `Checking now${p.total ? ` · ${Math.round((p.done / p.total) * 100)}%` : ""}` : r.status === "running" ? "Checking now" : r.status === "paused" ? "Paused" : r.status === "error" ? "Stopped on an error" : "Not finished")
        : b ? BUCKETS.map((k) => `<span class="gt-n gt-${k.toLowerCase()}">${b[k] || 0} ${SHORT[k]}</span>`).join("") : "Open to count";
      return `<button class="group-tab ${on ? "on" : ""}" ${r.status === "done" || liveRun ? `data-act="open-run" data-id="${esc(r.id)}"` : "disabled"} aria-current="${on}"><span class="gt-name">${esc(r.targetName)}</span><span class="gt-sub">${sub}</span></button>`;
    };
    const total = BUCKETS.map((k) => [k, runs.reduce((a, r) => a + ((r.buckets && r.buckets[k]) || 0), 0)]);
    return `<section class="group-bar" aria-label="Sequences checked together">
      <div class="group-head"><strong>${runs.length + waiting.length} sequences checked together</strong><span class="muted small">${total.map(([k, n]) => `${n} ${SHORT[k]}`).join(" · ")} in all. Each sequence is applied on its own.</span></div>
      <div class="group-tabs">${runs.map(tab).join("")}${waiting.map((q) => `<button class="group-tab" disabled><span class="gt-name">${esc(seqName(q.seqId))}</span><span class="gt-sub">Waiting</span></button>`).join("")}</div>
    </section>`;
  }
  // What comes after this check: the one checking in the background, or one that finished and waits for review.
  function nextStrip() {
    const cur = S.data && S.data.meta;
    const bg = S.runningData && S.runningData !== S.data ? S.runningData.meta : null;
    if (bg) {
      const p = S.progress || {}, pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
      return `<div class="notice next-strip" id="next-strip">${icon("play")}<div><strong>Checking next: ${esc(bg.targetName)}${p.total ? ` · ${pct}%` : ""}</strong><span>Keep reviewing here. It opens when you click Next sequence once it's done.${S.queue.length ? ` ${plural(S.queue.length, "more")} after it.` : ""}</span></div><button class="btn" data-act="open-run" data-id="${esc(bg.id)}">Watch it</button></div>`;
    }
    const ready = S.readyNext && (!cur || S.readyNext !== cur.id) ? S.runs.find((r) => r.id === S.readyNext) : null;
    if (ready) return `<div class="notice next-strip ready">${icon("check")}<div><strong>${esc(ready.targetName)} is checked</strong><span>${ready.buckets ? BUCKETS.map((k) => `${ready.buckets[k] || 0} ${BUCKET_INFO[k].title}`).join(" · ") : "Ready to review"}</span></div><button class="btn primary" data-act="open-run" data-id="${esc(ready.id)}">Next sequence</button></div>`;
    return "";
  }
  // A check that read Apollo before you applied changes in another one can show people you've since taken out.
  function staleNote() {
    const cur = S.data && S.data.meta, la = S.lastApply;
    if (!cur || !la || la.runId === cur.id || R.toMs(cur.createdAt) > R.toMs(la.at)) return "";
    if (cur.liveAt && R.toMs(cur.liveAt) > R.toMs(la.at)) return "";
    return `<div class="notice">${icon("alert")}<div><strong>This check read Apollo before you applied changes in “${esc(la.name)}”</strong><span>Anyone you finished there can still show here as active in it. Check live status (0 credits) to bring it up to date.</span></div><button class="btn" data-act="check-live" ${S.live || S.collector ? "disabled" : ""} ${S.collector ? `title="Available when the check that's running finishes"` : ""}>${S.live ? esc(S.live) : "Check live status"}</button></div>`;
  }
  function viewReview() {
    if (S.opening) return `${groupTabs()}<div class="empty-state opening" role="status">${icon("review")}<p>Opening ${esc(S.opening.name || "the check")}…</p></div>`;
    if (!S.result) return `<div class="empty-state">${icon("review")}<p>Run a check first.</p></div>`;
    const all = S.result.people;
    const counts = Object.fromEntries(BUCKETS.map((b) => [b, all.filter((p) => p.bucket === b && !isOut(p)).length]));
    const list = rows(), f = S.filters, shown = list.slice(0, S.limit);
    const allSel = shown.length > 0 && shown.every((p) => S.selected.has(p.uid));
    const sources = [...new Set(all.flatMap((p) => p.findings.map((x) => x.source)))].sort();
    const rulesUsed = [...new Set(all.flatMap((p) => p.findings.map((x) => x.rule)))].sort((a, b) => a - b);
    const nf = activeFilterCount();
    const inBucket = all.filter((p) => p.bucket === f.bucket && !isOut(p));
    const otherCounts = { active: 0, past: 0, any: 0, none: 0 };
    for (const p of inBucket) { const a2 = (p.totals.activeElsewhere || []).length, b2 = (p.totals.pastSequences || []).length; if (a2) otherCounts.active++; if (b2) otherCounts.past++; if (a2 || b2) otherCounts.any++; else otherCounts.none++; }
    const steps = [...inBucket.reduce((m, p) => m.set(String(p.targetStep ?? ""), (m.get(String(p.targetStep ?? "")) || 0) + 1), new Map()).entries()].sort((a, b) => (a[0] === "" ? -1 : Number(a[0])) - (b[0] === "" ? -1 : Number(b[0])));
    const fuCounts = { any: 0, stage: 0, dispo: 0 };
    for (const p of inBucket) { const m = marksOf(p); if (m.any) fuCounts.any++; if (m.followStage) fuCounts.stage++; if (m.dispositions.length) fuCounts.dispo++; }
    const fuAll = all.filter((p) => !isOut(p) && marksOf(p).any).length;
    const failedN = S.data.people.filter(personFailed).length;
    return `${groupTabs()}${productBar()}${failedN && !S.demo ? `<div class="alert">${icon("alert")}<div><strong>${plural(failedN, "person")} still need their Apollo calls checked</strong><span>${S.data.meta.recheckAt && R.toMs(S.data.meta.recheckAt) > Date.now() ? `Apollo's hourly limit was reached. Everything else about them is checked. They're rechecked automatically at ${new Date(S.data.meta.recheckAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} while this page is open, and they stay in Review until then.` : "Apollo couldn't be reached for them during this check. They're in Review until they're rechecked."}</span><div class="row-gap mt"><button class="btn primary" data-act="recheck-failed" ${S.collector ? "disabled" : ""}>Recheck ${plural(failedN, "person")}</button></div></div></div>` : ""}${S.result.unavailable.length ? `<details class="notice">${icon("alert")}<summary>Not read on this run (${S.result.unavailable.length})</summary><ul>${S.result.unavailable.map((u) => `<li><strong>${esc(u.source)}</strong> ${esc(u.reason)}</li>`).join("")}</ul></details>` : ""}
${nextStrip()}${staleNote()}${S.queue.length && !S.collector && !S.starting ? `<div class="notice queue-next">${icon("play")}<div><strong>Next in the queue: ${esc(seqName(S.queue[0].seqId))}</strong><span>When you've decided Finish or Keep here (and applied it), check the next one. This check stays saved under Past checks.</span></div><button class="btn primary" data-act="queue-next">Check next</button></div>` : ""}
      <div class="buckets" role="tablist" aria-label="Buckets">${BUCKETS.map((b) => `<button role="tab" class="bucket b-${b} ${f.bucket === b ? "on" : ""}" data-act="bucket" data-b="${b}" aria-selected="${f.bucket === b}"><span class="b-count">${counts[b]}</span><span class="b-name">${BUCKET_INFO[b].title}</span><span class="b-help">${BUCKET_INFO[b].help}</span>${(() => { const n = all.filter((p) => p.bucket === b && !isOut(p) && marksOf(p).any).length; return n ? `<span class="b-fu">${n} follow up or disposition</span>` : ""; })()}</button>`).join("")}</div>
      ${alreadyOutPanel()}
      <div class="toolbar">
        <label class="search">${icon("search")}<input id="f-q" data-act="filter" data-k="q" value="${esc(f.q)}" placeholder="Search name, company, email or title" aria-label="Search"></label>
        ${f.bucket === "KEEP" ? `<div class="seg">${[["", "All"], ["Never touched", "Never touched"], ["Touched, no contact", "Touched, no contact"]].map(([v, l]) => `<button class="seg-btn ${f.keep === v ? "on" : ""}" data-act="keep-group" data-v="${esc(v)}">${l}</button>`).join("")}</div>` : ""}
        ${liveBar()}
        ${fuAll ? `<button class="btn ${f.followup ? "active" : ""}" data-act="fu-toggle" aria-pressed="${!!f.followup}" title="People with the Apollo Follow Up stage or a logged call disposition. ${fuAll} across every bucket.">Follow up or disposition (${fuCounts.any})</button>` : ""}
        <button class="btn ${S.showFilters || nf ? "active" : ""}" data-act="toggle-filters" aria-expanded="${S.showFilters}">${icon("filter")}Filters${nf ? ` <span class="badge">${nf}</span>` : ""}</button>
      </div>
      ${quickFilters(inBucket, BUCKET_INFO[f.bucket].title)}
      ${S.showFilters ? `<div class="filters">
        <label class="field"><span title="${esc(STATUS_TIP)}">Contact status (all sources)</span><select id="f-status" class="input" data-act="filter" data-k="status"><option value="">Any</option>${Object.entries(R.STATUS_LABEL).map(([k, l]) => `<option value="${k}" ${f.status === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label class="field"><span>Reason</span><select id="f-rule" class="input" data-act="filter" data-k="rule"><option value="">Any</option>${rulesUsed.map((r) => `<option value="${r}" ${f.rule === String(r) ? "selected" : ""}>${r}. ${esc(R.RULE_LABEL[r])}</option>`).join("")}</select></label>
        ${steps.length ? `<label class="field narrow"><span>Step in this sequence</span><select id="f-step" class="input" data-act="filter" data-k="step"><option value="">Any</option>${steps.map(([st, n]) => `<option value="${esc(st)}" ${f.step === st ? "selected" : ""}>${st === "" ? "Not started" : `Step ${esc(st)}`} (${n})</option>`).join("")}</select></label>` : ""}
        <label class="field"><span>Other sequences</span><select id="f-other" class="input" data-act="filter" data-k="other">${[["", "Any"], ["active", `Active in another now (${otherCounts.active})`], ["past", `Been in another before (${otherCounts.past})`], ["any", `Either (${otherCounts.any})`], ["none", `Never in another (${otherCounts.none})`]].map(([v, l]) => `<option value="${v}" ${f.other === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label class="field"><span>Follow up or disposition</span><select id="f-followup" class="input" data-act="filter" data-k="followup">${[["", "Any"], ["any", `Either (${fuCounts.any})`], ["stage", `Follow Up stage (${fuCounts.stage})`], ["dispo", `Disposition logged (${fuCounts.dispo})`]].map(([v, l]) => `<option value="${v}" ${f.followup === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label class="field"><span>Source</span><select id="f-source" class="input" data-act="filter" data-k="source"><option value="">Any</option>${sources.map((s) => `<option ${f.source === s ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label>
        <label class="field narrow"><span>Days since, at least</span><input class="input" type="number" min="0" id="f-min" data-act="filter" data-k="minDays" value="${esc(f.minDays)}"></label>
        <label class="field narrow"><span>Days since, at most</span><input class="input" type="number" min="0" id="f-max" data-act="filter" data-k="maxDays" value="${esc(f.maxDays)}"></label>
        <button class="link" data-act="clear-filters">Clear filters</button></div>` : ""}
      <div class="listbar"><span class="muted">${list.length} ${list.length === 1 ? "person" : "people"}${S.selected.size ? ` · <strong>${S.selected.size} selected${S.selAcross ? " across every bucket" : ""}</strong>` : ""}</span>
        ${list.length && S.selected.size < list.length ? `<button class="link" data-act="select-filter">Select all ${list.length}</button>` : ""}${everyoneN() && !S.selAcross ? `<button class="link" data-act="select-everyone" title="Everyone in REMOVE, REVIEW, KEEP and CONFLICTS who is still in this sequence. Anyone already finished or taken out is left out.">Select everyone in this check (${everyoneN()})</button>` : ""}${S.selected.size ? `<button class="link" data-act="select-none">Clear selection</button>` : ""}${(() => { const n = list.filter((p) => !isOut(p) && (S.decisions[p.uid] || {}).action !== "remove").length; return n ? `<span class="listbar-sep"></span><button class="btn sm" data-act="finish-shown" title="Sets Finish for everyone listed here. Nothing is written to Apollo until you Apply.">Finish all ${n} shown</button>` : ""; })()}</div>
      ${S.selected.size ? decisionBar() : ""}
      <div class="table-wrap"><table class="grid"><thead><tr>
        <th class="cb"><input type="checkbox" id="sel-page" aria-label="Select all shown" data-act="sel-page" ${allSel ? "checked" : ""}></th>
        ${th("name", "Person")}${th("status", `Status <span class="info" title="${esc(STATUS_TIP)}">ⓘ</span>`)}<th>Why</th>${th("touches", "Touches", "num")}${th("lastTouch", "Last touch", "num")}<th>Decision</th></tr></thead>
        <tbody>${shown.map(rowHtml).join("") || `<tr><td colspan="7" class="empty">Nobody here with these filters.</td></tr>`}</tbody></table></div>
      ${list.length > S.limit ? `<div class="more"><button class="btn" data-act="more">Show ${Math.min(300, list.length - S.limit)} more</button></div>` : ""}`;
  }
  const STATUS_TIP = "This tool's own reading, not a HubSpot or Apollo field: the furthest contact found for this person across Apollo calls and emails, Trellus summaries, HubSpot, Echo, Switchboard and Outlook.";
  function th(k, label, cls = "") {
    const on = S.filters.sort === k;
    return `<th class="${cls}" aria-sort="${on ? (S.filters.dir === "asc" ? "ascending" : "descending") : "none"}"><button class="sort ${on ? "on" : ""}" data-act="sort" data-k="${k}">${label}${on ? (S.filters.dir === "asc" ? " ↑" : " ↓") : ""}</button></th>`;
  }
  // When a finding happened, worded for what the date is. Undated findings (a stage, an email status,
  // a product-fit read) describe the person as of the check, so they show no date.
  function whenOf(f) {
    if (!f || !f.at) return "";
    const t = R.toMs(f.at); if (!t) return "";
    const days = Math.floor((Date.now() - t) / 86400000);
    const ago = days < 0 ? "upcoming" : days === 0 ? "today" : `${days}d ago`;
    const verb = f.rule === 12 || f.rule === 13 || f.rule === 14 ? "Added " : f.rule === 11 ? "Ended " : "";
    return `${verb}${fmtDate(f.at)} · ${ago}`;
  }
  // Last touch and the Why date usually agree. When they don't, say so under Last touch, with which is later and by how much.
  function whyGap(p, f0) {
    const tw = f0 && f0.at ? R.toMs(f0.at) : 0;
    if (!tw) return "";
    const tl = p.totals.lastTouch ? R.toMs(p.totals.lastTouch) : 0;
    const day = (t) => new Date(t).toDateString();
    if (tl && day(tl) === day(tw)) return "";
    const d = tl ? Math.round(Math.abs(tw - tl) / 86400000) : null;
    const rel = !tl ? "no touch on record" : `${d || "<1"}d ${tw > tl ? "after" : "before"} last touch`;
    return `<div class="sub why-gap" title="The date behind Why is not the last touch. Why can be a different event, like when they were added to another sequence.">Why: ${esc(fmtDate(new Date(tw).toISOString()))} · ${esc(rel)}</div>`;
  }
  function rowHtml(p) {
    const d = S.decisions[p.uid] || {};
    const more = p.findings.length - 1;
    const why = p.primaryReason || (p.bucket === "KEEP" ? (p.status === "never" ? "No calls, emails or meetings anywhere" : "Only one-way touches") : "");
    const f0 = p.findings.find((x) => x.reason === p.primaryReason);
    const other = d.action && d.action !== "remove" && d.action !== "keep";
    const fm = marksOf(p);
    const ld = R.lastDisposition(p, S.cfg);
    return `<tr class="${S.selected.has(p.uid) ? "sel" : ""}${fm.any ? " fu-row" : ""}">
      <td class="cb"><input type="checkbox" data-act="sel" data-uid="${esc(p.uid)}" aria-label="Select ${esc(p.name)}" ${S.selected.has(p.uid) ? "checked" : ""}></td>
      <td><div class="who"><span class="avatar">${esc(initials(p.name || p.email))}</span><div><button class="person" data-act="open" data-uid="${esc(p.uid)}">${esc(p.name || p.email)}</button><div class="sub">${esc(p.title)}${p.title && p.company ? " · " : ""}${esc(p.company)}</div>${p.companyPick ? `<span class="tag ok">Best at company</span>` : ""}${isRemoved(p.uid) ? `<span class="tag bad">Removed in Apollo</span>` : OUT_HERE(p.targetStatus) ? `<span class="tag" title="${esc([p.targetReason, p.targetFinishedAt ? fmtDate(p.targetFinishedAt) : ""].filter(Boolean).join(" · "))}">${esc(OUT_STATUS[p.targetStatus] || p.targetStatus)} in Apollo · left as is</span>` : ""}${otherSeqTags(p)}${marksHtml(fm)}</div></div></td>
      <td><span class="status s-${p.status}">${esc(R.STATUS_LABEL[p.status])}</span>${ld ? `<div class="sub last-dispo" title="Most recent call disposition in Apollo">${esc(ld.label)}${ld.at ? ` · ${esc(fmtDate(new Date(ld.at).toISOString()))}` : ""}</div>` : ""}</td>
      <td class="why">${f0 ? `<span class="rule-chip" title="${esc(R.RULE_LABEL[f0.rule])}">${f0.rule}</span>` : ""}${esc(why)}${more > 0 ? ` <button class="link small" data-act="open" data-uid="${esc(p.uid)}">+${more} more</button>` : ""}${whenOf(f0) ? `<div class="sub why-when">${esc(whenOf(f0))}</div>` : ""}</td>
      <td class="num">${p.totals.touchpoints}<div class="sub">${p.totals.sequences ? plural(p.totals.sequences, "seq") : ""}${p.totals.furthestLabel ? ` · ${esc(p.totals.furthestLabel)}` : ""}</div></td>
      <td class="num">${p.totals.lastTouch ? `${fmtDate(p.totals.lastTouch)}<div class="sub">${p.totals.daysSince}d ago</div>` : "—"}${whyGap(p, f0)}</td>
      <td><div class="quick" role="group" aria-label="Decision for ${esc(p.name)}">
        <button class="q q-remove ${d.action === "remove" ? "on" : ""}" data-act="quick" data-uid="${esc(p.uid)}" data-v="remove" aria-pressed="${d.action === "remove"}">Finish</button>
        <button class="q q-keep ${d.action === "keep" ? "on" : ""}" data-act="quick" data-uid="${esc(p.uid)}" data-v="keep" aria-pressed="${d.action === "keep"}">Keep</button></div>
        ${other ? `<div class="sub">${esc(ACTIONS[d.action])}</div>` : d.auto ? `<div class="sub">suggested</div>` : ""}${outSummary(p, d)}</td></tr>`;
  }
  function moveOptions(sel) {
    const seqs = S.data && S.data.sequences ? Object.values(S.data.sequences).filter((s) => !s.archived && s.id !== S.data.meta.targetId).sort((a, b) => a.name.localeCompare(b.name)) : [];
    return `<option value="">Pick a sequence…</option>${seqs.map((s) => `<option value="${esc(s.id)}" ${sel === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}`;
  }
  function decisionBar() {
    const b = S.bulk;
    return `<div class="decide" role="group" aria-label="Choose an outcome for the selection"><strong>${S.selected.size} selected</strong>
      <select id="bulk-action" class="input" data-act="bulk-field" data-k="action">${Object.entries(ACTIONS).map(([k, l]) => `<option value="${k}" ${b.action === k ? "selected" : ""}>${l}</option>`).join("")}</select>
      ${b.action === "move" ? `<select id="bulk-move" class="input" data-act="bulk-field" data-k="moveTo">${moveOptions(b.moveTo)}</select>` : ""}
      <input id="bulk-note" class="input grow" data-act="bulk-field" data-k="note" value="${esc(b.note)}" placeholder="Note (optional)">
      ${b.action === "remove" || b.action === "move" ? `<select id="bulk-mode" class="input" data-act="bulk-field" data-k="mode" aria-label="Finish or remove"><option value="finish" ${b.mode !== "remove" ? "selected" : ""}>Finish (keeps history)</option><option value="remove" ${b.mode === "remove" ? "selected" : ""}>Remove (deletes enrollment)</option></select>` : ""}
      ${bulkOthersSelect()}
      <button class="btn primary" data-act="bulk-apply" ${b.action === "move" && !b.moveTo ? "disabled" : ""}>Set for ${S.selected.size}</button></div>`;
  }

  function setOthers(d, p, pick) {
    const o = {};
    for (const e of R.otherEnrollments(p)) o[e.sequenceId] = pick(e.sequenceId);
    d.others = o; delete d.finishElsewhere;
  }
  // Their other active/paused sequences, by Keep / Finish / Remove.
  function outSummary(p, d) {
    const bits = [];
    if (d.action === "remove" || d.action === "move") bits.push(d.mode === "remove" ? `<span class="tag bad">Remove</span>` : `<span class="tag">Finish</span>`);
    const others = R.otherEnrollments(p);
    const fin = others.filter((e) => R.otherChoice(d, e.sequenceId) === "finish").length, rem = others.filter((e) => R.otherChoice(d, e.sequenceId) === "remove").length;
    if (fin) bits.push(`<span class="tag">Finish in ${fin} other</span>`);
    if (rem) bits.push(`<span class="tag bad">Remove from ${rem} other</span>`);
    return bits.length ? `<div class="out-sum">${bits.join(" ")}</div>` : "";
  }
  function bulkOthersSelect() {
    const b = S.bulk;
    const seqs = new Map();
    for (const uid of S.selected) { const p = S.result && S.result.people.find((x) => x.uid === uid); if (p) for (const e of R.otherEnrollments(p)) seqs.set(e.sequenceId, e.name || seqName(e.sequenceId)); }
    if (!seqs.size) return "";
    const opts = [["leave", "Other sequences: leave as is"], ["finish", "Other sequences: finish all"], ["remove", "Other sequences: remove from all"]];
    return `<select id="bulk-others" class="input" data-act="bulk-field" data-k="others" aria-label="Their other sequences">${opts.map(([v, l]) => `<option value="${v}" ${b.others === v ? "selected" : ""}>${l}</option>`).join("")}
      ${[...seqs].map(([sid, n]) => `<option value="only:${esc(sid)}" ${b.others === `only:${sid}` ? "selected" : ""}>Keep only in ${esc(n)} (finish the rest)</option>`).join("")}</select>`;
  }
  // Where a person stands in a sequence: Active / Paused (with step) or Finished, plus anything written from here.
  function enrollState(status, step, extra) {
    const st = R.lc(status || "");
    const live = st === "active" || st === "paused";
    const label = st === "active" ? "Active" : st === "paused" ? "Paused" : st === "finished" || st === "completed" ? "Finished" : st ? st.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : "Unknown";
    return `<span class="tag ${st === "active" ? "ok" : st === "paused" ? "warn" : ""}">${esc(label)}${live && step != null ? ` · step ${esc(step)}` : ""}</span>${extra ? `<div class="sub">${extra}</div>` : ""}`;
  }
  function writtenHere(uid, sid) {
    const okLog = S.actionLog.filter((l) => l.ok && l.uid === uid);
    if (!sid) {
      const last = okLog.filter((l) => l.action.startsWith("removed (") || l.action === "re-added").pop();
      if (!last || last.action === "re-added") return null;
      return last.action === "removed (remove)" ? { label: "Removed", at: last.at } : { label: "Finished", at: last.at };
    }
    const last = okLog.filter((l) => l.action === `finished in ${seqName(sid)}` || l.action === `removed from ${seqName(sid)}`).pop();
    return last ? { label: last.action.startsWith("removed") ? "Removed" : "Finished", at: last.at } : null;
  }
  // For someone finished or out: when, why, when they were last contacted, and a way back in.
  function outPanel(p) {
    if (!isOut(p)) return "";
    const x = outEntry(p), why = bringBackWhyNot(x);
    return `<section class="panel-s out-panel"><h3>Finished or out of this sequence</h3>
      <div class="stats">${stat("Status", OUT_STATUS[x.status] || x.status || "Out")}${stat("Finished", x.at ? fmtDate(x.at) : "—")}${stat("Last contacted", x.lastTouch ? `${fmtDate(x.lastTouch)}${x.lastTouchKind ? ` (${x.lastTouchKind})` : ""}` : "—")}</div>
      <p class="sub">Why: ${esc(readableReason(x.reason) || "Apollo gave no reason")}</p>
      ${why ? `<p class="muted small">Can't bring back: ${esc(why)}</p>` : `<button class="btn" data-act="bring-one" data-key="${esc(x.key)}" ${S.applying ? "disabled" : ""}>Bring back to active…</button>`}</section>`;
  }
  function sequencesPanel(p, d) {
    const others = R.otherEnrollments(p);
    const past = (p.totals && p.totals.pastSequences) || [];
    const out = d.action === "remove" || d.action === "move";
    const seg = (sid, v) => `<div class="seg sm" role="group" aria-label="${esc(seqName(sid))}">${["keep", "finish", "remove"].map((c) => `<button class="seg-btn ${v === c ? "on" : ""} ${c === "remove" ? "seg-danger" : ""}" data-act="dother" data-uid="${esc(p.uid)}" data-sid="${esc(sid)}" data-v="${c}">${c === "keep" ? "Keep active" : c === "finish" ? "Finish" : "Remove"}</button>`).join("")}</div>`;
    const done = (w) => `<span class="tag bad">${esc(w.label)} by Sequence Control</span><div class="sub">${esc(fmtDate(w.at))}</div>`;
    const wHere = writtenHere(p.uid);
    const hereChoice = wHere ? done(wHere) : out ? (d.mode === "remove" ? `<span class="tag bad">Will remove</span>` : `<span class="tag">Will finish</span>`) : `<span class="muted small">${esc(d.action ? ACTIONS[d.action] : "No decision yet")}</span>`;
    const here = `<tr class="here"><td><strong>${esc(S.data.meta.targetName)}</strong><div class="sub">This check</div></td><td>${enrollState(p.targetStatus, p.targetStep, p.targetReason ? esc(p.targetReason) : "")}</td><td>${hereChoice}</td><td>${others.length && !wHere ? `<button class="link" data-act="keep-only" data-uid="${esc(p.uid)}" data-sid="">Keep only here</button>` : ""}</td></tr>`;
    const rows = others.map((e) => { const w = writtenHere(p.uid, e.sequenceId); return `<tr><td>${link(`https://app.apollo.io/#/sequences/${e.sequenceId}`, e.name || seqName(e.sequenceId))}</td><td>${enrollState(e.status, e.step)}</td><td>${w ? done(w) : seg(e.sequenceId, R.otherChoice(d, e.sequenceId))}</td><td>${w ? "" : `<button class="link" data-act="keep-only" data-uid="${esc(p.uid)}" data-sid="${esc(e.sequenceId)}">Keep only here</button>`}</td></tr>`; }).join("");
    const pastRows = past.map((e) => `<tr class="past"><td>${link(`https://app.apollo.io/#/sequences/${e.sequenceId}`, e.name || seqName(e.sequenceId))}</td><td>${enrollState(e.status, null, [e.reason, e.finishedAt ? fmtDate(e.finishedAt) : ""].filter(Boolean).map(esc).join(" · "))}</td><td colspan="2"><span class="muted small">Already out</span></td></tr>`).join("");
    return `<section class="panel-s"><h3>Their sequences (${others.length + past.length + 1})</h3><p class="sub">Where they stand in each sequence right now (Active or Paused with the step they're on, or Finished). For the ones they're still in, choose Keep active, Finish or Remove. Nothing is written until you confirm on Apply.</p>
      <div class="table-wrap"><table class="mini seq-choice"><thead><tr><th>Sequence</th><th>Status</th><th>What happens</th><th></th></tr></thead><tbody>${here}${rows}${pastRows}</tbody></table></div></section>`;
  }

  function drawer() {
    const p = S.result && S.result.people.find((x) => x.uid === S.detail);
    if (!p) return "";
    const d = S.decisions[p.uid] || {}, t = p.totals;
    const tps = R.touchpoints(p, S.result.ctx);
    const calls = p.callResults || [];
    return `<div class="scrim" data-act="close"></div><aside class="drawer" role="dialog" aria-modal="true" aria-label="${esc(p.name)}">
      <div class="drawer-head"><span class="avatar lg">${esc(initials(p.name || p.email))}</span><div class="dh-text"><h2>${esc(p.name || p.email)}</h2><div class="sub">${esc(p.title)}${p.title ? " · " : ""}${esc(p.company)}</div>
        <div class="dh-links"><span class="mono">${esc(p.email)}</span>${link(p.link, "Open in Apollo", "chip-link")}${(p.duplicateRecords || []).map((r, i) => link(r.link, `Duplicate record ${i + 1}`, "chip-link")).join("")}</div></div>
        <button class="icon-btn" data-act="close" aria-label="Close">${icon("x")}</button></div>
      <div class="drawer-body">
        <div class="tags"><span class="bucket-tag b-${p.bucket}">${BUCKET_INFO[p.bucket].title}</span><span class="status s-${p.status}">${esc(R.STATUS_LABEL[p.status])}</span>${p.keepGroup ? `<span class="tag">${esc(p.keepGroup)}</span>` : ""}</div>
        <section class="panel-s"><h3>Your decision</h3><div class="seg wrap">${Object.entries(ACTIONS).map(([k, l]) => `<button class="seg-btn ${d.action === k ? "on" : ""}" data-act="choose" data-uid="${esc(p.uid)}" data-v="${k}">${l}</button>`).join("")}</div>
          ${d.action === "move" ? `<label class="field"><span>Move to</span><select id="d-move" class="input" data-act="dfield" data-uid="${esc(p.uid)}" data-k="moveTo">${moveOptions(d.moveTo)}</select></label>` : ""}
          ${d.action === "remove" || d.action === "move" ? `<div class="field"><span>Finish or remove in “${esc(S.data.meta.targetName)}”</span><div class="seg" role="group" aria-label="Finish or remove">
            <button class="seg-btn ${d.mode !== "remove" ? "on" : ""}" data-act="dmode" data-uid="${esc(p.uid)}" data-v="finish">Finish</button><button class="seg-btn seg-danger ${d.mode === "remove" ? "on" : ""}" data-act="dmode" data-uid="${esc(p.uid)}" data-v="remove">Remove</button></div>
            <p class="sub">${d.mode === "remove" ? "Deletes the enrollment and its history in this sequence. Can't be undone." : "Stops their remaining steps. They show as finished and their history stays."}</p></div>` : ""}
          <label class="field"><span>Note</span><textarea id="d-note" class="input" rows="2" data-act="dfield" data-uid="${esc(p.uid)}" data-k="note">${esc(d.note || "")}</textarea></label></section>
        ${outPanel(p)}${sequencesPanel(p, d)}
        <section class="panel-s"><h3>Why</h3>${p.findings.length ? `<ul class="findings">${p.findings.map((f) => `<li class="f-${f.effect}"><div class="f-top"><span class="rule-chip">${f.rule}</span><strong>${esc(R.RULE_LABEL[f.rule])}</strong><span class="eff e-${f.effect}">${f.effect === "remove" ? "Finish" : f.effect === "conflict" ? "Conflict" : "Review"}</span></div><p>${esc(f.reason)}</p><div class="sub">${whenOf(f) ? `<strong class="why-when">${esc(whenOf(f))}</strong> · ` : ""}${esc(f.source)}${f.basis ? ` · matched on ${esc(f.basis)}` : ""}${safeUrl(f.link) ? ` · ${link(f.link, "Open record")}` : ""}</div></li>`).join("")}</ul>` : `<p class="muted">Nothing found in any checked source.</p>`}
          ${(p.notChecked || []).length ? `<p class="sub">Not checked: ${esc(p.notChecked.join(", "))}</p>` : ""}</section>
        <section class="panel-s"><h3>Totals</h3><div class="stats">
          ${stat("Sequences", t.sequences)}${stat("Furthest step", t.furthestLabel || "—", t.furthest && t.furthest.sequenceName)}${stat("Calls", t.calls, `${t.callsConnected} connected`)}${stat("Emails sent", t.emailsSent, `${t.emailsOpened} opened · ${t.emailsReplied} replied`)}
          ${stat("LinkedIn steps", t.linkedin)}${stat("Meetings", t.meetings)}${stat("All touches", t.touchpoints)}${stat("Last touch", t.lastTouch ? fmtDate(t.lastTouch) : "—", t.daysSince != null ? `${t.daysSince} days ago · first ${fmtDate(t.firstTouch)}` : "")}</div></section>
        <section class="panel-s"><h3>Touchpoint history</h3>${tps.length ? `<ol class="timeline">${tps.map((x) => `<li class="tl-${esc(R.lc(x.kind))}"><span class="tl-dot"></span><div><div class="tl-top"><strong>${esc(x.type)}</strong><span class="muted small">${x.at ? fmtDate(x.at) : ""}</span></div><div>${safeUrl(x.link) ? link(x.link, x.result) : esc(x.result)}</div><div class="sub">${esc([x.sequence, x.step].filter(Boolean).join(" · "))}${x.subject ? ` · “${esc(x.subject)}”` : ""}</div></div></li>`).join("")}</ol>` : `<p class="muted">No touchpoints anywhere.</p>`}</section>
        ${calls.length ? `<section class="panel-s"><h3>Calls</h3><ul class="calls">${calls.map(({ call, cls }) => `<li><div class="tl-top"><strong>${esc((S.cfg.outcomeLabels || {})[call.outcomeId] || "No disposition")}</strong><span class="muted small">${fmtDate(call.at)} · ${esc(R.fmtDur(call.durationSec))} · ${esc(call.caller)}</span>${cls.connected ? `<span class="tag warn">Connected</span>` : ""}</div>${call.summary ? `<p>${esc(call.summary)}</p>` : `<p class="muted">No note</p>`}${call.trellusUrl ? link(call.trellusUrl, "Trellus recording and transcript", "chip-link") : ""}</li>`).join("")}</ul></section>` : ""}
      </div></aside>`;
  }
  const stat = (k, v, sub) => `<div class="stat"><span class="stat-k">${esc(k)}</span><span class="stat-v">${esc(v)}</span>${sub ? `<span class="stat-s">${esc(sub)}</span>` : ""}</div>`;

  // ----- Apply -----
  function viewApply() {
    if (!S.result) return "";
    const pl = plan(), meta = S.data.meta;
    const moveBySeq = {};
    for (const m of pl.moveTo) (moveBySeq[m.sequenceId] = moveBySeq[m.sequenceId] || []).push(m);
    const canReAdd = reAddable();
    const modeTag = (x) => (x.mode ? (x.mode === "remove" ? ` <span class="tag bad">Remove</span>` : ` <span class="tag">Finish</span>`) : "");
    const names = (items) => `<details class="names-wrap"><summary>Show ${plural(items.length, "contact")}</summary><ul class="names">${items.map((x) => `<li><span class="avatar sm">${esc(initials(x.name))}</span><div>${esc(x.name)}${modeTag(x)}<div class="sub">${esc(x.company)} · ${esc(x.email)}${x.sequenceId && x.mode ? ` · ${esc(seqName(x.sequenceId))}` : ""}${x.note ? ` · “${esc(x.note)}”` : ""}</div></div></li>`).join("")}</ul></details>`;
    const split = (items) => { const f = items.filter((x) => x.mode !== "remove").length, r = items.length - f; return [f ? `${f} finish (history kept)` : "", r ? `${r} remove (enrollment deleted)` : ""].filter(Boolean).join(" · "); };
    const bySeqMode = {};
    for (const x of pl.finishElsewhere) { const k = `${seqName(x.sequenceId)}: ${x.mode === "remove" ? "remove" : "finish"}`; bySeqMode[k] = (bySeqMode[k] || 0) + 1; }
    const running = (kind) => S.applying && S.applying.kind === kind;
    const progress = (kind) => running(kind) ? `<div class="apply-run" role="status"><span class="spinner" aria-hidden="true"></span><span id="apply-run">${S.applying.label} ${S.applying.done} of ${S.applying.total}…</span><div class="pbar"><span style="width:${S.applying.total ? Math.round((100 * S.applying.done) / S.applying.total) : 0}%"></span></div></div>` : "";
    const doneNote = (kind) => (pl.done && pl.done[kind]) ? `<p class="done-note">${icon("check")}${peopleN(pl.done[kind])} already done in Apollo.</p>` : "";
    const block = (n, kind, title, desc, items, btn) => `<section class="card apply-step"><div class="apply-n">${n}</div><div class="apply-body"><div class="card-head"><div><h2>${title}</h2><p class="muted">${desc}</p></div><span class="big-num">${items.length}</span></div>
      ${progress(kind)}${doneNote(kind)}${items.length && !running(kind) ? names(items) : ""}${btn && items.length && !running(kind) ? `<div class="card-foot"><button class="btn primary" data-act="ask-confirm" data-kind="${kind}" ${S.applying ? "disabled" : ""}>${btn}</button></div>` : ""}</div></section>`;
    return `<div class="metrics">${metric("Finish here", pl.removeHere.length)}${metric("Other sequences", pl.finishElsewhere.length)}${metric("Move", pl.moveTo.length)}${metric("Follow up", pl.tagged.length)}${metric("Keep", pl.kept.length)}${metric("Skip", pl.skipped.length)}</div>
      ${block(1, "removeHere", `Finish in “${esc(meta.targetName)}”`, `${pl.removeHere.length ? `${split(pl.removeHere)}. ` : ""}Finish stops their remaining steps and keeps their history. Remove deletes the enrollment and can't be undone. Set it per person in their panel or for a selection.`, pl.removeHere, `Finish ${pl.removeHere.length}…`)}
      ${(pl.alreadyOut || []).length ? `<div class="notice">${icon("check")}<div><strong>${peopleN(pl.alreadyOut.length)} already out of this sequence in Apollo, left as is</strong><span>Apollo already shows them finished or out, so nothing is written for them: ${esc(pl.alreadyOut.slice(0, 6).map((x) => x.name).join(", "))}${pl.alreadyOut.length > 6 ? "…" : ""}.${S.data.meta.liveAt ? ` Live status read ${esc(timeAgo(S.data.meta.liveAt))}.` : ""}</span></div></div>` : S.data && !S.data.meta.liveAt && pl.removeHere.length ? `<div class="notice">${icon("clock")}<div><strong>Check live status first?</strong><span>This list is from when the check ran. Re-reading Apollo skips anyone already finished since then. Read only, no credits.</span></div><button class="btn" data-act="check-live" ${S.live || S.collector ? "disabled" : ""}>${S.live ? esc(S.live) : "Check live status"}</button></div>` : ""}
      ${pl.noSequenceLeft.length ? `<div class="notice">${icon("alert")}<div><strong>${peopleN(pl.noSequenceLeft.length)} will be in no sequence</strong><span>They're coming out of this sequence and every other one they're in: ${esc(pl.noSequenceLeft.slice(0, 6).map((x) => x.name).join(", "))}${pl.noSequenceLeft.length > 6 ? "…" : ""}.</span></div></div>` : ""}
      ${block(2, "finishElsewhere", "Their other sequences", `What you chose for the other sequences people are active or paused in.${Object.keys(bySeqMode).length ? ` ${esc(Object.entries(bySeqMode).map(([k, n]) => `${k} ${n}`).join(" · "))}` : " Anyone set to Keep active stays as is."}`, pl.finishElsewhere, `Update ${plural(pl.finishElsewhere.length, "enrollment")}…`)}
      ${block(3, "moveTo", "Move to another sequence", `Adds them after step 1 removes them here. Apollo always starts added contacts at step 1.${Object.keys(moveBySeq).length ? ` ${Object.entries(moveBySeq).map(([sid, it]) => `${esc(seqName(sid))}: ${it.length}`).join(" · ")}` : ""}`, pl.moveTo, `Move ${pl.moveTo.length}…`)}
      ${block("·", "", "Follow up manually", "Tagged here only. Nothing is written to Apollo.", pl.tagged, "")}
      <section class="card"><div class="card-head"><div><h2>Re-add anyone removed by mistake</h2><p class="muted">Puts them back in this sequence with their original mailbox. Apollo starts them at step 1, not where they were.</p></div></div>
        ${canReAdd.length ? `<ul class="names">${canReAdd.map((l) => `<li><label class="inline"><input type="checkbox" data-act="readd-pick" data-uid="${esc(l.uid)}" ${S.readd.has(l.uid) ? "checked" : ""}> ${esc(l.name)}</label></li>`).join("")}</ul><div class="card-foot"><button class="btn" data-act="ask-confirm" data-kind="reAdd" ${S.readd.size && !S.applying ? "" : "disabled"}>Re-add ${S.readd.size}…</button></div>` : `<p class="muted">Nobody has been removed from this check yet.</p>`}</section>
      ${S.actionLog.length ? `<section class="card"><div class="card-head"><h2>What was written</h2></div><div class="table-wrap short"><table class="mini"><thead><tr><th>When</th><th>Contact</th><th>Action</th><th>Result</th></tr></thead><tbody>${S.actionLog.slice().reverse().slice(0, 400).map((l) => `<tr><td class="nowrap">${new Date(l.at).toLocaleString()}</td><td>${esc(l.name)}</td><td>${esc(actionLabel(l.action))}</td><td>${l.ok ? `<span class="tag ok">Done</span>` : `<span class="tag bad">Failed</span> ${esc(l.msg)}`}</td></tr>`).join("")}</tbody></table></div></section>` : ""}`;
  }
  const metric = (k, v) => `<div class="metric"><span class="metric-v">${v}</span><span class="metric-k">${esc(k)}</span></div>`;
  function confirmBox() {
    if (S.confirm === "skipTasks" || S.confirm === "skipRemove" || S.confirm === "completeTasks") return skipConfirm();
    const pl = plan(), meta = S.data.meta, k = S.confirm;
    let items = [], title = "", verb = "";
    if (k === "removeHere") { items = pl.removeHere.map((x) => ({ ...x, extra: x.mode === "remove" ? "Remove" : "Finish" })); title = `Finish ${plural(items.length, "contact")} in “${meta.targetName}”`; verb = "Finish them"; }
    if (k === "finishElsewhere") { items = pl.finishElsewhere.map((x) => ({ ...x, extra: `${x.mode === "remove" ? "Remove from" : "Finish in"} ${seqName(x.sequenceId)}` })); title = `Update ${plural(items.length, "enrollment")} in other sequences`; verb = "Update them"; }
    const removing = (k === "removeHere" || k === "finishElsewhere") ? items.filter((x) => x.mode === "remove").length : 0;
    if (k === "moveTo") { items = pl.moveTo.map((x) => ({ ...x, extra: seqName(x.sequenceId) })); title = `Add ${plural(items.length, "contact")} to another sequence`; verb = "Add them"; }
    if (k === "reAdd") { items = S.result.people.filter((p) => S.readd.has(p.uid)); title = `Re-add ${items.length} to “${meta.targetName}”`; verb = "Re-add them"; }
    const bringing = k === "bringBack";
    if (bringing) { const all = outEntries(); items = [...S.bringBack].map((key) => all.find((x) => x.key === key)).filter((x) => x && !bringBackWhyNot(x)).map((x) => ({ ...x, extra: "Active, step 1", note: `${readableReason(x.reason) || "No reason from Apollo"}${x.at ? ` · finished ${fmtDate(x.at)}` : ""}${x.lastTouch ? ` · last contacted ${fmtDate(x.lastTouch)}` : ""}` })); title = `Bring back ${plural(items.length, "contact")} to “${meta.targetName}”`; verb = "Bring them back"; }
    return `<div class="scrim" data-act="cancel-confirm"></div><div class="confirm" role="alertdialog" aria-modal="true" aria-label="${esc(title)}"><div class="confirm-ic">${icon("alert")}</div><h2>${esc(title)}</h2><p>This writes to your live Apollo account. Everyone affected:</p>
      <ul class="names scroll">${items.map((x) => `<li><span class="avatar sm">${esc(initials(x.name))}</span><div>${esc(x.name)}<div class="sub">${esc(x.company || "")} · ${esc(x.email || "")}${x.extra ? ` → ${esc(x.extra)}` : ""}</div>${x.note || x.reason ? `<div class="sub why-line">Why: ${esc(x.note || x.reason)}</div>` : ""}</div></li>`).join("")}</ul>
      ${removing ? `<label class="inline ack"><input type="checkbox" data-act="confirm-ack" ${S.confirmAck ? "checked" : ""}> I understand ${plural(removing, "enrollment")} will be <strong>deleted</strong> in Apollo, history included, and can't be undone.</label>` : ""}
      ${bringing ? `<label class="inline ack"><input type="checkbox" data-act="confirm-ack" ${S.confirmAck ? "checked" : ""}> I understand they go back in as <strong>active at step 1</strong>, from their original mailbox, and the sequence will contact them again.</label>` : ""}
      ${k === "removeHere" || k === "finishElsewhere" ? `<label class="field"><span>Reason (optional). Typed here, it goes to Apollo as the finish reason for everyone and to History.</span><input class="input" type="text" data-act="apply-reason" value="${esc(S.applyReason)}" maxlength="200" placeholder="Blank: each person's note goes to Apollo, or a general note if they have none"></label>` : ""}
      <div class="card-foot"><button class="btn ghost" data-act="cancel-confirm">Cancel</button><button class="btn danger" data-act="do-confirm" ${(removing || bringing) && (!S.confirmAck || !items.length) ? "disabled" : ""}>${esc(verb)}</button></div></div>`;
  }

  // ----- Skip steps -----
  function viewSkip() {
    const sk = S.skip;
    const seqs = viewSeqs();
    const seq = S.sequences && S.sequences[sk.seqId];
    const picker = `<section class="card"><div class="card-head"><div><h2>Sequence</h2><p class="muted">Reads every open task in the sequence. Nothing changes until you confirm.</p></div></div>
      <div class="skip-pick"><select class="input" data-act="skip-seq" aria-label="Sequence" ${sk.running ? "disabled" : ""}><option value="">${S.seqLoading ? "Loading your sequences…" : "Pick a sequence"}</option>${seqs.map((s) => `<option value="${esc(s.id)}" ${s.id === sk.seqId ? "selected" : ""}>${esc(s.name)}${s.active ? "" : " (paused)"}</option>`).join("")}</select>
      ${sk.seqId ? `<button class="btn" data-act="skip-load" ${sk.loading || sk.running ? "disabled" : ""}>Reload tasks</button>` : ""}${S.sequences ? ownerSwitch() + seqRefresh() : ""}</div>
      ${sk.loading ? `<p class="muted" id="skip-prog" role="status">${esc(sk.progress)}</p>` : ""}${sk.err ? `<div class="banner warn" role="alert">${icon("alert")}<div>${esc(sk.err)}</div></div>` : ""}</section>`;
    if (!sk.loaded) return picker + skipLog();
    const all = sk.loaded.tasks;
    const groups = R.groupTasksByStep(all, { overdueOnly: sk.overdueOnly });
    const sel = skipSelected(), people = uniqueBy(sel, "contactId").length;
    const overdue = all.filter((t) => t.overdue).length;
    const busy = !!sk.running;
    const rules = skipRules();
    const lastRun = !rules ? S.runs.filter((r) => r.targetId === sk.seqId && r.status === "done" && !r.demo).sort((a, b) => (R.toMs(b.finishedAt || b.createdAt) || 0) - (R.toMs(a.finishedAt || a.createdAt) || 0))[0] : null;
    let rulesCard;
    if (rules) {
      const inList = new Set(all.map((t) => t.contactId));
      const rmAll = [...rules.by.entries()].filter(([, v]) => v.bucket === "REMOVE");
      const already = rmAll.filter(([id]) => sk.takenOut.has(id) || S.actionLog.some((l) => l.ok && l.contactId === id && l.action.startsWith("removed ("))).length;
      const rm = rmAll.filter(([id]) => !(sk.takenOut.has(id) || S.actionLog.some((l) => l.ok && l.contactId === id && l.action.startsWith("removed ("))));
      const rmHere = rm.filter(([id]) => inList.has(id)).length, rv = [...rules.by.values()].filter((v) => v.bucket !== "REMOVE").length;
      rulesCard = `<section class="card rules-card"><div class="card-head"><div><h2>Clean by the rules</h2><p class="muted">From the rules check of ${fmtDate(rules.at)}: <strong>${peopleN(rm.length)}</strong> still to finish (contact made, not interested, a client, already in another system)${already ? `, ${already} already taken out` : ""}, ${rv} to review.${rm.length > rmHere ? ` ${rm.length - rmHere} of them have no open task here; take them out from Review → Apply.` : ""}</p></div>
        <div class="skip-tools"><button class="btn" data-act="view" data-v="review">Open the review</button><button class="btn primary" data-act="skip-pick-rules" ${rmHere && !busy ? "" : "disabled"}>${rmHere ? `Pick the ${rmHere} to finish` : "None left here to finish"}</button></div></div></section>`;
    } else {
      rulesCard = `<section class="card rules-card"><div class="card-head"><div><h2>Clean by the rules</h2><p class="muted">Check everyone in this sequence against every source first (calls, replies, HubSpot, Switchboard, Echo, Outlook, clients). Anyone the rules say to finish gets marked here so you can take them out in one go.</p></div>
        <div class="skip-tools">${lastRun ? `<button class="btn" data-act="open-run" data-id="${esc(lastRun.id)}">Open last check (${fmtDate(lastRun.finishedAt || lastRun.createdAt)})</button>` : ""}<button class="btn primary" data-act="skip-run-check">${icon("play")}Run the rules on this sequence</button></div></div></section>`;
    }
    const tagFor = (id) => { const r = rules && rules.by.get(id); if (!r) return ""; const [cls, txt] = RULE_TAG[r.bucket]; return ` <span class="tag ${cls}" title="${esc(r.reason)}">${txt}</span>`; };
    const rows = groups.map((g) => {
      const n = g.tasks.filter((x) => sk.sel.has(x.id)).length, allOn = n === g.tasks.length, open = sk.open.has(g.key);
      return `<tr class="${n ? "sel" : ""}"><td class="chk"><input type="checkbox" data-act="skip-group" data-g="${esc(g.key)}" ${allOn ? "checked" : ""} ${n && !allOn ? 'data-mixed="1"' : ""} aria-label="Select all of step ${esc(g.step)} ${esc(g.typeLabel)}"></td>
        <td><strong>Step ${esc(g.step ?? "?")}</strong></td><td>${esc(g.typeLabel)}</td><td class="num">${g.tasks.length}</td><td class="num">${g.overdue ? `<span class="tag bad">${g.overdue}</span>` : "0"}</td><td>${fmtDate(g.earliest)}</td>
        <td class="num">${n ? `${n} picked` : ""}${rules ? (() => { const k = g.tasks.filter((x) => (rules.by.get(x.contactId) || {}).bucket === "REMOVE").length; return k ? ` <span class="tag bad">${k} to finish</span>` : ""; })() : ""}</td><td><button class="link" data-act="skip-expand" data-g="${esc(g.key)}" aria-expanded="${open}">${open ? "Hide people" : "Show people"}</button></td></tr>
        ${open ? `<tr class="sub-row"><td></td><td colspan="7"><ul class="names skip-names">${g.tasks.map((x) => `<li><label class="inline"><input type="checkbox" data-act="skip-one" data-id="${esc(x.id)}" ${sk.sel.has(x.id) ? "checked" : ""}> ${esc(x.name)}</label>${tagFor(x.contactId)}<span class="sub">due ${fmtDate(x.dueDate)}${x.overdue ? " · overdue" : ""} · ${link(x.link, "Apollo ↗")}</span></li>`).join("")}</ul></td></tr>` : ""}`;
    }).join("");
    return picker + rulesCard + `<div class="metrics">${metric("Open tasks", all.length)}${metric("Overdue", overdue)}${metric("Steps with tasks", new Set(all.map((t) => t.step)).size)}${metric("Picked", sel.length)}</div>
      <section class="card"><div class="card-head"><div><h2>Open tasks by step</h2><p class="muted">${esc(seq ? seq.name : "")} · read ${new Date(sk.loaded.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. Tick a step to pick everyone on it, or open it to pick people.</p></div>
        <div class="skip-tools"><button class="btn sm" data-act="skip-all" ${busy ? "disabled" : ""}>Pick all ${groups.reduce((a, g) => a + g.tasks.length, 0)}</button><button class="btn sm" data-act="skip-all-overdue" ${busy || !overdue ? "disabled" : ""}>Pick all overdue (${overdue})</button>
        <label class="inline"><input type="checkbox" data-act="skip-overdue" ${sk.overdueOnly ? "checked" : ""}> Show overdue only</label></div></div>
        ${groups.length ? `<div class="table-wrap short"><table class="mini skip-table"><thead><tr><th class="chk"></th><th>Step</th><th>Type</th><th class="num">Open</th><th class="num">Overdue</th><th>Oldest due</th><th class="num"></th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="muted">No open tasks${sk.overdueOnly ? " are overdue" : ""} in this sequence.</p>`}
        ${sk.loaded.total > all.length + (sk.loaded.dropped || 0) + (sk.loaded.handled || 0) ? `<p class="muted">Apollo reported ${sk.loaded.total} open tasks; ${all.length} were read. Reload to pick up the rest.</p>` : ""}
      </section>
      <section class="card skip-act"><div class="card-head"><div><h2>${sel.length ? `${plural(sel.length, "task")} picked · ${peopleN(people)}` : "Nothing picked yet"}</h2>
        <p class="muted">Complete marks the step done (only if you really made the call or sent the message) and moves them to the next step. Skip moves them past it without doing it. Finish stops them in this sequence altogether.</p></div>${sel.length ? `<button class="link" data-act="skip-clear">Clear</button>` : ""}</div>
        <label class="field"><span>Finish as</span><select class="input" data-act="skip-mode" ${busy ? "disabled" : ""}><option value="finish" ${sk.mode !== "remove" ? "selected" : ""}>Finish: stop their steps, keep history</option><option value="remove" ${sk.mode === "remove" ? "selected" : ""}>Remove: delete the enrollment and its history</option></select></label>
        <label class="field"><span>Note for Apollo (optional)</span><input class="input" type="text" data-act="skip-note" value="${esc(sk.note)}" placeholder="e.g. Step 1 calls cleared before restart" maxlength="200"></label>
        ${busy ? `<p class="muted" id="skip-run" role="status">${sk.running.kind !== "skipRemove" ? `${sk.running.kind === "completeTasks" ? "Completing" : "Skipping"} ${sk.running.done} of ${sk.running.total}…` : `Taking ${sk.running.total} out…`}</p>` : ""}
        <div class="card-foot">${busy && sk.running.kind !== "skipRemove" ? `<button class="btn ghost" data-act="skip-stop">Stop</button>` : ""}
          <button class="btn" data-act="ask-confirm" data-kind="skipRemove" ${sel.length && !busy ? "" : "disabled"}>${sel.length ? `Take ${peopleN(people)} out…` : "Take people out…"}</button>
          <button class="btn" data-act="ask-confirm" data-kind="completeTasks" ${sel.length && !busy ? "" : "disabled"}>${icon("check")}${sel.length ? `Complete ${plural(sel.length, "task")}…` : "Complete tasks…"}</button>
          <button class="btn primary" data-act="ask-confirm" data-kind="skipTasks" ${sel.length && !busy ? "" : "disabled"}>${icon("skip")}${sel.length ? `Skip ${plural(sel.length, "task")}…` : "Skip tasks…"}</button></div></section>` + skipLog();
  }
  function skipLog() {
    const log = S.skip.log;
    if (!log.length) return "";
    return `<section class="card"><div class="card-head"><h2>What was written</h2></div><div class="table-wrap short"><table class="mini"><thead><tr><th>When</th><th>Contact</th><th>Action</th><th>Result</th></tr></thead><tbody>${log.slice().reverse().slice(0, 500).map((l) => `<tr><td class="nowrap">${new Date(l.at).toLocaleString()}</td><td>${esc(l.name)}</td><td>${esc(actionLabel(l.action))}${l.typeLabel ? ` · ${esc(l.typeLabel)}` : ""}</td><td>${l.ok ? `<span class="tag ok">Done</span>` : `<span class="tag bad">Failed</span> ${esc(l.msg)}`}</td></tr>`).join("")}</tbody></table></div></section>`;
  }
  function skipConfirm() {
    const sk = S.skip, k = S.confirm, items = skipSelected();
    const seq = (S.sequences || {})[sk.seqId] || { name: "" };
    const people = uniqueBy(items.filter((x) => x.contactId), "contactId"), noContact = items.filter((x) => !x.contactId).length;
    const completing = k === "completeTasks";
    const skipping = k === "skipTasks" || completing;
    const removing = !skipping && sk.mode === "remove";
    const list = skipping ? items : people;
    const title = completing ? `Complete ${plural(items.length, "task")} in “${seq.name}”` : skipping ? `Skip ${plural(items.length, "task")} in “${seq.name}”` : `Take ${peopleN(people.length)} out of “${seq.name}”`;
    const what = completing ? "Only do this for steps you have really done. Each task is marked done and the person moves to the next step, and if that step is an automatic email Apollo can send it right away. Apollo can't reopen a completed task." : skipping ? "Each person moves past that step. Apollo can't reopen a skipped task." : sk.mode === "remove" ? "Apollo deletes their enrollment here, history included, and it can't be undone. Their open tasks here go too." : "Apollo finishes them here: their remaining steps stop and their history stays. Their open tasks here go too.";
    return `<div class="scrim" data-act="cancel-confirm"></div><div class="confirm" role="alertdialog" aria-modal="true" aria-label="${esc(title)}"><div class="confirm-ic">${icon("alert")}</div><h2>${esc(title)}</h2><p>This writes to your live Apollo account. ${esc(what)} Everyone affected:</p>
      <ul class="names scroll">${list.map((x) => `<li><span class="avatar sm">${esc(initials(x.name))}</span><div>${esc(x.name)}<div class="sub">${skipping ? `Step ${esc(x.step ?? "?")} · ${esc(x.typeLabel)} · due ${esc(fmtDate(x.dueDate))}` : esc(`${items.filter((t) => t.contactId === x.contactId).length} picked task(s)`)}</div></div></li>`).join("")}</ul>
      ${sk.note.trim() ? `<p class="muted">Note: “${esc(sk.note.trim())}”</p>` : ""}
      ${!skipping && noContact ? `<p class="muted">${plural(noContact, "picked task")} with no Apollo contact ${noContact === 1 ? "is" : "are"} left as is.</p>` : ""}
      ${removing ? `<label class="inline ack"><input type="checkbox" data-act="confirm-ack" ${S.confirmAck ? "checked" : ""}> I understand ${plural(people.length, "enrollment")} will be <strong>deleted</strong> in Apollo, history included, and can't be undone.</label>` : ""}
      <div class="card-foot"><button class="btn ghost" data-act="cancel-confirm">Cancel</button><button class="btn danger" data-act="do-confirm" ${(removing && !S.confirmAck) || (!skipping && !people.length) ? "disabled" : ""}>${completing ? "Complete them" : skipping ? "Skip them" : sk.mode === "remove" ? "Remove them" : "Finish them"}</button></div></div>`;
  }

  // ----- History -----
  function viewHistory() {
    if (!S.history) return `<section class="card"><p class="muted">Loading history…</p></section>`;
    const inView = (sid) => seqInView(sid);
    const runs = (S.runs || []).filter((r) => inView(r.targetId));
    const writesByRun = {};
    for (const h of S.history) if (h.runId && h.ok && /^(removed|finished)/.test(h.action)) writesByRun[h.runId] = (writesByRun[h.runId] || 0) + 1;
    const q = S.historyQ.trim().toLowerCase();
    const rows = S.history.filter((h) => inView(h.sequenceId) && (!S.historySeq || h.sequenceId === S.historySeq)
      && (!q || [h.name, h.company, h.email, h.reason, h.sequenceName, h.action, h.by].some((v) => (v || "").toLowerCase().includes(q))));
    const seqOpts = [...new Map(S.history.filter((h) => inView(h.sequenceId)).map((h) => [h.sequenceId, h.sequenceName])).entries()].filter(([id]) => id);
    const removedN = S.history.filter((h) => inView(h.sequenceId) && h.ok && /^(removed|taken out|Stopped|Removed)/i.test(h.action)).length;
    const owner = (sid) => (S.sequences && S.sequences[sid] && S.sequences[sid].owner ? firstName(S.sequences[sid].owner) : "");
    return `<div class="metrics">${metric("Checks run", runs.length)}${metric("People removed", removedN)}${metric("All writes", rows.length)}</div>
      <section class="card"><div class="card-head"><div><h2>Checks</h2><p class="muted">Every sequence check, newest first.</p></div></div>
        ${runs.length ? `<div class="table-wrap short"><table class="mini"><thead><tr><th>When</th><th>Sequence</th><th>Owner</th><th>Run by</th><th class="num">People</th><th class="num">Removed / finished</th><th>Status</th><th></th></tr></thead><tbody>${runs.map((r) => `<tr><td class="nowrap">${esc(new Date(r.createdAt).toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }))}</td><td>${esc(r.targetName)}</td><td>${esc(owner(r.targetId))}</td><td>${esc(r.by || "—")}</td><td class="num">${(r.counts && r.counts.people) || "—"}</td><td class="num">${writesByRun[r.id] || 0}</td><td>${esc(runStatusText(r))}</td><td>${r.status === "done" ? `<button class="btn sm" data-act="hist-open" data-id="${esc(r.id)}">Open</button>` : ""}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted">No checks yet for this view.</p>`}</section>
      <section class="card"><div class="card-head"><div><h2>Removed and other changes</h2><p class="muted">Everything this tool wrote to Apollo, with the reason recorded at the time.</p></div></div>
        <div class="row-gap hist-filters"><input id="hist-q" class="input" type="search" data-act="hist-q" value="${esc(S.historyQ)}" placeholder="Search name, company, email or reason" aria-label="Search history">
          <select class="input" data-act="hist-seq" aria-label="Sequence"><option value="">All sequences</option>${seqOpts.map(([id, n]) => `<option value="${esc(id)}" ${S.historySeq === id ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>
        ${rows.length ? `<div class="table-wrap"><table class="mini hist-table"><thead><tr><th>When</th><th>Person</th><th>Sequence</th><th>What happened</th><th>Why</th><th>By</th><th>Result</th></tr></thead><tbody>${rows.slice(0, 1000).map((h) => `<tr><td class="nowrap">${esc(new Date(h.at).toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }))}</td><td><strong>${esc(h.name || "")}</strong>${h.company ? `<div class="sub">${esc(h.company)}</div>` : ""}</td><td>${esc(h.sequenceName || "")}${h.step != null ? `<div class="sub">Step ${esc(h.step)}</div>` : ""}</td><td>${esc(actionLabel(h.action))}<div class="sub">${esc(h.via || "")}</div></td><td class="why">${h.reason ? esc(h.reason) : `<span class="muted">No reason recorded</span>`}${h.sent && h.sent !== h.reason ? `<div class="sub">Sent to Apollo: ${esc(h.sent)}</div>` : ""}</td><td>${esc(h.by || "—")}</td><td>${h.ok ? `<span class="tag ok">Done</span>` : `<span class="tag bad">Failed</span> ${esc(h.msg || "")}`}</td></tr>`).join("")}</tbody></table></div>${rows.length > 1000 ? `<p class="muted">Showing the newest 1,000. Search to narrow it.</p>` : ""}` : `<p class="muted">${S.history.length ? "Nothing matches." : "Nothing has been written to Apollo from this tool yet."}</p>`}</section>`;
  }

  // ----- Prompts: read from Apollo, never written back -----
  const PRM_DOC_MAX = 180000; // stay well under the 256 KiB per-document limit
  async function loadPrompts() {
    if (S.prompts) return;
    let items = [], meta = null;
    if (!S.demo && S.store) { try { meta = await S.store.get("prmmeta"); if (meta && meta.n) items = await loadList("prm", meta.n); } catch { /* first visit */ } }
    S.prm.meta = meta;
    S.prm.dismissed = new Set((meta && meta.dismissed) || []);
    S.prm.steps = (meta && meta.steps) || {};
    S.prm.last = (meta && meta.last) || null;
    S.prm.seqFolder = (meta && meta.seqFolder) || {};
    S.prm.folders = (meta && meta.folders) || [];
    const seeds = window.SH_PROMPT_SEEDS || { SEEDS: [], AT: "" };
    const add = P.seedsToAdd(seeds.SEEDS, seeds.AT, new Set(items.map((p) => p.id)), S.prm.dismissed);
    S.prompts = items.map(P.withHistoryFields).concat(add);
    if (add.length) await savePrompts();
  }
  async function savePrompts() {
    if (S.demo || !S.store) return;
    try {
      const chunks = []; let cur = [], size = 0;
      for (const p of S.prompts) { const n = JSON.stringify(p).length; if (cur.length && size + n > PRM_DOC_MAX) { chunks.push(cur); cur = []; size = 0; } cur.push(p); size += n; }
      if (cur.length) chunks.push(cur);
      for (let i = 0; i < chunks.length; i++) await S.store.set(`prm__${i}`, { kind: "prm", items: chunks[i] });
      const old = (S.prm.meta && S.prm.meta.n) || 0;
      S.prm.meta = { kind: "prmmeta", n: chunks.length, dismissed: [...S.prm.dismissed], steps: S.prm.steps, last: S.prm.last, seqFolder: S.prm.seqFolder, folders: S.prm.folders, at: Date.now() };
      await S.store.set("prmmeta", S.prm.meta);
      for (let i = chunks.length; i < old; i++) await S.store.del(`prm__${i}`).catch(() => {});
    } catch (e) { S.toast = `Couldn't save prompts: ${e.message}`; }
  }
  const promptSeqSet = () => new Set((S.cfg.promptSequences || []).concat(S.cfg.promptSequencesAdded || []).map((n) => String(n).trim().toLowerCase()));
  // Apollo sequences with an email step that aren't in the Prompt library yet (and weren't waved off).
  const hasEmailStep = (x) => (x.steps || []).some((st) => /email/.test(st.type || ""));
  function newInApollo() {
    const hidden = new Set((S.cfg.promptSequencesHidden || []).map((n) => String(n).toLowerCase()));
    return Object.values(S.sequences || {}).filter((x) => !x.archived && hasEmailStep(x) && !isPromptSeq(x.name) && !hidden.has((x.name || "").toLowerCase()))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  const isPromptSeq = (name) => promptSeqSet().has(String(name || "").trim().toLowerCase());
  const seqByName = (name) => Object.values(S.sequences || {}).find((x) => (x.name || "").trim().toLowerCase() === (name || "").trim().toLowerCase());
  const seqOfFile = (f) => (S.sequences && f.sequenceId && S.sequences[f.sequenceId]) || seqByName(f.sequence);
  async function syncPrompts(only, { auto = false } = {}) {
    if (S.prm.syncing || S.demo || !S.mcp) return;
    // Re-read the sequence list first, so a sequence just made in Apollo is picked up
    // (an automatic refresh on open reuses a list read in the last 5 minutes).
    const quiet = S.toast;
    if (!auto || !S.sequences || Date.now() - S.seqLoadedAt > 300000) await loadSequences();
    if (!S.sequences) return;
    S.toast = quiet;
    await loadPrompts();
    const live = S.prompts.filter(P.isActive);
    const ids = new Set(live.map((p) => p.sequenceId).filter(Boolean)), names = new Set(live.map((p) => (p.sequence || "").toLowerCase()));
    // Every sequence in the current Show view that has an email step, or already has prompts on file.
    // Every library sequence, whatever the Show view, including ones only known from saved copies.
    const targets = Object.values(S.sequences).filter((x) => !x.archived && (!only || (x.name || "").toLowerCase() === String(only).toLowerCase()))
      .filter((x) => isPromptSeq(x.name) && (hasEmailStep(x) || ids.has(x.id) || names.has((x.name || "").toLowerCase())));
    S.prm.syncing = { done: 0, total: targets.length, failed: [] }; render();
    const col = new C.Collector({ mcp: S.mcp, store: S.store, cfg: S.cfg });
    const incoming = [], read = [];
    try {
      await col.loadBudget();
      for (const x of targets) {
        try {
          const d = await C.sequenceDetail(col, x.id);
          incoming.push(...P.promptsFromCampaign(d));
          read.push(d.emailer_campaign.name || x.name);
          S.prm.steps[d.emailer_campaign.name || x.name] = P.stepsFromCampaign(d);
          S.prm.readAt[(d.emailer_campaign.name || x.name).toLowerCase()] = Date.now();
        } catch (e) {
          S.prm.syncing.failed.push(`${x.name}: ${e.message}`);
          if (e instanceof C.BudgetHit || e instanceof C.Stopped || e instanceof C.SourceDown) break;
        }
        S.prm.syncing.done++; render();
      }
      await col.saveBudget();
    } catch (e) { S.prm.syncing.failed.push(e.message); }
    const r = P.syncPromptsFromApollo(S.prompts, incoming, read);
    S.prompts = r.prompts;
    const failed = S.prm.syncing.failed;
    S.prm.last = { at: new Date().toISOString(), by: S.actor ? S.actor.name : "", read: read.length, failed: failed.length, added: r.added.length, replaced: r.replaced.length, retired: r.retired.length };
    S.prm.syncing = null;
    await savePrompts();
    const fresh = newInApollo();
    const bits = [only ? `Refreshed ${only} from Apollo` : `Read ${plural(read.length, "sequence")} from Apollo`];
    if (r.added.length) bits.push(`${r.added.length} new`);
    if (r.replaced.length) bits.push(`${r.replaced.length} changed (old wording kept)`);
    if (r.retired.length) bits.push(`${r.retired.length} no longer running`);
    if (!r.added.length && !r.replaced.length && !r.retired.length) bits.push("no changes");
    if (!only && fresh.length) bits.push(`${plural(fresh.length, "sequence")} in Apollo not in the library yet (see above)`);
    if (auto && !failed.length && !r.added.length && !r.replaced.length && !r.retired.length) { S.toast = quiet; render(); return; }
    S.toast = `${bits.join(" · ")}.${failed.length ? ` ${plural(failed.length, "sequence")} couldn't be read: ${failed.slice(0, 2).join("; ")}` : ""}`;
    render();
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
    try {
      const ta = document.createElement("textarea"); ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand("copy"); ta.remove(); return ok;
    } catch { return false; }
  }
  const REFS = (window.SH_REFERENCES && window.SH_REFERENCES.REFERENCES) || [];
  const promptById = (id) => (S.prompts || []).find((p) => p.id === id) || REFS.find((p) => p.id === id);
  const refsGroup = (sel) => (REFS.length ? `<optgroup label="Saved references">${REFS.map((r) => `<option value="${esc(r.id)}" ${sel === r.id ? "selected" : ""}>${esc(r.title)}</option>`).join("")}</optgroup>` : "");
  async function patchPrompts(ids, patch) {
    const set = new Set(ids), now = new Date().toISOString();
    S.prompts = S.prompts.map((p) => (set.has(p.id) ? { ...p, ...patch, updatedAt: now } : p));
    await savePrompts();
  }

  function promptFilesInView() {
    const q = S.prm.q.trim().toLowerCase();
    const hay = (p) => [p.sequence, p.step, p.subject, p.systemPrompt, p.userPrompt, p.title, p.notes, ...(p.tags || [])].join(" ").toLowerCase();
    return P.sequenceFiles(S.prompts || []).filter((f) => {
      if (!isPromptSeq(f.sequence)) return false;
      const seq = seqOfFile(f);
      if (seq && !seqInView(seq.id) && f.sequence !== S.prm.sel) return false;
      if (S.prm.line && P.lineFromSequenceName(f.sequence) !== S.prm.line) return false;
      if (f.archived && !S.prm.archived) return false;
      if (q && !(S.prompts || []).some((p) => (p.sequence || "").toLowerCase() === f.sequence.toLowerCase() && hay(p).includes(q))) return false;
      return true;
    });
  }
  const STALE_MS = 14 * 86400000;
  function fileFlags(f) {
    if (S.demo) return "";
    const seq = seqOfFile(f);
    if (S.sequences && !seq) return `<span class="tag warn" title="No sequence by this name in Apollo now. Its history stays here.">Not in Apollo</span>`;
    if (seq && !seq.active) return `<span class="tag" title="Paused or inactive in Apollo">Paused</span>`;
    if (f.activeCount && f.lastSeenAt && Date.now() - R.toMs(f.lastSeenAt) > STALE_MS) return `<span class="tag warn" title="Not read from Apollo in over two weeks. Sync to refresh.">Not synced lately</span>`;
    return "";
  }
  const waitText = (st) => {
    if (!st.waitTime) return "right away";
    const unit = { minute: "min", hour: "hour", day: "day" }[st.waitMode] || st.waitMode || "day";
    return `after ${st.waitTime} ${unit}${st.waitTime === 1 || unit === "min" ? "" : "s"}`;
  };
  const typeText = (t) => ({ auto_email: "Automatic email", manual_email: "Manual email", call: "Call", action_item: "Task", linkedin_step_message: "LinkedIn message", linkedin_step_connect: "LinkedIn connect", linkedin_step_view_profile: "LinkedIn profile view", linkedin_step_interact_post: "LinkedIn post" }[t] || String(t || "Step").replace(/_/g, " "));
  const stepTitle = (base) => { const m = /^step\s*(\d+)\s*(.*)$/i.exec(base || ""); return m ? `Step ${m[1]} · ${typeText(m[2].trim().replace(/\s+/g, "_"))}` : base; };
  const stepLabelNice = (label) => { const { base, variant } = P.splitStepLabel(label || ""); return `${stepTitle(base)}${variant ? `, variant ${variant}` : ""}`; };
  const pctText = (v) => (v == null ? "—" : `${v}%`);
  const numText = (v) => (v == null ? "—" : String(v));
  const DRAFT_STATUS = { working: "Working", ready: "Ready" };
  const shortDate = (s) => { const t = R.toMs(s); return t ? new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "?"; };
  const allDrafts = () => (S.prompts || []).filter(P.isDraft);
  const folderOf = (f) => S.prm.seqFolder[(f.sequence || "").toLowerCase()] || f.folder || "Unfiled";
  const liveDrafts = (name) => draftsOfSeq(name).filter((d) => !d.archivedAt);
  const archivedDrafts = (name) => draftsOfSeq(name).filter((d) => d.archivedAt);
  const pastOf = (f) => f.slots.reduce((n, sl) => n + sl.past.length, 0);
  const draftsOfSeq = (name) => allDrafts().filter((d) => (d.sequence || "").toLowerCase() === (name || "").toLowerCase()).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const creditsNote = () => `<span class="credit-pill" title="The Prompt library and Sequence Generator only read sequences from Apollo. Reading a sequence costs no credits, and every tool that spends credits is blocked in code.">${icon("check")}0 Apollo credits used</span>`;

  /** Every live Apollo prompt in the prompt sequences, for picking a starting point. */
  // Start from a sequence that isn't in the Prompt library yet (a new one, live or not): add it, read it
  // from Apollo (read only), then start from its first email prompt. With no prompt on its steps yet,
  // start blank; drafts save under that sequence.
  async function genAddSequence(name) {
    S.cfg.promptSequencesAdded = [...new Set((S.cfg.promptSequencesAdded || []).concat(name))];
    S.cfg.promptSequencesHidden = (S.cfg.promptSequencesHidden || []).filter((n) => String(n).toLowerCase() !== name.toLowerCase());
    cfgChanged({ reeval: false });
    S.toast = `Reading ${name} from Apollo…`; render();
    await syncPrompts(name);
    const first = liveChoices().find((c) => c.seq.toLowerCase() === name.toLowerCase());
    S.prm.sel = name;
    S.gen.baseId = first ? first.p.id : "";
    S.toast = first ? `Added ${name} to the Prompt library. Starting from its ${first.label}.` : `Added ${name} to the Prompt library. Its email steps have no prompt yet, so this starts blank; drafts save under ${name}.`;
    render();
  }
  function liveChoices() {
    const out = [];
    for (const f of P.sequenceFiles(S.prompts || [])) {
      if (!isPromptSeq(f.sequence)) continue;
      for (const g of P.stepGroups(f)) for (const v of g.variants) if (v.slot.active) out.push({ p: v.slot.active, seq: f.sequence, label: `${stepTitle(g.base)}${v.variant ? `, variant ${v.variant}` : ""}`, variant: v.variant });
    }
    return out;
  }

  // ----- Prompt library -----
  function viewPrompts() {
    if (!S.prompts) return `<section class="card"><p class="muted">Loading prompts…</p></section>`;
    const files = promptFilesInView();
    if (S.prm.sel && !files.some((f) => f.sequence === S.prm.sel)) S.prm.sel = "";
    const sel = files.find((f) => f.sequence === S.prm.sel);
    const sy = S.prm.syncing, last = S.prm.last;
    const lastText = last ? `Synced ${new Date(last.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}${last.by ? ` by ${last.by}` : ""}` : "Not synced yet. Showing the copies saved Nov 23.";
    const toolbar = `<div class="prm-toolbar">
        ${S.sequences ? ownerSwitch() : ""}
        <input id="prm-q" class="input grow" type="search" data-act="prm-q" value="${esc(S.prm.q)}" placeholder="Search prompts and drafts" aria-label="Search prompts">
        <select class="input" data-act="prm-line" aria-label="Product line"><option value="">All product lines</option>${Object.entries(P.LINES).map(([k, v]) => `<option value="${k}" ${S.prm.line === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>
        <label class="check-inline"><input type="checkbox" data-act="prm-archived" ${S.prm.archived ? "checked" : ""}> Archived</label>
      </div>
      <div class="prm-status"><span class="muted">${esc(lastText)} · reads Apollo, never writes to it</span>${creditsNote()}</div>
      ${newSeqNotice()}
      ${sy ? `<div class="apply-run"><div class="apply-bar"><span style="width:${sy.total ? Math.round((sy.done / sy.total) * 100) : 0}%"></span></div><span class="muted">Reading sequence ${Math.min(sy.done + 1, sy.total)} of ${sy.total} from Apollo…</span></div>` : ""}`;
    if (!files.length) return `${toolbar}<section class="card"><p class="muted">${(S.prompts || []).length ? "No sequence matches these filters." : "No prompts saved yet. Sync from Apollo to pull in every email step's prompts."}</p></section>`;
    const editing = S.prm.editId && promptById(S.prm.editId);
    if (editing) return `${toolbar}${draftEditor(editing)}`;
    if (sel) return `${toolbar}${promptFile(sel)}`;
    return `${toolbar}${folderCards(files)}`;
  }

  function newSeqNotice() {
    if (!S.sequences || S.demo) return "";
    const fresh = newInApollo();
    if (!fresh.length) return "";
    return `<div class="notice prm-new"><div><strong>${plural(fresh.length, "sequence")} in Apollo with email steps, not in the Prompt library</strong>
      <span class="muted small">Add one to read its live prompts here. Read only.</span>
      <ul class="prm-new-list">${fresh.map((x) => `<li><span>${esc(x.name)}${x.owner ? ` <span class="muted small">· ${esc(firstName(x.owner))}</span>` : ""}</span><span class="row-gap"><button class="btn sm primary" data-act="prm-addseq" data-v="${esc(x.name)}">Add to library</button><button class="link small" data-act="prm-hideseq" data-v="${esc(x.name)}">Not this one</button></span></li>`).join("")}</ul></div></div>`;
  }
  // Folder home: one card per folder, a card per sequence inside it.
  function folderCards(files) {
    const names = [];
    for (const f of files) { const n = folderOf(f); if (!names.some((x) => x.toLowerCase() === n.toLowerCase())) names.push(n); }
    for (const n of S.prm.folders) if (!names.some((x) => x.toLowerCase() === n.toLowerCase())) names.push(n);
    const order = (n) => (/dynamic/i.test(n) ? 0 : /m365|azure/i.test(n) ? 1 : 2);
    names.sort((a, b) => order(a) - order(b) || a.localeCompare(b));
    const card = (f) => {
      const seq = seqOfFile(f), live = f.activeCount, nd = liveDrafts(f.sequence).length, na = pastOf(f) + archivedDrafts(f.sequence).length;
      return `<button class="prm-file prm-seqcard" data-act="prm-sel" data-v="${esc(f.sequence)}">
        <span class="prm-file-name">${esc(f.sequence)}</span>
        <span class="prm-file-meta">${seq && seq.owner ? `${esc(firstName(seq.owner))} · ` : ""}${plural(P.stepGroups(f).length, "email step")}</span>
        <span class="prm-counts"><span class="cnt live"><b>${live}</b> in use</span><span class="cnt draft"><b>${nd}</b> ${nd === 1 ? "draft" : "drafts"}</span><span class="cnt arch"><b>${na}</b> archived</span></span>${fileFlags(f)}</button>`;
    };
    const folders = names.map((n) => {
      const fs = files.filter((f) => folderOf(f).toLowerCase() === n.toLowerCase());
      return `<section class="card prm-folder"><div class="prm-folder-h"><span class="prm-folder-ico">${icon("prompt")}</span><div><h2>${esc(n)}</h2><p class="muted small">${plural(fs.length, "sequence")}</p></div></div>
        ${fs.length ? `<div class="prm-seqgrid">${fs.map(card).join("")}</div>` : `<p class="muted small">Empty. Open a sequence and pick this folder under Folder to move it here.</p>`}</section>`;
    }).join("");
    return `<div class="prm-folders">${folders}
      <section class="card prm-folder new"><div class="row-gap"><input id="prm-folder-name" class="input" type="text" maxlength="40" placeholder="New folder name" aria-label="New folder name"><button class="btn sm" data-act="prm-newfolder">+ New folder</button></div></section></div>`;
  }

  function promptFile(f) {
    const seq = seqOfFile(f);
    const drafts = liveDrafts(f.sequence), arch = pastOf(f) + archivedDrafts(f.sequence).length;
    const tab = ["drafts", "archived"].includes(S.prm.tab) ? S.prm.tab : "steps";
    const link = `${S.demo || !S.mcp ? "" : `<button class="btn sm" data-act="prm-sync-one" data-v="${esc(f.sequence)}" ${S.prm.syncing || S.seqLoading ? "disabled" : ""} title="Re-read this sequence's steps and live prompts from Apollo. Read only, 0 credits.">${S.prm.syncing ? "Refreshing…" : "↻ Refresh this sequence"}</button>${(() => { const at = S.prm.readAt[f.sequence.toLowerCase()]; if (S.prm.syncing) return ""; if (!at) return `<span class="muted small">Not read from Apollo this visit</span>`; const m = Math.round((Date.now() - at) / 60000); return `<span class="muted small">Live from Apollo ${m < 1 ? "just now" : `${m} min ago`}</span>`; })()}`}${seq && safeUrl(seq.link) ? `<a class="btn sm ghost" href="${esc(seq.link)}" target="_blank" rel="noopener">Open in Apollo ↗</a>` : ""}`;
    const allIds = (S.prompts || []).filter((p) => (p.sequence || "").toLowerCase() === f.sequence.toLowerCase() && !P.isDraft(p)).map((p) => p.id);
    const folder = folderOf(f);
    const folderNames = [...new Set([...P.sequenceFiles(S.prompts || []).filter((x) => isPromptSeq(x.sequence)).map(folderOf), ...S.prm.folders, ...Object.values(P.LINES)])];
    const tabBtn = (v, label) => `<button class="seg-btn ${tab === v ? "on" : ""}" role="tab" aria-selected="${tab === v}" data-act="prm-tab" data-v="${v}">${label}</button>`;
    const tabs = `<div class="seg" role="tablist">${tabBtn("steps", `In use (${f.activeCount})`)}${tabBtn("drafts", `Drafts (${drafts.length})`)}${tabBtn("archived", `Archived (${arch})`)}</div>`;
    return `<nav class="prm-crumb"><button class="link" data-act="prm-home">← All folders</button><span class="muted">/ ${esc(folder)}</span></nav>
      <section class="card prm-file-card"><div class="card-head"><div><h2>${esc(f.sequence)}</h2>
        <p class="muted">${seq && seq.owner ? `${esc(ownerName(seq.owner))} · ` : ""}${esc(P.lineLabel(P.lineFromSequenceName(f.sequence)))}</p></div>
        <div class="row-gap"><label class="field inline"><span>Folder</span><select class="input" data-act="prm-folder" data-seq="${esc(f.sequence)}">${folderNames.map((n) => `<option ${n.toLowerCase() === folder.toLowerCase() ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>${link}<button class="btn sm ghost" data-act="prm-archive" data-ids="${esc(allIds.join(","))}" data-v="${f.archived ? "0" : "1"}">${f.archived ? "Unarchive sequence" : "Archive sequence"}</button></div></div>
      <div class="prm-tabs">${tabs}${tab === "drafts" ? `<button class="btn sm" data-act="prm-new" data-seq="${esc(f.sequence)}">+ Blank draft</button>` : ""}</div>
      ${tab === "steps" ? stepsOverview(f, seq) : tab === "drafts" ? draftsTab(f, drafts) : archivedTab(f)}</section>`;
  }

  // Archived: wordings Apollo used before (kept with their dates) and drafts put away.
  function archivedTab(f) {
    const groups = P.stepGroups(f);
    const live = (slot) => slot.active;
    const past = [];
    for (const g of groups) for (const v of g.variants) for (const p of v.slot.past) past.push({ g, v, p });
    const ad = archivedDrafts(f.sequence);
    if (!past.length && !ad.length) return `<div class="prm-empty"><p><strong>Nothing archived yet.</strong></p><p class="muted">When Apollo's wording on a step changes, the old one lands here with the dates it ran. Drafts you archive land here too.</p></div>`;
    const pastHtml = past.map(({ g, v, p }) => `<div class="prm-past card-in"><div class="prm-meta"><strong>${esc(stepTitle(g.base))}${v.variant ? `, variant ${esc(v.variant)}` : ""}</strong><span class="tag">Used ${esc(P.runLabel(p))}</span></div>
        <div class="prm-subject"><span class="muted">Subject</span> ${esc(p.subject || "—")}</div>
        ${p.isLiteralBody ? promptBlock(p, "userPrompt", "Email body") : promptBlock(p, "systemPrompt", "System prompt") + promptBlock(p, "userPrompt", "User prompt")}
        ${live(v.slot) ? compareBlock(p, v.slot.active, "Compare with what's live") : ""}
        <div class="row-gap"><button class="btn sm ghost" data-act="prm-from" data-id="${esc(p.id)}" data-var="${esc(v.variant)}">Edit a copy</button></div></div>`).join("");
    return `${past.length ? `<div class="prm-sec"><h3>Used before in Apollo (${past.length})</h3><p class="muted small">Kept automatically when a wording changes. Never deleted.</p>${pastHtml}</div>` : ""}
      ${ad.length ? `<div class="prm-sec"><h3>Archived drafts (${ad.length})</h3>${ad.map((d) => draftCard(d)).join("")}</div>` : ""}`;
  }

  function stepsOverview(f, seq) {
    const steps = (S.prm.steps[f.sequence] && S.prm.steps[f.sequence].length ? S.prm.steps[f.sequence] : (seq ? (seq.steps || []).map((x) => ({ position: x.position, type: x.type })) : []))
      .slice().sort((a, b) => (a.position || 0) - (b.position || 0));
    const groups = P.stepGroups(f);
    const drafts = liveDrafts(f.sequence);
    const used = new Set(), out = [];
    for (const st of steps) {
      const g = groups.find((x) => x.position === st.position);
      if (g) { used.add(g); out.push(stepRow(f, g, st, drafts)); }
      else out.push(`<div class="prm-row thin"><span class="prm-dot"></span><span class="prm-row-t"><strong>Step ${esc(st.position)}</strong> · ${esc(typeText(st.type))}</span><span class="muted">${esc(waitText(st))}</span>${/email/.test(st.type || "") ? `<span class="muted small">no prompt on file, sync to read it</span>` : ""}</div>`);
    }
    for (const g of groups) if (!used.has(g)) out.push(stepRow(f, g, null, drafts, !!steps.length));
    return `${steps.length ? "" : `<p class="muted small">Step order shows after this sequence is synced. Showing its email steps only.</p>`}<div class="prm-steps">${out.join("")}</div>`;
  }

  function stepRow(f, g, st, drafts, gone) {
    const key = `${f.sequence}||${g.base}`;
    const open = S.prm.open.has(`step|${key}`);
    const letters = g.variants.map((v) => v.variant);
    const liveVariants = g.variants.filter((v) => v.slot.active);
    const stepDrafts = drafts.filter((d) => !d.archivedAt && P.splitStepLabel(d.step || "").base.toLowerCase() === g.base.toLowerCase());
    const since = liveVariants.length ? liveVariants.map((v) => R.toMs(v.slot.active.firstSeenAt)).filter(Boolean).sort((a, b) => a - b)[0] : null;
    const summary = [
      st ? esc(waitText(st)) : "",
      liveVariants.length > 1 ? `<span class="tag">${liveVariants.length} variants (${liveVariants.map((v) => v.variant).join("/")})</span>` : liveVariants.length ? "1 variant" : `<span class="tag warn">Nothing live</span>`,
      since ? `live since ${esc(shortDate(new Date(since).toISOString()))}` : "",
      stepDrafts.length ? `<span class="tag draft">${plural(stepDrafts.length, "draft")}</span>` : "",
      gone ? `<span class="tag warn">No longer in the sequence</span>` : "",
    ].filter(Boolean).join(" · ");
    const head = `<button class="prm-row ${open ? "open" : ""}" data-act="prm-open" data-k="step|${esc(key)}" aria-expanded="${open}"><span class="prm-dot email"></span><span class="prm-row-t"><strong>${esc(stepTitle(g.base))}</strong></span><span class="prm-row-s">${summary}</span><span class="chev">${open ? "▾" : "▸"}</span></button>`;
    if (!open) return `<article class="prm-step">${head}</article>`;
    const pick = letters.includes(S.prm.variant[key]) ? S.prm.variant[key] : (liveVariants[0] || g.variants[0]).variant;
    const { slot, variant } = g.variants.find((v) => v.variant === pick);
    const tabs = letters.length > 1 ? `<div class="seg sm" role="tablist">${g.variants.map((v) => `<button class="seg-btn ${v.variant === pick ? "on" : ""}" role="tab" aria-selected="${v.variant === pick}" data-act="prm-var" data-k="${esc(key)}" data-v="${esc(v.variant)}">Variant ${esc(v.variant)}${v.slot.active ? "" : " (off)"}</button>`).join("")}</div>` : "";
    const a = slot.active;
    let body;
    if (a) {
      const status = a.apolloStatus && a.apolloStatus !== "approved" ? `<span class="tag warn">${esc(a.apolloStatus === "to_be_reviewed" ? "Not approved in Apollo" : a.apolloStatus)}</span>` : "";
      const stats = [a.sent, a.openRate, a.replyRate, a.meetings];
      const statsLine = stats.every((v) => v == null) ? `<span class="muted small">No numbers from Apollo yet</span>`
        : `<span class="prm-statline" title="Apollo counts per step, across every wording used on it, not per wording.">Step totals: <b>${numText(a.sent)}</b> sent · <b>${pctText(a.openRate)}</b> opened · <b>${pctText(a.replyRate)}</b> replied · <b>${numText(a.meetings)}</b> meetings</span>`;
      body = `<div class="prm-live">
        <div class="prm-meta"><span class="tag live">Live ${esc(P.runLabel(a))}</span>${status}${a.isLiteralBody ? `<span class="tag warn" title="A hand-written email, not an AI prompt">Fixed email text</span>` : ""}${statsLine}</div>
        <div class="prm-subject"><span class="muted">Subject</span> ${a.subject ? esc(a.subject) : `<span class="muted">none</span>`}</div>
        ${a.isLiteralBody ? promptBlock(a, "userPrompt", "Email body") : promptBlock(a, "systemPrompt", "System prompt") + promptBlock(a, "userPrompt", "User prompt")}
        <div class="row-gap"><button class="btn primary sm" data-act="prm-from" data-id="${esc(a.id)}" data-var="${esc(variant)}">Edit a copy</button><button class="btn sm" data-act="gen-from" data-id="${esc(a.id)}">Open in Sequence Generator</button></div></div>`;
    } else {
      const lastOne = slot.past[0];
      body = `<p class="muted">Nothing live on this ${letters.length > 1 ? "variant" : "step"} now${lastOne ? `. Last ran ${esc(P.runLabel(lastOne))}.` : "."}</p>`;
    }
    const past = slot.past.length ? `<div class="prm-sec"><button class="link small" data-act="prm-tab" data-v="archived">${plural(slot.past.length, "older wording")} for this ${letters.length > 1 ? "variant" : "step"} in Archived →</button></div>` : "";
    const dl = stepDrafts.length ? `<div class="prm-sec"><h3>Drafts for this step</h3>${stepDrafts.map((d) => draftCard(d, true)).join("")}</div>` : "";
    return `<article class="prm-step open">${head}<div class="prm-step-body">${tabs}${body}${past}${dl}</div></article>`;
  }

  function draftsTab(f, drafts) {
    if (!drafts.length) return `<div class="prm-empty"><p><strong>No drafts yet.</strong></p><p class="muted">Open a step under Live prompts and press <b>Edit a copy</b>, or use the Sequence Generator to make a version for a Wired CIO service.</p></div>`;
    const sets = new Map();
    for (const d of drafts) if (d.seqSet) { if (!sets.has(d.seqSet)) sets.set(d.seqSet, []); sets.get(d.seqSet).push(d); }
    const setHtml = [...sets.values()].map((ds) => { ds.sort((a, b) => (a.seqStep || 0) - (b.seqStep || 0) || String(a.seqVariant || "A").localeCompare(String(b.seqVariant || "A"))); const d0 = ds[0]; const nSteps = new Set(ds.map((d) => d.seqStep)).size, nTests = ds.length - nSteps;
      return `<div class="prm-seqset"><div class="prm-seqset-h"><div><strong>Sequence · ${nSteps} emails${nTests ? ` · ${nTests} A/B test${nTests === 1 ? "" : "s"}` : ""}</strong> <span class="muted small">${esc(d0.title.split(" · ")[0])} · saved ${esc(fmtDate(ds.reduce((m, x) => (x.updatedAt > m ? x.updatedAt : m), "")))}</span></div><button class="btn sm" data-act="gen-from" data-id="${esc(d0.id)}">Open sequence in Sequence Generator</button></div>${ds.map((d) => draftCard(d, true)).join("")}</div>`; }).join("");
    const groups = new Map();
    for (const d of drafts) { if (d.seqSet) continue; const k = d.step ? stepTitle(P.splitStepLabel(d.step).base) : "Not tied to a step"; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); }
    for (const ds of groups.values()) {
      const first = new Map(); ds.forEach((d, i) => { if (d.abPair && !first.has(d.abPair)) first.set(d.abPair, i); });
      const pos = (d) => (d.abPair ? first.get(d.abPair) : ds.indexOf(d));
      ds.sort((a, b) => pos(a) - pos(b) || String(a.abVariant || "").localeCompare(String(b.abVariant || "")));
    }
    return setHtml + [...groups.entries()].map(([k, ds]) => `<div class="prm-dgroup"><div class="prm-dgroup-h">${esc(k)}</div>${ds.map((d) => draftCard(d)).join("")}</div>`).join("");
  }

  function draftCard(d, compact) {
    const base = d.basedOn;
    const changed = base ? P.changedFields(d, base) : [];
    const from = base ? `Copied from ${base.variant ? `variant ${esc(base.variant)}, ` : ""}live wording of ${esc(shortDate(base.firstSeenAt))}` : "Started blank";
    const dAngles = (d.angleIds || (d.angleId ? [d.angleId] : [])).map(angleById).filter(Boolean);
    const angle = dAngles.length ? { name: G.nameOf(dAngles) } : null;
    const st = d.status === "ready" ? "ready" : "working";
    return `<div class="prm-dcard"><div class="prm-dcard-h"><strong>${esc(d.title || d.subject || "Untitled draft")}</strong>${d.archivedAt ? `<span class="tag">Archived ${esc(shortDate(d.archivedAt))}</span>` : `<span class="tag ${st === "ready" ? "ok" : "draft"}">${DRAFT_STATUS[st]}</span>`}${angle ? `<span class="tag">${esc(angle.name)}</span>` : ""}${d.abVariant ? `<span class="tag ab">A/B · ${esc(d.abVariant)}</span>` : ""}
        <span class="row-gap"><button class="btn sm" data-act="prm-edit" data-id="${esc(d.id)}">Open</button>${compact && d.seqSet ? "" : `<button class="btn sm ghost" data-act="gen-from" data-id="${esc(d.id)}" title="Open in the Sequence Generator to change its angle, timing or steps. Saving there updates this draft.">${d.seqSet ? "Open sequence in Generator" : "Open in Sequence Generator"}</button>`}${compact ? "" : `<button class="btn sm ghost" data-act="prm-dup" data-id="${esc(d.id)}">Duplicate</button><button class="btn sm ghost" data-act="prm-darch" data-id="${esc(d.id)}" data-v="${d.archivedAt ? "0" : "1"}">${d.archivedAt ? "Restore" : "Archive"}</button>`}<button class="btn sm ghost" data-act="prm-del" data-id="${esc(d.id)}">${S.prm.pendingDel === d.id ? "Confirm delete" : "Delete"}</button></span></div>
      <div class="prm-dcard-m muted small">${d.abTesting ? `Testing ${esc(d.abTesting)} · ` : ""}${from}${base ? ` · ${changed.length ? `changed: ${esc(changed.join(", "))}` : "no changes yet"}` : ""} · edited ${esc(fmtDate(d.updatedAt))}</div></div>`;
  }

  function promptBlock(p, field, label) {
    const text = p[field] || "";
    const k = `${p.id}|${field}`, open = S.prm.open.has(k);
    if (!text) return `<div class="prm-block empty"><span class="muted">${esc(label)}: none</span></div>`;
    return `<div class="prm-block"><div class="prm-block-h"><button class="link" data-act="prm-open" data-k="${esc(k)}" aria-expanded="${open}">${open ? "▾" : "▸"} ${esc(label)}</button><span class="muted small">${plural(text.split("\n").length, "line")}</span>
      <button class="btn sm ghost" data-act="prm-copy" data-id="${esc(p.id)}" data-f="${field}">Copy</button></div>
      ${open ? `<pre class="prm-pre">${esc(text)}</pre>` : `<p class="prm-peek">${esc(text.slice(0, 160))}${text.length > 160 ? "…" : ""}</p>`}</div>`;
  }
  function diffHtml(a, b) {
    return [["Subject", "subject"], ["System prompt", "systemPrompt"], ["User prompt", "userPrompt"]].map(([n, f]) => {
      const d = P.diffLines(a[f], b[f]);
      if (!d.added.length && !d.removed.length) return `<div class="small"><strong>${n}:</strong> <span class="muted">same</span></div>`;
      return `<div class="small"><strong>${n}</strong>${d.removed.map((l) => `<div class="diff-del">− ${esc(l)}</div>`).join("")}${d.added.map((l) => `<div class="diff-add">+ ${esc(l)}</div>`).join("")}</div>`;
    }).join("");
  }
  function compareBlock(p, live, label) {
    const k = `cmp|${p.id}|${live.id}`;
    if (!S.prm.open.has(k)) return `<button class="link small" data-act="prm-open" data-k="${esc(k)}">▸ ${esc(label)}</button>`;
    return `<div class="prm-diff"><button class="link small" data-act="prm-open" data-k="${esc(k)}">▾ ${esc(label)}</button><p class="muted small">− only in this version · + only in the live one</p>${diffHtml(p, live)}</div>`;
  }
  function checkHtml(d) {
    const hits = G.copyCheck([d.subject, d.systemPrompt, d.userPrompt].join("\n"));
    if (!hits.length) return `<p class="prm-check ok">${icon("check")}Copy check: none of your banned or pressure words.</p>`;
    return `<p class="prm-check warn">${icon("alert")}Copy check: ${hits.map((h) => `<b>${esc(h.word)}</b>${h.count > 1 ? ` ×${h.count}` : ""}`).join(", ")}. Lines that tell the AI what to avoid are skipped.</p>`;
  }

  // Full-panel editor: live copy on the left (read only), the draft on the right. Saves as you type.
  function draftEditor(d) {
    const base = d.basedOn;
    const changed = new Set(base ? P.changedFields(d, base) : []);
    const f = P.sequenceFiles(S.prompts || []).find((x) => x.sequence.toLowerCase() === (d.sequence || "").toLowerCase());
    const stepOpts = f ? [...new Set(f.slots.filter((x) => P.isFromApollo(x.active || x.past[0] || {})).map((x) => x.step))] : [];
    if (d.step && !stepOpts.includes(d.step)) stepOpts.push(d.step);
    const row = (k, label, rows) => {
      const live = base ? base[k] || "" : null;
      const input = rows ? `<textarea class="input mono" rows="${rows}" data-act="prm-df" data-k="${k}" aria-label="Draft ${label}">${esc(d[k] || "")}</textarea>` : `<input class="input" type="text" data-act="prm-df" data-k="${k}" value="${esc(d[k] || "")}" aria-label="Draft ${label}">`;
      return `<div class="ed-row"><div class="ed-label">${esc(label)}${changed.has(label) ? ` <span class="tag draft">Changed</span>` : ""}</div>
        <div class="ed-cols ${base ? "" : "solo"}">${base ? `<div class="ed-live">${live ? `<pre class="prm-pre">${esc(live)}</pre>` : `<span class="muted">none</span>`}</div>` : ""}<div class="ed-draft">${input}</div></div></div>`;
    };
    const st = d.status === "ready" ? "ready" : "working";
    return `<section class="card prm-editor"><div class="ed-top"><button class="btn sm ghost" data-act="prm-close">← Back to ${esc(d.sequence || "sequence")}</button><button class="btn sm ghost" data-act="gen-from" data-id="${esc(d.id)}">${d.seqSet ? "Open sequence in Generator" : "Open in Sequence Generator"}</button><span class="saved" id="prm-saved" aria-live="polite">${esc(S.prm.savedNote || "Saved")}</span></div>
      <div class="ed-head">
        <label class="field grow"><span>Draft name</span><input class="input" type="text" data-act="prm-df" data-k="title" value="${esc(d.title || "")}" maxlength="120" placeholder="e.g. Shorter opener, softer ask"></label>
        <label class="field"><span>Step</span><select class="input" data-act="prm-df" data-k="step"><option value="">Not tied to a step</option>${stepOpts.map((x) => `<option value="${esc(x)}" ${d.step === x ? "selected" : ""}>${esc(stepLabelNice(x))}</option>`).join("")}</select></label>
        <div class="field"><span>Status</span><div class="seg sm">${Object.entries(DRAFT_STATUS).map(([k, v]) => `<button class="seg-btn ${st === k ? "on" : ""}" data-act="prm-status" data-v="${k}" aria-pressed="${st === k}">${v}</button>`).join("")}</div></div>
      </div>
      <p class="muted small">${base ? `Left: what's live in Apollo (copied ${esc(shortDate(base.firstSeenAt))}). Right: your draft.` : "A blank draft."} Saved in this tool only. To use it, paste it into Apollo yourself.</p>
      ${checkHtml(d)}
      ${base ? `<div class="ed-cols-h"><span>Live in Apollo</span><span>Your draft</span></div>` : ""}
      ${row("subject", "Subject", 0)}${row("systemPrompt", "System prompt", 12)}${row("userPrompt", "User prompt", 10)}
      <label class="field"><span>Notes</span><input class="input" type="text" data-act="prm-df" data-k="notes" value="${esc(d.notes || "")}" maxlength="400" placeholder="What you're testing and why"></label>
      <div class="card-foot"><button class="btn primary" data-act="prm-close">Done</button><button class="btn sm ghost" data-act="prm-copyall" title="Copy subject, system and user prompt together">Copy all</button></div></section>`;
  }
  let draftTimer = null;
  function queueDraftSave() {
    S.prm.savedNote = "Saving…"; const el = $("#prm-saved"); if (el) el.textContent = S.prm.savedNote;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(async () => { await savePrompts(); S.prm.savedNote = "Saved"; const e2 = $("#prm-saved"); if (e2) e2.textContent = "Saved"; }, 500);
  }
  async function openNewDraft(patch) {
    const d = P.newDraft({ status: "working", ...patch });
    S.prompts = S.prompts.concat(d);
    S.prm.editId = d.id; S.prm.sel = d.sequence || S.prm.sel; S.prm.savedNote = "Saved";
    S.view = "prompts";
    await savePrompts();
  }
  function draftFrom(p, variant, extra) {
    return { sequence: p.sequence, step: p.step, subject: p.subject, systemPrompt: p.systemPrompt, userPrompt: p.userPrompt,
      title: `Copy of ${stepTitle(P.splitStepLabel(p.step || "").base)}${variant ? ` ${variant}` : ""}`, basedOn: P.baseSnapshot(p, variant), ...(extra || {}) };
  }

  // ----- Generator: a version of a prompt aimed at one product area or service -----
  async function loadAngles() {
    if (S.angles) return;
    let doc = null;
    if (!S.demo && S.store) { try { doc = await S.store.get("prmangles"); } catch { /* first visit */ } }
    S.anglesRemoved = (doc && doc.removed) || [];
    S.angles = G.mergeAngles(doc && doc.items, S.anglesRemoved);
  }
  async function saveAngles() {
    if (S.demo || !S.store) return;
    const defaults = new Map(G.DEFAULT_ANGLES.map((a) => [a.id, JSON.stringify(a)]));
    const items = S.angles.filter((a) => defaults.get(a.id) !== JSON.stringify(a));
    try { await S.store.set("prmangles", { kind: "prmangles", items, removed: S.anglesRemoved }); } catch (e) { S.toast = `Couldn't save angles: ${e.message}`; }
  }
  const angleById = (id) => (S.angles || G.DEFAULT_ANGLES).find((a) => a.id === id);
  SB.setAngleLookup(angleById);
  // Picked angles, in the order they were picked; ones deleted since drop out.
  const pickedAngles = () => S.gen.angleIds.map(angleById).filter(Boolean);
  // ----- A/B pair: version B is version A with exactly one setting changed -----
  const AB_KEYS = { angle: "Angle", sender: "From", touch: "Touchpoint", timing: "Timing", length: "Length", cta: "How it closes", subject: "Subject" };
  const SENDER_LBL = { jack: "Jack", carly: "Carly", both: "Both (Jack + Carly)" };
  function lenLabel(v) {
    const r = G.lengthRange(v);
    if (!r) return "As is";
    return `${({ short: "Short", standard: "Standard" })[v] || "Custom"} · ${r.join("–")} words`;
  }
  function abValLabel(k, v) {
    if (k === "angle") { const a = angleById(v); return a ? a.name : "none"; }
    if (k === "sender") return v ? SENDER_LBL[v] || v : "As is";
    if (k === "touch") return v ? G.TOUCH_LABELS[v] || v : "As is";
    if (k === "length") return lenLabel(v);
    if (k === "cta") return G.CTA_LABELS[v] || v || "Question";
    if (k === "timing") return v === "custom" ? (S.gen.timingText.trim() ? `"${S.gen.timingText.trim()}"` : "Custom") : G.TIMING_LABELS[v] || "None";
    if (k === "subject") return v ? `"${v}"` : "kept";
    return String(v || "");
  }
  function abReady() {
    const g = S.gen;
    if (!g.ab || !AB_KEYS[g.abKey]) return false;
    if (g.abKey === "angle") return !!angleById(g.abVal) && !(g.angleIds.length === 1 && g.angleIds[0] === g.abVal);
    if (g.abKey === "subject") return !!String(g.abVal || "").trim() && String(g.abVal).trim() !== String(g.subject || "").trim();
    if (g.abKey === "length") return (G.lengthRange(g.abVal) ? g.abVal : "") !== (G.lengthRange(g.length) ? g.length : "");
    return (g.abVal || "") !== (g[g.abKey] || "");
  }
  function abTesting() {
    const g = S.gen, k = g.abKey;
    const a = k === "angle" ? G.nameOf(pickedAngles()) : k === "subject" ? (g.subject ? `"${g.subject}"` : "kept") : abValLabel(k, g[k]);
    return `${AB_KEYS[k]}: ${a} vs ${abValLabel(k, g.abVal)}`;
  }
  /** The settings one version is built from. B is A with its one test setting swapped in. */
  function genSettings(which) {
    const g = S.gen;
    if (which !== "B" || !abReady()) return g;
    return g.abKey === "angle" ? { ...g, angleIds: [g.abVal] } : { ...g, [g.abKey]: g.abVal };
  }
  /** Everything about one version: picked angles, starting prompt, the built prompt and the prompt after hand edits. */
  function genOut(which = "A") {
    const st = genSettings(which);
    const picked = st.angleIds.map(angleById).filter(Boolean);
    const base = S.gen.baseId ? promptById(S.gen.baseId) : null;
    if (!picked.length) return { picked, base, built: null, out: null, settings: st };
    const built = G.generate(base || {}, picked, { ...st, extra: "", userBody: userBodyOf(S.gen) });
    const ov = (which === "B" ? S.gen.abOverride : S.gen.override) || {};
    return { picked, base, built, out: { ...built, ...ov }, settings: st, ov };
  }
  const curView = () => (S.gen.ab && abReady() ? S.gen.abView : "A");
  function defaultAbVal(k) {
    const g = S.gen, firstOther = (keys, cur) => keys.find((x) => x !== (cur || "")) || "";
    if (k === "angle") { const a = (S.angles || []).find((x) => !g.angleIds.includes(x.id)); return a ? a.id : ""; }
    if (k === "sender") return firstOther(["jack", "carly", "both"], g.sender);
    if (k === "touch") return firstOther(Object.keys(G.TOUCHES), g.touch);
    if (k === "length") return firstOther(["short", "standard"], g.length);
    if (k === "cta") return firstOther(Object.keys(G.CTAS), g.cta);
    if (k === "timing") return firstOther(["", "newYear", "newQuarter", "budget"], g.timing);
    return "";
  }
  /** A new draft's fields from one generated version. */
  /** Open a library prompt in the Sequence Generator. A draft opens exactly as saved, and a saved
   * sequence opens with all its steps; saving then updates those drafts in place. A live prompt
   * opens as the starting point. */
  async function openInGenerator(p) {
    await loadAngles();
    const blank = { override: {}, abOverride: {}, ab: false, seq: null, seqAt: 0, seqEdit: false, seqList: false, seqCopied: {}, from: null, editing: false, parts: null };
    if (!P.isDraft(p)) { Object.assign(S.gen, blank, { baseId: p.id }); S.view = "generator"; return; }
    const setAll = p.seqSet ? allDrafts().filter((d) => d.seqSet === p.seqSet && !d.archivedAt).sort((a, b) => (a.seqStep || 0) - (b.seqStep || 0) || String(a.seqVariant || "A").localeCompare(String(b.seqVariant || "A"))) : [p];
    const set = setAll.filter((d) => !d.seqVariant || d.seqVariant === "A");
    const first = set[0];
    const angleIds = (first.angleIds || (first.angleId ? [first.angleId] : [])).filter((id) => angleById(id));
    const startFrom = first.genBaseId && promptById(first.genBaseId) ? first.genBaseId : "";
    Object.assign(S.gen, blank, { baseId: startFrom, angleIds, sender: first.sender || "", timing: first.timing || "",
      override: { subject: first.subject || "", systemPrompt: first.systemPrompt || "", userPrompt: first.userPrompt || "" },
      from: { ids: setAll.map((d) => d.id), map: Object.fromEntries(setAll.map((d) => [`${Math.max(0, (d.seqStep || 1) - 1)}:${d.seqVariant || "A"}`, d.id])), set: p.seqSet || "", sequence: first.sequence || "" } });
    if (set.length > 1) {
      S.gen.seq = { steps: set.slice(1).map((d) => ({ id: d.id, angleIds: d.seqAngleIds || (d.seqAngleId ? [d.seqAngleId] : []), direction: d.seqDirection || "", set: d.seqSettings || {}, ov: { subject: d.subject || "", systemPrompt: d.systemPrompt || "", userPrompt: d.userPrompt || "" } })) };
      S.gen.seqAt = Math.max(0, (p.seqStep || 1) - 1);
    }
    if (p.seqSet) {
      if (!S.gen.seq) S.gen.seq = { steps: [] };
      S.gen.seq.firstTone = first.seqTone || "";
      for (const d of setAll.filter((x) => x.seqVariant && x.seqVariant !== "A")) {
        const k = (d.seqStep || 1) - 1; const vars = k === 0 ? (S.gen.seq.firstVars = S.gen.seq.firstVars || {}) : S.gen.seq.steps[k - 1] && (S.gen.seq.steps[k - 1].vars = S.gen.seq.steps[k - 1].vars || {});
        if (vars) vars[d.seqVariant] = { delivery: d.seqVarDelivery || G.VARIANT_DEFAULTS[d.seqVariant], tone: d.seqVarTone || "", ov: { subject: d.subject || "", systemPrompt: d.systemPrompt || "", userPrompt: d.userPrompt || "" } };
      }
      S.gen.seqView = p.seqVariant && p.seqVariant !== "A" ? p.seqVariant : "A";
    }
    S.view = "generator";
    S.toast = set.length > 1 || setAll.length > 1 ? `Opened the ${set.length}-email sequence${setAll.length > set.length ? ` with ${setAll.length - set.length} A/B test${setAll.length - set.length === 1 ? "" : "s"}` : ""}. Save updates these drafts.` : "Opened the draft. Save updates it.";
  }
  /** Save what the Generator shows to the Prompt library: one draft, or one per step in order.
   * Opened from the library, it updates those drafts; "Save as new" keeps them and adds new ones. */
  async function saveGenToLibrary(asNew) {
    const all = seqOuts(), first = genOut("A"); if (!first.out) return;
    const n = all.length, now = new Date().toISOString();
    const fresh = asNew || !S.gen.from;
    const rows = all.flatMap((c, k) => versionsOf(k).map((v) => ({ k, v, c })));
    const multi = rows.length > 1;
    const set = fresh ? `sq${Date.now().toString(36)}` : (S.gen.from.set || (multi ? `sq${Date.now().toString(36)}` : ""));
    const seqName = genSeqName(first.base);
    const oldMap = fresh ? {} : (S.gen.from.map || Object.fromEntries((S.gen.from.ids || []).map((id, k) => [`${k}:A`, id])));
    const map = {};
    for (const { k, v, c } of rows) {
      const out = stepVersion(k, v), x = { ...first, out }, st = c.step || {}, vv = v === "A" ? null : varsOf(k)[v];
      const patch = draftPatchFor(x);
      const label = `${seqLabel(k, n)}${versionsOf(k).length > 1 ? ` · ${v}` : ""}`;
      const meta = multi ? { seqSet: set, seqStep: k + 1, seqOf: n, seqVariant: v, seqVarDelivery: vv ? vv.delivery : "", seqVarTone: vv ? vv.tone || "" : "", seqTone: k === 0 ? S.gen.seq && S.gen.seq.firstTone || "" : "",
        seqAngleId: stepAngleIds(st)[0] || "", seqAngleIds: stepAngleIds(st), seqDirection: st.direction || "", seqSettings: st.set || {}, step: k === 0 && v === "A" ? patch.step : "" } : { seqSet: "", seqStep: 0, seqOf: 0 };
      const title = multi ? `${patch.title.split(" · ")[0]} · ${k + 1} of ${n} · ${label}` : patch.title;
      const prev = oldMap[`${k}:${v}`] && promptById(oldMap[`${k}:${v}`]);
      if (prev) { Object.assign(prev, patch, meta, { title, sequence: seqName, updatedAt: now, archivedAt: null }); map[`${k}:${v}`] = prev.id; }
      else { const d = P.newDraft({ status: "working", ...patch, ...meta, title, sequence: seqName }); S.prompts.push(d); map[`${k}:${v}`] = d.id; }
      await logGeneration("saved", first.picked, first.base, out, null, null, first.settings);
    }
    // Steps or versions taken out of a saved sequence are archived, never deleted.
    for (const [key, id] of Object.entries(oldMap)) if (!map[key]) { const d = promptById(id); if (d) { d.archivedAt = now; d.updatedAt = now; } }
    await savePrompts();
    S.gen.from = { ids: Object.values(map), map, set, sequence: seqName };
    const tests = rows.length - n;
    S.toast = `${fresh ? "Saved" : "Updated"} ${multi ? `the sequence as ${rows.length} drafts, in order${tests ? `, with ${tests} A/B test${tests === 1 ? "" : "s"}` : ""},` : "the draft"} in the Prompt library under ${seqName}. Nothing was sent to Apollo.`;
  }
  /** A sequence's library name: the step 1 draft's, else where the Generator started, else the open file. */
  const genSeqName = (base) => (S.gen.from && S.gen.from.sequence) || (base ? base.sequence : "") || S.prm.sel || ((S.cfg.promptSequences || [])[0] || "");
  // ----- Sequence: the follow ups and close out, built from the first email in the Generator -----
  const seqTouch = (k, n) => (k === n - 1 && n > 1 ? "final" : k === 1 ? "second" : "third");
  function newSeqStep() { return { id: `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, angleId: "", direction: "", ov: {} }; }
  /** Every email of the sequence: step 1 is the Generator's version, each later one is built from it. */
  function seqOuts() {
    const first = genOut("A");
    if (!first.out || !S.gen.seq) return first.out ? [{ out: first.out, touch: "first" }] : [];
    const tone0 = S.gen.seq.firstTone || "";
    const out0 = tone0 ? { ...first.out, systemPrompt: G.applyTone(first.out.systemPrompt, tone0) } : first.out;
    const st = S.gen.seq.steps, n = st.length + 1;
    return [{ out: out0, touch: "first" }, ...st.map((x, i) => {
      const k = i + 1, set = x.set || {}, touch = set.touch || seqTouch(k, n), final = touch === "final";
      const sas = stepAngleIds(x).map(angleById).filter(Boolean);
      const sa = sas.length ? (sas.length === 1 ? sas[0] : { id: sas.map((a) => a.id).join("+"), name: sas.map((a) => a.name).join(" or ") }) : null;
      const userPrompt = G.followOn(first.out.userPrompt, { step: k + 1, final, angles: first.picked, stepAngles: sas, sender: set.sender || S.gen.sender, timing: set.timing || S.gen.timing, direction: x.direction });
      const adj = G.adjustStep(G.retouchSystem(first.out.systemPrompt, touch, sa), userPrompt, set, { final });
      return { step: x, touch, out: { subject: "", ...adj, ...(x.ov || {}) } };
    })];
  }
  // A/B/C tests per step. A is the step as built; B and C keep its outline and change the delivery.
  const varsOf = (k) => { const q = S.gen.seq; if (!q) return {}; if (k === 0) return (q.firstVars = q.firstVars || {}); const x = q.steps[k - 1]; return x ? (x.vars = x.vars || {}) : {}; };
  const versionsOf = (k) => ["A", ...["B", "C"].filter((v) => varsOf(k)[v])];
  /** One version of one step: A as built, or B/C delivered its own way, with any hand edits on top. */
  function stepVersion(k, v) {
    const c = seqOuts()[k]; if (!c) return null;
    if (v === "A" || !varsOf(k)[v]) return c.out;
    const vv = varsOf(k)[v], o = G.variantOf(c.out.systemPrompt, c.out.userPrompt, { delivery: vv.delivery, tone: vv.tone });
    return { ...c.out, ...o, ...(vv.ov || {}) };
  }
  const seqVer = () => (S.gen.seq && (varsOf(S.gen.seqAt)[S.gen.seqView] || (S.gen.seqView === "cmp" && versionsOf(S.gen.seqAt).length > 1)) ? S.gen.seqView : "A");
  const stepAngleIds = (x) => (x && Array.isArray(x.angleIds) ? x.angleIds : x && x.angleId ? [x.angleId] : []);
  const seqLabel = (k, n) => { const x = k > 0 && S.gen.seq && S.gen.seq.steps[k - 1], t = x && x.set && x.set.touch; return k === 0 ? "First email" : t ? (t === "final" ? "Close out" : "Follow up") : k === n - 1 && n > 1 ? "Close out" : "Follow up"; };
  function draftPatchFor(x, extra) {
    const base = x.base, picked = x.picked, name = G.nameOf(picked);
    const fromLive = base && !P.isDraft(base);
    const seqName = base ? base.sequence : (S.prm.sel || ((S.cfg.promptSequences || [])[0] || ""));
    return { sequence: seqName, step: base ? base.step : "", ...x.out, angleId: picked[0].id, angleIds: picked.map((a) => a.id), sender: x.settings.sender || "", timing: x.settings.timing || "", genBaseId: base ? base.id : "",
      title: `${name}${base ? ` · ${stepTitle(P.splitStepLabel(base.step || "").base)}` : ""}${extra ? ` · ${extra.abVariant}` : ""}`,
      basedOn: fromLive ? P.baseSnapshot(base, P.splitStepLabel(base.step || "").variant) : (base && base.basedOn) || null, ...(extra || {}) };
  }
  const ovKey = () => (S.gen.ab && abReady() && S.gen.abView === "B" ? "abOverride" : "override");
  // ---------- Sequence builder (beta) ----------
  // One or more Generator angles become a whole sequence: a step shape, and a generated prompt on every
  // email step for its own touchpoint. Kept here as a draft. Creating it in Apollo is built but switched
  // off: the button prepares the exact payload, checks it and logs it to the Generation audit.
  const CREATE_ENABLED = false;
  const sbAngles = (d) => d.angleIds.map(angleById).filter(Boolean);
  const sbBase = (d) => (d.baseId ? promptById(d.baseId) : null);
  async function loadSeqDrafts() {
    if (S.sb.list) return;
    try { S.sb.list = S.store && S.store.listKind ? await S.store.listKind("seqdraft") : []; } catch { S.sb.list = []; }
    S.sb.list.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }
  function sbDraft() {
    if (!S.sb.draft) S.sb.draft = SB.newSeqDraft({ by: S.actor ? S.actor.name : "" });
    return S.sb.draft;
  }
  let sbTimer = null;
  function sbTouched(now) {
    const d = S.sb.draft; if (!d) return;
    d.updatedAt = new Date().toISOString(); S.sb.dirty = true;
    clearTimeout(sbTimer);
    const go = () => saveSeqDraft(true);
    if (now) return go();
    sbTimer = setTimeout(go, 600);
  }
  async function saveSeqDraft(quiet) {
    const d = S.sb.draft; if (!d) return;
    clearTimeout(sbTimer);
    await loadSeqDrafts();
    S.sb.list = [d, ...S.sb.list.filter((x) => x.id !== d.id)];
    S.sb.dirty = false;
    if (!quiet) S.toast = `Saved "${d.name || "Untitled sequence"}".`;
    if (S.demo || !S.store) return;
    try { await S.store.set(`seqdraft__${d.id}`, clone(d)); } catch (err) { S.toast = `Couldn't save the sequence draft: ${err.message}`; }
  }
  function sbPayload(d) { return SB.toApolloPayload(d, sbAngles(d), sbBase(d), {}); }
  const SB_TYPE_ICON = { auto_email: "mail", manual_email: "mail", call: "phone", linkedin_step_connect: "link", linkedin_step_message: "link", linkedin_step_view_profile: "link", action_item: "check" };
  /** One line per step. Only the step being edited opens up; everything else stays a single row. */
  function sbStepRow(d, s, i, days, emailIdx) {
    const isE = SB.isEmail(s.type), editing = S.sb.edit === s.id, open = S.sb.open.has(s.id);
    const opt = (map, cur) => Object.entries(map).map(([k, v]) => `<option value="${esc(k)}" ${k === cur ? "selected" : ""}>${esc(v)}</option>`).join("");
    const firstEmail = isE && emailIdx === 0;
    const b = isE ? SB.buildStep(d, s, sbAngles(d), sbBase(d)) : null;
    const edited = s.override && Object.keys(s.override).length > 0;
    const hits = b ? [...G.copyCheck(b.systemPrompt), ...G.copyCheck(b.userPrompt)] : [];
    const noteLen = (s.note || "").length, noteOver = s.type === "linkedin_step_connect" && noteLen > SB.CONNECT_NOTE_MAX;
    const unit = (SB.WAIT_MODES[s.waitMode] || "").toLowerCase();
    const waitTxt = i === 0 ? (s.wait ? `${s.wait} ${unit} after enrolling` : "On enrolling") : (s.wait ? `+${s.wait} ${unit}` : "Same time");
    const detail = isE
      ? `${esc(G.TOUCH_LABELS[s.touch] || "")} touchpoint · ${s.thread === "reply_to_thread" && !firstEmail ? "reply in thread" : (s.subject ? `“${esc(s.subject)}”` : firstEmail ? `<span class="sb-missing">no subject yet</span>` : `<span class="muted">same subject as the first email</span>`)}`
      : (s.note ? esc(s.note.length > 70 ? `${s.note.slice(0, 70)}…` : s.note) : `<span class="muted">No note</span>`);
    const flags = `${edited ? `<span class="tag">Edited by hand</span>` : ""}${hits.length ? `<span class="tag warn">Check words</span>` : ""}${noteOver ? `<span class="tag warn">Note too long</span>` : ""}`;
    const head = `<button class="sb-step-head" data-act="sb-step-edit" data-id="${esc(s.id)}" aria-expanded="${editing}">
        <span class="sb-day-n">Day ${days[i] + 1}</span>
        <span class="sb-type">${icon(SB_TYPE_ICON[s.type] || "check")}${esc(SB.STEP_TYPES[s.type] || s.type)}</span>
        <span class="sb-detail">${detail}</span>
        <span class="sb-flags">${flags}</span>
        <span class="muted small sb-wait-txt">${esc(waitTxt)}</span>
        <span class="sb-chev" aria-hidden="true">${editing ? "▾" : "▸"}</span>
      </button>`;
    if (!editing) return `<li class="sb-step ${isE ? "email" : ""}" data-type="${esc(s.type)}" data-touch="${esc(isE ? s.touch : "")}" data-wait-mode="${esc(s.waitMode)}">${head}</li>`;
    const touchOpts = Object.fromEntries(Object.entries(G.TOUCH_LABELS).map(([k, v]) => [k, `${v} touchpoint`]));
    const body = isE ? `
        ${s.thread === "reply_to_thread" && !firstEmail ? `<p class="muted small">Replies under the earlier email, so it keeps that subject.</p>`
          : `<label class="field"><span class="muted small">Subject</span><input id="sb-subj-${esc(s.id)}" class="input" type="text" maxlength="200" data-act="sb-step-text" data-i="${i}" data-k="subject" value="${esc(s.subject)}" placeholder="${firstEmail ? "e.g. microsoft licensing" : "Leave blank to reuse the first subject"}"></label>`}
        ${firstEmail ? `<p class="muted small">${s.override && s.override.userPrompt ? "From the Generator. " : ""}Every later email is built from this one: same format, with its own open, a new point and its own close.</p>`
          : `<div class="sb-edit-grid sb-dir-grid">
            <label class="field"><span class="muted small">Angle for this email</span><select class="input sm" data-act="sb-step-f" data-i="${i}" data-k="angleId"><option value="">Same as step 1</option>${(S.angles || []).map((a) => `<option value="${esc(a.id)}" ${s.angleId === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label>
            <label class="field sb-dir"><span class="muted small">What this email says (optional)</span><input id="sb-dir-${esc(s.id)}" class="input" type="text" maxlength="300" data-act="sb-step-text" data-i="${i}" data-k="direction" value="${esc(s.direction || "")}" placeholder="${s.touch === "final" ? "e.g. we are here whenever Dynamics or Azure comes up" : "e.g. we can also take over their licensing"}"></label>
          </div>`}
        <div class="sb-prompt-line"><button class="link small" data-act="sb-step-open" data-id="${esc(s.id)}" aria-expanded="${open}">${open ? "Hide prompt" : "Show prompt"}</button>
          ${hits.length ? `<span class="muted small">Check: ${esc(hits.map((h) => h.word).join(", "))}</span>` : ""}</div>
        ${open ? (b ? `<div class="sb-prompts">
            <label class="field"><span class="gen-field-h">System prompt</span><textarea id="sb-sys-${esc(s.id)}" class="input mono" rows="10" data-act="sb-step-ov" data-i="${i}" data-k="systemPrompt">${esc(b.systemPrompt)}</textarea></label>
            <label class="field"><span class="gen-field-h">User prompt</span><textarea id="sb-usr-${esc(s.id)}" class="input mono" rows="5" data-act="sb-step-ov" data-i="${i}" data-k="userPrompt">${esc(b.userPrompt)}</textarea></label>
            ${edited ? `<button class="btn sm" data-act="sb-step-reset" data-i="${i}">Rebuild from settings</button>` : `<p class="muted small">Built for the ${esc((G.TOUCH_LABELS[s.touch] || "").toLowerCase())} touchpoint. Edits here change this step only.</p>`}
          </div>` : `<p class="muted small">Pick an area first.</p>`) : ""}`
      : SB.hasNote(s.type) && s.type !== "linkedin_step_view_profile" ? `<label class="field"><span class="muted small">${s.type === "call" ? "Call note for the rep" : s.type.startsWith("linkedin") ? "Message" : "Task note"}${s.type === "linkedin_step_connect" ? ` · <span class="${noteOver ? "bad" : ""}">${noteLen}/${SB.CONNECT_NOTE_MAX}</span>` : ""}</span>
          <textarea id="sb-note-${esc(s.id)}" class="input" rows="2" data-act="sb-step-text" data-i="${i}" data-k="note" placeholder="${s.type === "call" ? "Optional" : ""}">${esc(s.note)}</textarea></label>` : "";
    return `<li class="sb-step editing ${isE ? "email" : ""}" data-type="${esc(s.type)}" data-touch="${esc(isE ? s.touch : "")}" data-wait-mode="${esc(s.waitMode)}">${head}
      <div class="sb-edit">
        <div class="sb-edit-grid">
          <label class="field"><span class="muted small">Type</span><select class="input sm" data-act="sb-step-f" data-i="${i}" data-k="type">${opt(SB.STEP_TYPES, s.type)}</select></label>
          <label class="field"><span class="muted small">${i === 0 ? "After enrolling" : "Wait"}</span><span class="sb-wait-pair"><input class="input sm sb-wait" type="number" min="0" max="999" data-act="sb-step-wait" data-i="${i}" value="${esc(String(s.wait))}" aria-label="Wait"><select class="input sm" data-act="sb-step-f" data-i="${i}" data-k="waitMode" aria-label="Wait unit">${opt(SB.WAIT_MODES, s.waitMode)}</select></span></label>
          ${isE ? `<label class="field"><span class="muted small">Touchpoint</span><select class="input sm" data-act="sb-step-f" data-i="${i}" data-k="touch">${opt(touchOpts, s.touch)}</select></label>
            <label class="field"><span class="muted small">Thread</span>${firstEmail ? `<span class="sb-fixed">New thread</span>` : `<select class="input sm" data-act="sb-step-f" data-i="${i}" data-k="thread">${opt({ new_thread: "New thread", reply_to_thread: "Reply in thread" }, s.thread)}</select>`}</label>` : ""}
        </div>
        ${body}
        <div class="sb-edit-foot">
          <button class="btn sm" data-act="sb-step-move" data-i="${i}" data-dir="-1" ${i === 0 ? "disabled" : ""}>↑ Earlier</button>
          <button class="btn sm" data-act="sb-step-move" data-i="${i}" data-dir="1" ${i === d.steps.length - 1 ? "disabled" : ""}>↓ Later</button>
          <button class="btn sm ghost" data-act="sb-step-del" data-i="${i}">Remove step</button>
          <button class="btn sm primary sb-done" data-act="sb-step-edit" data-id="${esc(s.id)}">Done</button>
        </div>
      </div></li>`;
  }
  function viewBuilder() {
    if (!S.angles || !S.prompts) return `<section class="card"><p class="muted">Loading…</p></section>`;
    const d = sbDraft(), angles = sbAngles(d), g = S.sb;
    const seg = (k, map, label) => `<div class="seg sm" role="group" aria-label="${esc(label)}">${Object.entries(map).map(([v, l]) => `<button class="seg-btn ${d[k] === v ? "on" : ""}" data-act="sb-opt" data-k="${k}" data-v="${esc(v)}" aria-pressed="${d[k] === v}">${esc(l)}</button>`).join("")}</div>`;
    const angleCards = Object.entries(G.LINES).map(([line, label]) => {
      const as = S.angles.filter((a) => a.line === line);
      return as.length ? `<div class="sb-line"><span class="sb-line-h">${esc(label)}</span><div class="gen-angles">${as.map((a) => `<button class="gen-angle ${d.angleIds.includes(a.id) ? "on" : ""}" data-act="sb-angle" data-id="${esc(a.id)}" aria-pressed="${d.angleIds.includes(a.id)}" title="${esc(a.audience || "")}">${esc(a.name)}</button>`).join("")}</div></div>` : "";
    }).join("");
    const choices = liveChoices();
    const baseSel = `<select class="input sm" data-act="sb-base" aria-label="Start from"><option value="">Blank prompt (the Generator's rules only)</option>
      ${[...new Set(choices.map((c) => c.seq))].map((s) => `<optgroup label="${esc(s)} · live">${choices.filter((c) => c.seq === s).map((c) => `<option value="${esc(c.p.id)}" ${d.baseId === c.p.id ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</optgroup>`).join("")}</select>`;
    const copyable = Object.keys(S.prm.steps || {}).filter((k) => (S.prm.steps[k] || []).length).sort();
    const shapeSel = `<select class="input sm" data-act="sb-start" aria-label="Start the steps from">
        <option value="">Start steps from…</option>
        <optgroup label="Ready-made">${Object.entries(SB.PRESETS).map(([k, p]) => `<option value="preset:${esc(k)}">${esc(p.name)}${d.shape === k ? " (current)" : ""}</option>`).join("")}</optgroup>
        ${copyable.length ? `<optgroup label="Copy a live sequence">${copyable.map((k) => `<option value="copy:${esc(k)}">${esc(k)}${d.copiedFrom === k ? " (current)" : ""}</option>`).join("")}</optgroup>` : ""}
      </select>`;
    const days = SB.dayOf(d.steps);
    let ei = -1;
    const rows = d.steps.map((s, i) => { if (SB.isEmail(s.type)) ei++; return sbStepRow(d, s, i, days, SB.isEmail(s.type) ? ei : -1); }).join("");
    const payload = sbPayload(d);
    const errs = SB.checkPayload(payload);
    const words = SB.copyIssues(d);
    const nE = d.steps.filter((s) => SB.isEmail(s.type)).length;
    const summary = `${d.steps.length} steps · ${nE} email${nE === 1 ? "" : "s"} · ${days.length ? `${days[days.length - 1] + 1} days` : "0 days"}`;
    const lengths = { "": "As is", short: `Short · ${G.LENGTH_RANGES.short.join("–")}`, standard: `Standard · ${G.LENGTH_RANGES.standard.join("–")}` };
    const senders = { jack: "Jack", carly: "Carly", both: "Both" };
    const base = sbBase(d);
    const optsLine = `From ${senders[d.sender] || "Jack"} · ${(lengths[d.length] || "As is").split(" · ")[0]} length · ${G.CTA_LABELS[d.cta] || ""} close${base ? ` · starts from ${esc(base.sequence || "")} ${esc(stepTitle(P.splitStepLabel(base.step || "").base))}` : ""}`;
    const saved = (g.list || []);
    const when = (iso) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    const isSaved = saved.some((x) => x.id === d.id);
    const draftSel = saved.length ? `<select class="input sm" data-act="sb-open-draft" aria-label="Open a saved draft"><option value="">Open a draft (${saved.length})…</option>${saved.map((x) => `<option value="${esc(x.id)}" ${x.id === d.id ? "selected" : ""}>${esc(x.name || "Untitled sequence")} · ${x.steps.length} steps · ${esc(when(x.updatedAt))}${x.prepared ? " · prepared" : ""}</option>`).join("")}</select>` : "";
    const confirmBox = `<div class="sb-confirm">
        <h3>Create "${esc(d.name)}" in Apollo</h3>
        <ul class="small">
          <li>${esc(summary)}, created <strong>switched off</strong>, with <strong>nobody enrolled</strong>.</li>
          <li>Each email step uses its prompt, and Apollo's AI writes the email from it.</li>
          <li>Shared as "team can use". Sent on the team's default schedule.</li>
        </ul>
        ${CREATE_ENABLED ? "" : `<p class="small sb-off">${icon("alert")} Switched off in this beta. This saves the exact payload to the Generation audit as "Sequence prepared, not sent". Nothing reaches Apollo.</p>`}
        <label class="check"><input type="checkbox" data-act="sb-tick" ${g.tick ? "checked" : ""}> I've read every step and prompt.</label>
        <div class="row-actions"><button class="btn primary" data-act="sb-prepare" ${g.tick ? "" : "disabled"}>${CREATE_ENABLED ? "Create in Apollo" : "Prepare, don't send"}</button><button class="btn" data-act="sb-cancel">Cancel</button></div>
      </div>`;
    const ready = !errs.length;
    return `<div class="sb-shell">
      <section class="card sb-top">
        <input id="sb-name" class="input sb-name" type="text" maxlength="200" data-act="sb-name" value="${esc(d.name)}" placeholder="${esc(SB.defaultName(angles) || "Name this sequence, e.g. CSP & Licensing · Outbound")}" aria-label="Sequence name">
        <div class="sb-top-actions">${draftSel}
          <button class="btn sm" data-act="sb-new">New</button>
          <button class="btn sm ${g.dirty ? "primary" : ""}" data-act="sb-save">${g.dirty ? "Save" : "Saved"}</button>
          ${isSaved ? `<button class="btn sm ${g.delAsk === d.id ? "danger" : "ghost"}" data-act="sb-del" data-id="${esc(d.id)}" title="Delete this draft">${g.delAsk === d.id ? "Delete?" : "Delete"}</button>` : ""}
        </div>
      </section>
      <section class="card">
        <div class="sb-h"><span class="sb-num">1</span><div><h3>What it's about</h3><p class="muted small">Pick one area, or two that go together.</p></div></div>
        ${angleCards}
        <details class="sb-more"${g.moreOpen ? " open" : ""}><summary class="small" data-act="sb-more">${optsLine}<span class="link"> · Change</span></summary>
          <div class="sb-more-grid">
            <div class="sb-opt"><span class="muted small">From</span>${seg("sender", senders, "From")}</div>
            <div class="sb-opt"><span class="muted small">Length</span>${seg("length", lengths, "Length")}</div>
            <div class="sb-opt"><span class="muted small">Close</span>${seg("cta", G.CTA_LABELS, "Close")}</div>
            <div class="sb-opt"><span class="muted small">Timing</span>${seg("timing", { "": "None", newYear: "New year", newQuarter: "New quarter", budget: "Budget planning" }, "Timing")}</div>
            <div class="sb-opt"><span class="muted small">Start every email prompt from</span>${baseSel}</div>
          </div>
        </details>
      </section>
      <section class="card">
        <div class="sb-h"><span class="sb-num">2</span><div><h3>Steps</h3><p class="muted small">${esc(summary)}${d.copiedFrom ? ` · copied from ${esc(d.copiedFrom)}` : ""}. Click a step to edit it.</p></div><div class="sb-h-right">${shapeSel}</div></div>
        ${g.undoSteps ? `<p class="small sb-undo">Steps changed. <button class="link" data-act="sb-undo">Undo</button></p>` : ""}
        ${(() => { const em = d.steps.filter((x) => SB.isEmail(x.type)); if (em.length < 2) return ""; const us = em.map((x) => { const b = SB.buildStep(d, x, angles, sbBase(d)); return b ? b.userPrompt : ""; }); return us.every(Boolean) ? benchHtml(G.benchmarkSequence(us, ""), "Sequence benchmarks") : ""; })()}
        <ol class="sb-steps">${rows}</ol>
        <div class="sb-add"><select class="input sm" data-act="sb-add" aria-label="Add a step"><option value="">+ Add a step</option>${Object.entries(SB.STEP_TYPES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></div>
      </section>
      <section class="card">
        <div class="sb-h"><span class="sb-num">3</span><div><h3>Check & prepare <span class="tag">Beta</span></h3><p class="muted small">${CREATE_ENABLED ? "Creates the sequence switched off, with nobody enrolled." : "Checks the exact sequence Apollo would get. Sending is switched off."}</p></div></div>
        ${ready ? `<p class="small ok">${icon("check")} Ready.</p>` : `<ul class="sb-errs">${errs.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>`}
        ${words.length ? `<p class="small warn">${words.map((w) => `Step ${w.step}: ${esc(w.words.join(", "))}`).join(" · ")}</p>` : ""}
        ${g.confirm ? confirmBox : `<div class="row-actions"><button class="btn primary" data-act="sb-create" ${ready ? "" : "disabled"}>${CREATE_ENABLED ? "Create in Apollo…" : "Prepare for Apollo…"}</button></div>`}
        ${d.prepared ? `<p class="muted small">Last prepared ${esc(when(d.prepared.at))} by ${esc(d.prepared.by)}. Not sent.</p>` : ""}
        <details class="sb-json"><summary class="small">What Apollo would get</summary><pre class="prm-pre">${esc(JSON.stringify(payload, null, 2))}</pre></details>
      </section>
    </div>`;
  }
  // Section by section: each paragraph of the system prompt is a section, and inside the focus block every line is one.
  function sysSections(text) {
    const out = [];
    String(text || "").split(/\n\s*\n/).forEach((p, pi) => {
      if (p.startsWith(G.FOCUS_START)) p.split("\n").forEach((l, li) => out.push({ text: l, focus: true, sep: li ? "\n" : "\n\n" }));
      else out.push({ text: p, focus: false, sep: "\n\n" });
    });
    return out;
  }
  function joinSections(ss) {
    return ss.filter((x) => x.text.trim()).map((x, i) => (i ? x.sep : "") + x.text).join("");
  }
  function sectionLabel(x, i) {
    if (!x.focus) return `Section ${i + 1}`;
    if (x.text.startsWith(G.FOCUS_START)) return "Focus heading";
    if (x.text.startsWith(G.FOCUS_END)) return "End of focus";
    const m = x.text.match(/^([^:.]{2,40}):/);
    return m ? `Focus · ${m[1]}` : `Focus · ${x.text.split(/\s+/).slice(0, 4).join(" ")}…`;
  }

  /** A small i that explains a control on hover or tap. rows: [label, text]; a row labelled "e.g." is an example. */
  const info = (label, rows) => `<span class="info" tabindex="0" role="button" aria-label="What ${esc(label)} means">i<span class="info-tip" role="tooltip">${rows.map(([k, v]) => `<span class="info-row${k === "e.g." ? " ex" : ""}">${k ? `<strong>${esc(k)}</strong> ` : ""}${esc(v)}</span>`).join("")}</span></span>`;
  const GEN_HELP = {
    start: [["", "The live Apollo prompt (or your draft) this version is built on. Its system prompt is kept word for word, and the Generator adds its focus after it."],
      ["e.g.", "Pick Carly Dynamics Sequence, Step 2, to keep her rules and voice, then aim it at Business Central."],
      ["Blank prompt", "Starts from nothing. Only the focus block and the angle line."]],
    aim: [["", "The product area or service the email is about. Each angle tells the AI who it's for, what they deal with and where Wired CIO gets them."],
      ["e.g.", "Business Central / ERP for a CFO on QuickBooks. Pick two, like Business Central + M365 ongoing support, and the AI leads with whichever fits each person best."],
      ["Broad", "Use when you don't know the need yet, like a list of Microsoft shops."]],
    tune: [["", "How the email reads: who it's from, when it lands, how long it is and how it ends. Hover any option for its exact rule."]],
    subject: [["", "Leave blank to keep the starting prompt's subject. Type one to replace it."], ["e.g.", "microsoft partner solutions"]],
    extra: [["", "One extra instruction added to the end of the focus block, for this version only."],
      ["e.g.", "Mention they just opened a second location."], ["e.g.", "Keep it to one paragraph."]],
    parts: [["", "Optional. Build the user prompt from paragraphs of other live prompts, word for word or edited. The angle line always stays on top."],
      ["e.g.", "Take the opening paragraph from Jack M365 Step 1 and the writing rules from Carly Dynamics Step 2."]],
    out: [["", "What you paste into Apollo. Read only until you click Edit."],
      ["Copy", "Copy system prompt or Copy full user prompt to paste one field at a time. Copy all takes subject, system and user together."],
      ["Edit", "Change the text by hand. Your edits stick until you click Rebuild from settings."],
      ["Save as draft", "Keeps it in the Prompt library under the sequence, and adds an entry to the Generation audit."]],
    rules: [["", "Everything the Generator adds, in the order Apollo's AI reads it, and why each part is there. Greyed parts are skipped for this version."]],
    audit: [["", "A permanent record of every version that was copied or saved: when, who, what it was aimed at and the exact prompts."],
      ["e.g.", "Filter to Business Central / ERP to see every version aimed at it and who made each one."]],
  };
  function viewGenerator() {
    if (!S.prompts || !S.angles) return `<section class="card"><p class="muted">Loading…</p></section>`;
    const g = S.gen;
    const choices = liveChoices();
    const drafts = allDrafts().filter((d) => isPromptSeq(d.sequence) || !d.sequence);
    const baseP = g.baseId ? promptById(g.baseId) : null;
    const picked = pickedAngles();
    const angle = picked.length ? { name: G.nameOf(picked) } : null;
    const opts = { sender: g.sender, touch: g.touch, timing: g.timing, timingText: g.timingText, length: g.length, cta: g.cta, subject: g.subject, userBody: userBodyOf(g) };
    const A = genOut("A");
    const abOn = g.ab && abReady();
    const B = abOn ? genOut("B") : null;
    const view = abOn ? g.abView : "A";
    const shown = view === "B" ? B : A;
    const built = shown.built, out = shown.out;
    const ovr = (view === "B" ? g.abOverride : g.override) || {}, edited = Object.keys(ovr).length > 0;
    const baseSel = `<select class="input" data-act="gen-base" aria-label="Start from"><option value="">Blank prompt</option>
      ${[...new Set(choices.map((c) => c.seq))].map((s) => `<optgroup label="${esc(s)} · ${seqByName(s) && !seqByName(s).active ? "not live yet" : "live"}">${choices.filter((c) => c.seq === s).map((c) => `<option value="${esc(c.p.id)}" ${g.baseId === c.p.id ? "selected" : ""}>${esc(c.label)}${c.p.subject ? ` · ${esc(c.p.subject.slice(0, 40))}` : ""}</option>`).join("")}</optgroup>`).join("")}
      ${S.demo ? "" : (() => { const fresh = newInApollo(); return fresh.length ? `<optgroup label="In Apollo, not in the library yet (reads it, read only)">${fresh.map((x) => `<option value="addseq:${esc(x.name)}">${esc(x.name)}${x.active ? "" : " (not live yet)"}</option>`).join("")}</optgroup>` : ""; })()}
      ${refsGroup(g.baseId)}
      ${drafts.length ? `<optgroup label="Your drafts">${drafts.map((d) => `<option value="${esc(d.id)}" ${g.baseId === d.id ? "selected" : ""}>${esc(d.title || d.subject || "Untitled draft")}${d.sequence ? ` (${esc(d.sequence)})` : ""}</option>`).join("")}</optgroup>` : ""}</select>`;
    const angleCards = Object.entries(G.LINES).map(([line, label]) => {
      const as = S.angles.filter((a) => a.line === line);
      if (!as.length) return "";
      return `<div class="gen-line"><div class="gen-line-h">${esc(label)}</div><div class="gen-angles">${as.map((a) => `<button class="gen-angle ${g.angleIds.includes(a.id) ? "on" : ""}" data-act="gen-angle" data-id="${esc(a.id)}" aria-pressed="${g.angleIds.includes(a.id)}" title="${esc(a.audience || "")}"><strong>${esc(a.name)}</strong><span>${esc(a.audience || "")}</span></button>`).join("")}</div></div>`;
    }).join("");
    const asIs = baseP ? (G.wordLimitOf(baseP.userPrompt) || G.wordLimitOf(baseP.systemPrompt)) : null;
    const asIsText = asIs ? (asIs.min ? `${asIs.min}–${asIs.max} words` : `up to ${asIs.max} words`) : "no limit set";
    const isCustom = (v) => String(v || "").startsWith("custom");
    const segLabel = (key, k) => key === "timing" ? G.TIMING_LABELS[k] : key === "touch" ? G.TOUCH_LABELS[k] : key === "length" ? (k === "custom" ? "Custom" : `${{ short: "Short", standard: "Standard" }[k]} · ${G.LENGTH_RANGES[k].join("–")}`) : ({ ...G.CTA_LABELS, ...SENDER_LBL }[k]);
    const lengthMap = { short: 1, standard: 1, custom: 1 };
    const timingMap = { ...G.TIMINGS, custom: "" };
    const timingCustom = g.timing === "custom" ? `<div class="gen-len-custom"><input id="gen-timing-text" class="input" type="text" maxlength="160" data-act="gen-text" data-k="timingText" value="${esc(g.timingText)}" placeholder="e.g. going into the new year, as teams settle 2027 plans"></div>` : "";
    // One segmented control. act/cur let the A/B step reuse it for version B's value.
    const seg = (key, map, act = "gen-opt", cur = g[key], skip = null) => `<div class="seg sm">${Object.keys(map).filter((k) => k !== skip).map((k) => { const on = k === "custom" ? isCustom(cur) : cur === k; return `<button class="seg-btn ${on ? "on" : ""}" data-act="${act}" data-k="${key}" data-v="${k}" aria-pressed="${on}" title="${esc(key === "sender" || key === "length" || k === "custom" ? "" : map[k])}">${esc(segLabel(key, k))}</button>`; }).join("")}${key === "cta" || skip === "" ? "" : `<button class="seg-btn ${!cur ? "on" : ""}" data-act="${act}" data-k="${key}" data-v="" aria-pressed="${!cur}">${key === "length" ? `As is · ${esc(asIsText)}` : key === "timing" ? "None" : "As is"}</button>`}</div>`;
    const lenRange = G.lengthRange(g.length);
    const customLen = isCustom(g.length) ? `<div class="gen-len-custom"><input id="gen-len-min" class="input" type="number" min="10" max="400" step="5" data-act="gen-len" data-k="lenMin" value="${esc(String(g.lenMin))}" aria-label="Fewest words"><span class="muted small">to</span><input id="gen-len-max" class="input" type="number" min="10" max="400" step="5" data-act="gen-len" data-k="lenMax" value="${esc(String(g.lenMax))}" aria-label="Most words"><span class="muted small">words${lenRange ? "" : " · the second number must be at least the first"}</span></div>` : "";
    const subjKept = baseP && baseP.subject ? `keeps "${baseP.subject}"` : "none set";
    const subjRow = `<details class="gen-subj-d" data-act="gen-subj-toggle" ${g.subjOpen ? "open" : ""}><summary><span class="muted small">Subject</span> <span class="small">${g.subject ? esc(`"${g.subject}"`) : `<span class="muted">${esc(subjKept)}</span>`}</span></summary>
        <label class="field"><span class="muted small">Your subject. Leave blank to keep the starting prompt's.${info("Subject", GEN_HELP.subject)}</span><input id="gen-subject" class="input" type="text" data-act="gen-text" data-k="subject" value="${esc(g.subject)}" placeholder="${esc(baseP && baseP.subject ? `Keeps "${baseP.subject}"` : "No subject")}"></label></details>`;
    // Step: A/B pair. B changes exactly one setting from A, so whatever wins, you know why.
    const abVals = () => {
      const k = g.abKey;
      if (k === "angle") return `<select class="input" data-act="gen-ab-angle" aria-label="Version B's angle"><option value="">Pick B's angle…</option>${Object.entries(G.LINES).map(([line, label]) => { const as = S.angles.filter((a) => a.line === line); return as.length ? `<optgroup label="${esc(label)}">${as.map((a) => `<option value="${esc(a.id)}" ${g.abVal === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</optgroup>` : ""; }).join("")}</select>`;
      if (k === "subject") return `<input id="gen-ab-subject" class="input" type="text" data-act="gen-ab-text" value="${esc(g.abVal || "")}" placeholder="B's subject">`;
      if (k === "length") return `${seg("length", lengthMap, "gen-ab-val", g.abVal)}${isCustom(g.abVal) ? `<div class="gen-len-custom"><input id="gen-ab-len-min" class="input" type="number" min="10" max="400" step="5" data-act="gen-ab-len" data-k="0" value="${esc(String((G.lengthRange(g.abVal) || [g.lenMin])[0]))}" aria-label="B fewest words"><span class="muted small">to</span><input id="gen-ab-len-max" class="input" type="number" min="10" max="400" step="5" data-act="gen-ab-len" data-k="1" value="${esc(String((G.lengthRange(g.abVal) || [0, g.lenMax])[1]))}" aria-label="B most words"><span class="muted small">words</span></div>` : ""}`;
      return seg(k, { sender: G.SENDERS, touch: G.TOUCHES, timing: G.TIMINGS, cta: G.CTAS }[k], "gen-ab-val", g.abVal);
    };
    const abStep = !g.ab
      ? `<div class="gen-step-h"><h3>A/B pair</h3></div><p class="muted small">Make a second version that changes one thing from this one, to run as variant B.</p><div><button class="btn sm" data-act="gen-ab-on">Make an A/B pair</button></div>`
      : `<div class="gen-step-h"><h3>A/B pair</h3><button class="link small" data-act="gen-ab-off">Turn off</button></div>
        <p class="muted small">B is a copy of A with one setting changed. Everything else in B follows A.</p>
        <div class="gen-opts"><div class="gen-opt-row"><span class="gen-opt-lbl"><span class="muted small">B changes</span></span><div class="seg sm">${Object.entries(AB_KEYS).map(([k, l]) => `<button class="seg-btn ${g.abKey === k ? "on" : ""}" data-act="gen-ab-key" data-v="${k}" aria-pressed="${g.abKey === k}">${esc(l)}</button>`).join("")}</div></div>
        <div class="gen-opt-row"><span class="gen-opt-lbl"><span class="muted small">B uses</span></span><div>${abVals()}</div></div></div>
        <p class="gen-ab-test small ${abOn ? "" : "muted"}">${abOn ? `<strong>Testing</strong> ${esc(abTesting())}` : `Pick what B uses for ${esc(AB_KEYS[g.abKey])}. It has to differ from A.`}</p>`;
    const left = `<section class="card gen-setup">
        <div class="gen-step"><span class="gen-n">1</span><div class="grow"><div class="gen-step-h"><h3>Start from${info("Start from", GEN_HELP.start)}</h3>${S.demo ? "" : `<button class="link small" data-act="prm-sync" ${S.prm.syncing || !S.mcp ? "disabled" : ""} title="Re-reads your sequences and their live prompts from Apollo, so new, edited, removed or archived ones are up to date here. Read only, 0 credits.">${S.prm.syncing ? `Refreshing… ${S.prm.syncing.done}/${S.prm.syncing.total}` : "↻ Refresh from Apollo"}</button>`}</div>${baseSel}<p class="muted small">${baseP ? `${esc(baseP.sequence || "")} · ${esc(stepLabelNice(baseP.step))}` : "Starts with only the service focus. Pick a live prompt to keep its voice and rules."}</p></div></div>
        <div class="gen-step"><span class="gen-n">2</span><div class="grow"><div class="gen-step-h"><h3>Aim it at${info("Aim it at", GEN_HELP.aim)}</h3><span class="row-gap">${g.angleIds.length ? `<span class="muted small">${g.angleIds.length} picked</span><button class="link small" data-act="gen-angles-clear">Clear</button>` : ""}<button class="link small" data-act="gen-angles-edit">${S.gen.editAngles ? "Done editing" : "Edit angles"}</button></span></div>${S.gen.editAngles ? "" : `<p class="muted small">Pick one, or several to let the AI lead with whichever fits each person best. Broad keeps it generic.</p>`}${S.gen.editAngles ? anglesEditor() : angleCards}${S.gen.editAngles ? "" : rulesPanel(picked, opts, baseP)}</div></div>
        <div class="gen-step"><span class="gen-n">3</span><div class="grow"><h3>${g.seq ? "Tune the first email" : "Tune"}${info("Tune", GEN_HELP.tune)}</h3>${g.seq ? `<p class="muted small">Later steps start from these. Change a step's own settings on its tab, on the right.</p>` : ""}
          <div class="gen-opts"><div class="gen-opt-row"><span class="gen-opt-lbl"><span class="muted small">From</span>${info("From", [["Jack", "Written as Jack from Wired CIO, in his plain, direct voice."], ["Carly", "Written as Carly from Wired CIO, in her warm, softer voice."], ["Both (Jack + Carly)", "For a sequence that sends from both mailboxes. Uses {{sender_first_name}} and writes in whoever is sending."], ["As is", "Adds no sender. The starting prompt's own sender stands."]])}</span>${seg("sender", G.SENDERS)}</div>
          <div class="gen-opt-row"><span class="gen-opt-lbl"><span class="muted small">Touchpoint</span>${info("Touchpoint", [["", "Where this email sits in the sequence. Apollo's AI can't see the earlier emails, so this tells it."], ["First", "Their first email from us. No \"following up\". e.g. opens with who we are and why them."], ["Second", "One earlier email, no reply. A light nod to it, then a new angle. e.g. \"Reached out last week about...\""], ["Third", "Two earlier emails. Shorter, a different angle, earlier outreach mentioned once at most."], ["Final", "The last email. Brief and gracious, door left open, never called a last email. e.g. \"Feel free to reach out whenever the timing makes sense.\""], ["As is", "Adds nothing. The starting prompt's own wording about earlier outreach stands."]])}</span>${seg("touch", G.TOUCHES)}</div>
          <div class="gen-opt-row"><span class="gen-opt-lbl"><span class="muted small">Timing</span>${info("Timing", [["New year", "Framed around going into the new year: plans, priorities and budgets for the year ahead."], ["New quarter", "Framed around the quarter ahead."], ["Budget planning", "Framed around planning next year's budget."], ["Custom", "Your own words, e.g. \"going into the new year, as teams settle 2027 plans\"."], ["None", "Adds nothing about timing."], ["", "It is worked in once and naturally, never as a deadline or pressure."]])}</span><div>${seg("timing", timingMap)}${timingCustom}</div></div>
          <div class="gen-opt-row"><span class="gen-opt-lbl"><span class="muted small">Length</span>${info("Length", [["Short", "50 to 70 words, in two short paragraphs. About four or five sentences."], ["Standard", "70 to 90 words, in three short paragraphs. About six or seven sentences."], ["Custom", "Your own word range, e.g. 40 to 60."], ["As is", baseP ? `The starting prompt's own limit: ${asIsText}.` : "No limit added. A blank prompt sets none."], ["", "Short, Standard and Custom replace any word count the starting prompt sets."]])}</span><div>${seg("length", lengthMap)}${customLen}</div></div>
          <div class="gen-opt-row"><span class="gen-opt-lbl"><span class="muted small">How it closes</span>${info("How it closes", [["Open statement", "Ends on a statement that leaves the door open. No question, no meeting ask. e.g. \"Feel free to reach out whenever the timing makes sense.\""], ["Statement + question", "A short open statement, then one open question. e.g. \"Happy to share what we see with teams like yours. What does support look like on your side today?\""], ["Question", "One short open question that grows out of the email. The default. e.g. \"Who handles Microsoft for you today?\""], ["Soft offer", "Offers to share more. No meeting ask. e.g. \"Happy to send over a short overview if useful.\""], ["Propose a call", "Suggests a short call when it suits them. No set day or time, no link. e.g. \"If it's worth a look, open to a quick call sometime?\""], ["", "These are examples. The AI writes its own line for each person."]])}</span>${seg("cta", G.CTAS)}</div></div>
          ${subjRow}</div></div>
        ${g.seq ? "" : `<div class="gen-step"><span class="gen-n">4</span><div class="grow">${abStep}</div></div>`}
        <div class="gen-step"><span class="gen-n">${g.seq ? 4 : 5}</span><div class="grow">${partsBuilder(baseP, choices, drafts)}</div></div>
      </section>`;
    // ----- right: the generated version (A, B, or A vs B) -----
    const stepNow = g.seq && g.seqAt > 0 ? (seqOuts()[g.seqAt] || null) : null, stSet = (stepNow && stepNow.step && stepNow.step.set) || {};
    const sumChips = stepNow ? [
      ["Step", `${g.seqAt + 1} · ${{ second: "Follow up", third: "Follow up", final: "Close out" }[stepNow.touch] || "Follow up"}`],
      ["Aimed at", stepAngleIds(stepNow.step).length ? stepAngleIds(stepNow.step).map((id) => (angleById(id) || {}).name).filter(Boolean).join(" + ") : G.nameOf(shown.picked)],
      ["From", stSet.sender ? SENDER_LBL[stSet.sender] : shown.settings.sender ? SENDER_LBL[shown.settings.sender] : "As is"],
      ["Timing", stSet.timing ? (stSet.timing === "none" ? "None" : G.TIMING_LABELS[stSet.timing]) : G.TIMING_LABELS[shown.settings.timing] || "None"],
      ["Length", G.lengthRange(stSet.length || shown.settings.length) ? `${G.lengthRange(stSet.length || shown.settings.length).join("–")} words` : asIsText],
      ["Close", stSet.cta ? G.CTA_LABELS[stSet.cta] : stepNow.touch === "final" ? "Open statement" : G.CTA_LABELS[shown.settings.cta] || "Question"],
    ].map(([k, v]) => `<span class="gen-chip"><span>${esc(k)}</span>${esc(v || "")}</span>`).join("") : [
      ["Aimed at", G.nameOf(shown.picked)],
      ["From", shown.settings.sender ? SENDER_LBL[shown.settings.sender] : "As is"],
      ["Touch", shown.settings.touch ? G.TOUCH_LABELS[shown.settings.touch] : "As is"],
      ["Timing", shown.settings.timing === "custom" ? (shown.settings.timingText || "").trim() || "None" : G.TIMING_LABELS[shown.settings.timing] || "None"],
      ["Length", G.lengthRange(shown.settings.length) ? `${G.lengthRange(shown.settings.length).join("–")} words` : asIsText],
      ["Close", G.CTA_LABELS[shown.settings.cta] || "Question"],
    ].map(([k, v]) => `<span class="gen-chip"><span>${esc(k)}</span>${esc(v || "")}</span>`).join("");
    const abTabs = abOn ? `<div class="gen-ab-row"><div class="seg sm" role="tablist">${[["A", "Version A"], ["B", "Version B"], ["diff", "A vs B"]].map(([v, l]) => `<button class="seg-btn ${view === v ? "on" : ""}" data-act="gen-ab-view" data-v="${v}" aria-pressed="${view === v}">${l}</button>`).join("")}</div><span class="small"><span class="muted">Testing</span> ${esc(abTesting())}</span></div>` : "";
    const sysEdit = () => {
      const head = `<div class="gen-field-h">System prompt <span class="seg sm"><button class="seg-btn ${g.sysSec ? "" : "on"}" data-act="gen-sys-mode" data-v="whole" aria-pressed="${!g.sysSec}">Whole prompt</button><button class="seg-btn ${g.sysSec ? "on" : ""}" data-act="gen-sys-mode" data-v="sec" aria-pressed="${g.sysSec}">Section by section</button></span></div>`;
      if (!g.sysSec) return `<div class="gen-field">${head}<textarea id="gen-ov-system" class="input gen-ov-ta" data-act="gen-ov" data-k="systemPrompt" rows="16">${esc(out.systemPrompt)}</textarea></div>`;
      const ss = sysSections(out.systemPrompt);
      return `<div class="gen-field">${head}<p class="muted small">Each part of the starting prompt is one section, and each line of the focus block is its own. Edit any of them, or remove one.</p>
        ${ss.map((x, i) => `<div class="gen-sec ${x.focus ? "focus" : ""}"><div class="gen-part-h"><span class="muted small">${esc(sectionLabel(x, i))}</span><button class="btn sm ghost" data-act="gen-sec-del" data-i="${i}">Remove</button></div><textarea id="gen-sec-${i}" class="input gen-sec-ta" data-act="gen-sec" data-i="${i}" rows="${Math.min(12, Math.max(1, Math.ceil(x.text.length / 80) + x.text.split("\n").length - 1))}">${esc(x.text)}</textarea></div>`).join("")}</div>`;
    };
    const userEdit = () => view === "B" || "userPrompt" in ovr
      ? `<div class="gen-field"><div class="gen-field-h">User prompt ${view === "B" ? "" : `<button class="link small" data-act="gen-ov-paras">Back to paragraphs</button>`}</div><textarea id="gen-ov-user" class="input gen-ov-ta" data-act="gen-ov" data-k="userPrompt" rows="12">${esc(out.userPrompt)}</textarea></div>`
      : `<div class="gen-field"><div class="gen-field-h">User prompt <span><button class="link small" data-act="gen-ov-block">Edit as one block</button> <span class="muted small">· or edit, swap or remove a paragraph</span></span></div>${outUserParts(out, baseP, choices, drafts)}</div>`;
    const readOnly = (o) => `<div class="gen-field gen-read"><div class="gen-field-h">Subject</div><div class="gen-subj">${o.subject ? esc(o.subject) : `<span class="muted">none</span>`}</div></div>
        <div class="gen-field gen-read"><div class="gen-field-h">System prompt <button class="link small" data-act="gen-copy-part" data-k="systemPrompt">Copy system prompt</button></div><pre class="prm-pre">${esc(o.systemPrompt)}</pre></div>
        <div class="gen-field gen-read"><div class="gen-field-h">User prompt <button class="link small" data-act="gen-copy-part" data-k="userPrompt">Copy full user prompt</button></div><pre class="prm-pre">${esc(o.userPrompt)}</pre></div>`;
    const editing = g.editing && view !== "diff";
    const body = !out ? "" : view === "diff"
      ? `<div class="gen-field gen-read"><div class="gen-field-h">What's different in B</div><p class="muted small">− only in A · + only in B</p>${diffHtml(A.out, B.out)}</div>${checkHtml(A.out).replace("Copy check:", "Copy check, A:")}${checkHtml(B.out).replace("Copy check:", "Copy check, B:")}`
      : `${edited ? `<div class="gen-ov-note small">${view === "B" ? "Version B edited" : "Edited"} by hand. Changing the angle or Tune won't overwrite your edits. <button class="link small" data-act="gen-rebuild">Rebuild from settings</button></div>` : ""}
        ${editing ? `<label class="field"><span>Subject</span><input id="gen-ov-subject" class="input" type="text" data-act="gen-ov" data-k="subject" value="${esc(out.subject)}"></label>${sysEdit()}${userEdit()}` : readOnly(out)}
        ${built ? benchHtml(G.benchmark(shown.base || {}, shown.picked, { ...shown.settings, userBody: userBodyOf(S.gen) }, out)) : ""}
        ${built ? focusCheckHtml(built) : ""}
        ${built && built.dynamicsRemoved ? `<div class="gen-ov-note small">Dynamics wording taken out of the starting prompt in ${built.dynamicsRemoved} place${built.dynamicsRemoved === 1 ? "" : "s"}, since no Dynamics angle is picked. It says systems and platforms instead. Pick a Dynamics angle to keep it.</div>` : ""}
        ${built && built.senderSwapped ? `<div class="gen-ov-note small">From is ${esc(SENDER_LBL[shown.settings.sender] || "")}: the starting prompt's own name and pronouns were changed to match in ${built.senderSwapped} place${built.senderSwapped === 1 ? "" : "s"}${shown.settings.sender === "both" ? " ({{sender_first_name}})" : ""}.</div>` : ""}
        ${checkHtml(out)}
        ${built ? mockHtml(built, out, shown) : ""}
        ${baseP ? `<details class="prm-diff"><summary class="small">What changed from the starting prompt</summary><p class="muted small">− removed · + added</p>${diffHtml(baseP, out)}</details>` : ""}`;
    const editBtn = view === "diff" ? "" : g.editing ? `<button class="btn sm" data-act="gen-edit-done">Done editing</button>` : `<button class="btn sm ghost" data-act="gen-edit">Edit${abOn ? ` ${view}` : ""}</button>`;
    const right = out ? `<section class="card gen-out"><div class="gen-out-head">
        <div class="gen-out-title"><h2>Generated version${abOn ? (view === "diff" ? "s · A vs B" : ` ${view}`) : ""}${info("Generated version", GEN_HELP.out)}</h2><span class="muted small">Built from ${baseP ? esc(`${baseP.sequence || "a draft"} · ${stepLabelNice(baseP.step)}`) : "a blank prompt"}. Apollo's AI writes the email from this.</span></div>
        ${abTabs}
        ${view === "diff" ? "" : `<div class="gen-chips">${sumChips}</div>`}
        <div class="gen-toolbar">${abOn ? `<button class="btn primary sm" data-act="gen-save">Save A and B as drafts</button>` : `<button class="btn primary sm" data-act="gen-save">${g.from ? "Save changes" : g.seq ? `Save sequence · ${seqOuts().reduce((m, c, k) => m + versionsOf(k).length, 0)} drafts` : "Save as draft"}</button>${g.from ? `<button class="btn sm ghost" data-act="gen-save-new" title="Keep the saved drafts as they are and save this as new ones">Save as new</button>` : ""}${g.seq ? "" : `<button class="btn sm" data-act="gen-seq-start" title="Make this the first email, then build the follow ups and close out from it, in the same format.">Make it a sequence</button>`}`}<span class="gen-tb-sep"></span>${g.seq && g.seqAt > 0 ? "" : `${editBtn}<button class="btn sm ghost" data-act="gen-copy">${view === "diff" ? "Copy A and B" : "Copy all"}</button><button class="btn sm ghost" data-act="push-open">Push to Apollo…</button>`}${!abOn && pickedAngles().length > 1 ? `<button class="btn sm" data-act="gen-save-each" title="One separate draft per angle, each aimed fully at its own area, with the same settings">One draft per angle (${pickedAngles().length})</button>` : ""}</div>
        ${g.from && !abOn ? `<div class="gen-saved small">${icon("check")}<span>Saved in the Prompt library under <strong>${esc(g.from.sequence || "a sequence")}</strong>${g.from.ids.length > 1 ? ` as ${g.from.ids.length} drafts` : ""}. Changes here are kept until you save again.</span><button class="link small" data-act="gen-open-lib">Open in Prompt library</button><button class="link small" data-act="gen-new" title="Keep the angles and settings, start a new draft">Start a new one</button></div>` : ""}
        ${g.seq && !abOn ? seqTabsHtml() : ""}</div>
        ${g.seq && !abOn && g.seqList ? seqCopyList() : ""}
        ${g.seq && !abOn ? seqVarBar() : ""}
        ${g.seq && !abOn && (g.seqAt > 0 || seqVer() !== "A" || g.seq.firstTone) ? seqStepHtml() : body}</section>`
      : `<section class="card gen-out empty"><p><strong>Pick an angle</strong></p><p class="muted">Choose one or more product areas or services on the left, or a broad angle to keep it generic. The version shows here, ready to save as a draft or copy.</p></section>`;
    if (!S.gaudit) loadAudit().then(render);
    return `<div class="prm-status"><span class="muted">Builds a prompt version aimed at the product areas or services you pick. Nothing is sent to Apollo and no AI runs here.</span>${creditsNote()}</div><div class="gen-shell">${left}${right}</div>${auditPanel()}`;
  }
  // ----- push to Apollo (built, switched off) -----
  // Off until Jack turns it on: the panel plans the exact change and logs it, and nothing is written to Apollo.
  const PUSH_ENABLED = false;
  const VARIANT_MAX = 3; // Apollo allows up to three variants (touches) per email step.
  function currentGenOut() {
    const x = genOut(curView() === "B" ? "B" : "A");
    return x.out ? { picked: x.picked, base: x.base, out: x.out } : null;
  }
  /** The email steps of one sequence, each with its live variants, from the synced prompt library. */
  function pushSteps(seq) {
    const f = P.sequenceFiles(S.prompts || []).find((x) => x.sequence.toLowerCase() === String(seq || "").toLowerCase());
    if (!f) return [];
    return P.stepGroups(f).map((g) => ({ base: g.base, position: g.position, variants: g.variants.filter((v) => v.slot.active).map((v) => ({ variant: v.variant || "A", p: v.slot.active })) }))
      .filter((g) => g.variants.length).sort((a, b) => (a.position || 0) - (b.position || 0));
  }
  function openPush() {
    const cur = currentGenOut(); if (!cur) { S.toast = "Pick an angle first."; return; }
    const seqs = [...new Set(liveChoices().map((c) => c.seq))];
    const b = cur.base && !P.isDraft(cur.base) ? cur.base : null;
    const seq = b ? b.sequence : (seqs[0] || "");
    const sp = b ? P.splitStepLabel(b.step) : null;
    const steps = pushSteps(seq);
    const step = sp && steps.some((g) => g.base === sp.base) ? sp.base : (steps[0] ? steps[0].base : "");
    S.push = { seq, step, mode: "replace", variant: sp ? (sp.variant || "A") : "A", hold: true, confirm: false };
    fixPushVariant();
  }
  function fixPushVariant() {
    const P_ = S.push; const g = pushSteps(P_.seq).find((x) => x.base === P_.step);
    if (!g) return;
    if (P_.mode === "replace" && !g.variants.some((v) => v.variant === P_.variant)) P_.variant = g.variants[0].variant;
    if (P_.mode === "add") P_.variant = "ABCDEFGH"[g.variants.length] || "";
    P_.confirm = false;
  }
  function pushPanel() {
    const cur = currentGenOut();
    if (!cur) return "";
    const st = S.push, seqs = [...new Set(liveChoices().map((c) => c.seq))];
    const steps = pushSteps(st.seq), g = steps.find((x) => x.base === st.step);
    const full = g ? g.variants.length >= VARIANT_MAX : false;
    const live = g && st.mode === "replace" ? (g.variants.find((v) => v.variant === st.variant) || {}).p : null;
    const target = g ? `${st.seq} · ${stepTitle(st.step)} · ${st.mode === "replace" ? `replace variant ${st.variant}` : `add variant ${st.variant}${st.hold ? " (held as To be reviewed)" : ""}`}` : "";
    const compare = !g ? "" : st.mode === "replace"
      ? `<p class="muted small">− in Apollo now · + what this version would put there. From the copy synced ${live && live.lastSeenAt ? new Date(live.lastSeenAt).toLocaleDateString([], { month: "short", day: "numeric" }) : "last"}; a real push reads the step fresh from Apollo first.</p><div class="push-diff">${live ? diffHtml(live, cur.out) : ""}</div>`
      : `<div class="push-vars">${g.variants.map((v) => `<div class="push-var"><span class="status-pill">Variant ${esc(v.variant)}</span> <span class="small">${esc(v.p.subject || "no subject")}</span> <span class="muted small">stays as is</span></div>`).join("")}
        ${full ? `<p class="small push-warn">This step already has ${VARIANT_MAX} variants, Apollo's limit. Replace one instead.</p>` : `<div class="push-var new"><span class="status-pill">Variant ${esc(st.variant)} · new</span> <span class="small">${esc(cur.out.subject || "no subject")}</span> <span class="muted small">this version</span></div>
        <p class="muted small">Apollo splits this step's sends across its variants, so the new one starts going out to a share of contacts once it's live.</p>`}</div>`;
    const seg = (k, v, label, dis) => `<button class="seg-btn ${st[k] === v ? "on" : ""}" data-act="push-mode" data-v="${v}" ${dis ? "disabled" : ""} aria-pressed="${st[k] === v}">${esc(label)}</button>`;
    return `<div class="scrim push-scrim" data-act="push-close"></div><div class="confirm push-dlg" role="dialog" aria-modal="true" aria-label="Push to Apollo">
      <div class="push-h"><h2>Push to Apollo</h2>${PUSH_ENABLED ? "" : `<span class="status-pill warn">Pushing is off · nothing is sent</span>`}</div>
      <p class="muted small">Change a live email step in an Apollo sequence to this version: replace one of its variants, or add this as a new A/B variant.</p>
      <div class="push-grid">
        <label class="field"><span>Sequence</span><select class="input" data-act="push-seq">${seqs.map((s) => `<option ${s === st.seq ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label>
        <label class="field"><span>Email step</span><select class="input" data-act="push-step">${steps.map((x) => `<option value="${esc(x.base)}" ${x.base === st.step ? "selected" : ""}>${esc(stepTitle(x.base))} · ${x.variants.length} variant${x.variants.length === 1 ? "" : "s"}</option>`).join("")}</select></label>
      </div>
      ${g ? `<div class="push-mode"><div class="seg sm">${seg("mode", "replace", "Replace a variant")}${seg("mode", "add", "Add as a new variant", full)}</div>
        ${st.mode === "replace" ? `<label class="field push-inline"><span>Variant</span><select class="input" data-act="push-variant">${g.variants.map((v) => `<option ${v.variant === st.variant ? "selected" : ""}>${esc(v.variant)}</option>`).join("")}</select></label>`
          : full ? "" : `<label class="check-inline"><input type="checkbox" data-act="push-hold" ${st.hold ? "checked" : ""}> Hold it as To be reviewed in Apollo, so it doesn't send until someone approves it there</label>`}</div>
      ${compare}
      ${st.mode === "add" && full ? "" : `<label class="check-inline push-confirm"><input type="checkbox" data-act="push-confirm" ${st.confirm ? "checked" : ""}> I checked this: ${esc(target)}</label>`}` : `<p class="muted">No synced email steps for this sequence yet. Sync from Apollo in the Prompt library first.</p>`}
      <p class="muted small">Every other step and variant in the sequence stays exactly as it is.${PUSH_ENABLED ? "" : " While pushing is off, this saves the plan to the Generation audit as Push prepared, not sent."}</p>
      <div class="card-foot"><button class="btn ghost" data-act="push-close">Cancel</button><button class="btn primary" data-act="push-go" ${g && st.confirm && !(st.mode === "add" && full) ? "" : "disabled"}>${st.mode === "add" ? "Push as new variant" : "Push and replace"}</button></div></div>`;
  }
  // ----- generation audit: every prompt the Generator hands out, kept as it was made -----
  async function loadAudit() {
    if (S.gaudit) return;
    try { S.gaudit = S.store && S.store.listKind ? await S.store.listKind("gaudit") : []; } catch { S.gaudit = []; }
    S.gaudit.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }
  async function logGeneration(action, picked, base, out, push, ab = null, st = S.gen) {
    await loadAudit();
    const by = S.actor ? S.actor.name : "Unknown";
    const last = S.gaudit[0];
    // The same prompt handed out again the same way by the same person is one entry, not two.
    if (!push && !ab && last && last.action === action && last.by === by && last.systemPrompt === out.systemPrompt && last.userPrompt === out.userPrompt && last.subject === out.subject) return;
    const e = {
      kind: "gaudit", id: `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: new Date().toISOString(), by, byId: S.actor ? S.actor.id : null, account: S.uid || null, action,
      aimedAt: G.nameOf(picked),
      angles: picked.map((a) => ({ id: a.id, name: a.name, line: a.line, group: G.LINES[a.line] || "", audience: a.audience || "", pains: a.pains || "", outcomes: a.outcomes || "", proof: a.proof || "" })),
      sender: st.sender || "", touch: st.touch || "", length: st.length || "", close: st.cta || "", timing: st.timing === "custom" ? `custom: ${(st.timingText || "").trim()}` : st.timing || "", extra: st.extra || "",
      ab: ab || null,
      startedFrom: base ? { id: base.id, sequence: base.sequence || "", step: base.step || "", title: base.title || "", draft: P.isDraft(base) } : null,
      subject: out.subject || "", systemPrompt: out.systemPrompt, userPrompt: out.userPrompt,
      push: push || null,
    };
    S.gaudit.unshift(e);
    if (S.demo || !S.store) return;
    try { await S.store.set(`gaudit__${e.id}`, e); } catch (err) { S.toast = `Couldn't save the audit entry: ${err.message}`; }
  }
  function auditPanel() {
    if (!S.gaudit) return "";
    const q = S.gen.auditQ;
    const aims = [...new Set(S.gaudit.flatMap((e) => (e.angles || []).map((a) => a.name)))].sort();
    const rows = S.gaudit.filter((e) => !q || (e.angles || []).some((a) => a.name === q));
    const sender = { jack: "Jack", carly: "Carly", both: "Both (Jack + Carly)" };
    const when = (iso) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
    const row = (e) => {
      const open = S.gen.auditOpen === e.id;
      const from = e.startedFrom ? `${e.startedFrom.sequence || "Draft"} · ${stepLabelNice(e.startedFrom.step) || e.startedFrom.title}` : "Blank prompt";
      const tune = [e.sender && `From ${sender[e.sender] || e.sender}`, e.touch && `${G.TOUCH_LABELS[e.touch] || e.touch} touchpoint`, e.length && `Length ${lenLabel(e.length)}`, e.close && `Close ${G.CTA_LABELS[e.close] || e.close}`].filter(Boolean).join(" · ");
      return `<div class="gaud-row ${open ? "on" : ""}"><button class="gaud-h" data-act="gaud-open" data-id="${esc(e.id)}" aria-expanded="${open}">
          <span class="gaud-when">${esc(when(e.at))}</span>
          <span class="gaud-aim">${(e.angles || []).map((a) => `<span class="status-pill">${esc(a.name)}</span>`).join(" ")}</span>
          ${e.ab ? `<span class="status-pill">A/B · ${esc(e.ab.variant)}</span>` : ""}<span class="gaud-by">${esc(e.by)} · ${({ saved: "Saved as draft", copied: "Copied", push: "Push prepared, not sent", sequence: "Sequence prepared, not sent" })[e.action] || e.action}</span></button>
        ${open ? `<div class="gaud-b">
          ${e.push && e.push.mode === "create" ? `<p class="small gaud-push"><strong>New sequence</strong> ${esc(e.push.sequence)} · ${esc(String(e.push.steps))} steps, ${esc(String(e.push.emails))} emails. Showing the first email step below; the full payload is kept with this entry. ${e.push.sent ? "Sent to Apollo." : "Not sent: creating in Apollo is switched off."}</p>`
          : e.push ? `<p class="small gaud-push"><strong>Push target</strong> ${esc(e.push.sequence)} · ${esc(stepTitle(e.push.step))} · ${e.push.mode === "replace" ? `replace variant ${esc(e.push.variant || "A")}` : `add as new variant ${esc(e.push.variant)}${e.push.hold ? ", held as To be reviewed" : ""}`}. ${e.push.sent ? "Sent to Apollo." : "Not sent: pushing to Apollo is switched off."}</p>` : ""}
          <p class="small"><span class="muted">Aimed at</span> ${esc(e.aimedAt)} · <span class="muted">Started from</span> ${esc(from)}${tune ? ` · ${esc(tune)}` : ""}${e.ab ? ` · <span class="muted">A/B test</span> ${esc(e.ab.testing)}, version ${esc(e.ab.variant)}` : ""}${e.extra ? ` · <span class="muted">Note</span> ${esc(e.extra)}` : ""}</p>
          <div class="prm-subject"><span class="muted">Subject</span> ${e.subject ? esc(e.subject) : `<span class="muted">none</span>`}</div>
          <div class="gen-field"><div class="gen-field-h">System prompt <button class="link small" data-act="gaud-copy" data-id="${esc(e.id)}" data-k="systemPrompt">Copy</button></div><pre class="prm-pre">${esc(e.systemPrompt)}</pre></div>
          <div class="gen-field"><div class="gen-field-h">User prompt <button class="link small" data-act="gaud-copy" data-id="${esc(e.id)}" data-k="userPrompt">Copy</button></div><pre class="prm-pre">${esc(e.userPrompt)}</pre></div>
        </div>` : ""}</div>`;
    };
    return `<section class="card gaud"><div class="card-head"><div><h2>Generation audit${info("Generation audit", GEN_HELP.audit)}</h2><p class="muted small">Every prompt the Generator handed out (saved as a draft or copied), exactly as it was made, with what it was aimed at and who made it. Kept for good; entries can't be edited or deleted.</p></div>
        ${aims.length ? `<select class="input" data-act="gaud-q" aria-label="Filter by what it was aimed at"><option value="">Everything aimed at (${S.gaudit.length})</option>${aims.map((n) => `<option value="${esc(n)}" ${q === n ? "selected" : ""}>${esc(n)} (${S.gaudit.filter((e) => (e.angles || []).some((a) => a.name === n)).length})</option>`).join("")}</select>` : ""}</div>
      ${rows.length ? rows.map(row).join("") : `<p class="muted">Nothing yet. Saving a version as a draft or copying it adds an entry here.</p>`}</section>`;
  }
  // The rules the Aim it at area builds into the system prompt, in plain words, so nothing is hidden.
  function rulesPanel(picked, o, baseP) {
    const open = S.gen.rulesOpen;
    const head = `<button class="gen-rules-h" data-act="gen-rules" aria-expanded="${open}">${open ? "▾" : "▸"} How it's built and the rules <span class="muted small">${picked.length ? `· ${esc(G.nameOf(picked))}` : "· always on"}</span></button>`;
    const headRow = `<div class="gen-rules-hrow">${head}${info("How it's built", GEN_HELP.rules)}</div>`;
    if (!open) return `<div class="gen-rules">${headRow}</div>`;
    const li = (x) => `<li>${esc(x)}</li>`;
    const sentences = (x) => String(x).split(/(?<=\.)\s+(?=[A-Z])/).filter(Boolean);
    const sec = (title, items, note) => items.length ? `<div class="gen-rules-sec"><div class="gen-rules-t">${esc(title)}${note ? ` <span class="muted small">${esc(note)}</span>` : ""}</div><ul>${items.map(li).join("")}</ul></div>` : "";
    const angleSecs = picked.map((a, i) => sec(`${picked.length > 1 ? `${i + 1}. ` : ""}${a.name}`, [
      a.audience && `Who it's for: ${a.audience}`,
      a.pains && `What they deal with: ${a.pains}`,
      a.outcomes && `Where Wired CIO gets them: ${a.outcomes}`,
      a.proof && `Credibility line (one at most): ${a.proof}`,
    ].filter(Boolean), G.LINES[a.line] ? `· ${G.LINES[a.line]}` : "")).join("");
    const senderName = { jack: "Jack", carly: "Carly", both: "Both (Jack + Carly)" }[o.sender];
    // The build, block by block, in the exact order the generated prompt lays it out.
    const g = S.gen, n = picked.length;
    const baseName = baseP ? `${baseP.sequence || "draft"} · ${stepLabelNice(baseP.step) || baseP.title || ""}` : "";
    const userParts = g.parts ? g.parts.filter((x) => x.text.trim()).length : (baseP ? G.splitParts(focusedBaseUser()).length : 0);
    const blk = (on, title, what) => `<li class="${on ? "" : "off"}"><strong>${esc(title)}</strong><span>${esc(what)}</span></li>`;
    const build = `<div class="gen-rules-sec"><div class="gen-rules-t">How the prompt is built <span class="muted small">· top to bottom, as Apollo's AI reads it</span></div>
      <p class="small gen-build-p">Nothing writes an email here. The Generator only assembles the instructions; Apollo's AI writes each email from them when the step sends. Generating again replaces the focus block and the angle line, so they never stack.</p>
      <div class="gen-build-h">System prompt</div><ol class="gen-build">
        ${blk(n > 0, "1. ### Topic for this version", n ? `Goes first and decides what the email is about: ${G.nameOf(picked)}. Anything below that names another product is for voice and format only.${g.keepBase ? "" : " Sentences of the starting prompt that pitch another area are taken out (see the Focus check)."}` : "Skipped: no angle picked.")}
        ${blk(!!baseP, "2. The starting prompt's system prompt", baseP ? `${g.keepBase || !n ? "Kept word for word" : "Kept, minus sentences that pitch another area,"} from ${baseName}${n && !picked.some(G.isDynamicsAngle) ? ", except Dynamics wording, which becomes systems and platforms since no Dynamics angle is picked" : ""}. Its voice, word limits and its own rules stay in charge; the focus below is added after it.` : "Blank prompt: none. The focus block below is the whole system prompt.")}
        ${blk(true, "3. ### Focus for this version", `Opens the block Wired CIO controls${n ? `, named for ${G.nameOf(picked)}` : ""}.`)}
        ${blk(!!o.sender, "4. Sender", o.sender ? "Who it comes from, how they introduce themselves (first sentence only) and their voice." : "Skipped: From is set to As is, so the starting prompt's sender stands.")}
        ${blk(!!o.touch, `5. Touchpoint${o.touch ? ` · ${G.TOUCH_LABELS[o.touch]}` : ""}`, o.touch ? G.TOUCHES[o.touch].replace("Touchpoint: ", "") : o.timing ? "As is: the email flow reads from the starting prompt whether this is a first email or a follow up after calls." : "Skipped: Touchpoint is As is, so the starting prompt's wording about earlier outreach stands.")}
        ${blk(!!G.timingLine(o), `6. Timing${o.timing ? ` · ${o.timing === "custom" ? "Custom" : G.TIMING_LABELS[o.timing]}` : ""}`, G.timingLine(o) ? G.timingLine(o).replace("Timing: ", "") : "Skipped: Timing is None.")}
        ${blk(n > 0, `7. ${n > 1 ? "The angles" : "The angle"}`, n > 1 ? `A numbered list of the ${n} picked areas, each with who it's for, what they deal with and where Wired CIO gets them.` : n ? "Who it's for, what they deal with, where Wired CIO gets them, one credibility line." : "Pick an angle to fill this.")}
        ${blk(n > 0, "8. Focus rule", (n > 1 ? "Lead with the one area that fits this person best, one other at most." : "Stay on this one area, list no other services.") + (n && !picked.some(G.isDynamicsAngle) ? " No Dynamics by name, since no Dynamics angle is picked; it says systems and platforms instead." : ""))}
        ${blk(!!G.lengthLine(o.length), "9. Length", G.lengthLine(o.length) ? G.lengthLine(o.length) : `Skipped: Length is As is, so the starting prompt's own limit stands (${baseP ? ((l) => l ? (l.min ? `${l.min} to ${l.max} words` : `up to ${l.max} words`) : "it sets none") (G.wordLimitOf(baseP.userPrompt) || G.wordLimitOf(baseP.systemPrompt)) : "blank prompt, none set"}).`)}
        ${blk(true, `10. Close · ${G.CTA_LABELS[o.cta] || "Question"}`, G.CTAS[o.cta] || G.CLOSE_DEFAULT)}
        ${blk(true, "11. Writing rules", "The always-on human writing rules listed below.")}
        ${blk(true, "12. ### End of focus", "Closes the block, so a later version can swap it out cleanly.")}
      </ol>
      <div class="gen-build-h">User prompt</div><ol class="gen-build">
        ${blk(n > 0, "1. Area wording, in place", n ? `Your user prompt keeps every paragraph in its order. The four spots that name the area are reworded for ${G.nameOf(picked)}: the "For this email focus on our reason for reaching out to be around" sentence, the "around" at the end of your Mention line, the second paragraph's assumption, and the End with question. A prompt without a focus sentence gets one at the end of its "You work for Wired CIO" paragraph, and only a prompt with neither gets an "Angle for this email" line on top.` : "Appears once an angle is picked.")}
        ${blk(n > 0 && !!(o.timing || o.touch), `2. Timing and touch, in your own lines${o.timing ? ` · ${o.timing === "custom" ? "Custom timing" : G.TIMING_LABELS[o.timing]}` : ""}${o.touch ? ` · ${G.TOUCH_LABELS[o.touch]} touch` : ""}`, (o.timing || o.touch) ? `${o.timing ? "A few words of timing go into your focus sentence, your Mention line and your End with question. With no Mention line, one sentence goes after your Open with line." : ""}${o.touch ? " Your sentence about the call attempts is reworded to match the touchpoint." : ""}` : "Skipped: pick a Timing or a Touchpoint to work it into your prompt's own lines.")}
        ${blk(userParts > 0, "3. Paragraphs", g.parts ? `${userParts} paragraph${userParts === 1 ? "" : "s"} you built in step 4, in your order.` : baseP ? `The starting prompt's user prompt${(o.timing || o.touch) && !g.keepBase ? ", with its structure kept and any pitch for another area rewritten or taken out" : n && !g.keepBase ? ", minus any pitch for another area" : " as is"} (${userParts} paragraph${userParts === 1 ? "" : "s"}), including its merge fields like {{contact.first_name}}.` : "None: a blank prompt has only the angle line. Use step 4 to build one.")}
      </ol>
      <div class="gen-build-h">Subject</div><ol class="gen-build">${blk(true, "Subject line", g.subject ? `Yours: "${g.subject}".` : baseP && baseP.subject ? `Kept from the starting prompt: "${baseP.subject}".` : "None set.")}</ol>
      <p class="muted small">Press Edit on the right to change the whole prompt, or go section by section.</p></div>`;
    const body = [
      build,
      picked.length ? angleSecs : `<p class="muted small">Pick an angle to see what it tells the AI about who the email is for. The rules below apply to every version.</p>`,
      picked.length ? sec("Focus", [picked.length > 1 ? G.MANY_AREAS : G.ONE_AREA, !picked.some(G.isDynamicsAngle) && G.NO_DYNAMICS].filter(Boolean)) : "",
      sec("From", senderName ? sentences(G.SENDERS[o.sender]) : [], senderName ? `· ${senderName}` : ""),
      sec("Touchpoint", o.touch ? [G.TOUCHES[o.touch].replace("Touchpoint: ", "")] : [], o.touch ? `· ${G.TOUCH_LABELS[o.touch]}` : ""),
      sec("Timing", G.timingLine(o) ? [G.timingLine(o).replace("Timing: ", "")] : [], G.timingLine(o) ? `· ${o.timing === "custom" ? "Custom" : G.TIMING_LABELS[o.timing]}` : ""),
      sec("Length", [G.lengthLine(o.length) || "As is: keeps the word count the starting prompt sets."], G.lengthRange(o.length) ? `· ${G.lengthRange(o.length).join(" to ")} words` : "· As is"),
      sec("Close", [G.CTAS[o.cta] || G.CLOSE_DEFAULT], `· ${G.CTA_LABELS[o.cta] || "Question"}`),
      sec("Writing rules", sentences(G.HUMAN), "· always on"),
      `<div class="gen-rules-sec"><div class="gen-rules-t">Copy check flags <span class="muted small">· in the generated version</span></div><p class="small gen-rules-words">${[...G.BANNED, ...G.FEAR].map(esc).join(" · ")}</p></div>`,
      `<p class="muted small">Change an angle's wording with Edit angles. Length, close and sender are under Tune.</p>`,
    ].join("");
    return `<div class="gen-rules">${headRow}<div class="gen-rules-b">${body}</div></div>`;
  }
  // Generated version: the user prompt paragraph by paragraph, each editable or swappable for a
  // paragraph from another prompt. The first paragraph is the angle line, rebuilt from the angles.
  /** The starting prompt's user prompt as it goes out: aimed at the picked area unless "keep every sentence" is on. */
  function focusedBaseUser() {
    const b = S.gen.baseId ? promptById(S.gen.baseId) : null;
    if (!b) return "";
    const picked = S.gen.angleIds.map(angleById).filter(Boolean);
    const own = !S.gen.keepBase && picked.length ? G.areasOf(picked) : null;
    return own ? G.focusText(b.userPrompt, own, { rulesToo: true }).text : b.userPrompt || "";
  }
  function ensureParts() {
    if (S.gen.parts) return;
    const b = S.gen.baseId ? promptById(S.gen.baseId) : null;
    const from = b ? `${b.sequence || "Draft"} · ${stepLabelNice(b.step)}` : "";
    S.gen.parts = b ? G.splitParts(focusedBaseUser()).map((x) => ({ text: x, orig: x, from })) : [];
  }
  function outUserParts(out, baseP, choices, drafts) {
    const g = S.gen;
    const angleLine = out.userPrompt.split(/\n\s*\n/)[0];
    const parts = g.parts || (baseP ? G.splitParts(focusedBaseUser()).map((x) => ({ text: x, orig: x, from: "" })) : []);
    const row = (x, i) => {
      const editing = g.editPart === i, swapping = g.swapPart === i;
      const body = editing
        ? `<textarea id="gen-out-part-${i}" class="input gen-part-text" data-act="gen-part" data-i="${i}" rows="${Math.min(10, Math.max(3, x.text.split("\n").length + 1))}">${esc(x.text)}</textarea>`
        : `<pre class="prm-pre">${x.text.trim() ? esc(x.text) : `<span class="muted">Empty paragraph</span>`}</pre>`;
      const tag = x.from && x.text !== x.orig ? " · edited" : "";
      return `<div class="gen-opart ${editing || swapping ? "on" : ""}"><div class="gen-part-h"><span class="muted small">Paragraph ${i + 1}${x.from ? ` · from ${esc(x.from)}` : ""}${tag}</span>
          <span class="row-gap"><button class="btn sm ${editing ? "primary" : "ghost"}" data-act="gen-opart-edit" data-i="${i}">${editing ? "Done" : "Edit"}</button><button class="btn sm ghost" data-act="gen-opart-swap" data-i="${i}" aria-pressed="${swapping}">${swapping ? "Cancel swap" : "Swap"}</button><button class="btn sm ghost" data-act="gen-part-del" data-i="${i}">Remove</button></span></div>
        ${body}${swapping ? swapPicker(i, choices, drafts) : ""}</div>`;
    };
    return `<pre class="prm-pre gen-angle-line">${esc(angleLine)}</pre>${parts.map(row).join("")}<div class="row-gap"><button class="btn sm ghost" data-act="gen-opart-add">+ Paragraph</button></div>`;
  }
  function swapPicker(i, choices, drafts) {
    const g = S.gen, srcP = g.partSrc ? promptById(g.partSrc) : null;
    const sel = `<select class="input" data-act="gen-part-src" aria-label="Swap in a paragraph from"><option value="">Swap in a paragraph from…</option>
      ${[...new Set(choices.map((c) => c.seq))].map((sq) => `<optgroup label="${esc(sq)} · live">${choices.filter((c) => c.seq === sq).map((c) => `<option value="${esc(c.p.id)}" ${g.partSrc === c.p.id ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</optgroup>`).join("")}
      ${refsGroup(g.partSrc)}
      ${drafts.length ? `<optgroup label="Your drafts">${drafts.map((d) => `<option value="${esc(d.id)}" ${g.partSrc === d.id ? "selected" : ""}>${esc(d.title || d.subject || "Untitled draft")}</option>`).join("")}</optgroup>` : ""}</select>`;
    const list = srcP ? [["User prompt", "u", G.splitParts(srcP.userPrompt)], ["System prompt", "s", G.splitParts(srcP.systemPrompt)]].filter(([, , ps]) => ps.length)
      .map(([lbl, k, ps]) => `<div class="gen-src-h muted small">${esc(lbl)}</div>${ps.map((t, j) => `<div class="gen-src-part"><pre class="prm-pre">${esc(t)}</pre><button class="btn sm" data-act="gen-part-swapin" data-i="${i}" data-from="${k}" data-j="${j}">Use this</button></div>`).join("")}`).join("") : "";
    return `<div class="gen-src">${sel}${list}</div>`;
  }

  // Step 4: build the user prompt from paragraphs of any prompt, word for word or edited.
  // ----- Mock drafts: Claude stands in for Apollo's AI, writes sample emails from this prompt for
  // made-up contacts, and each is scored against how the prompt was built. Nothing is saved or sent.
  const mockKey = (o) => `${o.systemPrompt}\u0001${o.userPrompt}`;
  function mockSender(settings, base) {
    const fixed = { jack: "Jack", carly: "Carly", both: "Jack" }[settings.sender];
    if (fixed) return fixed;
    const m = /\b(Jack|Carly)\b/.exec(`${(base && base.userPrompt) || ""} ${(base && base.systemPrompt) || ""}`);
    return m ? m[1] : ((S.actor && S.actor.name) || "Jack").split(/\s+/)[0];
  }
  function mockHtml(built, out, shown) {
    const m = S.gen.mock;
    const base = shown && shown.base;
    const head = `<div class="gen-mock-head"><b>Test with mock drafts</b><span class="muted small">Claude writes sample emails from this prompt the way Apollo's AI would, for made-up contacts, and scores each one against how the prompt was built. Nothing is saved or sent.</span></div>`;
    const btns = `<div class="row-gap"><button class="btn sm" data-act="gen-mock" ${m && m.running ? "disabled" : ""}>${m && m.running ? `Writing ${m.done}/${m.total}…` : m && m.results.length ? "Write new mock drafts" : "Write 3 mock drafts"}</button>${base ? `<button class="btn sm ghost" data-act="gen-mock-base" ${m && m.running ? "disabled" : ""} title="Same contacts and the same checks, from the starting prompt as it is in Apollo">Compare with the starting prompt</button>` : ""}${m && m.results.length && !m.running ? `<button class="link small" data-act="gen-mock-clear">Clear</button>` : ""}</div>`;
    if (!m || (!m.results.length && !m.running && !m.error)) return `<div class="gen-mock">${head}${btns}</div>`;
    const stale = m.key && m.key !== mockKey(out) ? `<div class="gen-ov-note small">The prompt changed since these were written. Write new mock drafts to test this version.</div>` : "";
    const groups = [["generated", "This version"], ["base", "Starting prompt as is"]].map(([k, label]) => {
      const rs = m.results.filter((r) => r.which === k);
      if (!rs.length) return "";
      const scored = rs.filter((r) => r.score);
      const avg = scored.length ? Math.round((scored.reduce((a, r) => a + r.score.rating, 0) / scored.length) * 10) / 10 : null;
      return `<div class="gen-mock-group"><div class="gen-mock-gh"><b>${esc(label)}</b>${avg !== null ? `<span class="gen-mock-avg ${avg >= 9 ? "good" : avg >= 7 ? "ok" : "low"}">${avg}/10 average</span>` : ""}</div>
        ${rs.map((r) => `<details class="gen-mock-card" ${r.score && r.score.rating < 9 ? "open" : ""}><summary><span>${esc(r.contact.first_name)} · ${esc(r.contact.title)}, ${esc(r.contact.company)}</span>${r.score ? `<span class="gen-mock-r ${r.score.rating >= 9 ? "good" : r.score.rating >= 7 ? "ok" : "low"}">${r.score.rating}/10 · ${r.score.words} words</span>` : r.error ? `<span class="gen-mock-r low">Couldn't write</span>` : ""}</summary>
          ${r.error ? `<p class="small">${esc(r.error)}</p>` : `<ul class="gen-mock-checks">${r.score.checks.map((c) => `<li class="${c.ok ? "ok" : "no"}">${c.ok ? "✓" : "✗"} ${esc(c.label)}${c.detail && !c.ok ? ` <span class="muted">(${esc(c.detail)})</span>` : ""}</li>`).join("")}</ul><pre class="prm-pre gen-mock-email">${esc(r.email)}</pre>`}</details>`).join("")}</div>`;
    }).join("");
    return `<div class="gen-mock">${head}${btns}${m.error ? `<div class="gen-ov-note small">${esc(m.error)}</div>` : ""}${stale}${groups}</div>`;
  }
  async function runMock(which) {
    const cur = genOut(curView() === "B" ? "B" : "A");
    if (!cur.out) return;
    const sample = window.claude && window.claude.use ? await window.claude.use("sample") : null;
    const prev = S.gen.mock && S.gen.mock.key === mockKey(cur.out) ? S.gen.mock.results.filter((r) => r.which !== which) : [];
    if (!sample) { S.gen.mock = { results: prev, error: "Mock drafts need Claude, which this view doesn't have. Open Sequence Control in claude.ai." }; render(); return; }
    const prompt = which === "base" ? { systemPrompt: (cur.base && cur.base.systemPrompt) || "", userPrompt: (cur.base && cur.base.userPrompt) || "" } : cur.out;
    const scoreAgainst = which === "base" ? { ...cur.built, systemPrompt: prompt.systemPrompt, userPrompt: prompt.userPrompt } : cur.built;
    const sender = mockSender(cur.settings, cur.base);
    const contacts = G.MOCK_CONTACTS;
    S.gen.mock = { running: true, done: 0, total: contacts.length, results: prev, key: mockKey(cur.out) };
    render();
    for (const c of contacts) {
      let email = "", error = "";
      for (let attempt = 0; attempt < 2; attempt++) {
        try { const r = await sample(G.mockRequest(prompt, c, sender), { modelTier: "default", cache: false }); email = String((r && r.text) || "").trim(); error = ""; break; }
        catch (e) { error = (e && e.code === "not_granted") ? "Claude access isn't allowed for this page. Allow it from the artifact's Permissions menu." : (e && e.message) || "Claude didn't answer."; if (!(e && e.code === "rate_limited")) break; await new Promise((r) => setTimeout(r, 4000)); }
      }
      S.gen.mock.results.push({ which, contact: c, email, error: email ? "" : error || "Claude returned nothing.", score: email ? G.scoreDraft(email, scoreAgainst, cur.settings, c, sender) : null });
      S.gen.mock.done++;
      render();
      if (error && /not allowed|isn't allowed/.test(error)) break;
    }
    S.gen.mock.running = false;
    render();
  }
  /** Focus check: what was taken out so the email stays on the picked area, and a switch to keep everything. */
  function seqTabsHtml() {
    const g = S.gen, n = g.seq.steps.length + 1;
    return `<div class="gen-seq-tabs" role="tablist" aria-label="Sequence steps">${Array.from({ length: n }, (_, k) => `<button class="gen-seq-tab ${g.seqAt === k ? "on" : ""}" role="tab" aria-selected="${g.seqAt === k}" data-act="gen-seq-tab" data-i="${k}"><span class="gen-seq-n">${k + 1}</span>${seqLabel(k, n)}</button>`).join("")}
      <button class="btn sm ghost" data-act="gen-seq-add" title="Add a follow up before the close out">+ Add step</button>
      <button class="btn sm ghost ${g.seqList ? "on" : ""}" data-act="gen-seq-list" aria-expanded="${!!g.seqList}" title="Copy each step's system and user prompt one at a time, to paste into Apollo">Copy for Apollo</button>
      <button class="link small" data-act="gen-seq-stop" title="Back to one email. The follow ups are cleared.">One email</button></div>`;
  }
  /** Apollo takes each prompt on its own: one row per step, a button per prompt, ticked once copied. */
  function seqCopyList() {
    const all = seqOuts(), n = all.length, done = S.gen.seqCopied || {};
    const b = (k, v, key, label) => { const id = `${k}:${v}:${key}`; return `<button class="btn sm ${done[id] ? "ok" : ""}" data-act="gen-seq-copy1" data-i="${k}" data-v="${v}" data-k="${key}">${done[id] ? "✓ " : ""}${label}</button>`; };
    const rows = all.flatMap((c, k) => versionsOf(k).map((v) => ({ k, v })));
    const left = rows.length * 2 - rows.reduce((m, r) => m + (done[`${r.k}:${r.v}:systemPrompt`] ? 1 : 0) + (done[`${r.k}:${r.v}:userPrompt`] ? 1 : 0), 0);
    return `<div class="gen-seq-copy"><p class="muted small">In Apollo, open each email step and paste its two prompts. A B or C version goes in as that step's A/B variant. ${left ? `${left} left to copy.` : "All copied."}</p>
      <ol class="gen-seq-copy-list">${rows.map(({ k, v }) => `<li><span class="gen-seq-n">${k + 1}</span><span class="gen-seq-copy-l">${seqLabel(k, n)}${versionsOf(k).length > 1 ? ` · ${v}` : ""}</span>${b(k, v, "systemPrompt", "System prompt")}${b(k, v, "userPrompt", "User prompt")}</li>`).join("")}</ol></div>`;
  }
  /** One step's own settings. Each starts as the first email's and only what is changed is applied. */
  function seqSetHtml(x, final) {
    const set = x.set || {}, g = S.gen;
    const sel = (k, label, opts, title) => `<label class="field"><span class="muted small">${label}</span><select class="input sm" data-act="gen-seq-set" data-k="${k}" title="${esc(title || "")}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(set[k] || "") === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
    const same = (l) => ["", `As step 1${l ? ` (${l})` : ""}`];
    const firstLen = G.lengthRange(g.length); const lenL = firstLen ? `${firstLen[0]}–${firstLen[1]} words` : "as is";
    const lenOpts = [same(lenL), ["custom:40-55", "40–55 words"], ["custom:50-60", "50–60 words"], ["short", "50–70 words"], ["custom:60-75", "60–75 words"], ["standard", "70–90 words"]];
    if (set.length && !lenOpts.some((o) => o[0] === set.length)) { const r = G.lengthRange(set.length); if (r) lenOpts.push([set.length, `${r[0]}–${r[1]} words`]); }
    return `<div class="gen-seq-set">
      <div class="field gen-seq-aim"><span class="muted small">Aimed at${stepAngleIds(x).length ? "" : " · same as the first email"}</span><div class="gen-seq-chips">${stepAngleIds(x).map((id) => { const a = angleById(id); return a ? `<span class="gen-seq-chip">${esc(a.name)}<button class="link" data-act="gen-seq-aim-del" data-id="${esc(id)}" aria-label="Remove ${esc(a.name)}">×</button></span>` : ""; }).join("")}<select class="input sm" data-act="gen-seq-aim-add" aria-label="Add an area to this step"><option value="">${stepAngleIds(x).length ? "+ Add another area" : "+ Aim this step at an area"}</option>${Object.entries(G.LINES).map(([line, label]) => { const as = (S.angles || []).filter((a) => a.line === line && !stepAngleIds(x).includes(a.id)); return as.length ? `<optgroup label="${esc(label)}">${as.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("")}</optgroup>` : ""; }).join("")}</select></div></div>
      ${sel("sender", "From", [same(g.sender ? { jack: "Jack", carly: "Carly", both: "Both" }[g.sender] : "as is"), ["jack", "Jack"], ["carly", "Carly"], ["both", "Both"]], "Who it is from, and the voice it is written in")}
      ${sel("touch", "Touch", [["", "Auto (by position)"], ["second", "Second email"], ["third", "Third or later"], ["final", "Close out"]], "Which touch this step is: sets the opening, what it says about earlier emails, and the close out")}
      ${sel("timing", "Timing", [same(g.timing ? G.TIMING_LABELS[g.timing] || g.timing : "none"), ["none", "None"], ["newYear", "New year"], ["newQuarter", "New quarter"], ["budget", "Budget planning"]])}
      ${sel("length", "Length", lenOpts)}
      ${sel("cta", "Close", [same(final ? "Open statement" : G.CTA_LABELS[g.cta] || "Question"), ...Object.entries(G.CTA_LABELS).map(([v, l]) => [v, l])])}
      <label class="field gen-seq-dir"><span class="muted small">What this email says (optional)</span><input id="gen-seq-dir" class="input" type="text" maxlength="300" data-act="gen-seq-f" data-k="direction" value="${esc(x.direction || "")}" placeholder="${final ? "e.g. we are here whenever Dynamics or Azure comes up" : "e.g. we can also take over their licensing"}"></label>
      ${Object.values(set).some(Boolean) || stepAngleIds(x).length ? `<button class="link small gen-seq-same" data-act="gen-seq-same">Use the first email's settings</button>` : ""}
    </div>`;
  }
  /** The A/B/C bar for the open step: which version, its delivery, and its tone. */
  function seqVarBar() {
    const g = S.gen, k = g.seqAt, vars = varsOf(k), v = seqVer(), x = k > 0 ? g.seq.steps[k - 1] : null;
    const toneNow = v === "cmp" ? "" : v !== "A" ? (vars[v].tone || "") : k === 0 ? (g.seq.firstTone || "") : ((x && x.set && x.set.tone) || "");
    const tab = (id, label) => `<button class="seg-btn ${v === id ? "on" : ""}" data-act="gen-seq-ver" data-v="${id}" aria-pressed="${v === id}">${label}</button>`;
    const tabs = versionsOf(k).map((id) => tab(id, id === "A" ? "A · as built" : `${id} · ${esc((G.DELIVERIES[vars[id].delivery] || {}).label || "")}`)).join("") + (versionsOf(k).length > 1 ? tab("cmp", "Compare") : "");
    const add = ["B", "C"].filter((id) => !vars[id]).slice(0, 1).map((id) => `<button class="btn sm ghost" data-act="gen-seq-var-add" data-v="${id}" title="Same outline as A, delivered a different way">+ ${id} test</button>`).join("");
    const toneSel = `<label class="field"><span class="muted small">Tone${v === "A" ? "" : ` for ${v}`}</span><select class="input sm" data-act="gen-seq-tone" title="Pick for the persona you are writing to"><option value="">${v === "A" ? "As built" : "Same as A"}</option>${Object.entries(G.TONES).map(([id, t]) => `<option value="${id}" ${toneNow === id ? "selected" : ""}>${esc(t.label)} · ${esc(t.persona)}</option>`).join("")}</select></label>`;
    const delSel = v === "A" || v === "cmp" ? "" : `<label class="field"><span class="muted small">Delivery for ${v}</span><select class="input sm" data-act="gen-seq-delivery">${Object.entries(G.DELIVERIES).map(([id, d]) => `<option value="${id}" ${vars[v].delivery === id ? "selected" : ""}>${esc(d.label)}</option>`).join("")}</select></label>`;
    return `<div class="gen-seq-var"><div class="gen-seq-var-row"><div class="seg" role="group" aria-label="Versions of this step">${tabs}</div>${add}${v !== "A" && v !== "cmp" ? `<button class="link small" data-act="gen-seq-var-del" data-v="${v}">Remove ${v}</button>` : ""}</div>
      ${v === "cmp" ? "" : `<div class="gen-seq-var-row">${toneSel}${delSel}</div>`}</div>`;
  }
  /** A, B and C side by side: tone, delivery, how much of A each keeps, and every sentence that differs. */
  function seqCompareHtml(k) {
    const g = S.gen, vs = versionsOf(k), A0 = stepVersion(k, "A"), vars = varsOf(k), x = k > 0 ? g.seq.steps[k - 1] : null;
    const toneOf = (v) => (v !== "A" ? vars[v].tone : k === 0 ? g.seq.firstTone : x && x.set && x.set.tone) || "";
    const sents = (t) => String(t || "").split(/(?<=[.!?])\s+|\n+/).map((y) => y.trim()).filter(Boolean);
    const aU = new Set(sents(A0.userPrompt)), aS = new Set(sents(A0.systemPrompt));
    const col = (v) => {
      const o = stepVersion(k, v), t = toneOf(v), d = v === "A" ? null : G.DELIVERIES[vars[v].delivery];
      const keep = v === "A" ? 1 : G.sameAs(`${A0.systemPrompt}\n${A0.userPrompt}`, `${o.systemPrompt}\n${o.userPrompt}`);
      const newU = v === "A" ? [] : sents(o.userPrompt).filter((y) => !aU.has(y)), newS = v === "A" ? [] : sents(o.systemPrompt).filter((y) => !aS.has(y));
      const toneLine = t && G.TONES[t] ? G.TONES[t].line : "As written in the prompt (the sender's voice).";
      return `<div class="gen-cmp-col"><div class="gen-cmp-h"><strong>${v}</strong>${v === "A" ? " · as built" : ` · ${esc(d ? d.label : "")}`}</div>
        <dl class="gen-cmp-dl"><dt>Tone</dt><dd>${esc(t && G.TONES[t] ? `${G.TONES[t].label} (${G.TONES[t].persona})` : "As built")}</dd>
        <dt>Sounds like</dt><dd class="muted">${esc(toneLine.replace(/^Tone: /, "").replace(/ This replaces any tone or voice described above\.$/, ""))}</dd>
        <dt>Delivery</dt><dd class="muted">${esc(d ? d.sys.replace(/^Delivery: /, "") : "The step's own outline, as built.")}</dd>
        <dt>Keeps of A</dt><dd>${Math.round(keep * 100)}%</dd></dl>
        ${v === "A" ? `<p class="muted small">The base the other versions are compared to.</p>` : `<div class="gen-cmp-ch"><div class="muted small">Changed in the user prompt (${newU.length})</div><ul>${newU.map((y) => `<li><span class="diff-add">${esc(y)}</span></li>`).join("")}</ul>
        <div class="muted small">Changed in the system prompt (${newS.length})</div><ul>${newS.map((y) => `<li><span class="diff-add">${esc(y)}</span></li>`).join("")}</ul></div>`}</div>`;
    };
    return `<div class="gen-seq-step"><p class="muted small">Every version keeps step ${k + 1}'s outline. Only what is listed under a version is different from A.</p><div class="gen-cmp" style="--cmp-n:${vs.length}">${vs.map(col).join("")}</div></div>`;
  }
  function seqStepHtml() {
    const g = S.gen, all = seqOuts(), k = g.seqAt, cur = all[k];
    if (!cur) return "";
    if (seqVer() === "cmp") return seqCompareHtml(k);
    const n = all.length, x = cur.step || {}, final = cur.touch === "final", v = seqVer();
    const out = stepVersion(k, v), vv = v !== "A" ? varsOf(k)[v] : null;
    const edited = vv ? vv.ov && Object.keys(vv.ov).length > 0 : x.ov && Object.keys(x.ov).length > 0;
    const canEdit = k > 0 || v !== "A";
    const field = (key, label) => g.seqEdit && canEdit
      ? `<label class="field"><span class="gen-field-h">${label}</span><textarea id="gen-seq-${key}" class="input mono" rows="${key === "userPrompt" ? 16 : 10}" data-act="gen-seq-ov" data-k="${key}">${esc(out[key])}</textarea></label>`
      : `<div class="gen-field gen-read"><div class="gen-field-h">${label} <button class="link small" data-act="gen-seq-copy" data-k="${key}">Copy</button></div><pre class="prm-pre">${esc(out[key])}</pre></div>`;
    const note = vv ? `Version ${v}: the same outline as A, delivered as ${esc((G.DELIVERIES[vv.delivery] || {}).label || "")}. Test it against A in Apollo as an A/B variant.`
      : k === 0 ? "The first email. Edit it in the main editor with Tone set to As built, or add a B or C test here."
      : final ? "The close out: brief, no question, and the door left open." : `Built from the first email: same format, its own open and a new point.${stepAngleIds(x).length ? " Its own areas tie back to the first email's." : ""}`;
    return `<div class="gen-seq-step">
        ${k > 0 && v === "A" ? seqSetHtml(x, final) : ""}
        <p class="muted small">${note}</p>
        <div class="row-gap">${canEdit ? `<button class="btn sm ghost" data-act="gen-seq-edit">${g.seqEdit ? "Done editing" : `Edit ${v === "A" ? "this step" : `version ${v}`}`}</button>` : ""}${edited ? `<button class="btn sm ghost" data-act="gen-seq-reset">${vv ? `Rebuild ${v} from A` : "Rebuild from the first email"}</button>` : ""}${k > 1 && v === "A" ? `<button class="btn sm ghost" data-act="gen-seq-move" data-dir="-1" title="Move this step one earlier">Move earlier</button>` : ""}${k > 0 && k < n - 1 && v === "A" ? `<button class="btn sm ghost" data-act="gen-seq-move" data-dir="1" title="Move this step one later">Move later</button>` : ""}${n > 2 && k > 0 && v === "A" ? `<button class="btn sm ghost" data-act="gen-seq-del">Remove this step</button>` : ""}</div>
        ${vv ? benchHtml(G.benchmarkVariant(cur.out, out, vv.delivery), `Version ${v} benchmarks`) : benchHtml(G.benchmarkSequence(all.map((y) => y.out.userPrompt), "", all.map((y) => ({ touch: y.touch, cta: (y.step && y.step.set && y.step.set.cta) || (y.touch === "first" ? S.gen.cta : "") }))), "Sequence benchmarks")}
        ${checkHtml(out)}
        ${field("userPrompt", "User prompt")}
        ${field("systemPrompt", "System prompt")}
      </div>`;
  }
  /** What this build must include, met or missed. Shown on every build. */
  function benchHtml(list, title) {
    if (!list || !list.length) return "";
    const miss = list.filter((r) => !r.ok);
    return `<details class="gen-bench ${miss.length ? "warn" : "ok"}"${miss.length ? " open" : ""}><summary class="small">${icon(miss.length ? "alert" : "check")}<strong>${esc(title || "Benchmarks")}:</strong> ${list.length - miss.length} of ${list.length} met${miss.length ? `, ${miss.length} to look at` : ""}</summary>
      ${(() => { const row = (r) => `<li class="${r.ok ? "ok" : "bad"}">${r.ok ? "✓" : "✕"} ${r.step ? `Step ${r.step} · ` : ""}${esc(r.label)}${!r.ok && (r.why || r.detail) ? ` <span class="muted">${esc(r.why || r.detail)}</span>` : ""}</li>`, met = list.filter((r) => r.ok);
        return `${miss.length ? `<ul class="gen-bench-list">${miss.map(row).join("")}</ul>` : ""}${met.length ? (miss.length ? `<details class="gen-bench-met"><summary class="small muted">${met.length} met</summary><ul class="gen-bench-list">${met.map(row).join("")}</ul></details>` : `<ul class="gen-bench-list">${met.map(row).join("")}</ul>`) : ""}`; })()}</details>`;
  }
  function focusCheckHtml(built) {
    const f = built.focus;
    const lim = (l) => (l.min ? `${l.min} to ${l.max}` : `up to ${l.max}`) + " words";
    const clash = f && f.limitClash ? `<div class="gen-focus gen-ov-note small"><b>Word limits disagree:</b> the starting prompt's system prompt says ${esc(lim(f.limitClash.system))} and its user prompt says ${esc(lim(f.limitClash.user))}, so Apollo's AI has to guess. Set Length under Tune and both follow it.</div>` : "";
    return clash + focusCheckBody(built);
  }
  function focusCheckBody(built) {
    const f = built.focus;
    if (!f || !f.areas) return "";
    const where = f.areas.map((k) => G.AREA_LABELS[k] || k).join(", ");
    const toggle = `<label class="gen-keep small"><input type="checkbox" data-act="gen-keep-base" ${S.gen.keepBase ? "checked" : ""}> Keep every sentence of the starting prompt</label>`;
    if (f.kept) {
      const n = (f.leftover || []).length;
      return `<div class="gen-focus gen-ov-note small"><b>Focus check:</b> keeping every sentence. ${n ? `${n} sentence${n === 1 ? "" : "s"} still pitch${n === 1 ? "es" : ""} something other than ${esc(where)}.` : "Nothing in it points away from " + esc(where) + "."} ${toggle}</div>`;
    }
    const list = f.removed.map((r) => `<li><span class="muted">${r.where === "system" ? "System" : "User"}${r.why ? `, ${esc(r.why)}` : ""}:</span> ${esc(r.text)}</li>`).join("");
    const lead = f.removed.length
      ? `Aimed at ${esc(where)}. Took out ${f.removed.length} sentence${f.removed.length === 1 ? "" : "s"} of the starting prompt that pitch${f.removed.length === 1 ? "es" : ""} something else${f.template ? ", including its copy-the-template-word-for-word instructions" : ""}. Its voice, format, rules and merge fields stay.`
      : `Aimed at ${esc(where)}. Nothing in the starting prompt pitched anything else.`;
    return `<div class="gen-focus gen-ov-note small"><b>Focus check:</b> ${lead} ${toggle}${f.removed.length ? `<details><summary>See what was taken out</summary><ul class="gen-focus-list">${list}</ul></details>` : ""}</div>`;
  }
  function userBodyOf(g) { return g.parts ? g.parts.map((x) => x.text.trim()).filter(Boolean).join("\n\n") : undefined; }
  function partsBuilder(baseP, choices, drafts) {
    const g = S.gen;
    if (!g.parts) return `<div class="gen-step-h"><h3>User prompt${info("User prompt", GEN_HELP.parts)}</h3></div><p class="muted small">${baseP ? "Uses the starting prompt's user prompt as is." : "Uses only the angle line."} Want to build your own from parts of other prompts?</p><button class="btn sm" data-act="gen-build-on">Build the user prompt</button>`;
    const srcP = g.partSrc ? promptById(g.partSrc) : null;
    const srcSel = `<select class="input" data-act="gen-part-src" aria-label="Take parts from"><option value="">Pick a prompt to take parts from…</option>
      ${[...new Set(choices.map((c) => c.seq))].map((sq) => `<optgroup label="${esc(sq)} · live">${choices.filter((c) => c.seq === sq).map((c) => `<option value="${esc(c.p.id)}" ${g.partSrc === c.p.id ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</optgroup>`).join("")}
      ${drafts.length ? `<optgroup label="Your drafts">${drafts.map((d) => `<option value="${esc(d.id)}" ${g.partSrc === d.id ? "selected" : ""}>${esc(d.title || d.subject || "Untitled draft")}</option>`).join("")}</optgroup>` : ""}</select>`;
    const srcName = srcP ? `${srcP.sequence || "Draft"} · ${stepLabelNice(srcP.step)}` : "";
    const srcParts = srcP ? [["User prompt", G.splitParts(srcP.userPrompt)], ["System prompt", G.splitParts(srcP.systemPrompt)]] : [];
    const picker = srcP ? srcParts.filter(([, ps]) => ps.length).map(([lbl, ps]) => `<div class="gen-src-h muted small">${esc(lbl)}</div>${ps.map((t, i) => `<div class="gen-src-part"><pre class="prm-pre">${esc(t)}</pre><button class="btn sm" data-act="gen-part-add" data-from="${lbl === "User prompt" ? "u" : "s"}" data-i="${i}">Add</button></div>`).join("")}`).join("") : "";
    const rows = g.parts.map((x, i) => `<div class="gen-part"><div class="gen-part-h"><span class="muted small">Part ${i + 1}${x.from ? ` · from ${esc(x.from)}` : ""}${x.from && x.text !== x.orig ? " · edited" : ""}</span><span class="row-gap"><button class="btn sm ghost" data-act="gen-part-move" data-i="${i}" data-v="-1" ${i ? "" : "disabled"} aria-label="Move up">↑</button><button class="btn sm ghost" data-act="gen-part-move" data-i="${i}" data-v="1" ${i < g.parts.length - 1 ? "" : "disabled"} aria-label="Move down">↓</button><button class="btn sm ghost" data-act="gen-part-del" data-i="${i}">Remove</button></span></div>
        <textarea id="gen-part-${i}" class="input gen-part-text" data-act="gen-part" data-i="${i}" rows="${Math.min(10, Math.max(3, x.text.split("\n").length + 1))}">${esc(x.text)}</textarea></div>`).join("");
    return `<div class="gen-step-h"><h3>Build the user prompt${info("Build the user prompt", GEN_HELP.parts)}</h3><button class="link small" data-act="gen-build-off">Use the starting prompt's instead</button></div>
      <p class="muted small">Add paragraphs from any prompt. They go in word for word, and you can edit any of them. The angle line stays on top.</p>
      ${rows || `<p class="muted small">No parts yet.</p>`}
      <div class="row-gap"><button class="btn sm ghost" data-act="gen-part-blank">+ Blank part</button></div>
      <div class="gen-src">${srcSel}${srcP ? `<p class="muted small">${esc(srcName)}: click Add on the paragraphs you want.</p>` : ""}${picker}</div>`;
  }
  function anglesEditor() {
    const ed = S.gen.angleEdit;
    if (ed) {
      const fld = (k, label, area) => `<label class="field"><span>${label}</span>${area ? `<textarea class="input" rows="2" data-act="angle-f" data-k="${k}">${esc(ed[k] || "")}</textarea>` : `<input class="input" type="text" data-act="angle-f" data-k="${k}" value="${esc(ed[k] || "")}">`}</label>`;
      return `<div class="angle-form">${fld("name", "Name")}<label class="field"><span>Group</span><select class="input" data-act="angle-f" data-k="line">${Object.entries(G.LINES).map(([k, v]) => `<option value="${k}" ${ed.line === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>
        ${fld("audience", "Who it's for", 1)}${fld("pains", "What they deal with", 1)}${fld("outcomes", "Where Wired CIO gets them", 1)}${fld("proof", "Credibility line", 1)}
        <div class="row-gap"><button class="btn sm ghost" data-act="angle-cancel">Cancel</button><button class="btn primary sm" data-act="angle-save">Save angle</button></div></div>`;
    }
    return `<div class="angle-list">${S.angles.map((a) => `<div class="angle-item"><span><strong>${esc(a.name)}</strong> <span class="muted small">${esc(G.LINES[a.line] || "")}</span></span><span class="row-gap"><button class="btn sm ghost" data-act="angle-edit" data-id="${esc(a.id)}">Edit</button><button class="btn sm ghost" data-act="angle-del" data-id="${esc(a.id)}">${S.gen.pendingDel === a.id ? "Confirm" : "Remove"}</button></span></div>`).join("")}
      <div class="row-gap"><button class="btn sm" data-act="angle-new">+ New angle</button>${S.anglesRemoved.length ? `<button class="btn sm ghost" data-act="angle-restore">Restore ${plural(S.anglesRemoved.length, "removed starter")}</button>` : ""}</div></div>`;
  }

  // ----- Rules -----
  function viewRules() {
    const hits = {};
    if (S.result) for (const p of S.result.people) for (const r of new Set(p.findings.map((f) => f.rule))) hits[r] = (hits[r] || 0) + 1;
    const groups = [...new Set(R.RULES.map((r) => r.group))];
    const off = new Set((S.cfg.disabledRules || []).map(Number));
    const effLabel = { remove: "Removes", review: "Flags for review", conflict: "Flags a conflict" };
    return `<div class="card rules-intro"><div class="legend"><span><span class="eff e-remove">Finishes</span> out of this sequence</span><span><span class="eff e-review">Flags for review</span> you decide</span><span><span class="eff e-conflict">Flags a conflict</span> already being worked elsewhere</span></div>
      <p class="muted">Every rule checks the person and their company. A source that can't be reached is shown as “not checked” on every row it would have covered, never skipped silently.${S.result ? ` Hit counts are from the open check on “${esc(S.data.meta.targetName)}”.` : ""}</p></div>
      ${groups.map((g) => `<section class="rule-group"><h2 class="group-title">${esc(g)}</h2><div class="rule-list">${R.RULES.filter((r) => r.group === g).map((r) => {
        const on = !off.has(r.id);
        const open = S.ruleOpen.has(r.id);
        const hasParams = r.params.length > 0 || r.id === 1;
        return `<article class="rule ${on ? "" : "off"}"><div class="rule-head">
          <span class="rule-num">${r.id}</span><div class="rule-title"><h3>${esc(r.name)}</h3><span class="eff e-${r.effect}">${effLabel[r.effect]}</span>${S.result && hits[r.id] ? `<button class="hit" data-act="rule-hits" data-r="${r.id}">${plural(hits[r.id], "contact")} →</button>` : S.result ? `<span class="hit none">No hits</span>` : ""}</div>
          <label class="switch"><input type="checkbox" data-act="rule-toggle" data-r="${r.id}" ${on ? "checked" : ""} aria-label="${esc(r.name)}"><span></span></label></div>
          <p class="rule-what">${esc(r.what)}</p><p class="rule-why">${esc(r.why)}</p>
          ${hasParams ? `<button class="link" data-act="rule-open" data-r="${r.id}" aria-expanded="${open}">${open ? "Hide settings" : "Settings"}</button>${open ? `<div class="params">${r.id === 1 ? outcomeTable() : ""}${r.params.map(param).join("")}</div>` : ""}` : ""}
        </article>`;
      }).join("")}</div></section>`).join("")}`;
  }
  function outcomeTable() {
    const o = S.cfg.outcomes;
    const keepNote = "Keep · touched, unless the call note shows they spoke";
    const rows = [["meetingBooked", "Finish · Live"], ["infoRequested", "Finish · Live"], ["callBack", "Finish · Live"], ["pendingReview", "Finish · Live"], ["notInterested", "Finish · Closed"], ["doNotContact", "Finish · Closed"],
      ["wrongNumber", keepNote], ["gatekeeper", keepNote], ["leftVoicemail", keepNote], ["noAnswer", keepNote]];
    return `<table class="mini outcomes"><thead><tr><th>Apollo outcome</th><th>What happens</th></tr></thead><tbody>${rows.map(([k, v]) => `<tr><td>${esc(S.cfg.outcomeLabels[o[k]] || k)}</td><td>${esc(v)}</td></tr>`).join("")}<tr><td>No disposition</td><td>Decided by the call note and duration (rule 2)</td></tr></tbody></table>`;
  }
  function param(key) {
    const c = S.cfg;
    const list = (id, k, label, val, hint) => `<label class="field"><span>${label}</span><textarea id="${id}" class="input" rows="2" data-act="set-list" data-k="${k}">${esc((val || []).join(", "))}</textarea>${hint ? `<small class="muted">${hint}</small>` : ""}</label>`;
    switch (key) {
      case "wrongNumber": return `<div class="field"><span>Wrong Number goes to</span><div class="seg">${["review", "remove"].map((v) => `<button class="seg-btn ${c.wrongNumber === v ? "on" : ""}" data-act="set-str" data-k="wrongNumber" data-v="${v}">${v === "review" ? "Review" : "Remove"}</button>`).join("")}</div></div>`;
      case "longCallSec": return `<label class="field narrow"><span>Counts as a conversation at</span><span class="with-unit"><input id="p-long" class="input" type="number" min="1" data-act="set-num" data-k="longCallSec" value="${esc(c.longCallSec)}"><em>seconds</em></span></label>`;
      case "inferredFinish": return `<label class="field"><span>When only a summary reading or a no-note call says they were reached</span><select class="input" data-act="set-sel" data-k="inferredFinish">${[["review", "Send to Review to check (recommended)"], ["finish", "Finish them"]].map(([v, l]) => `<option value="${v}" ${(c.inferredFinish || "review") === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>`;
      case "midCallSec": return `<label class="field narrow"><span>Or, with no note, at</span><span class="with-unit"><input id="p-mid" class="input" type="number" min="1" data-act="set-num" data-k="midCallSec" value="${esc(c.midCallSec)}"><em>seconds</em></span></label>`;
      case "extraMailboxes": return list("p-boxes", "extraMailboxes", "Other Outlook mailboxes to search besides yours", c.extraMailboxes, "Comma-separated. You need delegated access to each one.");
      case "calendarMonths": return `<label class="field narrow"><span>Look back in your calendar</span><span class="with-unit"><input id="p-cal" class="input" type="number" min="1" max="60" data-act="set-num" data-k="calendarMonths" value="${esc(c.calendarMonths)}"><em>months</em></span></label>`;
      case "removeStages": return `<div class="field"><span>Stages that remove someone</span><div class="chips">${Object.entries(c.allStages || {}).map(([id, name]) => `<button class="chip-t ${c.removeStages[id] ? "on" : ""}" data-act="stage-toggle" data-id="${esc(id)}" aria-pressed="${!!c.removeStages[id]}">${c.removeStages[id] ? icon("check") : ""}${esc(name)}</button>`).join("")}</div><small class="muted">Highlighted stages remove. The rest are fine to sequence.</small></div>`;
      case "contactEndReasons": return list("p-end", "contactEndReasons", "End reasons that mean contact was made", c.contactEndReasons, "Matched as text inside Apollo's end reason.");
      case "callSequences": return `<div class="field"><span>Live call sequences</span>${["dynamics", "m365"].map((prod) => `<div class="sub">${prod === "dynamics" ? "Dynamics 365" : "M365 / Azure"}: ${(c.callSequences[prod] || []).length ? esc(c.callSequences[prod].map(seqName).join(", ")) : "none picked"}</div>`).join("")}<button class="link" data-act="view" data-v="settings">Pick them in Settings</button></div>`;
      case "titlePriority": return list("p-titles", "titlePriority", "Title priority, first match wins", c.titlePriority);
      case "keywords": return list("p-kd", "keywords.dynamics", "Dynamics 365 keywords", c.keywords.dynamics, "Short codes like NAV, GP or AX only count in capitals.") + list("p-km", "keywords.m365", "M365 / Azure keywords", c.keywords.m365);
      case "freeDomains": return list("p-free", "freeDomains", "Free email domains, never used to link people to a company", c.freeDomains);
      default: return "";
    }
  }

  // ----- Settings -----
  // ----- Documentation -----
  // Rules, sources, buckets and phases are read live from the code, so this page can't drift from what runs.
  const CHANGELOG = [
    ["v40", "Dec 8, 2026", ["Generator: with no Dynamics angle picked, Dynamics wording is also taken out of the copied starting prompt (system and user), not just ruled out for the AI. \"Microsoft Platforms such as Microsoft Dynamics\" becomes \"Microsoft Platforms\", and other mentions become \"Microsoft systems and platforms\". A note on the generated version says how many places changed.", "Generator: Push to Apollo… on the generated version. Pick the sequence and email step, then Push and replace (choose the variant; shows what's in Apollo now against this version) or Push as new variant (adds B or C next to the existing ones, Apollo allows 3 per step, with an option to hold it as To be reviewed in Apollo). A confirm tick names the exact target. Pushing is switched off for now: the push is planned and saved to the Generation audit as Push prepared, not sent, and nothing is written to Apollo."]],
    ["v39", "Dec 8, 2026", ["Generator: Dynamics is only named when a Dynamics angle is picked. With Microsoft partner, M365 ongoing support or any other non-Dynamics angle, the prompt tells the AI not to mention Dynamics or Business Central by name, even if the starting prompt does, and to speak to systems and platforms in general terms. The Microsoft partner angle no longer lists Dynamics.", "Generator: Touchpoint under Tune. Pick First, Second, Third or Final (or As is) and the prompt tells Apollo's AI where the email sits in the sequence, since it can't see the earlier emails: no \"following up\" on a first email, a light nod and a new angle on a follow up, and a brief, gracious last email that is never called a last email. It shows in the rules panel and the Generation audit."]],
    ["v38", "Dec 8, 2026", ["Generator: a small i on every part of the build (Start from, Aim it at, Tune, Subject, Anything else, the user prompt builder, Generated version, the rules panel and the audit) with a short explanation and a high level example. Next to From, Length and How it closes, it shows what each option means, with an example close for each, including the word range for Short (50 to 70), Standard (70 to 90) and As is (the starting prompt's own limit). Hovering an option also shows the exact rule it adds."]],
    ["v37", "Dec 8, 2026", ["Generator: How it closes is a choice under Tune: Open statement, Statement + question, Question (the default), Soft offer, or Propose a call. The rules panel shows the exact wording each one adds.", "Generator: Length is defined in words. Short is 50 to 70 words in two short paragraphs, Standard is 70 to 90 words in three, and both replace any word count the starting prompt sets. As is keeps the starting prompt's own limit and shows it, read from the prompt itself."]],
    ["v36", "Dec 8, 2026", ["Generator: Copy system prompt and Copy full user prompt buttons on the generated version, alongside Copy all.", "Generator: the generated version now shows read only. Edit opens edit mode: the subject and system prompt as text, and the user prompt by paragraph (edit, swap, remove, add) or as one block. Hand edits are what Copy and Save as draft use, and what the Generation audit records. Changing the angle or Tune doesn't overwrite them; Rebuild from settings drops them."]],
    ["v35", "Dec 8, 2026", ["Generator: a Generation audit under the Generator. Every time a version is saved as a draft or copied, an entry is kept with the date and time, who made it, what it was aimed at (each angle and its wording at the time), the starting prompt, the Tune settings, the subject, and the exact system and user prompts. Filter by what it was aimed at. Entries can't be edited or deleted."]],
    ["v79", "Dec 23, 2026", ["Rules: on a call logged No answer, Left voicemail or Gatekeeper, what we said or plan (the message offered pricing, Jack will send pricing) and what the gatekeeper said next (She said Mark handles IT) no longer count as the prospect engaging. An open Apollo deal's expected close date is no longer read as Closed. A colleague at Review + Email no longer makes the company engaged. A Switchboard room marked inactive, or a stage saying won't, no longer makes the company a client. People already finished or out of the sequence no longer make someone a duplicate or the one to skip at their company. The last call disposition says when some outcomes have no date, and reason dates use local time like the date lines.", "Sources: Outlook and Teams search each company domain once, then every address there on another domain (a personal email, or a second company domain) by exact sender, so their mail and messages count. Someone with a personal email and no company name still gets Outlook, Teams and the calendar checked. The storage agent leaves the open check alone and reads each saved check fresh, so a Check live status read is never deleted. A recheck reads HubSpot only for people it still has to check. Sequence names match products by whole word, so Enterprise is no longer read as Dynamics.", "Writes are safer: Apply, Re-add and Skip steps save who was written, with the check and in History, after every batch, and the page asks before closing mid-write. Another check can't be opened while Apply writes. Every finished or removed person stays in the saved log, however long it grows. Skip steps Remove needs the delete tick, and a task with no Apollo contact is reported instead of dropped. Re-add reports anyone Apollo skipped, offers someone again after a second removal, and Move works for anyone already out here. Apollo gets the same finish reason History shows.", "Sequence Generator: a Touch picked on a close out swaps its last email lines for that step; Open statement, Soft offer and Propose a call reach the user prompt and every later step left on As step 1; a step with its own Timing drops the new year wording; long sequences never repeat an assumption; From set to Both keeps each rep's voice; banned words from rule 13 and the house list are caught; a new A/B variant listed first no longer resets the others in the Prompt library.", "Follow-ups: a Sent, a draft or an Outlook draft made while calls are pulling or emails are being checked is kept. A draft left in Outlook never counts as sent. A failed save says so, with Retry save. Dates & details are read from the email that went out, quotes must match whole words (3 or more), and a read that comes back empty keeps the details already there. Outlook with only Mail.ReadWrite shows Healthy.", "Review fixes: a prospect's own words after a voicemail, a transfer or a call back still count, Switchboard rooms that start with Active count as clients, sequence names like Dynamics365 or D365Sales read as Dynamics, Bring back waits while another write runs, and a bounce notice saved in an older check no longer makes the company engaged."]],
    ["v78", "Dec 23, 2026", ["A guess never finishes a good lead: when the only reason to finish someone is a reading of a call summary, or a no-note call of middling length, they go to Review marked Check before finishing. Settings, rule 2, can switch this back to finishing them. A colleague's summary reading spreads to the company the same way.", "Call summaries that say something did not happen are no longer read as contact: No conversation with the prospect occurred, No meeting was booked, a call cut off before any conversation, someone other than the prospect picking up. Wrong number never finishes anyone, whatever the summary says.", "Bounce notices, address verifications and no-reply senders are never counted as someone writing to us.", "Recheck finished: the Finished or out list reruns today's rules over everyone this tool finished. Each row says Holds up, Check (it rests on a summary reading) or Wouldn't finish today, with the evidence date. Only ones to recheck and Newest evidence first narrow it, and Pick all to recheck feeds Bring back."]],
    ["v77", "Dec 23, 2026", ["Bring back to active: in the Finished or out list, pick anyone finished or taken out (by you here, or already in Apollo before the check) and bring them back into this sequence as active. Each person's panel has the same button. A confirm screen lists exactly who, and nothing is written until you tick that they go back in at step 1 from their original mailbox. Opt-outs, bounces and anyone with no mailbox on record can't be picked, and the row says why. Anyone who was in the check goes back to Review; History records each one.", "The Finished or out list shows the finished date, Apollo's reason and when each person was last contacted (with what it was, like a call or a meeting, when known)."]],
    ["v76", "Dec 23, 2026", ["Faster checks: HubSpot contacts are looked up 100 to a search instead of one search per person, and Teams is searched once per company domain instead of once per person (a personal domain like gmail is still searched person by person). Teams also stops queuing behind Outlook mail and calendar. In a timed test a 600-person check went from about 18 minutes to about 4. If a HubSpot batch fails, each person is searched on their own as before."]],
    ["v75", "Dec 22, 2026", ["Apply saves your choices (who was finished) before it writes History, so a reload right after Apply keeps them; History never lists the same write twice.", "Download the build: the Whole build zip is now every project file, 1:1 with the repo, including the Follow-ups bundle, so it rebuilds and passes its tests as unzipped. START-HERE.md covers every workflow, source, tool and rule, read from the live code, plus the exact capabilities to publish with.", "Sequence Generator polish: on a later step the header chips show that step's own settings; the left side reads Tune the first email and hides the single-email A/B pair; step settings read As step 1 (…); Tone and Delivery sit side by side; benchmarks list what to look at first, with the met ones folded, and a passing check no longer shows a failure note.", "The Sequence builder (beta) tab is gone: build sequences in the Sequence Generator with Make it a sequence. Its saved drafts stay stored and untouched.", "Saved references in the Generator: Start from and the paragraph picker both list a Saved references group. The first is the close out that covers ongoing Microsoft support and platforms like Dynamics.", "Compare on each step's A/B/C bar: A, B and C side by side, each with its tone (and who it suits), how it sounds, its delivery, how much of A it keeps, and every sentence that differs from A in the user and system prompts.", "Fold any section: a small arrow on each card, each Generator setup section and each prompt box hides or shows it. Prompt boxes can be resized by dragging their corner. The Generator's two columns have a handle between them to drag either side wider (double click resets, arrow keys work too). All of this is remembered in this browser."]],
    ["v74", "Dec 22, 2026", ["Sequence benchmarks check each step against its own Close and Touch: a step set to end on a statement, soft offer or call is checked for that, not for a question, and a step set to Close out is checked as one wherever it sits.", "Sequence Generator: every step can have A/B/C tests. A is the step as built. + B test and + C test make versions with the same outline (format, merge fields, rules, area, touch and timing) delivered another way: Observation first, Short and direct, Value first, Similar companies or Personal note. Each changes the same few spots, a Delivery line in the system prompt, a delivery sentence after the opening, how the Mention line, assumption and close are phrased, and writing rule (4), and keeps at least 75% of A (checked on every version, 87% to 97% across every starting prompt).", "Tone for the persona: Warm and friendly, Direct and brief, Consultative, Casual peer, Polished and formal or Technical and specific, per step and per version. It is one Tone line in the system prompt that replaces the voice set above it.", "Copy for Apollo lists each step's B and C under it, to paste in as that step's A/B variants. Save sequence saves every version, and they come back when the sequence is reopened."]],
    ["v73", "Dec 22, 2026", ["Sequence Generator: every step has its own settings. Aimed at takes one or more areas as chips you add and remove (an area the first email already covers narrows the step to it; a new one leads the step and ties back). From (and so the voice), Touch, Timing, Length and Close can each be changed per step, or left as the first email's. Use the first email's settings puts a step back.", "Steps can be moved earlier or later, and a sequence can run as long as you like, for example a 12 step campaign across different service areas. Later steps vary how they open so no two in a row start the same way.", "A step's settings and areas are saved with its draft and come back when the sequence is opened from the Prompt library."]],
    ["v72", "Dec 22, 2026", ["The Generator is now the Sequence Generator. Build the first email, then Make it a sequence: the follow ups and the close out are built from it as tabs on the right, each with its own touchpoint. Every step keeps the first email's format. A follow up opens with \"not sure if you saw my last email\" (later \"tried you a couple of times\"), says it follows the earlier emails, makes a new point and asks a new question. The close out says you don't want to be a pest, keeps it brief, ends on a statement with no question, and its rules say so.", "Each step can take its own angle (for example licensing on step 3), which ties back to the first email's area, plus an optional line on what that email says. Add or remove steps and edit any step by hand. Copy for Apollo lists every step with a System prompt and a User prompt button, each copied on its own and ticked once done. Save sequence saves every step as a draft, in order. Nothing is sent to Apollo.", "Benchmarks on every build: what the prompt must include (same paragraphs, merge fields and rules, one focus sentence naming the area, nothing pitching another area, timing and touchpoint in their own lines, the sender, no banned words or dashes, the close) and, for a sequence, what connects the steps. 22,800 single-email builds and 1,520 sequences pass them all (npm test runs scripts/benchmark.js).", "The Generator scrolls with the page. Only the output's title and actions stay in view, and the prompts come before the checks.", "Prompt library and Generator work together. Saving stays in the Generator and says where it was filed, with Open in Prompt library. A saved sequence shows in the library as one group, step by step. Any draft or saved sequence has Open in Sequence Generator, which brings back its angle, settings and every step; Save changes then updates those same drafts (Save as new keeps them and adds new ones). Changing an angle or setting rebuilds from where it started. Steps removed from a saved sequence are archived, never deleted. Live prompts have Open in Sequence Generator too.", "New year timing always reads going into the new year, in the user and system prompts of every step, because a sequence sends over several weeks. Older wording (the year wrapping up, a new one starting) is rewritten when a prompt is opened or built on.", "Each later step's system prompt gets its own touchpoint line, even when the first email's has none, and names the step's own angle. The close out's system prompt ends on a statement with no question."]],
    ["v71", "Dec 21, 2026", ["Generator: the user prompt keeps your format exactly. Every paragraph stays in its order, with the merge fields, rules and output line untouched, and there is no angle line or added paragraph on a live Wired CIO prompt. Aiming at an area rewrites only the wording that names it: the focus sentence, the end of your Mention line, the second paragraph's assumption, and the End with question, written the way your live sequences word them.", "Timing goes into those same lines. With New year, the focus sentence ends going into the new year, the Mention line says that with the year wrapping up and a new one starting you thought it was worth following up again, and the closing question asks about the area going into the new year.", "A Touchpoint rewords your sentence about the call attempts and names whoever is sending. Leftover angle lines from older versions are cleaned out of a saved draft used as a starting prompt."]],
    ["v70", "Dec 21, 2026", ["Generator: Dynamics 365 partner (project to ongoing support) is one angle that covers both sides in one email: Dynamics as a new project, or the training and ongoing support after go live, with one partner throughout. Its closing question asks whether a Dynamics partner for a new project, or for support and training after go live, is something they're looking at.", "Generator: two new Dynamics angles. Dynamics 365 ongoing support is the ongoing Dynamics partner, for companies already on Dynamics or Business Central with nobody on hand for fixes, changes and updates. Dynamics 365 implementation is the project side, for companies choosing or planning Dynamics who need a partner to plan and run it. Both work with the area focus, Timing, Touchpoint and mock drafts, and close by asking whether that kind of partner is something they're looking at.", "A first email without Timing now says why you're writing, without the banned phrase reaching out. Seat wording only counts as licensing when it's about license seats."]],
    ["v69", "Dec 21, 2026", ["Generator: Timing and Touchpoint now build the email's whole flow, for any area you aim at. With New year it opens by acknowledging the year wrapping up and the new one starting as the reason you're writing (getting back in touch, or introducing yourself on a first email), the second paragraph takes one problem from the area that fits the person and how Wired CIO helps, and it closes by asking whether that area is something they're looking at for the new year. The starting prompt's own Open with, second paragraph and End with lines step aside; who you are, the merge fields and its rules stay. How it's built shows the flow.", "Test with mock drafts: Claude writes three sample emails from the generated prompt the way Apollo's AI would, for made-up contacts, and scores each one against how the prompt was built (greeting, intro, timing, the area, nothing off-area, the closing question, word count, dashes, banned words, no signature, no links), with a rating out of 10. Compare with the starting prompt runs the same contacts and checks on the prompt as it is in Apollo. Nothing is saved or sent.", "The Focus check now warns when the starting prompt's system and user prompts set different word limits, and Length overrides both.", "Closing questions no longer assume what the person uses today, a value line never becomes a list of three, and with two angles the email stays on one."]],
    ["v68", "Dec 18, 2026", ["Follow-ups: the Transcript box now sits at the top of the draft, with Open recording beside it. Open the recording, copy its transcript, paste it in, and the follow-up is written from it right away, no button needed. A pasted transcript is used ahead of anything pulled from Trellus. Pasted notes wait for Draft.", "Follow-ups: sort by call date. Click the Call column header to flip between newest first and oldest first, or use Sort next to List and Board, which works in both. Your choice is remembered."]],
    ["v67", "Dec 18, 2026", ["Generator: aiming at an area now builds the whole prompt for that area. A Topic block leads the system prompt, the user prompt opens with who it's for, the problem to assume, the value and the question for that area, and sentences of the starting prompt that pitch a different area come out. Its voice, format, rules and merge fields stay. A fixed template's copy-word-for-word instructions come out too, so Apollo's AI writes fresh for the area.", "A Focus check on the generated version lists every sentence taken out, with Keep every sentence of the starting prompt to put them back.", "Licensing review and CSP are kept apart: a licensing review version drops billing and reseller pitch, a CSP version keeps it. Microsoft partner stays the one-partner story, and Ongoing support, Dynamics and each area read as plain topics.", "New year is now the reason for reaching out, tied to each area's own value, still never a deadline or pressure. First touch introduces you and Wired CIO in the first sentence.", "One draft per angle: with several angles picked, save one separate draft for each, every one fully aimed at its own area with the same settings."]],
    ["v66", "Dec 17, 2026", ["Follow-ups are written as the rep who made the call: Jack's calls as Jack, Carly's as Carly. When Apollo leaves the caller's name blank, it's read from the call's rep, so a call never falls back to whoever is signed in. The draft shows \"Written as Carly, who made this call\". A call with no rep, like a pasted Trellus link, has a pick for who it's from.", "When it's someone else's call, the draft says Create Outlook draft saves it in your own Outlook, and Copy body sends it from theirs.", "Fixed: Draft could fail with \"Claude didn't return a draft\". Since v62, pulling a call's transcript also started Claude reading its dates and details, and two Claude calls at once get refused. Claude calls now take turns, a draft goes first, and a busy refusal is tried once more."]],
    ["v65", "Dec 17, 2026", ["Generator: a Timing setting under Tune frames the email around when it lands: New year (going into the new year), New quarter, Budget planning, or your own wording. It is worked in once, naturally, never as a deadline or pressure. Timing can also be the one thing an A/B pair changes.", "Start from now also lists Apollo sequences that aren't in the Prompt library yet, including ones that aren't live. Picking one reads it from Apollo (read only), adds it to the library and starts from its first email prompt, or starts blank if its steps have no prompt yet, with drafts saved under that sequence. Opening the Generator re-reads your sequence list when it's over 5 minutes old."]],
    ["v64", "Dec 17, 2026", ["Past checks can be handled in bulk. Tick the checks you want (or Select all), then Archive, Restore or Delete just those. With nothing ticked, the buttons act on every check: Archive all, Restore all, Delete all. A running check is never included.", "Delete for several checks asks you to tick a confirm box first, removes each check completely before the next, shows progress, can be stopped, and lists any check that couldn't finish. History of changes you applied is kept."]],
    ["v63", "Dec 17, 2026", ["Saved checks take far less space. Each check is stored compressed, and a storage agent compresses older checks and clears leftover pieces on its own. Its status and log sit at the top of Past checks, with Stop and Compress now.", "Delete, Archive, Restore and Open now finish even when storage is busy: each retries instead of quietly giving up. Delete shows its progress, and if any piece can't be removed yet the check stays listed and tells you to press Delete again, so nothing is left behind unseen. Archive and Restore confirm when they're done.", "Stop stops a check within a second or two, and Resume carries on from where it stopped.", "Checks run faster without skipping a step: up to six people are looked up at once, the sequence's contact list and calendar reads are reused for 20 minutes, and before Review an audit checks again anyone or any company with no result."]],
    ["v62", "Dec 16, 2026", ["Said I'd follow up fills itself in: one hour after the call ended, the same day. You can still change the date and time, and it shows Overdue once that time passes.", "Once a follow-up is sent, Next follow-up is set from the latest date agreed on the call, in your email or in their reply. Their Outlook replies are now read too. A date you set by hand is never replaced.", "A Dates & details column lists the important dates and facts from the call and the emails, each with the exact words it came from. Anything not found word for word in a source is dropped."]],
    ["v61", "Dec 15, 2026", ["Follow-ups is one view now. Step 1 Pick the calls is unchanged. Step 2 has two tabs, Owe an email and Follow-up completed, and a List or Board layout of the same people.", "Each call shows the contact's name, title and company; when the call was, its disposition and the rep; any earlier email from Outlook or Apollo; a date for when you said you'd follow up (shown Due once it passes); and the call's Trellus link, with a box to paste one when the call has none. Draft, Recording and Sent stay as they were.", "Every sent follow-up is kept in Follow-up history, searchable by name, company or subject, with the opening lines of the email and Open in Outlook to see the sent message."]],
    ["v60", "Dec 15, 2026", ["New Follow-ups tab under Calls: the Call Follow-ups tool, built in. Pick a rep, dispositions and dates, pull the calls from Apollo, and Draft writes the follow-up email from the full Trellus transcript (never the summary in the Apollo call note). Create Outlook draft saves a draft in your Outlook on a click; nothing is ever sent from here. A Board tracks who was emailed, and a Connections panel checks Apollo, Outlook and Trellus with the fix for anything broken.", "Follow-up statuses, drafts and the edited prompt are saved privately to you, apart from your checks. Ones saved in the separate Call Follow-ups page don't carry over."]],
    ["v59", "Dec 15, 2026", ["Review has a Why and Date bar above the list. Why: pick one or more reasons (what put them in this bucket, like Call outcome: Not interested or Deal: Closed lost, and any call dispositions logged on them, like Wrong number) and show only those people or hide them. Each reason shows how many people in the bucket have it.", "Date: filter on Last touch or on the Why date, by Last 7, 30 or 90 days, this month, last month, a month you pick, or custom dates, and show only that range or hide it. The old Last touch from / to fields moved here."]],
    ["v58", "Dec 11, 2026", ["PSA is no longer a source. Checks stop asking it about each company, it leaves the Sources list, and its connector permission is dropped. Past checks still show any PSA findings they recorded."]],
    ["v57", "Dec 11, 2026", ["Deals from HubSpot, Switchboard and Apollo now say whether they are Open or Closed (won or lost) and when: the close date for a closed deal, the date it opened for an open one. HubSpot's expected close date on an open deal is never shown as a close. HubSpot companies and contacts with deals now have each deal read instead of only counted. Buckets are unchanged; you decide from the status."]],
    ["v56", "Dec 11, 2026", ["Renamed Sequence Control (was Sequence Hygiene). Same link, same data; new Apollo stop reasons say Sequence Control."]],
    ["v55", "Dec 11, 2026", ["Sequence builder is simpler: one column in three numbered stages (What it's about, Steps, Check & prepare). Each step is one line (day, type, touchpoint and subject or note, wait). Click a step to edit it; only one opens at a time. From, Length, Close and the starting prompt fold under one line, saved drafts open from a dropdown, and ready-made shapes and copying a live sequence share one Start steps from menu."]],
    ["v54", "Dec 11, 2026", ["Sequence builder (beta), under Prompts: pick one or more areas (for example CSP transfer & billing plus M365 licensing review), a step shape (emails, calls and LinkedIn; email only; call led; or copy the steps and waits of a live sequence), and every email step gets its own prompt for its place in the sequence (first, second, third or final touchpoint). Edit any step's prompt by hand, add, move or remove steps with undo, and save it as a sequence draft.", "Create in Apollo is built but switched off in this beta. Prepare for Apollo checks the exact sequence Apollo would get (always switched off, nobody enrolled, LinkedIn notes within 300 characters), asks for a confirm tick and logs it to the Generation audit as Sequence prepared, not sent. Nothing reaches Apollo."]],
    ["v53", "Dec 11, 2026", ["Apollo credits: a second lock. Besides refusing every known credit tool, Apollo calls are now limited to the free tools this page lists, so a new credit tool can't slip through. If Apollo ever reports a credit spent anyway, every Apollo read stops for that check and a banner says which tool.", "Fewer Apollo calls: the duplicate-record lookup (same email, second Apollo record) is skipped when that person had none in the last 7 days. Anyone who has ever had a duplicate is looked up every time.", "Measured: a first check uses one Apollo call per person, one more per person with activity, and about 20 shared reads. Checking the same sequence again within the hour uses about 4."]],
    ["v52", "Dec 11, 2026", ["Review is calmer: bucket cards and status pills are neutral, with colour only as a small marker. Finish is solid dark and Keep is outlined, so the two read apart at a glance.", "Take out is now Finish everywhere (the per-person button, the bulk choice, Apply and Skip steps). Remove still means deleting the enrollment.", "Finish all N shown sets Finish for everyone listed in the bucket or filter you're on. Nothing is written until you Apply.", "Each row shows the person's most recent call disposition (No answer included) with its date, under their status.", "When the date behind Why isn't the last touch, Last touch says so: the Why date and how many days before or after."]],
    ["v51", "Dec 11, 2026", ["Generator A/B pair: make a version B that changes one setting from A (angle, From, Touchpoint, Length, close or subject). See A, B, or A vs B, copy-check both, and save them as two linked drafts. The audit keeps both.", "Edit the generated prompt whole or section by section: every part of the starting prompt and every line of the focus block is its own box, editable or removable. Works on A and on B.", "Length takes a custom word range, e.g. 40 to 60 words.", "Subject is folded into one line until you open it. Anything else for the AI is gone; edit the prompt itself instead.", "How it's built and the rules starts collapsed.", "Refresh from Apollo beside Start from re-reads your sequences and their prompts (read only, 0 credits).", "The left menu collapses to icons («) for a wider page, and remembers it.", "Licensing angles: M365 licensing review is filled out, and CSP transfer & billing is new."]],
    ["v50", "Dec 11, 2026", ["Generator easier to read and work from: the generated version gets more of the width, and its header stays at the top while you scroll, with what it's aimed at, From, Touch, Length and Close as chips and the actions in one row.", "System and user prompts read in normal type, wrapped, instead of code type.", "Setup steps are split into clear sections, angle cards are tighter (hover one for the full audience), and Tune lines each option up as a labelled row.", "Layout only: every option, button and rule works as before."]],
    ["v49", "Dec 10, 2026", ["Faster between sequences: a check opens with all its saved parts read at once, stays in memory once opened (switching back is instant), and the other checks in a group load quietly in the background. Opening shows \"Opening…\" right away instead of the old check.", "The next sequence (queued, or picked together) now checks in the background as soon as the current one finishes, while you review. Review shows its progress, then a Next sequence button when it's done. It never replaces the check you're on.", "A check that read Apollo before you applied changes in another one says so, with Check live status (0 credits) to bring it up to date.", "Why shows the date of each finding and how long ago (the call, email, meeting or deal date, or when they were added to the other sequence). Undated findings, like an Apollo stage or email status, describe the person as of the check.", "Wrong number never finishes anyone: it counts as a touch, like a voicemail. The Remove / Review setting for it is gone.", "The take-out bucket is now called Finish, since finishing is what it does. Remove still means deleting the enrollment."]],
    ["v48", "Dec 10, 2026", ["Both products: each product's live call sequences are now worked out on their own (picked in Settings, else found automatically) and combined. Before, picking call sequences for one product in Settings hid the other product's automatic ones. Run a check lists the call sequences for each product when both are set."]],
    ["v47", "Dec 10, 2026", ["Product can be Dynamics 365, M365 / Azure, or both, ticked per sequence on Run a check (also per sequence in Pick several). With both, notes about either product fit (rule 17), and the live call sequences for both products count (rules 13 and 14). The choice is remembered per sequence. It can be changed on Review for a check already run: everyone is sorted again from what was already read, and any newly added live call sequence is read first (free, 0 credits). A name that mentions both, like M365//Dynamics, starts as both."]],
    ["v46", "Dec 10, 2026", ["Run a check: Pick several lets you tick more than one sequence and check them all in one go. Each sequence still gets its own full check, run one after another without waiting for a click. You see an estimate of how many people that is, and how long Apollo's hourly limit makes it take. Review then has a tab per sequence with its own Remove, Review, Keep and Conflicts counts, plus the totals across all of them. You apply each sequence on its own."]],
    ["v45", "Dec 9, 2026", ["Run a check: Who to check can be Everyone or Last batch added. Last batch added reads the sequence from Apollo (free, 0 credits), groups people by when they were added (anyone added within 30 minutes of the next counts as one batch) and shows the newest batch: how many were added, when, by whom, and how many are still active or paused. Yes checks only that batch; No shows the batch before it. Works with the step filter and the queue."]],
    ["v44", "Dec 9, 2026", ["Checks now read two more sources for every company. PSA: a company with a PSA account that isn't a prospect counts as a client. Teams: a chat message from anyone at the company counts as contact, the same as an Outlook email. The not-read list is renamed \"Not read on this run\" and lists only real gaps: Trellus is read through Apollo call notes, so it is no longer listed. Read only, 0 credits."]],
    ["v43", "Dec 8, 2026", ["Prompt library: ↻ Refresh all from Apollo now re-reads your sequence list first, so a sequence you just made in Apollo shows up, then every library sequence's live prompts. Each sequence has ↻ Refresh this sequence, and opening a sequence re-reads it from Apollo automatically when it wasn't read in the last 5 minutes, so its steps and prompts are what's live now. Refresh all covers every library sequence, including ones outside the current Show view. Any Apollo sequence with email steps that isn't in the library is listed with Add to library (reads its prompts right away) or Not this one. Read only, 0 credits."]],
    ["v42", "Dec 8, 2026", ["Checks: anyone with the Apollo Follow Up stage or a logged call disposition (anything except No answer) is highlighted, with a tag for the stage and each disposition (×count when logged more than once). Each bucket shows how many, and a Follow up or disposition button and filter show only them. Highlight only: it changes no bucket or rule."]],
    ["v41", "Dec 8, 2026", ["Generator: From now changes the whole prompt. Picking Jack, Carly or Both swaps the starting prompt's own name (\"I, Carly\", \"introduce yourself as Carly\") and its him/her in the system and user prompt, so a Carly prompt built for Jack reads as Jack. Both uses {{sender_first_name}} and they/them."]],
    ["v34", "Dec 8, 2026", ["Generator: never states Jack's or Carly's title or position (it is in the signature), and never ends with a signature, sign off name or the sender's name. Both are now always-on writing rules, and the sender lines no longer carry a title."]],
    ["v33", "Dec 8, 2026", ["Generator: the rules panel is now How it's built and the rules. It opens with the structure of the prompt, block by block in the order Apollo's AI reads it: the system prompt (starting prompt, then the focus block: sender, angle, focus rule, length, close, writing rules, your note) and the user prompt (angle line, then paragraphs), plus where the subject comes from. Each block says whether it is in this version and where it came from; skipped blocks are greyed with the reason."]],
    ["v32", "Dec 8, 2026", ["Generator: a Rules this is built on panel under Aim it at. It lists, in plain words, everything the picked angles put into the system prompt (who it is for, what they deal with, where Wired CIO gets them, the credibility line), plus the focus, sender voice, length, close and writing rules, and the words the copy check flags. It follows your picks and Tune settings live."]],
    ["v31", "Dec 8, 2026", ["Wired Solutions Outbound (Carly Only) added to the Prompt library and the Generator's Start from list: all 4 email prompts (Step 1 variants A and B, Step 2, Step 3), read from Apollo on Dec 8. Sync from Apollo now keeps it current too."]],
    ["v30", "Dec 7, 2026", ["Generator: no more scripted closing questions baked into the angles. By default the AI writes its own open question from what the email said, with no assumption about how they work today.", "Every generated prompt now tells the AI to write like a person: plain words, no dashes of any kind, no bullets, no exclamation marks, nothing that reads as AI.", "Generator: edit, swap or remove each paragraph of the user prompt right in the generated version, before saving. Swap pulls a paragraph word for word from any live prompt or draft.", "Each rep now has their own voice, built from how they actually write (their hand-written Outlook emails plus Apollo emails that got replies): Jack plain, direct and respectful, Carly warm, kind and curious. Both writes in the voice of whichever mailbox sends.", "Prompts now forbid last-attempt language (\"final attempt\", \"one more shot\") and worn phrases like juggling and running smoothly.", "Generator: pick who the email is from: Jack, Carly, or Both. Both tells Apollo's AI to use the sending mailbox's name ({{sender_first_name}}), for sequences that send from both mailboxes."]],
    ["v29", "Dec 7, 2026", ["Generator: pick several angles at once. The prompt tells Apollo's AI to lead with the one that fits each person best.", "Three broad angles for when the need isn't known yet: Dynamics 365 (any module), Microsoft partner (whole ecosystem), M365 ongoing support.", "Build the user prompt part by part: take any paragraph from another live prompt or draft word for word, then edit, reorder or remove it."]],
    ["v28", "Dec 4, 2026", ["Anyone finished or taken out, by you or already in Apollo (after Check live status), leaves REMOVE / REVIEW / KEEP / CONFLICTS and stays in one Finished or out list, marked Since check. It survives reloads and reopening the check.", "Click a name in that list to open their panel (sequences, what was written, re-add)."]],
    ["v27", "Dec 4, 2026", ["Check live status in Apollo (Review): re-reads everyone in the check from Apollo, read only and no credits, so you see who is still active or paused in this sequence and who is already finished. Filter Still in / Already out.", "Select everyone in this check: one click selects everyone across all four buckets who is still in the sequence, then Finish or Remove them together.", "Anyone Apollo already shows as finished or out is left as is on Apply: nothing is written for them.", "History and the written log say Finished in sequence or Removed from sequence instead of Apollo's raw mode."]],
    ["v26", "Dec 4, 2026", ["Taking someone out is now your choice: Finish (stops their steps, keeps history; the default) or Remove (deletes the enrollment). Set it per person, for a selection, or on Skip steps.", "Each person's panel lists every sequence they're in with where they stand: Active or Paused with the step they're on, or Finished. For each live one choose Keep active, Finish or Remove, or Keep only here.", "Apply groups writes by sequence and mode, a Remove needs a confirm tick, and it warns when someone would end up in no sequence."]],
    ["v25", "Dec 4, 2026", ["Prompt library is cards: one folder card per product line (Dynamics 365, M365 / Azure), a card per sequence with in use, drafts and archived counts.", "Each sequence has In use, Drafts and Archived tabs. Archived holds wordings Apollo used before (with dates) and drafts you put away; drafts can be archived and restored.", "Add your own folders and move a sequence between them."]],
    ["v24", "Dec 4, 2026", ["Documentation tab (this page).", "Download the build as a zip (whole, Cleaner only or Prompts only) to open in a new Claude Code session."]],
    ["v23", "Dec 4, 2026", ["Past checks collapse, and checks can be archived (hidden, never deleted) and restored.", "Review lists people Apollo had already finished, removed or failed, with Apollo's reason.", "Skip steps removals now record a reason in History."]],
    ["v22", "Dec 4, 2026", ["Run a check can be limited to chosen steps of the sequence.", "Picked steps travel with the queue and show on the check."]],
    ["v21", "Dec 2026", ["Navigation grouped into Clean sequences, Prompts and Setup.", "Prompt library rebuilt: steps in order, A/B variants, side-by-side draft editor, copy check, Used before history.", "Generator: aim any prompt at one Dynamics 365, M365 / Azure or Wired CIO service angle.", "0 Apollo credits shown on every prompt screen."]],
    ["v1 to v20", "Nov to Dec 2026", ["Sequence cleaner: snapshot, per-person and per-company checks across Apollo, HubSpot, Echo, Switchboard and Outlook.", "Remove / Review / Keep / Conflicts buckets with reasons, one-click decisions, Apply with a full list before any write.", "Skip steps, History, the check queue, Mine / Both views, Apollo hourly-limit handling with automatic rechecks."]],
  ];
  const EFFECT_LABEL = { remove: "Removes", review: "Flags for review", conflict: "Conflict", touch: "Counts as a touch" };
  // ---- Download the build (zip of the embedded source) ----
  let SOURCE = null;
  function sourceBundle() {
    if (SOURCE) return SOURCE;
    try { const el = document.getElementById("sh-source"); SOURCE = el ? JSON.parse(el.textContent) : []; } catch { SOURCE = []; }
    return SOURCE;
  }
  // How a finish is protected (v76 to v79). Shown on the Documentation tab and in START-HERE.md.
  const DOC_FINISH = [
    ["A guess never finishes a lead", "When the only reason to finish someone is a reading of a call summary, a 2 to 4 minute call with no note, or a colleague's summary, they go to Review marked Check before finishing. Settings, rule 2, can switch this back to finishing them."],
    ["What a summary can't count as", "Notes that say something did not happen (No conversation occurred, No meeting was booked), our own voicemail offer, and a gatekeeper's words. A real conversation after a transfer or a call back still counts."],
    ["Never contact", "Wrong number, bounce and delivery notices, address verifications and no-reply senders, including ones saved in older checks."],
    ["Every address is read", "Outlook and Teams search each company domain once, then every address there on another domain (a personal email or a second company domain) by exact sender. Someone with only a personal email is still checked. HubSpot contacts are read 100 to a search."],
    ["Clients and deals", "A Switchboard room has to be active, a stage has to read won, and an open Apollo deal with a close date stays open."],
  ];
  const DOC_SCREENS = [
    ["Run a check", "Pick a sequence, or tick several with Pick several (each gets its own check, run back to back, with a tab per sequence in Review), or queue them one at a time. Choose the product line (Dynamics 365, M365 / Azure, or both; remembered per sequence and editable later on Review). Optionally limit it to chosen steps or to the last batch added."],
    ["Review", "Everyone sorted into Finish, Review, Keep and Conflicts with the reason and its date. Open anyone for every touchpoint. Filter by status, rule, source, step, other sequences, the Why & Date bar, and Follow up or disposition. Check live status in Apollo re-reads everyone (read only). Finished or out lists everyone already out of the sequence with the finished date, Apollo's reason and last contacted. Its Recheck column reruns today's rules over everyone this tool finished: Holds up, Check, or Wouldn't finish today, with the evidence date. Bring back puts picked people back in the sequence as active after a confirm tick."],
    ["Apply", "Writes your decisions to Apollo: take people out of this sequence (Finish keeps their history, Remove deletes the enrollment), Keep / Finish / Remove them in each of their other sequences, move or re-add them. Every write lists everyone first and asks; any Remove needs a confirm tick. Each batch is saved to History as it goes, and another check can't be opened while a write runs."],
    ["Skip steps", "A sequence's open tasks grouped by step. Complete a step that was really done, skip it, or take people out. Remove there needs the delete tick too."],
    ["History", "Every check, and everyone removed, finished, skipped, completed or re-added, with the reason and who did it."],
    ["Follow-ups", "Under Calls. Pull calls by rep, disposition and date, draft the follow-up from the full Trellus transcript, and save it as an Outlook draft on a click. Nothing is sent."],
    ["Prompt library", "The live system and user prompt on every email step of the library's sequences, in folder cards with In use, Drafts and Archived tabs. A/B variants, older wordings with dates, and drafts edited side by side with live. Refresh from Apollo is read only."],
    ["Sequence Generator", "Start from a live prompt, a draft, a saved reference or blank, aim it at one or more areas, and tune From, Touch, Timing, Length and Close. Make it a sequence builds every later step from the first, each with its own areas, settings and A/B/C tests (tone and delivery), and Compare shows how the versions differ. Copy for Apollo lists each prompt to paste one by one. Saves to the Prompt library as drafts. Nothing is sent anywhere."],
    ["Rules and Settings", "Turn rules on or off and tune them; pick sources and live call sequences."],
    ["Documentation", "This page, plus the source as zips for a new Claude Code session."],
    ["Layout", "Fold any card, Generator section or prompt box with its arrow, resize prompt boxes from their corner, drag the Generator's middle handle to widen either column, and collapse the left menu. All remembered in this browser."],
  ];
  const SHARED = /^(package\.json|README\.md|build\.js|\.gitignore|scripts\/sourceFiles\.js|src\/(config|app|shell|styles|zip)\.|test\/zip\.test\.js|test\/e2e\/run\.js)/;
  const ZIP_SETS = [
    { id: "whole", label: "Whole build", what: "Every file of the project, 1:1: every screen, the rules, Follow-ups, the tests and the build script" },
    { id: "cleaner", label: "Cleaner only", what: "Run a check, Review, Apply, Skip steps, History: rules, collector, demo data and their tests", re: /^(src\/(rules|collect|demo)\.js|test\/(rules|collect)\.test\.js|test\/e2e\/(?!prompts\.js|run\.js|docs\.js|generator-ab\.js|followups-tab\.js).*)$/ },
    { id: "prompts", label: "Prompts only", what: "Prompt library, drafts, saved references and the Sequence Generator, with their tests", re: /^(src\/(prompts|promptSeeds|references|generator|seqbuild)\.js|scripts\/benchmark\.js|test\/(prompts|generator|seqbuild)\.test\.js|test\/e2e\/(prompts|generator-ab)\.js)$/ },
  ];
  function zipFiles(id) {
    const set = ZIP_SETS.find((z) => z.id === id);
    return sourceBundle().filter((f) => !set.re || set.re.test(f.name) || SHARED.test(f.name));
  }
  function startHere(id) {
    const set = ZIP_SETS.find((z) => z.id === id);
    const files = zipFiles(id).map((f) => f.name);
    const tools = new Map();
    for (const m of [...C.MANIFEST, ...C.FOLLOWUPS_MANIFEST]) tools.set(m.server, [...new Set([...(tools.get(m.server) || []), ...m.tools])]);
    const write = /remove_or_stop|add_contact_ids|tasks_skip|tasks_complete|create_draft/;
    const groups = R.RULES.reduce((m, r) => m.set(r.group, (m.get(r.group) || []).concat(r)), new Map());
    const caps = { mcp: { servers: [...tools].map(([server, t]) => ({ server, tools: t })) }, db: {}, user: {}, downloads: true, sample: {} };
    return `# Sequence Control: start here

This zip is the source of Sequence Control (${set.label.toLowerCase()}: ${set.what.charAt(0).toLowerCase() + set.what.slice(1)}), downloaded from its Documentation tab on ${new Date().toISOString().slice(0, 10)}.
It is Jack's private tool for cleaning live Apollo sequences, keeping the prompt library for their AI emails, building new email sequences in the Sequence Generator, and drafting call follow-ups from Trellus transcripts.
${id === "whole" ? `\nIt holds every file of the project, the same set git tracks (${files.length} files plus this one), including the generated src/followups.bundle.js, so it builds as is.\n` : `\nThis is a partial zip, for reading and editing one area. It will not build on its own: build.js needs every file in src/. Download "Whole build" to rebuild.\n`}
## For the new Claude Code session

1. Read README.md first: every screen, the rules and every version's changes. Then this file's workflows below.
2. Needs Node and Playwright with Chromium. Tests: \`npm test\` (unit tests, rules, prompts, Generator benchmarks) and \`npm run e2e\` (browser, fake connectors, made-up data). Run both before any publish.
3. Build: \`npm run build\` writes dist/sequence-hygiene.html, one self-contained page.
4. Follow-ups is React + TypeScript in followups/. After changing it: \`cd followups && npm install && npm run build:embed\` rewrites src/followups.bundle.js, then \`npm run build\` here.
5. Publish by updating the existing private claude.ai Artifact (https://claude.ai/artifact/BJKUzohgPfJYEeA5XJRdJa), passing the FULL capabilities set below every time. Leaving one out silently revokes it.

## Workflows

### Clean a sequence (Run a check, Review, Apply)

${PHASES.slice(0, -1).map(([, l], i) => `${i + 1}. ${l}`).join("\n")}

Then Review sorts everyone into a bucket with the reason and its date:

${BUCKETS.map((b) => `- **${BUCKET_INFO[b].title}**: ${BUCKET_INFO[b].help}`).join("\n")}

You pick Finish or Keep per person. Apply lists every person affected and writes nothing until you confirm. Finish stops them in Apollo and keeps their history (the default). Remove deletes the enrollment and needs a confirm tick.

Apollo allows about 400 calls an hour per tool, shared across the whole account. If the limit is hit, the check still finishes into Review; waiting people are marked and rechecked on their own when it resets. A stopped check resumes where it left off.

### How a finish is protected

${DOC_FINISH.map(([k, v]) => `- **${k}**: ${v}`).join("\n")}

### Every screen

${DOC_SCREENS.map(([k, v]) => `- **${k}**: ${v}`).join("\n")}

## Sources

| Source | What it's used for | Tools |
|---|---|---|
${[...tools].map(([server, t]) => `| ${server} | ${server === "Trellus" ? "Follow-ups: the full call transcript a follow-up is drafted from." : CONNECTOR_INFO[server] ? CONNECTOR_INFO[server].what : ""} | ${t.map((x) => (write.test(x) ? `${x} (write, only after you confirm)` : x)).join(", ")} |`).join("\n")}

Checks read Trellus call summaries from Apollo call notes. Follow-ups reads the full Trellus transcript through the Trellus connector and never drafts from the summary. outlook_create_draft only saves an Outlook draft on a click; there is no send tool.
${C.ALWAYS_UNAVAILABLE.map((u) => `\nNot readable: ${u.source}. ${u.reason}`).join("")}

## Rules (${R.RULES.length})

${[...groups].map(([g, rs]) => `### ${g}\n\n${rs.map((r) => `- **${r.id}. ${r.name}** (${EFFECT_LABEL[r.effect] || r.effect}): ${r.what}`).join("\n")}`).join("\n\n")}

## Capabilities for every publish

\`\`\`json
${JSON.stringify(caps)}
\`\`\`

## Rules that never change without Jack's OK

- Never write to Apollo (stop, remove, add, skip, complete, edit prompts) without Jack's explicit OK for that exact list.
- Never call an Apollo tool that spends credits. collect.js blocks them on purpose; keep it that way.
- Push to Apollo is built in the Sequence Generator and switched off (PUSH_ENABLED = false in src/app.js). Create in Apollo is switched off too (CREATE_ENABLED = false). Turning either on needs Jack's explicit OK.
- No prospect or client data in the code or its tests. Tests use made-up data only.
- Keep it private, behind claude.ai sign-in. src/promptSeeds.js holds the live prompt wording.
- Don't run checks from a Claude session while Jack is running one in the tool: they share Apollo's hourly limit.

## Files in this zip

${["START-HERE.md", ...files].map((n) => `- ${n}`).join("\n")}
`;
  }

  function viewDocs() {
    const sec = (id, title, body) => `<section class="card doc-sec" id="doc-${id}"><h2>${esc(title)}</h2>${body}</section>`;
    const toc = [["what", "What it is"], ["screens", "Screens"], ["check", "How a check runs"], ["buckets", "Buckets"], ["finishing", "How a finish is protected"], ["rules", "Rules"], ["sources", "Sources"], ["prompts", "Prompts"], ["safety", "Safety and Apollo"], ["data", "Data and privacy"], ["notbuilt", "Not built yet"], ["build", "Download the build"], ["changes", "What's changed"]];
    const disabled = new Set(S.cfg.disabledRules || []);
    const groups = R.RULES.reduce((m, r) => m.set(r.group, (m.get(r.group) || []).concat(r)), new Map());
    const writeTools = /remove_or_stop|add_contact_ids|tasks_skip|tasks_complete/;
    return `<div class="docs">
      <nav class="card doc-toc" aria-label="On this page"><div class="eyebrow">On this page</div>${toc.map(([id, l]) => `<a href="#doc-${id}" data-act="doc-jump" data-id="doc-${id}">${esc(l)}</a>`).join("")}</nav>
      <div class="doc-body">
      ${sec("what", "What it is", `<p>Sequence Control cleans live Apollo sequences. Pick a sequence and every live contact in it, and their company, is checked against Apollo, HubSpot, Echo, Switchboard, Outlook and Teams chats. Each person lands in a bucket with the reason, you decide Finish or Keep, and nothing is written to Apollo until you confirm a list naming every person affected.</p>
        <p>It also holds the prompt library for your sequences' AI emails, the Sequence Generator that aims those prompts at a product line or Wired CIO service and builds whole email sequences from them, and Follow-ups, which drafts call follow-ups from Trellus transcripts.</p>
        <ul class="doc-facts"><li><strong>0</strong><span>Apollo credits used</span></li><li><strong>${R.RULES.length}</strong><span>rules (${R.RULES.length - disabled.size} on)</span></li><li><strong>${C.MANIFEST.length}</strong><span>connected sources</span></li><li><strong>Private</strong><span>to your claude.ai account</span></li></ul>`)}
      ${sec("screens", "Screens", `<dl class="doc-dl">${DOC_SCREENS.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`)}
      ${sec("check", "How a check runs", `<p>Apollo allows about 400 calls an hour per tool, shared across the whole account, so a check is built around that.</p><ol class="doc-ol">${PHASES.slice(0, -1).map(([, l]) => `<li>${esc(l)}</li>`).join("")}</ol>
        <p class="muted">If Apollo's hourly limit is hit, the check still finishes into Review. People still waiting are marked, and are rechecked on their own when the limit resets. A stopped check resumes where it left off. Picking steps on Run a check skips everyone else before any per-person lookup.</p>`)}
      ${sec("buckets", "Buckets", `<dl class="doc-dl">${BUCKETS.map((b) => `<dt><span class="doc-b b-${b}"></span>${esc(BUCKET_INFO[b].title)}</dt><dd>${esc(BUCKET_INFO[b].help)}</dd>`).join("")}</dl>`)}
      ${sec("finishing", "How a finish is protected", `<dl class="doc-dl">${DOC_FINISH.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`)}
      ${sec("rules", "Rules", `<p class="muted">Read live from the rules engine. Turn them on or off in <button class="link" data-act="view" data-v="rules">Rules</button>.</p>${[...groups].map(([g, rs]) => `<h3>${esc(g)}</h3><div class="table-wrap"><table class="mini doc-rules"><thead><tr><th>#</th><th>Rule</th><th>What it catches</th><th>Effect</th></tr></thead><tbody>${rs.map((r) => `<tr class="${disabled.has(r.id) ? "off" : ""}"><td class="nowrap">${esc(r.id)}</td><td><strong>${esc(r.name)}</strong>${disabled.has(r.id) ? `<div class="sub">Off</div>` : ""}</td><td>${esc(r.what)}${r.why ? `<div class="sub">${esc(r.why)}</div>` : ""}</td><td class="nowrap">${esc(EFFECT_LABEL[r.effect] || r.effect)}</td></tr>`).join("")}</tbody></table></div>`).join("")}`)}
      ${sec("sources", "Sources", `<div class="table-wrap"><table class="mini"><thead><tr><th>Source</th><th>What it's used for</th><th>Status now</th><th>Tools</th></tr></thead><tbody>${C.MANIFEST.map((m) => { const st = connState(m.server); const w = m.tools.filter((t) => writeTools.test(t)); return `<tr><td><strong>${esc(CONNECTOR_INFO[m.server].short)}</strong></td><td>${esc(CONNECTOR_INFO[m.server].what)}</td><td class="nowrap"><span class="dot d-${st.key}"></span> ${esc(st.label)}</td><td>${m.tools.length - w.length} read${w.length ? `<div class="sub">${w.length} write, only after you confirm: ${esc(w.join(", "))}</div>` : ""}</td></tr>`; }).join("")}</tbody></table></div>
        <p class="muted">Checks read Trellus call summaries from Apollo call notes. Follow-ups reads the full Trellus transcript through the Trellus connector.</p>`)}
      ${sec("prompts", "Prompts", `<p>The Prompt library shows ${(D.promptSequences || []).length} sequences (${esc((D.promptSequences || []).map((x) => x.name || x).join(", ") || "set in config")}) step by step with the live subject, system prompt and user prompt on each email step. Sync from Apollo reads them again; a changed wording never overwrites the old one, it moves to Used before with its dates.</p>
        <p><strong>Folders.</strong> Sequences sit in folder cards, Dynamics 365 and M365 / Azure by default; add a folder and move a sequence from its Folder picker. Each sequence opens to three tabs: <strong>In use</strong> (the live subject, system and user prompt per step), <strong>Drafts</strong>, and <strong>Archived</strong> (older Apollo wordings with the dates they ran, plus drafts you archived, which can be restored).</p>
        <p><strong>Drafts</strong> start from an exact copy of live. The editor shows live on the left and your draft on the right, marks what changed, checks copy against your banned and pressure words, and saves as you type.</p>
        <p><strong>Sequence Generator</strong> keeps the starting prompt's format (its paragraphs, merge fields and numbered rules) and rewrites only the parts that name the area, plus a Topic and Focus block in the system prompt. Make it a sequence builds each later email from the first: the touch, opening and close change per step, and each step can lead with its own areas. A/B/C tests keep at least 75% of the step and change its tone and delivery; Compare lists every sentence that differs. Benchmarks check every version against the house rules and each step against its own Close. Saved references (Start from) are prompts kept to build new ones from. No AI runs here: Apollo's AI writes the email from the prompt.</p>
        <p class="muted">Getting a Ready draft into Apollo is copy and paste. Nothing in Prompts writes to Apollo.</p>`)}
      ${sec("safety", "Safety and Apollo", `<ul class="doc-ul"><li><strong>Read only by default.</strong> The only writes are stop/remove, add, skip and complete, and each one lists every person and waits for your OK. Prompts and the Sequence Generator never write to Apollo.</li><li><strong>No credits.</strong> Any Apollo tool that spends credits (enrich, match, reveal, people or company search, creates, validations, agents) is blocked in code and fails if anything tries to call it.</li><li><strong>Shared hourly limit.</strong> Apollo's limit counts across your whole account. Avoid running checks from two places at once; a second tab of the same check is refused.</li><li><strong>Who did it.</strong> The name picked at the bottom left is stamped on every check and History entry. It's a label for the audit trail, not a login.</li></ul>`)}
      ${sec("data", "Data and privacy", `<ul class="doc-ul"><li>Private to your claude.ai account. Anyone else needs it shared from the page's Share menu.</li><li>Every call goes through your own claude.ai connectors. The tool holds no passwords or API keys.</li><li>Checks, decisions, drafts, angles, follow-ups and saved lookups are stored in this page's database under your account only. Layout choices (folds, box sizes, column width) stay in this browser.</li><li>The code repository holds no prospect data, and its tests use made-up data.</li></ul>`)}
      ${sec("notbuilt", "Not built yet", `<ul class="doc-ul"><li><strong>Push a prompt to Apollo.</strong> Built in the Sequence Generator and switched off. It plans the change and logs "Push prepared, not sent". Turning it on needs your OK.</li><li><strong>Replies by prompt version.</strong> Proposed: reply counts per A/B version and per dated wording.</li><li><strong>Tags on prompts.</strong> Proposed. Folders, drafts, archive and saved references are built.</li></ul>`)}
      ${sec("build", "Download the build", `<p>Download the source as a zip to open in a new Claude Code session. Unzip it into an empty folder, open that folder, and say <em>“read START-HERE.md”</em>.</p>
        <div class="doc-zips">${ZIP_SETS.map((z) => `<div class="doc-zip"><div><strong>${esc(z.label)}</strong><div class="muted">${esc(z.what)} · ${zipFiles(z.id).length} files</div></div><button class="btn${z.id === "whole" ? " primary" : ""}" data-act="zip-dl" data-v="${z.id}">${icon("download")}Download .zip</button></div>`).join("")}</div>
        <p class="muted">${sourceBundle().length ? "" : "This copy of the page has no source embedded, so the downloads are unavailable. "}Only the whole build rebuilds on its own; the Cleaner and Prompts zips are for reading and pasting one area, since the screens for both live in app.js. The zip includes the live prompt wording, so keep it private. It holds no prospect data.</p>`)}
      ${sec("changes", "What's changed", CHANGELOG.map(([v, d, items]) => `<div class="doc-ver"><div class="doc-ver-h"><strong>${esc(v)}</strong><span class="muted">${esc(d)}</span></div><ul class="doc-ul">${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`).join(""))}
      </div></div>`;
  }

  function viewSettings() {
    const c = S.cfg;
    const seqs = S.sequences ? Object.values(S.sequences).filter((s) => !s.archived).sort((a, b) => a.name.localeCompare(b.name)) : [];
    const seqPick = (prod) => S.sequences ? `<div class="checks">${seqs.map((s) => `<label class="check-row"><input type="checkbox" data-act="cs" data-prod="${prod}" data-id="${esc(s.id)}" ${(c.callSequences[prod] || []).includes(s.id) ? "checked" : ""}><span>${esc(s.name)}</span>${s.active ? "" : `<em class="muted">inactive</em>`}</label>`).join("")}</div>`
      : `<button class="btn" data-act="load-seqs" ${S.seqLoading ? "disabled" : ""}>${S.seqLoading ? "Loading…" : "Load my sequences"}</button>`;
    return `<section class="card"><div class="card-head"><div><h2>Sources</h2><p class="muted">Every call uses your own claude.ai connectors. This page holds no passwords or keys. Allow them once and choose “always” so checks never stop to ask.</p></div>
        ${S.demo ? "" : `<div class="row-gap"><button class="btn primary" data-act="allow-all">${icon("plug")}Allow all</button><button class="btn ghost" data-act="manage-perms">Manage permissions</button></div>`}</div>
        <ul class="sources">${C.MANIFEST.map((m) => { const st = connState(m.server); const info = CONNECTOR_INFO[m.server]; return `<li><span class="dot d-${st.key}"></span><div class="src-main"><strong>${esc(info.short)}</strong><span class="muted">${esc(info.what)}</span></div><div class="src-st"><span class="tag ${st.key === "ok" ? "ok" : st.key === "bad" ? "bad" : st.key === "ask" ? "warn" : ""}">${esc(st.label)}</span>${st.fix ? `<small class="muted">${esc(st.fix)}</small>` : ""}</div></li>`; }).join("")}
          <li><span class="dot d-${trellusState().key}"></span><div class="src-main"><strong>Trellus</strong><span class="muted">Read through Apollo. Trellus writes its AI summary and a recording and transcript link into each Apollo call note, and rule 2 reads that.</span></div><div class="src-st"><span class="tag">${esc(trellusState().label)}</span></div></li></ul></section>
      <section class="card"><div class="card-head"><div><h2>Live call sequences</h2><p class="muted">Used by rules 13 and 14. Anyone ever in one is out of an email-only sequence for the same product, and a colleague active in one takes their company out.</p></div></div>
        <div class="two"><div><h3 class="h-sm">Dynamics 365</h3>${seqPick("dynamics")}</div><div><h3 class="h-sm">M365 / Azure</h3>${seqPick("m365")}</div></div></section>
      <section class="card"><div class="card-head"><div><h2>Apollo limits</h2><p class="muted">Checks pause at these and resume where they stopped.</p></div></div>
        <div class="metrics">${Object.entries(c.budgets).map(([k, v]) => metric(k.replace("apollo_", "").replace(/_/g, " "), `${v.hour}/hr`)).join("")}</div></section>
      <section class="card"><div class="card-head"><div><h2>Where your data lives</h2><p class="muted">${S.persistent ? "Checks and decisions are saved in this page's private storage, visible only to you." : "This view can't save. Checks last until the page closes."} Rule settings are on the Rules page.</p></div></div></section>`;
  }

  // ---------- events ----------
  let filterTimer = null;
  function setNested(obj, path, val) { const ks = path.split("."); let o = obj; for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]]; o[ks[ks.length - 1]] = val; }
  document.addEventListener("click", async (ev) => {
    const t = ev.target.closest("[data-act]");
    if (!t || t.disabled) return;
    const act = t.dataset.act;
    if (t.tagName === "SELECT" || (t.tagName === "INPUT" && t.type !== "checkbox") || t.tagName === "TEXTAREA") return;
    switch (act) {
      case "view": S.view = t.dataset.v; S.detail = null;
        if (S.view === "history" && !S.history) { render(); await loadHistory(); render(); return; }
        if (S.view === "prompts") S.prm.editId = "";
        if (S.view === "builder") S.view = "generator";
        if (S.view === "generator" && S.prompts && S.angles && S.mcp && !S.demo && (!S.sequences || Date.now() - S.seqLoadedAt > 300000)) { render(); await loadSequences(); return; }
        if ((S.view === "prompts" || S.view === "generator") && (!S.prompts || !S.angles)) { render(); await loadPrompts(); await loadAngles(); render(); if (S.mcp && !S.demo && !S.sequences) await loadSequences(); return; }
        if ((S.view === "settings" || S.view === "check" || S.view === "skip") && S.mcp && !S.demo && (!S.sequences || Date.now() - S.seqLoadedAt > 600000)) { render(); await loadSequences(); return; } break;
      case "set-actor": await setActor(t.dataset.id, t.dataset.name); return;
      case "set-actor-typed": if (S.actorOther.trim()) await setActor(null, S.actorOther.trim()); return;
      case "actor-change": S.actorAsk = true; break;
      case "actor-cancel": S.actorAsk = false; break;
      case "toggle-sources": S.sourcesOpen = !S.sourcesOpen; try { localStorage.setItem("sourcesOpen", S.sourcesOpen ? "1" : "0"); } catch { /* preference only */ } break;
      case "hist-open": { const id = t.dataset.id; S.view = "review"; render(); await openRun(id); return; }
      case "toast-x": S.toast = ""; break;
      case "prm-sync": await syncPrompts(); return;
      case "credit-x": S.creditAlert = null; break;
      case "side-mini": S.sideMini = !S.sideMini; try { localStorage.setItem("sideMini", S.sideMini ? "1" : "0"); } catch { /* preference only */ } break;
      case "prm-sync-one": await syncPrompts(t.dataset.v); return;
      case "prm-addseq": {
        const name = t.dataset.v;
        S.cfg.promptSequencesAdded = [...new Set((S.cfg.promptSequencesAdded || []).concat(name))];
        cfgChanged({ reeval: false });
        await syncPrompts(name);
        S.prm.sel = name; S.prm.tab = "steps"; render(); return;
      }
      case "prm-hideseq": S.cfg.promptSequencesHidden = [...new Set((S.cfg.promptSequencesHidden || []).concat(t.dataset.v))]; cfgChanged({ reeval: false }); break;
      case "prm-sel": {
        S.prm.sel = t.dataset.v; S.prm.tab = "steps"; S.prm.pendingDel = ""; S.prm.editId = ""; window.scrollTo(0, 0);
        // Opening a sequence shows it as it is in Apollo now: re-read it if it wasn't read in the last 5 minutes.
        const at = S.prm.readAt[String(t.dataset.v).toLowerCase()];
        if (!S.demo && S.mcp && !S.prm.syncing && (!at || Date.now() - at > 300000)) { render(); await syncPrompts(t.dataset.v, { auto: true }); return; }
        break;
      }
      case "prm-home": S.prm.sel = ""; S.prm.editId = ""; S.prm.pendingDel = ""; break;
      case "prm-newfolder": {
        const el = $("#prm-folder-name"), n = (el && el.value || "").replace(/\s+/g, " ").trim().slice(0, 40);
        if (!n) { S.toast = "Type a folder name first."; break; }
        if (!S.prm.folders.some((x) => x.toLowerCase() === n.toLowerCase())) S.prm.folders = S.prm.folders.concat(n);
        await savePrompts(); S.toast = `Folder “${n}” added. Open a sequence and pick it under Folder.`; break;
      }
      case "prm-darch": await patchPrompts([t.dataset.id], { archivedAt: t.dataset.v === "1" ? new Date().toISOString() : null }); S.toast = t.dataset.v === "1" ? "Draft archived. It's under Archived." : "Draft restored to Drafts."; break;
      case "prm-tab": S.prm.tab = t.dataset.v; S.prm.pendingDel = ""; break;
      case "prm-var": S.prm.variant[t.dataset.k] = t.dataset.v; break;
      case "prm-open": { const k = t.dataset.k; if (S.prm.open.has(k)) S.prm.open.delete(k); else S.prm.open.add(k); break; }
      case "prm-copy": { const p = promptById(t.dataset.id); S.toast = p && (await copyText(p[t.dataset.f] || "")) ? "Copied." : "Couldn't copy here. Open the prompt and select the text."; break; }
      case "prm-archive": await patchPrompts((t.dataset.ids || "").split(",").filter(Boolean), { archivedAt: t.dataset.v === "1" ? new Date().toISOString() : null }); S.toast = t.dataset.v === "1" ? "Archived. Tick Archived to see it." : "Unarchived."; break;
      case "prm-new": await openNewDraft({ sequence: t.dataset.seq, title: "New draft" }); break;
      case "prm-from": { const p = promptById(t.dataset.id); if (p) await openNewDraft(draftFrom(p, t.dataset.var || "")); break; }
      case "prm-edit": { const p = promptById(t.dataset.id); if (p) { S.prm.editId = p.id; S.prm.sel = p.sequence || S.prm.sel; S.prm.savedNote = "Saved"; S.view = "prompts"; } break; }
      case "prm-dup": { const p = promptById(t.dataset.id); if (p) { const { id, createdAt, updatedAt, ...rest } = p; await openNewDraft({ ...rest, title: `${p.title || "Draft"} (copy)`, status: "working" }); } break; }
      case "prm-status": { const d = promptById(S.prm.editId); if (d) { d.status = t.dataset.v; d.updatedAt = new Date().toISOString(); await savePrompts(); } break; }
      case "prm-close": {
        const d = promptById(S.prm.editId);
        clearTimeout(draftTimer);
        if (d && !d.basedOn && !d.subject.trim() && !d.systemPrompt.trim() && !d.userPrompt.trim() && (!d.title.trim() || d.title === "New draft")) S.prompts = S.prompts.filter((p) => p.id !== d.id);
        S.prm.editId = ""; S.prm.tab = "drafts"; await savePrompts(); break;
      }
      case "prm-copyall": { const d = promptById(S.prm.editId); S.toast = d && (await copyText(`Subject: ${d.subject || ""}\n\nSystem prompt:\n${d.systemPrompt || ""}\n\nUser prompt:\n${d.userPrompt || ""}`)) ? "Copied subject, system and user prompt." : "Couldn't copy here."; break; }
      case "prm-del": {
        if (S.prm.pendingDel !== t.dataset.id) { S.prm.pendingDel = t.dataset.id; break; }
        S.prm.pendingDel = "";
        S.prompts = S.prompts.filter((p) => !(p.id === t.dataset.id && P.isDraft(p)));
        if (S.prm.editId === t.dataset.id) S.prm.editId = "";
        await savePrompts(); S.toast = "Draft deleted."; break;
      }
      case "gen-from": { const p = promptById(t.dataset.id); if (p) await openInGenerator(p); else { S.gen.baseId = ""; S.view = "generator"; await loadAngles(); } break; }
      case "sb-angle": { const d = sbDraft(), id = t.dataset.id; d.angleIds = d.angleIds.includes(id) ? d.angleIds.filter((x) => x !== id) : d.angleIds.concat(id); S.sb.confirm = false; sbTouched(); break; }
      case "sb-opt": { const d = sbDraft(); d[t.dataset.k] = t.dataset.v; S.sb.confirm = false; sbTouched(); break; }
      case "sb-shape": { const d = sbDraft(); S.sb.undoSteps = clone(d.steps); d.shape = t.dataset.v; d.copiedFrom = ""; d.steps = SB.presetSteps(d.shape); S.sb.open = new Set(); S.sb.confirm = false; sbTouched(); break; }
      case "sb-undo": { const d = sbDraft(); if (S.sb.undoSteps) { d.steps = S.sb.undoSteps; S.sb.undoSteps = null; sbTouched(); } break; }
      case "sb-step-move": { const d = sbDraft(), i = Number(t.dataset.i), j = i + Number(t.dataset.dir); if (d.steps[i] && d.steps[j]) { [d.steps[i], d.steps[j]] = [d.steps[j], d.steps[i]]; SB.retouch(d.steps); S.sb.confirm = false; sbTouched(); } break; }
      case "sb-step-del": { const d = sbDraft(); S.sb.undoSteps = clone(d.steps); S.sb.edit = ""; d.steps.splice(Number(t.dataset.i), 1); SB.retouch(d.steps); S.sb.confirm = false; sbTouched(); break; }
      case "sb-step-edit": { const id = t.dataset.id; S.sb.edit = S.sb.edit === id ? "" : id; break; }
      case "sb-more": { const dt = t.closest("details"); S.sb.moreOpen = dt ? !dt.open : false; return; }
      case "sb-step-open": { const id = t.dataset.id; if (S.sb.open.has(id)) S.sb.open.delete(id); else S.sb.open.add(id); break; }
      case "sb-step-reset": { const d = sbDraft(), s = d.steps[Number(t.dataset.i)]; if (s) { s.override = {}; sbTouched(); } break; }
      case "sb-new": { if (S.sb.dirty) await saveSeqDraft(true); S.sb.draft = SB.newSeqDraft({ by: S.actor ? S.actor.name : "" }); Object.assign(S.sb, { open: new Set(), edit: "", confirm: false, tick: false, undoSteps: null, dirty: false }); break; }
      case "sb-save": await saveSeqDraft(); break;
      case "sb-load": { if (S.sb.dirty) await saveSeqDraft(true); const x = (S.sb.list || []).find((y) => y.id === t.dataset.id); if (x) { S.sb.draft = clone(x); Object.assign(S.sb, { open: new Set(), edit: "", confirm: false, tick: false, undoSteps: null, dirty: false }); } break; }
      case "sb-del": {
        const id = t.dataset.id;
        if (S.sb.delAsk !== id) { S.sb.delAsk = id; break; }
        S.sb.delAsk = ""; S.sb.list = (S.sb.list || []).filter((x) => x.id !== id);
        if (S.sb.draft && S.sb.draft.id === id) { S.sb.draft = null; S.sb.dirty = false; }
        if (!S.demo && S.store) { try { await S.store.del(`seqdraft__${id}`); } catch (err) { S.toast = `Couldn't delete the draft: ${err.message}`; } }
        break;
      }
      case "sb-create": { await saveSeqDraft(true); S.sb.confirm = true; S.sb.tick = false; break; }
      case "sb-cancel": S.sb.confirm = false; break;
      case "sb-prepare": {
        const d = sbDraft(), angles = sbAngles(d), base = sbBase(d), payload = sbPayload(d), errs = SB.checkPayload(payload);
        if (errs.length || !S.sb.tick) { S.toast = errs[0] || "Tick the box first."; break; }
        // CREATE_ENABLED is false: nothing is sent. The payload is logged exactly as Apollo would get it.
        const e0 = d.steps.find((s) => SB.isEmail(s.type));
        const first = SB.buildStep(d, e0, angles, base);
        await logGeneration("sequence", angles, base, first, { mode: "create", sequence: d.name, steps: d.steps.length, emails: d.steps.filter((s) => SB.isEmail(s.type)).length, payload, sent: false },
          null, { sender: d.sender, touch: "", length: d.length, cta: d.cta, extra: "" });
        d.prepared = { at: new Date().toISOString(), by: S.actor ? S.actor.name : "Unknown" };
        S.sb.confirm = false; S.sb.tick = false;
        await saveSeqDraft(true);
        S.toast = `Prepared "${d.name}" and logged it to the Generation audit. Nothing was sent to Apollo.`;
        break;
      }
      case "gen-angle": { if (S.gen.from) { S.gen.override = {}; if (S.gen.seq) S.gen.seq.steps.forEach((x) => { x.ov = {}; }); } const ids = S.gen.angleIds; S.gen.angleIds = ids.includes(t.dataset.id) ? ids.filter((x) => x !== t.dataset.id) : ids.concat(t.dataset.id); break; }
      case "gen-angles-clear": S.gen.angleIds = []; break;
      case "gen-keep-base": S.gen.keepBase = !!t.checked; break;
      case "gen-mock": void runMock("generated"); return;
      case "gen-mock-base": void runMock("base"); return;
      case "gen-mock-clear": S.gen.mock = null; break;
      case "gen-build-on": S.gen.parts = null; ensureParts(); break;
      case "gen-build-off": S.gen.parts = null; S.gen.editPart = -1; S.gen.swapPart = -1; break;
      case "gen-opart-edit": { ensureParts(); const i = Number(t.dataset.i); S.gen.editPart = S.gen.editPart === i ? -1 : i; S.gen.swapPart = -1; break; }
      case "gen-opart-swap": { ensureParts(); const i = Number(t.dataset.i); S.gen.swapPart = S.gen.swapPart === i ? -1 : i; S.gen.editPart = -1; break; }
      case "gen-opart-add": ensureParts(); S.gen.parts.push({ text: "", orig: "", from: "" }); S.gen.editPart = S.gen.parts.length - 1; S.gen.swapPart = -1; break;
      case "gen-part-swapin": {
        const src = promptById(S.gen.partSrc); const i = Number(t.dataset.i); if (!src || !S.gen.parts || !S.gen.parts[i]) break;
        const txt = G.splitParts(t.dataset.from === "u" ? src.userPrompt : src.systemPrompt)[Number(t.dataset.j)]; if (!txt) break;
        S.gen.parts[i] = { text: txt, orig: txt, from: `${src.sequence || "Draft"} · ${stepLabelNice(src.step)}` };
        S.gen.swapPart = -1; S.toast = `Paragraph ${i + 1} swapped.`; break;
      }
      case "gen-part-blank": S.gen.parts.push({ text: "", orig: "", from: "" }); break;
      case "gen-part-del": ensureParts(); S.gen.parts.splice(Number(t.dataset.i), 1); S.gen.editPart = -1; S.gen.swapPart = -1; break;
      case "gen-part-move": { const i = Number(t.dataset.i), j = i + Number(t.dataset.v), ps = S.gen.parts; if (j >= 0 && j < ps.length) [ps[i], ps[j]] = [ps[j], ps[i]]; break; }
      case "gen-part-add": {
        const src = promptById(S.gen.partSrc); if (!src) break;
        const txt = G.splitParts(t.dataset.from === "u" ? src.userPrompt : src.systemPrompt)[Number(t.dataset.i)]; if (!txt) break;
        S.gen.parts.push({ text: txt, orig: txt, from: `${src.sequence || "Draft"} · ${stepLabelNice(src.step)}` });
        S.toast = "Part added."; break;
      }
      case "gen-opt": {
        const k = t.dataset.k, v = t.dataset.v;
        if (S.gen.from && S.gen[k] !== v && Object.keys(S.gen.override || {}).length) { S.gen.override = {}; if (S.gen.seq) S.gen.seq.steps.forEach((x) => { x.ov = {}; }); S.toast = "Rebuilt with the new setting. The saved drafts stay as they were until you save."; }
        S.gen[k] = k === "length" && v === "custom" ? `custom:${S.gen.lenMin}-${S.gen.lenMax}` : v;
        break;
      }
      case "gen-ab-on": S.gen.ab = true; S.gen.abView = "A"; if (!S.gen.abVal) S.gen.abVal = defaultAbVal(S.gen.abKey); break;
      case "gen-ab-off": S.gen.ab = false; S.gen.abView = "A"; S.gen.editing = false; break;
      case "gen-ab-key": S.gen.abKey = t.dataset.v; S.gen.abVal = defaultAbVal(t.dataset.v); S.gen.abOverride = {}; break;
      case "gen-ab-val": {
        const v = t.dataset.v;
        S.gen.abVal = S.gen.abKey === "length" && v === "custom" ? `custom:${S.gen.lenMin}-${S.gen.lenMax + 20}` : v;
        S.gen.abOverride = {}; break;
      }
      case "gen-ab-view": S.gen.abView = t.dataset.v; S.gen.editing = false; S.gen.editPart = -1; S.gen.swapPart = -1; break;
      case "gen-sys-mode": S.gen.sysSec = t.dataset.v === "sec"; break;
      case "gen-sec-del": {
        const o = genOut(curView()).out; if (!o) break;
        const ss = sysSections(o.systemPrompt); ss.splice(Number(t.dataset.i), 1);
        const k = ovKey(); S.gen[k] = { ...(S.gen[k] || {}), systemPrompt: joinSections(ss) }; break;
      }
      case "gen-seq-start": { S.gen.seqCopied = {}; if (!currentGenOut()) { S.toast = "Pick an angle first."; break; } S.gen.seq = { steps: [newSeqStep(), newSeqStep(), newSeqStep()] }; S.gen.seqAt = 1; S.gen.seqEdit = false; break; }
      case "gen-seq-stop": S.gen.seq = null; S.gen.seqAt = 0; S.gen.seqEdit = false; break;
      case "gen-seq-tab": S.gen.seqAt = Number(t.dataset.i) || 0; S.gen.seqEdit = false; S.gen.seqView = "A"; break;
      case "gen-seq-ver": S.gen.seqView = t.dataset.v; S.gen.seqEdit = false; break;
      case "gen-seq-var-add": { const vars = varsOf(S.gen.seqAt), v = t.dataset.v, used = Object.values(vars).map((x) => x.delivery); vars[v] = { delivery: [G.VARIANT_DEFAULTS[v], ...Object.keys(G.DELIVERIES)].find((d) => !used.includes(d)), tone: "", ov: {} }; S.gen.seqView = v; S.gen.seqEdit = false; S.gen.seqCopied = {}; break; }
      case "gen-seq-var-del": { const vars = varsOf(S.gen.seqAt); delete vars[t.dataset.v]; if (t.dataset.v === "B" && vars.C) { vars.B = vars.C; delete vars.C; } S.gen.seqView = "A"; S.gen.seqCopied = {}; break; }
      case "gen-seq-add": { S.gen.seqCopied = {}; const st = S.gen.seq.steps; st.splice(Math.max(0, st.length - 1), 0, newSeqStep()); S.gen.seqAt = st.length - 1; S.gen.seqEdit = false; break; }
      case "gen-seq-del": { S.gen.seqCopied = {}; const st = S.gen.seq.steps; if (st.length > 1 && S.gen.seqAt > 0) { st.splice(S.gen.seqAt - 1, 1); S.gen.seqAt = Math.min(S.gen.seqAt, st.length); } break; }
      case "gen-seq-edit": S.gen.seqEdit = !S.gen.seqEdit; break;
      case "gen-seq-aim-del": { const x = S.gen.seq.steps[S.gen.seqAt - 1]; if (x) { x.angleIds = stepAngleIds(x).filter((id) => id !== t.dataset.id); delete x.angleId; x.ov = {}; } S.gen.seqCopied = {}; break; }
      case "gen-seq-move": { const st = S.gen.seq.steps, i = S.gen.seqAt - 1, j = i + Number(t.dataset.dir); if (st[i] && st[j]) { [st[i], st[j]] = [st[j], st[i]]; S.gen.seqAt = j + 1; S.gen.seqCopied = {}; } break; }
      case "gen-seq-same": { const x = S.gen.seq.steps[S.gen.seqAt - 1]; if (x) { x.set = {}; x.angleIds = []; delete x.angleId; x.ov = {}; } S.gen.seqCopied = {}; break; }
      case "gen-seq-reset": { S.gen.seqCopied = {}; const v = seqVer(); if (v !== "A") { varsOf(S.gen.seqAt)[v].ov = {}; break; } const x = S.gen.seq.steps[S.gen.seqAt - 1]; if (x) x.ov = {}; break; }
      case "gen-seq-list": S.gen.seqList = !S.gen.seqList; break;
      case "gen-seq-copy1": {
        const k = Number(t.dataset.i), v = t.dataset.v || "A", key = t.dataset.k, o = stepVersion(k, v), n = seqOuts().length;
        if (o && (await copyText(o[key] || ""))) { S.gen.seqCopied = { ...(S.gen.seqCopied || {}), [`${k}:${v}:${key}`]: true }; S.toast = `Step ${k + 1}${versionsOf(k).length > 1 ? ` ${v}` : ""} ${key === "userPrompt" ? "user" : "system"} prompt copied (${seqLabel(k, n).toLowerCase()}).`; }
        else S.toast = "Couldn't copy here.";
        break;
      }
      case "gen-seq-copy": { const o = stepVersion(S.gen.seqAt, seqVer()); S.toast = o && (await copyText(o[t.dataset.k] || "")) ? "Copied." : "Couldn't copy here."; break; }
      case "gen-seq-save": await saveGenToLibrary(false); break;
      case "gen-save-new": await saveGenToLibrary(true); break;
      case "gen-open-lib": { const d = S.gen.from && promptById(S.gen.from.ids[0]); if (d) { S.prm.sel = d.sequence || S.prm.sel; S.prm.tab = "drafts"; S.prm.editId = ""; S.view = "prompts"; } break; }
      case "gen-new": { Object.assign(S.gen, { override: {}, seq: null, seqAt: 0, seqEdit: false, seqList: false, seqCopied: {}, from: null }); break; }
      case "gen-copy": case "gen-save": {
        const pair = S.gen.ab && abReady();
        if (act === "gen-save" && !pair) { await saveGenToLibrary(false); break; }
        const view = curView();
        const which = pair && act === "gen-save" ? ["A", "B"] : pair && view === "diff" ? ["A", "B"] : [view === "B" ? "B" : "A"];
        const outs = which.map((w) => ({ w, ...genOut(w) })).filter((x) => x.out);
        if (!outs.length) break;
        const pairId = pair ? `ab${Date.now().toString(36)}` : "";
        const testing = pair ? abTesting() : "";
        for (const x of outs) await logGeneration(act === "gen-copy" ? "copied" : "saved", x.picked, x.base, x.out, null, pair ? { pair: pairId, variant: x.w, testing } : null, x.settings);
        if (act === "gen-copy") {
          const txt = (o) => `Subject: ${o.subject}\n\nSystem prompt:\n${o.systemPrompt}\n\nUser prompt:\n${o.userPrompt}`;
          const all = outs.length > 1 ? outs.map((x) => `===== Version ${x.w} =====\n${txt(x.out)}`).join("\n\n") : txt(outs[0].out);
          S.toast = (await copyText(all)) ? "Copied." : "Couldn't copy here."; break;
        }
        const made = outs.map((x) => P.newDraft({ status: "working", ...draftPatchFor(x, pair ? { abPair: pairId, abVariant: x.w, abTesting: testing } : null) }));
        S.prompts = S.prompts.concat(made);
        S.prm.editId = made[0].id; S.prm.sel = made[0].sequence || S.prm.sel; S.prm.savedNote = "Saved"; S.view = "prompts";
        await savePrompts();
        S.toast = pair ? "Saved A and B as two drafts. Nothing was sent to Apollo." : "Saved as a draft. Nothing was sent to Apollo.";
        break;
      }
      case "gen-save-each": {
        // One draft per picked angle, each built on its own so it is fully aimed at that area. Hand edits
        // belong to the combined version, so they are not carried into these.
        const picked = pickedAngles(); if (picked.length < 2) break;
        const base = S.gen.baseId ? promptById(S.gen.baseId) : null;
        const made = [];
        for (const a of picked) {
          const settings = { ...S.gen, angleIds: [a.id] };
          const out = G.generate(base || {}, [a], { ...settings, extra: "", userBody: userBodyOf(S.gen) });
          const x = { picked: [a], base, out, settings };
          await logGeneration("saved", x.picked, base, out, null, null, settings);
          made.push(P.newDraft({ status: "working", ...draftPatchFor(x) }));
        }
        S.prompts = S.prompts.concat(made);
        S.prm.editId = made[0].id; S.prm.sel = made[0].sequence || S.prm.sel; S.prm.savedNote = "Saved"; S.view = "prompts";
        await savePrompts();
        S.toast = `Saved ${made.length} drafts, one per angle. Nothing was sent to Apollo.`;
        break;
      }
      case "gaud-open": S.gen.auditOpen = S.gen.auditOpen === t.dataset.id ? "" : t.dataset.id; break;
      case "gaud-copy": { const e = (S.gaudit || []).find((x) => x.id === t.dataset.id); if (e) S.toast = (await copyText(e[t.dataset.k] || "")) ? "Copied." : "Couldn't copy here."; break; }
      case "gen-edit": if (pickedAngles().length) { if (curView() === "diff") S.gen.abView = "A"; S.gen.editing = true; S.gen.editPart = -1; S.gen.swapPart = -1; } break;
      case "gen-edit-done": S.gen.editing = false; S.gen.editPart = -1; S.gen.swapPart = -1; break;
      case "gen-ov-block": { const b = genOut("A").built; if (b) S.gen.override = { ...S.gen.override, userPrompt: b.userPrompt }; break; }
      case "gen-ov-paras": { const o = { ...S.gen.override }; delete o.userPrompt; S.gen.override = o; break; }
      case "gen-rebuild": S.gen[ovKey()] = {}; S.gen.editing = false; S.toast = "Rebuilt from the current settings. Hand edits dropped."; break;
      case "gen-copy-part": {
        const o = genOut(curView() === "B" ? "B" : "A").out; if (!o) break;
        S.toast = (await copyText(o[t.dataset.k] || "")) ? (t.dataset.k === "userPrompt" ? "Full user prompt copied." : "System prompt copied.") : "Couldn't copy here.";
        break;
      }
      case "push-open": openPush(); break;
      case "push-close": S.push = null; break;
      case "push-mode": if (S.push) { S.push.mode = t.dataset.v; fixPushVariant(); } break;
      case "push-go": {
        const cur = currentGenOut(); const st = S.push; if (!cur || !st || !st.confirm) break;
        const g = pushSteps(st.seq).find((x) => x.base === st.step);
        const live = g && st.mode === "replace" ? (g.variants.find((v) => v.variant === st.variant) || {}).p : null;
        await logGeneration("push", cur.picked, cur.base, cur.out, { sequence: st.seq, sequenceId: (live && live.sequenceId) || "", step: st.step, mode: st.mode, variant: st.variant, hold: st.mode === "add" && st.hold, replaces: live ? { subject: live.subject || "", touchId: live.apolloTouchId || "" } : null, sent: false });
        S.push = null;
        S.toast = "Push prepared and saved to the Generation audit. Nothing was sent to Apollo: pushing is switched off.";
        break;
      }
      case "gen-rules": S.gen.rulesOpen = !S.gen.rulesOpen; break;
      case "gen-angles-edit": S.gen.editAngles = !S.gen.editAngles; S.gen.angleEdit = null; break;
      case "angle-new": S.gen.angleEdit = G.newAngle(); break;
      case "angle-edit": { const a = angleById(t.dataset.id); if (a) S.gen.angleEdit = { ...a }; break; }
      case "angle-cancel": S.gen.angleEdit = null; break;
      case "angle-save": {
        const a = S.gen.angleEdit; if (!a || !a.name.trim()) { S.toast = "Give the angle a name."; break; }
        S.angles = S.angles.some((x) => x.id === a.id) ? S.angles.map((x) => (x.id === a.id ? a : x)) : S.angles.concat(a);
        S.gen.angleEdit = null; await saveAngles(); break;
      }
      case "angle-del": {
        if (S.gen.pendingDel !== t.dataset.id) { S.gen.pendingDel = t.dataset.id; break; }
        S.gen.pendingDel = "";
        if (G.DEFAULT_ANGLES.some((a) => a.id === t.dataset.id)) S.anglesRemoved = S.anglesRemoved.concat(t.dataset.id);
        S.angles = S.angles.filter((a) => a.id !== t.dataset.id);
        S.gen.angleIds = S.gen.angleIds.filter((x) => x !== t.dataset.id);
        await saveAngles(); break;
      }
      case "angle-restore": S.anglesRemoved = []; S.angles = G.mergeAngles(S.angles.filter((a) => a.custom), []); await saveAngles(); break;
      case "allow-all": await allowAll(); return;
      case "manage-perms": await managePerms(); return;
      case "load-seqs": await loadSequences(); return;
      case "pick-product": { const pick = S.sequences && S.sequences[S.newRun.seqId]; S.newRun.product = toggleProduct(S.newRun.product || productFor(pick), t.dataset.v); rememberProduct(S.newRun.seqId, S.newRun.product); break; }
      case "multi-product": { const sq = S.sequences && S.sequences[t.dataset.id]; if (sq) rememberProduct(sq.id, toggleProduct(productFor(sq), t.dataset.v)); break; }
      case "rv-product": await changeRunProduct(toggleProduct(S.data.meta.product, t.dataset.v)); return;
      case "pick-step": {
        if (t.dataset.v === "all") { S.newRun.steps = []; break; }
        const n = Number(t.dataset.v), cur = S.newRun.steps || [];
        S.newRun.steps = cur.includes(n) ? cur.filter((x) => x !== n) : cur.concat(n);
        break;
      }
      case "batch-all": S.newRun.batch = null; S.batchPeek = null; break;
      case "batch-peek": { const pick = S.sequences && S.sequences[S.newRun.seqId]; if (pick) await peekBatches(pick); return; }
      case "batch-older": if (S.batchPeek && S.batchPeek.idx + 1 < (S.batchPeek.batches || []).length) S.batchPeek.idx += 1; break;
      case "batch-newer": if (S.batchPeek && S.batchPeek.idx > 0) S.batchPeek.idx -= 1; break;
      case "batch-yes": { const pk = S.batchPeek; if (pk && pk.batches) { S.newRun.batch = { ...pk.batches[pk.idx], seqId: pk.seqId }; S.batchPeek = null; } break; }
      case "batch-change": { const b = S.newRun.batch; S.newRun.batch = null; const pick = S.sequences && S.sequences[S.newRun.seqId]; if (b && pick) await peekBatches(pick); return; }
      case "start-run": await startRun(); return;
      case "multi-toggle": S.multi = S.multi ? null : new Set(S.newRun.seqId ? [S.newRun.seqId] : []); break;
      case "multi-clear": S.multi = new Set(); break;
      case "multi-start": {
        if (!S.multi || S.collector || S.starting) break;
        const order = viewSeqs().map((x) => x.id).filter((id) => S.multi.has(id));
        if (!order.length) break;
        const groupId = `g${Date.now().toString(36)}`;
        const items = order.map((id) => ({ seqId: id, product: productFor(S.sequences[id]), steps: [], batch: null, groupId }));
        S.queue = items.slice(1).concat(S.queue.filter((q) => !S.multi.has(q.seqId)));
        S.newRun = { ...items[0] }; S.batchPeek = null; S.multi = null;
        await startRun(); return;
      }
      case "queue-add": {
        const pick = S.sequences && S.sequences[S.newRun.seqId];
        if (pick && !S.queue.some((q) => q.seqId === pick.id)) S.queue.push({ seqId: pick.id, product: S.newRun.product || productFor(pick), steps: [...(S.newRun.steps || [])], batch: S.newRun.batch && S.newRun.batch.seqId === pick.id ? S.newRun.batch : null });
        if (!S.collector && !S.starting && S.queue.length && !S.newRun.seqId) { const n = S.queue.shift(); S.newRun = { seqId: n.seqId, product: n.product, steps: n.steps || [], batch: n.batch || null, groupId: n.groupId || null }; S.batchPeek = null; }
        break;
      }
      case "queue-del": S.queue.splice(Number(t.dataset.i), 1); break;
      case "queue-next": { if (!S.queue.length || S.collector || S.starting) break; S.batchPeek = null; S.view = "check"; render(); await startQueued(false); return; }
      case "open-run": await openRun(t.dataset.id); return;
      case "resume-run": {
        await refreshRuns();
        const target = S.runs.find((r) => r.id === t.dataset.id);
        if (target && S.runs.some((r) => r.id !== target.id && r.targetId === target.targetId && liveElsewhere(r))) { S.toast = "Another check of this sequence is running in another tab or window. Let it finish, or close that tab first."; break; }
        if (S.collector) { S.toast = "Another check is running. Resume this one when it finishes."; break; }
        if (!S.data || S.data.meta.id !== t.dataset.id) await openRun(t.dataset.id);
        if (S.data && S.data.meta.status !== "done") runPipeline();
        return;
      }
      case "del-run": {
        const r = S.runs.find((x) => x.id === t.dataset.id);
        if (!r || S.storage.deleting || S.storage.bulk) break;
        if (busyRun(r)) { S.toast = "This check is running. Stop it before deleting it."; break; }
        if (S.pendingDelete !== t.dataset.id) { S.pendingDelete = t.dataset.id; break; }
        S.pendingDelete = null;
        try { await purgeRun(r); S.toast = `Deleted the check of “${r.targetName}”.`; }
        catch (e) { S.storage.deleting = null; S.toast = `Couldn't finish deleting (${(e && e.message) || e}). Press Delete again to carry on.`; }
        RUN_CACHE.delete(r.id);
        if (S.data && S.data.meta.id === r.id) { S.data = null; S.result = null; S.progress = null; }
        await refreshRuns(); break;
      }
      case "del-all-ask": if (!S.storage.deleting && !S.storage.bulk) { S.storage.bulkAsk = true; S.storage.bulkTick = false; } break;
      case "del-all-cancel": S.storage.bulkAsk = false; S.storage.bulkTick = false; break;
      case "del-all-tick": S.storage.bulkTick = t.checked; break;
      case "del-all-go": if (S.storage.bulkTick && !S.storage.bulk && !S.storage.deleting) { await bulkRun("delete"); return; } break;
      case "bulk-archive": if (!S.storage.bulk && !S.storage.deleting) { await bulkRun("archive"); return; } break;
      case "bulk-restore": if (!S.storage.bulk && !S.storage.deleting) { await bulkRun("restore"); return; } break;
      case "bulk-stop": if (S.storage.bulk) S.storage.bulk.stop = true; break;
      case "run-pick": if (t.checked) S.storage.sel.add(t.dataset.id); else S.storage.sel.delete(t.dataset.id); S.storage.bulkAsk = false; break;
      case "run-pick-all": {
        const ok = S.runs.filter((r) => !r.demo && !busyRun(r));
        if (ok.some((r) => S.storage.sel.has(r.id))) S.storage.sel.clear(); else { ok.forEach((r) => S.storage.sel.add(r.id)); if (ok.some((r) => r.archived)) S.archivedOpen = true; }
        S.storage.bulkAsk = false; break;
      }
      case "storage-run": storageAgent("you asked"); break;
      case "storage-stop": S.storage.stop = true; break;
      case "storage-x": S.storage.quota = null; break;
      case "stop-run": if (S.collector) S.collector.stop(); break;
      case "zip-dl": {
        const id = t.dataset.v, files = zipFiles(id);
        if (!files.length) { S.toast = "This copy of the page has no source to download."; break; }
        const dl = window.claude && window.claude.use ? await window.claude.use("downloads") : null;
        if (!dl) { S.toast = "Downloads aren't available in this view."; break; }
        const data = window.SH_ZIP.makeZip([{ name: "START-HERE.md", text: startHere(id) }, ...files]);
        try { await dl.save({ filename: `sequence-hygiene-${id}-${new Date().toISOString().slice(0, 10)}.zip`, data }); }
        catch (e) { if (e && !["cancelled", "declined"].includes(e.code)) S.toast = `Download failed: ${e.message || e.code}`; }
        break;
      }
      case "doc-jump": {
        ev.preventDefault();
        // Scroll only the content pane: scrollIntoView would also nudge the page's fixed shell.
        const el = document.getElementById(t.dataset.id);
        let box = el && el.parentElement;
        while (box && box !== document.body && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
        if (el && box && box !== document.body) box.scrollTo({ top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - 12, behavior: "smooth" });
        else if (el) { const bar = document.querySelector(".pagebar"); const pad = (bar && getComputedStyle(bar).position === "sticky" ? bar.getBoundingClientRect().height : 0) + 12; window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - pad, behavior: "smooth" }); }
        return;
      }
      case "toggle-past-runs": S.pastOpen = !S.pastOpen; try { localStorage.setItem("pastOpen", S.pastOpen ? "1" : "0"); } catch { /* preference only */ } break;
      case "toggle-archived-runs": S.archivedOpen = !S.archivedOpen; break;
      case "archive-run": case "unarchive-run": {
        // Archive only hides a check from the list. Nothing it found is deleted.
        let meta;
        try { meta = await withRetry(() => S.store.get(`run__${t.dataset.id}`)); } catch (e) { S.toast = `Couldn't read that check: ${(e && e.message) || e}`; break; }
        if (!meta) { S.toast = "That check is no longer saved."; await refreshRuns(); break; }
        if (S.runningData && S.runningData.meta.id === meta.id) { S.toast = "This check is running. Archive it when it finishes."; break; }
        meta.archived = act === "archive-run"; meta.archivedAt = meta.archived ? new Date().toISOString() : null;
        try { await withRetry(() => S.store.set(`run__${meta.id}`, meta)); }
        catch (e) { S.toast = isQuota(e) ? "Storage is full, so this couldn't be saved. The storage agent is freeing space; try again when it's done." : `Couldn't ${act === "archive-run" ? "archive" : "restore"} it: ${(e && e.message) || e}`; if (isQuota(e)) storageAgent("quota"); break; }
        if (S.data && S.data.meta.id === meta.id) Object.assign(S.data.meta, { archived: meta.archived, archivedAt: meta.archivedAt });
        if (meta.archived) S.archivedOpen = S.archivedOpen || false;
        S.toast = meta.archived ? `Archived the check of “${meta.targetName}”. It's under Archived; nothing was deleted.` : `Restored the check of “${meta.targetName}”.`;
        await refreshRuns(); break;
      }
      case "recheck-failed": await recheckFailed(); return;
      case "bucket": S.filters.bucket = t.dataset.b; S.filters.keep = ""; S.limit = 300; if (!S.selAcross) S.selected.clear(); break;
      case "keep-group": S.filters.keep = t.dataset.v; break;
      case "fu-toggle": S.filters.followup = S.filters.followup ? "" : "any"; S.limit = 300; break;
      case "toggle-filters": S.showFilters = !S.showFilters; break;
      case "sort": { const k = t.dataset.k; S.filters.dir = S.filters.sort === k && S.filters.dir === "desc" ? "asc" : "desc"; S.filters.sort = k; break; }
      case "clear-filters": Object.assign(S.filters, { q: "", status: "", rule: "", source: "", step: "", other: "", live: "", from: "", to: "", minDays: "", maxDays: "", why: [], whyMode: "in", dateOn: "last", datePreset: "", dateMonth: "", dateMode: "in" }); break;
      case "why-toggle": { const w = new Set(S.filters.why || []); const k = t.dataset.k; if (w.has(k)) w.delete(k); else w.add(k); S.filters.why = [...w]; S.limit = 300; break; }
      case "why-mode": S.filters.whyMode = t.dataset.v; S.limit = 300; break;
      case "why-open": S.showWhy = !S.showWhy; break;
      case "why-clear": S.filters.why = []; break;
      case "date-mode": S.filters.dateMode = t.dataset.v; S.limit = 300; break;
      case "sel": if (S.selected.has(t.dataset.uid)) S.selected.delete(t.dataset.uid); else S.selected.add(t.dataset.uid); break;
      case "sel-page": { const shown = rows().slice(0, S.limit); const all = shown.every((p) => S.selected.has(p.uid)); shown.forEach((p) => (all ? S.selected.delete(p.uid) : S.selected.add(p.uid))); break; }
      case "select-filter": rows().forEach((p) => S.selected.add(p.uid)); break;
      case "select-none": S.selected.clear(); S.selAcross = false; break;
      case "select-everyone": S.selected.clear(); everyone().forEach((p) => S.selected.add(p.uid)); S.selAcross = true; break;
      case "check-live": await checkLive(); return;
      case "more": S.limit += 300; break;
      case "open": S.detail = t.dataset.uid; break;
      case "close": S.detail = null; break;
      case "finish-shown": {
        const ids = rows().filter((p) => !isOut(p)).map((p) => p.uid);
        for (const uid of ids) { S.decisions[uid] = { ...(S.decisions[uid] || {}), action: "remove", moveTo: "", auto: false }; }
        await saveDecisions(); S.toast = `${plural(ids.length, "person")} set to Finish. Nothing is written to Apollo until you Apply.`; break;
      }
      case "quick":
      case "choose": { const d = S.decisions[t.dataset.uid] = { ...(S.decisions[t.dataset.uid] || {}), action: t.dataset.v, auto: false }; if (d.action !== "move") d.moveTo = ""; await saveDecisions(); break; }
      case "bulk-apply": {
        const b = S.bulk;
        for (const uid of S.selected) {
          const prev = S.decisions[uid] || {};
          const d = S.decisions[uid] = { ...prev, action: b.action, moveTo: b.action === "move" ? b.moveTo : "", note: b.note || prev.note || "", auto: false };
          if (b.action === "remove" || b.action === "move") d.mode = b.mode === "remove" ? "remove" : "finish";
          const p = S.result.people.find((x) => x.uid === uid);
          if (p && b.others !== "leave") setOthers(d, p, (sid) => (b.others.startsWith("only:") ? (sid === b.others.slice(5) ? "keep" : "finish") : b.others));
        }
        S.toast = `Set “${ACTIONS[b.action]}” for ${plural(S.selected.size, "contact")}.`;
        S.selected.clear(); S.selAcross = false; await saveDecisions(); break;
      }
      case "dmode": { const d = S.decisions[t.dataset.uid] = { ...(S.decisions[t.dataset.uid] || {}), auto: false }; d.mode = t.dataset.v; await saveDecisions(); break; }
      case "dother": { const p = S.result.people.find((x) => x.uid === t.dataset.uid); const d = S.decisions[t.dataset.uid] = { ...(S.decisions[t.dataset.uid] || {}), auto: false }; if (p) setOthers(d, p, (sid) => (sid === t.dataset.sid ? t.dataset.v : R.otherChoice(d, sid))); await saveDecisions(); break; }
      case "keep-only": {
        const p = S.result.people.find((x) => x.uid === t.dataset.uid); if (!p) break;
        const d = S.decisions[p.uid] = { ...(S.decisions[p.uid] || {}), auto: false }, sid = t.dataset.sid;
        if (sid) { if (d.action !== "move") { d.action = "remove"; d.moveTo = ""; } if (d.mode !== "remove") d.mode = "finish"; }
        else if (d.action === "remove" || d.action === "move") { d.action = "keep"; d.moveTo = ""; }
        setOthers(d, p, (x) => (x === sid ? "keep" : "finish"));
        S.toast = sid ? `Keeping ${p.name || "them"} only in ${seqName(sid)}.` : `Keeping ${p.name || "them"} only in ${S.data.meta.targetName}.`;
        await saveDecisions(); break;
      }
      case "confirm-ack": S.confirmAck = t.checked; break;
      case "export-contacts": exportContacts(); return;
      case "export-touches": exportTouches(); return;
      case "ask-confirm": S.confirm = t.dataset.kind; S.confirmAck = false; break;
      case "skip-load": await loadSkipTasks(); return;
      case "skip-group": {
        const g = R.groupTasksByStep(S.skip.loaded.tasks, { overdueOnly: S.skip.overdueOnly }).find((x) => x.key === t.dataset.g);
        if (g) { const all = g.tasks.every((x) => S.skip.sel.has(x.id)); for (const x of g.tasks) all ? S.skip.sel.delete(x.id) : S.skip.sel.add(x.id); }
        break;
      }
      case "skip-one": { const id = t.dataset.id; if (S.skip.sel.has(id)) S.skip.sel.delete(id); else S.skip.sel.add(id); break; }
      case "skip-expand": { const g = t.dataset.g; if (S.skip.open.has(g)) S.skip.open.delete(g); else S.skip.open.add(g); break; }
      case "skip-clear": S.skip.sel = new Set(); break;
      case "skip-pick-rules": { const r = skipRules(); if (r) for (const x of S.skip.loaded.tasks) if ((r.by.get(x.contactId) || {}).bucket === "REMOVE") S.skip.sel.add(x.id); break; }
      case "skip-run-check": { S.newRun.seqId = S.skip.seqId; S.newRun.product = ""; S.newRun.steps = []; S.view = "check"; break; }
      case "skip-all": for (const g of R.groupTasksByStep(S.skip.loaded.tasks, { overdueOnly: S.skip.overdueOnly })) for (const x of g.tasks) S.skip.sel.add(x.id); break;
      case "skip-all-overdue": for (const x of S.skip.loaded.tasks) if (x.overdue) S.skip.sel.add(x.id); break;
      case "skip-stop": if (S.skip.running) S.skip.running.stop = true; return;
      case "cancel-confirm": S.confirm = null; break;
      case "do-confirm": { const k = S.confirm; if (k === "skipTasks" || k === "skipRemove" || k === "completeTasks") { await runSkip(k); return; } if (k === "reAdd") { const u = [...S.readd]; S.readd = new Set(); await reAdd(u); } else if (k === "bringBack") { if (!S.confirmAck) return; const u = [...S.bringBack]; S.bringBack = new Set(); await bringBack(u); } else await execute(k); return; }
      case "bring-pick": { const k = t.dataset.key; if (S.bringBack.has(k)) S.bringBack.delete(k); else S.bringBack.add(k); break; }
      case "out-recheck": S.outRecheck = !S.outRecheck; S.outOpen = true; break;
      case "out-bydate": S.outByDate = !S.outByDate; S.outOpen = true; break;
      case "bring-pick-flagged": { for (const x of outEntries()) if ((x.recheck === "check" || x.recheck === "no") && x.key && !bringBackWhyNot(x)) S.bringBack.add(x.key); S.outOpen = true; break; }
      case "bring-clear": S.bringBack = new Set(); break;
      case "bring-one": { S.bringBack = new Set([t.dataset.key]); S.confirm = "bringBack"; S.confirmAck = false; break; }
      case "readd-pick": { const u = t.dataset.uid; if (S.readd.has(u)) S.readd.delete(u); else S.readd.add(u); break; }
      case "cs": { const prod = t.dataset.prod, id = t.dataset.id; const arr = S.cfg.callSequences[prod] || (S.cfg.callSequences[prod] = []); const i = arr.indexOf(id); if (i >= 0) arr.splice(i, 1); else arr.push(id); cfgChanged({ reeval: false }); return; }
      case "rule-toggle": { const r = Number(t.dataset.r); const off = new Set((S.cfg.disabledRules || []).map(Number)); if (off.has(r)) off.delete(r); else off.add(r); S.cfg.disabledRules = [...off]; cfgChanged(); return; }
      case "rule-open": { const r = Number(t.dataset.r); if (S.ruleOpen.has(r)) S.ruleOpen.delete(r); else S.ruleOpen.add(r); break; }
      case "rule-hits": {
        const r = t.dataset.r;
        const byBucket = {};
        for (const p of S.result.people) if (p.findings.some((f) => String(f.rule) === r)) byBucket[p.bucket] = (byBucket[p.bucket] || 0) + 1;
        S.filters.bucket = Object.entries(byBucket).sort((a, b) => b[1] - a[1])[0][0];
        Object.assign(S.filters, { rule: r, keep: "" }); S.showFilters = true; S.view = "review"; break;
      }
      case "stage-toggle": { const id = t.dataset.id; if (S.cfg.removeStages[id]) delete S.cfg.removeStages[id]; else S.cfg.removeStages[id] = S.cfg.allStages[id]; cfgChanged(); return; }
      case "set-str": setNested(S.cfg, t.dataset.k, t.dataset.v); cfgChanged(); return;
      default: return;
    }
    render();
  });
  document.addEventListener("change", async (ev) => {
    const t = ev.target.closest("[data-act]");
    if (!t) return;
    const act = t.dataset.act;
    if (act === "apply-reason") { S.applyReason = t.value; return; }
    if (act === "owner-view") { S.ownerView = t.value; try { localStorage.setItem("ownerView", S.ownerView); } catch { /* preference only */ } render(); return; }
    if (act === "set-actor-select" && t.value) { await setActor(t.value, ownerName(t.value)); return; }
    if (act === "actor-other") { S.actorOther = t.value; return; }
    if (act === "hist-seq") { S.historySeq = t.value; render(); return; }
    if (act === "prm-line") { S.prm.line = t.value; render(); return; }
    if (act === "prm-archived") { S.prm.archived = t.checked; render(); return; }
    if (act === "prm-folder") { S.prm.seqFolder = { ...S.prm.seqFolder, [t.dataset.seq.toLowerCase()]: t.value }; await savePrompts(); S.toast = `Moved to ${t.value}.`; render(); return; }
    if (act === "prm-df" && t.tagName === "SELECT") { const d = promptById(S.prm.editId); if (d) { d[t.dataset.k] = t.value; d.slot = d.step ? P.slotKeyOf(d.sequence, d.step) : ""; d.updatedAt = new Date().toISOString(); await savePrompts(); render(); } return; }
    if (act === "sb-base") { sbDraft().baseId = t.value; S.sb.confirm = false; sbTouched(); render(); return; }
    if (act === "sb-start") {
      const [kind, ...rest] = String(t.value).split(":"), v = rest.join(":"), d = sbDraft();
      if (kind === "preset" && SB.PRESETS[v]) { S.sb.undoSteps = clone(d.steps); d.shape = v; d.copiedFrom = ""; d.steps = SB.presetSteps(v); }
      else if (kind === "copy" && S.prm.steps[v]) { S.sb.undoSteps = clone(d.steps); d.steps = SB.stepsFromExisting(S.prm.steps[v]); d.shape = "copy"; d.copiedFrom = v; S.toast = `Copied the steps and waits of ${v}. Subjects, notes and prompts are new.`; }
      else { render(); return; }
      S.sb.open = new Set(); S.sb.edit = ""; S.sb.confirm = false; sbTouched(); render(); return;
    }
    if (act === "sb-open-draft") {
      const x = (S.sb.list || []).find((y) => y.id === t.value);
      if (x && (!S.sb.draft || x.id !== S.sb.draft.id)) { if (S.sb.dirty) await saveSeqDraft(true); S.sb.draft = clone(x); Object.assign(S.sb, { open: new Set(), edit: "", confirm: false, tick: false, undoSteps: null, dirty: false }); }
      render(); return;
    }
    if (act === "sb-copy") { if (t.value && S.prm.steps[t.value]) { const d = sbDraft(); S.sb.undoSteps = clone(d.steps); d.steps = SB.stepsFromExisting(S.prm.steps[t.value]); d.shape = "copy"; d.copiedFrom = t.value; S.sb.open = new Set(); S.sb.confirm = false; sbTouched(); S.toast = `Copied the steps and waits of ${t.value}. Subjects, notes and prompts are new.`; } render(); return; }
    if (act === "gen-seq-tone" || act === "gen-seq-delivery") {
      const k = S.gen.seqAt, v = seqVer(), vars = varsOf(k);
      if (v !== "A") { vars[v][act === "gen-seq-tone" ? "tone" : "delivery"] = t.value; vars[v].ov = {}; }
      else if (k === 0) S.gen.seq.firstTone = t.value;
      else { const x = S.gen.seq.steps[k - 1]; x.set = { ...(x.set || {}), tone: t.value }; x.ov = {}; }
      S.gen.seqCopied = {}; render(); return;
    }
    if (act === "gen-seq-aim-add") { const x = S.gen.seq && S.gen.seq.steps[S.gen.seqAt - 1]; if (x && t.value) { x.angleIds = [...new Set([...stepAngleIds(x), t.value])]; delete x.angleId; x.ov = {}; } S.gen.seqCopied = {}; render(); return; }
    if (act === "gen-seq-set") { const x = S.gen.seq && S.gen.seq.steps[S.gen.seqAt - 1]; if (x) { x.set = { ...(x.set || {}), [t.dataset.k]: t.value }; x.ov = {}; } S.gen.seqCopied = {}; render(); return; }
    if (act === "gen-seq-f") { const x = S.gen.seq && S.gen.seq.steps[S.gen.seqAt - 1]; if (x) { x[t.dataset.k] = t.value; x.ov = {}; } S.gen.seqCopied = {}; render(); return; }
    if (act === "sb-step-f") {
      const d = sbDraft(), s = d.steps[Number(t.dataset.i)], k = t.dataset.k;
      if (s) { s[k] = t.value; if (k === "touch") s.touchSet = true; if (k === "type" && !SB.isEmail(t.value)) s.override = {}; SB.retouch(d.steps); S.sb.confirm = false; sbTouched(); }
      render(); return;
    }
    if (act === "sb-step-wait") { const d = sbDraft(), s = d.steps[Number(t.dataset.i)], n = Math.round(Number(t.value)); if (s && n >= 0 && n <= 999) { s.wait = n; sbTouched(); } render(); return; }
    if (act === "sb-add") { if (SB.STEP_TYPES[t.value]) { const d = sbDraft(); const ns = SB.makeStep({ type: t.value, wait: d.steps.length ? (SB.isEmail(t.value) ? 3 : 1) : 0, thread: SB.isEmail(t.value) ? "reply_to_thread" : "" }); d.steps.push(ns); S.sb.edit = ns.id; SB.retouch(d.steps); S.sb.confirm = false; sbTouched(); } render(); return; }
    if (act === "sb-tick") { S.sb.tick = t.checked; render(); return; }
    if (act === "sb-name" || act === "sb-step-text" || act === "sb-step-ov") { render(); return; }
    if (act === "gen-base") {
      if (t.value.startsWith("addseq:")) { await genAddSequence(t.value.slice(7)); return; }
      S.gen.baseId = t.value; render(); return;
    }
    if (act === "gen-ab-angle") { S.gen.abVal = t.value; S.gen.abOverride = {}; render(); return; }
    if (act === "gen-len") {
      const n = Math.round(Number(t.value));
      if (n >= 10 && n <= 400) { S.gen[t.dataset.k] = n; S.gen.length = `custom:${S.gen.lenMin}-${S.gen.lenMax}`; }
      render(); return;
    }
    if (act === "gen-ab-len") {
      const r = (G.lengthRange(S.gen.abVal) || [S.gen.lenMin, S.gen.lenMax]).slice(), n = Math.round(Number(t.value));
      if (n >= 10 && n <= 400) { r[Number(t.dataset.k)] = n; S.gen.abVal = `custom:${r[0]}-${r[1]}`; S.gen.abOverride = {}; }
      render(); return;
    }
    if (act === "push-seq" && S.push) { S.push.seq = t.value; const s = pushSteps(t.value); S.push.step = s[0] ? s[0].base : ""; S.push.mode = "replace"; fixPushVariant(); render(); return; }
    if (act === "push-step" && S.push) { S.push.step = t.value; S.push.mode = "replace"; fixPushVariant(); render(); return; }
    if (act === "push-variant" && S.push) { S.push.variant = t.value; S.push.confirm = false; render(); return; }
    if (act === "push-hold" && S.push) { S.push.hold = t.checked; S.push.confirm = false; render(); return; }
    if (act === "push-confirm" && S.push) { S.push.confirm = t.checked; render(); return; }
    if (act === "gaud-q") { S.gen.auditQ = t.value; S.gen.auditOpen = ""; render(); return; }
    if (act === "gen-part-src") { S.gen.partSrc = t.value; render(); return; }
    if (act === "angle-f" && S.gen.angleEdit) { S.gen.angleEdit[t.dataset.k] = t.value; return; }
    if (act === "skip-seq") { Object.assign(S.skip, { seqId: t.value, loaded: null, err: "", sel: new Set(), open: new Set(), takenOut: new Set() }); render(); if (t.value) await loadSkipTasks(); return; }
    if (act === "skip-overdue") { S.skip.overdueOnly = t.checked; S.skip.sel = new Set(); render(); return; }
    if (act === "skip-note") { S.skip.note = t.value; return; }
    if (act === "skip-mode") { S.skip.mode = t.value; return; }
    if (act === "multi-seq" && S.multi) { if (t.checked) S.multi.add(t.dataset.id); else S.multi.delete(t.dataset.id); render(); return; }
    if (act === "pick-seq") { S.newRun.seqId = t.value; S.newRun.product = ""; S.newRun.steps = []; S.newRun.batch = null; S.newRun.groupId = null; S.batchPeek = null; render(); }
    if (act === "filter" && (t.tagName === "SELECT" || t.type === "date" || t.type === "number" || t.type === "month")) {
      S.filters[t.dataset.k] = t.value;
      if (t.dataset.k === "datePreset" && t.value !== "custom") { S.filters.from = ""; S.filters.to = ""; }
      if (t.dataset.k === "datePreset" && t.value === "month" && !S.filters.dateMonth) { const d = new Date(); S.filters.dateMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }
      render();
    }
    if (act === "bulk-field") { S.bulk[t.dataset.k] = t.type === "checkbox" ? t.checked : t.value; if (t.tagName === "SELECT") render(); }
    if (act === "dfield") { const d = S.decisions[t.dataset.uid] = { ...(S.decisions[t.dataset.uid] || {}), auto: false }; d[t.dataset.k] = t.type === "checkbox" ? t.checked : t.value; await saveDecisions(); if (t.tagName === "SELECT") render(); }
    if (act === "set-list") { setNested(S.cfg, t.dataset.k, t.value.split(",").map((x) => x.trim()).filter(Boolean)); cfgChanged(); }
    if (act === "set-sel") { setNested(S.cfg, t.dataset.k, t.value); cfgChanged(); }
    if (act === "set-num") { const n = Number(t.value); if (n >= 1) { setNested(S.cfg, t.dataset.k, n); cfgChanged(); } }
  });
  let histTimer = null;
  // Remember whether the "already out" list is open across re-renders. toggle doesn't bubble, so capture it.
  document.addEventListener("toggle", (ev) => { if (ev.target && ev.target.dataset && ev.target.dataset.act === "out-toggle") S.outOpen = ev.target.open; if (ev.target && ev.target.dataset && ev.target.dataset.act === "gen-subj-toggle") S.gen.subjOpen = ev.target.open; }, true);
  document.addEventListener("input", (ev) => {
    const sbi = ev.target.closest("[data-act='sb-name'],[data-act='sb-step-text'],[data-act='sb-step-ov']");
    if (sbi && S.sb.draft) {
      const d = S.sb.draft, a_ = sbi.dataset.act, s = d.steps[Number(sbi.dataset.i)];
      if (a_ === "sb-name") d.name = sbi.value;
      else if (s && a_ === "sb-step-text") s[sbi.dataset.k] = sbi.value;
      else if (s) s.override = { ...(s.override || {}), [sbi.dataset.k]: sbi.value };
      S.sb.confirm = false; sbTouched(); return;
    }
    const gq = ev.target.closest("[data-act='gen-seq-f'],[data-act='gen-seq-ov']");
    if (gq && S.gen.seq && gq.tagName !== "SELECT") {
      const v = seqVer();
      if (gq.dataset.act === "gen-seq-ov" && v !== "A") { const vv = varsOf(S.gen.seqAt)[v]; vv.ov = { ...(vv.ov || {}), [gq.dataset.k]: gq.value }; return; }
      const x = S.gen.seq.steps[S.gen.seqAt - 1]; if (!x) return;
      if (gq.dataset.act === "gen-seq-f") x[gq.dataset.k] = gq.value; else x.ov = { ...(x.ov || {}), [gq.dataset.k]: gq.value };
      return;
    }
    const pd = ev.target.closest("[data-act='prm-df']");
    if (pd && pd.tagName !== "SELECT") { const d = promptById(S.prm.editId); if (d) { d[pd.dataset.k] = pd.value; d.updatedAt = new Date().toISOString(); queueDraftSave(); } return; }
    const gt = ev.target.closest("[data-act='gen-text']");
    if (gt) {
      S.gen[gt.dataset.k] = gt.value; clearTimeout(histTimer);
      const id = gt.id;
      histTimer = setTimeout(() => { render(); const el = document.getElementById(id); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 350);
      return;
    }
    const gp = ev.target.closest("[data-act='gen-part']");
    if (gp && S.gen.parts) {
      const i = Number(gp.dataset.i); if (S.gen.parts[i]) S.gen.parts[i].text = gp.value;
      clearTimeout(histTimer);
      const id = gp.id, pos = gp.selectionStart;
      histTimer = setTimeout(() => { render(); const el = document.getElementById(id); if (el) { el.focus(); el.setSelectionRange(pos, pos); } }, 400);
      return;
    }
    const abt = ev.target.closest("[data-act='gen-ab-text']");
    if (abt) {
      S.gen.abVal = abt.value; S.gen.abOverride = {}; clearTimeout(histTimer);
      const id = abt.id;
      histTimer = setTimeout(() => { render(); const el = document.getElementById(id); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 350);
      return;
    }
    const sec = ev.target.closest("[data-act='gen-sec']");
    if (sec) {
      const o = genOut(curView() === "B" ? "B" : "A").out;
      if (o) {
        const ss = sysSections(o.systemPrompt), i = Number(sec.dataset.i);
        if (ss[i]) { ss[i].text = sec.value; const k = ovKey(); S.gen[k] = { ...(S.gen[k] || {}), systemPrompt: joinSections(ss) }; }
      }
      const id = sec.id, pos = sec.selectionStart; clearTimeout(histTimer);
      histTimer = setTimeout(() => { render(); const el = document.getElementById(id); if (el) { el.focus(); el.setSelectionRange(pos, pos); } }, 500);
      return;
    }
    const ov = ev.target.closest("[data-act='gen-ov']");
    if (ov) { const ok_ = ovKey(); S.gen[ok_] = { ...(S.gen[ok_] || {}), [ov.dataset.k]: ov.value }; if (!document.querySelector('.gen-ov-note')) { const id = ov.id, pos = ov.selectionStart; clearTimeout(histTimer); histTimer = setTimeout(() => { render(); const el = document.getElementById(id); if (el) { el.focus(); el.setSelectionRange(pos, pos); } }, 400); } return; }
    const af = ev.target.closest("[data-act='angle-f']");
    if (af && S.gen.angleEdit) { S.gen.angleEdit[af.dataset.k] = af.value; return; }
    const pq = ev.target.closest("[data-act='prm-q']");
    if (pq) {
      S.prm.q = pq.value; clearTimeout(histTimer);
      histTimer = setTimeout(() => { render(); const el = $("#prm-q"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 200);
      return;
    }
    if (ev.target.dataset && ev.target.dataset.act === "out-q") {
      S.outQ = ev.target.value; clearTimeout(histTimer);
      histTimer = setTimeout(() => { render(); const el = $("#out-q"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 200);
      return;
    }
    const r = ev.target.closest("[data-act='apply-reason'],[data-act='hist-q']");
    if (r && r.dataset.act === "apply-reason") { S.applyReason = r.value; return; }
    if (r && r.dataset.act === "hist-q") {
      S.historyQ = r.value; clearTimeout(histTimer);
      histTimer = setTimeout(() => { render(); const el = $("#hist-q"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 200);
      return;
    }
    const t = ev.target.closest("[data-act='filter']");
    if (!t || t.dataset.k !== "q") return;
    S.filters.q = t.value;
    clearTimeout(filterTimer);
    filterTimer = setTimeout(() => { render(); const el = $("#f-q"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 200);
  });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && (S.detail || S.confirm)) { S.detail = null; S.confirm = null; render(); } });

  boot();
})();
