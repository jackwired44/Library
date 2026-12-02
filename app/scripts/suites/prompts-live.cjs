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
  await page.locator('aside button:has-text("Prompts")').first().click(); await sleep(500);

  ok('prompts tab opens', await page.locator('h2:has-text("Prompts")').count() === 1);

  // --- a file per sequence, built from the prompts already on file --------
  const seedSrc = require('fs').readFileSync(require('path').join(__dirname, '../../src/lib/emailPromptSeeds.ts'), 'utf8');
  const seeds = JSON.parse(seedSrc.slice(seedSrc.indexOf('= [', seedSrc.indexOf('PROMPT_SEEDS: PromptSeed')) + 2, seedSrc.lastIndexOf(']') + 1));
  const seqs = [...new Set(seeds.map(s => s.sequence))];
  ok('there are prompts on file to build files from', seeds.length >= 14, String(seeds.length));
  let found = 0;
  for (const s of seqs) if (await page.locator(`button[aria-expanded] .strong:text-is("${s}")`).count()) found++;
  ok('one file per sequence, every sequence present', found === seqs.length, `${found} of ${seqs.length}`);

  // --- open one and read it ------------------------------------------------
  const target = 'Jacks Dynamics Sequence';
  await page.locator('button[aria-expanded]', { has: page.locator(`.strong:text-is("${target}")`) }).first().click();
  await sleep(300);
  const card = page.locator('.panel', { has: page.locator(`.strong:text-is("${target}")`) }).first();
  const cardText = await card.innerText();
  ok('the file shows what is live in Apollo', /ACTIVE IN APOLLO/i.test(cardText), cardText.slice(0, 200));
  ok('  ...what has been used before', /USED BEFORE/i.test(cardText));
  ok('  ...and drafts', /DRAFTS/i.test(cardText));
  const nSeq = new Set(seeds.filter(s => s.sequence === target).map(s => s.step)).size;
  ok('every prompt on file for that sequence is listed', new RegExp(`${nSeq} live in Apollo`).test(cardText), cardText.slice(0, 160));

  // "for how long": a prompt recorded earlier reads as a run, not a blank.
  ok('each live prompt says how long it has been running', /since \w{3} \d+ · \d+ days?/.test(cardText) || /since \w{3} \d+ · under a day/.test(cardText), cardText.slice(0, 400));

  // --- word for word -------------------------------------------------------
  const step5 = seeds.find(s => s.title === 'Jacks Dynamics Sequence · Step 5');
  await card.locator('[data-step="Step 5 auto email"][data-state="live"]').first().click(); await sleep(250);
  const opened = await card.innerText();
  ok('the prompt is still word for word what Apollo had', opened.includes(step5.userPrompt.split('\n')[0].trim()), step5.userPrompt.slice(0, 60));
  ok('  ...and the system prompt is kept apart from the user prompt', /System prompt/.test(opened) && /User prompt/.test(opened));
  ok('  ...with the dates it ran', /Live since \w{3} \d+, \d{4}/.test(opened), (opened.match(/Live since[^\n]*/) || [''])[0]);

  // --- a draft: local only -------------------------------------------------
  await page.click('button:has-text("+ New draft")');
  let d = page.locator('[role=dialog]');
  await d.locator('input[aria-label="Name"]').fill('BC first touch v2');
  await d.locator('select[aria-label="Product area"]').selectOption('Dynamics 365');
  await d.locator('input[aria-label="Sequence"]').fill(target);
  await d.locator('input[aria-label="Step"]').fill('Step 2 auto email, variant A');
  await d.locator('input[aria-label="Subject"]').fill('quick question on business central');
  await d.locator('textarea[aria-label="User prompt"]').fill('Write a short email about {{account.name}}.');
  await d.locator('button:has-text("Save")').click(); await sleep(400);

  const card2 = page.locator('.panel', { has: page.locator(`.strong:text-is("${target}")`) }).first();
  const withDraft = await card2.innerText();
  ok('a draft is saved into its sequence file', withDraft.includes('BC first touch v2') || withDraft.includes('quick question on business central'), withDraft.slice(0, 300));
  ok('  ...counted as a draft, not as live in Apollo', /1 draft/.test(withDraft), (withDraft.match(/\d+ live in Apollo[^\n]*/) || [''])[0]);
  ok('  ...and it does not change what is live', new RegExp(`${nSeq} live in Apollo`).test(withDraft));

  // --- survives a reload ---------------------------------------------------
  await page.reload(); await sleep(900);
  await page.locator('aside button:has-text("Prompts")').first().click(); await sleep(500);
  await page.locator('button[aria-expanded]', { has: page.locator(`.strong:text-is("${target}")`) }).first().click(); await sleep(300);
  const afterReload = await page.locator('.panel', { has: page.locator(`.strong:text-is("${target}")`) }).first().innerText();
  ok('the draft is still there after a reload', /1 draft/.test(afterReload), afterReload.slice(0, 200));
  ok('  ...and so is everything from Apollo', new RegExp(`${nSeq} live in Apollo`).test(afterReload));

  // --- THE RULE: nothing here writes to Apollo -----------------------------
  const body = await page.locator('main').innerText();
  ok('the page says it only ever reads Apollo', /nothing here is ever written back to apollo/i.test(body.replace(/\s+/g, ' ')),
    JSON.stringify((body.match(/Reads Apollo[^]{0,80}/) || ['(not found)'])[0]));
  const buttons = await page.locator('main button').allInnerTexts();
  ok('there is no control that pushes a prompt to Apollo',
    !buttons.some(t => /push|send to apollo|update apollo|save to apollo/i.test(t)), buttons.filter(t => /apollo/i.test(t)).join(' | '));
  ok('  ...the only Apollo control reads from it', buttons.some(t => /Sync from Apollo/i.test(t)));

  // Outside the published artifact there is no connector. It must say so
  // rather than appear to have synced.
  await page.click('button:has-text("Sync from Apollo")'); await sleep(1200);
  const afterSync = await page.locator('main').innerText();
  ok('without Apollo it reports honestly instead of faking a sync',
    /Could not read Apollo/i.test(afterSync), afterSync.slice(0, 300));
  ok('  ...and nothing on file was changed', new RegExp(`${nSeq} live in Apollo`).test(afterSync));

  // --- delete --------------------------------------------------------------
  await page.locator('.panel', { has: page.locator(`.strong:text-is("${target}")`) }).first()
    .locator('[data-state="draft"]').first().click(); await sleep(250);
  await page.locator('button[aria-label^="Delete BC first touch"]').first().click(); await sleep(500);
  const afterDelete = await page.locator('.panel', { has: page.locator(`.strong:text-is("${target}")`) }).first().innerText();
  ok('a draft can be deleted', !/BC first touch v2/.test(afterDelete));
  ok('  ...without touching what came from Apollo', new RegExp(`${nSeq} live in Apollo`).test(afterDelete));

  ok('no page errors', errs.length === 0, errs.join(' | '));
  await b.close();
  console.log(`\nprompts-live: ${pass} / ${pass + fail}`);
  process.exit(fail ? 1 : 0);
})();
