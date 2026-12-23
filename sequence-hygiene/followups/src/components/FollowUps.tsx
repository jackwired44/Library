// Follow-ups (Engage tab) — pull Apollo calls by rep, disposition and date,
// open the Trellus recording, and draft the follow-up email from the call.
// See lib/followups.ts for the rules and lib/apolloCalls.ts for the
// network side. Nothing here sends email: "Create Outlook draft" puts a
// draft in the viewer's Outlook Drafts folder, and that is the furthest
// this page ever goes.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  type ApolloCall,
  type CallOutcomeFacet,
  type FollowUp,
  type RangePreset,
  DEFAULT_OUTCOME_NAME,
  buildDraftPrompt,
  checkDraft,
  draftSource,
  draftBasis,
  DRAFT_BASIS_LABEL,
  looksLikeTranscript,
  filterCalls,
  findBannedPhrases,
  findOutcomeByName,
  groupOutcomes,
  outcomeKeyOf,
  latestCallPerContact,
  newestCallByContact,
  callTimeMs,
  loadFollowUps,
  mergeFollowUp,
  normalizeBody,
  parseDraftJson,
  resolveRange,
  saveFollowUp,
  templateDraft,
  toFollowUp,
  daysAgoLabel,
  markSent,
  applyEmailHistory,
  emailedBy,
  DEFAULT_WRITING_INSTRUCTIONS,
  COLD_INFO_INSTRUCTIONS,
  COLD_PROMPT_PLACEHOLDERS,
  undoApolloAutoSent,
  isColdInfo,
  priorOutlookEmail,
  newQuickFollowUp,
  unmarkSent,
  setTrellusLink,
  lastEmailsBySource,
  dispositionOf,
  canDraftFollowUp,
  buildColdInfoPrompt,
  templateColdInfo,
  DRAFT_LENGTHS,
  DRAFT_CLOSES,
  type DraftClose,
  type DraftLength,
  ALWAYS_RULES,
  PROMPT_PLACEHOLDERS,
  followUpDueOf,
  followUpOverdue,
  nextFollowUpDue,
  needsDetailsRead,
  detailSources,
  detailsSignature,
  buildDetailsPrompt,
  parseDetails,
  applyDetails,
  DETAIL_SOURCE_LABEL,
} from "../lib/followups";
import {
  type ApolloUser,
  type CallPullProgress,
  createOutlookDraft,
  describeSampleError,
  getSample,
  loadApolloUsers,
  loadEmailHistory,
  loadTrellusCall,
  KNOWN_REPS,
  loadOutcomes,
  pullCallsSince,
} from "../lib/apolloCalls";
import { sameDisposition, trellusSessionId } from "../lib/trellus";
import { loadSetting, saveSetting } from "../lib/store";
import { useNow } from "../lib/useNow";

interface Props {
  // Called when a lead is marked sent, so a host app can log it elsewhere.
  onMarkedSent?: (row: FollowUp) => void;
}

const PREF_KEY = "followups.prefs";
// outcomeIds: null = never chosen (defaults to Info Requested), [] = any
// disposition, otherwise the Apollo outcome ids to include. outcomeId is
// the single-select shape saved before multi-select existed.
interface Prefs { preset: RangePreset; from: string; to: string; userId: string; outcomeIds: string[] | null; outcomeId?: string }
const ALL = "__all__";
// Claude calls take turns: two at once (a draft and the dates reader) can be refused as rate limited.
// A draft goes first: the dates reader waits while any draft is being written, and a call refused as
// rate limited is tried once more after a short wait.
let draftsInFlight = 0;
let claudeChain: Promise<unknown> = Promise.resolve();
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
function claudeTurn<T>(fn: () => Promise<T>): Promise<T> {
  const run = claudeChain.then(async () => {
    try { return await fn(); }
    catch (e) {
      if ((e as { code?: string })?.code !== "rate_limited") throw e;
      await pause(4000);
      return await fn();
    }
  });
  claudeChain = run.catch(() => undefined);
  return run;
}
async function afterDrafts() { while (draftsInFlight > 0) await pause(500); }
const ME = "__me__";

function readPrefs(): Partial<Prefs> {
  try { return JSON.parse(localStorage.getItem(PREF_KEY) || "{}"); } catch { return {}; }
}
function writePrefs(p: Prefs) {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* preference only */ }
}
function initialOutcomes(saved: Partial<Prefs>): string[] | null {
  if (Array.isArray(saved.outcomeIds)) return saved.outcomeIds;
  if (saved.outcomeId === ALL) return [];
  if (saved.outcomeId) return [saved.outcomeId];
  return null;
}

// The disposition list is Apollo's, read once and remembered so the
// picker is filled the next time the page opens. A display convenience
// only; every pull refreshes it.
const OUTCOMES_KEY = "followups.outcomes";
function readCachedOutcomes(): CallOutcomeFacet[] {
  try {
    const v = JSON.parse(localStorage.getItem(OUTCOMES_KEY) || "[]");
    return Array.isArray(v) ? v.filter((f) => f && typeof f.value === "string" && typeof f.display_name === "string") : [];
  } catch { return []; }
}
function cacheOutcomes(list: CallOutcomeFacet[]) {
  try { localStorage.setItem(OUTCOMES_KEY, JSON.stringify(list.map(({ value, display_name }) => ({ value, display_name, count: 0 })))); } catch { /* convenience only */ }
}

const PRESETS: { key: RangePreset; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "last7", label: "Last 7 days" },
  { key: "thisMonth", label: "This month" },
  { key: "custom", label: "Custom" },
];


function fmtCall(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

export default function FollowUps({ onMarkedSent }: Props) {
  const now = useNow();
  const saved = useMemo(readPrefs, []);
  const [preset, setPreset] = useState<RangePreset>(saved.preset || "today");
  const [fromKey, setFromKey] = useState(saved.from || "");
  const [toKey, setToKey] = useState(saved.to || "");
  const [userSel, setUserSel] = useState(() =>
    !saved.userId || saved.userId === ME || saved.userId === ALL || KNOWN_REPS.some((u) => u.id === saved.userId) ? saved.userId || ME : ME
  );
  const [outcomeSel, setOutcomeSel] = useState<string[] | null>(() => initialOutcomes(saved));

  const [rows, setRows] = useState<FollowUp[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [me, setMe] = useState<ApolloUser | null>(null);
  const [users, setUsers] = useState<ApolloUser[]>(KNOWN_REPS);
  const [facets, setFacets] = useState<CallOutcomeFacet[]>(readCachedOutcomes);
  const [facetsLoading, setFacetsLoading] = useState(false);
  const [facetsError, setFacetsError] = useState<string | null>(null);
  const [senderFirst, setSenderFirst] = useState("");

  const [pulling, setPulling] = useState(false);
  const [progress, setProgress] = useState<CallPullProgress | null>(null);
  const [pullNote, setPullNote] = useState<string | null>(null);
  const [pullError, setPullError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [historyQ, setHistoryQ] = useState("");
  // "Refresh today": switch to Today, then pull once the range has updated.
  const [refreshQueued, setRefreshQueued] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // The last row marked sent, for a few seconds of Undo.
  const [justSent, setJustSent] = useState<FollowUp | null>(null);
  useEffect(() => {
    if (!justSent) return;
    const t = setTimeout(() => setJustSent(null), 8000);
    return () => clearTimeout(t);
  }, [justSent]);
  // Every follow-up ever sent, kept in storage, newest first.
  const history = useMemo(
    () => rows.filter((r) => r.status === "sent" && r.sentAt).sort((a, b) => (b.sentAt || "").localeCompare(a.sentAt || "")),
    [rows]
  );
  const historyShown = useMemo(() => {
    const q = historyQ.trim().toLowerCase();
    return q ? history.filter((r) => `${r.name} ${r.company} ${r.email} ${r.sentSubject || r.draftSubject || ""}`.toLowerCase().includes(q)) : history;
  }, [history, historyQ]);

  useEffect(() => {
    loadFollowUps()
      .then((loaded) => {
        // Put back anything an Apollo sequence email wrongly marked sent.
        const fixed = loaded.map((r) => {
          const undone = undoApolloAutoSent(r);
          if (undone) saveFollowUp(undone).catch(() => {});
          return undone || r;
        });
        setRows(fixed);
      })
      .catch((e) => setLoadError(String(e?.message || e)));
    // Load the rep list up front so every rep (Carly included) is pickable
    // before the first pull. Quietly keeps the pinned reps if this fails.
    loadApolloUsers()
      .then((u) => {
        if (u.users.length) setUsers(u.users);
        if (u.me) { setMe(u.me); if (u.me.name) setSenderFirst((v) => v || u.me!.name.split(/\s+/)[0]); }
      })
      .catch(() => {});
  }, []);

  // Jack's editable writing instructions (null = the built-in default).
  const [customPrompt, setCustomPrompt] = useState<string | null>(null);
  const [customColdPrompt, setCustomColdPrompt] = useState<string | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);
  useEffect(() => {
    loadSetting("writing_instructions").then((v) => setCustomPrompt(v && v.trim() ? v : null)).catch(() => {});
    loadSetting("cold_instructions").then((v) => setCustomColdPrompt(v && v.trim() ? v : null)).catch(() => {});
  }, []);

  // Email history: Apollo + Outlook, one contact at a time, read only.
  const [histProgress, setHistProgress] = useState<{ done: number; total: number } | null>(null);
  const [histNote, setHistNote] = useState<string | null>(null);
  async function checkEmailHistory(list: FollowUp[], usersNow: ApolloUser[]) {
    const todo = list.filter((r) => r.status !== "skipped" && (r.apolloContactId || r.email)).slice(0, 60);
    if (!todo.length) return;
    setHistNote(null);
    setHistProgress({ done: 0, total: todo.length });
    let auto = 0, emailed = 0;
    const problems = new Set<string>();
    for (let i = 0; i < todo.length; i++) {
      const r0 = todo[i];
      try {
        const before = rowsRef.current.find((x) => x.callId === r0.callId) || r0;
        const h = await loadEmailHistory(before.apolloContactId, before.email, usersNow, [before.outlookDraftId, before.outlookWebLink]);
        h.errors.forEach((e) => problems.add(e));
        // Re-read the row: a draft, a Create Outlook draft or a Sent made
        // while this was loading must not be written over.
        const r = rowsRef.current.find((x) => x.callId === r0.callId) || r0;
        if (r.outlookDraftId && r.outlookDraftId !== before.outlookDraftId) {
          h.emails = h.emails.filter((e) => !e.webLink || e.webLink !== r.outlookWebLink);
        }
        const next = applyEmailHistory(r, h);
        if (h.emails.length) emailed++;
        if (next.status === "sent" && r.status !== "sent") auto++;
        persist(next);
      } catch (e) {
        problems.add(String((e as Error)?.message || e));
      }
      setHistProgress({ done: i + 1, total: todo.length });
    }
    setHistProgress(null);
    setHistNote(
      `Checked Apollo and Outlook for ${todo.length} contact${todo.length === 1 ? "" : "s"}: ${emailed} emailed before` +
        (auto ? `, ${auto} already emailed after the call, so marked sent automatically` : "") + "." +
        (problems.size ? ` Couldn't check everything: ${[...problems].join(" ")}` : "")
    );
  }

  useEffect(() => {
    writePrefs({ preset, from: fromKey, to: toKey, userId: userSel, outcomeIds: outcomeSel });
  }, [preset, fromKey, toKey, userSel, outcomeSel]);

  const range = useMemo(() => resolveRange(preset, new Date(), fromKey, toKey), [preset, fromKey, toKey]);
  const resolvedUserId = userSel === ALL ? null : userSel === ME ? me?.id || null : userSel;
  // Only Jack and Carly (plus whoever is signed in, in case it's neither).
  const repIds = useMemo(() => new Set([...KNOWN_REPS.map((u) => u.id), ...(me ? [me.id] : [])]), [me]);
  // Who made the call: Apollo's caller name, else the call's user id looked up in the rep list. The
  // follow-up is written as that rep, never as whoever happens to be signed in.
  const repNameOf = (r: FollowUp) => (r.callerName || "").trim() || (r.userId ? ([...users, ...KNOWN_REPS].find((u) => u.id === r.userId)?.name || "") : "").trim();
  const firstOf = (n: string) => (n || "").trim().split(/\s+/)[0] || "";
  const viewerFirst = firstOf(me?.name || "") || senderFirst;
  const repOptions = useMemo(() => KNOWN_REPS.filter((u) => u.id !== me?.id), [me]);

  function updateFacets(list: CallOutcomeFacet[]) {
    if (!list.length) return;
    setFacets(list);
    cacheOutcomes(list);
  }

  async function ensureFacets() {
    if (facets.length || facetsLoading) return;
    setFacetsLoading(true);
    setFacetsError(null);
    try {
      updateFacets(await loadOutcomes());
    } catch (e) {
      setFacetsError(String((e as Error)?.message || e));
    } finally {
      setFacetsLoading(false);
    }
  }

  // What the current selection means for stored rows. Before a default is
  // resolved (null), match the default disposition by name.
  const outcomeMatch = useMemo(() => {
    if (outcomeSel === null) {
      const def = DEFAULT_OUTCOME_NAME.toLowerCase();
      return (r: FollowUp) => r.outcomeLabel.trim().toLowerCase() === def;
    }
    if (!outcomeSel.length) return () => true;
    const set = new Set(outcomeSel);
    return (r: FollowUp) => set.has(outcomeKeyOf(r.outcomeId));
  }, [outcomeSel]);

  // Rows on screen = what's stored, narrowed to the current selection, so
  // a lead drafted yesterday still shows as Drafted today.
  const inScope = useMemo(() => {
    if (!range) return [];
    return rows
      .filter((r) => {
        const t = Date.parse(r.callAt);
        if (Number.isNaN(t) || t < range.startMs || t > range.endMs) return false;
        if (r.manual) return false;
        // A pasted Trellus link has no Apollo disposition or rep: it shows
        // whatever is picked, inside the date range.
        if (!r.quick && !outcomeMatch(r)) return false;
        if (userSel !== ALL && resolvedUserId && r.userId && r.userId !== resolvedUserId) return false;
        if (!r.quick && userSel !== ALL && resolvedUserId && r.userId !== resolvedUserId) return false;
        if (userSel === ALL && r.userId && !repIds.has(r.userId)) return false;
        // A newer call replaced this one; only keep it if it was handled.
        if (r.supersededBy && !(r.status === "sent" || r.status === "skipped")) return false;
        return true;
      })
      .sort((a, b) => Date.parse(b.callAt) - Date.parse(a.callAt));
  }, [rows, range, outcomeMatch, userSel, resolvedUserId, repIds]);
  // Owed (new or drafted) lists the oldest call first, since it has waited
  // longest; followed up lists the newest send first. Skipped rows stay
  // stored but off both lists.
  const [view, setView] = useState<"owe" | "done">("owe");
  const [layout, setLayout] = useState<"list" | "board">(() => {
    try { return localStorage.getItem("followups.layout") === "board" ? "board" : "list"; } catch { return "list"; }
  });
  useEffect(() => { try { localStorage.setItem("followups.layout", layout); } catch { /* preference only */ } }, [layout]);
  const owed = useMemo(() => inScope.filter((r) => r.status === "new" || r.status === "drafted").sort((a, b) => Date.parse(a.callAt) - Date.parse(b.callAt)), [inScope]);
  // Followed up: a next follow-up that's due comes first, soonest first;
  // the rest newest send first.
  const followed = useMemo(() => {
    const now = new Date();
    return inScope.filter((r) => r.status === "sent").sort((a, b) => {
      const da = nextFollowUpDue(a, now), db = nextFollowUpDue(b, now);
      if (da !== db) return da ? -1 : 1;
      if (da && db) return (a.nextFollowUpAt || "").localeCompare(b.nextFollowUpAt || "");
      return (b.sentAt || "").localeCompare(a.sentAt || "");
    });
  }, [inScope]);
  // Call column order: the list's own order, or by when the call was, newest or oldest first.
  const [callSort, setCallSort] = useState<"default" | "newest" | "oldest">(() => {
    try { const v = localStorage.getItem("followups.callSort"); return v === "newest" || v === "oldest" ? v : "default"; } catch { return "default"; }
  });
  useEffect(() => { try { localStorage.setItem("followups.callSort", callSort); } catch { /* preference only */ } }, [callSort]);
  const listed = view === "owe" ? owed : followed;
  const shown = useMemo(() => callSort === "default" ? listed
    : [...listed].sort((a, b) => (callSort === "newest" ? 1 : -1) * (Date.parse(b.callAt) - Date.parse(a.callAt))), [listed, callSort]);

  useEffect(() => {
    if (refreshQueued && preset === "today" && range && !pulling) {
      setRefreshQueued(false);
      setView("owe");
      void pull();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshQueued, preset, range]);

  const counts = useMemo(() => {
    const todayKey = new Date().toDateString();
    return {
      draftedToday: rows.filter((r) => r.draftedAt && new Date(r.draftedAt).toDateString() === todayKey).length,
      sentToday: rows.filter((r) => r.status === "sent" && r.sentAt && new Date(r.sentAt).toDateString() === todayKey).length,
    };
  }, [rows]);

  const [quickLink, setQuickLink] = useState("");
  const [quickErr, setQuickErr] = useState<string | null>(null);
  // Puts a row in memory and on screen, synchronously, so later reads of
  // rowsRef see it before any await.
  function putRow(next: FollowUp) {
    rowsRef.current = rowsRef.current.some((r) => r.callId === next.callId)
      ? rowsRef.current.map((r) => (r.callId === next.callId ? next : r))
      : [next, ...rowsRef.current];
    setRows((prev) => {
      const i = prev.findIndex((r) => r.callId === next.callId);
      if (i === -1) return [next, ...prev];
      const copy = prev.slice();
      copy[i] = next;
      return copy;
    });
  }
  // Rows whose last save failed (storage full, offline). Shown as not saved
  // with a Retry, so a Sent that never stored doesn't look stored.
  const [unsaved, setUnsaved] = useState<Set<string>>(new Set());
  function saveTracked(next: FollowUp): Promise<void> {
    return saveFollowUp(next).then(
      () => setUnsaved((prev) => { if (!prev.has(next.callId)) return prev; const n = new Set(prev); n.delete(next.callId); return n; }),
      (e) => {
        setUnsaved((prev) => new Set(prev).add(next.callId));
        setLoadError(`Couldn't save: ${String(e?.message || e)}`);
      }
    );
  }
  async function retryUnsaved() {
    const ids = [...unsaved];
    setLoadError(null);
    for (const id of ids) {
      const r = rowsRef.current.find((x) => x.callId === id);
      if (r) await saveTracked(r);
      else setUnsaved((prev) => { const n = new Set(prev); n.delete(id); return n; });
    }
  }
  function persist(next: FollowUp) {
    putRow(next);
    void saveTracked(next);
    // A new transcript, a send or a reply: read the dates and details again.
    if (needsDetailsRead(next)) queueDetails(next.callId);
  }

  // Next follow-up and key dates, read by Claude from the call, the sent
  // email and their replies. One at a time, only when something changed.
  const rowsRef = useRef<FollowUp[]>([]);
  useEffect(() => { rowsRef.current = rows; }, [rows]);
  const detailsQueue = useRef<string[]>([]);
  const detailsBusy = useRef(false);
  const detailsTried = useRef(new Map<string, string>()); // callId -> signature tried this session
  const [reading, setReading] = useState<Set<string>>(new Set());
  const [detailsNote, setDetailsNote] = useState<string | null>(null);
  function queueDetails(callId: string, force = false) {
    if (force) detailsTried.current.delete(callId);
    if (!detailsQueue.current.includes(callId)) detailsQueue.current.push(callId);
    setReading((prev) => new Set(prev).add(callId));
    void drainDetails();
  }
  async function drainDetails() {
    if (detailsBusy.current) return;
    detailsBusy.current = true;
    try {
      while (detailsQueue.current.length) {
        const id = detailsQueue.current.shift()!;
        const r = rowsRef.current.find((x) => x.callId === id);
        const sig = r ? detailsSignature(r) : "";
        if (!r || !sig || detailsTried.current.get(id) === sig) {
          setReading((prev) => { const n = new Set(prev); n.delete(id); return n; });
          continue;
        }
        detailsTried.current.set(id, sig);
        try {
          const sample = await getSample();
          if (!sample) { setDetailsNote("Claude can't read the call and emails in this view, so dates and details weren't filled in. Set the next follow-up by hand."); }
          else {
            const sources = detailSources(r);
            await afterDrafts();
            const read = parseDetails(await claudeTurn(() => sample.json(buildDetailsPrompt(r, sources), { modelTier: "default", cache: false })), sources);
            const latest = rowsRef.current.find((x) => x.callId === id) || r;
            if (!read.parsed || (!read.details.length && latest.keyDetails?.length)) {
              setDetailsNote("Claude's read of the dates and details came back empty, so the ones already here were kept. Use Read again to retry.");
            }
            persist(applyDetails(latest, read, sig));
          }
        } catch (e) {
          setDetailsNote(`Couldn't read dates and details: ${describeSampleError(e).replace(/^Draft failed: /, "")}`);
        }
        setReading((prev) => { const n = new Set(prev); n.delete(id); return n; });
      }
    } finally {
      detailsBusy.current = false;
    }
  }

  // Sent: records the send (time + subject), which drops the row out of the
  // queue and becomes that contact's last email touchpoint.
  function sendDone(r: FollowUp) {
    persist(markSent(r));
    setJustSent(r);
    onMarkedSent?.(r);
  }

  async function pull() {
    if (!range) { setPullError("Pick a from and to date first."); return; }
    setPulling(true);
    setPullError(null);
    setPullNote(null);
    setProgress(null);
    try {
      let meNow = me;
      let usersNow = users;
      if (!meNow && users.length === 0) {
        const u = await loadApolloUsers();
        meNow = u.me;
        usersNow = u.users;
        setMe(u.me);
        setUsers(u.users);
        if (u.me?.name) setSenderFirst(u.me.name.split(/\s+/)[0]);
      }
      const uid = userSel === ALL ? null : userSel === ME ? meNow?.id || null : userSel;
      if (userSel === ME && !uid) {
        setPullError("Couldn't tell which Apollo user you are, so this pulls everyone. Pick yourself from the list to narrow it.");
      }
      const res = await pullCallsSince({ startMs: range.startMs, userId: uid, onProgress: setProgress });
      updateFacets(res.facets);

      let outcomeIds = outcomeSel;
      if (outcomeIds === null) {
        const def = findOutcomeByName(res.facets, DEFAULT_OUTCOME_NAME)?.value;
        outcomeIds = def ? [def] : [];
        setOutcomeSel(outcomeIds);
      }
      const repSet = new Set([...KNOWN_REPS.map((u) => u.id), ...(meNow ? [meNow.id] : [])]);
      const matched: ApolloCall[] = filterCalls(res.calls, {
        outcomeIds,
        userId: uid,
        range,
      }).filter((c) => uid || !c.user_id || repSet.has(c.user_id));
      // A contact's newest call decides, whatever its disposition: an older
      // Info Requested call never shows once a newer call (a DQ today) exists.
      const newest = newestCallByContact(res.calls.filter((c) => uid ? c.user_id === uid : !c.user_id || repSet.has(c.user_id)));
      const isNewest = (c: ApolloCall) => {
        const k = c.contact_id || c.contact?.id;
        const n = k ? newest.get(k) : null;
        return !n || n.id === c.id || callTimeMs(n) <= callTimeMs(c);
      };
      const supersede = (r: FollowUp): FollowUp | null => {
        const n = r.apolloContactId ? newest.get(r.apolloContactId) : null;
        if (!n || n.id === r.callId || callTimeMs(n) <= Date.parse(r.callAt)) return null;
        if (r.supersededBy?.callId === n.id) return null;
        return { ...r, supersededBy: { callId: n.id, at: n.start_time || "", outcome: toFollowUp(n, 1, res.facets).outcomeLabel } };
      };
      const grouped = latestCallPerContact(matched.filter(isNewest));
      // Merge against the rows as they are now, one at a time, never the
      // rows from when the pull started: a draft or a Sent made during a
      // long pull is kept.
      const fresh: FollowUp[] = [];
      for (const { call, count } of grouped) {
        const f = mergeFollowUp(rowsRef.current.find((r) => r.callId === call.id), toFollowUp(call, count, res.facets));
        putRow(f);
        fresh.push(f);
        await saveTracked(f);
      }
      const freshIds = new Set(fresh.map((f) => f.callId));
      for (const id of rowsRef.current.map((r) => r.callId)) {
        if (freshIds.has(id)) continue;
        const cur = rowsRef.current.find((r) => r.callId === id);
        const s = cur ? supersede(cur) : null;
        if (!s) continue;
        putRow(s);
        await saveTracked(s);
      }
      void checkEmailHistory(fresh, usersNow);
      const oldest = res.calls.length ? new Date(Math.min(...res.calls.map((c) => Date.parse(c.start_time || "") || Infinity))) : null;
      const who = uid ? usersNow.find((u) => u.id === uid)?.name || KNOWN_REPS.find((u) => u.id === uid)?.name || meNow?.name || "selected user" : "Jack + Carly";
      setPullNote(
        `Scanned ${res.scanned.toLocaleString()} calls for ${who}` +
          (oldest ? ` back to ${oldest.toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : "") +
          ` · ${matched.length} matching call${matched.length === 1 ? "" : "s"}, ${fresh.length} lead${fresh.length === 1 ? "" : "s"}.` +
          (res.hitCap ? ` Stopped at ${res.pages} pages before reaching the start of the range, so older calls in this range are missing. Narrow the dates or pick one user.` : "")
      );
    } catch (e) {
      setPullError(String((e as Error)?.message || e));
    } finally {
      setPulling(false);
    }
  }


  const open = openId ? rows.find((r) => r.callId === openId) || null : null;

  return (
    <div className="fu-page">
      <form
        className="fu-quick"
        aria-label="Draft from a Trellus link"
        onSubmit={(e) => {
          e.preventDefault();
          const link = quickLink.trim();
          const id = trellusSessionId(link);
          if (!id) { setQuickErr("That doesn't look like a Trellus call link. Copy it from Trellus or the Apollo call (…/transcripts?id=…)."); return; }
          setQuickErr(null);
          const existing = rows.find((r) => trellusSessionId(r.trellusUrl) === id);
          if (existing) { setOpenId(existing.callId); setQuickLink(""); return; }
          const row = newQuickFollowUp(link);
          persist(row);
          setOpenId(row.callId);
          setQuickLink("");
        }}
      >
        <span className="fu-label" style={{ margin: 0 }}>Trellus call link</span>
        <input
          className="field"
          value={quickLink}
          onChange={(e) => setQuickLink(e.target.value)}
          placeholder="Paste a Trellus link and press Draft email"
          aria-label="Trellus link"
        />
        <button className="btn btn-primary btn-sm" type="submit" disabled={!quickLink.trim()}>Draft email</button>
        {quickErr && <span className="fu-error" role="status">{quickErr}</span>}
      </form>

      <section className="fu-step" aria-label="Step 1, pick the calls">
        <header className="fu-step-head">
          <span className="fu-step-num" aria-hidden="true">1</span>
          <h2 className="fu-step-title">Pick the calls</h2>
          <button className="btn btn-ghost btn-sm" style={{ marginLeft: "auto" }} onClick={() => setShowPrompt(true)} title="Change how the emails are written">
            ✎ Prompt{customPrompt || customColdPrompt ? " (edited)" : ""}
          </button>
        </header>
        <div className="control-strip fu-filters" style={{ flexWrap: "wrap", gap: 10, alignItems: "center" }}>
          <label className="fu-label">
            Rep
            <select className="field" value={userSel} onChange={(e) => setUserSel(e.target.value)} aria-label="Rep">
              <option value={ME}>{me ? `Me (${me.name})` : "Me"}</option>
              {repOptions.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
              <option value={ALL}>Jack + Carly</option>
            </select>
          </label>
          <DispositionPicker
            facets={facets}
            selected={outcomeSel}
            loading={facetsLoading}
            error={facetsError}
            onOpen={ensureFacets}
            onChange={(next) => setOutcomeSel(next)}
          />
          <div className="seg" role="group" aria-label="Date range">
            {PRESETS.map((p) => (
              <button key={p.key} className={`seg-btn${preset === p.key ? " active" : ""}`} onClick={() => setPreset(p.key)}>
                {p.label}
              </button>
            ))}
          </div>
          {preset === "custom" && (
            <span style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 13 }}>
              <input type="date" className="field" aria-label="From date" value={fromKey} onChange={(e) => setFromKey(e.target.value)} />
              to
              <input type="date" className="field" aria-label="To date" value={toKey} onChange={(e) => setToKey(e.target.value)} />
            </span>
          )}
          <span style={{ display: "inline-flex", gap: 8, marginLeft: "auto" }}>
            <button
              className="btn btn-secondary"
              onClick={() => { setPreset("today"); setRefreshQueued(true); }}
              disabled={pulling}
              title="End of day: pull today's calls and check Outlook for each one"
            >
              Refresh today
            </button>
            <button className="btn btn-primary" onClick={pull} disabled={pulling}>
              {pulling ? "Pulling…" : "Pull calls"}
            </button>
          </span>
        </div>
        {pulling && progress && (
          <p className="fu-note" role="status">
            Scanned {progress.scanned.toLocaleString()} calls
            {progress.oldestMs ? ` back to ${new Date(progress.oldestMs).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : ""}…
          </p>
        )}
        {pullNote && !pulling && <p className="fu-note" role="status">{pullNote}</p>}
        {pullError && <p className="fu-error" role="alert">{pullError}</p>}
        {loadError && <p className="fu-error" role="alert">{loadError}</p>}
        {unsaved.size > 0 && (
          <p className="fu-error" role="alert" data-testid="fu-unsaved">
            {unsaved.size} follow-up{unsaved.size === 1 ? " isn't" : "s aren't"} saved. They show here until you reload.{" "}
            <button type="button" className="btn btn-sm" onClick={() => void retryUnsaved()}>Retry save</button>
          </p>
        )}
      </section>

      <section className="fu-step" aria-label="Step 2, follow-ups">
        <header className="fu-step-head">
          <span className="fu-step-num" aria-hidden="true">2</span>
          <h2 className="fu-step-title">Follow-ups</h2>
        </header>
      {histNote && !histProgress && <p className="fu-note" role="status">{histNote}</p>}
      {detailsNote && <p className="fu-note" role="status">{detailsNote}</p>}
      {justSent && (
        <p className="fu-note" role="status">
          Marked {justSent.name || "follow up"} as sent.{" "}
          <button className="btn btn-ghost btn-sm" onClick={() => { persist(justSent); setJustSent(null); }}>Undo</button>
        </p>
      )}

      <div className="fu-board-bar">
        <div className="seg" role="tablist" aria-label="Follow-up status">
          <button role="tab" aria-selected={view === "owe"} className={`seg-btn${view === "owe" ? " active" : ""}`} onClick={() => setView("owe")}>
            Owe an email ({owed.length})
          </button>
          <button role="tab" aria-selected={view === "done"} className={`seg-btn${view === "done" ? " active" : ""}`} onClick={() => setView("done")}>
            Follow-up completed ({followed.length})
          </button>
        </div>
        <span className="fu-counts">
          <strong>{counts.draftedToday}</strong> drafted today · <strong>{counts.sentToday}</strong> sent today
          {range && <span className="fu-muted"> · calls from {range.label}</span>}
        </span>
        <div className="seg" role="group" aria-label="Layout">
          <button className={`seg-btn${layout === "list" ? " active" : ""}`} aria-pressed={layout === "list"} onClick={() => setLayout("list")}>List</button>
          <button className={`seg-btn${layout === "board" ? " active" : ""}`} aria-pressed={layout === "board"} onClick={() => setLayout("board")}>Board</button>
        </div>
        <label className="fu-sort">
          <span className="fu-muted">Sort</span>
          <select className="field" value={callSort} onChange={(e) => setCallSort(e.target.value as "default" | "newest" | "oldest")} aria-label="Sort by call date">
            <option value="default">{view === "owe" ? "Default (oldest call first)" : "Default (due follow-ups first)"}</option>
            <option value="newest">Call: newest first</option>
            <option value="oldest">Call: oldest first</option>
          </select>
        </label>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => checkEmailHistory(inScope, users)}
          disabled={pulling || !!histProgress || inScope.length === 0}
          title="Look in Apollo and Outlook for emails already sent to each person"
        >
          {histProgress ? `Checking emails ${histProgress.done}/${histProgress.total}…` : "Check emails"}
        </button>
      </div>

      {layout === "board" ? (
        shown.length === 0 ? (
          <div className="fu-empty">
            {rows.length === 0
            ? "Paste a Trellus link above, or pick a disposition and dates and click Pull calls."
            : view === "owe"
            ? followed.length ? "You're caught up for these calls." : "No calls owed an email here. Try other dates or click Pull calls."
            : "No follow-ups sent for these calls yet."}
          </div>
        ) : (
          <div className="fu-cardgrid">
            {shown.map((r) => (
              <FollowUpRow
                layout="board"
                key={r.callId}
                row={r}
                repOf={repNameOf}
                now={now}
                checking={!!histProgress}
                onOpen={() => setOpenId(r.callId)}
                onSent={() => sendDone(r)}
                onUndo={() => persist(unmarkSent(r))}
                onFind={() => checkEmailHistory([r], users)}
                onSave={persist}
                reading={reading.has(r.callId)}
                onReadDetails={() => queueDetails(r.callId, true)}
              />
            ))}
          </div>
        )
      ) : (
      <div className="table-card">
        <table className="data-table fu-table">
          <thead>
            <tr>
              <th>Contact</th>
              <th aria-sort={callSort === "newest" ? "descending" : callSort === "oldest" ? "ascending" : "none"}>
                <button className="fu-th-sort" onClick={() => setCallSort(callSort === "newest" ? "oldest" : "newest")} title="Sort by call date">
                  Call {callSort === "newest" ? "↓ newest" : callSort === "oldest" ? "↑ oldest" : "↕"}
                </button>
              </th>
              <th>Emailed before</th>
              <th>{view === "owe" ? "Said I'd follow up" : "Next follow-up"}</th>
              <th>Dates & details</th>
              <th>Call link</th>
              <th style={{ textAlign: "right" }}>{view === "owe" ? "Email" : "Sent"}</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td colSpan={7} className="cell-empty" style={{ padding: 28, textAlign: "center" }}>
                  {rows.length === 0
                    ? "Paste a Trellus link above, or pick a disposition and dates and click Pull calls."
                    : view === "owe"
                    ? followed.length ? "You're caught up for these calls." : "No calls owed an email here. Try other dates or click Pull calls."
                    : "No follow-ups sent for these calls yet."}
                </td>
              </tr>
            )}
            {shown.map((r) => (
              <FollowUpRow
                layout="list"
                key={r.callId}
                row={r}
                repOf={repNameOf}
                now={now}
                checking={!!histProgress}
                onOpen={() => setOpenId(r.callId)}
                onSent={() => sendDone(r)}
                onUndo={() => persist(unmarkSent(r))}
                onFind={() => checkEmailHistory([r], users)}
                onSave={persist}
                reading={reading.has(r.callId)}
                onReadDetails={() => queueDetails(r.callId, true)}
              />
            ))}
          </tbody>
        </table>
      </div>
      )}

      </section>

      <section className="fu-history" aria-label="Follow-up history">
        <button className="btn btn-ghost btn-sm" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory}>
          {showHistory ? "▾" : "▸"} Follow-up history ({history.length})
        </button>
        {showHistory && (
          <>
            <input
              className="field fu-history-search"
              value={historyQ}
              onChange={(e) => setHistoryQ(e.target.value)}
              placeholder="Search name, company or subject"
              aria-label="Search follow-up history"
            />
            <div className="table-card">
              <table className="data-table">
                <thead>
                  <tr><th>Sent</th><th>Contact</th><th>Subject</th><th>From call</th><th style={{ textAlign: "right" }}>Email</th></tr>
                </thead>
                <tbody>
                  {historyShown.length === 0 && (
                    <tr><td colSpan={5} className="cell-empty" style={{ padding: 20, textAlign: "center" }}>
                      {history.length ? "Nothing matches that search." : "Nothing sent yet. A follow-up lands here once it's sent."}
                    </td></tr>
                  )}
                  {historyShown.map((r) => (
                    <tr key={r.callId}>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {new Date(r.sentAt!).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}
                        <div className="fu-muted">{daysAgoLabel(r.sentAt!, now)}</div>
                        {r.nextFollowUpAt && <div className="fu-muted">Next: {fmtDay(r.nextFollowUpAt)}</div>}
                      </td>
                      <td><div style={{ fontWeight: 600 }}>{r.name || "—"}</div><div className="fu-muted">{r.company}</div></td>
                      <td style={{ maxWidth: 420 }}>
                        <div>{r.sentSubject || r.draftSubject || <span className="fu-muted">—</span>}</div>
                        {r.sentSummary && <div className="fu-muted fu-clamp">{r.sentSummary}</div>}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>{fmtCall(r.callAt)}<div className="fu-muted">{dispositionOf(r)}</div></td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        {r.sentWebLink
                          ? <a className="btn btn-secondary btn-sm" href={r.sentWebLink} target="_blank" rel="noopener noreferrer">Open in Outlook ↗</a>
                          : <button className="btn btn-ghost btn-sm" onClick={() => checkEmailHistory([r], users)} disabled={!!histProgress || !r.email}>Find in Outlook</button>}{" "}
                        <button className="btn btn-ghost btn-sm" onClick={() => setOpenId(r.callId)}>Draft</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {showPrompt && (
        <PromptPanel
          onClose={() => setShowPrompt(false)}
          prompts={[
            {
              key: "followup",
              label: "Follow-up email",
              ariaLabel: "Writing instructions",
              value: customPrompt || DEFAULT_WRITING_INSTRUCTIONS,
              defaultValue: DEFAULT_WRITING_INSTRUCTIONS,
              isCustom: !!customPrompt,
              placeholders: PROMPT_PLACEHOLDERS,
              note: "Used when there are call notes or a transcript to draft from.",
              onSave: async (v: string) => {
                const next = v.trim() === DEFAULT_WRITING_INSTRUCTIONS.trim() || !v.trim() ? null : v;
                setCustomPrompt(next);
                await saveSetting("writing_instructions", next);
              },
            },
            {
              key: "cold",
              label: "Cold info email",
              ariaLabel: "Cold email instructions",
              value: customColdPrompt || COLD_INFO_INSTRUCTIONS,
              defaultValue: COLD_INFO_INSTRUCTIONS,
              isCustom: !!customColdPrompt,
              placeholders: COLD_PROMPT_PLACEHOLDERS,
              note: "Used for Info Requested calls with no call notes.",
              onSave: async (v: string) => {
                const next = v.trim() === COLD_INFO_INSTRUCTIONS.trim() || !v.trim() ? null : v;
                setCustomColdPrompt(next);
                await saveSetting("cold_instructions", next);
              },
            },
          ]}
        />
      )}

      {open && (
        <DraftPanel
          key={open.callId}
          row={open}
          senderFirst={firstOf(repNameOf(open)) || open.fromRep || viewerFirst || ""}
          senderFromCall={!!firstOf(repNameOf(open))}
          repChoices={[...new Set(KNOWN_REPS.map((u) => firstOf(u.name)).concat(viewerFirst ? [viewerFirst] : []).filter(Boolean))]}
          viewerFirst={viewerFirst}
          instructions={customPrompt || DEFAULT_WRITING_INSTRUCTIONS}
          coldInstructions={customColdPrompt || COLD_INFO_INSTRUCTIONS}
          onSave={persist}
          onClose={() => setOpenId(null)}
          onMarkSent={(r) => {
            sendDone(r);
            setOpenId(null);
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

// Multi-select of Apollo's own call dispositions, grouped by whether the
// call reached the person. Nothing selected means any disposition.
function DispositionPicker({
  facets,
  selected,
  loading,
  error,
  onOpen,
  onChange,
}: {
  facets: CallOutcomeFacet[];
  selected: string[] | null;
  loading: boolean;
  error: string | null;
  onOpen: () => void;
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const groups = useMemo(() => groupOutcomes(facets), [facets]);
  const nameOf = (id: string) => facets.find((f) => f.value === id)?.display_name.trim() || "Unknown disposition";

  // A null selection is the untouched default; show it as Info Requested
  // checked once the list is known, so ticking more adds to it.
  const effective: string[] = selected ?? (() => {
    const def = findOutcomeByName(facets, DEFAULT_OUTCOME_NAME)?.value;
    return def ? [def] : [];
  })();
  const isAny = selected !== null && selected.length === 0;
  const summary =
    selected === null ? DEFAULT_OUTCOME_NAME
      : isAny ? "Any disposition"
        : selected.length === 1 ? nameOf(selected[0])
          : `${selected.length} dispositions`;

  function toggle(id: string) {
    const set = new Set(effective);
    if (set.has(id)) set.delete(id); else set.add(id);
    onChange([...set]);
  }

  return (
    <div className="fu-label fu-picker">
      Dispositions
      <button
        type="button"
        className="field fu-picker-btn"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label="Dispositions"
        onClick={() => { if (!open) onOpen(); setOpen(!open); }}
      >
        <span>{summary}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <>
          <div className="fu-pop-backdrop" onClick={() => setOpen(false)} />
          <div className="fu-pop" role="group" aria-label="Choose dispositions">
            <label className="fu-check fu-check-any">
              <input
                type="checkbox"
                checked={isAny}
                onChange={() => {
                  if (!isAny) { onChange([]); return; }
                  // Unticking "Any" goes back to the default, if Apollo has one.
                  const def = findOutcomeByName(facets, DEFAULT_OUTCOME_NAME)?.value;
                  if (def) onChange([def]);
                }}
              />
              Any disposition
            </label>
            {loading && <p className="fu-muted" style={{ margin: "8px 0" }}>Loading your Apollo dispositions…</p>}
            {error && <p className="fu-error" style={{ margin: "8px 0" }}>{error}</p>}
            {!loading && !error && groups.length === 0 && (
              <p className="fu-muted" style={{ margin: "8px 0" }}>Your Apollo dispositions load here. Pull calls once if they don't appear.</p>
            )}
            {groups.map((g) => (
              <div key={g.label} className="fu-pop-group">
                <div className="fu-pop-head">{g.label}</div>
                {g.outcomes.map((f) => (
                  <label key={f.value} className="fu-check">
                    <input type="checkbox" checked={!isAny && effective.includes(f.value)} onChange={() => toggle(f.value)} />
                    {f.display_name.trim()}
                  </label>
                ))}
              </div>
            ))}
            <div className="fu-pop-foot">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([])}>Clear</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(false)}>Done</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function DraftPanel({
  row,
  senderFirst,
  senderFromCall,
  repChoices,
  viewerFirst,
  instructions,
  coldInstructions,
  onSave,
  onClose,
  onMarkSent,
}: {
  row: FollowUp;
  senderFirst: string;
  senderFromCall: boolean;
  repChoices: string[];
  viewerFirst: string;
  instructions: string;
  coldInstructions: string;
  onSave: (f: FollowUp) => void;
  onClose: () => void;
  onMarkSent: (f: FollowUp) => void;
}) {
  const [subject, setSubject] = useState(row.draftSubject || "");
  const [body, setBody] = useState(row.draftBody || "");
  const [source, setSource] = useState<"ai" | "template" | undefined>(row.draftSource);
  const [pasted, setPasted] = useState(row.pastedNotes || "");
  const [length, setLength] = useState<DraftLength>(row.draftLength || "standard");
  const [extra] = useState(row.draftExtra || "");
  const [close, setClose] = useState<DraftClose>(row.draftClose || "auto");
  const [kind, setKind] = useState<"followup" | "cold" | undefined>(row.emailKind);
  const [evidence, setEvidence] = useState<string[]>(row.draftEvidence || []);
  // What the draft on screen was written with, so changes can say "regenerate".
  const [appliedSettings, setAppliedSettings] = useState(`${row.draftLength || "standard"}|${row.draftClose || "auto"}`);
  const settingsChanged = !!body && appliedSettings !== `${length}|${close}`;
  const [busy, setBusy] = useState<null | "draft" | "outlook">(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [outlookLink, setOutlookLink] = useState<string | null>(row.outlookWebLink || null);
  const [to, setTo] = useState(row.email || "");
  const [who, setWho] = useState({ name: row.name, firstName: row.firstName, company: row.company, title: row.title });
  const started = useRef(false);

  // Full transcript + disposition pulled from the Trellus connector.
  const [tx, setTx] = useState({
    trellusTranscript: row.trellusTranscript,
    trellusDisposition: row.trellusDisposition,
    trellusDispositionSource: row.trellusDispositionSource,
    trellusTalkSeconds: row.trellusTalkSeconds,
    trellusFetchedAt: row.trellusFetchedAt,
  });
  const [txState, setTxState] = useState<"idle" | "loading" | "error">("idle");
  const [txErr, setTxErr] = useState<string | null>(null);
  const working: FollowUp = { ...row, ...who, email: to.trim(), ...tx, pastedNotes: pasted, draftLength: length, draftExtra: extra.trim() || undefined, emailKind: kind, draftClose: close };

  async function pullTranscript(): Promise<FollowUp | null> {
    if (!row.trellusUrl) return null;
    setTxState("loading");
    setTxErr(null);
    try {
      const call = await loadTrellusCall(row.trellusUrl, senderFirst || "Rep", row.firstName || "Prospect");
      const next = {
        trellusTranscript: call.hasTranscript ? call.transcript : undefined,
        trellusDisposition: call.disposition || undefined,
        trellusDispositionSource: call.dispositionSource || undefined,
        trellusTalkSeconds: call.talkSeconds ?? undefined,
        trellusFetchedAt: new Date().toISOString(),
      };
      setTx(next);
      setTxState("idle");
      // A pasted link starts with nobody attached: take who it was with from Trellus.
      let whoNext = who;
      if (call.customer && !who.name) {
        whoNext = { name: call.customer.name, firstName: call.customer.name.split(/\s+/)[0] || "", company: call.customer.company || who.company, title: call.customer.title || who.title };
        setWho(whoNext);
        if (!to && call.customer.email) setTo(call.customer.email);
      }
      if (!call.hasTranscript) setTxErr("No transcript in Trellus for this call. Nothing is drafted from the call; switch to Cold email to try to reach them.");
      else if (!/^(?:\[\d{2}:\d{2}\] )?PROSPECT:/m.test(call.transcript)) setTxErr("Trellus has this call, but the prospect never spoke (voicemail or no answer). Drafting it as a cold email.");
      const email = to || call.customer?.email || "";
      onSave({ ...row, ...whoNext, email, pastedNotes: pasted, draftLength: length, draftExtra: extra.trim() || undefined, emailKind: kind, ...next });
      return { ...working, ...whoNext, email, ...next };
    } catch (e) {
      setTxState("error");
      setTxErr(String((e as Error)?.message || e));
      return null;
    }
  }
  const canDraft = canDraftFollowUp(working);
  const cold = isColdInfo(working);
  const pastedIsTranscript = looksLikeTranscript(pasted);
  const [basis, setBasis] = useState(row.draftBasis);
  // Pasted a transcript after the first draft was written from the summary.
  const transcriptNotUsedYet = pastedIsTranscript && basis !== "transcript";
  const check = body ? checkDraft(subject, body, working) : null;

  function commit(patch: Partial<FollowUp>) {
    onSave({ ...row, ...who, email: to.trim(), ...tx, pastedNotes: pasted, draftLength: length, draftExtra: extra.trim() || undefined, emailKind: kind, draftClose: close, draftEvidence: evidence, draftSubject: subject, draftBody: body, draftSource: source, ...patch });
  }

  async function generate(mode: "ai" | "template", override?: FollowUp) {
    const w = override || working;
    const coldNow = isColdInfo(w);
    if (!canDraftFollowUp(w)) {
      setErr(w.trellusUrl && !w.trellusFetchedAt
        ? "The transcript hasn't been pulled from Trellus yet. Click Pull transcript from Trellus."
        : "No transcript in Trellus for this call, so there's nothing to follow up on. Switch to Cold email to try to reach them.");
      return;
    }
    // A raw transcript needs Claude. The template never fills in from a
    // summary, so without Claude there is no follow-up draft.
    if (mode === "template" && !coldNow && draftBasis(w) === "transcript") {
      setErr("The template can't read a transcript. Use Draft so Claude reads the call.");
      return;
    }
    setBusy("draft");
    setErr(null);
    setMsg(null);
    draftsInFlight++;
    try { await writeDraft(w, coldNow, mode); } finally { draftsInFlight--; }
  }
  async function writeDraft(w: FollowUp, coldNow: boolean, mode: "ai" | "template") {
    let out: { subject: string; body: string; evidence?: string[] } | null = null;
    let used: "ai" | "template" = "template";
    if (mode === "ai") {
      const sample = await getSample();
      if (sample) {
        try {
          const prompt = coldNow ? buildColdInfoPrompt(w, senderFirst, new Date(), coldInstructions) : buildDraftPrompt(w, senderFirst, new Date(), instructions);
          out = parseDraftJson(await claudeTurn(() => sample.json(prompt, { modelTier: "default", cache: false })));
          if (out) {
            const banned = findBannedPhrases(`${out.subject}\n${out.body}`, `${draftSource(w)}`);
            if (banned.length) {
              const retry = parseDraftJson(
                await claudeTurn(() => sample.json(`${prompt}\n\nYour last draft used these, which are not allowed: ${banned.join(", ")}. Rewrite it without them.`, { modelTier: "default", cache: false }))
              );
              if (retry) out = retry;
            }
            // A draft that still talks about its own notes/recording never
            // reaches the editor. Jack: "never say this".
            const stillBad = findBannedPhrases(`${out.subject}\n${out.body}`, `${draftSource(w)}`);
            if (stillBad.some((h) => h === "talks about the notes/recording" || h === "timed call ask" || h === "suggests a call they didn't time")) {
              out = null;
              setMsg(`Claude's draft broke one of your rules (${stillBad.join(", ")}), so this is the template draft. Regenerate to try again.`);
            } else {
              used = "ai";
            }
          } else {
            setMsg("Claude's reply couldn't be read, so this is the template draft.");
          }
        } catch (e) {
          setMsg(describeSampleError(e));
        }
      } else {
        setMsg("Claude drafting isn't available in this view, so this is the template draft.");
      }
    }
    if (!out && !coldNow && draftBasis(w) === "transcript") {
      setErr("Claude didn't return a draft, and a transcript can't be drafted without Claude, so nothing was written. Try Draft again.");
      setBusy(null);
      return;
    }
    if (!out) out = coldNow ? templateColdInfo(w, senderFirst) : templateDraft(w, senderFirst);
    setSubject(out.subject);
    setBody(out.body);
    setSource(used);
    const usedBasis = coldNow ? "cold" : draftBasis(w) || undefined;
    const ev = !coldNow && out.evidence ? out.evidence : [];
    setEvidence(ev);
    setBasis(usedBasis);
    setAppliedSettings(`${length}|${close}`);
    onSave({
      ...row,
      name: w.name,
      firstName: w.firstName,
      company: w.company,
      title: w.title,
      email: w.email,
      trellusTranscript: w.trellusTranscript,
      trellusDisposition: w.trellusDisposition,
      trellusDispositionSource: w.trellusDispositionSource,
      trellusTalkSeconds: w.trellusTalkSeconds,
      trellusFetchedAt: w.trellusFetchedAt,
      pastedNotes: pasted,
      draftLength: length,
      draftExtra: extra.trim() || undefined,
      draftSubject: out.subject,
      draftBody: out.body,
      draftSource: used,
      draftBasis: usedBasis,
      draftEvidence: ev,
      emailKind: w.emailKind,
      draftClose: w.draftClose,
      draftedAt: new Date().toISOString(),
      status: row.status === "new" ? "drafted" : row.status,
    });
    setBusy(null);
  }

  // First open of a row with no draft yet: draft immediately — that's the
  // whole point of the button being called "Draft".
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      let w: FollowUp = working;
      // No transcript yet: pull it from Trellus before the first draft.
      if (row.trellusUrl && !row.trellusTranscript && !looksLikeTranscript(pasted)) {
        const got = await pullTranscript();
        if (got) w = got;
      }
      if (!row.draftBody && canDraftFollowUp(w)) generate("ai", w);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function toOutlook() {
    setBusy("outlook");
    setErr(null);
    setMsg(null);
    try {
      const res = await createOutlookDraft({ to: to.trim(), subject, body: normalizeBody(body) });
      setOutlookLink(res.webLink);
      commit({ outlookDraftId: res.id || undefined, outlookWebLink: res.webLink || undefined, status: row.status === "new" ? "drafted" : row.status, draftedAt: new Date().toISOString() });
      setMsg("Draft is in your Outlook Drafts folder. Review and send it from Outlook.");
    } catch (e) {
      setErr(String((e as Error)?.message || e));
    } finally {
      setBusy(null);
    }
  }

  async function copy(what: "all" | "to" | "subject" | "body" = "all") {
    const text =
      what === "to" ? to.trim() :
      what === "subject" ? subject :
      what === "body" ? normalizeBody(body) :
      `Subject: ${subject}\n\n${normalizeBody(body)}`;
    try {
      await navigator.clipboard.writeText(text);
      setMsg(what === "to" ? "Email address copied." : what === "subject" ? "Subject copied." : what === "body" ? "Email body copied." : "Copied.");
    } catch {
      setErr("Couldn't reach the clipboard here. Select the text and copy it by hand.");
    }
    commit({});
  }

  return (
    <div className="fu-drawer-backdrop" onClick={onClose}>
      <aside className="fu-drawer" onClick={(e) => e.stopPropagation()} aria-label="Follow-up draft">
        <header className="fu-drawer-head">
          <div>
            <div className="fu-step-kicker"><span className="fu-step-num fu-step-num-sm" aria-hidden="true">3</span> Draft and copy</div>
            <div style={{ fontWeight: 700 }}>{who.name || (row.quick ? "Call from a Trellus link" : "Unknown contact")}</div>
            <div className="fu-muted">
              {[row.title, row.company].filter(Boolean).join(" · ")} · {fmtCall(row.callAt)}
            </div>
            <div className="fu-from">
              {senderFromCall ? (
                <span>Written as <strong>{senderFirst}</strong>, who made this call.</span>
              ) : (
                <label>Written as{" "}
                  <select className="field fu-from-pick" value={senderFirst} onChange={(e) => onSave({ ...row, fromRep: e.target.value })} aria-label="Written as">
                    {[...new Set([senderFirst, ...repChoices].filter(Boolean))].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                  <span className="fu-muted"> No rep on this call, so pick who it's from.</span>
                </label>
              )}
              {senderFirst && viewerFirst && senderFirst !== viewerFirst && (
                <div className="fu-muted">This was {senderFirst}'s call. Create Outlook draft saves it in your Outlook, not {senderFirst}'s. Use Copy body to send it from {senderFirst}'s mailbox.</div>
              )}
            </div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">✕</button>
        </header>

        <section className="fu-paste" aria-label="Paste the transcript">
          <div className="fu-paste-head">
            <span className="fu-label" style={{ margin: 0 }}>Transcript</span>
            {row.trellusUrl
              ? <a className="btn btn-secondary btn-sm" href={row.trellusUrl} target="_blank" rel="noopener noreferrer">Open recording ↗</a>
              : <span className="fu-muted">No recording linked to this call.</span>}
          </div>
          <p className="fu-muted fu-paste-steps">
            {row.trellusUrl ? "Open the recording, copy its transcript, and paste it here. The email is written from what was said, as soon as you paste." : "Paste the call transcript, or a few notes on what they asked for and what you agreed to."}
          </p>
          <textarea
            className="field fu-paste-box"
            rows={pasted ? 6 : 3}
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            onPaste={(e) => {
              const text = e.clipboardData.getData("text");
              if (!text) return;
              const el = e.currentTarget;
              const next = el.value.slice(0, el.selectionStart) + text + el.value.slice(el.selectionEnd);
              e.preventDefault();
              setPasted(next);
              commit({ pastedNotes: next });
              if (!looksLikeTranscript(next)) { setMsg("Pasted as notes. Click Draft when you're ready."); return; }
              if (busy) { setMsg("Transcript pasted. Click Redraft from transcript once the current draft finishes."); return; }
              setMsg(null);
              void generate("ai", { ...working, pastedNotes: next });
            }}
            onBlur={() => commit({})}
            placeholder={row.trellusUrl ? "Paste the transcript from the Trellus recording here" : "Paste the call transcript or your notes"}
            aria-label="Transcript or notes"
          />
          {pasted.trim() && (
            <div className="fu-paste-foot">
              <span className="fu-muted">
                {pastedIsTranscript
                  ? `Reads as a transcript (${pasted.trim().split("\n").length} lines). The email is written from this, ahead of anything pulled from Trellus.`
                  : "Reads as notes."}
              </span>
              <button className="btn btn-ghost btn-sm" onClick={() => { setPasted(""); commit({ pastedNotes: "" }); }}>Clear</button>
            </div>
          )}
        </section>


        <section className="fu-email">
          <div className="fu-copyrow">
            <label className="fu-label">
              To
              <input className="field" value={to} onChange={(e) => setTo(e.target.value)} onBlur={() => commit({})} readOnly={!!row.email && !row.quick} placeholder="No email on file, type it here" aria-label="To" />
            </label>
            <button className="btn btn-secondary btn-sm" onClick={() => copy("to")} disabled={!to.trim()} aria-label="Copy email address">Copy</button>
          </div>
          <div className="fu-copyrow">
            <label className="fu-label">
              Subject
              <input className="field" value={subject} onChange={(e) => setSubject(e.target.value)} onBlur={() => commit({})} aria-label="Subject" />
            </label>
            <button className="btn btn-secondary btn-sm" onClick={() => copy("subject")} disabled={!subject} aria-label="Copy subject">Copy</button>
          </div>
          <label className="fu-label" style={{ flex: 1 }}>
            <span>
              Body{" "}
              {source === "template" && <span className="status-pill neutral">Template draft</span>}
              {(source === "ai" || basis === "cold") && basis && <span className="status-pill info">{DRAFT_BASIS_LABEL[basis]}</span>}
            </span>
            <textarea
              className="field"
              value={busy === "draft" ? "Drafting from the call…" : body}
              onChange={(e) => setBody(e.target.value)}
              onBlur={() => commit({})}
              rows={13}
              aria-label="Body"
              disabled={busy === "draft"}
              style={{ width: "100%", height: "auto", lineHeight: 1.5 }}
            />
          </label>
          {evidence.length > 0 && busy !== "draft" && (
            <div className="fu-evidence" aria-label="Transcript lines used">
              <div className="fu-label" style={{ margin: 0 }}>Transcript lines that drove this email</div>
              <ul>{evidence.map((l, i) => <li key={i}>{l}</li>)}</ul>
            </div>
          )}
          {check && busy !== "draft" && (
            <div className="fu-muted" style={{ fontSize: 12 }}>
              {check.words} words
              {check.problems.length ? <span className="fu-warn"> · {check.problems.join(" · ")}</span> : " · reads clean"}
            </div>
          )}
          {msg && <p className="fu-note">{msg}</p>}
          {err && <p className="fu-error">{err}</p>}
          {outlookLink && (
            <p className="fu-note"><a href={outlookLink} target="_blank" rel="noopener noreferrer">Open the draft in Outlook ↗</a></p>
          )}
        </section>

        <section className="fu-settings" aria-label="Draft settings">
          <div className="fu-settings-row" style={{ marginBottom: 8 }}>
            <span className="fu-label" style={{ margin: 0 }}>Email</span>
            <div className="seg" role="radiogroup" aria-label="Email type">
              {([["auto", "From the call"], ["followup", "Follow-up"], ["cold", "Cold email"]] as const).map(([k, label]) => {
                const on = (kind || "auto") === k;
                return (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={`seg-btn${on ? " active" : ""}`}
                    title={k === "auto" ? "Follow-up when the prospect spoke on the call, cold email when they didn't" : k === "cold" ? "You haven't spoken with them: write a cold email to try to reach them" : "Draft a follow-up from the transcript"}
                    onClick={() => { const v = k === "auto" ? undefined : k; setKind(v); commit({ emailKind: v }); }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="fu-settings-row">
            <span className="fu-label" style={{ margin: 0 }}>Length</span>
            <div className="seg" role="radiogroup" aria-label="Email length">
              {DRAFT_LENGTHS.map((d) => (
                <button key={d.key} type="button" role="radio" aria-checked={length === d.key} className={`seg-btn${length === d.key ? " active" : ""}`} title={d.hint} onClick={() => { setLength(d.key); commit({ draftLength: d.key }); }}>
                  {d.label}
                </button>
              ))}
            </div>
          </div>
          {!cold && (
            <div className="fu-settings-row" style={{ marginTop: 8 }}>
              <span className="fu-label" style={{ margin: 0 }}>Ending</span>
              <div className="seg" role="radiogroup" aria-label="Email ending">
                {DRAFT_CLOSES.map((d) => (
                  <button key={d.key} type="button" role="radio" aria-checked={close === d.key} className={`seg-btn${close === d.key ? " active" : ""}`} title={d.hint} onClick={() => { setClose(d.key); commit({ draftClose: d.key }); }}>
                    {d.label}
                  </button>
                ))}
              </div>
              <span className="fu-muted" style={{ fontSize: 12 }}>{DRAFT_CLOSES.find((d) => d.key === close)?.hint}</span>
            </div>
          )}
          {settingsChanged && (
            <div className="fu-note" role="status" style={{ marginBottom: 0 }}>
              Changed since this draft was written. Click Regenerate to apply.
            </div>
          )}
        </section>

        <details className="fu-source fu-calldetails">
          <summary>Call details: transcript, dispositions, past emails</summary>
          <div className="fu-source-head">
            <span>From the call</span>
            {row.trellusUrl && (
              <a href={row.trellusUrl} target="_blank" rel="noopener noreferrer">Open recording ↗</a>
            )}
          </div>
          {row.trellusUrl && (
            <div className="fu-trellus" aria-label="Trellus transcript">
              {txState === "loading" && <div className="fu-muted">Pulling the full transcript from Trellus…</div>}
              {txState !== "loading" && tx.trellusTranscript && (
                <>
                  <div className="fu-trellus-head">
                    <strong>Full transcript from Trellus</strong>
                    <span className="fu-muted">
                      {tx.trellusTranscript.split("\n").length} lines{tx.trellusTalkSeconds ? ` · talked ${Math.floor(tx.trellusTalkSeconds / 60)}m ${tx.trellusTalkSeconds % 60}s` : ""}
                    </span>
                  </div>
                  <details>
                    <summary>Show transcript</summary>
                    <pre className="fu-transcript">{tx.trellusTranscript}</pre>
                  </details>
                </>
              )}
              {txState !== "loading" && (tx.trellusDisposition || row.outcomeLabel) && tx.trellusFetchedAt && (
                <div className="fu-dispo-check">
                  Apollo: <strong>{row.outcomeLabel.trim() || "none"}</strong> · Trellus: <strong>{tx.trellusDisposition || "none logged"}</strong>
                  {tx.trellusDispositionSource ? <span className="fu-muted"> ({tx.trellusDispositionSource})</span> : null}{" "}
                  {sameDisposition(row.outcomeLabel, tx.trellusDisposition)
                    ? <span className="status-pill success">Match</span>
                    : <span className="status-pill warning">Different</span>}
                </div>
              )}
              {txErr && <div className={txState === "error" ? "fu-error" : "fu-muted"} role="status">{txErr}</div>}
              {txState === "error" && (
                <button className="btn btn-ghost btn-sm" onClick={() => void pullTranscript()}>Try again</button>
              )}
              {txState === "idle" && !tx.trellusFetchedAt && (
                <button className="btn btn-secondary btn-sm" onClick={() => void pullTranscript()}>Pull transcript from Trellus</button>
              )}
            </div>
          )}
          {row.emailHistory && (
            <div className="fu-muted" style={{ marginBottom: 8 }}>
              <strong>Emailed before:</strong>{" "}
              {row.emailHistory.emails.length === 0
                ? "No emails found in Apollo or your Outlook."
                : emailedBy(row.emailHistory).map((e) => `${e.by} (${e.count}, ${e.sources.join(" + ")}, last ${new Date(e.lastAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })})`).join(" · ")}
              {row.emailHistory.emails[0]?.subject ? ` · Last subject: "${row.emailHistory.emails[0].subject}"` : ""}
            </div>
          )}
          {row.leadNote && <p className="fu-muted"><strong>Apollo lead note</strong> (for you only, never used in the draft): {row.leadNote}</p>}
          {cold && (
            <div className="fu-note" role="status" style={{ marginTop: 6 }}>
              {kind === "cold" ? "Written as a cold email to try to reach them." : "No conversation on this call, so this is written as a cold email."}
              {priorOutlookEmail(working) ? " Outlook shows an earlier email to them, so it reads as reaching back out." : ""}
            </div>
          )}
        </details>


        <footer className="fu-drawer-foot">
          <button className="btn btn-primary" onClick={toOutlook} disabled={!body || !!busy}>
            {busy === "outlook" ? "Creating…" : "Create Outlook draft"}
          </button>
          <button className="btn btn-secondary" onClick={() => copy("body")} disabled={!body || !!busy}>Copy body</button>
          <button className="btn btn-secondary" onClick={() => generate("ai")} disabled={!!busy || !canDraft}>
            {transcriptNotUsedYet ? "Redraft from transcript" : body ? "Regenerate" : "Draft"}
          </button>
          <button className="btn btn-ghost" onClick={() => generate("template")} disabled={!!busy || !canDraft} title="Fill the structure without Claude (cold emails and pasted notes only)">
            Template
          </button>
          <button className="btn btn-ghost" style={{ marginLeft: "auto" }} onClick={() => onMarkSent({ ...row, pastedNotes: pasted, draftSubject: subject, draftBody: body, draftSource: source })} disabled={!body}>
            Mark sent
          </button>
        </footer>
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ */

// Edit how the emails are written. The always-on rules show below the
// editor, read only, so it's clear an edit can't remove them.
interface PromptDef {
  key: string;
  label: string;
  ariaLabel: string;
  value: string;
  defaultValue: string;
  isCustom: boolean;
  placeholders: { token: string; meaning: string }[];
  note: string;
  onSave: (v: string) => Promise<void>;
}

// Edit how the emails are written: one tab per kind of email. The always-on
// rules show below the editor, read only, so it's clear an edit can't remove them.
function PromptPanel({ prompts, onClose }: { prompts: PromptDef[]; onClose: () => void }) {
  const [tab, setTab] = useState(prompts[0].key);
  const p = prompts.find((x) => x.key === tab) || prompts[0];
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(prompts.map((x) => [x.key, x.value])));
  const text = texts[p.key];
  const setText = (v: string) => setTexts((t) => ({ ...t, [p.key]: v }));
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const dirty = text !== p.value;
  async function save(v: string) {
    setSaving(true);
    setMsg(null);
    try {
      await p.onSave(v);
      setMsg("Saved. The next draft uses it.");
    } catch (e) {
      setMsg(`Couldn't save: ${String((e as Error)?.message || e)}`);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="fu-drawer-backdrop" onClick={onClose}>
      <aside className="fu-drawer" onClick={(e) => e.stopPropagation()} aria-label="Email prompt">
        <header className="fu-drawer-head">
          <div>
            <div style={{ fontWeight: 700 }}>How the emails are written</div>
            <div className="fu-muted">{p.isCustom ? "Your edited version" : "The built-in version"} · saved to your account</div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="seg fu-prompt-tabs" role="tablist" aria-label="Which prompt" style={{ margin: "14px 18px 0" }}>
          {prompts.map((x) => (
            <button
              key={x.key}
              role="tab"
              aria-selected={tab === x.key}
              className={`seg-btn${tab === x.key ? " active" : ""}`}
              onClick={() => { setTab(x.key); setMsg(null); }}
            >
              {x.label}{x.isCustom ? " (edited)" : ""}
            </button>
          ))}
        </div>
        <section className="fu-source">
          <p className="fu-note" style={{ marginTop: 0 }}>
            {p.note} Placeholders in double braces are filled in per call:
          </p>
          <ul className="fu-muted" style={{ margin: "0 0 8px 18px", padding: 0, fontSize: 12 }}>
            {p.placeholders.map((ph) => (
              <li key={ph.token}><code>{ph.token}</code> {ph.meaning}</li>
            ))}
          </ul>
          <textarea
            key={p.key}
            className="field"
            aria-label={p.ariaLabel}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={22}
            style={{ width: "100%", fontFamily: "var(--font-mono, monospace)", fontSize: 12.5, lineHeight: 1.5 }}
          />
          <div style={{ marginTop: 12 }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>Always applied (not editable here)</div>
            <ul className="fu-muted" style={{ margin: "4px 0 0 18px", padding: 0, fontSize: 12 }}>
              {ALWAYS_RULES.map((r) => (
                <li key={r}>{r.replace(/^- /, "").length > 220 ? r.replace(/^- /, "").slice(0, 220) + "…" : r.replace(/^- /, "")}</li>
              ))}
            </ul>
            <p className="fu-muted" style={{ fontSize: 12 }}>Their name, the call notes or transcript, the length and extra details you set, and the reply format are added automatically.</p>
          </div>
          {msg && <p className="fu-note" role="status">{msg}</p>}
        </section>
        <footer className="fu-drawer-foot">
          <button className="btn btn-primary" onClick={() => save(text)} disabled={saving || !dirty}>{saving ? "Saving…" : "Save prompt"}</button>
          <button
            className="btn btn-ghost"
            onClick={() => { if (window.confirm(`Reset the ${p.label.toLowerCase()} prompt to the built-in version? Your edits will be replaced.`)) { setText(p.defaultValue); void save(p.defaultValue); } }}
            disabled={saving || (!p.isCustom && !dirty)}
          >
            Reset to default
          </button>
          <button className="btn btn-ghost" style={{ marginLeft: "auto" }} onClick={onClose}>Close</button>
        </footer>
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ */

// One call on the follow-up list: who, the call, earlier emails, the date
// promised on the call, the Trellus link, and the email actions.
function FollowUpRow({ row: r, repOf, layout, now, checking, onOpen, onSent, onUndo, onFind, onSave, reading, onReadDetails }: {
  row: FollowUp;
  repOf: (r: FollowUp) => string;
  layout: "list" | "board";
  now: Date;
  checking: boolean;
  onOpen: () => void;
  onSent: () => void;
  onUndo: () => void;
  onFind: () => void;
  onSave: (r: FollowUp) => void;
  reading: boolean;
  onReadDetails: () => void;
}) {
  const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const [link, setLink] = useState(r.trellusUrl || "");
  const [linkErr, setLinkErr] = useState<string | null>(null);
  const [editLink, setEditLink] = useState(false);
  useEffect(() => { setLink(r.trellusUrl || ""); }, [r.trellusUrl]);
  function saveLink() {
    const v = link.trim();
    if (v === (r.trellusUrl || "")) { setLinkErr(null); setEditLink(false); return; }
    if (v && !trellusSessionId(v)) { setLinkErr("Not a Trellus call link"); return; }
    setLinkErr(null);
    setEditLink(false);
    onSave(setTrellusLink(r, v));
  }
  const prior = lastEmailsBySource(r);
  const dueInfo = followUpDueOf(r);
  const overdue = followUpOverdue(r, now);
  const nextDue = nextFollowUpDue(r, now);
  const due = overdue || nextDue;
  const timeLabel = (d: Date) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const c_contact = (
    <>
        <div style={{ fontWeight: 600 }}>{r.name || (r.quick ? "Trellus call" : "—")}</div>
        {r.title && <div className="fu-muted">{r.title}</div>}
        {r.company && <div>{r.company}</div>}
    </>
  );
  const c_call = (
    <>
        <div>{fmtCall(r.callAt)}</div>
        <div className="fu-muted">{dispositionOf(r)}</div>
        <div className="fu-muted">{repOf(r) ? `by ${repOf(r)}` : r.quick ? "" : "Rep unknown"}</div>
    </>
  );
  const c_prior = (
    <>
        {!r.emailHistory ? (
          <span className="fu-muted">Not checked yet</span>
        ) : !prior.outlook && !prior.apollo ? (
          <span className="fu-muted">No emails found</span>
        ) : (
          <>
            {prior.outlook && (
              <div title={prior.outlook.subject ? `Last subject: ${prior.outlook.subject}` : undefined}>
                <span className="status-pill neutral">Outlook</span> {day(prior.outlook.at)}{prior.outlookCount > 1 ? ` · ${prior.outlookCount} emails` : ""}
              </div>
            )}
            {prior.apollo && (
              <div title={prior.apollo.subject ? `Last subject: ${prior.apollo.subject}` : undefined}>
                <span className="status-pill info">Apollo</span> {day(prior.apollo.at)}{prior.apolloCount > 1 ? ` · ${prior.apolloCount} emails` : ""}
              </div>
            )}
          </>
        )}
    </>
  );
  const c_date = r.status === "sent" ? (
    <>
        <input
          type="date"
          className={`field fu-date${nextDue ? " fu-due" : ""}`}
          aria-label="Next follow-up"
          value={r.nextFollowUpAt || ""}
          onChange={(e) => onSave({ ...r, nextFollowUpAt: e.target.value || undefined, nextFollowUpSource: e.target.value ? "manual" : undefined, nextFollowUpQuote: undefined })}
        />
        {nextDue && <div className="fu-due-note">Due</div>}
        {r.nextFollowUpAt && r.nextFollowUpSource && (
          <div className="fu-muted fu-source" title={r.nextFollowUpQuote ? `"${r.nextFollowUpQuote}"` : undefined}>
            {DETAIL_SOURCE_LABEL[r.nextFollowUpSource]}{r.nextFollowUpQuote ? `: "${clip(r.nextFollowUpQuote, 60)}"` : ""}
          </div>
        )}
        {!r.nextFollowUpAt && <div className="fu-muted">{reading ? "Reading…" : "None set"}</div>}
    </>
  ) : (
    <>
        <div className="fu-due-row">
          <input
            type="date"
            className={`field fu-date${overdue ? " fu-due" : ""}`}
            aria-label="Said I'd follow up by"
            value={dueInfo?.date || ""}
            onChange={(e) => onSave({ ...r, followUpBy: e.target.value || undefined, followUpByTime: e.target.value ? dueInfo?.time : undefined })}
          />
          <input
            type="time"
            className={`field fu-time${overdue ? " fu-due" : ""}`}
            aria-label="Follow up by time"
            value={dueInfo?.time || ""}
            onChange={(e) => onSave({ ...r, followUpBy: dueInfo?.date, followUpByTime: e.target.value || undefined })}
          />
        </div>
        {overdue && <div className="fu-due-note">Overdue</div>}
        {dueInfo && <div className="fu-muted">{overdue ? "Was due" : "Due by"} {timeLabel(dueInfo.at)}{dueInfo.auto ? " · 1 hour after the call" : ""}</div>}
    </>
  );
  const details = r.keyDetails || [];
  const c_details = (
    <>
        {details.length > 0 ? (
          <ul className="fu-details">
            {details.map((d, i) => (
              <li key={i} title={`"${d.quote}" (${DETAIL_SOURCE_LABEL[d.source]})`}>
                {d.date && <span className="fu-detail-date">{fmtDay(d.date)}</span>}
                <span>{d.what}</span>
                <span className="fu-detail-src">{DETAIL_SOURCE_LABEL[d.source]}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="fu-muted">{reading ? "Reading…" : r.detailsReadAt ? "Nothing noted" : "Not read yet"}</div>
        )}
        <button className="btn btn-ghost btn-sm" onClick={onReadDetails} disabled={reading} title="Read the call, your email and their replies again">
          {reading ? "Reading…" : r.detailsReadAt ? "Read again" : "Read details"}
        </button>
    </>
  );
  const c_link = (
    <>
        {r.trellusUrl && !editLink ? (
          <span className="fu-linked">
            <span className="status-pill success">Linked</span>{" "}
            <button className="btn btn-ghost btn-sm" onClick={() => setEditLink(true)} title="Use a different Trellus call">Change</button>
          </span>
        ) : (
          <>
            <input
              className="field"
              aria-label="Trellus link"
              placeholder="Paste the Trellus link"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              onBlur={() => { saveLink(); }}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
            />
            {linkErr && <div className="fu-error">{linkErr}</div>}
          </>
        )}
    </>
  );
  const c_actions = (
    <>
        {r.status === "drafted" && (
          <div className="fu-muted" style={{ marginBottom: 4 }}>Drafted{r.draftedAt ? ` ${day(r.draftedAt)}` : ""}, not sent</div>
        )}
        {r.status === "sent" && r.sentAt && (
          <div className="fu-muted" style={{ marginBottom: 4 }}>
            Sent {day(r.sentAt)} · {daysAgoLabel(r.sentAt, now)}
          </div>
        )}
        <button className={`btn btn-sm ${r.status === "sent" ? "btn-ghost" : "btn-primary"}`} onClick={onOpen}>{r.draftBody ? "Open draft" : "Draft"}</button>{" "}
        {r.trellusUrl
          ? <a className="btn btn-ghost btn-sm" href={r.trellusUrl} target="_blank" rel="noopener noreferrer">Recording ↗</a>
          : <span className="btn btn-ghost btn-sm" aria-disabled="true" title="Paste the Trellus link first" style={{ opacity: 0.5 }}>Recording</span>}{" "}
        {r.status !== "sent" ? (
          <button className="btn btn-secondary btn-sm" onClick={onSent} title="I sent this follow-up">Sent</button>
        ) : (
          <>
            {r.sentWebLink
              ? <a className="btn btn-secondary btn-sm" href={r.sentWebLink} target="_blank" rel="noopener noreferrer">Open in Outlook ↗</a>
              : <button className="btn btn-ghost btn-sm" onClick={onFind} disabled={checking || !r.email} title="Look for the sent email in Outlook">Find in Outlook</button>}{" "}
            <button className="btn btn-ghost btn-sm" onClick={onUndo}>Undo</button>
          </>
        )}
    </>
  );
  if (layout === "board") {
    return (
      <article className={`fu-card fu-card-static${due ? " due" : ""}`} aria-label={r.name || "Trellus call"}>
        <div>{c_contact}</div>
        <div className="fu-card-line fu-card-call">{c_call}</div>
        <div className="fu-card-sect"><span className="fu-card-k">Emailed before</span>{c_prior}</div>
        <div className="fu-card-sect"><span className="fu-card-k">{r.status === "sent" ? "Next follow-up" : "Said I'd follow up"}</span>{c_date}</div>
        <div className="fu-card-sect"><span className="fu-card-k">Dates & details</span>{c_details}</div>
        <div className="fu-card-sect"><span className="fu-card-k">Call link</span>{c_link}</div>
        <div className="fu-card-actions">{c_actions}</div>
      </article>
    );
  }
  return (
    <tr aria-label={r.name || "Trellus call"}>
      <td>{c_contact}</td>
      <td style={{ whiteSpace: "nowrap" }}>{c_call}</td>
      <td><div className="fu-contacted">{c_prior}</div></td>
      <td>{c_date}</td>
      <td className="fu-detailcell">{c_details}</td>
      <td className="fu-linkcell">{c_link}</td>
      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{c_actions}</td>
    </tr>
  );
}

const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
const fmtDay = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
