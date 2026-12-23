// Network side of Follow-ups: Apollo calls + users through the viewer's
// own Apollo connector, Outlook drafts through the viewer's Microsoft 365
// connector, and the email draft through the `sample` capability. All of
// it runs only on an explicit click — nothing pulls in the background.
//
// Apollo's phone-call search has NO outcome or date filter. The only way
// to get "Info Requested calls in the last 7 days" is to page newest-first
// and stop once a page reaches past the range start, filtering locally.
// Call reads cost 0 Apollo credits.
import { useCapability, describeConnectorError, type ClaudeMcpNamespace, type ClaudeSampleFn } from "./runtime";

const getMcp = () => useCapability<ClaudeMcpNamespace>("mcp");
const describeApolloError = (err: unknown) => describeConnectorError(err, "Apollo");
import type { ApolloCall, CallOutcomeFacet, EmailHistory, PastEmail } from "./followups";
import { callTimeMs } from "./followups";

export const MAX_PAGES = 60;
const PER_PAGE_TRY = [100, 50, 25];

export interface ApolloUser {
  id: string;
  name: string;
}

interface ServerHandle {
  server: string;
  tool: string;
}

async function findTool(mcp: ClaudeMcpNamespace, serverHint: RegExp, toolHint: string): Promise<ServerHandle | null> {
  const { servers } = await mcp.listTools();
  for (const s of servers) {
    if (!serverHint.test(s.server)) continue;
    const t = s.tools.find((x) => x.name.toLowerCase().includes(toolHint));
    if (t) return { server: s.server, tool: t.name };
  }
  return null;
}

// Some connectors hand back the JSON as a string; normalize once.
function payloadOf(result: { payload?: unknown }): Record<string, unknown> {
  let p: unknown = result?.payload;
  if (typeof p === "string") {
    try { p = JSON.parse(p); } catch { return {}; }
  }
  return p && typeof p === "object" ? (p as Record<string, unknown>) : {};
}

export class FollowUpError extends Error {}

async function requireMcp(): Promise<ClaudeMcpNamespace> {
  const mcp = await getMcp();
  if (!mcp) throw new FollowUpError("Apollo isn't available in this view. Open the platform from claude.ai to pull calls.");
  return mcp;
}

async function requireApollo(mcp: ClaudeMcpNamespace, toolHint: string): Promise<ServerHandle> {
  let h: ServerHandle | null;
  try {
    h = await findTool(mcp, /apollo/i, toolHint);
  } catch (err) {
    throw new FollowUpError(describeApolloError(err));
  }
  if (!h) throw new FollowUpError("Apollo isn't connected, or this page wasn't granted its call tools. Check claude.ai Settings → Connectors.");
  return h;
}

/* ------------------------------------------------------------------ */
/* Users                                                               */
/* ------------------------------------------------------------------ */

export async function loadApolloUsers(): Promise<{ me: ApolloUser | null; users: ApolloUser[] }> {
  const mcp = await requireMcp();
  let me: ApolloUser | null = null;
  const users: ApolloUser[] = [];
  try {
    const prof = await requireApollo(mcp, "users_api_profile");
    const p = payloadOf(await mcp.callTool(prof.server, prof.tool, {}));
    if (typeof p.id === "string") {
      me = { id: p.id, name: `${p.first_name || ""} ${p.last_name || ""}`.trim() || "Me" };
    }
  } catch {
    // Not fatal: the Owner picker still works without a "Me" default.
  }
  try {
    const search = await requireApollo(mcp, "users_search");
    for (let page = 1; page <= 5; page++) {
      const p = payloadOf(await mcp.callTool(search.server, search.tool, { page, per_page: 50 }));
      const list = Array.isArray(p.users) ? (p.users as Record<string, unknown>[]) : [];
      for (const u of list) {
        if (typeof u.id !== "string" || u.deleted === true) continue;
        users.push({ id: u.id, name: String(u.name || `${u.first_name || ""} ${u.last_name || ""}`).trim() || "Unnamed" });
      }
      const pag = p.pagination as { total_pages?: number } | undefined;
      if (!pag?.total_pages || page >= pag.total_pages) break;
    }
  } catch {
    // Same: the picker falls back to "Me" + "Everyone".
  }
  for (const k of KNOWN_REPS) if (!users.some((u) => u.id === k.id)) users.push(k);
  users.sort((a, b) => a.name.localeCompare(b.name));
  return { me, users };
}

// The only reps this tool is for (Jack: "just Carly and Jack is all that
// is needed here"). The Rep picker offers these and nobody else, and the
// combined option pulls only their calls.
export const KNOWN_REPS: ApolloUser[] = [
  { id: "68bf4ba5f68a0600194acd11", name: "Jack Snellgrove" },
  { id: "6a738903389433001cdab5da", name: "Carly Parks" },
];

/* ------------------------------------------------------------------ */
/* Email history: has anyone on the team emailed this person?          */
/* ------------------------------------------------------------------ */

// Two sources, read only:
// - Apollo activity history for the contact (emails sent from Apollo by
//   anyone on the team, so Carly's Apollo emails show up here).
// - The viewer's own Outlook (emails they sent to the person's address).
//   Another rep's Outlook mailbox isn't visible from this connector.
// An Outlook hit counts as an email we sent only when it went out: never a
// draft (isDraft, a Drafts folder, or the draft this tool made for the row).
export function isOurSentEmail(m: Record<string, unknown>, email: string, skipIds: (string | null | undefined)[] = []): boolean {
  const at = (m.sentDateTime || m.receivedDateTime) as string | undefined;
  const sender = String(m.sender || "").toLowerCase();
  if (!at || !sender || sender === email.toLowerCase()) return false; // their own emails aren't ours
  if (m.isDraft === true || m.isDraft === "true") return false;
  const folder = [m.parentFolder, m.parentFolderName, m.folder, m.folderName]
    .map((f) => (f && typeof f === "object" ? (f as { displayName?: unknown; name?: unknown }).displayName ?? (f as { name?: unknown }).name : f))
    .filter((f) => typeof f === "string")
    .join(" ");
  if (/\bdrafts?\b/i.test(folder)) return false;
  const ids = skipIds.filter((x): x is string => !!x);
  if (ids.length && [m.id, m.messageId, m.message_id, m.webLink].some((x) => typeof x === "string" && ids.includes(x))) return false;
  return true;
}

export async function loadEmailHistory(
  contactId: string | null,
  email: string,
  users: ApolloUser[],
  skipIds: (string | null | undefined)[] = []
): Promise<EmailHistory> {
  const mcp = await getMcp();
  const out: EmailHistory = { checkedAt: new Date().toISOString(), emails: [], errors: [] };
  if (!mcp) { out.errors.push("Not available in this view."); return out; }
  const nameOf = (id: unknown) => users.find((u) => u.id === id)?.name || "Someone on your team";

  if (contactId) {
    try {
      const h = await findTool(mcp, /apollo/i, "contacts_activity_history");
      if (!h) out.errors.push("Apollo email history isn't granted to this page.");
      else {
        const p = payloadOf(await mcp.callTool(h.server, h.tool, { contact_id: contactId, types: ["emailer_message"], later_than_date: "2020-01-01T00:00:00Z", per_page: 20 }));
        const acts = Array.isArray(p.activities) ? (p.activities as Record<string, unknown>[]) : [];
        for (const a of acts) {
          if (a.type && a.type !== "emailer_message") continue;
          const at = typeof a.completed_at === "string" ? a.completed_at : null;
          if (!at) continue; // scheduled/failed/draft, not sent
          out.emails.push({ at, subject: typeof a.subject === "string" ? a.subject : undefined, by: nameOf(a.user_id), source: "apollo" });
        }
      }
    } catch (err) {
      out.errors.push(describeConnectorError(err, "Apollo"));
    }
  }

  if (email) {
    try {
      const h = await findTool(mcp, /microsoft|outlook|m365|office/i, "email_search");
      if (!h) out.errors.push("Outlook search isn't granted to this page.");
      else {
        const res = await mcp.callTool(h.server, h.tool, { recipient: email, limit: 25 });
        for (const m of outlookResultItems(res)) {
          if (!isOurSentEmail(m, email, skipIds)) continue;
          const at = (m.sentDateTime || m.receivedDateTime) as string;
          const link = typeof m.webLink === "string" && m.webLink.startsWith("https://") ? m.webLink : undefined;
          const summary = typeof m.summary === "string" ? m.summary.replace(/\s+/g, " ").trim().slice(0, 400) : undefined;
          out.emails.push({ at, subject: typeof m.subject === "string" ? m.subject : undefined, by: String(m.senderName || m.sender), source: "outlook", webLink: link, summary: summary || undefined });
        }
      }
    } catch (err) {
      out.errors.push(describeConnectorError(err, "Microsoft 365"));
    }
    // Their replies: emails FROM them, so a next date they set in a reply
    // reaches the follow-up card. Read only.
    try {
      const h = await findTool(mcp, /microsoft|outlook|m365|office/i, "email_search");
      if (h) {
        const res = await mcp.callTool(h.server, h.tool, { sender: email, limit: 25 });
        const replies: PastEmail[] = [];
        for (const m of outlookResultItems(res)) {
          const at = (m.receivedDateTime || m.sentDateTime) as string | undefined;
          if (!at || String(m.sender || "").toLowerCase() !== email.toLowerCase()) continue;
          const link = typeof m.webLink === "string" && m.webLink.startsWith("https://") ? m.webLink : undefined;
          const summary = typeof m.summary === "string" ? m.summary.replace(/\s+/g, " ").trim().slice(0, 1500) : undefined;
          replies.push({ at, subject: typeof m.subject === "string" ? m.subject : undefined, by: String(m.senderName || m.sender), source: "outlook", webLink: link, summary: summary || undefined });
        }
        replies.sort((a, b) => b.at.localeCompare(a.at));
        out.replies = replies;
      }
    } catch (err) {
      out.errors.push(describeConnectorError(err, "Microsoft 365"));
    }
  }
  out.emails.sort((a, b) => b.at.localeCompare(a.at));
  return out;
}

// Outlook search results arrive as an array, a wrapped list, or (one hit)
// a single message object. Read all three.
// The live Microsoft 365 connector answers with one JSON text block per
// email (seen Dec 15, 2026: {"sender","senderName","subject",
// "receivedDateTime"} blocks, then a paging block). Read the structured
// payload when there is one, else every text block.
export function outlookResultItems(res: unknown): Record<string, unknown>[] {
  const r = (res || {}) as { payload?: unknown; structuredContent?: unknown; content?: unknown };
  const fromPayload = outlookItems(r.payload ?? r.structuredContent);
  if (fromPayload.length) return fromPayload;
  const out: Record<string, unknown>[] = [];
  const blocks = Array.isArray(r.content) ? r.content : [];
  for (const b of blocks) {
    const text = b && typeof b === "object" ? (b as { text?: unknown }).text : null;
    if (typeof text !== "string") continue;
    out.push(...outlookItems(text));
    // Several objects glued in one block: split on "}{".
    if (!outlookItems(text).length && /\}\s*\{/.test(text)) {
      for (const part of text.replace(/\}\s*\{/g, "}\u0000{").split("\u0000")) out.push(...outlookItems(part));
    }
  }
  return out;
}

export function outlookItems(payload: unknown): Record<string, unknown>[] {
  let p: unknown = payload;
  if (typeof p === "string") { try { p = JSON.parse(p); } catch { return []; } }
  if (Array.isArray(p)) return p.filter((x) => x && typeof x === "object" && "subject" in (x as object)) as Record<string, unknown>[];
  if (p && typeof p === "object") {
    const o = p as Record<string, unknown>;
    for (const k of ["messages", "value", "results", "items", "emails"]) if (Array.isArray(o[k])) return outlookItems(o[k]);
    if ("subject" in o) return [o];
  }
  return [];
}

/* ------------------------------------------------------------------ */
/* Calls                                                               */
/* ------------------------------------------------------------------ */

export interface CallPullProgress {
  pages: number;
  scanned: number;
  oldestMs: number | null;
}

export interface CallPullResult {
  calls: ApolloCall[];
  facets: CallOutcomeFacet[];
  pages: number;
  scanned: number;
  reachedStart: boolean;
  hitCap: boolean;
}

// Just the disposition list: one 1-row page, read for its facets. Used to
// fill the Disposition picker before the first pull. 0 credits.
export async function loadOutcomes(): Promise<CallOutcomeFacet[]> {
  const mcp = await requireMcp();
  const h = await requireApollo(mcp, "phone_calls_search");
  try {
    const p = payloadOf(await mcp.callTool(h.server, h.tool, { page: 1, per_page: 1 }));
    const fac = (p.faceting as { phone_call_stats_facets?: CallOutcomeFacet[] } | undefined)?.phone_call_stats_facets;
    return Array.isArray(fac) ? fac.filter((f) => f && f.value && f.value !== "active") : [];
  } catch (err) {
    throw new FollowUpError(describeApolloError(err));
  }
}

export async function pullCallsSince(opts: {
  startMs: number;
  userId: string | null;
  onProgress?: (p: CallPullProgress) => void;
  maxPages?: number;
}): Promise<CallPullResult> {
  const mcp = await requireMcp();
  const h = await requireApollo(mcp, "phone_calls_search");
  const maxPages = opts.maxPages ?? MAX_PAGES;

  const calls: ApolloCall[] = [];
  let facets: CallOutcomeFacet[] = [];
  let perPageIdx = 0;
  let page = 1;
  let pages = 0;
  let reachedStart = false;
  let oldestMs: number | null = null;

  while (pages < maxPages) {
    const input: Record<string, unknown> = {
      page,
      per_page: PER_PAGE_TRY[perPageIdx],
      sort_by_field: "start_time",
      sort_ascending: false,
    };
    if (opts.userId) input.user_id = opts.userId;
    let p: Record<string, unknown>;
    try {
      p = payloadOf(await mcp.callTool(h.server, h.tool, input));
    } catch (err) {
      // A too-large page size is the one failure worth stepping down from,
      // and only on the very first page — after that the size is known good.
      if (page === 1 && perPageIdx < PER_PAGE_TRY.length - 1 && (err as { code?: string })?.code === "tool_error") {
        perPageIdx++;
        continue;
      }
      throw new FollowUpError(describeApolloError(err));
    }
    pages++;
    if (page === 1) {
      const fac = (p.faceting as { phone_call_stats_facets?: CallOutcomeFacet[] } | undefined)?.phone_call_stats_facets;
      facets = Array.isArray(fac) ? fac.filter((f) => f && f.value && f.value !== "active") : [];
    }
    const batch = Array.isArray(p.phone_calls) ? (p.phone_calls as ApolloCall[]) : [];
    calls.push(...batch);
    for (const c of batch) {
      const t = callTimeMs(c);
      if (t && (oldestMs === null || t < oldestMs)) oldestMs = t;
    }
    opts.onProgress?.({ pages, scanned: calls.length, oldestMs });
    if (batch.length === 0) { reachedStart = true; break; }
    if (oldestMs !== null && oldestMs < opts.startMs) { reachedStart = true; break; }
    const pag = p.pagination as { total_pages?: number } | undefined;
    if (pag?.total_pages && page >= pag.total_pages) { reachedStart = true; break; }
    page++;
  }
  return { calls, facets, pages, scanned: calls.length, reachedStart, hitCap: !reachedStart };
}

/* ------------------------------------------------------------------ */
/* Outlook draft — create only, never send                             */
/* ------------------------------------------------------------------ */

export async function outlookAvailable(): Promise<boolean> {
  const mcp = await getMcp();
  if (!mcp) return false;
  try {
    return !!(await findTool(mcp, /microsoft|outlook|m365|office/i, "create_draft"));
  } catch {
    return false;
  }
}

export async function createOutlookDraft(msg: { to: string; subject: string; body: string }): Promise<{ id: string | null; webLink: string | null }> {
  const mcp = await getMcp();
  if (!mcp) throw new FollowUpError("Outlook isn't available in this view. Use Copy instead.");
  let h: ServerHandle | null;
  try {
    h = await findTool(mcp, /microsoft|outlook|m365|office/i, "create_draft");
  } catch (err) {
    throw new FollowUpError(describeConnectorError(err, "Microsoft 365"));
  }
  if (!h) throw new FollowUpError("Microsoft 365 isn't connected to this page. Use Copy, or connect it in claude.ai Settings → Connectors.");
  const input: Record<string, unknown> = { subject: msg.subject, body: msg.body, bodyType: "text" };
  if (msg.to) input.to = [msg.to];
  let p: Record<string, unknown>;
  try {
    p = payloadOf(await mcp.callTool(h.server, h.tool, input));
  } catch (err) {
    throw new FollowUpError(describeConnectorError(err, "Microsoft 365"));
  }
  // The documented response is "the draft's immutable message id and a
  // webLink". Exact key names were not observed (creating a real draft just
  // to learn its shape isn't acceptable), so read the plausible spellings.
  const pick = (...keys: string[]) => {
    for (const k of keys) if (typeof p[k] === "string" && p[k]) return p[k] as string;
    return null;
  };
  const webLink = pick("webLink", "web_link", "weblink", "url");
  return {
    id: pick("id", "messageId", "message_id", "draftId", "draft_id"),
    webLink: webLink && webLink.startsWith("https://") ? webLink : null,
  };
}

/* ------------------------------------------------------------------ */
/* AI draft through `sample`                                           */
/* ------------------------------------------------------------------ */

export async function getSample(): Promise<ClaudeSampleFn | null> {
  return useCapability<ClaudeSampleFn>("sample");
}

export function describeSampleError(err: unknown): string {
  const code = (err as { code?: string })?.code;
  if (code === "not_granted") return "Claude drafting was declined for this page. Using the template instead.";
  if (code === "rate_limited") return "Too many drafts at once. Wait a moment, then try again.";
  const m = (err as { message?: string })?.message;
  return m ? `Draft failed: ${m}` : "Draft failed.";
}

/* ------------------------------------------------------------------ */
/* Access: Jack and Carly only                                         */
/* ------------------------------------------------------------------ */

export type AccessCheck =
  | { status: "ok"; user: ApolloUser }
  | { status: "denied"; user: ApolloUser | null }
  | { status: "unavailable" | "error"; message: string };

// Who is this, according to their own Apollo connector? Only the Apollo
// users in KNOWN_REPS (Jack, Carly) get in. claude.ai sharing still decides
// who can open the page at all; this narrows it to the two of them.
export async function checkAccess(): Promise<AccessCheck> {
  const mcp = await getMcp();
  if (!mcp) return { status: "unavailable", message: "Open this from claude.ai with your Apollo connector connected." };
  try {
    const prof = await requireApollo(mcp, "users_api_profile");
    const p = payloadOf(await mcp.callTool(prof.server, prof.tool, {}));
    if (typeof p.id !== "string") return { status: "error", message: "Apollo didn't say who you are. Try again." };
    const user: ApolloUser = { id: p.id, name: `${p.first_name || ""} ${p.last_name || ""}`.trim() || "you" };
    return KNOWN_REPS.some((u) => u.id === p.id) ? { status: "ok", user } : { status: "denied", user };
  } catch (err) {
    return { status: "error", message: err instanceof FollowUpError ? err.message : describeApolloError(err) };
  }
}

/* ------------------------------------------------------------------ */
/* Connection status (bottom-left panel)                               */
/* ------------------------------------------------------------------ */

export type ConnState = "ok" | "broken" | "pending" | "off";
export interface ConnStatus { name: string; state: ConnState; detail: string }

// One read of what this page can reach, without calling any tool (listing
// never asks the viewer anything). Trellus has no connector yet, so it
// reads "Not set up" until one is added in claude.ai.
export async function connectionStatus(): Promise<ConnStatus[]> {
  const mcp = await getMcp();
  const rows: [string, RegExp][] = [["Apollo", /apollo/i], ["Outlook", /microsoft|outlook|m365|office/i], ["Trellus", /trellus/i]];
  if (!mcp) return rows.map(([name]) => ({ name, state: "off" as ConnState, detail: "Open from claude.ai to connect" }));
  let servers: { server: string; authStatus: string; tools: { name: string }[] }[] = [];
  try {
    servers = (await mcp.listTools()).servers || [];
  } catch (err) {
    const msg = describeConnectorError(err, "the connectors");
    return rows.map(([name]) => ({ name, state: "broken" as ConnState, detail: msg }));
  }
  return rows.map(([name, re]) => {
    const s = servers.find((x) => re.test(x.server));
    if (!s) return { name, state: name === "Trellus" ? "off" : "broken", detail: name === "Trellus" ? "Not set up yet" : "Not connected in claude.ai" };
    if (s.authStatus === "needs_reauth") return { name, state: "broken", detail: "Sign in again in claude.ai Settings, Connectors" };
    if (!s.tools.length) return { name, state: "broken", detail: "Connected, but not allowed for this page" };
    if (s.authStatus === "connected") return { name, state: "ok", detail: "Connected" };
    return { name, state: "pending", detail: "Asks to allow on first use" };
  });
}

/* ------------------------------------------------------------------ */
/* Trellus (official connector: mcp.trellus.ai/rpt/mcp)                */
/* ------------------------------------------------------------------ */

import { parseTrellusSession, trellusSessionId, type TrellusCall } from "./trellus";

// Pulls the full Trellus record for one call through the viewer's own
// Trellus connector (trellus_get_session), and shapes the transcript.
// Read only. Phone numbers stay redacted.
export async function loadTrellusCall(trellusUrl: string | null, repLabel: string, prospectLabel: string): Promise<TrellusCall> {
  const id = trellusSessionId(trellusUrl);
  if (!id) throw new FollowUpError("This call has no Trellus recording link.");
  const mcp = await getMcp();
  if (!mcp) throw new FollowUpError("Trellus isn't available in this view. Open the page from claude.ai.");
  let h: ServerHandle | null;
  try {
    h = await findTool(mcp, /trellus/i, "get_session");
  } catch (err) {
    throw new FollowUpError(describeConnectorError(err, "Trellus"));
  }
  if (!h) throw new FollowUpError("Trellus isn't connected. Add it in claude.ai Settings, Connectors (https://mcp.trellus.ai/rpt/mcp), named Trellus.");
  let result: { payload?: unknown; content?: unknown };
  try {
    result = await mcp.callTool(h.server, h.tool, { session_id: id, redact_phone_numbers: true });
  } catch (err) {
    throw new FollowUpError(describeConnectorError(err, "Trellus"));
  }
  const parsed = parseTrellusSession(result, repLabel, prospectLabel);
  if (!parsed) throw new FollowUpError("Trellus answered, but the call record couldn't be read.");
  return parsed;
}

/* ------------------------------------------------------------------ */
/* Connection agent: real health checks                               */
/* ------------------------------------------------------------------ */

// Jack: "add an agent to manage these and show their health status".
// Listing only says a connector is attached; this makes one real,
// read-only call to each and reports what actually happened, with the
// exact fix when it fails. Nothing here writes anywhere.
export interface ConnHealth extends ConnStatus {
  fix?: string;
  ms?: number;
  checkedAt: string;
}

interface Probe {
  name: string;
  server: RegExp;
  tool: string; // exact tool name, declared in the page's manifest
  args: Record<string, unknown>;
  read: (payload: Record<string, unknown>) => { ok: boolean; detail: string; fix?: string };
  missingFix: string;
}

// Mail.ReadWrite covers Mail.Read. Scopes may come fully qualified
// (https://graph.microsoft.com/Mail.ReadWrite), so compare the last part.
export function missingMailScopes(granted: unknown[]): string[] {
  const have = new Set((Array.isArray(granted) ? granted : []).map((x) => String(x).split("/").pop()!.toLowerCase()));
  const write = have.has("mail.readwrite");
  const out: string[] = [];
  if (!have.has("mail.read") && !write) out.push("Mail.Read");
  if (!write) out.push("Mail.ReadWrite");
  return out;
}

const PROBES: Probe[] = [
  {
    name: "Apollo",
    server: /apollo/i,
    tool: "apollo_users_api_profile",
    args: {},
    read: (p) => {
      const u = (p.user || p) as { name?: string; first_name?: string };
      const who = u?.name || u?.first_name;
      return { ok: true, detail: who ? `Signed in as ${who}` : "Answering" };
    },
    missingFix: "Connect Apollo.io in claude.ai Settings, Connectors.",
  },
  {
    name: "Outlook",
    server: /^microsoft 365$|outlook/i,
    tool: "get_granted_scopes",
    args: {},
    read: (p) => {
      const need = missingMailScopes((p.grantedScopes || p.scopes || []) as unknown[]);
      return need.length
        ? { ok: false, detail: `Missing ${need.join(", ")}`, fix: "Reconnect Microsoft 365 in claude.ai Settings, Connectors, and approve mail access." }
        : { ok: true, detail: "Mail read and drafts allowed" };
    },
    missingFix: "Connect Microsoft 365 in claude.ai Settings, Connectors.",
  },
  {
    name: "Trellus",
    server: /trellus/i,
    tool: "trellus_bootstrap",
    args: {},
    read: () => ({ ok: true, detail: "Transcripts available" }),
    missingFix: "In claude.ai: Settings, Connectors, Add custom connector. Name it Trellus, URL https://mcp.trellus.ai/rpt/mcp, then sign in with Trellus. The claude mcp add command only sets it up in a local Claude Code, not in claude.ai.",
  },
];

const fixFor = (code: string | undefined, name: string, missing: string): string | undefined => {
  if (code === "needs_reauth") return `Reconnect ${name === "Outlook" ? "Microsoft 365" : name} in claude.ai Settings, Connectors.`;
  if (code === "server_not_connected") return missing;
  if (code === "selection_required") return `Pick which ${name} connector this page uses from its Permissions menu.`;
  if (code === "not_granted" || code === "approval_required") return `Allow ${name} for this page from its Permissions menu.`;
  if (code === "blocked_by_policy") return "An admin needs to allow this tool for pages.";
  return undefined;
};

// Structured payload when present, else the first JSON object in the text
// blocks (Microsoft 365 answers get_granted_scopes as JSON text).
function replyObject(r: unknown): Record<string, unknown> {
  const fromPayload = payloadOf(r as { payload?: unknown });
  if (Object.keys(fromPayload).length) return fromPayload;
  const blocks = Array.isArray((r as { content?: unknown })?.content) ? ((r as { content: unknown[] }).content) : [];
  for (const b of blocks) {
    const t = b && typeof b === "object" ? (b as { text?: unknown }).text : null;
    if (typeof t !== "string") continue;
    try { const o = JSON.parse(t); if (o && typeof o === "object") return o as Record<string, unknown>; } catch { /* next */ }
  }
  return {};
}

export async function checkConnectionHealth(): Promise<ConnHealth[]> {
  const now = () => new Date().toISOString();
  const mcp = await getMcp();
  if (!mcp) return PROBES.map((p) => ({ name: p.name, state: "off" as ConnState, detail: "Open the page from claude.ai", checkedAt: now() }));
  let servers: { server: string; authStatus: string; tools: { name: string }[] }[] = [];
  try {
    servers = (await mcp.listTools()).servers || [];
  } catch (err) {
    const msg = describeConnectorError(err, "the connectors");
    return PROBES.map((p) => ({ name: p.name, state: "broken" as ConnState, detail: msg, checkedAt: now() }));
  }
  return Promise.all(
    PROBES.map(async (p): Promise<ConnHealth> => {
      const s = servers.find((x) => p.server.test(x.server) && x.tools.some((t) => t.name === p.tool))
        || servers.find((x) => p.server.test(x.server));
      if (!s) return { name: p.name, state: p.name === "Trellus" ? "off" : "broken", detail: "Not connected in claude.ai", fix: p.missingFix, checkedAt: now() };
      if (s.authStatus === "needs_reauth") return { name: p.name, state: "broken", detail: "Sign-in expired", fix: fixFor("needs_reauth", p.name, p.missingFix), checkedAt: now() };
      const started = Date.now();
      try {
        const r = await mcp.callTool(s.server, p.tool, p.args);
        const out = p.read(replyObject(r));
        return { name: p.name, state: out.ok ? "ok" : "broken", detail: out.detail, fix: out.fix, ms: Date.now() - started, checkedAt: now() };
      } catch (err) {
        const code = (err as { code?: string })?.code;
        return { name: p.name, state: "broken", detail: describeConnectorError(err, p.name), fix: fixFor(code, p.name, p.missingFix), ms: Date.now() - started, checkedAt: now() };
      }
    })
  );
}
