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
  type FollowUpStatus,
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
  hasDraftSource,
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
  contactKeyOf,
  lastEmailTouchByContact,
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
  canDraftFollowUp,
  buildColdInfoPrompt,
  templateColdInfo,
  DRAFT_LENGTHS,
  DRAFT_CLOSES,
  type DraftClose,
  type DraftLength,
  boardCards,
  touchDue,
  ALWAYS_RULES,
  PROMPT_PLACEHOLDERS,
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
import LocalTime from "./LocalTime";
import { sameDisposition, trellusSessionId } from "../lib/trellus";
import FollowUpBoard from "./FollowUpBoard";
import { loadSetting, saveSetting, deleteRow } from "../lib/store";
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

const STATUS_META: Record<FollowUpStatus, { label: string; cls: string }> = {
  new: { label: "New", cls: "info" },
  drafted: { label: "Drafted", cls: "warning" },
  sent: { label: "Sent", cls: "success" },
  skipped: { label: "Skipped", cls: "neutral" },
};

function fmtCall(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

export default function FollowUps({ onMarkedSent }: Props) {
  const now = useNow();
  const saved = useMemo(readPrefs, []);
  const [preset, setPreset] = useState<RangePreset>(saved.preset || "last7");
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
  const [lastPullKeys, setLastPullKeys] = useState<Set<string> | null>(null);
  // Step 2: "Owe an email" (not sent yet) or "Followed up" (sent or skipped).
  const [listView, setListView] = useState<"owe" | "done">("owe");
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
  const touches = useMemo(() => lastEmailTouchByContact(rows), [rows]);
  const sentLog = useMemo(
    () => rows.filter((r) => r.status === "sent" && r.sentAt).sort((a, b) => (b.sentAt || "").localeCompare(a.sentAt || "")),
    [rows]
  );
  const [showSentLog, setShowSentLog] = useState(false);
  const [tab, setTab] = useState<"queue" | "board">(() => {
    try { return localStorage.getItem("followups.tab") === "board" ? "board" : "queue"; } catch { return "queue"; }
  });
  useEffect(() => { try { localStorage.setItem("followups.tab", tab); } catch { /* ignore */ } }, [tab]);
  const boardList = useMemo(() => boardCards(rows), [rows]);
  const boardCount = boardList.length;
  const boardDue = boardList.filter((c) => touchDue(c, now)).length;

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
      const r = todo[i];
      try {
        const h = await loadEmailHistory(r.apolloContactId, r.email, usersNow);
        h.errors.forEach((e) => problems.add(e));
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
        if (!outcomeMatch(r)) return false;
        if (userSel !== ALL && resolvedUserId && r.userId !== resolvedUserId) return false;
        if (userSel === ALL && r.userId && !repIds.has(r.userId)) return false;
        if (lastPullKeys && !lastPullKeys.has(r.callId)) return false;
        if (r.manual || r.quick) return false;
        // A newer call replaced this one; only keep it if it was handled.
        if (r.supersededBy && !(r.status === "sent" || r.status === "skipped")) return false;
        return true;
      })
      .sort((a, b) => Date.parse(b.callAt) - Date.parse(a.callAt));
  }, [rows, range, outcomeMatch, userSel, resolvedUserId, lastPullKeys]);
  const isFinished = (r: FollowUp) => r.status === "sent" || r.status === "skipped";
  const oweCount = inScope.filter((r) => !isFinished(r)).length;
  const doneCount = inScope.length - oweCount;
  const visible = useMemo(() => inScope.filter((r) => (listView === "owe" ? !isFinished(r) : isFinished(r))), [inScope, listView]);

  // Refresh today: once the preset has switched to Today, pull.
  useEffect(() => {
    if (refreshQueued && preset === "today" && range && !pulling) {
      setRefreshQueued(false);
      setListView("owe");
      void pull();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshQueued, preset, range]);

  const counts = useMemo(() => {
    const todayKey = new Date().toDateString();
    return {
      todo: visible.filter((r) => r.status === "new").length,
      draftedToday: rows.filter((r) => r.draftedAt && new Date(r.draftedAt).toDateString() === todayKey).length,
      sentToday: rows.filter((r) => r.status === "sent" && r.sentAt && new Date(r.sentAt).toDateString() === todayKey).length,
    };
  }, [visible, rows]);

  const [quickLink, setQuickLink] = useState("");
  const [quickErr, setQuickErr] = useState<string | null>(null);
  function persist(next: FollowUp) {
    setRows((prev) => {
      const i = prev.findIndex((r) => r.callId === next.callId);
      if (i === -1) return [next, ...prev];
      const copy = prev.slice();
      copy[i] = next;
      return copy;
    });
    saveFollowUp(next).catch((e) => setLoadError(String(e?.message || e)));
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
      const byId = new Map(rows.map((r) => [r.callId, r]));
      const fresh = grouped.map(({ call, count }) => mergeFollowUp(byId.get(call.id), toFollowUp(call, count, res.facets)));
      const stale = rows.map(supersede).filter((r): r is FollowUp => !!r);
      for (const f of [...fresh, ...stale]) await saveFollowUp(f);
      setRows((prev) => {
        const m = new Map(prev.map((r) => [r.callId, r]));
        [...stale, ...fresh].forEach((f) => m.set(f.callId, f));
        return [...m.values()];
      });
      setLastPullKeys(new Set(fresh.map((f) => f.callId)));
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
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Call follow-ups</h1>
          <p className="page-sub">Pick the calls, choose who to email, then draft and copy.</p>
        </div>
        <button className="btn btn-ghost" onClick={() => setShowPrompt(true)} title="Change how the emails are written">
          ✎ Prompt{customPrompt || customColdPrompt ? " (edited)" : ""}
        </button>
      </div>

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
        <span className="fu-label" style={{ margin: 0 }}>Just off a call?</span>
        <input
          className="field"
          value={quickLink}
          onChange={(e) => setQuickLink(e.target.value)}
          placeholder="Paste the Trellus link and press Draft"
          aria-label="Trellus link"
        />
        <button className="btn btn-primary btn-sm" type="submit" disabled={!quickLink.trim()}>Draft</button>
        {quickErr && <span className="fu-error" role="status">{quickErr}</span>}
      </form>

      <div className="seg fu-tabs" role="tablist" aria-label="View">
        <button className={`seg-btn${tab === "queue" ? " active" : ""}`} role="tab" aria-selected={tab === "queue"} onClick={() => setTab("queue")}>Queue</button>
        <button className={`seg-btn${tab === "board" ? " active" : ""}`} role="tab" aria-selected={tab === "board"} onClick={() => setTab("board")}>
          Board ({boardCount}){boardDue ? ` · ${boardDue} due` : ""}
        </button>
      </div>

      {tab === "queue" ? (
        <>

      <section className="fu-step" aria-label="Step 1, pick the calls">
        <header className="fu-step-head">
          <span className="fu-step-num" aria-hidden="true">1</span>
          <h2 className="fu-step-title">Pick the calls</h2>
        </header>
        <div className="control-strip" style={{ flexWrap: "wrap", gap: 10, alignItems: "center" }}>
          <label className="fu-label">
            Rep
            <select className="field" value={userSel} onChange={(e) => { setUserSel(e.target.value); setLastPullKeys(null); }} aria-label="Rep">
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
            onChange={(next) => { setOutcomeSel(next); setLastPullKeys(null); }}
          />
          <div className="seg" role="group" aria-label="Date range">
            {PRESETS.map((p) => (
              <button key={p.key} className={`seg-btn${preset === p.key ? " active" : ""}`} onClick={() => { setPreset(p.key); setLastPullKeys(null); }}>
                {p.label}
              </button>
            ))}
          </div>
          {preset === "custom" && (
            <span style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 13 }}>
              <input type="date" className="field" aria-label="From date" value={fromKey} onChange={(e) => { setFromKey(e.target.value); setLastPullKeys(null); }} />
              to
              <input type="date" className="field" aria-label="To date" value={toKey} onChange={(e) => { setToKey(e.target.value); setLastPullKeys(null); }} />
            </span>
          )}
          <span style={{ display: "inline-flex", gap: 8, marginLeft: "auto" }}>
            <button
              className="btn btn-secondary"
              onClick={() => { setPreset("today"); setLastPullKeys(null); setRefreshQueued(true); }}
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
      </section>

      <section className="fu-step" aria-label="Step 2, choose who to email">
        <header className="fu-step-head">
          <span className="fu-step-num" aria-hidden="true">2</span>
          <h2 className="fu-step-title">Choose who to email</h2>
          <div className="seg" role="tablist" aria-label="Follow-up status" style={{ marginLeft: 8 }}>
            <button role="tab" aria-selected={listView === "owe"} className={`seg-btn${listView === "owe" ? " active" : ""}`} onClick={() => setListView("owe")}>
              Owe an email ({oweCount})
            </button>
            <button role="tab" aria-selected={listView === "done"} className={`seg-btn${listView === "done" ? " active" : ""}`} onClick={() => setListView("done")}>
              Followed up ({doneCount})
            </button>
          </div>
          <button
            className="btn btn-ghost btn-sm"
            style={{ marginLeft: "auto" }}
            onClick={() => checkEmailHistory(inScope, users)}
            disabled={pulling || !!histProgress || inScope.length === 0}
            title="Check Outlook for an email you already sent each person"
          >
            {histProgress ? `Checking Outlook ${histProgress.done}/${histProgress.total}…` : "Check Outlook"}
          </button>
        </header>
      <div className="fu-counts">
        <strong>{counts.draftedToday}</strong> drafted today · <strong>{counts.sentToday}</strong> sent today
        {range && <span className="fu-muted"> · {range.label}</span>}
      </div>

      {histNote && !histProgress && <p className="fu-note" role="status">{histNote}</p>}

      {justSent && (
        <p className="fu-note" role="status">
          Marked {justSent.name || "follow up"} as sent.{" "}
          <button className="btn btn-ghost btn-sm" onClick={() => { persist(justSent); setJustSent(null); }}>Undo</button>
        </p>
      )}

      <div className="table-card">
        <table className="data-table">
          <thead>
            <tr>
              <th>Contact</th>
              <th>Company</th>
              <th>Call</th>
              <th>Contacted</th>
              <th>Their time</th>
              <th>From the transcript</th>
              <th>Status</th>
              <th style={{ textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={8} className="cell-empty" style={{ padding: 28, textAlign: "center" }}>
                  {rows.length === 0
                    ? "Pick a rep, disposition and dates in step 1, then click Pull calls."
                    : listView === "owe" && doneCount > 0
                    ? "You're caught up. Everyone in this selection has a follow-up."
                    : listView === "done"
                    ? "No follow-ups sent yet for this selection."
                    : "Nothing matches this selection. Try another date range, or click Pull calls to refresh."}
                </td>
              </tr>
            )}
            {visible.map((r) => (
              <tr key={r.callId}>
                <td>
                  <div style={{ fontWeight: 600 }}>{r.name || "—"}</div>
                  <div className="fu-muted">{r.title}</div>
                </td>
                <td>{r.company || "—"}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <div>{fmtCall(r.callAt)}</div>
                  <div className="fu-muted">
                    {r.outcomeLabel}
                    {r.callCount > 1 ? ` · ${r.callCount} calls` : ""}
                    {r.callerName ? ` · ${r.callerName}` : ""}
                  </div>
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {(() => {
                    // Jack: "see if who i am reviewing ... has been contacted and show
                    // if a cold email was sent from an apollo sequence". Two lines:
                    // the Outlook follow-up, and Apollo sequence emails (cold steps,
                    // never counted as a follow-up).
                    const t = touches.get(contactKeyOf(r));
                    const followUp = t && t.source !== "apollo" ? t : null;
                    const seq = (r.emailHistory?.emails || []).filter((e) => e.source === "apollo");
                    const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
                    const checked = !!r.emailHistory;
                    return (
                      <div className="fu-contacted">
                        <div title={followUp?.subject ? `Last subject: ${followUp.subject}` : undefined}>
                          {followUp
                            ? <><span className={`status-pill ${Date.parse(followUp.at) >= Date.parse(r.callAt) ? "success" : "neutral"}`}>{Date.parse(followUp.at) >= Date.parse(r.callAt) ? "Followed up" : "Emailed before call"}</span> {followUp.source === "outlook" ? "Outlook · " : ""}{day(followUp.at)} · {daysAgoLabel(followUp.at, now)}{followUp.by ? ` · ${followUp.by.split(/\s+/)[0]}` : ""}{followUp.source === "manual" ? " · marked sent" : ""}</>
                            : <span className="fu-muted">{checked ? "No follow-up in Outlook" : "Outlook not checked yet"}</span>}
                        </div>
                        <div title={seq[0]?.subject ? `Last sequence email: ${seq[0].subject}` : undefined}>
                          {seq.length
                            ? <><span className="status-pill info">Apollo sequence</span> {seq.length} cold email{seq.length === 1 ? "" : "s"} · last {day(seq[0].at)}</>
                            : <span className="fu-muted">{checked ? "No Apollo sequence email" : ""}</span>}
                        </div>
                      </div>
                    );
                  })()}
                </td>
                <td>{r.timeZone ? <LocalTime zone={r.timeZone} now={now} /> : "—"}</td>
                <td style={{ maxWidth: 420 }}>
                  {r.emailKind === "cold" || (!hasDraftSource(r) && isColdInfo(r)) ? (
                    <span className="status-pill info" title="No conversation on the call, so the draft is a cold email">Cold email</span>
                  ) : hasDraftSource(r) ? (
                    <div className="fu-clamp" title={draftSource(r)}>{draftSource(r)}</div>
                  ) : r.trellusUrl ? (
                    <span className="status-pill neutral" title="The full transcript is pulled from Trellus when you open the draft">Transcript pulls on open</span>
                  ) : (
                    <span className="status-pill warning">No recording</span>
                  )}
                </td>
                <td><span className={`status-pill ${STATUS_META[r.status].cls}`}>{STATUS_META[r.status].label}</span></td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  <button className="btn btn-primary btn-sm" onClick={() => setOpenId(r.callId)}>
                    {r.draftBody ? "Open draft" : "Draft"}
                  </button>{" "}
                  {r.trellusUrl && (
                    <a className="btn btn-ghost btn-sm" href={r.trellusUrl} target="_blank" rel="noopener noreferrer">
                      Recording ↗
                    </a>
                  )}{" "}
                  {r.status !== "skipped" && r.status !== "sent" && (
                    <>
                      <button className="btn btn-secondary btn-sm" onClick={() => sendDone(r)} title="I sent this follow up. Removes it from the queue and logs it as their last email.">Sent</button>{" "}
                      <button className="btn btn-ghost btn-sm" onClick={() => persist({ ...r, status: "skipped" })}>Skip</button>
                    </>
                  )}
                  {(r.status === "skipped" || r.status === "sent") && (
                    <button className="btn btn-ghost btn-sm" onClick={() => persist({ ...r, status: r.draftBody ? "drafted" : "new", sentAt: undefined })}>Undo</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="fu-muted fu-step3-hint">
        <span className="fu-step-num fu-step-num-sm" aria-hidden="true">3</span>
        <span>Click <strong>Draft</strong> on a row to write the email, edit it, then copy it into Outlook.</span>
      </p>
      </section>

      <div className="fu-sentlog">
        <button className="btn btn-ghost btn-sm" onClick={() => setShowSentLog((v) => !v)} aria-expanded={showSentLog}>
          {showSentLog ? "▾" : "▸"} Sent follow ups ({sentLog.length})
        </button>
        {showSentLog && (
          <div className="table-card" style={{ marginTop: 8 }}>
            <table className="data-table">
              <thead>
                <tr><th>Contact</th><th>Company</th><th>Sent</th><th>Subject</th><th>How</th><th>From call</th></tr>
              </thead>
              <tbody>
                {sentLog.length === 0 && (
                  <tr><td colSpan={6} className="cell-empty" style={{ padding: 20, textAlign: "center" }}>Nothing marked sent yet. Click Sent on a row once the email goes out.</td></tr>
                )}
                {sentLog.map((r) => (
                  <tr key={r.callId}>
                    <td style={{ fontWeight: 600 }}>{r.name || "—"}</td>
                    <td>{r.company || "—"}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{new Date(r.sentAt!).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} <span className="fu-muted">· {daysAgoLabel(r.sentAt!, now)}</span></td>
                    <td>{r.sentSubject || r.draftSubject || <span className="fu-muted">—</span>}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{r.sentVia === "outlook" ? "Found in Outlook" : "Sent button"}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{fmtCall(r.callAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
        </>
      ) : (
        <FollowUpBoard
          rows={rows}
          touches={touches}
          now={now}
          me={me}
          onSave={persist}
          onDelete={(r) => {
            setRows((prev) => prev.filter((x) => x.callId !== r.callId));
            deleteRow(r.callId).catch((e) => setLoadError(String(e?.message || e)));
          }}
          onOpen={(r) => setOpenId(r.callId)}
        />
      )}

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
          senderFirst={(open.callerName || "").trim().split(/\s+/)[0] || senderFirst || (me?.name || "").split(/\s+/)[0] || ""}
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

export function DraftPanel({
  row,
  senderFirst,
  instructions,
  coldInstructions,
  onSave,
  onClose,
  onMarkSent,
}: {
  row: FollowUp;
  senderFirst: string;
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
    let out: { subject: string; body: string; evidence?: string[] } | null = null;
    let used: "ai" | "template" = "template";
    if (mode === "ai") {
      const sample = await getSample();
      if (sample) {
        try {
          const prompt = coldNow ? buildColdInfoPrompt(w, senderFirst, new Date(), coldInstructions) : buildDraftPrompt(w, senderFirst, new Date(), instructions);
          out = parseDraftJson(await sample.json(prompt, { modelTier: "default", cache: false }));
          if (out) {
            const banned = findBannedPhrases(`${out.subject}\n${out.body}`, `${draftSource(w)}`);
            if (banned.length) {
              const retry = parseDraftJson(
                await sample.json(`${prompt}\n\nYour last draft used these, which are not allowed: ${banned.join(", ")}. Rewrite it without them.`, { modelTier: "default", cache: false })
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
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">✕</button>
        </header>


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
          <label className="fu-label" style={{ display: "block" }}>
            Paste the Trellus transcript or your own notes
            <span className="fu-muted" style={{ fontWeight: 400, display: "block" }}>
              {tx.trellusTranscript ? "Only needed for your own notes. " : row.trellusUrl ? "Only needed if Trellus isn't connected: open the recording, copy its transcript and paste it here. " : ""}
              Whatever you paste is used first.
            </span>
            <textarea
              className="field"
              rows={pasted ? 8 : 4}
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              onBlur={() => commit({})}
              placeholder="Paste the call transcript, or a few notes on what they asked for and what you agreed to"
              aria-label="Transcript or notes"
              style={{ width: "100%", height: "auto", marginTop: 4 }}
            />
          </label>
          {cold && (
            <div className="fu-note" role="status" style={{ marginTop: 6 }}>
              {kind === "cold" ? "Written as a cold email to try to reach them." : "No conversation on this call, so this is written as a cold email."}
              {priorOutlookEmail(working) ? " Outlook shows an earlier email to them, so it reads as reaching back out." : ""}
            </div>
          )}
          {pasted.trim() && (
            <div className="fu-muted" style={{ fontSize: 12 }}>
              {pastedIsTranscript ? "Reads as a transcript, so the email will be written from what was said on the call." : "Reads as notes."}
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
