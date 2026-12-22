// Generator tests. All prompt text below is made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const G = require("../src/generator.js");
const P = require("../src/prompts.js");

const bc = G.DEFAULT_ANGLES.find((a) => a.id === "bc");
const base = { subject: "Quick one", systemPrompt: "Write like a person.\nNever use: leverage, synergy.", userPrompt: "Write to {{first_name}}." };

test("adds one focus block, keeps the base rules, keeps the subject", () => {
  const out = G.generate(base, bc, {});
  assert.ok(out.systemPrompt.startsWith(G.TOPIC_START));
  assert.ok(out.systemPrompt.includes("Write like a person."));
  assert.ok(out.systemPrompt.includes("Wired CIO: Business Central / ERP"));
  assert.equal(out.subject, "Quick one");
  assert.ok(out.userPrompt.startsWith("Angle for this email: Business Central / ERP."));
  assert.ok(out.userPrompt.endsWith("Write to {{first_name}}."));
});

test("regenerating replaces the focus instead of stacking it", () => {
  const once = G.generate(base, bc, {});
  const twice = G.generate(once, G.DEFAULT_ANGLES.find((a) => a.id === "g2m"), { length: "short" });
  assert.equal(twice.systemPrompt.split(G.FOCUS_START).length, 2);
  assert.ok(!twice.systemPrompt.includes("Owners, CFOs and controllers"));
  assert.ok(twice.systemPrompt.includes("between 50 and 70 words"));
  assert.equal(twice.userPrompt.split("Angle for this email:").length, 2);
  assert.ok(twice.userPrompt.endsWith("Write to {{first_name}}."));
});

test("blank base, subject override, close option, extra note", () => {
  const out = G.generate({}, bc, { subject: "month end", cta: "question", extra: "They just hired a controller." });
  assert.equal(out.subject, "month end");
  assert.ok(out.systemPrompt.startsWith(G.TOPIC_START));
  assert.ok(out.systemPrompt.includes(G.FOCUS_START));
  assert.ok(out.systemPrompt.includes("End with one short, open question"));
  assert.ok(!out.systemPrompt.includes("Close: Ask"));
  assert.ok(out.systemPrompt.includes("Also: They just hired a controller."));
});

test("starter angles pass Jack's own copy check", () => {
  for (const a of G.DEFAULT_ANGLES) assert.deepEqual(G.copyCheck(G.focusBlock(a, {})), [], a.name);
});

test("copy check flags banned and pressure words but skips 'never use' rule lines", () => {
  assert.deepEqual(G.copyCheck("Never use: leverage, synergy, robust"), []);
  const hits = G.copyCheck("We leverage robust tools.\nAct now, this is urgent.");
  assert.deepEqual(hits.map((h) => h.word).sort(), ["act now", "leverage", "robust", "urgent"]);
});

test("angles: saved edits win, removed starters stay removed", () => {
  const merged = G.mergeAngles([{ ...bc, name: "BC (edited)" }, G.newAngle({ name: "Mine" })], ["crm"]);
  assert.equal(merged.find((a) => a.id === "bc").name, "BC (edited)");
  assert.ok(!merged.some((a) => a.id === "crm"));
  assert.ok(merged.some((a) => a.name === "Mine"));
});

test("changed fields compare against the frozen copy, not today's live text", () => {
  const live = { id: "x", step: "Step 2 auto email", subject: "S", systemPrompt: "A", userPrompt: "B", firstSeenAt: "2026-11-01T00:00:00Z" };
  const snap = P.baseSnapshot(live, "A");
  assert.deepEqual(P.changedFields({ subject: "S", systemPrompt: "A", userPrompt: "B2" }, snap), ["User prompt"]);
  live.systemPrompt = "changed later in Apollo";
  assert.equal(snap.systemPrompt, "A");
  assert.deepEqual(P.changedFields({ subject: "S ", systemPrompt: "A", userPrompt: "B" }, snap), []);
});

test("several angles: one combined block that names each and tells the AI to lead with the best fit", () => {
  const picked = ["dyn-any", "m365-support"].map((id) => G.DEFAULT_ANGLES.find((a) => a.id === id));
  const out = G.generate(base, picked, {});
  assert.equal(out.systemPrompt.split(G.FOCUS_START).length, 2);
  assert.ok(out.systemPrompt.includes("Wired CIO: Dynamics 365 (any module) + M365 ongoing support"));
  assert.ok(out.systemPrompt.includes("1. Dynamics 365 (any module)"));
  assert.ok(out.systemPrompt.includes("2. M365 ongoing support"));
  assert.ok(out.systemPrompt.includes("Lead with the one area that best fits"));
  assert.ok(out.userPrompt.startsWith("Angle for this email: Dynamics 365 (any module) + M365 ongoing support."));
  // Regenerating with one angle replaces the combined block.
  const again = G.generate(out, bc, {});
  assert.equal(again.systemPrompt.split(G.FOCUS_START).length, 2);
  assert.ok(!again.systemPrompt.includes("M365 ongoing support"));
  assert.equal(again.userPrompt.split("Angle for this email:").length, 2);
});

test("a one-item array behaves exactly like a single angle", () => {
  assert.deepEqual(G.generate(base, [bc], { length: "short" }), G.generate(base, bc, { length: "short" }));
});

test("broad angles exist and every combination passes the copy check", () => {
  const broad = G.DEFAULT_ANGLES.filter((a) => a.line === "broad").map((a) => a.id);
  assert.deepEqual(broad, ["dyn-any", "ms-partner", "m365-support"]);
  assert.equal(G.LINES.broad, "Broad (generic)");
  assert.deepEqual(G.copyCheck(G.focusBlock(G.DEFAULT_ANGLES, {})), []);
});

test("sender picks who the email is from, Both uses the mailbox name", () => {
  const a = G.DEFAULT_ANGLES[0];
  assert.match(G.generate({}, a, { sender: "jack" }).systemPrompt, /Introduce the sender as Jack from Wired CIO/);
  assert.match(G.generate({}, [a, G.DEFAULT_ANGLES[1]], { sender: "carly" }).systemPrompt, /Introduce the sender as Carly from Wired CIO/);
  assert.match(G.generate({}, a, { sender: "both" }).systemPrompt, /\{\{sender_first_name\}\} from Wired CIO/);
  assert.doesNotMatch(G.generate({}, a, {}).systemPrompt, /Sender:/);
});

test("no scripted close and human-writing rules are always in", () => {
  const out = G.generate({}, G.DEFAULT_ANGLES.find((a) => /close the month/.test(a.cta || "")) || G.DEFAULT_ANGLES[3], {});
  assert.doesNotMatch(out.systemPrompt + out.userPrompt, /close the month|Close: Ask/);
  assert.match(out.systemPrompt, /open question that grows out of what this email said/);
  assert.match(out.systemPrompt, /No dashes of any kind/);
  assert.doesNotMatch(out.systemPrompt + out.userPrompt, /[\u2013\u2014]/);
});

test("each sender carries their own voice", () => {
  const a = G.DEFAULT_ANGLES[0];
  assert.match(G.generate({}, a, { sender: "jack" }).systemPrompt, /Plain, direct and respectful/);
  assert.match(G.generate({}, a, { sender: "carly" }).systemPrompt, /Warm, kind and easy to read/);
  const both = G.generate({}, a, { sender: "both" }).systemPrompt;
  assert.match(both, /If it is Jack: Plain, direct/); assert.match(both, /If it is Carly: Warm, kind/);
});

test("no desperate last-attempt language and no worn phrases", () => {
  const sp = G.generate({}, G.DEFAULT_ANGLES[0], {}).systemPrompt;
  assert.match(sp, /Never say this is a final attempt/);
  assert.match(sp, /juggling, running smoothly/);
});

test("never states a rep's title and never ends with a signature", () => {
  for (const sender of ["jack", "carly", "both"]) {
    const sys = G.generate({}, [G.DEFAULT_ANGLES[0]], { sender }).systemPrompt;
    assert.doesNotMatch(sys, /Account Executive|Partner and/);
    assert.match(sys, /Never state the sender's job title, position or role/);
    assert.match(sys, /Never end with a signature, a sign off name or the sender's name/);
  }
});

test("closing options and word ranges", () => {
  const a = [G.DEFAULT_ANGLES[0]];
  assert.match(G.generate({}, a, { cta: "statement" }).systemPrompt, /open-ended statement, not a question/);
  assert.match(G.generate({}, a, { cta: "statementQuestion" }).systemPrompt, /statement, then one short open question/);
  assert.match(G.generate({}, a, { cta: "call" }).systemPrompt, /proposing a short call/);
  assert.match(G.generate({}, a, {}).systemPrompt, /End with one short, open question/);
  assert.match(G.generate({}, a, { length: "short" }).systemPrompt, /between 50 and 70 words/);
  assert.match(G.generate({}, a, { length: "standard" }).systemPrompt, /between 70 and 90 words/);
  assert.deepEqual(G.wordLimitOf("(2) 60 to 75 words total"), { min: 60, max: 75 });
  assert.deepEqual(G.wordLimitOf("Every email is 60 words max"), { min: null, max: 60 });
  assert.equal(G.wordLimitOf("no count here"), null);
});

test("touchpoint tells the AI where the email sits", () => {
  const a = [G.DEFAULT_ANGLES[0]];
  assert.match(G.generate({}, a, { touch: "first" }).systemPrompt, /first email in the sequence/);
  assert.match(G.generate({}, a, { touch: "second" }).systemPrompt, /second email, a follow up/);
  assert.match(G.generate({}, a, { touch: "final" }).systemPrompt, /last email in the sequence.*Do not call it a last or final email/);
  assert.match(G.generate({}, G.DEFAULT_ANGLES.slice(0, 2), { touch: "third" }).systemPrompt, /third email/);
  assert.doesNotMatch(G.generate({}, a, {}).systemPrompt, /Touchpoint:/);
});

test("Dynamics only named when a Dynamics angle is picked", () => {
  const by = (id) => G.DEFAULT_ANGLES.find((a) => a.id === id);
  const non = G.generate({}, [by("ms-partner"), by("m365-support")], {}).systemPrompt;
  assert.match(non, /Do not mention Microsoft Dynamics/);
  const focus = non.slice(non.indexOf(G.FOCUS_START));
  assert.doesNotMatch(focus.replace(G.NO_DYNAMICS, ""), /Dynamics/);
  assert.doesNotMatch(G.generate({}, [by("bc")], {}).systemPrompt, /Do not mention Microsoft Dynamics/);
  assert.doesNotMatch(G.generate({}, [by("ms-partner"), by("dyn-any")], {}).systemPrompt, /Do not mention Microsoft Dynamics/);
});

test("Dynamics wording is taken out of the copied prompt when no Dynamics angle is picked", () => {
  const by = (id) => G.DEFAULT_ANGLES.find((a) => a.id === id);
  const base = { systemPrompt: "Be brief.", userPrompt: "We work around Microsoft Platforms such as Microsoft Dynamics.\n\nAsk if they have heard of Microsoft Dynamics 365, or anything from Business Central to Azure." };
  const out = G.generate(base, [by("ms-partner"), by("m365-support")], {});
  assert.doesNotMatch(out.userPrompt, /Dynamics|Business Central/);
  assert.match(out.userPrompt, /around Microsoft Platforms\./);
  assert.match(out.userPrompt, /heard of Microsoft systems and platforms, or anything from Microsoft systems and platforms to Azure/);
  assert.equal(out.dynamicsRemoved, 3);
  const dyn = G.generate(base, [by("ms-partner"), by("dyn-any")], {});
  assert.match(dyn.userPrompt, /Microsoft Dynamics 365/);
  assert.equal(dyn.dynamicsRemoved, 0);
});

test("From swaps the starting prompt's own sender name and pronouns", () => {
  const base = { systemPrompt: "Write as Carly.", userPrompt: "In which I, Carly, was unable to reach them.\nCarly is reaching out, so it reads as her sending it." };
  const a = [G.DEFAULT_ANGLES[0]];
  const j = G.generate(base, a, { sender: "jack" });
  assert.ok(!/Carly/.test(j.userPrompt) && !/Carly/.test(j.systemPrompt.split(G.FOCUS_START)[0]));
  assert.match(j.userPrompt, /I, Jack, was/);
  assert.match(j.userPrompt, /reads as him sending/);
  assert.ok(j.senderSwapped >= 3);
  const b = G.generate(base, a, { sender: "both" });
  assert.match(b.userPrompt, /I, \{\{sender_first_name\}\}, was/);
  assert.match(b.userPrompt, /reads as them sending/);
  const none = G.generate(base, a, {});
  assert.match(none.userPrompt, /I, Carly, was/);
  assert.equal(none.senderSwapped, 0);
  assert.equal(G.generate(base, a, { sender: "carly" }).senderSwapped, 0);
});

test("custom length: a word range of your own", () => {
  const a = G.DEFAULT_ANGLES[0];
  assert.match(G.generate({}, a, { length: "custom:60-80" }).systemPrompt, /between 60 and 80 words\. This replaces/);
  assert.deepEqual(G.lengthRange("custom:45-55"), [45, 55]);
  assert.equal(G.lengthRange("custom:90-40"), null);
  assert.equal(G.lengthLine("custom:5-8"), "");
  assert.equal(G.lengthLine(""), "");
  assert.equal(G.lengthLine("short"), G.LENGTHS.short);
});

test("timing: framed around when the email lands, never as pressure", () => {
  const a = G.DEFAULT_ANGLES[0];
  const ny = G.generate({}, a, { timing: "newYear" }).systemPrompt;
  assert.match(ny, /going into the new year/);
  assert.match(ny, /Never as a deadline, never as pressure/);
  assert.match(G.generate({}, [a, G.DEFAULT_ANGLES[1]], { timing: "budget" }).systemPrompt, /planning and budgeting/);
  assert.match(G.generate({}, a, { timing: "custom", timingText: "as teams settle 2027 plans." }).systemPrompt, /Timing: as teams settle 2027 plans\. Work it in once/);
  assert.doesNotMatch(G.generate({}, a, { timing: "custom", timingText: "  " }).systemPrompt, /Timing:/);
  assert.doesNotMatch(G.generate({}, a, {}).systemPrompt, /Timing:/);
  const twice = G.generate(G.generate({}, a, { timing: "newYear" }), a, { timing: "newQuarter" }).systemPrompt;
  assert.doesNotMatch(twice, /new year starts/);
  assert.match(twice, /quarter ahead/);
});

test("focus: aiming an M365 prompt at Business Central drops the M365 pitch, keeps rules and merge fields", () => {
  const m365 = {
    systemPrompt: "Reproduce the template exactly, word for word. Never use em dashes. Keep it under 90 words.",
    userPrompt: "Hi {{first_name}},\nWe help teams get more from Microsoft 365 and their licensing. Most companies pay for seats they do not use.\nWorth a short call?",
  };
  const out = G.generate(m365, bc, {});
  assert.ok(!/Microsoft 365|licensing|seats they do not use/.test(out.userPrompt), out.userPrompt);
  assert.ok(out.userPrompt.includes("Hi {{first_name}},"));
  assert.ok(out.userPrompt.includes("Worth a short call?"));
  assert.ok(out.userPrompt.startsWith("Angle for this email: Business Central / ERP.\n\n"), "angle line stays one line");
  assert.ok(out.systemPrompt.includes("Never use em dashes."));
  assert.ok(!/word for word/i.test(out.systemPrompt.split(G.TOPIC_END)[1]), "copy-verbatim rule removed");
  assert.ok(out.focus.template);
  assert.ok(out.focus.removed.some((r) => r.where === "user" && /Microsoft 365/.test(r.text)));
});

test("focus: keepBase keeps every sentence, a broad angle removes nothing", () => {
  const m365 = { systemPrompt: "Be brief.", userPrompt: "We help with Microsoft 365 licensing." };
  const kept = G.generate(m365, bc, { keepBase: true });
  assert.ok(kept.userPrompt.includes("Microsoft 365 licensing"));
  assert.equal(kept.focus.removed.length, 0);
  assert.ok(kept.focus.leftover.length > 0, "leftover lists what still points elsewhere");
  const broad = G.generate(m365, G.DEFAULT_ANGLES.find((a) => a.id === "ms-partner"), {});
  assert.ok(broad.userPrompt.includes("Microsoft 365 licensing"));
  assert.equal(broad.focus.areas, null);
});

test("focus: on-area and mixed sentences stay", () => {
  const b = { userPrompt: "We moved a distributor from QuickBooks to Business Central. We also handle Microsoft 365 for them alongside Dynamics." };
  const out = G.generate(b, bc, {});
  assert.ok(out.userPrompt.includes("QuickBooks to Business Central"));
  assert.ok(out.userPrompt.includes("alongside Dynamics"));
});

test("focus: a custom angle is placed by its own words", () => {
  const custom = G.newAngle({ name: "Backups for clinics", audience: "clinic owners", pains: "no tested backups", outcomes: "disaster recovery that works" });
  assert.deepEqual(G.areasOf([custom]), ["backup"]);
  const out = G.generate({ userPrompt: "We run Dynamics 365 for growing firms. Backups get tested monthly." }, custom, {});
  assert.ok(!out.userPrompt.includes("Dynamics 365 for growing"));
  assert.ok(out.userPrompt.includes("Backups get tested monthly."));
});

test("mock drafts: merge fields fill, and the score catches an email that ignores the build", () => {
  const c = G.MOCK_CONTACTS[0];
  assert.equal(G.fillMerge("Hi {{contact.first_name}} at {{account.name}}{{#if contact.title}}, {{contact.title}}{{#endif}}{{#if nope}}X{{#endif}}", c), "Hi Dana at Acme Distributing, Controller");
  assert.ok(G.mockRequest({ systemPrompt: "Be brief.", userPrompt: "Hi {{contact.first_name}}" }, c).includes("=== USER PROMPT ===\nHi Dana"));
  const bc = G.DEFAULT_ANGLES.find((a) => a.id === "bc");
  const o = { timing: "newYear", length: "standard" };
  const built = G.generate({ userPrompt: "Write to {{contact.first_name}}." }, bc, o);
  const good = "Hi Dana,\n\nIt's Jack from Wired CIO. The year is wrapping up and a new one is starting, so I wanted to get back in touch with you now about how your team closes the month.\n\nFor a wholesale controller, month end can drag on across separate tools. Business Central puts finance and inventory in one system, set up around how your team already works.\n\nIs a new ERP like Business Central something you're looking at for the new year?";
  const g = G.scoreDraft(good, built, o, c, "Jack");
  assert.equal(g.rating, 10, JSON.stringify(g.checks.filter((x) => !x.ok)));
  const bad = "Hi Dana,\n\nJack from Wired CIO here. We help companies get more from Microsoft 365 licensing and Azure.\n\nWorth a call sometime.\n\nBest,\nJack";
  const b = G.scoreDraft(bad, built, o, c, "Jack");
  assert.ok(b.rating < 6, String(b.rating));
  for (const l of ["Brings in the new year", "Speaks to the picked area", "Pitches nothing outside it", "Ends with one question", "No signature or sign-off"]) assert.ok(b.checks.some((x) => x.label === l && !x.ok), l);
});

test("Dynamics ongoing support and implementation angles: focused, with their own flow and question", () => {
  const m365 = { userPrompt: "We help teams with Microsoft 365 licensing and unused seats.\nOpen with Hi {{contact.first_name}}, then say why.\nEnd with a question about their tenant." };
  for (const [id, ask] of [["dyn-full", "a Dynamics partner for a new project or for support and training after go live"], ["dyn-support", "a partner for ongoing Dynamics support"], ["dyn-impl", "a partner to plan and run a Dynamics 365 project"]]) {
    const a = G.DEFAULT_ANGLES.find((x) => x.id === id);
    assert.ok(a && a.line === "dynamics365", id);
    const out = G.generate(m365, a, { timing: "newYear" });
    assert.ok(!/licensing and unused seats|their tenant/.test(out.userPrompt), out.userPrompt);
    assert.ok(/End with an open ending question around [^\n]*, going into the new year\./.test(out.userPrompt) && /Dynamics/.test(out.userPrompt.split("End with")[1]), id);
    assert.ok(out.userPrompt.includes("Open with Hi {{contact.first_name}}, then say why. After the introduction, say in a few plain words that going into the new year"), id);
    assert.ok(!/reaching out/i.test(out.userPrompt.split("\n\n").slice(0, 2).join(" ")), id);
  }
});

test("the starting prompt's structure never changes: same paragraphs, same order; only wording changes", () => {
  const SE = require("../src/promptSeeds.js").SEEDS;
  const paras = (t) => String(t).split(/\n\s*\n/).filter((x) => x.trim());
  for (const seed of SE) for (const id of ["bc", "dyn-full", "lic", "csp", "m365-support", "azure", "ms-partner"]) for (const o of [{ timing: "newYear" }, { touch: "first" }, {}]) {
    const out = G.generate(seed, G.DEFAULT_ANGLES.find((a) => a.id === id), o);
    const body = out.userPrompt.replace(/^Angle for this email: [^\n]*\n\n/, "");
    const before = paras(seed.userPrompt).length, after = paras(body).length;
    assert.ok(after <= before && after >= before - 1, `${seed.id} ${id} ${JSON.stringify(o)}: ${before} -> ${after} paragraphs`);
    assert.ok(!/Write the email in this order|\u0000/.test(out.userPrompt), `${seed.id} ${id}`);
    for (const line of paras(seed.userPrompt).filter((p) => /\{\{/.test(p) && /^\s*[A-Za-z ]{1,24}:\s*\{\{/m.test(p))) assert.ok(out.userPrompt.includes(line), `merge block kept ${seed.id}`);
  }
});

test("a live Wired CIO prompt is aimed by rewriting its own area wording, with no angle line added", () => {
  const SE = require("../src/promptSeeds.js").SEEDS;
  const paras = (t) => String(t).split(/\n\s*\n/).filter((x) => x.trim());
  const live = SE.filter((s) => /^\s*You work for Wired CIO/.test(s.userPrompt));
  assert.ok(live.length >= 15);
  for (const seed of live) for (const id of ["dyn-any", "dyn-support", "lic", "csp", "ms-partner", "azure"]) {
    const a = G.DEFAULT_ANGLES.find((x) => x.id === id);
    const out = G.generate(seed, a, { timing: "newYear" });
    assert.ok(!out.userPrompt.includes("Angle for this email"), `${seed.id} ${id}: no angle line`);
    assert.equal(paras(out.userPrompt).length, paras(seed.userPrompt).length, `${seed.id} ${id}: same paragraphs`);
    assert.equal((out.userPrompt.match(/For this email,? (?:focus )+on|For this last email/g) || []).length, 1, `${seed.id} ${id}: one focus sentence`);
    assert.ok(/going into the new year|year wrapping up|year is wrapping up/.test(out.userPrompt), `${seed.id} ${id}: timing worked in`);
    // Aiming it again (a saved draft used as the start) never stacks anything.
    const again = G.generate({ systemPrompt: out.systemPrompt, userPrompt: out.userPrompt }, a, { timing: "newYear" });
    assert.equal(paras(again.userPrompt).length, paras(seed.userPrompt).length, `${seed.id} ${id}: stable`);
    assert.equal((again.userPrompt.match(/going into the new year/g) || []).length, (out.userPrompt.match(/going into the new year/g) || []).length, `${seed.id} ${id}: timing not doubled`);
  }
  // Leftovers from an older version glued into a prompt are cleaned out.
  const glued = live[0].userPrompt.replace("Writing rules.", "Angle for this email: Microsoft partner (whole ecosystem) + M365 ongoing support. Make this whole email about one of these, whichever fits this person best: x; y. Do not pitch the others or any other Wired CIO service.Angle for this email: Microsoft partner (whole ecosystem).\n\nWriting rules.");
  const out = G.generate({ userPrompt: glued }, G.DEFAULT_ANGLES.find((x) => x.id === "ms-partner"), {});
  assert.ok(!/Angle for this email|Make this whole email|Do not pitch the others/.test(out.userPrompt), out.userPrompt);
});

test("benchmarks: every build style meets what its output must include, and settings make a difference", () => {
  const { execFileSync } = require("child_process");
  const out = execFileSync(process.execPath, [require("path").join(__dirname, "../scripts/benchmark.js")], { encoding: "utf8", maxBuffer: 1 << 26 });
  assert.ok(!/\(\d+%\)/.test(out), out.split("\n").filter((l) => /%\)/.test(l)).join("\n"));
  assert.ok(!/\| (\d+)\/(?!\1\b)\d+ \|/.test(out.split("## Do the settings")[1] || ""), "a setting made no difference somewhere");
});

test("a sequence is built from its first email: same format, its own open, a new point, a close out, and a step can take another angle", () => {
  const SB = require("../src/seqbuild.js");
  const SE = require("../src/promptSeeds.js").SEEDS;
  const seed = SE.find((s) => /Wired Solutions Outbound/.test(s.sequence) && /Step 1/.test(s.step));
  const A = (id) => G.DEFAULT_ANGLES.find((a) => a.id === id);
  const first = G.generate(seed, [A("ms-partner"), A("m365-support")], { timing: "newYear" });
  const steps = SB.presetSteps("email");
  steps[0].override = { userPrompt: first.userPrompt, systemPrompt: first.systemPrompt };
  steps[2].angleId = "lic"; steps[1].direction = "how we can also take over their licensing";
  const d = SB.newSeqDraft({ angleIds: ["ms-partner", "m365-support"], sender: "", timing: "newYear", steps });
  const us = d.steps.map((s) => SB.buildStep(d, s, [A("ms-partner"), A("m365-support")], seed).userPrompt);
  assert.equal(us[0], first.userPrompt);
  assert.deepEqual(G.benchmarkSequence(us, "").filter((r) => !r.ok), []);
  assert.ok(/not sure if you saw my last email/.test(us[1]) && /take over their licensing/.test(us[1]));
  assert.ok(/Microsoft 365 licensing/.test(us[2]) && /alongside/.test(us[2]));
  assert.ok(/I don't want to be a pest/.test(us[3]) && /No questions\./.test(us[3]) && /end with a statement, not a question/.test(us[3]));
  for (const u of us) assert.ok(/I, Carly,|Carly from Wired CIO/.test(u) && !/\bJack\b/.test(u));
});

test("a later step's system prompt gets its own touchpoint, its own angle, and the close out ends without a question", () => {
  const sys = "### Topic for this version: X\nEvery paragraph serves that one area.\n### End of topic\n\nEnd with a short open-ended statement, then one short open question that grows out of what this email said. Write the question fresh for this person.\nNever say this is a final attempt, a last note or one more shot.\n### End of focus";
  const lic = G.DEFAULT_ANGLES.find((a) => a.id === "lic");
  const two = G.retouchSystem(sys, "second"), three = G.retouchSystem(sys, "third", lic), last = G.retouchSystem(sys, "final");
  assert.match(two, /Touchpoint: this is the second email[^\n]*\n### End of focus/);
  assert.match(three, new RegExp(`This email leads with ${lic.name.replace(/[()]/g, ".")}[^\n]*\n### End of topic`));
  assert.match(last, /End with a short, warm closing statement that leaves the door open\. No question\./);
  assert.ok(!/open question/.test(last) && /Touchpoint: this is the last email/.test(last));
  assert.equal(G.retouchSystem(sys, "first"), sys);
});

test("each step can change its own sender, timing, length and close on top of the first email", () => {
  const SE = require("../src/promptSeeds.js").SEEDS;
  const seed = SE.find((x) => /Wired Solutions Outbound/.test(x.sequence) && /Step 1/.test(x.step));
  const A = (id) => G.DEFAULT_ANGLES.find((a) => a.id === id);
  const first = G.generate(seed, [A("ms-partner"), A("m365-support")], { timing: "newYear", sender: "carly", length: "custom:60-75" });
  const u2 = G.followOn(first.userPrompt, { step: 2, angles: [A("ms-partner")], timing: "none" });
  const a = G.adjustStep(G.retouchSystem(first.systemPrompt, "second"), u2, { sender: "jack", timing: "none", length: "custom:40-55", cta: "statement" });
  assert.ok(!/going into the new year/.test(a.userPrompt) && !/^Timing:/m.test(a.systemPrompt), "no timing");
  assert.ok(/I, Jack,/.test(a.userPrompt) && !/Carly/.test(a.userPrompt) && /^Sender: Jack from Wired CIO/m.test(a.systemPrompt), "from Jack");
  assert.ok(/\(2\) 40 to 55 words total/.test(a.userPrompt) && /Keep the email between 40 and 55 words/.test(a.systemPrompt), "length");
  assert.ok(/End with a short closing statement around[^\n]*No question\./.test(a.userPrompt) && /end with a statement, not a question/.test(a.userPrompt) && a.systemPrompt.includes(G.CTAS.statement), "close");
  const same = G.adjustStep(first.systemPrompt, first.userPrompt, {});
  assert.equal(same.userPrompt, first.userPrompt); assert.equal(same.systemPrompt, first.systemPrompt);
});

test("a long campaign: 12 steps, each aimed at its own areas, every step connected and none repeating the one before", () => {
  const SE = require("../src/promptSeeds.js").SEEDS;
  const seed = SE.find((x) => /Wired Solutions Outbound/.test(x.sequence) && /Step 1/.test(x.step));
  const A = (id) => G.DEFAULT_ANGLES.find((a) => a.id === id);
  const first = G.generate(seed, [A("ms-partner"), A("m365-support")], { timing: "newYear" });
  const plan = [[], ["lic"], ["csp", "lic"], ["azure"], ["security"], ["backup"], ["bc"], ["crm", "dyn-support"], ["automation"], ["managed"], ["ms-partner"], []];
  const us = [first.userPrompt, ...plan.slice(0, 11).map((ids, i) => G.followOn(first.userPrompt, { step: i + 2, final: i === 10, angles: [A("ms-partner"), A("m365-support")], stepAngles: ids.map(A), timing: "newYear" }))];
  assert.equal(us.length, 12);
  assert.deepEqual(G.benchmarkSequence(us, "").filter((r) => !r.ok), []);
  for (let i = 1; i < 11; i++) {
    const ids = plan[i - 1];
    if (ids.length > 1) assert.match(us[i], /whichever of these fits them best/, `step ${i + 1}`);
    if (ids.length && !ids.every((id) => ["ms-partner", "m365-support"].includes(id))) assert.match(us[i], /alongside|Tie it back/, `step ${i + 1} ties back`);
  }
  assert.match(us[10], /focus on just seeing if they are considering one Microsoft partner|having one Microsoft partner/i, "a step aimed at an area step 1 covers narrows to it");
  assert.match(us[11], /No questions\./);
});

test("A/B/C tests: every delivery keeps at least 75% of A, changes it in at least 4 places, and tone is one line", () => {
  const SE = require("../src/promptSeeds.js").SEEDS;
  const A = (id) => G.DEFAULT_ANGLES.find((a) => a.id === id);
  let n = 0;
  for (const seed of SE) {
    const f = G.generate(seed, [A("ms-partner"), A("m365-support")], { timing: "newYear" });
    const steps = [f, { systemPrompt: G.retouchSystem(f.systemPrompt, "second"), userPrompt: G.followOn(f.userPrompt, { step: 2, angles: [A("ms-partner")] }) },
      { systemPrompt: G.retouchSystem(f.systemPrompt, "final"), userPrompt: G.followOn(f.userPrompt, { step: 4, final: true, angles: [A("ms-partner")] }) }];
    for (const st of steps) for (const d of Object.keys(G.DELIVERIES)) for (const tone of ["", ...Object.keys(G.TONES)].slice(0, 3)) {
      const v = G.variantOf(st.systemPrompt, st.userPrompt, { delivery: d, tone });
      assert.deepEqual(G.benchmarkVariant(st, v, d).filter((r) => !r.ok), [], `${seed.id} ${d} ${tone}`);
      if (tone) assert.equal((v.systemPrompt.match(/^Tone:/gm) || []).length, 1);
      n++;
    }
  }
  assert.ok(n >= 900);
  const t = G.applyTone("x\n### End of focus", "direct");
  assert.match(t, /^Tone: direct and brief[^\n]*This replaces any tone or voice described above\.\n### End of focus$/m);
  assert.equal(G.applyTone(t, "peer").match(/^Tone:/gm).length, 1);
});

test("sequence benchmarks check each step against its own Close and Touch, not its position", () => {
  const SE = require("../src/promptSeeds.js").SEEDS;
  const seed = SE.find((x) => /Wired Solutions Outbound/.test(x.sequence) && /Step 1/.test(x.step));
  const A = (id) => G.DEFAULT_ANGLES.find((a) => a.id === id), as = [A("ms-partner")];
  const f = G.generate(seed, as, {});
  for (const cta of ["statement", "soft", "call", "question", "statementQuestion"]) {
    const s2 = G.adjustStep("", G.followOn(f.userPrompt, { step: 2, angles: as }), { cta }).userPrompt;
    const us = [f.userPrompt, s2, G.followOn(f.userPrompt, { step: 3, angles: as }), G.followOn(f.userPrompt, { step: 4, final: true, angles: as })];
    assert.deepEqual(G.benchmarkSequence(us, "", [{}, { touch: "second", cta }, { touch: "third" }, { touch: "final" }]).filter((r) => !r.ok), [], cta);
  }
  const stillAsks = G.followOn(f.userPrompt, { step: 2, angles: as });
  assert.ok(G.benchmarkSequence([f.userPrompt, stillAsks], "", [{}, { touch: "second", cta: "statement" }]).some((r) => !r.ok && r.id === "close"), "a statement close that still asks is flagged");
});

test("a close out aimed at areas the first email already covers never names them twice", () => {
  const SE = require("../src/promptSeeds.js").SEEDS;
  const seed = SE.find((x) => /Wired Solutions Outbound/.test(x.sequence) && /Step 1/.test(x.step));
  const A = (id) => G.DEFAULT_ANGLES.find((a) => a.id === id), as = [A("ms-partner"), A("m365-support")];
  const f = G.generate(seed, as, { timing: "newYear" });
  const u = G.followOn(f.userPrompt, { step: 4, final: true, angles: as, stepAngles: [A("ms-partner"), A("managed"), A("dyn-any")], timing: "newYear" });
  const line = /For this last email[^.]*\./.exec(u)[0];
  assert.equal((line.match(/one Microsoft partner for all of Microsoft/g) || []).length, 1, line);
  assert.match(line, /Managed IT|managed/i);
});
