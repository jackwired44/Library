// Wired CIO Lead Scanner — standalone.
//
// Split out of the CRM platform so the detection engine can be built out
// on its own. What came across: the Scanner itself, the Lead Library it
// files into, History, Custom Lead Lists, the rules/Cheat Sheet settings
// panel, Backup/Restore, and the whole lib/ layer those depend on —
// including Contacts, which is NOT a UI here but IS required: sticky
// cross-out/disposition state and the On CRM badge both read it.
//
// What deliberately did not come across: Engage (Sequences, Tasks, Calls,
// Emails), the Contacts and Companies views, Home's dashboard, and the
// team/user scaffolding. Those are the CRM's job.
//
// The handler bodies below were lifted VERBATIM from the platform's
// App.tsx rather than rewritten, so behaviour cannot drift — the only
// edit was removing the two finishTerminalEnrollments() calls, which
// belonged to sequences that do not exist here.
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Scanner from "./components/Scanner";
import LibraryView from "./components/Library";
import HistoryView from "./components/History";
import ListsView from "./components/Lists";
import LockScreen from "./components/LockScreen";
import Scanner2 from "./components/Scanner2";
import Documentation from "./components/Documentation";
import Diagnostics from "./components/Diagnostics";
import Agents from "./components/Agents";
import BackupRestore from "./components/BackupRestore";
import CheatSheet from "./components/CheatSheet";
import PlatformNotes from "./components/PlatformNotes";
import DispositionManager from "./components/DispositionManager";
import type { ParsedFile, ResultRow, RuleOverrides, NoSignalRow, DuplicateRow } from "./lib/detection";
import { scanParsedFiles, DEFAULT_RULE_OVERRIDES, EXPORT_LABELS, type ExportRow } from "./lib/detection";
import { downloadBlob, toCSV } from "./lib/csv";
import Refresher from "./components/Refresher";
import {
  loadLibraryFromDB, ensureMonthFoldersExist, pruneEmptyMonthFoldersBefore,
  persistGroup, deleteGroupFromDB,
  type LibraryEntry, type LibraryGroup,
} from "./lib/library";
import { applyCompetitorDQ } from "./lib/companyProfiles";
import { ViewErrorBoundary } from "./components/ViewErrorBoundary";
import { refreshMainNotes, noteRulesStale, markNoteRulesCurrent } from "./lib/noteRefresh";
import {
  loadLeads, saveLeads, deleteLeads, mergeLeads, leadKeyOfInput, type StoredLead, type LeadInput,
  keepHandGrade, moveGrade, clearGrade, type HandGrade,
} from "./lib/leadStore";
import {
  qualifyLeadInputs, requalifyStoredLeads, summarizeDiscards, type DiscardedLead,
} from "./lib/leadQualify";
import { parseApolloSync, applyApolloSync } from "./lib/apolloSync";
import { loadApolloRoster, saveApolloRoster, rosterFromSync, mergeRoster, buildRosterIndex, type ApolloRosterEntry } from "./lib/apolloRoster";
import {
  loadFunnels, saveFunnels, parseFunnelCSV, realSteps, type ApolloFunnel,
} from "./lib/apolloFunnel";
import Campaigns from "./components/Campaigns";
import Overview from "./components/Overview";
import { appendRawNotes, removeRawNotesForFile, loadRawNotesMany, rebuildFileRows, loadRawNoteSearchIndex } from "./lib/rawNotes";
import { setStatusRoster, withStatusOverride, wasReached, type LeadStatus } from "./lib/leadStatus";
import {
  DEFAULT_ROUTING, loadRouting, withPlan, type RoutingRules,
} from "./lib/sequenceRouting";
import { leadInputsFromResults, leadInputsFromRows2, leadInputsFromNoSignal, leadInputsFromDuplicates, estimateSheetMonths, setSheetEstimates, setFileDateOverride } from "./lib/leadFiling";
import AllLeads, { type LeadsPreset } from "./components/AllLeads";
import ApolloStatus, { listRowForLead } from "./components/ApolloStatus";
import { buildFactsMap, leadsForRule, type SmartRule } from "./lib/smartRules";
import ApolloSyncPanel, { leadsDueForApollo } from "./components/ApolloSyncPanel";
import Files, { type FilesPick } from "./components/Files";
import RateLimitNote from "./components/RateLimitNote";
import { loadEmailChecks, saveEmailChecks, readVerifierFiles, indexChecks, type EmailCheck } from "./lib/deliverability";
import { loadEngagements, parseEngagements, replaceEngagements, buildEngagementIndex, setEngagementIndex, engagementsFor, type Engagement } from "./lib/engagements";
import { pullHubspotEngagements, requestHubspotConsent } from "./lib/hubspotSync";
import {
  applyStickyState, attachScanResultsToContacts, loadContactsFromDB,
  mergeContactsFromParsedFiles, persistContact, type Contact,
} from "./lib/contacts";
import {
  loadHistoryFromDB, persistHistoryEntry, deleteHistoryEntryFromDB,
  buildHistoryEntry, combineHistoryEntries, syncRowIntoHistory, type HistoryEntry,
} from "./lib/history";
import {
  loadLeadListsFromDB, persistLeadList, deleteLeadListFromDB, createLeadList,
  renameLeadList, deleteLeadList, addRowsToList, addExportRowsToList, removeRowFromList, updateLeadListMeta, cycleLeadList, setSmartListRows, listRowKey, makeSmartList, type LeadList, type ListedLeadRow,
} from "./lib/leadLists";
import { plannedMonthLists, missingMonthLists } from "./lib/monthLists";
import { loadRuleOverrides, persistRuleOverrides } from "./lib/ruleOverrides";
import { isUnlocked, setUnlocked, currentAccount, setCurrentAccount, AUTH_EMAIL, type Account } from "./lib/auth";
import { formatCentral, PLATFORM_TZ } from "./lib/centralTime";
import { useNow } from "./lib/useNow";
import SequenceCleaner from "./components/SequenceCleaner";
import EmailPrompts from "./components/EmailPrompts";
import ApolloRules from "./components/ApolloRules";
import {
  loadDispositionsFromDB, persistDisposition, deleteDispositionFromDB,
  createCustomDisposition, type CustomDisposition,
} from "./lib/dispositions";
import {
  loadCompanyProfilesFromDB, persistCompanyProfile, companiesNeedingEnrichment,
  upsertProfileFromApollo, type CompanyProfile,
} from "./lib/companyProfiles";
import { enrichCompaniesViaApollo, MAX_COMPANY_BATCH, type CompanyEnrichOutcome } from "./lib/apolloEnrich";
import { checkWebVisits, orgIdsOf, applyWebVisits, type VisitProgress } from "./lib/webVisits";
import { checkStanding, knownHitsFor, SOURCE_META, type StandingProgress, type StandingSource } from "./lib/leadStanding";
import { pullTeamUploads, DEFAULT_PULL_MONTHS, checkLeadsInApollo, applyCheckResults, searchApolloSequences, type PullProgress, type CheckProgress } from "./lib/apolloLive";
import type { SaveReport } from "./lib/saveReport";
import Recycle from "./components/Recycle";
import Reps from "./components/Reps";
import { lockRawNotes } from "./lib/rawNoteLock";
import { countRecycle, loadRecycleRules, saveRecycleRules, type RecycleRules } from "./lib/recycle";
import "./styles.css";
import { confirmAction } from "./lib/confirmBox";

export interface UploadedFile {
  name: string;
  rows: number;
}

export type View =
  | "home" | "scanner" | "scanner2" | "scanner3" | "library" | "allleads"
  | "queue" | "files" | "recycle" | "refresher" | "reps" | "campaigns" | "history" | "lists" | "docs" | "diagnostics" | "agents" | "cleaner" | "prompts" | "rules";

/** The three scanners, kept in their own collapsible sidebar section.
 *  Per Jack: "build the scanners into a drop down section on the left hand
 *  side." They are the on-ramp; the groups below are where leads live. */
const SCANNER_NAV: { key: View; label: string }[] = [
  { key: "scanner", label: "Main Scanner" },
];
/** Per Jack: "custom and csp scanner are not important anymore those were
 *  one time builds … do not delete them, but instead just hide them". Both
 *  still work exactly as before; they sit behind a small closed toggle at
 *  the bottom of the Scanners group, and their leads stay in All leads. */
const RETIRED_SCANNER_NAV: { key: View; label: string }[] = [
  { key: "scanner2", label: "Custom Scanner September" },
  { key: "scanner3", label: "CSP Scanner" },
];

/** Per Jack, 2026-12-04: "remove sequence scanner and reps tabs". Same
 *  treatment as the retired scanners above — out of the tab list, code and
 *  suites kept, behind a closed toggle at the foot of the Leads group. A
 *  rep signing in still lands on Reps (see the sign-in handler), and the
 *  toggle opens itself whenever one of them is on screen, so neither view
 *  can be reached and then stranded. */
const NAV_GROUPS: {
  title: string;
  items: { key: View; label: string }[];
  retired?: { label: string; title: string; items: { key: View; label: string }[] };
}[] = [
  { title: "Leads", items: [
    { key: "allleads", label: "All leads" },
  ], retired: {
    label: "Retired tabs",
    title: "Reps and Sequence Scanner: kept but hidden.",
    items: [
      { key: "reps", label: "Reps" },
      { key: "cleaner", label: "Sequence Scanner" },
    ],
  } },
  // 12/11, per Jack: "get rid of prompts tab here", with the reason —
  // "this is just the scanner and vault basiclly going forward". Hidden,
  // not deleted, his own rule from 2026-10-29 ("do not delete them, but
  // instead just hide them"): the view, its store and its suite are all
  // untouched, so bringing it back is moving one line.
  { title: "Archive", items: [
    { key: "lists", label: "Lists" },
    { key: "history", label: "History" },
    { key: "rules", label: "Apollo rules" },
  ], retired: {
    label: "Retired tabs",
    title: "Prompts: kept but hidden.",
    items: [
      { key: "prompts", label: "Prompts" },
    ],
  } },
];


/** Keeps a view mounted after its first visit and skips re-rendering it while
 *  it is hidden (it renders once on the way out, drawing nothing — see
 *  AllLeads' hiddenView — so no hidden copy of the page stays in the DOM). Per Jack: "slow to move from any tab to all leads". All
 *  leads rebuilt its filter pass, sort and counts over every lead on every
 *  visit (~0.3 s at 40,000 leads, ~1 s the first time); kept alive, coming
 *  back reuses its built filters, sort and counts and only draws one page. While hidden it is frozen (no re-render),
 *  so a long Apollo run updating leads costs nothing on other tabs; it
 *  catches up once, on the way back in. A changed `key` on the child still
 *  remounts it, which is how a preset or a Files pick re-seeds its filters. */
const KeepAliveGate = memo(function KeepAliveGate({ children }: { active: boolean; children: ReactNode }) {
  return <>{children}</>;
}, (prev, next) => !prev.active && !next.active);

export default function App() {
  const [unlocked, setUnlockedState] = useState(isUnlocked());
  const [view, setView] = useState<View>("home");
  // See KeepAliveGate: All leads stays mounted once opened.
  const [allLeadsVisited, setAllLeadsVisited] = useState(false);
  useEffect(() => { if (view === "allleads") setAllLeadsVisited(true); }, [view]);
  // Build All leads once in the background after startup, while the app is
  // idle, so even the FIRST click into it is a show rather than a ~1 s build
  // at 40,000 leads. One render with the gate open, then frozen again.
  const [allLeadsWarm, setAllLeadsWarm] = useState(false);
  const [showDiscardNames, setShowDiscardNames] = useState(false);
  // Everyone the Apollo syncs have named — what a new upload is checked
  // against. Per Jack: "see if any of those have been added in apollo
  // already so i can remove them from the csv".
  const [apolloRoster, setApolloRoster] = useState<ApolloRosterEntry[]>([]);
  useEffect(() => { loadApolloRoster().then(setApolloRoster).catch(() => { /* empty roster is fine */ }); }, []);
  // The Main Scanner batch on screen, waiting for Save, and what Save did.
  const [pendingMain, setPendingMain] = useState<LeadInput[] | null>(null);
  const [mainSaved, setMainSaved] = useState<SaveReport | null>(null);
  // Sidebar scanner section. A per-viewer display preference, so browser
  // storage is the right home for it — wrapped, since storage can throw.
  const [scannersOpen, setScannersOpen] = useState(() => {
    try { return localStorage.getItem("navScannersOpen") !== "0"; } catch { return true; }
  });
  // Sidebar collapsed to an icon rail. Display preference only.
  const [navCollapsed, setNavCollapsed] = useState(() => {
    try { return localStorage.getItem("navCollapsed") === "1"; } catch { return false; }
  });
  function toggleNavCollapsed() {
    setNavCollapsed((v) => {
      try { localStorage.setItem("navCollapsed", v ? "0" : "1"); } catch { /* preference only */ }
      return !v;
    });
  }
  // Retired scanners: closed unless opened, or one of them is on screen.
  const [retiredOpen, setRetiredOpen] = useState(() => {
    try { return localStorage.getItem("navRetiredScannersOpen") === "1"; } catch { return false; }
  });
  function toggleRetired() {
    setRetiredOpen((v) => {
      try { localStorage.setItem("navRetiredScannersOpen", v ? "0" : "1"); } catch { /* preference only */ }
      return !v;
    });
  }
  // Retired tabs inside a nav group (Reps, Sequence Scanner). Same rule.
  const [retiredTabsOpen, setRetiredTabsOpen] = useState(() => {
    try { return localStorage.getItem("navRetiredTabsOpen") === "1"; } catch { return false; }
  });
  function toggleRetiredTabs() {
    setRetiredTabsOpen((v) => {
      try { localStorage.setItem("navRetiredTabsOpen", v ? "0" : "1"); } catch { /* preference only */ }
      return !v;
    });
  }
  function toggleScanners() {
    setScannersOpen((v) => {
      try { localStorage.setItem("navScannersOpen", v ? "0" : "1"); } catch { /* preference only */ }
      return !v;
    });
  }
  // Bumped by either scanner's "Start over" so its key changes and the
  // component remounts. A scan retains ~146 MB that clearing the state does
  // not release, because React keeps the last render's memoised rows on the
  // fiber; unmounting does release it. Shared by both scanners because only
  // one is ever mounted.
  const [scanEpoch, setScanEpoch] = useState(0);

  const [results, setResults] = useState<ResultRow[] | null>(null);
  const [uploadedFiles, setUploadedFiles] = useState<{ name: string; rows: number }[]>([]);
  const [libraryEntries, setLibraryEntries] = useState<LibraryEntry[]>([]);
  const [libraryGroups, setLibraryGroups] = useState<LibraryGroup[]>([]);
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [companyProfiles, setCompanyProfiles] = useState<CompanyProfile[]>([]);
  // Verifier results per email (lib/deliverability.ts). Loaded once; an
  // import merges in and saves. Apollo's own verdict rides on each lead.
  const [emailChecks, setEmailChecks] = useState<EmailCheck[]>([]);
  useEffect(() => { loadEmailChecks().then(setEmailChecks).catch(() => setEmailChecks([])); }, []);
  async function importVerifierFiles(files: ParsedFile[]) {
    const r = readVerifierFiles(files);
    await saveEmailChecks(r.checks);
    setEmailChecks((prev) => { const m = indexChecks(prev); r.checks.forEach((c) => m.set(c.email, c)); return [...m.values()]; });
    return r;
  }
  // Deals and sales meetings from HubSpot, Notion and Echo (lib/engagements.ts).
  // A lead that matches one is Account manager only.
  const [engagements, setEngagements] = useState<Engagement[]>([]);
  useEffect(() => { loadEngagements().then(setEngagements).catch(() => setEngagements([])); }, []);
  async function importEngagementFiles(files: ParsedFile[]) {
    let skipped = 0;
    const rows: Engagement[] = [];
    for (const f of files) {
      const cols = f.fields?.length ? f.fields : Object.keys(f.data[0] ?? {});
      const r = parseEngagements(cols, f.data as Record<string, unknown>[]);
      rows.push(...r.rows); skipped += r.skipped;
    }
    const next = await replaceEngagements(engagements, rows);
    setEngagements(next);
    const bySource: Record<string, number> = {};
    for (const e of rows) bySource[e.source] = (bySource[e.source] ?? 0) + 1;
    return { imported: rows.length, skipped, bySource };
  }
  // The same records, read live from the viewer's own HubSpot connector
  // instead of a file. Per Jack (2026-11-24), after a live deal turned up
  // inside a cold sequence: "remove anyone like this, this is an active
  // deal." Read-only — lib/hubspotSync.ts refuses every HubSpot write.
  async function pullHubspot(onStatus?: (s: string) => void) {
    await requestHubspotConsent();
    const { rows, total, truncated } = await pullHubspotEngagements(onStatus);
    const next = await replaceEngagements(engagements, rows);
    setEngagements(next);
    return { pulled: rows.length, total, truncated };
  }
  const engagementIndex = useMemo(() => buildEngagementIndex(engagements), [engagements]);
  setEngagementIndex(engagementIndex);
  const [leadLists, setLeadLists] = useState<LeadList[]>([]);
  /** Latest lists, for handlers that run after an await (a confirm or the
   *  file-name box): smart lists can refresh while the dialog is open, and
   *  the render that created the handler would put their old rows back. */
  const leadListsRef = useRef(leadLists);
  leadListsRef.current = leadLists;
  /** Every lead ever scanned, all three scanners. See lib/leadStore.ts. */
  const [leads, setLeads] = useState<StoredLead[]>([]);
  // Per Jack: Sheet files are pre-May 2026, "so lets try and guess its
  // month". Recomputed whenever the leads change, before anything renders
  // a month (arrivalOf reads it).
  const sheetEstimates = useMemo(() => estimateSheetMonths(leads), [leads]);
  setSheetEstimates(sheetEstimates);
  /** Rewriting stored Main notes with today's note rules — see lib/noteRefresh.ts. */
  const [noteRefresh, setNoteRefresh] = useState<{ done: number; total: number; changed: number; finished: boolean; missing?: [string, number][] } | null>(null);
  async function runNoteRefresh(from?: StoredLead[], overrides: RuleOverrides = ruleOverrides) {
    const base = from ?? leadsRef.current;
    setNoteRefresh({ done: 0, total: base.length, changed: 0, finished: false });
    try {
      const missing = new Map<string, number>();
      const changed = await refreshMainNotes(base, overrides, (done, total) =>
        setNoteRefresh((p) => ({ done, total, changed: p?.changed ?? 0, finished: false })), 250, missing);
      if (changed.length) {
        // A refresh can run for tens of seconds. Apply it only to leads that
        // are still here and whose note nobody touched meanwhile: a lead
        // deleted in Files must not come back, and a note a new upload just
        // merged must not be replaced by the stale one.
        const before = new Map(base.map((l) => [l.key, l.notes]));
        const current = new Map(leadsRef.current.map((l) => [l.key, l]));
        const apply = (l: StoredLead, n: StoredLead): StoredLead => {
          const out: StoredLead = { ...l, notes: n.notes, tier: n.tier, score: n.score, productArea: n.productArea };
          if (n.gradeOverride) out.gradeOverride = n.gradeOverride;
          if (n.dynamicsView) out.dynamicsView = n.dynamicsView; else delete out.dynamicsView;
          return out;
        };
        const keep = changed.filter((c) => { const cur = current.get(c.key); return !!cur && cur.notes === before.get(c.key); });
        const byKey = new Map(keep.map((l) => [l.key, l]));
        setLeads((prev) => prev.map((l) => { const n = byKey.get(l.key); return n && l.notes === before.get(l.key) ? apply(l, n) : l; }));
        if (keep.length) await saveLeads(keep.map((c) => apply(current.get(c.key)!, c)));
      }
      // A rescan of a few files from Files doesn't make the whole store current.
      if (!from || from.length >= leadsRef.current.length) markNoteRulesCurrent();
      setNoteRefresh((p) => ({ done: p?.total ?? 0, total: p?.total ?? 0, changed: changed.length, finished: true,
        missing: [...missing.entries()].sort((a, b) => b[1] - a[1]) }));
    } catch (e) {
      setNoteRefresh(null);
      setError(`Notes could not be refreshed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  // engagementIndex is a dependency on purpose: every view keys its Apollo
  // standing off this object, and a deal import must move leads into
  // "Account manager only" without each view threading a second index.
  const apolloIndex = useMemo(() => buildRosterIndex(apolloRoster, leads), [apolloRoster, leads, engagementIndex]); // eslint-disable-line react-hooks/exhaustive-deps
  setStatusRoster(apolloIndex);
  const leadsRef = useRef(leads);
  // Per Jack: "be able to edit where it stored with which month and delete".
  // A file's date is set by hand (lib/leadFiling.ts); the new array makes
  // every view that groups by month re-read it.
  function setFileDate(file: string, date: string | null) {
    setFileDateOverride(file, date);
    setLeads((prev) => [...prev]);
  }
  /** Delete an uploaded file: leads that came only from it are deleted,
   *  leads also in another file just lose this file's name. Lists, Library
   *  and History copies are separate and untouched. */
  async function removeFile(file: string): Promise<{ deleted: number; kept: number }> {
    const del: string[] = [];
    const trimmed: StoredLead[] = [];
    for (const l of leadsRef.current) {
      if (!l.sourceFiles.includes(file)) continue;
      if (l.sourceFiles.length <= 1) { del.push(l.key); continue; }
      trimmed.push({ ...l, sourceFiles: l.sourceFiles.filter((f) => f !== file), ...(l.fileSeen ? { fileSeen: l.fileSeen.filter((x) => x.file !== file) } : {}) });
    }
    const gone = new Set(del);
    const byKey = new Map(trimmed.map((l) => [l.key, l]));
    setLeads((prev) => prev.filter((l) => !gone.has(l.key)).map((l) => byKey.get(l.key) ?? l));
    await deleteLeads(del);
    await saveLeads(trimmed);
    await removeRawNotesForFile(file, del, trimmed.map((l) => l.key)).catch(() => {});
    setFileDateOverride(file, null);
    return { deleted: del.length, kept: trimmed.length };
  }
  leadsRef.current = leads;
  const rosterPulledAt = useMemo(
    () => apolloRoster.reduce((m, r) => (r.uploadedAt && r.syncedAt > m ? r.syncedAt : m), ""), [apolloRoster]);

  /** Pull Jack and Carly's recent Apollo CSV uploads into the roster. Each
   *  page is stored as it lands, so Stop keeps what was read. */
  async function pullApollo(months: number, onProgress: (p: PullProgress) => void, signal: AbortSignal) {
    return pullTeamUploads({
      months, onProgress, signal,
      onEntries: async (entries) => {
        setApolloRoster((prev) => mergeRoster(prev, entries));
        await saveApolloRoster(entries);
      },
    });
  }
  // ---- Live sync. Per Jack: "make sure we are running this live … every 24
  // hours to fresh" and "work around the 400 limit api call per hour". The
  // per-lead check costs one Apollo call per lead (400 an hour). The sync
  // reads Apollo's contacts newest-UPDATED first, 100 per call, and stops at
  // the last sync, so it only reads what changed — a few calls a day. Each
  // contact it reads also refreshes the matching stored lead (same email),
  // so Home, All leads and Reps never show an older check over newer data.
  type SyncMode = "off" | "15m" | "1h" | "24h";
  const SYNC_MS: Record<SyncMode, number> = { off: 0, "15m": 15 * 60_000, "1h": 3_600_000, "24h": 86_400_000 };
  const [syncMode, setSyncModeState] = useState<SyncMode>(() => { try { return (localStorage.getItem("apolloAutoSync") as SyncMode) || "24h"; } catch { return "24h"; } });
  const setSyncMode = (m: SyncMode) => { setSyncModeState(m); try { localStorage.setItem("apolloAutoSync", m); } catch { /* preference only */ } };
  const [lastSyncAt, setLastSyncAt] = useState<string>(() => { try { return localStorage.getItem("apolloLastSyncAt") || ""; } catch { return ""; } });
  const [syncRun, setSyncRun] = useState<{ running: boolean; read: number; updated: number; error: string } | null>(null);
  const syncBusy = useRef(false);
  const syncBlocked = useRef(false);
  function applyRosterToLeads(entries: ApolloRosterEntry[], at: string) {
    const byEmail = new Map<string, ApolloRosterEntry>();
    for (const e of entries) for (const em of [e.email, ...(e.emails || [])]) if (em) byEmail.set(em.toLowerCase(), e);
    const changed: StoredLead[] = [];
    const next = leadsRef.current.map((l) => {
      const e = l.email ? byEmail.get(l.email.toLowerCase()) : undefined;
      if (!e || !e.seqStates?.length) return l;
      if (l.apollo && l.apollo.syncedAt >= at) return l;
      const base = l.apollo ?? { syncedAt: at, sequences: [], callCount: 0, outcomes: {}, lastOutcome: "", lastCallAt: "" };
      const u: StoredLead = { ...l, apollo: { ...base, syncedAt: at, sequences: e.seqStates }, apolloCheckedAt: at };
      changed.push(u);
      return u;
    });
    if (changed.length) {
      const by = new Map(changed.map((l) => [l.key, l]));
      leadsRef.current = next;
      setLeads((prev) => prev.map((l) => by.get(l.key) ?? l));
      saveLeads(changed).catch(() => {});
    }
    return changed.length;
  }
  async function runLiveSync() {
    if (syncBusy.current) return;
    syncBusy.current = true;
    const started = new Date().toISOString();
    setSyncRun({ running: true, read: 0, updated: 0, error: "" });
    let updated = 0;
    try {
      const p = await pullTeamUploads({
        months: DEFAULT_PULL_MONTHS,
        ...(lastSyncAt ? { sinceUpdated: lastSyncAt } : {}),
        onProgress: (pp) => setSyncRun((r) => (r ? { ...r, read: pp.scanned } : r)),
        onEntries: async (entries) => {
          setApolloRoster((prev) => mergeRoster(prev, entries));
          await saveApolloRoster(entries);
          updated += applyRosterToLeads(entries, started);
          setSyncRun((r) => (r ? { ...r, updated } : r));
        },
      });
      setLastSyncAt(started);
      try { localStorage.setItem("apolloLastSyncAt", started); } catch { /* ignore */ }
      setSyncRun({ running: false, read: p.scanned, updated, error: "" });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setSyncRun({ running: false, read: 0, updated, error: msg });
      // Apollo isn't reachable from this view (opened outside claude.ai, or
      // not connected): stop retrying every minute until asked again.
      syncBlocked.current = true; // retried by Sync now, or the next time the page opens
    } finally { syncBusy.current = false; }
  }
  // Runs on open when the last sync is older than the chosen interval, then
  // re-checks once a minute while the page is open.
  useEffect(() => {
    if (syncMode === "off" || !leads.length) return;
    const due = () => !syncBlocked.current && (!lastSyncAt || Date.now() - Date.parse(lastSyncAt) >= SYNC_MS[syncMode]);
    if (due()) void runLiveSync();
    const t = setInterval(() => { if (due()) void runLiveSync(); }, 60_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncMode, lastSyncAt, leads.length > 0]);

  /** Look every given lead up in Apollo, one free read-only search each,
   *  and write where they stand onto the lead. Saved in batches as they
   *  land, so Stop keeps what was read. */
  async function checkLeadsLive(targets: StoredLead[], onProgress: (p: CheckProgress) => void, signal: AbortSignal) {
    return checkLeadsInApollo({
      leads: targets, onProgress, signal,
      onResults: async (results) => {
        // Saved from the ref, never from inside the updater: an updater's
        // side effects are not guaranteed to have run by the next line
        // (see CLAUDE.md, mutateResults).
        const { changed } = applyCheckResults(leadsRef.current, results);
        setLeads((prev) => applyCheckResults(prev, results).leads);
        if (changed.length) await saveLeads(changed).catch((e) =>
          setError(`Apollo results could not be stored: ${e instanceof Error ? e.message : String(e)}`));
      },
    });
  }
  /** The Home panel's Apollo run. Held here, not in the panel, so it keeps
   *  going while you move to another view. */
  const [homeCheck, setHomeCheck] = useState<CheckProgress | null>(null);
  const [homeCheckError, setHomeCheckError] = useState("");
  const homeCheckAbort = useRef<AbortController | null>(null);
  async function runHomeCheck(targets: StoredLead[]) {
    if (!targets.length || (homeCheck && !homeCheck.finished)) return;
    const ac = new AbortController();
    homeCheckAbort.current = ac;
    setHomeCheckError("");
    setHomeCheck({ total: targets.length, done: 0, found: 0, notFound: 0, skipped: 0, errors: 0, finished: false });
    try {
      const p = await checkLeadsLive(targets, setHomeCheck, ac.signal);
      setHomeCheck({ ...p, finished: true });
    } catch (e) {
      setHomeCheckError(e instanceof Error ? e.message : String(e));
      setHomeCheck((x) => (x ? { ...x, finished: true } : x));
    } finally { homeCheckAbort.current = null; }
  }
  // Per Jack: "when i upload a lead list i need it to be saved to all leads
  // than ran against in apollo … a simple workflow with a button or two".
  // Save & check stores the batch, then looks every lead in it up in Apollo
  // (Strong Signal first), on the same run the Home panel uses — so it
  // keeps going while you move around, and stops cleanly at Apollo's
  // 400-an-hour cap with what it read kept.
  const [uploadCheckKeys, setUploadCheckKeys] = useState<string[] | null>(null);
  const [uploadCheckLabel, setUploadCheckLabel] = useState("");
  const [uploadCheckSkipped, setUploadCheckSkipped] = useState(0);
  /** Per Jack 2026-12-11: note at upload whether we have already spoken
   *  with the person or their company. Free and read-only, so it runs with
   *  every save rather than behind a button; its progress is on the strip. */
  const [uploadSpoke, setUploadSpoke] = useState<StandingProgress | null>(null);
  const [standingKeys, setStandingKeys] = useState<string[] | null>(null);
  const [uploadCheckNothingDue, setUploadCheckNothingDue] = useState(false);
  // A forced check (a list's "Re-check not added") looks every lead up again,
  // even ones checked this week: someone added to a sequence since their last
  // check still reads "never sequenced" until they are looked up again.
  const uploadCheckForce = useRef(false);
  useEffect(() => {
    if (!uploadCheckKeys || (homeCheck && !homeCheck.finished)) return;
    const want = new Set(uploadCheckKeys);
    const inUpload = leads.filter((l) => want.has(l.key));
    if (!inUpload.length) return; // the save has not landed in state yet
    // Per Jack: "if it is already scanned and populated here it doesnt have
    // to do that". A lead already checked in Apollo this week is not looked
    // up again; re-uploading a file to refresh its notes costs no lookups
    // for anyone already done. Same 7-day rule as every other check.
    const targets = uploadCheckForce.current ? inUpload : leadsDueForApollo(inUpload);
    uploadCheckForce.current = false;
    setUploadCheckSkipped(inUpload.length - targets.length);
    setUploadCheckKeys(null);
    if (!targets.length) { setUploadCheckNothingDue(true); return; }
    setUploadCheckNothingDue(false);
    void runHomeCheck(targets);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, uploadCheckKeys, homeCheck]);
  function fileLeadsAndCheck(inputs: LeadInput[], label: string): SaveReport {
    const report = fileLeads(inputs);
    const keys = [...new Set(inputs.map((i) => leadKeyOfInput(i)).filter(Boolean))];
    if (keys.length) { setUploadCheckLabel(label); setUploadCheckSkipped(0); setUploadCheckNothingDue(false); setUploadCheckKeys(keys); }
    return report;
  }

  /** What the qualification gate just threw away. Transient by necessity —
   *  a discarded lead is never stored, so this is the only record of it. */
  const [lastDiscards, setLastDiscards] =
    useState<{ discarded: DiscardedLead[]; sizeUnknown: string[] } | null>(null);
  const [funnels, setFunnels] = useState<ApolloFunnel[]>([]);
  const [routing, setRouting] = useState<RoutingRules>(DEFAULT_ROUTING);
  /** Seeds All leads' sequence filter when arriving from a campaign card,
   *  so "open these leads" lands on that sequence rather than everything. */
  const [leadsSequenceEntry, setLeadsSequenceEntry] = useState<string>("");
  /** Files picked on the Files tab, handed to All leads as its file filter. */
  const [leadsFilesEntry, setLeadsFilesEntry] = useState<FilesPick>({ files: [], verdict: "all", line: "all" });
  /** Same idea, for Home's status links. */
  const [leadsStatusEntry, setLeadsStatusEntry] = useState<LeadStatus | "">("");
  /** And for Home's named views ("Strong signal · never contacted" …). */
  const [leadsPresetEntry, setLeadsPresetEntry] = useState<LeadsPreset | "">("");
  const [dispositions, setDispositions] = useState<CustomDisposition[]>([]);
  const [ruleOverrides, setRuleOverrides] = useState<RuleOverrides>(DEFAULT_RULE_OVERRIDES);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (loading || allLeadsVisited || leads.length === 0) return;
    let cancelled = false;
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    const go = () => { if (!cancelled) { setAllLeadsVisited(true); setAllLeadsWarm(true); } };
    const t = window.setTimeout(() => (w.requestIdleCallback ? w.requestIdleCallback(go, { timeout: 5000 }) : go()), 1500);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [loading, allLeadsVisited, leads.length]);
  useEffect(() => {
    if (!allLeadsWarm) return;
    const t = window.setTimeout(() => setAllLeadsWarm(false), 0);
    return () => window.clearTimeout(t);
  }, [allLeadsWarm]);
  const [error, setError] = useState<string | null>(null);
  const [notesPanelTab, setNotesPanelTab] = useState<"notes" | "cheatsheet" | "dispositions" | null>(null);

  const [loadedScanStats, setLoadedScanStats] =
    useState<{ rowsScanned: number; duplicatesRemoved: number; largestDuplicateGroup: number } | null>(null);
  const [loadedDropped, setLoadedDropped] =
    useState<{ noSignalRows: NoSignalRow[]; duplicateRows: DuplicateRow[] } | null>(null);
  const [loadedHistoryEntryId, setLoadedHistoryEntryId] = useState<string | null>(null);

  const [autoEnrichCompanies, setAutoEnrichCompanies] = useState(() => {
    try { return localStorage.getItem("autoEnrichCompanies") === "1"; } catch { return false; }
  });
  const [pendingEnrich, setPendingEnrich] = useState<{ companyName: string; domain: string }[]>([]);
  const [companyEnrichOutcomes, setCompanyEnrichOutcomes] = useState<CompanyEnrichOutcome[] | null>(null);
  const [companyEnriching, setCompanyEnriching] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [lib, hist, cts, lists, disp, profiles, rules, storedLeads, storedFunnels, storedRouting] = await Promise.all([
          loadLibraryFromDB(), loadHistoryFromDB(), loadContactsFromDB(),
          loadLeadListsFromDB(), loadDispositionsFromDB(), loadCompanyProfilesFromDB(),
          loadRuleOverrides(), loadLeads(), loadFunnels(), loadRouting(),
        ]);
        // Prune before seeding, so a folder removed here cannot be
        // recreated by the seeding pass in the same breath.
        const { groups: pruned, removed, blocked } = pruneEmptyMonthFoldersBefore(lib.groups, lib.entries);
        removed.forEach((g) => deleteGroupFromDB(g.id));
        const { groups: seededGroups, created } = ensureMonthFoldersExist(pruned);
        setLibraryEntries(lib.entries);
        setLibraryGroups(seededGroups);
        created.forEach((g) => persistGroup(g));
        setHistoryEntries(hist);
        setContacts(cts);
        setLeadLists(lists);
        setDispositions(disp);
        setCompanyProfiles(profiles);
        setRuleOverrides(rules);
        // Clear the target sequences the old upload-time auto-router set.
        // Only machine-made, never-exported plans: a plan set by hand, or
        // one already exported, is real history and stays.
        const autoQueued = storedLeads.filter((l) => l.plan?.by === "rule" && l.plan.status === "queued");
        const cleaned = autoQueued.length
          ? storedLeads.map((l) => (l.plan?.by === "rule" && l.plan.status === "queued" ? withPlan(l, null) : l))
          : storedLeads;
        if (autoQueued.length) {
          const cleared = new Set(autoQueued.map((l) => l.key));
          saveLeads(cleaned.filter((l) => cleared.has(l.key))).catch(() => {});
        }
        setLeads(cleaned);
        // New note rules: rewrite every stored Main note once, in the
        // background. Per Jack: "update all the leads in here with the new
        // note rule".
        if (noteRulesStale() && cleaned.length) void runNoteRefresh(cleaned, rules);
        setFunnels(storedFunnels);
        setRouting(storedRouting);
        if (blocked.length) {
          setError(
            `Kept ${blocked.length} older month folder(s) that still hold filed leads: ` +
            blocked.map((b) => `${b.group.name} (${b.fileCount} file(s))`).join(", ")
          );
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not open local storage.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  function toggleAutoEnrichCompanies() {
    setAutoEnrichCompanies((prev) => {
      const next = !prev;
      try { localStorage.setItem("autoEnrichCompanies", next ? "1" : "0"); } catch { /* ignore */ }
      return next;
    });
  }

  /** Every row of a Main Scanner batch as lead inputs: scored rows, the
   *  rows detection skipped, and the repeats it merged (for their file). */
  function mainInputsFor(
    parsedFiles: ParsedFile[],
    scanned: ResultRow[],
    dropped: { noSignalRows?: NoSignalRow[]; duplicateRows?: DuplicateRow[] } = {},
  ): LeadInput[] {
    const scoredInputs = leadInputsFromResults(scanned);
    // Every Main row id ends "<file>-<row>", so the raw CSV row behind a
    // skipped or merged row can be found again for the raw store.
    const rawOf = (id: string) => {
      const m = id.match(/(\d+)-(\d+)$/);
      return m ? parsedFiles[Number(m[1])]?.data[Number(m[2])] as Record<string, unknown> | undefined : undefined;
    };
    const noSignalInputs = leadInputsFromNoSignal(dropped.noSignalRows ?? [], rawOf);
    const batchKeys = new Set([...scoredInputs, ...noSignalInputs].map((i) => leadKeyOfInput(i)));
    return [
      ...scoredInputs,
      ...noSignalInputs,
      // Repeats the scanner merged away still say which files a lead is on.
      ...leadInputsFromDuplicates(dropped.duplicateRows ?? [], batchKeys, rawOf),
    ];
  }

  function recordHistory(
    parsedFiles: ParsedFile[],
    scanned: ResultRow[],
    tag = "",
    duplicatesRemoved = 0,
    dropped: { noSignalRows?: NoSignalRow[]; duplicateRows?: DuplicateRow[] } = {},
    // Adding or removing a file post-scan re-scans the SAME batch, so the
    // entry it already recorded is superseded rather than joined by a
    // second one — otherwise History shows one upload twice with
    // different file lists and no way to tell which is current.
    replaceId: string | null = null
  ) {
    // The true row count read from the file(s), not just the subset that
    // cleared detection — see Scanner.tsx's lastScanStats for the same fix
    // on the live "Rows scanned" stat. A History entry's own rowsScanned
    // was silently using scanned.length (post-filter) here too.
    const rowsScanned = parsedFiles.reduce((sum, pf) => sum + pf.data.length, 0);
    // Surviving (first-seen) rows still carry their group's true size even
    // though duplicates themselves were already dropped before `scanned`
    // — see markDuplicateLeads — so this doesn't need to be passed in.
    const largestDuplicateGroup = Math.max(0, ...scanned.map((r) => r.duplicateGroupSize || 0));
    const entry = buildHistoryEntry(
      parsedFiles,
      { results: scanned, rowsScanned, duplicatesRemoved, largestDuplicateGroup, noSignalRows: dropped.noSignalRows, duplicateRows: dropped.duplicateRows },
      { tag }
    );
    scanned.forEach((r) => {
      r.__sourceEntryId = entry.id;
      r.__sourceRowId = r.id;
    });
    setHistoryEntries((prev) => [entry, ...(replaceId ? prev.filter((e) => e.id !== replaceId) : prev)]);
    persistHistoryEntry(entry);
    if (replaceId) deleteHistoryEntryFromDB(replaceId);
    mergeContacts(parsedFiles, scanned);
    // Every scanned lead is stored, not just the Strong Signal ones the
    // Lead Library files. Per Jack: "we need to make this the source of
    // truth for leads ... from raw lead to finished lead in this library".
    // Including the rows detection skipped outright: on the real 500-row
    // file that is 342 leads which exist nowhere else in the app. Per
    // Jack, the Library shows "every lead filtered out".
    // NOT stored yet. Per Jack: "needs a save option when a csv uploads —
    // if save is clicked all contacts and info there is saved". The batch
    // waits here until the Save button on the scanner files it.
    setPendingMain(mainInputsFor(parsedFiles, scanned, dropped));
    setMainSaved(null);
    // Which of this batch's companies still have no Apollo profile — the
    // list the "enrich now?" prompt is built from. Computed from the raw
    // rows so it covers every company in the upload, not just detection
    // hits. Always computed (cheap, local); only SHOWN when the toggle is on.
    const rows = parsedFiles.flatMap((pf) => pf.data.map((r) => ({
      company: String(r["Company Name"] ?? r["companyname"] ?? r["Company"] ?? r["company"] ?? "").trim(),
      email: String(r["Email"] ?? r["emailaddress1"] ?? r["email"] ?? "").trim(),
    })));
    setPendingEnrich(companiesNeedingEnrichment(rows, companyProfiles));
    setCompanyEnrichOutcomes(null);
    return entry;
  }

  /**
   * Store this batch's leads.
   *
   * Reads `prev` from inside the functional updater, never an outer
   * closure — two uploads in quick succession would otherwise race and
   * silently drop one, the stale-closure class of bug this file has hit
   * before (see finishTerminalEnrollments).
   *
   * Only the rows that actually changed are written, in ONE transaction:
   * a cycle of the real files is ~37,000 rows and a per-row dbPut would
   * open 37,000 connections.
   */
  function fileLeads(inputs: LeadInput[]): SaveReport {
    const empty = { rows: inputs.length, stored: 0, repeats: 0, unkeyable: 0, added: 0, updated: 0, discarded: 0 };
    if (inputs.length === 0) return empty;
    // The qualification gate, BEFORE anything is written. Per Jack an IT /
    // MSP / Microsoft-partner company and a confirmed sub-10-employee
    // company are "automatically excluded from being stored" — discarded
    // outright, his explicit choice over keeping a hidden copy. Nothing
    // records them afterwards, so the report below is the only trace and
    // the banner that shows it is not optional polish.
    // Per Jack: "i need to be able to save every lead from the uploads i
    // dont want to miss any". The gate no longer drops anything: a
    // competitor / IT company or a sub-floor company is saved as a Bad Lead
    // with the reason on the record, still visible, still reversible.
    const gated = qualifyLeadInputs(inputs, companyProfiles);
    const { discarded, sizeUnknown } = gated;
    if (discarded.length) setLastDiscards({ discarded, sizeUnknown });
    const kept = [
      ...gated.kept,
      ...discarded.filter((d) => d.input).map((d) => ({
        ...d.input!, tier: "Bad Lead", notFit: `${d.reason}${d.detail ? ` — ${d.detail}` : ""}`,
      })),
    ];
    if (kept.length === 0) return { ...empty, discarded: discarded.length };
    // The raw note, exactly as the file had it — the "before" beside the
    // scanner's "after". Its own store, written once per upload; never on
    // the lead record itself (see lib/rawNotes.ts).
    const uploadedAt = new Date().toISOString();
    appendRawNotes(kept
      .filter((i) => (i.rawNotes || "").trim() || i.rawFields)
      .map((i) => ({
        key: leadKeyOfInput(i),
        seg: { at: uploadedAt, file: i.sourceFile, text: i.rawNotes || "" },
        ...(i.rawFields ? { fields: i.rawFields } : {}),
      })),
    ).catch((e) => setError(`Raw notes could not be stored: ${e instanceof Error ? e.message : String(e)}`));
    setLeads((prev) => {
      // No auto-routing on upload. Per Jack: "im not assigning which
      // sequence here … its which sequence is it in in apollo already".
      // The sequence a lead shows comes from the Apollo sync only.
      const { leads, changed } = mergeLeads(prev, kept);
      if (changed.length) {
        saveLeads(changed).catch((e) =>
          setError(`Leads were scanned, but could not be stored: ${e instanceof Error ? e.message : String(e)}`));
      }
      return leads;
    });
    // Account for every row — see lib/saveReport.ts.
    const keys = kept.map((k) => leadKeyOfInput(k));
    const unique = new Set(keys.filter(Boolean));
    const had = new Set(leads.map((l) => l.key));
    let updated = 0;
    for (const k of unique) if (had.has(k)) updated++;
    return {
      rows: inputs.length,
      stored: unique.size,
      unkeyable: keys.filter((k) => !k).length,
      repeats: keys.filter(Boolean).length - unique.size,
      added: unique.size - updated,
      updated,
      discarded: discarded.length,
    };
  }

  /** The Main Scanner's Save button. */
  function saveMainBatch(check = false) {
    if (!pendingMain) return;
    setMainSaved(check ? fileLeadsAndCheck(pendingMain, "this Main Scanner upload") : fileLeads(pendingMain));
    // Per Jack: note at upload whether we have already spoken with the
    // person or their company. Runs on EVERY save, not only "Save & check"
    // — it reads Echo, Outlook, Switchboard and PSA, never Apollo, and
    // costs nothing, so tying it to the Apollo check would just hide it.
    setStandingKeys([...new Set(pendingMain.map((i) => leadKeyOfInput(i)).filter(Boolean))]);
    setPendingMain(null);
  }

  // Waits for the save to land in state, then sweeps ONCE.
  //
  // The "already swept" mark is a ref, not state, and that is load-bearing:
  // the sweep ends by writing `standing` onto those leads, which changes
  // `leads` and re-runs this effect. Clearing the keys with setState does
  // not settle before that write lands, so a state guard re-entered on
  // every pass and span forever — confirmed live, ~900 sweeps and a frozen
  // tab. A ref is written synchronously, so the second pass sees it.
  // Same reasoning as uploadCheckForce above.
  const standingDone = useRef<string>("");
  useEffect(() => {
    if (!standingKeys) return;
    const mark = standingKeys.join("|");
    if (standingDone.current === mark) return;
    const want = new Set(standingKeys);
    const inUpload = leads.filter((l) => want.has(l.key));
    if (!inUpload.length) return; // the save has not landed in state yet
    standingDone.current = mark;
    setStandingKeys(null);
    setUploadSpoke(null);
    void checkStandingForLeads(inUpload, setUploadSpoke).then(setUploadSpoke).catch(() => setUploadSpoke(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, standingKeys]);

  /** Apply a change to some leads by key, in state and in the store. Reads
   *  `prev` inside the updater, never a closure — the queue fires these in
   *  quick succession (export, then move, then export again). */
  function updateLeads(keys: string[], fn: (l: StoredLead) => StoredLead) {
    const want = new Set(keys);
    setLeads((prev) => {
      const changed: StoredLead[] = [];
      const next = prev.map((l) => {
        if (!want.has(l.key)) return l;
        const u = fn(l);
        if (u !== l) changed.push(u);
        return u;
      });
      if (changed.length) {
        saveLeads(changed).catch((e) =>
          setError(`Could not save the queue change: ${e instanceof Error ? e.message : String(e)}`));
      }
      return changed.length ? next : prev;
    });
  }

  // The recycle queue — see lib/recycle.ts. The rules are a preference in
  // this browser; the only thing stored on a lead is the download stamp.
  const [recycleRules, setRecycleRules] = useState<RecycleRules>(() => loadRecycleRules());
  const changeRecycleRules = (r: RecycleRules) => { setRecycleRules(r); saveRecycleRules(r); };
  const markRecycleDownloaded = (keys: string[], on: boolean) => {
    const now = new Date().toISOString();
    updateLeads(keys, (l) => {
      if (on) return { ...l, recycle: { downloadedAt: now } };
      if (!l.recycle) return l;
      const { recycle: _drop, ...rest } = l; void _drop;
      return rest as StoredLead;
    });
  };
  const recycleCounts = useMemo(() => countRecycle(leads, recycleRules), [leads, recycleRules, engagementIndex]);

  /** Per Jack: tag companies that visited wiredcio.com when we have a
   *  contact there. Checks each company behind these leads once (read-only)
   *  and tags every stored lead at that company. */
  async function checkVisitsForLeads(targets: StoredLead[], onProgress: (p: VisitProgress) => void, signal: AbortSignal): Promise<VisitProgress> {
    const ids = orgIdsOf(targets);
    let last: VisitProgress = { total: ids.length, done: 0, visited: 0, errors: 0, finished: true };
    const byOrg = await checkWebVisits(ids, (p) => { last = p; onProgress(p); }, signal);
    const byKey = new Map(applyWebVisits(leads, byOrg).map((l) => [l.key, l]));
    if (byKey.size) updateLeads([...byKey.keys()], (l) => byKey.get(l.key) ? { ...l, webVisits: byKey.get(l.key)!.webVisits } : l);
    return last;
  }

  /** Per Jack 2026-12-11: "note when i upload leads if we have already
   *  spoken with the person or their company before adding the lead again
   *  to a sequence". One read-only sweep over Echo, Outlook, Switchboard
   *  and PSA; company lookups are cached across every lead at that company.
   *  It writes ONLY `standing` — never the grade, the product line, or
   *  whether the lead downloads. */
  async function checkStandingForLeads(
    targets: StoredLead[], onProgress: (p: StandingProgress) => void,
    sources?: StandingSource[], signal?: { stopped: boolean },
  ): Promise<StandingProgress> {
    const { standings, progress } = await checkStanding(targets, {
      sources, signal, onProgress,
      known: (sub) => {
        const l = targets.find((t) => t.key === sub.key);
        if (!l) return [];
        const m = engagementsFor(l, engagementIndex);
        const e = m?.items[0] ?? null;
        const a = l.apollo;
        return knownHitsFor(sub,
          e ? { source: e.source, stage: e.stage, at: e.at, url: e.url, company: e.company } : null,
          a ? { reached: wasReached(a), calls: a.callCount, lastOutcome: a.lastOutcome, lastAt: a.lastCallAt } : null);
      },
    });
    if (standings.size) updateLeads([...standings.keys()], (l) => ({ ...l, standing: standings.get(l.key) ?? l.standing }));
    return progress;
  }

  /** Move leads' grade by hand, or null to go back to the scanner's own. */
  const moveLeadGrades = (keys: string[], grade: HandGrade | null, reason?: string) => {
    const now = new Date().toISOString();
    updateLeads(keys, (l) => (grade ? moveGrade(l, grade, now, reason) : clearGrade(l)));
  };

  /** Hand-set a status, or null to give it back to the evidence. */
  const setLeadStatus = (keys: string[], status: LeadStatus | null) =>
    updateLeads(keys, (l) => withStatusOverride(l, status));

  /** Every sequence name worth offering in a picker: imported funnels,
   *  routing rules, and any plan already on a lead. */
  const knownSequences = useMemo(() => {
    const set = new Set<string>();
    for (const f of funnels) set.add(f.name);
    for (const v of Object.values(routing.rules)) if (v) set.add(v);
    for (const l of leads) if (l.plan) set.add(l.plan.sequence);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [funnels, routing, leads]);

  /**
   * Re-run the gate over leads ALREADY stored, after enrichment taught us
   * new industries and headcounts.
   *
   * Without this the gate only ever catches companies that happened to be
   * enriched before their leads were scanned, which on a fresh upload is
   * almost none of them — measured on Jack's seven real files, 4,571 of
   * 4,587 companies had no headcount on file at scan time.
   */
  /**
   * Load an Apollo sync file onto the leads already stored.
   *
   * The app cannot call Apollo itself — it is a static bundle with no MCP
   * runtime (see lib/apolloSync.ts). So the round trip is: export the
   * lookup list from here, run the pull in a Claude session, import the
   * result back. This is the import half.
   */
  async function applySyncFiles(files: ParsedFile[]) {
    const { rows, unmapped, skipped } = parseApolloSync(files);
    // The latest leads, not the render that started the import: a running
    // Apollo check may have written results while the file was read.
    const { changed, matched, unmatched, matchedByName, ambiguous } = applyApolloSync(leadsRef.current, rows);
    const byKey = new Map(changed.map((l) => [l.key, l]));
    if (byKey.size) setLeads((prev) => prev.map((l) => byKey.get(l.key) ?? l));
    // Every person in the file joins the roster, matched or not.
    const fresh = rosterFromSync(rows);
    setApolloRoster((prev) => mergeRoster(prev, fresh));
    await saveApolloRoster(fresh).catch((e) =>
      setError(`Sync read, but the Apollo roster could not be stored: ${e instanceof Error ? e.message : String(e)}`));
    if (changed.length) {
      await saveLeads(changed).catch((e) =>
        setError(`Sync read, but could not be stored: ${e instanceof Error ? e.message : String(e)}`));
    }
    return { rows: rows.length, matched, unmatched: unmatched.length, unmapped, skipped, matchedByName, ambiguous };
  }

  /** Import Apollo's per-step funnel. Replaced per sequence, not merged —
   *  a funnel is a snapshot, so a re-import has to be able to shrink a
   *  count, not only grow it. */
  async function importFunnelFiles(files: ParsedFile[]) {
    const { funnels: incoming, unmapped, skipped } = parseFunnelCSV(files);
    const byName = new Map(funnels.map((f) => [f.name, f]));
    for (const f of incoming) byName.set(f.name, f);
    const next = [...byName.values()];
    setFunnels(next);
    await saveFunnels(incoming).catch((e) =>
      setError(`Funnel read, but could not be stored: ${e instanceof Error ? e.message : String(e)}`));
    return {
      funnels: incoming.length,
      steps: incoming.reduce((a, f) => a + realSteps(f).length, 0),
      unmapped,
      skipped,
    };
  }

  async function requalifyAll(profiles: CompanyProfile[]) {
    const { discarded } = requalifyStoredLeads(leads, profiles);
    if (!discarded.length) return 0;
    // Marked, never deleted — see fileLeads.
    const why = new Map(discarded.map((d) => [d.key, `${d.reason}${d.detail ? ` — ${d.detail}` : ""}`]));
    // A grade moved by hand wins over this automatic check too.
    updateLeads([...why.keys()], (l) => keepHandGrade(l, { ...l, tier: "Bad Lead", notFit: why.get(l.key) }));
    setLastDiscards({ discarded, sizeUnknown: [] });
    return discarded.length;
  }

  function mergeContacts(parsedFiles: ParsedFile[], scanned: ResultRow[]) {
    setContacts((prev) => {
      const { contacts: afterCsv, touched: t1 } = mergeContactsFromParsedFiles(prev, parsedFiles);
      const { contacts: afterScan, touched: t2 } = attachScanResultsToContacts(afterCsv, scanned);
      const touchedIds = new Set([...t1, ...t2].map((c) => c.id));
      const touchedContacts = afterScan.filter((c) => touchedIds.has(c.id));
      touchedContacts.forEach((c) => persistContact(c));
      return afterScan;
    });
  }

  function syncToHistory(row: ResultRow, opts?: { syncContact?: boolean }) {
    const syncContact = opts?.syncContact !== false;
    setHistoryEntries((prev) => {
      const next = syncRowIntoHistory(prev, row);
      if (next !== prev) {
        const updated = next.find((h) => h.id === row.__sourceEntryId);
        if (updated) persistHistoryEntry(updated);
      }
      return next;
    });
    // Every Scanner-side edit (disposition, category reassignment, tier/
    // cross-out) already flows through here (see Scanner.tsx's
    // mutateResults) — reused as the refresh point for Contacts' own
    // scan-derived fields too. Necessary specifically for disposition:
    // it's always "none" at the moment a row is first scanned and only
    // ever set afterward, so without this hook Contacts' Disposition
    // column could never show anything but blank — a pure "snapshot at
    // initial scan" would defeat the point of surfacing it at all.
    if (!syncContact) return;
    setContacts((prev) => {
      const { contacts: next, touched } = attachScanResultsToContacts(prev, [row]);
      touched.forEach((c) => persistContact(c));
      return next;
    });
  }

  function loadHistoryIntoScanner(entryIds: string[]) {
    const entries = historyEntries.filter((h) => entryIds.includes(h.id));
    if (!entries.length) return;
    const { results: combined, rowsScanned, duplicatesRemoved, largestDuplicateGroup, noSignalRows, duplicateRows } = combineHistoryEntries(entries);
    setResults(combined);
    setUploadedFiles(entries.flatMap((h) => h.files));
    setLoadedScanStats({ rowsScanned, duplicatesRemoved, largestDuplicateGroup });
    // Reopening a batch restores its dropped rows too — previously these
    // were Scanner-local and simply vanished, so a past import could be
    // counted but never inspected.
    setLoadedDropped({ noSignalRows, duplicateRows });
    // Give Scanner the History entry this batch came from so its "Save to
    // Lead Library" button can stamp StoredRow.__historyEntryId correctly.
    // Combining several entries has no single id to stamp, so it stays
    // null and Scanner disables the button with a reason rather than
    // silently doing nothing (which is what it used to do for BOTH cases).
    setLoadedHistoryEntryId(entries.length === 1 ? entries[0].id : null);
    setView("scanner");
  }

  // Per Jack: "rescan the files once in files" and "see the same style view
  // ... as with the main scanner when i first upload a csv before saving".
  // Rebuilds each Main file from the CSV rows saved with its leads and runs
  // it through the Main Scanner exactly like a fresh upload; nothing is saved
  // until Save is clicked there. Leads saved before rows were kept can't be
  // rebuilt and are counted.
  async function rescanFilesInScanner(files: string[]): Promise<{ rows: number; missing: number }> {
    const parsed: ParsedFile[] = [];
    let missing = 0;
    for (const file of files) {
      // Any lead the file is on, whichever scanner first stored it: the
      // record keeps its first source, but the saved row is this file's.
      const inFile = leadsRef.current.filter((l) => l.sourceFiles.includes(file));
      const raws = await loadRawNotesMany(inFile.map((l) => l.key));
      const built = rebuildFileRows(file, inFile.map((l) => raws.get(l.key)));
      missing += built.missing;
      const cols: string[] = [];
      for (const row of built.data) for (const k of Object.keys(row)) if (!cols.includes(k)) cols.push(k);
      if (built.data.length) parsed.push({ name: file, fields: cols, data: built.data });
    }
    if (parsed.length) loadParsedFilesIntoScanner(parsed, missing ? `Rescanned from Files (${missing} saved before CSV rows were kept, not included)` : "Rescanned from Files");
    return { rows: parsed.reduce((n, p) => n + p.data.length, 0), missing };
  }

  function loadParsedFilesIntoScanner(parsedFiles: ParsedFile[], tag = "Loaded from Lead Library") {
    const { results: scanned, duplicatesRemoved, noSignalRows, duplicateRows } = scanParsedFiles(parsedFiles, ruleOverrides);
    applyStickyState(scanned, contacts);
    applyCompetitorDQ(scanned, companyProfiles);
    setResults(scanned);
    setUploadedFiles(parsedFiles.map((pf) => ({ name: pf.name, rows: pf.data.length })));
    // This path bypasses Scanner's own handleFiles, so the dropped rows
    // have to be handed over explicitly or the audit tabs come up empty.
    setLoadedDropped({ noSignalRows, duplicateRows });
    // ...and so do the scan stats. Without this, Scanner's lastScanStats
    // stayed null on this path and its "Rows scanned" tile fell back to
    // results.length — the POST-filter count. Jack caught it: the tile read
    // 2,216 against Strong Signal 959 / Needs review 711 / Bad leads 546,
    // which sum to exactly 2,216. That identity is the tell: it can only
    // hold if nothing was dropped, and on a real five-file Main batch
    // 4,165 rows read collapse to 1,728 processed, so the tile was
    // understating the upload by more than half.
    //
    // Same defect the History path already had fixed (see CLAUDE.md "Rows
    // scanned undercounted when a batch was reopened/combined from
    // History"); that fix covered loadHistoryIntoScanner and missed this
    // sibling.
    setLoadedScanStats({
      rowsScanned: parsedFiles.reduce((n, pf) => n + pf.data.length, 0),
      duplicatesRemoved,
      largestDuplicateGroup: scanned.reduce((m, r) => Math.max(m, r.duplicateGroupSize ?? 0), 0),
    });
    setView("scanner");
    recordHistory(parsedFiles, scanned, tag, duplicatesRemoved, { noSignalRows, duplicateRows });
    return scanned;
  }

  function addSelectedToList(rows: ResultRow[], opts: { existingId?: string; newName?: string }): { listId: string; added: number } | null {
    let working = leadLists;
    let targetId = opts.existingId;
    if (opts.newName) {
      const { lists, list } = createLeadList(working, opts.newName);
      if (!list) return null;
      working = lists;
      targetId = list.id;
    }
    if (!targetId) return null;
    const { lists: afterAdd, added } = addRowsToList(working, targetId, rows);
    setLeadLists(afterAdd);
    const updated = afterAdd.find((l) => l.id === targetId);
    if (updated) persistLeadList(updated);
    return { listId: targetId, added };
  }

  /**
   * The same thing for a scanner that hands over finished export rows —
   * the Custom and CSP scanners build their own Product Area, so they have
   * no ResultRow. Identical create-then-add flow, and identical reason for
   * doing it in ONE function: two handlers would each read the same stale
   * `leadLists` closure, and the add step would not see the list the create
   * step just made.
   */
  function addExportRowsToLists(
    rows: { row: ExportRow; scanner: "main" | "smc" | "csp"; band?: string; score?: number }[],
    opts: { existingId?: string; newName?: string },
  ): { listId: string; added: number; skipped: number } | null {
    let working = leadLists;
    let targetId = opts.existingId;
    if (opts.newName) {
      const { lists, list } = createLeadList(working, opts.newName);
      if (!list) return null;
      working = lists;
      targetId = list.id;
    }
    if (!targetId) return null;
    const { lists: afterAdd, added, skipped } = addExportRowsToList(working, targetId, rows);
    setLeadLists(afterAdd);
    const updated = afterAdd.find((l) => l.id === targetId);
    if (updated) persistLeadList(updated);
    return { listId: targetId, added, skipped };
  }

  /* ---- smart lists: saved rules that refresh (lib/smartRules.ts) ---- */
  // Facts are only worked out while a view needs them: 40k leads cost real
  // time, and nothing else reads them.
  const ruleFacts = useMemo(
    () => (view === "lists" ? buildFactsMap(leads, companyProfiles, apolloIndex) : null),
    [view, leads, companyProfiles, apolloIndex],
  );
  function rowsForLeads(picked: StoredLead[]): ListedLeadRow[] {
    const seen = new Set<string>();
    const out: ListedLeadRow[] = [];
    for (const l of picked) {
      const row = listRowForLead(l, apolloIndex);
      const key = listRowKey(row);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...row, __rowKey: key, __scanner: l.source, __band: l.source === "csp" ? l.tier : undefined, __score: l.score ?? undefined });
    }
    return out;
  }
  /** Refresher: hand over the Apollo import CSV, then file a dated campaign
   *  list tagged with the sequence it is going to. A cancelled download
   *  files nothing. Nothing is written to Apollo. */
  async function acceptRefresh(a: { suggestionId: string; title: string; name: string; sequence: string; leads: StoredLead[] }): Promise<{ listId: string; added: number } | null> {
    const rows = rowsForLeads(a.leads);
    if (!rows.length) return null;
    const ok = await downloadBlob(toCSV(rows, EXPORT_LABELS), `${a.name}.csv`);
    if (!ok) return null;
    // Built outside the state updater: after an await, React runs updaters
    // later, so reading a value set inside one would see nothing yet.
    const { list } = createLeadList([], a.name);
    if (!list) return null;
    const saved: LeadList = { ...list, rows, campaign: a.title, tags: ["refresher", a.suggestionId], cycleDays: 45, targetSequence: a.sequence, handedOffAt: list.createdAt, refresherId: a.suggestionId };
    setLeadLists((prev) => [saved, ...prev]);
    persistLeadList(saved);
    return { listId: saved.id, added: rows.length };
  }
  /** Save a rule as a smart list, filled with what it matches today. */
  function saveSmartList(name: string, rule: SmartRule, ruleText: string, matched: StoredLead[], meta?: { cycleDays?: number; tags?: string[]; campaign?: string }): { listId: string; added: number } | null {
    const { lists, list } = createLeadList(leadListsRef.current, name);
    if (!list) return null;
    const rows = rowsForLeads(matched);
    const withRule = lists.map((l) => (l.id === list.id ? { ...l, rule, ruleText, rows, ruleRefreshedAt: new Date().toISOString(), ...(meta?.cycleDays ? { cycleDays: meta.cycleDays } : {}), ...(meta?.tags?.length ? { tags: meta.tags } : {}), ...(meta?.campaign ? { campaign: meta.campaign } : {}) } : l));
    setLeadLists(withRule);
    const saved = withRule.find((l) => l.id === list.id);
    if (saved) persistLeadList(saved);
    return { listId: list.id, added: rows.length };
  }
  /**
   * Month lists. Per Jack: "lets populate every month then in lists and save
   * them so i can sort through m365 vs dynamics leads", plus "also store
   * every bad lead i want to action those off into a campaign".
   *
   * Every missing list is created in ONE state write. Creating them one at a
   * time would have each handler read the `leadLists` of the render it was
   * made in — the same stale-closure trap the create-then-add path already
   * documents, just multiplied by the number of months.
   */
  function buildMonthLists(): { created: number; alreadyThere: number } {
    if (!ruleFacts) return { created: 0, alreadyThere: 0 };
    const planned = plannedMonthLists(leads, ruleFacts);
    const missing = missingMonthLists(planned, leadListsRef.current);
    if (!missing.length) return { created: 0, alreadyThere: planned.length };
    const at = new Date().toISOString();
    const made = missing.map((p) => makeSmartList({
      name: p.name,
      rows: rowsForLeads(leadsForRule(p.rule, leads, ruleFacts)),
      rule: p.rule,
      ruleText: p.ruleText,
      tags: p.tags,
      campaign: p.campaign,
      monthListSlug: p.slug,
      folder: p.folder,
    }, at));
    const next = [...made, ...leadListsRef.current];
    setLeadLists(next);
    for (const l of made) persistLeadList(l);
    return { created: made.length, alreadyThere: planned.length - made.length };
  }

  /** Re-run every smart list's rule; only lists whose leads changed are written. */
  // A smart list whose rule has keywords searches the original notes, the
  // same as the Ask for leads preview did when it was saved; otherwise a
  // lead that matched only in its original note drops off on refresh.
  const [ruleRawNotes, setRuleRawNotes] = useState<Map<string, string> | null>(null);
  const smartNeedsRaw = view === "lists" && leadLists.some((l) => l.rule?.keywords?.trim() && l.status !== "cycled");
  useEffect(() => {
    if (!smartNeedsRaw) return;
    let live = true;
    loadRawNoteSearchIndex().then((m) => { if (live) setRuleRawNotes(m); }).catch(() => { if (live) setRuleRawNotes(new Map()); });
    return () => { live = false; };
  }, [smartNeedsRaw, leads.length]);
  function refreshSmartLists(onlyId?: string) {
    if (!ruleFacts) return;
    if (smartNeedsRaw && !ruleRawNotes) return; // runs again once they load
    let next = leadLists;
    const changed: string[] = [];
    for (const l of leadLists) {
      if (!l.rule || l.status === "cycled" || (onlyId && l.id !== onlyId)) continue;
      const rows = rowsForLeads(leadsForRule(l.rule, leads, ruleFacts, undefined, ruleRawNotes));
      const before = l.rows.map((r) => r.__rowKey).join("|");
      if (!onlyId && before === rows.map((r) => r.__rowKey).join("|")) continue;
      next = setSmartListRows(next, l.id, rows);
      changed.push(l.id);
    }
    if (!changed.length) return;
    setLeadLists(next);
    for (const id of changed) { const u = next.find((x) => x.id === id); if (u) persistLeadList(u); }
  }
  // Smart lists refresh themselves whenever Lists is open and the leads move.
  useEffect(() => {
    if (view === "lists" && ruleFacts && leadLists.some((l) => l.rule && l.status !== "cycled")) refreshSmartLists();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, ruleFacts, ruleRawNotes]);

  function updateRuleOverrides(next: RuleOverrides) {
    setRuleOverrides(next);
    persistRuleOverrides(next);
  }

  function addDisposition(label: string, connected = false): boolean {
    const created = createCustomDisposition(label, dispositions, connected);
    if (!created) return false;
    setDispositions((prev) => [...prev, created]);
    persistDisposition(created);
    return true;
  }

  function removeDisposition(id: string) {
    setDispositions((prev) => prev.filter((d) => d.id !== id));
    deleteDispositionFromDB(id);
  }

  async function deleteHistoryEntry(id: string) {
    setHistoryEntries((prev) => prev.filter((h) => h.id !== id));
    await deleteHistoryEntryFromDB(id);
  }

  async function clearHistory() {
    const ids = historyEntries.map((h) => h.id);
    setHistoryEntries([]);
    await Promise.all(ids.map((id) => deleteHistoryEntryFromDB(id)));
  }

  async function runPendingCompanyEnrichment() {
    if (!pendingEnrich.length || companyEnriching) return;
    setCompanyEnriching(true);
    try {
      const outcomes = await enrichCompaniesViaApollo(pendingEnrich.map((p) => p.domain), "Scanner upload");
      let working = companyProfiles;
      outcomes.forEach((o) => {
        if (o.status !== "found" || !o.fields) return;
        const target = pendingEnrich.find((p) => p.domain === o.domain);
        working = upsertProfileFromApollo(working, target?.companyName || o.fields.name || o.domain, o.domain, o.fields);
      });
      setCompanyProfiles(working);
      working.forEach((pr) => persistCompanyProfile(pr));
      setCompanyEnrichOutcomes(outcomes);
      // Newly learned industries have to disqualify the rows already on
      // screen, not wait for the next scan — per Jack, a competitor is a
      // bad signal "when uploaded AND enriched". applyCompetitorDQ mutates
      // the rows, so hand React a fresh array to re-render.
      setResults((prev) => {
        if (!prev) return prev;
        const hit = applyCompetitorDQ(prev, working);
        return hit > 0 ? [...prev] : prev;
      });
      // And the same newly-learned industries have to reach the STORE, not
      // only the rows on screen. A lead stored before its company was
      // enriched passed the gate on no evidence; this is where that is
      // settled.
      await requalifyAll(working);
      // A company the credit budget stopped was never looked up, so it
      // stays queued for next month rather than being cleared like a
      // company Apollo actually answered about.
      const done = new Set(outcomes.filter((o) => !o.budgetBlocked).map((o) => o.domain));
      setPendingEnrich((prev) => prev.filter((p) => !done.has(p.domain)));
    } catch (e) {
      setCompanyEnrichOutcomes(pendingEnrich.map((p) => ({ domain: p.domain, status: "error" as const, errorMessage: e instanceof Error ? e.message : String(e) })));
    } finally {
      setCompanyEnriching(false);
    }
  }

  /**
   * Apollo company data for the leads Jack has filtered or selected in All
   * leads. Per Jack: "populate the leads here with indsutry from enriched
   * apollo data going forward and filter thrugh employee size". Same tool
   * and merge as the upload-time enrichment; the caller confirms the credit
   * cost first. Returns per-domain counts.
   */
  async function enrichCompaniesForLeads(targets: StoredLead[]): Promise<{ found: number; missed: number; errors: number; message?: string }> {
    const need = companiesNeedingEnrichment(targets.map((l) => ({ company: l.company, email: l.email })), companyProfiles).slice(0, MAX_COMPANY_BATCH);
    if (!need.length) return { found: 0, missed: 0, errors: 0 };
    try {
      const outcomes = await enrichCompaniesViaApollo(need.map((p) => p.domain), "All leads");
      let working = companyProfiles;
      for (const o of outcomes) {
        if (o.status !== "found" || !o.fields) continue;
        const target = need.find((p) => p.domain === o.domain);
        working = upsertProfileFromApollo(working, target?.companyName || o.fields.name || o.domain, o.domain, o.fields);
      }
      setCompanyProfiles(working);
      working.forEach((pr) => persistCompanyProfile(pr));
      await requalifyAll(working);
      const errs = outcomes.filter((o) => o.status === "error");
      return {
        found: outcomes.filter((o) => o.status === "found").length,
        missed: outcomes.filter((o) => o.status === "not-found").length,
        errors: errs.length,
        message: errs[0]?.errorMessage,
      };
    } catch (e) {
      return { found: 0, missed: 0, errors: need.length, message: e instanceof Error ? e.message : String(e) };
    }
  }

  if (!unlocked) return <LockScreen onUnlock={(acct: Account) => {
    // Per Jack: Carly "can view her leads at a high glance and view
    // unclaimed leads" — a rep other than Jack lands on their own Reps view.
    if (acct.email !== AUTH_EMAIL) {
      try { localStorage.setItem("repView", acct.rep); } catch { /* preference only */ }
      setView("reps");
    }
    setUnlockedState(true);
  }} />;

  return (
    <div className={`app-shell${navCollapsed ? " nav-collapsed" : ""}`}>
      <header className="topbar">
        <div className="topbar-brand">
          <span className="topbar-mark" aria-hidden="true">W</span>
          {/* Per Jack: "Name this The Wired CIO Vault". */}
          <span>The Wired CIO Vault</span>
        </div>
        <div className="topbar-spacer" />
        <TopbarWelcome />
        {/* Which build is this? An old copy of the HTML looks identical to
            a new one, which once cost an entire session to work out. The
            commit and build time are baked in at compile time by
            vite.config.ts, so the page can answer it itself. */}
        <span className="topbar-build" title="Build this page was compiled from — commit and time (UTC)">
          {__BUILD_ID__}
        </span>
        <button
          type="button"
          onClick={() => setNotesPanelTab("cheatsheet")}
          className="topbar-icon"
          aria-label="Settings"
          title="Settings: rules, thresholds and keywords (Cheat Sheet)"
        >
          <NavIcon name="settings" />
        </button>
        <button
          type="button"
          onClick={() => { setUnlocked(false); setCurrentAccount(null); setUnlockedState(false); lockRawNotes(); setView("home"); }}
          className="topbar-signout"
          aria-label="Sign out"
          title="Sign out (locks this page again)"
        >
          <NavIcon name="signout" />
          <span>Sign out</span>
        </button>
      </header>

      <aside className="sidebar" aria-label="Main navigation">
        <button
          type="button"
          className="sidebar-collapse"
          onClick={toggleNavCollapsed}
          aria-label={navCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={navCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <NavIcon name={navCollapsed ? "expand" : "collapse"} />
          {!navCollapsed && <span className="side-nav-label">Collapse</span>}
        </button>
        <nav className="sidebar-nav">
          <button
            className={`side-nav-btn${view === "home" ? " active" : ""}`}
            onClick={() => setView("home")}
            title="Home"
          >
            <NavIcon name="home" />
            <span className="side-nav-label">Home</span>
          </button>

          {/* Scanners: collapsible. Kept open while one of them is on
              screen, so collapsing can never hide where you are. With the
              sidebar collapsed to icons they always show. */}
          <button
            className="sidebar-group"
            onClick={toggleScanners}
            aria-expanded={scannersOpen || [...SCANNER_NAV, ...RETIRED_SCANNER_NAV].some((i) => i.key === view)}
          >
            <span className="sidebar-group-caret">{scannersOpen || [...SCANNER_NAV, ...RETIRED_SCANNER_NAV].some((i) => i.key === view) ? "▾" : "▸"}</span>
            <span>Scanners</span>
          </button>
          {(navCollapsed || scannersOpen || [...SCANNER_NAV, ...RETIRED_SCANNER_NAV].some((i) => i.key === view)) && SCANNER_NAV.map((item) => (
            <button
              key={item.key}
              className={`side-nav-btn side-nav-sub${view === item.key ? " active" : ""}`}
              onClick={() => setView(item.key)}
              title={item.label}
            >
              <NavIcon name={item.key} />
              <span className="side-nav-label">{item.label}</span>
            </button>
          ))}
          {(scannersOpen || [...SCANNER_NAV, ...RETIRED_SCANNER_NAV].some((i) => i.key === view)) && !navCollapsed && (() => {
            const shown = retiredOpen || RETIRED_SCANNER_NAV.some((i) => i.key === view);
            return (
              <>
                <button className="side-nav-retired" onClick={toggleRetired} aria-label="Retired scanners" aria-expanded={shown}
                        title="Custom Scanner September and CSP Scanner: one-time builds, kept but hidden.">
                  {shown ? "▾" : "▸"} Retired scanners
                </button>
                {shown && RETIRED_SCANNER_NAV.map((item) => (
                  <button
                    key={item.key}
                    className={`side-nav-btn side-nav-sub${view === item.key ? " active" : ""}`}
                    onClick={() => setView(item.key)}
                    title={item.label}
                  >
                    <NavIcon name={item.key} />
                    <span className="side-nav-label">{item.label}</span>
                  </button>
                ))}
              </>
            );
          })()}

          {NAV_GROUPS.map((g) => (
            <div key={g.title}>
              <div className="sidebar-group">{g.title}</div>
              {g.items.map((item) => (
                <button
                  key={item.key}
                  className={`side-nav-btn${view === item.key || (item.key === "allleads" && (view === "library" || view === "queue" || view === "recycle" || view === "refresher")) || (item.key === "allleads" && view === "campaigns") ? " active" : ""}`}
                  onClick={() => setView(item.key)}
                  title={item.label}
                >
                  <NavIcon name={item.key} />
                  <span className="side-nav-label">{item.label}</span>
                  {item.key === "allleads" && leads.length > 0 && (
                    <span className="side-nav-count">{leads.length.toLocaleString()}</span>
                  )}
                </button>
              ))}
              {g.retired && !navCollapsed && (() => {
                // Open whenever one of them is on screen, so a view reached
                // from elsewhere (a rep's sign-in lands on Reps) is never
                // left with no way back to it.
                const shown = retiredTabsOpen || g.retired.items.some((i) => i.key === view);
                return (
                  <>
                    <button className="side-nav-retired" onClick={toggleRetiredTabs}
                            aria-label={`${g.retired.label} in ${g.title}`} aria-expanded={shown}
                            title={g.retired.title}>
                      {shown ? "▾" : "▸"} {g.retired.label}
                    </button>
                    {shown && g.retired.items.map((item) => (
                      <button
                        key={item.key}
                        className={`side-nav-btn side-nav-sub${view === item.key ? " active" : ""}`}
                        onClick={() => setView(item.key)}
                        title={item.label}
                      >
                        <NavIcon name={item.key} />
                        <span className="side-nav-label">{item.label}</span>
                      </button>
                    ))}
                  </>
                );
              })()}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button
            onClick={() => setView("docs")}
            className={`side-nav-btn${view === "docs" ? " active" : ""}`}
            aria-label="Documentation"
            title="Documentation"
          ><NavIcon name="docs" /><span className="side-nav-label">Documentation</span></button>
          <button
            onClick={() => setView("diagnostics")}
            className={`side-nav-btn${view === "diagnostics" ? " active" : ""}`}
            aria-label="Diagnostics"
            title="Diagnostics"
          ><NavIcon name="diagnostics" /><span className="side-nav-label">Diagnostics</span></button>
          <button
            onClick={() => setView("agents")}
            className={`side-nav-btn${view === "agents" ? " active" : ""}`}
            aria-label="Agents"
            title="Agents: the ten review agents, their reports, your approvals and pauses"
          ><NavIcon name="agents" /><span className="side-nav-label">Agents</span></button>
          <button onClick={() => setNotesPanelTab("cheatsheet")} className="side-nav-btn" aria-label="Cheat Sheet" title="Cheat Sheet"><NavIcon name="cheatsheet" /><span className="side-nav-label">Cheat Sheet</span></button>
          <button onClick={() => setNotesPanelTab("notes")} className="side-nav-btn" aria-label="Platform notes" title="Platform notes"><NavIcon name="notes" /><span className="side-nav-label">Platform notes</span></button>
        </div>
      </aside>

      <main className="app-main" style={{ minWidth: 0 }}>
        <ViewErrorBoundary key={view} onHome={() => setView("home")}>
        {uploadSpoke && (
          <div className="scan-note" role="status" aria-label="Spoken before check" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
            <span style={{ fontSize: 12.5 }}>
              {uploadSpoke.done < uploadSpoke.total
                ? <>Checking whether we have spoken to these leads before: <b>{uploadSpoke.done.toLocaleString()}</b> of {uploadSpoke.total.toLocaleString()}…</>
                : uploadSpoke.hitCount > 0
                  ? <><b>{uploadSpoke.hitCount.toLocaleString()}</b> of {uploadSpoke.total.toLocaleString()} {uploadSpoke.hitCount === 1 ? "lead has" : "leads have"} been spoken to before — see the <b>Spoken before</b> column in All leads before putting them in a sequence.</>
                  : <>None of these {uploadSpoke.total.toLocaleString()} leads has been spoken to before{uploadSpoke.checked.length ? `, in ${uploadSpoke.checked.map((c) => SOURCE_META[c].label).join(", ")}` : ""}.</>}
              {uploadSpoke.problems.length > 0 && (
                <span style={{ color: "#B5443B" }}>{" "}Not checked: {uploadSpoke.problems.map((pr) => `${SOURCE_META[pr.source].label} (${pr.message})`).join(" · ")}.</span>
              )}
            </span>
            {uploadSpoke.done >= uploadSpoke.total && <button className="btn btn-sm btn-ghost" aria-label="Dismiss spoken check" onClick={() => setUploadSpoke(null)}>✕</button>}
          </div>
        )}
        {uploadCheckLabel && (uploadCheckKeys || homeCheck || uploadCheckNothingDue) && (
          <div className="scan-note" role="status" aria-label="Upload Apollo check" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
            {uploadCheckNothingDue && !uploadCheckKeys
              ? <span>{uploadCheckLabel.startsWith("list ") ? "" : "Saved. "}Every lead in {uploadCheckLabel} was already checked in Apollo this week, so nothing was looked up again.</span>
              : !homeCheck || uploadCheckKeys
              ? <span>{uploadCheckLabel.startsWith("list ") ? "" : "Saved. "}Waiting to check {uploadCheckLabel} in Apollo…</span>
              : <span>
                  {homeCheck.finished ? "Apollo check done for" : "Checking"} {uploadCheckLabel}{homeCheck.finished ? ":" : " in Apollo:"}{" "}
                  <b>{homeCheck.done.toLocaleString()}</b> of {homeCheck.total.toLocaleString()}
                  {" · "}{homeCheck.found.toLocaleString()} in Apollo · {homeCheck.notFound.toLocaleString()} not in Apollo
                  {homeCheck.errors > 0 && ` · ${homeCheck.errors.toLocaleString()} failed`}
                  {uploadCheckSkipped > 0 && ` · ${uploadCheckSkipped.toLocaleString()} already checked this week, skipped`}
                </span>}
            {homeCheckError && <span style={{ color: "#B5443B" }}>Stopped: {homeCheckError}</span>}
            <RateLimitNote progress={homeCheck} />
            {homeCheck && !homeCheck.finished && <button className="btn btn-sm btn-secondary" onClick={() => homeCheckAbort.current?.abort()}>Stop</button>}
            <button className="btn btn-sm btn-primary" onClick={() => setView("queue")}>See where they stand</button>
            {(homeCheck?.finished || (uploadCheckNothingDue && !uploadCheckKeys)) && <button className="btn btn-sm btn-ghost" aria-label="Dismiss" onClick={() => { setUploadCheckLabel(""); setUploadCheckNothingDue(false); }}>✕</button>}
          </div>
        )}
        {error && <div style={{ marginBottom: 12, color: "#9A5B22" }}>{error}</div>}

        {/* The discard report. A gated-out lead is never written anywhere,
            so this banner is the ONLY place it is ever named — which is why
            it lists the companies rather than just counting them. */}
        {lastDiscards && lastDiscards.discarded.length > 0 && (
          <div style={{
            marginBottom: 12, padding: "8px 12px", border: "1px solid var(--border)",
            borderLeft: "3px solid #B5443B", borderRadius: 8, background: "var(--surface)", fontSize: 12.5,
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <span>
                <b>{lastDiscards.discarded.length} saved as Bad Lead</b>
                <span style={{ color: "var(--muted)" }}>
                  {" — "}{summarizeDiscards(lastDiscards.discarded).map((g) => `${g.count} ${g.reason.toLowerCase()}`).join(" · ")}
                  {lastDiscards.sizeUnknown.length > 0 && ` · ${lastDiscards.sizeUnknown.length} kept with no headcount on file`}
                </span>
              </span>
              <span style={{ display: "flex", gap: 4 }}>
                <button className="btn btn-sm btn-ghost" onClick={() => setShowDiscardNames((v) => !v)}>{showDiscardNames ? "Hide names" : "Show names"}</button>
                <button className="btn btn-sm btn-ghost" onClick={() => { setLastDiscards(null); setShowDiscardNames(false); }}>Dismiss</button>
              </span>
            </div>
            {showDiscardNames && summarizeDiscards(lastDiscards.discarded).map((g) => (
              <div key={g.reason} style={{ marginTop: 6 }}>
                <div style={{ color: "var(--muted)" }}>{g.reason}</div>
                <div style={{ maxHeight: 120, overflowY: "auto" }}>{g.companies.join(" · ")}</div>
              </div>
            ))}
          </div>
        )}

        {/* Per Jack: no per-scanner passwords. The sign-in gate still
            fronts the whole page; these two screens open like any other. */}
        {view === "docs" && <Documentation />}
        {view === "agents" && <Agents />}
        {view === "cleaner" && <SequenceCleaner onPullHubspot={pullHubspot} />}
        {view === "prompts" && <EmailPrompts />}
        {view === "rules" && <ApolloRules />}
        {view === "diagnostics" && (
          <Diagnostics leads={leads} apolloIndex={apolloIndex} lists={leadLists}
                       onNavigate={(v) => { if (v === "allleads") { setLeadsStatusEntry(""); setLeadsSequenceEntry(""); setLeadsPresetEntry(""); } setView(v); }} />
        )}
        {view === "home" && (
          <Overview
            leads={leads}
            funnels={funnels}
            historyEntries={historyEntries}
            companyProfiles={companyProfiles}
            rules={routing}
            apolloIndex={apolloIndex}
            recycle={{ ready: recycleCounts.by.ready, thisMonth: recycleCounts.thisMonth }}
            onNavigate={setView}
            onOpenStatus={(st) => { setLeadsStatusEntry(st); setLeadsSequenceEntry(""); setLeadsPresetEntry(""); setView("allleads"); }}
            onOpenPreset={(pr) => { setLeadsPresetEntry(pr); setLeadsStatusEntry(""); setLeadsSequenceEntry(""); setView("allleads"); }}
            topPanel={
              <ApolloSyncPanel
                liveSync={{ mode: syncMode, setMode: setSyncMode, lastAt: lastSyncAt, run: syncRun, onSyncNow: () => { syncBlocked.current = false; void runLiveSync(); } }}
                leads={leads}
                apolloIndex={apolloIndex}
                progress={homeCheck}
                error={homeCheckError}
                onRun={runHomeCheck}
                onStop={() => homeCheckAbort.current?.abort()}
                onOpenLeads={() => { setLeadsStatusEntry(""); setLeadsSequenceEntry(""); setLeadsPresetEntry(""); setView("allleads"); }}
              />
            }
          />
        )}

        {(view === "allleads" || view === "library" || view === "campaigns" || view === "queue" || view === "files" || view === "recycle" || view === "refresher") && (
          // The Lead library lives inside All leads now. Per Jack: "re do
          // lead libary and build it into all leads". Every lead the
          // Library ever filed is already in the lead store, so the table
          // IS the library; the month files stay one tab over, unchanged,
          // so nothing already filed or downloaded from them is stranded.
          <div className="seg" role="tablist" aria-label="All leads view" style={{ marginBottom: 12 }}>
            <button role="tab" aria-selected={view === "allleads"} className={`seg-btn${view === "allleads" ? " active" : ""}`} onClick={() => setView("allleads")}>
              Leads{leads.length > 0 ? ` (${leads.length.toLocaleString()})` : ""}
            </button>
            <button role="tab" aria-selected={view === "files"} className={`seg-btn${view === "files" ? " active" : ""}`} onClick={() => setView("files")}>
              Files
            </button>
            <button role="tab" aria-selected={view === "queue"} className={`seg-btn${view === "queue" ? " active" : ""}`} onClick={() => setView("queue")}>
              Apollo standing
            </button>
            <button role="tab" aria-selected={view === "refresher"} className={`seg-btn${view === "refresher" ? " active" : ""}`} onClick={() => setView("refresher")}>
              Refresher
            </button>
            <button role="tab" aria-selected={view === "recycle"} className={`seg-btn${view === "recycle" ? " active" : ""}`} onClick={() => setView("recycle")}>
              Recycle{recycleCounts.by.ready > 0 ? ` (${recycleCounts.by.ready.toLocaleString()} ready)` : ""}
            </button>
            <button role="tab" aria-selected={view === "campaigns"} className={`seg-btn${view === "campaigns" ? " active" : ""}`} onClick={() => setView("campaigns")}>
              Sequences{funnels.length > 0 ? ` (${funnels.length})` : ""}
            </button>
            <button role="tab" aria-selected={view === "library"} className={`seg-btn${view === "library" ? " active" : ""}`} onClick={() => setView("library")}>
              Monthly files{libraryEntries.length > 0 ? ` (${libraryEntries.length})` : ""}
            </button>
          </div>
        )}
        {view === "queue" && (
          // Per Jack: "push all leads and in apollo into one cleaner tab". The
          // Apollo standing view lives inside All leads now, one sidebar entry.
          <ApolloStatus leads={leads} apolloIndex={apolloIndex} rosterPulledAt={rosterPulledAt} onPullApollo={pullApollo} onCheckLeads={checkLeadsLive} lists={leadLists} onAddToList={addExportRowsToLists} />
        )}
        {view === "files" && (
          <Files leads={leads} onSetDate={setFileDate} onRemove={removeFile} noteRefresh={noteRefresh}
            onRescan={(files) => void runNoteRefresh(files ? leadsRef.current.filter((l) => l.sourceFiles.some((f) => files.includes(f))) : undefined)}
            onRescanInScanner={rescanFilesInScanner} onOpen={(pick) => { setLeadsFilesEntry(pick); setLeadsSequenceEntry(""); setLeadsStatusEntry(""); setLeadsPresetEntry(""); setView("allleads"); }} />
        )}
        {view === "reps" && <Reps leads={leads} apolloIndex={apolloIndex} recycleRules={recycleRules} roster={apolloRoster} funnels={funnels} />}
        {view === "refresher" && (
          <Refresher leads={leads} companyProfiles={companyProfiles} apolloIndex={apolloIndex} emailChecks={emailChecks}
                     lists={leadLists} recycleRules={recycleRules} sequenceNames={knownSequences} onAccept={acceptRefresh}
                     onCheck={(t, label) => { setUploadCheckLabel(label); void runHomeCheck(t); }}
                     checkBusy={!!homeCheck && !homeCheck.finished} onOpenLists={() => setView("lists")} />
        )}
        {view === "recycle" && (
          <Recycle leads={leads} rules={recycleRules} onRulesChange={changeRecycleRules}
                   onMarkDownloaded={markRecycleDownloaded} lists={leadLists} onAddToList={addExportRowsToLists}
                   onCheck={(t, label) => { setUploadCheckLabel(label); void runHomeCheck(t); }}
                   checkBusy={!!homeCheck && !homeCheck.finished} />
        )}
        {view === "campaigns" && (
          <Campaigns
            leads={leads}
            funnels={funnels}
            onImportFunnels={importFunnelFiles}
            onOpenLeads={(name) => { setLeadsSequenceEntry(name); setLeadsStatusEntry(""); setLeadsPresetEntry(""); setView("allleads"); }}
          />
        )}

        {view === "scanner2" && <Scanner2 key={`smc-${scanEpoch}`} kind="smc" apolloIndex={apolloIndex} lists={leadLists} onAddToList={addExportRowsToLists} onStoreLeads={(rows, k, check) => check ? fileLeadsAndCheck(leadInputsFromRows2(rows, k), "this Custom Scanner upload") : fileLeads(leadInputsFromRows2(rows, k))} onStartOver={() => setScanEpoch((n) => n + 1)} />}
        {view === "scanner3" && <Scanner2 key={`csp-${scanEpoch}`} kind="csp" apolloIndex={apolloIndex} lists={leadLists} onAddToList={addExportRowsToLists} onStoreLeads={(rows, k, check) => check ? fileLeadsAndCheck(leadInputsFromRows2(rows, k), "this CSP Scanner upload") : fileLeads(leadInputsFromRows2(rows, k))} onStartOver={() => setScanEpoch((n) => n + 1)} />}

        {view === "scanner" && (
          <>
            <Scanner
              results={results}
              setResults={setResults}
              uploadedFiles={uploadedFiles}
              setUploadedFiles={setUploadedFiles}
              onReset={() => { setResults(null); setUploadedFiles([]); setLoadedScanStats(null); setPendingMain(null); setMainSaved(null); }}
              libraryEntries={libraryEntries}
              setLibraryEntries={setLibraryEntries}
              libraryGroups={libraryGroups}
              setLibraryGroups={setLibraryGroups}
              onRecordHistory={recordHistory}
              apolloIndex={apolloIndex}
              saveCount={pendingMain ? pendingMain.length : 0}
              savedReport={mainSaved}
              onSaveLeads={saveMainBatch}
              onSyncToHistory={syncToHistory}
              allHistory={historyEntries}
              ruleOverrides={ruleOverrides}
              contacts={contacts}
              loadedScanStats={loadedScanStats}
              loadedDropped={loadedDropped}
              loadedHistoryEntryId={loadedHistoryEntryId}
              leadLists={leadLists}
              storedLeads={leads}
              dispositions={dispositions}
              autoEnrichCompanies={autoEnrichCompanies}
              onToggleAutoEnrichCompanies={toggleAutoEnrichCompanies}
              pendingEnrich={pendingEnrich}
              companyProfiles={companyProfiles}
              companyEnrichOutcomes={companyEnrichOutcomes}
              companyEnriching={companyEnriching}
              onRunCompanyEnrichment={runPendingCompanyEnrichment}
              onAddSelectedToList={addSelectedToList}
              onAddExportRowsToList={addExportRowsToLists}
            />
          </>
        )}

        {view === "library" && (
          <LibraryView
            backup={
              <BackupRestore
                libraryEntries={libraryEntries}
                libraryGroups={libraryGroups}
                historyEntries={historyEntries}
                setLibraryEntries={setLibraryEntries}
                setLibraryGroups={setLibraryGroups}
                setHistoryEntries={setHistoryEntries}
              />
            }
            contacts={contacts}
            companyProfiles={companyProfiles}
            entries={libraryEntries}
            setEntries={setLibraryEntries}
            groups={libraryGroups}
            setGroups={setLibraryGroups}
            loading={loading}
            error={null}
            onLoadIntoScanner={loadParsedFilesIntoScanner}
            onRecordHistory={(...args: Parameters<typeof recordHistory>) => {
              // Uploading into a monthly file is already a deliberate save.
              const entry = recordHistory(...args);
              fileLeads(mainInputsFor(args[0], args[1], args[4]));
              setPendingMain(null);
              return entry;
            }}
            ruleOverrides={ruleOverrides}
            dispositions={dispositions}
          />
        )}

        {view === "history" && (
          <HistoryView
            history={historyEntries}
            setHistory={setHistoryEntries}
            loading={loading}
            error={null}
            onLoadIntoScanner={loadHistoryIntoScanner}
            onDeleteEntry={deleteHistoryEntry}
            onUpdateEntry={(id, patch) => {
              setHistoryEntries((prev) => {
                const next = prev.map((h) => (h.id === id ? { ...h, ...patch } : h));
                const updated = next.find((h) => h.id === id);
                if (updated) persistHistoryEntry(updated);
                return next;
              });
            }}
            onClearHistory={clearHistory}
            libraryEntries={libraryEntries}
          />
        )}

        {view === "lists" && (
          <ListsView
            lists={leadLists}
            loading={loading}
            error={null}
            leads={leads}
            apolloIndex={apolloIndex}
            roster={apolloRoster}
            onSearchSequences={searchApolloSequences}
            onBuildMonthLists={buildMonthLists}
            checkBusy={!!homeCheck && !homeCheck.finished}
            // Same run as Save & check: the strip at the top shows progress,
            // Stop and the hourly cap, and leads checked this week are skipped.
            onCheckLeads={(keys, label, force) => { uploadCheckForce.current = !!force; setUploadCheckLabel(label); setUploadCheckSkipped(0); setUploadCheckNothingDue(false); setUploadCheckKeys(keys); }}
            onRename={(id, name) => {
              const next = renameLeadList(leadListsRef.current, id, name);
              setLeadLists(next);
              const updated = next.find((l) => l.id === id);
              if (updated) persistLeadList(updated);
            }}
            // Functional updater, not leadListsRef: a ref only moves on a
            // commit, so deleting several in one tick (Lists' "delete every
            // list before the cutoff") had all of them read the same array
            // and the last write won — IndexedDB lost all four, the screen
            // lost one. Reading prev is the pattern every other rapid-fire
            // mutator here already uses, and it still sees post-dialog state.
            onDelete={(id) => { setLeadLists((prev) => deleteLeadList(prev, id)); deleteLeadListFromDB(id); }}
            onRemoveRow={(listId, rowKey) => {
              const next = removeRowFromList(leadListsRef.current, listId, rowKey);
              setLeadLists(next);
              const updated = next.find((l) => l.id === listId);
              if (updated) persistLeadList(updated);
            }}
            onUpdateMeta={(id, patch) => {
              // A functional updater, not leadListsRef.current: a ref only
              // moves on a commit, so two calls in one tick both read the
              // same array and the last write wins. Renaming a folder
              // patches every list in it at once and lost all but one —
              // the same defect fixed for onDelete on 2026-12-08.
              setLeadLists((prev) => {
                const next = updateLeadListMeta(prev, id, patch);
                const updated = next.find((l) => l.id === id);
                if (updated) persistLeadList(updated);
                return next;
              });
            }}
            onReorder={(patches) => {
              // Per Jack 12/15: "drag and drop these lists move them in
              // order", and hand order always wins. A reorder renumbers the
              // WHOLE folder, so it is one functional update rather than a
              // patch per list — and it is only ever reached from a drop or
              // a menu click, never from an effect.
              if (!patches.length) return;
              setLeadLists((prev) => {
                const by = new Map(patches.map((p) => [p.id, p.order]));
                const next = prev.map((l) => (by.has(l.id) ? { ...l, order: by.get(l.id)! } : l));
                for (const l of next) if (by.has(l.id)) persistLeadList(l);
                return next;
              });
            }}
            onCycle={async (id) => {
              const src = leadListsRef.current.find((l) => l.id === id);
              if (!src) return;
              if (!await confirmAction(`Cycle "${src.name}"? Its ${src.rows.length} leads move into a new list dated today, and this one is kept as history (marked cycled).`)) return;
              const { lists: next, list } = cycleLeadList(leadListsRef.current, id);
              if (!list) return;
              setLeadLists(next);
              persistLeadList(list);
              const old = next.find((l) => l.id === id);
              if (old) persistLeadList(old);
            }}
          />
        )}
        </ViewErrorBoundary>
        {/* Outside the per-view boundary (keyed on the view, so it remounts
            everything on each tab change): All leads stays alive here. */}
        {allLeadsVisited && (
          <div style={{ display: view === "allleads" ? undefined : "none" }}>
          <ViewErrorBoundary onHome={() => setView("home")}>
          <KeepAliveGate active={view === "allleads" || allLeadsWarm}>
          <AllLeads
            hiddenView={view !== "allleads"}
            key={`leads-${leadsSequenceEntry}-${leadsStatusEntry}-${leadsPresetEntry}-${leadsFilesEntry.files.join("|")}-${leadsFilesEntry.verdict}-${leadsFilesEntry.line}`}
            leads={leads}
            companyProfiles={companyProfiles}
            onEnrichCompanies={enrichCompaniesForLeads}
            onCheckVisits={checkVisitsForLeads}
            onCheckStanding={checkStandingForLeads}
            onApplySync={applySyncFiles}
            apolloIndex={apolloIndex}
            rosterPulledAt={rosterPulledAt}
            onPullApollo={pullApollo}
            onCheckLeads={checkLeadsLive}
            initialSequence={leadsSequenceEntry}
            initialFiles={leadsFilesEntry.files}
            initialVerdict={leadsFilesEntry.verdict}
            initialLine={leadsFilesEntry.line}
            initialStatus={leadsStatusEntry || undefined}
            initialPreset={leadsPresetEntry || undefined}
            sequenceNames={knownSequences}
            onSetStatus={setLeadStatus}
            onMoveGrade={moveLeadGrades}
            funnels={funnels}
            lists={leadLists}
            onAddToList={addExportRowsToLists}
            onSaveSmartList={saveSmartList}
            emailChecks={emailChecks}
            onImportVerifier={importVerifierFiles}
            engagementCount={engagements.length}
            onImportEngagements={importEngagementFiles}
            onPullHubspot={pullHubspot}
            recycleRules={recycleRules}
            noteRefresh={noteRefresh}
            onRefreshNotes={() => void runNoteRefresh()}
          />
          </KeepAliveGate>
          </ViewErrorBoundary>
          </div>
        )}
      </main>

      {notesPanelTab && (
        notesPanelTab === "notes" ? (
          <PlatformNotes
            onClose={() => setNotesPanelTab(null)}
            onSwitchToCheatSheet={() => setNotesPanelTab("cheatsheet")}
            onSwitchToDispositions={() => setNotesPanelTab("dispositions")}
          />
        ) : notesPanelTab === "dispositions" ? (
          <DispositionManager
            dispositions={dispositions}
            onAdd={addDisposition}
            onRemove={removeDisposition}
          />
        ) : (
          <CheatSheet
            ruleOverrides={ruleOverrides}
            onChangeRuleOverrides={updateRuleOverrides}
            onClose={() => setNotesPanelTab(null)}
            onSwitchToNotes={() => setNotesPanelTab("notes")}
            onSwitchToDispositions={() => setNotesPanelTab("dispositions")}
            recycleRules={recycleRules}
            onChangeRecycleRules={changeRecycleRules}
          />
        )
      )}
    </div>
  );
}

/** Who is signed in, a welcome, and today's date and time in Central, the
 *  platform's clock. Per Jack: "have the user name logged in displayed and
 *  welcome with the time somewhere and date so the platform stays
 *  registering the date". Sign-in accepts one email (AUTH_EMAIL), so that is
 *  who is signed in; the name shown is a display name kept in this browser,
 *  click it to change it. */
function TopbarWelcome() {
  const now = useNow(15_000);
  const acct = currentAccount();
  // Jack's display name keeps its original key; anyone else gets their own.
  const nameKey = acct.email === AUTH_EMAIL ? "platformUserName" : `platformUserName:${acct.email}`;
  const [name, setName] = useState(() => {
    try { return localStorage.getItem(nameKey) || acct.name; } catch { return acct.name; }
  });
  function rename() {
    const next = window.prompt("Name shown in the top bar", name)?.trim();
    if (!next) return;
    setName(next);
    try { localStorage.setItem(nameKey, next); } catch { /* preference only */ }
  }
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: PLATFORM_TZ, hour: "numeric", hourCycle: "h23" }).format(now));
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  return (
    <div className="topbar-welcome">
      <span className="topbar-greet">{greet},</span>
      <button type="button" className="topbar-user" onClick={rename} title={`Signed in as ${acct.email}. Click to change the name shown.`}>
        <span className="topbar-avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
        <span>{name}</span>
      </button>
      <span className="topbar-clock" title="Platform clock (Central). The scanner judges every date in a note against today in Central.">
        {formatCentral(now)}
      </span>
    </div>
  );
}

/** Line icons for the sidebar: one stroke weight, currentColor, so they
 *  take the item's ink and stay legible in both themes. */
const NAV_ICON_PATHS: Record<string, string> = {
  home: "M3 10.5 12 3l9 7.5M5 9v11h5v-6h4v6h5V9",
  scanner: "M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M4 12h16",
  scanner2: "M12 3 3 7.5 12 12l9-4.5L12 3ZM3 12l9 4.5 9-4.5M3 16.5 12 21l9-4.5",
  scanner3: "M15 7a4 4 0 1 1-3.9 4.9L4 19v-3h2v-2h2l1.1-1.1A4 4 0 0 1 15 7Zm1.5 2.5h.01",
  allleads: "M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM21 19v-1a4 4 0 0 0-3-3.9M15.5 4.1a3 3 0 0 1 0 5.8",
  reps: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-6 10v-1a6 6 0 0 1 12 0v1M16 3.1a4 4 0 0 1 0 7.8M21 21v-1a6 6 0 0 0-3.5-5.5",
  lists: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  history: "M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5M12 7v5l3 2",
  docs: "M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2V5Zm0 14a2 2 0 0 1 2-2h12M8 7h6",
  diagnostics: "M3 12h4l2.5-6 5 12 2.5-6h4",
  agents: "M12 3l2.5 5 5.5.8-4 3.9.9 5.5L12 15.6 7.1 18.2l.9-5.5-4-3.9 5.5-.8z",
  cheatsheet: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-11.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-.9.8-.9 1.4v.3M12 17h.01",
  rules: "M9 5H5v14h14v-4M9 5l3-2 3 2v6H9V5Zm3 3h.01M12 14h5",
  prompts: "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4V6Zm4 3h8M8 12h5",
  notes: "M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Zm0 0v5h5M8.5 13h7M8.5 17h5",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.5 7.5 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.5 7.5 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z",
  signout: "M15 4h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-3M10 16l-4-4 4-4M6 12h10",
  collapse: "M11 17 6 12l5-5M18 17l-5-5 5-5",
  expand: "M13 17l5-5-5-5M6 17l5-5-5-5",
};
function NavIcon({ name }: { name: string }) {
  const d = NAV_ICON_PATHS[name] || NAV_ICON_PATHS.lists;
  return (
    <svg className="side-nav-icon" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
