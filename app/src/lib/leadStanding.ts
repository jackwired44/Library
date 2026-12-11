// "Have we already spoken with this person, or anyone at their company?"
//
// Per Jack, 2026-12-11: "i just want to be able to note when i upload leads
// if we have already spoken with the person or their company before adding
// the lead again to a sequence" — and, in the same breath, "still keep it as
// strong but make it known where it stands".
//
// So this NEVER changes a lead's grade, its product line, or whether it
// downloads. It answers one question and shows the evidence. What you do
// with a lead you've already spoken to is your call, not the engine's.
//
// Set up like the Sequence Scanner's Fresh check (Jack: "same as how
// sequence hygiene is set up"): pick the sources, run one read-only sweep,
// and every lead lands in exactly ONE group, strongest first.
//
// Read-only toward every source, enforced here rather than by convention —
// see SOURCE_READ_TOOLS below. Microsoft 365 in particular can send mail and
// create calendar events; nothing in this platform may ever do either.
import type { ClaudeMcpNamespace } from "./claudeRuntime";
import { normCompany, normEmail } from "./leadStore";

/** All the check needs. A stored lead satisfies it, and so does a freshly
 *  scanned row that hasn't been filed yet — which is the point: Jack checks
 *  at upload, before the lead goes anywhere. */
export interface StandingSubject {
  key: string;
  company: string;
  contact: string;
  email: string;
}
import { getEmailDomain, isFreeEmailDomain } from "./detection";

/* ------------------------------------------------------------- the answer */

/** Strongest first. A lead gets exactly one.
 *  - person  : we have actually spoken WITH THIS PERSON
 *  - company : we've spoken with someone at their company, not them
 *  - emailed : we've emailed this person and they never came back
 *  - none    : nothing on file in any source that was checked */
export type SpokeLevel = "person" | "company" | "emailed" | "none";

export const SPOKE_ORDER: SpokeLevel[] = ["person", "company", "emailed", "none"];

export const SPOKE_META: Record<SpokeLevel, { label: string; short: string; hint: string; color: string; bg: string }> = {
  person: {
    label: "Spoken with this person", short: "Spoken with",
    hint: "This exact person has been in a recorded meeting, has emailed back and forth with us, or has had a connected call. Adding them to a sequence would be a second approach.",
    color: "#7A1F1F", bg: "#F6E3E3",
  },
  company: {
    label: "Spoken with their company", short: "Company spoken with",
    hint: "Somebody at this company has been met, has a deal on file, or is already a client — but not this person. Worth knowing who owns the account before sequencing them.",
    color: "#8A5A12", bg: "#FBF0DC",
  },
  emailed: {
    label: "Emailed, never answered", short: "Emailed before",
    hint: "We have sent this person email and they never replied. Not a conversation, but not a cold lead either.",
    color: "#0C4651", bg: "#E6F0F2",
  },
  none: {
    label: "No contact on file", short: "No contact",
    hint: "Nothing found in the sources that were checked. Treat as cold.",
    color: "#4C6167", bg: "#F3F8F8",
  },
};

export type StandingSource = "echo" | "outlook" | "switchboard" | "psa" | "hubspot" | "apollo";

export const SOURCE_META: Record<StandingSource, { label: string; what: string; by: "company" | "person" }> = {
  echo:        { label: "Echo",        what: "recorded meetings",      by: "company" },
  outlook:     { label: "Outlook",     what: "email with this person", by: "person" },
  switchboard: { label: "Switchboard", what: "deals",                  by: "company" },
  psa:         { label: "PSA",         what: "existing clients",       by: "company" },
  hubspot:     { label: "HubSpot",     what: "deals and customers",    by: "company" },
  apollo:      { label: "Apollo",      what: "calls and replies",      by: "person" },
};

/** Jack's own list, in the order the sweep reports them. Apollo and HubSpot
 *  are read from what the platform already stores rather than called again,
 *  so they cost nothing and are always included. */
export const CHECKABLE_SOURCES: StandingSource[] = ["echo", "outlook", "switchboard", "psa"];

export interface StandingHit {
  source: StandingSource;
  /** Whether this hit is about the person themselves or their company. */
  level: "person" | "company";
  /** One line a rep can read: "Demo/Q&A, led by Armin Ghazi". */
  what: string;
  /** YYYY-MM-DD, or "" when the source gives no date. */
  when: string;
  url?: string;
}

export interface LeadStanding {
  level: SpokeLevel;
  /** ISO moment this lead was checked. */
  at: string;
  /** Which sources actually answered. A source that errored or wasn't
   *  connected is left out, so "none" never over-claims. */
  checked: StandingSource[];
  hits: StandingHit[];
}

/** Did the check actually reach anything? A standing whose `checked` list
 *  is empty means every source was unreachable — that is UNKNOWN, not
 *  "no contact on file", and must never be shown as the latter. */
export const wasChecked = (s: LeadStanding | undefined): boolean => !!s && s.checked.length > 0;

/** The headline hit behind a standing — the one the badge's tooltip quotes. */
export function leadingHit(s: LeadStanding | undefined): StandingHit | null {
  if (!s || !s.hits.length) return null;
  const rank = (h: StandingHit) => (h.level === "person" ? 0 : 1);
  return [...s.hits].sort((a, b) => rank(a) - rank(b) || (b.when || "").localeCompare(a.when || ""))[0] ?? null;
}

export function spokeLevelFrom(hits: StandingHit[]): SpokeLevel {
  if (hits.some((h) => h.level === "person" && h.source !== "outlook")) return "person";
  // An Outlook hit is person-level only when it was a real exchange; the
  // reader below marks a one-way send as "emailed" instead.
  if (hits.some((h) => h.level === "person")) return "person";
  if (hits.some((h) => h.level === "company")) return "company";
  return "none";
}

/* ------------------------------------------------------ read-only handle */

/** Every tool this module is allowed to call, per server. An allowlist, not
 *  a "looks like a read" pattern: Microsoft 365's write tools are named
 *  outlook_send_mail / outlook_create_event / teams_send_chat_message, which
 *  no such pattern would reliably catch, and sending mail as Jack from a
 *  published page is not a mistake that gets a second chance. */
export const SOURCE_READ_TOOLS: Record<StandingSource, string[]> = {
  echo: ["search_meetings"],
  outlook: ["outlook_email_search"],
  switchboard: ["find_deals"],
  psa: ["find_account"],
  hubspot: ["search_crm_objects"],
  apollo: ["apollo_contacts_search"],
};

/** Display-name fragments to recognise each connector by. The exact name in
 *  the viewer's own claude.ai account isn't knowable from a build session
 *  (same reasoning as findApolloServer), so servers are matched at call
 *  time against what listTools actually returns. */
const SERVER_HINTS: Record<StandingSource, RegExp> = {
  echo: /echo/i,
  outlook: /microsoft\s*365|m365|outlook/i,
  switchboard: /switchboard/i,
  psa: /psa/i,
  hubspot: /hubspot/i,
  apollo: /apollo/i,
};

const ALL_ALLOWED = new Set(Object.values(SOURCE_READ_TOOLS).flat().map((t) => t.toLowerCase()));

/** Only a CONNECTOR's own name may be stripped before matching. Stripping
 *  any leading segment is not safe: `search_crm_objects` minus its first
 *  word is `crm_objects`, which `manage_crm_objects` — a HubSpot WRITE —
 *  also reduces to. The suite pins that case. */
const SERVER_PREFIX_RE = /^(?:apollo|hubspot|echo|psa|switchboard|m365|microsoft365|microsoft|outlook|wiredcio)[_-]/;

export function isStandingReadTool(tool: string): boolean {
  const t = tool.toLowerCase();
  if (ALL_ALLOWED.has(t)) return true;
  return SERVER_PREFIX_RE.test(t) && ALL_ALLOWED.has(t.replace(SERVER_PREFIX_RE, ""));
}

/** Not a Proxy — the live runtime hands back a frozen namespace (see
 *  apolloEnrich's note). A fresh object inheriting from it can define its
 *  own callTool. */
function readOnly(mcp: ClaudeMcpNamespace): ClaudeMcpNamespace {
  const guarded = Object.create(mcp) as ClaudeMcpNamespace;
  Object.defineProperty(guarded, "callTool", {
    value: (server: string, tool: string, input?: unknown, options?: { cache?: false; signal?: AbortSignal }) => {
      if (!isStandingReadTool(tool)) {
        return Promise.reject({ code: "write_blocked", message: `Blocked: the standing check only ever reads (${tool}).` });
      }
      return mcp.callTool(server, tool, input, options);
    },
  });
  return guarded;
}

export async function getStandingMcp(): Promise<ClaudeMcpNamespace | null> {
  try {
    if (typeof window === "undefined" || !window.claude?.use) return null;
    const mcp = await window.claude.use("mcp");
    return mcp ? readOnly(mcp) : null;
  } catch {
    return null;
  }
}

export type ServerMap = Partial<Record<StandingSource, { server: string; tool: string }>>;

/** Which of Jack's sources this viewer can actually reach right now — the
 *  intersection of the published manifest and their own connectors. */
export async function findStandingServers(mcp: ClaudeMcpNamespace): Promise<ServerMap> {
  const out: ServerMap = {};
  const { servers } = await mcp.listTools();
  for (const src of CHECKABLE_SOURCES) {
    const hint = SERVER_HINTS[src];
    const want = SOURCE_READ_TOOLS[src];
    for (const s of servers) {
      if (!hint.test(s.server)) continue;
      const tool = s.tools.find((t) => want.some((w) => t.name.toLowerCase().endsWith(w)));
      if (tool) { out[src] = { server: s.server, tool: tool.name }; break; }
    }
  }
  return out;
}

/* ------------------------------------------------------------ the readers */

const payloadOf = (r: { payload?: unknown }): unknown => {
  const p = r?.payload;
  if (typeof p === "string") { try { return JSON.parse(p); } catch { return p; } }
  return p;
};

const day = (v: unknown): string => {
  const s = String(v || "");
  const m = s.match(/\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : "";
};

const sameName = (a: string, b: string): boolean => {
  const n = (v: string) => v.toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  const x = n(a), y = n(b);
  if (!x || !y) return false;
  if (x === y) return true;
  // "Justin Lee" vs "Lee, Justin" — same words, any order, both have 2+.
  const xs = x.split(" ").filter((w) => w.length > 1).sort();
  const ys = y.split(" ").filter((w) => w.length > 1).sort();
  return xs.length >= 2 && xs.length === ys.length && xs.every((w, i) => w === ys[i]);
};

/** Echo: recorded meetings, by company. Verified live 2026-12-11 —
 *  search_meetings({company}) returns {meetings:[{title, company, type,
 *  started_at, people[], led_by_us, url}]}. `people` holds NAMES, not
 *  addresses, which is what lets a meeting be matched to the person. */
export async function readEcho(
  mcp: ClaudeMcpNamespace, h: { server: string; tool: string }, company: string,
): Promise<{ hits: Omit<StandingHit, "level">[]; people: string[] }> {
  const res = await mcp.callTool(h.server, h.tool, { company, limit: 5 });
  const p = payloadOf(res) as { meetings?: Record<string, unknown>[] } | undefined;
  const meetings = Array.isArray(p?.meetings) ? p!.meetings! : [];
  const people: string[] = [];
  const hits = meetings.map((m) => {
    for (const n of (Array.isArray(m.people) ? m.people : [])) people.push(String(n));
    const type = String(m.type || "meeting");
    const led = String(m.led_by_us || "");
    return {
      source: "echo" as const,
      what: led ? `${type}, led by ${led}` : type,
      when: day(m.started_at),
      url: m.url ? String(m.url) : undefined,
    };
  });
  return { hits, people };
}

/** Switchboard: deals, by company. Verified live — find_deals({company})
 *  returns {deals:[{name, company, stage, owner, url}]}. Closed deals are
 *  included on purpose: a lost deal still means we spoke. */
export async function readSwitchboard(
  mcp: ClaudeMcpNamespace, h: { server: string; tool: string }, company: string,
): Promise<Omit<StandingHit, "level">[]> {
  const res = await mcp.callTool(h.server, h.tool, { company, include_closed: true, limit: 3 });
  const p = payloadOf(res) as { deals?: Record<string, unknown>[] } | undefined;
  return (Array.isArray(p?.deals) ? p!.deals! : []).map((d) => ({
    source: "switchboard" as const,
    what: `${d.stage ? String(d.stage) : "Deal"}${d.owner ? `, ${String(d.owner)}` : ""}`,
    when: day(d.stage_changed_at || d.closed_on || d.summary_updated_at),
    url: d.url ? String(d.url) : undefined,
  }));
}

/** PSA: existing clients, by name or domain. Verified live that a prospect
 *  ("Flamingo") returns an empty list — PSA holds clients, which is exactly
 *  the signal: a hit here means they're already ours. */
export async function readPsa(
  mcp: ClaudeMcpNamespace, h: { server: string; tool: string }, query: string,
): Promise<Omit<StandingHit, "level">[]> {
  if (query.trim().length < 2) return [];
  const res = await mcp.callTool(h.server, h.tool, { query: query.trim().slice(0, 100) });
  const p = payloadOf(res) as { accounts?: Record<string, unknown>[] } | undefined;
  return (Array.isArray(p?.accounts) ? p!.accounts! : []).slice(0, 2).map((a) => ({
    source: "psa" as const,
    what: `Already a client${a.name ? `: ${String(a.name)}` : ""}`,
    when: "",
    url: a.url ? String(a.url) : undefined,
  }));
}

/** Outlook: mail with this exact person. Two searches, because the
 *  direction is the whole point — a newsletter FROM a vendor is not a
 *  conversation, and mail we sent that was never answered is not one
 *  either. Only a two-way exchange counts as having spoken. */
export async function readOutlook(
  mcp: ClaudeMcpNamespace, h: { server: string; tool: string }, email: string,
): Promise<{ hits: Omit<StandingHit, "level">[]; twoWay: boolean }> {
  const one = async (args: Record<string, unknown>) => {
    const res = await mcp.callTool(h.server, h.tool, { ...args, limit: 3 });
    const p = payloadOf(res);
    const rows = Array.isArray(p) ? p : (p as { value?: unknown[] })?.value;
    return (Array.isArray(rows) ? rows : []).filter((r) => r && typeof r === "object" && "subject" in (r as object)) as Record<string, unknown>[];
  };
  const [sentTo, from] = await Promise.all([
    one({ recipient: email }).catch(() => []),
    one({ sender: email }).catch(() => []),
  ]);
  const twoWay = sentTo.length > 0 && from.length > 0;
  const newest = [...sentTo, ...from].sort((a, b) =>
    String(b.receivedDateTime || "").localeCompare(String(a.receivedDateTime || "")))[0];
  if (!newest) return { hits: [], twoWay: false };
  return {
    hits: [{
      source: "outlook" as const,
      what: twoWay
        ? `Email both ways: "${String(newest.subject || "").slice(0, 60)}"`
        : sentTo.length
          ? `We emailed them: "${String(newest.subject || "").slice(0, 60)}"`
          : `They emailed us: "${String(newest.subject || "").slice(0, 60)}"`,
      when: day(newest.receivedDateTime),
      url: newest.webLink ? String(newest.webLink) : undefined,
    }],
    twoWay,
  };
}

/* -------------------------------------------------------------- the sweep */

export interface StandingProgress {
  done: number;
  total: number;
  /** Company currently being looked up, for the progress line. */
  now: string;
  /** Sources that answered at least once this run. */
  checked: StandingSource[];
  /** A source that failed, with the reason, so a quiet "none" is never
   *  mistaken for a real answer. */
  problems: { source: StandingSource; message: string }[];
  /** How many leads so far came back as anything but "none" — the number
   *  the upload strip reports. */
  hitCount: number;
}

export interface StandingResult {
  /** lead key -> standing */
  standings: Map<string, LeadStanding>;
  progress: StandingProgress;
}

const describeErr = (e: unknown): string => {
  const o = e as { code?: string; message?: string } | undefined;
  if (o?.code === "not_granted") return "this page isn't allowed to use that connector yet";
  if (o?.code === "server_not_connected") return "not connected in your claude.ai account";
  if (o?.code === "needs_reauth") return "needs reauthorizing in your claude.ai connector settings";
  return o?.message || "the connector didn't answer";
};

/** One read-only sweep. Company-level sources are looked up ONCE per
 *  company and reused for every lead there — measured: four of the six
 *  sources join on company, so a 300-lead upload across 80 companies costs
 *  80 lookups, not 300. Only Outlook runs per person. */
export async function checkStanding(
  leads: StandingSubject[],
  opts: {
    sources?: StandingSource[];
    signal?: { stopped: boolean };
    onProgress?: (p: StandingProgress) => void;
    /** Already known from what the platform stores, so these cost nothing. */
    known?: (l: StandingSubject) => StandingHit[];
  } = {},
): Promise<StandingResult> {
  const want = opts.sources?.length ? opts.sources : CHECKABLE_SOURCES;
  const progress: StandingProgress = { done: 0, total: leads.length, now: "", checked: [], problems: [], hitCount: 0 };
  const standings = new Map<string, LeadStanding>();

  const mcp = await getStandingMcp();
  const servers: ServerMap = mcp ? await findStandingServers(mcp).catch(() => ({})) : {};
  for (const src of want) {
    if (!servers[src]) progress.problems.push({ source: src, message: mcp ? "not available in this view" : "this view can't reach connectors" });
  }

  const companyCache = new Map<string, { hits: Omit<StandingHit, "level">[]; people: string[] }>();
  const mark = (src: StandingSource) => { if (!progress.checked.includes(src)) progress.checked.push(src); };
  const fail = (src: StandingSource, e: unknown) => {
    const m = describeErr(e);
    if (!progress.problems.some((p) => p.source === src && p.message === m)) progress.problems.push({ source: src, message: m });
  };

  for (const l of leads) {
    if (opts.signal?.stopped) break;
    const ck = normCompany(l.company);
    progress.now = l.company || l.contact || "";

    let company = companyCache.get(ck);
    if (ck && !company) {
      company = { hits: [], people: [] };
      const domain = getEmailDomain(l.email);
      const psaQuery = domain && !isFreeEmailDomain(domain) ? domain : l.company;
      await Promise.all([
        want.includes("echo") && servers.echo && mcp
          ? readEcho(mcp, servers.echo, l.company).then((r) => { company!.hits.push(...r.hits); company!.people.push(...r.people); mark("echo"); }, (e) => fail("echo", e))
          : null,
        want.includes("switchboard") && servers.switchboard && mcp
          ? readSwitchboard(mcp, servers.switchboard, l.company).then((r) => { company!.hits.push(...r); mark("switchboard"); }, (e) => fail("switchboard", e))
          : null,
        want.includes("psa") && servers.psa && mcp
          ? readPsa(mcp, servers.psa, psaQuery).then((r) => { company!.hits.push(...r); mark("psa"); }, (e) => fail("psa", e))
          : null,
      ].filter(Boolean));
      companyCache.set(ck, company);
    }

    const hits: StandingHit[] = [];
    for (const h of opts.known?.(l) ?? []) hits.push(h);

    // A company meeting this person was actually in is person-level.
    for (const h of company?.hits ?? []) {
      const inIt = h.source === "echo" && !!l.contact && (company?.people ?? []).some((n) => sameName(n, l.contact));
      hits.push({ ...h, level: inIt ? "person" : "company" });
    }

    let emailedOnly = false;
    if (want.includes("outlook") && servers.outlook && mcp && normEmail(l.email)) {
      try {
        const r = await readOutlook(mcp, servers.outlook, normEmail(l.email));
        mark("outlook");
        for (const h of r.hits) hits.push({ ...h, level: r.twoWay ? "person" : "company" });
        emailedOnly = r.hits.length > 0 && !r.twoWay;
      } catch (e) { fail("outlook", e); }
    }

    let level = spokeLevelFrom(hits);
    // Mail we sent that was never answered is not a conversation.
    if (emailedOnly && !hits.some((h) => h.level === "person" || h.source !== "outlook")) level = "emailed";

    standings.set(l.key, { level, at: new Date().toISOString(), checked: [...progress.checked], hits });
    progress.done += 1;
    if (level !== "none") progress.hitCount += 1;
    opts.onProgress?.({ ...progress, problems: [...progress.problems] });
  }

  progress.now = "";
  return { standings, progress };
}

/** What the platform already knows, with no call: Apollo's own call and
 *  reply history, and any imported HubSpot/Notion/Echo deal record. */
export function knownHitsFor(
  _l: StandingSubject,
  engaged: { source: string; stage: string; at: string; url: string; company: string } | null,
  apollo: { reached?: boolean; calls?: number; lastOutcome?: string; lastAt?: string } | null,
): StandingHit[] {
  const out: StandingHit[] = [];
  if (apollo?.reached) {
    out.push({
      source: "apollo", level: "person",
      what: apollo.lastOutcome ? `Call: ${apollo.lastOutcome}` : "Reached on a call",
      when: day(apollo.lastAt),
    });
  }
  if (engaged) {
    out.push({
      source: "hubspot", level: "company",
      what: `${engaged.source === "echo" ? "Meeting" : "Deal"}${engaged.stage ? `: ${engaged.stage}` : ""}`,
      when: day(engaged.at), url: engaged.url || undefined,
    });
  }
  return out;
}
