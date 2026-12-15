// Reading a Trellus call record from the official Trellus connector
// (mcp.trellus.ai/rpt/mcp, tool trellus_get_session).
//
// The connector returns "the complete reporting record as JSON". The Call
// Data API's /session returns the same record in camelCase (turnData.texts,
// turnData.isCustomers, userLog.disposition), verified live on Dec 2, 2026.
// The connector's own wrapping hasn't been observed from a viewer yet, so
// this reads the record wherever it sits (payload, structured content, or
// JSON text) and accepts camelCase or snake_case keys.

export interface TrellusCall {
  sessionId: string | null;
  hasTranscript: boolean;
  turns: { speaker: "rep" | "prospect"; atSeconds: number | null; text: string }[];
  transcript: string;
  disposition: string | null;
  dispositionSource: string | null;
  summary: string | null;
  connected: boolean | null;
  talkSeconds: number | null;
  // Who the call was with, when Trellus has it (customer_data).
  customer: { name: string; title: string; company: string; email: string } | null;
}

// The id in the Trellus link Apollo stores (…/transcripts?id=<hex>) is the
// Trellus session id.
export function trellusSessionId(url: string | null | undefined): string | null {
  const m = (url || "").match(/[?&]id=([0-9a-f]{20,100})\b/i);
  return m ? m[1].toLowerCase() : null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const pick = (o: Obj | undefined, ...keys: string[]) => {
  if (!o) return undefined;
  for (const k of keys) if (o[k] !== undefined) return o[k];
  return undefined;
};

// Candidate roots: the payload itself, common wrappers, and any JSON text.
function candidates(result: unknown): Obj[] {
  const out: Obj[] = [];
  const push = (v: unknown) => {
    if (typeof v === "string") {
      const t = v.trim();
      if (t.startsWith("{")) { try { push(JSON.parse(t)); } catch { /* not JSON */ } }
      return;
    }
    if (!isObj(v)) return;
    out.push(v);
    for (const k of ["payload", "structuredContent", "structured_content", "session", "record", "data", "result"]) push(v[k]);
    const content = v.content;
    if (Array.isArray(content)) for (const c of content) if (isObj(c)) push(c.text);
  };
  push(result);
  return out;
}

function findRecord(result: unknown): Obj | null {
  // The session record is the object that carries turn data or a user log.
  for (const c of candidates(result)) {
    if (pick(c, "turnData", "turn_data") || pick(c, "userLog", "user_log") || pick(c, "sessionId", "session_id")) return c;
  }
  return null;
}

// [mm:ss] from seconds since the call started, Jack's transcript format.
const mmss = (s: number | null) => (s == null || !isFinite(s) ? "" : `[${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}] `);

export function parseTrellusSession(result: unknown, _repLabel?: string, _prospectLabel?: string): TrellusCall | null {
  const rec = findRecord(result);
  if (!rec) return null;
  const td = (pick(rec, "turnData", "turn_data") as Obj) || {};
  const texts = (pick(td, "texts") as unknown[]) || [];
  const who = (pick(td, "isCustomers", "is_customers") as unknown[]) || [];
  const starts = (pick(td, "starts") as unknown[]) || [];
  const turns = (Array.isArray(texts) ? texts : [])
    .map((t, i) => ({
      speaker: (who[i] === true ? "prospect" : "rep") as "rep" | "prospect",
      atSeconds: typeof starts[i] === "number" ? (starts[i] as number) : null,
      text: String(t ?? "").trim(),
    }))
    .filter((t) => t.text);
  const ul = (pick(rec, "userLog", "user_log") as Obj) || {};
  const dm = (pick(rec, "dialMetric", "dial_metric") as Obj) || {};
  const disp = pick(ul, "disposition");
  const src = pick(ul, "source");
  const notes = pick(ul, "notes");
  const connected = pick(dm, "isConnected", "is_connected");
  const talk = pick(dm, "connectedDuration", "connected_duration");
  const sid = pick(rec, "sessionId", "session_id");
  return {
    sessionId: typeof sid === "string" ? sid : null,
    hasTranscript: turns.length > 0,
    turns,
    transcript: turns.map((t) => `${mmss(t.atSeconds)}${t.speaker === "rep" ? "REP" : "PROSPECT"}: ${t.text}`).join("\n"),
    disposition: typeof disp === "string" && disp.trim() ? disp.trim() : null,
    dispositionSource: typeof src === "string" ? src.replace(/^DISPOSITION_SOURCE_/, "").toLowerCase().replace(/_/g, " ") : null,
    summary: typeof notes === "string" && notes.trim() ? notes.trim() : null,
    connected: typeof connected === "boolean" ? connected : null,
    talkSeconds: typeof talk === "number" ? Math.round(talk) : null,
    customer: (() => {
      const cd = (pick(rec, "customerData", "customer_data") as Obj) || null;
      if (!cd || typeof cd !== "object") return null;
      const str = (...k: string[]) => { const v = pick(cd, ...k); return typeof v === "string" ? v.trim() : ""; };
      const c = { name: str("name", "fullName", "full_name"), title: str("title"), company: str("companyName", "company_name", "company"), email: str("email") };
      return c.name || c.company || c.email ? c : null;
    })(),
  };
}

// Same disposition, ignoring case, spacing and punctuation ("Info Requested "
// vs "info requested").
export const sameDisposition = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");
