// Screenshot All leads at real volume, to design against what is actually there.
const BASE = process.env.BASE || 'http://localhost:4173';
const EXE = (require('fs').existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' : undefined);
const { chromium } = require('playwright');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const OUT = process.env.OUT || '/tmp/claude-0/shots';
require('fs').mkdirSync(OUT, { recursive: true });

const idb = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('wiredCioUnifiedLeadScannerLibrary_v1'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const out = await (new Function('db', 'a', `return (${src})(db, a)`))(db, a);
  db.close(); return out;
}, [fn.toString(), arg]);

const putMany = (db, rows) => new Promise((res) => {
  const t = db.transaction('leads', 'readwrite'); const s = t.objectStore('leads');
  for (const l of rows) s.put(l);
  t.oncomplete = () => res(rows.length);
});

const FILES = [
  ['Book12-1.csv', '2026-12-01'], ['Book11-17.csv', '2026-11-17'], ['Book11-8.csv', '2026-11-08'],
  ['Book10-30.csv', '2026-10-30'], ['Book9-30.csv', '2026-09-30'], ['Book8-26.csv', '2026-08-26'],
  ['BookSheet75.csv', ''], ['BookSheet82.csv', ''],
];
const TIERS = ['Strong Signal', 'Strong Signal', 'Needs Review', 'Bad Lead'];
const LINES = ['Dynamics 365', 'M365 / Azure', 'M365 / Azure', 'Power Platform'];
const NOTES = [
  '▲ Wants Dynamics 365 Business Central (40 users). Reason: outgrowing what they run.',
  '▲ Security need. Runs Office 365 E1, Intune, Copilot.',
  '▸ Wants Microsoft 365 E3 for 12 users.',
  '▼ No Dynamics, M365, Azure or licensing signal.',
];

function mk(i) {
  const [file, date] = FILES[i % FILES.length];
  const t = i % 4;
  return {
    key: `seed-${i}`, source: 'main',
    company: `Company ${i} ${['Holdings', 'Group', 'Industries', 'Partners', 'LLC'][i % 5]}`,
    contact: `${['Dana', 'Marcus', 'Priya', 'Tom', 'Ana', 'Wes'][i % 6]} ${['Reyes', 'Bush', 'Shah', 'Okafor', 'Lind'][i % 5]}`,
    title: ['IT Director', 'VP of Operations', 'Controller', 'CFO', 'Head of IT'][i % 5],
    email: `p${i}@company${i}.com`, phone: `(312) 555-${String(1000 + (i % 8999))}`, mobilePhone: '',
    productArea: LINES[i % LINES.length], tier: TIERS[t], notes: NOTES[t],
    score: 20 + (i % 70),
    firstSeenAt: `${date || '2026-03-15'}T15:00:00.000Z`, lastSeenAt: `${date || '2026-03-15'}T15:00:00.000Z`,
    sourceFiles: i % 7 === 0 ? [file, FILES[(i + 1) % FILES.length][0]] : [file],
    timesSeen: 1, receivedOn: date || undefined,
    fileSeen: [{ file, at: `${date || '2026-03-15'}T15:00:00.000Z` }],
  };
}

(async () => {
  const b = await chromium.launch({ executablePath: EXE });
  const page = await (await b.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 })).newPage();
  page.setDefaultTimeout(120000);
  await page.addInitScript(() => { try { localStorage.setItem('skipFileNameBox', '1'); localStorage.setItem('apolloAutoSync', 'off'); } catch { /* ignore */ } });
  await page.goto(BASE); await sleep(900);
  if (await page.locator('input[type=password]').count()) {
    await page.fill('input[aria-label="Email"]', 'jack@wiredcio.com');
    await page.fill('input[type=password]', 'changeme');
    await page.click('button:has-text("Unlock")'); await sleep(1400);
  }
  const N = Number(process.env.N || 2400);
  const rows = []; for (let i = 0; i < N; i++) rows.push(mk(i));
  for (let i = 0; i < rows.length; i += 400) await idb(page, putMany, rows.slice(i, i + 400));
  await page.reload(); await sleep(2500);

  await page.locator('.side-nav-btn', { hasText: 'All leads' }).first().click();
  await sleep(2500);

  // How much vertical space is spent before the first lead row?
  const m = await page.evaluate(() => {
    const main = document.querySelector('main');
    const firstRow = document.querySelector('.data-table tbody tr, .leads-grid .lead-row, tbody tr');
    const r = firstRow ? firstRow.getBoundingClientRect() : null;
    const controls = main.querySelectorAll('select, input, button').length;
    return {
      beforeFirstRow: r ? Math.round(r.top + window.scrollY - main.getBoundingClientRect().top - window.scrollY) : null,
      rowTopViewport: r ? Math.round(r.top) : null,
      controls,
      mainHeight: Math.round(main.scrollHeight),
      selects: main.querySelectorAll('select').length,
      buttons: main.querySelectorAll('button').length,
    };
  });
  console.log(JSON.stringify(m, null, 2));

  await page.screenshot({ path: `${OUT}/allleads-top.png` });
  await page.screenshot({ path: `${OUT}/allleads-full.png`, fullPage: true });
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
