// Trellus connector: a small, read-only MCP server for the Call Follow-ups
// page. One tool, get_call_transcript, returns the full Trellus transcript
// and the disposition Trellus logged for one call.
//
// Why it exists: a published claude.ai page can only reach connectors, and
// Trellus has none, so the page could only draft from Trellus's short
// summary. The Trellus API key lives here as an encrypted Worker secret and
// never reaches the page.
//
// Access: claude.ai connects with OAuth. The sign-in page asks for one
// password (ACCESS_PASSWORD), shared by Jack and Carly. Everything is
// stateless: client ids, codes and tokens are HMAC-signed with SIGNING_KEY,
// and every token carries a fingerprint of the password, so changing the
// password signs everyone out.

export interface Env {
  TRELLUS_API_KEY: string;
  ACCESS_PASSWORD: string;
  SIGNING_KEY: string;
  TRELLUS_BASE?: string; // tests only
}

const SERVER_INFO = { name: "trellus", version: "1.0.0" };
const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const ACCESS_TTL = 60 * 60; // 1 hour
const REFRESH_TTL = 60 * 60 * 24 * 30; // 30 days
const CODE_TTL = 5 * 60;
// claude.ai's OAuth callback lives on these hosts. Nothing else may register.
const ALLOWED_REDIRECT_HOSTS = ["claude.ai", "claude.com"];

/* ------------------------------------------------------------------ */
/* Signing                                                             */
/* ------------------------------------------------------------------ */

const enc = new TextEncoder();
const b64u = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64uText = (s: string) => b64u(enc.encode(s));
const fromB64u = (s: string) => {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

async function hmac(key: string, data: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
}

async function sha256b64u(s: string): Promise<string> {
  return b64u(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const now = () => Math.floor(Date.now() / 1000);

async function passwordFingerprint(env: Env): Promise<string> {
  return (await sha256b64u(`pv:${env.ACCESS_PASSWORD}`)).slice(0, 12);
}

export async function sign(env: Env, payload: Record<string, unknown>): Promise<string> {
  const body = b64uText(JSON.stringify(payload));
  const sig = b64u(await hmac(env.SIGNING_KEY, body));
  return `${body}.${sig}`;
}

export async function verify<T extends Record<string, unknown>>(env: Env, token: string, kind: string): Promise<T | null> {
  const [body, sig] = (token || "").split(".");
  if (!body || !sig) return null;
  const expect = b64u(await hmac(env.SIGNING_KEY, body));
  if (!timingSafeEqual(sig, expect)) return null;
  let p: T & { k?: string; exp?: number; pv?: string };
  try { p = JSON.parse(new TextDecoder().decode(fromB64u(body))); } catch { return null; }
  if (p.k !== kind) return null;
  if (typeof p.exp === "number" && p.exp < now()) return null;
  if (kind !== "client" && p.pv !== (await passwordFingerprint(env))) return null;
  return p;
}

/* ------------------------------------------------------------------ */
/* Trellus                                                             */
/* ------------------------------------------------------------------ */

// The id in the Trellus link Apollo stores on a call
// (app.trellus.ai/transcripts?id=<hex>) IS the Trellus session_id.
export function sessionIdFrom(input: { session_id?: string; trellus_url?: string }): string | null {
  const raw = (input.session_id || "").trim() || (() => {
    try { return new URL(input.trellus_url || "").searchParams.get("id") || ""; } catch { return (input.trellus_url || "").match(/[?&]id=([0-9a-f]+)/i)?.[1] || ""; }
  })();
  return /^[0-9a-f]{20,100}$/i.test(raw) ? raw.toLowerCase() : null;
}

export interface TranscriptResult {
  session_id: string;
  started_at: string | null;
  duration_seconds: number | null;
  connected: boolean | null;
  talk_seconds: number | null;
  trellus_disposition: string | null;
  disposition_source: string | null;
  trellus_summary: string | null;
  prospect_name: string | null;
  prospect_company: string | null;
  has_transcript: boolean;
  turns: { speaker: "rep" | "prospect"; at_seconds: number | null; text: string }[];
  transcript: string;
}

const mmss = (s: number | null) => (s == null || !isFinite(s) ? "" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")} `);

export function shapeSession(id: string, d: any, repLabel: string, prospectLabel: string): TranscriptResult {
  const td = d?.turnData || {};
  const texts: string[] = Array.isArray(td.texts) ? td.texts : [];
  const who: boolean[] = Array.isArray(td.isCustomers) ? td.isCustomers : [];
  const starts: number[] = Array.isArray(td.starts) ? td.starts : [];
  const turns = texts
    .map((text, i) => ({ speaker: (who[i] ? "prospect" : "rep") as "rep" | "prospect", at_seconds: typeof starts[i] === "number" ? starts[i] : null, text: String(text || "").trim() }))
    .filter((t) => t.text);
  const transcript = turns.map((t) => `${mmss(t.at_seconds)}${t.speaker === "rep" ? repLabel : prospectLabel}: ${t.text}`).join("\n");
  const ul = d?.userLog || {};
  const dm = d?.dialMetric || {};
  const startedAt = typeof d?.startedAt === "number" ? new Date(d.startedAt * 1000).toISOString() : null;
  return {
    session_id: id,
    started_at: startedAt,
    duration_seconds: typeof d?.duration === "number" ? Math.round(d.duration) : null,
    connected: typeof dm.isConnected === "boolean" ? dm.isConnected : null,
    talk_seconds: typeof dm.connectedDuration === "number" ? Math.round(dm.connectedDuration) : null,
    trellus_disposition: typeof ul.disposition === "string" && ul.disposition.trim() ? ul.disposition.trim() : null,
    disposition_source: typeof ul.source === "string" ? ul.source.replace(/^DISPOSITION_SOURCE_/, "").toLowerCase() : null,
    trellus_summary: typeof ul.notes === "string" && ul.notes.trim() ? ul.notes.trim() : null,
    prospect_name: d?.customerData?.name || null,
    prospect_company: d?.customerData?.companyName || null,
    has_transcript: turns.length > 0,
    turns,
    transcript,
  };
}

async function fetchSession(env: Env, id: string): Promise<{ ok: true; data: any } | { ok: false; status: number; message: string }> {
  const base = env.TRELLUS_BASE || "https://rpt-2.trellus.ai";
  const res = await fetch(`${base}/session`, {
    headers: { Authorization: `Bearer ${env.TRELLUS_API_KEY}`, "x-session-id": id, "x-proto-as-json": "true" },
    redirect: "error",
  });
  const text = await res.text();
  if (!res.ok) {
    const reason = text.trim().slice(0, 80);
    const message =
      res.status === 401 && /not found|not on db/i.test(reason) ? "Trellus has no call with that id." :
      res.status === 401 && /not permissioned|inactive/i.test(reason) ? "The Trellus key on the connector can't read this call." :
      res.status === 401 || res.status === 403 ? "Trellus rejected the connector's API key. Check TRELLUS_API_KEY." :
      res.status === 429 ? "Trellus is rate limiting. Try again in a few seconds." :
      `Trellus returned HTTP ${res.status}.`;
    return { ok: false, status: res.status, message };
  }
  try { return { ok: true, data: JSON.parse(text) }; } catch { return { ok: false, status: 502, message: "Trellus returned something that isn't JSON." }; }
}

/* ------------------------------------------------------------------ */
/* MCP                                                                 */
/* ------------------------------------------------------------------ */

const TOOL = {
  name: "get_call_transcript",
  title: "Get call transcript",
  description:
    "Returns the full Trellus transcript of one call, line by line with who spoke, plus the disposition Trellus logged, Trellus's summary, whether the call connected and how long you talked. Pass the Trellus link Apollo stores on the call (app.trellus.ai/transcripts?id=...) or the session id. Read only.",
  inputSchema: {
    type: "object",
    properties: {
      trellus_url: { type: "string", description: "The Trellus recording link from the Apollo call note." },
      session_id: { type: "string", description: "The Trellus session id (the id= value in that link)." },
      rep_name: { type: "string", description: "Label for the rep's lines, e.g. Jack. Defaults to Rep." },
      prospect_name: { type: "string", description: "Label for the prospect's lines, e.g. Dana. Defaults to Prospect." },
    },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
};

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: any };
const rpcResult = (id: Rpc["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const rpcError = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function handleRpc(env: Env, msg: Rpc): Promise<unknown | null> {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return rpcError(null, -32600, "Invalid request");
  const isNotification = msg.id === undefined;
  switch (msg.method) {
    case "initialize": {
      const asked = msg.params?.protocolVersion;
      return rpcResult(msg.id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: "Trellus call transcripts for Wired CIO follow-ups. Read only.",
      });
    }
    case "ping":
      return rpcResult(msg.id, {});
    case "tools/list":
      return rpcResult(msg.id, { tools: [TOOL] });
    case "tools/call": {
      const name = msg.params?.name;
      const args = msg.params?.arguments || {};
      if (name !== TOOL.name) return rpcError(msg.id, -32602, `Unknown tool: ${name}`);
      const id = sessionIdFrom(args);
      if (!id) return rpcResult(msg.id, { isError: true, content: [{ type: "text", text: "Pass a Trellus link (…/transcripts?id=…) or a session id." }] });
      const got = await fetchSession(env, id);
      if (!got.ok) return rpcResult(msg.id, { isError: true, content: [{ type: "text", text: got.message }] });
      const rep = String(args.rep_name || "").trim().slice(0, 40) || "Rep";
      const prospect = String(args.prospect_name || "").trim().slice(0, 40) || "Prospect";
      const r = shapeSession(id, got.data, rep, prospect);
      const head = [
        `Trellus disposition: ${r.trellus_disposition || "none logged"}${r.disposition_source ? ` (${r.disposition_source})` : ""}`,
        `Connected: ${r.connected == null ? "unknown" : r.connected ? "yes" : "no"}${r.talk_seconds != null ? `, talked ${r.talk_seconds}s` : ""}`,
      ].join("\n");
      return rpcResult(msg.id, {
        content: [{ type: "text", text: `${head}\n\n${r.has_transcript ? r.transcript : "No transcript on this call."}` }],
        structuredContent: r,
      });
    }
    default:
      if (isNotification) return null; // notifications/initialized and friends
      return rpcError(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

/* ------------------------------------------------------------------ */
/* OAuth (stateless)                                                   */
/* ------------------------------------------------------------------ */

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
const oauthError = (error: string, description: string, status = 400) => json({ error, error_description: description }, status);

function redirectAllowed(uri: string): boolean {
  try {
    const u = new URL(uri);
    return u.protocol === "https:" && ALLOWED_REDIRECT_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function signInPage(fields: Record<string, string>, error = ""): Response {
  const hidden = Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Trellus connector sign-in</title>
<style>
:root{--bg:#f6fafa;--card:#fff;--ink:#0c2c32;--muted:#4b6266;--line:#d6e2e3;--brand:#0c4651;--err:#b23a32}
@media (prefers-color-scheme:dark){:root{--bg:#0c2c32;--card:#12393f;--ink:#eef6f6;--muted:#a9c2c4;--line:#24545b;--brand:#2cc295;--err:#f08a80}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:16px/1.5 "Hanken Grotesk","Segoe UI",system-ui,sans-serif;padding:16px}
main{width:100%;max-width:380px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:28px}
h1{font:600 22px/1.3 Fraunces,Georgia,serif;margin:0 0 6px}p{margin:0 0 18px;color:var(--muted);font-size:14px}
label{display:block;font-size:14px;font-weight:600;margin-bottom:6px}
input[type=password]{width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:transparent;color:var(--ink);font:inherit}
button{margin-top:16px;width:100%;padding:10px 16px;border:0;border-radius:999px;background:var(--brand);color:#fff;font:600 15px/1 inherit;cursor:pointer}
@media (prefers-color-scheme:dark){button{color:#0c2c32}}
.err{color:var(--err);font-size:14px;margin:10px 0 0}
</style></head><body><main>
<h1>Trellus connector</h1>
<p>Sign in to let Call Follow-ups read your Trellus call transcripts.</p>
<form method="post" action="/authorize">${hidden}
<label for="pw">Access password</label>
<input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}
<button type="submit">Sign in</button>
</form></main></body></html>`;
  return new Response(html, { status: error ? 401 : 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" } });
}

async function checkPkce(verifier: string, challenge: string): Promise<boolean> {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier || "")) return false;
  return timingSafeEqual(await sha256b64u(verifier), challenge || "");
}

async function issueTokens(env: Env, clientId: string) {
  const pv = await passwordFingerprint(env);
  return {
    access_token: await sign(env, { k: "access", cid: clientId, pv, exp: now() + ACCESS_TTL }),
    refresh_token: await sign(env, { k: "refresh", cid: clientId, pv, exp: now() + REFRESH_TTL }),
    token_type: "Bearer",
    expires_in: ACCESS_TTL,
  };
}

/* ------------------------------------------------------------------ */
/* Router                                                              */
/* ------------------------------------------------------------------ */

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const origin = url.origin;
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (!env.TRELLUS_API_KEY || !env.ACCESS_PASSWORD || !env.SIGNING_KEY) {
      return json({ error: "not_configured", error_description: "Set TRELLUS_API_KEY, ACCESS_PASSWORD and SIGNING_KEY on the Worker." }, 503);
    }

    // Discovery
    if (req.method === "GET" && (path === "/.well-known/oauth-protected-resource" || path === "/.well-known/oauth-protected-resource/mcp")) {
      return json({ resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ["header"] });
    }
    if (req.method === "GET" && (path === "/.well-known/oauth-authorization-server" || path === "/.well-known/openid-configuration")) {
      return json({
        issuer: origin,
        authorization_endpoint: `${origin}/authorize`,
        token_endpoint: `${origin}/token`,
        registration_endpoint: `${origin}/register`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
      });
    }

    // Dynamic client registration: the client id is a signed list of its redirect URIs.
    if (req.method === "POST" && path === "/register") {
      let body: any;
      try { body = await req.json(); } catch { return oauthError("invalid_client_metadata", "Body must be JSON."); }
      const uris: string[] = Array.isArray(body?.redirect_uris) ? body.redirect_uris.filter((u: unknown) => typeof u === "string") : [];
      if (!uris.length || !uris.every(redirectAllowed)) return oauthError("invalid_redirect_uri", "Only claude.ai can connect to this server.");
      const client_id = await sign(env, { k: "client", ru: uris });
      return json({
        client_id,
        client_name: typeof body?.client_name === "string" ? body.client_name.slice(0, 100) : "claude.ai",
        redirect_uris: uris,
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      }, 201);
    }

    // Sign-in
    if (path === "/authorize") {
      const src = req.method === "POST" ? new URLSearchParams(await req.text()) : url.searchParams;
      const f = {
        client_id: src.get("client_id") || "",
        redirect_uri: src.get("redirect_uri") || "",
        state: src.get("state") || "",
        code_challenge: src.get("code_challenge") || "",
        code_challenge_method: src.get("code_challenge_method") || "",
        response_type: src.get("response_type") || "",
      };
      const client = await verify<{ ru: string[] }>(env, f.client_id, "client");
      if (!client || !client.ru.includes(f.redirect_uri)) return new Response("Unknown client or redirect address.", { status: 400 });
      if (f.response_type !== "code" || f.code_challenge_method !== "S256" || !f.code_challenge) return new Response("This server needs response_type=code with PKCE S256.", { status: 400 });
      if (req.method !== "POST") return signInPage(f);
      const pw = src.get("password") || "";
      const ok = timingSafeEqual(await sha256b64u(pw), await sha256b64u(env.ACCESS_PASSWORD));
      if (!ok) {
        await new Promise((r) => setTimeout(r, 1200)); // slow guessing down
        return signInPage(f, "That password isn't right.");
      }
      const code = await sign(env, { k: "code", cid: f.client_id, ru: f.redirect_uri, cc: f.code_challenge, pv: await passwordFingerprint(env), exp: now() + CODE_TTL });
      const back = new URL(f.redirect_uri);
      back.searchParams.set("code", code);
      if (f.state) back.searchParams.set("state", f.state);
      return Response.redirect(back.toString(), 302);
    }

    // Tokens
    if (req.method === "POST" && path === "/token") {
      const form = new URLSearchParams(await req.text());
      const grant = form.get("grant_type");
      const clientId = form.get("client_id") || "";
      if (grant === "authorization_code") {
        const code = await verify<{ cid: string; ru: string; cc: string }>(env, form.get("code") || "", "code");
        if (!code) return oauthError("invalid_grant", "Code is invalid or expired.");
        if (clientId && clientId !== code.cid) return oauthError("invalid_grant", "Client mismatch.");
        if (form.get("redirect_uri") && form.get("redirect_uri") !== code.ru) return oauthError("invalid_grant", "Redirect mismatch.");
        if (!(await checkPkce(form.get("code_verifier") || "", code.cc))) return oauthError("invalid_grant", "PKCE check failed.");
        return json(await issueTokens(env, code.cid));
      }
      if (grant === "refresh_token") {
        const rt = await verify<{ cid: string }>(env, form.get("refresh_token") || "", "refresh");
        if (!rt) return oauthError("invalid_grant", "Refresh token is invalid or expired.");
        return json(await issueTokens(env, rt.cid));
      }
      return oauthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
    }

    // MCP endpoint
    if (path === "/mcp") {
      const auth = req.headers.get("authorization") || "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      const ok = token && (await verify(env, token, "access"));
      if (!ok) {
        return json({ error: "invalid_token" }, 401, {
          "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
        });
      }
      if (req.method === "GET" || req.method === "DELETE") return new Response(null, { status: 405, headers: { allow: "POST" } });
      if (req.method !== "POST") return new Response(null, { status: 405 });
      let body: any;
      try { body = await req.json(); } catch { return json(rpcError(null, -32700, "Parse error"), 400); }
      if (Array.isArray(body)) {
        const out = (await Promise.all(body.map((m) => handleRpc(env, m)))).filter((x) => x !== null);
        return out.length ? json(out) : new Response(null, { status: 202 });
      }
      const out = await handleRpc(env, body);
      return out === null ? new Response(null, { status: 202 }) : json(out);
    }

    if (path === "/") return new Response("Trellus connector for Call Follow-ups. Add /mcp in claude.ai as a custom connector.", { headers: { "content-type": "text/plain" } });
    return new Response("Not found", { status: 404 });
  },
};
