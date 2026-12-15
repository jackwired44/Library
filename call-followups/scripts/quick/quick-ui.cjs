// Quick Follow-up page (dist-quick): paste a Trellus link, get a draft.
// Connectors mocked at the window.claude boundary. Synthetic data only.
const BASE = process.env.BASE || 'http://localhost:4175';
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? (pass++, console.log('  PASS', n)) : (fail++, console.log('  FAIL', n, d)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = () => {
  const ID = 'ef'.repeat(24);
  window.__calls = [];
  const mcp = {
    async listTools() { return { servers: [
      { server: 'Apollo.io', authStatus: 'connected', tools: [{ name: 'apollo_users_api_profile' }] },
      { server: 'Microsoft 365', authStatus: 'connected', tools: [{ name: 'outlook_create_draft' }, { name: 'get_granted_scopes' }] },
      { server: 'Trellus', authStatus: 'connected', tools: [{ name: 'trellus_get_session' }, { name: 'trellus_bootstrap' }] },
    ] }; },
    async callTool(server, tool, input) {
      window.__calls.push({ tool, input });
      if (tool === 'apollo_users_api_profile') return { payload: { id: '68bf4ba5f68a0600194acd11', first_name: 'Jack', last_name: 'Test' } };
      if (tool === 'get_granted_scopes') return { content: [{ type: 'text', text: JSON.stringify({ grantedScopes: ['Mail.Read', 'Mail.ReadWrite'] }) }] };
      if (tool === 'trellus_bootstrap') return { payload: {} };
      if (tool === 'trellus_get_session' && input.session_id === ID) return { payload: { sessionId: ID, userLog: { disposition: 'Info Requested', notes: 'AI summary, never used.' }, dialMetric: { isConnected: true, connectedDuration: 95 }, customerData: { name: 'Lena Quick', title: 'CFO', companyName: 'Quick Co', email: 'lena@quick.co' }, turnData: { texts: ['Hi Lena, Jack here.', 'We are stuck on QuickBooks and want Business Central by March.', 'Got it.', 'Send me pricing and call me Tuesday.'], isCustomers: [false, true, false, true], starts: [0, 6, 20, 31] } } };
      if (tool === 'outlook_create_draft') return { payload: { id: 'd1', webLink: 'https://outlook.office.com/mail/drafts/id/d1' } };
      throw { code: 'tool_error', message: 'unexpected ' + tool };
    },
  };
  const sample = async () => ({ text: '' });
  sample.json = async (p) => { window.__prompt = p; return { subject: 'business central pricing', body: 'Hi Lena,\n\nThanks for taking the time to talk today. It sounded like QuickBooks is holding you back and you want Business Central live by March.\n\nI will send pricing and call you Tuesday like you asked.\n\nJack', evidence: ['[00:06] PROSPECT: We are stuck on QuickBooks and want Business Central by March.'] }; };
  window.claude = { use: async (n) => (n === 'mcp' ? mcp : n === 'sample' ? sample : null) };
};
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1300, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(MOCK);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(BASE); await sleep(1200);
  const main = await page.locator('main').innerText();
  ok('page is just the link box', /Draft from a call/.test(main) && await page.locator('input[aria-label="Trellus link"]').count() === 1 && !/Pick the calls/.test(main), main.slice(0, 300));
  await page.fill('input[aria-label="Trellus link"]', 'https://app.trellus.ai/transcripts?id=' + 'ef'.repeat(24));
  await page.keyboard.press('Enter'); await sleep(1800);
  const body = await page.locator('textarea[aria-label="Body"]').inputValue();
  const prompt = await page.evaluate(() => window.__prompt || '');
  ok('drafts straight away from the full transcript', /^Hi Lena,/.test(body) && /PROSPECT: We are stuck on QuickBooks/.test(prompt) && !/AI summary, never used/.test(prompt), prompt.slice(-300));
  ok('subject and email filled in', (await page.locator('input[aria-label="Subject"]').inputValue()) === 'business central pricing' && (await page.locator('input[aria-label="To"]').inputValue()) === 'lena@quick.co');
  ok('shows the transcript lines it used', /Transcript lines that drove this email/.test(await page.locator('.fu-drawer').innerText()));
  await page.click('.fu-drawer button:has-text("Copy body")'); await sleep(200);
  ok('copy body works', /^Hi Lena,/.test(await page.evaluate(() => navigator.clipboard.readText())));
  await page.click('button[aria-label="Close"]'); await sleep(300);
  ok('drafted call listed to reopen', /Lena Quick · Quick Co/.test(await page.locator('main').innerText()) && /Drafted/.test(await page.locator('main').innerText()));
  ok('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${pass + fail} passed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
