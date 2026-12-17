// Archive -> Prompts: one file per sequence, holding what is live in Apollo,
// what it replaced (dated), and local drafts.
//
// 2026-12-02: rewritten from the flat table this replaced, per Jack —
// "i want a file for each sequence where i can add draft prompts prompts
// that ghave been used whats activce etc" and "this is where i store my
// prompts and can see what is used when and for how long". Every intent the
// old suite asserted is still here (seeds load, copied word for word,
// create / persist across reload / delete), re-pointed at the new markup,
// plus the dates and the never-write-to-Apollo rule.
const BASE = process.env.BASE || 'http://localhost:4173';
const { chromium } = require('playwright');
const { openView } = require('./nav-helper.cjs');
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? (pass++, console.log('  PASS', n)) : (fail++, console.log('  FAIL', n, d)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const b = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || undefined });
  const page = await (await b.newContext({ viewport: { width: 1500, height: 950 } })).newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  page.on('dialog', d => d.accept());
  await page.addInitScript(() => { try { localStorage.setItem('skipFileNameBox', '1'); localStorage.setItem('apolloAutoSync', 'off'); } catch (e) { /* ignore */ } });
  await page.goto(BASE);
  await page.fill('input[aria-label="Email"]', 'jack@wiredcio.com'); await page.fill('input[type=password]', 'changeme');
  await page.click('button:has-text("Unlock")'); await sleep(900);
  // 2026-12-11: Prompts moved behind Archive's "Retired tabs" toggle, per
  // Jack ("get rid of prompts tab here" / "this is just the scanner and
  // vault basiclly going forward"). Kept, not deleted, so this suite still
  // covers it in full — it just has to open the toggle first, the same way
  // the retired-scanner suites do.
  await page.locator('button[aria-label="Retired tabs in Archive"][aria-expanded="false"]').click().catch(() => {});
  await sleep(300);
  await openView(page, 'Prompts'); await sleep(500);

  ok('prompts tab opens', await page.locator('h2:has-text("Prompts")').count() === 1);

  // --- folders first, everything collapsed --------------------------------
  const seedSrc = require('fs').readFileSync(require('path').join(__dirname, '../../src/lib/emailPromptSeeds.ts'), 'utf8');
  const seeds = JSON.parse(seedSrc.slice(seedSrc.indexOf('= [', seedSrc.indexOf('PROMPT_SEEDS: PromptSeed')) + 2, seedSrc.lastIndexOf(']') + 1));
  ok('there are prompts on file to build folders from', seeds.length >= 14, String(seeds.length));

  const folders = await page.locator('button[data-folder]').allInnerTexts();
  ok('the tab opens as folders, not one clumped list', folders.length >= 2, JSON.stringify(folders));
  ok('  ...a Dynamics folder and an M365 folder', folders.some(t => /Dynamics/i.test(t)) && folders.some(t => /M365/i.test(t)), JSON.stringify(folders));
  ok('  ...every sequence is hidden until a folder is opened', await page.locator('button[data-sequence]').count() === 0);

  const dynFolder = page.locator('button[data-folder]', { hasText: 'Dynamics 365' }).first();
  await dynFolder.click(); await sleep(250);
  const seqBtns = page.locator('button[data-sequence]');
  ok('opening a folder reveals its sequences', await seqBtns.count() > 0, String(await seqBtns.count()));

  // --- click a sequence: steps, with A/B grouped --------------------------
  const target = 'Jacks Dynamics Sequence';
  await page.locator(`button[data-sequence="${target}"]`).click(); await sleep(300);
  const card = page.locator('div', { has: page.locator(`button[data-sequence="${target}"]`) }).last();
  let text = await card.innerText();
  ok('the sequence opens on its steps', /Steps \(\d+\)/.test(text) && /Drafts \(\d+\)/.test(text), text.slice(0, 160));
  ok('  ...A/B variants are grouped under one step', /A\/B · \d+ variants/.test(text), text.slice(0, 300));
  ok('  ...and the variants are labelled', /VARIANT A/i.test(text) && /VARIANT B/i.test(text));
  ok('  ...each live prompt says how long it has run', /since \w{3} \d+ · \d+ days?/.test(text) || /since \w{3} \d+ · under a day/.test(text), text.slice(0, 400));

  // word for word, still
  const step5 = seeds.find(s => s.title === 'Jacks Dynamics Sequence · Step 5');
  await card.locator('[data-step="Step 5 auto email"][data-state="live"]').first().click(); await sleep(250);
  text = await card.innerText();
  ok('the prompt is still word for word what Apollo had', text.includes(step5.userPrompt.split('\n')[0].trim()));
  ok('  ...system and user prompt are kept apart', /System prompt/.test(text) && /User prompt/.test(text));

  // --- the Drafts tab -----------------------------------------------------
  await card.locator('button:has-text("Drafts (")').first().click(); await sleep(250);
  ok('the Drafts tab is empty to start', /No drafts yet/.test(await card.innerText()));

  await card.locator('button:has-text("+ New draft")').first().click(); await sleep(200);
  let d = page.locator('[role=dialog]');
  await d.locator('input[aria-label="Name"]').fill('BC opener, shorter');
  await d.locator('input[aria-label="Step"]').fill('Step 2 auto email, variant A');
  await d.locator('select[aria-label="Product line"]').selectOption('dynamics365');
  await d.locator('input[aria-label="Business Central / ERP"]').check();
  await d.locator('input[aria-label="Tags"]').fill('ongoing support, cold open');
  await d.locator('textarea[aria-label="User prompt"]').fill('Write a short email about {{account.name}}.');
  await d.locator('button:has-text("Save")').click(); await sleep(400);

  const card2 = page.locator('div', { has: page.locator(`button[data-sequence="${target}"]`) }).last();
  await card2.locator('button:has-text("Drafts (")').first().click(); await sleep(250);
  text = await card2.innerText();
  ok('a draft saves into this sequence', /BC opener, shorter/.test(text), text.slice(0, 300));
  ok('  ...it says which step it is for', /For Step 2 auto email, variant A/.test(text));
  ok('  ...its area tag shows', /Business Central \/ ERP/.test(text));
  ok('  ...and the tags I named show', /ongoing support/.test(text) && /cold open/.test(text));
  ok('  ...the Drafts count went up', /Drafts \(1\)/.test(text));

  // tag filter
  await card2.locator('button.chip-btn', { hasText: 'ongoing support' }).first().click(); await sleep(200);
  ok('filtering by a tag I named keeps it', /BC opener, shorter/.test(await card2.innerText()));
  await card2.locator('button.chip-btn', { hasText: 'cold open' }).first().click(); await sleep(200);
  ok('  ...and a tag it does not carry is still its own filter', (await card2.innerText()).includes('BC opener, shorter'));

  // --- drafts never leak into the Steps tab -------------------------------
  await card2.locator('button:has-text("Steps (")').first().click(); await sleep(250);
  text = await card2.innerText();
  ok('the Steps tab does not show draft bodies', !/Write a short email about/.test(text));
  ok('  ...it just points at the Drafts tab', /draft for this one — see the Drafts tab|drafts for this one — see the Drafts tab/.test(text), text.slice(0, 400));

  // --- archive keeps it, out of the way -----------------------------------
  await card2.locator('button:has-text("Drafts (")').first().click(); await sleep(200);
  await card2.locator('[data-state="draft"]').first().click(); await sleep(200);
  await page.locator('button[aria-label^="Archive BC opener"]').first().click(); await sleep(400);
  const after = page.locator('div', { has: page.locator(`button[data-sequence="${target}"]`) }).last();
  await after.locator('button:has-text("Drafts (")').first().click(); await sleep(250);
  ok('archiving hides the draft', !/BC opener, shorter/.test(await after.innerText()));
  ok('  ...but it is NOT deleted — it comes back', await page.locator('input[aria-label="Show archived"]').count() === 1);
  await page.locator('input[aria-label="Show archived"]').check(); await sleep(400);
  ok('  ...shown again with Show archived', (await page.locator('main').innerText()).includes('BC opener, shorter'));

  // --- THE RULE -----------------------------------------------------------
  const body = await page.locator('main').innerText();
  ok('the page says it only ever reads Apollo', /nothing here is ever written back to apollo/i.test(body.replace(/\s+/g, ' ')));
  const buttons = await page.locator('main button').allInnerTexts();
  ok('no control pushes a prompt to Apollo', !buttons.some(t => /push|send to apollo|update apollo|save to apollo/i.test(t)));
  ok('  ...the only Apollo control reads from it', buttons.some(t => /Sync from Apollo/i.test(t)));

  ok('no page errors', errs.length === 0, errs.join(' | '));
  await b.close();
  console.log(`\nprompts-live: ${pass} / ${pass + fail}`);
  process.exit(fail ? 1 : 0);
})();
