import { parseTrellusSession, trellusSessionId, sameDisposition } from "../../src/lib/trellus";
import { spokeOnCall, newestCallByContact, closeInstruction, priorOutlookEmail } from "../../src/lib/followups";
import { outlookResultItems, isOurSentEmail, missingMailScopes } from "../../src/lib/apolloCalls";
import { defaultFollowUpDue, followUpDueOf, followUpOverdue, parseDetails, applyDetails, detailSources, needsDetailsRead, detailsSignature, nextFollowUpDue, storedFollowUp, MAX_TRANSCRIPT_CHARS, type FollowUp } from "../../src/lib/followups";
import {
  parseTrellusNote, resolveRange, filterCalls, latestCallPerContact, toFollowUp, mergeFollowUp,
  findBannedPhrases, checkDraft, templateDraft, buildDraftPrompt, parseDraftJson, findOutcomeByName,
  hasDraftSource, draftSource, wordCount, undoApolloAutoSent, isColdInfo, canDraftFollowUp, buildColdInfoPrompt, templateColdInfo, maxWordsFor, onBoard, boardCards, boardStageOf, touchDue, newManualFollowUp, theyGaveCallbackTiming, applyEmailHistory, emailedBy, fillPromptPlaceholders, DEFAULT_WRITING_INSTRUCTIONS, markSent, lastEmailTouchByContact, contactKeyOf, daysAgoLabel, greetingLine, thanksSentence, CLOSE_OUT_LINE, callWhenPhrase, groupOutcomes, NO_OUTCOME, looksLikeTranscript, draftBasis, type ApolloCall, type CallOutcomeFacet,
} from "../../src/lib/followups";

let bad = 0;
const chk = (name: string, ok: boolean, detail = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "  PASS" : "  FAIL"} ${name}${ok ? "" : ` — ${detail}`}`);
};

// Synthetic, shaped exactly like a real Trellus-logged Apollo call.
const SUMMARY = "Jack reached Dana, who is currently evaluating NetSuite and Microsoft Business Central to replace their legacy Dynamics SL 2018 and in-house systems. Dana is looking to improve inventory tracking and reporting. She requested a follow-up email and suggested reconnecting after her upcoming NetSuite demo and initial contact with Microsoft.";
const NOTE = `${SUMMARY}\nCalled +13125550100 (MOBILE). Recording: https://app.trellus.ai/transcripts?id=abc123def`;
const FACETS: CallOutcomeFacet[] = [
  { value: "o-info", display_name: "Info Requested ", count: 3 },
  { value: "o-na", display_name: "No Answer", count: 9 },
];
const call = (id: string, contact: string, iso: string, outcome = "o-info", user = "u-jack", note = NOTE): ApolloCall => ({
  id, user_id: user, contact_id: contact, phone_call_outcome_id: outcome, start_time: iso, note_text: note, caller_name: "Jack",
  contact: { id: contact, first_name: "Dana", last_name: "Reed", name: "Dana Reed", title: "Controller", organization_name: "Acme Mfg", email: "dana@acmemfg.com", time_zone: "America/Chicago", typed_custom_fields: { "68abe2198cb839001d7d67c3": "Wants Business Central (40 users)." } },
});

console.log("\nNote parsing");
const p = parseTrellusNote(NOTE);
chk("summary keeps the conversation", p.summary === SUMMARY, p.summary);
chk("pulls the Trellus link", p.trellusUrl === "https://app.trellus.ai/transcripts?id=abc123def", String(p.trellusUrl));
const linkOnly = parseTrellusNote("Called +12699213467 (WORK). Recording: https://app.trellus.ai/transcripts?id=zzz");
chk("link-only note has no summary", linkOnly.summary === "", linkOnly.summary);
chk("link-only note still has the link", !!linkOnly.trellusUrl);
chk("empty note is safe", parseTrellusNote(null).summary === "" && parseTrellusNote(null).trellusUrl === null);

console.log("\nDate ranges (process TZ = America/Chicago)");
const now = new Date(2026, 10, 23, 15, 0); // Mon Nov 23 2026, 3pm local
const last7 = resolveRange("last7", now)!;
chk("last 7 starts Nov 17 local midnight", new Date(last7.startMs).getDate() === 17 && new Date(last7.startMs).getHours() === 0);
chk("last 7 ends end of today", new Date(last7.endMs).getDate() === 23 && new Date(last7.endMs).getHours() === 23);
const custom = resolveRange("custom", now, "2026-11-05", "2026-11-12")!;
// 8pm Central on the 12th is 02:00Z on the 13th — must still be inside.
const evening = Date.parse("2026-11-13T02:00:00Z");
chk("custom range includes an 8pm call on its last day", evening >= custom.startMs && evening <= custom.endMs);
chk("custom range excludes the next morning", Date.parse("2026-11-13T15:00:00Z") > custom.endMs);
const reversed = resolveRange("custom", now, "2026-11-12", "2026-11-05")!;
chk("reversed custom dates are swapped, not empty", reversed.startMs === custom.startMs && reversed.endMs === custom.endMs);
chk("custom with no dates is null", resolveRange("custom", now) === null);
const y = resolveRange("yesterday", now)!;
chk("yesterday is the 22nd", new Date(y.startMs).getDate() === 22 && new Date(y.endMs).getDate() === 22);
const m = resolveRange("thisMonth", now)!;
chk("this month starts on the 1st", new Date(m.startMs).getDate() === 1);

console.log("\nSelecting calls");
const calls = [
  call("c1", "p1", "2026-11-23T20:42:00Z"),
  call("c2", "p1", "2026-11-20T15:00:00Z"),
  call("c3", "p2", "2026-11-21T15:00:00Z", "o-na"),
  call("c4", "p3", "2026-11-22T15:00:00Z", "o-info", "u-carly"),
  call("c5", "p4", "2026-11-10T15:00:00Z"),
];
chk("outcome resolved by trimmed name", findOutcomeByName(FACETS, "info requested")?.value === "o-info");
const picked = filterCalls(calls, { outcomeIds: ["o-info"], userId: "u-jack", range: last7 });
chk("filters by outcome, user and date", picked.map((c) => c.id).join() === "c1,c2", picked.map((c) => c.id).join());
const everyone = filterCalls(calls, { outcomeIds: ["o-info"], userId: null, range: last7 });
chk("Everyone includes other reps", everyone.some((c) => c.id === "c4"));
const anyOutcome = filterCalls(calls, { outcomeIds: [], userId: "u-jack", range: last7 });
chk("Any disposition includes No Answer", anyOutcome.some((c) => c.id === "c3"));
const grouped = latestCallPerContact(picked);
chk("one row per contact", grouped.length === 1);
chk("keeps the most recent call and counts both", grouped[0].call.id === "c1" && grouped[0].count === 2);

console.log("\nRecord + sticky merge");
const f0 = toFollowUp(grouped[0].call, grouped[0].count, FACETS);
// Jack's own notes carry the call here. The Trellus summary alone never drafts.
const f = { ...f0, pastedNotes: f0.summary };
chk("first name, company, email", f.firstName === "Dana" && f.company === "Acme Mfg" && f.email === "dana@acmemfg.com");
chk("disposition label trimmed", f.outcomeLabel === "Info Requested", f.outcomeLabel);
chk("lead note read from Jack's field", f.leadNote === "Wants Business Central (40 users).");
chk("Apollo lead note never reaches the prompt", !buildDraftPrompt(f, "Jack").includes("40 users") && !/BACKGROUND ON THE LEAD/.test(buildDraftPrompt(f, "Jack")));
chk("template ignores the Apollo lead note", !/40 users/.test(templateDraft(f, "Jack").body));
chk("user counts are flagged", findBannedPhrases("Business Central for your 40 users").includes("mentions users") && findBannedPhrases("licensing for 25 seats").includes("mentions users"));
chk("a plain number isn't flagged", !findBannedPhrases("We can talk after the 12th.").includes("mentions users"));
{
  const u = templateDraft({ ...f, pastedNotes: "Dana is looking at Business Central for 25 users to replace SL. Dana wants pricing and to reconnect after the demo." }, "Jack");
  chk("template strips user counts", !/\b25\b|users?/i.test(u.body), u.body);
}
chk("prompt forbids mentioning users", /Never mention users, user counts/.test(buildDraftPrompt(f, "Jack")));
chk("a draft mentioning Apollo is flagged", findBannedPhrases("I saw in Apollo you wanted 40 users.").includes("talks about the notes/recording"));
chk("new by default", f.status === "new");
const worked = { ...f, status: "drafted" as const, draftSubject: "x", draftBody: "y", pastedNotes: "z" };
const merged = mergeFollowUp(worked, { ...f, summary: "updated summary", callCount: 3 });
chk("refresh keeps status/draft/notes", merged.status === "drafted" && merged.draftBody === "y" && merged.pastedNotes === "z");
chk("refresh updates Apollo fields", merged.summary === "updated summary" && merged.callCount === 3);
const noSummary = toFollowUp(call("c9", "p9", "2026-11-23T15:00:00Z", "o-info", "u-jack", "Called +1312 555 0100 (WORK). Recording: https://app.trellus.ai/x"), 1, FACETS);
chk("link-only call has no draft source", !hasDraftSource(noSummary));
chk("pasted notes become the draft source", hasDraftSource({ ...noSummary, pastedNotes: "Wants pricing on BC" }));

console.log("\nBanned words");
chk("catches leverage + seamless", findBannedPhrases("We leverage a seamless setup").sort().join() === "leverage,seamless");
chk("catches em dash and !", findBannedPhrases("Great — thanks!").includes("dash") && findBannedPhrases("Great!").includes("exclamation point"));
chk("whole words only (no hit inside 'gapsmith')", findBannedPhrases("the gapsmith family").length === 0);
chk("clean text passes", findBannedPhrases("Thanks for the time today. Sounds like reporting is the sticking point.").length === 0);

console.log("\nCall timing phrase");
{
  const now = new Date(2026, 10, 30, 10); // Mon Nov 30 2026
  const at = (y: number, m: number, d: number, h = 14) => new Date(y, m, d, h).toISOString();
  const cases: [string, string][] = [
    [at(2026, 10, 30, 8), "today"], [at(2026, 10, 29), "yesterday"], [at(2026, 10, 27), "a few days ago"],
    [at(2026, 10, 24), "last week"], [at(2026, 10, 5), "earlier this month"], [at(2026, 9, 20), "last month"], [at(2026, 7, 1), "a while back"],
  ];
  for (const [c, want] of cases) chk(`${c.slice(0, 10)} -> ${want}`, callWhenPhrase(c, now) === want, callWhenPhrase(c, now));
  const wed = new Date(2026, 11, 3, 10);
  chk("Mon call seen Thu reads 'a few days ago'", callWhenPhrase(at(2026, 10, 30), wed) === "a few days ago");
  chk("Mon call seen Fri reads 'earlier this week'", callWhenPhrase(at(2026, 10, 30), new Date(2026, 11, 4, 10)) === "earlier this week");
  chk("crossing a month boundary reads 'a couple of weeks ago'", callWhenPhrase(at(2026, 10, 18), new Date(2026, 11, 3, 10)) === "a couple of weeks ago");
  chk("bad date gives no phrase", callWhenPhrase("", now) === "" && thanksSentence("") === "Thanks for taking the time to talk.");
}

console.log("\nNever talk about the notes");
{
  const bad = "Thanks for taking the time to talk last week. I wasn't able to pull up the details of our call from the notes link, so I don't want to put words in your mouth about your biggest frustration.";
  chk("Jack's bad example is flagged", findBannedPhrases(bad).includes("talks about the notes/recording"), findBannedPhrases(bad).join());
  chk("'compare notes' is fine", !findBannedPhrases("We can compare notes after your demo.").includes("talks about the notes/recording"));
  chk("prompt forbids mentioning notes or missing info", /NEVER mention the notes/.test(buildDraftPrompt(f, "Jack")));
  const linkOnly = { ...f, summary: "Recording: https://app.trellus.ai/transcripts?id=abc123", pastedNotes: "" };
  chk("a link-only summary is not a draft source", !hasDraftSource(linkOnly));
  chk("a pasted link alone is not a draft source", !hasDraftSource({ ...linkOnly, pastedNotes: "https://app.trellus.ai/transcripts?id=abc" }));
  chk("the Trellus summary alone is never a draft source", !hasDraftSource({ ...f, pastedNotes: "" }) && !draftSource({ ...f, pastedNotes: "" }));
}

console.log("\nReal-call shape: misspelled name, 'to discuss' lead, Q4 next step");
{
  const r = templateDraft({ ...f, firstName: "Oleta", pastedNotes: "Jack reached Alita to discuss Microsoft Dynamics. Alita confirmed they have considered it but won't make any switches for about a year. She agreed to receive a high-level email and suggested checking back in Q4 of next year." }, "Jack");
  chk("transcript's misspelled name never appears", !/Alita/.test(r.body), r.body);
  chk("'to discuss' becomes 'We talked about'", /We talked about Microsoft Dynamics\./.test(r.body), r.body);
  chk("Q4 check back is kept as the next step", /Q4 of next year/.test(r.body) && /^For next steps/m.test(r.body), r.body);
  chk("prompt tells Claude to use the Apollo name, not the transcript spelling", /misspells names/.test(buildDraftPrompt({ ...f, pastedNotes: ["00:01 Jack: Hi, is this Dana?","00:03 Dana: Speaking, who is this?","00:05 Jack: It is Jack, calling about Microsoft Dynamics and your inventory reporting today.","00:09 Dana: Sure, send me something short over email and we can talk after our demo next week.","00:12 Jack: Will do, I will send a short overview today and check back after the demo."].join("\n") }, "Jack")));
}

console.log("\nSent tracking");
{
  const base = { ...f, status: "new" as const };
  const a = markSent({ ...base, callId: "a", draftSubject: "dynamics follow up" }, new Date(2026, 10, 20, 9));
  const b = markSent({ ...base, callId: "b", draftSubject: "pricing follow up" }, new Date(2026, 10, 28, 15));
  const other = markSent({ ...base, callId: "c", apolloContactId: "someone-else" }, new Date(2026, 10, 29, 9));
  const skipped = { ...base, callId: "d", status: "skipped" as const, sentAt: new Date(2026, 11, 1).toISOString() };
  const m = lastEmailTouchByContact([a, b, other, skipped, base]);
  const t = m.get(contactKeyOf(base));
  chk("markSent stamps status, time and subject", a.status === "sent" && !!a.sentAt && a.sentSubject === "dynamics follow up");
  chk("last touch is the most recent send for that contact", !!t && t.callId === "b" && t.subject === "pricing follow up", JSON.stringify(t));
  chk("counts every send to that contact", t?.count === 2, String(t?.count));
  chk("other contacts tracked separately", m.get("someone-else")?.callId === "c");
  chk("skipped never counts as an email touch", t?.callId !== "d");
  chk("falls back to email when there's no Apollo contact id", contactKeyOf({ ...base, apolloContactId: null, email: " Dana@X.com " }) === "dana@x.com");
  const now = new Date(2026, 11, 2, 10);
  chk("days ago labels", daysAgoLabel(new Date(2026, 11, 2, 8).toISOString(), now) === "today" && daysAgoLabel(new Date(2026, 11, 1, 20).toISOString(), now) === "yesterday" && daysAgoLabel(new Date(2026, 10, 28).toISOString(), now) === "4 days ago");
  chk("sent subject survives a fresh pull", mergeFollowUp(b, { ...base, callId: "b" }).sentSubject === "pricing follow up");
}

console.log("\nEmail history (Apollo + Outlook)");
{
  const call = { ...f, status: "new" as const, callAt: "2026-12-01T15:00:00Z" };
  const before = { at: "2026-11-20T15:00:00Z", subject: "intro", by: "Carly Parks", source: "apollo" as const };
  const after = { at: "2026-12-02T16:22:00Z", subject: "solutions follow up", by: "Jack Snellgrove", source: "outlook" as const };
  const later = { at: "2026-12-03T10:00:00Z", subject: "one more", by: "Jack Snellgrove", source: "outlook" as const };
  const h1 = applyEmailHistory(call, { checkedAt: "x", emails: [before], errors: [] });
  chk("an email before the call doesn't mark it sent", h1.status === "new" && !!h1.emailHistory);
  const h2 = applyEmailHistory(call, { checkedAt: "x", emails: [later, after, before], errors: [] });
  chk("an email after the call marks it sent, dated from the first one after", h2.status === "sent" && h2.sentAt === after.at && h2.sentVia === "outlook" && h2.sentSubject === "solutions follow up", JSON.stringify(h2));
  chk("skipped rows are never auto-marked", applyEmailHistory({ ...call, status: "skipped" }, { checkedAt: "x", emails: [after], errors: [] }).status === "skipped");
  const who = emailedBy({ checkedAt: "x", emails: [later, after, before], errors: [] });
  chk("emailedBy lists each person with counts and sources", who.length === 2 && who[0].by === "Jack Snellgrove" && who[0].count === 2 && who[0].sources.join() === "Outlook" && who[1].by === "Carly Parks" && who[1].sources.join() === "Apollo sequence", JSON.stringify(who));
  chk("an Apollo sequence email never counts as a last follow-up email", !lastEmailTouchByContact([h1]).get(contactKeyOf(h1)));
  const seqAfter = { at: "2026-12-02T16:22:00Z", subject: "microsoft solutions", by: "Jack Snellgrove", source: "apollo" as const };
  chk("an Apollo email after the call does not mark the follow-up sent", applyEmailHistory(call, { checkedAt: "x", emails: [seqAfter], errors: [] }).status === "new");
  const touch = lastEmailTouchByContact([applyEmailHistory(call, { checkedAt: "x", emails: [after, before], errors: [] })]).get(contactKeyOf(call));
  const wrong = { ...call, status: "sent" as const, sentAt: "2026-12-03T10:00:00Z", sentSubject: "microsoft solutions", sentVia: "apollo" as const, draftBody: "Hi" };
  const undone = undoApolloAutoSent(wrong);
  chk("rows wrongly marked sent from Apollo go back to the queue", !!undone && undone.status === "drafted" && !undone.sentAt && !undone.sentVia && undoApolloAutoSent({ ...wrong, draftBody: undefined })?.status === "new");
  chk("hand-marked and Outlook sends are left alone", undoApolloAutoSent({ ...wrong, sentVia: "manual" }) === null && undoApolloAutoSent({ ...wrong, sentVia: "outlook" }) === null);
  chk("an Outlook email counts as the last follow-up email", touch?.at === after.at && touch?.source === "outlook", JSON.stringify(touch));
}

console.log("\nEditable prompt");
{
  chk("placeholders fill", fillPromptPlaceholders("Hi {{first_name}}, {{ when }} {{unknown}}", { first_name: "Dana", when: "yesterday" }) === "Hi Dana, yesterday {{unknown}}");
  const custom = "Write one paragraph only. Greet with {{greeting}}. ZZCUSTOM";
  const p = buildDraftPrompt(f, "Jack", new Date(2026, 11, 2), custom);
  chk("custom instructions replace the default", p.includes("ZZCUSTOM") && p.includes("Greet with Hi Dana,") && !p.includes("EXACTLY TWO short paragraphs"));
  chk("always rules still applied with custom instructions", /No dashes or hyphens/.test(p) && /Never mention users/.test(p) && /NEVER mention the notes/.test(p));
  chk("blank custom falls back to default", buildDraftPrompt(f, "Jack", new Date(2026, 11, 2), "   ").includes("EXACTLY TWO short paragraphs"));
  chk("default has no unfilled placeholders after building", !/{{[a-z_]+}}/.test(buildDraftPrompt(f, "Jack")));
  chk("example email signs off as whoever is drafting", /\nCarly\n/.test(buildDraftPrompt(f, "Carly")) && !/\nJack\n/.test(buildDraftPrompt(f, "Carly")));
  chk("default text keeps its placeholders for editing", DEFAULT_WRITING_INSTRUCTIONS.includes("{{thanks}}"));
}

console.log("\nShort first call (real shape: Scott)");
{
  const sc = { ...f, firstName: "Scott", name: "Scott S", pastedNotes: "Jack from Wired CIO reached out to Scott regarding Microsoft Dynamics for his aviation/aerospace company. Scott asked for the company name and location, then stated he would review their information and call back if he sees a good match. No meeting was scheduled." };
  const r = templateDraft(sc, "Jack", new Date(2026, 11, 2));
  chk("no CRM wording or trivia", !/no meeting|company name|location|reached out/i.test(r.body), r.body);
  chk("keeps his next step: he'll look and call back", /take a look at us and call back if it looks like a good fit/.test(r.body), r.body);
  chk("doesn't push a meeting when he owns the next step", !/set up a call|15 minute/i.test(r.body) && /reply here or call me/.test(r.body), r.body);
  chk("no 'before then' without a date", !/before then/.test(r.body), r.body);
  chk("a call by length is always flagged", ["a 15 minute call next week would be easy", "happy to do a quick 15-min chat", "twenty minutes on the phone"].every((x) => findBannedPhrases(x, "Call me next week.").includes("timed call ask")));
  const noTiming = "Scott said he would take a look and call back if it is a good fit.";
  chk("call suggestion flagged when they gave no timing", ["Let's get on a call next week.", "Happy to set up a call.", "We can reconnect soon."].every((x) => findBannedPhrases(x, noTiming).includes("suggests a call they didn't time")));
  chk("allowed when they said when", !findBannedPhrases("Let's get on a call next week.", "Dana said to call her next week.").includes("suggests a call they didn't time") && !findBannedPhrases("I'll reconnect in Q4 like you suggested.", "Suggested checking back in Q4 of next year.").includes("suggests a call they didn't time") && !findBannedPhrases("We'll reconnect after your demo.", "Let's talk after the NetSuite demo.").includes("suggests a call they didn't time"));
  chk("timing detection", theyGaveCallbackTiming("Give me a call in two weeks") && theyGaveCallbackTiming("check back in Q4") && !theyGaveCallbackTiming(noTiming) && !theyGaveCallbackTiming("Busy next week with an audit."));
  chk("template never offers a call when nothing was agreed", !/set up a call/.test(templateDraft({ ...sc, pastedNotes: "Jack reached Scott to discuss Microsoft Dynamics." }, "Jack").body));
  chk("dates and times alone are not flagged", !findBannedPhrases("We can talk after your demo on the 9th at 2:30.").includes("timed call ask"));
  chk("prompt: no call by length, calls only on their timing", /Never offer a call by length/.test(buildDraftPrompt(sc, "Jack")) && /Only suggest a call or reconnecting if they said/.test(buildDraftPrompt(sc, "Jack")));
  chk("CRM phrasing in a draft is flagged", findBannedPhrases("Since no meeting was set, I'll send an overview.").includes("talks about the notes/recording"));
  const pr = buildDraftPrompt(sc, "Jack");
  chk("prompt: short call rule, no invented commitments, no CRM wording", /short or early call/.test(pr) && /Never add a commitment/.test(pr) && /Never copy CRM or summary wording/.test(pr));
}

console.log("\nFollow-up board");
{
  const now = new Date(2026, 11, 2, 10);
  const base = { ...f, status: "new" as const };
  const sent = { ...base, callId: "s1", status: "sent" as const, sentAt: now.toISOString() };
  const skipped = { ...base, callId: "k1", apolloContactId: "other", status: "skipped" as const };
  const fresh = { ...base, callId: "n1", apolloContactId: "fresh" };
  const hand = newManualFollowUp({ name: "Morgan Hand", company: "Hand Co" }, now);
  chk("emailed and hand-added are on the board", onBoard(sent) && onBoard(hand));
  chk("not yet emailed or skipped are not", !onBoard(fresh) && !onBoard(skipped));
  chk("default column is Emailed, waiting", boardStageOf(sent) === "waiting" && boardStageOf(hand) === "waiting");
  chk("a next touch date puts it in Next touch set", boardStageOf({ ...sent, nextTouchAt: "2026-12-05" }) === "next");
  chk("due today or earlier, not when closed", touchDue({ ...sent, nextTouchAt: "2026-12-02" }, now) && !touchDue({ ...sent, nextTouchAt: "2026-12-03" }, now) && !touchDue({ ...sent, nextTouchAt: "2026-11-01", boardStage: "closed" }, now));
  const older = { ...sent, callId: "s0", callAt: "2026-10-01T10:00:00Z" };
  chk("one card per person, newest call wins", boardCards([older, sent, hand]).length === 2 && boardCards([older, sent]).find((c) => c.callId === "s1"));
  chk("hand-added card is marked manual with a unique id", hand.manual === true && hand.callId.startsWith("manual_") && hand.firstName === "Morgan");
}

console.log("\nLength and extra details");
{
  const ps = buildDraftPrompt({ ...f, draftLength: "short" }, "Jack");
  const pd = buildDraftPrompt({ ...f, draftLength: "detailed", draftExtra: "Mention the Q1 kickoff they asked about." }, "Jack");
  const pn = buildDraftPrompt(f, "Jack");
  chk("short sets a 60 word cap", /Short, up to 60 words/.test(ps) && /60 words maximum/.test(ps), ps.slice(0, 0));
  chk("detailed sets 130 and allows longer paragraphs", /Detailed, up to 130 words/.test(pd) && /three or four sentences/.test(pd));
  chk("standard stays at 90 with no length block", /90 words maximum/.test(pn) && !/LENGTH FOR THIS DRAFT/.test(pn));
  chk("extra details reach the prompt, labeled as from the rep", /EXTRA FROM JACK/.test(pd) && pd.includes("Q1 kickoff"));
  chk("no extra block when empty", !/EXTRA FROM/.test(pn));
  chk("checker uses the chosen length", maxWordsFor("short") === 60 && maxWordsFor("detailed") === 130 && maxWordsFor(undefined) === 90);
  const long = "Hi Dana,\n\n" + Array(100).fill("word").join(" ") + "\n\nJack";
  chk("100 words flagged on standard, fine on detailed", checkDraft("s", long, f).problems.some((x) => /max 90/.test(x)) && !checkDraft("s", long, { ...f, draftLength: "detailed" }).problems.some((x) => /words/.test(x)));
  chk("template respects short", wordCount(templateDraft({ ...f, draftLength: "short" }, "Jack").body) <= wordCount(templateDraft(f, "Jack").body));
}

console.log("\nCold info email (Info Requested, no call notes)");
{
  const unchecked = { ...f, trellusUrl: "https://app.trellus.ai/transcripts?id=abc", pastedNotes: "", outcomeLabel: "Info Requested " };
  const linkOnly = { ...unchecked, trellusFetchedAt: "2026-12-02T10:00:00Z" };
  chk("not cold until Trellus has been checked", !isColdInfo(unchecked) && !canDraftFollowUp(unchecked));
  chk("no conversation on the call is a cold email", isColdInfo(linkOnly) && canDraftFollowUp(linkOnly) && draftBasis(linkOnly) === "cold");
  chk("any disposition can be cold", isColdInfo({ ...linkOnly, outcomeLabel: "Call Back Scheduled" }) && isColdInfo({ ...f, pastedNotes: "", trellusUrl: null, outcomeLabel: "No Answer" }));
  chk("a call with notes drafts a follow-up", !isColdInfo(f) && draftBasis(f) === "notes");
  chk("Jack can force cold or follow-up", isColdInfo({ ...f, emailKind: "cold" }) && !isColdInfo({ ...linkOnly, emailKind: "followup" }) && !canDraftFollowUp({ ...linkOnly, emailKind: "followup" }));
  const repOnly = { ...f, pastedNotes: "", trellusUrl: "x", trellusFetchedAt: "2026-12-02T10:00:00Z", trellusTranscript: "[00:00] REP: Hi, this is Jack, leaving a voicemail." };
  chk("a rep-only transcript (voicemail) is not a conversation", !spokeOnCall(repOnly) && !hasDraftSource(repOnly) && isColdInfo(repOnly));
  chk("a prospect line makes it a conversation", spokeOnCall({ ...repOnly, trellusTranscript: repOnly.trellusTranscript + "\n[00:04] PROSPECT: Sure, what's up?" }));
  const cp = buildColdInfoPrompt(linkOnly, "Jack", new Date(2026, 11, 2));
  chk("cold prompt: haven't spoken, nothing invented, no meeting ask, always rules on", /haven't had a real conversation/.test(cp) && /Don't invent anything/.test(cp) && /Never say they asked for anything/.test(cp) && /Don't suggest a call/.test(cp) && /No dashes or hyphens/.test(cp) && !/\{\{[a-z_]+\}\}/.test(cp));
  const withPrior = { ...linkOnly, emailHistory: { checkedAt: "x", errors: [], emails: [{ at: "2026-11-20T15:00:00Z", subject: "wired cio intro", by: "Jack Snellgrove", source: "outlook" as const }, { at: "2026-11-25T15:00:00Z", by: "Jack", source: "apollo" as const }] } };
  chk("Outlook history is the record of a prior email", priorOutlookEmail(withPrior)?.source === "outlook" && !priorOutlookEmail({ ...linkOnly, emailHistory: { checkedAt: "x", errors: [], emails: [{ at: "x", by: "J", source: "apollo" as const }] } }));
  chk("cold prompt says it's a second touch when Outlook shows an earlier email", /already emailed them on November 20/.test(buildColdInfoPrompt(withPrior, "Jack")) && !/already emailed/.test(cp));
  const ct = templateColdInfo(linkOnly, "Jack", new Date(2026, 11, 2));
  chk("cold template passes the checker and has no call claims", checkDraft(ct.subject, ct.body, linkOnly).problems.length === 0 && findBannedPhrases(ct.body, "").length === 0, checkDraft(ct.subject, ct.body, linkOnly).problems.join() + "|" + findBannedPhrases(ct.body, "").join());
}

console.log("\nTrellus record parsing");
{
  const camel = { payload: { sessionId: "x1", userLog: { disposition: "Info Requested ", source: "DISPOSITION_SOURCE_AI_EVAL", notes: "n" }, dialMetric: { isConnected: true, connectedDuration: 72.8 }, turnData: { texts: ["Hello.", "Hi Dana."], isCustomers: [true, false], starts: [0, 2.5] } } };
  const c = parseTrellusSession(camel, "Jack", "Dana");
  chk("camelCase record parses with speaker labels", !!c && c.transcript === "[00:00] PROSPECT: Hello.\n[00:02] REP: Hi Dana." && c.disposition === "Info Requested" && c.dispositionSource === "ai eval" && c.talkSeconds === 73, JSON.stringify(c));
  const snake = { content: [{ type: "text", text: JSON.stringify({ session: { session_id: "x2", user_log: { disposition: "Call Back" }, turn_data: { texts: ["a", "b"], is_customers: [false, true] } } }) }] };
  const sn = parseTrellusSession(snake, "Jack", "Omar");
  chk("snake_case record inside JSON text parses", !!sn && sn.turns.length === 2 && sn.turns[1].speaker === "prospect" && sn.disposition === "Call Back", JSON.stringify(sn));
  chk("junk gives null, no throw", parseTrellusSession({ content: [{ type: "text", text: "nope" }] }, "a", "b") === null);
  chk("session id from the Apollo recording link", trellusSessionId("https://app.trellus.ai/transcripts?id=00302a46cb852b449a955a9fe836e5f6a66b0479a5c85f7a72394a") === "00302a46cb852b449a955a9fe836e5f6a66b0479a5c85f7a72394a" && trellusSessionId("https://app.trellus.ai/transcripts?id=aaa") === null);
  chk("dispositions compare loosely", sameDisposition("Info Requested ", "info requested") && !sameDisposition("Info Requested", "Call Back Scheduled") && !sameDisposition(null, "x"));
  const withTx = { ...f, pastedNotes: "", trellusTranscript: "0:00 Dana: Our close takes three weeks.\n0:05 Jack: Got it." };
  chk("a pulled transcript becomes the draft source and the prompt uses it", draftBasis(withTx) === "transcript" && /three weeks/.test(buildDraftPrompt(withTx, "Jack")) && /CALL TRANSCRIPT/.test(buildDraftPrompt(withTx, "Jack")));
  chk("your own pasted notes still win over the pulled transcript", draftSource({ ...withTx, pastedNotes: "Wants a BC quote by Friday, call after the demo." }).startsWith("Wants a BC quote"));
}

console.log("\nTemplate draft (Jack's structure)");
const NOW = new Date(f.callAt); NOW.setDate(NOW.getDate() + 1);
const t = templateDraft(f, "Jack", NOW);
const paras = t.body.split("\n\n");
chk("greeting on its own line", paras[0] === greetingLine("Dana"), paras[0]);
chk("para 1: thanks + when + recap + pains", paras[1].startsWith("Thanks for taking the time to talk yesterday. We talked about how you're currently evaluating NetSuite") && /It sounded like/.test(paras[1]), paras[1]);
chk("para 2: next steps (theirs and ours) + close-out", paras[2].startsWith("For next steps,") && /demo/i.test(paras[2]) && /our (team|end)/.test(paras[2]) && paras[2].endsWith(CLOSE_OUT_LINE), paras[2]);
chk("greeting, two paragraphs, name", paras.length === 4 && paras[3] === "Jack", String(paras.length));
chk("no sales paragraph about Dynamics", !/tends to do well/.test(t.body), t.body);
chk("90 words max", wordCount(t.body) <= 90, String(wordCount(t.body)));
chk("no dashes anywhere", !/[-–—]/.test(t.subject + t.body), t.subject + " | " + t.body);
{
  const long = templateDraft({ ...f, pastedNotes: f0.summary + " Dana said reporting is slow and manual every month. Dana is frustrated the team can't see stock across three warehouses. Dana will check budget with the CFO and send over current licensing after the demo." }, "Jack", NOW);
  chk("long summary still lands at 90 words or less in two paragraphs", wordCount(long.body) <= 90 && long.body.split("\n\n").length === 4, String(wordCount(long.body)) + " " + long.body);
}
chk("dashes scrubbed from AI output", (() => { const d = parseDraftJson('{"subject":"BC Follow-up","body":"Hi Dana,\\n\\nThanks for the time — really. Our in-house team can help.\\n\\nJack"}'); return !!d && !/[-–—]/.test(d.subject + d.body) && /in house/.test(d.body); })());
chk("checker flags a hyphen", findBannedPhrases("a follow-up").includes("dash"));
chk("no banned words in template", findBannedPhrases(t.subject + " " + t.body).length === 0, findBannedPhrases(t.body).join());
chk("recap is in second person", /you're currently evaluating/i.test(t.body), t.body);
chk("no leftover third person", !/\b(She|Dana is|Jack reached)\b/.test(t.body), t.body);
chk("doesn't say 'you asked for a follow-up email' inside the follow-up", !/follow-up email/i.test(t.body), t.body);
chk("subject is lowercase and specific", t.subject === "business central follow up", t.subject);
const tc = checkDraft(t.subject, t.body, f);
chk("template passes the checker", tc.problems.length === 0 && !tc.hasUrl, tc.problems.join(" | "));
console.log("\n--- template output ---\nSubject: " + t.subject + "\n\n" + t.body + "\n-----------------------");

console.log("\nAI prompt + parsing");
const prompt = buildDraftPrompt(f, "Jack", NOW);
chk("prompt carries greeting + thanks", prompt.includes('"Hi Dana,"') && prompt.includes("Thanks for taking the time to talk yesterday."));
chk("prompt tells the model today's date", /TODAY IS \w+day, /.test(prompt));
chk("prompt asks to check whether a stated date has passed", /If a date has already passed \(compare to today\), ask plainly how it went/.test(prompt));
chk("prompt carries Jack's example as style only", prompt.includes("Where did the comparison land?") && /never reuse its facts/.test(prompt));
chk("prompt carries the call notes", prompt.includes("Dynamics SL 2018"));
chk("prompt asks for JSON", /ONLY a JSON object/.test(prompt));
const pj = parseDraftJson('Sure: {"subject":"Business Central Next Steps","body":"Hi Dana,\\n\\nRecap.\\n\\nSteps.\\n\\nJack"}');
chk("parses JSON wrapped in text, lowercases subject", !!pj && pj.subject === "business central next steps" && pj.body.split("\n\n").length === 4);
chk("rejects junk", parseDraftJson("no json here") === null);

const neil = checkDraft("x", "Hey, we can leverage https://x.com", f);
chk("checker flags banned word, link, missing name", neil.banned.includes("leverage") && neil.hasUrl && neil.problems.some((x) => /greet/.test(x)));

console.log("\nTranscript drafting");
const TRANSCRIPT = [
  "00:02 Jack: Hey Dana, it's Jack, did I catch you at a bad time?",
  "00:05 Dana: No, go ahead.",
  "00:20 Dana: Honestly SL 2018 is killing us on inventory. We can't see stock across the three warehouses.",
  "00:41 Jack: Are you looking at Business Central?",
  "00:44 Dana: Business Central and NetSuite. NetSuite demo is on the 9th.",
  "01:10 Dana: Send me something on how you'd handle the warehouse piece and let's talk after the demo.",
].join("\n");
chk("speaker-by-speaker text reads as a transcript", looksLikeTranscript(TRANSCRIPT));
chk("two lines of notes do not", !looksLikeTranscript("Wants BC pricing. Call back after demo."));
const withT = { ...f, pastedNotes: TRANSCRIPT };
chk("basis is transcript when one is pasted", draftBasis(withT) === "transcript");
chk("basis is notes for short notes", draftBasis({ ...f, pastedNotes: "Wants BC pricing" }) === "notes");
chk("nothing pasted and no transcript gives no follow-up basis", draftBasis({ ...f, pastedNotes: "" }) !== "summary" && draftBasis({ ...f, pastedNotes: "" }) !== "transcript");
const tp = buildDraftPrompt(withT, "Jack", NOW);
chk("prompt hands Claude the transcript as a transcript", tp.includes("CALL TRANSCRIPT") && tp.includes("three warehouses"));
chk("prompt never carries the Trellus summary", !/TRELLUS SUMMARY/.test(tp) && !tp.includes(f0.summary.slice(0, 40)));
chk("prompt asks for the transcript lines that drove the email", /"evidence"/.test(tp) && /word for word/.test(tp));
chk("evidence lines parse from Claude's reply", (() => { const d = parseDraftJson('{"subject":"x","body":"Hi Dana,\\n\\nb\\n\\nJack","evidence":["[00:20] PROSPECT: SL 2018 is killing us","",3]}'); return !!d && d.evidence?.length === 1; })());
chk("prompt says only agreed next steps count", /only counts as a next step if the prospect agreed/.test(tp));
chk("transcript prompt keeps the same structure", tp.includes("Thanks for taking the time to talk yesterday.") && tp.includes(CLOSE_OUT_LINE));
const tt = templateDraft(withT, "Jack");
chk("template never dumps raw transcript lines into the email", !/\d{1,2}:\d{2}/.test(tt.body) && !/Jack:/.test(tt.body), tt.body);
chk("template never drafts from the summary", !tt.body.includes("evaluating NetSuite"), tt.body);

console.log("\nOutlook live response shape");
{
  const live = { content: [
    { type: "text", text: JSON.stringify({ sender: "Jack@wiredcio.com", senderName: "Jack Snellgrove", subject: "solutions follow up", receivedDateTime: "2026-12-15T20:21:49.000Z" }) },
    { type: "text", text: JSON.stringify({ sender: "Jack@wiredcio.com", senderName: "Jack Snellgrove", subject: "dynamics follow up", receivedDateTime: "2026-12-15T20:17:11.000Z" }) },
    { type: "text", text: JSON.stringify({ moreResults: true, nextOffset: 2 }) },
  ] };
  const items = outlookResultItems(live);
  chk("one text block per email is read, paging block skipped", items.length === 2 && items[0].subject === "solutions follow up", JSON.stringify(items));
  const glued = { content: [{ type: "text", text: live.content.map((c) => c.text).join("") }] };
  chk("objects glued in one block are read", outlookResultItems(glued).length === 2, JSON.stringify(outlookResultItems(glued)));
  chk("structured payload still wins", outlookResultItems({ payload: [{ subject: "a", sender: "x" }] }).length === 1);
}

console.log("\nEnding and newest call");
{
  chk("open ended ending: no date, reach out or better time", /Open ended/.test(closeInstruction("open") || "") && /better time/.test(closeInstruction("open") || ""));
  chk("confirm-the-date ending never invents one", /Restate the follow-up date/.test(closeInstruction("date") || "") && /don't invent one/.test(closeInstruction("date") || ""));
  chk("auto adds nothing and reaches the prompt only when set", closeInstruction("auto") === null && /ENDING FOR THIS DRAFT: Open ended/.test(buildDraftPrompt({ ...f, draftClose: "open" }, "Jack")) && !/ENDING FOR THIS DRAFT/.test(buildDraftPrompt(f, "Jack")));
  const yest = call("d1", "p-derrick", "2026-12-14T15:00:00Z", "o-info", "u-jack", "x");
  const today = call("d2", "p-derrick", "2026-12-15T15:00:00Z", "o-dq", "u-jack", "y");
  const n = newestCallByContact([yest, today]);
  chk("a contact's newest call wins whatever its disposition (Derrick)", n.get("p-derrick")?.id === "d2");
}

console.log("\nDispositions (multi-select)");
const REAL: CallOutcomeFacet[] = [
  { value: "o-mb", display_name: "Meeting Booked", count: 1 },
  { value: "o-cb", display_name: "Call Back Scheduled ", count: 1 },
  { value: "o-info", display_name: "Info Requested ", count: 1 },
  { value: "o-ni", display_name: "Not interested ", count: 1 },
  { value: "o-dnc", display_name: "Do Not Contact", count: 1 },
  { value: "o-gk", display_name: "Gatekeeper / Front Desk", count: 1 },
  { value: "o-vm", display_name: "Left Voicemail", count: 1 },
  { value: "o-wn", display_name: "Wrong Number", count: 1 },
  { value: "o-na", display_name: "No Answer", count: 1 },
  { value: "o-q", display_name: "Qualified, Pending Review", count: 1 },
  { value: NO_OUTCOME, display_name: "No Disposition", count: 1 },
  { value: "active", display_name: "Active Calls", count: 0 },
];
const g = groupOutcomes(REAL);
const labelsOf = (i: number) => g[i].outcomes.map((o) => o.display_name.trim()).join("|");
chk("three groups", g.map((x) => x.label).join() === "Reached them,Didn't reach them,Other", g.map((x) => x.label).join());
chk("reached group in Jack's order", labelsOf(0) === "Meeting Booked|Call Back Scheduled|Info Requested|Qualified, Pending Review|Not interested|Do Not Contact", labelsOf(0));
chk("not-reached group in order", labelsOf(1) === "Gatekeeper / Front Desk|Left Voicemail|No Answer|Wrong Number", labelsOf(1));
chk("No Disposition in Other, Active Calls dropped", labelsOf(2) === "No Disposition", labelsOf(2));
chk("every real disposition offered", g.reduce((n, x) => n + x.outcomes.length, 0) === 11);
const multi = filterCalls([
  call("m1", "q1", "2026-11-23T15:00:00Z", "o-info"),
  call("m2", "q2", "2026-11-23T15:00:00Z", "o-cb"),
  call("m3", "q3", "2026-11-23T15:00:00Z", "o-na"),
  { ...call("m4", "q4", "2026-11-23T15:00:00Z"), phone_call_outcome_id: null },
], { outcomeIds: ["o-info", "o-cb", NO_OUTCOME], userId: null, range: last7 });
chk("multi-select keeps exactly the chosen dispositions", multi.map((c) => c.id).sort().join() === "m1,m2,m4", multi.map((c) => c.id).join());
chk("unknown custom outcome lands in Other", groupOutcomes([{ value: "x", display_name: "Sent to marketing", count: 0 }])[0].label === "Other");

console.log("\nFollow-up due time and details");
{
  const base = { callId: "d1", callAt: "2026-12-15T15:10:00-06:00", status: "new", name: "Dana Reed", pastedNotes: "We talked through Business Central. Call me back next Tuesday." } as unknown as FollowUp;
  const due = defaultFollowUpDue(base)!;
  chk("default due is 1 hour after the call", due.toISOString() === new Date("2026-12-15T16:10:00-06:00").toISOString(), due.toISOString());
  const withTalk = defaultFollowUpDue({ ...base, trellusTalkSeconds: 600 })!;
  chk("talk time moves the call end", withTalk.toISOString() === new Date("2026-12-15T16:20:00-06:00").toISOString(), withTalk.toISOString());
  const late = defaultFollowUpDue({ ...base, callAt: "2026-12-15T23:30:00-06:00" })!;
  chk("never later than the end of the call's day", late.getDate() === 15 && late.getHours() === 23, late.toString());
  const set = followUpDueOf({ ...base, followUpBy: "2026-12-17" })!;
  chk("a set date keeps the default time", set.date === "2026-12-17" && set.time === "16:10" && !set.auto, JSON.stringify(set));
  chk("overdue once the moment passes", followUpOverdue(base, new Date("2026-12-15T16:11:00-06:00")) && !followUpOverdue(base, new Date("2026-12-15T16:09:00-06:00")));
  chk("a sent row is never overdue", !followUpOverdue({ ...base, status: "sent" }, new Date("2027-01-01")));
  const src = detailSources(base);
  const read = parseDetails({
    next_follow_up: { date: "2026-12-22", source: "call", quote: "Call me back next Tuesday" },
    details: [
      { date: null, what: "Talked Business Central", source: "call", quote: "We talked through Business Central" },
      { date: "2027-01-01", what: "Invented", source: "call", quote: "signing on New Year's Day" },
      { date: "bad", what: "Wrong source", source: "reply", quote: "We talked through Business Central" },
    ],
  }, src);
  chk("a quote found in the source is kept", read.details.length === 1 && read.details[0].what === "Talked Business Central", JSON.stringify(read.details));
  chk("next follow-up read from the call", read.next?.date === "2026-12-22");
  const sent = { ...base, status: "sent", sentAt: "2026-12-15T16:00:00-06:00" } as FollowUp;
  const applied = applyDetails(sent, read, detailsSignature(sent));
  chk("applied to a sent row", applied.nextFollowUpAt === "2026-12-22" && applied.nextFollowUpSource === "call");
  chk("not read again until something changes", !needsDetailsRead(applied) && needsDetailsRead({ ...applied, emailHistory: { checkedAt: "", emails: [], errors: [], replies: [{ at: "2026-12-16T09:00:00Z", by: "Dana", source: "outlook", summary: "Make it January instead." }] } }));
  const manual = applyDetails({ ...sent, nextFollowUpAt: "2027-02-01", nextFollowUpSource: "manual" }, read, "x");
  chk("a hand-set next follow-up is kept", manual.nextFollowUpAt === "2027-02-01");
  chk("next follow-up due on the day", nextFollowUpDue(applied, new Date("2026-12-22T08:00:00-06:00")) && !nextFollowUpDue(applied, new Date("2026-12-21T08:00:00-06:00")));
  chk("JSON as text is read too", parseDetails('ok {"next_follow_up": null, "details": []}', src).details.length === 0);
}

console.log("\nv79 fixes");
{
  const base = { callId: "v1", callAt: "2026-12-15T15:10:00-06:00", status: "sent", sentAt: "2026-12-15T16:00:00-06:00", name: "Dana Reed", pastedNotes: "Our renewal is on the 15th of March and we want to plan ahead." } as unknown as FollowUp;
  const src = detailSources(base);
  // Quote check: whole words, at least 3.
  const partial = parseDetails({ next_follow_up: null, details: [{ what: "Renewal", date: "2027-03-01", source: "call", quote: "on the 1" }] }, src);
  chk("a quote that only matches part of a word is dropped", partial.details.length === 0, JSON.stringify(partial.details));
  const two = parseDetails({ next_follow_up: null, details: [{ what: "Renewal", source: "call", quote: "renewal is" }] }, src);
  chk("a 2-word quote is dropped (prompt asks for 3 to 25)", two.details.length === 0, JSON.stringify(two.details));
  const whole = parseDetails({ next_follow_up: null, details: [{ what: "Renewal", date: "2027-03-15", source: "call", quote: "on the 15th of March" }] }, src);
  chk("a whole-word quote is kept", whole.details.length === 1);
  // An empty or failed read keeps the stored details and can be retried.
  const kept = { ...base, keyDetails: [{ what: "Renewal", quote: "on the 15th of March", source: "call", date: "2027-03-15" }], detailsSig: "old" } as FollowUp;
  const junk = applyDetails(kept, parseDetails("not json", src), "new-sig");
  chk("a read with no JSON keeps the stored details", junk.keyDetails?.length === 1, JSON.stringify(junk.keyDetails));
  chk("a read with no JSON isn't stamped as read", junk.detailsSig === "old" && needsDetailsRead({ ...junk, detailsSig: "old" }));
  const allBad = applyDetails(kept, parseDetails({ next_follow_up: null, details: [{ what: "X", source: "call", quote: "nothing like this was said" }] }, src), "new-sig");
  chk("a read whose quotes all fail keeps the stored details", allBad.keyDetails?.length === 1 && allBad.detailsSig === "old");
  chk("parseDetails says whether JSON came back", parseDetails("nope", src).parsed === false && parseDetails("{}", src).parsed === true);
  const firstRead = applyDetails({ ...base } as FollowUp, parseDetails({ next_follow_up: null, details: [] }, src), "s1");
  chk("an empty read with nothing stored is still stamped", firstRead.detailsSig === "s1" && (firstRead.keyDetails || []).length === 0);
  // The sent source is the email that went out.
  const viaOutlook = { ...base, sentVia: "outlook", sentSubject: "s", draftBody: "DRAFT TEXT never sent", sentSummary: "Actual email: let's talk Jan 12" } as FollowUp;
  const sentSrc = detailSources(viaOutlook).find((x) => x.source === "sent");
  chk("the sent source is the Outlook email, not the local draft", !!sentSrc && /Jan 12/.test(sentSrc.text) && !/DRAFT TEXT/.test(sentSrc.text), sentSrc?.text);
  const manualOnly = { ...base, sentVia: "manual", sentSubject: "s", draftBody: "The draft we sent by hand" } as FollowUp;
  chk("a manual Sent with no Outlook copy reads the draft", /sent by hand/.test(detailSources(manualOnly).find((x) => x.source === "sent")?.text || ""));
  // Outlook drafts never count as a sent email.
  const msg = { sender: "jack@wiredcio.test", receivedDateTime: "2026-12-16T10:00:00Z", subject: "Following up" };
  chk("a plain sent email counts", isOurSentEmail(msg, "dana@acme.test"));
  chk("an isDraft email doesn't count", !isOurSentEmail({ ...msg, isDraft: true }, "dana@acme.test"));
  chk("an email in Drafts doesn't count", !isOurSentEmail({ ...msg, parentFolder: { displayName: "Drafts" } }, "dana@acme.test") && !isOurSentEmail({ ...msg, folder: "Drafts" }, "dana@acme.test"));
  chk("the row's own Outlook draft doesn't count", !isOurSentEmail({ ...msg, id: "draft-1" }, "dana@acme.test", ["draft-1"]));
  chk("their own email doesn't count", !isOurSentEmail({ ...msg, sender: "Dana@Acme.test" }, "dana@acme.test"));
  // Mail scopes.
  chk("Mail.ReadWrite alone is enough", missingMailScopes(["Mail.ReadWrite"]).length === 0);
  chk("fully qualified scopes are read", missingMailScopes(["https://graph.microsoft.com/Mail.ReadWrite"]).length === 0);
  chk("Mail.Read alone still needs Mail.ReadWrite", missingMailScopes(["Mail.Read"]).join() === "Mail.ReadWrite");
  chk("no mail scopes lists both", missingMailScopes([]).join() === "Mail.Read,Mail.ReadWrite");
  // Stored transcript is capped.
  const longT = "PROSPECT: " + "word ".repeat(20000);
  const stored = storedFollowUp({ ...base, trellusTranscript: longT } as FollowUp);
  chk("a stored transcript is capped at what a draft reads", (stored.trellusTranscript || "").length === MAX_TRANSCRIPT_CHARS);
  chk("a short transcript is stored whole", storedFollowUp({ ...base, trellusTranscript: "PROSPECT: hi" } as FollowUp).trellusTranscript === "PROSPECT: hi");
}

console.log(bad ? `\n${bad} FAILED` : "\nAll follow-up checks passed");
process.exit(bad ? 1 : 0);
