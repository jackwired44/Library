// Email prompt library. Per Jack (2026-11-20): "a prompt tab under archive
// for email prompts so i can start saving all my email prompts i use and see
// what works better what doesnt save user prompt and system prompts subjects
// also", and "attach to which product area or sequence it was with also".
// Local only, like every other store here; nothing is sent anywhere.
import { STORE_EMAIL_PROMPTS, dbBulkPut, dbDelete, dbGetAll, dbPut } from "./db";
import { PROMPT_SEEDS, PROMPT_SEEDS_AT } from "./emailPromptSeeds";
import { slotKeyOf, withHistoryFields } from "./promptHistory";
import { readLegacyProductArea, lineFromSequenceName, lineLabel, type PromptLine } from "./promptTags";

export type PromptVerdict = "live" | "testing" | "works" | "doesnt" | "retired";
export const PROMPT_VERDICT_META: Record<PromptVerdict, { label: string; cls: string }> = {
  live: { label: "Live in Apollo", cls: "info" },
  testing: { label: "Testing", cls: "warning" },
  works: { label: "Works", cls: "success" },
  doesnt: { label: "Doesn't work", cls: "danger" },
  retired: { label: "Retired", cls: "neutral" },
};
export const PROMPT_VERDICT_ORDER: PromptVerdict[] = ["live", "works", "testing", "doesnt", "retired"];
export const PROMPT_PRODUCT_AREAS = ["Dynamics 365", "M365 / Azure", "Licensing / CSP", "Azure build / app", "Security / MSP", "General"] as const;

export interface EmailPrompt {
  id: string;
  title: string;
  productArea: string;
  sequence: string;      // Apollo sequence name, free text so a past one still fits
  step: string;          // e.g. "Step 2 auto email"
  subject: string;
  systemPrompt: string;
  userPrompt: string;
  verdict: PromptVerdict;
  // What it did, typed in from Apollo. Optional: blank reads as unknown, never 0.
  sent?: number | null;
  openRate?: number | null;   // percent
  replyRate?: number | null;  // percent
  meetings?: number | null;
  notes: string;
  /** Set on prompts copied from Apollo: the touch's status there
   *  ("approved", "to_be_reviewed") and which seed it came from. */
  apolloStatus?: string;
  seedId?: string;
  createdAt: string;
  updatedAt: string;

  // --- version history (2026-12-02, see lib/promptHistory.ts) --------------
  // All optional: a prompt stored before this reads as a draft or, if it came
  // from a seed, as the version that was running when it was recorded.
  /** Which slot in which sequence this wording ran in — sequence + step. */
  slot?: string;
  /** "apollo": read out of Apollo. "draft": written here, never pushed. */
  origin?: "apollo" | "draft";
  /** When this exact wording started being the live one. */
  firstSeenAt?: string;
  /** The last sync that still found this wording live in Apollo. */
  lastSeenAt?: string;
  /** Set when a sync found this wording replaced or removed. null = live. */
  retiredAt?: string | null;
  sequenceId?: string;
  apolloTouchId?: string;
  /** The step sends a hand-written email, not an AI prompt. */
  isLiteralBody?: boolean;

  // --- product line and areas (2026-12-03, see lib/promptTags.ts) ---------
  // Per Jack: "tag its product lines and areas". All optional; a prompt
  // stored before this reads its line out of the old free-text
  // `productArea` and carries any area that string implied.
  /** Which line this prompt sells: a CategoryKey, or "general". */
  line?: PromptLine;
  /** Scanner area keys ("dyn:bc", "m365:copilot") — the same words a lead
   *  is graded with, so prompts and leads cross-filter. */
  areas?: string[];
  /** Free text you type: "cold open", "renewal push". */
  tags?: string[];
  /** Which folder in the Prompts tab this sits in. Per Jack (2026-12-03):
   *  "make folders in the prompts tab even for different types of product
   *  out reach or practice areas like dynamics or m365 or azure or
   *  mirgations". Defaults to the product line's own label; free text, so a
   *  practice area that is not a product line ("Migrations") is a folder
   *  just the same. */
  folder?: string;
  /** Archived: kept and still readable, just out of the way. Per Jack:
   *  "can archvie them or leave them present". Never deleted by this. */
  archivedAt?: string | null;
}

/** Fill in line/areas/tags for a prompt stored before they existed, from
 *  the free-text `productArea` it already carries. Nothing is dropped: a
 *  value like "Security / MSP" was really a LINE plus an AREA, so it
 *  becomes both. */
export function withPromptTags(p: EmailPrompt): EmailPrompt {
  if (p.line && p.areas && p.tags && p.folder) return p;
  const read = readLegacyProductArea(p.productArea);
  const areas = p.areas ?? (read.area ? [read.area] : []);
  const line = p.line ?? read.line;
  return { ...p, line, areas, tags: p.tags ?? [], folder: p.folder || lineLabel(line) };
}

export function newEmailPrompt(patch: Partial<EmailPrompt> = {}): EmailPrompt {
  const now = new Date().toISOString();
  return {
    id: `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    title: "", productArea: "", sequence: "", step: "", subject: "", systemPrompt: "", userPrompt: "",
    verdict: "testing", notes: "", line: "general", areas: [], tags: [], folder: "", archivedAt: null,
    createdAt: now, updatedAt: now, ...patch,
  };
}

const DISMISSED_KEY = "promptSeedsDismissed";
function dismissed(): Set<string> { try { return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) || "[]")); } catch { return new Set(); } }
export function dismissSeed(id: string) { try { localStorage.setItem(DISMISSED_KEY, JSON.stringify([...dismissed(), id])); } catch { /* preference only */ } }

/** Load, adding any Apollo prompt not stored yet. A seed already stored (and
 *  perhaps edited) is never touched; one deleted on purpose stays deleted. */
export async function loadEmailPrompts(): Promise<EmailPrompt[]> {
  const have = await dbGetAll<EmailPrompt>(STORE_EMAIL_PROMPTS);
  const ids = new Set(have.map((p) => p.id));
  const gone = dismissed();
  const at = `${PROMPT_SEEDS_AT}T12:00:00.000Z`;
  const add = PROMPT_SEEDS.filter((s) => !ids.has(s.id) && !gone.has(s.id)).map((s): EmailPrompt => ({
    id: s.id, seedId: s.id, title: s.title, productArea: s.productArea, sequence: s.sequence, step: s.step,
    subject: s.subject, systemPrompt: s.systemPrompt, userPrompt: s.userPrompt,
    verdict: "live", apolloStatus: s.apolloStatus,
    notes: `Copied word for word from Apollo on ${PROMPT_SEEDS_AT}${s.apolloStatus === "to_be_reviewed" ? " (not approved in Apollo yet)" : ""}.`,
    createdAt: at, updatedAt: at,
    // The seed IS the first recorded version of its slot: it was the live
    // wording on the day it was copied out of Apollo.
    slot: slotKeyOf(s.sequence, s.step), origin: "apollo",
    firstSeenAt: at, lastSeenAt: at, retiredAt: null,
    line: lineFromSequenceName(s.sequence), areas: [], tags: [],
    folder: lineLabel(lineFromSequenceName(s.sequence)), archivedAt: null,
  }));
  if (add.length) await dbBulkPut(STORE_EMAIL_PROMPTS, add);
  // Backfill history on anything stored before versions existed, and persist
  // it so the dates are stable rather than recomputed on every load.
  const old = have.map((p) => withPromptTags(withHistoryFields(p))).filter((p, i) => p !== have[i]);
  if (old.length) await dbBulkPut(STORE_EMAIL_PROMPTS, old);
  return [...have.map((p) => withPromptTags(withHistoryFields(p))), ...add];
}
export const saveEmailPrompt = (p: EmailPrompt) => dbPut(STORE_EMAIL_PROMPTS, p);
export const saveEmailPrompts = (ps: EmailPrompt[]) => dbBulkPut(STORE_EMAIL_PROMPTS, ps);
export async function deleteEmailPrompt(p: EmailPrompt) {
  if (p.seedId) dismissSeed(p.seedId);
  await dbDelete(STORE_EMAIL_PROMPTS, p.id);
}
