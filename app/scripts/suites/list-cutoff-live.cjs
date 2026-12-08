// Lists → "🗑 Delete N before Apr 2026", against real IndexedDB.
//
// Per Jack 2026-12-08: "need to delete any lists prior to april 2026" /
// "april 2026 should be th oldest". Lists live in the viewer's own browser,
// so this had to be a control in the app; these checks are the proof it
// deletes the right ones, keeps April, and that they stay gone.
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log(`  FAIL ${n}${d ? ' — ' + d : ''}`)); };

const DB = 'wiredCioUnifiedLeadScannerLibrary_v1';
// Four doomed, three kept. April 2026 and the 2026 year list are the two
// that prove the boundary; the hand-built one proves nothing is guessed at.
const SEED = [
  { slug: 'month:2025-10:dynamics', name: 'Oct 2025 — Dynamics 365', doomed: true },
  { slug: 'month:2026-01:m365', name: 'Jan 2026 — M365 / Azure', doomed: true },
  { slug: 'month:2026-03:dynamics', name: 'Mar 2026 — Dynamics 365', doomed: true },
  { slug: 'year:2025:dynamics', name: '2025 — Dynamics 365', doomed: true },
  { slug: 'month:2026-04:dynamics', name: 'Apr 2026 — Dynamics 365', doomed: false },
  { slug: 'year:2026:dynamics', name: '2026 — Dynamics 365', doomed: false },
  { slug: null, name: 'Hand-built campaign', doomed: false },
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

  // Plant the lists straight into IndexedDB — the month-list builder only
  // makes lists for months that have leads, and the whole point here is the
  // ones ALREADY stored from before the floor existed.
  const planted = await p.evaluate((args) => new Promise((res, rej) => {
    const [db, seed] = args;
    const r = indexedDB.open(db);
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const tx = r.result.transaction('leadLists', 'readwrite');
      const st = tx.objectStore('leadLists');
      seed.forEach((s, i) => st.put({
        id: `seed-${i}`, name: s.name, createdAt: '2026-12-01T12:00:00.000Z',
        rows: [], ...(s.slug ? { monthListSlug: s.slug } : {}),
      }));
      tx.oncomplete = () => res(seed.length);
      tx.onerror = () => rej(tx.error);
    };
  }), [DB, SEED]);
  ok('seven lists planted', planted === 7, String(planted));

  await p.reload(); await p.waitForTimeout(1200); await unlock();
  const goLists = async () => {
    await p.locator('.side-nav-btn', { hasText: 'Lists' }).first().click();
    await p.waitForTimeout(1200);
  };
  await goLists();

  const body = async () => p.locator('body').innerText();
  const before = await body();
  ok('all seven are on screen first', SEED.every((s) => before.includes(s.name)),
    SEED.filter((s) => !before.includes(s.name)).map((s) => s.name).join(', '));

  const btn = p.locator('button[aria-label="Delete lists before the cutoff"]');
  ok('the delete button appears', await btn.count() === 1);
  const label = await btn.innerText().catch(() => '');
  ok('it names the real count — four, not seven', /\b4\b/.test(label), label);
  ok('it names the cutoff month', /Apr 2026/.test(label), label);

  // The confirm must name what is going before anything is destroyed.
  // confirmAction uses the browser's own confirm() where it works, so the
  // message arrives as a dialog rather than in the page.
  let confirmText = '';
  p.once('dialog', async (d) => { confirmText = d.message(); await d.accept(); });
  await btn.click(); await p.waitForTimeout(1800);
  ok('the confirm names a doomed list', /Oct 2025 — Dynamics 365/.test(confirmText), confirmText.slice(0, 90));
  ok('the confirm names the count and the cutoff', /Delete 4 lists from before Apr 2026/.test(confirmText), confirmText.slice(0, 90));
  ok('the confirm says the leads are not deleted', /every lead stays/i.test(confirmText), confirmText.slice(0, 120));
  await p.waitForTimeout(800);

  const after = await body();
  for (const s of SEED.filter((x) => x.doomed)) {
    ok(`"${s.name}" is gone`, !after.includes(s.name));
  }
  ok('"Apr 2026 — Dynamics 365" is KEPT', after.includes('Apr 2026 — Dynamics 365'));
  ok('"2026 — Dynamics 365" is KEPT (straddles April)', after.includes('2026 — Dynamics 365'));
  ok('"Hand-built campaign" is KEPT', after.includes('Hand-built campaign'));
  ok('the button is gone once nothing is left to delete',
    await p.locator('button[aria-label="Delete lists before the cutoff"]').count() === 0);

  // Gone for good, not just off the render.
  await p.reload(); await p.waitForTimeout(1200); await unlock(); await goLists();
  const reloaded = await p.locator('body').innerText();
  ok('still gone after a reload', !reloaded.includes('Oct 2025 — Dynamics 365') && !reloaded.includes('2025 — Dynamics 365'));
  ok('the kept ones survived the reload too',
    reloaded.includes('Apr 2026 — Dynamics 365') && reloaded.includes('Hand-built campaign'));

  ok('no page errors', errs.length === 0, errs.join('; '));
  await b.close();
  console.log(`\nlist-cutoff-live: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
