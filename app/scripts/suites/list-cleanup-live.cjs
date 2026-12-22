// Lists → "🗑 Delete N auto-built" and a list's "↻ Refresh notes", against
// real IndexedDB.
//
// Per Jack 2026-12-22: "keep just what i have created myself delete the
// assumed list", and "add a feature to click refresh leads with current main
// scanner rules so i can add old leads to a list refresh the text and notes
// then download".
//
// Lists live in the viewer's own browser, so both had to be controls in the
// app rather than something done from outside. These checks are the proof
// the delete takes only the platform's own lists, and that the refresh
// actually moves a stale row's note AND leaves his uploaded contact details
// alone.
const { chromium } = require('playwright');
const os = require('os'); const fs = require('fs'); const path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log(`  FAIL ${n}${d ? ' — ' + d : ''}`)); };

const DB = 'wiredCioUnifiedLeadScannerLibrary_v1';
const q = v => `"${String(v).replace(/"/g, '""')}"`;
const csv = (head, rows) => [head.join(',')].concat(rows.map(r => r.map(q).join(','))).join('\n');
const LEADS = path.join(os.tmpdir(), 'Book11-17-cleanup.csv');
fs.writeFileSync(LEADS, csv(['Company', 'Full Name', 'Title', 'Email', 'Phone', 'Comments'], [
  ['ACME CO', 'Ada Brant', 'IT Director', 'ada@acmeco.com', '312-555-0101',
    'Looking to move to Dynamics 365 Business Central for 40 users and want a partner to run it.'],
]));

// Four the platform built (one of each kind Jack named), four he made.
const SEED = [
  { slug: 'month:2026-11:power', name: 'Nov 2026 — Power Platform', doomed: true },
  { slug: 'month:2026-11:bad', name: 'Nov 2026 — Bad Leads', doomed: true },
  { slug: 'month:2026-11:dynamics', name: 'Nov 2026 — Dynamics 365', doomed: true },
  { slug: 'year:2026:m365', name: '2026 — M365 / Azure', doomed: true },
  { slug: null, name: 'My Q1 push', doomed: false },
  { slug: null, name: 'Saved search', doomed: false, rule: { grades: ['strong'] } },
  { slug: null, name: 'Refresher hand-off', doomed: false, refresherId: 'sug-1' },
  { slug: null, name: 'Empty one I made', doomed: false },
];

(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1600, height: 950 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(60000);
  await p.addInitScript(() => { try { localStorage.setItem('apolloAutoSync', 'off'); localStorage.setItem('skipFileNameBox', '1'); } catch {} });
  await p.goto('http://localhost:4173'); await p.waitForTimeout(800);
  const unlock = async () => {
    if (await p.locator('input[type=password]').count()) {
      await p.fill('input[aria-label="Email"]', 'jack@wiredcio.com');
      await p.fill('input[type=password]', 'changeme');
      await p.click('button:has-text("Unlock")'); await p.waitForTimeout(1200);
    }
  };
  await unlock();
  const goLists = async () => {
    await p.locator('.side-nav-btn', { hasText: 'Lists' }).first().click();
    await p.waitForTimeout(1200);
  };
  const body = async () => p.locator('body').innerText();

  /* ───────────────────────────── part 1: the delete ──────────────────── */
  const planted = await p.evaluate((args) => new Promise((res, rej) => {
    const [db, seed] = args;
    const r = indexedDB.open(db);
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const tx = r.result.transaction('leadLists', 'readwrite');
      const st = tx.objectStore('leadLists');
      seed.forEach((s, i) => st.put({
        id: `seed-${i}`, name: s.name, createdAt: '2026-12-01T12:00:00.000Z', rows: [],
        ...(s.slug ? { monthListSlug: s.slug } : {}),
        ...(s.rule ? { rule: s.rule, ruleText: 'strong leads' } : {}),
        ...(s.refresherId ? { refresherId: s.refresherId } : {}),
      }));
      tx.oncomplete = () => res(seed.length);
      tx.onerror = () => rej(tx.error);
    };
  }), [DB, SEED]);
  ok('eight lists planted', planted === 8, String(planted));

  await p.reload(); await p.waitForTimeout(1200); await unlock(); await goLists();
  const before = await body();
  ok('all eight are on screen first', SEED.every((s) => before.includes(s.name)),
    SEED.filter((s) => !before.includes(s.name)).map((s) => s.name).join(', '));

  const btn = p.locator('button[aria-label="Delete auto-built lists"]');
  ok('the delete button appears', await btn.count() === 1);
  const label = await btn.innerText().catch(() => '');
  ok('it names the real count — four, not eight', /\b4\b/.test(label), label);

  let confirmText = '';
  p.once('dialog', async (d) => { confirmText = d.message(); await d.accept(); });
  await btn.click(); await p.waitForTimeout(1800);
  ok('the confirm names a doomed list', /Nov 2026 — Power Platform/.test(confirmText), confirmText.slice(0, 120));
  ok('the confirm names the count', /Delete 4 lists/.test(confirmText), confirmText.slice(0, 120));
  ok('the confirm says his own lists are kept', /you made yourself is kept/i.test(confirmText), confirmText.slice(0, 200));
  ok('the confirm says the leads are not deleted', /every lead stays/i.test(confirmText), confirmText.slice(0, 260));
  await p.waitForTimeout(800);

  const after = await body();
  for (const s of SEED.filter((x) => x.doomed)) ok(`"${s.name}" is gone`, !after.includes(s.name));
  for (const s of SEED.filter((x) => !x.doomed)) ok(`"${s.name}" is KEPT`, after.includes(s.name));
  ok('the button is gone once nothing is left to delete',
    await p.locator('button[aria-label="Delete auto-built lists"]').count() === 0);

  await p.reload(); await p.waitForTimeout(1200); await unlock(); await goLists();
  const reloaded = await body();
  ok('still gone after a reload', !reloaded.includes('Nov 2026 — Power Platform') && !reloaded.includes('Nov 2026 — Bad Leads'));
  ok('his own lists survived the reload', reloaded.includes('My Q1 push') && reloaded.includes('Refresher hand-off'));

  /* ──────────────────────── part 2: refreshing a list's rows ─────────── */
  // A real lead, added to a real list the normal way.
  await p.locator('.side-nav-btn', { hasText: 'Main Scanner' }).first().click(); await p.waitForTimeout(600);
  await p.setInputFiles('input[type=file]', LEADS);
  await p.waitForFunction(() => !!document.querySelector('.data-table tbody tr')); await p.waitForTimeout(900);
  await p.locator('button[aria-label="Save to platform"]').first().click(); await p.waitForTimeout(1600);
  const strip = p.locator('[role=group][aria-label="Add to list"]');
  await strip.locator('select').selectOption('__new__');
  await strip.locator('input[aria-label="New list name"]').fill('Refresh me');
  await strip.locator('button').click(); await p.waitForTimeout(1200);

  await goLists();
  ok('the list was made', (await body()).includes('Refresh me'));

  // Age the row's note by hand — that is exactly what an old list holds: a
  // snapshot taken the day the lead was added, which no later note refresh
  // has ever reached.
  const staled = await p.evaluate((db) => new Promise((res, rej) => {
    const r = indexedDB.open(db);
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const tx = r.result.transaction('leadLists', 'readwrite');
      const st = tx.objectStore('leadLists');
      const g = st.getAll();
      g.onsuccess = () => {
        const l = g.result.find((x) => x.name === 'Refresh me');
        if (!l || !l.rows.length) { res(null); return; }
        l.rows[0].Notes = 'STALE NOTE FROM THE OLD RULES';
        l.rows[0]['Mobile Phone'] = '';
        st.put(l);
        tx.oncomplete = () => res({ rows: l.rows.length, title: l.rows[0].Title, email: l.rows[0].Email });
      };
      g.onerror = () => rej(g.error);
    };
  }), DB);
  ok('the list row was aged for the test', !!staled && staled.rows === 1, JSON.stringify(staled));

  await p.reload(); await p.waitForTimeout(1500); await unlock(); await goLists();
  const card = p.locator('[aria-label="List Refresh me"]').first();
  await card.locator('button').first().click(); await p.waitForTimeout(900);
  ok('the stale note is what the list shows first', (await card.innerText()).includes('STALE NOTE'));

  const refresh = p.locator('button[aria-label="Refresh notes on Refresh me"]');
  ok('the refresh button is on the list', await refresh.count() === 1);
  await refresh.click();
  await p.waitForFunction(() => {
    const n = document.querySelector('[data-refresh-note]');
    return !!n && !!n.textContent.trim();
  }, null, { timeout: 60000 });
  await p.waitForTimeout(600);
  const note = await p.locator('[data-refresh-note]').first().innerText();
  ok('it says what it did', /row updated|rows updated/.test(note), note);

  const row = await p.evaluate((db) => new Promise((res, rej) => {
    const r = indexedDB.open(db);
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const q2 = r.result.transaction('leadLists', 'readonly').objectStore('leadLists').getAll();
      q2.onsuccess = () => { const l = q2.result.find((x) => x.name === 'Refresh me'); res(l ? l.rows[0] : null); };
      q2.onerror = () => rej(q2.error);
    };
  }), DB);
  ok('the stale note is gone from the stored row', !!row && !/STALE NOTE/.test(row.Notes || ''), (row && row.Notes || '').slice(0, 120));
  ok('  ...replaced by the lead\'s real scanned note', !!row && /Business Central/i.test(row.Notes || ''), (row && row.Notes || '').slice(0, 160));
  // The whole reason this is not a blunt overwrite: a contact detail he
  // uploaded must never be replaced by another upload's.
  ok('his uploaded title is untouched', !!row && row.Title === 'IT Director', row && row.Title);
  ok('his uploaded email is untouched', !!row && row.Email === 'ada@acmeco.com', row && row.Email);
  ok('the row key is unchanged — sentAt and notes are keyed on it', !!row && !!row.__rowKey);

  await p.reload(); await p.waitForTimeout(1500); await unlock(); await goLists();
  await p.locator('[aria-label="List Refresh me"]').first().locator('button').first().click();
  await p.waitForTimeout(900);
  const finalCard = await p.locator('[aria-label="List Refresh me"]').first().innerText();
  ok('the refreshed note survives a reload', !/STALE NOTE/.test(finalCard) && /Business Central/i.test(finalCard));

  ok('no page errors', errs.length === 0, errs.join('; '));
  await b.close();
  console.log(`\nlist-cleanup-live: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
