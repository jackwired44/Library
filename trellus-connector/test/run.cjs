// Connector test: bundles src/index.ts and runs the whole claude.ai flow
// against a stubbed Trellus: discovery, client registration, sign-in (wrong
// and right password), PKCE code exchange, refresh, MCP initialize,
// tools/list and tools/call. Synthetic data only.
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const esbuild = require("esbuild");
const out = path.join(os.tmpdir(), `trellus-connector-${process.pid}.mjs`);
esbuild.buildSync({ entryPoints: [path.join(__dirname, "../src/index.ts")], bundle: true, format: "esm", platform: "neutral", outfile: out });

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { c ? (pass++, console.log("  PASS", n)) : (fail++, console.log("  FAIL", n, d)); };

const SESSION = {
  sessionId: "00302a46cb852b449a955a9fe836e5f6a66b0479a5c85f7a72394a",
  startedAt: 1795960000, duration: 81.4,
  userLog: { disposition: "Info Requested ", notes: "Rep reached Dana about Dynamics.", source: "DISPOSITION_SOURCE_AI_EVAL" },
  dialMetric: { isConnected: true, connectedDuration: 72.8 },
  customerData: { name: "Dana Reed", companyName: "Acme Mfg" },
  turnData: { texts: ["Hello.", "Hi Dana, it's Jack.", "Send me something on Business Central."], isCustomers: [true, false, true], starts: [0, 2.5, 61] },
};
let lastTrellus = null;
globalThis.fetch = async (u, init) => {
  lastTrellus = { url: String(u), headers: init?.headers };
  const id = init?.headers?.["x-session-id"];
  if (id === SESSION.sessionId) return new Response(JSON.stringify(SESSION), { status: 200, headers: { "content-type": "applicaton/json" } });
  return new Response("not found", { status: 401 });
};

(async () => {
  const mod = await import(require("url").pathToFileURL(out).href);
  const app = mod.default;
  const env = { TRELLUS_API_KEY: "tk_test", ACCESS_PASSWORD: "correct horse battery", SIGNING_KEY: "s".repeat(48), TRELLUS_BASE: "https://trellus.test" };
  const O = "https://conn.example";
  const call = (p, init = {}, e = env) => app.fetch(new Request(O + p, init), e);
  const form = (o) => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o).toString() });

  // Unconfigured
  ok("refuses to run without its secrets", (await call("/mcp", {}, { ...env, TRELLUS_API_KEY: "" })).status === 503);

  // MCP without a token points at the auth metadata
  let r = await call("/mcp", { method: "POST", body: "{}" });
  ok("MCP without a token is 401 with resource metadata", r.status === 401 && /resource_metadata="https:\/\/conn\.example\/\.well-known\/oauth-protected-resource"/.test(r.headers.get("www-authenticate") || ""));
  r = await call("/.well-known/oauth-protected-resource");
  const prm = await r.json();
  ok("protected resource metadata", prm.resource === O + "/mcp" && prm.authorization_servers[0] === O);
  const asm = await (await call("/.well-known/oauth-authorization-server")).json();
  ok("auth server metadata with PKCE S256 and registration", asm.registration_endpoint === O + "/register" && asm.code_challenge_methods_supported.includes("S256"));

  // Registration
  r = await call("/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: ["https://evil.example/cb"] }) });
  ok("only claude.ai redirect addresses may register", r.status === 400);
  const RU = "https://claude.ai/api/mcp/auth_callback";
  r = await call("/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: [RU], client_name: "claude" }) });
  const client = await r.json();
  ok("claude.ai registers", r.status === 201 && !!client.client_id);

  // Sign-in
  const verifier = crypto.randomBytes(40).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const q = { response_type: "code", client_id: client.client_id, redirect_uri: RU, state: "st1", code_challenge: challenge, code_challenge_method: "S256" };
  r = await call("/authorize?" + new URLSearchParams(q));
  const page = await r.text();
  ok("sign-in page renders with a password field", r.status === 200 && /type="password"/.test(page) && !/correct horse/.test(page));
  r = await call("/authorize?" + new URLSearchParams({ ...q, redirect_uri: "https://claude.ai/other" }));
  ok("a redirect address the client did not register is refused", r.status === 400);
  const t0 = Date.now();
  r = await call("/authorize", form({ ...q, password: "wrong" }));
  ok("wrong password is refused, slowly", r.status === 401 && /isn(&#39;|')t right/.test(await r.text()) && Date.now() - t0 >= 1000);
  r = await call("/authorize", form({ ...q, password: env.ACCESS_PASSWORD }));
  const loc = new URL(r.headers.get("location") || "https://x/");
  ok("right password redirects to claude.ai with a code and state", r.status === 302 && loc.origin + loc.pathname === RU && loc.searchParams.get("state") === "st1" && !!loc.searchParams.get("code"));
  const code = loc.searchParams.get("code");

  // Token
  r = await call("/token", form({ grant_type: "authorization_code", code, redirect_uri: RU, client_id: client.client_id, code_verifier: "x".repeat(43) }));
  ok("a wrong PKCE verifier gets no token", r.status === 400);
  r = await call("/token", form({ grant_type: "authorization_code", code, redirect_uri: RU, client_id: client.client_id, code_verifier: verifier }));
  const tok = await r.json();
  ok("code + PKCE verifier gets tokens", r.status === 200 && tok.token_type === "Bearer" && !!tok.access_token && !!tok.refresh_token);
  ok("an access token is not accepted as a refresh token", (await call("/token", form({ grant_type: "refresh_token", refresh_token: tok.access_token }))).status === 400);
  r = await call("/token", form({ grant_type: "refresh_token", refresh_token: tok.refresh_token }));
  const tok2 = await r.json();
  ok("refresh works", r.status === 200 && !!tok2.access_token);

  // MCP
  const mcp = (body, t = tok.access_token, e = env) => call("/mcp", { method: "POST", headers: { authorization: `Bearer ${t}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify(body) }, e);
  r = await mcp({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
  const init = await r.json();
  ok("initialize", init.result?.serverInfo?.name === "trellus" && init.result?.protocolVersion === "2025-06-18" && !!init.result?.capabilities?.tools);
  ok("initialized notification gets 202", (await mcp({ jsonrpc: "2.0", method: "notifications/initialized" })).status === 202);
  const list = await (await mcp({ jsonrpc: "2.0", id: 2, method: "tools/list" })).json();
  ok("one read-only tool", list.result.tools.length === 1 && list.result.tools[0].name === "get_call_transcript" && list.result.tools[0].annotations.readOnlyHint === true);
  const res = await (await mcp({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_call_transcript", arguments: { trellus_url: `https://app.trellus.ai/transcripts?id=${SESSION.sessionId}`, rep_name: "Jack", prospect_name: "Dana" } } })).json();
  const sc = res.result?.structuredContent;
  ok("transcript comes back labeled by speaker with timestamps", sc?.has_transcript && sc.turns.length === 3 && sc.transcript === "0:00 Dana: Hello.\n0:02 Jack: Hi Dana, it's Jack.\n1:01 Dana: Send me something on Business Central.", sc?.transcript);
  ok("Trellus disposition, source and connected time come back", sc?.trellus_disposition === "Info Requested" && sc?.disposition_source === "ai_eval" && sc?.connected === true && sc?.talk_seconds === 73);
  ok("text content carries the disposition and transcript", /Trellus disposition: Info Requested/.test(res.result.content[0].text) && /Jack: Hi Dana/.test(res.result.content[0].text));
  ok("the key goes to Trellus in the header, never in the URL", lastTrellus.headers.Authorization === "Bearer tk_test" && !/tk_test/.test(lastTrellus.url));
  const nf = await (await mcp({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "get_call_transcript", arguments: { session_id: "ab".repeat(20) } } })).json();
  ok("unknown call is a tool error with a plain message", nf.result?.isError === true && /no call with that id/.test(nf.result.content[0].text));
  const bad = await (await mcp({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "get_call_transcript", arguments: { trellus_url: "https://app.trellus.ai/transcripts?id=../../etc" } } })).json();
  ok("junk ids are rejected before calling Trellus", bad.result?.isError === true && /Pass a Trellus link/.test(bad.result.content[0].text));

  // Revocation
  r = await mcp({ jsonrpc: "2.0", id: 6, method: "tools/list" }, tok.access_token, { ...env, ACCESS_PASSWORD: "a new password" });
  ok("changing the password signs everyone out", r.status === 401);
  r = await mcp({ jsonrpc: "2.0", id: 7, method: "tools/list" }, tok.access_token.slice(0, -2) + "xx");
  ok("a tampered token is refused", r.status === 401);
  ok("a client id is not a token", (await mcp({ jsonrpc: "2.0", id: 8, method: "tools/list" }, client.client_id)).status === 401);

  console.log(`\n${pass}/${pass + fail} passed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
