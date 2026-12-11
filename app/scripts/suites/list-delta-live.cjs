// Two asks from 2026-12-11.
//
// 1. Per Jack: "once a csv is created and uploaded in apollo if i do it from
//    a list download i can push new added leads from the list here to the
//    list to csv import in apollo so i dont have to reupload a new csv with
//    the same leads push to the exisitng csv just adding leads".
//    Apollo's CSV import ADDS to a list of the same name, so the whole job
//    is a file holding only what this list has not sent yet. The stamps
//    that answer "already sent" are the ones a download already writes.
//
// 2. Per Jack: "update non relevant to show the notes summarized still even
//    if it isnt with dynamics m365 azure or licensing signal still want to
//    see it also to be able to store it so i can push for email lists".
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log(`  FAIL ${n}${d ? ' — ' + d : ''}`)); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const DL = path.join(require('os').tmpdir(), 'delta-dl-' + process.pid);
fs.mkdirSync(DL, { recursive: true });

// Two rows that qualify, two that carry no product language at all but DO
// say something a rep could use — the summary Jack wants to keep seeing.
const CSV_A = [
  'Company Name,First Name,Last Name,Title,Email,Comments',
  'Acme Dental,Dana,Reed,IT Director,dana@acmedental.com,"Looking to buy Microsoft 365 E3 licenses for 200 users and wants a partner."',
  'Borex Health,Milo,Gomez,CIO,milo@borexhealth.com,"Wants Dynamics 365 Business Central for 40 users, evaluating now."',
  'Corvid Freight,Ivy,Chen,Ops Lead,ivy@corvidfreight.com,"They run a fleet of 30 trucks and are opening a second depot next spring."',
  'Delta Linens,Sam,Patel,Owner,sam@deltalinens.com,"Family business, 25 staff, interested in hearing about options later this year."',
].join('\n');
// A later upload adding one more qualifying lead to the same ground.
const CSV_B = [
  'Company Name,First Name,Last Name,Title,Email,Comments',
  'Echo Metals,Lee,Khan,IT Manager,lee@echometals.com,"Needs Microsoft 365 E5 for 60 users and wants a partner to run it."',
].join('\n');

const fileA = path.join(DL, 'Book12-1.csv');
const fileB = path.join(DL, 'Book12-2.csv');
fs.writeFileSync(fileA, CSV_A); fs.writeFileSync(fileB, CSV_B);

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(60000);
  await p.addInitScript(() => { try { localStorage.setItem('apolloAutoSync', 'off'); localStorage.setItem('skipFileNameBox', '1'); } catch {} });
  await p.goto('http://localhost:4173'); await sleep(900);
  const unlock = async () => {
    if (await p.locator('input[type=password]').count()) {
      await p.fill('input[aria-label="Email"]', 'jack@wiredcio.com');
      await p.fill('input[type=password]', 'changeme');
      await p.click('button:has-text("Unlock")'); await sleep(1200);
    }
  };
  await unlock();
  const nav = async (label) => {
    await p.locator('.side-nav-btn', { hasText: label }).first().click();
    await sleep(1200);
  };

  /* ================= Non Relevant ================= */
  await nav('Main Scanner');
  await p.locator('input[type=file]').setInputFiles(fileA);
  await p.locator('.data-table tbody tr').first().waitFor();
  await sleep(900);

  const nr = p.locator('button', { hasText: /Non Relevant/ }).first();
  ok('the Non Relevant tab counts the unscored rows', /Non Relevant \(2\)/.test(await nr.innerText()), await nr.innerText());
  await nr.click(); await sleep(700);

  const noteCells = p.locator('[data-nr-note]');
  ok('every non relevant row shows a note', await noteCells.count() === 2, String(await noteCells.count()));
  const notes = (await noteCells.allInnerTexts()).join(' | ');
  // The point of the ask: a row with NO product signal still says what it
  // is about, rather than only the "no signal" boilerplate.
  ok('the note is the summary, not just the no-signal line',
    /trucks|depot|staff|options/i.test(notes), notes.slice(0, 220));
  ok('the raw note is never shown verbatim in full', !/Family business, 25 staff, interested in hearing about options later this year\./.test(notes) || /▼/.test(notes), notes.slice(0, 220));

  // ...and they can go on an email list from here.
  const strip = p.locator('[role=group][aria-label="Add non relevant to list"]');
  ok('Non Relevant has an Add to list control', await strip.count() === 1);
  await p.locator('input[aria-label="Select Corvid Freight"]').check(); await sleep(200);
  await strip.locator('select').selectOption('__new__');
  await strip.locator('input[aria-label="New non relevant list name"]').fill('Email cycle');
  await strip.locator('button', { hasText: /^Add 1 selected$/ }).click(); await sleep(900);
  ok('it reports what it added', /Added 1 lead to the list/.test(await strip.innerText()), (await strip.innerText()).slice(0, 160));

  await nav('Lists'); await sleep(800);
  const ec = p.locator('[aria-label="List Email cycle"]');
  ok('the non relevant lead lands on the list', await ec.count() === 1);
  await ec.locator('button[title="Expand"]').click(); await sleep(400);
  ok('…as the right person', /Corvid Freight/.test(await ec.innerText()), (await ec.innerText()).replace(/\s+/g, ' ').slice(0, 200));

  /* ================= the delta download ================= */
  // Build the list from the Scanner's own Add-to-list strip: the point here
  // is the download, not where the rows came from.
  await nav('Main Scanner');
  await p.locator('button', { hasText: /All \(/ }).first().click().catch(() => {});
  await sleep(600);
  const strip2 = p.locator('[role=group][aria-label="Add to list"]').first();
  await strip2.locator('select').first().selectOption('__new__');
  await strip2.locator('input[aria-label="New list name"]').fill('Apollo push');
  await strip2.locator('button', { hasText: /^Add all/ }).first().click(); await sleep(1000);

  await nav('Lists'); await sleep(900);
  const ap = p.locator('[aria-label="List Apollo push"]');
  ok('the list holds the first upload', await ap.count() === 1);
  ok('no "new" button before anything has been sent',
    await ap.locator('button[aria-label="Download new leads on Apollo push"]').count() === 0);

  // Download once — that is the CSV he imports into Apollo.
  const d1 = await Promise.all([p.waitForEvent('download'), ap.locator('button[aria-label="Download Apollo push"]').click()]);
  const f1 = path.join(DL, 'full.csv'); await d1[0].saveAs(f1);
  const rows1 = fs.readFileSync(f1, 'utf8').trim().split('\n').length - 1;
  ok('the full download holds everyone on the list', rows1 >= 2, String(rows1));
  await sleep(1200);
  ok('the list records them as sent', /sent to Apollo/.test(await ap.innerText()), (await ap.innerText()).replace(/\s+/g, ' ').slice(0, 220));
  ok('still no "new" button while nothing has been added since',
    await ap.locator('button[aria-label="Download new leads on Apollo push"]').count() === 0);

  // Now a second upload adds one more lead to the SAME list.
  await nav('Main Scanner');
  await p.locator('button', { hasText: /Start over/ }).first().click().catch(() => {});
  await sleep(900);
  await p.locator('input[type=file]').setInputFiles(fileB);
  await p.locator('.data-table tbody tr').first().waitFor();
  await sleep(900);
  const strip3 = p.locator('[role=group][aria-label="Add to list"]').first();
  const opt = await strip3.locator('select option').filter({ hasText: 'Apollo push' }).first().getAttribute('value');
  await strip3.locator('select').first().selectOption(opt);
  await strip3.locator('button', { hasText: /^Add all/ }).first().click(); await sleep(1000);

  await nav('Lists'); await sleep(900);
  const newBtn = ap.locator('button[aria-label="Download new leads on Apollo push"]');
  ok('once a lead is added after a download, a "new" button appears', await newBtn.count() === 1);
  ok('it counts only the new one', /1 new/.test(await newBtn.innerText()), await newBtn.innerText());

  // The name Jack actually sees is the one the file-name box offers (the
  // 2026-10-19 rule: every download asks). Playwright cannot read it off
  // the download event here because downloadBlob revokes the object URL
  // the instant it clicks, which loses suggestedFilename — pre-existing,
  // and true of every download in the app, not this one.
  await p.evaluate(() => localStorage.removeItem('skipFileNameBox'));
  await newBtn.click(); await sleep(600);
  // The box shows the stem in the input and ".csv" in a sibling span.
  const suggested = await p.locator('input[aria-label="File name"]').inputValue().catch(() => '');
  ok('the delta file is named apart from the full one', /new$/.test(suggested.trim()), suggested || '(no name box)');
  const d2 = await Promise.all([
    p.waitForEvent('download'),
    p.locator('.name-file button[data-act="ok"]').click(),
  ]);
  await p.evaluate(() => localStorage.setItem('skipFileNameBox', '1'));
  const f2 = path.join(DL, 'delta.csv'); await d2[0].saveAs(f2);
  const text2 = fs.readFileSync(f2, 'utf8');
  const rows2 = text2.trim().split('\n').length - 1;
  ok('the delta holds exactly the one new lead', rows2 === 1, `${rows2} rows: ${text2.slice(0, 160)}`);
  ok('…and it is the right one', /Echo Metals/.test(text2), text2.slice(0, 200));
  ok('…with none of the already-sent leads in it', !/Acme Dental|Borex Health/.test(text2), text2.slice(0, 220));

  await sleep(1200);
  ok('after sending it, there is nothing new left', await ap.locator('button[aria-label="Download new leads on Apollo push"]').count() === 0);
  ok('the full download still holds everyone', /Download \d+ lead/.test(await ap.locator('button[aria-label="Download Apollo push"]').innerText()));

  ok('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\nlist-delta-live: ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
