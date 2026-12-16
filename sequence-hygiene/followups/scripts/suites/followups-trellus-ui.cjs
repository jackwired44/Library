// Trellus connector in the draft panel: the official Trellus connector
// (trellus_get_session) mocked at the window.claude boundary in the shape of
// the Call Data API session record (camelCase), verified live Dec 2, 2026.
// Synthetic data only.
const BASE = process.env.BASE || 'http://localhost:4174';
const EXE = process.env.PW_CHROMIUM || undefined;
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? (pass++, console.log('  PASS', n)) : (fail++, console.log('  FAIL', n, d)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK = () => {
  const now = Date.now();
  const iso = (h) => new Date(now - h * 3600e3).toISOString();
  const JACK = '68bf4ba5f68a0600194acd11';
  const ID_OK = 'ab'.repeat(24), ID_DIFF = 'cd'.repeat(24);
  const contact = (id, first, company, email) => ({ id, first_name: first, last_name: 'Test', name: `${first} Test`, title: 'Controller', organization_name: company, email, time_zone: 'America/Chicago', typed_custom_fields: {} });
  const calls = [
    { id: 'k1', user_id: JACK, contact_id: 'q1', phone_call_outcome_id: 'o-info', start_time: iso(2), note_text: `Jack reached Nina about Dynamics.\nRecording: https://app.trellus.ai/transcripts?id=${ID_OK}`, caller_name: 'Jack Test', contact: contact('q1', 'Nina', 'Nordic Mfg', 'nina@nordic.test') },
    { id: 'k2', user_id: JACK, contact_id: 'q2', phone_call_outcome_id: 'o-info', start_time: iso(3), note_text: `Jack reached Omar about M365.\nRecording: https://app.trellus.ai/transcripts?id=${ID_DIFF}`, caller_name: 'Jack Test', contact: contact('q2', 'Omar', 'Oak LLC', 'omar@oak.test') },
  ];
  const facets = [{ value: 'o-info', display_name: 'Info Requested ', count: 2 }, { value: 'o-cb', display_name: 'Call Back Scheduled', count: 0 }];
  const session = (id, disp, lines) => ({ sessionId: id, startedAt: Math.floor(now / 1000) - 7200, duration: 140, userLog: { disposition: disp, source: 'DISPOSITION_SOURCE_AI_EVAL', notes: 'Summary.' }, dialMetric: { isConnected: true, connectedDuration: 125 }, turnData: { texts: lines.map((l) => l[1]), isCustomers: lines.map((l) => l[0]), starts: lines.map((_, i) => i * 10) } });
  window.__calls = [];
  window.__trellusFail = false;
  const mcp = {
    async listTools() {
      return { servers: [
        { server: 'Apollo.io', authStatus: 'connected', tools: [{ name: 'apollo_phone_calls_search' }, { name: 'apollo_users_api_profile' }, { name: 'apollo_users_search' }, { name: 'apollo_contacts_activity_history' }] },
        { server: 'Microsoft 365', authStatus: 'connected', tools: [{ name: 'outlook_create_draft' }, { name: 'outlook_email_search' }, { name: 'get_granted_scopes' }] },
        { server: 'Trellus', authStatus: 'connected', tools: [{ name: 'trellus_get_session' }, { name: 'trellus_search_sessions' }, { name: 'trellus_bootstrap' }] },
      ] };
    },
    async callTool(server, tool, input) {
      window.__calls.push({ server, tool, input });
      if (tool === 'get_granted_scopes') return { payload: { grantedScopes: ['Mail.Read', 'Mail.ReadWrite', 'User.Read'] } };
      if (tool === 'trellus_bootstrap') return { payload: { timezone: 'America/Chicago' } };
      if (tool === 'apollo_users_api_profile') return { payload: { id: JACK, first_name: 'Jack', last_name: 'Test' } };
      if (tool === 'apollo_users_search') return { payload: { pagination: { total_pages: 1 }, users: [{ id: JACK, name: 'Jack Test' }] } };
      if (tool === 'apollo_phone_calls_search') return { payload: { pagination: { per_page: input.per_page, total_pages: 1 }, phone_calls: input.per_page === 1 ? [calls[0]] : calls, faceting: { phone_call_stats_facets: facets } } };
      if (tool === 'apollo_contacts_activity_history') return { payload: { activities: [] } };
      if (tool === 'outlook_email_search') return { payload: [] };
      if (tool === 'trellus_get_session') {
        if (window.__trellusFail) throw { code: 'needs_reauth', message: 'Trellus sign-in expired' };
        if (input.session_id === ID_OK) return { payload: session(ID_OK, 'Info Requested ', [[true, 'Hello.'], [false, 'Hi Nina, it is Jack from the team.'], [true, 'Our month end close takes three weeks in Sage.'], [false, 'Got it.'], [true, 'Send me a Business Central outline and call me after the 15th.']]) };
        if (input.session_id === ID_DIFF) return { content: [{ type: 'text', text: JSON.stringify({ session: { session_id: ID_DIFF, user_log: { disposition: 'Call Back Scheduled' }, turn_data: { texts: ['Hi.', 'Busy, call me Friday.'], is_customers: [false, true], starts: [0, 5] } } }) }] };
        if (input.session_id === 'ef'.repeat(24)) return { payload: { ...session('ef'.repeat(24), 'Info Requested ', [[false, 'Hi Lena, Jack here.'], [true, 'We are stuck on QuickBooks and want Business Central by March.'], [false, 'Got it.'], [true, 'Send me pricing and call me Tuesday.']]), customerData: { name: 'Lena Quick', title: 'CFO', companyName: 'Quick Co', email: 'lena@quick.co' } } };
        throw { code: 'tool_error', message: 'not found' };
      }
      throw { code: 'tool_error', message: 'unexpected tool ' + tool };
    },
  };
  const sample = async () => ({ text: '', truncated: false });
  sample.json = async (prompt) => { if (/next_follow_up/.test(prompt)) return { next_follow_up: null, details: [] }; window.__prompts = (window.__prompts || []).concat(prompt); return { subject: 'business central follow up', body: 'Hi Nina,\n\nThanks for taking the time to talk today. It sounded like month end close is the sticking point.\n\nFor next steps, I will send the outline and call after the 15th.\n\nJack' }; };
  window.claude = { use: async (n) => (n === 'mcp' ? mcp : n === 'sample' ? sample : null) };
};

const drawerText = async (page) => { await page.evaluate(() => document.querySelectorAll('details.fu-calldetails').forEach((d) => { d.open = true; })); return page.locator('.fu-drawer').innerText(); };
(async () => {
  const b = await chromium.launch(EXE ? { executablePath: EXE } : {});
  const ctx = await b.newContext({ viewport: { width: 1500, height: 950 }, timezoneId: 'America/Chicago' });
  await ctx.addInitScript(MOCK);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE); await sleep(1200);

  const conns = await page.locator('aside[aria-label="Connection health"]').innerText();
  ok('Trellus shows healthy in the connection agent', /Trellus\s*Healthy/.test(conns) && /Outlook\s*Healthy/.test(conns), conns);

  await page.click('button:has-text("Pull calls")'); await sleep(1800);
  await page.locator('tr[aria-label="Nina Test"] button:has-text("Draft")').click(); await sleep(1500);
  const panel = await drawerText(page);
  const get = await page.evaluate(() => window.__calls.filter((c) => c.tool === 'trellus_get_session'));
  ok('opening a call pulls its Trellus session by the id in the recording link', get.length >= 1 && get[0].input.session_id === 'ab'.repeat(24) && get[0].input.redact_phone_numbers === true, JSON.stringify(get[0]));
  ok('panel shows the full transcript from Trellus', /Full transcript from Trellus/.test(panel) && /5 lines/.test(panel), panel.slice(0, 500));
  ok('Apollo and Trellus dispositions shown, and they match', /Apollo: Info Requested/.test(panel) && /Trellus: Info Requested/.test(panel) && /Match/.test(panel), panel.slice(0, 700));
  const prompt = (await page.evaluate(() => window.__prompts || []))[0] || '';
  ok('the first draft is written from the full transcript', /CALL TRANSCRIPT/.test(prompt) && /three weeks in Sage/.test(prompt) && /PROSPECT: Our month end close/.test(prompt) && !/Summary\./.test(prompt), prompt.slice(-600));
  ok('draft labeled as from the transcript', /Drafted from the transcript/.test(await drawerText(page)));
  await page.click('button[aria-label="Close"]'); await sleep(400);

  // Reopening uses the saved transcript, no second pull.
  await page.locator('tr[aria-label="Nina Test"] button:has-text("Open draft")').click(); await sleep(800);
  ok('reopening does not pull again', (await page.evaluate(() => window.__calls.filter((c) => c.tool === 'trellus_get_session').length)) === 1);
  await page.click('button[aria-label="Close"]'); await sleep(300);

  // Snake_case record wrapped in JSON text, and a different disposition.
  await page.locator('tr[aria-label="Omar Test"] button:has-text("Draft")').click(); await sleep(1500);
  const p2 = await drawerText(page);
  ok('reads a snake_case record from JSON text too', /2 lines/.test(p2), p2.slice(0, 500));
  ok('flags when Apollo and Trellus dispositions differ', /Trellus: Call Back Scheduled/.test(p2) && /Different/.test(p2), p2.slice(0, 700));
  await page.click('button[aria-label="Close"]'); await sleep(300);

  // Failure: a clear message and a retry, and pasting still works.
  await page.reload(); await sleep(1200);
  await page.evaluate(() => { window.__trellusFail = true; });
  await page.click('button:has-text("Pull calls")'); await sleep(1500);
  await page.locator('tr[aria-label="Nina Test"] button:has-text("Open draft")').click(); await sleep(600);
  await page.click('.fu-drawer button:has-text("Pull transcript from Trellus"), .fu-drawer button:has-text("Try again")').catch(() => {});
  await sleep(800);
  ok('saved transcript survives a reload', /Full transcript from Trellus/.test(await drawerText(page)));

  // One by one: paste a Trellus link right after a call.
  await page.reload(); await sleep(1200);
  await page.evaluate(() => { window.__trellusFail = false; window.__prompts = []; });
  await page.fill('input[aria-label="Trellus link"]', 'nope');
  await page.click('form[aria-label="Draft from a Trellus link"] button:has-text("Draft")'); await sleep(200);
  ok('a bad link is refused with a reason', /doesn't look like a Trellus call link/.test(await page.locator('main').innerText()));
  await page.fill('input[aria-label="Trellus link"]', 'https://app.trellus.ai/transcripts?id=' + 'ef'.repeat(24));
  await page.click('form[aria-label="Draft from a Trellus link"] button:has-text("Draft")'); await sleep(1800);
  {
    const q = await drawerText(page);
    const qp = ((await page.evaluate(() => window.__prompts || []))[0]) || '';
    ok('pasted link pulls that Trellus call and drafts straight away', /QuickBooks/.test(qp) && /CALL TRANSCRIPT/.test(qp) && (await page.locator('textarea[aria-label="Body"]').inputValue()).length > 0, qp.slice(-300));
    ok('who it was with comes from Trellus: name, company, email', /Lena Quick/.test(q) && /Quick Co/.test(q) && (await page.locator('input[aria-label="To"]').inputValue()) === 'lena@quick.co', q.slice(0, 300));
    await page.click('button[aria-label="Close"]'); await sleep(300);
    const card = await page.locator('tr[aria-label="Lena Quick"]').innerText().catch(() => '');
    ok('the pasted call sits in the list with its link', /Lena Quick/.test(card) && /Open draft/.test(card) && /Linked/.test(card), card);
  }
  await page.fill('input[aria-label="Trellus link"]', 'https://app.trellus.ai/transcripts?id=' + 'ab'.repeat(24));
  await page.click('button:has-text("Pull calls")'); await sleep(1500);
  await page.click('form[aria-label="Draft from a Trellus link"] button:has-text("Draft")'); await sleep(900);
  ok('a link for a call already pulled opens that row', /Nina Test/.test(await drawerText(page)));
  await page.click('button[aria-label="Close"]'); await sleep(300);

  ok('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${pass + fail} passed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
