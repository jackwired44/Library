// Every lead ever scanned, from all three scanners — the Library's source
// of truth, built to be worked at volume.
//
// Per Jack: "i want to be able to filter by industry here as well as
// employee range and which sequence it is tied to in apollo for each lead
// but at a mass volume level as well and include any basic filter options
// as well as scroll abilities … upload scan store and then over see the
// lead if they are assigned as a task in apollo if they have never been
// uploaded when how many different csv files they are on."
//
// PERFORMANCE RULES this file follows, all learned the hard way elsewhere:
//   - Everything a predicate reads is derived ONCE per lead set into one
//     map (`derived`), never inside a filter. A per-keystroke rebuild cost
//     1,033 ms on 9,265 rows in Scanner2 before that was fixed.
//   - The table renders one page at a time, at most 500 rows. 77,500 DOM
//     nodes is what an unpaginated Contacts table measured at 3,000 rows.
//   - Selection is a Set of keys, so it survives paging and refiltering.
import CopyName from "./CopyName";
import RateLimitNote from "./RateLimitNote";
import LeadChat from "./LeadChat";
import { factsForLead, ruleMatches, ruleParts, quarterOf, quarterLabel, productOf, describeRule, type RuleFacts, type SmartRule } from "../lib/smartRules";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LEAD_SOURCE_META, newestNote, noteSegments, previousNoteLine, outcomeSummary,
  type LeadSource, type StoredLead, HAND_GRADES, gradeOfTier, type HandGrade,
} from "../lib/leadStore";
import { SYNC_STALE_DAYS, syncAgeDays, leadsToSync } from "../lib/apolloSync";
import { parseCSVFile, toCSV, downloadBlob, downloadCSV } from "../lib/csv";
import Customize, { loadHiddenSet, saveHiddenSet } from "./Customize";
import { arrivalOf, isPreMaySheet, sheetNumberOf, monthLabelOf, viewMonthKey, shortMonthLabel, EARLIEST_MONTH, fileDates, fileMonthKey } from "../lib/leadFiling";
import { engagementOf, engagementLabel, isCustomer, ENGAGEMENT_SOURCE_META, type EngagementMatch } from "../lib/engagements";
import type { ParsedFile } from "../lib/detection";
import { MAX_COMPANY_BATCH } from "../lib/apolloEnrich";
import CreditMeter from "./CreditMeter";
import { loadCreditLedger, creditsLeft, spentInMonth } from "../lib/apolloCredits";
import { orgIdsOf, TRACKED_DOMAIN, type VisitProgress } from "../lib/webVisits";
import SpokenBadge, { standingWhy } from "./SpokenBadge";
import { SPOKE_META, SPOKE_ORDER, SOURCE_META, wasChecked, type StandingProgress, type StandingSource, type SpokeLevel } from "../lib/leadStanding";
import { partnerStanceOf, dynamicsTabOfText, DYNAMICS_TAB_META, DYNAMICS_TAB_ORDER, type DynamicsTab, m365TopicOfText, M365_TOPIC_META, M365_TOPIC_ORDER, type M365Topic, CATEGORY_META, PRIORITY_META, type Priority } from "../lib/detection";
import { downloadCampaignCSV } from "../lib/campaignExport";
import { MIN_EMPLOYEES } from "../lib/leadQualify";
import {
  SIZE_BUCKETS, employeeCountOf, normalizeCompanyKey, profileForCompany, companiesNeedingEnrichment, type CompanyProfile,
} from "../lib/companyProfiles";
import LeadDetail from "./LeadDetail";
import { REPS, ownersOf } from "../lib/reps";
import { DEFAULT_RECYCLE_RULES, RECYCLE_FLOW, RECYCLE_META, recycleLabel, recycleOf, type RecycleRules } from "../lib/recycle";
import {
  STATUS_META, STATUS_ORDER, statusOf, wasReached,
  VERDICT_META, VERDICT_ORDER, verdictOf, type Verdict,
  CONTACT_META, CONTACT_ORDER, contactStateOf, type ContactState,
  type LeadStatus,
} from "../lib/leadStatus";
import { stepsInSequence, type ApolloFunnel } from "../lib/apolloFunnel";
import { apolloHitFor, type ApolloHit, type RosterIndex } from "../lib/apolloRoster";
import { DEFAULT_PULL_MONTHS, type PullProgress, type CheckProgress } from "../lib/apolloLive";
import { loadRawNoteSearchIndex } from "../lib/rawNotes";
import { matchesKeywords, parseKeywords } from "../lib/keywords";
import { listMatchIndex, listsHolding, type LeadList, type ListPick } from "../lib/leadLists";
import { laneOf, indexChecks, emailsToVerify, isGreenLit, LANE_META, LANE_ORDER, DEFAULT_CATCH_ALL_MIN, type Lane, type EmailCheck, type VerifierImport } from "../lib/deliverability";
import { EXPORT_LABELS, type ExportRow } from "../lib/detection";
import { apolloStandingOf, listRowForLead, NEEDS, NO_SEQUENCE, STATUS_META as STANDING_META, STATUS_ORDER as STANDING_ORDER, type Status as Standing } from "./ApolloStatus";
import { isIntentDate, soonestUpcoming, type NoteDate } from "../lib/noteDates";
import { buildSeenIndex, seenFilesFor, seenLabel, type SeenFile } from "../lib/seenBefore";
import {
  FUNCTION_META, LEVEL_META, LEVEL_ORDER, titleFunction, titleLevel,
  type TitleFunction, type TitleLevel,
} from "../lib/titleLevel";
import { confirmAction } from "../lib/confirmBox";

const PAGE_SIZES = [25, 100, 250, 500];

export interface SyncReport {
  rows: number; matched: number; unmatched: number; unmapped: string[]; skipped: number;
  matchedByName?: number; ambiguous?: number;
}

/* ----------------------------------------------------------- filter types */

type ApolloFilter =
  | "all" | "active" | "finished" | "never-sequenced" | "called" | "never-called" | "never-reached" | "no-record";

const APOLLO_LABEL: Record<Exclude<ApolloFilter, "all">, string> = {
  active: "Active in a sequence",
  finished: "Finished a sequence",
  "never-sequenced": "Never in a sequence",
  called: "Has been called",
  "never-called": "Never called",
  "never-reached": "Called, never reached",
  "no-record": "No Apollo record",
};

type PlanFilter = "all" | "none" | "queued" | "exported";
const PLAN_LABEL: Record<Exclude<PlanFilter, "all">, string> = {
  none: "Not queued",
  queued: "Queued for Apollo",
  exported: "Exported to Apollo",
};

type FilesFilter = "all" | "1" | "2" | "2c" | "3";
const FILES_LABEL: Record<Exclude<FilesFilter, "all">, string> = {
  "1": "On 1 file",
  "2": "On 2+ files",
  "2c": "On 2+ files, notes changed",
  "3": "On 3+ files",
};

type SortKey = "received" | "last" | "first" | "company" | "files" | "score" | "calls" | "nextdate" | "added" | "taskdone";
const SORT_LABEL: Record<SortKey, string> = {
  received: "CSV date (newest)",
  last: "Last seen (newest)",
  first: "First seen (newest)",
  company: "Company A–Z",
  files: "Most files",
  score: "Highest score",
  calls: "Most calls",
  nextdate: "Soonest date in notes",
  added: "Added to sequence (newest)",
  taskdone: "Last task done (newest)",
};

/** Everything a filter, a facet count or a cell reads, resolved once. */
// Per Jack: "a straight forward filter option in all leads to never reached
// or never contacted, contacted not interested, meeting was booked/ongoing
// conversations or next steps are fully set. the goal here is so i can hit
// leads that havent gone anywhere as much as i want". And: "never add the
// same lead to two sequences or add a lead we have already spoken with and
// have clear next steps to a sequence again". So "Hasn't gone anywhere"
// leaves out anyone in a sequence right now, anyone spoken with, and any
// deal or meeting on file.
type Where = "nowhere" | "active" | "no" | "talking";
const WHERE_ORDER: Where[] = ["nowhere", "active", "no", "talking"];
const WHERE_META: Record<Where, { label: string; hint: string }> = {
  nowhere: { label: "Hasn't gone anywhere", hint: "Never contacted, never reached, or a sequence ended with no reply. Not in a sequence now, never spoken with, no deal or meeting on file. Safe to work again." },
  active: { label: "In a sequence now", hint: "Active in an Apollo sequence, or just downloaded for one. Don't add to a second." },
  no: { label: "Not interested", hint: "Spoken with and said no, or do not contact." },
  talking: { label: "Meeting / next steps set", hint: "Meeting booked, a real conversation on record (replied, talked, info requested, call back), or a deal or meeting on file. Already handled." },
};
const WHERE_STYLE: Record<Where, { color: string; bg: string }> = {
  nowhere: { color: "#5B6B70", bg: "#EEF2F3" },
  active: { color: "#0A66C2", bg: "#EAF3FC" },
  no: { color: "#B5443B", bg: "#FBEAE8" },
  talking: { color: "#1D7A55", bg: "#E7F1EA" },
};
function whereOf(status: LeadStatus, contact: ContactState, engaged: boolean): Where {
  if (engaged || status === "meeting" || status === "reached" || contact === "meeting" || contact === "made") return "talking";
  if (status === "not-interested" || contact === "no") return "no";
  if (status === "in-sequence" || status === "sent") return "active";
  return "nowhere";
}

/** A scanned note for the M365 sub-category fallback, with the engine's OWN
 *  scaffolding taken out first. Found live 2026-12-07: a lead whose row named
 *  no product gets the note "Tenant Support, no products or seat count named
 *  in the row", and the word "seat" in that sentence — the engine saying there
 *  ISN'T one — was matching the licensing rule and filing the lead under
 *  Licensing. The closing Azure ask goes too: it is a question we pose, never
 *  something the lead said. Only reached for a lead filed before m365View
 *  existed; anything scanned since carries the real answer from its CSV row. */
function scanScaffolding(notes: string | undefined): string {
  return String(notes || "")
    .replace(/\bno products or seat count named in the row\b/gi, " ")
    .replace(/\bAsk how [^.]*\./gi, " ");
}

interface Derived {
  hay: string;
  lane: Lane;
  standing: Standing;
  industry: string;
  employees: number | null;
  sizeKey: string; // a SIZE_BUCKETS key, or "unknown"
  line: string;
  /** Dynamics leads only: which Dynamics tab (BC / ERP, Sales / CRM,
   *  Everything else). Stored by the scan, else read off the note. */
  dyn: DynamicsTab | null;
  /** M365 / Azure leads only: which of the four sub-categories. Stored by
   *  the scan, else read off the note. "" is an M365 lead that matches none
   *  of the four; null is a lead on another product line entirely. */
  m365: M365Topic | "" | null;
  active: boolean;
  finished: boolean;
  sequenced: boolean;
  calls: number;
  has: boolean;
  files: number;
  status: LeadStatus;
  /** A real conversation is on record (not just no-answers). */
  reached: boolean;
  /** YYYY-MM the lead was received: the file's own date, else first upload. */
  month: string;
  /** arrivalOf(l), worked out once per lead set rather than per comparison. */
  arrival: { date: string; month: string; approx: boolean; manual?: boolean };
  /** "upcoming" / "past" / "logged" (stamps only) / "none". */
  dateKind: "upcoming" | "past" | "logged" | "none";
  nextDate: NoteDate | null;
  level: TitleLevel;
  fn: TitleFunction;
  contact: ContactState;
  /** Where the lead stands, in Jack's four words — see WHERE_META. */
  where: Where;
  companyKey: string;
  /** How many dated notes the lead has combined across uploads. */
  segs: number;
  verdict: Verdict;
  /** Newest sequence enrolment date, from the Apollo task sync. "" if none. */
  addedAt: string;
  /** Newest completed task's due date. "" if none. */
  taskDoneAt: string;
  /** In Apollo already: matched by a sync, or found among the uploads
   *  pulled from Apollo. Null when neither knows them. */
  inApollo: ApolloHit | { how: "sync"; name: string; sequences: string[]; uploadedAt?: string } | null;
  /** Whose sequences this lead is in: the name on the sequence ("Carly Main
   *  Sequence", "Jack Main Backup Sequence"), else the Apollo contact owner. */
  owners: string[];
  /** Left out of downloads: pulled uploads or an imported sync, or a deal
   *  or meeting on file (Account manager only). */
  exportBlocked: boolean;
  /** A deal or sales meeting covering this lead — HubSpot, Notion or Echo. */
  engaged: EngagementMatch | null;
}

type InApolloFilter = "all" | "not" | "in" | "checked-in" | "checked-not" | "unchecked";

function dateKindOf(dates: NoteDate[] | undefined): Derived["dateKind"] {
  if (!dates?.length) return "none";
  const intent = dates.filter(isIntentDate);
  if (!intent.length) return "logged";
  const today = new Date().toISOString().slice(0, 10);
  return intent.some((d) => d.iso && d.iso >= today) ? "upcoming" : "past";
}

const DATE_LABEL: Record<Derived["dateKind"], string> = {
  upcoming: "Mentions an upcoming date",
  past: "Mentions only past dates",
  logged: "Only log stamps",
  none: "No dates mentioned",
};

/** A lead's arrival month as a month or quarter key. Pre-May sheets stay
 *  "before May 2026" in either view; an estimated month joins its quarter. */
type PeriodKind = "month" | "quarter" | "year" | "all";
function periodKeyOf(month: string, kind: PeriodKind): string {
  const m = viewMonthKey(month);
  if (!m || m.startsWith("0000") || kind === "month" || kind === "all") return m;
  return kind === "quarter" ? quarterOf(m) : m.slice(0, 4);
}
const periodLabel = (key: string, kind: PeriodKind) =>
  !key ? "Undated" : kind === "quarter" && /^\d{4}-Q[1-4]$/.test(key) ? quarterLabel(key) : kind === "year" && /^\d{4}$/.test(key) ? key : shortMonthLabel(key);

/** A tier-filter value meaning "the top verdict on any scanner": High
 *  priority (Main, CSP) or Strong Signal (Custom, older Main rows). */
const TOP = "__top";
/** The owners a filter offers: the people whose names head the sequences. */
const SEQUENCE_OWNERS = REPS;
const TOP_TIER_SET = new Set(["High priority", "Strong Signal"]);

/** The two views Jack asked for by name: strong leads nobody has touched,
 *  and strong leads someone tried but never got through to. */
export type LeadsPreset = "top-uncontacted" | "top-unreached";
const PRESET: Record<LeadsPreset, { label: string; apollo: ApolloFilter; hint: string }> = {
  "top-uncontacted": {
    label: "Strong signal · never contacted", apollo: "never-called",
    hint: "Top tier on any scanner, with no call logged in Apollo. Includes leads Apollo has no record of — until a sync matches them, no call is known.",
  },
  "top-unreached": {
    label: "Strong signal · tried, not reached", apollo: "never-reached",
    hint: "Top tier on any scanner, called at least once in Apollo, never reached — only no answer, voicemail or gatekeeper.",
  },
};

// v2: per Jack, the table leads with First / Last / Title / Company /
// Signal / Product line / Month / Apollo / Meetings / note. Per Jack "no
// recycle no touchpoints no uploads … thats hidden": those and the other
// four start hidden and can be turned on from Customize. Panel choices
// carry over from v1.
const PARTS_KEY = "allLeadsHiddenParts2";
const OLD_PARTS_KEY = "allLeadsHiddenParts";
const DEFAULT_HIDDEN_COLS = ["col-touches", "col-recycle", "col-uploads", "col-atco", "col-outreach", "col-disposition", "col-sequence"];
// Panels Jack asked to remove, each hidden once for everyone (saved
// preferences included); Customize still brings any back. v1: the "N of M
// leads checked against Apollo" tiles ("remove this section") and Email
// deliverability ("remove"); the Apollo standing tab keeps the same tiles.
// v2: the Apollo panel (pull, lookup list, import sync, deals & meetings)
// ("remove this"); Lists' "Update from Apollo" still pulls.
const REMOVED_PANEL_STEPS: [string, string[], string[]?][] = [
  ["allLeadsPanelsRemoved1", ["standing", "deliverability"]],
  ["allLeadsPanelsRemoved2", ["apollo"]],
  // Per Jack (2026-11-20): "at a high level i just need to be able to check
  // where the lead stands its product line here from which batch the email
  // the first and last name under one column title is it strong signal bad
  // lead or needs review". Everything else starts hidden, once, for everyone.
  ["allLeadsColsSimple1", ["col-first", "col-last", "col-received", "col-seen", "col-inapollo", "col-meetings", "col-notes"]],
  // Per Jack (2026-11-22): "redo all leads layout … similar cell and row
  // format columns to main scanner". Company · Contact · Notes · Signal ·
  // Priority · Product line · Apollo, like the scanner; title, email and the
  // batch file ride inside those cells. Everything else stays in Customize.
  ["allLeadsScannerLayout1",
    ["col-title", "col-batch", "col-first", "col-last", "col-received", "col-seen", "col-inapollo", "col-meetings",
     "col-touches", "col-recycle", "col-uploads", "col-atco", "col-outreach", "col-disposition", "col-sequence"],
    ["col-company", "col-contact", "col-notes", "col-stored", "col-priority", "col-line", "col-stands"]],
];
function loadParts(items: typeof ALL_LEADS_PARTS): Set<string> {
  let out: Set<string>;
  try {
    if (localStorage.getItem(PARTS_KEY) !== null) out = loadHiddenSet(PARTS_KEY, items);
    else {
      const panels = [...loadHiddenSet(OLD_PARTS_KEY, items)].filter((id) => items.some((p) => p.id === id && p.group === "Panels"));
      out = new Set([...panels, ...DEFAULT_HIDDEN_COLS]);
    }
  } catch { out = new Set(DEFAULT_HIDDEN_COLS); }
  for (const [key, ids, show = []] of REMOVED_PANEL_STEPS) {
    try {
      if (localStorage.getItem(key) === null) {
        for (const id of ids) out.add(id);
        for (const id of show) out.delete(id);
        localStorage.setItem(key, "1");
        localStorage.setItem(PARTS_KEY, JSON.stringify([...out]));
      }
    } catch { for (const id of ids) out.add(id); for (const id of show) out.delete(id); }
  }
  return out;
}
/** "Ada Brant" -> first "Ada", last "Brant". One word is a first name. */
function splitName(full: string): { first: string; last: string } {
  const parts = String(full || "").trim().split(/\s+/).filter(Boolean);
  return { first: parts[0] || "", last: parts.slice(1).join(" ") };
}
/** The priority band, the Main Scanner's rule: the grade decides High
 *  (Strong Signal) and Bad; the note's head mark (▸ / ▼) only splits a
 *  Needs Review lead into Medium or Low. */
function bandOf(verdict: string, notes: string): Priority {
  if (/strong|high/i.test(verdict)) return "high";
  if (/bad/i.test(verdict)) return "dq";
  const top = String(notes || "").split("\n")[0].replace(/^\d{4}-\d{2}-\d{2} · /, "").trim();
  return /^(?:\(\d{1,3}\)\s*)?▸/.test(top) ? "medium" : "low";
}
/** Product-line colours from the scanner's own CATEGORY_META, by label. */
const LINE_STYLE: Record<string, { color: string; bg: string }> = Object.fromEntries(
  Object.values(CATEGORY_META).map((m) => [m.label, { color: m.color, bg: m.bg }]));
const FILTERS_OPEN_KEY = "allLeadsFiltersOpen";
/** What Customize can show or hide on All leads. Column ids are "col-" +
 *  the table's data-col. Company and the checkbox always show. */
const ALL_LEADS_PARTS = [
  { id: "apollo", group: "Panels", label: "Apollo (pull, lookup list, import)" },
  { id: "standing", group: "Panels", label: "Apollo standing tiles" },
  { id: "deliverability", group: "Panels", label: "Email deliverability" },
  { id: "filters", group: "Panels", label: "Search & filters" },
  { id: "bulk", group: "Panels", label: "Actions bar (check, list, export)" },
  { id: "col-contact", group: "Table columns", label: "Contact (name, title, email)" },
  { id: "col-priority", group: "Table columns", label: "Priority (score)" },
  { id: "col-batch", group: "Table columns", label: "Batch (file)" },
  { id: "col-stands", group: "Table columns", label: "Apollo (where it stands)" },
  { id: "col-first", group: "Table columns", label: "First name" },
  { id: "col-last", group: "Table columns", label: "Last name" },
  { id: "col-title", group: "Table columns", label: "Title" },
  { id: "col-company", group: "Table columns", label: "Company" },
  { id: "col-stored", group: "Table columns", label: "Signal" },
  { id: "col-line", group: "Table columns", label: "Product line" },
  { id: "col-received", group: "Table columns", label: "Month" },
  { id: "col-seen", group: "Table columns", label: "Seen in (files)" },
  { id: "col-inapollo", group: "Table columns", label: "In Apollo (match)" },
  { id: "col-touches", group: "Table columns", label: "Touchpoints" },
  { id: "col-recycle", group: "Table columns", label: "Recycle" },
  { id: "col-uploads", group: "Table columns", label: "Uploads" },
  { id: "col-meetings", group: "Table columns", label: "Meetings" },
  { id: "col-notes", group: "Table columns", label: "Scanned note" },
  { id: "col-atco", group: "Table columns", label: "At company" },
  { id: "col-outreach", group: "Table columns", label: "Outreach" },
  { id: "col-disposition", group: "Table columns", label: "Disposition" },
  { id: "col-sequence", group: "Table columns", label: "Sequence" },
] as const;

const NO_INDUSTRY = "(not enriched)";
/** The words every scanner's note uses for a stated partner ask: the Main
 *  note's "Wants to work with a partner." / Dynamics "Wants a partner.",
 *  and the CSP note's "⚑ Wants partner". */
const PARTNER_NOTE_RE = /\bwants?\s+(?:to\s+work\s+with\s+)?a?\s*partner\b|⚑\s*wants\s+partner/i;
const NO_LINE = "(no product line)";

/** The last per-lead build and the inputs it was built from. Every input it
 *  reads from module state (status roster, engagements, sheet estimates,
 *  file dates) comes with a new `leads` or `apolloIndex` when it changes. */
let derivedCache: { deps: readonly unknown[]; map: Map<string, Derived> } | null = null;
let checkIndexCache: { from: unknown; index: ReturnType<typeof indexChecks> } | null = null;
let seenCache: { from: unknown; map: Map<string, SeenFile[]> } | null = null;

/* --------------------------------------------------------------- component */

/** ISO dates and timestamps compare correctly as plain strings, and a plain
 *  compare is many times faster than localeCompare over 40,000 leads. */
function cmpStr(a: string, b: string): number { return a < b ? -1 : a > b ? 1 : 0; }

export default function AllLeads({
  leads, companyProfiles = [], onApplySync, initialSequence = "", initialFiles, initialVerdict, initialLine,
  sequenceNames = [], onSetPlan, onSetStatus, onMoveGrade, funnels = [], initialStatus, initialPreset,
  apolloIndex = null, rosterPulledAt = "", onPullApollo, onCheckLeads, onEnrichCompanies, onCheckVisits, onCheckStanding, lists = [], onAddToList,
  emailChecks = [], onImportVerifier, onSaveSmartList, noteRefresh = null, onRefreshNotes,
  engagementCount = 0, onImportEngagements, onPullHubspot, recycleRules = DEFAULT_RECYCLE_RULES, hiddenView = false,
}: {
  /** Kept alive by App while another tab is showing: every hook still runs
   *  (so the filters, sort and counts stay built) but nothing is drawn, so
   *  no hidden copy of the page sits in the DOM. */
  hiddenView?: boolean;
  /** Recycle rules — see lib/recycle.ts. */
  recycleRules?: RecycleRules;
  /** Deals and meetings on file — see lib/engagements.ts. */
  engagementCount?: number;
  onImportEngagements?: (files: ParsedFile[]) => Promise<{ imported: number; skipped: number; bySource: Record<string, number> }>;
  onPullHubspot?: (onStatus?: (s: string) => void) => Promise<{ pulled: number; total: number; truncated: boolean }>;
  /** Rewriting stored Main notes with today's rules — see lib/noteRefresh.ts. */
  noteRefresh?: { done: number; total: number; changed: number; finished: boolean; missing?: [string, number][] } | null;
  onRefreshNotes?: () => void;
  /** Save a lead-chat rule as a smart list (lib/smartRules.ts). */
  onSaveSmartList?: (name: string, rule: SmartRule, ruleText: string, matched: StoredLead[], meta?: { cycleDays?: number; tags?: string[]; campaign?: string }) => { listId: string; added: number } | null;
  /** Verifier results per email — see lib/deliverability.ts. */
  emailChecks?: EmailCheck[];
  onImportVerifier?: (files: ParsedFile[]) => Promise<VerifierImport>;
  /** Per Jack: "a lead bank that i search through and can create lists". */
  lists?: LeadList[];
  onAddToList?: (rows: { row: ExportRow; scanner: "main" | "smc" | "csp" }[], opts: { existingId?: string; newName?: string }) => { listId: string; added: number; skipped: number } | null;
  /** Live Apollo lookup: sequence, step and status per lead. Read-only. */
  onCheckLeads?: (leads: StoredLead[], onProgress: (p: CheckProgress) => void, signal: AbortSignal) => Promise<CheckProgress>;
  /** Apollo company enrichment for the given leads' companies (credits). */
  onEnrichCompanies?: (leads: StoredLead[]) => Promise<{ found: number; missed: number; errors: number; message?: string }>;
  /** Apollo website-visitor check (wiredcio.com) for these leads' companies. */
  onCheckVisits?: (leads: StoredLead[], onProgress: (p: VisitProgress) => void, signal: AbortSignal) => Promise<VisitProgress>;
  /** "Have we already spoken with this person or their company?" — one
   *  read-only sweep over Echo, Outlook, Switchboard and PSA. Never changes
   *  a grade or a download; see lib/leadStanding.ts. */
  onCheckStanding?: (leads: StoredLead[], onProgress: (p: StandingProgress) => void, sources?: StandingSource[], signal?: { stopped: boolean }) => Promise<StandingProgress>;
  /** Everyone known to be in Apollo — see lib/apolloRoster.ts. */
  apolloIndex?: RosterIndex | null;
  /** When Apollo uploads were last pulled. "" if never. */
  rosterPulledAt?: string;
  onPullApollo?: (months: number, onProgress: (p: PullProgress) => void, signal: AbortSignal) => Promise<PullProgress>;
  leads: StoredLead[];
  companyProfiles?: CompanyProfile[];
  onApplySync?: (files: ParsedFile[]) => Promise<SyncReport>;
  /** Seeded once on mount, from a campaign card's "open these leads". App
   *  keys this component on it, so arriving twice for the same sequence
   *  still remounts and re-seeds. */
  initialSequence?: string;
  /** Open with these uploaded files picked (from the Files tab). */
  initialFiles?: string[];
  initialVerdict?: Verdict | "all";
  initialLine?: string;
  sequenceNames?: string[];
  onSetPlan?: (keys: string[], sequence: string | null) => void;
  /** Hand-set (or clear, with null) the status of these leads. */
  onSetStatus?: (keys: string[], status: LeadStatus | null) => void;
  /** Move these leads' grade by hand, or null for the scanner's own. */
  onMoveGrade?: (keys: string[], grade: HandGrade | null, reason?: string) => void;
  /** For "step 5 of 6" — total steps per sequence, when a funnel is held. */
  funnels?: ApolloFunnel[];
  /** Seeded once on mount, from a Home status link. */
  initialStatus?: LeadStatus;
  /** Seeded once on mount, from a Home tile. */
  initialPreset?: LeadsPreset;
}) {
  const [search, setSearch] = useState("");
  // Per Jack: "search through the notes with keywords". Its own box, read
  // as keywords, over the scan note AND the original CSV note text.
  const [noteSearch, setNoteSearch] = useState("");
  // Per Jack: "make it customizable like the home page". Which panels and
  // table columns show, and whether the search-and-filters section is open:
  // display preferences in this browser only.
  const [hiddenParts, setHiddenPartsState] = useState<Set<string>>(() => loadParts(ALL_LEADS_PARTS));
  const setHiddenParts = (h: Set<string>) => { setHiddenPartsState(h); saveHiddenSet(PARTS_KEY, h); };
  const show = (id: string) => !hiddenParts.has(id);
  const hiddenCols = ALL_LEADS_PARTS.filter((p) => p.group === "Table columns" && hiddenParts.has(p.id)).map((p) => p.id.slice(4));
  const [filtersShown, setFiltersShownState] = useState(() => { try { return localStorage.getItem(FILTERS_OPEN_KEY) !== "0"; } catch { return true; } });
  const setFiltersShown = (v: boolean) => { setFiltersShownState(v); try { localStorage.setItem(FILTERS_OPEN_KEY, v ? "1" : "0"); } catch { /* preference only */ } };
  const [standingF, setStandingF] = useState<Standing | "needs" | "noseq" | "all">("all");
  // Per Jack: catch-alls "hurt but the numbers are great … i need a middle
  // ground". The score that earns the catch-all email lane is his to set.
  const [catchAllMin, setCatchAllMinState] = useState(() => {
    try { const v = Number(localStorage.getItem("catchAllMin")); return v > 0 && v <= 100 ? v : DEFAULT_CATCH_ALL_MIN; } catch { return DEFAULT_CATCH_ALL_MIN; }
  });
  const setCatchAllMin = (v: number) => { setCatchAllMinState(v); try { localStorage.setItem("catchAllMin", String(v)); } catch { /* preference only */ } };
  const [laneF, setLaneF] = useState<Lane | "green" | "all">("all");
  // Per Jack: "thin these large numbers down so i can add them to
  // sequences". Ready = an email Apollo won't flag (green-lit) AND a lead
  // that needs a sequence (never reached, no sequence, or not in Apollo).
  const [readyOnly, setReadyOnly] = useState(false);
  const [verifyNote, setVerifyNote] = useState("");
  // Kept across visits so the per-lead build below can be reused too.
  const checkIndex = useMemo(() => {
    if (checkIndexCache?.from !== emailChecks) checkIndexCache = { from: emailChecks, index: indexChecks(emailChecks) };
    return checkIndexCache.index;
  }, [emailChecks]);
  const [rawIndex, setRawIndex] = useState<Map<string, string> | null>(null);
  const [partnerF, setPartnerF] = useState(false);
  // Per Jack: "filter out leads added to a list … even in all leads". Hides
  // anyone on a list he built (smart lists don't count) — on any list, or on
  // one picked list. Same matcher as the three scanners (listsHolding).
  const [listF, setListF] = useState<"all" | ListPick>("all");
  // Per Jack: "has it been logged by that same contact name in the past ...
  // marcus bush was in 10/19 and 10/25". Seen on 2+ files = same email, or
  // same full name at the same company (lib/seenBefore.ts).
  const [seenF, setSeenF] = useState<"all" | "only" | "hide">("all");
  const [rawIndexState, setRawIndexState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [sourceF, setSourceF] = useState<LeadSource | "all">("all");
  const [tierF, setTierF] = useState(initialPreset ? TOP : "all");
  const [lineF, setLineF] = useState(initialLine || "all");
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  // Per Jack: "filter in strong leads into dynamics then the breakdowns …
  // erp bc and sales crm then everything". Offered once Dynamics is picked.
  const [dynF, setDynF] = useState<DynamicsTab | "all">("all");
  const isDynLine = /dynamics/i.test(lineF);
  /** Per Jack 2026-12-07: the M365 / Azure breakdown, in All leads too.
   *  "none" is the M365 leads that match none of the four. */
  const [m365F, setM365F] = useState<M365Topic | "all" | "none">("all");
  const isM365Line = /m365|azure/i.test(lineF);
  const [industryF, setIndustryF] = useState("all");
  // Per Jack: filter by "indsutry or excluded industry employee range and
  // the contacts not in active sequences".
  const [exclIndustries, setExclIndustries] = useState<string[]>([]);
  const [hideActive, setHideActive] = useState(false);
  const [visitedOnly, setVisitedOnly] = useState(false);
  /** "" = any; else a SpokeLevel, or "unchecked". */
  const [spokeF, setSpokeF] = useState<string>("");
  const [sizeF, setSizeF] = useState("all");
  const [apolloF, setApolloF] = useState<ApolloFilter>(initialPreset ? PRESET[initialPreset].apollo : "all");
  const [seqF, setSeqF] = useState(initialSequence || "all");
  // Per Jack: "filter by owner of sequence also so i can see all carlys or all jacks".
  const [ownerF, setOwnerF] = useState<string>("all");
  const [planF, setPlanF] = useState<PlanFilter>("all");
  const [planSeqF, setPlanSeqF] = useState("all");
  const [filesF, setFilesF] = useState<FilesFilter>("all");
  // Per Jack: "run it against specific csv files i upload … any csv file
  // that has been uploaded i should be able to go through in all leads".
  const [batchN, setBatchN] = useState(400);
  const [listTarget, setListTarget] = useState("");
  const [newListName, setNewListName] = useState("");
  const [listNotice, setListNotice] = useState("");
  // Per Jack: "filter by the specific csv file". Several can be picked from
  // the Files tab; the picker here chooses one.
  const [fileKeys, setFileKeys] = useState<string[]>(initialFiles ?? []);
  const fileSet = useMemo(() => new Set(fileKeys), [fileKeys]);
  const [statusF, setStatusF] = useState<LeadStatus | "all">(initialStatus ?? "all");
  // "untouched" = no outreach on record at all: in Apollo with no call or
  // email, OR never matched by any sync. Per Jack, the point of the store is
  // to "filter down all never contacted leads and put them to action".
  const [contactF, setContactF] = useState<ContactState | "all" | "untouched">("all");
  const [whereF, setWhereF] = useState<Where | "all">("all");
  // Per Jack: "have different views as in by month or by quarter … months as
  // a whole should be able to be viewed". The time period leads the page.
  const [periodKind, setPeriodKindState] = useState<PeriodKind>(() => {
    try { const v = localStorage.getItem("allLeadsPeriodView"); return v === "quarter" || v === "year" || v === "all" ? v : "month"; } catch { return "month"; }
  });
  // Per Jack: "i need to be able to view multipls months at a time so i can
  // view strong leads of certain months i want to group them together".
  // Clicking a month adds it to the set; clicking it again takes it out.
  // An empty set is every period.
  const [periodKeys, setPeriodKeys] = useState<string[]>([]);
  const setPeriodKey = (k: string) => { setPeriodKeys(k === "all" ? [] : [k]); setRangeFrom(""); setRangeTo(""); };
  const togglePeriod = (k: string) => { setRangeFrom(""); setRangeTo(""); setPeriodKeys((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k])); };
  const periodSet = useMemo(() => new Set(periodKeys), [periodKeys]);
  // Per Jack: "i got 323 when scanning … 178 in all leads when searching nov
  // 2026 … so theres a big difference". By default a lead sits in the month
  // it was FIRST seen, so people already stored from an earlier file are not
  // in this month's count. "Any file" counts a lead under every month one of
  // its files is dated, so a month matches the files uploaded for it.
  const [monthBy, setMonthByState] = useState<"first" | "any">(() => {
    // 11/22: "any file" is the default, per Jack: "november still says 178"
    // after scanning the Nov 8 and Nov 17 files. A month means that month's
    // files. New key so an earlier "first seen" pick doesn't hold it back.
    try { return localStorage.getItem("allLeadsMonthBy2") === "first" ? "first" : "any"; } catch { return "any"; }
  });
  const setMonthBy = (v: "first" | "any") => {
    setMonthByState(v);
    try { localStorage.setItem("allLeadsMonthBy2", v); } catch { /* preference only */ }
  };
  const fileMonthMap = useMemo(() => {
    if (monthBy !== "any") return null;
    const dm = fileDates(leads);
    return new Map([...dm].map(([f, d]) => [f, fileMonthKey(f, d)] as [string, string]));
  }, [leads, monthBy]);
  const setPeriodKind = (k: PeriodKind) => {
    setPeriodKindState(k); setPeriodKey("all");
    try { localStorage.setItem("allLeadsPeriodView", k); } catch { /* preference only */ }
  };
  // The rule from "Ask for leads", when it drives the table.
  const [ruleF, setRuleF] = useState<SmartRule | null>(null);
  const [chatUsed, setChatUsed] = useState(false);
  const [levelF, setLevelF] = useState<TitleLevel | "all">("all");
  const [fnF, setFnF] = useState<TitleFunction | "all">("all");
  const [dateF, setDateF] = useState<Derived["dateKind"] | "all">("all");
  /** Per Jack: "if the company has more than one lead we have on file". */
  const [companyF, setCompanyF] = useState<"all" | "multi" | "single">("all");
  /** The vault's three buckets — see verdictOf. */
  const [verdictF, setVerdictF] = useState<Verdict | "all">(initialVerdict || "all");
  const [bulkStatus, setBulkStatus] = useState("");
  const [bulkGrade, setBulkGrade] = useState("");
  const [bulkGradeReason, setBulkGradeReason] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  // Per Jack: "auto filter according to the csv date it was uploaded from" —
  // newest file first, by the date the CSV states (else its upload date).
  const [sort, setSort] = useState<SortKey>("received");
  const [pageSize, setPageSize] = useState(100);
  const [pageRaw, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkSeq, setBulkSeq] = useState("");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [syncReport, setSyncReport] = useState<SyncReport | string | null>(null);
  const [syncing, setSyncing] = useState(false);
  /** Per Jack: never re-upload someone already in Apollo. */
  const [inApolloF, setInApolloF] = useState<InApolloFilter>("all");
  const [pull, setPull] = useState<PullProgress | null>(null);
  const [pullError, setPullError] = useState("");
  const [pullMonths, setPullMonths] = useState(DEFAULT_PULL_MONTHS);
  const pullAbort = useRef<AbortController | null>(null);
  const [check, setCheck] = useState<CheckProgress | null>(null);
  const [checkError, setCheckError] = useState("");
  const [recheck, setRecheck] = useState(false);
  const checkAbort = useRef<AbortController | null>(null);

  /* ---- derived, once per lead set ---- */
  const derived = useMemo(() => {
    // Leaving and coming back to All leads with nothing changed reuses the
    // last build instead of re-deriving every lead (~0.5 s at 40k).
    const deps = [leads, companyProfiles, apolloIndex, checkIndex, catchAllMin] as const;
    if (derivedCache && derivedCache.deps.every((d, i) => d === deps[i])) return derivedCache.map;
    const byCompany = new Map<string, { industry: string; employees: number | null }>();
    const m = new Map<string, Derived>();
    for (const l of leads) {
      const ck = normalizeCompanyKey(l.company);
      let c = byCompany.get(ck);
      if (!c) {
        const p = companyProfiles.length ? profileForCompany(companyProfiles, ck, [l.email]) : null;
        c = { industry: (p?.industry || "").trim(), employees: employeeCountOf(p) };
        byCompany.set(ck, c);
      }
      const a = l.apollo;
      const seqs = a?.sequences ?? [];
      const bucket = c.employees === null ? null : SIZE_BUCKETS.find((b) => b.test(c!.employees!));
      const engaged = engagementOf(l);
      const hit = apolloHitFor({ email: l.email, contact: l.contact, company: l.company }, apolloIndex);
      const status = statusOf(l);
      const contact = contactStateOf(l);
      const arrival = arrivalOf(l);
      m.set(l.key, {
        lane: laneOf(l.email, checkIndex.get((l.email || "").trim().toLowerCase()), catchAllMin, l.apollo?.live),
        standing: apolloStandingOf(l, apolloIndex),
        hay: [
          l.company, l.contact, l.title, l.email, l.phone, l.mobilePhone,
          l.productArea, l.tier, l.notes, c.industry, l.plan?.sequence ?? "",
          ...seqs.map((x) => x.name), ...l.sourceFiles,
        ].join(" \u0001").toLowerCase(),
        industry: c.industry || NO_INDUSTRY,
        employees: c.employees,
        sizeKey: bucket ? bucket.key : "unknown",
        line: l.productArea || NO_LINE,
        dyn: /dynamics/i.test(l.productArea || "") ? (l.dynamicsView && l.dynamicsView !== "power" ? l.dynamicsView : dynamicsTabOfText(`${l.notes || ""}   ${l.productArea || ""}`)) : null,
        // The M365 / Azure sub-category, the same four the Main Scanner
        // shows. The stored field is read off the real CSV row at scan time;
        // the note is the fallback for a lead filed before 2026-12-07 or
        // with no saved row to re-scan. "" means the lead is M365 but talks
        // about none of the four — a real answer, not a gap, so it gets its
        // own option rather than vanishing from the counts.
        m365: /m365|azure/i.test(l.productArea || "")
          ? (l.m365View
            ? (l.m365View === "none" ? "" : l.m365View)
            : (m365TopicOfText(`${scanScaffolding(l.notes)}   ${l.productArea || ""}`) || ""))
          : null,
        active: seqs.some((x) => x.status === "active"),
        finished: seqs.length > 0 && !seqs.some((x) => x.status === "active"),
        sequenced: seqs.length > 0,
        calls: a?.callCount ?? 0,
        has: !!a,
        files: l.sourceFiles.length,
        status,
        reached: wasReached(a),
        month: arrival.month,
        arrival,
        dateKind: dateKindOf(l.noteDates),
        nextDate: soonestUpcoming(l.noteDates),
        level: titleLevel(l.title),
        fn: titleFunction(l.title),
        contact,
        where: whereOf(status, contact, !!engaged),
        companyKey: ck,
        segs: noteSegments(l.notes).length,
        verdict: verdictOf(l.tier),
        addedAt: seqs.reduce((m, x) => (x.addedAt && x.addedAt > m ? x.addedAt : m), ""),
        taskDoneAt: (a?.tasks ?? []).reduce((m, t) => (t.status === "completed" && t.at > m ? t.at : m), ""),
        inApollo: hit
          ?? (a ? { how: "sync" as const, name: l.contact, sequences: seqs.map((x) => (x.status === "active" ? `${x.name} (active)` : x.name)) } : null),
        owners: ownersOf([...seqs.map((x) => x.name), ...(hit?.sequences ?? [])], a?.live?.owner),
        // What a download leaves out — exactly as before the live check:
        // the pulled uploads and an imported sync, never a live result.
        // A deal or meeting on file NO LONGER blocks the download. Per Jack
        // 2026-12-11 ("still keep it as strong but make it known where it
        // stands"): the deal is shown, in the Meetings column and in the
        // standing badge, and what to do about it is his call, not a rule's.
        exportBlocked: !!hit || (!!a && !a.live),
        engaged,
      });
    }
    derivedCache = { deps, map: m };
    return m;
  }, [leads, companyProfiles, apolloIndex, checkIndex, catchAllMin]);

  /* ---- every contact stored at each company, and how far they got ---- */
  const companyStats = useMemo(() => {
    const m = new Map<string, { contacts: number; worked: number; made: number; names: string[] }>();
    for (const l of leads) {
      const d = derived.get(l.key)!;
      if (!d.companyKey) continue;
      let c = m.get(d.companyKey);
      if (!c) { c = { contacts: 0, worked: 0, made: 0, names: [] }; m.set(d.companyKey, c); }
      c.contacts++;
      if (d.contact === "attempted" || d.contact === "made" || d.contact === "meeting" || d.contact === "no") c.worked++;
      if (d.contact === "made" || d.contact === "meeting" || d.contact === "no") c.made++;
      if (c.names.length < 12) c.names.push(`${l.contact || "—"} — ${CONTACT_META[d.contact].label}`);
    }
    return m;
  }, [leads, derived]);

  /* ---- the predicates, one per filter, so each facet can skip its own ---- */
  // Per Jack: "check why system has lag at times". Every keystroke used to
  // re-run every filter and every count over the whole lead set; the
  // filters now wait until typing pauses (the box itself stays live).
  const [searchQ, setSearchQ] = useState(search);
  const [noteQ, setNoteQ] = useState(noteSearch);
  useEffect(() => { const t = setTimeout(() => setSearchQ(search), 250); return () => clearTimeout(t); }, [search]);
  useEffect(() => { const t = setTimeout(() => setNoteQ(noteSearch), 250); return () => clearTimeout(t); }, [noteSearch]);
  const q = searchQ.trim().toLowerCase();
  const kq = useMemo(() => parseKeywords(searchQ), [searchQ]);
  const nq = useMemo(() => parseKeywords(noteQ), [noteQ]);
  // Load the original notes the first time the notes search is used, and
  // again when the lead count changes (a new upload wrote new ones).
  // A rule with keywords (Ask for leads) searches the original notes too.
  const ruleWantsRaw = !!ruleF?.keywords?.trim() || chatUsed;
  useEffect(() => {
    if (nq.empty && !partnerF && !ruleWantsRaw) return;
    let live = true;
    setRawIndexState("loading");
    loadRawNoteSearchIndex()
      .then((m) => { if (live) { setRawIndex(m); setRawIndexState("ready"); } })
      .catch(() => { if (live) setRawIndexState("error"); });
    return () => { live = false; };
  }, [nq.empty, partnerF, ruleWantsRaw, leads.length]);
  // Per Jack: "filter by … if someone states they want a partner". The same
  // confirmed-ask rule as the ⚑ badge and the notes line (partnerStanceOf),
  // read over the original CSV note, plus the scanned note's own words for
  // a lead stored before raw notes were kept. Worked out only while the
  // filter is on: it reads every note.
  const partnerKeys = useMemo(() => {
    if (!partnerF) return null;
    const out = new Set<string>();
    for (const l of leads) {
      const raw = rawIndex?.get(l.key);
      if (PARTNER_NOTE_RE.test(l.notes || "") || (raw && partnerStanceOf(raw).wantsPartner)) out.add(l.key);
    }
    return out;
  }, [partnerF, leads, rawIndex]);
  const listIndex = useMemo(() => listMatchIndex(lists), [lists]);
  const listedKeys = useMemo(() => {
    const m = new Map<string, string[]>();
    if (!listIndex.byName.size && !listIndex.byEmail.size) return m;
    for (const l of leads) {
      const on = listsHolding(listIndex, { email: l.email, contact: l.contact, company: l.company });
      if (on.length) m.set(l.key, on.map((x) => x.id));
    }
    return m;
  }, [leads, listIndex]);
  const seenMap = useMemo(() => {
    if (seenCache?.from === leads) return seenCache.map;
    const idx = buildSeenIndex(leads);
    const m = new Map<string, SeenFile[]>();
    for (const l of leads) {
      const files = seenFilesFor(idx, { email: l.email, contact: l.contact, company: l.company });
      if (files.length >= 2) m.set(l.key, files);
    }
    seenCache = { from: leads, map: m };
    return m;
  }, [leads]);
  const listFEff = listF === "all" || listF === "any" || listIndex.lists.some((x) => x.id === listF) ? listF : "all";
  // What a smart rule reads, built from `derived` only once the chat or a
  // rule is in use: nothing pays for it otherwise.
  const ruleFacts = useMemo(() => {
    if (!ruleF && !chatUsed) return null;
    const m = new Map<string, RuleFacts>();
    for (const l of leads) {
      const d = derived.get(l.key)!;
      const hit = d.inApollo && d.inApollo.how !== "sync" ? (d.inApollo as ApolloHit) : null;
      m.set(l.key, factsForLead(l, {
        industry: d.industry === NO_INDUSTRY ? "" : d.industry, employees: d.employees, hit, engaged: !!d.engaged,
      }));
    }
    return m;
  }, [ruleF, chatUsed, leads, derived]);
  // Per Jack (2026-11-22): "analyze leads that i select … one by one by month
  // or quarter or year or all time … compare against where they stand in
  // apollo and then pull the ones that were never able to be contacted and
  // push those into a list like an auto generate … email cycles every
  // month". Builds a smart list (re-runs as Apollo data changes) of the
  // leads tried but never reached, with a 30-day cycle.
  const [nrNotice, setNrNotice] = useState("");
  const factsOf = (l: StoredLead): RuleFacts => {
    const d = derived.get(l.key)!;
    const hit = d.inApollo && d.inApollo.how !== "sync" ? (d.inApollo as ApolloHit) : null;
    return factsForLead(l, { industry: d.industry === NO_INDUSTRY ? "" : d.industry, employees: d.employees, hit, engaged: !!d.engaged });
  };
  const buildNeverReachedList = () => {
    if (!onSaveSmartList) return;
    const scope = selected.size ? selectedLeads : filtered;
    let rule: SmartRule = { contact: "triedNotReached" };
    let scopeLabel: string;
    if (selected.size) {
      rule = { ...rule, keys: scope.map((l) => l.key) };
      scopeLabel = `${scope.length.toLocaleString()} picked`;
    } else {
      if (periodKeys.length && periodKind !== "all") rule.periods = { kind: periodKind, keys: [...periodKeys] };
      if (verdictF !== "all") rule.grades = [verdictF];
      if (lineF !== "all") rule.product = [productOf(lineF === NO_LINE ? "" : lineF)];
      if (sourceF !== "all") rule.scanners = [sourceF];
      // Any other filter on: fix the list to exactly the leads shown.
      const plain = leads.filter((l) => ruleMatches({ ...rule, contact: undefined }, l, factsOf(l)));
      if (plain.length !== filtered.length) rule.keys = filtered.map((l) => l.key);
      scopeLabel = periodKeys.length ? [...periodKeys].sort().map((k) => periodLabel(k, periodKind)).join(" + ") : "All time";
    }
    const pool = rule.keys ? scope : leads;
    const matched = pool.filter((l) => ruleMatches(rule, l, factsOf(l)));
    const notChecked = scope.filter((l) => !l.apolloCheckedAt && !l.apollo).length;
    const today = new Date().toLocaleDateString("en-US", { month: "short", year: "numeric" });
    const res = onSaveSmartList(`Never reached — ${scopeLabel} (${today})`, rule, describeRule(rule).join(" · "), matched,
      { cycleDays: 30, tags: ["email cycle", "never reached"], campaign: "Monthly email cycle" });
    if (!res) { setNrNotice("Couldn't create the list."); return; }
    setNrNotice(`Saved ${res.added.toLocaleString()} tried-but-never-reached lead${res.added === 1 ? "" : "s"} as a smart list (30-day cycle) in Lists.${notChecked ? ` ${notChecked.toLocaleString()} here aren't checked in Apollo yet; check them and the list picks up any that qualify.` : ""}`);
  };
  const leadsForRuleHere = useCallback((rule: SmartRule) => {
    if (!ruleFacts) return [];
    const rank: Record<Verdict, number> = { strong: 0, review: 1, bad: 2 };
    return leads.filter((l) => ruleMatches(rule, l, ruleFacts.get(l.key)!, undefined, rawIndex?.get(l.key) ?? ""))
      .sort((a, b) => {
        const fa = ruleFacts.get(a.key)!, fb = ruleFacts.get(b.key)!;
        return rank[fa.verdict] - rank[fb.verdict] || (b.score ?? -1) - (a.score ?? -1) || cmpStr(fb.arrivalDate, fa.arrivalDate);
      });
  }, [ruleFacts, leads, rawIndex]);
  const industryNames = useMemo(() => {
    const seen = new Set<string>();
    for (const d of derived.values()) if (d.industry && d.industry !== NO_INDUSTRY) seen.add(d.industry);
    return [...seen].sort();
  }, [derived]);
  const fromT = from ? Date.parse(`${from}T00:00:00`) : null;
  const toT = to ? Date.parse(`${to}T23:59:59.999`) : null;

  type Key = "spoke" | "where" | "seen" | "listed" | "rule" | "visited" | "partner" | "inApollo" | "verdict" | "company" | "contact" | "level" | "fn" | "month" | "dates" | "status" | "search" | "notes" | "standing" | "lane" | "ready" | "source" | "tier" | "line" | "dyn" | "m365" | "industry" | "size" | "apollo" | "seq" | "owner" | "plan" | "planSeq" | "files" | "fileName" | "date";
  const monthsOf = (l: StoredLead, d: Derived): string[] => {
    if (!fileMonthMap) return [d.month];
    const ms = [...new Set(l.sourceFiles.map((f) => fileMonthMap.get(f) || "").filter(Boolean))];
    return ms.length ? ms : [d.month];
  };
  const tests = useMemo(() => {
    const t: Record<Key, (l: StoredLead, d: Derived) => boolean> = {
      inApollo: (l, d) => inApolloF === "all"
        || (inApolloF === "in" ? !!d.inApollo
          : inApolloF === "not" ? !d.inApollo
          : inApolloF === "checked-in" ? !!l.apolloCheckedAt && !!l.apollo?.live
          : inApolloF === "checked-not" ? !!l.apolloCheckedAt && !l.apollo?.live
          : !l.apolloCheckedAt),
      verdict: (_l, d) => verdictF === "all" || d.verdict === verdictF,
      company: (_l, d) => {
        if (companyF === "all") return true;
        const n = d.companyKey ? companyStats.get(d.companyKey)?.contacts ?? 1 : 1;
        return companyF === "multi" ? n > 1 : n <= 1;
      },
      status: (_l, d) => statusF === "all" || d.status === statusF,
      where: (_l, d) => whereF === "all" || d.where === whereF,
      month: (l, d) => !periodSet.size || monthsOf(l, d).some((m) => periodSet.has(periodKeyOf(m, periodKind))),
      rule: (l) => !ruleF || !ruleFacts || ruleMatches(ruleF, l, ruleFacts.get(l.key)!, undefined, rawIndex?.get(l.key) ?? ""),
      level: (_l, d) => levelF === "all" || d.level === levelF,
      contact: (_l, d) => contactF === "all" || d.contact === contactF
        || (contactF === "untouched" && (d.contact === "never" || d.contact === "unknown"))
        // "Contact made" means any real conversation, whatever its outcome.
        || (contactF === "made" && (d.contact === "meeting" || d.contact === "no")),
      fn: (_l, d) => fnF === "all" || d.fn === fnF,
      dates: (_l, d) => dateF === "all" || d.dateKind === dateF,
      search: (_l, d) => !q || matchesKeywords(d.hay, kq),
      ready: (_l, d) => !readyOnly || (isGreenLit(d.lane) && NEEDS.has(d.standing)),
      lane: (_l, d) => laneF === "all" || (laneF === "green" ? isGreenLit(d.lane) : d.lane === laneF),
      standing: (_l, d) => (standingF === "all" || (standingF === "needs" ? NEEDS.has(d.standing) : standingF === "noseq" ? NO_SEQUENCE.has(d.standing) : d.standing === standingF))
        && !(hideActive && d.standing === "active"),
      partner: (l) => !partnerKeys || partnerKeys.has(l.key),
      seen: (l) => seenF === "all" || (seenF === "only" ? seenMap.has(l.key) : !seenMap.has(l.key)),
      listed: (l) => {
        if (listFEff === "all") return true;
        const on = listedKeys.get(l.key);
        return !on || (listFEff !== "any" && !on.includes(listFEff));
      },
      visited: (l) => !visitedOnly || !!l.webVisits?.visited,
      spoke: (l) => !spokeF || (spokeF === "unchecked" ? !wasChecked(l.standing) : wasChecked(l.standing) && l.standing?.level === spokeF),
      notes: (l) => nq.empty || matchesKeywords(`${(l.notes || "").toLowerCase()} \u0001${rawIndex?.get(l.key) ?? ""}`, nq),
      source: (l) => sourceF === "all" || l.source === sourceF,
      tier: (l) => tierF === "all" || (tierF === TOP ? TOP_TIER_SET.has(l.tier) : l.tier === tierF),
      line: (_l, d) => lineF === "all" || d.line === lineF,
      dyn: (_l, d) => dynF === "all" || d.dyn === dynF,
      m365: (_l, d) => m365F === "all" || (m365F === "none" ? d.m365 === "" : d.m365 === m365F),
      industry: (_l, d) => (industryF === "all" || d.industry === industryF)
        && !(exclIndustries.length && d.industry && exclIndustries.includes(d.industry)),
      size: (_l, d) => sizeF === "all" || d.sizeKey === sizeF,
      apollo: (_l, d) => {
        switch (apolloF) {
          case "all": return true;
          case "active": return d.active;
          case "finished": return d.finished;
          case "never-sequenced": return !d.sequenced;
          case "called": return d.calls > 0;
          case "never-called": return d.calls === 0;
          case "never-reached": return d.calls > 0 && !d.reached;
          case "no-record": return !d.has;
        }
      },
      seq: (l) => seqF === "all" || (l.apollo?.sequences ?? []).some((x) => x.name === seqF),
      owner: (_l, d) => ownerF === "all" || (ownerF === "none" ? d.owners.length === 0 : d.owners.includes(ownerF)),
      plan: (l) => planF === "all"
        || (planF === "none" ? !l.plan : l.plan?.status === planF),
      planSeq: (l) => planSeqF === "all" || l.plan?.sequence === planSeqF,
      files: (_l, d) => filesF === "all"
        || (filesF === "2c" ? d.files >= 2 && d.segs > 1 : d.files >= Number(filesF) && (filesF !== "1" || d.files === 1)),
      fileName: (l) => !fileSet.size || l.sourceFiles.some((f) => fileSet.has(f)),
      date: (l) => {
        if (fromT === null && toT === null) return true;
        // The CSV's own date (the date the file states, else when it was
        // uploaded), so a range walks back through the files by month.
        const arr = derived.get(l.key)!.arrival;
        const t = Date.parse(arr.approx || arr.manual || l.receivedOn ? `${arr.date}T12:00:00` : l.firstSeenAt);
        return (fromT === null || t >= fromT) && (toT === null || t <= toT);
      },
    };
    return t;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ruleF, ruleFacts, periodSet, periodKind, fileMonthMap, inApolloF, verdictF, companyF, companyStats, contactF, levelF, fnF, dateF, statusF, q, kq, nq, rawIndex, standingF, laneF, readyOnly, sourceF, tierF, lineF, dynF, m365F, industryF, sizeF, apolloF, seqF, ownerF, planF, planSeqF, filesF, fileSet, fromT, toT, partnerKeys, exclIndustries, hideActive, visitedOnly, spokeF, listFEff, listedKeys, whereF, seenF, seenMap]);

  // Each lead's filters are evaluated ONCE per change, recording whether it
  // passes all of them ("") or fails exactly one (that key) or more (null).
  // A faceted count for key K is then "fails nothing, or fails only K" —
  // the same answer as re-running every other filter, without ~17 full
  // passes over the lead set per keystroke.
  const failOf = useMemo(() => {
    const m = new Map<string, Key | "" | null>();
    for (const l of leads) {
      const d = derived.get(l.key)!;
      let miss: Key | "" | null = "";
      for (const k in tests) {
        if (tests[k as Key](l, d)) continue;
        if (miss === "") { miss = k as Key; continue; }
        miss = null; break;
      }
      m.set(l.key, miss);
    }
    return m;
  }, [leads, derived, tests]);
  const passes = (l: StoredLead, skip?: Key) => {
    const f = failOf.get(l.key);
    return f === "" || (skip !== undefined && f === skip);
  };

  /** Every lead passing every filter EXCEPT the spoken-before one, so its
   *  own option counts don't collapse to what it has already narrowed. */
  const rowsExceptSpoke = useMemo(() => leads.filter((l) => passes(l, "spoke")), [leads, failOf]);

  // For the picked months: how many matching leads came in on that month's
  // files, and how many of those were first seen in an earlier month. Shown
  // under the strip so the two counts can't be mistaken for missing leads.
  const monthSplit = useMemo(() => {
    if (!periodSet.size || periodKind === "all") return null;
    const fm = fileMonthMap ?? (() => {
      const dm = fileDates(leads);
      return new Map([...dm].map(([f, dd]) => [f, fileMonthKey(f, dd)] as [string, string]));
    })();
    const hit = (m: string) => periodSet.has(periodKeyOf(m, periodKind));
    let inFiles = 0, earlier = 0;
    for (const l of leads) {
      if (!passes(l, "month")) continue;
      const d = derived.get(l.key)!;
      const viaFile = l.sourceFiles.some((f) => { const m = fm.get(f); return !!m && hit(m); });
      if (!viaFile) continue;
      inFiles++;
      if (!hit(d.month)) earlier++;
    }
    return { inFiles, earlier };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodSet, periodKind, fileMonthMap, leads, derived, failOf]);

  const filtered = useMemo(() => {
    const out = leads.filter((l) => passes(l));
    const d = (l: StoredLead) => derived.get(l.key)!;
    const cmp: Record<SortKey, (a: StoredLead, b: StoredLead) => number> = {
      received: (a, b) => cmpStr(d(b).arrival.date, d(a).arrival.date) || cmpStr(b.lastSeenAt, a.lastSeenAt),
      last: (a, b) => cmpStr(b.lastSeenAt, a.lastSeenAt),
      first: (a, b) => cmpStr(b.firstSeenAt, a.firstSeenAt),
      company: (a, b) => (a.company || "￿").localeCompare(b.company || "￿"),
      files: (a, b) => d(b).files - d(a).files || cmpStr(b.lastSeenAt, a.lastSeenAt),
      // A lead with no score sinks rather than being read as 0.
      score: (a, b) => (b.score ?? -1) - (a.score ?? -1),
      calls: (a, b) => d(b).calls - d(a).calls,
      // Leads with no upcoming date sink below every dated one.
      nextdate: (a, b) => cmpStr(d(a).nextDate?.iso ?? "\uffff", d(b).nextDate?.iso ?? "\uffff"),
      // Undated leads sink, never read as the oldest date.
      added: (a, b) => cmpStr(d(b).addedAt || "", d(a).addedAt || ""),
      taskdone: (a, b) => cmpStr(d(b).taskDoneAt || "", d(a).taskDoneAt || ""),
    };
    return out.sort(cmp[sort]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, derived, tests, sort]);

  /** Counts for one facet, honouring every OTHER filter. */
  function facet(skip: Key, keyOf: (l: StoredLead, d: Derived) => string | string[]): Map<string, number> {
    const m = new Map<string, number>();
    for (const l of leads) {
      if (!passes(l, skip)) continue;
      const k = keyOf(l, derived.get(l.key)!);
      for (const v of Array.isArray(k) ? k : [k]) m.set(v, (m.get(v) || 0) + 1);
    }
    return m;
  }

  // Per Jack: "i need to see how many leads have been scanned against
  // apollo also and where they stand". Always visible, honouring every
  // other filter, so it answers for whatever slice is on screen.
  const standingCounts = useMemo(() => {
    const m = facet("standing", (_l, d) => d.standing);
    const by = Object.fromEntries(STANDING_ORDER.map((k) => [k, m.get(k) || 0])) as Record<Standing, number>;
    const total = STANDING_ORDER.reduce((n, k) => n + by[k], 0);
    return { by, total, checked: total - by.unchecked, needs: by.finished + by.none + by.out, noseq: by.none + by.out };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, derived, tests]);

  /** Every uploaded CSV, newest first, with how many leads match the other filters. */
  const fileOptions = useMemo(() => {
    const m = facet("fileName", (l) => l.sourceFiles);
    const first = new Map<string, string>();
    for (const l of leads) for (const f of l.sourceFiles) {
      const at = l.fileSeen?.find((x) => x.file === f)?.at || l.firstSeenAt || "";
      if (!first.has(f) || at > first.get(f)!) first.set(f, at);
    }
    return [...m.entries()].sort((a, b) => (first.get(b[0]) || "").localeCompare(first.get(a[0]) || "") || a[0].localeCompare(b[0]));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, derived, tests]);

  const ownerCounts = useMemo(() => facet("owner", (_l, d) => (d.owners.length ? d.owners : ["none"])),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [leads, derived, tests]);

  /** Every month a CSV is dated, newest first, counted against the other filters. */
  const periodOptions = useMemo(() => (periodKind === "all" ? [] :
    [...facet("month", (l, d) => [...new Set(monthsOf(l, d).map((m) => periodKeyOf(m, periodKind)))]).entries()].sort((a, b) => b[0].localeCompare(a[0]))),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [leads, derived, tests, periodKind, fileMonthMap]);
  // Per Jack: "select all the files from last october to this may". A
  // From/To pair selects every period between them, oldest to newest.
  const rangeKeys = useMemo(() => periodOptions.map(([k]) => k).filter((k) => k && !k.startsWith("0000")).sort(), [periodOptions]);
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");
  const pickRange = (from: string, to: string) => {
    setRangeFrom(from); setRangeTo(to);
    if (!from && !to) { setPeriodKeys([]); return; }
    const lo = from || rangeKeys[0], hi = to || rangeKeys[rangeKeys.length - 1];
    const [a, b] = lo <= hi ? [lo, hi] : [hi, lo];
    setPeriodKeys(rangeKeys.filter((k) => k >= a && k <= b));
  };
  const dynCounts = useMemo(() => {
    const out: Record<string, number> = { all: 0 };
    if (!isDynLine) return out;
    for (const [k, n] of facet("dyn", (_l, d) => d.dyn ?? "").entries()) { if (!k) continue; out[k] = n; out.all += n; }
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, derived, tests, isDynLine]);
  const m365Counts = useMemo(() => {
    const out: Record<string, number> = { all: 0 };
    if (!isM365Line) return out;
    // NOT_M365 is a sentinel: a lead on another product line is not part of
    // this breakdown at all, which is different from an M365 lead that
    // matches none of the four ("none", counted and selectable).
    const NOT_M365 = "\u0000";
    for (const [k, n] of facet("m365", (_l, d) => (d.m365 === null ? NOT_M365 : d.m365 || "none")).entries()) {
      if (k === NOT_M365) continue;
      out[k] = n; out.all += n;
    }
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, derived, tests, isM365Line]);
  const lineCounts = useMemo(() => [...facet("line", (_l, d) => d.line).entries()].sort((a, b) => b[1] - a[1]),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [leads, derived, tests]);

  /** The uploaded files filed under the month each CSV is dated, newest
   *  month first. A file's date is the date in its name ("Book9-30",
   *  "10-1-26 big") when it states one, else the date its leads say they
   *  were received, else the upload date. */
  const fileDateMap = useMemo(() => fileDates(leads), [leads]);
  const fileMonths = useMemo(() => {
    const groups = new Map<string, [string, number, string][]>();
    for (const [f, n] of fileOptions) {
      const d = fileDateMap.get(f) || "";
      const mk = fileMonthKey(f, d);
      if (!groups.has(mk)) groups.set(mk, []);
      groups.get(mk)!.push([f, n, d]);
    }
    for (const list of groups.values()) list.sort((a, b) => b[2].localeCompare(a[2]) || (sheetNumberOf(b[0]) ?? 0) - (sheetNumberOf(a[0]) ?? 0) || a[0].localeCompare(b[0]));
    return [...groups.entries()].sort((a, b) => (b[0] || "").localeCompare(a[0] || ""));
  }, [fileOptions, fileDateMap]);

  const laneCounts = useMemo(() => {
    const m = facet("lane", (_l, d) => d.lane);
    const by = Object.fromEntries(LANE_ORDER.map((k) => [k, m.get(k) || 0])) as Record<Lane, number>;
    let ready = 0;
    for (const l of leads) {
      if (!passes(l, "ready")) continue;
      const d = derived.get(l.key)!;
      if (isGreenLit(d.lane) && NEEDS.has(d.standing)) ready++;
    }
    return { by, ready, green: LANE_ORDER.filter(isGreenLit).reduce((n, k) => n + by[k], 0), total: LANE_ORDER.reduce((n, k) => n + by[k], 0) };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, derived, tests]);

  // Facets are computed only while the panel is open — at 25,000 leads a
  // dozen of them is real work, and nobody reads a count they cannot see.
  const facets = useMemo(() => {
    if (!filtersOpen) return null;
    return {
      line: facet("line", (_l, d) => d.line),
      industry: facet("industry", (_l, d) => d.industry),
      size: facet("size", (_l, d) => d.sizeKey),
      apollo: facet("apollo", (_l, d) => [
        ...(d.active ? ["active"] : []), ...(d.finished ? ["finished"] : []),
        d.sequenced ? "" : "never-sequenced", d.calls > 0 ? "called" : "never-called",
        d.calls > 0 && !d.reached ? "never-reached" : "",
        d.has ? "" : "no-record",
      ].filter(Boolean)),
      seq: facet("seq", (l) => (l.apollo?.sequences ?? []).map((x) => x.name)),
      plan: facet("plan", (l) => (l.plan ? l.plan.status : "none")),
      planSeq: facet("planSeq", (l) => (l.plan ? [l.plan.sequence] : [])),
      files: facet("files", (_l, d) => [d.files === 1 ? "1" : "", d.files >= 2 ? "2" : "", d.files >= 2 && d.segs > 1 ? "2c" : "", d.files >= 3 ? "3" : ""].filter(Boolean)),
      fileName: facet("fileName", (l) => l.sourceFiles),
      month: facet("month", (_l, d) => d.month),
      fn: facet("fn", (_l, d) => d.fn),
      dates: facet("dates", (_l, d) => d.dateKind),
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtersOpen, leads, derived, tests]);

  // The verdict strip is a facet like any other: each count is what that
  // bucket would show given every OTHER filter.
  const whereCounts = useMemo(() => {
    const m: Record<Where, number> = { nowhere: 0, active: 0, no: 0, talking: 0 };
    for (const l of leads) if (passes(l, "where")) m[derived.get(l.key)!.where]++;
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, derived, tests]);
  const verdictCounts = useMemo(() => {
    const m: Record<Verdict, number> = { strong: 0, review: 0, bad: 0 };
    for (const l of leads) if (passes(l, "verdict")) m[derived.get(l.key)!.verdict]++;
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, derived, tests]);

  const contactCounts = useMemo(() => {
    const m = Object.fromEntries(CONTACT_ORDER.map((x) => [x, 0])) as Record<ContactState, number>;
    for (const l of leads) if (passes(l, "contact")) m[derived.get(l.key)!.contact]++;
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, derived, tests]);

  const levelCounts = useMemo(() => {
    const m = Object.fromEntries(LEVEL_ORDER.map((x) => [x, 0])) as Record<TitleLevel, number>;
    for (const l of leads) if (passes(l, "level")) m[derived.get(l.key)!.level]++;
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, derived, tests]);

  const inApolloCounts = useMemo(() => {
    const m = { in: 0, not: 0 };
    for (const l of leads) if (passes(l, "inApollo")) m[derived.get(l.key)!.inApollo ? "in" : "not"]++;
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, derived, tests]);

  // Per Jack: the Scanner filter shows how many leads came from each one.
  const sourceCounts = useMemo(() => {
    const m: Record<LeadSource, number> = { main: 0, smc: 0, csp: 0 };
    for (const l of leads) if (passes(l, "source") && l.source in m) m[l.source]++;
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, derived, tests]);

  const tiers = useMemo(() => [...new Set(leads.map((l) => l.tier).filter(Boolean))].sort(), [leads]);
  const ageDays = useMemo(() => syncAgeDays(leads), [leads]);

  useEffect(() => { setPage(1); }, [tests, sort, pageSize]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  // A check can move leads out of the active filter; never sit past the end.
  const page = Math.min(pageRaw, pages);
  const shown = filtered.slice((page - 1) * pageSize, page * pageSize);
  // Per Jack: "only have summarized note visible". The raw CSV note is not
  // shown in this table at all; it lives in the lead record, behind its own
  // password (lib/rawNoteLock.ts).
  const allShownSelected = shown.length > 0 && shown.every((l) => selected.has(l.key));
  const selectedLeads = useMemo(() => leads.filter((l) => selected.has(l.key)), [leads, selected]);

  /* ---- active filter chips ---- */
  const chips: { label: string; clear: () => void }[] = [];
  if (readyOnly) chips.push({ label: "Ready to sequence", clear: () => setReadyOnly(false) });
  if (partnerF) chips.push({ label: "⚑ Wants a partner", clear: () => setPartnerF(false) });
  if (seenF !== "all") chips.push({ label: seenF === "only" ? "↺ Seen on 2+ files" : "First time seen only", clear: () => setSeenF("all") });
  if (listFEff !== "all") chips.push({ label: listFEff === "any" ? "Hiding leads on a list" : `Hiding leads on ${listIndex.lists.find((x) => x.id === listFEff)?.name ?? "a list"}`, clear: () => setListF("all") });
  if (laneF !== "all") chips.push({ label: `Email: ${laneF === "green" ? "Green-lit" : LANE_META[laneF].label}`, clear: () => setLaneF("all") });
  if (standingF !== "all") chips.push({ label: `Apollo: ${standingF === "needs" ? "Needs a sequence" : standingF === "noseq" ? "Never sequenced" : STANDING_META[standingF].label}`, clear: () => setStandingF("all") });
  if (!nq.empty) chips.push({ label: `Notes: ${noteSearch.trim()}`, clear: () => setNoteSearch("") });
  if (inApolloF !== "all") chips.push({ label: inApolloF === "in" ? "Already in Apollo" : "Not in Apollo", clear: () => setInApolloF("all") });
  if (whereF !== "all") chips.push({ label: WHERE_META[whereF].label, clear: () => setWhereF("all") });
  if (contactF !== "all") chips.push({ label: contactF === "untouched" ? "Never touched (no outreach on record)" : CONTACT_META[contactF].label, clear: () => setContactF("all") });
  if (levelF !== "all") chips.push({ label: `Position: ${LEVEL_META[levelF].label}`, clear: () => setLevelF("all") });
  if (fnF !== "all") chips.push({ label: FUNCTION_META[fnF].label, clear: () => setFnF("all") });
  if (verdictF !== "all") chips.push({ label: VERDICT_META[verdictF].label, clear: () => setVerdictF("all") });
  if (companyF !== "all") chips.push({ label: companyF === "multi" ? "2+ leads at the company" : "Only lead at the company", clear: () => setCompanyF("all") });
  if (periodKeys.length) {
    const ks = [...periodKeys].sort();
    chips.push({ label: ks.length > 2 ? `Received ${periodLabel(ks[0], periodKind)} – ${periodLabel(ks[ks.length - 1], periodKind)} (${ks.length} ${periodKind === "quarter" ? "quarters" : periodKind === "year" ? "years" : "months"})` : `Received ${ks.map((k) => periodLabel(k, periodKind)).join(" + ")}`, clear: () => setPeriodKey("all") });
  }
  if (ruleF) chips.push({ label: `Asked: ${ruleParts(ruleF).map((p) => p.label).join(" · ")}`, clear: () => setRuleF(null) });
  if (dateF !== "all") chips.push({ label: DATE_LABEL[dateF], clear: () => setDateF("all") });
  if (statusF !== "all") chips.push({ label: `Status: ${STATUS_META[statusF].label}`, clear: () => setStatusF("all") });
  if (sourceF !== "all") chips.push({ label: LEAD_SOURCE_META[sourceF].label, clear: () => setSourceF("all") });
  if (tierF !== "all") chips.push({ label: tierF === TOP ? "Top tier" : tierF, clear: () => setTierF("all") });
  if (lineF !== "all") chips.push({ label: lineF, clear: () => { setLineF("all"); setDynF("all"); } });
  if (dynF !== "all") chips.push({ label: DYNAMICS_TAB_META[dynF].label, clear: () => setDynF("all") });
  if (m365F !== "all") chips.push({ label: m365F === "none" ? "No M365 sub-category" : M365_TOPIC_META[m365F].label, clear: () => setM365F("all") });
  if (industryF !== "all") chips.push({ label: `Industry: ${industryF}`, clear: () => setIndustryF("all") });
  for (const x of exclIndustries) chips.push({ label: `Not ${x}`, clear: () => setExclIndustries((v) => v.filter((y) => y !== x)) });
  if (hideActive) chips.push({ label: "Hiding active in a sequence", clear: () => setHideActive(false) });
  if (visitedOnly) chips.push({ label: `🌐 Visited ${TRACKED_DOMAIN}`, clear: () => setVisitedOnly(false) });
  if (spokeF) chips.push({ label: `💬 ${spokeF === "unchecked" ? "Not checked for prior contact" : SPOKE_META[spokeF as SpokeLevel].label}`, clear: () => setSpokeF("") });
  if (sizeF !== "all") chips.push({ label: `Employees: ${SIZE_BUCKETS.find((b) => b.key === sizeF)?.label ?? "unknown"}`, clear: () => setSizeF("all") });
  if (apolloF !== "all") chips.push({ label: APOLLO_LABEL[apolloF], clear: () => setApolloF("all") });
  if (seqF !== "all") chips.push({ label: `In: ${seqF}`, clear: () => setSeqF("all") });
  if (ownerF !== "all") chips.push({ label: ownerF === "none" ? "No sequence owner" : `${ownerF}'s sequences`, clear: () => setOwnerF("all") });
  if (planF !== "all") chips.push({ label: PLAN_LABEL[planF], clear: () => setPlanF("all") });
  if (planSeqF !== "all") chips.push({ label: `Headed for: ${planSeqF}`, clear: () => setPlanSeqF("all") });
  if (filesF !== "all") chips.push({ label: FILES_LABEL[filesF], clear: () => setFilesF("all") });
  if (fileKeys.length) chips.push({ label: fileKeys.length === 1 ? `File: ${fileKeys[0]}` : `Files: ${fileKeys.length} picked`, clear: () => setFileKeys([]) });
  if (from || to) chips.push({ label: `CSV date ${from || "…"} → ${to || "…"}`, clear: () => { setFrom(""); setTo(""); } });
  // How many of the More filters panel's own filters are on — the badge on
  // its button. The open filters and the tiles show their own state.
  const moreCount = [lineF, tierF, levelF, fnF, industryF, sizeF, companyF, seqF, ownerF, inApolloF, dateF, filesF, planF, planSeqF]
    .filter((v) => v !== "all").length + (from || to ? 1 : 0);
  const clearAll = () => chips.forEach((c) => c.clear());

  /* ---- actions ---- */
  function toggle(key: string) {
    setSelected((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  }
  function selectPage() {
    setSelected((s) => {
      const n = new Set(s);
      if (allShownSelected) shown.forEach((l) => n.delete(l.key)); else shown.forEach((l) => n.add(l.key));
      return n;
    });
  }

  /** Per Jack: "make sure i am not reuploading leads that have already been
   *  uploaded in apollo". Anyone already in Apollo is left out of every
   *  export, and the button says how many. */
  const notInApollo = (set: StoredLead[]) => set.filter((l) => !derived.get(l.key)?.exportBlocked);
  async function exportSet(set: StoredLead[], label: string) {
    const clean = notInApollo(set);
    if (!clean.length || exporting) return;
    setExporting(true);
    try { await downloadCampaignCSV(clean, companyProfiles, label); } finally { setExporting(false); }
  }

  // Per Jack: check "this mass or one by one select page what not" — the
  // selection when there is one, otherwise everything matched.
  const weekAgo = useMemo(() => new Date(Date.now() - 7 * 86_400_000).toISOString(), [check?.finished]);
  const checkBase = selected.size ? selectedLeads : filtered;
  // Strong Signal first, then a batch at a time — Apollo allows 400
  // lookups an hour, so "next 400" is the natural unit at 38,000 leads.
  const checkDue = useMemo(() => {
    const due = recheck ? [...checkBase] : checkBase.filter((l) => !(l.apolloCheckedAt && l.apolloCheckedAt > weekAgo));
    const rank = (l: StoredLead) => ({ strong: 0, review: 1, bad: 2 })[verdictOf(l.tier)];
    return due.sort((a, b) => rank(a) - rank(b));
  }, [checkBase, recheck, weekAgo]);
  const checkTargets = useMemo(() => (batchN && !selected.size ? checkDue.slice(0, batchN) : checkDue), [checkDue, batchN, selected.size]);
  // Per Jack: "selected the months … its not giving me all them". Say where
  // every filtered lead went, so the check always adds up to what is shown.
  const checkMix = useMemo(() => {
    const weekDone = recheck ? 0 : checkBase.length - checkDue.length;
    const noQuery = checkDue.filter((l) => !String(l.email || "").includes("@") && String(l.contact || "").trim().split(/\s+/).length < 2).length;
    return { total: checkBase.length, weekDone, noQuery, later: checkDue.length - checkTargets.length };
  }, [checkBase, checkDue, checkTargets, recheck]);
  const checkCounts = useMemo(() => {
    let found = 0, notFound = 0, unchecked = 0;
    for (const l of leads) {
      if (!l.apolloCheckedAt) unchecked++;
      else if (l.apollo?.live) found++;
      else notFound++;
    }
    return { found, notFound, unchecked };
  }, [leads]);
  const checking = !!check && !check.finished;

  // Per Jack: "apollo enrichment for company data is very powerful". The
  // companies behind the selection (or everything matched) that have no
  // profile yet, looked up once each, credit cost stated before anything runs.
  const [enriching, setEnriching] = useState(false);
  const [enrichNote, setEnrichNote] = useState("");
  // Bumped after each run so the credit meter re-reads the ledger.
  const [enrichRuns, setEnrichRuns] = useState(0);
  const enrichTargets = useMemo(() => {
    const pool = selected.size ? leads.filter((l) => selected.has(l.key)) : filtered;
    return companiesNeedingEnrichment(pool.map((l) => ({ company: l.company, email: l.email })), companyProfiles);
  }, [selected, leads, filtered, companyProfiles]);
  async function runEnrich() {
    if (!onEnrichCompanies || enriching || !enrichTargets.length) return;
    // Ask the budget before asking Jack: refusing after he has confirmed a
    // spend reads as a failure. The real stop is inside
    // enrichCompaniesViaApollo; this just keeps the dialog honest.
    const ledger = await loadCreditLedger();
    const left = creditsLeft(ledger);
    if (left <= 0) {
      setEnrichNote(`Apollo credit budget reached — ${spentInMonth(ledger).toLocaleString()} of ${ledger.cap.toLocaleString()} used this month. Raise the cap below to continue.`);
      setEnrichRuns((v) => v + 1);
      return;
    }
    const n = Math.min(enrichTargets.length, MAX_COMPANY_BATCH, left);
    if (!await confirmAction(`Enrich ${n.toLocaleString()} compan${n === 1 ? "y" : "ies"} from Apollo? This will consume up to ${n.toLocaleString()} Apollo credits (no charge for any not found).${enrichTargets.length > n ? ` The first ${n} of ${enrichTargets.length.toLocaleString()} per click.` : ""} You have ${left.toLocaleString()} left in this month's budget of ${ledger.cap.toLocaleString()}.`)) return;
    setEnriching(true); setEnrichNote("");
    const pool = selected.size ? leads.filter((l) => selected.has(l.key)) : filtered;
    const r = await onEnrichCompanies(pool);
    setEnriching(false);
    setEnrichRuns((n) => n + 1);
    setEnrichNote(`Apollo: ${r.found} found, ${r.missed} not found${r.errors ? `, ${r.errors} failed${r.message ? ` (${r.message})` : ""}` : ""}.`);
  }

  // Website visits: per Jack, "if their company searched us and we have a
  // contact there". Only leads a live Apollo check has matched carry the
  // company id this needs.
  const [visits, setVisits] = useState<VisitProgress | null>(null);
  const [visitErr, setVisitErr] = useState("");
  const visitAbort = useRef<AbortController | null>(null);
  const visitPool = useMemo(() => (selected.size ? leads.filter((l) => selected.has(l.key)) : filtered), [selected, leads, filtered]);
  const visitOrgs = useMemo(() => orgIdsOf(visitPool), [visitPool]);
  async function runVisits() {
    if (!onCheckVisits || (visits && !visits.finished) || !visitOrgs.length) return;
    const ac = new AbortController(); visitAbort.current = ac; setVisitErr("");
    try { setVisits(await onCheckVisits(visitPool, setVisits, ac.signal)); }
    catch (e) { setVisitErr(e instanceof Error ? e.message : String(e)); setVisits(null); }
    finally { visitAbort.current = null; }
  }

  // Per Jack: note at upload whether we have already spoken with the
  // person or their company, before adding them to a sequence again.
  const [spoke, setSpoke] = useState<StandingProgress | null>(null);
  const [spokeRunning, setSpokeRunning] = useState(false);
  const spokeStop = useRef<{ stopped: boolean }>({ stopped: false });
  const spokePool = useMemo(() => (selected.size ? leads.filter((l) => selected.has(l.key)) : filtered), [selected, leads, filtered]);
  async function runSpoke() {
    if (!onCheckStanding || spokeRunning || !spokePool.length) return;
    const sig = { stopped: false }; spokeStop.current = sig;
    setSpokeRunning(true); setSpoke(null);
    try { setSpoke(await onCheckStanding(spokePool, setSpoke, undefined, sig)); }
    finally { setSpokeRunning(false); }
  }

  async function runCheck(only?: StoredLead[]) {
    const targets = only ?? checkTargets;
    if (!onCheckLeads || checking || !targets.length) return;
    const ac = new AbortController();
    checkAbort.current = ac;
    setCheckError("");
    setCheck({ total: targets.length, done: 0, found: 0, notFound: 0, skipped: 0, errors: 0, finished: false });
    try {
      const p = await onCheckLeads(targets, setCheck, ac.signal);
      setCheck({ ...p, finished: true });
    } catch (e) {
      setCheckError(e instanceof Error ? e.message : String(e));
      setCheck((x) => (x ? { ...x, finished: true } : x));
    } finally { checkAbort.current = null; }
  }

  async function runPull() {
    if (!onPullApollo || pull && !pull.done) return;
    const ac = new AbortController();
    pullAbort.current = ac;
    setPullError("");
    setPull({ pages: 0, scanned: 0, kept: 0, reachedDate: "", done: false, hitCeiling: false });
    try {
      const p = await onPullApollo(pullMonths, (x) => setPull(x), ac.signal);
      setPull({ ...p, done: true });
    } catch (e) {
      setPullError(e instanceof Error ? e.message : String(e));
      setPull((x) => (x ? { ...x, done: true } : x));
    } finally { pullAbort.current = null; }
  }

  async function exportLookupList() {
    const rows = leadsToSync(leads).map((l) => ({ Email: l.email, Name: l.contact, Company: l.company }));
    await downloadBlob(toCSV(rows, ["Email", "Name", "Company"] as const),
      `apollo-lookup-${rows.length}-${new Date().toISOString().slice(0, 10)}.csv`);
  }

  /** Emails worth paying a verifier for: in the current filter (or the
   *  selection), not already green-lit or confirmed bad, and with no fresh
   *  verifier result. Apollo's free check should run first — it settles
   *  every address Apollo already holds. */
  const verifyBase = selected.size ? selectedLeads : filtered;
  const toVerify = useMemo(() => emailsToVerify(
    verifyBase.filter((l) => { const ln = derived.get(l.key)?.lane; return ln === "unverified" || ln === "catch-all-call"; }),
    checkIndex,
  ), [verifyBase, derived, checkIndex]);
  async function exportForVerifier() {
    if (!toVerify.length) return;
    const rows = toVerify.map((l) => {
      const [first, ...rest] = (l.contact || "").trim().split(/\s+/);
      return { Email: l.email.trim(), "First Name": first || "", "Last Name": rest.join(" "), Company: l.company };
    });
    await downloadBlob(toCSV(rows, ["Email", "First Name", "Last Name", "Company"] as const),
      `emails-to-verify-${rows.length}-${new Date().toISOString().slice(0, 10)}.csv`);
  }
  async function importVerifierFile(files: FileList | null) {
    if (!files?.length || !onImportVerifier) return;
    try {
      const parsed = await Promise.all([...files].map((f) => parseCSVFile(f)));
      const r = await onImportVerifier(parsed as ParsedFile[]);
      if (!r.mapping.email || !r.mapping.status) {
        setVerifyNote(`Couldn't read that file: no ${!r.mapping.email ? "email" : "status/result"} column found.`);
        return;
      }
      setVerifyNote(`Imported ${r.checks.length.toLocaleString()} results: ${r.byStatus.valid} valid · ${r.byStatus["catch-all"]} catch-all · ${r.byStatus.risky + r.byStatus.unknown} risky/unknown · ${r.byStatus.invalid} invalid${r.skipped ? ` · ${r.skipped} rows skipped` : ""}${r.mapping.score ? "" : " · no score column, so catch-alls stay call-first unless Apollo allows them"}.`);
    } catch (e) {
      setVerifyNote(e instanceof Error ? e.message : String(e));
    }
  }

  const [engageNote, setEngageNote] = useState("");
  const [hubspotBusy, setHubspotBusy] = useState(false);
  async function pullHubspot() {
    if (!onPullHubspot || hubspotBusy) return;
    setHubspotBusy(true);
    try {
      const r = await onPullHubspot(setEngageNote);
      setEngageNote(r.pulled
        ? `Read ${r.pulled.toLocaleString()} companies on a deal or already a customer from HubSpot${r.truncated ? ` (stopped early — HubSpot reports ${r.total.toLocaleString()})` : ""}. Leads at those companies are now Account manager only: kept and visible, never downloaded, never in "needs a sequence". Run the Sequence Scanner to pull any of them out of a live sequence.`
        : "HubSpot returned no companies with a deal. Nothing changed.");
    } catch (e) {
      const err = e as { code?: string; message?: string };
      setEngageNote(
        err?.code === "unsupported" ? "The live HubSpot pull only works inside the claude.ai viewer, where your own HubSpot connector is available. The CSV import works anywhere."
        : err?.code === "not_connected" ? "HubSpot isn't connected for this page. Connect it in your claude.ai connector settings, then allow it when asked."
        : err?.message || String(e));
    } finally {
      setHubspotBusy(false);
    }
  }
  async function importEngagementFile(files: FileList | null) {
    if (!files?.length || !onImportEngagements) return;
    try {
      const parsed = await Promise.all([...files].map((f) => parseCSVFile(f)));
      const r = await onImportEngagements(parsed as ParsedFile[]);
      const parts = Object.entries(r.bySource).map(([k, n]) => `${n.toLocaleString()} ${ENGAGEMENT_SOURCE_META[k as keyof typeof ENGAGEMENT_SOURCE_META]?.label ?? k}`);
      setEngageNote(r.imported
        ? `Imported ${r.imported.toLocaleString()} deals and meetings (${parts.join(" · ")})${r.skipped ? ` · ${r.skipped} rows skipped` : ""}. Leads they cover are now Account manager only.`
        : `Nothing imported${r.skipped ? ` — ${r.skipped} rows had no source or nothing to match on` : ""}. The file needs Source, Company, Domain or Email columns.`);
    } catch (e) {
      setEngageNote(e instanceof Error ? e.message : String(e));
    }
  }

  async function importSyncFile(files: FileList | null) {
    if (!files?.length || !onApplySync || syncing) return;
    setSyncing(true); setSyncReport(null);
    try {
      const parsed = await Promise.all([...files].map((f) => parseCSVFile(f)));
      setSyncReport(await onApplySync(parsed as ParsedFile[]));
    } catch (e) {
      setSyncReport(e instanceof Error ? e.message : String(e));
    } finally { setSyncing(false); }
  }

  const filterLabel = chips.map((c) => c.label).join(" ") || "all";
  const openLead = openKey ? leads.find((l) => l.key === openKey) : null;

  /* ---- an option list with counts, for a select inside the filter panel ---- */
  const opts = (m: Map<string, number> | undefined, labelOf: (k: string) => string = (k) => k) =>
    [...(m ?? new Map()).entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => (
      <option key={k} value={k}>{labelOf(k)} ({n.toLocaleString()})</option>
    ));

  if (hiddenView) return null;
  if (leads.length === 0) {
    return (
      <>
        <div className="page-head">
          <div><h2>All leads</h2><p className="page-sub">Every lead scanned, from all three scanners.</p></div>
        </div>
        <div className="calm-state">
          <div className="calm-title">Nothing stored yet</div>
          <div className="calm-body">Every lead you scan from here on is kept — all three scanners, every tier.</div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h2>All leads</h2>
          <p className="page-sub">
            {leads.length.toLocaleString()} lead{leads.length === 1 ? "" : "s"} stored from all three scanners
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
          <Customize items={ALL_LEADS_PARTS} hidden={hiddenParts} onChange={setHiddenParts} label="Customize all leads" />
        {onRefreshNotes && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
            {noteRefresh && (
              <span className="muted" aria-live="polite">
                {/* Per Jack (2026-12-07): "want a refresh button so i can make sure the
                    leads are refreshed with notes from the new rules". "0 updated" read
                    as "it didn't work" when it means every note was already current, so
                    the line says what was CHECKED, not only what changed. */}
                {noteRefresh.finished
                  ? noteRefresh.changed
                    ? `✓ Checked ${noteRefresh.total.toLocaleString()} leads · ${noteRefresh.changed.toLocaleString()} note${noteRefresh.changed === 1 ? "" : "s"} rewritten with today's rules`
                    : `✓ Checked ${noteRefresh.total.toLocaleString()} leads · every note already matches today's rules`
                  : `Refreshing notes… ${noteRefresh.done.toLocaleString()} of ${noteRefresh.total.toLocaleString()}`}
              </span>
            )}
            {noteRefresh?.finished && !!noteRefresh.missing?.length && (() => {
              const n = noteRefresh.missing.reduce((t, [, c]) => t + c, 0);
              return (
                <details aria-label="Files to re-upload" style={{ position: "relative" }}>
                  <summary style={{ cursor: "pointer", color: "#9A5B22" }}>
                    {n.toLocaleString()} have no saved CSV row · re-upload {noteRefresh.missing.length.toLocaleString()} file{noteRefresh.missing.length === 1 ? "" : "s"}
                  </summary>
                  <div className="panel" style={{ position: "absolute", right: 0, zIndex: 30, padding: "8px 10px", minWidth: 280, maxHeight: 280, overflowY: "auto" }}>
                    <div className="muted" style={{ marginBottom: 6 }}>These leads were saved before the original CSV rows were kept, so a refresh can't rewrite them. Re-upload just these files:</div>
                    {noteRefresh.missing.map(([f, c]) => <div key={f}>{f} <span className="muted">({c.toLocaleString()})</span></div>)}
                  </div>
                </details>
              );
            })()}
            <button
              className="btn btn-secondary btn-sm"
              disabled={!!noteRefresh && !noteRefresh.finished}
              onClick={onRefreshNotes}
              title="Rewrite every lead's newest note from its saved CSV row with today's rules, no re-upload needed (Main leads are re-graded too; Custom and CSP keep their grade). Apollo data, lists and anything marked not-a-fit are not changed. Leads with no saved row are listed so you know which files to re-upload."
            >↻ Refresh with today's rules</button>
          </div>
        )}
        </div>
      </div>

      {/* ---- Per Jack: "much more straight forward … different views as in by
             month or by quarter … months as a whole should be able to be
             viewed". The time period leads the page; the four questions
             asked most sit right under it; everything else is folded. ---- */}
      {/* One filter card, per Jack (2026-11-20): "much better re design this … more ui
             friendly". Search and grade first, where it stands, then the narrowing
             selects, then the batch month. Every control and its counts are unchanged. */}
      <div className="panel leads-filters" aria-label="Main filters">
        <div className="row">
          <input className="field" placeholder="Search company, contact, email, notes, industry, file…"
                 value={search} onChange={(e) => setSearch(e.target.value)}
                 style={{ flex: 1, minWidth: 220, maxWidth: 420 }} />
          <div className="seg" role="group" aria-label="Verdict">
            <button className={`seg-btn${verdictF === "all" ? " active" : ""}`} onClick={() => setVerdictF("all")}>
              All ({(verdictCounts.strong + verdictCounts.review + verdictCounts.bad).toLocaleString()})
            </button>
            {VERDICT_ORDER.map((v) => (
              <button key={v} className={`seg-btn${verdictF === v ? " active" : ""}`} title={VERDICT_META[v].hint}
                      onClick={() => setVerdictF(v)}>
                {VERDICT_META[v].label} ({verdictCounts[v].toLocaleString()})
              </button>
            ))}
          </div>
          <div className="toolbar-spacer" />
          <span style={{ fontSize: 12.5 }}><b>{filtered.length.toLocaleString()}</b> <span className="muted">of {leads.length.toLocaleString()}</span></span>
          {chips.length > 0 && <button className="btn btn-sm btn-ghost" onClick={clearAll}>Clear all</button>}
        </div>
        <div className="row">
          <span className="row-label">Where it stands</span>
          <div className="seg" role="group" aria-label="Where it stands">
            <button className={`seg-btn${whereF === "all" ? " active" : ""}`} onClick={() => setWhereF("all")}>
              All ({WHERE_ORDER.reduce((n, w) => n + whereCounts[w], 0).toLocaleString()})
            </button>
            {WHERE_ORDER.map((w) => (
              <button key={w} className={`seg-btn${whereF === w ? " active" : ""}`} title={WHERE_META[w].hint} onClick={() => setWhereF(w)}>
                {WHERE_META[w].label} ({whereCounts[w].toLocaleString()})
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <span className="row-label">Narrow to</span>
          <select className="field" aria-label="Product line" value={lineF} onChange={(e) => { setLineF(e.target.value); if (!/dynamics/i.test(e.target.value)) setDynF("all"); if (!/m365|azure/i.test(e.target.value)) setM365F("all"); }}>
            <option value="all">Product line: any</option>
            {lineCounts.map(([k, n]) => <option key={k} value={k}>{k} ({n.toLocaleString()})</option>)}
          </select>
          {isDynLine && (
            <select className="field" aria-label="Dynamics view" value={dynF} style={{ width: "auto" }} onChange={(e) => setDynF(e.target.value as DynamicsTab | "all")}
                    title="The Dynamics breakdown: Business Central / ERP, Sales / CRM / Customer Service, Everything else (F&O, supply chain)">
              <option value="all">All Dynamics 365 ({dynCounts.all.toLocaleString()})</option>
              {DYNAMICS_TAB_ORDER.map((k) => <option key={k} value={k}>{DYNAMICS_TAB_META[k].label} ({(dynCounts[k] || 0).toLocaleString()})</option>)}
            </select>
          )}
          {isM365Line && (
            <select className="field" aria-label="M365 view" value={m365F} style={{ width: "auto" }} onChange={(e) => setM365F(e.target.value as M365Topic | "all" | "none")}
                    title="The M365 / Azure breakdown, the same four the Main Scanner shows: Azure & migrations, Licensing, Copilot, Security & device management. A lead matching none of the four is its own option, so the counts always add up.">
              <option value="all">All M365 / Azure ({m365Counts.all.toLocaleString()})</option>
              {M365_TOPIC_ORDER.map((k) => <option key={k} value={k}>{M365_TOPIC_META[k].label} ({(m365Counts[k] || 0).toLocaleString()})</option>)}
              <option value="none">No sub-category ({(m365Counts.none || 0).toLocaleString()})</option>
            </select>
          )}
          <select className="field" aria-label="Outreach" value={contactF}
                  onChange={(e) => setContactF(e.target.value as ContactState | "all" | "untouched")}
                  title="Has anyone got through? From Apollo's calls and emails.">
            <option value="all">Contacted? any</option>
            <option value="untouched">Never touched ({(contactCounts.never + contactCounts.unknown).toLocaleString()})</option>
            {CONTACT_ORDER.map((x) => <option key={x} value={x}>{CONTACT_META[x].label} ({contactCounts[x].toLocaleString()})</option>)}
          </select>
          <select className="field" aria-label="Scanner" value={sourceF}
                  onChange={(e) => setSourceF(e.target.value as LeadSource | "all")}>
            <option value="all">Scanner: any ({(sourceCounts.main + sourceCounts.smc + sourceCounts.csp).toLocaleString()})</option>
            {(["main", "smc", "csp"] as LeadSource[]).map((s) => <option key={s} value={s}>{LEAD_SOURCE_META[s].label} ({sourceCounts[s].toLocaleString()})</option>)}
          </select>
          <select className="field" aria-label="Uploaded file" value={fileKeys.length === 1 ? fileKeys[0] : fileKeys.length ? "__many" : "all"}
                  onChange={(e) => { if (e.target.value !== "__many") setFileKeys(e.target.value === "all" ? [] : [e.target.value]); }}
                  title="Every CSV you have uploaded, filed under the month it is dated, newest first. Pick several from the Files tab." style={{ maxWidth: 260 }}>
            <option value="all">Uploaded file: any ({fileOptions.length.toLocaleString()})</option>
            {fileKeys.length > 1 && <option value="__many">{fileKeys.length} files picked</option>}
            {fileMonths.map(([mk, files]) => (
              <optgroup key={mk} label={mk ? shortMonthLabel(mk) : "Undated"}>
                {files.map(([f, n, d]) => <option key={f} value={f}>{f}{d ? ` · ${isPreMaySheet(f) ? "~" : ""}${d.slice(5).replace("-", "/")}` : ""} ({n.toLocaleString()})</option>)}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="row" aria-label="Time period">
          <span className="row-label">Batch month</span>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}
             title={`By the date each CSV states, else its upload date. Nothing goes back before ${shortMonthLabel(EARLIEST_MONTH)}: anything older is counted there. Sheet files sit in their estimated month. Click several to group them; click again to take one out.`}>
          <div className="seg" role="group" aria-label="View by">
            {(["month", "quarter", "year", "all"] as const).map((k) => (
              <button key={k} className={`seg-btn${periodKind === k ? " active" : ""}`} aria-pressed={periodKind === k} onClick={() => setPeriodKind(k)}>
                {k === "month" ? "Month" : k === "quarter" ? "Quarter" : k === "year" ? "Year" : "All time"}
              </button>
            ))}
          </div>
          {periodKind !== "all" && (
            <select className="field" aria-label="Count by" value={monthBy} onChange={(e) => setMonthBy(e.target.value as "first" | "any")}
                    title={"First seen: each lead counts once, in the month it first came in.\nAny file: a lead counts in every month one of its CSVs is dated, so a month shows everyone in that month's files, repeats from earlier months included."}>
              <option value="first">Count by: first seen</option>
              <option value="any">Count by: any file it came in on</option>
            </select>
          )}
          {periodKind !== "all" && (
            <div role="group" aria-label="Periods" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <button className={`chip-btn${!periodKeys.length ? " active" : ""}`} aria-pressed={!periodKeys.length} onClick={() => setPeriodKey("all")} style={{ whiteSpace: "nowrap" }}>
                All {periodKind === "month" ? "months" : periodKind === "quarter" ? "quarters" : "years"} <b>{periodOptions.reduce((n, [, c]) => n + c, 0).toLocaleString()}</b>
              </button>
              {periodOptions.map(([k, n]) => (
                <button key={k || "undated"} className={`chip-btn${periodSet.has(k) ? " active" : ""}`} aria-pressed={periodSet.has(k)}
                        aria-label={`Period ${periodLabel(k, periodKind)}`} onClick={() => togglePeriod(k)} style={{ whiteSpace: "nowrap" }}>
                  {periodLabel(k, periodKind)} <b>{n.toLocaleString()}</b>
                </button>
              ))}
            </div>
          )}
          {monthSplit && monthSplit.earlier > 0 && (
            <div className="muted" aria-label="Month split" style={{ fontSize: 12.5, flexBasis: "100%" }}>
              {monthSplit.inFiles.toLocaleString()} came in on this period's files; {monthSplit.earlier.toLocaleString()} of them were first seen in an earlier month
              {monthBy === "any" ? " and are included." : " and are not counted here. "}
              {monthBy === "first" && (
                <button className="btn btn-ghost btn-sm" onClick={() => setMonthBy("any")}>Include them</button>
              )}
            </div>
          )}
          {periodKind !== "all" && rangeKeys.length > 1 && (
            <div role="group" aria-label="Period range" style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12.5 }}>
              <span className="muted">Range</span>
              <select className="field" aria-label="Range from" value={rangeFrom} onChange={(e) => pickRange(e.target.value, rangeTo)}>
                <option value="">From…</option>
                {rangeKeys.map((k) => <option key={k} value={k}>{periodLabel(k, periodKind)}</option>)}
              </select>
              <span className="muted">to</span>
              <select className="field" aria-label="Range to" value={rangeTo} onChange={(e) => pickRange(rangeFrom, e.target.value)}>
                <option value="">To…</option>
                {[...rangeKeys].reverse().map((k) => <option key={k} value={k}>{periodLabel(k, periodKind)}</option>)}
              </select>
            </div>
          )}
        </div>
        </div>
      </div>

      <details className="ask-fold">
        <summary>✨ Ask for leads <span className="muted" style={{ fontWeight: 400 }}>· describe a list in plain words</span></summary>
      <LeadChat
        industries={industryNames}
        leadsFor={leadsForRuleHere}
        activeRule={ruleF}
        onShow={(r) => { setChatUsed(true); setRuleF(r); }}
        onSaveSmart={onSaveSmartList}
        onSnapshot={onAddToList ? (name, matched) => {
          const r = onAddToList(matched.map((l) => ({ row: listRowForLead(l, apolloIndex), scanner: l.source })), { newName: name });
          return r ? { added: r.added, skipped: r.skipped } : null;
        } : undefined}
        onDownload={async (name, matched) => {
          const rows = matched.map((l) => listRowForLead(l, apolloIndex));
          await downloadCSV(/\.csv$/i.test(name) ? name : `${name}.csv`, rows, EXPORT_LABELS);
        }}
      />
      </details>

      {/* Apollo state is only as fresh as the last sync, so its age is
          stated here, every time. */}
      {show("apollo") && (<>
      <details className="panel fold" style={{ marginBottom: 10 }}>
        <summary className="fold-head"><b>Apollo</b><span className="muted">{rosterPulledAt ? ` · uploads pulled ${rosterPulledAt.slice(0, 10)}` : " · uploads not pulled yet"} · pull, lookup list, import sync</span></summary>
        <div className="panel-body" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 12.5 }}>
          <b>Apollo</b>
          {ageDays === null ? (
            <span style={{ color: "var(--muted)" }}>
              {checkCounts.found + checkCounts.notFound > 0
                ? <>No sync imported. <b style={{ color: "var(--ink)" }}>{(checkCounts.found + checkCounts.notFound).toLocaleString()}</b> checked live in Apollo
                    ({checkCounts.found.toLocaleString()} found) · {checkCounts.unchecked.toLocaleString()} not checked yet — select leads and press ⟳ Check in Apollo.</>
                : <>Not synced and not checked yet, so nothing here reads as "in Apollo" yet. Select one lead, a page, or none for
                    everything matched, then press ⟳ Check in Apollo below.</>}
            </span>
          ) : (
            <span style={{ color: ageDays > SYNC_STALE_DAYS ? "#B5443B" : "var(--muted)" }}>
              Synced {ageDays === 0 ? "today" : `${ageDays} day${ageDays === 1 ? "" : "s"} ago`}
              {ageDays > SYNC_STALE_DAYS ? " — stale, re-sync before trusting these." : "."}
            </span>
          )}
          {onApplySync && (
            <>
              <div className="toolbar-spacer" />
              {onPullApollo && (
                <>
                  <select className="field" aria-label="How far back" value={pullMonths}
                          onChange={(e) => setPullMonths(Number(e.target.value))} disabled={!!pull && !pull.done}>
                    {[1, 2, 3, 4, 6].map((m) => <option key={m} value={m}>Last {m} month{m === 1 ? "" : "s"}</option>)}
                  </select>
                  {pull && !pull.done ? (
                    <button className="btn btn-sm btn-secondary" onClick={() => pullAbort.current?.abort()}>Stop</button>
                  ) : (
                    <button className="btn btn-sm btn-primary" onClick={runPull}
                            title="Read the CSV uploads you made into Apollo for you and Carly, and check every lead here against them. Read-only — nothing is written to Apollo.">
                      ⟳ Pull Apollo uploads
                    </button>
                  )}
                </>
              )}
              <button className="btn btn-sm btn-ghost" onClick={exportLookupList}
                      title="Download the people to look up in Apollo: email, name, company.">⬇ Lookup list</button>
              <label className="btn btn-sm btn-ghost" style={{ cursor: syncing ? "default" : "pointer" }}
                     title="Load a sync file from Apollo. Sequence and call state are replaced, not merged.">
                {syncing ? "Reading…" : "⬆ Import sync"}
                <input type="file" accept=".csv,text/csv" multiple hidden disabled={syncing}
                       onChange={(e) => { importSyncFile(e.target.files); e.target.value = ""; }} />
              </label>
            </>
          )}
          {onImportEngagements && (
            <label className="btn btn-sm btn-ghost" style={{ cursor: "pointer" }}
                   title="Deals and sales meetings from HubSpot, Notion and Echo. A lead they cover becomes Account manager only: kept, never downloaded, never in 'needs a sequence'. Re-importing a source replaces it.">
              ⬆ Import deals &amp; meetings{engagementCount ? ` (${engagementCount.toLocaleString()} on file)` : ""}
              <input type="file" accept=".csv,text/csv" multiple hidden aria-label="Import deals and meetings"
                     onChange={(e) => { void importEngagementFile(e.target.files); e.target.value = ""; }} />
            </label>
          )}
          {onPullHubspot && (
            <button type="button" className="btn btn-sm btn-ghost" disabled={hubspotBusy} aria-label="Pull from HubSpot"
                    title="Read every company on a deal (any stage, including lost) or already a customer, straight from your HubSpot. Read-only — this never writes to HubSpot. It replaces the HubSpot records on file."
                    onClick={() => { void pullHubspot(); }}>
              {hubspotBusy ? "Reading HubSpot…" : "⟳ Pull from HubSpot"}
            </button>
          )}
        </div>
        {engageNote && <div className="panel-body" style={{ paddingTop: 0, fontSize: 12 }} aria-label="Deals and meetings notice">{engageNote}</div>}
        {(pull || pullError || apolloIndex) && (
          <div className="panel-body" style={{ paddingTop: 0, fontSize: 12 }} aria-label="Apollo uploads">
            {pull && !pull.done && (
              <>Reading Apollo… {pull.scanned.toLocaleString()} contacts read, back to {pull.reachedDate || "—"} ·{" "}
                <b>{pull.kept.toLocaleString()}</b> uploaded by you or Carly kept.</>
            )}
            {pull && pull.done && !pullError && (
              <>Pulled <b>{pull.kept.toLocaleString()}</b> Apollo uploads from {pull.reachedDate ? `${pull.reachedDate} on` : "the window"}.
                {pull.hitCeiling && " Apollo's 50,000-contact limit stopped it early — pick a shorter window."}{" "}</>
            )}
            {pullError && <span style={{ color: "#B5443B" }}>Apollo pull stopped: {pullError} </span>}
            {(!pull || pull.done) && apolloIndex && apolloIndex.size > 0 && (
              <span style={{ color: "var(--muted)" }}>
                {apolloIndex.size.toLocaleString()} people known to be in Apollo
                {rosterPulledAt ? ` · uploads last pulled ${rosterPulledAt.slice(0, 10)}` : " · uploads not pulled yet"}
                {" · "}<b style={{ color: "var(--ink)" }}>{inApolloCounts.in.toLocaleString()}</b> of the leads here are already in Apollo.
              </span>
            )}
          </div>
        )}
        {syncReport && (
          <div className="panel-body" style={{ paddingTop: 0, fontSize: 12 }}>
            {typeof syncReport === "string" ? (
              <span style={{ color: "#B5443B" }}>Sync failed: {syncReport}</span>
            ) : (
              <>
                <b>{syncReport.matched.toLocaleString()}</b> of {syncReport.rows.toLocaleString()} rows matched a stored lead.
                {(syncReport.matchedByName ?? 0) > 0 && <> {syncReport.matchedByName!.toLocaleString()} of those on full name alone (the file carried no email or company).</>}
                {syncReport.unmatched > 0 && <> {syncReport.unmatched.toLocaleString()} matched nobody here.</>}
                {(syncReport.ambiguous ?? 0) > 0 && <> {syncReport.ambiguous!.toLocaleString()} left unmatched because the name fits more than one stored lead.</>}
                {syncReport.skipped > 0 && <> {syncReport.skipped.toLocaleString()} could not be keyed.</>}
                {syncReport.unmapped.length > 0 && <div style={{ color: "var(--muted)" }}>Unmapped: {syncReport.unmapped.join(", ")}</div>}
                <button className="btn btn-sm btn-ghost" style={{ marginLeft: 6 }} onClick={() => setSyncReport(null)}>Dismiss</button>
              </>
            )}
          </div>
        )}
      </details>

      </>)}

      {/* ---- where every lead stands in Apollo ---- */}
      {show("standing") && (<>
      <div className="panel" aria-label="Apollo standing" style={{ marginBottom: 10 }}>
        <div className="panel-head" style={{ fontSize: 12.5 }}>
          <span><b>{standingCounts.checked.toLocaleString()}</b> of {standingCounts.total.toLocaleString()} leads checked against Apollo
            {standingCounts.total > 0 && <span className="muted"> ({Math.round((standingCounts.checked / standingCounts.total) * 100)}%)</span>}</span>
        </div>
        <div className="panel-body" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button className="vault-tile" aria-pressed={standingF === "noseq" && verdictF === "strong"}
                  title="Strong Signal (and CSP High priority) leads that are not in Apollo, or are in Apollo with no sequence."
                  style={{ borderColor: standingF === "noseq" && verdictF === "strong" ? "#B5443B" : undefined, borderWidth: 2 }}
                  onClick={() => { const on = standingF === "noseq" && verdictF === "strong"; setStandingF(on ? "all" : "noseq"); setVerdictF(on ? "all" : "strong"); }}>
            <span className="vault-num" style={{ color: "#B5443B" }}>★</span>
            <span><b>Strong Signal, never sequenced</b></span>
          </button>
          <button className="vault-tile" aria-pressed={standingF === "needs"} title="Never reached, never put in a sequence, or not in Apollo."
                  style={{ borderColor: standingF === "needs" ? "#B5443B" : undefined }}
                  onClick={() => setStandingF(standingF === "needs" ? "all" : "needs")}>
            <span className="vault-num" style={{ color: "#B5443B" }}>{standingCounts.needs.toLocaleString()}</span>
            <span>Needs a sequence</span>
          </button>
          <button className="vault-tile" aria-pressed={standingF === "noseq"} title="Never put in a sequence: not in Apollo, or in Apollo with no sequence."
                  style={{ borderColor: standingF === "noseq" ? "#B5443B" : undefined }}
                  onClick={() => setStandingF(standingF === "noseq" ? "all" : "noseq")}>
            <span className="vault-num" style={{ color: "#B5443B" }}>{standingCounts.noseq.toLocaleString()}</span>
            <span>Never sequenced</span>
          </button>
          {STANDING_ORDER.map((k) => {
            const on = standingF === k; const m = STANDING_META[k];
            return (
              <button key={k} className="vault-tile" aria-pressed={on} title={m.hint}
                      style={{ borderColor: on ? m.color : undefined, background: on ? m.bg : undefined }}
                      onClick={() => setStandingF(on ? "all" : k)}>
                <span className="vault-num" style={{ color: m.color }}>{standingCounts.by[k].toLocaleString()}</span>
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      </>)}

      {/* ---- email deliverability: recognised and green-lit before Apollo ---- */}
      {show("deliverability") && (<>
      <details className="panel fold" aria-label="Email deliverability" style={{ marginBottom: 10 }}>
        <summary className="fold-head"><b>Email deliverability</b><span className="muted"> · {laneCounts.green.toLocaleString()} of {laneCounts.total.toLocaleString()} green-lit</span></summary>
        <div className="panel-head" style={{ fontSize: 12.5, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span><b style={{ color: "#1F7A4D" }}>{laneCounts.green.toLocaleString()}</b> of {laneCounts.total.toLocaleString()} green-lit to email
            <span className="muted"> · Apollo's own verdict from the check, plus any verifier results</span></span>
          <span style={{ flex: 1 }} />
          <label style={{ display: "flex", gap: 6, alignItems: "center" }} title="A catch-all address with a verifier score at or above this goes in the email lane. Apollo's 'allow' verdict green-lights it regardless.">
            Catch-all score to email ≥
            <input className="field" type="number" min={1} max={100} value={catchAllMin} style={{ width: 64 }} aria-label="Catch-all score cutoff"
                   onChange={(e) => { const v = Number(e.target.value); if (v >= 1 && v <= 100) setCatchAllMin(v); }} />
          </label>
          <button className="btn btn-sm btn-secondary" disabled={!toVerify.length} onClick={exportForVerifier}
                  title="Emails in this filter (or selection) that Apollo couldn't settle: not verified yet, or a catch-all it screens. Each address is paid for once — anything with a fresh result is skipped.">
            ⬇ Export {toVerify.length.toLocaleString()} to verify
          </button>
          {onImportVerifier && (
            <label className="btn btn-sm btn-secondary" style={{ cursor: "pointer" }} title="The results file from Bouncer, ZeroBounce, NeverBounce, Kickbox or Scrubby — any of them; the columns are detected.">
              ⬆ Import verifier results
              <input type="file" accept=".csv" multiple hidden aria-label="Import verifier results" onChange={(e) => { void importVerifierFile(e.target.files); e.target.value = ""; }} />
            </label>
          )}
        </div>
        <div className="panel-body" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button className="vault-tile" aria-pressed={readyOnly} aria-label="Ready to sequence"
                  title="Green-lit email (Apollo won't flag it) AND needs a sequence: never reached, no sequence, or not in Apollo. Leads not checked against Apollo yet aren't counted — check them first."
                  style={{ borderColor: readyOnly ? "var(--accent, #0E7A72)" : undefined, background: readyOnly ? "#E3F3F1" : undefined }}
                  onClick={() => setReadyOnly(!readyOnly)}>
            <span className="vault-num" style={{ color: "var(--accent, #0E7A72)" }}>{laneCounts.ready.toLocaleString()}</span>
            <span>🚀 Ready to sequence</span>
          </button>
          <button className="vault-tile" aria-pressed={laneF === "green"} title="Verified, plus catch-alls Apollo allows or the verifier scores high."
                  style={{ borderColor: laneF === "green" ? "#1F7A4D" : undefined }}
                  onClick={() => setLaneF(laneF === "green" ? "all" : "green")}>
            <span className="vault-num" style={{ color: "#1F7A4D" }}>{laneCounts.green.toLocaleString()}</span>
            <span>✓ Green-lit</span>
          </button>
          {LANE_ORDER.map((k) => {
            const on = laneF === k; const m = LANE_META[k];
            return (
              <button key={k} className="vault-tile" aria-pressed={on} title={m.hint}
                      style={{ borderColor: on ? m.color : undefined, background: on ? m.bg : undefined }}
                      onClick={() => setLaneF(on ? "all" : k)}>
                <span className="vault-num" style={{ color: m.color }}>{laneCounts.by[k].toLocaleString()}</span>
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
        {verifyNote && <div className="panel-body" style={{ paddingTop: 0, fontSize: 12 }} aria-label="Verifier notice">{verifyNote}</div>}
      </details>

      </>)}

      {/* ---- search and filters, behind their own arrow. Per Jack: "a drop
             down arrow for the below section so i can hide it if i want". ---- */}
      {show("filters") && (<>
      <button className="fold-head" aria-expanded={filtersShown} aria-label="Search and filters"
              onClick={() => setFiltersShown(!filtersShown)}
              style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", background: "none", border: "none", padding: "4px 2px", marginBottom: 4, cursor: "pointer", fontSize: 13, color: "var(--ink)", textAlign: "left" }}>
        <span aria-hidden="true">{filtersShown ? "▾" : "▸"}</span>
        <b>More search &amp; filters</b>
        <span className="muted">{filtersShown ? "" : ` · ${filtered.length.toLocaleString()} of ${leads.length.toLocaleString()} shown${chips.length ? ` · ${chips.length} filter${chips.length === 1 ? "" : "s"} on` : ""}`}</span>
      </button>
      {filtersShown && (<>
      {/* ---- toolbar. Per Jack: "dont have duplicates of filter options make
             this more straight forward". Every filter lives in exactly one
             place: the four most-used in the open, the rest grouped under
             More filters, Apollo standing on its tiles above. ---- */}
      <div className="toolbar">
        <div className="toolbar-row">
          <input className="field" aria-label="Keywords in notes" placeholder='Keywords in notes: renewal "no partner" -gmail'
                 title={'Searches the scan note and the original CSV note text.\nword = must appear · "two words" = exact phrase · -word = must not appear · a OR b = either'}
                 value={noteSearch} onChange={(e) => setNoteSearch(e.target.value)}
                 style={{ flex: 1, minWidth: 220, maxWidth: 340 }} />
          {!nq.empty && rawIndexState === "loading" && <span className="muted" style={{ fontSize: 12 }}>Reading original notes…</span>}
          {!nq.empty && rawIndexState === "error" && <span style={{ fontSize: 12, color: "#B5443B" }}>Original notes could not be read; searching scan notes only.</span>}
          <select className="field" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => <option key={k} value={k}>Sort: {SORT_LABEL[k]}</option>)}
          </select>
          <div className="toolbar-spacer" />
          <span style={{ fontSize: 12, color: "var(--muted)" }}>
            <b>{filtered.length.toLocaleString()}</b> of {leads.length.toLocaleString()}
          </span>
          {(() => {
            const clean = notInApollo(filtered).length;
            const left = filtered.length - clean;
            return (
              <button className="btn btn-sm btn-primary" disabled={!clean || exporting}
                      onClick={() => exportSet(filtered, filterLabel)}
                      title={`Download the leads matching these filters as an Apollo import CSV. Anyone already in Apollo is left out${left ? ` (${left.toLocaleString()} here)` : ""}. A file only — nothing is pushed to Apollo.`}>
                {exporting ? "Preparing…" : `⬇ Export ${clean.toLocaleString()} for Apollo${left ? ` · ${left.toLocaleString()} already in Apollo left out` : ""}`}
              </button>
            );
          })()}
        </div>
        <div className="toolbar-row">
          <button className={`filter-btn${partnerF ? " on" : ""}`} aria-pressed={partnerF} onClick={() => setPartnerF((v) => !v)}
                  title="Leads whose notes say they want to work with a partner, MSP or CSP. Same rule as the ⚑ partner tag; never a lead that wants to buy direct. Reads the original CSV note too.">
            ⚑ Wants a partner{partnerF && partnerKeys && rawIndexState !== "loading" ? ` (${partnerKeys.size.toLocaleString()})` : ""}
            {partnerF && rawIndexState === "loading" ? " · reading notes…" : ""}
          </button>
          {seenMap.size > 0 && (() => {
            const pool = leads.filter((l) => passes(l, "seen"));
            const seenN = pool.filter((l) => seenMap.has(l.key)).length;
            return (
              <select className="field" aria-label="Seen before" value={seenF} onChange={(e) => setSeenF(e.target.value as "all" | "only" | "hide")}
                      title="The same person on more than one file: same email, or same full name at the same company.">
                <option value="all">Seen before: show all</option>
                <option value="only">↺ Seen on 2+ files ({seenN.toLocaleString()})</option>
                <option value="hide">First time only ({(pool.length - seenN).toLocaleString()})</option>
              </select>
            );
          })()}
          {listedKeys.size > 0 && (() => {
            // Counts honour every other filter, so each option says how many
            // it would take off the screen.
            const pool = leads.filter((l) => passes(l, "listed") && listedKeys.has(l.key));
            const per = new Map<string, number>();
            for (const l of pool) for (const id of listedKeys.get(l.key)!) per.set(id, (per.get(id) ?? 0) + 1);
            return (
              <select className="field" aria-label="Leads already on a list" value={listFEff} onChange={(e) => setListF(e.target.value)}
                      title="Leads you already put on a list you built (same email, or same full name at the same company). Smart lists don't count. Hiding them also keeps them out of every export.">
                <option value="all">On a list: show ({pool.length.toLocaleString()})</option>
                <option value="any">Hide {pool.length.toLocaleString()} on any list</option>
                {listIndex.lists.filter((x) => per.has(x.id)).map((x) => (
                  <option key={x.id} value={x.id}>Hide {per.get(x.id)!.toLocaleString()} on {x.name}{x.status === "cycled" ? " (cycled)" : ""}</option>
                ))}
              </select>
            );
          })()}
          <button className={`filter-btn${hideActive ? " on" : ""}`} aria-pressed={hideActive} onClick={() => setHideActive((v) => !v)}
                  title="Leave out every lead that is active in an Apollo sequence right now, so a new campaign never doubles up on someone already being worked.">
            Hide active in a sequence
          </button>
          <select aria-label="Spoken before" value={spokeF} onChange={(e) => setSpokeF(e.target.value)}
                  title="Have we already spoken with this person, or anyone at their company? Run the check from the actions bar first.">
            <option value="">Spoken before: any</option>
            {SPOKE_ORDER.map((k) => <option key={k} value={k}>{SPOKE_META[k].label} ({rowsExceptSpoke.filter((l) => wasChecked(l.standing) && l.standing?.level === k).length.toLocaleString()})</option>)}
            <option value="unchecked">Not checked ({rowsExceptSpoke.filter((l) => !wasChecked(l.standing)).length.toLocaleString()})</option>
          </select>
          <button className={`filter-btn${visitedOnly ? " on" : ""}`} aria-pressed={visitedOnly} onClick={() => setVisitedOnly((v) => !v)}
                  title={`Leads whose company visited ${TRACKED_DOMAIN}, from Apollo's website-visitor report. Run "Check … for site visits" first.`}>
            🌐 Visited {TRACKED_DOMAIN} ({leads.filter((l) => l.webVisits?.visited).length.toLocaleString()})
          </button>
          <div className="filter-wrap" style={{ position: "relative" }}>
            <button className="filter-btn btn btn-sm btn-secondary" aria-label="More filters" onClick={() => setFiltersOpen((v) => !v)} aria-expanded={filtersOpen}>
              More filters{moreCount > 0 && <span className="filter-count"> {moreCount}</span>}
            </button>
          </div>
        </div>
      </div>

      {/* ---- More filters: each filter once, grouped by what it asks ---- */}
      {filtersOpen && facets && (
        <div className="panel" style={{ marginBottom: 10 }}>
          <div className="panel-body" style={{
            display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 12, fontSize: 12.5,
          }}>
            <div className="filter-group-title" style={{ gridColumn: "1 / -1", fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--muted)", marginTop: 4 }}>The lead</div>
            <label>
              <div className="section-label">Scanner's own tier</div>
              <select className="field" style={{ width: "100%" }} aria-label="Tier" value={tierF} onChange={(e) => setTierF(e.target.value)}
                      title="The scanner's exact word — High / Medium / Low priority, Strong Signal, Needs Review. Stored as (above) groups these into three.">
                <option value="all">Any</option>
                <option value={TOP}>Top tier (all scanners)</option>
                {tiers.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <label>
              <div className="section-label">Position</div>
              <select className="field" style={{ width: "100%" }} aria-label="Position" value={levelF}
                      onChange={(e) => setLevelF(e.target.value as TitleLevel | "all")}
                      title="Seniority read from the contact's job title.">
                <option value="all">Any</option>
                {LEVEL_ORDER.map((x) => <option key={x} value={x}>{LEVEL_META[x].label} ({levelCounts[x].toLocaleString()})</option>)}
              </select>
            </label>
            <label>
              <div className="section-label">Function</div>
              <select className="field" aria-label="Function" style={{ width: "100%" }} value={fnF}
                      onChange={(e) => setFnF(e.target.value as TitleFunction | "all")}>
                <option value="all">Any</option>
                {(Object.keys(FUNCTION_META) as TitleFunction[]).map((k) => (
                  <option key={k} value={k}>{FUNCTION_META[k].label} ({(facets.fn.get(k) || 0).toLocaleString()})</option>
                ))}
              </select>
            </label>
            <div className="filter-group-title" style={{ gridColumn: "1 / -1", fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--muted)", marginTop: 4 }}>The company</div>
            <label>
              <div className="section-label">Industry (from Apollo)</div>
              <select className="field" style={{ width: "100%" }} aria-label="Industry" value={industryF} onChange={(e) => setIndustryF(e.target.value)}>
                <option value="all">Any</option>{opts(facets.industry)}
              </select>
            </label>
            <label>
              <div className="section-label">Exclude industry</div>
              <select className="field" style={{ width: "100%" }} aria-label="Exclude industry" value=""
                      onChange={(e) => { const v = e.target.value; if (v) setExclIndustries((x) => x.includes(v) ? x : [...x, v]); }}>
                <option value="">{exclIndustries.length ? `${exclIndustries.length} excluded — add another` : "None excluded"}</option>
                {opts(facets.industry)}
              </select>
            </label>
            <label>
              <div className="section-label">Employees</div>
              <select className="field" style={{ width: "100%" }} aria-label="Employees" value={sizeF} onChange={(e) => setSizeF(e.target.value)}>
                <option value="all">Any</option>
                {SIZE_BUCKETS.map((b) => (
                  <option key={b.key} value={b.key}>{b.label} ({(facets.size.get(b.key) || 0).toLocaleString()})</option>
                ))}
                <option value="unknown">Unknown — not enriched ({(facets.size.get("unknown") || 0).toLocaleString()})</option>
              </select>
            </label>
            <label>
              <div className="section-label">Leads at the company</div>
              <select className="field" style={{ width: "100%" }} aria-label="At company" value={companyF}
                      onChange={(e) => setCompanyF(e.target.value as "all" | "multi" | "single")}>
                <option value="all">Any</option>
                <option value="multi">2+ leads at the company</option>
                <option value="single">Only lead at the company</option>
              </select>
            </label>
            <div className="filter-group-title" style={{ gridColumn: "1 / -1", fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--muted)", marginTop: 4 }}>Apollo</div>
            <label>
              <div className="section-label">Sequence they're in</div>
              <select className="field" style={{ width: "100%" }} aria-label="Apollo sequence" value={seqF} onChange={(e) => setSeqF(e.target.value)}>
                <option value="all">Any</option>{opts(facets.seq)}
              </select>
            </label>
            <label>
              <div className="section-label">Sequence owner</div>
              <select className="field" style={{ width: "100%" }} aria-label="Sequence owner" value={ownerF} onChange={(e) => setOwnerF(e.target.value)}
                      title="The name on the sequence (Carly Main Sequence, Jack Main Sequence), else the Apollo contact owner.">
                <option value="all">Anyone</option>
                {[...new Set([...SEQUENCE_OWNERS, ...[...ownerCounts.keys()].filter((k) => k !== "none")])].map((o) => (
                  <option key={o} value={o}>{o}'s ({(ownerCounts.get(o) || 0).toLocaleString()})</option>
                ))}
                <option value="none">No sequence owner ({(ownerCounts.get("none") || 0).toLocaleString()})</option>
              </select>
            </label>
            <label>
              <div className="section-label">In your Apollo uploads</div>
              <select className="field" style={{ width: "100%" }} aria-label="In Apollo" value={inApolloF}
                      onChange={(e) => setInApolloF(e.target.value as InApolloFilter)}
                      title="Matched among the uploads pulled from Apollo or an imported sync — the leads a download leaves out. Where each lead stands after a live check is on the Apollo standing tiles.">
                <option value="all">Any</option>
                <option value="not">Not in Apollo — safe to upload ({inApolloCounts.not.toLocaleString()})</option>
                <option value="in">Already in Apollo ({inApolloCounts.in.toLocaleString()})</option>
              </select>
            </label>
            <div className="filter-group-title" style={{ gridColumn: "1 / -1", fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--muted)", marginTop: 4 }}>Dates and files</div>
            <label>
              <div className="section-label">CSV date range</div>
              <span style={{ display: "flex", gap: 4, alignItems: "center" }}>
                <input type="date" className="field" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="CSV date from" style={{ flex: 1, minWidth: 0 }} />
                <span className="muted">→</span>
                <input type="date" className="field" value={to} onChange={(e) => setTo(e.target.value)} aria-label="CSV date to" style={{ flex: 1, minWidth: 0 }} />
              </span>
            </label>
            <label>
              <div className="section-label">Dates in the notes</div>
              <select className="field" aria-label="Dates in notes" style={{ width: "100%" }} value={dateF}
                      onChange={(e) => setDateF(e.target.value as Derived["dateKind"] | "all")}>
                <option value="all">Any</option>
                {(Object.keys(DATE_LABEL) as Derived["dateKind"][]).map((k) => (
                  <option key={k} value={k}>{DATE_LABEL[k]} ({(facets.dates.get(k) || 0).toLocaleString()})</option>
                ))}
              </select>
            </label>
            <label>
              <div className="section-label">How many files</div>
              <select className="field" style={{ width: "100%" }} aria-label="File count" value={filesF} onChange={(e) => setFilesF(e.target.value as FilesFilter)}>
                <option value="all">Any</option>
                {(Object.keys(FILES_LABEL) as (keyof typeof FILES_LABEL)[]).map((k) => (
                  <option key={k} value={k}>{FILES_LABEL[k]} ({(facets.files.get(k) || 0).toLocaleString()})</option>
                ))}
              </select>
            </label>
            {onSetPlan && (<>
            <div className="filter-group-title" style={{ gridColumn: "1 / -1", fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--muted)", marginTop: 4 }}>Queue</div>
            <label>
              <div className="section-label">Queue status</div>
              <select className="field" style={{ width: "100%" }} aria-label="Queue status" value={planF} onChange={(e) => setPlanF(e.target.value as PlanFilter)}>
                <option value="all">Any</option>
                {(Object.keys(PLAN_LABEL) as (keyof typeof PLAN_LABEL)[]).map((k) => (
                  <option key={k} value={k}>{PLAN_LABEL[k]} ({(facets.plan.get(k) || 0).toLocaleString()})</option>
                ))}
              </select>
            </label>
            <label>
              <div className="section-label">Headed for (target sequence)</div>
              <select className="field" style={{ width: "100%" }} aria-label="Headed for" value={planSeqF} onChange={(e) => setPlanSeqF(e.target.value)}>
                <option value="all">Any</option>{opts(facets.planSeq)}
              </select>
            </label>
            </>)}
          </div>
        </div>
      )}

      </>)}
      </>)}

      {chips.length > 0 && (
        <div className="chip-row" style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8, alignItems: "center" }}>
          {chips.map((c) => (
            <button key={c.label} className="chip" onClick={c.clear} title="Remove this filter">{c.label} ✕</button>
          ))}
          <button className="btn btn-sm btn-ghost" onClick={clearAll}>Clear all</button>
        </div>
      )}

      {show("bulk") && (<>
      {/* ---- bulk bar: acts on the selection, or on everything matched.
           Per Jack: "this needs to be cleaned up". The everyday actions
           (add to list, check in Apollo, export) stay in view; the rest
           sit behind More actions. ---- */}
      <div className="bulkbar" style={{ display: "flex", flexDirection: "column", alignItems: "stretch", gap: 8, marginBottom: 8, fontSize: 12.5 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span data-bulk-scope>
          {selected.size > 0
            ? <><b>{selected.size.toLocaleString()}</b> selected of {filtered.length.toLocaleString()}</>
            : <><b>{filtered.length.toLocaleString()}</b> matched <span className="muted">· actions apply to all, or tick rows</span></>}
        </span>
        {filtered.length > 0 && selected.size < filtered.length && (
          <button className="btn btn-sm btn-ghost" onClick={() => setSelected(new Set(filtered.map((l) => l.key)))}>
            Select all {filtered.length.toLocaleString()} matched
          </button>
        )}
        {selected.size > 0 && <button className="btn btn-sm btn-ghost" onClick={() => setSelected(new Set())}>Clear selection</button>}
        <span style={{ flex: 1 }} />
        {onAddToList && (
          <>
            <select className="field" aria-label="Add to list" value={listTarget} onChange={(e) => setListTarget(e.target.value)} style={{ maxWidth: 190 }}>
              <option value="">＋ New list…</option>
              {lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.rows.length.toLocaleString()})</option>)}
            </select>
            {!listTarget && <input className="field" placeholder="List name" aria-label="New list name" value={newListName}
                                   onChange={(e) => setNewListName(e.target.value)} style={{ width: 150 }} />}
            {/* Per Jack, 2026-12-07: "need to be able to add to a list". The
                button was already here and working, but with the dropdown on
                "＋ New list…" and the name box empty it sits disabled with
                nothing saying why — it reads as a dead button. Say why. */}
            <button className="btn btn-sm btn-secondary" disabled={(!listTarget && !newListName.trim()) || !(selected.size || filtered.length)}
                    title={!listTarget && !newListName.trim()
                      ? "Name the new list first, or pick an existing one from the dropdown."
                      : !(selected.size || filtered.length)
                      ? "No leads match the filters you have on."
                      : "Adds these leads to the list. Download or edit it in Lists."}
                    onClick={() => {
                      const picked = selected.size ? selectedLeads : filtered;
                      const res = onAddToList(picked.map((l) => ({ row: listRowForLead(l, apolloIndex), scanner: l.source })),
                        listTarget ? { existingId: listTarget } : { newName: newListName.trim() });
                      if (!res) { setListNotice("Couldn't add to that list."); return; }
                      const name = lists.find((x) => x.id === res.listId)?.name ?? newListName.trim();
                      setListNotice(`Added ${res.added.toLocaleString()} to "${name}"${res.skipped ? ` (${res.skipped.toLocaleString()} already there)` : ""}. Download or edit it in Lists.`);
                      setListTarget(res.listId); setNewListName(""); setSelected(new Set());
                    }}>
              Add {(selected.size || filtered.length).toLocaleString()} to list
            </button>
            {!listTarget && !newListName.trim() && !listNotice && (
              <span className="muted" aria-label="List name needed" style={{ fontSize: 12 }}>← name it, or pick a list</span>
            )}
            {listNotice && <span style={{ color: "var(--success, #1F7A4D)" }} aria-label="List notice">{listNotice}</span>}
          </>
        )}
        <span style={{ width: 1, height: 18, background: "var(--border)" }} />
        {onCheckLeads && (
          <>
            {checking
              ? <button className="btn btn-sm btn-secondary" onClick={() => checkAbort.current?.abort()}>Stop Apollo check</button>
              : !checkTargets.length
              ? <span className="muted" data-apollo-nothing-due title="Every lead here was checked in Apollo in the last 7 days. Tick Re-check this week's to look them up again.">✓ All checked in Apollo this week</span>
              : <button className="btn btn-sm btn-primary" onClick={() => runCheck()}
                        title={"Looks each lead up in Apollo: whether they're a contact, which sequence, which step, finished and why.\nAlso reads every call and sequence email Apollo logged to them, so Touchpoints fills in. Read-only searches: nothing is written to Apollo."}>
                  ⟳ Check {checkTargets.length.toLocaleString()} in Apollo{selected.size ? " (selected)" : checkDue.length > checkTargets.length ? ` of ${checkDue.length.toLocaleString()} due` : ""}
                </button>}
            {!selected.size && (
              <select className="field" aria-label="Apollo batch" value={batchN} disabled={checking} onChange={(e) => setBatchN(Number(e.target.value))}>
                {[100, 200, 400].map((n) => <option key={n} value={n}>{n} at a time{n === 400 ? " (hourly max)" : ""}</option>)}
                <option value={0}>All due</option>
              </select>
            )}
            <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12 }} title="Leads checked in the last 7 days are skipped unless this is ticked">
              <input type="checkbox" checked={recheck} disabled={checking} onChange={(e) => setRecheck(e.target.checked)} />
              Re-check this week's
            </label>
            {!checking && checkMix.total > 0 && (checkMix.weekDone > 0 || checkMix.later > 0 || checkMix.noQuery > 0) && (
              <span className="muted" data-check-mix style={{ fontSize: 11.5, width: "100%" }}>
                Of {checkMix.total.toLocaleString()} {selected.size ? "ticked" : "matched"}:
                {checkMix.weekDone > 0 && <> {checkMix.weekDone.toLocaleString()} already checked this week (tick Re-check to include) ·</>}
                {checkMix.later > 0 && <> {checkMix.later.toLocaleString()} wait for the next batch (or pick All due) ·</>}
                {checkMix.noQuery > 0 && <> {checkMix.noQuery.toLocaleString()} have no email or full name to search ·</>}
                {" "}Apollo allows about 400 look-ups an hour, and a found lead also reads its calls and emails, so a run can stop early and pick up on the next click.
              </span>
            )}
          </>
        )}
        <span style={{ width: 1, height: 18, background: "var(--border)" }} />
        <button className="btn btn-sm btn-ghost" disabled={!selected.size || exporting}
                onClick={() => exportSet(selectedLeads, "selection")}
                title="Anyone already in Apollo is left out">
          ⬇ Export selection{selected.size ? ` (${notInApollo(selectedLeads).length.toLocaleString()} not in Apollo)` : ""}
        </button>
        {onSaveSmartList && (
          <button className="btn btn-sm btn-secondary" data-never-reached onClick={buildNeverReachedList}
                  title={"Builds a smart list of the leads here (ticked, else everything the filters match) that were called, emailed or sequenced but never reached: no conversation, reply, meeting, not interested or do not contact, not active in a sequence now, no deal on file.\nIt re-runs as Apollo data changes and carries a 30-day cycle for the monthly email push."}>
            📬 Never-reached email list
          </button>
        )}
        {nrNotice && <span style={{ color: "var(--success, #1F7A4D)" }} aria-label="Never reached notice">{nrNotice}</span>}
        <button className={`btn btn-sm ${moreActionsOpen ? "btn-secondary" : "btn-ghost"}`} aria-label="More actions" aria-expanded={moreActionsOpen}
                onClick={() => setMoreActionsOpen((v) => !v)}>
          More actions {moreActionsOpen ? "▴" : "▾"}
        </button>
      </div>
      {moreActionsOpen && (
        <div data-more-actions style={{ width: "100%", boxSizing: "border-box", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 10, padding: "10px 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-sunken)" }}>
        {onMoveGrade && (() => {
          // The ticked rows, else everything the filters matched.
          const targets = selected.size ? [...selected] : filtered.map((l) => l.key);
          const n = targets.length;
          return (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className="muted" style={{ width: "100%", fontSize: 11, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase" }}>Move grade{selected.size ? "" : " (all matched)"}</span>
            <select className="field" aria-label="Move grade" style={{ width: 190 }} value={bulkGrade}
                    onChange={(e) => setBulkGrade(e.target.value)}>
              <option value="">Move to…</option>
              {HAND_GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
              <option value="__auto">Back to scanner&apos;s grade</option>
            </select>
            {bulkGrade === "Bad Lead" && (
              <input className="field" style={{ width: 190 }} placeholder="Reason (optional)" aria-label="Move grade reason"
                     value={bulkGradeReason} onChange={(e) => setBulkGradeReason(e.target.value)} />
            )}
            <button className="btn btn-sm btn-secondary" disabled={!n || !bulkGrade}
                    onClick={async () => {
                      const label = bulkGrade === "__auto" ? "back to the scanner's grade" : `to ${bulkGrade}`;
                      if (n > 1 && !await confirmAction(`Move ${n.toLocaleString()} lead${n === 1 ? "" : "s"} ${label}? It sticks through re-uploads and note refreshes until you move it back.`)) return;
                      onMoveGrade(targets, bulkGrade === "__auto" ? null : (bulkGrade as HandGrade), bulkGradeReason);
                      setBulkGrade(""); setBulkGradeReason(""); setSelected(new Set());
                    }}>
              Move {n.toLocaleString()}
            </button>
          </div>
          );
        })()}
        {onSetStatus && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className="muted" style={{ width: "100%", fontSize: 11, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase" }}>Set status{selected.size ? "" : " (tick rows first)"}</span>
          <>
            <select className="field" aria-label="Set status" style={{ width: 170 }} value={bulkStatus}
                    onChange={(e) => setBulkStatus(e.target.value)}>
              <option value="">Set status…</option>
              {STATUS_ORDER.map((x) => <option key={x} value={x}>{STATUS_META[x].label}</option>)}
              <option value="__auto">Back to automatic</option>
            </select>
            <button className="btn btn-sm btn-secondary" disabled={!selected.size || !bulkStatus}
                    onClick={() => {
                      onSetStatus([...selected], bulkStatus === "__auto" ? null : (bulkStatus as LeadStatus));
                      setBulkStatus(""); setSelected(new Set());
                    }}>
              Apply{selected.size ? ` to ${selected.size.toLocaleString()}` : ""}
            </button>
          </>
          </div>
        )}
        {onSetPlan && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className="muted" style={{ width: "100%", fontSize: 11, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase" }}>Apollo sequence queue</span>
          <>
            <input className="field" list="all-leads-seqs" style={{ width: 210 }} placeholder="Queue into sequence…"
                   value={bulkSeq} onChange={(e) => setBulkSeq(e.target.value)} aria-label="Queue into sequence" />
            <datalist id="all-leads-seqs">{sequenceNames.map((n) => <option key={n} value={n} />)}</datalist>
            <button className="btn btn-sm btn-secondary" disabled={!selected.size || !bulkSeq.trim()}
                    onClick={() => { onSetPlan([...selected], bulkSeq.trim()); setBulkSeq(""); setSelected(new Set()); }}>
              Queue {selected.size ? selected.size.toLocaleString() : ""}
            </button>
            <button className="btn btn-sm btn-ghost" disabled={!selected.size}
                    onClick={async () => {
                      if (await confirmAction(`Remove ${selected.size} lead(s) from the Apollo queue? They stay stored.`)) {
                        onSetPlan([...selected], null); setSelected(new Set());
                      }
                    }}>
              Remove from queue
            </button>
          </>
          </div>
        )}
        {onCheckVisits && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className="muted" style={{ width: "100%", fontSize: 11, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase" }}>Website visits</span>
          <>
            {visits && !visits.finished
              ? <button className="btn btn-sm btn-secondary" onClick={() => visitAbort.current?.abort()}>Stop · {visits.done}/{visits.total}</button>
              : <button className="btn btn-sm btn-secondary" disabled={!visitOrgs.length} onClick={() => void runVisits()}
                        title={`Asks Apollo whether each company behind these leads visited ${TRACKED_DOMAIN} since October 2025, and tags every lead there. Read-only, no credits. Needs the leads to have been checked in Apollo first (that is where the company id comes from).`}>
                  🌐 Check {visitOrgs.length.toLocaleString()} compan{visitOrgs.length === 1 ? "y" : "ies"} for site visits
                </button>}
            {visits?.finished && <span className="muted" style={{ fontSize: 12 }}>{visits.visited} visited {TRACKED_DOMAIN}, {visits.done - visits.visited} did not{visits.errors ? `, ${visits.errors} failed` : ""}.</span>}
            {visitErr && <span style={{ fontSize: 12, color: "#B5443B" }}>{visitErr}</span>}
          </>
          </div>
        )}
        {onCheckStanding && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className="muted" style={{ width: "100%", fontSize: 11, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase" }}>Have we spoken before?</span>
          <>
            {spokeRunning
              ? <button className="btn btn-sm btn-secondary" onClick={() => { spokeStop.current.stopped = true; }}>Stop · {spoke?.done ?? 0}/{spoke?.total ?? spokePool.length}</button>
              : <button className="btn btn-sm btn-secondary" disabled={!spokePool.length} onClick={() => void runSpoke()}
                        title={`Asks Echo, Outlook, Switchboard and PSA whether we have already spoken with ${selected.size ? "the selected leads" : "these leads"} or anyone at their company. Read-only, no credits, and it never changes a grade or a download — it only notes where the lead stands.`}>
                  💬 Check {spokePool.length.toLocaleString()} lead{spokePool.length === 1 ? "" : "s"}{selected.size ? " (selected)" : ""}
                </button>}
            {spoke && !spokeRunning && (
              <span className="muted" style={{ fontSize: 12 }}>
                Checked {spoke.done.toLocaleString()} in {spoke.checked.map((c) => SOURCE_META[c].label).join(", ") || "no source"}.
              </span>
            )}
            {spoke?.problems.length ? (
              <span style={{ fontSize: 12, color: "#B5443B", width: "100%" }}>
                Not checked: {spoke.problems.map((p) => `${SOURCE_META[p.source].label} (${p.message})`).join(" · ")}
              </span>
            ) : null}
          </>
          </div>
        )}
        {onEnrichCompanies && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className="muted" style={{ width: "100%", fontSize: 11, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase" }}>Company data</span>
          <>
            <button className="btn btn-sm btn-secondary" disabled={enriching || !enrichTargets.length} onClick={() => void runEnrich()}
                    title="Look up industry and employee count in Apollo for the companies behind these leads that have no company profile yet. Costs Apollo credits (1 per company found); you confirm the count first.">
              {enriching ? "Enriching…" : `🏢 Enrich ${Math.min(enrichTargets.length, MAX_COMPANY_BATCH).toLocaleString()} compan${enrichTargets.length === 1 ? "y" : "ies"}${selected.size ? " (selected)" : ""}`}
            </button>
            {enrichNote && <span className="muted" style={{ fontSize: 12 }}>{enrichNote}</span>}
            <div style={{ width: "100%" }}><CreditMeter reloadToken={enrichRuns} /></div>
          </>
          </div>
        )}
        </div>
      )}
      </div>

      </>)}

      {(check || checkError) && (
        <div className="panel" style={{ marginBottom: 8 }}>
          <div className="panel-body" style={{ fontSize: 12 }} aria-label="Apollo check">
            {check && <>
              {check.finished ? "Apollo check done:" : "Checking Apollo…"} <b>{check.done.toLocaleString()}</b> of {check.total.toLocaleString()}
              {" · "}<b>{check.found.toLocaleString()}</b> in Apollo · {check.notFound.toLocaleString()} not in Apollo
              {check.skipped > 0 && <> · {check.skipped.toLocaleString()} skipped (no email or full name)</>}
              {check.errors > 0 && <span style={{ color: "#B5443B" }}> · {check.errors} failed{check.lastError ? `: ${check.lastError}` : ""}</span>}
                <RateLimitNote progress={check} />
              {!check.finished && check.total > 200 && <span className="muted"> · about {Math.max(1, Math.round((check.total - check.done) / 240))} min left; Stop keeps everything already read</span>}
            </>}
            {checkError && <span style={{ color: "#B5443B" }}> Apollo check stopped: {checkError}</span>}
          </div>
        </div>
      )}

      {/* ---- the table: one page at a time, scrolling inside its own box
             so the toolbar and filters stay in view ---- */}
      <div className="table-card" style={{ maxHeight: "calc(100vh - 250px)", minHeight: 260, overflow: "auto" }}>
        {hiddenCols.length > 0 && <style>{hiddenCols.map((c) => `.all-leads-table [data-col="${c}"]`).join(",") + "{display:none}"}</style>}
        <table className="data-table dense-table all-leads-table leads-grid">
          <thead>
            <tr>
              <th className="pin pin-0" style={{ width: 30 }}>
                <input type="checkbox" checked={allShownSelected} onChange={selectPage} aria-label="Select this page" />
              </th>
              <th className="pin pin-1" data-col="company">Company</th>
              <th data-col="contact">Contact</th>
              <th data-col="notes" title="The note the scanner wrote">Notes</th>
              <th data-col="stored" title="Strong Signal, Needs Review or Bad Lead — from the scanner that stored it">Signal</th>
              <th data-col="priority" title="The scanner's score and priority band">Priority</th>
              <th data-col="line">Product line</th>
              <th data-col="stands" title="Where it stands, the Apollo sequence and the last call outcome">Apollo</th>
              <th data-col="title">Title</th>
              <th data-col="batch" title="The CSV this lead came in on (the newest one if several), and its month">Batch</th>
              <th data-col="first">First name</th>
              <th data-col="last">Last name</th>
              <th data-col="received" title="The date the file states, or the upload date if it states none">Month</th>
              <th data-col="seen" title="Every file this person came in on, by date (same email, or same full name at the same company)">Seen in</th>
              <th data-col="inapollo" title="Where it stands in Apollo: in a sequence, ended, in Apollo with no sequence, or not in Apollo">Apollo</th>
              <th data-col="touches" className="num" title="Calls and emails Apollo has logged to this lead">Touchpoints</th>
              <th data-col="recycle" title="When an unanswered or not-interested lead comes back for a new sequence — see the Recycle tab">Recycle</th>
              <th data-col="uploads" className="num" title="How many different CSV files this lead was in">Uploads</th>
              <th data-col="spoken" title="Have we already spoken with this person, or anyone at their company? From Echo meetings, Outlook mail, Switchboard deals, PSA clients and Apollo calls. A marker only: it never changes the grade or the download.">Spoken before</th>
              <th data-col="meetings" title="A deal or sales meeting on file in HubSpot, Notion or Echo.">Meetings</th>
              <th data-col="atco" title="Every lead we hold at this company">At company</th>
              <th data-col="outreach" title="Has anyone got through? From the Apollo sync.">Outreach</th>
              <th data-col="disposition" title="The latest call disposition in Apollo">Disposition</th>
              <th data-col="sequence" title="The Apollo sequence this lead is in, from the last sync">Sequence</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => {
              const d = derived.get(l.key)!;
              const a = l.apollo;
              const co = companyStats.get(d.companyKey);
              const cm = CONTACT_META[d.contact];
              const rc = recycleOf(l, recycleRules);
              const seq = a?.sequences[0];
              const total = seq ? stepsInSequence(funnels, seq.name) : null;
              return (
                <tr key={l.key} className={selected.has(l.key) ? "is-selected" : undefined} onClick={() => setOpenKey(l.key)}>
                  <td className="pin pin-0" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={selected.has(l.key)} onChange={() => toggle(l.key)} aria-label={`Select ${l.company}`} />
                  </td>
                  <td className="pin pin-1" data-col="company" title={l.company}>
                    <div className="strong">{l.company || "—"}</div>
                    {l.webVisits?.visited && (
                      <span className="pill" aria-label="Visited wiredcio.com" style={{ marginTop: 3, fontSize: 10.5, color: "#0A66C2", background: "#EAF3FC" }}
                            title={`Their company visited ${l.webVisits.domain} (${l.webVisits.from} to ${l.webVisits.to})${l.webVisits.visits != null ? ` · ${l.webVisits.visits} visits` : ""}${l.webVisits.uniqueVisitors != null ? ` · ${l.webVisits.uniqueVisitors} people` : ""}${l.webVisits.pages?.length ? `\nPages: ${l.webVisits.pages.join(", ")}` : ""}`}>
                        🌐 Visited us
                      </span>
                    )}
                    <div className="muted" style={{ fontSize: 11.5, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis" }} title={l.sourceFiles.join("\n")}>
                      {l.sourceFiles[l.sourceFiles.length - 1] || "—"} · {d.month.endsWith("~") ? "~" : ""}{shortMonthLabel(viewMonthKey(d.month))}
                    </div>
                  </td>
                  <td data-col="contact" title={[l.contact, l.title, l.email, LANE_META[d.lane].hint].filter(Boolean).join(" · ")} style={{ minWidth: 150 }}>
                    <div style={{ whiteSpace: "nowrap" }}>
                      {l.contact || "—"}<CopyName name={l.contact} />
                      {seenMap.get(l.key) && <span className="pill" data-seen-before style={{ marginLeft: 4, fontSize: 10.5, color: "#5B4A9A", background: "#EFEBFA" }}
                        title={seenMap.get(l.key)!.map((x) => `${x.file}${x.date ? ` (${x.date})` : ""}`).join("\n")}>↺ {seenLabel(seenMap.get(l.key)!)}</span>}
                    </div>
                    {l.title && <div className="muted" style={{ fontSize: 11.5, overflow: "hidden", textOverflow: "ellipsis" }}>{l.title}</div>}
                    <div className="muted" style={{ fontSize: 11.5, overflow: "hidden", textOverflow: "ellipsis" }}>
                      {l.email || "No email"}
                      {LANE_META[d.lane].green && <span data-lane={d.lane} style={{ marginLeft: 6, color: LANE_META[d.lane].color, fontWeight: 600 }} title={LANE_META[d.lane].hint}>{LANE_META[d.lane].short}</span>}
                    </div>
                  </td>
                  <td data-col="notes" className="note-cell" title={l.notes} style={{ minWidth: 320, maxWidth: 620 }}>
                    <span className="clamp-5">{newestNote(l.notes) || "—"}</span>
                    {d.segs > 1 && <div className="muted" data-prev-note style={{ fontSize: 11.5 }}>{previousNoteLine(noteSegments(l.notes)[1])}{d.segs > 2 ? ` · +${d.segs - 2} older` : ""}</div>}
                  </td>
                  <td data-col="stored" title={l.gradeOverride
                    ? `Moved by hand ${l.gradeOverride.at.slice(0, 10)}${l.gradeOverride.reason ? ` — ${l.gradeOverride.reason}` : ""}\nScanner's grade: ${gradeOfTier(l.gradeOverride.was)}`
                    : `${VERDICT_META[d.verdict].hint}\nScanner's word: ${l.tier || "—"}`}>
                    <span className="tier-pill" style={{ color: VERDICT_META[d.verdict].color, background: VERDICT_META[d.verdict].bg }}>{VERDICT_META[d.verdict].label}</span>
                    {l.gradeOverride && <div className="muted" data-moved style={{ fontSize: 11, marginTop: 3 }}>✋ moved</div>}
                  </td>
                  <td data-col="priority" style={{ whiteSpace: "nowrap" }}>
                    {(() => { const b = bandOf(VERDICT_META[d.verdict].label, l.notes); return <>
                      <div aria-label="Score" style={{ fontWeight: 700, fontSize: 15, lineHeight: 1.1, fontVariantNumeric: "tabular-nums", color: PRIORITY_META[b].color }}>{l.score ?? "—"}</div>
                      <div title={PRIORITY_META[b].hint} className="band-chip" style={{ color: PRIORITY_META[b].color, background: PRIORITY_META[b].bg }}>{PRIORITY_META[b].short}</div>
                    </>; })()}
                  </td>
                  <td data-col="line">
                    {d.line === NO_LINE ? <span className="muted">—</span> : <>
                      <span className="line-badge" style={LINE_STYLE[d.line] || { color: "var(--ink-2)", background: "var(--surface-sunken)" }}>{d.line}</span>
                      {d.dyn && <div style={{ fontSize: 10.5, marginTop: 4, color: (LINE_STYLE[d.line] || {}).color }}>{DYNAMICS_TAB_META[d.dyn].label}</div>}
                      {d.m365 && <div style={{ fontSize: 10.5, marginTop: 4, color: (LINE_STYLE[d.line] || {}).color }}>{M365_TOPIC_META[d.m365 as M365Topic].label}</div>}
                    </>}
                  </td>
                  <td data-col="stands" title={WHERE_META[d.where].hint} style={{ minWidth: 170 }}>
                    <span className="pill" data-where={d.where} style={{ color: WHERE_STYLE[d.where].color, background: WHERE_STYLE[d.where].bg }}>{WHERE_META[d.where].label}</span>
                    {d.engaged && <div style={{ fontSize: 11, marginTop: 3, color: "#7A1F1F" }}>{isCustomer(d.engaged) ? "Customer · AM only" : "Account manager only"}</div>}
                    {seq
                      ? <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>{seq.name} · {seq.status}{seq.step != null ? ` · step ${seq.step}${total ? `/${total}` : ""}` : ""}</div>
                      : !a && d.inApollo?.sequences.length ? <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>{d.inApollo.sequences[0]}</div> : null}
                    {!a && !d.inApollo && l.apolloCheckedAt && <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>Not found in Apollo</div>}
                    {a?.lastOutcome && <div style={{ fontSize: 11.5, marginTop: 2 }}>📞 {a.lastOutcome}{a.lastCallAt ? <span className="muted"> · {a.lastCallAt.slice(0, 10)}</span> : null}</div>}
                    {onCheckLeads && (
                      <button className="btn btn-sm btn-ghost" style={{ padding: "1px 6px", fontSize: 11, marginTop: 3 }} disabled={checking}
                              title={l.apolloCheckedAt ? `Last checked ${l.apolloCheckedAt.slice(0, 10)} — check again now` : "Check this lead in Apollo now (read-only)"}
                              onClick={(e) => { e.stopPropagation(); void runCheck([l]); }}>⟳ {l.apolloCheckedAt ? `checked ${l.apolloCheckedAt.slice(5, 10)}` : "Check"}</button>
                    )}
                  </td>
                  <td data-col="title" title={l.title} style={{ maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.title || <span className="muted">—</span>}</td>
                  <td data-col="batch" title={l.sourceFiles.join("\n")}>
                    <div style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{l.sourceFiles[l.sourceFiles.length - 1] || "—"}</div>
                    <div className="muted" style={{ fontSize: 11.5 }}>{d.month.endsWith("~") ? "~" : ""}{shortMonthLabel(viewMonthKey(d.month))}{l.sourceFiles.length > 1 ? ` · in ${l.sourceFiles.length} files` : ""}</div>
                  </td>
                  <td className="strong" data-col="first" title={[l.contact, l.title, l.email, LANE_META[d.lane].hint].filter(Boolean).join(" · ")}>
                    {splitName(l.contact).first || "—"}
                  </td>
                  <td data-col="last">
                    {splitName(l.contact).last || <span className="muted">—</span>}
                  </td>
                  <td data-col="received" title={monthLabelOf(d.month)}>{d.month.endsWith("~") ? "~" : ""}{shortMonthLabel(viewMonthKey(d.month))}</td>
                  <td data-col="seen" title={seenMap.get(l.key)?.map((x) => `${x.file}${x.date ? ` (${x.date})` : ""}`).join("\n")}>
                    {seenMap.get(l.key)
                      ? <span className="pill" data-seen-before style={{ color: "#5B4A9A", background: "#EFEBFA" }}>↺ {seenLabel(seenMap.get(l.key)!)}</span>
                      : <span className="muted">—</span>}
                  </td>
                  <td data-col="inapollo" title={d.inApollo ? [`Matched by ${d.inApollo.how === "sync" ? "an Apollo sync" : d.inApollo.how}`, d.inApollo.uploadedAt ? `Uploaded to Apollo ${d.inApollo.uploadedAt}` : "", ...d.inApollo.sequences].filter(Boolean).join("\n") : "Not found among your Apollo uploads"}>
                    {d.inApollo
                      ? <span className="pill" style={{ color: "#0A66C2", background: "#EAF3FC" }}>In Apollo{d.inApollo.uploadedAt ? ` · ${d.inApollo.uploadedAt}` : ""}</span>
                      : l.apolloCheckedAt
                        ? <span className="muted" title={`Searched Apollo ${l.apolloCheckedAt.slice(0, 10)} — no matching contact`}>Not found · {l.apolloCheckedAt.slice(5, 10)}</span>
                        : <span className="muted">No</span>}
                  </td>
                  <td data-col="touches" className="num" title={a ? (a.callsUnknown ? "Calls not read yet — run an Apollo check" : outcomeSummary(a) || "No calls logged") : "Not matched in Apollo"}>
                    {!a ? <span className="muted">—</span> : <>
                      {a.callsUnknown ? <span className="muted">?</span> : a.callCount} call{a.callCount === 1 && !a.callsUnknown ? "" : "s"}
                      <span className="muted"> · {a.emailCount ?? "?"} email{a.emailCount === 1 ? "" : "s"}</span>
                      {a.emailStats && (a.emailStats.opened > 0 || a.emailStats.replied > 0) && (
                        <div className="muted" style={{ fontSize: 11 }}>{a.emailStats.opened} opened · {a.emailStats.replied} replied</div>
                      )}
                    </>}
                  </td>
                  <td data-col="recycle" title={RECYCLE_META[rc.stage].hint}>
                    {RECYCLE_FLOW.includes(rc.stage)
                      ? <><span className="pill" style={{ color: RECYCLE_META[rc.stage].color, background: RECYCLE_META[rc.stage].bg }}>{RECYCLE_META[rc.stage].label}</span>
                          {rc.recycleOn && rc.stage === "resting" && <div className="muted" style={{ fontSize: 11 }}>{recycleLabel(rc)}</div>}</>
                      : <span className="muted" style={{ fontSize: 12 }}>{rc.stage === "building" ? rc.reason : "—"}</span>}
                  </td>
                  <td data-col="uploads" className="num" title={l.sourceFiles.join("\n")}>
                    {d.files}{d.files > 1 && d.segs > 1 && <span className="muted" title="The notes differ between these uploads"> · changed</span>}
                  </td>
                  <td data-col="spoken" title={standingWhy(l.standing)}>
                    {!wasChecked(l.standing) ? <span className="muted">—</span>
                      : l.standing!.level === "none" ? <span className="muted">No contact</span>
                      : <SpokenBadge standing={l.standing} small />}
                  </td>
                  <td data-col="meetings" title={d.engaged ? d.engaged.items.map((e) => `${ENGAGEMENT_SOURCE_META[e.source].label} ${ENGAGEMENT_SOURCE_META[e.source].kind}: ${[e.company, e.stage, e.at].filter(Boolean).join(" · ")}`).concat(`Matched by ${d.engaged.how}`).join("\n") : "No deal or meeting on file"}>
                    {d.engaged ? (
                      <>
                        <span className="pill" style={{ color: "#7A1F1F", background: "#F6E3E3" }}>{isCustomer(d.engaged) ? "Customer · AM only" : "Account manager only"}</span>
                        <div className="muted" style={{ fontSize: 11 }}>{engagementLabel(d.engaged)}</div>
                        {d.active && <div style={{ fontSize: 11, color: "#B5443B" }}>⚠ still active in a sequence</div>}
                      </>
                    ) : <span className="muted">—</span>}
                  </td>
                  <td data-col="atco" title={co ? co.names.join("\n") : undefined}>
                    {!co || co.contacts < 2 ? <span className="muted">1</span>
                      : <>{co.contacts}<span className="muted"> · {co.worked} worked</span></>}
                  </td>
                  <td data-col="outreach" title={`${cm.hint}${a ? `\n${a.callCount} call${a.callCount === 1 ? "" : "s"}${a.emailCount !== undefined ? ` · ${a.emailCount} email${a.emailCount === 1 ? "" : "s"}` : ""}` : ""}`}>
                    <span className="pill" style={{ color: cm.color, background: cm.bg }}>{cm.label}</span>
                  </td>
                  <td data-col="disposition" title={a ? outcomeSummary(a) : undefined}>
                    {!a || !a.lastOutcome ? <span className="muted">—</span>
                      : <>{a.lastOutcome}{a.lastCallAt && <span className="muted"> · {a.lastCallAt.slice(0, 10)}</span>}</>}
                  </td>
                  <td data-col="sequence" className="wide" title={a?.sequences.map((s) => `${s.name} · ${s.status}${s.step != null ? ` · step ${s.step}` : ""}${s.addedAt ? ` · added ${s.addedAt}` : ""}`).join("\n")}>
                    {!a ? (d.inApollo?.sequences.length
                        ? <>{d.inApollo.sequences[0]}{d.inApollo.sequences.length > 1 && <span className="muted"> +{d.inApollo.sequences.length - 1}</span>}</>
                        : d.inApollo ? <span className="muted">none</span> : <span className="muted">—</span>)
                      : !seq ? <span className="muted">none</span>
                      : <>
                          {seq.name}
                          <span className={seq.status === "active" ? "accent" : "muted"}>
                            {" · "}{seq.status}{seq.step != null ? ` · step ${seq.step}${total ? `/${total}` : ""}` : ""}
                          </span>
                          {a.sequences.length > 1 && <span className="muted"> +{a.sequences.length - 1}</span>}
                        </>}
                  </td>
                </tr>
              );
            })}
            {shown.length === 0 && (
              <tr><td colSpan={24} style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>
                No leads match these filters. <button className="btn btn-sm btn-ghost" onClick={clearAll}>Clear all</button>
              </td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="pager" style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}>
        <button className="btn btn-sm btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</button>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>
          {filtered.length === 0 ? "0" : `${((page - 1) * pageSize + 1).toLocaleString()}–${Math.min(page * pageSize, filtered.length).toLocaleString()}`}
          {" "}of {filtered.length.toLocaleString()} · page {page} of {pages}
        </span>
        <button className="btn btn-sm btn-ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        <div className="toolbar-spacer" />
        <label style={{ fontSize: 12, color: "var(--muted)" }}>
          Rows per page{" "}
          <select className="field" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>

      {companyProfiles.length === 0 && (
        <div style={{ marginTop: 8, fontSize: 12, color: "var(--muted)" }}>
          Industry and employee filters read from enriched company profiles, and none are loaded yet — every lead
          reads "not enriched" until companies are enriched from the Scanner or imported from Apollo. The
          {" "}{MIN_EMPLOYEES}-employee floor only applies to companies with a known headcount.
        </div>
      )}

      {openLead && (() => {
        // Prev/Next walk the list exactly as filtered and sorted on screen.
        const i = filtered.findIndex((l) => l.key === openLead.key);
        const go = (j: number) => {
          const next = filtered[j];
          if (!next) return;
          setOpenKey(next.key);
          // Keep the table's page in step with the record being read.
          setPage(Math.floor(j / pageSize) + 1);
        };
        return (
          <LeadDetail
            lead={openLead}
            apolloIndex={apolloIndex}
            companyProfiles={companyProfiles}
            onClose={() => setOpenKey(null)}
            sequenceNames={sequenceNames}
            onSetPlan={onSetPlan ? (sq) => onSetPlan([openLead.key], sq) : undefined}
            onSetStatus={onSetStatus ? (st) => onSetStatus([openLead.key], st) : undefined}
            onMoveGrade={onMoveGrade ? (g, why) => onMoveGrade([openLead.key], g, why) : undefined}
            onPrev={i > 0 ? () => go(i - 1) : undefined}
            onNext={i >= 0 && i < filtered.length - 1 ? () => go(i + 1) : undefined}
            position={i >= 0 ? `${(i + 1).toLocaleString()} of ${filtered.length.toLocaleString()}` : undefined}
            onCheckApollo={onCheckLeads ? () => runCheck([openLead]) : undefined}
            recycleRules={recycleRules}
            checkingApollo={checking}
            funnels={funnels}
            companyLeads={(() => {
              const ck = derived.get(openLead.key)?.companyKey;
              return ck ? leads.filter((x) => derived.get(x.key)?.companyKey === ck) : [openLead];
            })()}
            onOpenLead={setOpenKey}
          />
        );
      })()}
    </>
  );
}
