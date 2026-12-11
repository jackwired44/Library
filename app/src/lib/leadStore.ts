// Every lead ever scanned, from all three scanners — the Library's source
// of truth.
//
// Per Jack: "we need to make this the source of truth for leads … from raw
// lead to finished lead in this library", and "i will just upload the files
// again then store them going forward fresh library state as theyre
// uploaded".
//
// Deliberately NOT the existing Lead Library (lib/library.ts). That one
// files Strong Signal rows only, from the Main Scanner only, organised into
// up-to-3 files per month — a curated export shelf. This is the flat record
// of everything scanned, every tier, all three scanners, which is a
// different job. Neither replaces the other.
import { STORE_LEADS, dbGetAll, dbBulkPut, dbBulkDelete, dbDelete } from "./db";
import type { LeadStanding } from "./leadStanding";
import type { M365Topic } from "./detection";
import type { SequencePlan } from "./sequenceRouting";
import type { StatusOverride } from "./leadStatus";
import { extractNoteDates, mergeNoteDates, type NoteDate } from "./noteDates";

/** Which scanner produced the row. The three engines stay separate, so a
 *  lead carries where it came from rather than being normalised into one
 *  shape that would lose each scanner's own vocabulary. */
export type LeadSource = "main" | "smc" | "csp";

export const LEAD_SOURCE_META: Record<LeadSource, { label: string; short: string }> = {
  main: { label: "Main Scanner", short: "Main" },
  smc: { label: "Custom Scanner", short: "Custom" },
  csp: { label: "CSP Scanner", short: "CSP" },
};

/**
 * What Apollo says about this person right now.
 *
 * Written ONLY by a sync, never by a scan, and always replaced wholesale
 * rather than merged — it is a snapshot of live external state, so a
 * re-sync must be able to clear a sequence that ended, not just add new
 * ones. `syncedAt` is what makes staleness visible; a view that shows this
 * without showing its age is lying by omission.
 */
export interface ApolloLeadState {
  syncedAt: string;
  /** Every sequence this contact is in, with where it stands. A contact
   *  can hold several at once — one real contact is `finished` in one
   *  sequence and `active` in another, which a single flag would hide. */
  sequences: ApolloSequenceState[];
  /** Calls are AGGREGATED, not listed. Per Jack: "most people i call 5-20
   *  times each that doesnt matter … but it does for context of how many
   *  per person." 29,026 of 35,513 real calls are No Answer, so a per-call
   *  list is fourteen identical rows per lead carrying no extra meaning. */
  callCount: number;
  /** Emails Apollo sent this contact. Optional: older sync files carried
   *  calls only, and a missing count must read as unknown, not zero. */
  emailCount?: number;
  /** What happened to those emails, from a live check (one email search per
   *  sequence the contact is in). Absent when not read. */
  emailStats?: { sent: number; opened: number; replied: number; bounced: number };
  /** Outcome name -> how many times, e.g. {"No Answer": 14, "Left Voicemail": 2}. */
  outcomes: Record<string, number>;
  lastOutcome: string;
  lastCallAt: string;
  /** Every call, dated, newest first — the disposition history. Optional:
   *  a sync file that carries only totals still loads, it just has no
   *  timeline to show. */
  history?: CallEvent[];
  /** Every sequence task Apollo holds for this contact, dated, newest
   *  first. Per Jack: "see when a lead is added and when a task is
   *  completed in a sequence". Optional: older sync files have none. */
  tasks?: TaskEvent[];
  /** Set when this record came from a live Apollo lookup rather than a
   *  sync file. A live lookup reads sequences, not calls. Per Jack ("no
   *  calls or downloads") it changes neither the call numbers nor what a
   *  download leaves out — see buildRosterIndex and AllLeads' exportBlocked. */
  live?: {
    owner?: string; lastActivityAt?: string; uploadedAt?: string;
    /** Apollo's own read of this lead's email, from the live check (free):
     *  email_status ("verified", "unavailable"…), whether the domain is a
     *  catch-all, and Apollo's catch-all verdict ("allow" = it will send).
     *  See lib/deliverability.ts. */
    emailStatus?: string; catchAll?: boolean; catchAllVerdict?: string; freeDomain?: boolean;
    /** Apollo's id for this contact's company (free, from the live check).
     *  What the website-visit check looks a company up by. */
    orgId?: string;
  };
  callsUnknown?: boolean;
}

/** One sequence enrolment. The two dates are optional because a sync that
 *  only names sequences has neither, and a missing date must read as
 *  unknown rather than as some default. */
export interface ApolloSequenceState {
  name: string;
  status: string;
  step: number | null;
  /** When the contact entered the sequence. Read from the due date of its
   *  FIRST task there: Apollo's task rows carry no enrolment stamp, and a
   *  step-1 task is due the day the contact is added (wait 0). */
  addedAt?: string;
  /** The due date of the newest completed task in this sequence. */
  lastDoneAt?: string;
  /** Live check only (lib/apolloLive.ts checkLeadsInApollo): how many steps
   *  the sequence has, when it finished, and Apollo's own reason it ended
   *  ("talked on phone", "replied" …) — quoted, never interpreted. */
  steps?: number;
  finishedAt?: string;
  reason?: string;
}

/** One Apollo task. `at` is the task's DUE date — Apollo's task search
 *  returns no completion timestamp, so a completed task is dated by when it
 *  was due, which is when it is normally worked. Never presented as more. */
export interface TaskEvent {
  at: string;
  type: string;
  status: string;
  sequence?: string;
  step?: number | null;
}

export interface CallEvent {
  at: string;
  outcome: string;
  /** Who dialled, from a live check. */
  by?: string;
  sequence?: string;
  step?: number | null;
}

export interface StoredLead {
  /** Not a fit, and why — see LeadInput.notFit. The lead is kept (as a Bad
   *  Lead) rather than discarded. Per Jack: "i dont want to miss any". */
  notFit?: string;
  /** A grade a person set by hand — see moveGrade. While present, `tier`
   *  IS this grade, and no re-upload, note refresh or requalify changes it;
   *  the scanner's own latest verdict is kept in `was`. */
  gradeOverride?: GradeOverride;
  /** Which Dynamics tab a Dynamics lead falls under (Business Central / ERP,
   *  Sales / CRM, Everything else), from the scan. Absent on non-Dynamics
   *  leads and on leads stored before it was kept; All leads then reads it
   *  off the note with the same rule (dynamicsTabOfText). */
  dynamicsView?: "bc" | "sales" | "power" | "other";
  /** Which M365 / Azure sub-category an M365 lead falls under (Azure &
   *  migrations, Licensing, Copilot, Security & device management), from the
   *  scan — the same four the Main Scanner's View row offers. Absent on
   *  non-M365 leads, on leads stored before 2026-12-07, and on an M365 lead
   *  whose row talks about none of the four; All leads then reads it off the
   *  note with the same rule (m365TopicOfText).
   *
   *  "none" is a real answer, not an absent one: the row WAS read and matched
   *  none of the four. Absent means the lead was filed before this existed.
   *  Keeping those apart matters — a note is derived and lossy, so a lead
   *  that genuinely matches none must never be re-guessed from its note. */
  m365View?: M365Topic | "none";
  /** Match key: the email, else first-name + company. See leadKeyOf. */
  key: string;
  source: LeadSource;
  company: string;
  contact: string;
  title: string;
  email: string;
  phone: string;
  mobilePhone: string;
  /** The scanner's own product line / category wording, not normalised. */
  productArea: string;
  /** The scanner's own tier wording — "Strong Signal", "High priority", … */
  tier: string;
  /** The matched snippet / call brief the scanner wrote. */
  notes: string;
  score: number | null;
  firstSeenAt: string;
  lastSeenAt: string;
  sourceFiles: string[];
  timesSeen: number;
  /** Absent until a sync runs. Per Jack, nothing is written here before he
   *  uploads: "dont upload or update those numbers here or what sequence a
   *  lead is assigned to til i upload the files going forward." */
  apollo?: ApolloLeadState;
  /** The Apollo sequence this lead is headed for, and whether it has gone
   *  out in an export yet. Absent until a routing rule or a person sets
   *  it. Carried through every re-upload by mergeLeads' `...prev`, and
   *  never overwritten by a rule — see lib/sequenceRouting.ts. */
  plan?: SequencePlan;
  /** When a live Apollo lookup last checked this lead — set whether or not
   *  Apollo had them, so "not in Apollo" is a checked fact, not a gap. */
  apolloCheckedAt?: string;
  /** The recycle queue — see lib/recycle.ts. Only the download is stored;
   *  every other stage is derived from the Apollo call history. */
  recycle?: { downloadedAt: string };
  /** A person's hand-set status. Wins over the derived one until cleared;
   *  absent means "let the evidence decide" — see lib/leadStatus.ts. */
  statusOverride?: StatusOverride;
  /** When the lead arrived, by the file's OWN date (an "as pulled on" or a
   *  received/created column) — the earliest across every file it came in.
   *  Absent when no file stated one; then the upload date is all we know,
   *  and the views say so rather than presenting it as the received date. */
  receivedOn?: string;
  /** Each CSV this lead has appeared in, with when that file was uploaded.
   *  `sourceFiles` is the plain list; this adds the date per file. */
  fileSeen?: { file: string; at: string }[];
  /** Dates the notes MENTION — renewals, timelines, meetings — extracted
   *  from the raw note at upload. Small on purpose: the raw text itself
   *  lives in its own store (lib/rawNotes.ts). */
  noteDates?: NoteDate[];
  /** Did this lead's company visit wiredcio.com? From Apollo's per-company
   *  website-visitor report (lib/webVisits.ts). Absent = never checked. */
  webVisits?: WebVisits;
  /** Have we already spoken with this person, or anyone at their company?
   *  Per Jack 2026-12-11, read from Echo, Outlook, Switchboard and PSA.
   *  Absent = never checked. It NEVER changes the grade, the product line
   *  or whether the lead downloads — see lib/leadStanding.ts. */
  standing?: LeadStanding;
}

export interface WebVisits {
  checkedAt: string;
  /** The tracked domain checked, e.g. "wiredcio.com". */
  domain: string;
  visited: boolean;
  visits?: number;
  uniqueVisitors?: number;
  pages?: string[];
  /** The window checked, YYYY-MM-DD. */
  from: string;
  to: string;
}

/* ------------------------------------------------------------ match key */

const LEGAL_SUFFIX_RE =
  /\b(inc|llc|l\.?l\.?c|ltd|limited|corp|corporation|co|company|plc|gmbh|sa|sas|bv|pty)\b/g;

/** Company names normalise through the same legal-suffix stripping the
 *  blocklist already uses, so "LCF Systems, Inc." and "LCF SYSTEMS" agree. */
export function normCompany(s: unknown): string {
  return String(s || "")
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .replace(LEGAL_SUFFIX_RE, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function normEmail(s: unknown): string {
  return String(s || "").trim().toLowerCase();
}

/**
 * The identity of a lead, for matching across uploads AND against Apollo.
 *
 * Email first: measured at 99.3% coverage across the real 7,709-row CSP
 * file, and unique.
 *
 * Fallback is FIRST name + company, not full name — measured, not
 * preferred. A real row scanned as `contact: "Josh Lewis"` became
 * `name: "Josh"` in Apollo, with the last name dropped, so a full-name key
 * misses it silently. First-name+company collides on 26 of 7,680 real keys
 * (0.34%), which is the price of matching at all.
 *
 * Returns "" when there is neither an email nor a name+company — such a row
 * cannot be keyed and is not stored, the same rule the Scanner's own
 * duplicate check and Contacts' merge already follow.
 */
export function leadKeyOf(email: unknown, contact: unknown, company: unknown, phone?: unknown): string {
  const e = normEmail(email);
  if (e.includes("@")) return `e:${e}`;
  const first = String(contact || "").trim().toLowerCase().split(/\s+/)[0] || "";
  const c = normCompany(company);
  if (first && c) return `n:${first}|${c}`;
  // Per Jack: "i dont want to miss any". A row with no email and no company
  // used to be dropped as unkeyable. It is kept on what it does carry: a
  // phone number, else a full (two-word) name. A row with none of those
  // names nobody and has nothing to keep.
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length >= 7) return `p:${digits.slice(-10)}`;
  const full = String(contact || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (full.includes(" ")) return `x:${full}${c ? `|${c}` : ""}`;
  return "";
}

/** The key a lead input is stored under. Use this, never leadKeyOf
 *  directly, anywhere an input is keyed — so the phone fallback matches. */
export function leadKeyOfInput(i: { email?: unknown; contact?: unknown; company?: unknown; phone?: unknown; mobilePhone?: unknown }): string {
  return leadKeyOf(i.email, i.contact, i.company, i.phone || i.mobilePhone);
}

/* -------------------------------------------------------------- merging */

/** A lead as a scanner hands it over, before it is keyed or merged. */
export type LeadInput = Omit<
  StoredLead,
  "key" | "firstSeenAt" | "lastSeenAt" | "sourceFiles" | "timesSeen" | "apollo" | "plan" | "statusOverride" | "fileSeen" | "noteDates" | "apolloCheckedAt" | "recycle" | "webVisits" | "standing"
> & {
  sourceFile: string;
  /** The note exactly as the CSV had it, before any scanner summarised it.
   *  Feeds the raw-note store and the note-date extraction; never stored on
   *  the lead itself. */
  rawNotes?: string;
  /** The rest of the CSV row as it arrived — goes to the raw store, never
   *  onto the lead record. */
  rawFields?: Record<string, string>;
  /** A grade moved by hand in the scanner before Save. Stored as a hand
   *  grade (moveGrade), so later automatic re-grades keep it. */
  handGrade?: HandGrade;
};

/** Keep an existing non-empty value; a later, sparser upload must never
 *  blank a field an earlier one filled in. Same rule as Contacts' merge. */
function fillBlank(existing: string, incoming: string): string {
  return String(existing || "").trim() ? existing : incoming;
}

/* ---------------------------------------------------------------- notes */

/**
 * Combining notes across uploads, per Jack: "i just want to combine the
 * notes not override with just the new one."
 *
 * Measured on his real files: of 648 people seen in more than one upload,
 * 635 carry DIFFERENT notes and only ONE is a pure subset of another. So
 * overwriting destroyed real intelligence 634 times out of 635 — the same
 * person arrives from the Main scanner with a seat count and from the CSP
 * scanner with a renewal date and billing term, and those are two reasons
 * to call, not two versions of one fact.
 *
 * Naive concatenation measured badly though: median 275 chars against 99
 * today, p90 417, one case at 50,010, and 80 notes printing the same
 * closing question twice. The CSP note is capped at 30 words precisely
 * because "our rep is just calling the lead and talking they dont need
 * super detailed specifics". So the combine is deliberate about three
 * things rather than a join:
 *
 *   1. The generated "Ask ..." / "and where the pain is" tail is
 *      scaffolding, not information about the lead, and it is identical
 *      across scans of the same product area. It is kept on the NEWEST
 *      note only and stripped from the older ones.
 *   2. A note already present is not added again, so re-uploading the
 *      same file is a no-op rather than unbounded growth. A note wholly
 *      contained in one already there is likewise skipped.
 *   3. A hard character cap, oldest segments dropped first, so one
 *      pathological row cannot grow without limit.
 */
export const NOTE_SEP = "\n";
/** The generated question a brief ends on. Everything from "Ask " to the
 *  end, which is exactly how buildCallBrief and the CSP note compose it. */
// Capital "Ask" at the start of a sentence only: with /i it also cut a
// customer's own "wants to ask how much 40 E3 seats cost" in half.
const ASK_TAIL_RE = /(?:^|(?<=[.!?:)"'\u2026\u25B2\u25B8\u25BC\u2715]))\s*Ask (?:if|how|what|who)\b.*$/s;
/** A date marker this function wrote, so an existing combined note can be
 *  split back into its segments. */
const SEGMENT_RE = /^(\d{4}-\d{2}-\d{2}) · /;
export const NOTE_COMBINED_MAX = 600;

function stripAsk(s: string): string {
  return s.replace(ASK_TAIL_RE, "").trim();
}

/** The body of a note, for deciding whether we already hold it. */
function noteBody(s: string): string {
  // The score/mark head is metadata the engine adds, not what the note
  // SAYS: per Jack (11/22) the same note arriving on two files must merge
  // as one, and on his November files 2 leads stacked notes whose only
  // difference was the score in that head. Stripped before comparing, so
  // "(64) \u25B2 Azure Document Intelligence." and "(70) \u25B2 Azure Document
  // Intelligence." are one note. Trailing punctuation goes too.
  return stripAsk(String(s || "").replace(SEGMENT_RE, "").replace(HEAD_RE, ""))
    .toLowerCase().replace(/\s+/g, " ").replace(/[.\s\u2026]+$/, "").trim();
}
const HEAD_RE = /^\s*(?:\(\d{1,3}\)\s*)?[\u25B2\u25B8\u25BC\u2715]?\s*/;

/** Split a stored combined note back into its dated segments, newest
 *  first. A note written before combining existed has no date marker and
 *  comes back as one undated segment, which is correct — we genuinely do
 *  not know when it was written. */
export function noteSegments(combined: string): { date: string; text: string }[] {
  const lines = String(combined || "").split(NOTE_SEP).map((l) => l.trim()).filter(Boolean);
  return lines.map((l) => {
    const m = l.match(SEGMENT_RE);
    return m ? { date: m[1], text: l.slice(m[0].length) } : { date: "", text: l };
  });
}

/**
 * Add `incoming` to `prevCombined`, newest first. Returns the combined
 * note, unchanged when there is nothing new to add.
 *
 * `when` is an ISO timestamp; only its date is kept, because two uploads
 * on the same day are the same sitting as far as a rep is concerned.
 */
export function combineNotes(prevCombined: string, incoming: string, when: string): string {
  const fresh = String(incoming || "").trim();
  const prev = String(prevCombined || "").trim();
  if (!fresh) return prev;
  // A lead's FIRST note is dated too. Returning it bare left the oldest
  // line of every timeline undated, which reads as "we don't know when
  // this was written" when in fact we do.
  if (!prev) return `${when.slice(0, 10)} · ${fresh}`;

  const day = when.slice(0, 10);
  // Per Jack (11/22): the same person came in twice, once with a real ask
  // and once with a thin row, and the "no signal" line stacked ON TOP of
  // the real note — on his two November files that left 11 leads reading
  // "no signal" with the reason to call demoted behind it, one of them
  // graded High. A no-signal line says only that THIS row carried nothing,
  // which the lead's own file list already records, so it never outranks a
  // real note and is dropped whenever one exists. A lead whose notes are
  // all no-signal keeps them: nothing better exists.
  const freshNs = isNoSignalLine(fresh);
  if (freshNs && noteSegments(prev).some((s) => !isNoSignalLine(s.text))) return prev;
  const segs = noteSegments(prev).filter((s) => freshNs || !isNoSignalLine(s.text));
  const freshBody = noteBody(fresh);
  // Per Jack (11/22): "if the same note is on each upload from two
  // different csv files for the same person just merge it as one ... only
  // if there are different notes" do they stack. Already holding this note,
  // or holding a fuller version of it, means there is nothing new to say.
  if (!freshBody || segs.some((s) => { const b = noteBody(s.text); return b === freshBody || b.includes(freshBody); })) {
    if (segs.length === noteSegments(prev).length) return prev;
    return segs.map((s) => (s.date ? `${s.date} · ${s.text}` : s.text)).join(NOTE_SEP);
  }
  // The other direction: this note says everything an older one did and
  // more (a re-scan that picked up a timeline, say). That is the SAME note
  // grown, not a second one — the older, thinner copy is replaced.
  const kept = segs.filter((s) => { const b = noteBody(s.text); return !b || !freshBody.includes(b); });

  // The newest keeps its ask; everything older loses the scaffolding, and
  // an older segment that becomes empty once stripped is dropped.
  const older = kept;

  // Per Jack (12/4): "make sure previous notes go into effect to build off
  // the oldest file we have back in the 40s from titles". `when` is the
  // FILE's own date now (see mergeLeads), not the moment of upload — so
  // back-filling the old archive drops each note where it belongs in the
  // timeline instead of on top of a newer one. Which means the incoming
  // note is NO LONGER necessarily the newest, so the order is decided by
  // date rather than assumed, and the ask is kept by whichever segment is
  // actually current.
  const all = [{ date: day, text: fresh }, ...older];
  // An undated segment (written before segments carried dates) sorts
  // oldest: we genuinely do not know when it was written, and treating it
  // as current would demote a note we DO have a date for. Sort is stable,
  // so on the same day the incoming note stays newest — two uploads on one
  // day are the same sitting.
  all.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const out = all
    .map((s, i) => {
      // The current note keeps its ask; everything older loses the
      // scaffolding, and a segment that empties out once stripped is gone.
      const body = i === 0 ? s.text : stripAsk(s.text);
      if (!body) return null;
      return s.date ? `${s.date} · ${body}` : body;
    })
    .filter((x): x is string => x !== null);
  // Cap by dropping the OLDEST first — the newest note is the one a rep
  // reads, so it must never be the part that gets cut.
  while (out.length > 1 && out.join(NOTE_SEP).length > NOTE_COMBINED_MAX) out.pop();
  return out.join(NOTE_SEP);
}

/** The single line to show in a table: the newest note, without its date
 *  marker. The full combined text goes on hover / in the detail view. */
export function newestNote(combined: string): string {
  return noteSegments(combined)[0]?.text || "";
}

/** The scanned line a row with no signal gets (Main, and Custom/CSP). */
const NO_SIGNAL_LINE_RE = /^\s*(?:\(\d{1,3}\)\s*)?\u25BC\s*(?:No Dynamics, M365, Azure or licensing signal|Nothing in the note qualified)/;
export function isNoSignalLine(text: string): boolean {
  return NO_SIGNAL_LINE_RE.test(String(text || ""));
}

/** Drop every no-signal line from a lead that also holds a real note
 *  (stacked before combineNotes knew better). */
export function dropSameDayNoSignal(combined: string): string {
  const segs = noteSegments(combined);
  if (!segs.some((s) => !isNoSignalLine(s.text))) return combined;
  const kept = segs.filter((s) => !isNoSignalLine(s.text));
  if (kept.length === segs.length) return combined;
  return kept.map((s) => (s.date ? `${s.date} · ${s.text}` : s.text)).join(NOTE_SEP);
}

const MARK_GRADE: Record<string, string> = { "\u25B2": "Strong Signal", "\u25B8": "Needs Review", "\u25BC": "Needs Review", "\u2715": "Bad Lead" };
const PREV_NOTE_MAX = 130;

/**
 * Per Jack (11/22): "state previous note on lead". One line, read from the
 * earlier scanned note — never the raw note — so a rep, and Apollo after an
 * import that overwrites (or keeps) the contact's note, sees where the lead
 * stood before: "Previous note (10/19, Needs Review): Wants Microsoft 365
 * E3 for 40 users."
 */
export function previousNoteLine(seg: { date: string; text: string } | undefined): string {
  if (!seg) return "";
  const raw = String(seg.text || "").trim();
  // Per Jack, 11/23: "Previous note (11/16, Needs Review): no Dynamics,
  // M365, Azure or licensing signal. this isnt necesary". A previous note
  // saying nothing was found carries no information worth a line.
  if (isNoSignalLine(raw)) return "";
  const mark = raw.match(/^(?:\(\d{1,3}\)\s*)?([\u25B2\u25B8\u25BC\u2715])/);
  let body = stripAsk(raw.replace(/^(?:\(\d{1,3}\)\s*)?[\u25B2\u25B8\u25BC\u2715\u2605\u2691\u25C6]?\s*/, ""))
    .replace(/\s*Previous note \([^)]*\):.*$/s, "")
    .replace(/\s+/g, " ").trim();
  if (!body) return "";
  const clipped = /\u2026\s*$/.test(body);
  body = body.replace(/[\s\u2026.]+$/, "");
  if (body.length <= PREV_NOTE_MAX) body = `${body}${clipped ? "\u2026" : "."}`;
  else {
    const cut = body.slice(0, PREV_NOTE_MAX);
    body = `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 60)).replace(/[,;:\s-]+$/, "")}\u2026`;
  }
  const d = /^\d{4}-\d{2}-\d{2}$/.test(seg.date) ? `${Number(seg.date.slice(5, 7))}/${Number(seg.date.slice(8, 10))}` : "";
  const grade = mark ? MARK_GRADE[mark[1]] : "";
  const head = [d, grade].filter(Boolean).join(", ");
  return `Previous note${head ? ` (${head})` : ""}: ${body}`;
}

/** The note a download or table shows for a stored lead: the newest note,
 *  then one line stating the note before it (when there is one). */
export function noteWithPrevious(combined: string): string {
  const segs = noteSegments(combined);
  const newest = segs[0]?.text || "";
  const prev = previousNoteLine(segs[1]);
  return prev ? `${newest} ${prev}`.trim() : newest;
}

/** For a fresh scan of someone already stored: the line stating their
 *  stored note, skipping a stored note that says the same as this scan. */
export function previousNoteForScan(storedCombined: string, currentNote: string): string {
  const cur = noteBody(currentNote);
  const seg = noteSegments(storedCombined).find((s) => noteBody(s.text) !== cur && !(cur && noteBody(s.text).includes(cur)));
  return previousNoteLine(seg);
}

/**
 * Merge freshly scanned leads into what is already stored.
 *
 * Pure — takes the current leads and returns the full next state plus what
 * changed, so the caller decides when to persist and nothing here reaches
 * for IndexedDB mid-merge.
 *
 * Re-scanning the same person UPDATES their scan-derived verdict (tier,
 * score, product area) rather than fill-blanking it: a re-upload is a
 * fresh read of that lead by the current rules, and the newer verdict is
 * the right one. Contact details still fill-blank, because a sparser
 * export dropping someone's phone number is not evidence they lost it.
 *
 * NOTES ARE THE EXCEPTION — they COMBINE rather than replace. Per Jack: "i
 * just want to combine the notes not override with just the new one." See
 * combineNotes for the measurement behind that and how the combine avoids
 * becoming a wall of text.
 *
 * `apollo` is never touched here — only a sync writes that.
 */
/** The earlier of two ISO dates, ignoring blanks. */
function earliest(a?: string, b?: string | null): string | undefined {
  if (!a) return b || undefined;
  if (!b) return a;
  return b < a ? b : a;
}

/** Dates mentioned in this input's notes. Relative wording is resolved
 *  against when the lead was received, else the upload — "next quarter"
 *  means the quarter after the note was written, not after today. */
function datesIn(inc: LeadInput, now: string): NoteDate[] {
  const text = inc.rawNotes || inc.notes;
  if (!text) return [];
  const anchor = new Date(inc.receivedOn || now);
  return extractNoteDates(text, Number.isNaN(anchor.getTime()) ? new Date(now) : anchor);
}

/** The word a row the Main Scanner's engine skipped is filed under. Not a
 *  verdict — such a row was never scored — so it must never replace one. */
export const NO_SIGNAL_TIER = "No signal";

/** Whether an incoming tier may replace the one on file. Newest scan wins,
 *  EXCEPT that "No signal" never overwrites a real verdict: the same person
 *  in two files, one with buying language and one without, is the lead the
 *  first file said they were. Measured on six real Main files, 148 of 1,784
 *  scored leads (8%) were being demoted to "No signal" this way, purely by
 *  which file happened to be read last. An empty tier never replaces
 *  anything either (a duplicate row filed only for its file attribution). */
function nextTier(prev: string, inc: string): string {
  if (!inc) return prev;
  if (inc === NO_SIGNAL_TIER && prev && prev !== NO_SIGNAL_TIER) return prev;
  return inc;
}

export function mergeLeads(
  existing: StoredLead[],
  incoming: LeadInput[],
  now = new Date().toISOString(),
): { leads: StoredLead[]; changed: StoredLead[]; added: number; updated: number; skipped: number } {
  const byKey = new Map<string, StoredLead>();
  for (const l of existing) byKey.set(l.key, l);

  const changed = new Map<string, StoredLead>();
  let added = 0, updated = 0, skipped = 0;

  for (const inc of incoming) {
    const key = leadKeyOfInput(inc);
    if (!key) { skipped++; continue; }
    const prev = byKey.get(key);
    if (!prev) {
      const lead: StoredLead = {
        key,
        source: inc.source,
        company: inc.company,
        contact: inc.contact,
        title: inc.title,
        email: inc.email,
        phone: inc.phone,
        mobilePhone: inc.mobilePhone,
        productArea: inc.productArea,
        tier: inc.tier,
        notes: combineNotes("", inc.notes, inc.receivedOn || now),
        score: inc.score,
        firstSeenAt: now,
        lastSeenAt: now,
        sourceFiles: inc.sourceFile ? [inc.sourceFile] : [],
        timesSeen: 1,
        ...(inc.receivedOn ? { receivedOn: inc.receivedOn } : {}),
        fileSeen: inc.sourceFile ? [{ file: inc.sourceFile, at: now }] : [],
        noteDates: datesIn(inc, now),
        ...(inc.notFit ? { notFit: inc.notFit } : {}),
        ...(inc.dynamicsView ? { dynamicsView: inc.dynamicsView } : {}),
        ...(inc.m365View ? { m365View: inc.m365View } : {}),
      };
      const placed = inc.handGrade ? moveGrade(lead, inc.handGrade, now, "Moved in the Main Scanner") : lead;
      byKey.set(key, placed);
      changed.set(key, placed);
      added++;
      continue;
    }
    // A grade moved by hand survives the re-scan (keepHandGrade).
    const lead: StoredLead = keepHandGrade(prev, {
      ...prev,
      // Contact details: additive.
      company: fillBlank(prev.company, inc.company),
      contact: fillBlank(prev.contact, inc.contact),
      title: fillBlank(prev.title, inc.title),
      email: fillBlank(prev.email, inc.email),
      phone: fillBlank(prev.phone, inc.phone),
      mobilePhone: fillBlank(prev.mobilePhone, inc.mobilePhone),
      // Scan verdict: the newest scan wins.
      source: inc.source,
      productArea: inc.productArea || prev.productArea,
      ...(inc.dynamicsView ? { dynamicsView: inc.dynamicsView } : inc.productArea && inc.productArea !== prev.productArea ? { dynamicsView: undefined } : {}),
      ...(inc.m365View ? { m365View: inc.m365View } : inc.productArea && inc.productArea !== prev.productArea ? { m365View: undefined } : {}),
      tier: nextTier(prev.tier, inc.tier),
      // The one scan-derived field that accumulates rather than replaces.
      notes: combineNotes(prev.notes, inc.notes, inc.receivedOn || now),
      score: inc.score ?? prev.score,
      lastSeenAt: now,
      sourceFiles: inc.sourceFile && !prev.sourceFiles.includes(inc.sourceFile)
        ? [...prev.sourceFiles, inc.sourceFile]
        : prev.sourceFiles,
      // Counted per FILE, not per upload. Per Jack: "if i reupload the same
      // csv i dont want the contact to consider it added more than once".
      timesSeen: inc.sourceFile && prev.sourceFiles.includes(inc.sourceFile) ? prev.timesSeen : prev.timesSeen + 1,
      // The EARLIEST stated receipt across every file wins: that is when
      // the lead first arrived, and a later re-export restates it later.
      ...(earliest(prev.receivedOn, inc.receivedOn) ? { receivedOn: earliest(prev.receivedOn, inc.receivedOn) } : {}),
      fileSeen: inc.sourceFile && !(prev.fileSeen ?? []).some((f) => f.file === inc.sourceFile)
        ? [...(prev.fileSeen ?? []), { file: inc.sourceFile, at: now }]
        : prev.fileSeen ?? [],
      noteDates: mergeNoteDates(prev.noteDates, datesIn(inc, now)),
      ...(inc.notFit ? { notFit: inc.notFit } : {}),
    });
    const placed = inc.handGrade ? moveGrade(lead, inc.handGrade, now, "Moved in the Main Scanner") : lead;
    byKey.set(key, placed);
    changed.set(key, placed);
    updated++;
  }

  return {
    leads: [...byKey.values()],
    changed: [...changed.values()],
    added, updated, skipped,
  };
}

/* ------------------------------------------------- grade moved by hand */

/**
 * Per Jack: "in all leads i want to be able to move needs review to strong
 * signal or bad lead" — "needs review has strong leads". Any grade can be
 * moved to any of the three, and the move sticks: `tier` becomes the hand
 * grade, and every automatic re-grade afterwards (a re-upload, the note
 * refresh, requalifying against company data) only updates `was`, the
 * scanner's own verdict, which "Back to scanner's grade" restores.
 */
export type HandGrade = "Strong Signal" | "Needs Review" | "Bad Lead";
export const HAND_GRADES: HandGrade[] = ["Strong Signal", "Needs Review", "Bad Lead"];

export interface GradeOverride {
  grade: HandGrade;
  /** When it was moved. */
  at: string;
  /** The scanner's own tier wording, kept current by later re-scans. */
  was: string;
  /** The note mark the scanner gave it (▲ ▸ ▼ ✕), restored on undo. */
  wasMark?: string;
  reason?: string;
}

/** Which of the three a scanner tier reads as — the same split as
 *  leadStatus.verdictOf. */
export function gradeOfTier(tier: string): HandGrade {
  if (tier === "Strong Signal" || tier === "High priority") return "Strong Signal";
  if (tier === "Bad Lead" || tier === "Bad Leads") return "Bad Lead";
  return "Needs Review";
}

const HAND_MARK: Record<HandGrade, string> ={ "Strong Signal": "▲", "Needs Review": "▸", "Bad Lead": "✕" };
const HEAD_MARK_RE = /^(\(\d{1,3}\)\s*)?([▲▸▼✕])/;

/** The mark at the head of the newest note segment, if any. */
function topMark(notes: string): string | undefined {
  return noteSegments(notes)[0]?.text.match(HEAD_MARK_RE)?.[2];
}

/** The note with its newest segment's mark set to `mark`. A note with no
 *  mark is left alone: it was never graded, and a bare mark would read as
 *  a score that is not there. */
function withTopMark(notes: string, mark: string): string {
  const segs = noteSegments(notes);
  const top = segs[0];
  if (!top || !HEAD_MARK_RE.test(top.text)) return notes;
  const text = top.text.replace(HEAD_MARK_RE, (_m, score: string | undefined) => `${score ?? ""}${mark}`);
  if (text === top.text) return notes;
  return [top.date ? `${top.date} · ${text}` : text, ...segs.slice(1).map((s) => (s.date ? `${s.date} · ${s.text}` : s.text))].join(NOTE_SEP);
}

/** The lead moved to `grade` by hand. Moving it back to what the scanner
 *  says clears the move rather than pinning the same grade. */
export function moveGrade(l: StoredLead, grade: HandGrade, now = new Date().toISOString(), reason?: string): StoredLead {
  const was = l.gradeOverride?.was ?? l.tier;
  const wasMark = l.gradeOverride ? l.gradeOverride.wasMark : topMark(l.notes);
  const why = reason?.trim();
  // Same grade as the scanner's (CSP's "High priority" is Strong Signal
  // here): nothing to pin.
  if (gradeOfTier(was) === grade && !why) return clearGrade(l);
  return {
    ...l,
    tier: grade,
    notes: withTopMark(l.notes, HAND_MARK[grade]),
    gradeOverride: { grade, at: now, was, ...(wasMark ? { wasMark } : {}), ...(why ? { reason: why } : {}) },
  };
}

/** Back to the scanner's own grade and mark. */
export function clearGrade(l: StoredLead): StoredLead {
  const o = l.gradeOverride;
  if (!o) return l;
  const { gradeOverride: _drop, ...rest } = l;
  void _drop;
  return { ...rest, tier: o.was, notes: o.wasMark ? withTopMark(l.notes, o.wasMark) : l.notes };
}

/**
 * `next` is `prev` after an automatic re-grade. If `prev` was moved by
 * hand, the hand grade and its mark win; the scanner's new verdict is what
 * an undo would now return to.
 */
export function keepHandGrade(prev: StoredLead, next: StoredLead): StoredLead {
  const o = prev.gradeOverride;
  if (!o) return next;
  const regraded = next.tier !== prev.tier;
  const noteChanged = next.notes !== prev.notes;
  const wasMark = noteChanged ? topMark(next.notes) ?? o.wasMark : o.wasMark;
  return {
    ...next,
    tier: o.grade,
    notes: withTopMark(next.notes, HAND_MARK[o.grade]),
    gradeOverride: { ...o, was: regraded ? next.tier : o.was, ...(wasMark ? { wasMark } : {}) },
  };
}

/* ---------------------------------------------------------- persistence */

export async function loadLeads(): Promise<StoredLead[]> {
  return dbGetAll<StoredLead>(STORE_LEADS);
}

/** One transaction for the whole batch — see dbBulkPut on why per-row
 *  writes are not an option at this volume. */
export async function saveLeads(leads: StoredLead[]): Promise<void> {
  await dbBulkPut(STORE_LEADS, leads);
}

export async function deleteLeads(keys: string[]): Promise<void> {
  await dbBulkDelete(STORE_LEADS, keys);
}

export async function deleteLead(key: string): Promise<void> {
  await dbDelete(STORE_LEADS, key);
}

/* ------------------------------------------------------------- read-side */

/** Index for joining anything else to a lead by the same key space. */
export function buildLeadIndex(leads: StoredLead[]): Map<string, StoredLead> {
  const m = new Map<string, StoredLead>();
  for (const l of leads) m.set(l.key, l);
  return m;
}

/** Does this lead sit in a sequence that is still running? */
export function hasActiveSequence(l: StoredLead): boolean {
  return !!l.apollo?.sequences.some((s) => s.status === "active");
}

/** In Apollo, but every sequence it was in has ended. */
export function hasFinishedSequence(l: StoredLead): boolean {
  const seqs = l.apollo?.sequences ?? [];
  return seqs.length > 0 && !seqs.some((s) => s.status === "active");
}

/**
 * Never actually dialled.
 *
 * Per Jack, this is the point of the whole feature: "then i can filter
 * through leads i may never have contacted yet."
 *
 * Deliberately distinct from "not in Apollo". A lead can be sitting in a
 * sequence and still never have been called — on the real account 29,026
 * of 35,513 calls are No Answer and plenty of enrolled contacts carry none
 * at all. So this reads the call count, not the enrolment.
 *
 * A lead with NO Apollo state at all also counts as never contacted, which
 * is correct but only once a sync has run — before that every lead reads
 * this way, so the view must show the sync age beside it.
 */
export function neverContacted(l: StoredLead): boolean {
  return (l.apollo?.callCount ?? 0) === 0;
}

/** Distinct sequence names present across the whole store, for a filter. */
export function sequenceNamesIn(leads: StoredLead[]): string[] {
  const set = new Set<string>();
  for (const l of leads) for (const s of l.apollo?.sequences ?? []) set.add(s.name);
  return [...set].sort((a, b) => a.localeCompare(b));
}

/** "17 calls · No Answer x14, Voicemail x2" — the per-person context Jack
 *  asked for, without listing seventeen near-identical rows. */
export function outcomeSummary(a: ApolloLeadState | undefined): string {
  if (!a || a.callCount === 0) return "";
  const parts = Object.entries(a.outcomes)
    .sort((x, y) => y[1] - x[1])
    .map(([name, n]) => (n > 1 ? `${name} ×${n}` : name));
  return parts.join(", ");
}
