/**
 * "Push names & notes to Apollo" for one Lead List.
 *
 * Per Jack, 2026-12-04: "i want an ability from lists to push an update in
 * apollo for contacts names and notes on that list since i had first name
 * upload issues and new notes scanned" + "need to fix names that didnt pull
 * over the last name but also want this to be a button i click and override
 * to push the new note over".
 *
 * Two deliberate steps, because this is the one screen that edits Apollo:
 *   1. Preview — read-only. Shows exactly what would change, per contact.
 *   2. Push — writes only the rows still ticked, behind a confirm.
 * Nothing happens on open, and nothing is written until the second click.
 */
import { useState } from "react";
import { previewPush, applyPush, hasChange, type PushPlan, type PushProgress, type PushResult } from "../lib/apolloPush";
import { confirmAction } from "../lib/confirmBox";
import type { StoredLead } from "../lib/leadStore";

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export default function ListPushPanel({ listName, leads, onClose }: {
  listName: string;
  leads: StoredLead[];
  onClose: () => void;
}) {
  const [plans, setPlans] = useState<PushPlan[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"" | "preview" | "push">("");
  const [prog, setProg] = useState<PushProgress | null>(null);
  const [err, setErr] = useState("");
  const [results, setResults] = useState<PushResult[] | null>(null);

  const changed = (plans ?? []).filter(hasChange);
  const chosen = changed.filter((p) => picked.has(p.key));

  async function runPreview() {
    setBusy("preview"); setErr(""); setResults(null); setPlans(null);
    try {
      const { plans: got } = await previewPush({ leads, onProgress: setProg });
      setPlans(got);
      setPicked(new Set(got.filter(hasChange).map((p) => p.key)));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(""); }
  }

  async function runPush() {
    if (!chosen.length) return;
    const names = chosen.slice(0, 8).map((p) => p.contact).join(", ");
    const ok = await confirmAction(
      `Update ${chosen.length} contact${chosen.length === 1 ? "" : "s"} in Apollo?\n\n${names}${chosen.length > 8 ? `, and ${chosen.length - 8} more` : ""}\n\n` +
      `This overwrites their name and/or Note in Apollo and CANNOT be undone. Nothing else on the contact is touched.`,
    );
    if (!ok) return;
    setBusy("push"); setErr("");
    try {
      const { results: got } = await applyPush({ plans: chosen, onProgress: setProg });
      setResults(got);
      // Re-preview would cost another read per contact; the pushed rows are
      // simply dropped from the pending list so they can't be sent twice.
      const done = new Set(got.filter((r) => r.ok).map((r) => r.key));
      setPicked((prev) => new Set([...prev].filter((k) => !done.has(k))));
      setPlans((prev) => (prev ?? []).map((p) => (done.has(p.key) ? { ...p, skip: "Pushed just now", nameReason: undefined, note: undefined } : p)));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(""); }
  }

  const toggle = (k: string) => setPicked((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <div className="panel" aria-label={`Push panel for ${listName}`} style={{ marginTop: 10, padding: 12 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <b>⬆ Push names &amp; notes to Apollo</b>
        <span className="muted" style={{ fontSize: 12.5 }}>
          Fixes contacts whose last name never came over, and overwrites their Apollo Note with the scanned one.
          Names that look fine in Apollo are left alone.
        </span>
        <button className="btn btn-sm btn-ghost" onClick={onClose} style={{ marginLeft: "auto" }} aria-label="Close push panel">Close</button>
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 8 }}>
        <button className="btn btn-sm btn-secondary" onClick={runPreview} disabled={!!busy || !leads.length}
          aria-label={`Check what would change for ${listName}`}
          title="Reads each contact from Apollo and lists what would change. Nothing is written.">
          {busy === "preview" ? "Checking…" : `1. Check what would change (${leads.length})`}
        </button>
        <button className="btn btn-sm btn-primary" onClick={runPush} disabled={!!busy || !chosen.length}
          aria-label={`Send ${listName} updates to Apollo`}
          title={chosen.length ? "Writes the ticked changes to Apollo. This cannot be undone." : "Run the check first, then tick what to push"}>
          {busy === "push" ? "Pushing…" : `2. Push ${chosen.length} to Apollo`}
        </button>
        {busy && prog && <span className="muted" style={{ fontSize: 12.5 }}>{prog.done} of {prog.total}…</span>}
      </div>

      {!leads.length && <div className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>None of this list's rows are saved in All leads, so there is nothing to push from.</div>}
      {err && <div style={{ color: "#B5443B", fontSize: 12.5, marginTop: 8 }}>{err}</div>}
      {prog?.rateLimitedAt && (
        <div style={{ color: "#B5443B", fontSize: 12.5, marginTop: 8 }}>
          Apollo stopped the run at its {prog.rateLimitWindow ?? "hourly"} limit. Try the rest later.
        </div>
      )}

      {plans && (
        <div style={{ marginTop: 10, fontSize: 12.5 }}>
          <div className="muted">
            {changed.length} of {plans.length} would change · {plans.filter((p) => p.skip === "Not found in Apollo").length} not in Apollo ·{" "}
            {plans.filter((p) => p.skip === "Already matches Apollo").length} already match
          </div>
          {changed.length > 0 && (
            <table className="data-table" style={{ marginTop: 8, width: "100%" }}>
              <thead><tr><th style={{ width: 28 }} /><th>Contact</th><th>Name change</th><th>Note</th></tr></thead>
              <tbody>
                {changed.map((p) => (
                  <tr key={p.key}>
                    <td><input type="checkbox" checked={picked.has(p.key)} onChange={() => toggle(p.key)} aria-label={`Push ${p.contact}`} /></td>
                    <td>{p.contact}<div className="muted" style={{ fontSize: 11.5 }}>{p.company}</div></td>
                    <td>
                      {p.nameReason
                        ? <><span className="muted">{p.apolloName}</span> → <b>{p.first} {p.last}</b><div className="muted" style={{ fontSize: 11.5 }}>{p.nameReason}</div></>
                        : <span className="muted">—</span>}
                    </td>
                    <td>
                      {p.note !== undefined
                        ? <><div title={p.note}>{cut(p.note, 90)}</div>
                            <div className="muted" style={{ fontSize: 11.5 }} title={p.apolloNote || ""}>
                              replaces: {p.apolloNote ? cut(p.apolloNote, 60) : "(empty)"}
                            </div></>
                        : <span className="muted">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {results && (
        <div style={{ marginTop: 10, fontSize: 12.5 }}>
          <b>{results.filter((r) => r.ok).length} updated</b>
          {results.some((r) => !r.ok) && <span style={{ color: "#B5443B" }}> · {results.filter((r) => !r.ok).length} failed</span>}
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {results.slice(0, 20).map((r) => (
              <li key={r.key} style={{ color: r.ok ? undefined : "#B5443B" }}>
                {r.ok ? "✓" : "✕"} {r.contact} — {r.ok ? r.what : r.error}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
