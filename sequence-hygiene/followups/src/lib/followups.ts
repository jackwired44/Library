// Follow-ups — the call → email loop.
//
// Per Jack: pick a user, a call disposition (default "Info Requested") and
// a day or date range, pull every matching Apollo call, open the Trellus
// recording if needed, and click Draft to get a follow-up email written
// from what was actually said on the call.
//
// Everything in this file is PURE (no network, no IndexedDB) so it can be
// tested without a browser. The Apollo/Outlook calls live in
// lib/apolloCalls.ts; persistence lives in lib/store.ts.
//
// What a Trellus call looks like inside Apollo (confirmed live): no
// recording file, duration 0, transcribed false, and nothing in Apollo's
// conversations index. Trellus writes its own AI summary of the
// conversation into the call's note, followed by a line like
//   "Called +14085550100 (MOBILE). Recording: https://app.trellus.ai/transcripts?id=…"
// That summary is the drafting source. app.trellus.ai is behind a login,
// so the recording itself is a link for Jack to open, never something
// this page reads.
import { loadRows, saveRow } from "./store";

/* ------------------------------------------------------------------ */
/* Apollo shapes (only the fields this feature reads)                  */
/* ------------------------------------------------------------------ */

export interface ApolloCall {
  id: string;
  user_id?: string | null;
  contact_id?: string | null;
  phone_call_outcome_id?: string | null;
  start_time?: string | null;
  note?: string | null;
  note_text?: string | null;
  duration?: number | null;
  caller_name?: string | null;
  contact?: {
    id?: string;
    first_name?: string | null;
    last_name?: string | null;
    name?: string | null;
    title?: string | null;
    organization_name?: string | null;
    email?: string | null;
    time_zone?: string | null;
    typed_custom_fields?: Record<string, unknown> | null;
  } | null;
  account?: { name?: string | null; domain?: string | null } | null;
}

export interface CallOutcomeFacet {
  value: string;
  display_name: string;
  count: number;
}

// Jack's own "lead note" custom field ("Wants Business Central (100
// users). On Dynamics SL today. Timeline: 5/5/2027."). The other custom
// fields carry long generic AI research blobs and a pre-generated Apollo
// email; reading from those is exactly what makes a follow-up read like
// AI, so they are deliberately ignored.
export const LEAD_NOTE_FIELD_ID = "68abe2198cb839001d7d67c3";

export const DEFAULT_OUTCOME_NAME = "Info Requested";

// Apollo reports calls logged with no outcome under the facet value
// "other" ("No Disposition"). A call carries a null outcome id in that
// case, so selection and filtering map null to this key.
export const NO_OUTCOME = "other";
export const outcomeKeyOf = (id: string | null | undefined) => id || NO_OUTCOME;

/* ------------------------------------------------------------------ */
/* Trellus note parsing                                                */
/* ------------------------------------------------------------------ */

export interface ParsedNote {
  summary: string;
  trellusUrl: string | null;
}

const TRELLUS_URL_RE = /https:\/\/app\.trellus\.ai\/[^\s)"'<>]+/i;
// The dial line Trellus appends: "Called +1408... (MOBILE). Recording: …"
const DIAL_LINE_RE = /^\s*Called\s+\+?[\d\s().-]{6,}/i;

export function parseTrellusNote(note: string | null | undefined): ParsedNote {
  const text = (note || "").replace(/\r\n/g, "\n");
  const urlMatch = text.match(TRELLUS_URL_RE);
  const trellusUrl = urlMatch ? urlMatch[0] : null;
  const kept = text
    .split("\n")
    .filter((line) => !DIAL_LINE_RE.test(line) && !/^\s*Recording:\s*https?:/i.test(line))
    .join("\n")
    .replace(TRELLUS_URL_RE, "")
    .trim();
  return { summary: kept, trellusUrl };
}

/* ------------------------------------------------------------------ */
/* Date ranges — LOCAL calendar days, never UTC                        */
/* ------------------------------------------------------------------ */

export type RangePreset = "today" | "yesterday" | "last7" | "thisMonth" | "custom";

export interface DateRange {
  startMs: number;
  endMs: number;
  label: string;
}

const atLocalMidnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
const atLocalEnd = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
// "YYYY-MM-DD" from a date input, as a LOCAL day. new Date("2026-11-23")
// would be UTC midnight, which is the previous evening in Chicago.
function parseLocalKey(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
}
const shortDay = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function resolveRange(preset: RangePreset, now: Date, fromKey?: string, toKey?: string): DateRange | null {
  if (preset === "today") return { startMs: atLocalMidnight(now).getTime(), endMs: atLocalEnd(now).getTime(), label: "Today" };
  if (preset === "yesterday") {
    const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
    return { startMs: atLocalMidnight(y).getTime(), endMs: atLocalEnd(y).getTime(), label: "Yesterday" };
  }
  if (preset === "last7") {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 12);
    return { startMs: atLocalMidnight(start).getTime(), endMs: atLocalEnd(now).getTime(), label: "Last 7 days" };
  }
  if (preset === "thisMonth") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1, 12);
    return { startMs: atLocalMidnight(start).getTime(), endMs: atLocalEnd(now).getTime(), label: "This month" };
  }
  const from = parseLocalKey(fromKey || "");
  const to = parseLocalKey(toKey || "") || from;
  if (!from || !to) return null;
  const [a, b] = from.getTime() <= to.getTime() ? [from, to] : [to, from];
  return { startMs: atLocalMidnight(a).getTime(), endMs: atLocalEnd(b).getTime(), label: `${shortDay(a)} – ${shortDay(b)}` };
}

/* ------------------------------------------------------------------ */
/* Selecting calls                                                     */
/* ------------------------------------------------------------------ */

const norm = (s: string) => s.trim().toLowerCase();

// Apollo's display names carry stray trailing spaces ("Info Requested ").
// Resolved by name every run so recreating an outcome in Apollo doesn't
// break the default.
export function findOutcomeByName(facets: CallOutcomeFacet[], name: string): CallOutcomeFacet | undefined {
  return facets.find((f) => norm(f.display_name) === norm(name));
}

export function outcomeLabel(facets: CallOutcomeFacet[], id: string | null | undefined): string {
  if (!id || id === NO_OUTCOME) return "No disposition";
  const f = facets.find((x) => x.value === id);
  return f ? f.display_name.trim() : "Unknown disposition";
}

// Group Apollo's call outcomes the way Jack splits them: did the call
// reach the person or not. Matched by name because the ids are Apollo's
// own and differ per account; anything unrecognised lands in "Other".
// Order inside each group follows Jack's own list.
const REACHED_ORDER = ["meeting booked", "call back scheduled", "info requested", "qualified", "not interested", "do not contact"];
const NOT_REACHED_ORDER = ["gatekeeper", "left voicemail", "no answer", "wrong number"];

export interface OutcomeGroup {
  label: string;
  outcomes: CallOutcomeFacet[];
}

function rank(name: string, order: string[]): number {
  const i = order.findIndex((o) => name.includes(o));
  return i === -1 ? order.length : i;
}

export function groupOutcomes(facets: CallOutcomeFacet[]): OutcomeGroup[] {
  const reached: CallOutcomeFacet[] = [];
  const notReached: CallOutcomeFacet[] = [];
  const other: CallOutcomeFacet[] = [];
  for (const f of facets) {
    if (!f.value || f.value === "active") continue;
    const n = norm(f.display_name);
    if (f.value === NO_OUTCOME || /no disposition/.test(n)) other.push(f);
    else if (/gatekeeper|front desk|voicemail|no answer|wrong number|busy|disconnected/.test(n)) notReached.push(f);
    else if (/meeting|call ?back|info|interested|do not contact|qualified|connected|referr/.test(n)) reached.push(f);
    else other.push(f);
  }
  reached.sort((a, b) => rank(norm(a.display_name), REACHED_ORDER) - rank(norm(b.display_name), REACHED_ORDER) || a.display_name.localeCompare(b.display_name));
  notReached.sort((a, b) => rank(norm(a.display_name), NOT_REACHED_ORDER) - rank(norm(b.display_name), NOT_REACHED_ORDER) || a.display_name.localeCompare(b.display_name));
  other.sort((a, b) => (a.value === NO_OUTCOME ? 1 : 0) - (b.value === NO_OUTCOME ? 1 : 0) || a.display_name.localeCompare(b.display_name));
  return [
    { label: "Reached them", outcomes: reached },
    { label: "Didn't reach them", outcomes: notReached },
    { label: "Other", outcomes: other },
  ].filter((g) => g.outcomes.length);
}

export interface CallFilter {
  outcomeIds: string[];
  userId: string | null;
  range: DateRange;
}

export function callTimeMs(c: ApolloCall): number {
  const t = c.start_time ? Date.parse(c.start_time) : NaN;
  return Number.isNaN(t) ? 0 : t;
}

export function filterCalls(calls: ApolloCall[], f: CallFilter): ApolloCall[] {
  const outcomes = new Set(f.outcomeIds);
  return calls.filter((c) => {
    const t = callTimeMs(c);
    if (t < f.range.startMs || t > f.range.endMs) return false;
    if (f.userId && c.user_id !== f.userId) return false;
    if (outcomes.size && !outcomes.has(outcomeKeyOf(c.phone_call_outcome_id))) return false;
    return true;
  });
}

// One row per contact: their most recent matching call, plus how many
// matching calls they had in the range. A call with no contact id keys by
// its own id so it is never merged with an unrelated one.
export function latestCallPerContact(calls: ApolloCall[]): { call: ApolloCall; count: number }[] {
  const byKey = new Map<string, { call: ApolloCall; count: number }>();
  for (const c of calls) {
    const key = c.contact_id || c.contact?.id || `call:${c.id}`;
    const prev = byKey.get(key);
    if (!prev) byKey.set(key, { call: c, count: 1 });
    else {
      prev.count += 1;
      if (callTimeMs(c) > callTimeMs(prev.call)) prev.call = c;
    }
  }
  return [...byKey.values()].sort((a, b) => callTimeMs(b.call) - callTimeMs(a.call));
}

// Newest call per contact across every call pulled, whatever its
// disposition and however far past the selected range end.
export function newestCallByContact(calls: ApolloCall[]): Map<string, ApolloCall> {
  const out = new Map<string, ApolloCall>();
  for (const c of calls) {
    const key = c.contact_id || c.contact?.id;
    if (!key) continue;
    const prev = out.get(key);
    if (!prev || callTimeMs(c) > callTimeMs(prev)) out.set(key, c);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* The persisted follow-up record                                      */
/* ------------------------------------------------------------------ */

export type FollowUpStatus = "new" | "drafted" | "sent" | "skipped";

export interface FollowUp {
  callId: string;
  apolloContactId: string | null;
  userId: string | null;
  callerName: string;
  outcomeId: string | null;
  outcomeLabel: string;
  firstName: string;
  name: string;
  title: string;
  company: string;
  email: string;
  timeZone: string | null;
  callAt: string;
  callCount: number;
  summary: string;
  trellusUrl: string | null;
  leadNote: string;

  // Sticky — a fresh pull never overwrites these.
  status: FollowUpStatus;
  pastedNotes?: string;
  draftSubject?: string;
  draftBody?: string;
  draftSource?: "ai" | "template";
  // What the draft was written from, so the panel can say so.
  draftBasis?: DraftBasis;
  // The 3 to 5 transcript lines that drove the draft, word for word.
  draftEvidence?: string[];
  draftedAt?: string;
  outlookDraftId?: string;
  outlookWebLink?: string;
  sentAt?: string;
  // Subject of the email that went out, kept with the send for the log.
  sentSubject?: string;
  // How it was marked sent: the Sent button, or found in Outlook/Apollo.
  sentVia?: "manual" | "outlook" | "apollo";
  // The sent email as Outlook has it: a link that opens it, and its first
  // lines. Filled from the Outlook check, never typed in.
  sentWebLink?: string;
  sentSummary?: string;
  // Every email the team has sent this person, from Apollo + Outlook.
  emailHistory?: EmailHistory;

  // Follow-up board. Anyone emailed lands on it; anyone can be added by hand.
  boardStage?: BoardStage;
  nextTouchAt?: string; // YYYY-MM-DD, local
  boardNote?: string;
  // The date the rep told them they'd follow up by (YYYY-MM-DD, local).
  followUpBy?: string;
  // The time on that date (HH:MM, local). Unset = the default: one hour
  // after the call ended (Jack: "by end of day within the hour of
  // concluding the call").
  followUpByTime?: string;
  // After the follow-up goes out: the next time to reach out, as agreed in
  // the call, the sent email or their reply, or set by hand.
  nextFollowUpAt?: string; // YYYY-MM-DD, local
  nextFollowUpSource?: DetailSource | "manual";
  nextFollowUpQuote?: string;
  // Important dates and details, each with the exact words it came from.
  keyDetails?: KeyDetail[];
  detailsSig?: string; // what the details were read from, to re-read on change
  detailsReadAt?: string;
  // A Trellus link the rep pasted onto this call. Wins over the link in the
  // Apollo call note and survives later pulls.
  trellusUrlManual?: string;
  manual?: boolean; // added by hand, not from an Apollo call
  quick?: boolean; // started from a pasted Trellus link

  // Per-draft controls in the draft panel (Jack: "add more details and the
  // length of the email being drafted").
  draftLength?: DraftLength;
  // How the email ends (Jack: "ending close as open ended or ... if we
  // confirm on a follow up date build it in accordingly").
  draftClose?: DraftClose;
  draftExtra?: string; // extra points from the rep to work in
  fromRep?: string; // first name the email is written as, picked by hand when the call has no rep (a pasted Trellus link)

  // Pulled from the Trellus connector (trellus_get_session).
  trellusTranscript?: string;
  trellusDisposition?: string;
  trellusDispositionSource?: string;
  trellusTalkSeconds?: number;
  trellusFetchedAt?: string;
  // Jack's pick in the draft panel. Unset = decided from the call: a real
  // conversation in the transcript means a follow-up, otherwise cold.
  emailKind?: "followup" | "cold";
  // Set on a pull when this contact has a newer call (any disposition).
  // The newer call is the one that counts, so this row drops off the
  // "owe an email" list (Derrick: DQ'd today, Info Requested yesterday).
  supersededBy?: { callId: string; at: string; outcome: string } | null;
}

export type DraftLength = "short" | "standard" | "detailed";
export const DRAFT_LENGTHS: { key: DraftLength; label: string; maxWords: number; hint: string }[] = [
  { key: "short", label: "Short", maxWords: 60, hint: "about 60 words" },
  { key: "standard", label: "Standard", maxWords: 90, hint: "about 90 words" },
  { key: "detailed", label: "Detailed", maxWords: 130, hint: "about 130 words" },
];
export const maxWordsFor = (len?: DraftLength) => DRAFT_LENGTHS.find((d) => d.key === len)?.maxWords ?? MAX_WORDS;

export type BoardStage = "waiting" | "next" | "replied" | "closed";
export const BOARD_STAGES: { key: BoardStage; label: string; hint: string }[] = [
  { key: "waiting", label: "Emailed, waiting", hint: "Follow up went out, nothing back yet" },
  { key: "next", label: "Next touch set", hint: "A date to reach out again" },
  { key: "replied", label: "They replied", hint: "In conversation" },
  { key: "closed", label: "Closed", hint: "Done for now" },
];

export interface PastEmail {
  at: string;
  subject?: string;
  by: string;
  source: "apollo" | "outlook";
  // Outlook only: the message's own link and its opening lines, so a sent
  // follow-up can be reopened in Outlook from the board.
  webLink?: string;
  summary?: string;
}

export interface EmailHistory {
  checkedAt: string;
  emails: PastEmail[]; // newest first
  // Emails FROM them (their replies), newest first. Kept apart from
  // `emails`, which is only what the team sent.
  replies?: PastEmail[];
  errors: string[];
}

export type DetailSource = "call" | "sent" | "reply";
export const DETAIL_SOURCE_LABEL: Record<DetailSource | "manual", string> = {
  call: "Call",
  sent: "Your email",
  reply: "Their reply",
  manual: "Set by you",
};

export interface KeyDetail {
  date?: string; // YYYY-MM-DD when the detail is a date
  what: string; // short plain label
  quote: string; // their exact words
  source: DetailSource;
}

export function toFollowUp(call: ApolloCall, count: number, facets: CallOutcomeFacet[]): FollowUp {
  const c = call.contact || {};
  const parsed = parseTrellusNote(call.note_text || call.note);
  const leadNoteRaw = c.typed_custom_fields?.[LEAD_NOTE_FIELD_ID];
  const name = (c.name || `${c.first_name || ""} ${c.last_name || ""}`).trim();
  return {
    callId: call.id,
    apolloContactId: call.contact_id || c.id || null,
    userId: call.user_id || null,
    callerName: call.caller_name || "",
    outcomeId: call.phone_call_outcome_id || null,
    outcomeLabel: outcomeLabel(facets, call.phone_call_outcome_id),
    firstName: (c.first_name || name.split(/\s+/)[0] || "").trim(),
    name,
    title: c.title || "",
    company: c.organization_name || call.account?.name || "",
    email: c.email || "",
    timeZone: c.time_zone || null,
    callAt: call.start_time || "",
    callCount: count,
    summary: parsed.summary,
    trellusUrl: parsed.trellusUrl,
    leadNote: typeof leadNoteRaw === "string" ? leadNoteRaw.trim() : "",
    status: "new",
  };
}

const STICKY: (keyof FollowUp)[] = [
  "status", "pastedNotes", "draftSubject", "draftBody", "draftSource", "draftBasis", "draftEvidence", "emailKind", "draftClose",
  "draftedAt", "outlookDraftId", "outlookWebLink", "sentAt", "sentSubject", "sentVia", "sentWebLink", "sentSummary", "emailHistory",
  "boardStage", "nextTouchAt", "boardNote", "manual", "followUpBy", "followUpByTime", "trellusUrlManual",
  "nextFollowUpAt", "nextFollowUpSource", "nextFollowUpQuote", "keyDetails", "detailsSig", "detailsReadAt",
  "draftLength", "draftExtra",
  "trellusTranscript", "trellusDisposition", "trellusDispositionSource", "trellusTalkSeconds", "trellusFetchedAt",
];

// A refresh updates what Apollo knows (summary, contact details, call
// count) but never touches Jack's own work on a row.
/* ------------------------------------------------------------------ */
/* Sent tracking: last email touchpoint per contact                    */
/* ------------------------------------------------------------------ */

// One person across many calls: Apollo contact id, else their email.
export const contactKeyOf = (r: FollowUp) => r.apolloContactId || (r.email || "").trim().toLowerCase() || `call:${r.callId}`;

export interface EmailTouch {
  at: string;
  subject?: string;
  callId: string;
  count: number;
  by?: string;
  source?: "apollo" | "outlook" | "manual";
}

// The most recent follow-up marked Sent for each contact, plus how many
// have been sent to them in total. Only Sent counts (not drafted/skipped).
export function lastEmailTouchByContact(rows: FollowUp[]): Map<string, EmailTouch> {
  const out = new Map<string, EmailTouch>();
  // Emails found in Outlook count as follow-up touchpoints too. Apollo
  // emails are cold sequence steps, not follow-ups, so they never count here
  // (Jack: "if from apollo thats a cold email apart of the sequence, does
  // not count"). They still show in the person's history.
  for (const r of rows) {
    const outlook = (r.emailHistory?.emails || []).filter((e) => e.source === "outlook");
    const newest = outlook[0];
    if (!newest) continue;
    const k = contactKeyOf(r);
    const prev = out.get(k);
    if (!prev || newest.at > prev.at) out.set(k, { at: newest.at, subject: newest.subject, callId: r.callId, count: Math.max(prev?.count || 0, outlook.length), by: newest.by, source: "outlook" });
  }
  for (const r of rows) {
    if (r.status !== "sent" || !r.sentAt || isNaN(new Date(r.sentAt).getTime())) continue;
    // Auto-detected sends are already counted from the history above.
    if (r.sentVia === "outlook" || r.sentVia === "apollo") continue;
    const k = contactKeyOf(r);
    const prev = out.get(k);
    const count = (prev?.count || 0) + 1;
    if (!prev || new Date(r.sentAt) > new Date(prev.at)) out.set(k, { at: r.sentAt, subject: r.sentSubject || r.draftSubject, callId: r.callId, count, by: r.callerName || undefined, source: "manual" });
    else out.set(k, { ...prev, count });
  }
  return out;
}

// Whole local days since an instant: 0 = today.
export function daysSince(iso: string, now: Date = new Date()): number {
  const t = new Date(iso);
  const a = new Date(t.getFullYear(), t.getMonth(), t.getDate(), 12).getTime();
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12).getTime();
  return Math.max(0, Math.round((b - a) / 86400000));
}

export const daysAgoLabel = (iso: string, now: Date = new Date()) => {
  const d = daysSince(iso, now);
  return d === 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};

export function markSent(r: FollowUp, at: Date = new Date()): FollowUp {
  return { ...r, status: "sent", sentAt: at.toISOString(), sentSubject: r.draftSubject || r.sentSubject, sentVia: "manual" };
}

// Applies a fresh email history to a row. If someone on the team emailed
// them AFTER this call, the follow-up went out: mark it sent automatically,
// dated from that email, so the queue and the scorecard stay honest even
// when the Sent button is forgotten.
export function applyEmailHistory(r: FollowUp, h: EmailHistory): FollowUp {
  const next: FollowUp = { ...r, emailHistory: h };
  // Only an Outlook email counts as the follow-up. An Apollo email after the
  // call is the next cold sequence step, not a reply to the conversation.
  const first = followUpEmailOf(next);
  if (r.status === "skipped") return next;
  if (r.status === "sent") {
    // Already sent: attach the Outlook copy so it can be opened from here.
    if (first && !r.sentWebLink) return { ...next, sentWebLink: first.webLink, sentSummary: first.summary, sentSubject: r.sentSubject || first.subject };
    return next;
  }
  if (!first) return next;
  return { ...next, status: "sent", sentAt: first.at, sentSubject: first.subject, sentVia: first.source, sentWebLink: first.webLink, sentSummary: first.summary };
}

// The follow-up as Outlook has it: the earliest Outlook email to this
// person at or after the call.
export function followUpEmailOf(r: FollowUp): PastEmail | null {
  const callMs = Date.parse(r.callAt);
  if (!Number.isFinite(callMs)) return null;
  const after = (r.emailHistory?.emails || []).filter((e) => e.source === "outlook" && Date.parse(e.at) >= callMs);
  return after.length ? after[after.length - 1] : null;
}

// One-time cleanup: before Dec 15, 2026 an Apollo sequence email after the
// call auto-marked the follow-up sent. Those were cold sequence steps, not
// follow-ups (Jack, with the seven rows that showed "Found in Apollo"), so
// put them back in the queue. A follow-up marked sent by hand or found in
// Outlook is left alone.
export function undoApolloAutoSent(r: FollowUp): FollowUp | null {
  if (r.status !== "sent" || r.sentVia !== "apollo") return null;
  return { ...r, status: r.draftBody ? "drafted" : "new", sentAt: undefined, sentSubject: undefined, sentVia: undefined, sentWebLink: undefined, sentSummary: undefined };
}

// Everyone who has ever emailed them, with a count per person and source.
export function emailedBy(h: EmailHistory | undefined): { by: string; count: number; sources: string[]; lastAt: string }[] {
  const m = new Map<string, { by: string; count: number; sources: Set<string>; lastAt: string }>();
  for (const e of h?.emails || []) {
    const k = e.by.toLowerCase();
    const cur = m.get(k) || { by: e.by, count: 0, sources: new Set<string>(), lastAt: e.at };
    cur.count++;
    cur.sources.add(e.source === "apollo" ? "Apollo sequence" : "Outlook");
    if (e.at > cur.lastAt) cur.lastAt = e.at;
    m.set(k, cur);
  }
  return [...m.values()].map((x) => ({ ...x, sources: [...x.sources] })).sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

/* ------------------------------------------------------------------ */
/* Follow-up board                                                     */
/* ------------------------------------------------------------------ */

// On the board: anyone emailed (Sent, by button or found in Outlook/Apollo)
// and anyone added by hand. Skipped rows never.
export function onBoard(r: FollowUp): boolean {
  if (r.status === "skipped" && !r.manual) return false;
  return r.status === "sent" || !!r.manual || !!r.boardStage;
}

export function boardStageOf(r: FollowUp): BoardStage {
  if (r.boardStage) return r.boardStage;
  return r.nextTouchAt ? "next" : "waiting";
}

export const todayKey = (now: Date = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

// A next touch due today or earlier, on a card that's still open.
export function touchDue(r: FollowUp, now: Date = new Date()): boolean {
  return !!r.nextTouchAt && boardStageOf(r) !== "closed" && r.nextTouchAt <= todayKey(now);
}

// One board per person: if the same contact has several rows, the newest
// call wins (older ones stay in the sent log).
export function boardCards(rows: FollowUp[]): FollowUp[] {
  const best = new Map<string, FollowUp>();
  for (const r of rows) {
    if (!onBoard(r)) continue;
    const k = contactKeyOf(r);
    const cur = best.get(k);
    if (!cur || (r.callAt || "") > (cur.callAt || "")) best.set(k, r);
  }
  return [...best.values()];
}

// One-off draft from a pasted Trellus link (Jack: "pop the trellus link in
// myself and generate the email off it ... one by one"). Who it was with
// comes from Trellus once the transcript is pulled.
export function newQuickFollowUp(trellusUrl: string, now: Date = new Date()): FollowUp {
  return {
    ...newManualFollowUp({ name: "" }, now),
    callId: `quick_${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    manual: false,
    quick: true,
    outcomeLabel: "From a Trellus link",
    trellusUrl: trellusUrl.trim(),
    boardStage: undefined,
  };
}

export function newManualFollowUp(
  input: { name: string; company?: string; email?: string; title?: string; note?: string; stage?: BoardStage; nextTouchAt?: string; userId?: string | null; callerName?: string },
  now: Date = new Date()
): FollowUp {
  const name = input.name.trim();
  return {
    callId: `manual_${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    apolloContactId: null,
    userId: input.userId ?? null,
    callerName: input.callerName || "",
    outcomeId: null,
    outcomeLabel: "Added by hand",
    firstName: name.split(/\s+/)[0] || "",
    name,
    title: (input.title || "").trim(),
    company: (input.company || "").trim(),
    email: (input.email || "").trim(),
    timeZone: null,
    callAt: now.toISOString(),
    callCount: 0,
    summary: "",
    trellusUrl: null,
    leadNote: "",
    status: "new",
    manual: true,
    boardStage: input.stage || (input.nextTouchAt ? "next" : "waiting"),
    nextTouchAt: input.nextTouchAt || undefined,
    boardNote: (input.note || "").trim() || undefined,
  };
}

export function mergeFollowUp(existing: FollowUp | undefined, fresh: FollowUp): FollowUp {
  if (!existing) return fresh;
  const out = { ...fresh } as Record<string, unknown>;
  for (const k of STICKY) {
    if (existing[k] !== undefined) out[k] = existing[k];
  }
  if (existing.trellusUrlManual) out.trellusUrl = existing.trellusUrlManual;
  return out as unknown as FollowUp;
}

// What a draft is written from: Jack's pasted notes win (he pasted them
// because the summary was missing or wrong), else the Trellus summary.
// A link (the Trellus recording URL, a notes link) carries nothing a draft
// can use. Text that is only links counts as no source at all, so the UI
// asks for notes instead of letting a draft write around the gap.
export const stripLinks = (t: string) =>
  (t || "").replace(/\b(?:recording|transcript|notes?)\s*:\s*/gi, " ").replace(/(?:https?:\/\/|www\.)\S+/gi, " ").replace(/\s+/g, " ").trim();

export function draftSource(f: FollowUp): string {
  const pasted = (f.pastedNotes || "").trim();
  if (stripLinks(pasted).length >= 15) return pasted;
  // The full Trellus transcript is the only call source. Never the Trellus
  // AI summary that sits in the Apollo call note (Jack: "read and summarize
  // the actual call not just the summary").
  return spokeOnCall(f) ? (f.trellusTranscript || "").trim() : "";
}

// Did the prospect actually say anything on the call? A transcript that is
// only the rep (voicemail, a gatekeeper hang-up) is not a conversation, so
// it cannot carry a follow-up. Older stored transcripts used names instead
// of REP/PROSPECT and count as a conversation.
export function spokeOnCall(f: FollowUp): boolean {
  const t = (f.trellusTranscript || "").trim();
  if (!t) return false;
  if (!/^(?:\[\d{2}:\d{2}\] )?(?:REP|PROSPECT):/m.test(t)) return true;
  return /^(?:\[\d{2}:\d{2}\] )?PROSPECT:/m.test(t);
}

// The conversation itself, when there is one: pasted transcript first, then
// the one pulled from Trellus.
export function transcriptText(f: FollowUp): string {
  const pasted = (f.pastedNotes || "").trim();
  if (pasted && looksLikeTranscript(pasted)) return pasted;
  return (f.trellusTranscript || "").trim();
}

export const hasDraftSource = (f: FollowUp) => draftSource(f).length > 0;

// A pasted Trellus transcript reads very differently from a few notes:
// long, and speaker-by-speaker ("Jack: …", "00:41 Neil: …"). Detected so
// the prompt can treat it as a raw conversation to read, not as notes.
export type DraftBasis = "transcript" | "notes" | "summary" | "cold";

export function looksLikeTranscript(text: string): boolean {
  const t = (text || "").trim();
  if (!t) return false;
  const speakerLines = (t.match(/^\s*(?:\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*)?[A-Z][\w .'-]{0,30}:\s/gm) || []).length;
  const stamps = (t.match(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g) || []).length;
  return speakerLines >= 3 || stamps >= 3 || t.length >= 600;
}

export function draftBasis(f: FollowUp): DraftBasis | null {
  const pasted = (f.pastedNotes || "").trim();
  if (stripLinks(pasted).length >= 15) return looksLikeTranscript(pasted) ? "transcript" : "notes";
  if (spokeOnCall(f)) return "transcript";
  return isColdInfo(f) ? "cold" : null;
}

// Info Requested with nothing from the call to draft from means Jack wants
// to send a cold info email (Jack: "if i select info requested and theres no
// call tied to it that means i want to send a cold email").
export const isInfoRequested = (f: FollowUp) => /\binfo(?:rmation)?\b/i.test(f.outcomeLabel || "");
// "No call tied to it" means no Trellus recording. A call that has one but
// no transcript yet is not cold: the transcript gets pulled first.
// Jack: "i can differ between a cold email and a follow up after a call
// some of these i have not spoken with the prospect". So any disposition
// can be a cold email: he picks it, or the call had no real conversation
// (no recording, or Trellus was checked and the prospect never spoke).
export const isColdInfo = (f: FollowUp) => {
  if (f.emailKind === "cold") return true;
  if (f.emailKind === "followup") return false;
  return !hasDraftSource(f) && (!f.trellusUrl || !!f.trellusFetchedAt);
};
// Outlook is the record of whether we've emailed them before.
export function priorOutlookEmail(f: FollowUp): PastEmail | null {
  return (f.emailHistory?.emails || []).find((e) => e.source === "outlook") || null;
}
export const canDraftFollowUp = (f: FollowUp) => (f.emailKind === "followup" ? hasDraftSource(f) : hasDraftSource(f) || isColdInfo(f));

export const DRAFT_BASIS_LABEL: Record<DraftBasis, string> = {
  transcript: "Drafted from the transcript",
  notes: "Drafted from your notes",
  summary: "Drafted from the call summary",
  cold: "Cold email (no conversation on the call)",
};

// Long enough for a 30+ minute call; anything past it is almost always
// hold music, a voicemail tail or a second call stitched on.
export const MAX_TRANSCRIPT_CHARS = 40000;

/* ------------------------------------------------------------------ */
/* Drafting rules                                                      */
/* ------------------------------------------------------------------ */

// Jack's structure, tuned to the example he called "decent" (the HR
// email): greeting on its own line, then a body paragraph that opens with
// the thanks and runs straight into what they said, a paragraph tying our
// help to that specific problem, and a next step that checks in on any date
// they gave (asking where it landed if that date has passed). Signed with
// the rep's first name.
export const greetingLine = (first: string) => `Hi ${first || "there"},`;
export const thanksSentence = (when = "") => `Thanks for taking the time to talk${when ? ` ${when}` : ""}.`;
export const CALL_OFFER_LINE = "If it would help, I'm happy to set up a call to walk through it.";
// Short close-out, its own line before the name. Jack: "short email; close out".
export type DraftClose = "auto" | "open" | "date";
export const DRAFT_CLOSES: { key: DraftClose; label: string; hint: string }[] = [
  { key: "auto", label: "From the call", hint: "Confirms a date if they gave one, otherwise open ended" },
  { key: "open", label: "Open ended", hint: "Reach out if it's worth talking through, or send a better time to call" },
  { key: "date", label: "Confirm the date", hint: "Restates the follow-up date or time agreed on the call" },
];
export function closeInstruction(c: DraftClose | undefined): string | null {
  if (c === "open")
    return `ENDING FOR THIS DRAFT: Open ended. Don't name a date or propose a time. Close by saying they can reach out if it's worth talking through further, or let you know a better time and you'll give them a call.`;
  if (c === "date")
    return `ENDING FOR THIS DRAFT: Confirm the follow-up. Restate the follow-up date or time they agreed to on the call, in their words, as the next step, then add "${"Let me know if anything comes up before then."}" If no date or time was actually agreed on the call, don't invent one: end open ended instead.`;
  return null;
}

export const CLOSE_OUT_LINE = "Let me know if anything comes up before then.";

// Local calendar day key, never UTC.
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const mondayOf = (d: Date) => {
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return m;
};

// How long ago the call was, said the way a person would say it, measured
// against today's local date: "today", "yesterday", "a few days ago",
// "earlier this week", "last week", "earlier this month", "a couple of
// weeks ago", "last month", "a while back".
export function callWhenPhrase(callAt: string, now: Date = new Date()): string {
  const t = new Date(callAt);
  if (!callAt || isNaN(t.getTime())) return "";
  const a = new Date(t.getFullYear(), t.getMonth(), t.getDate(), 12);
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const days = Math.round((b.getTime() - a.getTime()) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  const sameWeek = dayKey(mondayOf(a)) === dayKey(mondayOf(b));
  if (days <= 3) return "a few days ago";
  if (sameWeek) return "earlier this week";
  const lastMon = mondayOf(b); lastMon.setDate(lastMon.getDate() - 7);
  if (dayKey(mondayOf(a)) === dayKey(lastMon)) return "last week";
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) return "earlier this month";
  if (days <= 27) return "a couple of weeks ago";
  const prevMonth = new Date(b.getFullYear(), b.getMonth() - 1, 1);
  if (a.getFullYear() === prevMonth.getFullYear() && a.getMonth() === prevMonth.getMonth()) return "last month";
  return "a while back";
}

const longDate = (d: Date) => d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

export const BANNED_PHRASES = [
  "streamline", "streamlining", "synergy", "value proposition", "touch base", "circle back",
  "game changer", "game-changer", "revolutionary", "transformative", "supercharge", "delve",
  "unparalleled", "groundbreaking", "cutting-edge", "cutting edge", "innovative", "seamless",
  "seamlessly", "robust", "leverage", "leveraging", "utilize", "utilizing", "best-in-class",
  "holistic", "proactive", "cyber threats", "cybersecurity", "hacked", "breach", "attacked",
  "vulnerability", "vulnerabilities", "gaps", "critical", "urgent", "hope this email finds you",
  "hope this finds you", "just wanted to", "i'd love to", "excited to",
];

// Did THEY say when to talk again? ("call me next week", "check back in
// Q4", "reconnect after the demo"). Per Jack: a draft may only suggest a
// call or reconnecting when they did, and then in their timing.
const CALL_WORD_RE = /\b(call|reconnect|check(?:ing)? (?:back|in)|talk|speak|connect|circle|reach out|follow(?:ing)? up|touch|meet|demo)/i;
const TIMING_RE = /\bnext (?:week|month|quarter|year)\b|\b(?:mon|tues|wednes|thurs|fri)day\b|\bq[1-4]\b|\btomorrow\b|\bin (?:a|an|one|two|three|a few|a couple(?: of)?|\d+) (?:days?|weeks?|months?)\b|\bafter (?:the|their|your|our|his|her)\b|\b\d{1,2}\/\d{1,2}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d|\bend of (?:the )?(?:week|month|quarter|year)\b|\b(?:early|later|end of) (?:this|next) (?:week|month|year)\b|\bthe new year\b|\bjanuary|february|march|april|june|july|august|september|october|november|december\b/i;
export function theyGaveCallbackTiming(source: string): boolean {
  return (source || "").split(/(?<=[.?!\n])\s*/).some((x) => CALL_WORD_RE.test(x) && TIMING_RE.test(x));
}
const CALL_SUGGEST_RE = /\b(?:get|hop|jump) on a call\b|\b(?:set up|schedule|book|grab) (?:a |some )?(?:call|time|meeting|chat)\b|\bquick (?:call|chat)\b|\ba call (?:next|this)\b|\breconnect|\bcircle back\b|\bcatch up\b|\bconnect again\b|\btalk (?:again )?(?:next|this) (?:week|month)\b/i;

export function findBannedPhrases(text: string, source?: string): string[] {
  const lower = text.toLowerCase();
  const hits = BANNED_PHRASES.filter((p) => {
    const re = new RegExp(`(^|[^a-z])${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`, "i");
    return re.test(lower);
  });
  // A draft must never talk about its own sources or what it couldn't find.
  // Jack, on a draft that did: "never say this".
  if (META_RES.some((re) => re.test(text))) hits.push("talks about the notes/recording");
  // Jack: "no 15 minute call next week". No timed call asks at all.
  if (TIMED_CALL_RE.test(text)) hits.push("timed call ask");
  // Jack: only suggest a call/reconnecting if THEY said when to call back.
  if (source !== undefined && CALL_SUGGEST_RE.test(text) && !theyGaveCallbackTiming(source)) hits.push("suggests a call they didn't time");
  // Jack: "do not mention users" (no user/seat/license counts, no "users").
  if (USERS_RE.test(text)) hits.push("mentions users");
  // Jack: "no dashes ever" (em, en, or hyphen).
  if (/[—–-]/.test(text)) hits.push("dash");
  if (text.includes("!")) hits.push("exclamation point");
  return hits;
}

const TIMED_CALL_RE = /\b(?:\d{1,2}|fifteen|ten|twenty|thirty|five)[\s-]*(?:minute|min)s?\b/i;
const USERS_RE = /\busers?\b|\b\d[\d,]*\s*(?:seats?|licen[cs]es?)\b/i;
// Strips "for 25 users" / "- 40 seats" style counts out of source text the
// template quotes, so a count never lands in a draft.
export const stripUserCounts = (t: string) =>
  t
    .replace(/\s*[-–,]?\s*(?:for|with|of|across)?\s*(?:up to|about|around|roughly|~)?\s*\d[\d,]*\+?\s*(?:users?|seats?|licen[cs]es?|employees using it)\b/gi, "")
    .replace(/\busers?\b/gi, "people")
    .replace(/\s+([.,;:])/g, "$1");

const META_RES: RegExp[] = [
  /\b(?:the|my|our|call|meeting|these|those) notes?\b/i,
  /\bnotes? link\b/i,
  /\brecording\b/i,
  /\btranscript\b/i,
  /\bput words in your mouth\b/i,
  /\b(?:wasn'?t|was not|weren'?t) able to\b/i,
  /\b(?:couldn'?t|could not|can'?t|cannot) (?:pull|find|access|see|open|get|load|tell)\b/i,
  /\bdon'?t have (?:the |all the |much )?(?:details|specifics|info)/i,
  /\bpull up the details\b/i,
  /\bno meeting (?:was|has been) (?:set|scheduled|booked)\b/i,
  /\bsince no meeting\b/i,
  /\bthe (?:prospect|rep)\b/i,
  /\bapollo\b/i,
  /\b(?:lead|crm|contact) (?:notes?|record)\b/i,
];

export const wordCount = (s: string) => (s.trim().match(/\S+/g) || []).length;

export interface DraftCheck {
  words: number;
  banned: string[];
  hasUrl: boolean;
  problems: string[];
}

export const MIN_WORDS = 40;
export const MAX_WORDS = 90;

export function checkDraft(subject: string, body: string, f: FollowUp): DraftCheck {
  const problems: string[] = [];
  const words = wordCount(body);
  const banned = findBannedPhrases(`${subject}\n${body}`, draftSource(f));
  const hasUrl = /https?:\/\/|www\./i.test(body);
  if (banned.length) problems.push(`Avoid: ${banned.join(", ")}`);
  if (hasUrl) problems.push("Has a link");
  const max = maxWordsFor(f.draftLength);
  if (words > max) problems.push(`${words} words (max ${max})`);
  const blocks = body.trim().split(/\n{2,}/).length;
  // A cold info email has its closing line on its own, like Jack's cold emails.
  const maxBlocks = isColdInfo(f) ? 5 : 4;
  if (blocks > maxBlocks) problems.push(`${blocks - 2} paragraphs (keep it to ${maxBlocks - 2})`);
  if (f.firstName && !body.includes(f.firstName)) problems.push(`Doesn't greet ${f.firstName} by name`);
  if (!subject.trim()) problems.push("No subject");
  return { words, banned, hasUrl, problems };
}

// Plain-text body, paragraphs separated by one blank line.
// Jack: "no dashes ever". Dashes between clauses become commas; hyphenated
// words ("follow-up", "in-house") become two words.
export const stripDashes = (t: string) =>
  t
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/\s+-\s+/g, ", ")
    .replace(/(\w)-(?=\w)/g, "$1 ")
    .replace(/(^|\n)\s*-\s*/g, "$1")
    .replace(/,\s*,/g, ",");

export function normalizeBody(body: string): string {
  return stripDashes(body)
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

/* ------------------------------------------------------------------ */
/* The AI prompt                                                       */
/* ------------------------------------------------------------------ */

// The part of the prompt Jack can edit in the tool (Prompt panel). It's
// plain text with {{placeholders}} filled in per call. The rules Jack has
// already made non-negotiable (ALWAYS_RULES) are not in here: they're
// added after it on every draft, so an edit can't drop them by accident.
export const PROMPT_PLACEHOLDERS: { token: string; meaning: string }[] = [
  { token: "{{first_name}}", meaning: "their first name (from Apollo)" },
  { token: "{{when}}", meaning: "when you spoke: today, yesterday, last week…" },
  { token: "{{today}}", meaning: "today's date" },
  { token: "{{call_date}}", meaning: "the date of the call" },
  { token: "{{sender}}", meaning: "your first name" },
  { token: "{{greeting}}", meaning: "the greeting line, e.g. Hi Dana," },
  { token: "{{thanks}}", meaning: "the opening thanks sentence" },
  { token: "{{close_out}}", meaning: "the close-out line" },
  { token: "{{max_words}}", meaning: "the word limit" },
];

export const DEFAULT_WRITING_INSTRUCTIONS = [
  `Write the follow-up email to {{first_name}} after your call {{when}}. You're {{sender}} from Wired CIO, a managed service and solutions partner for small and midsize businesses that covers the full Microsoft platform, from day to day IT support to the business applications and cloud platforms a company runs on.`,
  ``,
  `The angle. This is a thank you and a recap, not a pitch. Show them you listened, get the next step exactly right, and make it easy to reply.`,
  ``,
  `Structure. Greeting line, then EXACTLY TWO short paragraphs that read as normal flowing prose, then your name.`,
  `- Greeting on its own line, exactly: "{{greeting}}"`,
  `- Paragraph 1, two or three sentences. Start exactly "{{thanks}}" then one sentence on what the call was about at a high level, then the specific problem or frustration they described, in their own words ("It sounded like the biggest frustration is…"). If it was a short or early call and they described no problem, skip the pains and say plainly why you called and how they left it.`,
  `- Paragraph 2, two sentences. Next steps, who does what and when: what they're doing (checking in with their team, finishing a demo, reviewing your company, calling you back), what you're doing on our side (checking with our team, sending pricing, lining up a walkthrough, only what you actually said you'd do), and any dates from the call. If a date has already passed (compare to today), ask plainly how it went ("Where did the comparison land?"). If they said they'd look into it and get back to you, respect that and just make it easy to reply. End with "{{close_out}}" only when there's a dated next step for "before then" to point to.`,
  `- Sign off with just your first name on its own line: "{{sender}}"`,
  ``,
  `Writing rules.`,
  `(1) {{max_words}} words maximum for the whole email.`,
  `(2) Write the way a real person types a quick email. Vary sentence length so some are short and one is a little longer, and don't give every sentence the same rhythm.`,
  `(3) Only what was said on the call. Never pad with trivia from the call (that they asked your company name, where you're located, that you left a voicemail).`,
  `(4) Don't sell. No paragraph about why Dynamics or Wired CIO fits. The only product line ever allowed is that Dynamics works with the Microsoft tools they already use, and only if they raised integration or other Microsoft tools themselves.`,
  `(5) No lists of three. No "whether it's X, Y, or Z." No "not just X but Y."`,
  `(6) Don't open sentences with "Imagine," "Picture," or setups like "Looking to." Don't say "I hope this finds you well."`,
  `(7) Don't name Wired CIO or reintroduce yourself. Say "we."`,
  `(8) Never use summary of a summary lines ("it lines up with what you mentioned", "that fits what you're looking for"). Every sentence says something specific.`,
  `(9) If the notes are thin, write a shorter email using only what's there.`,
  `(10) Subject, 2 to 5 words, all lowercase, the product plus "follow up" (e.g. "dynamics hr follow up", "business central follow up"), never salesy.`,
  ``,
  `STYLE REFERENCE (shape, tone and length only; never reuse its facts):`,
  `Subject: dynamics hr follow up`,
  `Hi Sam,`,
  `Thanks for taking the time to talk earlier this month. We covered where you are with replacing your HR system, and it sounded like the biggest frustration is how locked down it is, since your team can't update information without waiting on the vendor.`,
  `I know you were aiming to pick a system by November 12, so where did the comparison land? If Dynamics is still in the mix, check in with your team and I'll line up a walkthrough on our side. {{close_out}}`,
  `{{sender}}`,
].join("\n");

// Rules every draft gets no matter what the editable instructions say.
export const ALWAYS_RULES = [
  `- No title or company under your name. No links. No bullets. No dashes or hyphens of any kind, anywhere, including the subject (write "follow up", "in house"). No exclamation points.`,
  `- Never use these words or phrases: ${BANNED_PHRASES.join(", ")}.`,
  `- No fear or urgency language. No made-up pain points, numbers, or claims about competitors.`,
  `- Never mention users, user counts, seat counts or license counts, even if the call notes include them.`,
  `- Use ONLY what came from this call. Never mention Apollo, CRM records or lead notes.`,
  `- Never offer a call by length ("a 15 minute call", "20 minutes"). Not ever.`,
  `- Only suggest a call or reconnecting if they said on the call when to talk again, and then use exactly their timing. No timing from them means no call or reconnect suggestion at all.`,
  `- Never add a commitment or offer that isn't in the call (sending an overview, a deck, pricing) unless the rep actually said it on the call or the notes say they agreed to it.`,
  `- Never copy CRM or summary wording into the email: no "no meeting was scheduled", "since no meeting was set", "reached out regarding", "the prospect", "the rep", "call back if he sees a good match". Write it the way you'd say it to them.`,
  `- NEVER mention the notes, the recording, a transcript, a link, or anything you couldn't find or don't know. Never say you don't want to put words in their mouth. The prospect must not be able to tell what you were working from.`,
];

export function fillPromptPlaceholders(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (m, k: string) => (k.toLowerCase() in vars ? vars[k.toLowerCase()] : m));
}

export function buildDraftPrompt(f: FollowUp, senderFirstName: string, now: Date = new Date(), instructions: string = DEFAULT_WRITING_INSTRUCTIONS): string {
  const greetingName = f.firstName;
  const when = callWhenPhrase(f.callAt, now);
  const basis = draftBasis(f);
  const transcript = basis === "transcript";
  const callDate = f.callAt && !isNaN(new Date(f.callAt).getTime()) ? longDate(new Date(f.callAt)) : "recently";
  const vars: Record<string, string> = {
    first_name: greetingName || "there",
    when: when || "recently",
    today: longDate(now),
    call_date: callDate,
    sender: senderFirstName || "Jack",
    greeting: greetingLine(greetingName),
    thanks: thanksSentence(when),
    close_out: CLOSE_OUT_LINE,
    max_words: String(maxWordsFor(f.draftLength)),
  };
  const editable = fillPromptPlaceholders((instructions || "").trim() || DEFAULT_WRITING_INSTRUCTIONS, vars);
  const source = transcript
    ? [
        `CALL TRANSCRIPT (raw and word for word; REP is ${senderFirstName || "the rep"}, PROSPECT is ${greetingName || "the prospect"}):`,
        transcriptText(f).slice(0, MAX_TRANSCRIPT_CHARS),
      ]
    : [`CALL NOTES (written by the rep after the call):`, draftSource(f)];
  return [
    `You are ${senderFirstName || "the rep"}, a salesperson at Wired CIO, an IT company that does Microsoft Dynamics 365 / Business Central implementations, custom CRM/ERP builds and integrations, Microsoft 365 and Azure, managed IT, backup, and compliance support for small and midsize businesses.`,
    `You're following up on a phone call you had with them. Write the follow-up email you would type yourself.`,
    `TODAY IS ${longDate(now)}. The call was ${callDate} ("${when || "recently"}").`,
    ``,
    editable,
    ...(f.draftLength === "detailed"
      ? [``, `LENGTH FOR THIS DRAFT: Detailed, up to ${maxWordsFor("detailed")} words. Keep two paragraphs, but each can run three or four sentences so the recap and next steps carry more of the specifics from the call.`]
      : f.draftLength === "short"
      ? [``, `LENGTH FOR THIS DRAFT: Short, up to ${maxWordsFor("short")} words. Two very short paragraphs: the thanks and the one thing that mattered most, then the next step.`]
      : []),
    ...(closeInstruction(f.draftClose) ? [``, closeInstruction(f.draftClose)!] : []),
    ...((f.draftExtra || "").trim()
      ? [
          ``,
          `EXTRA FROM ${(senderFirstName || "THE REP").toUpperCase()} (work these in naturally, they come from the rep and are true; everything in ALWAYS still applies):`,
          (f.draftExtra || "").trim().slice(0, 2000),
        ]
      : []),
    ``,
    `ALWAYS (these override anything above):`,
    ...ALWAYS_RULES,
    ...(transcript
      ? [
          `- Speech to text often misspells names. Always call them ${greetingName || "by the greeting name"} exactly as given above, never a spelling from the transcript or summary.`,
          `- This is a raw transcript. Build the recap and next steps from what ${greetingName || "the prospect"} actually said, in their phrasing. A detail they cared about (a system, a date, a problem in their words) is worth more than a general summary.`,
          `- Ignore greetings, small talk, voicemail, hold music and transcription glitches. Something the rep proposed only counts as a next step if the prospect agreed to it on the call.`,
          `- Read the whole call before writing. Pull from the prospect's own words only: what they use today and what isn't working, what they asked for or agreed to, named people, dates, numbers and next steps they stated, and any objection or hesitation. If it wasn't said on the call, leave it out.`,
          `- Open on one specific thing they said. Restate the next step they agreed to, with the date or time they gave if they gave one.`,
        ]
      : []),
    ``,
    ...source,
    ``,
    `THEM: ${f.name || "unknown"}${f.title ? `, ${f.title}` : ""}${f.company ? ` at ${f.company}` : ""}.`,
    ``,
    transcript
      ? `Respond with ONLY a JSON object: {"subject": "...", "body": "...", "evidence": ["[m:ss] Speaker: exact words", ...]} where body uses \\n\\n between paragraphs and evidence holds the 3 to 5 transcript lines that drove the email, copied word for word with their timestamps.`
      : `Respond with ONLY a JSON object: {"subject": "...", "body": "..."} where body uses \\n\\n between paragraphs.`,
  ].filter((l): l is string => l !== null).join("\n");
}

export const COLD_INFO_INSTRUCTIONS = [
  `You're {{sender}} from Wired CIO, a Microsoft Solutions Partner that works only with small and midsize businesses. Wired CIO is one partner across the Microsoft platform, from Microsoft 365 and day to day IT support to the business applications and cloud platforms a company runs on, backed by managed support.`,
  ``,
  `You haven't had a real conversation with {{first_name}} yet. You tried them by phone {{when}}. Write a short cold email to try to reach them. {{prior_email}}`,
  ``,
  `Structure.`,
  `- Greeting on its own line, exactly: "{{greeting}}"`,
  `- Paragraph 1, two short sentences. Say you tried them by phone {{when}} and introduce yourself as {{sender}} with Wired CIO.`,
  `- Paragraph 2, two sentences. A plain, high level overview of what we do as one partner across the Microsoft platform, written for the kind of company they are (from their title, company and industry only), and what that means for them.`,
  `- One closing line on its own: feel free to reach out if it looks worth a conversation. A statement, not a question.`,
  `- Sign off with just "{{sender}}" on its own line.`,
  ``,
  `Writing rules.`,
  `(1) {{max_words}} words maximum for the whole email.`,
  `(2) Don't invent anything. You haven't spoken, so no pains, systems, dates, budgets, requests or next steps. Never say they asked for anything.`,
  `(3) Don't name or assume a platform they use. Don't list Microsoft products.`,
  `(4) Write the way a real person types a quick email. Vary sentence length.`,
  `(5) No lists of three. No "whether it's X, Y, or Z." No "not just X but Y."`,
  `(6) Say Wired CIO once, in paragraph 1. After that say "we."`,
  `(7) Don't suggest a call, a meeting or a time.`,
  `(8) Subject, 2 to 4 words, all lowercase, e.g. "wired cio intro" or "tried you today".`,
].join("\n");

export const COLD_PROMPT_PLACEHOLDERS: { token: string; meaning: string }[] = [
  { token: "{{first_name}}", meaning: "their first name (from Apollo)" },
  { token: "{{when}}", meaning: "when you called: today, yesterday, last week…" },
  { token: "{{sender}}", meaning: "your first name" },
  { token: "{{greeting}}", meaning: "the greeting line, e.g. Hi Dana," },
  { token: "{{max_words}}", meaning: "the word limit" },
  { token: "{{prior_email}}", meaning: "a line about an earlier Outlook email to them, if there is one" },
];

export function buildColdInfoPrompt(f: FollowUp, senderFirstName: string, now: Date = new Date(), instructions: string = COLD_INFO_INSTRUCTIONS): string {
  const when = callWhenPhrase(f.callAt, now);
  const vars: Record<string, string> = {
    first_name: f.firstName || "they",
    when: when || "recently",
    sender: senderFirstName || "Jack",
    greeting: greetingLine(f.firstName),
    max_words: String(Math.min(maxWordsFor(f.draftLength), 90)),
    prior_email: (() => {
      const p = priorOutlookEmail(f);
      if (!p) return "";
      const d = new Date(p.at);
      const day = isNaN(d.getTime()) ? "earlier" : `on ${d.toLocaleDateString("en-US", { month: "long", day: "numeric" })}`;
      return `Outlook shows ${p.by ? p.by.split(/\s+/)[0] : "you"} already emailed them ${day}${p.subject ? ` ("${p.subject}")` : ""}, so this is a second touch: say you're reaching back out, don't introduce Wired CIO as if they've never heard from you.`;
    })(),
  };
  return [
    fillPromptPlaceholders((instructions || "").trim() || COLD_INFO_INSTRUCTIONS, vars),
    ...(f.draftLength === "short" ? [``, `LENGTH FOR THIS DRAFT: Short, up to ${maxWordsFor("short")} words.`] : []),
    ...((f.draftExtra || "").trim()
      ? [``, `EXTRA FROM ${(senderFirstName || "THE REP").toUpperCase()} (work these in naturally, they come from the rep and are true):`, (f.draftExtra || "").trim().slice(0, 2000)]
      : []),
    ``,
    `ALWAYS (these override anything above):`,
    ...ALWAYS_RULES,
    ``,
    `TODAY IS ${longDate(now)}.`,
    `THEM: ${f.name || "unknown"}${f.title ? `, ${f.title}` : ""}${f.company ? ` at ${f.company}` : ""}.`,
    ``,
    `Respond with ONLY a JSON object: {"subject": "...", "body": "..."} where body uses \\n\\n between paragraphs.`,
  ].join("\n");
}

export function templateColdInfo(f: FollowUp, senderFirstName: string, now: Date = new Date()): { subject: string; body: string } {
  const when = callWhenPhrase(f.callAt, now);
  const body = [
    greetingLine(f.firstName),
    `I tried you by phone${when ? ` ${when}` : ""} and wanted to introduce myself${senderFirstName ? `. I'm ${senderFirstName} with Wired CIO.` : " from Wired CIO."}`,
    `We're a Microsoft partner for small and midsize businesses, covering day to day IT support along with the business applications and cloud platforms a company runs on. Having one team across all of it means one place to go when something comes up.`,
    `If it looks worth a conversation, feel free to reach out.`,
    senderFirstName || "",
  ].filter(Boolean).join("\n\n");
  return { subject: "wired cio intro", body: stripDashes(body) };
}

export function parseDraftJson(raw: unknown): { subject: string; body: string; evidence?: string[] } | null {
  let v: unknown = raw;
  if (typeof v === "string") {
    const m = v.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try { v = JSON.parse(m[0]); } catch { return null; }
  }
  if (!v || typeof v !== "object") return null;
  const o = v as { subject?: unknown; body?: unknown; evidence?: unknown };
  if (typeof o.subject !== "string" || typeof o.body !== "string") return null;
  const evidence = Array.isArray(o.evidence) ? o.evidence.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()).slice(0, 5) : [];
  return { subject: stripDashes(o.subject.trim().toLowerCase()), body: normalizeBody(o.body), ...(evidence.length ? { evidence } : {}) };
}

/* ------------------------------------------------------------------ */
/* Template fallback — no model needed                                 */
/* ------------------------------------------------------------------ */

const PRODUCT_SUBJECTS: [RegExp, string][] = [
  [/business central|\bbc\b/i, "business central"],
  [/dynamics|\bd365\b|\bcrm\b|\berp\b/i, "dynamics"],
  [/azure/i, "azure"],
  [/google workspace|gmail/i, "microsoft 365 move"],
  [/microsoft 365|\bm365\b|office 365|\bo365\b|licens/i, "microsoft 365"],
  [/backup|disaster recovery/i, "backup"],
  [/managed it|help ?desk|it support/i, "it support"],
];

// Turns Trellus's third-person summary ("Jack reached Neil, who is…") into
// second person addressed to the lead. Deliberately simple and labeled
// "Template draft" in the UI so it is never mistaken for the AI version.
export function toSecondPerson(summary: string, f: FollowUp, senderFirstName: string): string {
  let s = summary.trim();
  const first = f.firstName;
  // Trellus often misspells the prospect's name ("Alita" for Oleta), so the
  // lead sentence matches ANY name, and whatever name it carried is treated
  // as the prospect from then on, alongside the Apollo first name.
  const names = [first].filter(Boolean) as string[];
  if (senderFirstName) {
    const NAME = `([A-Z][\\w'.]*(?:\\s[A-Z][\\w'.]*)?)`;
    const VERB = `(?:from\\s+[A-Z][\\w ]*?\\s+)?(?:reached out to|reached|spoke with|spoke to|talked to|talked with|called|connected with)`;
    // "Jack reached Alita to discuss Microsoft Dynamics." → "we talked about Microsoft Dynamics."
    const topic = new RegExp(`^${senderFirstName}\\s+${VERB}\\s+${NAME}\\s*,?\\s*(?:to\\s+(?:discuss|talk about|go over)|regarding|about)\\s+`, "i");
    const tm = s.match(topic);
    if (tm) {
      if (tm[1] && !names.includes(tm[1])) names.push(tm[1]);
      s = s.replace(topic, "we talked about ");
    } else {
      // "Jack reached Dana, who is evaluating…" → "you're evaluating…"
      const lead = new RegExp(`^${senderFirstName}\\s+${VERB}\\s+${NAME}\\s*,?\\s*(?:who\\s+(is|was|has|wants|needs)\\s+)?`, "i");
      const lm = s.match(lead);
      if (lm && lm[1] && !names.includes(lm[1])) names.push(lm[1]);
      s = s.replace(lead, (_m, _n: string, verb?: string) => {
        const v = (verb || "").toLowerCase();
        return v === "is" ? "you're " : v === "was" ? "you were " : v === "has" ? "you have " : v === "wants" ? "you want " : v === "needs" ? "you need " : "";
      });
    }
  }
  for (const n of names) {
    s = s
      .replace(new RegExp(`\\b${n}\\s+is\\b`, "g"), "you're")
      .replace(new RegExp(`\\b${n}\\s+was\\b`, "g"), "you were")
      .replace(new RegExp(`\\b${n}\\s+has\\b`, "g"), "you have")
      .replace(new RegExp(`\\b${n}'s\\b`, "g"), "your")
      .replace(new RegExp(`\\b${n}\\b`, "g"), "you");
  }
  s = s
    .replace(/\b(He|She|They) (is|are)\b/g, "You're")
    .replace(/\b(he|she|they) (is|are)\b/g, "you're")
    .replace(/\b(He|She)\b/g, "You")
    .replace(/\b(he|she)\b/g, "you")
    .replace(/\b(His|Her)\b/g, "Your")
    .replace(/\b(his|her|their)\b/g, "your")
    .replace(/\b(him)\b/g, "you")
    .replace(/\byou requested\b/gi, "you asked for")
    .replace(/\byou suggested\b/gi, "you suggested")
    .replace(/\byou is\b/g, "you're")
    .replace(/\byou was\b/g, "you were")
    .replace(/\byou has\b/g, "you have")
    .replace(/\byou looks\b/g, "you look")
    .replace(/\byou wants\b/g, "you want")
    .replace(/\byou needs\b/g, "you need")
    .replace(/\byou sees\b/g, "you see")
    .replace(/\b(?:stated|said|mentioned) (?:that )?you would\b/gi, "said you'd")
    .replace(/\breview (?:your|their|our) information\b/gi, "take a look at us")
    .replace(/\b(?:you )?sees? a good match\b/gi, "it looks like a good fit")
    .replace(/\bfor your ([a-z]+)\/([a-z]+) company\b/gi, "for your $1 and $2 work");
  if (senderFirstName) s = s.replace(new RegExp(`\\b${senderFirstName}\\b`, "g"), "I");
  // The email itself IS the follow-up they asked for; saying so reads odd.
  s = s.replace(/\byou (?:asked for|requested) a follow[- ]?up (?:email|call)?\s*(?:and\s+)?/gi, "you ").replace(/\byou\s+\./g, ".");
  // Capitalize every sentence start.
  s = s.replace(/(^|[.?!]\s+)([a-z])/g, (_m, pre: string, ch: string) => pre + ch.toUpperCase());
  return s;
}


export function templateDraft(f: FollowUp, senderFirstName: string, now: Date = new Date()): { subject: string; body: string } {
  // A raw transcript can't be turned into prose by a rewrite rule. Without
  // Claude, fall back to Trellus's summary, which is already prose.
  // Never the summary. Without Claude a transcript can't be drafted, so the
  // panel stops before it gets here; only pasted notes reach this.
  const src = draftBasis(f) === "transcript" ? "" : draftSource(f);
  const product = PRODUCT_SUBJECTS.find(([re]) => re.test(src));
  const subject = `${product ? product[1] : "quick"} follow up`;
  const sentences = stripUserCounts(toSecondPerson(src, f, senderFirstName))
    .split(/(?<=[.?!])\s+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => x.replace(/^you asked for (?:the |our )?company name(?: and location)?,? (?:then |and )?/i, "You "))
    .filter((x) => !/no meeting (?:was|has been) (?:set|scheduled|booked)/i.test(x));
  // CRM bookkeeping and trivia never belong in the email.
  const isNoise = (x: string) => /no meeting (?:was|has been) (?:set|scheduled|booked)|asked for (?:the |our )?company name|asked (?:for )?(?:where|our location)|left (?:a |you a )?voicemail|called \+?\d/i.test(x);
  const isNextStep = (x: string) => /follow[- ]?up|next step|reconnect|send|demo|call back|meeting|schedule|after|check(?:ing)? (?:back|in)|next (?:year|quarter|month|week)|\bq[1-4]\b|email|reach out/i.test(x);
  const isPain = (x: string) => /frustrat|struggl|issue|problem|hard|difficult|slow|manual|limit|can'?t|cannot|unable|lack|pain|challenge|locked|outgrow|improve|replace|legacy|not working|waiting/i.test(x);
  const notStep = sentences.filter((x) => !isNextStep(x) && !/\b(take a look|get back|let (?:me|us) know)\b/i.test(x) && !isNoise(x));
  const overview = notStep.find((x) => !isPain(x)) || notStep[0] || "";
  const pains = notStep.filter((x) => x !== overview && isPain(x)).slice(0, 2).join(" ");
  const steps = sentences.filter((x) => isNextStep(x) || /\b(take a look|get back|let (?:me|us) know)\b/i.test(x)).filter((x) => !isNoise(x)).slice(0, 2).join(" ");
  // Two short paragraphs, 90 words max (Jack). Shed detail until it fits:
  // second pain sentence, then second next-step sentence, then the pains.
  const painList = pains ? pains.split(/(?<=[.?!])\s+/) : [];
  const stepList = steps ? steps.split(/(?<=[.?!])\s+/).filter((x) => !isNoise(x)) : [];
  const build = (pl: string[], sl: string[]) => {
    const p1 = [thanksSentence(callWhenPhrase(f.callAt, now)), overview ? (/^we talked about /i.test(overview) ? `We${overview.slice(2)}` : `We talked about how ${lowerFirst(overview)}`) : "", pl.length ? `It sounded like ${lowerFirst(pl.join(" "))}` : ""].filter(Boolean).join(" ");
    const stepText = sl.join(" ");
    // They own the next step ("you'll call back"): don't push, make it easy.
    const theyOwn = /\byou(?:'d| would| will|'ll| said you'd)?\b.*\b(call (?:me )?back|get back|reach out|let (?:me|us) know|take a look)/i.test(stepText);
    const ours = /\b(I'll|I will|we'll|we will)\b/i.test(stepText);
    const dated = /\b(mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d|\bnext (week|month|quarter|year)\b|\bq[1-4]\b|\b\d{1,2}\/\d{1,2}\b|\b(?:after|once) (?:your|the|our)\b/i.test(stepText);
    const p2 = [
      sl.length
        ? `For next steps, ${lowerFirst(stepText)}${ours ? "" : theyOwn ? " Feel free to reply here or call me whenever it makes sense." : " I'll follow up on our end."}`
        : `For next steps, I'll check in with our team on my end. Feel free to reply here with any questions.`,
      dated ? CLOSE_OUT_LINE : "",
    ].filter(Boolean).join(" ");
    return stripDashes([greetingLine(f.firstName), p1, p2, senderFirstName || ""].filter(Boolean).join("\n\n"));
  };
  const attempts: [string[], string[]][] = [
    [painList, stepList], [painList.slice(0, 1), stepList], [painList.slice(0, 1), stepList.slice(0, 1)], [[], stepList.slice(0, 1)],
  ];
  let body = build(painList, stepList);
  const maxW = maxWordsFor(f.draftLength);
  for (const [pl, sl] of attempts) { body = build(pl, sl); if (wordCount(body) <= maxW) break; }
  return { subject: stripDashes(subject), body };
}

function lowerFirst(s: string): string {
  if (/^(I|I'm|I'll)\b/.test(s)) return s;
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

export async function loadFollowUps(): Promise<FollowUp[]> {
  return loadRows<FollowUp>();
}

// What is stored for a row. The transcript is capped at what a draft ever
// reads (MAX_TRANSCRIPT_CHARS), so one long call can't fill the private
// store. The row in memory keeps the full text for this page load.
export function storedFollowUp(f: FollowUp): FollowUp {
  const t = f.trellusTranscript;
  if (!t || t.length <= MAX_TRANSCRIPT_CHARS) return f;
  return { ...f, trellusTranscript: t.trim().slice(0, MAX_TRANSCRIPT_CHARS) };
}

export async function saveFollowUp(f: FollowUp): Promise<void> {
  await saveRow(storedFollowUp(f));
}

// Undo a Sent or Skip: back to owed (or drafted, when a draft exists).
export function unmarkSent(r: FollowUp): FollowUp {
  return { ...r, status: r.draftBody ? "drafted" : "new", sentAt: undefined, sentSubject: undefined, sentVia: undefined, sentWebLink: undefined, sentSummary: undefined };
}

// The call's disposition as shown on a card. A pasted Trellus link has no
// Apollo disposition, so Trellus's own is used once the call is read.
export function dispositionOf(r: FollowUp): string {
  if (r.quick) return r.trellusDisposition ? `${r.trellusDisposition} (Trellus)` : "Trellus link";
  return r.outcomeLabel || "No disposition";
}

// Put a pasted Trellus link on a call. A different call clears the
// transcript read from the old one, so the next draft reads the new call.
export function setTrellusLink(r: FollowUp, url: string): FollowUp {
  const link = url.trim();
  if (link === (r.trellusUrl || "")) return r;
  return {
    ...r,
    trellusUrl: link || null,
    trellusUrlManual: link || undefined,
    trellusTranscript: undefined,
    trellusDisposition: undefined,
    trellusDispositionSource: undefined,
    trellusTalkSeconds: undefined,
    trellusFetchedAt: undefined,
  };
}

// Every email the team sent this person, newest first per source:
// Outlook (the rep's own mailbox) and Apollo (sequence emails).
export function lastEmailsBySource(r: FollowUp): { outlook: PastEmail | null; apollo: PastEmail | null; outlookCount: number; apolloCount: number } {
  const all = r.emailHistory?.emails || [];
  const o = all.filter((e) => e.source === "outlook");
  const a = all.filter((e) => e.source === "apollo");
  return { outlook: o[0] || null, apollo: a[0] || null, outlookCount: o.length, apolloCount: a.length };
}

/* ------------------------------------------------------------------ */
/* When the follow-up is due                                           */
/* ------------------------------------------------------------------ */

const pad2 = (n: number) => String(n).padStart(2, "0");
export const localDateKey = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export const localTimeKey = (d: Date) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

// The default promise: one hour after the call ended, the same day. The end
// is the start plus the talk time when Trellus gave it. Never later than the
// end of the call's own day (Jack: "by end of day within the hour of
// concluding the call").
export function defaultFollowUpDue(r: FollowUp): Date | null {
  const start = Date.parse(r.callAt);
  if (!Number.isFinite(start)) return null;
  const end = start + Math.max(0, r.trellusTalkSeconds || 0) * 1000;
  const due = new Date(end + 3600000);
  const eod = new Date(start);
  eod.setHours(23, 59, 0, 0);
  return due > eod ? eod : due;
}

// The follow-up due moment: what the rep set, else the default above.
export function followUpDueOf(r: FollowUp): { at: Date; date: string; time: string; auto: boolean } | null {
  const def = defaultFollowUpDue(r);
  if (!r.followUpBy && !r.followUpByTime) {
    if (!def) return null;
    return { at: def, date: localDateKey(def), time: localTimeKey(def), auto: true };
  }
  const date = r.followUpBy || (def ? localDateKey(def) : "");
  const time = r.followUpByTime || (def ? localTimeKey(def) : "17:00");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const at = new Date(`${date}T${/^\d{2}:\d{2}$/.test(time) ? time : "17:00"}:00`);
  if (isNaN(at.getTime())) return null;
  return { at, date, time, auto: false };
}

// Owed and past the promised moment.
export function followUpOverdue(r: FollowUp, now: Date = new Date()): boolean {
  if (r.status === "sent" || r.status === "skipped") return false;
  const d = followUpDueOf(r);
  return !!d && now.getTime() >= d.at.getTime();
}

// The next follow-up (after one went out) is due today or earlier.
export function nextFollowUpDue(r: FollowUp, now: Date = new Date()): boolean {
  return r.status === "sent" && !!r.nextFollowUpAt && r.nextFollowUpAt <= localDateKey(now);
}

/* ------------------------------------------------------------------ */
/* Next follow-up and key details, read from the call and the emails   */
/* ------------------------------------------------------------------ */

export interface DetailSourceText {
  source: DetailSource;
  at: string; // the moment it was said or sent, for relative dates
  text: string;
}

const MAX_DETAIL_SOURCE_CHARS = 30000;

// What can be read for this row: the call transcript (or notes), the email
// that went out, and their replies since the call.
export function detailSources(r: FollowUp): DetailSourceText[] {
  const out: DetailSourceText[] = [];
  const call = (r.trellusTranscript || "").trim() || draftSource(r);
  if (call) out.push({ source: "call", at: r.callAt, text: call.slice(0, MAX_DETAIL_SOURCE_CHARS) });
  if (r.status === "sent") {
    // The email that went out wins: the Outlook copy (sentSummary) when we
    // have it, the local draft only for a manual Sent with no Outlook copy.
    const outlookCopy = (r.sentSummary || "").trim();
    // The Outlook copy is a search preview cut at 400 characters: when it is cut, the full draft we sent reads better.
    const body = outlookCopy && (outlookCopy.length < 400 || !r.draftBody) ? outlookCopy : r.draftBody;
    const sent = [r.sentSubject || r.draftSubject, body].filter(Boolean).join("\n").trim();
    if (sent) out.push({ source: "sent", at: r.sentAt || r.callAt, text: sent.slice(0, 6000) });
  }
  const callMs = Date.parse(r.callAt);
  for (const e of r.emailHistory?.replies || []) {
    if (Number.isFinite(callMs) && Date.parse(e.at) < callMs) continue;
    const text = [e.subject, e.summary].filter(Boolean).join("\n").trim();
    if (text) out.push({ source: "reply", at: e.at, text: text.slice(0, 6000) });
  }
  return out;
}

// A cheap fingerprint of what the details were read from. A new reply, a
// send or a transcript changes it, so the details are read again.
export function detailsSignature(r: FollowUp): string {
  const parts = detailSources(r).map((s) => `${s.source}:${s.at}:${s.text.length}`);
  return parts.join("|");
}

// Read again only when there is something to read and it changed.
export const needsDetailsRead = (r: FollowUp) => {
  if (r.status === "skipped") return false;
  const sig = detailsSignature(r);
  return !!sig && sig !== r.detailsSig;
};

const dayOf = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "unknown" : `${localDateKey(d)} (${d.toLocaleDateString("en-US", { weekday: "long" })})`;
};

export function buildDetailsPrompt(r: FollowUp, sources: DetailSourceText[]): string {
  const blocks = sources
    .map((s, i) => `<source id="${i + 1}" kind="${s.source}" date="${dayOf(s.at)}">\n${s.text}\n</source>`)
    .join("\n\n");
  return [
    `You are reading a sales follow-up record for ${r.name || "a prospect"}${r.company ? ` at ${r.company}` : ""}.`,
    "Sources: kind=call is the call transcript or notes, kind=sent is the follow-up email we sent, kind=reply is an email they sent us.",
    "",
    "Return JSON only, in this shape:",
    '{"next_follow_up": {"date": "YYYY-MM-DD", "source": "call|sent|reply", "quote": "..."} or null,',
    ' "details": [{"date": "YYYY-MM-DD or null", "what": "...", "source": "call|sent|reply", "quote": "..."}]}',
    "",
    "Rules:",
    "- Use only what a source says outright. Never guess or infer a date or a fact.",
    "- Every quote is copied word for word from that source, 3 to 25 words.",
    "- Resolve relative dates (\"next Tuesday\", \"after the 1st\", \"end of the month\") against that source's date. If a date can't be pinned to one day, use the first day it could mean.",
    "- next_follow_up: the next time we agreed to reach out, or they asked us to. If several sources set one, the newest source wins (reply over sent over call). null if none is stated.",
    "- details: up to 8 items worth remembering: dates (meetings, renewals, contract end, go-live, budget timing, holidays or time off), who decides or who else is involved, what they asked for, current systems or providers, and counts they gave. Skip greetings and small talk.",
    "- what: a short plain label, under 10 words, no dashes.",
    "",
    blocks,
  ].join("\n");
}

const normForMatch = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^a-z0-9']+/g, " ").trim();
const SOURCES: DetailSource[] = ["call", "sent", "reply"];

// Keep only what the sources really say: a quote that isn't found word for
// word in a source of that kind is dropped, with its date.
// `parsed` is false when no JSON object came back at all, so a failed read
// can be told apart from one that found nothing.
export function parseDetails(raw: unknown, sources: DetailSourceText[]): { parsed: boolean; next: { date: string; source: DetailSource; quote: string } | null; details: KeyDetail[] } {
  const obj = (typeof raw === "string" ? safeJson(raw) : raw) as Record<string, unknown> | null;
  const out = { parsed: false, next: null as { date: string; source: DetailSource; quote: string } | null, details: [] as KeyDetail[] };
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
  out.parsed = true;
  // Whole words only, padded with spaces, so "on the 1" never matches
  // inside "on the 15th". At least 3 words, as the prompt asks.
  const textFor = (src: DetailSource) => ` ${sources.filter((s) => s.source === src).map((s) => normForMatch(s.text)).join(" ")} `;
  const verified = (src: unknown, quote: unknown): src is DetailSource => {
    if (typeof quote !== "string" || !SOURCES.includes(src as DetailSource)) return false;
    const q = normForMatch(quote);
    return !!q && q.split(" ").length >= 3 && textFor(src as DetailSource).includes(` ${q} `);
  };
  const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(new Date(`${d}T12:00:00`).getTime());
  const n = obj.next_follow_up as Record<string, unknown> | null | undefined;
  if (n && isDate(n.date) && verified(n.source, n.quote)) out.next = { date: n.date, source: n.source as DetailSource, quote: String(n.quote).trim() };
  const list = Array.isArray(obj.details) ? obj.details : [];
  const seen = new Set<string>();
  for (const d of list as Record<string, unknown>[]) {
    if (!d || typeof d.what !== "string" || !d.what.trim() || !verified(d.source, d.quote)) continue;
    const key = normForMatch(String(d.quote));
    if (seen.has(key)) continue;
    seen.add(key);
    out.details.push({ what: stripDashes(d.what.trim()).slice(0, 80), quote: String(d.quote).trim(), source: d.source as DetailSource, ...(isDate(d.date) ? { date: d.date } : {}) });
    if (out.details.length >= 8) break;
  }
  out.details.sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
  return out;
}

function safeJson(s: string): unknown {
  const m = s.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

// Apply a read. A next follow-up the rep set by hand is never replaced.
// A read that came back empty (no JSON, or every quote failed the check)
// never wipes details already stored, and isn't stamped as read, so it is
// tried again next time.
export function applyDetails(r: FollowUp, read: ReturnType<typeof parseDetails>, sig: string, at: Date = new Date()): FollowUp {
  const keep = !read.parsed || (!read.details.length && !!r.keyDetails?.length);
  const next: FollowUp = keep ? { ...r } : { ...r, keyDetails: read.details, detailsSig: sig, detailsReadAt: at.toISOString() };
  if (r.nextFollowUpSource !== "manual" && read.next && r.status === "sent") {
    next.nextFollowUpAt = read.next.date;
    next.nextFollowUpSource = read.next.source;
    next.nextFollowUpQuote = read.next.quote;
  }
  return next;
}
