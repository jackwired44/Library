# Trellus connector

Read-only MCP connector so the Call Follow-ups page can read the full
Trellus transcript and the Trellus disposition of a call. One tool,
`get_call_transcript`, takes the Trellus link Apollo stores on a call
(`app.trellus.ai/transcripts?id=...`) and returns the conversation line by
line with who spoke, plus Trellus's disposition, summary, and connected time.

## Access
claude.ai connects with OAuth. The sign-in page asks for one password
(`ACCESS_PASSWORD`) shared by Jack and Carly. Codes and tokens are signed
with `SIGNING_KEY` and carry a fingerprint of the password, so changing the
password signs everyone out. Only claude.ai redirect addresses can register.
Wrong passwords are slowed down; Cloudflare's own rate limiting can be added
on top. The Trellus key stays on the Worker and never reaches the page.

## Deploy (Cloudflare Workers, free tier)
1. `npm install`
2. `npx wrangler login` (or set `CLOUDFLARE_API_TOKEN`)
3. `npx wrangler deploy`
4. Set three secrets (each prompts for the value):
   `npx wrangler secret put TRELLUS_API_KEY`
   `npx wrangler secret put ACCESS_PASSWORD`
   `npx wrangler secret put SIGNING_KEY` (any long random string)
5. In claude.ai: Settings > Connectors > Add custom connector, name it
   **Trellus**, URL `https://trellus-connector.<your-subdomain>.workers.dev/mcp`.
   Sign in with the access password. Carly connects it the same way.

## Test
`npm test` runs the whole claude.ai flow (registration, sign-in, PKCE,
refresh, MCP initialize, tools/list, tools/call) against a stubbed Trellus.
