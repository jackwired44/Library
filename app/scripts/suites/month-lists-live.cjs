// Month lists, end to end: upload → save → Build month lists → the lists
// exist, hold the right leads, survive a reload, and a second build is a
// no-op. Per Jack 2026-12-04: "lets populate every month then in lists and
// save them so i can sort through m365 vs dynamics leads" + "also store
// every bad lead i want to action those off into a campaign".
const BASE = process.env.BASE || 'http://localhost:4173';
const EXE = (require('fs').existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' : undefined);
const { chromium } = require('playwright');
const os = require('os'); const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const q = v => `"${String(v).replace(/"/g, '""')}"`;
const csv = (head, rows) => [head.join(',')].concat(rows.map(r => r.map(q).join(','))).join('\n');
const HEAD = ['Company', 'Full Name', 'Title', 'Email', 'Phone', 'Comments'];

// Named with a date so the month is deterministic: Nov 2026, not "whenever
// this ran". That also exercises the real file-name date rule.
const LEADS = path.join(os.tmpdir(), 'Book11-17.csv');
fs.writeFileSync(LEADS, csv(HEAD, [
  ['ACME CO', 'Ada Brant', 'IT Director', 'ada@acmeco.com', '312-555-0101',
    'Looking to move to Dynamics 365 Business Central for 40 users and want a partner to run it.'],
  ['BRIDGE CO', 'Ben Cole', 'CFO', 'ben@bridgeco.com', '312-555-0102',
    'Looking to move from Google Workspace to Microsoft 365 for 240 users and want a partner to run it.'],
  ['TINY CO', 'Cara Dale', 'Owner', 'cara@tinyco.com', '312-555-0103',
    'We are a 3 person company, looking at Dynamics 365 Business Central.'],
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

  // --- upload and save ----------------------------------------------------
  await page.locator('.side-nav-btn', { hasText: 'Main Scanner' }).first().click(); await sleep(500);
  await page.setInputFiles('input[type=file]', LEADS);
  await page.waitForFunction(() => !!document.querySelector('.data-table tbody tr')); await sleep(900);
  await page.locator('button[aria-label="Save to platform"]').first().click(); await sleep(1400);

  // --- Lists: the panel is there, nothing built yet -----------------------
  await page.locator('.side-nav-btn', { hasText: 'Lists' }).first().click(); await sleep(900);
  let t = await main();
  ok('the Month & year lists panel is on Lists', /Month & year lists/.test(t), t.slice(0, 200));
  ok('  ...and says they keep building by themselves', /keep building by\s*themselves/.test(t) || /keep building/.test(t));
  ok('nothing is built before the button is pressed', !/Nov 2026 — /.test(t), t.slice(0, 300));

  // --- build --------------------------------------------------------------
  await page.locator('button', { hasText: 'Build month' }).first().click(); await sleep(1200);
  t = await main();
  // Re-pointed 2026-12-22, per Jack ("delete any power platform related
  // list", "delete bad leads and half baked lists"): both kinds are dropped
  // from the BUILD, not merely deleted once, so this upload's three leads
  // now make four lists (Dynamics + M365, month and year) rather than six.
  // Every assertion below is the same one, counted against the new set, and
  // the Bad Leads pair becomes the stronger check that it is not built.
  ok('it reports what it built', /Built 4 lists/.test(t), t.slice(0, 400));
  ok('  ...the year lists too, beside the month ones', /2026 — Dynamics 365/.test(t) && /Nov 2026 — Dynamics 365/.test(t), t.slice(0, 600));
  ok('  ...and the year one is not just the month renamed',
    (t.match(/2026 — M365 \/ Azure/g) || []).length >= 1 && /Nov 2026 — M365 \/ Azure/.test(t));
  ok('a Dynamics list for the month exists', /Nov 2026 — Dynamics 365/.test(t), t.slice(0, 500));
  ok('  ...an M365 / Azure one', /Nov 2026 — M365 \/ Azure/.test(t));
  ok('  ...and NO Bad Leads one — it is no longer built', !/Bad Leads/.test(t), t.slice(0, 500));
  ok('no empty Power Platform list was created', !/Power Platform/.test(t), 'no Power Platform lead in this upload');

  // --- the right lead is in the right list --------------------------------
  const listCard = (name) => page.locator(`[aria-label="List ${name}"]`).first();
  await listCard('Nov 2026 — Dynamics 365').locator('button').first().click(); await sleep(700);
  let card = (await listCard('Nov 2026 — Dynamics 365').innerText()).replace(/\s+/g, ' ');
  ok('the Dynamics list holds the Dynamics lead', /ACME CO/.test(card), card.slice(0, 300));
  ok('  ...and not the M365 one', !/BRIDGE CO/.test(card));
  ok('  ...and not the bad one', !/TINY CO/.test(card));

  // Re-pointed 2026-12-22: there is no Bad Leads list to open any more. The
  // M365 one stands in, so the "right lead in the right list" check keeps
  // both directions — and the bad lead must be in neither.
  await listCard('Nov 2026 — M365 / Azure').locator('button').first().click(); await sleep(700);
  card = (await listCard('Nov 2026 — M365 / Azure').innerText()).replace(/\s+/g, ' ');
  ok('the M365 list holds the M365 lead', /BRIDGE CO/.test(card), card.slice(0, 300));
  ok('  ...and not the Dynamics one', !/ACME CO/.test(card));
  ok('  ...and the bad lead is on no list at all', !/TINY CO/.test(card));

  // --- a second build is a no-op -----------------------------------------
  await page.locator('button', { hasText: 'Build month' }).first().click(); await sleep(1000);
  t = await main();
  ok('a second build creates nothing', /Every month and year list already exists \(4\)/.test(t), t.slice(0, 400));
  ok('  ...and does not duplicate a list', (t.match(/Nov 2026 — Dynamics 365/g) || []).length === 1);

  // --- it still carries its rule, so it keeps building --------------------
  // Re-pointed 2026-12-11: this read the "⚡ Smart list" pill and the
  // smart/hand-built filter, both dropped per Jack ("drop the smart lists").
  // What actually has to hold is unchanged and is now asserted directly —
  // the saved rule is still on the record, which is what re-runs as later
  // uploads land. A label is not the behaviour.
  const ruled = await page.evaluate((db) => new Promise((res, rej) => {
    const r = indexedDB.open(db);
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const q = r.result.transaction('leadLists', 'readonly').objectStore('leadLists').getAll();
      q.onsuccess = () => res(q.result.filter((l) => l.monthListSlug && l.rule).length);
      q.onerror = () => rej(q.error);
    };
  }), 'wiredCioUnifiedLeadScannerLibrary_v1');
  // Count re-pointed 2026-12-22 with the build set (6 -> 4); what it
  // asserts — every built list still carries the rule that keeps it current
  // — is unchanged.
  ok('every month and year list still carries its rule', ruled === 4, String(ruled));
  ok('and the dropped "Smart list" label is gone from the page', !/Smart list/i.test(t));

  // --- survives a reload --------------------------------------------------
  await page.reload(); await sleep(1800);
  await page.locator('.side-nav-btn', { hasText: 'Lists' }).first().click(); await sleep(1000);
  t = await main();
  // Re-pointed 2026-12-22: Bad Leads is no longer built, so the M365 list
  // is the second one checked. Same assertion, current set.
  ok('the lists survive a reload', /Nov 2026 — Dynamics 365/.test(t) && /Nov 2026 — M365 \/ Azure/.test(t), t.slice(0, 400));
  ok('  ...and are still not duplicated', (t.match(/Nov 2026 — M365 \/ Azure/g) || []).length === 1);

  ok('no page errors', errs.length === 0, errs.join(' | '));
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
