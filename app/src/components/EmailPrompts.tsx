// Archive → Prompts. One file per sequence, read top to bottom as the
// touchpoint process: each step, its A/B variants, what is live in Apollo,
// what it replaced, and the drafts being written for that step.
//
// Per Jack (2026-12-03): "each sequence should have its saved and drafts
// for different prompts to use both for user and system for different steps
// in the touchpoint process for sequence steps while also having tags for
// product areas", "a/b also for steps", and "i can save drafts for that
// sequence and tag its product lines and areas".
//
// NOTHING HERE WRITES TO APOLLO. Per Jack: "do not edit anything in apollo
// at all ever / unless i say so / we are only to update the prompts tab
// here with what is currently in apollo." Sync reads Apollo and updates
// this tab; a draft written here is local and is never pushed.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  PROMPT_VERDICT_META, PROMPT_VERDICT_ORDER,
  deleteEmailPrompt, loadEmailPrompts, newEmailPrompt, saveEmailPrompt, saveEmailPrompts,
  type EmailPrompt, type PromptVerdict,
} from "../lib/emailPrompts";
import {
  promptFolders, runLabel, sequenceFiles, stepGroups, stepLabelFor, syncPromptsFromApollo,
  type SequenceFile, type PromptSlot, type StepGroup,
} from "../lib/promptHistory";
import {
  ALL_PROMPT_AREAS, PROMPT_LINE_ORDER, areaLabel, areasForLine, cleanTags,
  lineColors, lineFromSequenceName, lineLabel, type PromptLine,
} from "../lib/promptTags";
import { pullApolloPrompts } from "../lib/apolloPrompts";
import { confirmAction } from "../lib/confirmBox";

const show = (v: number | null | undefined, suffix = "") => (v == null ? "—" : `${v}${suffix}`);
const day = (s?: string | null) => (s ? new Date(s).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—");
const isDraftOf = (p: EmailPrompt) => (p.origin || (p.seedId ? "apollo" : "draft")) === "draft";

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  try {
    const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy"); ta.remove(); return ok;
  } catch { return false; }
}

interface SyncReport { added: number; replaced: number; retired: number; unchanged: number; sequences: number; failed: { name: string; reason: string }[] }

export default function EmailPrompts() {
  const [prompts, setPrompts] = useState<EmailPrompt[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [q, setQ] = useState("");
  const [lineFilter, setLineFilter] = useState<PromptLine | "">("");
  const [areaFilter, setAreaFilter] = useState("");
  const [editing, setEditing] = useState<EmailPrompt | null>(null);
  const [openFile, setOpenFile] = useState("");
  const [openFolder, setOpenFolder] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [report, setReport] = useState<SyncReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => { loadEmailPrompts().then((p) => { setPrompts(p); setLoaded(true); }).catch(() => setLoaded(true)); }, []);

  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (p: EmailPrompt) => {
      if (!showArchived && p.archivedAt) return false;
      if (lineFilter && (p.line || "general") !== lineFilter) return false;
      if (areaFilter && !(p.areas || []).includes(areaFilter)) return false;
      if (!t) return true;
      return [p.title, p.subject, p.systemPrompt, p.userPrompt, p.notes, p.step, ...(p.tags || [])]
        .join(" ").toLowerCase().includes(t);
    };
  }, [q, lineFilter, areaFilter, showArchived]);

  const files = useMemo(() => {
    const all = sequenceFiles(prompts);
    return all
      .map((f) => ({
        ...f,
        slots: f.slots
          .map((s) => ({ ...s, past: s.past.filter(matches), drafts: s.drafts.filter(matches), active: s.active && matches(s.active) ? s.active : null }))
          .filter((s) => s.active || s.past.length || s.drafts.length),
        drafts: f.drafts.filter(matches),
      }))
      .filter((f) => f.slots.length || f.drafts.length);
  }, [prompts, matches]);
  const folders = useMemo(() => promptFolders(files), [files]);
  const folderNames = useMemo(
    () => [...new Set([...prompts.map((p) => p.folder || "").filter(Boolean), ...PROMPT_LINE_ORDER.map(lineLabel)])].sort(),
    [prompts],
  );
  const archivedCount = useMemo(() => prompts.filter((p) => p.archivedAt).length, [prompts]);

  const sequences = useMemo(() => [...new Set(prompts.map((p) => p.sequence).filter(Boolean))].sort(), [prompts]);
  // Only areas actually in use, each with its count — an empty option is
  // noise, and the count says whether a filter is worth clicking.
  const areaCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of prompts) for (const a of p.areas || []) m.set(a, (m.get(a) ?? 0) + 1);
    return m;
  }, [prompts]);

  async function runSync() {
    setSyncing(true); setError(""); setReport(null);
    try {
      const pull = await pullApolloPrompts();
      const r = syncPromptsFromApollo(prompts, pull.prompts, pull.sequences.map((s) => s.name));
      if (r.changed.length) await saveEmailPrompts(r.changed);
      setPrompts(r.prompts);
      setReport({ added: r.added.length, replaced: r.replaced.length, retired: r.retired.length, unchanged: r.unchanged, sequences: pull.sequences.length, failed: pull.failed });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally { setSyncing(false); }
  }

  async function save(p: EmailPrompt) {
    const next: EmailPrompt = {
      ...p,
      title: p.title.trim() || p.subject.trim() || `${p.step || "Draft"} — ${p.sequence || "no sequence"}`,
      origin: p.origin || "draft",
      areas: (p.areas || []).filter((a) => areasForLine(p.line || "general").some((x) => x.key === a)),
      tags: cleanTags(p.tags || []),
      updatedAt: new Date().toISOString(),
    };
    await saveEmailPrompt(next);
    setPrompts((ps) => [...ps.filter((x) => x.id !== next.id), next]);
    setEditing(null); setOpenFile(next.sequence.toLowerCase());
  }
  /** Archive keeps the prompt and everything about it — it only moves out
   *  of the way. Per Jack: "can archvie them or leave them present". */
  async function setArchived(list: EmailPrompt[], on: boolean) {
    const at = on ? new Date().toISOString() : null;
    const next = list.map((p) => ({ ...p, archivedAt: at, updatedAt: new Date().toISOString() }));
    await saveEmailPrompts(next);
    const byId = new Map(next.map((p) => [p.id, p]));
    setPrompts((ps) => ps.map((p) => byId.get(p.id) ?? p));
  }
  async function moveToFolder(list: EmailPrompt[], folder: string) {
    const name = folder.trim();
    if (!name) return;
    const next = list.map((p) => ({ ...p, folder: name, updatedAt: new Date().toISOString() }));
    await saveEmailPrompts(next);
    const byId = new Map(next.map((p) => [p.id, p]));
    setPrompts((ps) => ps.map((p) => byId.get(p.id) ?? p));
  }
  const promptsOfFile = (f: SequenceFile) => prompts.filter((p) => p.sequence.toLowerCase() === f.sequence.toLowerCase());

  async function remove(p: EmailPrompt) {
    if (!(await confirmAction(`Delete "${p.title}"? This removes it from the history here. Apollo is not touched.`))) return;
    await deleteEmailPrompt(p);
    setPrompts((ps) => ps.filter((x) => x.id !== p.id));
  }

  /** A new draft for a specific sequence, and optionally a specific step
   *  and A/B variant — pre-filled so nothing has to be typed in by hand. */
  const draftFor = (sequence: string, base = "", variant = "", from?: EmailPrompt) => setEditing(newEmailPrompt({
    sequence, step: stepLabelFor(base, variant), origin: "draft",
    line: from?.line ?? lineFromSequenceName(sequence),
    areas: from?.areas ? [...from.areas] : [],
    tags: from?.tags ? [...from.tags] : [],
    title: from ? `${from.title} (draft)` : "",
    subject: from?.subject ?? "", systemPrompt: from?.systemPrompt ?? "", userPrompt: from?.userPrompt ?? "",
  }));

  return (
    <div>
      <div className="page-head">
        <div>
          <h2 className="page-title">Prompts</h2>
          <div className="page-sub">
            One file per sequence, read as the touchpoint process: each step and its A/B variants, what is live in Apollo, what it replaced, and your drafts.
          </div>
        </div>
        <button className="btn btn-primary" onClick={runSync} disabled={syncing}>
          {syncing ? "Reading Apollo…" : "↻ Sync from Apollo"}
        </button>
      </div>

      <div className="panel" style={{ padding: "10px 14px", marginBottom: 12, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <input className="field" placeholder="Search prompts, subjects, steps, tags…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 200, maxWidth: 320 }} />
        <select className="field" aria-label="Product line" value={lineFilter} onChange={(e) => { setLineFilter(e.target.value as PromptLine | ""); setAreaFilter(""); }}>
          <option value="">Product line: any</option>
          {PROMPT_LINE_ORDER.map((l) => <option key={l} value={l}>{lineLabel(l)}</option>)}
        </select>
        <select className="field" aria-label="Area" value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)}>
          <option value="">Area: any</option>
          {ALL_PROMPT_AREAS.filter((a) => (!lineFilter || a.line === lineFilter) && areaCounts.get(a.key)).map((a) => (
            <option key={a.key} value={a.key}>{a.label} ({areaCounts.get(a.key)})</option>
          ))}
        </select>
        {(q.trim() || lineFilter || areaFilter) && <button className="btn btn-ghost btn-sm" onClick={() => { setQ(""); setLineFilter(""); setAreaFilter(""); }}>Clear</button>}
        {archivedCount > 0 && (
          <label style={{ display: "inline-flex", gap: 5, alignItems: "center", fontSize: 12 }}>
            <input type="checkbox" aria-label="Show archived" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
            Show archived ({archivedCount})
          </label>
        )}
        <span className="muted" style={{ fontSize: 11.5, marginLeft: "auto" }}>Reads Apollo only. Nothing here is ever written back to Apollo.</span>
      </div>

      {error && <div className="panel status-pill danger" style={{ padding: 12, marginBottom: 12 }}>Could not read Apollo: {error}</div>}
      {report && (
        <div className="panel" style={{ padding: 12, marginBottom: 12 }}>
          <strong>Read {report.sequences} sequence{report.sequences === 1 ? "" : "s"} in Apollo.</strong>{" "}
          {report.replaced > 0 && <>{report.replaced} prompt{report.replaced === 1 ? " had" : "s had"} been reworded — the old wording is kept, dated. </>}
          {report.added > 0 && <>{report.added} new. </>}
          {report.retired > 0 && <>{report.retired} no longer in its sequence. </>}
          {report.unchanged > 0 && <>{report.unchanged} unchanged. </>}
          {report.replaced === 0 && report.added === 0 && report.retired === 0 && <>Nothing has changed since the last sync.</>}
          {report.failed.length > 0 && (
            <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
              Could not read {report.failed.length}: {report.failed.map((f) => `${f.name} (${f.reason})`).join("; ")}. Their prompts are left exactly as they were.
            </div>
          )}
        </div>
      )}

      {loaded && files.length === 0 && (
        <div className="calm-state">
          <div className="calm-title">{prompts.length ? "Nothing matches those filters" : "No prompts on file yet"}</div>
          <div className="calm-body">{prompts.length ? "Clear the filters to see every sequence." : "Press Sync from Apollo to read every sequence's email prompts."}</div>
        </div>
      )}

      {folders.map((folder) => {
        const isOpen = openFolder === folder.name.toLowerCase();
        return (
          <div key={folder.name} className="panel" style={{ marginBottom: 10, opacity: folder.archived ? 0.72 : 1 }}>
            <button
              onClick={() => setOpenFolder(isOpen ? "" : folder.name.toLowerCase())}
              aria-expanded={isOpen} data-folder={folder.name}
              style={{ all: "unset", cursor: "pointer", display: "flex", gap: 10, alignItems: "center", width: "100%", padding: "12px 14px", boxSizing: "border-box" }}
            >
              <span style={{ fontSize: 14, width: 14 }}>{isOpen ? "▾" : "▸"}</span>
              <span style={{ fontSize: 15 }}>{isOpen ? "📂" : "📁"}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="strong" style={{ fontSize: 15 }}>{folder.name}</span>
                <span className="muted" style={{ fontSize: 11.5, display: "block" }}>
                  {folder.files.length} sequence{folder.files.length === 1 ? "" : "s"} · {folder.activeCount} live in Apollo · {folder.draftCount} draft{folder.draftCount === 1 ? "" : "s"}
                </span>
              </span>
              {folder.archived && <span className="status-pill neutral">Archived</span>}
            </button>
            {isOpen && (
              <div style={{ padding: "0 14px 12px", borderTop: "1px solid var(--border)" }}>
                {folder.files.map((f) => (
                  <SequenceFileCard
                    key={f.sequence} file={f}
                    open={openFile === f.sequence.toLowerCase()}
                    onToggle={() => setOpenFile(openFile === f.sequence.toLowerCase() ? "" : f.sequence.toLowerCase())}
                    onEdit={setEditing} onDraft={draftFor} onDelete={remove}
                    folderNames={folderNames}
                    onMoveFolder={(name) => moveToFolder(promptsOfFile(f), name)}
                    onArchiveFile={(on) => setArchived(promptsOfFile(f), on)}
                    onArchivePrompt={(p, on) => setArchived([p], on)}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}

      {editing && (
        <PromptEditor
          prompt={editing} isNew={!prompts.some((x) => x.id === editing.id)}
          sequences={sequences} onCancel={() => setEditing(null)} onSave={save}
        />
      )}
    </div>
  );
}

// --------------------------------------------------------- one sequence file

function SequenceFileCard({ file, open, onToggle, onEdit, onDraft, onDelete, folderNames, onMoveFolder, onArchiveFile, onArchivePrompt }: {
  file: SequenceFile; open: boolean; onToggle: () => void;
  onEdit: (p: EmailPrompt) => void;
  onDraft: (sequence: string, base?: string, variant?: string, from?: EmailPrompt) => void;
  onDelete: (p: EmailPrompt) => void;
  folderNames: string[];
  onMoveFolder: (name: string) => void;
  onArchiveFile: (on: boolean) => void;
  onArchivePrompt: (p: EmailPrompt, on: boolean) => void;
}) {
  const groups = useMemo(() => stepGroups(file), [file]);
  // Per Jack (2026-12-03): "click on sequence to see its current and past
  // email prompts per steps but also have a tab view in that look for
  // drafts we save as potenial new prompts or just ideas". Drafts are a
  // TAB, not rows mixed in among the live steps.
  const [tab, setTab] = useState<"steps" | "drafts">("steps");
  const [tagFilter, setTagFilter] = useState("");
  const allDrafts = useMemo(
    () => [...file.slots.flatMap((sl) => sl.drafts), ...file.drafts]
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))),
    [file],
  );
  const draftTags = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of allDrafts) for (const t of d.tags || []) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [allDrafts]);
  const shownDrafts = tagFilter ? allDrafts.filter((d) => (d.tags || []).includes(tagFilter)) : allDrafts;
  // A sequence last confirmed live a while ago may simply have been renamed
  // or deleted in Apollo. Say when it was last seen rather than guess.
  const stale = file.lastSeenAt ? Date.now() - Date.parse(file.lastSeenAt) > 21 * 86_400_000 : false;
  const line = file.slots.find((s) => s.active)?.active?.line ?? lineFromSequenceName(file.sequence);
  const c = lineColors(line);

  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 10, marginTop: 10, background: "var(--surface)" }}>
      <button
        onClick={onToggle} aria-expanded={open} data-sequence={file.sequence}
        style={{ all: "unset", cursor: "pointer", display: "flex", gap: 12, alignItems: "center", width: "100%", padding: "10px 12px", boxSizing: "border-box" }}
      >
        <span style={{ fontSize: 13, width: 12 }}>{open ? "▾" : "▸"}</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="strong" style={{ fontSize: 14.5 }}>{file.sequence}</span>
          <span className="muted" style={{ fontSize: 11.5, display: "block" }}>
            {groups.length} step{groups.length === 1 ? "" : "s"} · {file.activeCount} live in Apollo · {file.pastCount} used before · {file.draftCount} draft{file.draftCount === 1 ? "" : "s"}
            {file.lastSeenAt && <> · last seen in Apollo {day(file.lastSeenAt)}</>}
          </span>
        </span>
        <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 999, color: c.color, background: c.bg }}>{lineLabel(line)}</span>
        {file.archived && <span className="status-pill neutral">Archived</span>}
        {stale && <span className="status-pill warning" title="No sync has found this sequence in Apollo recently. It may have been renamed or deleted there.">Not seen lately</span>}
      </button>

      {open && (
        <div style={{ padding: "10px 12px 12px", borderTop: "1px solid var(--border)" }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
            <label style={{ fontSize: 12, display: "inline-flex", gap: 5, alignItems: "center" }}>
              Folder
              <input
                className="field" aria-label={`Folder for ${file.sequence}`} list="prompt-folders"
                defaultValue={file.folder} style={{ width: 190, padding: "3px 7px", fontSize: 12 }}
                onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== file.folder) onMoveFolder(v); }}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
              />
            </label>
            <datalist id="prompt-folders">{folderNames.map((n) => <option key={n} value={n} />)}</datalist>
            <button className="btn btn-ghost btn-sm" onClick={() => onArchiveFile(!file.archived)}>
              {file.archived ? "Unarchive sequence" : "Archive sequence"}
            </button>
            <span className="muted" style={{ fontSize: 11.5 }}>
              Type any name to make a folder — a practice area works as well as a product line. Archiving keeps everything, just out of the way.
            </span>
          </div>
          <div className="seg" role="group" aria-label="Sequence view" style={{ marginBottom: 10 }}>
            <button className={`seg-btn${tab === "steps" ? " active" : ""}`} onClick={() => setTab("steps")}>
              Steps ({groups.length})
            </button>
            <button className={`seg-btn${tab === "drafts" ? " active" : ""}`} onClick={() => setTab("drafts")}>
              Drafts ({allDrafts.length})
            </button>
          </div>

          {tab === "steps" && (
            <>
              {groups.map((g) => (
                <StepCard key={g.base} group={g} sequence={file.sequence} onEdit={onEdit} onDraft={onDraft} onDelete={onDelete} onArchive={onArchivePrompt} />
              ))}
              {!groups.length && <div className="muted" style={{ fontSize: 12.5 }}>No steps on file for this sequence yet. Sync from Apollo to read them.</div>}
            </>
          )}

          {tab === "drafts" && (
            <div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
                <button className="btn btn-secondary btn-sm" onClick={() => onDraft(file.sequence)}>+ New draft</button>
                <span className="muted" style={{ fontSize: 11.5 }}>
                  Potential new prompts and ideas. Tag them however you like. Nothing here is ever pushed to Apollo.
                </span>
              </div>

              {draftTags.length > 0 && (
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginBottom: 8 }}>
                  <button className={`chip-btn${tagFilter ? "" : " active"}`} onClick={() => setTagFilter("")}>All ({allDrafts.length})</button>
                  {draftTags.map(([t, n]) => (
                    <button key={t} className={`chip-btn${tagFilter === t ? " active" : ""}`} onClick={() => setTagFilter(tagFilter === t ? "" : t)}>
                      {t} ({n})
                    </button>
                  ))}
                </div>
              )}

              {shownDrafts.map((d) => (
                <div key={d.id}>
                  <div className="muted" style={{ fontSize: 11, marginBottom: 2 }}>
                    {d.step?.trim() ? `For ${d.step}` : "Idea — not tied to a step"}
                  </div>
                  <PromptRow p={d} onEdit={onEdit} onDraft={(from) => onDraft(file.sequence, "", "", from)} onDelete={onDelete} onArchive={onArchivePrompt} />
                </div>
              ))}
              {!shownDrafts.length && (
                <div className="muted" style={{ fontSize: 12.5, padding: "6px 2px" }}>
                  {allDrafts.length ? `No drafts tagged "${tagFilter}".` : "No drafts yet. Press + New draft, or open a step and draft from what is live there."}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------- one step, with variants

function StepCard({ group, sequence, onEdit, onDraft, onDelete, onArchive }: {
  group: StepGroup; sequence: string;
  onEdit: (p: EmailPrompt) => void;
  onDraft: (sequence: string, base?: string, variant?: string, from?: EmailPrompt) => void;
  onDelete: (p: EmailPrompt) => void;
  onArchive: (p: EmailPrompt, on: boolean) => void;
}) {
  const ab = group.variants.length > 1 || group.variants.some((v) => v.variant);
  // The next free letter, so "+ Draft as variant C" never collides.
  const nextVariant = ab ? String.fromCharCode(65 + group.variants.length) : "";

  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 10, marginBottom: 10 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "8px 10px", background: "var(--surface-sunken)", borderRadius: "10px 10px 0 0" }}>
        <span className="strong" style={{ fontSize: 13 }}>{group.base}</span>
        {ab && <span className="status-pill info" title="Apollo runs these as an A/B test on one step">A/B · {group.variants.length} variants</span>}
        <span className="muted" style={{ fontSize: 11.5 }}>
          {group.activeCount} live{group.draftCount ? ` · ${group.draftCount} draft${group.draftCount === 1 ? "" : "s"}` : ""}
        </span>
        <button
          className="btn btn-ghost btn-sm" style={{ marginLeft: "auto" }}
          onClick={() => onDraft(sequence, group.base, nextVariant)}
        >
          {ab ? `+ Draft as variant ${nextVariant}` : "+ Draft for this step"}
        </button>
      </div>

      <div style={{ padding: "8px 10px" }}>
        {group.variants.map(({ variant, slot }) => (
          <VariantBlock
            key={slot.key} variant={variant} slot={slot} sequence={sequence} base={group.base}
            onEdit={onEdit} onDraft={onDraft} onDelete={onDelete} onArchive={onArchive}
          />
        ))}
      </div>
    </div>
  );
}

function VariantBlock({ variant, slot, sequence, base, onEdit, onDraft, onDelete, onArchive }: {
  variant: string; slot: PromptSlot; sequence: string; base: string;
  onEdit: (p: EmailPrompt) => void;
  onDraft: (sequence: string, base?: string, variant?: string, from?: EmailPrompt) => void;
  onDelete: (p: EmailPrompt) => void;
  onArchive: (p: EmailPrompt, on: boolean) => void;
}) {
  return (
    <div style={{ marginBottom: 10 }}>
      {variant && (
        <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".05em", color: "var(--muted)", marginBottom: 4 }}>
          Variant {variant}
        </div>
      )}
      {slot.active
        ? <PromptRow p={slot.active} onEdit={onEdit} onDraft={(from) => onDraft(sequence, base, variant, from)} onDelete={onDelete} onArchive={onArchive} />
        : <div className="muted" style={{ fontSize: 12, padding: "4px 2px" }}>Nothing live in Apollo for this one.</div>}

      {slot.past.length > 0 && (
        <details style={{ marginTop: 4 }}>
          <summary style={{ cursor: "pointer", fontSize: 11.5, color: "var(--muted)" }}>
            Used before ({slot.past.length})
          </summary>
          <div style={{ marginTop: 4 }}>
            {slot.past.map((p) => <PromptRow key={p.id} p={p} onEdit={onEdit} onDraft={(from) => onDraft(sequence, base, variant, from)} onDelete={onDelete} onArchive={onArchive} />)}
          </div>
        </details>
      )}

      {slot.drafts.length > 0 && (
        <div className="muted" style={{ fontSize: 11, marginTop: 3 }}>
          {slot.drafts.length} draft{slot.drafts.length === 1 ? "" : "s"} for this one — see the Drafts tab.
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------- one prompt

function TagChips({ p }: { p: EmailPrompt }) {
  const areas = p.areas || [], tags = p.tags || [];
  if (!areas.length && !tags.length) return null;
  return (
    <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
      {areas.map((a) => (
        <span key={a} style={{ fontSize: 10.5, fontWeight: 600, padding: "1px 6px", borderRadius: 999, background: "var(--accent-soft, var(--surface-sunken))", color: "var(--accent)" }}>{areaLabel(a)}</span>
      ))}
      {tags.map((t) => (
        <span key={t} style={{ fontSize: 10.5, padding: "1px 6px", borderRadius: 999, border: "1px solid var(--border)", color: "var(--muted)" }}>{t}</span>
      ))}
    </span>
  );
}

function PromptRow({ p, onEdit, onDraft, onDelete, onArchive }: {
  p: EmailPrompt;
  onEdit: (p: EmailPrompt) => void;
  onDraft: (from: EmailPrompt) => void;
  onDelete: (p: EmailPrompt) => void;
  onArchive: (p: EmailPrompt, on: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState("");
  const draft = isDraftOf(p);
  async function doCopy(key: string, text: string) { if (await copy(text)) { setCopied(key); setTimeout(() => setCopied(""), 1200); } }

  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 8, marginBottom: 4, background: p.retiredAt ? "var(--surface-sunken)" : "var(--surface)" }}>
      <div
        onClick={() => setOpen(!open)}
        data-prompt-row={p.id} data-step={p.step || ""} data-state={draft ? "draft" : p.retiredAt ? "past" : "live"}
        style={{ cursor: "pointer", display: "flex", gap: 8, alignItems: "center", padding: "7px 9px", flexWrap: "wrap" }}
      >
        <span style={{ flex: 1, minWidth: 150 }}>
          <span className="strong" style={{ fontSize: 12.5 }}>{draft ? p.title || "Untitled draft" : p.subject ? `“${p.subject}”` : "No subject"}</span>
          <span className="muted" style={{ fontSize: 11, display: "block" }}>
            {p.systemPrompt ? "System + user prompt" : p.userPrompt ? "User prompt only" : "No prompt text"}
            {p.isLiteralBody && " · written out, not an AI prompt"}
          </span>
        </span>
        <TagChips p={p} />
        <span className="muted" style={{ fontSize: 11, whiteSpace: "nowrap" }}>
          {draft ? `Draft · saved ${day(p.updatedAt)}` : runLabel(p)}
        </span>
        <span className={`status-pill ${PROMPT_VERDICT_META[p.verdict].cls}`}>{PROMPT_VERDICT_META[p.verdict].label}</span>
        {p.archivedAt && <span className="status-pill neutral">Archived</span>}
        {p.apolloStatus === "to_be_reviewed" && <span className="status-pill warning" title="Apollo has not approved this touch yet">Not approved</span>}
      </div>

      {open && (
        <div style={{ padding: "0 9px 9px", whiteSpace: "normal" }}>
          {!draft && (
            <div className="muted" style={{ fontSize: 11.5, marginBottom: 8 }}>
              {p.retiredAt
                ? <>Ran from {day(p.firstSeenAt)} to {day(p.retiredAt)}.</>
                : <>Live since {day(p.firstSeenAt)}; last confirmed in Apollo {day(p.lastSeenAt)}.</>}
            </div>
          )}
          {(p.sent != null || p.openRate != null || p.replyRate != null || p.meetings != null) && (
            <div className="muted" style={{ fontSize: 11.5, marginBottom: 8 }}>
              Apollo totals for this step and variant: {show(p.sent)} delivered · {show(p.openRate, "%")} open · {show(p.replyRate, "%")} reply · {show(p.meetings)} meetings.
              {" "}<em>These are the slot's totals across every wording that has run in it, which is how Apollo counts them — not this version's own result.</em>
            </div>
          )}
          {([["Subject", p.subject], ["System prompt", p.systemPrompt], ["User prompt", p.userPrompt], ["Notes", p.notes]] as [string, string][])
            .filter(([, v]) => v).map(([label, v]) => (
            <div key={label} style={{ marginBottom: 8 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <strong style={{ fontSize: 12 }}>{label}</strong>
                {label !== "Notes" && <button className="btn btn-ghost btn-sm" onClick={() => doCopy(p.id + label, v)}>{copied === p.id + label ? "✓ Copied" : "Copy"}</button>}
              </div>
              <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 12.5, margin: "4px 0 0", background: "var(--surface-sunken)", padding: 8, borderRadius: 6, maxHeight: 280, overflowY: "auto" }}>{v}</pre>
            </div>
          ))}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button className="btn btn-ghost btn-sm" onClick={() => onDraft(p)}>Draft from this</button>
            <button className="btn btn-ghost btn-sm" onClick={() => onEdit(p)}>{draft ? "Edit" : "Add a note"}</button>
            <button className="btn btn-ghost btn-sm" aria-label={`${p.archivedAt ? "Unarchive" : "Archive"} ${p.title}`} onClick={() => onArchive(p, !p.archivedAt)}>{p.archivedAt ? "Unarchive" : "Archive"}</button>
            <button className="btn btn-ghost btn-sm" aria-label={`Delete ${p.title}`} onClick={() => onDelete(p)}>Delete</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ----------------------------------------------------------------- the editor

function PromptEditor({ prompt, sequences, onSave, onCancel, isNew }: {
  prompt: EmailPrompt; sequences: string[]; onSave: (p: EmailPrompt) => void; onCancel: () => void; isNew: boolean;
}) {
  const [p, setP] = useState<EmailPrompt>(prompt);
  const fromApollo = !isDraftOf(p);
  const line: PromptLine = p.line || "general";
  const set = (patch: Partial<EmailPrompt>) => setP((x) => ({ ...x, ...patch }));
  const field = (label: string, el: ReactNode) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12.5, fontWeight: 600 }}>{label}{el}</label>
  );
  const toggleArea = (key: string) => set({ areas: (p.areas || []).includes(key) ? (p.areas || []).filter((a) => a !== key) : [...(p.areas || []), key] });

  return (
    <div role="dialog" aria-modal="true" aria-label="Edit prompt" style={{ position: "fixed", inset: 0, background: "rgba(8,30,34,0.35)", zIndex: 1000, overflowY: "auto", padding: 20 }} onClick={onCancel}>
      <div className="panel" style={{ maxWidth: 820, margin: "4vh auto", padding: 20, display: "flex", flexDirection: "column", gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div className="panel-title">{isNew ? "New draft" : fromApollo ? "Prompt from Apollo" : "Edit draft"}</div>
        {fromApollo && (
          <div className="muted" style={{ fontSize: 12 }}>
            This is a copy of what Apollo has. Changing the wording here does not change Apollo — the next sync would record your edit as a different wording.
            To work up a variation, close this and press <strong>Draft from this</strong> instead.
          </div>
        )}
        {field("Name", <input className="field" aria-label="Name" value={p.title} placeholder="e.g. BC first touch, shorter open" onChange={(e) => set({ title: e.target.value })} />)}

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {field("Sequence", (
            <>
              <input className="field" aria-label="Sequence" list="prompt-seqs" value={p.sequence} placeholder="Pick or type" onChange={(e) => set({ sequence: e.target.value })} />
              <datalist id="prompt-seqs">{sequences.map((s) => <option key={s} value={s} />)}</datalist>
            </>
          ))}
          {field("Step in the sequence", <input className="field" aria-label="Step" value={p.step} placeholder="e.g. Step 2 auto email, variant A" onChange={(e) => set({ step: e.target.value })} />)}
        </div>

        {field("Product line", (
          <select className="field" aria-label="Product line" value={line} onChange={(e) => set({ line: e.target.value as PromptLine, areas: [] })}>
            {PROMPT_LINE_ORDER.map((l) => <option key={l} value={l}>{lineLabel(l)}</option>)}
          </select>
        ))}

        <div>
          <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Areas</div>
          {areasForLine(line).length === 0
            ? <div className="muted" style={{ fontSize: 12 }}>{lineLabel(line)} has no sub-areas in the scanner, so there is nothing to tag here. Use a tag below instead.</div>
            : (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {areasForLine(line).map((a) => (
                  <label key={a.key} title={a.hint} style={{ display: "inline-flex", gap: 5, alignItems: "center", fontSize: 12, fontWeight: 500, border: "1px solid var(--border)", borderRadius: 999, padding: "3px 9px", cursor: "pointer" }}>
                    <input type="checkbox" aria-label={a.label} checked={(p.areas || []).includes(a.key)} onChange={() => toggleArea(a.key)} />
                    {a.label}
                  </label>
                ))}
              </div>
            )}
          <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>The same areas the scanner grades a lead with, so prompts and leads line up.</div>
        </div>

        {field("Tags", <input className="field" aria-label="Tags" value={(p.tags || []).join(", ")} placeholder="cold open, renewal push — comma separated" onChange={(e) => set({ tags: e.target.value.split(",") })} onBlur={(e) => set({ tags: cleanTags(e.target.value) })} />)}

        {field("Subject", <input className="field" aria-label="Subject" value={p.subject} onChange={(e) => set({ subject: e.target.value })} />)}
        {field("System prompt", <textarea className="field" aria-label="System prompt" rows={7} value={p.systemPrompt} onChange={(e) => set({ systemPrompt: e.target.value })} />)}
        {field("User prompt", <textarea className="field" aria-label="User prompt" rows={7} value={p.userPrompt} onChange={(e) => set({ userPrompt: e.target.value })} />)}

        {field("Verdict", (
          <select className="field" aria-label="Verdict" value={p.verdict} onChange={(e) => set({ verdict: e.target.value as PromptVerdict })} style={{ maxWidth: 220 }}>
            {PROMPT_VERDICT_ORDER.map((v) => <option key={v} value={v}>{PROMPT_VERDICT_META[v].label}</option>)}
          </select>
        ))}
        {field("Notes: what worked, what didn't", <textarea className="field" aria-label="Notes" rows={3} value={p.notes} onChange={(e) => set({ notes: e.target.value })} />)}

        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button className="btn btn-secondary" onClick={onCancel}>Cancel</button>
          <button className="btn btn-primary" disabled={!p.subject.trim() && !p.userPrompt.trim() && !p.systemPrompt.trim()} onClick={() => onSave(p)}>Save</button>
        </div>
      </div>
    </div>
  );
}
