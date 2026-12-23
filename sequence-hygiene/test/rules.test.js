// Run: node --test sequence-hygiene/test
// Every person, company and id below is made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/rules.js");
const { DEFAULTS } = require("../src/config.js");

const cfg = JSON.parse(JSON.stringify(DEFAULTS));
cfg.callSequences = { dynamics: ["seqCall"], m365: [] };
const O = cfg.outcomes;
const NOW = Date.parse("2026-11-23T12:00:00Z");
const TARGET = { id: "seqTarget", name: "Test Email Sequence" };
const SEQS = {
  seqTarget: { name: "Test Email Sequence", numSteps: 3, steps: [1, 2, 3].map((n) => ({ position: n, type: "auto_email" })) },
  seqCall: { name: "Test Call Sequence", numSteps: 6, steps: [
    { position: 1, type: "call" }, { position: 2, type: "auto_email" }, { position: 3, type: "call" },
    { position: 4, type: "linkedin_step_connect" }, { position: 5, type: "call" }, { position: 6, type: "auto_email" }] },
  seqOld: { name: "Old Sequence", numSteps: 6, steps: [
    { position: 1, type: "auto_email" }, { position: 2, type: "call" }, { position: 3, type: "auto_email" },
    { position: 4, type: "linkedin_step_message" }, { position: 5, type: "call" }, { position: 6, type: "auto_email" }] },
};

let n = 0;
function person(over = {}) {
  n += 1;
  const id = over.apolloId || `c${n}`;
  return {
    apolloId: id, name: over.name || `Pat Example${n}`, first: "Pat", last: `Example${n}`,
    email: over.email !== undefined ? over.email : `pat${n}@acme${n}.example`, emailStatus: "verified", title: "Controller",
    company: over.company || `Acme ${n} Inc`, companyKey: R.companyKey(over.company || `Acme ${n} Inc`),
    domain: over.domain || (over.email ? R.emailDomain(over.email) : `acme${n}.example`),
    stageId: null, unsubscribed: false, callOptedOut: false, customText: "Interested in Dynamics 365 Business Central",
    enrollments: [{ sequenceId: "seqTarget", sequenceName: "Test Email Sequence", status: "paused", addedAt: "2026-11-23T10:00:00Z", apolloContactId: id }],
    calls: [], emails: [], meetings: [], deals: [], outlookMail: [], clientFlags: [], sourceChecks: {},
    link: `https://app.apollo.io/#/contacts/${id}`,
    ...over,
  };
}
const call = (over) => ({ id: `call${Math.random()}`, contactId: "x", outcomeId: null, durationSec: 0, summary: "", trellusUrl: null, at: "2026-11-01T15:00:00Z", caller: "Jack", ...over });
function run(people, extra = {}) {
  return R.evaluateRun({ cfg, now: NOW, target: TARGET, sequences: SEQS, product: "dynamics", targetEmailOnly: true, people, ...extra }).people;
}
const one = (p, extra) => run([p], extra)[0];
// With Settings allowing inferred readings (a call summary, a no-note call) to finish on their own.
const oneF = (p) => one(p, { cfg: { ...cfg, inferredFinish: "finish" } });
const rules = (p) => p.findings.map((f) => f.rule);

// ---------- baseline ----------
test("a clean lead with nothing on file is KEEP / never touched", () => {
  const p = one(person());
  assert.equal(p.bucket, "KEEP");
  assert.equal(p.status, "never");
  assert.equal(p.keepGroup, "Never touched");
});

// ---------- phone: rules 1-3 ----------
test("rule 1: each contact outcome removes with the right status", () => {
  const cases = [[O.meetingBooked, "live"], [O.infoRequested, "live"], [O.callBack, "live"], [O.pendingReview, "live"], [O.notInterested, "closed"], [O.doNotContact, "closed"]];
  for (const [outcomeId, status] of cases) {
    const p = one(person({ calls: [call({ outcomeId })] }));
    assert.equal(p.bucket, "REMOVE", outcomeId);
    assert.equal(p.status, status, outcomeId);
  }
});
test("trap: gatekeeper-only stays (KEEP, touched)", () => {
  const p = one(person({ calls: [call({ outcomeId: O.gatekeeper, summary: "The gatekeeper said Pat was unavailable and took Jack's number." })] }));
  assert.equal(p.bucket, "KEEP");
  assert.equal(p.status, "touched");
  assert.equal(p.keepGroup, "Touched, no contact");
});
test("no answer and left voicemail stay as touched", () => {
  for (const outcomeId of [O.noAnswer, O.leftVoicemail]) {
    const p = one(person({ calls: [call({ outcomeId })] }));
    assert.equal(p.bucket, "KEEP");
    assert.equal(p.status, "touched");
  }
});
test("transferred to voicemail stays", () => {
  const p = one(person({ calls: [call({ outcomeId: null, summary: "Front desk transferred Jack to voicemail; left a message." })] }));
  assert.equal(p.bucket, "KEEP");
});
test("trap: a 4-minute No Disposition call goes", () => {
  const p = one(person({ calls: [call({ outcomeId: null, durationSec: 241 })] }));
  assert.equal(p.bucket, "REMOVE");
  assert.ok(rules(p).includes(2));
  assert.equal(p.totals.callsConnected, 1);
});
test("rule 2: a 2-4 minute No Disposition call with no note goes; with a gatekeeper note it stays", () => {
  assert.equal(oneF(person({ calls: [call({ durationSec: 150 })] })).bucket, "REMOVE");
  assert.equal(one(person({ calls: [call({ durationSec: 150, summary: "Receptionist took a message." })] })).bucket, "KEEP");
  assert.equal(one(person({ calls: [call({ durationSec: 90 })] })).bucket, "KEEP");
});
test("trap: a Trellus summary showing a conversation overrides a No Answer log", () => {
  const p = oneF(person({ calls: [call({ outcomeId: O.noAnswer, trellusUrl: "https://app.trellus.ai/transcripts?id=fake", summary: "Jack spoke with Pat about Business Central. Pat said they are evaluating options and asked for pricing." })] }));
  assert.equal(p.bucket, "REMOVE");
  const f = p.findings.find((x) => x.rule === 2);
  assert.match(f.source, /Trellus/);
  assert.equal(f.link, "https://app.trellus.ai/transcripts?id=fake");
});
test("rule 2: summary wording maps to the right status", () => {
  assert.equal(one(person({ calls: [call({ summary: "Pat said they are not interested at this time." })] })).status, "closed");
  assert.equal(one(person({ calls: [call({ summary: "Jack and Pat set up a demo for next Tuesday." })] })).status, "live");
  assert.equal(one(person({ calls: [call({ summary: "Jack talked with Pat about their current ERP." })] })).status, "contacted");
});
test("rule 2: talking to the receptionist is not talking to the prospect", () => {
  const a = R.analyzeCallSummary("Jack spoke with the receptionist. She said Pat is out of the office this week.");
  assert.equal(a.kind, "gatekeeper");
});
test("rule 3: opted out of calls removes", () => {
  const p = one(person({ callOptedOut: true }));
  assert.equal(p.bucket, "REMOVE");
  assert.equal(p.status, "closed");
});
test("wrong number never finishes anyone, even with the old Remove setting saved", () => {
  assert.equal(one(person({ calls: [call({ outcomeId: O.wrongNumber })] })).bucket, "KEEP");
  cfg.wrongNumber = "remove";
  assert.equal(one(person({ calls: [call({ outcomeId: O.wrongNumber })] })).bucket, "KEEP");
  cfg.wrongNumber = "review";
});

// ---------- email: rules 4-6 ----------
test("trap: an unreplied sequence email stays (touched)", () => {
  const p = one(person({ emails: [{ id: "m1", delivered: true, status: "completed", subject: "hello" }] }));
  assert.equal(p.bucket, "KEEP");
  assert.equal(p.status, "touched");
  assert.equal(p.totals.emailsSent, 1);
});
test("rule 4: a reply removes", () => {
  const p = one(person({ emails: [{ id: "m1", delivered: true, replied: true, subject: "hello" }] }));
  assert.equal(p.bucket, "REMOVE");
  assert.equal(p.status, "contacted");
});
test("rule 5: unsubscribed, bounced, spam-blocked, invalid and no email all remove", () => {
  assert.equal(one(person({ unsubscribed: true })).bucket, "REMOVE");
  assert.equal(one(person({ emails: [{ id: "m", bounced: true }] })).bucket, "REMOVE");
  assert.equal(one(person({ emails: [{ id: "m", spamBlocked: true }] })).bucket, "REMOVE");
  assert.equal(one(person({ emailStatus: "invalid" })).bucket, "REMOVE");
  assert.equal(one(person({ email: "" })).bucket, "REMOVE");
});
test("rule 6: a real Outlook message from them removes; an auto-reply does not", () => {
  const e = "dana@realco.example";
  const ooo = one(person({ email: e, outlookMail: [R.adaptOutlookMail({ id: "1", sender: e, subject: "Automatic reply: Microsoft solutions" }, "me")] }));
  assert.equal(ooo.bucket, "KEEP");
  const real = one(person({ email: e, outlookMail: [R.adaptOutlookMail({ id: "2", sender: e, subject: "RE: Microsoft solutions" }, "me")] }));
  assert.equal(real.bucket, "REMOVE");
});

// ---------- meetings / CRM: rules 7-10 ----------
test("rule 7: an upcoming meeting is live, a past one is contacted", () => {
  assert.equal(one(person({ meetings: [{ title: "Intro", at: "2026-12-01T15:00:00Z", source: "Outlook calendar" }] })).status, "live");
  assert.equal(one(person({ meetings: [{ title: "Intro", at: "2026-10-01T15:00:00Z", source: "Echo" }] })).status, "contacted");
});
test("trap: an Echo meeting with a colleague at the same domain removes the whole company", () => {
  const a = person({ email: "a@globex.example", company: "Globex LLC" });
  const b = person({ email: "b@globex.example", company: "Globex LLC" });
  const res = run([a, b], { companySources: [{ companyKey: R.companyKey("Globex"), domain: "globex.example", reason: "Echo meeting: Globex discovery", source: "Echo", at: "2026-10-01T15:00:00Z", kind: "contact" }] });
  for (const p of res) {
    assert.equal(p.bucket, "REMOVE");
    assert.ok(rules(p).includes(18));
  }
});
test("rule 18: a colleague's own reply or connected call removes everyone else at the company", () => {
  const a = person({ email: "a@initech.example", company: "Initech", emails: [{ id: "m", replied: true }] });
  const b = person({ email: "b@initech.example", company: "Initech" });
  const [, pb] = run([a, b]);
  assert.equal(pb.bucket, "REMOVE");
  const f = pb.findings.find((x) => x.rule === 18);
  assert.match(f.basis, /email domain/);
});
test("rule 18: company-name match works when domains differ, and says so", () => {
  const a = person({ email: "a@umbrella-corp.example", company: "Umbrella Corporation", calls: [call({ outcomeId: O.meetingBooked })] });
  const b = person({ email: "b@umbrellagroup.example", company: "Umbrella Corp." });
  const [, pb] = run([a, b]);
  assert.equal(pb.bucket, "REMOVE");
  assert.match(pb.findings.find((x) => x.rule === 18).basis, /company name/);
});
test("rule 18: two people sharing only a free email domain are not linked", () => {
  const a = person({ email: "a@gmail.com", company: "Alpha Co", domain: "gmail.com", emails: [{ id: "m", replied: true }] });
  const b = person({ email: "b@gmail.com", company: "Beta Co", domain: "gmail.com" });
  const [, pb] = run([a, b]);
  assert.equal(pb.bucket, "KEEP");
});
test("rule 8: each remove stage removes; Follow Up and Open do not", () => {
  for (const id of Object.keys(cfg.removeStages)) assert.equal(one(person({ stageId: id })).bucket, "REMOVE", id);
  for (const id of Object.keys(cfg.okStages)) assert.equal(one(person({ stageId: id })).bucket, "KEEP", id);
  assert.equal(one(person({ stageId: "unknownstage" })).bucket, "REVIEW");
});
test("rule 9: a deal on file anywhere removes", () => {
  for (const source of ["Apollo", "HubSpot", "Switchboard"]) {
    const p = one(person({ deals: [{ source, name: "Test deal", stage: "Proposal", closed: false, won: false }] }));
    assert.equal(p.bucket, "REMOVE", source);
    assert.equal(p.status, "live", source);
  }
});
test("trap: a client in HubSpot / Switchboard goes even with a blank Apollo stage", () => {
  for (const source of ["HubSpot", "Switchboard"]) {
    const a = person({ stageId: null, email: `x@client-${source}.example`, company: `Client ${source}` });
    const [p] = run([a], { companySources: [{ domain: `client-${source}.example`, companyKey: R.companyKey(`Client ${source}`), reason: `${source}: active client`, source, kind: "client" }] });
    assert.equal(p.bucket, "REMOVE", source);
    assert.equal(p.status, "closed", source);
    assert.ok(rules(p).includes(10), source);
  }
});

// ---------- sequence state: rules 11-16 ----------
test("rule 11: an earlier sequence that ended on contact removes", () => {
  for (const reason of ["talked on phone", "Replied", "interested", "meeting booked", "appointment set"]) {
    const p = one(person({ enrollments: [
      { sequenceId: "seqTarget", status: "paused" },
      { sequenceId: "seqOld", sequenceName: "Old Sequence", status: "finished", reason, step: 3, finishedAt: "2026-06-01T00:00:00Z" }] }));
    assert.equal(p.bucket, "REMOVE", reason);
  }
});
test("trap: a 6-step sequence finished at step 4 shows step 4 of 6 with the 4 touches listed", () => {
  const p = one(person({
    enrollments: [{ sequenceId: "seqTarget", status: "paused" },
      { sequenceId: "seqOld", sequenceName: "Old Sequence", status: "finished", reason: "Completed", step: 4, addedAt: "2026-05-01T00:00:00Z", finishedAt: "2026-05-20T00:00:00Z" }],
    emails: [{ id: "e1", sequenceId: "seqOld", delivered: true, at: "2026-05-01T00:00:00Z" }, { id: "e3", sequenceId: "seqOld", delivered: true, at: "2026-05-08T00:00:00Z" }],
    calls: [call({ outcomeId: O.noAnswer, sequenceId: "seqOld", sequenceName: "Old Sequence", step: 2, at: "2026-05-04T00:00:00Z" })],
  }));
  assert.equal(p.totals.furthestLabel, "step 4 of 6");
  assert.equal(p.totals.linkedin, 1);
  assert.equal(p.totals.touchpoints, 4);
  const tp = R.touchpoints(p, { cfg, sequences: SEQS, target: TARGET });
  const steps = tp.filter((t) => t.kind !== "Sequence");
  assert.equal(steps.length, 4); // 2 emails, 1 call, 1 LinkedIn step
  assert.deepEqual(steps.map((t) => t.kind).sort(), ["Call", "Email", "Email", "LinkedIn"]);
  assert.ok(tp.some((t) => t.kind === "Sequence" && t.step === "step 4 of 6"));
  assert.equal(p.bucket, "KEEP");
});
test("rule 12: active or paused in another sequence is a CONFLICT", () => {
  const p = one(person({ enrollments: [{ sequenceId: "seqTarget", status: "paused" }, { sequenceId: "seqOld", sequenceName: "Old Sequence", status: "active", step: 2 }] }));
  assert.equal(p.bucket, "CONFLICTS");
});
test("rule 13: ever in the live call sequence for this product -> out of an email-only sequence", () => {
  const p = one(person({ enrollments: [{ sequenceId: "seqTarget", status: "paused" }, { sequenceId: "seqCall", sequenceName: "Test Call Sequence", status: "finished", reason: "Completed", step: 6 }] }));
  assert.equal(p.bucket, "REMOVE");
  assert.ok(rules(p).includes(13));
  const notEmailOnly = run([person({ enrollments: [{ sequenceId: "seqTarget", status: "paused" }, { sequenceId: "seqCall", status: "finished", reason: "Completed", step: 6 }] })], { targetEmailOnly: false })[0];
  assert.ok(!rules(notEmailOnly).includes(13));
});
test("rule 14: a colleague active in the call sequence is a CONFLICT", () => {
  const p = person({ email: "p@hooli.example", company: "Hooli" });
  const colleague = { apolloId: "col1", name: "Col League", email: "col@hooli.example", domain: "hooli.example", company: "Hooli", companyKey: "hooli", enrollments: [{ sequenceId: "seqCall", sequenceName: "Test Call Sequence", status: "active", step: 2 }], calls: [], emails: [] };
  const [r] = run([p], { colleagues: [colleague] });
  assert.equal(r.bucket, "CONFLICTS");
  assert.ok(rules(r).includes(14));
});
test("rule 15: several from one company -> best one kept, rest to REVIEW", () => {
  const a = person({ email: "a@stark.example", company: "Stark", title: "Office Manager" });
  const b = person({ email: "b@stark.example", company: "Stark", title: "CFO" });
  const [pa, pb] = run([a, b]);
  assert.equal(pb.bucket, "KEEP");
  assert.ok(pb.companyPick);
  assert.equal(pa.bucket, "REVIEW");
});
test("rule 16: the same person twice keeps one", () => {
  const a = person({ email: "same@dupe.example", company: "Dupe", addedAt: "2026-11-01T00:00:00Z" });
  const b = person({ email: "SAME@dupe.example".toLowerCase(), company: "Dupe", addedAt: "2026-11-02T00:00:00Z" });
  const [pa, pb] = run([a, b]);
  assert.notEqual(pa.bucket, "REMOVE");
  assert.equal(pb.bucket, "REMOVE");
  assert.ok(rules(pb).includes(16));
});

// ---------- fit: rule 17 ----------
test("rule 17: wrong product or no product signal goes to REVIEW, never REMOVE", () => {
  assert.equal(one(person({ customText: "Needs Microsoft 365 licensing for 40 users" })).bucket, "REVIEW");
  assert.equal(one(person({ customText: "" })).bucket, "REVIEW");
  assert.equal(one(person({ customText: "Wants a better CRM for sales" })).bucket, "REVIEW");
  assert.equal(one(person({ customText: "Looking at D365 Sales" })).bucket, "KEEP");
});
test("rule 17: short codes only count in capitals", () => {
  assert.ok(R.hasKeyword("Running GP 2018", cfg.keywords.dynamics));
  assert.ok(!R.hasKeyword("the gp of the company", cfg.keywords.dynamics));
});

// ---------- sources ----------
test("trap: a call result belonging to another contact is rejected", () => {
  const r = R.adaptApolloCall({ id: "k1", contact_id: "someoneElse", phone_call_outcome_id: O.meetingBooked }, ["c-me"]);
  assert.equal(r.ok, false);
  const ok = R.adaptApolloCall({ id: "k2", contact_id: "c-me", phone_call_outcome_id: O.noAnswer, duration: 0, note_text: "Called +15555550100 (MOBILE). Recording: https://app.trellus.ai/transcripts?id=abc" }, ["c-me"]);
  assert.equal(ok.ok, true);
  assert.equal(ok.call.summary, "");
  assert.equal(ok.call.trellusUrl, "https://app.trellus.ai/transcripts?id=abc");
});
test("trap: an unreachable source shows 'not checked' and sends the row to REVIEW", () => {
  const p = one(person({ sourceChecks: { HubSpot: { state: "error", reason: "connector needs reconnecting" } } }));
  assert.equal(p.bucket, "REVIEW");
  assert.match(p.findings.find((f) => f.rule === 0).reason, /HubSpot not checked/);
});
test("Apollo contact adapter reads sequence history, stage and opt-outs", () => {
  const raw = { id: "a1", name: "Lee Sample", first_name: "Lee", last_name: "Sample", email: "Lee@Sample.example", email_status: "verified", organization_name: "Sample Industries, Inc.", contact_stage_id: "st", email_unsubscribed: false, call_opted_out: true, account: { id: "acc", domain: "sample.example" }, typed_custom_fields: { f1: "Dynamics 365", f2: 3 }, contact_campaign_statuses: [{ emailer_campaign_id: "s1", emailer_campaign_name: "S1", status: "finished", current_step_position: 3, inactive_reason: "talked on phone", finished_at: "2026-11-20T00:00:00Z" }] };
  const p = R.adaptApolloContact(raw);
  assert.equal(p.email, "lee@sample.example");
  assert.equal(p.companyKey, "sample industries");
  assert.equal(p.domain, "sample.example");
  assert.equal(p.customText, "Dynamics 365");
  assert.equal(p.enrollments[0].reason, "talked on phone");
  assert.equal(p.callOptedOut, true);
});
test("Apollo email adapter rejects another contact's message", () => {
  assert.equal(R.adaptApolloMessage({ id: "m", contact_id: "other" }, ["me"]).ok, false);
  const ok = R.adaptApolloMessage({ id: "m", contact_id: "me", replied: true, variant: { subject: "hi" } }, ["me"]);
  assert.equal(ok.email.replied, true);
  assert.equal(ok.email.subject, "hi");
});
test("Echo, calendar, Switchboard and HubSpot adapters", () => {
  const echo = R.adaptEchoMeeting({ id: "e", title: "Globex: Discovery", company: "Globex, LLC", track: "Sales", started_at: "2026-10-01T00:00:00Z", people: ["Pat Example"], url: "https://echo.example/m/e" });
  assert.equal(echo.companyKey, "globex");
  const cal = R.adaptCalendarEvent({ id: "c", subject: "Intro", attendees: ["Jack@WiredCIO.com", "pat@globex.example"], organizer: "jack@wiredcio.com", start: { dateTime: "2026-10-01T10:00:00" }, isCancelled: false });
  assert.ok(cal.attendees.includes("pat@globex.example"));
  const sb = R.adaptSwitchboardCompany({ name: "Globex", deals: [{ id: "d", name: "Globex BC", stage: "Closed Won", url: "https://sb.example/d" }] });
  assert.equal(sb.deals[0].won, true);
  const hc = R.adaptHubspotCompany({ id: 1, properties: { name: "Globex", domain: "www.globex.example", lifecyclestage: "customer", num_associated_deals: "2" } }, "https://hs.example/{id}");
  assert.equal(hc.domain, "globex.example");
  assert.equal(hc.link, "https://hs.example/1");
  const hd = R.adaptHubspotDeal({ id: 2, properties: { dealname: "Globex", dealstage: "closedwon", hs_is_closed: "true", hs_is_closed_won: "true" } });
  assert.equal(hd.won, true);
});

test("deals say open or closed, with the right date", () => {
  const won = R.adaptHubspotDeal({ id: 2, properties: { dealname: "Globex BC", dealstage: "closedwon", hs_is_closed: "true", hs_is_closed_won: "true", closedate: "2026-03-04T15:00:00Z", createdate: "2025-11-01T00:00:00Z" } });
  assert.equal(R.dealReason(won), 'HubSpot deal "Globex BC": Closed won Mar 4, 2026 (stage: closedwon)');
  const lost = R.adaptHubspotDeal({ id: 3, properties: { dealname: "Globex CRM", dealstage: "closedlost", hs_is_closed: "true", hs_is_closed_won: "false", closedate: "2026-01-10T00:00:00Z" } });
  assert.equal(R.dealState(lost), "Closed lost");
  assert.equal(lost.at, "2026-01-10T00:00:00Z");
  // An open deal's closedate is only the expected close date: never shown as a close.
  const open = R.adaptHubspotDeal({ id: 4, properties: { dealname: "Globex M365", dealstage: "qualified", hs_is_closed: "false", closedate: "2027-02-01T00:00:00Z", createdate: "2026-09-15T00:00:00Z" } });
  assert.equal(open.closedAt, null);
  assert.equal(open.at, "2026-09-15T00:00:00Z");
  assert.equal(R.dealReason(open), 'HubSpot deal "Globex M365": Open, opened Sep 15, 2026 (stage: qualified)');
  const sb = R.adaptSwitchboardCompany({ name: "Globex", deals: [
    { id: "a", name: "Globex BC", stage: "Closed Lost", closed_on: "2026-05-02T00:00:00Z" },
    { id: "b", name: "Globex Azure", stage: "Proposal", created_at: "2026-08-20T00:00:00Z", stage_changed_at: "2026-10-01T00:00:00Z" },
    { id: "c", name: "Globex Old", stage: "Closed Won" }] });
  assert.equal(R.dealReason(sb.deals[0]), 'Switchboard deal "Globex BC": Closed lost May 2, 2026 (stage: Closed Lost)');
  assert.equal(R.dealReason(sb.deals[1]), 'Switchboard deal "Globex Azure": Open, opened Aug 20, 2026 (stage: Proposal)');
  assert.equal(R.dealReason(sb.deals[2]), 'Switchboard deal "Globex Old": Closed won, close date not recorded (stage: Closed Won)');
  // Switchboard's real shape: stage "Lost" with closed_on empty; the stage change is when it closed.
  const real = R.adaptSwitchboardCompany({ name: "Globex", deals: [
    { id: "r1", name: "Globex BC", stage: "Lost", closed_on: null, stage_changed_at: "2026-12-09T22:50:54Z" },
    { id: "r2", name: "Globex CRM", stage: "Proposal", closed_on: null, stage_changed_at: "2026-11-20T18:00:00Z" }] });
  assert.equal(R.dealReason(real.deals[0]), 'Switchboard deal "Globex BC": Closed lost Dec 9, 2026 (stage: Lost)');
  assert.equal(R.dealReason(real.deals[1]), 'Switchboard deal "Globex CRM": Open, in this stage since Nov 20, 2026 (stage: Proposal)');
});

// ---------- actions + CSV ----------
test("planActions: finish by default, remove when chosen, per-sequence choices, older saves", () => {
  const a = person({ enrollments: [{ sequenceId: "seqTarget", status: "paused" }, { sequenceId: "seqOld", status: "active", apolloContactId: "a-old" }, { sequenceId: "seqTwo", status: "paused", apolloContactId: "a-two" }] });
  const b = person();
  const c = person();
  const res = run([a, b, c]);
  const decisions = { [res[0].uid]: { action: "remove", finishElsewhere: true }, [res[1].uid]: { action: "move", moveTo: "seqOther", mode: "remove" }, [res[2].uid]: { action: "followup", note: "call next week" } };
  const pl = R.planActions(res, decisions, TARGET, { targetEverSent: false });
  assert.equal(pl.removeHere.length, 2);
  assert.equal(pl.removeHere[0].mode, "stop", "taking out finishes by default, even if the sequence never sent");
  assert.equal(pl.removeHere[1].mode, "remove", "remove only when chosen");
  assert.equal(pl.moveTo.length, 1);
  assert.deepEqual(pl.finishElsewhere.map((x) => [x.sequenceId, x.mode, x.contactId]).sort(), [["seqOld", "stop", "a-old"], ["seqTwo", "stop", "a-two"]], "older finishElsewhere:true finishes every other sequence");
  assert.equal(pl.noSequenceLeft.length, 1, "warns when someone comes out of every sequence");
  assert.equal(pl.tagged.length, 1);
  // per-sequence choices win over the older flag; keep in one = not 'no sequence left'
  const d2 = { [res[0].uid]: { action: "remove", mode: "finish", finishElsewhere: true, others: { seqOld: "keep", seqTwo: "remove" } } };
  const p2 = R.planActions(res, d2, TARGET);
  assert.deepEqual(p2.finishElsewhere.map((x) => [x.sequenceId, x.mode]), [["seqTwo", "remove"]]);
  assert.equal(p2.noSequenceLeft.length, 0);
  // keep here, finish elsewhere ("keep only here")
  const p3 = R.planActions(res, { [res[0].uid]: { action: "keep", others: { seqOld: "finish", seqTwo: "finish" } } }, TARGET);
  assert.equal(p3.removeHere.length, 0);
  assert.equal(p3.finishElsewhere.length, 2);
  assert.ok(p3.finishElsewhere.every((x) => x.mode === "stop"));
  assert.equal(R.otherEnrollments(res[0]).length, 2);
});
test("CSV escapes quotes, commas and spreadsheet formulas", () => {
  const csv = R.toCsv([{ a: 'He said "hi", ok', b: "=SUM(A1)" }], [{ label: "A", get: "a" }, { label: "B", get: "b" }]);
  assert.equal(csv, 'A,B\r\n"He said ""hi"", ok",\'=SUM(A1)');
});

test("rule catalog lists every rule 0-18 exactly once, each with a plain description", () => {
  const ids = R.RULES.map((r) => r.id).sort((a, b) => a - b);
  assert.deepEqual(ids, Array.from({ length: 19 }, (_, i) => i));
  for (const r of R.RULES) { assert.ok(r.what && r.name && ["remove", "review", "conflict"].includes(r.effect), r.id); assert.equal(R.RULE_LABEL[r.id] !== undefined, true); }
});
test("a switched-off rule never fires", () => {
  cfg.disabledRules = [17];
  assert.equal(one(person({ customText: "" })).bucket, "KEEP");
  cfg.disabledRules = [1];
  assert.equal(one(person({ calls: [call({ outcomeId: O.meetingBooked })] })).bucket, "KEEP");
  cfg.disabledRules = [];
  assert.equal(one(person({ customText: "" })).bucket, "REVIEW");
});

test("rule 2: our rep declining to hold is not the prospect declining", () => {
  const a = R.analyzeCallSummary("The rep declined to hold and opted to call back next week to reach Pat regarding Microsoft Dynamics.");
  assert.notEqual(a.kind, "declined");
  assert.equal(one(person({ calls: [call({ outcomeId: O.noAnswer, summary: "The rep declined to hold and opted to call back next week to reach Pat regarding Microsoft Dynamics." })] })).bucket, "KEEP");
});
test("rule 2: someone else asking us to call back later is not a conversation", () => {
  const s = "Jack called for Pat. She mentioned to call back later in the day since Pat is on California time.";
  assert.notEqual(R.analyzeCallSummary(s).kind, "spoke");
  assert.equal(one(person({ calls: [call({ outcomeId: O.noAnswer, summary: s })] })).bucket, "KEEP");
});
test("rule 2: a real conversation in the same note still counts", () => {
  const s = "The receptionist transferred Jack. Pat said they are evaluating Business Central for next year.";
  assert.equal(oneF(person({ calls: [call({ outcomeId: O.noAnswer, summary: s })] })).bucket, "REMOVE");
});

// ---------- inferred readings never finish on their own (Dec 23, 2026) ----------
test("a finish read only from a call summary goes to REVIEW by default, marked to check", () => {
  const p = one(person({ calls: [call({ outcomeId: O.noAnswer, summary: "Pat said they are evaluating Business Central for next year." })] }));
  assert.equal(p.bucket, "REVIEW");
  assert.ok(p.inferredOnly);
  assert.match(p.primaryReason, /^Check before finishing/);
  const q = one(person({ calls: [call({ durationSec: 150 })] }));
  assert.equal(q.bucket, "REVIEW", "a 2-4 minute no-note call is a guess too");
});
test("a logged outcome still finishes even when a summary is also there", () => {
  const p = one(person({ calls: [call({ outcomeId: O.noAnswer, summary: "Pat said they are evaluating options." }), call({ id: "c2", outcomeId: O.notInterested })] }));
  assert.equal(p.bucket, "REMOVE");
  assert.ok(!p.inferredOnly);
});
test("negated summaries are never read as contact", () => {
  for (const s of ["No conversation with the prospect occurred.", "No meeting was booked.", "No direct conversation with the prospect occurred and no next steps were established.",
    "No specific next steps or meeting booked.", "The call was cut off right after the intro, before any conversation with a decision maker could occur.",
    "Spoke with an unknown person who asked for my name.", "The agent declined and opted to call back at an unspecified later time."]) {
    assert.ok(["none", "gatekeeper"].includes(R.analyzeCallSummary(s).kind), s);
  }
  assert.equal(R.analyzeCallSummary("Pat immediately stated they were not interested and ended the call.").kind, "declined");
  assert.equal(R.analyzeCallSummary("We scheduled a meeting for Monday at 10:45 a.m.").kind, "meeting");
});
test("wrong number never finishes, whatever the summary says", () => {
  const p = oneF(person({ calls: [call({ outcomeId: O.wrongNumber, summary: "Spoke with Pat about Business Central. Pat asked for pricing." })] }));
  assert.equal(p.bucket, "KEEP");
});
test("bounces, verifications and no-reply senders are never someone writing to us", () => {
  for (const [sender, subject] of [["postmaster@acme.example", "[Postmaster] Email Delivery Failure"], ["noreply@acme.example", "Hello"], ["pat@acme.example", "Address Verified - Thank you!"]]) {
    assert.ok(R.adaptOutlookMail({ id: "m", sender, subject }).autoReply, sender);
  }
  assert.ok(!R.adaptOutlookMail({ id: "m", sender: "pat@acme.example", subject: "RE: Business Central" }).autoReply);
});

// ---------- Skip steps ----------
const rawTask = (o) => ({ id: "t1", type: "phone_call", status: "scheduled", due_date: "2026-11-17", adherence_status: "overdue",
  contact: { id: "c1", name: "Pat Example" }, sequence: { id: "seqCall", name: "Test Call Sequence", step_position: 1 }, ...o });
test("tasks: a task from another sequence is dropped", () => {
  assert.equal(R.adaptApolloTask(rawTask({ sequence: { id: "seqOther", step_position: 1 } }), "seqCall"), null);
  const t = R.adaptApolloTask(rawTask(), "seqCall");
  assert.equal(t.step, 1); assert.equal(t.typeLabel, "Call"); assert.equal(t.overdue, true); assert.equal(t.contactId, "c1");
});
test("tasks: grouped by step then type, overdue counted, overdue-only filter", () => {
  const tasks = [
    rawTask({ id: "a", sequence: { id: "s", step_position: 3 } }),
    rawTask({ id: "b", sequence: { id: "s", step_position: 1 }, adherence_status: "open", due_date: "2026-11-20" }),
    rawTask({ id: "c", sequence: { id: "s", step_position: 1 }, due_date: "2026-11-12" }),
    rawTask({ id: "d", type: "linkedin_step_message", sequence: { id: "s", step_position: 1 } }),
  ].map((r) => R.adaptApolloTask(r, "s"));
  const g = R.groupTasksByStep(tasks);
  assert.deepEqual(g.map((x) => `${x.step}:${x.typeLabel}:${x.tasks.length}:${x.overdue}`), ["1:Call:2:1", "1:LinkedIn message:1:1", "3:Call:1:1"]);
  assert.equal(g[0].earliest, "2026-11-12");
  assert.equal(R.groupTasksByStep(tasks, { overdueOnly: true }).reduce((n, x) => n + x.tasks.length, 0), 3);
});

// ---------- fast per-person call check ----------
test("calls: longest call plus outcome counts become scoreable calls", () => {
  const facets = [{ value: O.noAnswer, count: 6 }, { value: O.meetingBooked, count: 1 }, { value: O.notInterested, count: 2 }, { value: "other", count: 3 }];
  const longest = { id: "L1", contact_id: "c1", phone_call_outcome_id: O.notInterested, duration: 0, note_text: "" };
  const calls = R.callsFromSummary("c1", { longest, facets }, cfg);
  // longest (not interested) + 1 meeting booked + 1 more not interested; No Answer and No Disposition counts add nothing
  assert.equal(calls.length, 3);
  assert.equal(calls.filter((c) => c.outcomeId === O.notInterested).length, 2);
  assert.ok(calls.every((c) => c.contactId === "c1"));
  const p = one(person({ calls }));
  assert.equal(p.bucket, "REMOVE");
  assert.equal(R.callsFromSummary("c1", { longest: null, facets: [{ value: O.noAnswer, count: 9 }] }, cfg).length, 0);
});

// ---------- other sequences, now and before ----------
test("totals: active elsewhere and past sequences are listed separately", () => {
  const p = one(person({ enrollments: [
    { sequenceId: "seqTarget", status: "paused" },
    { sequenceId: "seqOld", sequenceName: "Old Sequence", status: "finished", reason: "Completed last step", finishedAt: "2026-06-01T00:00:00Z" },
    { sequenceId: "seqMisc", sequenceName: "Misc Sequence", status: "active", step: 2 },
  ] }));
  assert.deepEqual(p.totals.activeElsewhere.map((e) => [e.name, e.status, e.step]), [["Misc Sequence", "active", 2]]);
  assert.deepEqual(p.totals.pastSequences.map((e) => [e.name, e.reason]), [["Old Sequence", "Completed last step"]]);
  assert.equal(p.bucket, "CONFLICTS");
});

test("planActions: someone already finished in the checked sequence is left as is", () => {
  const people = [
    { uid: "a", name: "A", apolloId: "a", targetStatus: "finished", targetReason: "manually finished", findings: [], totals: {} },
    { uid: "b", name: "B", apolloId: "b", targetStatus: "active", findings: [], totals: {} },
    { uid: "c", name: "C", apolloId: "c", targetStatus: "paused", findings: [], totals: {} },
  ];
  const dec = { a: { action: "remove" }, b: { action: "remove" }, c: { action: "remove", mode: "remove" } };
  const pl = R.planActions(people, dec, { id: "t", name: "T" });
  assert.deepEqual(pl.removeHere.map((x) => [x.uid, x.mode]), [["b", "stop"], ["c", "remove"]]);
  assert.deepEqual(pl.alreadyOut.map((x) => [x.uid, x.status]), [["a", "finished"]]);
});

test("follow-up marks: Follow Up stage and logged dispositions, not No answer", () => {
  const cfg = require("../src/config.js").DEFAULTS || require("../src/config.js");
  const c = cfg.DEFAULTS || cfg;
  const none = R.followUpMarks({ stageId: null, calls: [{ outcomeId: c.outcomes.noAnswer }, { outcomeId: null }] }, c);
  assert.equal(none.any, false);
  const m = R.followUpMarks({ stageId: "6a73bd924f135d0014ac11a0", calls: [
    { outcomeId: c.outcomes.callBack, at: "2026-11-01T10:00:00Z" }, { outcomeId: c.outcomes.callBack, at: "2026-11-05T10:00:00Z" },
    { outcomeId: c.outcomes.leftVoicemail, at: "2026-10-01T10:00:00Z" }, { outcomeId: c.outcomes.noAnswer } ] }, c);
  assert.equal(m.followStage, "Follow Up");
  assert.deepEqual(m.dispositions.map((d) => [d.label, d.count]), [["Call back scheduled", 2], ["Left voicemail", 1]]);
  assert.equal(R.followUpMarks({ stageId: "6a65319835213500203822ef", calls: [] }, c).any, false);
});

test("batches: contacts added within 30 minutes of each other form one batch, newest first, with live counts", () => {
  const e = (at, status = "active", by = "u1") => ({ enrollments: [{ sequenceId: "S", addedAt: at, status, addedBy: by }] });
  const people = [
    e("2026-12-08T15:00:00Z"), e("2026-12-08T15:10:00Z"), e("2026-12-08T15:12:00Z", "finished"),
    e("2026-12-01T09:00:00Z", "paused", "u2"), e("2026-12-01T09:20:00Z", "active", "u2"),
    { enrollments: [{ sequenceId: "OTHER", addedAt: "2026-12-09T00:00:00Z" }] }, { enrollments: [{ sequenceId: "S" }] },
  ];
  const b = R.findBatches(people, "S");
  assert.equal(b.length, 2);
  assert.deepEqual([b[0].count, b[0].live, b[0].from, b[0].to], [3, 2, "2026-12-08T15:00:00.000Z", "2026-12-08T15:12:00.000Z"]);
  assert.deepEqual([b[1].count, b[1].live, b[1].by], [2, 2, ["u2"]]);
  assert.ok(R.inBatch("2026-12-08T15:10:00Z", b[0]) && !R.inBatch("2026-12-01T09:00:00Z", b[0]) && !R.inBatch(null, b[0]));
});

test("a sequence set to both products: either product's notes fit, and both products' call sequences count", () => {
  assert.deepEqual(R.productsOf("both"), ["dynamics", "m365"]);
  assert.deepEqual(R.productsOf("m365"), ["m365"]);
  assert.deepEqual(R.productsOf(""), []);
  assert.equal(R.productFit("Evaluating Business Central", "both", cfg), null);
  assert.equal(R.productFit("Moving email to Microsoft 365 and Azure", "both", cfg), null);
  assert.match(R.productFit("Moving email to Microsoft 365 and Azure", "dynamics", cfg).reason, /point to M365/);
  assert.match(R.productFit("Nothing useful here", "both", cfg).reason, /No product signal/);
  const c2 = { ...cfg, callSequences: { dynamics: ["seqCall"], m365: ["seqM365Call", "seqCall"] } };
  assert.deepEqual(R.callSeqsOf(c2, "both").sort(), ["seqCall", "seqM365Call"]);
  assert.deepEqual(R.callSeqsOf(c2, "m365"), ["seqM365Call", "seqCall"]);
  assert.deepEqual(R.callSeqsOf({ ...c2, callSequences: { ...c2.callSequences, both: ["x"] } }, "both"), ["x"]);
});

test("a check set to both products scans for both: M365 call sequence (rules 13, 14) and M365-only notes (rule 17)", () => {
  const cfgBoth = { ...cfg, callSequences: { dynamics: ["seqCall"], m365: ["seqM365Call"] } };
  const seqs = { ...SEQS, seqM365Call: { name: "M365 Calls", numSteps: 2, steps: [{ position: 1, type: "call" }, { position: 2, type: "call" }] } };
  const go = (product, people, colleagues = []) => R.evaluateRun({ cfg: cfgBoth, now: NOW, target: TARGET, sequences: seqs, product, targetEmailOnly: true, people, colleagues }).people;
  const m365Notes = "Moving email to Microsoft 365 and Azure";
  // Rule 17: M365-only notes fit "both" and "m365", not "dynamics".
  assert.ok(!rules(go("both", [person({ customText: m365Notes })])[0]).includes(17));
  assert.ok(rules(go("dynamics", [person({ customText: m365Notes })])[0]).includes(17));
  // Dynamics-only notes still fit "both".
  assert.ok(!rules(go("both", [person()])[0]).includes(17));
  // Rule 13: someone already in the M365 call sequence comes out under "both", not under "dynamics".
  const inM365 = () => person({ enrollments: [{ sequenceId: "seqTarget", sequenceName: "Test Email Sequence", status: "paused", addedAt: "2026-11-23T10:00:00Z" }, { sequenceId: "seqM365Call", sequenceName: "M365 Calls", status: "finished", addedAt: "2026-10-01T10:00:00Z" }] });
  assert.ok(rules(go("both", [inM365()])[0]).includes(13));
  assert.ok(!rules(go("dynamics", [inM365()])[0]).includes(13));
  // Rule 14: a colleague active in either product's call sequence is a conflict under "both".
  for (const sid of ["seqCall", "seqM365Call"]) {
    const p = person({ email: "p@initech.example", company: "Initech" });
    const col = { apolloId: "col" + sid, name: "Col League", email: "col@initech.example", domain: "initech.example", company: "Initech", companyKey: "initech", enrollments: [{ sequenceId: sid, sequenceName: sid, status: "active", step: 1 }], calls: [], emails: [] };
    const [r] = go("both", [p], [col]);
    assert.ok(rules(r).includes(14), sid);
  }
});

test("lastDisposition: the newest call outcome, No answer included", () => {
  const cfg = { outcomeLabels: { a: "Left voicemail", b: "No answer" }, outcomes: { noAnswer: "b" } };
  const p = { calls: [{ outcomeId: "a", at: "2026-11-01T10:00:00Z" }, { outcomeId: "b", at: "2026-11-05T10:00:00Z" }, { outcomeId: null, at: "2026-11-09T10:00:00Z" }] };
  assert.deepEqual(R.lastDisposition(p, cfg), { label: "No answer", at: Date.parse("2026-11-05T10:00:00Z") });
  assert.equal(R.lastDisposition({ calls: [] }, cfg), null);
});

test("whyLabel groups findings into reasons", () => {
  assert.equal(R.whyLabel({ rule: 1, reason: "Call outcome: Wrong number (bad phone, not a conversation)" }), "Call outcome: Wrong number");
  assert.equal(R.whyLabel({ rule: 1, reason: "Call outcome: Not interested" }), "Call outcome: Not interested");
  assert.equal(R.whyLabel({ rule: 2, reason: 'Call logged "Wrong number" but the summary says they spoke: "We talked."' }), 'Call summary overrides "Wrong number"');
  assert.equal(R.whyLabel({ rule: 2, reason: "No-disposition call lasted 3m 10s" }), "Long call, no disposition");
  assert.equal(R.whyLabel({ rule: 9, reason: 'HubSpot deal "Acme": Closed lost Mar 4, 2026 (stage: Lost)' }), "Deal: Closed lost");
  assert.equal(R.whyLabel({ rule: 18, reason: 'Company already engaged: Switchboard deal "X": Open, opened Mar 4, 2026' }), "Company deal: Open");
  assert.equal(R.whyLabel({ rule: 7, reason: "Held meeting: Intro" }), "Held meeting");
  assert.equal(R.whyLabel({ rule: 11, reason: '"Old seq" ended: Contact replied' }), "Earlier sequence ended: Contact replied");
});

test("whyKeys: bucket reasons plus logged dispositions", () => {
  const cfg = { outcomes: { noAnswer: "na" }, outcomeLabels: { wn: "Wrong number", na: "No answer" } };
  const p = { bucket: "REMOVE", findings: [
    { rule: 1, effect: "remove", reason: "Call outcome: Not interested" },
    { rule: 12, effect: "conflict", reason: 'Active in "Other"' },
  ], calls: [{ outcomeId: "wn", at: "2026-11-01T00:00:00Z" }, { outcomeId: "na", at: "2026-11-02T00:00:00Z" }] };
  const keys = R.whyKeys(p, cfg).map((k) => k.key);
  assert.deepEqual(keys, ["w:Call outcome: Not interested", "c:Wrong number"]);
  assert.deepEqual(R.whyKeys({ bucket: "KEEP", keepGroup: "Never touched", findings: [], calls: [] }, cfg).map((k) => k.key), ["w:Never touched"]);
});

test("dateWindow: last N days, months and custom ranges", () => {
  const now = new Date(2026, 11, 15, 12).getTime();
  const DAY = 86400000;
  const w30 = R.dateWindow({ preset: "30" }, now);
  assert.ok(R.inWindow(now - 10 * DAY, w30) && !R.inWindow(now - 40 * DAY, w30));
  const last = R.dateWindow({ preset: "last-month" }, now);
  assert.ok(R.inWindow(new Date(2026, 10, 30, 23).getTime(), last) && !R.inWindow(new Date(2026, 11, 1, 1).getTime(), last));
  const m = R.dateWindow({ preset: "month", month: "2026-03" }, now);
  assert.ok(R.inWindow(new Date(2026, 2, 31, 22).getTime(), m) && !R.inWindow(new Date(2026, 3, 1, 0).getTime(), m));
  const c = R.dateWindow({ preset: "custom", from: "2026-12-01", to: "2026-12-05" }, now);
  assert.ok(R.inWindow(new Date(2026, 11, 5, 23).getTime(), c) && !R.inWindow(new Date(2026, 11, 6, 0, 1).getTime(), c));
  assert.equal(R.dateWindow({ preset: "" }, now), null);
  assert.equal(R.dateWindow({ preset: "custom" }, now), null);
  assert.equal(R.inWindow(0, w30), false);
});

test("bring back: finished and stopped people can come back; opt-outs and bounces never do", () => {
  assert.equal(R.bringBackBlock({ status: "finished", reason: "Finished all steps" }), null);
  assert.equal(R.bringBackBlock({ status: "stopped", reason: "manually finished" }), null);
  assert.equal(R.bringBackBlock({ status: "removed", reason: "" }), null);
  assert.equal(R.bringBackBlock({ status: "bounced" }), "Their email bounced");
  assert.equal(R.bringBackBlock({ status: "unsubscribed" }), "They unsubscribed");
  assert.equal(R.bringBackBlock({ status: "finished", unsubscribed: true }), "They unsubscribed");
  for (const reason of ["contact_unsubscribed", "Do not contact", "opted out", "email bounce", "marked as spam"]) assert.ok(R.bringBackBlock({ status: "finished", reason }), reason);
});

test("bring back: Apollo's skipped ids are read as a list or grouped by reason", () => {
  assert.equal(R.skippedContacts({ skipped_contact_ids: ["a1"] }).get("a1"), "opt-out or enrollment rule");
  const m = R.skippedContacts({ skipped_contact_ids: { contacts_email_unsubscribed: ["a1"], enrollment_criteria_active_in_other_sequence: ["a2"] } });
  assert.equal(m.get("a1"), "email unsubscribed");
  assert.equal(m.get("a2"), "active in other sequence");
  assert.equal(R.skippedContacts({}).size, 0);
});

test("totals: the last touch says what it was", () => {
  const p = one(person({ calls: [call({ outcomeId: O.noAnswer, at: "2026-11-01T15:00:00Z" })], meetings: [{ at: "2026-11-05T15:00:00Z", title: "Intro" }] }));
  assert.equal(p.totals.lastTouchKind, "Meeting");
  const q = one(person({ calls: [call({ outcomeId: O.noAnswer, at: "2026-11-20T15:00:00Z" })] }));
  assert.equal(q.totals.lastTouchKind, "Call");
});

test("a colleague's call-summary reading spreads to the company only as a Check, never a finish", () => {
  const p = one(person(), { companySources: [{ companyKey: "acme works", domain: "acme.example", kind: "contact", source: "Trellus summary (in Apollo call note)", reason: "Ann Other (CFO): Call logged \"No answer\" but the summary shows they engaged: \"Ann said they are evaluating.\"", at: "2026-11-01T00:00:00Z" }] });
  assert.notEqual(p.bucket, "REMOVE");
});

// ---------- v79 (rules) fixes ----------
test("v79: on a voicemail or no-answer call, what we said or plan is never the prospect engaging", () => {
  const cases = [
    [O.leftVoicemail, "Jack left a voicemail introducing Wired CIO. The message offered pricing for Business Central."],
    [O.leftVoicemail, "Left a voicemail. Mentioned we could set up a demo next week."],
    [O.noAnswer, "Rang out. Jack will send pricing by email."],
  ];
  for (const [outcomeId, summary] of cases) {
    assert.equal(R.classifyCall({ outcomeId, summary, durationSec: 0 }, cfg).effect, "touch", summary);
    const p = oneF(person({ calls: [call({ outcomeId, summary })] }));
    assert.equal(p.bucket, "KEEP", summary);
    assert.equal(p.status, "touched", summary);
  }
  // A sentence that shows the prospect talking still overrides the log.
  assert.equal(R.classifyCall({ outcomeId: O.noAnswer, summary: "Jack spoke with Pat about Business Central.", durationSec: 0 }, cfg).effect, "remove");
});
test("v79: a gatekeeper's words in the next sentence are not the prospect speaking", () => {
  for (const summary of ["Reached the front desk. She said Mark handles IT and to email him.", "The receptionist answered. She mentioned they are evaluating ERP options."]) {
    assert.equal(R.analyzeCallSummary(summary).kind, "gatekeeper", summary);
    for (const outcomeId of [O.gatekeeper, null]) {
      const p = oneF(person({ calls: [call({ outcomeId, summary })] }));
      assert.equal(p.bucket, "KEEP", `${outcomeId} ${summary}`);
    }
  }
  // Once the summary names the prospect again, what they say counts.
  assert.equal(R.analyzeCallSummary("The receptionist transferred Jack. Pat said they are evaluating ERP options.").kind, "engaged");
});
test("v79: an open Apollo deal's expected close date is not a close", () => {
  const raw = { id: "c9", email: "pat@acme.example", deals: [{ id: "d1", name: "Acme BC", stage_name: "Discovery", is_closed: false, is_won: false, closed_date: "2027-03-31", created_at: "2026-10-01T15:00:00Z" }] };
  const d = R.adaptApolloContact(raw).deals[0];
  assert.equal(d.closed, false);
  assert.equal(d.closedAt, null);
  assert.equal(d.at, "2026-10-01T15:00:00Z");
  assert.equal(R.dealState(d), "Open");
  const p = one(person({ deals: [d] }));
  assert.equal(p.status, "live");
  const closed = R.adaptApolloContact({ ...raw, deals: [{ ...raw.deals[0], is_closed: true }] }).deals[0];
  assert.equal(closed.closed, true);
  assert.equal(closed.closedAt, "2027-03-31");
});
test("v79: a Switchboard stage with won't in it is an open deal", () => {
  const sb = R.adaptSwitchboardCompany({ name: "Acme", deals: [{ id: "s1", stage: "Proposal - won't proceed yet" }, { id: "s2", stage: "Closed Won" }, { id: "s3", stage: "closedwon" }] });
  assert.equal(sb.deals[0].won, false); assert.equal(sb.deals[0].closed, false);
  assert.equal(sb.deals[1].won, true); assert.equal(sb.deals[2].won, true);
  assert.equal(R.isActiveRoom("inactive"), false);
  assert.equal(R.isActiveRoom("Active"), true);
});
test("v79: people already out of the sequence don't drive rules 15 and 16", () => {
  const ann = person({ name: "Ann CFO", title: "CFO", email: "ann@initrode.example", company: "Initrode", targetStatus: "finished" });
  const bob = person({ name: "Bob Manager", title: "Manager", email: "bob@initrode.example", company: "Initrode", targetStatus: "active" });
  const [a, b] = run([ann, bob]);
  assert.ok(!rules(b).includes(15), "Bob is the only one still in, so no company pick");
  assert.ok(!a.companyPick);
  const early = person({ email: "dup@initrode.example", company: "Initrode", addedAt: "2026-10-01T00:00:00Z", targetStatus: "finished" });
  const later = person({ email: "dup@initrode.example", company: "Initrode", addedAt: "2026-11-01T00:00:00Z", targetStatus: "active" });
  const [, l] = run([early, later]);
  assert.ok(!rules(l).includes(16), "the live copy is not a duplicate of a finished one");
  // An isOut predicate (people taken out by Apply) is honoured too.
  const c1 = person({ email: "two@initrode.example", company: "Initrode", addedAt: "2026-10-01T00:00:00Z" });
  const c2 = person({ email: "two@initrode.example", company: "Initrode", addedAt: "2026-11-01T00:00:00Z" });
  const [, second] = run([c1, c2], { isOut: (p) => p.apolloId === c1.apolloId });
  assert.ok(!rules(second).includes(16));
  // Both still in: the later copy is still a duplicate.
  const [, again] = run([person({ email: "three@initrode.example", addedAt: "2026-10-01T00:00:00Z" }), person({ email: "three@initrode.example", addedAt: "2026-11-01T00:00:00Z" })]);
  assert.ok(rules(again).includes(16));
});
test("v79: with undated outcomes, the last disposition never claims to be the most recent", () => {
  const c = { outcomeLabels: { a: "Left voicemail", m: "Meeting booked" }, outcomes: { noAnswer: "n" } };
  const p = { calls: [{ outcomeId: "a", at: "2026-01-05T15:00:00Z" }, { outcomeId: "m" }] };
  const ld = R.lastDisposition(p, c);
  assert.match(ld.label, /^Left voicemail Jan 5, 2026 · also logged, no date: Meeting booked$/);
  assert.equal(ld.at, 0);
  assert.deepEqual(ld.undated, ["Meeting booked"]);
  assert.equal(R.lastDisposition({ calls: [{ outcomeId: "m" }] }, c).label, "Logged, no date: Meeting booked");
});
test("v79: reason dates are local time, the same as the date lines", () => {
  const was = process.env.TZ;
  process.env.TZ = "America/Chicago";
  try {
    assert.equal(R.shortDate("2026-12-01T00:00:00Z"), "Nov 30, 2026");
    assert.equal(R.shortDate("2027-03-31"), "Mar 31, 2027", "a date with no time stays that day");
    const local = new Date(R.toMs("2026-12-01T00:00:00Z"));
    assert.equal(local.getDate(), 30);
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});

test("v79 review: the prospect's own words after a voicemail or a transfer still count", () => {
  const R = require("../src/rules.js");
  const k = (t, o) => R.analyzeCallSummary(t, o).kind;
  assert.equal(k("Left voicemail. Said they are evaluating Business Central and want a demo.", { unreached: true }) === "gatekeeper", false);
  assert.equal(k("Voicemail. They called back and booked a meeting for Friday.", { unreached: true }), "meeting");
  assert.equal(k("Gatekeeper put me through. He said they want a demo next week."), "meeting");
  assert.equal(k("The receptionist transferred me. He said they want a demo next week."), "meeting");
  assert.equal(k("Left a voicemail. Mentioned we could set up a demo next week.", { unreached: true }), "gatekeeper");
  assert.equal(k("Receptionist answered. She said Mark handles IT and to call back.", {}), "gatekeeper");
});
test("v79 review: a Switchboard room status that starts with Active is a client, inactive is not", () => {
  const R = require("../src/rules.js");
  assert.equal(R.isActiveRoom("Active - onboarding"), true);
  assert.equal(R.isActiveRoom("active client"), true);
  assert.equal(R.isActiveRoom("Inactive"), false);
});

test("v79: a saved bounce notice from a company domain never makes the company engaged", () => {
  const p = one(person(), { companySources: [{ companyKey: "acme works", domain: "acme.example", kind: "contact", source: "Outlook", reason: "Domain postMaster address wrote to us: \"[Postmaster] Email Delivery Failure\"", at: "2026-11-01T00:00:00Z" }] });
  assert.notEqual(p.bucket, "REMOVE");
});
