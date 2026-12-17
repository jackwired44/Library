// Settings — everything that is not Main Scanner, All leads or Lists.
//
// Per Jack, 2026-12-16: "lets clean up the retired tabs and just putting
// them in a settings tab really clean up the extra non used functions and
// lets start hiding unnecesarry ai built fetaures i did not push", then
// "i need all leads main scanner and lists thats it really".
//
// NOTHING IS DELETED — his standing rule from 2026-10-29 ("do not delete
// them, but instead just hide them"). Every view below still works exactly
// as it did and keeps its own suite; it is simply one hop away instead of
// sitting in the sidebar. Bringing one back is moving a line in NAV_GROUPS.
import type { View } from "../App";

type Entry = { key: View; label: string; blurb: string };

/** Built and still useful, just not part of the daily three. */
const TOOLS: Entry[] = [
  { key: "home", label: "Home", blurb: "The work-queue tiles: never contacted, tried, in a sequence, ready to recycle." },
  { key: "history", label: "History", blurb: "Every upload, with its counts and the files it came from." },
  { key: "rules", label: "Apollo rules", blurb: "The call dispositions, sequence settings and automations read off Apollo." },
  { key: "docs", label: "Documentation", blurb: "What each scanner reads and how it grades, derived from the live rules." },
  { key: "diagnostics", label: "Diagnostics", blurb: "Invariants and data leaks, each with a Fix button." },
  { key: "agents", label: "Agents", blurb: "The ten review agents, their reports and your approvals." },
];

/** One-time builds and views Jack asked to hide. Kept whole. */
const RETIRED: Entry[] = [
  { key: "scanner2", label: "Custom Scanner September", blurb: "A one-time build for the SMC export." },
  { key: "scanner3", label: "CSP Scanner", blurb: "A one-time build for the CSP renewal export." },
  { key: "reps", label: "Reps", blurb: "Carly's and Jack's leads, and each rep's sequences." },
  { key: "cleaner", label: "Sequence Scanner", blurb: "Checks live Apollo sequences for leads that should come out." },
  { key: "prompts", label: "Prompts", blurb: "Email prompts per sequence, with their version history." },
];

export default function SettingsView({ onNavigate, onCheatSheet, onNotes }: {
  onNavigate: (v: View) => void;
  onCheatSheet: () => void;
  onNotes: () => void;
}) {
  const row = (e: Entry) => (
    <button key={e.key} className="settings-row" onClick={() => onNavigate(e.key)} aria-label={`Open ${e.label}`}>
      <span className="settings-row-label">{e.label}</span>
      <span className="settings-row-blurb">{e.blurb}</span>
    </button>
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h2 style={{ margin: 0 }}>Settings</h2>
          <div className="muted" style={{ fontSize: 13 }}>
            The sidebar is Main Scanner, All leads and Lists. Everything else lives here — nothing was
            deleted, and each of these works exactly as it did.
          </div>
        </div>
      </div>

      <div className="panel" style={{ marginTop: 12 }}>
        <div className="panel-head"><b>Rules & notes</b></div>
        <div className="panel-body" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn btn-sm btn-secondary" onClick={onCheatSheet} aria-label="Open Cheat Sheet">
            Cheat Sheet — thresholds, keywords, dispositions
          </button>
          <button className="btn btn-sm btn-secondary" onClick={onNotes} aria-label="Open Platform notes">
            Platform notes
          </button>
        </div>
      </div>

      <div className="panel" style={{ marginTop: 12 }}>
        <div className="panel-head"><b>Other tabs</b></div>
        <div className="panel-body settings-grid">{TOOLS.map(row)}</div>
      </div>

      <div className="panel" style={{ marginTop: 12 }}>
        <div className="panel-head">
          <b>Retired</b>
          <span className="muted" style={{ fontSize: 12.5, marginLeft: 8 }}>
            One-time builds and tabs you asked to hide. Kept, not deleted.
          </span>
        </div>
        <div className="panel-body settings-grid">{RETIRED.map(row)}</div>
      </div>
    </>
  );
}
