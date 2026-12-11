// Sequence builder tests. All prompt text below is made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const SB = require("../src/seqbuild.js");
const G = require("../src/generator.js");

const csp = G.DEFAULT_ANGLES.find((a) => a.id === "csp");
const lic = G.DEFAULT_ANGLES.find((a) => a.id === "lic");

function draft(patch) {
  const d = SB.newSeqDraft({ name: "CSP licensing test", angleIds: ["csp", "lic"], ...(patch || {}) });
  d.steps.find((s) => SB.isEmail(s.type)).subject = "Microsoft licensing";
  return d;
}

test("presets number the email touchpoints first, second, ..., final", () => {
  const touches = (id) => SB.presetSteps(id).filter((s) => SB.isEmail(s.type)).map((s) => s.touch);
  assert.deepEqual(touches("email"), ["first", "second", "third", "final"]);
  assert.deepEqual(touches("mixed"), ["first", "second", "final"]);
  assert.deepEqual(touches("calls"), ["first"]);
});

test("retouch keeps a touch set by hand and forces the first email to a new thread", () => {
  const steps = SB.presetSteps("email");
  steps[2].touch = "first"; steps[2].touchSet = true;
  steps.splice(0, 1);
  SB.retouch(steps);
  assert.equal(steps[0].touch, "first");
  assert.equal(steps[0].thread, "new_thread");
  assert.equal(steps[1].touch, "first"); // hand set, kept
  assert.equal(steps[2].touch, "final");
});

test("copying an existing sequence keeps its shape, not its content", () => {
  const steps = SB.stepsFromExisting([
    { position: 1, type: "call", waitTime: 0, waitMode: "day" },
    { position: 2, type: "auto_email", waitTime: 0, waitMode: "hour" },
    { position: 3, type: "call", waitTime: 2, waitMode: "day" },
    { position: 4, type: "linkedin_step_connect", waitTime: 1, waitMode: "hour" },
    { position: 5, type: "mystery", waitTime: 1 },
  ]);
  assert.deepEqual(steps.map((s) => s.type), ["call", "auto_email", "call", "linkedin_step_connect"]);
  assert.equal(steps[1].waitMode, "hour");
  assert.equal(steps[1].touch, "first");
  assert.equal(steps[3].note, "");
});

test("each email step gets the Generator's prompt for its own touchpoint", () => {
  const d = draft({ shape: "email" });
  const b1 = SB.buildStep(d, d.steps[0], [csp, lic], null);
  const b4 = SB.buildStep(d, d.steps[3], [csp, lic], null);
  assert.ok(b1.systemPrompt.includes(G.TOUCHES.first));
  assert.ok(b4.systemPrompt.includes(G.TOUCHES.final));
  assert.ok(b1.systemPrompt.includes("CSP transfer & billing"));
  assert.equal(b1.subject, "Microsoft licensing");
  assert.equal(SB.buildStep(d, { type: "call" }, [csp], null), null);
});

test("hand edits on a step win over the generated prompt", () => {
  const d = draft({ shape: "email" });
  d.steps[1].override = { userPrompt: "Edited by hand." };
  assert.equal(SB.buildStep(d, d.steps[1], [csp], null).userPrompt, "Edited by hand.");
});

test("the payload is always inactive, enrolls nobody and carries every prompt", () => {
  const d = draft();
  const p = SB.toApolloPayload(d, [csp, lic], null, { scheduleId: "66203bd8183e310422980595" });
  assert.equal(p.active, false);
  assert.equal(p.contact_ids, undefined);
  assert.equal(p.emailer_schedule_id, "66203bd8183e310422980595");
  assert.equal(p.emailer_steps.length, 6);
  const emails = p.emailer_steps.filter((s) => SB.isEmail(s.type));
  for (const e of emails) {
    const tpl = e.emailer_touches[0].emailer_template;
    assert.equal(tpl.template_type, "prompt_template");
    assert.ok(tpl.subject.length > 0);
    assert.ok(tpl.body_html.length > 0);
    assert.ok(tpl.prompt_template.system_instructions.includes("Touchpoint"));
  }
  assert.equal(emails[1].emailer_touches[0].type, "reply_to_thread");
  const li = p.emailer_steps.find((s) => s.type === "linkedin_step_connect");
  assert.ok(li.emailer_touches[0].emailer_template.body_html.startsWith("<p>Hi {{first_name}}"));
  assert.deepEqual(SB.checkPayload(p), []);
});

test("checkPayload refuses anything that isn't safe to send", () => {
  const d = draft();
  const ok = SB.toApolloPayload(d, [csp], null, {});
  assert.ok(SB.checkPayload({ ...ok, active: true }).some((e) => /switched off/.test(e)));
  assert.ok(SB.checkPayload({ ...ok, contact_ids: ["x"] }).some((e) => /enroll/.test(e)));
  assert.ok(SB.checkPayload({ ...ok, name: " " }).some((e) => /name/.test(e)));
  const noPrompt = JSON.parse(JSON.stringify(ok));
  noPrompt.emailer_steps[0].emailer_touches[0].emailer_template.prompt_template.instructions = "";
  assert.ok(SB.checkPayload(noPrompt).some((e) => /Step 1: the prompt is empty/.test(e)));
  const callsOnly = { ...ok, emailer_steps: [{ type: "call", wait_time: 0 }] };
  assert.ok(SB.checkPayload(callsOnly).some((e) => /email step/.test(e)));
  d.steps[4].note = "x".repeat(301);
  const longNote = SB.toApolloPayload(d, [csp], null, {});
  assert.ok(SB.checkPayload(longNote).some((e) => /300 characters/.test(e)));
});

test("notes are escaped into the LinkedIn body", () => {
  const d = draft();
  d.steps[4].note = "Hi <b>there</b>\n\nSecond line";
  const li = SB.toApolloPayload(d, [csp], null, {}).emailer_steps[4];
  assert.equal(li.emailer_touches[0].emailer_template.body_html, "<p>Hi &lt;b&gt;there&lt;/b&gt;</p><p>Second line</p>");
});

test("day timeline counts hours as part of a day", () => {
  const steps = [SB.makeStep({ type: "auto_email", wait: 0 }), SB.makeStep({ type: "call", wait: 12, waitMode: "hour" }), SB.makeStep({ type: "call", wait: 14, waitMode: "hour" }), SB.makeStep({ type: "auto_email", wait: 3 })];
  assert.deepEqual(SB.dayOf(steps), [0, 0, 1, 4]);
});

test("copy issues flag banned words in subjects and notes", () => {
  const d = draft();
  d.steps[0].subject = "Leverage your licensing";
  d.steps[1].note = "Urgent call";
  const iss = SB.copyIssues(d);
  assert.deepEqual(iss.map((x) => x.step), [1, 2]);
  assert.ok(iss[0].words.includes("leverage"));
});
