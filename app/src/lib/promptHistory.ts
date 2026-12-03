// Prompt version history, one file per sequence.
//
// Per Jack (2026-12-02): "i want a file for each sequence where i can add
// draft prompts prompts that ghave been used whats activce etc", and "this
// is where i store my prompts and can see what is used when and for how
// long". So a prompt is not one row that gets overwritten — each distinct
// wording is its own VERSION, with a date at both ends, and the slot it
// belongs to keeps its whole run.
//
// STRICTLY ONE WAY. Per Jack, verbatim: "do not edit anything in apollo at
// all ever / unless i say so / we are only to update the prompts tab here
// with what is currently in apollo." Nothing in this file, and nothing in
// the Prompts tab, writes to Apollo. The sync reads Apollo and updates the
// Vault; a draft written here is local and is never pushed.
import type { EmailPrompt } from "./emailPrompts";
import { lineFromSequenceName, lineLabel } from "./promptTags";

/** What a slot is: one place a prompt lives in a sequence — e.g.
 *  "Jacks Dynamics Sequence" / "Step 2 auto email, variant A". A slot's
 *  versions are the successive wordings that have run in it. The key is
 *  sequence + step rather than Apollo's touch id because a touch can be
 *  deleted and recreated, and because the prompts recorded on 2026-11-20
 *  predate us storing touch ids at all. */
export function slotKeyOf(sequence: string, step: string): string {
  const n = (s: string) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  return `${n(sequence)}||${n(step)}`;
}
export const slotOf = (p: EmailPrompt) => p.slot || slotKeyOf(p.sequence, p.step);

/** A version's identity. Two prompts are the same version when the words
 *  are the same; whitespace at the ends is not a change. */
export function promptTextOf(p: { subject?: string; systemPrompt?: string; userPrompt?: string }): string {
  const t = (s?: string) => String(s || "").replace(/\r\n/g, "\n").trim();
  return `${t(p.subject)}\u0000${t(p.systemPrompt)}\u0000${t(p.userPrompt)}`;
}

export const isDraft = (p: EmailPrompt) => (p.origin || (p.seedId ? "apollo" : "draft")) === "draft";
export const isFromApollo = (p: EmailPrompt) => !isDraft(p);
export const isActive = (p: EmailPrompt) => isFromApollo(p) && !p.retiredAt;
export const isRetired = (p: EmailPrompt) => isFromApollo(p) && !!p.retiredAt;

/** Legacy rows (every prompt stored before 2026-12-02) carry no slot and no
 *  dates. Fill them in from what they do have rather than leaving the
 *  history blank — createdAt on those is the day it was copied out of
 *  Apollo, which is exactly "on file here since". */
export function withHistoryFields(p: EmailPrompt): EmailPrompt {
  if (p.slot && p.firstSeenAt && p.lastSeenAt && p.origin) return p;
  return {
    ...p,
    slot: p.slot || slotKeyOf(p.sequence, p.step),
    origin: p.origin || (p.seedId ? "apollo" : "draft"),
    firstSeenAt: p.firstSeenAt || p.createdAt,
    lastSeenAt: p.lastSeenAt || p.updatedAt || p.createdAt,
  };
}

/** One prompt as Apollo currently has it. Flattened from
 *  apollo_emailer_campaigns_show by lib/apolloPrompts.ts. */
export interface ApolloPrompt {
  sequence: string;
  sequenceId: string;
  step: string;
  productArea: string;
  subject: string;
  systemPrompt: string;
  userPrompt: string;
  apolloStatus: string;
  touchId?: string;
  templateId?: string;
  /** True when the step sends a hand-written email rather than an AI prompt. */
  isLiteralBody?: boolean;
  /** Apollo's own last-edited stamp for the template, when it gives one.
   *  Preferred over "now" for a new version's start date: it is when the
   *  wording actually changed in Apollo, not when we happened to look. */
  apolloUpdatedAt?: string | null;
  /** Per-variant performance, straight off the touch. Any field may be null:
   *  unknown is never shown as 0. */
  stats?: {
    delivered: number | null; opened: number | null; replied: number | null; demoed: number | null;
    openRate: number | null; replyRate: number | null; demoRate: number | null;
  };
}

export interface SyncOutcome {
  prompts: EmailPrompt[];
  added: EmailPrompt[];
  replaced: { old: EmailPrompt; now: EmailPrompt }[];
  retired: EmailPrompt[];
  unchanged: number;
  /** Rows to write back: everything this sync created or changed. */
  changed: EmailPrompt[];
}

const newId = () => `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/** Apollo keeps performance per TOUCH, not per wording: when a template is
 *  swapped into an existing step, the counts carry on from before. So these
 *  are the slot's totals across every wording that has run in it, and the UI
 *  must say so rather than present them as this version's own result. */
function statsOnto(p: EmailPrompt, a: ApolloPrompt): EmailPrompt {
  if (!a.stats) return p;
  const pct = (v: number | null) => (v == null ? null : Math.round(v * 1000) / 10);
  return {
    ...p,
    sent: a.stats.delivered,
    openRate: pct(a.stats.openRate),
    replyRate: pct(a.stats.replyRate),
    meetings: a.stats.demoed,
  };
}

function versionFrom(a: ApolloPrompt, now: string, startedAt: string): EmailPrompt {
  return statsOnto({
    id: newId(),
    slot: slotKeyOf(a.sequence, a.step),
    origin: "apollo",
    title: `${a.sequence} · ${a.step}`,
    productArea: a.productArea,
    sequence: a.sequence,
    sequenceId: a.sequenceId,
    step: a.step,
    subject: a.subject,
    systemPrompt: a.systemPrompt,
    userPrompt: a.userPrompt,
    verdict: "live",
    apolloStatus: a.apolloStatus,
    apolloTouchId: a.touchId,
    isLiteralBody: a.isLiteralBody,
    line: lineFromSequenceName(a.sequence), areas: [], tags: [],
    folder: lineLabel(lineFromSequenceName(a.sequence)), archivedAt: null,
    notes: "",
    firstSeenAt: startedAt,
    lastSeenAt: now,
    retiredAt: null,
    createdAt: now,
    updatedAt: now,
  }, a);
}

/**
 * Fold what Apollo has right now into the stored history.
 *
 * - A slot with no active version gets one.
 * - Same wording: the active version's run is extended (lastSeenAt), and its
 *   Apollo status refreshed.
 * - Different wording: the active version is RETIRED with today's date and
 *   kept, and the new wording starts its own version. Nothing is overwritten.
 * - A slot that has gone from a sequence we actually read is retired.
 *
 * `sequencesRead` is what makes that last rule safe: a sync of one sequence
 * must never retire another's prompts just by not mentioning them.
 */
export function syncPromptsFromApollo(
  stored: EmailPrompt[],
  incoming: ApolloPrompt[],
  sequencesRead: string[],
  nowIso = new Date().toISOString(),
): SyncOutcome {
  const all = stored.map(withHistoryFields);
  const changed = new Map<string, EmailPrompt>();
  const added: EmailPrompt[] = [];
  const replaced: { old: EmailPrompt; now: EmailPrompt }[] = [];
  const retired: EmailPrompt[] = [];
  let unchanged = 0;

  const byId = new Map(all.map((p) => [p.id, p]));
  const put = (p: EmailPrompt) => { byId.set(p.id, p); changed.set(p.id, p); };
  const activeIn = (slot: string) => [...byId.values()].find((p) => slotOf(p) === slot && isActive(p));
  /** Apollo's touch id survives a sequence rename and a step being
   *  renumbered, both of which change the slot key. Matching on it first is
   *  what stops "11/23/26 Dynamics Emails" becoming "11/25/26 Dynamics
   *  Emails" from orphaning that sequence's whole history and starting over.
   *  The prompts recorded on 2026-11-20 predate us storing touch ids, so
   *  the slot key remains the fallback. */
  const touchOf = (p: EmailPrompt) => p.apolloTouchId || (p.seedId?.startsWith("apollo-pt-") ? p.seedId.slice("apollo-pt-".length) : "");
  const activeByTouch = (touch: string) => (touch ? [...byId.values()].find((p) => isActive(p) && touchOf(p) === touch) : undefined);

  const seen = new Set<string>();
  for (const a of incoming) {
    const slot = slotKeyOf(a.sequence, a.step);
    seen.add(slot);
    const live = activeByTouch(a.touchId || "") || activeIn(slot);
    if (live) seen.add(slotOf(live));   // a renamed slot is still accounted for
    if (!live) {
      // Nothing on file for this slot. Apollo's own edit stamp is the better
      // start date when it has one; otherwise this sync is all we know.
      const v = versionFrom(a, nowIso, a.apolloUpdatedAt || nowIso);
      put(v);
      added.push(v);
      continue;
    }
    if (promptTextOf(live) === promptTextOf(a)) {
      unchanged++;
      // Still running: extend the run, follow a rename, and refresh the
      // numbers and status Apollo reports for it.
      put(statsOnto({
        ...live, lastSeenAt: nowIso, apolloStatus: a.apolloStatus,
        sequence: a.sequence, step: a.step, slot, title: `${a.sequence} · ${a.step}`,
        sequenceId: a.sequenceId || live.sequenceId, apolloTouchId: a.touchId || live.apolloTouchId,
      }, a));
      continue;
    }
    // The wording changed. The old one ran until now; keep it, dated.
    const old = { ...live, retiredAt: nowIso, verdict: live.verdict === "live" ? ("retired" as const) : live.verdict, updatedAt: nowIso };
    put(old);
    const v = versionFrom(a, nowIso, a.apolloUpdatedAt || nowIso);
    put(v);
    replaced.push({ old, now: v });
  }

  // A slot that has disappeared from a sequence we just read is no longer
  // running. Only sequences actually read are considered.
  const read = new Set(sequencesRead.map((s) => String(s || "").toLowerCase().trim()));
  for (const p of [...byId.values()]) {
    if (!isActive(p) || seen.has(slotOf(p))) continue;
    if (!read.has(String(p.sequence || "").toLowerCase().trim())) continue;
    const off = { ...p, retiredAt: nowIso, verdict: p.verdict === "live" ? ("retired" as const) : p.verdict, updatedAt: nowIso };
    put(off);
    retired.push(off);
  }

  return { prompts: [...byId.values()], added, replaced, retired, unchanged, changed: [...changed.values()] };
}

// ---------------------------------------------------------------- reading it

export interface PromptSlot {
  key: string;
  step: string;
  active: EmailPrompt | null;
  past: EmailPrompt[];      // newest first
  /** Drafts written for THIS step. Per Jack (2026-12-03): "saved and drafts
   *  for different prompts to use both for user and system for different
   *  steps in the touchpoint process" — a draft belongs to the step it is
   *  being written for, so it sits with the wording it would replace. */
  drafts: EmailPrompt[];
  /** Every version in this slot with no end date. Normally one; more than
   *  one means the same step was recorded on separate days before versions
   *  existed. Only the newest stays `active`. */
  live: EmailPrompt[];
}
export interface SequenceFile {
  sequence: string;
  sequenceId?: string;
  slots: PromptSlot[];
  /** Drafts not written for any one step. */
  drafts: EmailPrompt[];
  activeCount: number;
  pastCount: number;
  /** Every draft in the file, per step and loose. */
  draftCount: number;
  /** The folder this sequence sits in — its prompts' own `folder`, which
   *  defaults to the product line's label. */
  folder: string;
  /** True when every prompt in the file is archived. */
  archived: boolean;
  archivedCount: number;
  /** The most recent sync that still saw this sequence live in Apollo. */
  lastSeenAt: string | null;
}

/** Apollo models an A/B test as two touches on ONE step, and the slot label
 *  carries that as ", variant A". Per Jack (2026-12-03) "a/b also for
 *  steps": a step and its variants belong together, so they are grouped
 *  rather than rendered as two unrelated rows. */
export function splitStepLabel(step: string): { base: string; variant: string } {
  const m = /^(.*?),\s*variant\s+(\S+)\s*$/i.exec(String(step || "").trim());
  return m ? { base: m[1].trim(), variant: m[2].toUpperCase() } : { base: String(step || "").trim(), variant: "" };
}
/** The step label for a base step and an optional variant — the inverse, so
 *  a draft written as "variant B" lands in the same slot Apollo would use. */
export const stepLabelFor = (base: string, variant: string) =>
  variant.trim() ? `${base.trim()}, variant ${variant.trim().toUpperCase()}` : base.trim();

export interface StepGroup {
  base: string;
  /** One entry per variant, A before B; a step with no A/B has a single
   *  entry whose `variant` is "". */
  variants: { variant: string; slot: PromptSlot }[];
  activeCount: number;
  draftCount: number;
}

/** The touchpoint process for one sequence, in order, each step carrying
 *  its variants. */
export function stepGroups(file: SequenceFile): StepGroup[] {
  const out: StepGroup[] = [];
  for (const slot of file.slots) {
    const { base, variant } = splitStepLabel(slot.step);
    let g = out.find((x) => x.base.toLowerCase() === base.toLowerCase());
    if (!g) { g = { base, variants: [], activeCount: 0, draftCount: 0 }; out.push(g); }
    g.variants.push({ variant, slot });
  }
  for (const g of out) {
    g.variants.sort((a, b) => a.variant.localeCompare(b.variant));
    g.activeCount = g.variants.filter((v) => v.slot.active).length;
    g.draftCount = g.variants.reduce((n, v) => n + v.slot.drafts.length, 0);
  }
  return out;  // file.slots is already in step order
}

const stepRank = (s: string) => {
  const m = /step\s*(\d+)/i.exec(s || "");
  return (m ? Number(m[1]) : 99) * 10 + (/variant\s*b/i.test(s) ? 1 : 0);
};

/** Group every stored prompt into one file per sequence. A sequence that no
 *  longer exists in Apollo still gets its file: the point of keeping the
 *  history is being able to look back at it. */
export function sequenceFiles(prompts: EmailPrompt[]): SequenceFile[] {
  const files = new Map<string, SequenceFile>();
  for (const raw of prompts) {
    const p = withHistoryFields(raw);
    const name = p.sequence || "No sequence";
    let f = files.get(name.toLowerCase());
    if (!f) { f = { sequence: name, slots: [], drafts: [], activeCount: 0, pastCount: 0, draftCount: 0, folder: "", archived: false, archivedCount: 0, lastSeenAt: null }; files.set(name.toLowerCase(), f); }
    if (p.sequenceId) f.sequenceId = p.sequenceId;
    if (!f.folder && p.folder) f.folder = p.folder;
    if (p.archivedAt) f.archivedCount++;
    const key = slotOf(p);
    // A draft naming a step joins that step; one naming none (or a step
    // this sequence doesn't have) stays at the foot of the file rather
    // than inventing a step that isn't in the touchpoint process.
    if (isDraft(p)) {
      if (p.step?.trim()) {
        let slot = f.slots.find((s) => s.key === key);
        if (!slot) { slot = { key, step: p.step, active: null, past: [], drafts: [], live: [] }; f.slots.push(slot); }
        slot.drafts.push(p);
      } else f.drafts.push(p);
      continue;
    }
    let slot = f.slots.find((s) => s.key === key);
    if (!slot) { slot = { key, step: p.step || "—", active: null, past: [], drafts: [], live: [] }; f.slots.push(slot); }
    if (isActive(p)) slot.live.push(p); else slot.past.push(p);
    if (p.lastSeenAt && (!f.lastSeenAt || p.lastSeenAt > f.lastSeenAt)) f.lastSeenAt = p.lastSeenAt;
  }
  for (const f of files.values()) {
    f.slots.sort((a, b) => stepRank(a.step) - stepRank(b.step) || a.step.localeCompare(b.step));
    for (const s of f.slots) {
      // A slot can hold more than one version with no end date: the same step
      // was recorded on two different days before versions existed, each as
      // the live wording of that day. Newest wins; the older ones ran until
      // the next one started, which is the same inference a sync makes, so
      // date them that way rather than drop one off the page.
      s.live.sort((a, b) => String(b.firstSeenAt || b.createdAt).localeCompare(String(a.firstSeenAt || a.createdAt)));
      s.active = s.live[0] || null;
      for (let i = 1; i < s.live.length; i++) {
        const next = s.live[i - 1];
        s.past.push({ ...s.live[i], retiredAt: next.firstSeenAt || next.createdAt });
      }
      s.past.sort((a, b) => String(b.retiredAt || "").localeCompare(String(a.retiredAt || "")));
      s.drafts.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    }
    f.drafts.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    f.activeCount = f.slots.filter((s) => s.active).length;
    f.pastCount = f.slots.reduce((n, s) => n + s.past.length, 0);
    f.draftCount = f.drafts.length + f.slots.reduce((n, s) => n + s.drafts.length, 0);
    const total = f.drafts.length + f.slots.reduce((n, s) => n + s.past.length + s.drafts.length + (s.active ? 1 : 0), 0);
    f.archived = total > 0 && f.archivedCount >= total;
    if (!f.folder) f.folder = lineLabel(lineFromSequenceName(f.sequence));
  }
  // Sequences still live in Apollo first, then by name.
  return [...files.values()].sort((a, b) => (b.activeCount ? 1 : 0) - (a.activeCount ? 1 : 0) || a.sequence.localeCompare(b.sequence));
}

// ------------------------------------------------------------- "for how long"

const DAY = 86_400_000;
const parse = (s?: string | null) => { const t = Date.parse(String(s || "")); return Number.isFinite(t) ? t : null; };

/** How long a version has been, or was, the live wording. `null` when we
 *  cannot say — never a 0 that would read as "never used". */
export function runDays(p: EmailPrompt, nowIso = new Date().toISOString()): number | null {
  const from = parse(p.firstSeenAt || p.createdAt);
  if (from == null) return null;
  const to = parse(p.retiredAt) ?? parse(nowIso);
  if (to == null) return null;
  return Math.max(0, Math.round((to - from) / DAY));
}

export function runLabel(p: EmailPrompt, nowIso = new Date().toISOString()): string {
  const d = runDays(p, nowIso);
  const span = d == null ? "" : d === 0 ? "under a day" : d === 1 ? "1 day" : `${d} days`;
  const on = (s?: string | null) => { const t = parse(s); return t == null ? "?" : new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" }); };
  if (p.retiredAt) return `${on(p.firstSeenAt)} to ${on(p.retiredAt)}${span ? ` · ${span}` : ""}`;
  return `since ${on(p.firstSeenAt)}${span ? ` · ${span}` : ""}`;
}

// --------------------------------------------------------------- folders

export interface PromptFolder {
  name: string;
  files: SequenceFile[];
  activeCount: number;
  draftCount: number;
  archived: boolean;
}

/** Group the sequence files into folders. Per Jack (2026-12-03), the tab
 *  was "too clumped together and messy to sort through": a folder is the
 *  first cut, a sequence the second, a step the third.
 *
 *  A folder holding nothing but archived sequences is marked so the UI can
 *  keep it out of the way without hiding it — "can archvie them or leave
 *  them present" means archived stays reachable, never deleted. */
export function promptFolders(files: SequenceFile[]): PromptFolder[] {
  const out: PromptFolder[] = [];
  for (const f of files) {
    const name = f.folder || "Unfiled";
    let g = out.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!g) { g = { name, files: [], activeCount: 0, draftCount: 0, archived: true }; out.push(g); }
    g.files.push(f);
    g.activeCount += f.activeCount;
    g.draftCount += f.draftCount;
    if (!f.archived) g.archived = false;
  }
  // Live folders first, then by name — an archived folder never sits above
  // one being worked.
  return out.sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name));
}
