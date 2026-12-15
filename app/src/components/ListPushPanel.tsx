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
import { previewPush, applyPush, hasChange, splitForListPush, apolloListExists, addToApolloList,
  loadApolloLists, type PushPlan, type PushProgress, type PushResult, type ApolloListInfo } from "../lib/apolloPush";
import { confirmAction } from "../lib/confirmBox";
import { downloadBlob, toCSV } from "../lib/csv";
import { EXPORT_LABELS } from "../lib/detection";
import { listRowForLead } from "./ApolloStatus";
import type { StoredLead } from "../lib/leadStore";

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export default function ListPushPanel({ listName, leads, onClose, notesOnly }: {
  listName: string;
  leads: StoredLead[];
  onClose: () => void;
  /** "Push all of them to update notes" — the Apollo-list half is hidden,
   *  because a bulk run across every list has no single target list. */
  notesOnly?: boolean;
}) {
  const [plans, setPlans] = useState<PushPlan[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"" | "preview" | "push" | "list" | "lists">("");
  /** His real Apollo lists, once loaded — the picker Jack asked for. */
  const [lists, setLists] = useState<ApolloListInfo[] | null>(null);
  const [prog, setProg] = useState<PushProgress | null>(null);
  const [err, setErr] = useState("");
  const [results, setResults] = useState<PushResult[] | null>(null);
  // Per Jack 2026-12-15: "9/10 times the list name here is the apollo name",
  // so the target defaults to this list's own name and is editable.
  const [target, setTarget] = useState(listName);
  const [found, setFound] = useState<ApolloListInfo | null | "none">(null);
  const [addNote, setAddNote] = useState("");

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

  /** Apollo CREATES a list it has never seen, so a typo would quietly make
   *  a second one. Nothing is pushed until the real index confirms it. */
  async function checkList() {
    setBusy("list"); setErr(""); setAddNote("");
    try { setFound((await apolloListExists(target)) ?? "none"); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); setFound(null); }
    finally { setBusy(""); }
  }

  /**
   * Per Jack 2026-12-15: "select the exact csv i want to push it to."
   * Reads his real Apollo lists so the target is PICKED, not typed — which
   * also makes the exact-name guard unmissable, since a picked list is by
   * definition one Apollo already has.
   */
  async function loadLists() {
    setBusy("lists"); setErr(""); setAddNote("");
    try {
      const got = await loadApolloLists();
      setLists(got.slice().sort((a, b) => a.name.localeCompare(b.name)));
      // Pre-select the one matching this list's own name, if there is one.
      const hit = got.find((l) => l.name.trim().toLowerCase() === listName.trim().toLowerCase());
      if (hit) { setTarget(hit.name); setFound(hit); }
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(""); }
  }

  /** A CSV of only the leads Apollo has never seen — the other half of the
   *  split. Imported into the SAME Apollo list, it adds exactly those, so
   *  the whole list never goes through import a second time. */
  async function downloadMissing() {
    const want = new Set((split?.missing ?? []).map((p) => p.key));
    const rows = leads.filter((l) => want.has(l.key)).map((l) => listRowForLead(l, null));
    if (!rows.length) return;
    const name = `${(target.trim() || listName).replace(/[^\w .-]+/g, " ").trim()} — not in Apollo.csv`;
    await downloadBlob(toCSV(rows, EXPORT_LABELS), name);
  }

  async function runAddToList() {
    if (!plans || typeof found !== "object" || !found) return;
    const { addable, missing } = splitForListPush(plans);
    if (!addable.length) return;
    const ok = await confirmAction(
      `Add ${addable.length} contact${addable.length === 1 ? "" : "s"} to the Apollo list "${found.name}"?\n\n` +
      `It holds ${found.count.toLocaleString()} today. Nobody is created and no contact field changes — anyone already ` +
      `on the list is skipped by Apollo, so this cannot duplicate them.` +
      (missing.length ? `\n\n${missing.length} of this list aren't in Apollo at all and can't be added this way; they still need the CSV.` : ""),
    );
    if (!ok) return;
    setBusy("list"); setErr("");
    try {
      const r = await addToApolloList({ plans: addable, listName: found.name });
      setAddNote(
        r.errors.length
          ? `Added ${r.added} to "${found.name}", ${r.errors.length} call(s) failed: ${r.errors[0]}`
          : `Added ${r.added} to "${found.name}".${missing.length ? ` ${missing.length} still need the CSV.` : ""}`,
      );
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(""); }
  }

  const split = plans ? splitForListPush(plans) : null;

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

      {plans && !notesOnly && (
        <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <b style={{ fontSize: 13 }}>⬆ Add to an Apollo list</b>
            <span className="muted" style={{ fontSize: 12.5, width: "100%" }}>
              Adds the {split?.addable.length ?? 0} contact{(split?.addable.length ?? 0) === 1 ? "" : "s"} Apollo already
              has straight onto the list, instead of re-importing the CSV. Nobody is created, no field changes, and
              anyone already on the list is skipped by Apollo — so it can't duplicate them the way a re-import does.
            </span>
            {lists
              ? (
                <select value={typeof found === "object" && found ? found.name : ""} aria-label="Pick the Apollo list"
                  onChange={(e) => {
                    const hit = lists.find((l) => l.name === e.target.value) ?? null;
                    setTarget(hit?.name ?? ""); setFound(hit); setAddNote("");
                  }}
                  style={{ minWidth: 280 }}>
                  <option value="">Pick the Apollo list…</option>
                  {lists.map((l) => (
                    <option key={l.id} value={l.name}>{l.name} ({l.count.toLocaleString()})</option>
                  ))}
                </select>
              )
              : (
                <>
                  <input value={target} onChange={(e) => { setTarget(e.target.value); setFound(null); setAddNote(""); }}
                    aria-label="Apollo list name" placeholder="Apollo list name"
                    style={{ minWidth: 240 }} />
                  <button className="btn btn-sm btn-secondary" onClick={checkList} disabled={!!busy || !target.trim()}
                    aria-label="Find this Apollo list"
                    title="Looks the name up in your Apollo lists. Nothing is written.">
                    {busy === "list" ? "Checking…" : "Find it"}
                  </button>
                </>
              )}
            <button className="btn btn-sm btn-secondary" onClick={loadLists} disabled={!!busy}
              aria-label="Load my Apollo lists"
              title="Reads your Apollo lists so you can pick one. Read-only — nothing is written.">
              {busy === "lists" ? "Loading…" : lists ? "↻ Reload lists" : "📋 Pick from my Apollo lists"}
            </button>
            <button className="btn btn-sm btn-primary" onClick={runAddToList}
              disabled={!!busy || typeof found !== "object" || !found || !split?.addable.length}
              aria-label={`Add ${listName} to the Apollo list`}
              title={typeof found === "object" && found ? `Adds them to "${found.name}"` : "Find the Apollo list first"}>
              Add {split?.addable.length ?? 0} to Apollo list
            </button>
          </div>
          {found === "none" && (
            <div style={{ color: "#B5443B", fontSize: 12.5, marginTop: 6 }}>
              No Apollo list is named "{target}". Check the spelling — this will not create a new one for you.
            </div>
          )}
          {typeof found === "object" && found && (
            <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>
              Found "{found.name}" — {found.count.toLocaleString()} contact{found.count === 1 ? "" : "s"} today.{" "}
              {found.url && <a href={found.url} target="_blank" rel="noreferrer">Open in Apollo ↗</a>}
            </div>
          )}
          {!!split?.missing.length && (
            <div className="muted" style={{ fontSize: 12.5, marginTop: 6, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span>
                {split.missing.length} of this list {split.missing.length === 1 ? "isn't" : "aren't"} in Apollo at all,
                so they can't be added this way — adding them would mean creating them. They still need a CSV, but only
                these, not the whole list again.
              </span>
              {/* Per Jack 2026-12-15, on 164 freshly scanned leads that were
                  not on the November Dynamics list: the ones Apollo already
                  has get pushed, and the rest should come out as a SMALL
                  import file rather than re-importing the whole list. */}
              <button className="btn btn-sm btn-secondary" onClick={downloadMissing} disabled={!!busy}
                aria-label="Download the ones Apollo does not have">
                ⬇ Download these {split.missing.length}
              </button>
            </div>
          )}
          {addNote && <div style={{ fontSize: 12.5, marginTop: 6 }}>{addNote}</div>}
        </div>
      )}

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
