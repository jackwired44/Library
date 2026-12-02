// Archive → Prompts. One file per sequence, each holding what is live in
// Apollo right now, every wording it has replaced (dated at both ends), and
// any drafts written here.
//
// Per Jack (2026-12-02): "i want a file for each sequence where i can add
// draft prompts prompts that ghave been used whats activce etc", and "this
// is where i store my prompts and can see what is used when and for how
// long".
//
// NOTHING HERE WRITES TO APOLLO. Per Jack, verbatim: "do not edit anything
// in apollo at all ever / unless i say so / we are only to update the
// prompts tab here with what is currently in apollo." Sync reads Apollo and
// updates this tab; a draft written here is local and is never pushed.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  PROMPT_PRODUCT_AREAS, PROMPT_VERDICT_META, PROMPT_VERDICT_ORDER,
  deleteEmailPrompt, loadEmailPrompts, newEmailPrompt, saveEmailPrompt, saveEmailPrompts,
  type EmailPrompt, type PromptVerdict,
} from "../lib/emailPrompts";
import { runLabel, sequenceFiles, syncPromptsFromApollo, type SequenceFile, type PromptSlot } from "../lib/promptHistory";
import { pullApolloPrompts } from "../lib/apolloPrompts";
import { confirmAction } from "../lib/confirmBox";

const num = (v: string): number | null => (v.trim() === "" || isNaN(Number(v)) ? null : Number(v));
const show = (v: number | null | undefined, suffix = "") => (v == null ? "—" : `${v}${suffix}`);
const day = (s?: string | null) => (s ? new Date(s).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—");

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  try {
    const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy"); ta.remove(); return ok;
  } catch { return false; }
}

/** A fresh draft with the same wording, to work a variation up locally. */
function draftFrom(p: EmailPrompt): EmailPrompt {
  return newEmailPrompt({
    title: `${p.title} (draft)`, productArea: p.productArea, sequence: p.sequence, step: p.step,
    subject: p.subject, systemPrompt: p.systemPrompt, userPrompt: p.userPrompt, origin: "draft",
  });
}

interface SyncReport { added: number; replaced: number; retired: number; unchanged: number; sequences: number; failed: { name: string; reason: string }[] }

export default function EmailPrompts() {
  const [prompts, setPrompts] = useState<EmailPrompt[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<EmailPrompt | null>(null);
  const [openFile, setOpenFile] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [report, setReport] = useState<SyncReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => { loadEmailPrompts().then((p) => { setPrompts(p); setLoaded(true); }).catch(() => setLoaded(true)); }, []);

  const files = useMemo(() => {
    const all = sequenceFiles(prompts);
    const t = q.trim().toLowerCase();
    if (!t) return all;
    const hit = (p: EmailPrompt) => [p.title, p.subject, p.systemPrompt, p.userPrompt, p.notes, p.step].join(" ").toLowerCase().includes(t);
    return all
      .map((f) => ({
        ...f,
        slots: f.slots.filter((s) => (s.active && hit(s.active)) || s.past.some(hit)),
        drafts: f.drafts.filter(hit),
      }))
      .filter((f) => f.sequence.toLowerCase().includes(t) || f.slots.length || f.drafts.length);
  }, [prompts, q]);

  const sequences = useMemo(() => [...new Set(prompts.map((p) => p.sequence).filter(Boolean))].sort(), [prompts]);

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
    const next = { ...p, title: p.title.trim() || p.subject.trim() || "Untitled prompt", origin: p.origin || "draft", updatedAt: new Date().toISOString() };
    await saveEmailPrompt(next);
    setPrompts((ps) => [...ps.filter((x) => x.id !== next.id), next]);
    setEditing(null); setOpenFile(next.sequence.toLowerCase());
  }
  async function remove(p: EmailPrompt) {
    if (!(await confirmAction(`Delete "${p.title}"? This removes it from the history here. Apollo is not touched.`))) return;
    await deleteEmailPrompt(p);
    setPrompts((ps) => ps.filter((x) => x.id !== p.id));
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h2 className="page-title">Prompts</h2>
          <div className="page-sub">
            One file per sequence: what is live in Apollo now, every wording it replaced with the dates it ran, and your own drafts.
          </div>
        </div>
        <button className="btn btn-primary" onClick={runSync} disabled={syncing}>
          {syncing ? "Reading Apollo…" : "↻ Sync from Apollo"}
        </button>
      </div>

      <div className="panel" style={{ padding: "10px 14px", marginBottom: 12, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <input className="field" placeholder="Search prompts, subjects, steps…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 220, maxWidth: 380 }} />
        <button className="btn btn-secondary" onClick={() => setEditing(newEmailPrompt({ origin: "draft" }))}>+ New draft</button>
        <span className="muted" style={{ fontSize: 11.5, marginLeft: "auto" }}>
          Reads Apollo only. Nothing here is ever written back to Apollo.
        </span>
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
          <div className="calm-title">{prompts.length ? "Nothing matches that search" : "No prompts on file yet"}</div>
          <div className="calm-body">{prompts.length ? "Clear the search to see every sequence." : "Press Sync from Apollo to read every sequence's email prompts, or + New draft to write one here."}</div>
        </div>
      )}

      {files.map((f) => (
        <SequenceFileCard
          key={f.sequence} file={f}
          open={openFile === f.sequence.toLowerCase()}
          onToggle={() => setOpenFile(openFile === f.sequence.toLowerCase() ? "" : f.sequence.toLowerCase())}
          onEdit={setEditing} onDraftFrom={(p) => setEditing(draftFrom(p))} onDelete={remove}
        />
      ))}

      {editing && <PromptEditor prompt={editing} isNew={!prompts.some((x) => x.id === editing.id)} sequences={sequences} onCancel={() => setEditing(null)} onSave={save} />}
    </div>
  );
}

// ------------------------------------------------------------- one sequence

function SequenceFileCard({ file, open, onToggle, onEdit, onDraftFrom, onDelete }: {
  file: SequenceFile; open: boolean; onToggle: () => void;
  onEdit: (p: EmailPrompt) => void; onDraftFrom: (p: EmailPrompt) => void; onDelete: (p: EmailPrompt) => void;
}) {
  // A sequence last confirmed live a while ago may simply have been renamed
  // or deleted in Apollo. Say when it was last seen rather than guess.
  const stale = file.lastSeenAt ? Date.now() - Date.parse(file.lastSeenAt) > 21 * 86_400_000 : false;
  return (
    <div className="panel" style={{ marginBottom: 10 }}>
      <button
        onClick={onToggle} aria-expanded={open}
        style={{ all: "unset", cursor: "pointer", display: "flex", gap: 12, alignItems: "center", width: "100%", padding: "12px 14px", boxSizing: "border-box" }}
      >
        <span style={{ fontSize: 13, width: 12 }}>{open ? "▾" : "▸"}</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="strong" style={{ fontSize: 14.5 }}>{file.sequence}</span>
          <span className="muted" style={{ fontSize: 11.5, display: "block" }}>
            {file.activeCount} live in Apollo · {file.pastCount} used before{file.drafts.length ? ` · ${file.drafts.length} draft${file.drafts.length === 1 ? "" : "s"}` : ""}
            {file.lastSeenAt && <> · last seen in Apollo {day(file.lastSeenAt)}</>}
          </span>
        </span>
        {stale && <span className="status-pill warning" title="No sync has found this sequence in Apollo recently. It may have been renamed or deleted there.">Not seen lately</span>}
      </button>

      {open && (
        <div style={{ padding: "0 14px 14px", borderTop: "1px solid var(--border)" }}>
          <Section title="Active in Apollo" count={file.activeCount}>
            {file.slots.filter((s) => s.active).map((s) => (
              <VersionRow key={s.key} p={s.active!} slot={s} onDraftFrom={onDraftFrom} onEdit={onEdit} onDelete={onDelete} />
            ))}
            {!file.activeCount && <Empty>Nothing in this sequence is live in Apollo right now.</Empty>}
          </Section>

          <Section title="Used before" count={file.pastCount}>
            {file.slots.flatMap((s) => s.past.map((p) => (
              <VersionRow key={p.id} p={p} slot={s} onDraftFrom={onDraftFrom} onEdit={onEdit} onDelete={onDelete} />
            )))}
            {!file.pastCount && <Empty>No prompt in this sequence has been reworded since it has been on file here.</Empty>}
          </Section>

          <Section title="Drafts" count={file.drafts.length}>
            {file.drafts.map((p) => <VersionRow key={p.id} p={p} onDraftFrom={onDraftFrom} onEdit={onEdit} onDelete={onDelete} />)}
            {!file.drafts.length && <Empty>No drafts. A draft lives here only — it is never pushed to Apollo.</Empty>}
          </Section>
        </div>
      )}
    </div>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <div className="muted" style={{ fontSize: 12.5, padding: "6px 2px" }}>{children}</div>;

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".05em", color: "var(--muted)", marginBottom: 6 }}>
        {title} <span style={{ fontWeight: 400 }}>· {count}</span>
      </div>
      {children}
    </div>
  );
}

function VersionRow({ p, slot, onEdit, onDraftFrom, onDelete }: {
  p: EmailPrompt; slot?: PromptSlot;
  onEdit: (p: EmailPrompt) => void; onDraftFrom: (p: EmailPrompt) => void; onDelete: (p: EmailPrompt) => void;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState("");
  const isDraft = (p.origin || (p.seedId ? "apollo" : "draft")) === "draft";
  async function doCopy(key: string, text: string) { if (await copy(text)) { setCopied(key); setTimeout(() => setCopied(""), 1200); } }

  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 8, marginBottom: 6, background: p.retiredAt ? "var(--surface-sunken)" : "var(--surface)" }}>
      <div
        onClick={() => setOpen(!open)}
        data-prompt-row={p.id} data-step={slot?.step || p.step || ""} data-state={isDraft ? "draft" : p.retiredAt ? "past" : "live"}
        style={{ cursor: "pointer", display: "flex", gap: 10, alignItems: "center", padding: "8px 10px", flexWrap: "wrap" }}
      >
        <span style={{ flex: 1, minWidth: 160 }}>
          <span className="strong" style={{ fontSize: 13 }}>{slot?.step || p.step || p.title}</span>
          <span className="muted" style={{ fontSize: 11.5, display: "block" }}>
            {p.subject ? `“${p.subject}”` : "No subject"}
            {p.isLiteralBody && " · written out, not an AI prompt"}
          </span>
        </span>
        <span className="muted" style={{ fontSize: 11.5, whiteSpace: "nowrap" }} title={`First seen ${day(p.firstSeenAt)}${p.retiredAt ? ` · replaced ${day(p.retiredAt)}` : ` · last confirmed in Apollo ${day(p.lastSeenAt)}`}`}>
          {isDraft ? `Draft · saved ${day(p.updatedAt)}` : runLabel(p)}
        </span>
        <span className={`status-pill ${PROMPT_VERDICT_META[p.verdict].cls}`}>{PROMPT_VERDICT_META[p.verdict].label}</span>
        {p.apolloStatus === "to_be_reviewed" && <span className="status-pill warning" title="Apollo has not approved this touch yet">Not approved in Apollo</span>}
      </div>

      {open && (
        <div style={{ padding: "0 10px 10px", whiteSpace: "normal" }}>
          {!isDraft && (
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
          {([["Subject", p.subject], ["System prompt", p.systemPrompt], ["User prompt", p.userPrompt], ["Notes", p.notes]] as [string, string][]).filter(([, v]) => v).map(([label, v]) => (
            <div key={label} style={{ marginBottom: 10 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <strong style={{ fontSize: 12.5 }}>{label}</strong>
                {label !== "Notes" && <button className="btn btn-ghost btn-sm" onClick={() => doCopy(p.id + label, v)}>{copied === p.id + label ? "✓ Copied" : "Copy"}</button>}
              </div>
              <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 12.5, margin: "4px 0 0", background: "var(--surface-sunken)", padding: 8, borderRadius: 6, maxHeight: 300, overflowY: "auto" }}>{v}</pre>
            </div>
          ))}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button className="btn btn-ghost btn-sm" onClick={() => onDraftFrom(p)}>Draft from this</button>
            <button className="btn btn-ghost btn-sm" onClick={() => onEdit(p)}>{isDraft ? "Edit" : "Add a note"}</button>
            <button className="btn btn-ghost btn-sm" aria-label={`Delete ${p.title}`} onClick={() => onDelete(p)}>Delete</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ----------------------------------------------------------------- the editor

function PromptEditor({ prompt, sequences, onSave, onCancel, isNew }: { prompt: EmailPrompt; sequences: string[]; onSave: (p: EmailPrompt) => void; onCancel: () => void; isNew: boolean }) {
  const [p, setP] = useState<EmailPrompt>(prompt);
  const fromApollo = (p.origin || (p.seedId ? "apollo" : "draft")) === "apollo";
  const set = (patch: Partial<EmailPrompt>) => setP((x) => ({ ...x, ...patch }));
  const field = (label: string, el: ReactNode) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12.5, fontWeight: 600 }}>{label}{el}</label>
  );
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
        {field("Name", <input className="field" aria-label="Name" value={p.title} placeholder="e.g. Dynamics BC first touch, v2" onChange={(e) => set({ title: e.target.value })} />)}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
          {field("Product area", (
            <select className="field" aria-label="Product area" value={p.productArea} onChange={(e) => set({ productArea: e.target.value })}>
              <option value="">Pick one…</option>
              {PROMPT_PRODUCT_AREAS.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          ))}
          {field("Sequence", (
            <>
              <input className="field" aria-label="Sequence" list="prompt-seqs" value={p.sequence} placeholder="Pick or type" onChange={(e) => set({ sequence: e.target.value })} />
              <datalist id="prompt-seqs">{sequences.map((s) => <option key={s} value={s} />)}</datalist>
            </>
          ))}
          {field("Step", <input className="field" aria-label="Step" value={p.step} placeholder="e.g. Step 2 auto email" onChange={(e) => set({ step: e.target.value })} />)}
        </div>
        {field("Subject", <input className="field" aria-label="Subject" value={p.subject} onChange={(e) => set({ subject: e.target.value })} />)}
        {field("System prompt", <textarea className="field" aria-label="System prompt" rows={7} value={p.systemPrompt} onChange={(e) => set({ systemPrompt: e.target.value })} />)}
        {field("User prompt", <textarea className="field" aria-label="User prompt" rows={7} value={p.userPrompt} onChange={(e) => set({ userPrompt: e.target.value })} />)}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 10 }}>
          {field("Verdict", (
            <select className="field" aria-label="Verdict" value={p.verdict} onChange={(e) => set({ verdict: e.target.value as PromptVerdict })}>
              {PROMPT_VERDICT_ORDER.map((v) => <option key={v} value={v}>{PROMPT_VERDICT_META[v].label}</option>)}
            </select>
          ))}
          {field("Sent", <input className="field" aria-label="Sent" inputMode="numeric" value={p.sent ?? ""} onChange={(e) => set({ sent: num(e.target.value) })} />)}
          {field("Open %", <input className="field" aria-label="Open rate" inputMode="decimal" value={p.openRate ?? ""} onChange={(e) => set({ openRate: num(e.target.value) })} />)}
          {field("Reply %", <input className="field" aria-label="Reply rate" inputMode="decimal" value={p.replyRate ?? ""} onChange={(e) => set({ replyRate: num(e.target.value) })} />)}
          {field("Meetings", <input className="field" aria-label="Meetings" inputMode="numeric" value={p.meetings ?? ""} onChange={(e) => set({ meetings: num(e.target.value) })} />)}
        </div>
        {field("Notes: what worked, what didn't", <textarea className="field" aria-label="Notes" rows={3} value={p.notes} onChange={(e) => set({ notes: e.target.value })} />)}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button className="btn btn-secondary" onClick={onCancel}>Cancel</button>
          <button className="btn btn-primary" disabled={!p.subject.trim() && !p.userPrompt.trim() && !p.systemPrompt.trim()} onClick={() => onSave(p)}>Save</button>
        </div>
      </div>
    </div>
  );
}
