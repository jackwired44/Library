// The Apollo credit budget, end to end in a real browser against a real
// IndexedDB. Per Jack, 2026-12-03: "limit apollo credits use" — a running
// total with a HARD STOP, not a warning.
//
// The strength of this suite is that it can tell the budget's refusal
// apart from Apollo simply being unavailable: the budget is checked BEFORE
// the connector is reached, so at the cap the message is the budget's, and
// below the cap it is Apollo's. A stop that merely coincided with Apollo
// being down would fail this.
const BASE = process.env.BASE || 'http://localhost:4173';
const EXE = (require('fs').existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' : undefined);
const { chromium } = require('playwright');
const os = require('os'); const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const q = v => `"${String(v).replace(/"/g, '""')}"`;
const csv = (head, rows) => [head.join(',')].concat(rows.map(r => r.map(q).join(','))).join('\n');
const HEAD = ['Company', 'Full Name', 'Title', 'Email', 'Phone', 'Comments'];
const SIGNAL = 'Looking to move from Google Workspace to Microsoft 365 for 240 users and want a partner to run it.';
const LEADS = path.join(os.tmpdir(), 'credit-budget-leads.csv');
fs.writeFileSync(LEADS, csv(HEAD, [
  ['ACME CO', 'Ada Brant', 'IT Director', 'ada@acmeco.com', '312-555-0101', SIGNAL],
  ['BRIDGE CO', 'Ben Cole', 'CFO', 'ben@bridgeco.com', '312-555-0102', SIGNAL],
]));

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log(`  FAIL ${n}${d ? ' — ' + d : ''}`)); };

(async () => {
  const b = await chromium.launch({ executablePath: EXE });
  const ctx = await b.newContext({ viewport: { width: 1700, height: 950 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  page.on('dialog', d => d.accept());
  page.setDefaultTimeout(120000);
  const main = async () => (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  await page.addInitScript(() => { try { localStorage.setItem('apolloAutoSync', 'off'); localStorage.setItem('skipFileNameBox', '1'); } catch { /* */ } });
  await page.goto(BASE); await sleep(700);
  await page.fill('input[aria-label="Email"]', 'jack@wiredcio.com');
  await page.fill('input[type=password]', 'changeme');
  await page.click('button:has-text("Unlock")'); await sleep(1200);

  await page.locator('.side-nav-btn', { hasText: 'Main Scanner' }).first().click(); await sleep(500);
  await page.setInputFiles('input[type=file]', LEADS);
  await page.waitForFunction(() => !!document.querySelector('.data-table tbody tr')); await sleep(800);
  await page.locator('button[aria-label="Save to platform"]').first().click(); await sleep(1000);

  await page.locator('.side-nav-btn', { hasText: 'All leads' }).first().click(); await sleep(800);
  await page.locator('button[aria-label="More actions"]').click(); await sleep(400);

  // --- the meter is where the spending is ---------------------------------
  let t = await main();
  ok('the credit meter shows where enrichment is run', /Apollo credits/.test(t), t.slice(0, 200));
  ok('  ...starting at nothing used against the default cap', /0 of 500 used this month/.test(t), t.slice(0, 300));
  ok('  ...and says how many are left', /500 left/.test(t));
  ok('  ...and is honest that Apollo has reported no balance',
    /Apollo hasn't reported an account balance here yet/.test(t), t.slice(0, 400));
  ok('  ...and states what actually costs a credit',
    /1 credit per company Apollo finds, 0 for a miss/.test(t));

  const enrichBtn = page.locator('button', { hasText: /Enrich \d+ compan/ }).first();
  ok('there are companies to enrich', await enrichBtn.count() === 1 && await enrichBtn.isEnabled());
  ok('  ...and the per-click ceiling is 25, not 100', !/Enrich 100 /.test(t));

  // --- set the cap to 0: the hard stop ------------------------------------
  await page.locator('button', { hasText: '✎ Cap' }).first().click(); await sleep(250);
  await page.locator('input[aria-label="Monthly credit cap"]').fill('0');
  await page.locator('button', { hasText: 'Save' }).first().click(); await sleep(600);
  t = await main();
  ok('a cap of 0 is accepted — it means stop everything', /0 of 0 used this month/.test(t), t.slice(0, 300));
  ok('  ...and the meter says enrichment is refused, not just low',
    /budget reached — enrichment is refused/.test(t), t.slice(0, 300));

  await enrichBtn.click(); await sleep(1200);
  t = await main();
  ok('clicking Enrich at the cap REFUSES', /Apollo credit budget reached/.test(t), t.slice(0, 400));
  // This is the check that proves the stop is the budget's and not a
  // coincidence of Apollo being unavailable in this view.
  ok('  ...and it is the budget that stopped it, not a missing connector',
    !/isn't available in this view|isn't connected/i.test(t), t.slice(0, 400));
  ok('  ...nothing was spent', /0 of 0 used this month/.test(t), t.slice(0, 300));

  // --- raise the cap: the stop lifts, and Apollo answers for itself -------
  await page.locator('button', { hasText: '✎ Cap' }).first().click(); await sleep(250);
  await page.locator('input[aria-label="Monthly credit cap"]').fill('500');
  await page.locator('button', { hasText: 'Save' }).first().click(); await sleep(600);
  t = await main();
  ok('raising the cap lifts the stop', /0 of 500 used this month/.test(t) && /500 left/.test(t), t.slice(0, 300));
  ok('  ...and the refusal wording is gone', !/budget reached — enrichment is refused/.test(t));

  await enrichBtn.click(); await sleep(2000);
  t = await main();
  ok('below the cap the budget steps aside and Apollo answers for itself',
    !/Apollo credit budget reached/.test(t), t.slice(0, 400));

  // --- a blank cap is a mid-edit state, not an instruction ----------------
  await page.locator('button', { hasText: '✎ Cap' }).first().click(); await sleep(250);
  await page.locator('input[aria-label="Monthly credit cap"]').fill('');
  await page.locator('button', { hasText: 'Save' }).first().click(); await sleep(600);
  ok('clearing the cap box does NOT silently set it to 0', /of 500 used this month/.test(await main()), (await main()).slice(0, 300));

  // --- it persists --------------------------------------------------------
  await page.locator('button', { hasText: '✎ Cap' }).first().click(); await sleep(250);
  await page.locator('input[aria-label="Monthly credit cap"]').fill('120');
  await page.locator('button', { hasText: 'Save' }).first().click(); await sleep(700);
  await page.reload(); await sleep(1800);
  await page.locator('.side-nav-btn', { hasText: 'All leads' }).first().click(); await sleep(900);
  await page.locator('button[aria-label="More actions"]').click(); await sleep(400);
  ok('the cap survives a reload', /of 120 used this month/.test(await main()), (await main()).slice(0, 300));

  // --- and it is the same budget on the Scanner ---------------------------
  await page.locator('.side-nav-btn', { hasText: 'Main Scanner' }).first().click(); await sleep(600);
  await page.setInputFiles('input[type=file]', LEADS);
  await page.waitForFunction(() => !!document.querySelector('.data-table tbody tr')); await sleep(900);
  const details = page.locator('details.scan-fold').first();
  if (await details.count()) { await details.locator('summary').first().click(); await sleep(400); }
  const label = page.locator('label', { hasText: /Check Apollo for new companies on upload/ }).first();
  if (await label.count()) { await label.click(); await sleep(700); }
  t = await main();
  ok('the Scanner shows the same one budget, not a second counter',
    !/Apollo credits/.test(t) || /of 120 used this month/.test(t), t.slice(0, 400));

  ok('no page errors', errs.length === 0, errs.join(' | '));
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
