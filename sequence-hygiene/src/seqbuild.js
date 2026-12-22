// Sequence builder (beta): turns one or more Generator angles into a whole multi-step sequence,
// with a generated prompt on every email step, saved as a local draft. Pure functions only.
//
// Creating the sequence in Apollo is planned, not switched on. toApolloPayload() builds the exact
// apollo_sequences_create input and checkPayload() guards it, so the day it is switched on the
// payload is already tested. Nothing in this file calls Apollo. The payload is always inactive and
// never enrolls anyone: activation and enrollment stay in Apollo, done by a person.
(function (root) {
  "use strict";
  const G = (typeof module !== "undefined" && module.exports) ? require("./generator.js") : root.SH_GEN;

  const STEP_TYPES = {
    auto_email: "Auto email",
    manual_email: "Manual email",
    call: "Call",
    linkedin_step_connect: "LinkedIn connect",
    linkedin_step_message: "LinkedIn message",
    linkedin_step_view_profile: "LinkedIn view profile",
    action_item: "Task",
  };
  const isEmail = (type) => type === "auto_email" || type === "manual_email";
  const hasNote = (type) => !isEmail(type);
  /** LinkedIn's own limit on a connection note. */
  const CONNECT_NOTE_MAX = 300;
  const WAIT_MODES = { day: "days", hour: "hours", minute: "minutes" };
  const PLACEHOLDER_BODY = "<p>Written by Apollo's AI from this step's prompt.</p>";

  let n = 0;
  const newId = (p) => `${p}${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

  // Step shapes. Waits are from the step before (step 1: from enrollment).
  const PRESETS = {
    mixed: { name: "Emails, calls and LinkedIn · 6 steps", steps: [
      { type: "auto_email", wait: 0 },
      { type: "call", wait: 0, note: "Call after the first email. Reference it in a sentence, then ask how they handle this today." },
      { type: "auto_email", wait: 3, thread: "reply_to_thread" },
      { type: "call", wait: 2 },
      { type: "linkedin_step_connect", wait: 3, note: "Hi {{first_name}}, I reached out by email about your Microsoft setup. Happy to connect here." },
      { type: "auto_email", wait: 4 },
    ] },
    email: { name: "Email only · 4 steps", steps: [
      { type: "auto_email", wait: 0 },
      { type: "auto_email", wait: 3, thread: "reply_to_thread" },
      { type: "auto_email", wait: 4, thread: "reply_to_thread" },
      { type: "auto_email", wait: 5 },
    ] },
    calls: { name: "Call led · 5 steps", steps: [
      { type: "call", wait: 0 },
      { type: "auto_email", wait: 0 },
      { type: "call", wait: 2 },
      { type: "call", wait: 2 },
      { type: "linkedin_step_connect", wait: 1, note: "Hi {{first_name}}, I tried you by phone about your Microsoft setup. Happy to connect here." },
    ] },
  };

  /** Which touchpoint an email step is: first, then second, third, and the last one is final. */
  function touchFor(i, count) {
    if (i === 0) return "first";
    if (count > 1 && i === count - 1) return "final";
    return i === 1 ? "second" : "third";
  }
  /** Re-number the touchpoints after steps are added, removed or reordered. A touch set by hand stays. */
  function retouch(steps) {
    const emails = steps.filter((s) => isEmail(s.type));
    emails.forEach((s, i) => {
      if (!s.touchSet) s.touch = touchFor(i, emails.length);
      if (i === 0) s.thread = "new_thread";
    });
    return steps;
  }
  function makeStep(x) {
    return { id: newId("st"), type: x.type, wait: Math.max(0, Math.round(Number(x.wait) || 0)), waitMode: WAIT_MODES[x.waitMode] ? x.waitMode : "day",
      touch: "", touchSet: false, direction: x.direction || "", angleId: x.angleId || "", thread: x.thread === "reply_to_thread" ? "reply_to_thread" : "new_thread", note: x.note || "", subject: "", override: {} };
  }
  function presetSteps(id) { return retouch((PRESETS[id] || PRESETS.mixed).steps.map(makeStep)); }
  /** The shape of a sequence already in Apollo (from the Prompt library's step list). Content is not copied. */
  function stepsFromExisting(apolloSteps) {
    const rows = (Array.isArray(apolloSteps) ? apolloSteps : []).filter((s) => STEP_TYPES[s.type]);
    let emails = 0;
    return retouch(rows.map((s) => makeStep({ type: s.type, wait: s.waitTime || 0, waitMode: s.waitMode || "day",
      thread: isEmail(s.type) && emails++ > 0 ? "reply_to_thread" : "new_thread" })));
  }

  function newSeqDraft(patch) {
    const p = patch || {};
    const now = new Date().toISOString();
    return { kind: "seqdraft", id: newId("sq"), name: p.name || "", angleIds: p.angleIds || [], sender: "sender" in p ? p.sender : "jack", length: p.length || "", cta: p.cta || "question",
      baseId: p.baseId || "", timing: p.timing || "", permissions: "team_can_use", shape: p.shape || "mixed", steps: p.steps || presetSteps(p.shape || "mixed"),
      createdAt: now, updatedAt: now, by: p.by || "", prepared: null };
  }

  /** The prompt one email step gets: the Generator's output for that touchpoint, plus any hand edits. */
  let lookupAngle = (id) => G.DEFAULT_ANGLES.find((a) => a.id === id);
  /** Where a step's own angle is looked up (the app passes its list, custom angles included). */
  function setAngleLookup(fn) { if (typeof fn === "function") lookupAngle = fn; }
  function buildStep(draft, step, angles, base) {
    if (!isEmail(step.type)) return null;
    const emails = draft.steps.filter((s) => isEmail(s.type));
    const idx = emails.indexOf(step), first = emails[0];
    const fixed = first && first.override && first.override.userPrompt;
    if (!angles.length && !fixed) return null;
    const subject = step.subject || (step.thread === "reply_to_thread" ? "" : firstSubject(draft));
    // Every later email is built from the first email's prompt: same format, with its own touch, open,
    // new assumption and close. The last one is the close out.
    if (idx > 0 && first) {
      const one = buildStep(draft, first, angles, base);
      if (one) {
        const final = step.touch === "final";
        const own = step.angleId && lookupAngle(step.angleId);
        const userPrompt = G.followOn(one.userPrompt, { step: idx + 1, final, angles, stepAngle: own || null, sender: draft.sender, timing: draft.timing, direction: step.direction });
        return { subject, systemPrompt: G.retouchSystem(one.systemPrompt, step.touch, own || null), userPrompt, ...(step.override || {}) };
      }
    }
    const built = G.generate(base || {}, angles, { sender: draft.sender, touch: step.touch, length: draft.length, cta: draft.cta, timing: draft.timing, subject });
    return { ...built, ...(step.override || {}) };
  }
  function firstSubject(draft) {
    const e = draft.steps.find((s) => isEmail(s.type) && s.subject);
    return e ? e.subject : "";
  }
  /** Day each step lands on, counted from enrollment. Hours and minutes count as part of a day. */
  function dayOf(steps) {
    let t = 0;
    return steps.map((s) => { t += s.waitMode === "hour" ? s.wait / 24 : s.waitMode === "minute" ? s.wait / 1440 : s.wait; return Math.floor(t); });
  }
  const defaultName = (angles) => (angles.length ? `${G.nameOf(angles)} · Outbound` : "");

  function escHtml(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function noteHtml(s) { return String(s || "").split(/\n{2,}/).map((p) => `<p>${escHtml(p).replace(/\n/g, "<br>")}</p>`).join(""); }

  /** The exact apollo_sequences_create input. Always inactive. Built from the steps and their prompts. */
  function toApolloPayload(draft, angles, base, opts) {
    const o = opts || {};
    const subj0 = firstSubject(draft) || draft.name;
    const steps = draft.steps.map((s) => {
      const out = { type: s.type, wait_time: s.wait, wait_mode: s.waitMode };
      if (isEmail(s.type)) {
        const b = buildStep(draft, s, angles, base) || {};
        out.emailer_touches = [{
          type: s.thread, status: "approved", include_signature: true,
          emailer_template: {
            template_type: "prompt_template",
            // Apollo requires a non-blank subject and body even when its AI writes the email.
            subject: b.subject || subj0,
            body_html: PLACEHOLDER_BODY,
            prompt_template: { instructions: b.userPrompt || "", system_instructions: b.systemPrompt || "" },
          },
        }];
      } else if (s.type === "linkedin_step_connect" || s.type === "linkedin_step_message") {
        out.emailer_touches = [{ status: "approved", emailer_template: { body_html: noteHtml(s.note) } }];
      } else if (s.note) {
        out.note = s.note;
      }
      return out;
    });
    const p = { name: draft.name, active: false, permissions: draft.permissions || "team_can_use", emailer_steps: steps };
    if (o.scheduleId) p.emailer_schedule_id = o.scheduleId;
    return p;
  }

  /** Everything that would stop the payload going to Apollo, in plain words. Empty means it is ready. */
  function checkPayload(p) {
    const errs = [];
    if (!p || typeof p !== "object") return ["No payload."];
    if (p.active !== false) errs.push("The sequence must be created switched off.");
    if (!String(p.name || "").trim()) errs.push("Give the sequence a name.");
    if (String(p.name || "").length > 200) errs.push("The name is over 200 characters.");
    const steps = Array.isArray(p.emailer_steps) ? p.emailer_steps : [];
    if (!steps.length) errs.push("Add at least one step.");
    if (steps.length > 25) errs.push("Apollo allows 25 steps at most.");
    if (!steps.some((s) => isEmail(s.type))) errs.push("Add at least one email step.");
    if (p.contact_ids || p.emailer_campaign_id) errs.push("The payload must not enroll anyone.");
    steps.forEach((s, i) => {
      const n = `Step ${i + 1}`;
      if (!STEP_TYPES[s.type]) errs.push(`${n}: unknown step type.`);
      if (!(s.wait_time >= 0)) errs.push(`${n}: the wait is missing.`);
      if (isEmail(s.type)) {
        const t = s.emailer_touches && s.emailer_touches[0], tpl = t && t.emailer_template, pt = tpl && tpl.prompt_template;
        if (!tpl || !String(tpl.subject || "").trim()) errs.push(`${n}: no subject.`);
        else if (tpl.subject.length > 200) errs.push(`${n}: the subject is over 200 characters.`);
        if (!pt || !String(pt.system_instructions || "").trim() || !String(pt.instructions || "").trim()) errs.push(`${n}: the prompt is empty.`);
        if (i === steps.findIndex((x) => isEmail(x.type)) && t && t.type === "reply_to_thread") errs.push(`${n}: the first email can't reply to a thread.`);
      }
      if (s.type === "linkedin_step_connect") {
        const body = s.emailer_touches && s.emailer_touches[0] && s.emailer_touches[0].emailer_template.body_html;
        const text = String(body || "").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
        if (text.length > CONNECT_NOTE_MAX) errs.push(`${n}: LinkedIn connection notes are ${CONNECT_NOTE_MAX} characters at most (this one is ${text.length}).`);
      }
    });
    return errs;
  }

  /** Banned or fear words in what a reader would see: subjects and notes. The prompts are checked in the Generator. */
  function copyIssues(draft) {
    const out = [];
    draft.steps.forEach((s, i) => {
      const words = [...G.copyCheck(s.subject || ""), ...G.copyCheck(s.note || "")];
      if (words.length) out.push({ step: i + 1, words: [...new Set(words.map((w) => (w.word || w).toString().toLowerCase()))] });
    });
    return out;
  }

  const api = { STEP_TYPES, WAIT_MODES, PRESETS, CONNECT_NOTE_MAX, PLACEHOLDER_BODY, isEmail, hasNote, touchFor, retouch, makeStep, presetSteps, stepsFromExisting,
    newSeqDraft, buildStep, setAngleLookup, dayOf, defaultName, toApolloPayload, checkPayload, copyIssues };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SH_SEQBUILD = api;
})(typeof window !== "undefined" ? window : globalThis);
