// "Have we already spoken with this person, or their company?" — shown
// wherever a lead is, per Jack 2026-12-11. It is a MARKER, never a verdict:
// the lead keeps its grade, its product line and its place in every
// download. See lib/leadStanding.ts.
import { SPOKE_META, SOURCE_META, leadingHit, type LeadStanding } from "../lib/leadStanding";

/** The one-line "why" behind a standing, for a tooltip or a detail row. */
export function standingWhy(s: LeadStanding | undefined): string {
  if (!s) return "Not checked yet.";
  const h = leadingHit(s);
  if (!h) {
    const names = s.checked.map((c) => SOURCE_META[c].label).join(", ");
    return names ? `Nothing found in ${names}.` : "No source answered, so this is unknown rather than cold.";
  }
  const when = h.when ? ` · ${h.when}` : "";
  return `${SOURCE_META[h.source].label}: ${h.what}${when}`;
}

export default function SpokenBadge({ standing, small }: { standing?: LeadStanding; small?: boolean }) {
  if (!standing || standing.level === "none") return null;
  const m = SPOKE_META[standing.level];
  const h = leadingHit(standing);
  const body = (
    <span
      title={`${m.label} — ${standingWhy(standing)}\n\n${m.hint}`}
      style={{
        display: "inline-block", padding: small ? "1px 6px" : "2px 8px", borderRadius: 999,
        fontSize: small ? 10 : 11, fontWeight: 650, lineHeight: 1.5, whiteSpace: "nowrap",
        color: m.color, background: m.bg, border: `1px solid ${m.color}33`,
      }}
    >
      {small ? m.short : m.label}
    </span>
  );
  return h?.url
    ? <a href={h.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ textDecoration: "none" }}>{body}</a>
    : body;
}
