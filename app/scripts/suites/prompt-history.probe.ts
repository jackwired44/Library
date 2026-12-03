// Prompt version history. Per Jack (2026-12-02): "i want a file for each
// sequence where i can add draft prompts prompts that ghave been used whats
// activce etc" and "this is where i store my prompts and can see what is
// used when and for how long".
//
// The rule that matters most here: a changed prompt NEVER overwrites the one
// it replaced. The old wording is kept, dated at both ends.
import type { EmailPrompt } from "../../src/lib/emailPrompts";
import {
  promptFolders, promptTextOf, runDays, runLabel, sequenceFiles, slotKeyOf, splitStepLabel,
  stepGroups, stepLabelFor, syncPromptsFromApollo, withHistoryFields, type ApolloPrompt,
} from "../../src/lib/promptHistory";
import { productAreaOf, promptsFromCampaign } from "../../src/lib/apolloPrompts";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d = "") => { if (c) { pass++; } else { fail++; console.log(`  FAIL ${n}${d ? " — " + d : ""}`); } };

const T0 = "2026-11-20T12:00:00.000Z";
const T1 = "2026-12-02T12:00:00.000Z";
const T2 = "2026-12-20T12:00:00.000Z";

const apollo = (p: Partial<ApolloPrompt> = {}): ApolloPrompt => ({
  sequence: "Jacks Dynamics Sequence", sequenceId: "seq1", step: "Step 2 auto email, variant A",
  productArea: "Dynamics 365", subject: "Microsoft Solutions",
  systemPrompt: "SYSTEM ONE", userPrompt: "USER ONE", apolloStatus: "approved", touchId: "t1", ...p,
});
const READ = ["Jacks Dynamics Sequence"];

// ---------------------------------------------------------------- the basics
{
  const r = syncPromptsFromApollo([], [apollo()], READ, T0);
  ok("a first sync records the live wording", r.added.length === 1 && r.prompts.length === 1);
  ok("  ...as active", !r.prompts[0].retiredAt && r.prompts[0].origin === "apollo");
  ok("  ...dated from Apollo's own stamp when it has one",
    syncPromptsFromApollo([], [apollo({ apolloUpdatedAt: "2026-11-12T17:56:02.050Z" })], READ, T0).prompts[0].firstSeenAt === "2026-11-12T17:56:02.050Z");
}

// ------------------------------------------------- unchanged extends the run
{
  const a = syncPromptsFromApollo([], [apollo()], READ, T0);
  const b = syncPromptsFromApollo(a.prompts, [apollo()], READ, T1);
  ok("the same wording is not duplicated", b.prompts.length === 1 && b.unchanged === 1 && b.added.length === 0);
  ok("  ...its run is extended, not restarted",
    b.prompts[0].firstSeenAt === T0 && b.prompts[0].lastSeenAt === T1, JSON.stringify([b.prompts[0].firstSeenAt, b.prompts[0].lastSeenAt]));
  ok("  ...and 'for how long' is the whole run", runDays(b.prompts[0], T1) === 12, String(runDays(b.prompts[0], T1)));
}

// ------------------------------------------- a change keeps BOTH, with dates
{
  const a = syncPromptsFromApollo([], [apollo()], READ, T0);
  const b = syncPromptsFromApollo(a.prompts, [apollo({ userPrompt: "USER TWO" })], READ, T1);
  ok("a changed wording is a new version", b.replaced.length === 1 && b.prompts.length === 2);
  const old = b.prompts.find((p) => p.userPrompt === "USER ONE")!;
  const now = b.prompts.find((p) => p.userPrompt === "USER TWO")!;
  ok("  ...the old wording is KEPT, never overwritten", !!old);
  ok("  ...retired with today's date", old.retiredAt === T1);
  ok("  ...and reads as how long it ran", runLabel(old, T2).includes("12 days"), runLabel(old, T2));
  ok("  ...the new one is active and starts now", !now.retiredAt && now.firstSeenAt === T1);
  ok("  ...both sit in the same slot", old.slot === now.slot);
  ok("  ...the old one no longer says 'live'", old.verdict === "retired");
}

// --------------------------------------------------- whitespace is no change
{
  const a = syncPromptsFromApollo([], [apollo()], READ, T0);
  const b = syncPromptsFromApollo(a.prompts, [apollo({ userPrompt: "  USER ONE\n" })], READ, T1);
  ok("trailing whitespace is not a new version", b.unchanged === 1 && b.prompts.length === 1);
  ok("subject is part of the wording", promptTextOf({ subject: "A", userPrompt: "x" }) !== promptTextOf({ subject: "B", userPrompt: "x" }));
}

// ------------------------------------------------- a removed step is retired
{
  const a = syncPromptsFromApollo([], [apollo(), apollo({ step: "Step 5 auto email", touchId: "t5" })], READ, T0);
  ok("two slots recorded", a.prompts.length === 2);
  const b = syncPromptsFromApollo(a.prompts, [apollo()], READ, T1);
  ok("a step gone from Apollo is retired", b.retired.length === 1 && b.retired[0].step === "Step 5 auto email");
  ok("  ...and is still on file", b.prompts.length === 2);
}

// --- THE SAFETY RULE: a partial sync must never retire another sequence -----
{
  const stored = syncPromptsFromApollo([], [
    apollo(),
    apollo({ sequence: "Carly M365 Sequence", step: "Step 2 auto email, variant A", touchId: "c1" }),
  ], ["Jacks Dynamics Sequence", "Carly M365 Sequence"], T0).prompts;
  const b = syncPromptsFromApollo(stored, [apollo()], ["Jacks Dynamics Sequence"], T1);
  ok("syncing one sequence does not retire another's prompts",
    b.retired.length === 0 && b.prompts.filter((p) => !p.retiredAt).length === 2);
}

// --------------------------------- a renamed sequence keeps its own history
{
  const a = syncPromptsFromApollo([], [apollo({ sequence: "11/23/26 Dynamics Emails", touchId: "t9" })], ["11/23/26 Dynamics Emails"], T0);
  const b = syncPromptsFromApollo(a.prompts, [apollo({ sequence: "11/25/26 Dynamics Emails", touchId: "t9" })],
    ["11/23/26 Dynamics Emails", "11/25/26 Dynamics Emails"], T1);
  ok("a renamed sequence is followed by touch id, not started over",
    b.prompts.length === 1 && b.unchanged === 1, JSON.stringify(b.prompts.map((p) => p.sequence)));
  ok("  ...the run carries across the rename", b.prompts[0].firstSeenAt === T0);
  ok("  ...and it files under the new name", b.prompts[0].sequence === "11/25/26 Dynamics Emails");
  ok("  ...with nothing retired", b.retired.length === 0);
}

// ----------------------------------------------- drafts are never touched
{
  const draft: EmailPrompt = {
    id: "d1", title: "My draft", productArea: "Dynamics 365", sequence: "Jacks Dynamics Sequence",
    step: "Step 2 auto email, variant A", subject: "s", systemPrompt: "draft sys", userPrompt: "draft user",
    verdict: "testing", notes: "", origin: "draft", createdAt: T0, updatedAt: T0,
  };
  const r = syncPromptsFromApollo([draft], [apollo()], READ, T1);
  const back = r.prompts.find((p) => p.id === "d1")!;
  ok("a draft in the same slot is left alone", back.userPrompt === "draft user" && !back.retiredAt);
  ok("  ...and does not block the live version being recorded", r.added.length === 1);
  ok("  ...it is never counted as active in Apollo", sequenceFiles(r.prompts)[0].activeCount === 1);
  // 2026-12-03, re-pointed: per Jack, "saved and drafts ... for different
  // steps in the touchpoint process", so a draft NAMING a step now sits
  // with that step rather than in a loose pile at the foot of the file.
  {
    const f = sequenceFiles(r.prompts)[0];
    const slot = f.slots.find((s) => s.step === "Step 2 auto email, variant A")!;
    ok("  ...a draft for a step sits with that step", slot.drafts.length === 1 && slot.drafts[0].id === "d1");
    ok("  ...not in the file's loose drafts", f.drafts.length === 0);
    ok("  ...and it is still counted", f.draftCount === 1);
  }
  {
    // A draft naming no step has nowhere to sit, so it stays at the foot of
    // the file rather than inventing a step the sequence does not have.
    const loose = { ...draft, id: "d2", step: "" };
    const f = sequenceFiles([...r.prompts, loose])[0];
    ok("  ...a draft with no step stays at the foot of the file", f.drafts.length === 1 && f.drafts[0].id === "d2");
    ok("  ...and does not create a step", f.slots.every((s) => s.step !== ""));
  }
}

// -------------------------------------------------- stats ride along, honest
{
  const r = syncPromptsFromApollo([], [apollo({
    stats: { delivered: 82, opened: 21, replied: 1, demoed: 0, openRate: 0.2560975, replyRate: 0.0121951, demoRate: 0 },
  })], READ, T0);
  const p = r.prompts[0];
  ok("Apollo's own counts are carried", p.sent === 82 && p.meetings === 0);
  ok("  ...rates become percentages", p.openRate === 25.6 && p.replyRate === 1.2, JSON.stringify([p.openRate, p.replyRate]));
  const none = syncPromptsFromApollo([], [apollo()], READ, T0).prompts[0];
  ok("  ...and unknown stays unknown, never 0", none.sent == null && none.openRate == null);
}

// --------------------------------------------------- legacy rows backfilled
{
  const legacy = {
    id: "apollo-jack-m365-sequence-s2a", seedId: "apollo-jack-m365-sequence-s2a", title: "t",
    productArea: "M365 / Azure", sequence: "Jack M365 Sequence", step: "Step 2 auto email, variant A",
    subject: "s", systemPrompt: "a", userPrompt: "b", verdict: "live", notes: "", createdAt: T0, updatedAt: T0,
  } as EmailPrompt;
  const f = withHistoryFields(legacy);
  ok("a row stored before versions gets a slot", f.slot === slotKeyOf("Jack M365 Sequence", "Step 2 auto email, variant A"));
  ok("  ...counts as from Apollo because it came from a seed", f.origin === "apollo");
  ok("  ...and is dated from when it was recorded", f.firstSeenAt === T0 && !f.retiredAt);
  ok("  ...so it reads as live since then", runLabel(f, T1).startsWith("since"), runLabel(f, T1));
}

// ------------------------------------------------------- files per sequence
{
  const r = syncPromptsFromApollo([], [
    apollo({ step: "Step 2 auto email, variant A", touchId: "a" }),
    apollo({ step: "Step 2 auto email, variant B", touchId: "b", userPrompt: "B" }),
    apollo({ step: "Step 5 auto email", touchId: "c", userPrompt: "C" }),
    apollo({ sequence: "Carly M365 Sequence", step: "Step 2 auto email, variant A", touchId: "d", userPrompt: "D" }),
  ], ["Jacks Dynamics Sequence", "Carly M365 Sequence"], T0);
  const files = sequenceFiles(r.prompts);
  ok("one file per sequence", files.length === 2);
  const jd = files.find((f) => f.sequence === "Jacks Dynamics Sequence")!;
  ok("  ...holding every slot", jd.slots.length === 3 && jd.activeCount === 3);
  ok("  ...in step order, A before B",
    jd.slots.map((s) => s.step).join("|") === "Step 2 auto email, variant A|Step 2 auto email, variant B|Step 5 auto email",
    jd.slots.map((s) => s.step).join("|"));
  // A full re-read of the sequence with only variant A reworded. Sending
  // just the changed one would (correctly) retire the other two as missing,
  // which is a different rule and is covered above.
  const after = syncPromptsFromApollo(r.prompts, [
    apollo({ step: "Step 2 auto email, variant A", touchId: "a", userPrompt: "NEW" }),
    apollo({ step: "Step 2 auto email, variant B", touchId: "b", userPrompt: "B" }),
    apollo({ step: "Step 5 auto email", touchId: "c", userPrompt: "C" }),
  ], ["Jacks Dynamics Sequence"], T1);
  const jd2 = sequenceFiles(after.prompts).find((f) => f.sequence === "Jacks Dynamics Sequence")!;
  const slot = jd2.slots.find((s) => s.step === "Step 2 auto email, variant A")!;
  ok("a slot shows what is active now", slot.active?.userPrompt === "NEW");
  ok("  ...and what it replaced, underneath", slot.past.length === 1 && slot.past[0].userPrompt === "USER ONE");
  ok("  ...counted as used before", jd2.pastCount === 1);
}

// --- two versions of one slot recorded on different days, neither ended ----
// This is real: Jacks Dynamics "Step 5 auto email" was recorded on 2026-11-20
// and again on 2026-11-23. Both were stored with no end date, and the first
// version of sequenceFiles silently dropped one off the page.
{
  const v = (id: string, when: string, text: string): EmailPrompt => ({
    id, title: "t", productArea: "Dynamics 365", sequence: "Jacks Dynamics Sequence",
    step: "Step 5 auto email", subject: "s", systemPrompt: "sys", userPrompt: text,
    verdict: "live", notes: "", origin: "apollo", seedId: id,
    slot: slotKeyOf("Jacks Dynamics Sequence", "Step 5 auto email"),
    firstSeenAt: when, lastSeenAt: when, retiredAt: null, createdAt: when, updatedAt: when,
  });
  const f = sequenceFiles([v("a", T0, "OLD"), v("b", T1, "NEW")])[0];
  ok("neither version is dropped", f.slots.length === 1 && f.activeCount === 1 && f.pastCount === 1);
  ok("  ...the newest is the active one", f.slots[0].active?.userPrompt === "NEW");
  ok("  ...the older one is shown as used before", f.slots[0].past[0]?.userPrompt === "OLD");
  ok("  ...dated as running until the newer one started", f.slots[0].past[0]?.retiredAt === T1);
  ok("  ...so it reads as a finished run", runLabel(f.slots[0].past[0], T2).includes(" to "), runLabel(f.slots[0].past[0], T2));
}

// ------------------------------- reading Apollo's real payload (shape: live)
{
  // Trimmed from the real apollo_emailer_campaigns_show response for Carly
  // M365 Sequence, read 2026-12-02. Structure verbatim; text shortened.
  const payload = {
    emailer_campaign: { id: "seqX", name: "Carly M365 Sequence" },
    emailer_steps: [
      { id: "s1", position: 1, type: "call" },
      { id: "s2", position: 2, type: "auto_email" },
      { id: "s6", position: 6, type: "linkedin_step_message" },
    ],
    emailer_touches: [
      { id: "tL", emailer_step_id: "s6", emailer_template_id: "tplL", status: "approved" },
      { id: "tA", emailer_step_id: "s2", emailer_template_id: "tplA", status: "approved", unique_delivered: 82, unique_opened: 21, unique_replied: 1, unique_demoed: 0, open_rate: 0.256, reply_rate: 0.012, demo_rate: 0 },
      { id: "tB", emailer_step_id: "s2", emailer_template_id: "tplB", status: "to_be_reviewed" },
    ],
    emailer_templates: [
      { id: "tplB", subject: "Microsoft Solutions", updated_at: "2026-11-17T16:52:40.722Z", body_text: "{{contact.AI Full Email}}", prompt_template: { system_instructions: "SYS B", instructions: "USER B" } },
      { id: "tplA", subject: "Microsoft Solutions", updated_at: "2026-11-12T17:56:02.050Z", body_text: "{{contact.AI Full Email}}", prompt_template: { system_instructions: "SYS A", instructions: "USER A" } },
      { id: "tplL", subject: "", updated_at: "2026-08-24T14:41:17.752Z", body_text: "Hi, I tried calling earlier this week." },
    ],
  };
  const got = promptsFromCampaign(payload as never);
  ok("only email steps yield prompts", got.length === 2, JSON.stringify(got.map((g) => g.step)));
  ok("  ...an A/B step becomes two variants",
    got.map((g) => g.step).join("|") === "Step 2 auto email, variant A|Step 2 auto email, variant B", got.map((g) => g.step).join("|"));
  ok("  ...touch order decides A and B", got[0].touchId === "tA" && got[1].touchId === "tB");
  ok("  ...system and user prompts land in the right fields", got[0].systemPrompt === "SYS A" && got[0].userPrompt === "USER A");
  ok("  ...the subject comes through", got[0].subject === "Microsoft Solutions");
  ok("  ...Apollo's status is kept, including not-yet-approved", got[1].apolloStatus === "to_be_reviewed");
  ok("  ...the template's edit stamp is the version date", got[0].apolloUpdatedAt === "2026-11-12T17:56:02.050Z");
  ok("  ...per-variant stats are read", got[0].stats?.delivered === 82 && got[0].stats?.openRate === 0.256);
  ok("  ...and a variant with no stats reads unknown, not zero", got[1].stats?.delivered === null);
  // The step label must match what was stored on 2026-11-20, or every slot
  // would start over on the first sync.
  ok("the step label matches the prompts already on file",
    got[0].step === "Step 2 auto email, variant A");
  // A LinkedIn step is not a prompt.
  ok("a LinkedIn message is not recorded as a prompt", !got.some((g) => /linkedin/i.test(g.step)));
}
{
  const payload = {
    emailer_campaign: { id: "s", name: "Carly Dynamics Sequence" },
    emailer_steps: [{ id: "s2", position: 2, type: "auto_email" }],
    emailer_touches: [{ id: "t", emailer_step_id: "s2", emailer_template_id: "tpl", status: "approved" }],
    emailer_templates: [{ id: "tpl", subject: "Hi", body_text: "A hand written email.", updated_at: "2026-11-01T00:00:00.000Z" }],
  };
  const got = promptsFromCampaign(payload as never);
  ok("a hand-written email is recorded as what runs there", got.length === 1 && got[0].userPrompt === "A hand written email.");
  ok("  ...and flagged as not an AI prompt", got[0].isLiteralBody === true);
}
ok("the product line comes off the sequence name",
  productAreaOf("Jacks Dynamics Sequence") === "Dynamics 365" && productAreaOf("Carly M365 Sequence") === "M365 / Azure");


// --- A/B steps group together (Jack: "a/b also for steps") -----------------
{
  const r = syncPromptsFromApollo([], [
    apollo({ step: "Step 2 auto email, variant A", touchId: "a" }),
    apollo({ step: "Step 2 auto email, variant B", touchId: "b", userPrompt: "B" }),
    apollo({ step: "Step 5 auto email", touchId: "c", userPrompt: "C" }),
  ], READ, T0);
  const groups = stepGroups(sequenceFiles(r.prompts)[0]);
  ok("A/B variants group under one step", groups.length === 2, groups.map((g) => g.base).join("|"));
  const s2 = groups.find((g) => g.base === "Step 2 auto email")!;
  ok("  ...both variants are on it", s2.variants.length === 2 && s2.activeCount === 2);
  ok("  ...A before B", s2.variants.map((v) => v.variant).join("") === "AB");
  const s5 = groups.find((g) => g.base === "Step 5 auto email")!;
  ok("  ...a step with no A/B has one unlabelled entry", s5.variants.length === 1 && s5.variants[0].variant === "");
  ok("the step label round-trips", stepLabelFor("Step 2 auto email", "b") === "Step 2 auto email, variant B");
  ok("  ...and splits back", splitStepLabel("Step 2 auto email, variant A").base === "Step 2 auto email");
  ok("  ...a plain step has no variant", splitStepLabel("Step 5 auto email").variant === "");
}

// --- folders (Jack: "too clumped together and messy to sort through") ------
{
  const r = syncPromptsFromApollo([], [
    apollo({ sequence: "Jacks Dynamics Sequence", touchId: "a" }),
    apollo({ sequence: "Carly M365 Sequence", touchId: "b", userPrompt: "B" }),
  ], ["Jacks Dynamics Sequence", "Carly M365 Sequence"], T0);
  const folders = promptFolders(sequenceFiles(r.prompts));
  ok("a sequence files under its product line", folders.length === 2, folders.map((f) => f.name).join("|"));
  ok("  ...Dynamics and M365 are separate folders",
    folders.some((f) => /dynamics/i.test(f.name)) && folders.some((f) => /m365/i.test(f.name)));
  ok("  ...each counts what is live in it", folders.every((f) => f.activeCount === 1));
  // A folder is free text, so a practice area that is not a product line
  // ("Migrations") is a folder just the same.
  const moved = r.prompts.map((p) => (p.sequence === "Carly M365 Sequence" ? { ...p, folder: "Migrations" } : p));
  const f2 = promptFolders(sequenceFiles(moved));
  ok("a sequence can be moved to a named practice area", f2.some((f) => f.name === "Migrations"));
  // Archived stays present, just marked.
  const arch = r.prompts.map((p) => ({ ...p, archivedAt: p.sequence === "Carly M365 Sequence" ? T1 : null }));
  const f3 = promptFolders(sequenceFiles(arch));
  const archived = f3.find((f) => f.files[0].sequence === "Carly M365 Sequence")!;
  ok("an archived sequence is still on file", !!archived && archived.files[0].archived);
  ok("  ...and its folder sorts below the live one", f3[f3.length - 1].archived && !f3[0].archived);
}

console.log(`${pass} / ${pass + fail}`);
if (fail) process.exit(1);
