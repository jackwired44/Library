// Push a Lead List into the Apollo list it was the building block for.
//
// Per Jack, 2026-12-15: "i scanned three files from november and 164 were
// not on the exisiting november dynamics list so i want to see if i can
// push them to that csv in apollo to add them."
//
// So the shape this reads is exactly his: a list whose people SPLIT —
// some Apollo already has (push them straight onto the list, no import,
// no duplicates) and some it has never seen (they can only go in as a
// CSV, and only THOSE, not the whole list again).
//
// Apollo is a fake connector. The suite reads the real request bodies out
// of window.__calls, so "nothing was written" is proven, not assumed.
const BASE = process.env.BASE || 'http://localhost:4173';
const EXE = (require('fs').existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' : undefined);
const { chromium } = require('playwright');
const { openView } = require('./nav-helper.cjs');
const os = require('os'); const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const q = v => `"${String(v).replace(/"/g, '""')}"`;
const csv = (head, rows) => [head.join(',')].concat(rows.map(r => r.map(q).join(','))).join('\n');
const HEAD = ['Company', 'Full Name', 'Title', 'Email', 'Phone', 'Comments'];
const SIG = 'Evaluating Dynamics 365 Business Central for 40 users and want a partner to run the implementation.';
const FILE = path.join(os.tmpdir(), 'l2a-leads.csv');
fs.writeFileSync(FILE, csv(HEAD, [
  // Apollo already has these two — they are the push.
  ['KNOWN CO', 'Ada Brant', 'IT Director', 'ada@known.com', '312-555-0101', SIG],
  ['SEEN CO', 'Ben Cole', 'CFO', 'ben@seen.com', '312-555-0102', SIG],
  // Apollo has never seen this one — it can only go in as a CSV.
  ['NEW CO', 'Nia Rowe', 'CIO', 'nia@new.com', '312-555-0103', SIG],
]));

const FAKE = () => {
  window.__calls = [];
  const known = {
    'ada@known.com': { id: '66e34b81740c50074e3d1bd4', first_name: 'Ada', last_name: 'Brant', name: 'Ada Brant', email: 'ada@known.com' },
    'ben@seen.com': { id: '66e34b81740c50074e3d1bd5', first_name: 'Ben', last_name: 'Cole', name: 'Ben Cole', email: 'ben@seen.com' },
  };
  const perms = { state: async () => 'granted', request: async () => ({}) };
  window.__saved = [];
  const downloads = { save: async ({ filename, data }) => { window.__saved.push({ filename, data: String(data) }); } };
  window.claude = {
    use: async name => name === 'permissions' ? perms : name === 'downloads' ? downloads : name !== 'mcp' ? null : {
      listTools: async () => ({ servers: [{ server: 'Apollo.io', tools: [
        { name: 'apollo_contacts_search' }, { name: 'apollo_contacts_update' },
        { name: 'apollo_labels_index' }, { name: 'apollo_labels_add_entity_ids_to_label_names' },
        { name: 'apollo_emailer_campaigns_search' },
      ] }] }),
      callTool: async (server, tool, args) => {
        window.__calls.push({ tool, args });
        if (tool.endsWith('labels_index')) {
          const all = [{ id: '6aeba24e00570e001881737e', name: 'November Dynamics', cached_count: 412, app_url: 'https://app.apollo.io/#/lists/6aeba24e00570e001881737e' }];
          const qn = String(args.q_name || '').toLowerCase();
          return { payload: { labels: qn ? all.filter(l => l.name.toLowerCase().includes(qn)) : all } };
        }
        if (tool.endsWith('labels_add_entity_ids_to_label_names')) {
          return { payload: { labels: [{ id: '6aeba24e00570e001881737e', app_url: 'https://app.apollo.io/#/lists/6aeba24e00570e001881737e' }] } };
        }
        if (tool.endsWith('emailer_campaigns_search')) return { payload: { emailer_campaigns: [], pagination: { total_pages: 1 } } };
        if (tool.endsWith('contacts_search') && Array.isArray(args.contact_label_ids)) {
          // The cross-check: who is already on that Apollo list. Ben is,
          // Ada is not — so Ada is the only one missing from it.
          const members = [known['ben@seen.com']];
          const page = args.page || 1;
          return { payload: { contacts: page === 1 ? members : [],
            pagination: { total_entries: members.length, total_pages: 1 } } };
        }
        const hit = known[String(args.q_keywords || '').toLowerCase()];
        return { payload: { contacts: hit ? [hit] : [] } };
      },
    },
  };
};

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log(`  FAIL ${n}${d ? ' — ' + d : ''}`)); };

(async () => {
  const b = await chromium.launch({ executablePath: EXE });
  const ctx = await b.newContext({ viewport: { width: 1600, height: 950 } });
  await ctx.addInitScript(FAKE);
  const page = await ctx.newPage();
  await page.addInitScript(() => { try { localStorage.setItem('skipFileNameBox', '1'); localStorage.setItem('apolloAutoSync', 'off'); } catch { /* ignore */ } });
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  page.on('dialog', d => d.accept());
  page.setDefaultTimeout(60000);
  const nav = async name => { await openView(page, name); await sleep(700); };
  const calls = () => page.evaluate(() => window.__calls);

  await page.goto(BASE); await sleep(700);
  await page.fill('input[aria-label="Email"]', 'jack@wiredcio.com');
  await page.fill('input[type=password]', 'changeme');
  await page.click('button:has-text("Unlock")'); await sleep(1200);

  // Scan the file and put all three on a list named like the Apollo one.
  await nav('Main Scanner');
  await page.setInputFiles('input[type=file]', FILE);
  await page.waitForFunction(() => !!document.querySelector('.data-table tbody tr'), null, { timeout: 60000 });
  await sleep(900);
  const strip = page.locator('[role=group][aria-label="Add to list"]');
  await strip.locator('select').selectOption('__new__');
  await strip.locator('input[aria-label="New list name"]').fill('November Dynamics');
  await strip.locator('button').click(); await sleep(500);
  await page.locator('button[aria-label="Save to platform"]').first().click(); await sleep(1500);

  await nav('Lists'); await sleep(900);
  const card = () => page.locator('[aria-label="List November Dynamics"]');
  ok('the list is there', await card().count() === 1);

  // Open the push panel from the row menu.
  await card().locator('button[aria-label="Actions for November Dynamics"]').first().click().catch(() => {});
  await sleep(300);
  const menuBtn = page.locator('button[aria-label="Push November Dynamics names and notes to Apollo"]');
  await menuBtn.click(); await sleep(600);
  const panel = page.locator('[aria-label="Push panel for November Dynamics"]');
  ok('the push panel opens', await panel.count() === 1);

  // Nothing is written on open — that is the whole posture of this screen.
  ok('opening it writes nothing', (await calls()).every(c => !/update|labels_add/.test(c.tool)),
    JSON.stringify(await calls()));

  // Preview: read-only, and it is what works out the split.
  await panel.locator('button[aria-label="Check what would change for November Dynamics"]').click();
  await page.waitForFunction(() => /would change/.test(document.body.innerText), null, { timeout: 60000 });
  await sleep(600);
  const body = () => panel.innerText().then(t => t.replace(/\s+/g, ' '));
  ok('the preview only ever searched', (await calls()).every(c => c.tool.endsWith('contacts_search')),
    (await calls()).map(c => c.tool).join(', '));
  ok('it reports who Apollo does not have', /1 not in Apollo/.test(await body()), await body());

  // The Apollo-list half.
  const target = panel.locator('input[aria-label="Apollo list name"]');
  ok('the target defaults to this list\'s own name', (await target.inputValue()) === 'November Dynamics',
    await target.inputValue());
  ok('it offers the 2 Apollo already has', /Add 2 to Apollo list/.test(await body()), await body());
  ok('and says the third needs a CSV', /1 of this list isn't in Apollo at all/.test(await body()), await body());
  ok('the add button is refused before the name is confirmed',
    await panel.locator('button[aria-label="Add November Dynamics to the Apollo list"]').isDisabled());

  // A name Apollo does not have must NOT be created.
  await target.fill('November Dynamic');
  await panel.locator('button[aria-label="Find this Apollo list"]').click(); await sleep(700);
  ok('a near-miss name is refused', /No Apollo list is named/.test(await body()), await body());
  ok('  ...and says it will not create one', /will not create a new one/.test(await body()));
  ok('  ...and nothing was written', (await calls()).every(c => !/labels_add|contacts_update/.test(c.tool)));

  // Per Jack 2026-12-15: "select the exact csv i want to push it to."
  // Picking from his real Apollo lists, rather than typing the name.
  await panel.locator('button[aria-label="Load my Apollo lists"]').click(); await sleep(900);
  const pick = panel.locator('select[aria-label="Pick the Apollo list"]');
  ok('his Apollo lists can be picked from', await pick.count() === 1);
  ok('  ...the typed box is gone once they load',
    await panel.locator('input[aria-label="Apollo list name"]').count() === 0);
  ok('  ...each option names the list and its size',
    /November Dynamics \(412\)/.test(await pick.innerText()), await pick.innerText());
  ok('  ...the matching list is pre-picked', (await pick.inputValue()) === 'November Dynamics',
    await pick.inputValue());
  ok('  ...and reading them wrote nothing',
    (await calls()).every(c => !/labels_add|contacts_update/.test(c.tool)));
  await pick.selectOption('November Dynamics'); await sleep(400);
  // 2026-12-15: re-pointed, not loosened. "Find it" was the only way to
  // confirm a TYPED name; picking one confirms it by construction. The
  // assertion below — the panel states the real list and its real size
  // before anything can be pushed — is unchanged.
  ok('the real list is found, with its size', /Found "November Dynamics" — 412 contacts today/.test(await body()), await body());
  ok('reading the lists asked for CONTACT lists only',
    (await calls()).filter(c => c.tool.endsWith('labels_index')).every(c => c.args.label_modality === 'contacts'));

  // ---- The cross-check. Per Jack 2026-12-15: "i want to cross check the
  // list i select here against the csv i want to see in apollo and see if
  // the leads i add to the list here are missing in that specific selected
  // csv." His own case was 164 missing from the November Dynamics list.
  ok('before cross-checking, the button claims nothing about that list',
    /Add 2 to Apollo list/.test(await body()) && !/missing/.test(await body()), await body());
  const xBtn = panel.locator('button[aria-label="Cross-check against that Apollo list"]');
  ok('the cross-check is offered once a list is picked', await xBtn.count() === 1 && !(await xBtn.isDisabled()));
  const beforeX = (await calls()).length;
  await xBtn.click();
  await page.waitForFunction(() => /missing from/.test(document.body.innerText), null, { timeout: 60000 });
  await sleep(600);
  const xCalls = (await calls()).slice(beforeX);
  ok('the cross-check only ever searched', xCalls.every(c => c.tool.endsWith('contacts_search')),
    xCalls.map(c => c.tool).join(', '));
  ok('  ...it asked for THAT list by id',
    xCalls.some(c => Array.isArray(c.args.contact_label_ids) && c.args.contact_label_ids[0] === '6aeba24e00570e001881737e'));
  ok('  ...and wrote nothing', xCalls.every(c => !/labels_add|contacts_update/.test(c.tool)));
  const xr = page.locator('[aria-label="Cross-check result"]');
  ok('it reports who is missing from that list', /1 missing from "November Dynamics"/.test(await xr.innerText()), await xr.innerText());
  ok('  ...who is already on it', /1 already on it/.test(await xr.innerText()));
  ok('  ...and who Apollo has never seen', /1 not in Apollo at all/.test(await xr.innerText()));
  ok('  ...and says it is a snapshot, with the time', /Read .*snapshot/s.test(await xr.innerText()), await xr.innerText());
  ok('the add button now offers only the missing one',
    /Add 1 missing to Apollo list/.test(await body()), await body());

  // The push itself — now only the one missing from that list.
  await panel.locator('button[aria-label="Add November Dynamics to the Apollo list"]').click();
  await page.waitForFunction(() => /Added \d+ to/.test(document.body.innerText), null, { timeout: 60000 }).catch(() => {});
  await sleep(900);
  const adds = (await calls()).filter(c => c.tool.endsWith('labels_add_entity_ids_to_label_names'));
  ok('one add call was made', adds.length === 1, String(adds.length));
  if (adds.length) {
    const a = adds[0].args;
    ok('it carries exactly three fields', Object.keys(a).sort().join(',') === 'entity_ids,label_names,modality', Object.keys(a).join(','));
    ok('it names the list Jack confirmed', a.label_names[0] === 'November Dynamics');
    // 2026-12-15: re-pointed, not loosened. Before the cross-check this
    // sent everyone Apollo had (2) and relied on Apollo no-opping the one
    // already on the list. It now sends only the one genuinely missing,
    // which is strictly narrower — and the id check is unchanged.
    ok('it sends only the one missing from that list', a.entity_ids.length === 1, String(a.entity_ids.length));
    ok('every id came from this run\'s own searches',
      a.entity_ids.every(id => /^[a-f0-9]{24}$/.test(id)) &&
      a.entity_ids.includes('66e34b81740c50074e3d1bd4'));
    ok('the one already on the list is NOT sent again',
      !a.entity_ids.includes('66e34b81740c50074e3d1bd5'));
    ok('no contact field is touched',
      !('first_name' in a) && !('last_name' in a) && !('typed_custom_fields' in a) && !('email' in a));
  }
  ok('no contact was updated by the list push', !(await calls()).some(c => c.tool.endsWith('contacts_update')));
  ok('it says how many went over', /Added 1 to "November Dynamics"/.test(await body()), await body());

  // The other half of Jack's 164: the ones Apollo has never seen, as their
  // own small CSV — not the whole list a second time. Per Jack 2026-12-15 it
  // is an APOLLO IMPORT file, already naming the list it files into.
  await panel.locator('button[aria-label="Download the ones Apollo does not have"]').click(); await sleep(900);
  const saved = await page.evaluate(() => window.__saved);
  ok('the leftovers download on their own', saved.length === 1, String(saved.length));
  if (saved.length) {
    const f = saved[0];
    ok('  ...named for the Apollo list it adds to', /November Dynamics — add to Apollo\.csv$/.test(f.filename), f.filename);
    ok('  ...holding only the one Apollo lacks', /NEW CO/.test(f.data) && !/KNOWN CO/.test(f.data) && !/SEEN CO/.test(f.data));
    const head = f.data.split('\n')[0];
    ok('  ...in Apollo\'s import shape', /First Name/.test(head) && /Email/.test(head) && /Notes/.test(head), head);
    ok('  ...with a Lists column', /Lists/.test(head), head);
    ok('  ...carrying the picked Apollo list, so the import files it there',
      /November Dynamics/.test(f.data.split('\n')[1] || ''), f.data.split('\n')[1]);
    ok('  ...and no internal Apollo standing in the note',
      !/Apollo: /.test(f.data), f.data.slice(0, 300));
  }

  // "and be able to update notes also" — Apollo's import matches on email
  // and updates, so this needs no write grant at all.
  await page.evaluate(() => { window.__saved = []; });
  await panel.locator('button[aria-label="Download the notes update CSV"]').click(); await sleep(900);
  const notes = await page.evaluate(() => window.__saved);
  ok('a notes-update CSV comes out too', notes.length === 1, String(notes.length));
  if (notes.length) {
    const f = notes[0];
    ok('  ...named apart from the add file', /November Dynamics — update notes\.csv$/.test(f.filename), f.filename);
    ok('  ...covering the people Apollo already has', /KNOWN CO/.test(f.data) && /SEEN CO/.test(f.data), f.data);
    ok('  ...each row carrying an email for Apollo to match on',
      f.data.split('\n').slice(1).filter(Boolean).every(r => /@/.test(r)), f.data);
    ok('  ...and the list, so membership is confirmed on import', /November Dynamics/.test(f.data));
  }
  ok('it says how to import it so nobody is created',
    /Update existing/.test(await body()), await body());

  ok('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
