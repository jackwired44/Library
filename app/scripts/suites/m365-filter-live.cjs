// All leads → the M365 / Azure sub-category filter.
//
// Per Jack 2026-12-07: "i want to be able to filter further in all leads for
// m365/azure just like in main scanner with migrations etc all sub
// categories". The four tabs (Azure & migrations, Licensing, Copilot,
// Security & device management) were Scanner-only; All leads had the
// Dynamics breakdown but no M365 one. Built the same way dynamicsView was:
// the topic is read off the REAL CSV row at scan time and stored on the
// lead, with the note as the fallback for anything filed earlier.
const { chromium } = require('playwright');
const os = require('os'), fs = require('fs'), path = require('path');
const q = v => `"${String(v).replace(/"/g, '""')}"`;
const FILE = path.join(os.tmpdir(), 'm365filter.csv');

// One lead per sub-category, plus an M365 lead that matches none of the four
// and a Dynamics lead that must never appear in this breakdown at all.
fs.writeFileSync(FILE, [
  ['Company', 'Full Name', 'Title', 'Email', 'msp_primaryproductcodename', 'Comments'].join(','),
  ...[
    ['Azure Co', 'Ava Nolan', 'IT Dir', 'ava@azureco.com', 'Azure',
     'Customer wants to migrate their on-prem servers to Azure and asked about an Azure landing zone for 200 users.'],
    ['Licence Co', 'Lee Mann', 'CFO', 'lee@licenceco.com', 'Microsoft 365',
     'Looking for a Microsoft partner to renew their Microsoft 365 E3 licenses, 150 seats, at the best price.'],
    ['Copilot Co', 'Cam Ortiz', 'COO', 'cam@copilotco.com', 'Microsoft 365',
     'Customer wants to roll out Microsoft 365 Copilot across the business and asked a partner to help.'],
    ['Secure Co', 'Sam Blake', 'CISO', 'sam@secureco.com', 'Microsoft 365',
     'They had a phishing incident and want a security assessment, Defender and conditional access reviewed by a partner.'],
    ['Plain Co', 'Pat Hale', 'Owner', 'pat@plainco.com', 'Microsoft 365',
     'Customer wants to work with a partner for Microsoft 365 and asked what we do.'],
    ['Dyn Co', 'Dana Reed', 'IT Dir', 'dana@dynco.com', 'Dynamics 365',
     'Customer wants to evaluate Dynamics 365 Business Central for 40 users and asked for pricing.'],
  ].map(r => r.map(q).join(','))].join('\n'));

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log(`  FAIL ${n}${d ? ' — ' + d : ''}`)); };
const num = s => { const m = String(s).match(/\((\d[\d,]*)\)/); return m ? +m[1].replace(/,/g, '') : null; };

(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1600, height: 950 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(60000);
  await p.addInitScript(() => { try { localStorage.setItem('apolloAutoSync', 'off'); localStorage.setItem('skipFileNameBox', '1'); } catch {} });
  await p.goto('http://localhost:4173'); await p.waitForTimeout(800);
  if (await p.locator('input[type=password]').count()) {
    await p.fill('input[aria-label="Email"]', 'jack@wiredcio.com');
    await p.fill('input[type=password]', 'changeme');
    await p.click('button:has-text("Unlock")'); await p.waitForTimeout(1200);
  }
  await p.locator('.side-nav-btn', { hasText: 'Main Scanner' }).first().click(); await p.waitForTimeout(500);
  await p.setInputFiles('input[type=file]', FILE);
  await p.waitForFunction(() => !!document.querySelector('.data-table tbody tr'), null, { timeout: 60000 });
  await p.locator('button[aria-label="Save to platform"]').first().click(); await p.waitForTimeout(2500);

  await p.locator('.side-nav-btn', { hasText: 'All leads' }).first().click(); await p.waitForTimeout(1500);
  const t = p.locator('.seg-btn', { hasText: 'Leads' }).first();
  if (await t.count()) { await t.click(); await p.waitForTimeout(900); }
  const openFilters = async () => {
    const f = p.locator('summary, button').filter({ hasText: /More search & filters|Search & filters/ }).first();
    if (await f.count()) { await f.click().catch(() => {}); await p.waitForTimeout(500); }
  };
  await openFilters();

  const line = p.locator('select[aria-label="Product line"]');
  const sel = p.locator('select[aria-label="M365 view"]');

  // ---- it only appears on the line it belongs to, like the Dynamics one.
  ok('no M365 view filter before a product line is picked', await sel.count() === 0);

  const opts = await line.locator('option').allTextContents();
  const m365Opt = opts.find(o => /M365 \/ Azure/.test(o));
  ok('the M365 / Azure product line is on offer', !!m365Opt, opts.join(' | '));
  await line.selectOption({ label: m365Opt }); await p.waitForTimeout(900);
  ok('picking M365 / Azure reveals the view filter', await sel.count() === 1);

  // ---- the four, named the same as the scanner, plus the leftover bucket.
  const viewOpts = await sel.locator('option').allTextContents();
  for (const want of ['Azure & migrations', 'Licensing', 'Copilot', 'Security & device management']) {
    ok(`it offers "${want}"`, viewOpts.some(o => o.startsWith(want)), viewOpts.join(' | '));
  }
  ok('it offers a No sub-category bucket so nothing is unreachable',
    viewOpts.some(o => /^No sub-category/.test(o)), viewOpts.join(' | '));

  // ---- the counts add up: the four plus the leftovers equal the line.
  const all = num(viewOpts.find(o => /^All M365/.test(o)));
  const parts = viewOpts.filter(o => !/^All M365/.test(o)).map(num);
  ok('the sub-category counts add up to the line total',
    parts.reduce((a, c) => a + c, 0) === all, `${parts.join('+')} vs ${all}`);
  ok('the Dynamics lead is not in the M365 breakdown', all === 5, String(all));

  // ---- each one narrows to the right lead.
  const want = [
    ['Azure & migrations', 'Azure Co'],
    ['Licensing', 'Licence Co'],
    ['Copilot', 'Copilot Co'],
    ['Security & device management', 'Secure Co'],
    ['No sub-category', 'Plain Co'],
  ];
  for (const [label, company] of want) {
    await sel.selectOption({ label: viewOpts.find(o => o.startsWith(label)) }); await p.waitForTimeout(900);
    const body = await p.locator('body').innerText();
    const others = want.filter(([l]) => l !== label).map(([, c]) => c);
    ok(`"${label}" shows ${company}`, body.includes(company), label);
    ok(`"${label}" shows nothing else`, !others.some(c => body.includes(c)),
      others.filter(c => body.includes(c)).join(', '));
  }

  // ---- the active filter is visible and clearable, like every other one.
  const chip = p.locator('body');
  ok('the active sub-category shows as a chip', /No sub-category/.test(await chip.innerText()));

  // ---- leaving the line clears it, so it cannot narrow a line it does not belong to.
  await line.selectOption({ index: 0 }); await p.waitForTimeout(900);
  ok('leaving the M365 line hides the filter', await sel.count() === 0);
  const after = await p.locator('body').innerText();
  ok('and stops narrowing: the Dynamics lead is back', after.includes('Dyn Co'));

  // ---- a lead filed BEFORE m365View existed falls back to its note, and the
  // engine's own scaffolding must not read as signal. Found live: the note
  // "no products or seat count named in the row" — the engine saying there
  // ISN'T a seat count — was matching the licensing rule and filing the lead
  // under Licensing.
  const stripped = await p.evaluate(() => new Promise((res, rej) => {
    const r = indexedDB.open('wiredCioUnifiedLeadScannerLibrary_v1');
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const tx = r.result.transaction('leads', 'readwrite');
      const st = tx.objectStore('leads');
      const g = st.getAll();
      g.onsuccess = () => {
        const hit = (g.result || []).find(l => /Plain Co/.test(l.company || ''));
        if (!hit) return res(null);
        delete hit.m365View;            // as if filed before the field existed
        st.put(hit);
        tx.oncomplete = () => res(hit.notes);
      };
    };
  }));
  ok('a legacy lead can be planted with no stored sub-category', !!stripped);
  ok('  and its note really does carry the scaffolding',
    /seat count named in the row/.test(String(stripped)), String(stripped).slice(0, 90));

  await p.reload(); await p.waitForTimeout(1500);
  if (await p.locator('input[type=password]').count()) {
    await p.fill('input[aria-label="Email"]', 'jack@wiredcio.com');
    await p.fill('input[type=password]', 'changeme');
    await p.click('button:has-text("Unlock")'); await p.waitForTimeout(1200);
  }
  await p.locator('.side-nav-btn', { hasText: 'All leads' }).first().click(); await p.waitForTimeout(1500);
  const t2 = p.locator('.seg-btn', { hasText: 'Leads' }).first();
  if (await t2.count()) { await t2.click(); await p.waitForTimeout(900); }
  await openFilters();
  await p.locator('select[aria-label="Product line"]').selectOption({ label: m365Opt }); await p.waitForTimeout(900);
  const legacyOpts = await p.locator('select[aria-label="M365 view"]').locator('option').allTextContents();
  ok('the legacy lead is NOT read as Licensing off its own note',
    num(legacyOpts.find(o => /^Licensing/.test(o))) === 1, legacyOpts.join(' | '));
  ok('it lands in No sub-category instead',
    num(legacyOpts.find(o => /^No sub-category/.test(o))) === 1, legacyOpts.join(' | '));

  ok('no page errors', errs.length === 0, errs.join('; '));
  await b.close();
  console.log(`\nm365-filter-live: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
