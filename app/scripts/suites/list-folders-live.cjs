// Lists as folder storage — 2026-12-11.
//
// Per Jack: "drop the check in apollo in lists refresh mark as sent refresh
// and re fix the ui to make it cleaner as w heol looking at list drop the
// smart lists make it more profesionall like a folder storage for lists and
// be able to group them together and drop and drag add a trash icon at the
// bottom right corner".
//
// Two things this has to prove beyond "the folders render": that the four
// dropped controls are really gone, and that the SENT GUARD they were
// attached to still works — Jack chose to keep that protection when the
// "Mark as sent" button went, so a download must still skip a lead another
// list already sent.
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log(`  FAIL ${n}${d ? ' — ' + d : ''}`)); };

const DB = 'wiredCioUnifiedLeadScannerLibrary_v1';
const row = (k, first, last, company) => ({
  __rowKey: k, __category: 'dynamics365', __tier: 'signal',
  'First Name': first, 'Last Name': last, 'Company Name': company,
  Email: `${first.toLowerCase()}@${company.toLowerCase().replace(/\W/g, '')}.com`,
  Title: 'IT Director', 'Work Direct Phone': '', 'Mobile Phone': '',
  'Number of Employees': '40', 'Product Area': 'Dynamics 365', Notes: '▲ Wants Dynamics 365.',
});

// Two lists already in a folder, one unfiled. The sent stamp on the first
// is what the guard check below reads.
const SEED = [
  { id: 'f1', name: 'Nov 2026 — Dynamics 365', folder: 'Nov 2026',
    rows: [row('r1', 'Dana', 'Reed', 'Acme'), row('r2', 'Milo', 'Gomez', 'Borex')] },
  // Dana is on this list too, and it is the one that sent her. A list's OWN
  // sent rows still re-download, so the stamp has to sit here to prove the
  // guard — see CLAUDE.md 2026-10-29.
  { id: 'f2', name: 'Nov 2026 — M365 / Azure', folder: 'Nov 2026',
    rows: [row('r1', 'Dana', 'Reed', 'Acme'), row('r3', 'Ivy', 'Chen', 'Corvid')],
    sentAt: { r1: '2026-12-01T12:00:00.000Z' } },
  { id: 'f3', name: 'Hand-built campaign', rows: [row('r4', 'Sam', 'Patel', 'Delta')] },
  // Made in a different month, so the created-month filter has two to
  // offer. Per Jack 12/15, asked which date he meant: "When the list was
  // made" — so this is createdAt, not the period its leads came in on.
  { id: 'f4', name: 'October leftovers', folder: 'Nov 2026',
    createdAt: '2026-10-09T15:00:00.000Z', rows: [row('r5', 'Rae', 'Lund', 'Juno')] },
];

(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1600, height: 950 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(60000);
  await p.addInitScript(() => {
    try { localStorage.setItem('apolloAutoSync', 'off'); localStorage.setItem('skipFileNameBox', '1'); } catch {}
    // The artifact frame blocks window.prompt and it returns null instantly,
    // so anything relying on it is a control that silently does nothing —
    // the same class of bug as confirm() before lib/confirmBox.ts. Record
    // every call so the checks below can prove none happen.
    window.__prompts = [];
    window.prompt = (msg) => { window.__prompts.push(String(msg)); return null; };
  });
  await p.goto('http://localhost:4173'); await p.waitForTimeout(800);
  const unlock = async () => {
    if (await p.locator('input[type=password]').count()) {
      await p.fill('input[aria-label="Email"]', 'jack@wiredcio.com');
      await p.fill('input[type=password]', 'changeme');
      await p.click('button:has-text("Unlock")'); await p.waitForTimeout(1200);
    }
  };
  await unlock();

  const planted = await p.evaluate((args) => new Promise((res, rej) => {
    const [db, seed] = args;
    const r = indexedDB.open(db);
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const tx = r.result.transaction('leadLists', 'readwrite');
      const st = tx.objectStore('leadLists');
      seed.forEach((s) => st.put({ createdAt: '2026-12-01T12:00:00.000Z', ...s }));
      tx.oncomplete = () => res(seed.length);
      tx.onerror = () => rej(tx.error);
    };
  }), [DB, SEED]);
  ok('four lists planted', planted === 4, String(planted));

  await p.reload(); await p.waitForTimeout(1200); await unlock();
  const goLists = async () => {
    await p.locator('.side-nav-btn', { hasText: 'Lists' }).first().click();
    await p.waitForTimeout(1200);
  };
  await goLists();
  const body = async () => p.locator('body').innerText();

  /* ---- the four controls Jack dropped ---- */
  const txt = await body();
  ok('no "Check in Apollo" button', await p.locator('button[aria-label*="in Apollo"]').filter({ hasText: 'Check' }).count() === 0);
  ok('no "Refresh all from Apollo"', !/Refresh all from Apollo/.test(txt));
  ok('no "Mark N as sent"', !/Mark \d[\d,]* as sent/.test(txt));
  // Re-pointed 2026-12-22: this used a broad aria-label^="Refresh " prefix,
  // which now also catches "Refresh notes on <list>" — a DIFFERENT button,
  // added the same day at Jack's request. What this check was always about
  // is the dropped Apollo smart-list refresh, so it names it, and the new
  // button is asserted present beside it rather than the two being confused.
  ok('no Apollo smart-list "Refresh" button on a list',
    await p.locator('button[aria-label^="Refresh list "]').count() === 0
      && await p.locator('button').filter({ hasText: /^↻ Refresh$/ }).count() === 0);
  ok('  ...but the new "Refresh notes" button IS there',
    await p.locator('button[aria-label^="Refresh notes on "]').count() > 0);
  ok('no "Smart list" label anywhere', !/Smart list/i.test(txt));
  ok('no smart/hand-built kind filter', await p.locator('select[aria-label="Filter by kind"]').count() === 0);

  /* ---- folders ---- */
  const nov = p.locator('section[aria-label="Folder Nov 2026"]');
  ok('the "Nov 2026" folder renders', await nov.count() === 1);
  ok('it holds both of that month\'s lists', (await nov.innerText()).includes('Nov 2026 — Dynamics 365') && (await nov.innerText()).includes('Nov 2026 — M365 / Azure'));
  // 3 lists / 5 leads: the two seeded for this folder plus "October
  // leftovers", which the created-month filter check at the end needs.
  ok('it counts its lists and leads', /3 lists · 5 leads/.test(await nov.innerText()), (await nov.innerText()).slice(0, 120));
  const unfiled = p.locator('section[aria-label="Folder Unfiled"]');
  ok('an unfoldered list sits under Unfiled', await unfiled.count() === 1 && (await unfiled.innerText()).includes('Hand-built campaign'));

  // Closing a folder hides its lists without touching them.
  await p.locator('button[aria-label="Close folder Nov 2026"]').click(); await p.waitForTimeout(400);
  ok('closing a folder hides its lists', !(await nov.innerText()).includes('Nov 2026 — M365 / Azure'));
  await p.locator('button[aria-label="Open folder Nov 2026"]').click(); await p.waitForTimeout(400);
  ok('opening it brings them back', (await nov.innerText()).includes('Nov 2026 — M365 / Azure'));

  /* ---- the move menu creates a folder (and is the keyboard path) ---- */
  await p.locator('button[aria-label="Actions for Hand-built campaign"]').click(); await p.waitForTimeout(250);
  await p.selectOption('select[aria-label="Move Hand-built campaign to a folder"]', '\u0000new');
  await p.waitForTimeout(400);
  const field = p.locator('input[aria-label="New folder name for Hand-built campaign"]');
  ok('＋ New folder opens an inline field, not a browser prompt', await field.count() === 1);
  await field.fill('Q4 push');
  await field.press('Enter');
  await p.waitForTimeout(900);
  const q4 = p.locator('section[aria-label="Folder Q4 push"]');
  ok('the move menu creates a new folder', await q4.count() === 1);
  ok('…and the list moved into it', (await q4.innerText()).includes('Hand-built campaign'));
  ok('…leaving Unfiled empty, so it is dropped', await p.locator('section[aria-label="Folder Unfiled"]').count() === 0);

  await p.reload(); await p.waitForTimeout(1400); await unlock(); await goLists();
  ok('the folder survives a reload', (await p.locator('section[aria-label="Folder Q4 push"]').innerText()).includes('Hand-built campaign'));

  /* ---- drag and drop ---- */
  // A real HTML5 drag can't be driven by mouse events in Playwright, so the
  // handlers are exercised directly with a DataTransfer — same code path the
  // browser calls.
  const started = await p.evaluate(() => {
    const card = document.querySelector('div[aria-label="List Hand-built campaign"]');
    if (!card) return 'missing card';
    window.__dt = new DataTransfer();
    card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: window.__dt }));
    return 'done';
  });
  ok('the drag handlers are reachable', started === 'done', started);
  await p.waitForTimeout(500);
  const dropped = await p.evaluate(() => {
    const target = document.querySelector('section[aria-label="Folder Nov 2026"]');
    if (!target) return 'missing folder';
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: window.__dt }));
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: window.__dt }));
    return 'done';
  });
  ok('the drop lands on the folder', dropped === 'done', dropped);
  await p.waitForTimeout(900);
  ok('dragging a list onto a folder files it there', (await p.locator('section[aria-label="Folder Nov 2026"]').innerText()).includes('Hand-built campaign'));
  ok('…and it left the folder it came from', await p.locator('section[aria-label="Folder Q4 push"]').count() === 0);

  /* ---- the trash ---- */
  ok('the bin is hidden when nothing is being dragged', await p.locator('div[aria-label="Drop here to delete"]').count() === 0);
  const shown = await p.evaluate(() => {
    const card = document.querySelector('div[aria-label="List Hand-built campaign"]');
    window.__dt = new DataTransfer();
    card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: window.__dt }));
    return 'ok';
  });
  await p.waitForTimeout(500);
  ok('it appears as soon as a drag starts', shown === 'ok' && await p.locator('div[aria-label="Drop here to delete"]').count() === 1);
  let confirmText = '';
  p.once('dialog', async (d) => { confirmText = d.message(); await d.accept(); });
  await p.evaluate(() => {
    const bin = document.querySelector('div[aria-label="Drop here to delete"]');
    bin.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: window.__dt }));
    bin.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: window.__dt }));
  });
  await p.waitForTimeout(1500);
  ok('dropping on the bin asks first, naming the list', /Hand-built campaign/.test(confirmText), confirmText.slice(0, 100));
  ok('…and says the leads themselves are kept', /leads stay/i.test(confirmText), confirmText.slice(0, 140));
  ok('the list is deleted', !(await body()).includes('Hand-built campaign'));
  await p.reload(); await p.waitForTimeout(1400); await unlock(); await goLists();
  ok('it stays deleted after a reload', !(await body()).includes('Hand-built campaign'));

  /* ---- the sent guard Jack kept, with its button gone ---- */
  // r1 carries a sentAt stamp from another list, so the Dynamics list's
  // download must offer one lead, not two, and say why.
  const dyn = p.locator('div[aria-label="List Nov 2026 — Dynamics 365"]');
  const dl = await dyn.locator('button[aria-label^="Download"]').innerText();
  ok('the download still skips an already-sent lead', /Download 1 lead\b/.test(dl), dl);
  ok('…and the page still says why', /sent from another list/.test(await dyn.innerText()), (await dyn.innerText()).slice(0, 200));

  // Folder renaming is inline too — same reason.
  await p.locator('button[aria-label="Rename folder Nov 2026"]').click(); await p.waitForTimeout(300);
  const rf = p.locator('input[aria-label="Rename folder Nov 2026"]');
  ok('renaming a folder is an inline field too', await rf.count() === 1);
  await rf.fill('November push'); await rf.press('Enter'); await p.waitForTimeout(900);
  ok('renaming moves every list in the folder', await p.locator('section[aria-label="Folder November push"]').count() === 1);
  ok('…and the old folder is gone', await p.locator('section[aria-label="Folder Nov 2026"]').count() === 0);

  /* ---- hand ordering (12/15). Per Jack: "i do want to be able to drag and
     drop these lists move them in order", and, asked which wins, "Hand order
     wins, always". ---- */
  const FOLDER = 'section[aria-label="Folder November push"]';
  const names = async () => p.evaluate(sel => Array.from(
    document.querySelector(sel).querySelectorAll('div[aria-label^="List "]'),
  ).map(d => d.getAttribute('aria-label').replace('List ', '')), FOLDER);
  const before = await names();
  // Three: the two seeded here plus the October list; "Hand-built campaign"
  // was deleted by the bin check above.
  ok('the folder holds the lists to order', before.length === 3, JSON.stringify(before));

  // Drag the LAST card onto the TOP HALF of the first — the card is its own
  // reorder target, top half drops above it.
  const moved = await p.evaluate(sel => {
    const cards = Array.from(document.querySelector(sel).querySelectorAll('div[aria-label^="List "]'));
    const from = cards[cards.length - 1], to = cards[0];
    window.__dt = new DataTransfer();
    from.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: window.__dt }));
    const r = to.getBoundingClientRect();
    const init = { bubbles: true, cancelable: true, dataTransfer: window.__dt, clientY: r.top + 2 };
    to.dispatchEvent(new DragEvent('dragover', init));
    to.dispatchEvent(new DragEvent('drop', init));
    return from.getAttribute('aria-label').replace('List ', '');
  }, FOLDER);
  await p.waitForTimeout(900);
  const after = await names();
  ok('dropping on a card\'s top half moves it above that card', after[0] === moved, JSON.stringify(after));
  ok('…and the others keep their order', after.slice(1).join('|') === before.filter(n => n !== moved).join('|'),
    JSON.stringify(after));

  // Hand order ALWAYS wins — including across a reload.
  await p.reload(); await p.waitForTimeout(1200); await unlock();
  await p.locator('.side-nav-btn', { hasText: 'Lists' }).first().click(); await p.waitForTimeout(900);
  ok('the hand order survives a reload', (await names())[0] === moved, JSON.stringify(await names()));

  // Not drag-only: drag does not work on touch and cannot be done from a
  // keyboard, so the row menu carries the same move.
  const order = await names();
  const last = order[order.length - 1];
  await p.locator(`${FOLDER} button[aria-label="Actions for ${last}"]`).click(); await p.waitForTimeout(300);
  ok('the row menu can move a list up', await p.locator('button[aria-label^="Move "][aria-label$=" up"]').count() > 0);
  ok('…and to the top', await p.locator('button[aria-label$=" to the top"]').count() > 0);
  await p.locator(`button[aria-label="Move ${last} to the top"]`).click(); await p.waitForTimeout(900);
  ok('the menu move actually reorders', (await names())[0] === last, JSON.stringify(await names()));

  // A filter hides lists, so a gap between two visible cards has no defined
  // position for whatever is hidden between them. Ordering is off while one
  // is on, and the page says so.
  await p.fill('input[aria-label="Search lists"]', 'Dynamics'); await p.waitForTimeout(700);
  ok('a filter says ordering is off', /Drag ordering is off while a filter is on/.test(await p.locator('main').innerText()));
  await p.fill('input[aria-label="Search lists"]', ''); await p.waitForTimeout(700);
  ok('clearing the filter restores every list', (await names()).length === 3, JSON.stringify(await names()));
  ok('…with the hand order intact', (await names())[0] === last, JSON.stringify(await names()));

  /* ---- the created-month filter (12/15) ---- */
  const monthSel = p.locator('select[aria-label="Filter by month created"]');
  ok('lists can be filtered by the month they were made', await monthSel.count() === 1);
  ok('…each month carries a count', /Made Oct 2026 \(1\)/.test(await monthSel.innerText()), await monthSel.innerText());
  await monthSel.selectOption('2026-10'); await p.waitForTimeout(700);
  const monthShown = await p.evaluate(() => Array.from(
    document.querySelectorAll('div[aria-label^="List "]')).map(d => d.getAttribute('aria-label')));
  ok("picking a month narrows to lists made then", monthShown.length === 1 && /October leftovers/.test(monthShown[0]), JSON.stringify(monthShown));
  await monthSel.selectOption(''); await p.waitForTimeout(700);
  ok('clearing it brings the rest back',
    (await p.locator('div[aria-label^="List "]').count()) > 1);

  const prompts = await p.evaluate(() => window.__prompts || []);
  ok('window.prompt is never used — it is dead inside the artifact frame',
    prompts.length === 0, JSON.stringify(prompts));

  ok('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\nlist-folders-live: ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
