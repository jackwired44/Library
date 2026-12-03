// The Apollo credit budget, where the spending happens.
//
// Per Jack, 2026-12-03: "limit apollo credits use" — a running total with
// a hard stop. This is the running total and the cap; the stop itself
// lives in enrichCompaniesViaApollo so nothing can route around it.
import { useEffect, useState } from "react";
import { loadCreditLedger, saveCreditLedger, withCap, creditsLeft, spentInMonth, type CreditLedger } from "../lib/apolloCredits";

export default function CreditMeter({ reloadToken = 0, onLeft }: {
  reloadToken?: number;
  /** Reports credits left, so a caller's own copy ("Enrich 25 now") can
   *  agree with the meter rather than keeping a second reading. */
  onLeft?: (n: number) => void;
}) {
  const [ledger, setLedger] = useState<CreditLedger | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  useEffect(() => { let live = true; loadCreditLedger().then((l) => { if (live) setLedger(l); }); return () => { live = false; }; }, [reloadToken]);
  useEffect(() => { if (ledger && onLeft) onLeft(creditsLeft(ledger)); }, [ledger, onLeft]);
  if (!ledger) return null;

  const spent = spentInMonth(ledger);
  const left = creditsLeft(ledger);
  const pct = ledger.cap > 0 ? Math.min(100, Math.round((spent / ledger.cap) * 100)) : 100;
  const out = left <= 0;

  async function saveCap() {
    const n = Number(draft);
    // A blank or negative box is a mid-edit state, not an instruction —
    // the same rule the qualify-threshold field follows. 0 IS meaningful
    // (stop all spending) and is accepted.
    if (draft.trim() === "" || !Number.isFinite(n) || n < 0) { setEditing(false); return; }
    const next = withCap(ledger!, n);
    setLedger(next);
    await saveCreditLedger(next);
    setEditing(false);
  }

  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "8px 10px", background: "var(--surface-sunken)", fontSize: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <strong>Apollo credits</strong>
        <span aria-label="Credits used this month">
          {spent.toLocaleString()} of {ledger.cap.toLocaleString()} used this month
        </span>
        <span style={{ color: out ? "#B5443B" : "var(--muted)", fontWeight: out ? 600 : 400 }} aria-label="Credits left">
          · {out ? "budget reached — enrichment is refused" : `${left.toLocaleString()} left`}
        </span>
        {editing ? (
          <>
            <input type="number" min={0} value={draft} aria-label="Monthly credit cap"
                   onChange={(e) => setDraft(e.target.value)}
                   onKeyDown={(e) => { if (e.key === "Enter") void saveCap(); if (e.key === "Escape") setEditing(false); }}
                   style={{ width: 80 }} />
            <button className="btn btn-sm" onClick={() => void saveCap()}>Save</button>
          </>
        ) : (
          <button className="btn btn-ghost btn-sm" onClick={() => { setDraft(String(ledger.cap)); setEditing(true); }}>✎ Cap</button>
        )}
      </div>
      <div style={{ height: 4, borderRadius: 2, background: "var(--border)", margin: "6px 0 4px" }}>
        <div style={{ width: `${pct}%`, height: "100%", borderRadius: 2, background: out ? "#B5443B" : "var(--accent)" }} />
      </div>
      <div className="muted" style={{ fontSize: 11 }}>
        1 credit per company Apollo finds, 0 for a miss. Every other Apollo call here is free.{" "}
        {ledger.balance !== null
          ? <>Apollo last reported <strong>{ledger.balance.toLocaleString()}</strong> credits on your account.</>
          : <>Apollo hasn't reported an account balance here yet.</>}
      </div>
    </div>
  );
}
