/**
 * Push contact names and notes from a Lead List back into Apollo.
 *
 * Per Jack, 2026-12-04: "i want an ability from lists to push an update in
 * apollo for contacts names and notes on that list since i had first name
 * upload issues and new notes scanned", then "need to fix names that didnt
 * pull over the last name but also want this to be a button i click and
 * override to push the new note over".
 *
 * THIS IS THE ONLY PLACE THE PLATFORM EDITS APOLLO CONTACT DATA. The standing
 * rule (2026-12-02) is that nothing writes to Apollo unless Jack says so in
 * that turn; he said so here, for names and notes on a list, and nothing
 * else. It runs only from an explicit click, behind a confirm that states
 * the count.
 *
 * Apollo's own schema calls contacts_update DESTRUCTIVE and says the
 * overwrite "cannot be undone", so:
 *  - only first_name, last_name and the Note custom field are ever sent;
 *  - label_names is NEVER sent. Passing it REPLACES the contact's lists,
 *    which would wipe Apollo-side list membership as a side effect;
 *  - a name is pushed only where Apollo's own looks BROKEN (see nameFix), so
 *    a name someone corrected by hand in Apollo is left alone;
 *  - the contact id always comes from a contacts_search in the same run.
 *    Apollo's schema: "Never use an ID from memory, prior sessions, or
 *    assumptions."
 */
import { apolloHandleFrom, pickContact, isRateLimitError, rateLimitFrom, type LiveHandle } from "./apolloLive";
import { getMcp, getSequenceScannerMcp, describeApolloError } from "./apolloEnrich";
import { FIELD_NOTE } from "./apolloSequences";
import { splitFullName, isNameCredential, stripSnippetPrefix, EXPORT_LABELS } from "./detection";
import { noteWithPrevious, normEmail } from "./leadStore";
import { seenNameKey } from "./seenBefore";
import type { StoredLead } from "./leadStore";

type Rec = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const tidy = (v: string) => v.replace(/\s+/g, " ").trim();

/** What one lead would have pushed, and what Apollo holds now. */
export interface PushPlan {
  key: string;
  contact: string;
  company: string;
  email: string;
  /** From contacts_search in this run. Empty when Apollo has no match. */
  contactId: string;
  /** The name we would set, with the reason Apollo's reads as broken. */
  first?: string;
  last?: string;
  nameReason?: string;
  apolloName?: string;
  /** The scanned note we would set, and what Apollo's Note field holds. */
  note?: string;
  apolloNote?: string;
  /** Set when there is nothing to push, with why. */
  skip?: string;
}

export const hasChange = (p: PushPlan) => !p.skip && !!p.contactId && (!!p.nameReason || p.note !== undefined);

/**
 * The name to set, or null to leave Apollo's alone.
 *
 * Per Jack: "fix names that didnt pull over the last name". A name is only
 * pushed where Apollo's own is broken in one of the ways the bad uploads
 * caused — never merely because ours is spelled differently, which would
 * overwrite a correction someone made in Apollo.
 */
export function nameFix(leadContact: string, c: Rec): { first: string; last: string; reason: string } | null {
  const [first, last] = splitFullName(tidy(leadContact));
  // Our own source name is one word: pushing it would BLANK their last name.
  if (!first || !last) return null;

  const theirFirst = tidy(str(c.first_name));
  const theirLast = tidy(str(c.last_name));

  let reason = "";
  if (!theirLast && /\s/.test(theirFirst)) reason = "whole name sat in First Name";
  else if (!theirLast) reason = "no last name in Apollo";
  else if (isNameCredential(theirLast)) reason = `last name was the credential "${theirLast}"`;
  else if (theirFirst.includes(",")) reason = "comma left in First Name";
  if (!reason) return null;

  // Already right: don't spend a write saying the same thing.
  if (theirFirst === first && theirLast === last) return null;
  return { first, last, reason };
}

/**
 * The note to set, or null to leave Apollo's alone.
 *
 * Per Jack, this is the override: our scanned note REPLACES Apollo's Note
 * field. Our note already carries its own "Previous note (…)" line, so the
 * history travels with it — see lib/leadStore.ts noteWithPrevious.
 */
export function noteFix(lead: StoredLead, c: Rec): { note: string; current: string } | null {
  const note = tidy(noteWithPrevious(lead.notes || ""));
  if (!note) return null;
  const tf = (c.typed_custom_fields as Rec | undefined) ?? {};
  const current = tidy(str(tf[FIELD_NOTE]));
  if (current === note) return null;
  return { note, current };
}

/** One lead's plan, given what Apollo returned for it. */
export function planFor(lead: StoredLead, contacts: Rec[]): PushPlan {
  const base: PushPlan = {
    key: lead.key, contact: lead.contact, company: lead.company, email: lead.email, contactId: "",
  };
  const c = pickContact(lead, contacts);
  if (!c) return { ...base, skip: "Not found in Apollo" };
  const id = str(c.id);
  if (!/^[a-f0-9]{24}$/.test(id)) return { ...base, skip: "Apollo returned no usable contact id" };

  const plan: PushPlan = { ...base, contactId: id };
  plan.apolloName = tidy(`${str(c.first_name)} ${str(c.last_name)}`) || "(no name)";
  const n = nameFix(lead.contact, c);
  if (n) { plan.first = n.first; plan.last = n.last; plan.nameReason = n.reason; }
  const note = noteFix(lead, c);
  if (note) { plan.note = note.note; plan.apolloNote = note.current; }
  if (!plan.nameReason && plan.note === undefined) plan.skip = "Already matches Apollo";
  return plan;
}

export interface PushProgress {
  total: number; done: number; changed: number; skipped: number; errors: number;
  finished: boolean; lastError?: string;
  rateLimitedAt?: string; rateLimitRetrySec?: number; rateLimitWindow?: "minute" | "hour" | "day";
}

/** A write handle, plus the update tool the page's Apollo grant exposes. */
async function writeHandle(): Promise<LiveHandle> {
  const h = await apolloHandleFrom(await getSequenceScannerMcp());
  if (!h.updateTool) {
    throw new Error(
      "This page's Apollo access doesn't include contacts_update, so names and notes can't be pushed. " +
      "It has to be added to the published page's Apollo tools.",
    );
  }
  return h;
}

/**
 * PASS 1 — read only. Looks every lead up and works out what WOULD change.
 * Nothing is written here, so this is safe to run on a whole list.
 */
export async function previewPush(opts: {
  leads: StoredLead[];
  onProgress: (p: PushProgress) => void;
  signal?: AbortSignal;
}): Promise<{ plans: PushPlan[]; progress: PushProgress }> {
  const h = await writeHandle();
  const plans: PushPlan[] = [];
  const p: PushProgress = { total: opts.leads.length, done: 0, changed: 0, skipped: 0, errors: 0, finished: false };

  for (const lead of opts.leads) {
    if (opts.signal?.aborted) break;
    const q = lead.email.includes("@") ? lead.email.trim()
      : tidy(lead.contact).split(" ").length >= 2 ? tidy(lead.contact) : "";
    if (!q) {
      plans.push({ key: lead.key, contact: lead.contact, company: lead.company, email: lead.email, contactId: "", skip: "No email or full name to look up" });
      p.skipped++; p.done++; opts.onProgress({ ...p }); continue;
    }
    try {
      const res = await h.mcp.callTool(h.server, h.contactsTool, { q_keywords: q, per_page: 10 }, { cache: false, signal: opts.signal });
      const list = Array.isArray((res.payload as Rec | undefined)?.contacts) ? ((res.payload as Rec).contacts as Rec[]) : [];
      const plan = planFor(lead, list);
      plans.push(plan);
      if (hasChange(plan)) p.changed++; else p.skipped++;
    } catch (err) {
      if (opts.signal?.aborted) break;
      // Apollo's cap refuses the rest too; stop rather than burn the run.
      if (isRateLimitError(err)) {
        const rl = rateLimitFrom(err);
        p.rateLimitedAt = new Date().toISOString(); p.rateLimitRetrySec = rl.seconds; p.rateLimitWindow = rl.window;
        break;
      }
      p.errors++; p.lastError = describeApolloError(err);
      plans.push({ key: lead.key, contact: lead.contact, company: lead.company, email: lead.email, contactId: "", skip: "Look-up failed" });
    }
    p.done++;
    opts.onProgress({ ...p });
  }
  p.finished = true;
  opts.onProgress({ ...p });
  return { plans, progress: p };
}

export interface PushResult { key: string; contact: string; ok: boolean; what: string; error?: string }

/**
 * PASS 2 — the write. Only the plans handed in are touched, and only the
 * fields that plan carries. The id is the one its own preview search
 * returned in this session.
 */
export async function applyPush(opts: {
  plans: PushPlan[];
  onProgress: (p: PushProgress) => void;
  signal?: AbortSignal;
}): Promise<{ results: PushResult[]; progress: PushProgress }> {
  const h = await writeHandle();
  const results: PushResult[] = [];
  const todo = opts.plans.filter(hasChange);
  const p: PushProgress = { total: todo.length, done: 0, changed: 0, skipped: 0, errors: 0, finished: false };

  for (const plan of todo) {
    if (opts.signal?.aborted) break;
    // Only ever these three fields. Never label_names — it REPLACES lists.
    const input: Rec = { id: plan.contactId };
    const what: string[] = [];
    if (plan.nameReason && plan.first && plan.last) {
      input.first_name = plan.first; input.last_name = plan.last;
      what.push(`name → ${plan.first} ${plan.last}`);
    }
    if (plan.note !== undefined) {
      input.typed_custom_fields = { [FIELD_NOTE]: plan.note };
      what.push("note");
    }
    try {
      await h.mcp.callTool(h.server, h.updateTool!, input, { cache: false, signal: opts.signal });
      results.push({ key: plan.key, contact: plan.contact, ok: true, what: what.join(" · ") });
      p.changed++;
    } catch (err) {
      if (opts.signal?.aborted) break;
      if (isRateLimitError(err)) {
        const rl = rateLimitFrom(err);
        p.rateLimitedAt = new Date().toISOString(); p.rateLimitRetrySec = rl.seconds; p.rateLimitWindow = rl.window;
        break;
      }
      p.errors++; p.lastError = describeApolloError(err);
      results.push({ key: plan.key, contact: plan.contact, ok: false, what: what.join(" · "), error: describeApolloError(err) });
    }
    p.done++;
    opts.onProgress({ ...p });
  }
  p.finished = true;
  opts.onProgress({ ...p });
  return { results, progress: p };
}

/* ---------------------------------------------------------------------
 * Pushing a Lead List into the Apollo list it was the building block for.
 *
 * Per Jack, 2026-12-15: "i create list here download then upload to apollo
 * still will do that for a new csv but i dont want to keep re importing the
 * same batch of leads causing duplicates when i can just push a select
 * amount to apollo that are not there but our now added to the list here".
 *
 * Re-importing the CSV is what creates the duplicates: an import CREATES
 * records. This path never creates a contact. It takes contacts Apollo
 * ALREADY has, by the id its own search returned this run, and adds them to
 * a list by name — and Apollo's own schema says adding a record already on
 * a list is a no-op. So running it twice is harmless by construction, which
 * is the whole point.
 *
 * Anyone Apollo has never seen cannot be added this way (that would be a
 * creation). They are reported by name and still need the CSV.
 * ------------------------------------------------------------------ */

export interface ApolloListInfo { id: string; name: string; count: number; url: string }

/** Jack's own Apollo lists, newest first. Read-only. */
export async function loadApolloLists(q?: string): Promise<ApolloListInfo[]> {
  // Read-only handle: listing Jack's lists only ever reads.
  const h = await apolloHandleFrom(await getMcp());
  if (!h.labelsIndexTool) {
    throw new Error(
      "This page's Apollo access doesn't include labels_index, so your Apollo lists can't be read. " +
      "Add apollo_labels_index to the published page's Apollo tools.",
    );
  }
  const input: Record<string, unknown> = { label_modality: "contacts", per_page: 100 };
  if (q && q.trim()) input.q_name = q.trim();
  const res = await h.mcp.callTool(h.server, h.labelsIndexTool, input, { cache: false });
  const rows = Array.isArray((res.payload as Rec | undefined)?.labels) ? ((res.payload as Rec).labels as Rec[]) : [];
  return rows.map((r) => ({
    id: String(r.id ?? ""),
    name: String(r.name ?? ""),
    count: typeof r.cached_count === "number" ? r.cached_count : 0,
    url: String(r.app_url ?? ""),
  })).filter((r) => r.id && r.name);
}

/** Apollo creates a list it has never seen, so a typo would silently make a
 *  new one. Every push is checked against the real index first. */
export async function apolloListExists(name: string): Promise<ApolloListInfo | null> {
  const want = name.trim().toLowerCase();
  if (!want) return null;
  const hits = await loadApolloLists(name);
  return hits.find((l) => l.name.trim().toLowerCase() === want) ?? null;
}

/* ---------------------------------------------------------------------
 * Cross-checking a Lead List against ONE Apollo list.
 *
 * Per Jack, 2026-12-15: "i want to cross check the list i select here
 * against the csv i want to see in apollo and see if the leads i add to the
 * list here are missing in that specific selected csv" — his own example
 * being 164 leads from three November files that were not on the existing
 * November Dynamics list.
 *
 * READ-ONLY. contacts_search takes contact_label_ids, so a list's real
 * membership can be read for free (no credits) and compared here. Nothing
 * below calls a write tool.
 * ------------------------------------------------------------------ */

/** Apollo's own display ceiling: 100 per page, 500 pages. */
const MEMBER_PAGE = 100;
const MEMBER_MAX_PAGES = 500;

/** Who is on one Apollo list right now. A SNAPSHOT — `at` is when it was
 *  read, and the panel says so rather than implying it stays true. */
export interface ApolloListMembers {
  listId: string;
  ids: Set<string>;
  emails: Set<string>;
  /** Full name + company, for a contact whose email we don't hold. */
  nameKeys: Set<string>;
  read: number;
  total: number;
  /** The list is past Apollo's 50,000-record display cap, so `read` is
   *  short of `total` and a few members may read as missing. */
  truncated: boolean;
  at: string;
}

/**
 * Reads every contact on one Apollo list. Free, but it pages at 100, so a
 * 5,000-member list is 50 searches — `onProgress` drives a progress line and
 * `signal` stops it.
 */
export async function readApolloListMembers(opts: {
  listId: string;
  onProgress?: (read: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<ApolloListMembers> {
  // The READ-ONLY handle on purpose: this only ever searches. Jack,
  // 2026-12-15: "nothing should be sent to apollo without me manually doing
  // so" — a cross-check cannot be the thing that writes.
  const h = await apolloHandleFrom(await getMcp());
  const out: ApolloListMembers = {
    listId: opts.listId, ids: new Set(), emails: new Set(), nameKeys: new Set(),
    read: 0, total: 0, truncated: false, at: new Date().toISOString(),
  };
  if (!/^[a-f0-9]{24}$/.test(opts.listId)) return out;

  for (let page = 1; page <= MEMBER_MAX_PAGES; page++) {
    if (opts.signal?.aborted) break;
    const res = await h.mcp.callTool(
      h.server, h.contactsTool,
      {
        contact_label_ids: [opts.listId],
        per_page: MEMBER_PAGE,
        page,
        referenced: true,
        fields: [{ contacts: ["id", "email", "name", "organization_name"] }],
      },
      { cache: false, signal: opts.signal },
    );
    const payload = (res.payload ?? {}) as Rec;
    const rows = Array.isArray(payload.contacts) ? (payload.contacts as Rec[]) : [];
    const pag = (payload.pagination ?? {}) as Rec;
    if (typeof pag.total_entries === "number") out.total = pag.total_entries;

    for (const r of rows) {
      const id = str(r.id);
      if (id) out.ids.add(id);
      const em = normEmail(r.email);
      if (em.includes("@")) out.emails.add(em);
      const nk = seenNameKey(r.name, r.organization_name);
      if (nk) out.nameKeys.add(nk);
    }
    out.read += rows.length;
    opts.onProgress?.(out.read, out.total || out.read);

    const pages = typeof pag.total_pages === "number" ? pag.total_pages : 0;
    if (!rows.length || (pages && page >= pages)) break;
    if (page === MEMBER_MAX_PAGES) out.truncated = true;
  }
  if (out.total && out.read < out.total && !opts.signal?.aborted) out.truncated = true;
  return out;
}

/** Is this lead already on that Apollo list? Apollo's own contact id first,
 *  then email, then full name at the same company — the platform's usual
 *  matching order. */
export function onApolloList(m: ApolloListMembers | null, p: PushPlan): boolean {
  if (!m) return false;
  if (p.contactId && m.ids.has(p.contactId)) return true;
  const em = normEmail(p.email);
  if (em.includes("@") && m.emails.has(em)) return true;
  const nk = seenNameKey(p.contact, p.company);
  return !!nk && m.nameKeys.has(nk);
}

export interface ListPushPlan {
  /** Plans whose contact Apollo already has — these are what CAN be added. */
  addable: PushPlan[];
  /** On the Lead List but unknown to Apollo: a CSV import is the only way
   *  in, because adding them would mean CREATING them. */
  missing: PushPlan[];
  /** Of `addable`, the ones already on the chosen Apollo list. Empty until
   *  that list's members have been read. */
  onList: PushPlan[];
  /** Of `addable`, the ones NOT on it yet — the only leads ever sent. */
  toAdd: PushPlan[];
  /** True once members have been read, so the UI can tell "none missing"
   *  apart from "not checked yet". */
  checked: boolean;
}

/** Split a preview's plans into what this path can and cannot do, and —
 *  once the chosen list's members are in hand — who is actually missing. */
export function splitForListPush(plans: PushPlan[], members?: ApolloListMembers | null): ListPushPlan {
  const addable: PushPlan[] = [];
  const missing: PushPlan[] = [];
  for (const p of plans) (p.contactId ? addable : missing).push(p);

  const onList: PushPlan[] = [];
  const toAdd: PushPlan[] = [];
  if (members) for (const p of addable) (onApolloList(members, p) ? onList : toAdd).push(p);

  return { addable, missing, onList, toAdd: members ? toAdd : [], checked: !!members };
}

export interface ListPushResult {
  added: number;
  /** Apollo's own link to the list it put them on. */
  url: string;
  errors: string[];
}

const ADD_CHUNK = 100;

/**
 * Adds already-known Apollo contacts to a named Apollo list.
 *
 * `listName` MUST have been confirmed with apolloListExists first — this
 * refuses to be the thing that invents a list off a typo.
 */
export async function addToApolloList(opts: {
  plans: PushPlan[];
  listName: string;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<ListPushResult> {
  const h = await apolloHandleFrom(await getSequenceScannerMcp());
  if (!h.labelsAddTool) {
    throw new Error(
      "This page's Apollo access doesn't include labels_add_entity_ids_to_label_names, so leads can't be " +
      "pushed into an Apollo list. Add apollo_labels_add_entity_ids_to_label_names to the published page's Apollo tools.",
    );
  }
  const name = opts.listName.trim();
  if (!name) throw new Error("No Apollo list named.");

  // Ids only from this run's own searches, per Apollo's schema.
  const ids = [...new Set(opts.plans.map((p) => p.contactId).filter((id) => /^[a-f0-9]{24}$/.test(id)))];
  if (!ids.length) return { added: 0, url: "", errors: [] };

  const errors: string[] = [];
  let added = 0;
  let url = "";
  for (let i = 0; i < ids.length; i += ADD_CHUNK) {
    if (opts.signal?.aborted) break;
    const chunk = ids.slice(i, i + ADD_CHUNK);
    try {
      const res = await h.mcp.callTool(
        h.server, h.labelsAddTool,
        { entity_ids: chunk, label_names: [name], modality: "contacts" },
        { cache: false, signal: opts.signal },
      );
      const labels = Array.isArray((res.payload as Rec | undefined)?.labels) ? ((res.payload as Rec).labels as Rec[]) : [];
      if (!url && labels.length) url = String(labels[0].app_url ?? "");
      added += chunk.length;
    } catch (err) {
      errors.push(describeApolloError(err));
    }
    opts.onProgress?.(Math.min(i + ADD_CHUNK, ids.length), ids.length);
  }
  return { added, url, errors };
}

/* ---------------------------------------------------------------------
 * The Apollo CSV import file.
 *
 * Per Jack, 2026-12-15: "the push and upload to apollo needs to give me a
 * csv file that is in apollos csv imports to add to", "this list needs to
 * map to a selected csv to add to it", "and be able to update notes also".
 *
 * Two files come out of this, both for Apollo's own CSV importer and
 * neither needing a write grant:
 *   1. ADD    — the people Apollo has never seen. They cannot be added by
 *               API (that would be creating them), so they come as a file.
 *   2. NOTES  — the people Apollo already has, with today's scanned note.
 *               Apollo's import matches an existing contact on email and
 *               updates it, so this is how a note is rewritten without
 *               apollo_contacts_update (which the live page's grant does
 *               not carry — see CLAUDE.md 2026-12-15).
 *
 * Both carry a Lists column naming the Apollo list, so the import files
 * them into the list Jack picked rather than leaving it to the mapping
 * screen. Apollo's importer also offers a list picker of its own; the
 * column just means it is already filled in.
 * ------------------------------------------------------------------ */

/** The ten Main Scanner columns Apollo already imports, plus the list. */
export const APOLLO_IMPORT_LABELS = [...EXPORT_LABELS, "Lists"] as const;
export type ApolloImportRow = Record<(typeof APOLLO_IMPORT_LABELS)[number], string>;

/**
 * One lead in Apollo's import shape.
 *
 * The Notes column is the SCANNED note alone — deliberately not the
 * "Apollo: <standing> · …" form `listRowFor` builds for a status export.
 * That prefix is this platform's own read of where the lead stands; a note
 * being written INTO Apollo should carry what the lead said, not what we
 * think of it.
 */
export function apolloImportRow(lead: StoredLead, listName: string): ApolloImportRow {
  const [first, last] = splitFullName(lead.contact || "");
  return {
    "First Name": first,
    "Last Name": last,
    Title: lead.title || "",
    "Company Name": lead.company || "",
    Email: lead.email || "",
    "Work Direct Phone": lead.phone || "",
    "Mobile Phone": lead.mobilePhone || "",
    "Number of Employees": "",
    "Product Area": lead.productArea || "",
    Notes: stripSnippetPrefix(noteWithPrevious(lead.notes || "")),
    Lists: listName,
  };
}

/** Rows for the notes-update file: only leads Apollo can match, which
 *  means only leads carrying an email. One without is reported, never
 *  written — an import row Apollo cannot match would silently CREATE a
 *  duplicate instead of updating anyone. */
export function notesUpdateRows(leads: StoredLead[], listName: string): {
  rows: ApolloImportRow[];
  noEmail: number;
} {
  const rows: ApolloImportRow[] = [];
  let noEmail = 0;
  for (const l of leads) {
    if (!normEmail(l.email).includes("@")) { noEmail++; continue; }
    rows.push(apolloImportRow(l, listName));
  }
  return { rows, noEmail };
}
