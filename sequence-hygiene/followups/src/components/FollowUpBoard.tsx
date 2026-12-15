// Follow-up board: everyone emailed (Sent button, or found in Outlook/
// Apollo) plus anyone added by hand, in four columns. Drag a card between
// columns or use its menu. Same rows and storage as the queue.
import { useMemo, useState } from "react";
import {
  type BoardStage,
  type EmailTouch,
  type FollowUp,
  BOARD_STAGES,
  boardCards,
  boardStageOf,
  contactKeyOf,
  daysAgoLabel,
  newManualFollowUp,
  touchDue,
} from "../lib/followups";

interface Props {
  rows: FollowUp[];
  touches: Map<string, EmailTouch>;
  now: Date;
  me: { id: string; name: string } | null;
  onSave: (r: FollowUp) => void;
  onDelete: (r: FollowUp) => void;
  onOpen: (r: FollowUp) => void;
}

export default function FollowUpBoard({ rows, touches, now, me, onSave, onDelete, onOpen }: Props) {
  const cards = useMemo(() => boardCards(rows), [rows]);
  const [adding, setAdding] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<BoardStage | null>(null);
  const [q, setQ] = useState("");

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? cards.filter((c) => `${c.name} ${c.company} ${c.email}`.toLowerCase().includes(s)) : cards;
  }, [cards, q]);

  const byStage = useMemo(() => {
    const m = new Map<BoardStage, FollowUp[]>(BOARD_STAGES.map((s) => [s.key, []]));
    for (const c of shown) m.get(boardStageOf(c))!.push(c);
    // Due touches first, then soonest next touch, then most recent email.
    for (const list of m.values()) {
      list.sort((a, b) => {
        const da = touchDue(a, now) ? 0 : 1, db = touchDue(b, now) ? 0 : 1;
        if (da !== db) return da - db;
        const na = a.nextTouchAt || "9999", nb = b.nextTouchAt || "9999";
        if (na !== nb) return na.localeCompare(nb);
        return (touches.get(contactKeyOf(b))?.at || b.callAt || "").localeCompare(touches.get(contactKeyOf(a))?.at || a.callAt || "");
      });
    }
    return m;
  }, [shown, now, touches]);

  const dueCount = cards.filter((c) => touchDue(c, now)).length;

  function move(c: FollowUp, stage: BoardStage) {
    if (boardStageOf(c) === stage && c.boardStage) return;
    onSave({ ...c, boardStage: stage });
  }

  return (
    <div>
      <div className="fu-board-bar">
        <div className="fu-counts" style={{ margin: 0 }}>
          <strong>{cards.length}</strong> on the board
          {dueCount > 0 && <> · <strong className="fu-due-text">{dueCount}</strong> due for a touch</>}
        </div>
        <input className="field" placeholder="Search name or company" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search board" style={{ maxWidth: 240 }} />
        <button className="btn btn-primary btn-sm" onClick={() => setAdding(true)}>+ Add to board</button>
      </div>

      {adding && (
        <AddCard
          onCancel={() => setAdding(false)}
          onAdd={(input) => {
            onSave(newManualFollowUp({ ...input, userId: me?.id ?? null, callerName: me?.name || "" }, new Date()));
            setAdding(false);
          }}
        />
      )}

      <div className="fu-board">
        {BOARD_STAGES.map((col) => {
          const list = byStage.get(col.key) || [];
          return (
            <section
              key={col.key}
              className={`fu-col${overCol === col.key ? " over" : ""}`}
              aria-label={col.label}
              onDragOver={(e) => { e.preventDefault(); setOverCol(col.key); }}
              onDragLeave={() => setOverCol((v) => (v === col.key ? null : v))}
              onDrop={(e) => {
                e.preventDefault();
                setOverCol(null);
                const c = cards.find((x) => x.callId === (dragId || e.dataTransfer.getData("text/plain")));
                if (c) move(c, col.key);
                setDragId(null);
              }}
            >
              <header className="fu-col-head" title={col.hint}>
                <span>{col.label}</span>
                <span className="fu-col-count">{list.length}</span>
              </header>
              {list.length === 0 && <div className="fu-col-empty">Nothing here</div>}
              {list.map((c) => (
                <Card
                  key={c.callId}
                  c={c}
                  touch={touches.get(contactKeyOf(c))}
                  now={now}
                  onDragStart={(e) => { setDragId(c.callId); e.dataTransfer.setData("text/plain", c.callId); }}
                  onSave={onSave}
                  onMove={(s) => move(c, s)}
                  onDelete={() => onDelete(c)}
                  onOpen={() => onOpen(c)}
                />
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Card({ c, touch, now, onDragStart, onSave, onMove, onDelete, onOpen }: {
  c: FollowUp; touch?: EmailTouch; now: Date;
  onDragStart: (e: React.DragEvent) => void; onSave: (r: FollowUp) => void; onMove: (s: BoardStage) => void; onDelete: () => void; onOpen: () => void;
}) {
  const [note, setNote] = useState(c.boardNote || "");
  const due = touchDue(c, now);
  return (
    <article className={`fu-card${due ? " due" : ""}`} draggable onDragStart={onDragStart} aria-label={c.name || "Contact"}>
      <div className="fu-card-top">
        <div>
          <div style={{ fontWeight: 600 }}>{c.name || "Unknown"}</div>
          <div className="fu-muted">{[c.title, c.company].filter(Boolean).join(" · ") || "—"}</div>
        </div>
        <select className="field fu-card-stage" value={boardStageOf(c)} onChange={(e) => onMove(e.target.value as BoardStage)} aria-label="Move to">
          {BOARD_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </div>
      <div className="fu-card-line">
        {touch
          ? <>Last email {new Date(touch.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {daysAgoLabel(touch.at, now)}{touch.by ? ` · ${touch.by.split(/\s+/)[0]}` : ""}</>
          : <span className="fu-muted">{c.manual ? "Added by hand" : "No email logged"}</span>}
      </div>
      <label className="fu-card-line">
        <span className="fu-muted">Next touch</span>{" "}
        <input
          type="date"
          className="field fu-card-date"
          value={c.nextTouchAt || ""}
          onChange={(e) => onSave({ ...c, nextTouchAt: e.target.value || undefined, boardStage: e.target.value && (!c.boardStage || c.boardStage === "waiting") ? "next" : c.boardStage })}
          aria-label="Next touch date"
        />
        {due && <span className="status-pill danger">Due</span>}
      </label>
      <textarea
        className="field fu-card-note"
        placeholder="Note"
        value={note}
        rows={2}
        onChange={(e) => setNote(e.target.value)}
        onBlur={() => { if (note !== (c.boardNote || "")) onSave({ ...c, boardNote: note.trim() || undefined }); }}
        aria-label="Note"
      />
      <div className="fu-card-actions">
        {!c.manual && <button className="btn btn-ghost btn-sm" onClick={onOpen}>Open draft</button>}
        {c.trellusUrl && <a className="btn btn-ghost btn-sm" href={c.trellusUrl} target="_blank" rel="noopener noreferrer">Recording ↗</a>}
        {c.email && <span className="fu-muted fu-card-email" title={c.email}>{c.email}</span>}
        {c.manual && (
          <button className="btn btn-ghost btn-sm" style={{ marginLeft: "auto" }} onClick={() => { if (window.confirm(`Remove ${c.name || "this card"} from the board?`)) onDelete(); }}>Remove</button>
        )}
      </div>
    </article>
  );
}

function AddCard({ onAdd, onCancel }: { onAdd: (i: { name: string; company: string; email: string; title: string; note: string; stage: BoardStage; nextTouchAt: string }) => void; onCancel: () => void }) {
  const [f, setF] = useState({ name: "", company: "", email: "", title: "", note: "", stage: "waiting" as BoardStage, nextTouchAt: "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((v) => ({ ...v, [k]: e.target.value }));
  return (
    <form className="fu-addcard" onSubmit={(e) => { e.preventDefault(); if (f.name.trim()) onAdd(f); }}>
      <input className="field" placeholder="Name (required)" value={f.name} onChange={set("name")} aria-label="Name" autoFocus />
      <input className="field" placeholder="Company" value={f.company} onChange={set("company")} aria-label="Company" />
      <input className="field" placeholder="Email" type="email" value={f.email} onChange={set("email")} aria-label="Email" />
      <input className="field" placeholder="Title" value={f.title} onChange={set("title")} aria-label="Title" />
      <select className="field" value={f.stage} onChange={set("stage")} aria-label="Column">
        {BOARD_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
      </select>
      <input className="field" type="date" value={f.nextTouchAt} onChange={set("nextTouchAt")} aria-label="Next touch" />
      <input className="field" placeholder="Note" value={f.note} onChange={set("note")} aria-label="Card note" style={{ gridColumn: "span 2" }} />
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn btn-primary btn-sm" type="submit" disabled={!f.name.trim()}>Add</button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
