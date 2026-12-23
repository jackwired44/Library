// Prompts model tests. Every sequence, template and number below is made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../src/prompts.js");
const SEEDS = require("../src/promptSeeds.js");

const campaign = (over = {}) => ({
  emailer_campaign: { id: "c1", name: "Test Dynamics Seq" },
  emailer_steps: [
    { id: "s1", position: 1, type: "call", wait_time: 0, wait_mode: "day" },
    { id: "s2", position: 2, type: "auto_email", wait_time: 1, wait_mode: "hour" },
    { id: "s3", position: 3, type: "auto_email", wait_time: 2, wait_mode: "day" },
  ],
  emailer_touches: [
    { id: "t2a", emailer_step_id: "s2", emailer_template_id: "e2a", status: "approved", unique_delivered: 100, unique_opened: 20, unique_replied: 4, unique_demoed: 1, open_rate: 0.2, reply_rate: 0.04 },
    { id: "t2b", emailer_step_id: "s2", emailer_template_id: "e2b", status: "approved", unique_delivered: "loading", open_rate: "loading" },
    { id: "t3", emailer_step_id: "s3", emailer_template_id: "e3", status: "to_be_reviewed" },
  ],
  emailer_templates: [
    { id: "e2a", subject: "Hello A", body_text: "", updated_at: "2026-11-01T00:00:00Z", prompt_template: { system_instructions: "sys A", instructions: "user A" } },
    { id: "e2b", subject: "Hello B", body_text: "", prompt_template: { system_instructions: "sys B", instructions: "user B" } },
    { id: "e3", subject: "Plain", body_text: "Hi there, literal email." },
  ],
  ...over,
});

test("reads only email steps, letters A/B, flags a literal body, keeps 'loading' as unknown", () => {
  const out = P.promptsFromCampaign(campaign());
  assert.equal(out.length, 3);
  assert.deepEqual(out.map((p) => p.step), ["Step 2 auto email, variant A", "Step 2 auto email, variant B", "Step 3 auto email"]);
  assert.equal(out[2].isLiteralBody, true);
  assert.equal(out[2].userPrompt, "Hi there, literal email.");
  assert.equal(out[1].stats.delivered, null);
  assert.equal(out[1].stats.openRate, null);
  assert.equal(out[0].stats.delivered, 100);
});

test("steps come back in order with waits", () => {
  const st = P.stepsFromCampaign(campaign());
  assert.deepEqual(st.map((s) => [s.position, s.type]), [[1, "call"], [2, "auto_email"], [3, "auto_email"]]);
  assert.equal(st[1].waitMode, "hour");
});

test("first sync adds; same text extends the run and refreshes numbers; never duplicates", () => {
  const inc = P.promptsFromCampaign(campaign());
  const a = P.syncPromptsFromApollo([], inc, ["Test Dynamics Seq"], "2026-12-01T00:00:00.000Z");
  assert.equal(a.added.length, 3);
  assert.equal(a.prompts.find((p) => p.subject === "Hello A").firstSeenAt, "2026-11-01T00:00:00Z");
  assert.equal(a.prompts.find((p) => p.subject === "Hello A").openRate, 20);
  const b = P.syncPromptsFromApollo(a.prompts, inc, ["Test Dynamics Seq"], "2026-12-03T00:00:00.000Z");
  assert.equal(b.added.length, 0); assert.equal(b.unchanged, 3); assert.equal(b.prompts.length, 3);
  assert.equal(b.prompts.find((p) => p.subject === "Hello A").lastSeenAt, "2026-12-03T00:00:00.000Z");
});

test("changed wording retires the old version with a date and keeps it", () => {
  const first = P.syncPromptsFromApollo([], P.promptsFromCampaign(campaign()), ["Test Dynamics Seq"], "2026-12-01T00:00:00.000Z").prompts;
  const c = campaign(); c.emailer_templates[0] = { ...c.emailer_templates[0], prompt_template: { system_instructions: "sys A v2", instructions: "user A" }, updated_at: "2026-12-02T00:00:00Z" };
  const r = P.syncPromptsFromApollo(first, P.promptsFromCampaign(c), ["Test Dynamics Seq"], "2026-12-03T00:00:00.000Z");
  assert.equal(r.replaced.length, 1);
  const slot = r.prompts.filter((p) => p.step === "Step 2 auto email, variant A");
  assert.equal(slot.length, 2);
  const old = slot.find((p) => p.systemPrompt === "sys A");
  assert.equal(old.retiredAt, "2026-12-03T00:00:00.000Z");
  assert.equal(slot.find((p) => p.systemPrompt === "sys A v2").retiredAt, null);
});

test("a rename keeps the same version, matched by Apollo's touch id", () => {
  const first = P.syncPromptsFromApollo([], P.promptsFromCampaign(campaign()), ["Test Dynamics Seq"], "2026-12-01T00:00:00.000Z").prompts;
  const c = campaign({ emailer_campaign: { id: "c1", name: "Renamed Seq" } });
  const r = P.syncPromptsFromApollo(first, P.promptsFromCampaign(c), ["Renamed Seq"], "2026-12-02T00:00:00.000Z");
  assert.equal(r.added.length, 0); assert.equal(r.replaced.length, 0); assert.equal(r.retired.length, 0);
  assert.ok(r.prompts.every((p) => p.sequence === "Renamed Seq"));
});

test("a new A/B variant listed first never retires the unchanged ones (v79)", () => {
  const first = P.syncPromptsFromApollo([], P.promptsFromCampaign(campaign()), ["Test Dynamics Seq"], "2026-12-01T00:00:00.000Z").prompts;
  const c = campaign();
  c.emailer_touches = [{ id: "t2z", emailer_step_id: "s2", emailer_template_id: "e2z", status: "approved" }, ...c.emailer_touches];
  c.emailer_templates = [{ id: "e2z", subject: "Hello Z", body_text: "", prompt_template: { system_instructions: "sys Z", instructions: "user Z" } }, ...c.emailer_templates];
  const r = P.syncPromptsFromApollo(first, P.promptsFromCampaign(c), ["Test Dynamics Seq"], "2026-12-05T00:00:00.000Z");
  assert.equal(r.replaced.length, 0, r.replaced.map((x) => `${x.old.userPrompt} -> ${x.now.userPrompt}`).join(", "));
  assert.equal(r.added.length, 1); assert.equal(r.added[0].userPrompt, "user Z");
  assert.equal(r.unchanged, 3); assert.equal(r.retired.length, 0);
  const a = r.prompts.find((p) => p.userPrompt === "user A" && !p.retiredAt);
  assert.equal(a.firstSeenAt, "2026-11-01T00:00:00Z");
  assert.equal(r.prompts.filter((p) => p.retiredAt).length, 0);
});

test("a step gone from a sequence that was read is retired; an unread sequence is never touched", () => {
  const first = P.syncPromptsFromApollo([], P.promptsFromCampaign(campaign()), ["Test Dynamics Seq"], "2026-12-01T00:00:00.000Z").prompts;
  const c = campaign(); c.emailer_touches = c.emailer_touches.filter((t) => t.id !== "t3");
  const r = P.syncPromptsFromApollo(first, P.promptsFromCampaign(c), ["Test Dynamics Seq"], "2026-12-02T00:00:00.000Z");
  assert.equal(r.retired.length, 1);
  // Failed read: nothing incoming, sequence not in the read list, so nothing retires.
  const f = P.syncPromptsFromApollo(first, [], [], "2026-12-02T00:00:00.000Z");
  assert.equal(f.retired.length, 0);
  assert.ok(f.prompts.every((p) => !p.retiredAt));
});

test("files group A/B under one step, put drafts on their step, and count", () => {
  const ps = P.syncPromptsFromApollo([], P.promptsFromCampaign(campaign()), ["Test Dynamics Seq"], "2026-12-01T00:00:00.000Z").prompts;
  ps.push(P.newDraft({ sequence: "Test Dynamics Seq", step: "Step 3 auto email", subject: "draft", slot: P.slotKeyOf("Test Dynamics Seq", "Step 3 auto email") }));
  ps.push(P.newDraft({ sequence: "Test Dynamics Seq", subject: "loose" }));
  const [f] = P.sequenceFiles(ps);
  assert.equal(f.activeCount, 3); assert.equal(f.draftCount, 2); assert.equal(f.drafts.length, 1);
  const groups = P.stepGroups(f);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].variants.map((v) => v.variant), ["A", "B"]);
  assert.equal(groups[1].variants[0].slot.drafts.length, 1);
});

test("archived folders sort last; product line comes from the sequence name", () => {
  const files = [{ sequence: "x", folder: "Zed", activeCount: 1, draftCount: 0, archived: false }, { sequence: "y", folder: "Alpha", activeCount: 0, draftCount: 0, archived: true }];
  assert.deepEqual(P.promptFolders(files).map((g) => g.name), ["Zed", "Alpha"]);
  assert.equal(P.lineFromSequenceName("Carly Dynamics Sequence"), "dynamics365");
  assert.equal(P.lineFromSequenceName("Jack M365 Sequence"), "m365Tenant");
  assert.equal(P.lineFromSequenceName("Main Recycled"), "general");
});

test("run length is null when unknown, never 0", () => {
  assert.equal(P.runDays({}, "2026-12-01T00:00:00Z"), null);
  assert.equal(P.runDays({ firstSeenAt: "2026-11-21T00:00:00Z" }, "2026-12-01T00:00:00Z"), 10);
  assert.equal(P.runDays({ firstSeenAt: "2026-11-21T00:00:00Z", retiredAt: "2026-11-24T00:00:00Z" }), 3);
});

test("seeds: added once, never re-added when stored or deleted on purpose", () => {
  const all = P.seedsToAdd(SEEDS.SEEDS, SEEDS.AT, new Set(), new Set());
  assert.equal(all.length, SEEDS.SEEDS.length);
  assert.ok(all.every((p) => p.origin === "apollo" && p.firstSeenAt === `${(SEEDS.SEEDS.find((s) => s.id === p.id) || {}).at || SEEDS.AT}T12:00:00.000Z`));
  const id = SEEDS.SEEDS[0].id;
  assert.equal(P.seedsToAdd(SEEDS.SEEDS, SEEDS.AT, new Set([id]), new Set()).length, SEEDS.SEEDS.length - 1);
  assert.equal(P.seedsToAdd(SEEDS.SEEDS, SEEDS.AT, new Set(), new Set([id])).length, SEEDS.SEEDS.length - 1);
});

test("a synced seed lines up with Apollo's step label instead of duplicating", () => {
  const s = SEEDS.SEEDS[0];
  const stored = P.seedsToAdd([s], SEEDS.AT, new Set(), new Set());
  const inc = [{ sequence: s.sequence, sequenceId: "c9", step: s.step, subject: s.subject, systemPrompt: s.systemPrompt, userPrompt: s.userPrompt, touchId: "tx", apolloStatus: "approved" }];
  const r = P.syncPromptsFromApollo(stored, inc, [s.sequence], "2026-12-04T00:00:00.000Z");
  assert.equal(r.added.length, 0); assert.equal(r.unchanged, 1); assert.equal(r.prompts.length, 1);
});

test("tags are cleaned; diff shows added and removed lines", () => {
  assert.deepEqual(P.cleanTags("short, Short ,  question close,"), ["short", "question close"]);
  assert.deepEqual(P.diffLines("a\nb", "a\nc"), { added: ["c"], removed: ["b"] });
});
