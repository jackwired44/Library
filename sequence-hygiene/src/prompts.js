// Sequence Control: the Prompts model. Pure functions only. No network, no DOM.
//
// One file per Apollo sequence: its email steps (A/B variants together), the prompt wording live in
// Apollo now, every wording it replaced with the dates it ran, and drafts. Ported from the Wired CIO
// Vault's Prompts tab (promptHistory.ts / apolloPrompts.ts), same rules.
//
// The load-bearing rule: a changed wording never overwrites the one it replaced. The old one is
// retired with a date and kept, so "what did we run, when, and for how long" has a real answer.
//
// STRICTLY ONE WAY, per Jack (2026-12-02), verbatim: "do not edit anything in apollo at all ever /
// unless i say so / we are only to update the prompts tab here with what is currently in apollo."
// Nothing here writes to Apollo. A draft is local and is never pushed.
(function (root) {
  const DAY = 86400000;
  const str = (v) => (typeof v === "string" ? v : "");
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null); // Apollo sends "loading" for some
  const rows = (v) => (Array.isArray(v) ? v : []);
  const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  let idN = 0;
  const newId = () => `p-${Date.now().toString(36)}-${(idN++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  // ----- product lines -----
  const LINES = { dynamics365: "Dynamics 365", m365Tenant: "M365 / Azure", general: "General" };
  function lineFromSequenceName(name) {
    const n = String(name || "").toLowerCase();
    if (/dynamic|d365|business central|erp|crm/.test(n)) return "dynamics365";
    if (/m365|microsoft 365|azure|licens/.test(n)) return "m365Tenant";
    return "general";
  }
  const lineLabel = (line) => LINES[line] || LINES.general;
  function cleanTags(input) {
    const raw = Array.isArray(input) ? input : String(input || "").split(",");
    const seen = new Set(), out = [];
    for (const t of raw) {
      const v = String(t).replace(/\s+/g, " ").trim();
      if (!v || v.length > 40 || seen.has(v.toLowerCase())) continue;
      seen.add(v.toLowerCase()); out.push(v);
    }
    return out.slice(0, 12);
  }

  // ----- identity -----
  /** One place a prompt lives: sequence + step ("Step 2 auto email, variant A"). */
  const slotKeyOf = (sequence, step) => `${norm(sequence)}||${norm(step)}`;
  const slotOf = (p) => p.slot || slotKeyOf(p.sequence, p.step);
  /** Same words = same version; whitespace at the ends is not a change. */
  function promptTextOf(p) {
    const t = (s) => String(s || "").replace(/\r\n/g, "\n").trim();
    return `${t(p.subject)}\u0000${t(p.systemPrompt)}\u0000${t(p.userPrompt)}`;
  }
  const isDraft = (p) => (p.origin || (p.seedId ? "apollo" : "draft")) === "draft";
  const isFromApollo = (p) => !isDraft(p);
  const isActive = (p) => isFromApollo(p) && !p.retiredAt;

  function withHistoryFields(p) {
    if (p.slot && p.firstSeenAt && p.lastSeenAt && p.origin && p.folder !== undefined) return p;
    const line = p.line || lineFromSequenceName(p.sequence);
    return {
      ...p,
      slot: p.slot || slotKeyOf(p.sequence, p.step),
      origin: p.origin || (p.seedId ? "apollo" : "draft"),
      firstSeenAt: p.firstSeenAt || p.createdAt,
      lastSeenAt: p.lastSeenAt || p.updatedAt || p.createdAt,
      line, tags: p.tags || [], folder: p.folder || lineLabel(line), archivedAt: p.archivedAt || null,
    };
  }

  // ----- reading one sequence out of apollo_emailer_campaigns_show -----
  const VARIANTS = "ABCDEFGH";
  /** Flatten one sequence's email steps into the prompts running in them. Only email steps carry a
   *  prompt; a call note or a LinkedIn message is not one. A step holding a literal hand-written email
   *  is recorded as the wording that runs there, flagged. */
  function promptsFromCampaign(payload) {
    const campaign = (payload && payload.emailer_campaign) || {};
    const sequence = str(campaign.name), sequenceId = str(campaign.id);
    const touches = rows(payload && payload.emailer_touches);
    const templates = new Map(rows(payload && payload.emailer_templates).map((t) => [str(t.id), t]));
    const out = [];
    for (const step of rows(payload && payload.emailer_steps)) {
      const type = str(step.type);
      if (!/email/.test(type)) continue;
      const mine = touches.filter((t) => str(t.emailer_step_id) === str(step.id));
      mine.forEach((touch, i) => {
        const tpl = templates.get(str(touch.emailer_template_id));
        if (!tpl) return;
        const pt = tpl.prompt_template || {};
        const system = str(pt.system_instructions), user = str(pt.instructions), body = str(tpl.body_text);
        if (!system && !user && !body) return;
        const variant = mine.length > 1 ? `, variant ${VARIANTS[i] || i + 1}` : "";
        out.push({
          sequence, sequenceId,
          step: `Step ${num(step.position) ?? i + 1} ${type.replace(/_/g, " ")}${variant}`,
          subject: str(tpl.subject), systemPrompt: system, userPrompt: user || (system ? "" : body),
          isLiteralBody: !system && !user, apolloStatus: str(touch.status), touchId: str(touch.id), templateId: str(tpl.id),
          // Apollo's own stamp for when the wording last changed: the honest start date for a version.
          apolloUpdatedAt: str(tpl.updated_at) || str(tpl.created_at) || null,
          stats: { delivered: num(touch.unique_delivered), opened: num(touch.unique_opened), replied: num(touch.unique_replied),
            demoed: num(touch.unique_demoed), openRate: num(touch.open_rate), replyRate: num(touch.reply_rate) },
        });
      });
    }
    return out;
  }
  /** Every step of the sequence, email or not, so a file reads as the whole touchpoint process. */
  function stepsFromCampaign(payload) {
    return rows(payload && payload.emailer_steps).map((s) => ({ position: num(s.position), type: str(s.type), waitTime: num(s.wait_time), waitMode: str(s.wait_mode) }))
      .sort((a, b) => (a.position || 0) - (b.position || 0));
  }

  // ----- the sync fold -----
  /** Apollo keeps performance per TOUCH, not per wording: when a template is swapped into an existing
   *  step the counts carry on. These are the step's totals across every wording, and the UI says so. */
  function statsOnto(p, a) {
    if (!a.stats) return p;
    const pct = (v) => (v == null ? null : Math.round(v * 1000) / 10);
    return { ...p, sent: a.stats.delivered, opened: a.stats.opened, replied: a.stats.replied, openRate: pct(a.stats.openRate), replyRate: pct(a.stats.replyRate), meetings: a.stats.demoed };
  }
  function versionFrom(a, now, startedAt) {
    const line = lineFromSequenceName(a.sequence);
    return statsOnto({
      id: newId(), slot: slotKeyOf(a.sequence, a.step), origin: "apollo", title: `${a.sequence} · ${a.step}`,
      sequence: a.sequence, sequenceId: a.sequenceId, step: a.step,
      subject: a.subject, systemPrompt: a.systemPrompt, userPrompt: a.userPrompt,
      apolloStatus: a.apolloStatus, apolloTouchId: a.touchId, isLiteralBody: !!a.isLiteralBody,
      line, tags: [], folder: lineLabel(line), archivedAt: null, notes: "",
      firstSeenAt: startedAt, lastSeenAt: now, retiredAt: null, createdAt: now, updatedAt: now,
    }, a);
  }
  /**
   * Fold what Apollo has now into the stored history.
   * - A slot with no active version gets one.
   * - Same wording: the run is extended (lastSeenAt), status and numbers refreshed, renames followed.
   * - Different wording: the active version is RETIRED with today's date and kept; the new one starts.
   * - A slot gone from a sequence we actually read is retired. `sequencesRead` makes that safe: a sync of
   *   one sequence never retires another's prompts, and a sequence that failed to read is never in it.
   */
  function syncPromptsFromApollo(stored, incoming, sequencesRead, nowIso) {
    const now = nowIso || new Date().toISOString();
    const byId = new Map(stored.map(withHistoryFields).map((p) => [p.id, p]));
    const changed = new Map(), added = [], replaced = [], retired = [];
    let unchanged = 0;
    const put = (p) => { byId.set(p.id, p); changed.set(p.id, p); };
    // Apollo's touch id survives a sequence rename or a step renumber, both of which change the slot key.
    const touchOf = (p) => p.apolloTouchId || "";
    const activeByTouch = (t) => (t ? [...byId.values()].find((p) => isActive(p) && touchOf(p) === t) : undefined);
    // A version whose touch is still in this read belongs to that touch. It is never taken by slot for a
    // new touch listed ahead of it (Z, X, Y after X, Y), or X and Y would be retired with unchanged wording.
    const incomingTouches = new Set(incoming.map((a) => a.touchId).filter(Boolean));
    const activeInFree = (slot) => [...byId.values()].find((p) => slotOf(p) === slot && isActive(p) && !(touchOf(p) && incomingTouches.has(touchOf(p))));
    const seen = new Set();
    for (const a of incoming) {
      const slot = slotKeyOf(a.sequence, a.step);
      seen.add(slot);
      const live = activeByTouch(a.touchId) || activeInFree(slot);
      if (live) seen.add(slotOf(live));
      if (!live) { const v = versionFrom(a, now, a.apolloUpdatedAt || now); put(v); added.push(v); continue; }
      if (promptTextOf(live) === promptTextOf(a)) {
        unchanged++;
        put(statsOnto({ ...live, lastSeenAt: now, apolloStatus: a.apolloStatus, sequence: a.sequence, step: a.step, slot,
          title: `${a.sequence} · ${a.step}`, sequenceId: a.sequenceId || live.sequenceId, apolloTouchId: a.touchId || live.apolloTouchId }, a));
        continue;
      }
      const old = { ...live, retiredAt: now, updatedAt: now };
      put(old);
      const v = versionFrom(a, now, a.apolloUpdatedAt && a.apolloUpdatedAt > (live.firstSeenAt || "") ? a.apolloUpdatedAt : now);
      // Keep the folder, tags and archive choice made on the old version.
      v.folder = live.folder || v.folder; v.tags = live.tags || []; v.archivedAt = live.archivedAt || null;
      put(v);
      replaced.push({ old, now: v });
    }
    const read = new Set(sequencesRead.map(norm));
    for (const p of [...byId.values()]) {
      if (!isActive(p) || seen.has(slotOf(p)) || !read.has(norm(p.sequence))) continue;
      const off = { ...p, retiredAt: now, updatedAt: now };
      put(off); retired.push(off);
    }
    return { prompts: [...byId.values()], added, replaced, retired, unchanged, changed: [...changed.values()] };
  }

  // ----- reading it back -----
  function splitStepLabel(step) {
    const m = /^(.*?),\s*variant\s+(\S+)\s*$/i.exec(String(step || "").trim());
    return m ? { base: m[1].trim(), variant: m[2].toUpperCase() } : { base: String(step || "").trim(), variant: "" };
  }
  const stepLabelFor = (base, variant) => (String(variant || "").trim() ? `${base.trim()}, variant ${variant.trim().toUpperCase()}` : String(base || "").trim());
  const stepNum = (s) => { const m = /step\s*(\d+)/i.exec(s || ""); return m ? Number(m[1]) : null; };
  const stepRank = (s) => (stepNum(s) ?? 99) * 10 + (/variant\s*b/i.test(s || "") ? 1 : 0);
  const byDesc = (k) => (a, b) => String(b[k] || "").localeCompare(String(a[k] || ""));

  /** One file per sequence. A sequence gone from Apollo keeps its file: looking back is the point. */
  function sequenceFiles(prompts) {
    const files = new Map();
    for (const raw of prompts) {
      const p = withHistoryFields(raw);
      const name = p.sequence || "No sequence";
      let f = files.get(name.toLowerCase());
      if (!f) { f = { sequence: name, sequenceId: "", slots: [], drafts: [], folder: "", archivedCount: 0, total: 0, lastSeenAt: null }; files.set(name.toLowerCase(), f); }
      if (p.sequenceId) f.sequenceId = p.sequenceId;
      if (!f.folder && p.folder) f.folder = p.folder;
      f.total++; if (p.archivedAt) f.archivedCount++;
      const key = slotOf(p);
      const slotFor = () => { let s = f.slots.find((x) => x.key === key); if (!s) { s = { key, step: p.step || "—", active: null, past: [], drafts: [], live: [] }; f.slots.push(s); } return s; };
      if (isDraft(p)) { if (String(p.step || "").trim()) slotFor().drafts.push(p); else f.drafts.push(p); continue; }
      const s = slotFor();
      (isActive(p) ? s.live : s.past).push(p);
      if (p.lastSeenAt && (!f.lastSeenAt || p.lastSeenAt > f.lastSeenAt)) f.lastSeenAt = p.lastSeenAt;
    }
    for (const f of files.values()) {
      f.slots.sort((a, b) => stepRank(a.step) - stepRank(b.step) || a.step.localeCompare(b.step));
      for (const s of f.slots) {
        // Two versions with no end date: the same step recorded on different days before versions
        // existed. Newest wins; the older ran until the next one started.
        s.live.sort((a, b) => String(b.firstSeenAt || b.createdAt).localeCompare(String(a.firstSeenAt || a.createdAt)));
        s.active = s.live[0] || null;
        for (let i = 1; i < s.live.length; i++) s.past.push({ ...s.live[i], retiredAt: s.live[i - 1].firstSeenAt || s.live[i - 1].createdAt });
        s.past.sort(byDesc("retiredAt")); s.drafts.sort(byDesc("updatedAt"));
      }
      f.drafts.sort(byDesc("updatedAt"));
      f.activeCount = f.slots.filter((s) => s.active).length;
      f.pastCount = f.slots.reduce((n, s) => n + s.past.length, 0);
      f.draftCount = f.drafts.length + f.slots.reduce((n, s) => n + s.drafts.length, 0);
      f.archived = f.total > 0 && f.archivedCount >= f.total;
      if (!f.folder) f.folder = lineLabel(lineFromSequenceName(f.sequence));
    }
    return [...files.values()].sort((a, b) => Number(!!b.activeCount) - Number(!!a.activeCount) || a.sequence.localeCompare(b.sequence));
  }
  /** A step and its A/B variants together, in touchpoint order. */
  function stepGroups(file) {
    const out = [];
    for (const slot of file.slots) {
      const { base, variant } = splitStepLabel(slot.step);
      let g = out.find((x) => x.base.toLowerCase() === base.toLowerCase());
      if (!g) { g = { base, position: stepNum(base), variants: [] }; out.push(g); }
      g.variants.push({ variant, slot });
    }
    for (const g of out) g.variants.sort((a, b) => a.variant.localeCompare(b.variant));
    return out;
  }
  function promptFolders(files) {
    const out = [];
    for (const f of files) {
      const name = f.folder || "Unfiled";
      let g = out.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (!g) { g = { name, files: [], activeCount: 0, draftCount: 0, archived: true }; out.push(g); }
      g.files.push(f); g.activeCount += f.activeCount; g.draftCount += f.draftCount;
      if (!f.archived) g.archived = false;
    }
    return out.sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name));
  }

  // ----- "for how long" -----
  const parse = (s) => { const t = Date.parse(String(s || "")); return Number.isFinite(t) ? t : null; };
  /** null when we cannot say, never a 0 that would read as "never used". */
  function runDays(p, nowIso) {
    const from = parse(p.firstSeenAt || p.createdAt);
    const to = parse(p.retiredAt) ?? parse(nowIso || new Date().toISOString());
    return from == null || to == null ? null : Math.max(0, Math.round((to - from) / DAY));
  }
  function runLabel(p, nowIso) {
    const d = runDays(p, nowIso);
    const span = d == null ? "" : d === 0 ? "under a day" : d === 1 ? "1 day" : `${d} days`;
    const on = (s) => { const t = parse(s); return t == null ? "?" : new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }); };
    return p.retiredAt ? `${on(p.firstSeenAt)} to ${on(p.retiredAt)}${span ? ` · ${span}` : ""}` : `since ${on(p.firstSeenAt)}${span ? ` · ${span}` : ""}`;
  }

  // ----- seeds and drafts -----
  /** Seeds not stored yet and not deleted on purpose. A stored seed (perhaps edited) is never touched. */
  function seedsToAdd(seeds, at, haveIds, dismissed) {
    return seeds.filter((s) => !haveIds.has(s.id) && !dismissed.has(s.id)).map((s) => {
      const on = s.at || at, when = `${on}T12:00:00.000Z`;
      const line = lineFromSequenceName(s.sequence);
      return {
        id: s.id, seedId: s.id, title: s.title, sequence: s.sequence, step: s.step, subject: s.subject,
        systemPrompt: s.systemPrompt, userPrompt: s.userPrompt, apolloStatus: s.apolloStatus,
        notes: `Copied word for word from Apollo on ${on}${s.apolloStatus === "to_be_reviewed" ? " (not approved in Apollo yet)" : ""}.`,
        slot: slotKeyOf(s.sequence, s.step), origin: "apollo", firstSeenAt: when, lastSeenAt: when, retiredAt: null,
        line, tags: [], folder: lineLabel(line), archivedAt: null, createdAt: when, updatedAt: when,
      };
    });
  }
  function newDraft(patch) {
    const now = new Date().toISOString();
    const line = lineFromSequenceName((patch && patch.sequence) || "");
    return { id: newId(), origin: "draft", title: "", sequence: "", step: "", subject: "", systemPrompt: "", userPrompt: "",
      notes: "", line, tags: [], folder: "", archivedAt: null, createdAt: now, updatedAt: now, ...patch };
  }
  /** Line-level comparison for "compare with live": which lines are new, which are gone. */
  function diffLines(a, b) {
    const A = String(a || "").split("\n"), B = String(b || "").split("\n");
    const inA = new Set(A), inB = new Set(B);
    return { added: B.filter((l) => l.trim() && !inA.has(l)), removed: A.filter((l) => l.trim() && !inB.has(l)) };
  }

  /** Which of subject / system / user differ between a draft and what it was copied from. */
  function changedFields(draft, base) {
    if (!base) return [];
    const norm = (v) => String(v || "").replace(/\r/g, "").trim();
    return [["subject", "Subject"], ["systemPrompt", "System prompt"], ["userPrompt", "User prompt"]]
      .filter(([k]) => norm(draft[k]) !== norm(base[k])).map(([, n]) => n);
  }
  /** The draft's frozen copy of what it started from, so "changed" stays honest after live moves on. */
  function baseSnapshot(p, variant) {
    return p ? { id: p.id, step: p.step || "", variant: variant || "", subject: p.subject || "", systemPrompt: p.systemPrompt || "", userPrompt: p.userPrompt || "", firstSeenAt: p.firstSeenAt || p.createdAt || null } : null;
  }

  const api = {
    changedFields, baseSnapshot,
    LINES, lineFromSequenceName, lineLabel, cleanTags, slotKeyOf, slotOf, promptTextOf, isDraft, isFromApollo, isActive,
    withHistoryFields, promptsFromCampaign, stepsFromCampaign, syncPromptsFromApollo, splitStepLabel, stepLabelFor,
    sequenceFiles, stepGroups, promptFolders, runDays, runLabel, seedsToAdd, newDraft, diffLines,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SH_PROMPTS = api;
})(typeof window !== "undefined" ? window : globalThis);
