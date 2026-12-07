// All leads → "↻ Refresh with today's rules".
//
// Per Jack 2026-12-07: "want a refresh button so i can make sure the leads are
// refreshed with notes from the new rules scanned notes". The button already
// existed and worked, but when nothing had changed it reported
// "Notes refreshed · 0 updated", which reads as "it didn't work" rather than
// "every note is already current" — the opposite of the reassurance he asked
// for. These checks pin that the button is reachable, that it rewrites a stale
// note from the lead's saved CSV row, and that BOTH outcomes say plainly what
// was checked.
const { chromium } = require('playwright');
const os = require('os'), fs = require('fs'), path = require('path');
const q = v => `"${String(v).replace(/"/g, '""')}"`;
const FILE = path.join(os.tmpdir(), 'noterefreshbtn.csv');
fs.writeFileSync(FILE, [
  ['Company', 'Full Name', 'Title', 'Email', 'msp_primaryproductcodename', 'Comments'].join(','),
  ...[['Acme Mfg', 'Dana Reed', 'IT Dir', 'dana@acmemfg.com', 'Dynamics 365',
       'Customer wants to evaluate Dynamics 365 Business Central for 40 users and asked for pricing.'],
      ['Borel Health', 'Sam Price', 'CIO', 'sam@borelhealth.com', 'Microsoft 365',
       'Looking for a Microsoft partner to help with Microsoft 365 licensing and setup, 30 users.']]
    .map(r => r.map(q).join(','))].join('\n'));

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log(`  FAIL ${n}${d ? ' — ' + d : ''}`)); };

const DB = 'wiredCioUnifiedLeadScannerLibrary_v1';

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

  const goLeads = async () => {
    await p.locator('.side-nav-btn', { hasText: 'All leads' }).first().click(); await p.waitForTimeout(1500);
    const t = p.locator('.seg-btn', { hasText: 'Leads' }).first();
    if (await t.count()) { await t.click(); await p.waitForTimeout(900); }
  };
  await goLeads();

  const btn = p.locator('button').filter({ hasText: /Refresh with today's rules/ }).first();
  const status = p.locator('[aria-live=polite]').filter({ hasText: /Checked|Refreshing/ }).first();

  // ---- it is reachable at all. It sits in the All leads header beside
  // Customize, never behind a show() panel gate, so Customize cannot hide it.
  ok('the refresh button is on screen', await btn.count() === 1);
  ok('it is enabled', !(await btn.isDisabled()));
  ok('its tooltip explains what it rewrites',
    /saved CSV row/.test(await btn.getAttribute('title') || ''));

  // ---- nothing to change: it must NOT read as a failure.
  await btn.click();
  await p.waitForFunction(() => /Checked/.test(document.body.innerText), null, { timeout: 60000 });
  const clean = await status.innerText();
  ok('a no-op run says how many leads were checked', /Checked 2 leads/.test(clean), clean);
  ok('a no-op run says the notes already match, not "0 updated"',
    /already matches today's rules/.test(clean) && !/0 updated/.test(clean), clean);

  // ---- a stale note: rewrite it from the lead's saved CSV row.
  // Written straight into IndexedDB so the lead keeps its saved row — that row
  // is what the refresh re-scans, and it is the whole point of the button.
  const planted = await p.evaluate((db) => new Promise((res, rej) => {
    const r = indexedDB.open(db);
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const tx = r.result.transaction('leads', 'readwrite');
      const st = tx.objectStore('leads');
      const all = st.getAll();
      all.onsuccess = () => {
        const rows = all.result || [];
        const hit = rows.find(l => /Dana/.test(l.contact || '')) || rows[0];
        if (!hit) return res(null);
        hit.notes = 'STALE NOTE PLANTED BY TEST';
        st.put(hit);
        tx.oncomplete = () => res({ key: hit.key, notes: hit.notes });
      };
    };
  }), DB);
  ok('a lead was planted with a stale note', !!planted, String(planted));

  await p.reload(); await p.waitForTimeout(1500);
  if (await p.locator('input[type=password]').count()) {
    await p.fill('input[aria-label="Email"]', 'jack@wiredcio.com');
    await p.fill('input[type=password]', 'changeme');
    await p.click('button:has-text("Unlock")'); await p.waitForTimeout(1200);
  }
  await goLeads();
  ok('the stale note is showing before the refresh',
    /STALE NOTE PLANTED BY TEST/.test(await p.locator('body').innerText()));

  await p.locator('button').filter({ hasText: /Refresh with today's rules/ }).first().click();
  await p.waitForFunction(() => /Checked/.test(document.body.innerText), null, { timeout: 60000 });
  await p.waitForTimeout(1200);
  const after = await p.locator('[aria-live=polite]').filter({ hasText: /Checked/ }).first().innerText();
  ok('a real run reports the rewrite', /1 note rewritten with today's rules/.test(after), after);
  ok('it still says how many were checked', /Checked 2 leads/.test(after), after);
  ok('the stale note is gone from the table',
    !/STALE NOTE PLANTED BY TEST/.test(await p.locator('body').innerText()));
  ok('the rewritten note is the real scanned note',
    /Business Central/i.test(await p.locator('body').innerText()));

  // ---- it survives a reload: the rewrite was persisted, not just rendered.
  await p.reload(); await p.waitForTimeout(1500);
  if (await p.locator('input[type=password]').count()) {
    await p.fill('input[aria-label="Email"]', 'jack@wiredcio.com');
    await p.fill('input[type=password]', 'changeme');
    await p.click('button:has-text("Unlock")'); await p.waitForTimeout(1200);
  }
  await goLeads();
  ok('the rewrite survived a reload',
    !/STALE NOTE PLANTED BY TEST/.test(await p.locator('body').innerText()));

  ok('no page errors', errs.length === 0, errs.join('; '));
  await b.close();
  console.log(`\nnote-refresh-button-live: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
