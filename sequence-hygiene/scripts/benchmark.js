// Benchmarks for the Generator: every build style against what its output must include, how the settings
// differ from each other, and whole sequences built from a first email. Made-up and seed data only.
// Run: node scripts/benchmark.js [out.md]
const G = require("../src/generator.js"), SB = require("../src/seqbuild.js"), SEEDS = require("../src/promptSeeds.js").SEEDS;
const fs = require("fs");
const A = G.DEFAULT_ANGLES;
const TIMINGS = ["", "newYear", "newQuarter", "budget"], TOUCHES = ["", "first", "second", "third", "final"], SENDERS = ["", "jack", "carly"];
const stats = {}, fails = {};
let builds = 0;
for (const seed of SEEDS) for (const a of A) for (const timing of TIMINGS) for (const touch of TOUCHES) for (const sender of SENDERS) {
  const o = { timing, touch, sender };
  const out = G.generate(seed, a, o);
  builds++;
  for (const r of G.benchmark(seed, [a], o, out)) {
    const s = (stats[r.id] = stats[r.id] || { label: r.label, pass: 0, n: 0 }); s.n++; if (r.ok) s.pass++;
    else (fails[r.id] = fails[r.id] || []).push(`${seed.sequence} ${seed.step} · ${a.name} · ${JSON.stringify(o)} · ${r.why}`);
  }
}
// Differences: changing one setting must change the user prompt, in the spots it owns.
const live = SEEDS.filter((s) => /^\s*You work for Wired CIO/.test(s.userPrompt));
const sentence = (u, re) => (re.exec(u) || [""])[0];
const SPOTS = { focus: /For this (?:last )?email[^.]*\./, mention: /Mention that you[^.]*\./, assume: /make a reasonable assumption about[^.]*\./, end: /End with[^.]*\./ };
const diff = [];
for (const seed of live) {
  const by = (list, f) => new Set(list.map((v) => G.generate(seed, f(v).a, f(v).o).userPrompt)).size;
  diff.push({ seed: `${seed.sequence} ${seed.step}`,
    angles: [by(A, (a) => ({ a, o: {} })), A.length],
    timing: [by(TIMINGS, (t) => ({ a: A[0], o: { timing: t } })), TIMINGS.length],
    touch: [by(TOUCHES, (t) => ({ a: A[0], o: { touch: t } })), TOUCHES.length] });
}
// Which spots each angle changes, on Jack's Dynamics Sequence step 2.
const ref = live.find((s) => /Jacks Dynamics Sequence/.test(s.sequence)) || live[0];
const spotRows = A.map((a) => { const u = G.generate(ref, a, { timing: "newYear" }).userPrompt; return [a.name, ...Object.values(SPOTS).map((re) => sentence(u, re).replace(/\s+/g, " "))]; });
// Whole sequences: a first email, two follow ups and a close out, with and without a different angle on step 3.
const seqStats = {}, seqFails = [];
let seqs = 0;
for (const seed of live) for (const a of A) for (const timing of ["", "newYear"]) for (const alt of [null, A.find((x) => x.id === "lic")]) {
  const first = G.generate(seed, a, { timing });
  const steps = SB.presetSteps("email"); steps[0].override = { userPrompt: first.userPrompt, systemPrompt: first.systemPrompt };
  if (alt && alt.id !== a.id) steps[2].angleId = alt.id;
  const d = SB.newSeqDraft({ angleIds: [a.id], sender: "", timing, steps });
  const users = d.steps.map((s) => SB.buildStep(d, s, [a], seed).userPrompt);
  const area = (/(?:to be|dive in deeper) around ([^,.]+)/.exec(first.userPrompt) || [])[1] || "";
  seqs++;
  for (const r of G.benchmarkSequence(users, "")) { const k = `${r.id}`; const s = (seqStats[k] = seqStats[k] || { label: r.label, pass: 0, n: 0 }); s.n++; if (r.ok) s.pass++; else seqFails.push(`${seed.sequence} · ${a.name} · step ${r.step} · ${r.why}`); }
  const k = "connect"; const s = (seqStats[k] = seqStats[k] || { label: "Every later step names step 1's area (or ties its own angle back to it)", pass: 0, n: 0 });
  users.slice(1).forEach((u, i) => { s.n++; const ok = (area && u.includes(area.slice(0, 40))) || /alongside/.test(u); if (ok) s.pass++; else seqFails.push(`${seed.sequence} · ${a.name} · step ${i + 2} · doesn't tie back`); });
}
const pct = (s) => `${s.pass}/${s.n}${s.pass === s.n ? "" : ` (${Math.round((100 * s.pass) / s.n)}%)`}`;
const md = [`# Generator benchmarks`, "", `${builds} single-email builds (${SEEDS.length} starting prompts × ${A.length} angles × ${TIMINGS.length} timings × ${TOUCHES.length} touchpoints × ${SENDERS.length} senders) and ${seqs} four-email sequences.`, "",
  "## What every build must include", "", "| Check | Passed |", "|---|---|", ...Object.values(stats).map((s) => `| ${s.label} | ${pct(s)} |`), "",
  ...Object.entries(fails).flatMap(([k, l]) => [`**${stats[k].label}**, first misses:`, ...l.slice(0, 5).map((x) => `- ${x}`), ""]),
  "## Do the settings make a difference", "", "Distinct user prompts when only one setting changes (should equal the number of choices).", "", "| Starting prompt | Angles | Timing | Touchpoint |", "|---|---|---|---|",
  ...diff.map((r) => `| ${r.seed} | ${r.angles[0]}/${r.angles[1]} | ${r.timing[0]}/${r.timing[1]} | ${r.touch[0]}/${r.touch[1]} |`), "",
  `## What each angle changes (${ref.sequence} ${ref.step}, New year)`, "", "| Angle | Focus sentence | Mention line | Assumption | Close |", "|---|---|---|---|---|",
  ...spotRows.map((r) => `| ${r.map((c) => c.replace(/\|/g, "/")).join(" | ")} |`), "",
  "## Whole sequences (first email, two follow ups, close out)", "", "| Check | Passed |", "|---|---|", ...Object.values(seqStats).map((s) => `| ${s.label} | ${pct(s)} |`), "",
  ...(seqFails.length ? ["First misses:", ...seqFails.slice(0, 10).map((x) => `- ${x}`)] : []),
].join("\n");
const outPath = process.argv[2];
if (outPath) fs.writeFileSync(outPath, md);
const allPass = Object.values(stats).every((s) => s.pass === s.n) && Object.values(seqStats).every((s) => s.pass === s.n) && diff.every((r) => r.angles[0] === r.angles[1] && r.timing[0] === r.timing[1] && r.touch[0] === r.touch[1]);
console.log(md.split("## What each angle")[0]);
console.log(md.split("## Whole sequences")[1] ? `## Whole sequences${md.split("## Whole sequences")[1]}` : "");
if (require.main === module && !allPass) process.exitCode = 1;
module.exports = { allPass };
