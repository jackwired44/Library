// Lists → "Push names & notes to Apollo", end to end in a real browser.
//
// Per Jack 2026-12-04: "push an update in apollo for contacts names and notes
// on that list since i had first name upload issues and new notes scanned" +
// "need to fix names that didnt pull over the last name ... a button i click
// and override to push the new note over".
//
// Apollo is mocked via window.claude.use("mcp"), the same way the Sequence
// Scanner suite does it, so the suite can read the REAL request bodies: this
// is the one screen in the platform that edits Apollo data, and what goes
// over the wire is the whole risk.
const BASE = process.env.BASE || 'http://localhost:4173';
const EXE = process.env.PW_CHROMIUM || undefined;
const { chromium } = require('playwright');
const os = require('os'); const fs = require('fs'); const path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log(`  FAIL ${n}${d ? ' — ' + d : ''}`)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const q = v => `"${String(v).replace(/"/g, '""')}"`;
const csv = (head, rows) => [head.join(',')].concat(rows.map(r => r.map(q).join(','))).join('\n');

const FILE = path.join(os.tmpdir(), 'apollo-push.csv');
fs.writeFileSync(FILE, csv(
  ['Company', 'Full Name', 'Title', 'Email', 'msp_primaryproductcodename', 'Comments'],
  [
    // Apollo holds "Rocky, Wall" in First Name with no last name — Jack's case.
    ['MCAIRLAIDS', 'Rocky Wall', 'IT Director', 'rocky.wall@mcairlaids.com', 'Dynamics 365',
      'Customer wants to evaluate Dynamics 365 Business Central for 40 users and asked for pricing.'],
    // Apollo's name is already correct: must NOT be touched.
    ['FINECO', 'Dana Diaz', 'IT Manager', 'dana@fineco.com', 'Dynamics 365',
      'Customer wants to evaluate Dynamics 365 Business Central for 25 users and asked for pricing.'],
  ],
));

const MOCK = () => {
  const NOTE = '68abe2198cb839001d7d67c3';
  const contacts = [
    { id: '66e34b81740c50074e3d1bd4', name: 'Rocky Wall', first_name: 'Rocky, Wall', last_name: '',
      email: 'rocky.wall@mcairlaids.com', organization_name: 'MCAIRLAIDS',
      typed_custom_fields: { [NOTE]: 'Old note from the first import.' } },
    { id: '66e34b81740c50074e3d1bd5', name: 'Dana Diaz', first_name: 'Dana', last_name: 'Diaz',
      email: 'dana@fineco.com', organization_name: 'FINECO',
      typed_custom_fields: { [NOTE]: 'Old note from the first import.' } },
  ];
  window.__calls = [];
  window.claude = {
    permissions: { request: async () => ({}), state: async () => ({}) },
    use: async (n) => n !== 'mcp' ? null : ({
      listTools: async () => ({ servers: [{ server: 'Apollo.io', tools: [
        { name: 'apollo_contacts_search' }, { name: 'apollo_contacts_update' },
      ] }] }),
      callTool: async (_s, tool, input) => {
        window.__calls.push({ tool, input: JSON.parse(JSON.stringify(input || {})) });
        if (tool.endsWith('contacts_search')) {
          const q = String((input && input.q_keywords) || '').toLowerCase();
          return { payload: { contacts: contacts.filter(c => c.email.toLowerCase() === q || c.name.toLowerCase() === q) } };
        }
        return { payload: { contact: { id: input.id } } };
      },
    }),
  };
};

(async () => {
  const b = await chromium.launch({ executablePath: EXE });
  const page = await (await b.newContext({ viewport: { width: 1600, height: 950 } })).newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('dialog', d => d.accept());
  page.setDefaultTimeout(120000);
  await page.addInitScript(MOCK);
  await page.addInitScript(() => { try { localStorage.setItem('apolloAutoSync', 'off'); localStorage.setItem('skipFileNameBox', '1'); } catch { /* */ } });

  await page.goto(BASE); await sleep(700);
  if (await page.locator('input[type=password]').count()) {
    await page.fill('input[aria-label="Email"]', 'jack@wiredcio.com');
    await page.fill('input[type=password]', 'changeme');
    await page.click('button:has-text("Unlock")'); await sleep(1200);
  }

  // Scan the two leads, save them, and put them on a list.
  await page.locator('.side-nav-btn', { hasText: 'Main Scanner' }).first().click(); await sleep(500);
  await page.setInputFiles('input[type=file]', FILE);
  await page.waitForFunction(() => !!document.querySelector('.data-table tbody tr'), null, { timeout: 120000 });
  await page.locator('button[aria-label="Save to platform"]').first().click(); await sleep(1800);
  await page.selectOption('select[aria-label="Choose a list"]', '__new__'); await sleep(250);
  await page.fill('input[aria-label="New list name"]', 'Push test'); await sleep(250);
  await page.locator('[role="group"][aria-label="Add to list"] button').first().click(); await sleep(1500);

  await page.locator('.side-nav-btn', { hasText: 'Lists' }).first().click(); await sleep(900);
  const push = page.locator('button[aria-label*="names and notes to Apollo"]').first();
  ok('the push button is on the list', await push.count() === 1);
  await push.click(); await sleep(400);
  const panel = page.locator('[aria-label^="Push panel for "]').first();
  ok('the push panel opens', await panel.count() === 1);

  // Nothing may be written before the second click.
  ok('opening the panel writes nothing to Apollo',
    (await page.evaluate(() => window.__calls.filter(c => c.tool.endsWith('contacts_update')).length)) === 0);

  await panel.locator('button', { hasText: 'Check what would change' }).click();
  await page.waitForFunction(() => /would change/.test(document.body.innerText), null, { timeout: 60000 });
  ok('the preview only reads from Apollo',
    (await page.evaluate(() => window.__calls.filter(c => c.tool.endsWith('contacts_update')).length)) === 0);

  const text = await panel.innerText();
  ok('the broken name is listed', /Rocky Wall/.test(text), text.slice(0, 400));
  ok('  ...showing Apollo now vs ours', /Rocky, Wall/.test(text) && /whole name sat in First Name/.test(text));
  ok('the already-correct name is not offered as a name change',
    !/comma left|no last name|whole name sat/.test(text.split('Dana')[1] || ''));

  const rows = panel.locator('tbody tr');
  ok('both leads need their note replaced', await rows.count() === 2, String(await rows.count()));
  ok('  ...and it says what it replaces', /replaces:/.test(text));

  // Untick Dana: a row not ticked must never be written.
  await rows.filter({ hasText: 'Dana' }).first().locator('input[type=checkbox]').uncheck(); await sleep(200);
  await panel.locator('button', { hasText: /^2\. Push \d+ to Apollo$/ }).click();
  await page.waitForFunction(() => /updated/.test(document.body.innerText), null, { timeout: 60000 });

  const writes = await page.evaluate(() => window.__calls.filter(c => c.tool.endsWith('contacts_update')).map(c => c.input));
  ok('exactly one contact was updated', writes.length === 1, JSON.stringify(writes.map(w => w.id)));
  ok('  ...the ticked one', writes[0] && writes[0].id === '66e34b81740c50074e3d1bd4');
  ok('an unticked row is never written', !writes.some(w => w.id === '66e34b81740c50074e3d1bd5'));
  ok('the name is split correctly', writes[0].first_name === 'Rocky' && writes[0].last_name === 'Wall',
    JSON.stringify([writes[0].first_name, writes[0].last_name]));
  ok('label_names is NEVER sent', !('label_names' in writes[0]),
    'Apollo REPLACES a contact lists when it is present');
  ok('only id, names and the note field are sent',
    Object.keys(writes[0]).sort().join(',') === 'first_name,id,last_name,typed_custom_fields',
    Object.keys(writes[0]).join(','));
  ok('the scanned note replaces the old one',
    /Business Central/.test(String(writes[0].typed_custom_fields['68abe2198cb839001d7d67c3'])),
    String(writes[0].typed_custom_fields['68abe2198cb839001d7d67c3']).slice(0, 120));
  ok('the result is reported back', /1 updated/.test(await panel.innerText()));

  // A second push must not re-send what just went.
  const before = writes.length;
  const again = panel.locator('button', { hasText: /^2\. Push \d+ to Apollo$/ });
  ok('the pushed row is cleared so it cannot be sent twice',
    await again.isDisabled() || (await panel.innerText()).includes('Push 0 to Apollo'),
    await again.innerText().catch(() => ''));
  ok('  ...and nothing more was written',
    (await page.evaluate(() => window.__calls.filter(c => c.tool.endsWith('contacts_update')).length)) === before);

  ok('no page errors', errs.length === 0, errs.join(' | '));
  await b.close();
  console.log(`\n${pass} / ${pass + fail} checks passed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
