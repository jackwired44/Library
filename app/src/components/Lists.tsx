// Custom Lead Lists — see CLAUDE.md "Custom Lead Lists." Jack hand-picks
// specific leads out of a Scanner batch (any tier, unlike the Lead Library)
// via the "+ Add to list" bulk action there, then manages/downloads those
// lists here. Adding happens in Scanner.tsx; this view only renames,
// removes a lead, deletes a list, and downloads.
import { useMemo, useRef, useState } from "react";
import { CATEGORY_META, EXPORT_LABELS, stripSnippetPrefix } from "../lib/detection";
import { downloadBlob, toCSV } from "../lib/csv";
import { shortMonthLabel } from "../lib/leadFiling";
import { allFolderNames, campaignMembership, cycleDueOn, daysToCycle, isActiveCampaign, isCampaignList, listCreatedMonth, listCreatedMonths, listFolders, parseTags, reorderFolder, sentIndex, sentRecordsFor, stampSent, CYCLE_CHOICES, UNFILED, type LeadList, type SentRecord, type ListedLeadRow } from "../lib/leadLists";
import { normEmail, type StoredLead } from "../lib/leadStore";
import { seenNameKey } from "../lib/seenBefore";
import type { RosterIndex } from "../lib/apolloRoster";
import { apolloDetailOf, NEEDS, STATUS_META, STATUS_ORDER, type Status } from "./ApolloStatus";
import ListPushPanel from "./ListPushPanel";
import { confirmAction } from "../lib/confirmBox";
import { EARLIEST_LIST_PERIOD, autoBuiltLists, listsBeforeCutoff, periodLabel } from "../lib/monthLists";
import type { ApolloRosterEntry } from "../lib/apolloRoster";
import type { FoundSequence } from "../lib/apolloLive";

/** Drop-target ids that are not folder names. */
const TRASH = "\u0000trash";
const NEW_FOLDER = "\u0000new";
import { ComparePanel, SequencePicker, compareRow, knownSequenceNames, sequenceOnly, staleReason } from "./ListSequenceCompare";

interface ListsProps {
  lists: LeadList[];
  loading: boolean;
  error: string | null;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onRemoveRow: (listId: string, rowKey: string) => void;
  /** Campaign fields: tags, campaign name, cycle window. */
  onUpdateMeta?: (id: string, patch: Partial<Pick<LeadList, "tags" | "campaign" | "cycleDays" | "status" | "includeActive" | "includeRowKeys" | "sentAt" | "includeSent" | "targetSequence" | "targetSequenceId" | "targetSequenceOwner" | "targetSequenceCreatedAt" | "rowNotes" | "folder">>) => void;
  /** Hand order, written for a whole folder in ONE state update. Separate
   *  from onUpdateMeta because a reorder patches every list in the folder,
   *  and N single patches would be N renders and N passes over the array. */
  onReorder?: (patches: { id: string; order: number }[]) => void;
  /** Move a campaign list's leads into a new dated list. */
  onCycle?: (id: string) => void;
  /** Stored leads and the Apollo roster, so each list row can show where it
   *  stands in Apollo (same answer All leads gives). */
  leads?: StoredLead[];
  apolloIndex?: RosterIndex | null;
  /** Run the read-only Apollo check over these stored leads. */
  onCheckLeads?: (keys: string[], label: string, force?: boolean) => void;
  checkBusy?: boolean;
  /** The pulled Apollo uploads, for who else is in a sequence. */
  roster?: ApolloRosterEntry[];
  /** Build every missing month list (lib/monthLists.ts). Returns what it did. */
  onBuildMonthLists?: () => { created: number; alreadyThere: number };
  /** Read-only Apollo sequence search by name. */
  onSearchSequences?: (q: string) => Promise<FoundSequence[]>;
  /** 12/22, per Jack: "click refresh leads with current main scanner rules
   *  … refresh the text and notes then download". Re-runs today's rules over
   *  this list's leads and pulls the result into its rows. */
  onRefreshListNotes?: (id: string) => Promise<{ changed: number; unmatched: number; rescanned: number }>;
}

/** One list row matched to its stored lead and where that lead stands. */
interface RowStanding { lead: StoredLead | null; status: Status | "notStored"; seq: ReturnType<typeof apolloDetailOf>["seq"] }
const NOT_STORED = { label: "Not in All leads", short: "Not stored", hint: "This row isn't saved in All leads, so it can't be checked. Save the upload it came from (Save & check), then check again.", color: "#4C6167", bg: "#EEF1F2" };

const TIER_LABEL: Record<string, { label: string; color: string; bg: string }> = {
  signal: { label: "Strong Signal", color: "#2CC295", bg: "#E7F1EA" },
  mention: { label: "Needs Review", color: "#9A5B22", bg: "#FBEBDD" },
  dq: { label: "Bad Lead", color: "#B5443B", bg: "#FBEAE8" },
};

export default function ListsView({ lists, loading, error, onRename, onDelete, onRemoveRow, onUpdateMeta, onReorder, onCycle, leads = [], apolloIndex = null, onCheckLeads, checkBusy = false, roster = [], onSearchSequences, onBuildMonthLists, onRefreshListNotes }: ListsProps) {
  // Per Jack: "in the lists tab i need to be able to run these against"
  // Apollo. A list row is a snapshot, so it is matched to its stored lead the
  // usual way: same email, or the same full name at the same company.
  const leadIndex = useMemo(() => {
    const byEmail = new Map<string, StoredLead>();
    const byName = new Map<string, StoredLead>();
    for (const l of leads) {
      const e = normEmail(l.email);
      if (e.includes("@") && !byEmail.has(e)) byEmail.set(e, l);
      const n = seenNameKey(l.contact, l.company);
      if (n && !byName.has(n)) byName.set(n, l);
    }
    return { byEmail, byName };
  }, [leads]);
  const standingOf = (r: ListedLeadRow): RowStanding => {
    const e = normEmail(r.Email);
    const lead = (e.includes("@") ? leadIndex.byEmail.get(e) : undefined)
      ?? leadIndex.byName.get(seenNameKey(`${r["First Name"] || ""} ${r["Last Name"] || ""}`, r["Company Name"])) ?? null;
    if (!lead) return { lead: null, status: "notStored", seq: null };
    const d = apolloDetailOf(lead, apolloIndex);
    return { lead, status: d.status, seq: d.seq };
  };
  const standings = useMemo(() => {
    const m = new Map<string, Map<string, RowStanding>>();
    for (const l of lists) {
      const rows = new Map<string, RowStanding>();
      for (const r of l.rows) rows.set(r.__rowKey, standingOf(r));
      m.set(l.id, rows);
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lists, leadIndex, apolloIndex]);
  /** Which list has its "push to Apollo" panel open. Per Jack, 2026-12-04:
   *  a button he clicks, never anything that runs on its own. */
  const [pushOpen, setPushOpen] = useState<string | null>(null);
  const storedLeadsOf = (list: LeadList): StoredLead[] => {
    const st = standings.get(list.id);
    return [...new Map(list.rows.map((r) => st?.get(r.__rowKey)?.lead).filter((l): l is StoredLead => !!l).map((l) => [l.key, l])).values()];
  };
  /** Lists showing only the leads ready for a sequence. */
  const [readyOnly, setReadyOnly] = useState<Set<string>>(new Set());
  const [pushAll, setPushAll] = useState(false);
  const toggleReady = (id: string) => setReadyOnly((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const shownRows = (list: LeadList) => {
    if (!readyOnly.has(list.id)) return list.rows;
    const st = standings.get(list.id);
    return list.rows.filter((r) => { const s = st?.get(r.__rowKey)?.status; return !!s && s !== "notStored" && NEEDS.has(s); });
  };
  // Active in an Apollo sequence: stays on the list, left out of its
  // download unless overridden for the list or for that lead.
  const isActiveRow = (list: LeadList, r: ListedLeadRow) => standings.get(list.id)?.get(r.__rowKey)?.status === "active";
  const rowOverridden = (list: LeadList, r: ListedLeadRow) => !!list.includeActive || (list.includeRowKeys ?? []).includes(r.__rowKey);
  // Sent to Apollo from ANOTHER list: left out of this list's download too,
  // so the same lead isn't uploaded twice. Per Jack: "i uploaded 830 into
  // apollo … we need it to catch the already added ones for the future".
  // A list's own sent rows still re-download (a lost file can be fetched again).
  const sentIdx = useMemo(() => sentIndex(lists), [lists]);
  const sentElsewhere = (list: LeadList, r: ListedLeadRow): SentRecord | null =>
    sentRecordsFor(sentIdx, { contact: `${r["First Name"] || ""} ${r["Last Name"] || ""}`, company: r["Company Name"], email: r.Email })
      .find((x) => x.listId !== list.id) ?? null;
  const activeHeld = (list: LeadList, r: ListedLeadRow) => isActiveRow(list, r) && !rowOverridden(list, r);
  const sentHeld = (list: LeadList, r: ListedLeadRow) => !list.includeSent && !(list.includeRowKeys ?? []).includes(r.__rowKey) && !!sentElsewhere(list, r);
  const heldBack = (list: LeadList, r: ListedLeadRow) => activeHeld(list, r) || sentHeld(list, r);
  const downloadRows = (list: LeadList) => shownRows(list).filter((r) => !heldBack(list, r));
  /** 12/11, per Jack: "push new added leads from the list here to the list
   *  to csv import in apollo so i dont have to reupload a new csv with the
   *  same leads". Apollo's CSV import ADDS to a list of the same name, so
   *  the whole job is a file holding only what this list has not sent yet.
   *  A list's own sent rows deliberately stay in the FULL download (the
   *  2026-10-29 rule) — this is a second file, not a change to that one. */
  const newSinceSent = (list: LeadList) => downloadRows(list).filter((r) => !list.sentAt?.[r.__rowKey]);
  function toggleRowOverride(list: LeadList, rowKey: string) {
    if (!onUpdateMeta) return;
    const cur = new Set(list.includeRowKeys ?? []);
    if (cur.has(rowKey)) cur.delete(rowKey); else cur.add(rowKey);
    onUpdateMeta(list.id, { includeRowKeys: [...cur] });
  }

  // Per Jack: lists "with the created date and taggs so then i can move them
  // but maintain who i am contacting", cycled "every 45 or 60 days".
  const [tagF, setTagF] = useState("");
  // Per Jack 12/15, asked which date: "When the list was made".
  const [monthF, setMonthF] = useState("");
  // 12/11 folders. `dragId` is the list being dragged; `overFolder` is the
  // drop target under the cursor (UNFILED for the catch-all, TRASH for the
  // bin). Both are view state only — a drop writes `folder` through
  // onUpdateMeta, the same path the tags editor already uses.
  const [dragId, setDragId] = useState<string | null>(null);
  /** The same id in a REF. A drop handler is closed over its render's state,
   *  and the between-card reorder zones below fire dragover continuously, so
   *  the state copy can be stale by the time a drop lands. The ref is the
   *  authority; the state copy only drives the dimming and the bin. */
  const dragRef = useRef<string | null>(null);
  const [overFolder, setOverFolder] = useState<string | null>(null);
  /** Which gap the cursor is over, as "folder:index" — the reorder target. */
  const [overGap, setOverGap] = useState<string | null>(null);
  // Collapsed folders are remembered: a display preference, so localStorage.
  const [shutFolders, setShutFolders] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem("listShutFolders") || "[]") as string[]); }
    catch { return new Set(); }
  });
  const shutRef = useRef(shutFolders);
  shutRef.current = shutFolders;
  function toggleFolderOpen(name: string) {
    setShutFolders((cur) => {
      const n = new Set(cur);
      if (!n.delete(name)) n.add(name);
      try { localStorage.setItem("listShutFolders", JSON.stringify([...n])); } catch { /* private window */ }
      return n;
    });
  }
  // Naming a folder is an INLINE input, never window.prompt — the artifact
  // frame blocks prompt() and it answers null instantly, so a prompt here
  // would read as a dead control (the same way confirm() did before
  // lib/confirmBox.ts; see CLAUDE.md 2026-10-28 and 2026-11-05).
  const [newFolderFor, setNewFolderFor] = useState<string | null>(null);
  const [folderDraft, setFolderDraft] = useState("");
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  /** Which list's ⋯ menu is open. */
  const [menuFor, setMenuFor] = useState<string | null>(null);
  // Every folder in use, for the move menus. Built from ALL lists, not the
  // filtered view, so a search never hides a folder you want to move into.
  const folderNames = useMemo(() => allFolderNames(lists), [lists]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const membership = useMemo(() => campaignMembership(lists), [lists]);
  const allTags = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of lists) for (const t of l.tags ?? []) m.set(t, (m.get(t) || 0) + 1);
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  }, [lists]);
  const due = useMemo(() => lists.filter((l) => isActiveCampaign(l) && (daysToCycle(l) ?? 1) <= 0), [lists]);
  // Per Jack: "pull up a seuqnece here … side by side". One list compared
  // at a time; the picker sets the list's sequence and campaign name.
  const [pickingId, setPickingId] = useState<string | null>(null);
  const [comparingId, setComparingId] = useState<string | null>(null);
  const [listQ, setListQ] = useState("");
  /** What the last "Build month lists" run did. */
  const [monthNote, setMonthNote] = useState("");
  const monthListCount = useMemo(() => lists.filter((l) => l.monthListSlug).length, [lists]);
  // Per Jack 2026-12-08: "need to delete any lists prior to april 2026",
  // "april 2026 should be th oldest". A year list is kept while any of it is
  // in range, so 2026 stays and 2025 goes — see listPeriodMonth.
  const oldLists = useMemo(() => listsBeforeCutoff(lists), [lists]);
  /** Every list the platform built itself — see autoBuiltLists. */
  const autoBuilt = useMemo(() => autoBuiltLists(lists), [lists]);
  /** Which list is having its rows refreshed, and what the last run did. */
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [refreshNote, setRefreshNote] = useState<{ id: string; text: string } | null>(null);
  const cutoffLabel = periodLabel(EARLIEST_LIST_PERIOD, "month");
  const known = useMemo(() => knownSequenceNames(leads, roster), [leads, roster]);
  const comparing = lists.find((l) => l.id === comparingId && l.targetSequence) ?? null;
  const compared = useMemo(() => {
    if (!comparing) return null;
    const st = standings.get(comparing.id);
    return {
      rows: comparing.rows.map((r) => compareRow(r, st?.get(r.__rowKey)?.lead ?? null, comparing.targetSequence || "", apolloIndex, comparing.sentAt?.[r.__rowKey])),
      extras: sequenceOnly(comparing.targetSequence || "", comparing, leads, roster, apolloIndex),
    };
  }, [comparing, standings, leads, roster, apolloIndex]);
  // How many leads on each sequence list were last checked before the
  // sequence existed or before they were sent: shown on the list header.
  const staleCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of lists) {
      if (!l.targetSequence) continue;
      const st = standings.get(l.id);
      const keys = new Set<string>();
      for (const r of l.rows) {
        const c = compareRow(r, st?.get(r.__rowKey)?.lead ?? null, l.targetSequence, apolloIndex, l.sentAt?.[r.__rowKey]);
        if (staleReason(c, l) && c.lead) keys.add(c.lead.key);
      }
      if (keys.size) m.set(l.id, keys.size);
    }
    return m;
  }, [lists, standings, apolloIndex]);
  const listNeedle = listQ.trim().toLowerCase();
  // Memoized: this runs on every render, and a drag re-renders constantly.
  const shownLists = useMemo(() => (
    lists
      .filter((l) => !tagF || (l.tags ?? []).some((t) => t.toLowerCase() === tagF.toLowerCase()))
      .filter((l) => !monthF || listCreatedMonth(l) === monthF)
      .filter((l) => !listNeedle || [l.name, l.campaign, l.targetSequence, ...(l.tags ?? [])].some((x) => (x || "").toLowerCase().includes(listNeedle)))
  ), [lists, tagF, monthF, listNeedle]);
  const folders = useMemo(() => listFolders(shownLists), [shownLists]);
  const createdMonths = useMemo(() => listCreatedMonths(lists), [lists]);
  /** A filter hides lists, so a gap between two visible cards has no defined
   *  position for whatever is hidden between them. Reordering is therefore
   *  off while anything is filtering — dragging to a folder or the bin still
   *  works, and the page says why. */
  const filtering = !!(tagF || monthF || listNeedle);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  function startRename(list: LeadList) {
    setRenamingId(list.id);
    setRenameValue(list.name);
  }
  function commitRename(id: string) {
    onRename(id, renameValue);
    setRenamingId(null);
  }
  async function download(list: LeadList, only?: ListedLeadRow[]) {
    const base = /\.csv$/i.test(list.name) ? list.name.replace(/\.csv$/i, "") : list.name;
    // A distinct name, because this file is imported into the SAME Apollo
    // list as the first one — two files called the same thing is how you
    // import the wrong one.
    const fileName = only ? `${base} — new.csv` : `${base}.csv`;
    const rows = only ?? downloadRows(list);
    if (!rows.length) return;
    // Stamp who went out, so the next list knows they were already sent.
    if (await downloadBlob(toCSV(rows, EXPORT_LABELS), fileName)) onUpdateMeta?.(list.id, { sentAt: stampSent(list, rows.map((r) => r.__rowKey)) });
  }
  async function handleDelete(list: LeadList) {
    if (await confirmAction(`Delete the list "${list.name}"? This only removes the list — the original leads stay in Scanner/History/Lead Library. This can't be undone.`, "Delete list")) {
      onDelete(list.id);
      if (expandedId === list.id) setExpandedId(null);
    }
  }

  /** Where a drop lands. Dropping on the bin deletes; on a folder, files. */
  function endDrag() {
    dragRef.current = null;
    setDragId(null);
    setOverFolder(null);
    setOverGap(null);
  }

  function dropOn(target: string) {
    const id = dragRef.current ?? dragId;
    endDrag();
    if (!id) return;
    const list = lists.find((l) => l.id === id);
    if (!list) return;
    if (target === TRASH) { void handleDelete(list); return; }
    if (!onUpdateMeta) return;
    // Unfiled is the absence of a folder, so it is cleared rather than
    // written — see UNFILED in lib/leadLists.ts.
    const folder = target === UNFILED ? null : target;
    if ((list.folder || null) === folder) return;
    onUpdateMeta(id, { folder });
    // Dropping into a closed folder would otherwise look like the list
    // vanished, so it opens to show where it went.
    if (shutRef.current.has(target)) toggleFolderOpen(target);
  }

  /**
   * Hand ordering. `index` is a slot in that folder's CURRENT visible order.
   *
   * Every list in the folder is numbered, not just the one moved — a hand
   * order is only complete if they all carry one. Written from this drop
   * handler alone (a user gesture): assigning order from an effect or memo
   * keyed on `lists` would re-enter the instant it wrote.
   */
  function dropAt(folderName: string, index: number) {
    const id = dragRef.current ?? dragId;
    endDrag();
    if (!id || !onReorder || filtering) return;
    const folder = folders.find((f) => f.name === folderName);
    if (!folder) return;
    const moving = lists.find((l) => l.id === id);
    if (!moving) return;
    // Dragged in from another folder: file it here first, then order it.
    const here = (moving.folder || UNFILED) === folderName;
    if (!here && onUpdateMeta) onUpdateMeta(id, { folder: folderName === UNFILED ? null : folderName });
    const within = here ? folder.lists : [...folder.lists, moving];
    const patches = reorderFolder(within, id, index);
    if (patches.length) onReorder(patches);
  }

  /** The ⋯ menu's keyboard-reachable equivalent: drag-and-drop does not
   *  work on touch at all, so ordering cannot be drag-only. */
  function nudge(list: LeadList, dir: -1 | 1 | "top") {
    if (!onReorder) return;
    const folder = folders.find((f) => f.name === (list.folder || UNFILED));
    if (!folder) return;
    const at = folder.lists.findIndex((l) => l.id === list.id);
    if (at < 0) return;
    const to = dir === "top" ? 0 : at + dir;
    if (to < 0 || to >= folder.lists.length) return;
    // reorderFolder takes a slot in the pre-move order, so a downward move
    // is expressed as the slot after the one being swapped with.
    const patches = reorderFolder(folder.lists, list.id, dir === 1 ? to + 1 : to);
    if (patches.length) onReorder(patches);
    setMenuFor(null);
  }

  /** The move menu: every folder in use, plus Unfiled and a new one. Drag
   *  and drop is the quick way; this is how a folder is CREATED, and the
   *  only way to move a list with the keyboard. */
  function moveTo(list: LeadList, choice: string) {
    if (!onUpdateMeta || !choice) return;
    if (choice === NEW_FOLDER) { setFolderDraft(""); setNewFolderFor(list.id); return; }
    onUpdateMeta(list.id, { folder: choice === UNFILED ? null : choice });
  }

  if (loading) return <div style={{ padding: 40, textAlign: "center", color: "var(--muted)" }}>Loading your Lists…</div>;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 4 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>Lists</h2>
      </div>
      <p style={{ margin: "4px 0 16px", fontSize: 12.5, color: "var(--muted)", maxWidth: 620 }}>
        Hand-picked groups of leads, any tier — built from Scanner's results table with "+ Add to list." Not the same as the
        Lead Library, which only ever files Strong Signal leads by month/category.
      </p>
      {error && <div style={{ color: "#B5443B", marginBottom: 12, fontSize: 12.5 }}>{error}</div>}

      {(() => {
        // Per Jack 2026-12-15: "or i can push all of them to updates notes".
        // One run over every list's stored leads, deduped by key. This uses
        // contacts_update only — the same write already approved on 12/04,
        // already in the page's Apollo grant — so it needs no new access.
        const everyLead = [...new Map(
          shownLists.flatMap((l: LeadList) => storedLeadsOf(l)).map((l) => [l.key, l]),
        ).values()];
        if (!everyLead.length) return null;
        return (
          <div className="panel" aria-label="Push notes for every list" style={{ padding: "10px 14px", marginBottom: 12 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <b>Notes across every list</b>
              <span className="muted" style={{ fontSize: 12.5 }}>
                Overwrites the Apollo Note with the latest scanned one for all {everyLead.length.toLocaleString()} stored
                leads across {shownLists.length} list{shownLists.length === 1 ? "" : "s"}, in one run. Same check-then-push as a
                single list; no contact is created and nothing else on them changes.
              </span>
              <button className="btn btn-sm btn-secondary" style={{ marginLeft: "auto" }}
                aria-label="Push notes for every list"
                onClick={() => setPushAll((v) => !v)}>
                {pushAll ? "Close" : `⬆ Push notes for every list (${everyLead.length.toLocaleString()})`}
              </button>
            </div>
            {pushAll && <ListPushPanel listName="every list" leads={everyLead} notesOnly onClose={() => setPushAll(false)} />}
          </div>
        );
      })()}

      {onBuildMonthLists && (
        <div className="panel" aria-label="Month and year lists" style={{ padding: "10px 14px", marginBottom: 12 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <b>Month &amp; year lists</b>
            <span className="muted" style={{ fontSize: 12.5 }}
              title="One list per product line for each month and each year, plus a Bad Leads list for each. They keep building by themselves as later uploads land, and a rebuild never duplicates or overwrites one.">
              {monthListCount > 0 ? `${monthListCount} on file · ` : ""}one per product line, per month and year · they keep building themselves
            </span>
            <button className="btn btn-sm btn-secondary" style={{ marginLeft: "auto" }}
              onClick={() => {
                const r = onBuildMonthLists();
                setMonthNote(
                  r.created
                    ? `Built ${r.created} list${r.created === 1 ? "" : "s"}${r.alreadyThere ? ` · ${r.alreadyThere} already there` : ""}.`
                    : r.alreadyThere
                      ? `Every month and year list already exists (${r.alreadyThere}).`
                      : "No leads to build lists from yet.",
                );
              }}
              title="Creates a list for every month AND every year that has leads, split by product line (Dynamics 365 and M365 / Azure). A list that already exists is left alone — nothing is duplicated or overwritten.">
              ＋ Build month &amp; year lists
            </button>
            {/* 12/22, per Jack: "keep just what i have created myself delete
                the assumed list". Only lists this platform built itself —
                every one carries a monthListSlug, which nothing else writes,
                so a list he hand-picked, saved from Ask for leads, or
                accepted from the Refresher can never be in here. */}
            {autoBuilt.length > 0 && (
              <button className="btn btn-sm btn-danger" aria-label="Delete auto-built lists"
                onClick={async () => {
                  const names = autoBuilt.slice(0, 12).map((l) => l.name).join("\n");
                  const more = autoBuilt.length > 12 ? `\n…and ${autoBuilt.length - 12} more` : "";
                  if (!(await confirmAction(
                    `Delete ${autoBuilt.length} list${autoBuilt.length === 1 ? "" : "s"} the platform built itself?\n\n${names}${more}\n\nEvery list you made yourself is kept — hand-picked lists, saved searches and Refresher hand-offs are not touched.\n\nThis only removes the lists; every lead stays in All leads, History and the Lead Library. This can't be undone.`,
                    "Delete lists",
                  ))) return;
                  for (const l of autoBuilt) onDelete(l.id);
                  setMonthNote(`Deleted ${autoBuilt.length} auto-built list${autoBuilt.length === 1 ? "" : "s"}. Power Platform and Bad Leads are no longer built at all, so those will not come back; the rest return only if you click Build above.`);
                }}
                title="Removes every month and year list the platform generated. Lists you built yourself are never touched. The leads themselves are not deleted.">
                🗑 Delete {autoBuilt.length} auto-built
              </button>
            )}
            {oldLists.length > 0 && (
              <button className="btn btn-sm btn-danger" aria-label="Delete lists before the cutoff"
                onClick={async () => {
                  const names = oldLists.slice(0, 12).map((l) => l.name).join("\n");
                  const more = oldLists.length > 12 ? `\n…and ${oldLists.length - 12} more` : "";
                  if (!(await confirmAction(
                    `Delete ${oldLists.length} list${oldLists.length === 1 ? "" : "s"} from before ${cutoffLabel}?\n\n${names}${more}\n\nThis only removes the lists — every lead stays in All leads, History and the Lead Library. This can't be undone.`,
                    "Delete lists",
                  ))) return;
                  for (const l of oldLists) onDelete(l.id);
                  setMonthNote(`Deleted ${oldLists.length} list${oldLists.length === 1 ? "" : "s"} from before ${cutoffLabel}. New ones stop at ${cutoffLabel}, so they will not come back.`);
                }}
                title={`Removes every list whose month or year ends before ${cutoffLabel}. ${cutoffLabel} itself is kept. A list you built by hand has no month, so it is never touched. The leads themselves are not deleted.`}>
                🗑 Delete {oldLists.length} before {cutoffLabel}
              </button>
            )}
          </div>
          {monthNote && <div style={{ marginTop: 6, fontSize: 12.5 }}>{monthNote}</div>}
        </div>
      )}

      {due.length > 0 && onCycle && (
        <div className="panel" aria-label="Due to cycle" style={{ padding: "10px 14px", marginBottom: 12, borderLeft: "3px solid #9A5B22" }}>
          <b>Due to cycle ({due.length})</b>
          <span className="muted" style={{ fontSize: 12.5 }}> · campaign lists past their window. Cycling moves their leads into a new dated list (grouped by company, summarized notes kept) and keeps the old one as history.</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
            {due.map((l) => (
              <button key={l.id} className="btn btn-sm btn-secondary" onClick={() => onCycle(l.id)} title={`Due ${cycleDueOn(l)}`}>
                ↻ Cycle "{l.name}" ({l.rows.length})
              </button>
            ))}
          </div>
        </div>
      )}
      {lists.length > 0 && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10, flexWrap: "wrap" }}>
          <input className="field" aria-label="Search lists" placeholder="Search lists, campaigns or sequences…" value={listQ}
            onChange={(e) => setListQ(e.target.value)} style={{ minWidth: 260 }} />
          {allTags.length > 0 && (
            <select className="field" aria-label="Filter by tag" value={tagF} onChange={(e) => setTagF(e.target.value)}>
              <option value="">All tags ({lists.length})</option>
              {allTags.map(([t, n]) => <option key={t} value={t}>{t} ({n})</option>)}
            </select>
          )}
          {createdMonths.length > 1 && (
            <select className="field" aria-label="Filter by month created" value={monthF} onChange={(e) => setMonthF(e.target.value)}
              title="The month the LIST was made — not the month its leads came in on.">
              <option value="">Made any month ({lists.length})</option>
              {createdMonths.map((m) => <option key={m.key} value={m.key}>Made {shortMonthLabel(m.key)} ({m.count})</option>)}
            </select>
          )}
          {filtering && (
            <span className="muted" style={{ fontSize: 12 }}>
              {shownLists.length} of {lists.length} shown.{" "}
              {!!onReorder && "Drag ordering is off while a filter is on — clear it to re-order."}
            </span>
          )}
        </div>
      )}

      {lists.length === 0 ? (
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, padding: 28, textAlign: "center", color: "var(--muted)", fontSize: 13 }}>
          No lists yet. Select leads in Scanner's results table and use "+ Add to list" to start one.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {folders.map((folder) => {
          const shut = shutFolders.has(folder.name);
          const leadsIn = folder.lists.reduce((n, l) => n + l.rows.length, 0);
          return (
          <section key={folder.name} aria-label={`Folder ${folder.name}`}
            onDragOver={(e) => { if (dragRef.current) { e.preventDefault(); setOverFolder((c) => (c === folder.name ? c : folder.name)); } }}
            onDragLeave={() => setOverFolder((c) => (c === folder.name ? null : c))}
            onDrop={(e) => { e.preventDefault(); dropOn(folder.name); }}
            style={{ border: `1px solid ${overFolder === folder.name ? "var(--accent)" : "var(--border)"}`, borderRadius: 12, background: overFolder === folder.name ? "var(--accent-soft, #E3F3F1)" : "transparent", padding: 2 }}>
            <header style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px" }}>
              <button onClick={() => toggleFolderOpen(folder.name)}
                aria-label={`${shut ? "Open" : "Close"} folder ${folder.name}`} aria-expanded={!shut}
                style={{ border: "none", background: "transparent", cursor: "pointer", fontSize: 13 }}>
                {shut ? "▸" : "▾"} <b style={{ fontSize: 13.5 }}>{folder.unfiled ? "📥" : "📁"} {folder.name}</b>
              </button>
              <span className="muted" style={{ fontSize: 12 }}>
                {folder.lists.length} list{folder.lists.length === 1 ? "" : "s"} · {leadsIn.toLocaleString()} lead{leadsIn === 1 ? "" : "s"}
              </span>
              {!folder.unfiled && onUpdateMeta && (renamingFolder === folder.name ? (
                <input autoFocus className="field" aria-label={`Rename folder ${folder.name}`}
                  defaultValue={folder.name}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") { setRenamingFolder(null); return; }
                    if (e.key !== "Enter") return;
                    const name = e.currentTarget.value.trim();
                    setRenamingFolder(null);
                    if (name && name !== folder.name) for (const l of folder.lists) onUpdateMeta(l.id, { folder: name });
                  }}
                  onBlur={(e) => {
                    const name = e.currentTarget.value.trim();
                    setRenamingFolder(null);
                    if (name && name !== folder.name) for (const l of folder.lists) onUpdateMeta(l.id, { folder: name });
                  }}
                  style={{ marginLeft: "auto", width: 180 }} />
              ) : (
                <button className="btn btn-sm btn-ghost" aria-label={`Rename folder ${folder.name}`}
                  onClick={() => setRenamingFolder(folder.name)} style={{ marginLeft: "auto" }}>Rename folder</button>
              ))}
            </header>
            {!shut && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "0 10px 10px" }}>
          {folder.lists.map((list, idx) => {
            const expanded = expandedId === list.id;
            const d = daysToCycle(list);
            const editing = editingId === list.id;
            // The card is its own reorder target: the top half drops it
            // ABOVE this one, the bottom half BELOW. One pair of handlers on
            // the card the drag already lives on, rather than separate gap
            // elements nested inside the folder's own drop target.
            // NOTE: the handlers are always attached and decide from the
            // REF inside. Gating attachment on `dragId` state meant the
            // handler set lagged the drag by one render, so a dragover that
            // landed before React committed was ignored outright.
            const canOrder = () => !!onReorder && !filtering && !!dragRef.current && dragRef.current !== list.id;
            const gapKey = `${folder.name}:${idx}`;
            const overTop = overGap === gapKey;
            const overBottom = overGap === `${folder.name}:${idx + 1}`;
            return (
              <div key={list.id} aria-label={`List ${list.name}`}
                draggable={!!onUpdateMeta && renamingId !== list.id}
                onDragStart={(e) => { dragRef.current = list.id; setDragId(list.id); e.dataTransfer.effectAllowed = "move"; }}
                onDragEnd={endDrag}
                onDragOver={(e) => {
                  if (!canOrder()) return;
                  e.preventDefault();
                  // Stops the folder's own handler claiming this drop too.
                  e.stopPropagation();
                  const r = e.currentTarget.getBoundingClientRect();
                  const k = `${folder.name}:${idx + (e.clientY > r.top + r.height / 2 ? 1 : 0)}`;
                  setOverGap((c) => (c === k ? c : k));
                  setOverFolder((c) => (c === null ? c : null));
                }}
                onDrop={(e) => {
                  if (!canOrder()) return;
                  e.preventDefault(); e.stopPropagation();
                  const r = e.currentTarget.getBoundingClientRect();
                  dropAt(folder.name, idx + (e.clientY > r.top + r.height / 2 ? 1 : 0));
                }}
                style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, padding: "14px 18px", opacity: dragId === list.id ? 0.45 : 1,
                  borderTop: overTop ? "3px solid var(--accent)" : undefined,
                  borderBottom: overBottom ? "3px solid var(--accent)" : undefined }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                    <button
                      onClick={() => setExpandedId(expanded ? null : list.id)}
                      title={expanded ? "Collapse" : "Expand"}
                      style={{ border: "1px solid var(--border)", background: "var(--surface-sunken)", borderRadius: 7, width: 26, height: 26, cursor: "pointer" }}
                    >
                      {expanded ? "▾" : "▸"}
                    </button>
                    {renamingId === list.id ? (
                      <input
                        autoFocus
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") commitRename(list.id); if (e.key === "Escape") setRenamingId(null); }}
                        onBlur={() => commitRename(list.id)}
                        style={{ border: "1px solid var(--border)", borderRadius: 7, padding: "4px 8px", fontWeight: 700, fontSize: 13.5 }}
                      />
                    ) : (
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                          {list.name}
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
                          {list.rows.length} lead{list.rows.length === 1 ? "" : "s"} · created {new Date(list.createdAt).toLocaleDateString()}
                          {list.campaign && <> · campaign <b>{list.campaign}</b></>}
                          {list.targetSequence && list.targetSequence !== list.campaign && <> · sequence <b>{list.targetSequence}</b></>}
                          {list.targetSequence && list.targetSequenceOwner && <> · owner {list.targetSequenceOwner}</>}
                          {staleCounts.get(list.id) ? <> · <button data-stale-chip onClick={() => setComparingId(list.id)} title="Last checked in Apollo before the sequence existed or before they were sent. Open the comparison to re-check them."
                            style={{ background: "#FFF4DD", color: "#6B4A00", border: "none", borderRadius: 999, padding: "1px 8px", fontSize: 11, fontWeight: 600, cursor: "pointer" }}>⚠ {staleCounts.get(list.id)} need a re-check</button></> : null}
                          {d !== null && list.status !== "cycled" && <> · {d > 0 ? `cycles in ${d}d (${cycleDueOn(list)})` : <b style={{ color: "#9A5B22" }}>due to cycle</b>}</>}
                          {list.status === "cycled" && <> · <span title="Its leads moved into a newer list">cycled</span></>}
                          {(() => {
                            const at = Object.values(list.sentAt ?? {});
                            if (!at.length) return null;
                            const last = [...at].sort().pop()!;
                            return <> · <span data-sent-summary>{at.length.toLocaleString()} sent to Apollo (last {new Date(last).toLocaleDateString([], { month: "short", day: "numeric" })})</span></>;
                          })()}
                          {list.rule && list.ruleRefreshedAt && <> · refreshed {new Date(list.ruleRefreshedAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</>}
                        </div>
                        {list.rows.length > 0 && <ApolloSummary rows={list.rows} st={standings.get(list.id)} />}
                        {(list.tags ?? []).length > 0 && (
                          <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 3 }}>
                            {(list.tags ?? []).map((t) => <span key={t} className="chip" style={{ fontSize: 11 }}>{t}</span>)}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {/* 12/11, per Jack: "drop the check in apollo in lists
                        refresh mark as sent refresh". The two look-up buttons
                        and Mark-as-sent are gone from this page; the Apollo
                        standing still shows, and a download still stamps
                        sentAt so later lists skip those leads. */}
                    {/* 12/11, per Jack ("clean up lists still"): ONE primary
                        action on the row — the download — and everything else
                        behind ⋯, the row-actions pattern HubSpot and Apollo
                        use. Six buttons a card was the remaining noise; none
                        of them is gone, they are one click further away. */}
                    {(() => {
                      const rows = downloadRows(list);
                      const n = rows.length;
                      const shown = shownRows(list);
                      const active = shown.filter((r) => activeHeld(list, r)).length;
                      const sentOther = shown.filter((r) => !activeHeld(list, r) && sentHeld(list, r)).length;
                      // Per Jack: "Download CSV (830, 42 active left out) this
                      // is nonsense". The button says how many leads you get;
                      // anything skipped is a separate plain note.
                      return (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          {(active > 0 || sentOther > 0) && (
                            <span className="muted" data-download-skipped style={{ fontSize: 12 }}
                              title="Not in the file but still on the list. Change it in the list's settings below, or tick Include on a row.">
                              skips {[active ? `${active.toLocaleString()} already in a sequence` : "", sentOther ? `${sentOther.toLocaleString()} sent from another list` : ""].filter(Boolean).join(" · ")}
                            </span>
                          )}
                          {(() => {
                            const fresh = newSinceSent(list);
                            const sentAlready = n - fresh.length;
                            // Only once some of this list has actually gone
                            // out: before that, "new" and "all" are the same
                            // file and two buttons would say the same thing.
                            if (!sentAlready || !fresh.length) return null;
                            return (
                              <button onClick={() => download(list, fresh)} aria-label={`Download new leads on ${list.name}`}
                                title={`Only the ${fresh.length.toLocaleString()} lead${fresh.length === 1 ? "" : "s"} added since this list was last downloaded. Import it into the SAME list in Apollo and it adds them to it — you do not re-upload the ${sentAlready.toLocaleString()} already there.`}
                                className="btn btn-sm btn-secondary">
                                ⬇ {fresh.length.toLocaleString()} new
                              </button>
                            );
                          })()}
                          {/* 12/22, per Jack: "click refresh leads with
                              current main scanner rules so i can add old
                              leads to a list refresh the text and notes then
                              download". Sits before Download on purpose —
                              that is the order he works it in. */}
                          {onRefreshListNotes && (
                            <button className="btn btn-sm btn-secondary"
                              disabled={refreshingId !== null || !list.rows.length}
                              aria-label={`Refresh notes on ${list.name}`}
                              onClick={async () => {
                                setRefreshingId(list.id);
                                setRefreshNote(null);
                                try {
                                  const r = await onRefreshListNotes(list.id);
                                  setRefreshNote({
                                    id: list.id,
                                    text: r.changed
                                      ? `${r.changed.toLocaleString()} row${r.changed === 1 ? "" : "s"} updated${r.unmatched ? ` · ${r.unmatched.toLocaleString()} not in All leads, left as they were` : ""}`
                                      : r.unmatched === list.rows.length
                                        ? "None of these leads are in All leads, so there is nothing to read a fresh note from."
                                        : `Checked ${r.rescanned.toLocaleString()} lead${r.rescanned === 1 ? "" : "s"} · every row already matches today's rules`,
                                  });
                                } finally {
                                  setRefreshingId(null);
                                }
                              }}
                              title="Re-runs today's Main Scanner rules over this list's leads, then pulls the fresh note and product line into the rows here — so the download carries the current note, not the one from the day the lead was added. Contact details you uploaded are never overwritten.">
                              {refreshingId === list.id ? "↻ Refreshing…" : "↻ Refresh notes"}
                            </button>
                          )}
                          {refreshNote?.id === list.id && (
                            <span className="muted" data-refresh-note style={{ fontSize: 12 }}>{refreshNote.text}</span>
                          )}
                          <button onClick={() => download(list)} disabled={!n} aria-label={`Download ${list.name}`}
                            title="Everyone on the list who is not held back. Downloading marks them as sent, so later lists skip them."
                            style={{ background: "#2CC295", color: "#081E22", border: "none", borderRadius: 8, padding: "6px 12px", fontWeight: 700, opacity: n ? 1 : 0.5 }}>
                            ⬇ Download {n.toLocaleString()} lead{n === 1 ? "" : "s"}
                          </button>
                        </span>
                      );
                    })()}
                    {newFolderFor === list.id && (
                      <input autoFocus className="field" aria-label={`New folder name for ${list.name}`}
                        placeholder="New folder name…" value={folderDraft}
                        onChange={(e) => setFolderDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") { setNewFolderFor(null); return; }
                          if (e.key !== "Enter") return;
                          const name = folderDraft.trim();
                          setNewFolderFor(null);
                          if (name && onUpdateMeta) onUpdateMeta(list.id, { folder: name });
                        }}
                        onBlur={() => {
                          const name = folderDraft.trim();
                          setNewFolderFor(null);
                          if (name && onUpdateMeta) onUpdateMeta(list.id, { folder: name });
                        }}
                        style={{ width: 170 }} />
                    )}
                    <span className="filter-wrap">
                      <button className="filter-btn" aria-label={`Actions for ${list.name}`}
                        aria-expanded={menuFor === list.id}
                        onClick={() => setMenuFor(menuFor === list.id ? null : list.id)}
                        title="Rename, move, sequence, tags and delete">⋯</button>
                      {menuFor === list.id && (<>
                        <div className="filter-pop-backdrop" onClick={() => setMenuFor(null)} />
                        <div className="filter-pop" role="menu" aria-label={`Actions for ${list.name}`}
                          style={{ right: 0, minWidth: 210, padding: 6 }}>
                          <button className="menu-item" onClick={() => { setMenuFor(null); startRename(list); }}>Rename list</button>
                          {/* Ordering is not drag-only: HTML5 drag does not
                              work on touch at all, and a drag cannot be done
                              from a keyboard. Off while a filter is on, for
                              the same reason the drop zones are. */}
                          {onReorder && !filtering && folder.lists.length > 1 && (
                            <>
                              <button className="menu-item" aria-label={`Move ${list.name} to the top`}
                                disabled={idx === 0} onClick={() => nudge(list, "top")}>⤒ Move to top</button>
                              <button className="menu-item" aria-label={`Move ${list.name} up`}
                                disabled={idx === 0} onClick={() => nudge(list, -1)}>↑ Move up</button>
                              <button className="menu-item" aria-label={`Move ${list.name} down`}
                                disabled={idx === folder.lists.length - 1} onClick={() => nudge(list, 1)}>↓ Move down</button>
                            </>
                          )}
                          {onUpdateMeta && (
                            <label className="menu-item" style={{ display: "block" }}>
                              <span style={{ display: "block", fontSize: 11, color: "var(--muted)", marginBottom: 2 }}>Move to folder</span>
                              <select className="field" aria-label={`Move ${list.name} to a folder`} value="" style={{ width: "100%" }}
                                onChange={(e) => { const v = e.target.value; e.currentTarget.value = ""; setMenuFor(null); moveTo(list, v); }}>
                                <option value="">Choose…</option>
                                {(list.folder || "").trim() && <option value={UNFILED}>{UNFILED}</option>}
                                {folderNames.filter((f) => f !== (list.folder || "").trim()).map((f) => <option key={f} value={f}>{f}</option>)}
                                <option value={NEW_FOLDER}>＋ New folder…</option>
                              </select>
                            </label>
                          )}
                          {onUpdateMeta && (
                            <button className="menu-item" aria-label={`Pick sequence for ${list.name}`}
                              onClick={() => { setMenuFor(null); setPickingId(pickingId === list.id ? null : list.id); }}>
                              🔗 {list.targetSequence ? "Change sequence" : "Pick sequence"}
                            </button>
                          )}
                          {list.targetSequence && (
                            <button className="menu-item" aria-label={`Compare ${list.name} with its sequence`}
                              onClick={() => { setMenuFor(null); setComparingId(comparingId === list.id ? null : list.id); }}>
                              ⇄ Compare with sequence
                            </button>
                          )}
                          {list.rows.length > 0 && storedLeadsOf(list).length > 0 && (
                            <button className="menu-item" aria-label={`Push ${list.name} names and notes to Apollo`}
                              onClick={() => { setMenuFor(null); setPushOpen((cur) => (cur === list.id ? null : list.id)); }}>
                              ⬆ Push &amp; upload to Apollo
                            </button>
                          )}
                          {onUpdateMeta && (
                            <button className="menu-item" aria-label={`Campaign settings for ${list.name}`}
                              onClick={() => { setMenuFor(null); setEditingId(editing ? null : list.id); }}>🏷 Tags &amp; cycle</button>
                          )}
                          {onCycle && isCampaignList(list) && list.status !== "cycled" && list.rows.length > 0 && (
                            <button className="menu-item" onClick={() => { setMenuFor(null); onCycle(list.id); }}>↻ Cycle now</button>
                          )}
                          <button className="menu-item danger" onClick={() => { setMenuFor(null); handleDelete(list); }}>Delete list</button>
                        </div>
                      </>)}
                    </span>
                  </div>
                </div>

                {pushOpen === list.id && (
                  <ListPushPanel listName={list.name} leads={storedLeadsOf(list)} onClose={() => setPushOpen(null)} />
                )}
                {pickingId === list.id && onUpdateMeta && (
                  <SequencePicker list={list} known={known} onSearch={onSearchSequences} onClose={() => setPickingId(null)}
                    onPick={(sq) => {
                      onUpdateMeta(list.id, { targetSequence: sq.name, targetSequenceId: sq.id, targetSequenceOwner: sq.owner || undefined, targetSequenceCreatedAt: sq.createdAt || undefined, campaign: sq.name });
                      setPickingId(null); setComparingId(list.id);
                    }} />
                )}
                {comparingId === list.id && comparing && compared && (
                  <ComparePanel list={comparing} compared={compared.rows} extras={compared.extras}
                    onRecheck={onCheckLeads ? (keys) => onCheckLeads(keys, `list "${list.name}" vs ${list.targetSequence}`, true) : undefined}
                    recheckBusy={checkBusy}
                    onNote={onUpdateMeta ? (rowKey, note) => {
                      const next = { ...(list.rowNotes ?? {}) };
                      if (note.trim()) next[rowKey] = note.trim(); else delete next[rowKey];
                      onUpdateMeta(list.id, { rowNotes: next });
                    } : undefined} />
                )}
                {editing && onUpdateMeta && (
                  <div aria-label="Campaign settings" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginTop: 10, fontSize: 12.5 }}>
                    <label>Campaign <input className="field" aria-label="Campaign" defaultValue={list.campaign || ""} onBlur={(e) => onUpdateMeta(list.id, { campaign: e.target.value.trim() || undefined })} style={{ width: 200 }} /></label>
                    <label>Tags <input className="field" aria-label="Tags" placeholder="comma, separated" defaultValue={(list.tags ?? []).join(", ")} onBlur={(e) => onUpdateMeta(list.id, { tags: parseTags(e.target.value) })} style={{ width: 220 }} /></label>
                    <label>Cycle after{" "}
                      <select className="field" aria-label="Cycle after" value={list.cycleDays ?? ""} onChange={(e) => onUpdateMeta(list.id, { cycleDays: e.target.value ? Number(e.target.value) : null })}>
                        <option value="">No cycle</option>
                        {CYCLE_CHOICES.map((n) => <option key={n} value={n}>{n} days</option>)}
                      </select>
                    </label>
                  </div>
                )}
                {expanded && list.rows.some((r) => isActiveRow(list, r)) && (() => {
                  const active = list.rows.filter((r) => isActiveRow(list, r)).length;
                  return (
                    <label style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 10, fontSize: 12.5 }}>
                      {active} active in an Apollo sequence:
                      <select className="field" aria-label={`Active in a sequence in ${list.name}`} value={list.includeActive ? "include" : "leave"}
                        disabled={!onUpdateMeta}
                        onChange={(e) => onUpdateMeta?.(list.id, { includeActive: e.target.value === "include" })}>
                        <option value="leave">Keep on the list, leave out of the download</option>
                        <option value="include">Include them in the download</option>
                      </select>
                      {!list.includeActive && <span className="muted">(tick "Include" on a row to let one through)</span>}
                    </label>
                  );
                })()}
                {expanded && (() => {
                  const n = list.rows.filter((r) => sentElsewhere(list, r)).length;
                  if (!n) return null;
                  return (
                    <label style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 10, fontSize: 12.5 }}>
                      {n} already sent to Apollo from another list:
                      <select className="field" aria-label={`Sent from another list in ${list.name}`} value={list.includeSent ? "include" : "leave"}
                        disabled={!onUpdateMeta}
                        onChange={(e) => onUpdateMeta?.(list.id, { includeSent: e.target.value === "include" })}>
                        <option value="leave">Keep on the list, leave out of the download</option>
                        <option value="include">Include them in the download</option>
                      </select>
                    </label>
                  );
                })()}
                {expanded && list.rows.length > 0 && (
                  <label style={{ display: "inline-flex", gap: 6, alignItems: "center", marginTop: 10, fontSize: 12.5 }}>
                    <input type="checkbox" aria-label={`Ready for a sequence only in ${list.name}`} checked={readyOnly.has(list.id)} onChange={() => toggleReady(list.id)} />
                    Ready for a sequence only <span className="muted">(ended without a conversation, no sequence, or not in Apollo; the download follows this)</span>
                  </label>
                )}
                {expanded && (
                  <div style={{ marginTop: 12, border: "1px solid var(--border)", borderRadius: 10, overflow: "auto", maxHeight: 340 }}>
                    {list.rows.length === 0 ? (
                      <div style={{ padding: 20, textAlign: "center", color: "var(--muted)", fontSize: 12.5 }}>
                        No leads in this list yet — select leads in Scanner and use "+ Add to list."
                      </div>
                    ) : (
                      <table style={{ width: "100%" }}>
                        <thead>
                          <tr style={{ background: "var(--surface-sunken)" }}>
                            <th style={{ textAlign: "left", padding: "8px 12px", fontSize: 11 }}>Company</th>
                            <th style={{ textAlign: "left", padding: "8px 12px", fontSize: 11 }}>Contact</th>
                            <th style={{ textAlign: "left", padding: "8px 12px", fontSize: 11 }}>Product line</th>
                            <th style={{ textAlign: "left", padding: "8px 12px", fontSize: 11 }}>Tier</th>
                            <th style={{ textAlign: "left", padding: "8px 12px", fontSize: 11 }}>Apollo</th>
                            <th style={{ textAlign: "left", padding: "8px 12px", fontSize: 11 }}>Sequence</th>
                            <th style={{ textAlign: "left", padding: "8px 12px", fontSize: 11 }}>Note</th>
                            <th style={{ textAlign: "left", padding: "8px 12px", fontSize: 11 }} title="Other live campaign lists this lead is on">Also on</th>
                            <th></th>
                          </tr>
                        </thead>
                        <tbody>
                          {shownRows(list).map((r) => {
                            const s = standings.get(list.id)?.get(r.__rowKey);
                            const sm = !s ? null : s.status === "notStored" ? NOT_STORED : STATUS_META[s.status];
                            // A CSP row has no product line or tier — it carries a
                            // priority band and a score instead. Render whichever it has.
                            const catMeta = r.__category ? CATEGORY_META[r.__category] : null;
                            const tierMeta = r.__tier ? (TIER_LABEL[r.__tier] || TIER_LABEL.mention) : null;
                            return (
                              <tr key={r.__rowKey} style={{ borderTop: "1px solid var(--border)" }}>
                                <td style={{ padding: "7px 12px", fontSize: 12.5 }}>{r["Company Name"] || "—"}</td>
                                <td style={{ padding: "7px 12px", fontSize: 12.5 }}>{`${r["First Name"]} ${r["Last Name"]}`.trim() || "—"}</td>
                                <td style={{ padding: "7px 12px" }}>
                                  {catMeta ? (
                                    <span style={{ fontSize: 10.5, fontWeight: 700, color: catMeta.color, background: catMeta.bg, borderRadius: 999, padding: "2px 9px", whiteSpace: "nowrap" }}>
                                      {catMeta.label}
                                    </span>
                                  ) : r.__band ? (
                                    <span style={{ fontSize: 10.5, fontWeight: 700, color: "var(--muted)", background: "var(--surface-sunken)", borderRadius: 999, padding: "2px 9px", whiteSpace: "nowrap" }}>
                                      {r.__band}
                                    </span>
                                  ) : <span style={{ color: "var(--muted)" }}>—</span>}
                                </td>
                                <td style={{ padding: "7px 12px" }}>
                                  {tierMeta ? (
                                    <span style={{ fontSize: 10.5, fontWeight: 700, color: tierMeta.color, background: tierMeta.bg, borderRadius: 999, padding: "2px 9px", whiteSpace: "nowrap" }}>
                                      {tierMeta.label}
                                    </span>
                                  ) : r.__score != null ? (
                                    <span style={{ fontSize: 11, fontWeight: 700, fontVariantNumeric: "tabular-nums" }} title="CSP score">{r.__score}</span>
                                  ) : <span style={{ color: "var(--muted)" }}>—</span>}
                                </td>
                                <td style={{ padding: "7px 12px" }} data-apollo={s?.status}>
                                  {sm && <span title={sm.hint} style={{ fontSize: 10.5, fontWeight: 700, color: sm.color, background: sm.bg, borderRadius: 999, padding: "2px 9px", whiteSpace: "nowrap" }}>{sm.short}</span>}
                                  {list.sentAt?.[r.__rowKey] && <div className="muted" data-sent-row style={{ fontSize: 11, marginTop: 3 }}>Sent {new Date(list.sentAt[r.__rowKey]).toLocaleDateString([], { month: "short", day: "numeric" })}</div>}
                                  {(() => { const o = !list.sentAt?.[r.__rowKey] ? sentElsewhere(list, r) : null; return o ? <div className="muted" style={{ fontSize: 11, marginTop: 3 }} title={o.sequence ? `For ${o.sequence}` : undefined}>Sent from “{o.listName}” {new Date(o.at).toLocaleDateString([], { month: "short", day: "numeric" })}</div> : null; })()}
                                  {((s?.status === "active" && !list.includeActive) || (!list.includeSent && !!sentElsewhere(list, r))) && (
                                    <label style={{ display: "flex", gap: 4, alignItems: "center", marginTop: 4, fontSize: 11, whiteSpace: "nowrap" }}
                                      title="Left out of the download (active in a sequence, or sent from another list) unless ticked">
                                      <input type="checkbox" aria-label={`Include ${r["Company Name"]} in the download`} disabled={!onUpdateMeta}
                                        checked={(list.includeRowKeys ?? []).includes(r.__rowKey)} onChange={() => toggleRowOverride(list, r.__rowKey)} />
                                      {(list.includeRowKeys ?? []).includes(r.__rowKey) ? "In download" : "Include"}
                                    </label>
                                  )}
                                </td>
                                <td style={{ padding: "7px 12px", fontSize: 11.5 }}>
                                  {s?.seq ? (
                                    <>
                                      <div>{s.seq.name}</div>
                                      <div className="muted">{s.seq.active ? "active" : "ended"}{s.seq.step != null ? ` · step ${s.seq.step}${s.seq.steps ? ` of ${s.seq.steps}` : ""}` : ""}{s.seq.reason ? ` · ${s.seq.reason}` : ""}</div>
                                    </>
                                  ) : <span style={{ color: "var(--muted)" }}>—</span>}
                                </td>
                                <td style={{ padding: "7px 12px", fontSize: 12, maxWidth: 320 }}>
                                  <div style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }} title={String(r.Notes || "")}>{stripSnippetPrefix(String(r.Notes || "")) || "—"}</div>
                                </td>
                                <td style={{ padding: "7px 12px", fontSize: 11.5 }}>
                                  {(membership.get(r.__rowKey) ?? []).filter((x) => x.id !== list.id).map((x) => <div key={x.id} style={{ color: "#9A5B22" }}>⚠ {x.name}</div>)}
                                </td>
                                <td style={{ padding: "7px 12px", textAlign: "right" }}>
                                  <button onClick={() => onRemoveRow(list.id, r.__rowKey)} title="Remove from this list" style={{ border: "none", background: "none", color: "#B5443B", cursor: "pointer" }}>✕</button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </div>
            );
          })}
            </div>
            )}
          </section>
          );
          })}
        </div>
      )}
      {/* 12/11, per Jack: "add a trash icon at the bottom right corner".
          A drop target, not a button — drag a list onto it to delete it.
          It only appears while something is being dragged, so it can never
          be hit by accident, and it still confirms first. */}
      {dragId && (
        <div aria-label="Drop here to delete"
          onDragOver={(e) => { e.preventDefault(); setOverFolder(TRASH); }}
          onDragLeave={() => setOverFolder((c) => (c === TRASH ? null : c))}
          onDrop={(e) => { e.preventDefault(); dropOn(TRASH); }}
          title="Drop a list here to delete it"
          style={{
            position: "fixed", right: 24, bottom: 24, width: 72, height: 72, borderRadius: 16,
            display: "flex", alignItems: "center", justifyContent: "center", fontSize: 30, zIndex: 60,
            border: `2px dashed ${overFolder === TRASH ? "#B5443B" : "var(--border-strong, #c4d2d6)"}`,
            background: overFolder === TRASH ? "#FBEAE8" : "var(--surface)",
            boxShadow: "0 2px 10px rgba(0,0,0,0.08)",
          }}>🗑</div>
      )}
    </div>
  );
}

/** "12 ready for a sequence · 3 active · 2 had a conversation · 4 not checked" */
function ApolloSummary({ rows, st }: { rows: ListedLeadRow[]; st?: Map<string, RowStanding> }) {
  const n = new Map<Status | "notStored", number>();
  for (const r of rows) { const s = st?.get(r.__rowKey)?.status; if (s) n.set(s, (n.get(s) || 0) + 1); }
  const ready = [...NEEDS].reduce((a, k) => a + (n.get(k) || 0), 0);
  const parts: string[] = [];
  if (ready) parts.push(`${ready} ready for a sequence`);
  for (const k of STATUS_ORDER) if (!NEEDS.has(k) && n.get(k)) parts.push(`${n.get(k)} ${STATUS_META[k].short.toLowerCase()}`);
  // 12/11: "not in All leads" on its own is not an Apollo standing, it is the
  // absence of one — and with the look-up buttons gone from this page there is
  // nothing to do about it here. Printing it on every card was the leftover
  // noise Jack meant by "re fix the ui to make it cleaner". It still shows
  // beside a real standing, where it says what the rest of the list is.
  const real = parts.length;
  if (n.get("notStored") && real) parts.push(`${n.get("notStored")} not in All leads`);
  if (!real) return null;
  return <div aria-label="Apollo summary" style={{ fontSize: 11.5, marginTop: 2 }}><b style={{ color: "#0E7A72" }}>Apollo:</b> {parts.join(" · ")}</div>;
}
