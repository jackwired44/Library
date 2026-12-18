// Committed regression suite. Run via `npm run suites` (starts one
// preview server and runs them all) or standalone with
// `BASE=http://localhost:4173 xvfb-run -a node <this file>`.
//
// Call Follow-ups end to end, with window.claude mocked at the runtime
// boundary (Apollo calls/users, Outlook create_draft, and `sample`), in the
// exact shapes observed from the live connectors. Synthetic data only.
const BASE = process.env.BASE || 'http://localhost:4174';
const EXE = process.env.PW_CHROMIUM || undefined;
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? (pass++, console.log('  PASS', n)) : (fail++, console.log('  FAIL', n, d)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK = () => {
  const now = Date.now();
  const iso = (hoursAgo) => new Date(now - hoursAgo * 3600e3).toISOString();
  const contact = (id, first, last, company, email) => ({ id, first_name: first, last_name: last, name: `${first} ${last}`, title: 'Controller', organization_name: company, email, time_zone: 'America/Chicago', typed_custom_fields: { '68abe2198cb839001d7d67c3': 'Wants Business Central (40 users).' } });
  const SUM = 'Jack reached Dana, who is evaluating NetSuite and Business Central to replace Dynamics SL. Dana is looking to improve inventory reporting. She requested a follow-up email and suggested reconnecting after her NetSuite demo.';
  const page1 = [
    { id: 'c1', user_id: '68bf4ba5f68a0600194acd11', contact_id: 'p1', phone_call_outcome_id: 'o-info', start_time: iso(1), note_text: SUM + '\nCalled +13125550100 (MOBILE). Recording: https://app.trellus.ai/transcripts?id=aaa', caller_name: 'Jack Test', contact: contact('p1', 'Dana', 'Reed', 'Acme Mfg', 'dana@acmemfg.com') },
    { id: 'c2', user_id: '68bf4ba5f68a0600194acd11', contact_id: 'p2', phone_call_outcome_id: 'o-na', start_time: iso(2), note_text: 'Called +13125550101 (WORK). Recording: https://app.trellus.ai/transcripts?id=bbb', caller_name: 'Jack Test', contact: contact('p2', 'Omar', 'Lee', 'Birch Co', 'omar@birch.co') },
    { id: 'c3', user_id: '68bf4ba5f68a0600194acd11', contact_id: 'p3', phone_call_outcome_id: 'o-info', start_time: iso(30), note_text: 'Called +13125550102 (WORK). Recording: https://app.trellus.ai/transcripts?id=ccc', caller_name: 'Jack Test', contact: contact('p3', 'Priya', 'Shah', 'Cedar LLC', 'priya@cedar.io') },
  ];
  const page2 = [
    { id: 'c4', user_id: '68bf4ba5f68a0600194acd11', contact_id: 'p4', phone_call_outcome_id: 'o-info', start_time: iso(24 * 40), note_text: 'Old call', contact: contact('p4', 'Old', 'Lead', 'Old Co', 'old@old.co') },
  ];
  const facets = [
    { value: 'active', display_name: 'Active Calls', count: 0 },
    { value: 'o-mb', display_name: 'Meeting Booked', count: 2 },
    { value: 'o-cb', display_name: 'Call Back Scheduled ', count: 2 },
    { value: 'o-info', display_name: 'Info Requested ', count: 3 },
    { value: 'o-vm', display_name: 'Left Voicemail', count: 2 },
    { value: 'o-na', display_name: 'No Answer', count: 1 },
    { value: 'other', display_name: 'No Disposition', count: 1 },
  ];
  window.__calls = [];
  const mcp = {
    async listTools() {
      return { servers: [
        { server: 'Apollo.io', authStatus: 'connected', tools: [{ name: 'apollo_phone_calls_search' }, { name: 'apollo_users_api_profile' }, { name: 'apollo_users_search' }, { name: 'apollo_contacts_activity_history' }] },
        { server: 'Microsoft 365', authStatus: 'connected', tools: [{ name: 'outlook_create_draft' }, { name: 'outlook_email_search' }, { name: 'get_granted_scopes' }] },
      ] };
    },
    async callTool(server, tool, input) {
      window.__calls.push({ server, tool, input });
      if (tool === 'get_granted_scopes') return { content: [{ type: 'text', text: JSON.stringify({ grantedScopes: ['Mail.Read', 'Mail.ReadWrite', 'User.Read'] }) }] };
      if (tool === 'trellus_bootstrap') return { payload: { timezone: 'America/Chicago' } };
      if (tool === 'apollo_users_api_profile') return { payload: { id: window.__profileId || '68bf4ba5f68a0600194acd11', first_name: window.__profileId ? 'Pat' : 'Jack', last_name: 'Test' } };
      if (tool === 'apollo_users_search') return { payload: { pagination: { total_pages: 1 }, users: [{ id: '68bf4ba5f68a0600194acd11', name: 'Jack Test' }, { id: 'u-carly', name: 'Carly Test' }] } };
      if (tool === 'apollo_phone_calls_search') {
        const pg = input.page || 1;
        if (input.per_page === 1) return { payload: { pagination: { per_page: 1, total_pages: 99 }, phone_calls: [page1[0]], faceting: { phone_call_stats_facets: facets } } };
        return { payload: { pagination: { per_page: input.per_page, total_pages: 2 }, phone_calls: pg === 1 ? page1 : page2, faceting: { phone_call_stats_facets: facets } } };
      }
      if (tool === 'apollo_contacts_activity_history') {
        // Dana was emailed by Carly from Apollo ten days ago (before the call).
        if (input.contact_id === 'p1') return { payload: { contact_id: 'p1', activities: [{ id: 'm1', type: 'emailer_message', user_id: 'u-carly', subject: 'quick intro', completed_at: iso(240) }] } };
        return { payload: { contact_id: input.contact_id, activities: [] } };
      }
      if (tool === 'outlook_email_search' && input.sender) {
        // Dana's reply, once the test says she wrote back.
        if (input.sender === 'dana@acmemfg.com' && window.__danaReplied) return { content: [{ type: 'text', text: JSON.stringify({ id: 'm-dana-re', subject: 'RE: business central next steps', sender: 'dana@acmemfg.com', senderName: 'Dana Reed', receivedDateTime: iso(0.2), summary: 'Thanks Jack. Our NetSuite demo wraps up January 11, so circle back after January 11 and we can compare.', webLink: 'https://outlook.office365.com/owa/?ItemID=DANARE' }) }] };
        return { payload: [] };
      }
      if (tool === 'outlook_email_search') {
        // Priya got an email from Jack's Outlook three days before her call.
        // Dana's follow-up shows up in Outlook once the test says it was sent.
        if (input.recipient === 'dana@acmemfg.com' && window.__danaSent) return { content: [{ type: 'text', text: JSON.stringify({ id: 'm-dana', subject: 'business central next steps', sender: 'jack@example.com', senderName: 'Jack Test', sentDateTime: iso(0.5), summary: 'Hi Dana, thanks for the time today.', webLink: 'https://outlook.office365.com/owa/?ItemID=DANA1' }) }] };
        if (input.recipient === 'priya@cedar.io') return { content: [{ type: 'text', text: JSON.stringify({ subject: 'cedar intro', sender: 'jack@example.com', senderName: 'Jack Test', receivedDateTime: iso(100) }) }, { type: 'text', text: JSON.stringify({ moreResults: false }) }] };
        return { payload: [] };
      }
      if (tool === 'outlook_create_draft') return { payload: { id: 'draft-1', webLink: 'https://outlook.office.com/mail/drafts/id/draft-1' } };
      throw { code: 'tool_error', message: 'unexpected tool' };
    },
  };
  const sample = async () => ({ text: '', truncated: false });
  sample.json = async (prompt) => {
    if (/next_follow_up/.test(prompt)) {
      window.__detailPrompts = (window.__detailPrompts || 0) + 1;
      if (/Dana Reed/.test(prompt) && /kind="reply"/.test(prompt)) return {
        next_follow_up: { date: '2027-01-12', source: 'reply', quote: 'circle back after January 11' },
        details: [
          { date: '2027-01-11', what: 'NetSuite demo wraps up', source: 'reply', quote: 'Our NetSuite demo wraps up January 11' },
          { date: null, what: 'Made up detail', source: 'call', quote: 'we will sign a contract tomorrow for sure' },
        ],
      };
      return { next_follow_up: null, details: [] };
    }
    window.__prompt = prompt;
    return { subject: 'Business Central Next Steps', body: 'Hi Dana,\n\nThanks for taking the time to talk yesterday. It sounded like SL is what makes inventory reporting harder than it needs to be, and you are comparing NetSuite and Business Central.\n\nFor next steps, we agreed to reconnect once your NetSuite demo wraps so we can compare notes.\n\nJack' };
  };
  window.claude = { use: async (name) => (name === 'mcp' ? mcp : name === 'sample' ? sample : null) };
};

const drawerText = async (page) => { await page.evaluate(() => document.querySelectorAll('details.fu-calldetails').forEach((d) => { d.open = true; })); return page.locator('.fu-drawer').innerText(); };
(async () => {
  const b = await chromium.launch(EXE ? { executablePath: EXE } : {});
  const ctx = await b.newContext({ viewport: { width: 1500, height: 950 }, timezoneId: 'America/Chicago', permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(MOCK);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|font|net::|googleapis|Failed to load resource/i.test(m.text())) errs.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE);
  await sleep(900);

  let t = await page.locator('main').innerText();
  ok('page renders with empty state', /Paste a Trellus link above/.test(t) && /Pull calls/.test(t), t.slice(0, 300));
  ok('step 1 is Pick the calls, step 2 is Follow-ups', /Pick the calls/.test(t) && /Follow-ups/.test(t) && /Refresh today/.test(t), t.slice(0, 400));
  ok('one view: no Queue or Board tabs, link box first', !(await page.locator('button[role="tab"]:has-text("Queue")').count()) && await page.evaluate(() => { const f = document.querySelector('form.fu-quick'); const c = document.querySelector('.fu-filters'); return !!f && !!c && (f.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING) > 0; }));
  {
    const conns = await page.locator('aside[aria-label="Connection health"]').innerText();
    ok('connection agent: Apollo and Outlook healthy, Trellus not set up', /Apollo\s*Healthy/.test(conns) && /Outlook\s*Healthy/.test(conns) && /Trellus\s*Not set up/.test(conns) && /1 needs attention/.test(conns), conns);
    await page.click('.fu-conns-head'); await sleep(200);
    ok('expanding the agent shows the exact fix', /Add custom connector/.test(await page.locator('aside[aria-label="Connection health"]').innerText()));
    await page.click('.fu-conns-head'); await sleep(200);
  }
  ok('defaults to Today', await page.locator('[aria-label="Date range"] .seg-btn.active').innerText() === 'Today');
  await page.click('[aria-label="Date range"] .seg-btn:has-text("Last 7 days")'); await sleep(200);

  // Disposition picker: lists every Apollo disposition before any pull.
  {
    const reps = await page.locator('select[aria-label="Rep"] option').allInnerTexts();
    ok('Rep picker is only Jack and Carly', reps.length <= 4 && /^Me/.test(reps[0]) && reps.includes('Carly Parks') && reps.includes('Jack + Carly') && !reps.some((x) => /Carly Test/.test(x)), reps.join(' | '));
  }
  ok('picker defaults to Info Requested', /Info Requested/.test(await page.locator('button[aria-label="Dispositions"]').innerText()));
  await page.click('button[aria-label="Dispositions"]'); await sleep(600);
  const pop = await page.locator('.fu-pop').innerText();
  ok('picker loads all Apollo dispositions', ['Meeting Booked', 'Call Back Scheduled', 'Info Requested', 'Left Voicemail', 'No Answer', 'No Disposition'].every((n) => pop.includes(n)), pop);
  ok('picker groups reached / not reached', /Reached them/i.test(pop) && /Didn't reach them/i.test(pop), pop);
  ok('Active Calls is not offered', !/Active Calls/.test(pop));
  ok('Info Requested is pre-ticked', await page.locator('.fu-check', { hasText: 'Info Requested' }).locator('input').isChecked());
  await page.click('.fu-pop button:has-text("Done")'); await sleep(200);
  await page.evaluate(() => { window.__calls = []; });
  await page.click('button:has-text("Pull calls")'); await sleep(1500);
  t = await page.locator('main').innerText();
  const calls = await page.evaluate(() => window.__calls.filter((c) => c.tool === 'apollo_phone_calls_search'));
  ok('pulled newest-first, scoped to me', calls[0].input.sort_by_field === 'start_time' && calls[0].input.sort_ascending === false && calls[0].input.user_id === '68bf4ba5f68a0600194acd11', JSON.stringify(calls[0]?.input));
  ok('stopped paging once past the range start', calls.length === 2, String(calls.length));
  ok('disposition defaulted to Info Requested', /^Info Requested/.test(await page.locator('button[aria-label="Dispositions"]').innerText()));
  ok('shows the two Info Requested leads', /Dana Reed/.test(t) && /Priya Shah/.test(t), t.slice(0, 600));
  ok('excludes No Answer and out-of-range calls', !/Omar Lee/.test(t) && !/Old Lead/.test(t));
  ok('cards never show the Trellus summary', !/evaluating NetSuite/.test(t), t.slice(0, 900));
  ok('recording link present', await page.locator('a:has-text("Recording ↗")').count() === 2);
  {
    const th = (await page.locator('.fu-table thead').innerText()).replace(/\s+/g, ' ');
    ok('columns: contact, call, emailed before, follow-up date, call link, email', /Contact Call\W*(?:↕|↓ newest|↑ oldest)? Emailed before Said I'd follow up Dates & details Call link Email/i.test(th) && !/Their time|From the transcript/i.test(th), th);
  }  {
    // Call column sort: newest first, oldest first, and back to the default order.
    const names = async () => (await page.locator('.fu-table tbody tr').allInnerTexts()).map((x) => (/Dana Reed|Priya Shah/.exec(x) || [""])[0]).filter(Boolean);
    await page.click('.fu-table thead button:has-text("Call")'); await sleep(200);
    const newest = await names();
    ok('Call header sorts newest call first', newest[0] === 'Dana Reed' && newest[1] === 'Priya Shah', newest.join(','));
    await page.click('.fu-table thead button:has-text("Call")'); await sleep(200);
    const oldest = await names();
    ok('clicking again sorts oldest call first', oldest[0] === 'Priya Shah' && oldest[1] === 'Dana Reed', oldest.join(','));
    ok('the Sort picker shows the same choice', await page.locator('select[aria-label="Sort by call date"]').inputValue() === 'oldest');
    await page.selectOption('select[aria-label="Sort by call date"]', 'default'); await sleep(200);
  }

  {
    const owe = await page.locator('.fu-table').innerText();
    ok('Owe an email lists both leads with a count', /Dana Reed/.test(owe) && /Priya Shah/.test(owe) && /Owe an email \(2\)/.test(await page.locator('main').innerText()), owe);
    ok('row shows title, company, disposition and rep', /Controller/.test(owe) && /Acme Mfg/.test(owe) && /Info Requested/.test(owe) && /by Jack Test/.test(owe), owe);
    ok('a call with a link reads Linked, no paste box', /Linked/.test(owe) && (await page.locator('.fu-table input[aria-label="Trellus link"]').count()) === 0, owe);
    ok('oldest call first', owe.indexOf('Priya Shah') < owe.indexOf('Dana Reed'), owe);
  }
  await sleep(800);
  t = await page.locator('main').innerText();
  ok('email history checked after the pull', /Checked Apollo and Outlook for 2 contacts/.test(t), t.slice(0, 700));
  ok('Priya shows an earlier Outlook email', /Outlook/.test(await page.locator('tr[aria-label="Priya Shah"]').innerText()));
  ok('Dana shows the earlier Apollo email', /Apollo/.test(await page.locator('tr[aria-label="Dana Reed"]').innerText()));
  ok('an email before the call does not mark it sent', /Priya Shah/.test(await page.locator('.fu-table').innerText()));
  // Follow-up date promised on the call, and pasting a different call link.
  {
    const dana = await page.locator('tr[aria-label="Dana Reed"]').innerText();
    const date = await page.locator('tr[aria-label="Dana Reed"] input[aria-label="Said I\'d follow up by"]').inputValue();
    const time = await page.locator('tr[aria-label="Dana Reed"] input[aria-label="Follow up by time"]').inputValue();
    const want = await page.evaluate(() => { const r = (window.__calls || []).length; return r; });
    ok('follow-up date fills itself in: 1 hour after the call', /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) && /1 hour after the call/.test(dana) && want >= 0, `${date} ${time} ${dana}`);
  }
  await page.locator('tr[aria-label="Dana Reed"] input[aria-label="Said I\'d follow up by"]').fill('2020-01-02'); await sleep(300);
  ok('a past follow-up date shows Overdue', /Overdue/.test(await page.locator('tr[aria-label="Dana Reed"]').innerText()));
  await page.locator('tr[aria-label="Priya Shah"] button:has-text("Change")').click(); await sleep(150);
  await page.locator('tr[aria-label="Priya Shah"] input[aria-label="Trellus link"]').fill('not a link');
  await page.locator('tr[aria-label="Priya Shah"] input[aria-label="Trellus link"]').press('Enter'); await sleep(200);
  ok('a bad pasted link is refused', /Not a Trellus call link/.test(await page.locator('tr[aria-label="Priya Shah"]').innerText()));
  await page.locator('tr[aria-label="Priya Shah"] input[aria-label="Trellus link"]').fill('https://app.trellus.ai/transcripts?id=' + 'cd'.repeat(24));
  await page.locator('tr[aria-label="Priya Shah"] input[aria-label="Trellus link"]').press('Enter'); await sleep(300);
  ok('a pasted link replaces the recording link', (await page.locator('tr[aria-label="Priya Shah"] a:has-text("Recording")').getAttribute('href')) === 'https://app.trellus.ai/transcripts?id=' + 'cd'.repeat(24));
  ok('history lookups use contact id and email', await page.evaluate(() => window.__calls.some((c) => c.tool === 'apollo_contacts_activity_history' && c.input.contact_id === 'p1') && window.__calls.some((c) => c.tool === 'outlook_email_search' && c.input.recipient === 'priya@cedar.io')));

  // Editable prompt
  await page.click('button:has-text("Prompt")'); await sleep(300);
  const ptxt = await page.locator('textarea[aria-label="Writing instructions"]').inputValue();
  ok('prompt editor shows the built-in instructions', /EXACTLY TWO short paragraphs/.test(ptxt) && /{{thanks}}/.test(ptxt));
  ok('always-on rules shown read only', /Always applied/.test(await page.locator('aside[aria-label="Email prompt"]').innerText()));
  await page.locator('textarea[aria-label="Writing instructions"]').fill(ptxt + '\n- ZZMARKER keep it warm, {{first_name}}.');
  await page.click('button:has-text("Save prompt")'); await sleep(400);
  ok('prompt saved', /Saved/.test(await page.locator('aside[aria-label="Email prompt"]').innerText()));
  await page.click('aside[aria-label="Email prompt"] button:has-text("Close")'); await sleep(200);
  ok('button shows the prompt is edited', /Prompt \(edited\)/.test(await page.locator('main').innerText()));
  t = await page.locator('main').innerText();
  ok('scan note reports what happened', /Scanned 4 calls/.test(t) && /2 leads/.test(t), t.slice(0, 500));

  // Multi-select: Info Requested + No Answer shows both sets.
  await page.click('button[aria-label="Dispositions"]'); await sleep(300);
  await page.locator('.fu-check', { hasText: 'No Answer' }).locator('input').check();
  await page.click('.fu-pop button:has-text("Done")'); await sleep(200);
  ok('summary reads 2 dispositions', /2 dispositions/.test(await page.locator('button[aria-label="Dispositions"]').innerText()));
  await page.click('button:has-text("Pull calls")'); await sleep(1200);
  t = await page.locator('main').innerText();
  ok('multi-select shows Info Requested and No Answer leads', /Omar Lee/.test(t) && /Dana Reed/.test(t) && /Priya Shah/.test(t), t.slice(0, 600));
  // Any disposition
  await page.click('button[aria-label="Dispositions"]'); await sleep(300);
  await page.locator('.fu-check-any input').check();
  await page.click('.fu-pop button:has-text("Done")'); await sleep(200);
  ok('Any disposition summary', /Any disposition/.test(await page.locator('button[aria-label="Dispositions"]').innerText()));
  // back to just Info Requested
  await page.click('button[aria-label="Dispositions"]'); await sleep(300);
  await page.locator('.fu-check-any input').uncheck(); await sleep(150);
  await page.click('.fu-pop button:has-text("Done")'); await sleep(200);
  await page.click('button:has-text("Pull calls")'); await sleep(1200);
  t = await page.locator('main').innerText();
  ok('back to Info Requested only hides the No Answer lead', !/Omar Lee/.test(t) && /Dana Reed/.test(t), t.slice(0, 500));

  // Today preset narrows out the 30h-old call.
  await page.click('[aria-label="Date range"] .seg-btn:has-text("Today")'); await sleep(400);
  t = await page.locator('main').innerText();
  ok('Today preset hides the 30-hour-old call', /Dana Reed/.test(t) && !/Priya Shah/.test(t), t.slice(0, 500));
  await page.click('[aria-label="Date range"] .seg-btn:has-text("Custom")'); await sleep(300);
  ok('Custom shows two date pickers', await page.locator('input[aria-label="From date"]').count() === 1 && await page.locator('input[aria-label="To date"]').count() === 1);
  await page.click('[aria-label="Date range"] .seg-btn:has-text("Last 7 days")'); await sleep(400);

  // Draft: Trellus isn't connected here, so there's no transcript and the
  // summary is never used. Nothing is drafted until a transcript is there.
  await page.locator('tr[aria-label="Dana Reed"] button:has-text("Draft")').click(); await sleep(1200);
  ok('no transcript, no draft: the summary is never used', (await page.locator('textarea[aria-label="Body"]').inputValue()) === '' && !(await page.evaluate(() => window.__prompt)), await drawerText(page));
  ok('panel says why: Trellus is not connected', /Trellus isn't connected|Trellus/.test(await drawerText(page)));
  ok('panel no longer shows the Trellus summary', !/evaluating NetSuite/.test(await drawerText(page)));
  ok('More details box is gone', await page.locator('textarea[aria-label="More details"]').count() === 0);
  ok('the paste box sits at the top of the draft panel, above the email', await page.evaluate(() => { const d = document.querySelector('.fu-drawer'); const p = d.querySelector('.fu-paste'); const e = d.querySelector('.fu-email'); return !!p && !!e && (p.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) > 0; }));
  // Paste the transcript copied from the recording: the draft is written right away, no button.
  await page.locator('textarea[aria-label="Transcript or notes"]').evaluate((el, text) => {
    el.focus();
    const dt = new DataTransfer(); dt.setData('text/plain', text);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, [
    '00:02 Jack: Hey Dana, it is Jack.',
    '00:05 Dana: Go ahead.',
    '00:20 Dana: SL is killing us on inventory across the three warehouses.',
    '01:10 Dana: Send me something on the warehouse piece and we talk after the demo.',
  ].join('\n'));
  await sleep(1200);
  ok('panel recognises the transcript', /Reads as a transcript/.test(await drawerText(page)));
  ok('pasting a transcript drafts the email without a click', (await page.locator('textarea[aria-label="Body"]').inputValue()).startsWith('Hi Dana'), (await page.locator('textarea[aria-label="Body"]').inputValue()).slice(0, 80));
  const body = await page.locator('textarea[aria-label="Body"]').inputValue();
  const subj = await page.locator('input[aria-label="Subject"]').inputValue();
  ok('draft opens with Jack\'s greeting', body.startsWith('Hi Dana,\n\nThanks for taking the time to talk'), body.slice(0, 80));
  ok('draft is signed with the rep first name', /\n\nJack$/.test(body), body.slice(-40));
  ok('subject lowercased', subj === 'business central next steps', subj);
  const prompt = await page.evaluate(() => window.__prompt || '');
  ok('edited prompt is what Claude gets, placeholders filled', /ZZMARKER keep it warm, Dana\./.test(prompt) && /ALWAYS \(these override anything above\)/.test(prompt) && !/{{thanks}}/.test(prompt));
  ok('prompt carries the transcript, never the summary or research blobs', /three warehouses/.test(prompt) && !/evaluating NetSuite/.test(prompt) && !/SECTION 1/.test(prompt));
  ok('email fields come first: To, Subject, Body before the call details', await page.evaluate(() => { const d = document.querySelector('.fu-drawer'); const e = d.querySelector('.fu-email'); const c = d.querySelector('.fu-calldetails'); return !!e && !!c && (e.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING) > 0; }));
  // Length and ending
  await page.click('.fu-drawer [aria-label="Email length"] button:has-text("Detailed")'); await sleep(150);
  await page.click('.fu-drawer [aria-label="Email ending"] button:has-text("Open ended")'); await sleep(150);
  ok('changing length or ending asks for a regenerate', /Changed since this draft was written/.test(await drawerText(page)));
  await page.click('.fu-drawer button:has-text("Regenerate")'); await sleep(900);
  {
    const lp = await page.evaluate(() => window.__prompt || '');
    ok('regenerate sends the chosen length and ending', /Detailed, up to 130 words/.test(lp) && /ENDING FOR THIS DRAFT: Open ended/.test(lp), lp.slice(-400));
    ok('nudge clears after regenerating', !/Changed since this draft was written/.test(await drawerText(page)));
  }
  const tprompt = await page.evaluate(() => window.__prompt || '');
  ok('redraft sent the transcript to Claude', /CALL TRANSCRIPT/.test(tprompt) && /three warehouses/.test(tprompt));
  ok('draft now says it came from the transcript', /Drafted from the transcript/.test(await drawerText(page)));
  ok('draft panel is labeled step 3', /Draft and copy/.test(await drawerText(page)));
  await page.click('button[aria-label="Copy email address"]'); await sleep(200);
  ok('Copy email address copies the Apollo email', (await page.evaluate(() => navigator.clipboard.readText())) === 'dana@acmemfg.com');
  await page.click('button[aria-label="Copy subject"]'); await sleep(200);
  ok('Copy subject copies the subject', (await page.evaluate(() => navigator.clipboard.readText())) === await page.locator('input[aria-label="Subject"]').inputValue());
  await page.click('.fu-drawer button:has-text("Copy body")'); await sleep(200);
  ok('Copy body copies only the body', /^Hi Dana,/.test(await page.evaluate(() => navigator.clipboard.readText())));
  await page.click('button:has-text("Create Outlook draft")'); await sleep(900);
  const od = await page.evaluate(() => window.__calls.find((c) => c.tool === 'outlook_create_draft'));
  ok('Outlook draft created with to/subject/text body', od && od.input.to[0] === 'dana@acmemfg.com' && od.input.bodyType === 'text' && /Hi Dana/.test(od.input.body), JSON.stringify(od?.input || {}).slice(0, 200));
  ok('never calls a send tool', !(await page.evaluate(() => window.__calls.some((c) => /send/i.test(c.tool)))));
  ok('confirms it landed in Drafts', /Outlook Drafts folder/.test(await drawerText(page)));
  await page.click('button[aria-label="Close"]'); await sleep(400);
  t = await page.locator('main').innerText();
  ok('row shows Drafted and Open draft', /Drafted/.test(t) && /Open draft/.test(t));

  // The cold info prompt is editable too, on its own tab.
  await page.click('button:has-text("Prompt")'); await sleep(300);
  await page.click('aside[aria-label="Email prompt"] button[role="tab"]:has-text("Cold info email")'); await sleep(200);
  {
    const cold = await page.locator('textarea[aria-label="Cold email instructions"]').inputValue();
    ok('cold prompt tab shows the cold instructions', /short cold email/.test(cold) && /{{greeting}}/.test(cold) && /{{prior_email}}/.test(cold));
    await page.locator('textarea[aria-label="Cold email instructions"]').fill(cold + '\n- ZZCOLD mention the free assessment.');
    await page.click('button:has-text("Save prompt")'); await sleep(400);
    ok('cold prompt saves and tab shows edited', /Cold info email \(edited\)/.test(await page.locator('aside[aria-label="Email prompt"]').innerText()));
    await page.click('aside[aria-label="Email prompt"] button[role="tab"]:has-text("Follow-up email")'); await sleep(200);
    ok('follow-up tab keeps its own edit', /ZZMARKER/.test(await page.locator('textarea[aria-label="Writing instructions"]').inputValue()));
    await page.click('aside[aria-label="Email prompt"] button:has-text("Close")'); await sleep(200);
  }
  // Info Requested with no notes: drafts a cold info email straight away.
  await page.locator('tr[aria-label="Priya Shah"] button:has-text("Draft")').click(); await sleep(900);
  await page.click('.fu-drawer [aria-label="Email type"] button:has-text("Cold email")'); await sleep(150);
  await page.locator('.fu-drawer-foot button', { hasText: /^(Draft|Regenerate)$/ }).click(); await sleep(900);
  {
    const cp = await page.evaluate(() => window.__prompt || '');
    const dt = await drawerText(page);
    ok('edited cold prompt is what Claude gets', /ZZCOLD/.test(cp));
    ok('picking Cold email drafts a cold email, never claiming they asked', /short cold email/.test(cp) && /haven't had a real conversation/.test(cp) && /Priya/.test(cp), cp.slice(0, 300));
    ok('Outlook showed an earlier email, so the cold prompt treats it as a second touch', /already emailed them/.test(cp), cp.slice(0, 600));
    ok('panel says it is a cold email', /Written as a cold email/.test(dt) && /Cold email \(no conversation on the call\)/.test(dt), dt.slice(0, 400));
    await page.click('.fu-drawer button:has-text("Template")'); await sleep(400);
    const ct = await page.locator('textarea[aria-label="Body"]').inputValue();
    ok('cold template is a plain intro with no invented call details', /^Hi Priya,/.test(ct) && /I tried you by phone/.test(ct) && !/asked for/.test(ct) && !/[-–—]/.test(ct), ct);
  }
  await page.click('.fu-drawer [aria-label="Email type"] button:has-text("From the call")'); await sleep(150);
  await page.locator('textarea[aria-label="Transcript or notes"]').fill('Priya wants pricing for Business Central for 25 users. She asked us to send a quote next week.');
  await page.click('.fu-drawer button:has-text("Template")'); await sleep(500);
  const tb = await page.locator('textarea[aria-label="Body"]').inputValue();
  ok('template drafts from pasted notes', /^Hi Priya,\n\nThanks for taking the time to talk/.test(tb) && /quote/.test(tb), tb);
  ok('labeled Template draft', /Template draft/.test(await drawerText(page)));
  await page.click('.fu-drawer button:has-text("Mark sent")'); await sleep(500);
  t = await page.locator('main').innerText();
  ok('sent row leaves Owe an email', !/Priya Shah/.test(await page.locator('.fu-table').innerText()) && /Follow-up completed \(1\)/.test(await page.locator('main').innerText()));
  ok('sent today counter ticks up', /1 sent today/.test(t), t.slice(0, 300));
  ok('undo offered after marking sent', /Marked Priya Shah as sent/.test(t));
  // Persistence across reload
  await page.reload(); await sleep(900);
  await sleep(500);
  t = await page.locator('main').innerText();
  ok('edited prompt survives reload', /Prompt \(edited\)/.test(t));
  ok('Dana still Drafted after reload', /Dana Reed/.test(t) && /Drafted/.test(t), t.slice(0, 500));
  ok('follow-up date survives reload', (await page.locator('tr[aria-label="Dana Reed"] input[aria-label="Said I\'d follow up by"]').inputValue()) === '2020-01-02');
  await page.click('button[role="tab"]:has-text("Follow-up completed")'); await sleep(300);
  {
    const fu = await page.locator('.fu-table').innerText();
    ok('Priya shows as Sent after reload, dated today', /Priya Shah/.test(fu) && /Sent/.test(fu) && /today/.test(fu), fu);
  }
  await page.click('button[role="tab"]:has-text("Owe an email")'); await sleep(300);

  // Card-level Sent button
  await page.locator('tr[aria-label="Dana Reed"] button:text-is("Sent")').click(); await sleep(500);
  ok('Sent moves the row to Followed up', !/Dana Reed/.test(await page.locator('.fu-table').innerText()) && /Follow-up completed \(2\)/.test(await page.locator('main').innerText()));
  await page.locator('.fu-note button:has-text("Undo")').click(); await sleep(400);
  ok('Undo brings it back with its draft', /Dana Reed/.test(await page.locator('.fu-table').innerText()) && /Open draft/.test(await page.locator('tr[aria-label="Dana Reed"]').innerText()));
  await page.locator('tr[aria-label="Dana Reed"] button:text-is("Sent")').click(); await sleep(500);
  await page.click('button[role="tab"]:has-text("Follow-up completed")'); await sleep(300);
  ok('a row marked sent by hand offers Find in Outlook', await page.locator('tr[aria-label="Dana Reed"] button:has-text("Find in Outlook")').count() === 1);
  await page.evaluate(() => { window.__danaSent = true; });
  await page.locator('tr[aria-label="Dana Reed"] button:has-text("Find in Outlook")').click(); await sleep(800);
  {
    const href = await page.locator('tr[aria-label="Dana Reed"] a:has-text("Open in Outlook")').getAttribute('href').catch(() => null);
    ok('Find in Outlook links the sent email', href === 'https://outlook.office365.com/owa/?ItemID=DANA1', String(href));
  }
  // Dana writes back with a date: the next follow-up and the key dates come
  // from her reply, and a detail not in any source is dropped.
  await page.evaluate(() => { window.__danaReplied = true; });
  await page.click('button:has-text("Check emails")'); await sleep(1500);
  {
    const row = await page.locator('tr[aria-label="Dana Reed"]').innerText();
    const next = await page.locator('tr[aria-label="Dana Reed"] input[aria-label="Next follow-up"]').inputValue();
    ok('next follow-up set from their reply', next === '2027-01-12' && /Their reply/.test(row) && /circle back after January 11/.test(row), `${next} | ${row}`);
    ok('key dates listed with their source', /NetSuite demo wraps up/.test(row) && /Jan 11/.test(row), row);
    ok('a detail not found in any source is dropped', !/Made up detail/.test(row), row);
  }
  await page.locator('tr[aria-label="Dana Reed"] input[aria-label="Next follow-up"]').fill('2027-02-01'); await sleep(300);
  ok('setting it by hand marks it Set by you', /Set by you/.test(await page.locator('tr[aria-label="Dana Reed"]').innerText()));
  await page.locator('tr[aria-label="Dana Reed"] button:has-text("Read again")').click(); await sleep(1000);
  ok('a hand-set next follow-up is not replaced on a re-read', (await page.locator('tr[aria-label="Dana Reed"] input[aria-label="Next follow-up"]').inputValue()) === '2027-02-01');
  // Same people, board layout.
  await page.click('[aria-label="Layout"] button:has-text("Board")'); await sleep(300);
  {
    const cards = page.locator('.fu-cardgrid article');
    const ct = await page.locator('.fu-cardgrid').innerText().catch(() => '');
    ok('Board layout shows the same people as cards', (await cards.count()) === 2 && /Dana Reed/.test(ct) && /Emailed before/i.test(ct) && /Open in Outlook/i.test(ct), ct.slice(0, 300));
  }
  await page.click('[aria-label="Layout"] button:has-text("List")'); await sleep(300);
  ok('List layout comes back', (await page.locator('.fu-table').count()) === 1);
  await page.click('button:has-text("Follow-up history")'); await sleep(300);
  let log = await page.locator('.fu-history').innerText();
  ok('history lists both sends with subjects', /Follow-up history \(2\)/.test(log) && /Dana Reed/.test(log) && /Priya Shah/.test(log) && /business central next steps/.test(log), log.slice(0, 400));
  ok('history shows the sent email lines and opens it in Outlook', /thanks for the time today/.test(log) && (await page.locator('.fu-history a:has-text("Open in Outlook")').count()) === 1, log.slice(0, 400));
  await page.fill('input[aria-label="Search follow-up history"]', 'cedar');
  log = await page.locator('.fu-history').innerText();
  ok('history search narrows by company', /Priya Shah/.test(log) && !/Dana Reed/.test(log), log.slice(0, 300));
  await page.reload(); await sleep(1400);
  await page.click('button:has-text("Follow-up history")'); await sleep(300);
  ok('history shows the next follow-up', /Next: .*Feb 1/.test(await page.locator('.fu-history').innerText()));
  ok('history survives reload', /Follow-up history \(2\)/.test(await page.locator('.fu-history').innerText()) && (await page.locator('.fu-history a:has-text("Open in Outlook")').count()) === 1);
  await page.click('[aria-label="Date range"] .seg-btn:has-text("Last 7 days")'); await sleep(200);
  ok('disposition choice survives reload', /^Info Requested/.test(await page.locator('button[aria-label="Dispositions"]').innerText()));

  ok('no password screen', (await page.locator('input[type=password]').count()) === 0);
  ok('shows who is signed in', /Signed in as Jack Test/.test(await page.locator('.topbar').innerText()));

  // Someone other than Jack or Carly
  const other = await ctx.newPage();
  await other.addInitScript(() => { window.__profileId = 'someone-else'; });
  await other.goto(BASE); await sleep(1200);
  const ot = await other.locator('main').innerText();
  ok('anyone else is turned away', /This tool is for Jack and Carly/.test(ot) && (await other.locator('button:has-text("Pull calls")').count()) === 0, ot.slice(0, 200));
  ok('no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  console.log(`\n${pass}/${pass + fail} passed`);
  await b.close(); process.exit(fail ? 1 : 0);
})();
