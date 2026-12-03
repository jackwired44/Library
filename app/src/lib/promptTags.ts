// Product lines and areas for saved prompts.
//
// Per Jack (2026-12-03): "tag its product lines and areas", confirmed as
// the scanner's OWN areas plus free-text tags — so a prompt is filterable
// with the same words a lead is graded with, and "Copilot prompts" can be
// lined up against "Copilot leads".
//
// Every label here is IMPORTED from the scanner's constants, never retyped.
// CLAUDE.md's own rule: prose that restates a constant is a bug, and it has
// already happened once (the Lead Library subtitle said "October 2025"
// after the constant moved). If the scanner re-cuts its areas, this moves
// with it.
import {
  ACTIVE_CATEGORY_KEYS, CATEGORY_META, DYNAMICS_TAB_META, DYNAMICS_TAB_ORDER,
  M365_TOPIC_META, M365_TOPIC_ORDER, type CategoryKey,
} from "./detection";

/** The three lines Wired CIO sells, plus a home for anything that is about
 *  none of them (an opener, a re-engagement note). */
export type PromptLine = CategoryKey | "general";
export const PROMPT_LINE_ORDER: PromptLine[] = [...ACTIVE_CATEGORY_KEYS, "general"];
export const GENERAL_LABEL = "General";

export function lineLabel(line: PromptLine): string {
  return line === "general" ? GENERAL_LABEL : (CATEGORY_META[line]?.label ?? GENERAL_LABEL);
}
export function lineColors(line: PromptLine): { color: string; bg: string } {
  const m = line === "general" ? null : CATEGORY_META[line];
  return m ? { color: m.color, bg: m.bg } : { color: "var(--muted)", bg: "var(--surface-sunken)" };
}

/** An area key is namespaced by its line, so a stored tag says which
 *  taxonomy it came from and the two can never collide. */
export interface PromptArea { key: string; label: string; hint: string; line: PromptLine }

const DYNAMICS_AREAS: PromptArea[] = DYNAMICS_TAB_ORDER.map((t) => ({
  key: `dyn:${t}`, label: DYNAMICS_TAB_META[t].label, hint: DYNAMICS_TAB_META[t].hint, line: "dynamics365",
}));
const M365_AREAS: PromptArea[] = M365_TOPIC_ORDER.map((t) => ({
  key: `m365:${t}`, label: M365_TOPIC_META[t].label, hint: M365_TOPIC_META[t].hint, line: "m365Tenant",
}));

export const ALL_PROMPT_AREAS: PromptArea[] = [...DYNAMICS_AREAS, ...M365_AREAS];
const AREA_BY_KEY = new Map(ALL_PROMPT_AREAS.map((a) => [a.key, a]));

/** Which areas a prompt on this line can carry. Power Platform has no
 *  sub-areas in the scanner, so it correctly offers none rather than
 *  borrowing another line's list. */
export function areasForLine(line: PromptLine): PromptArea[] {
  return ALL_PROMPT_AREAS.filter((a) => a.line === line);
}
/** An area saved before the scanner re-cut its list still renders, marked,
 *  instead of showing a raw key or vanishing — the same rule the rest of
 *  this app follows for already-filed data. */
export function areaLabel(key: string): string {
  const a = AREA_BY_KEY.get(key);
  if (a) return a.label;
  const bare = key.replace(/^(?:dyn|m365):/, "").replace(/[-_]/g, " ");
  return `${bare.charAt(0).toUpperCase()}${bare.slice(1)} (removed)`;
}
export const isKnownArea = (key: string) => AREA_BY_KEY.has(key);

// ----------------------------------------------------- reading what's stored

/** `productArea` was a free string mixing LINES and AREAS together
 *  ("Dynamics 365", but also "Licensing / CSP", "Security / MSP"), which is
 *  the muddle Jack asked to clean up. This reads a stored value into the
 *  line it belongs to; the finer ones carry an area across with them rather
 *  than being dropped. */
const LEGACY_AREA: Record<string, { line: PromptLine; area?: string }> = {
  "dynamics 365": { line: "dynamics365" },
  "m365 / azure": { line: "m365Tenant" },
  "power platform": { line: "powerPlatform" },
  "licensing / csp": { line: "m365Tenant", area: "m365:licensing" },
  "azure build / app": { line: "m365Tenant", area: "m365:azure" },
  "security / msp": { line: "m365Tenant", area: "m365:security" },
  general: { line: "general" },
};
export function readLegacyProductArea(value: string): { line: PromptLine; area?: string } {
  return LEGACY_AREA[String(value || "").trim().toLowerCase()] ?? { line: "general" };
}

/** The line a sequence's prompts default to, from its name. Mirrors
 *  `productAreaOf` in lib/apolloPrompts.ts, as a key rather than a label. */
export function lineFromSequenceName(name: string): PromptLine {
  const n = String(name || "").toLowerCase();
  if (/power\s*(?:apps?|automate|platform|pages)|dataverse/.test(n)) return "powerPlatform";
  if (/dynamic|d365|business central|erp|crm/.test(n)) return "dynamics365";
  if (/m365|microsoft 365|azure|licens/.test(n)) return "m365Tenant";
  return "general";
}

/** Free tags: trimmed, de-duplicated case-insensitively, order kept. */
export function cleanTags(input: string | string[]): string[] {
  const raw = Array.isArray(input) ? input : String(input || "").split(",");
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of raw) {
    const v = String(t).replace(/\s+/g, " ").trim();
    if (!v || v.length > 40) continue;
    const k = v.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out.slice(0, 12);
}
