// The Documentation tab, driven in a real browser. Its numbers are read
// from the live rules, so this also catches a rule change that silently
// contradicts the docs.
const BASE = process.env.BASE || 'http://localhost:4173';
const { chromium } = require('playwright');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? (pass++, console.log('  PASS', n)) : (fail++, console.log('  FAIL', n, d)); };

(async () => {
  const b = await chromium.launch({ executablePath: (require('fs').existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' : undefined) });
  const page = await (await b.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|font|net::|googleapis|Failed to load/i.test(m.text())) errs.push('CONSOLE ' + m.text()); });

  await page.goto(BASE); await sleep(700);
  await page.fill('input[aria-label="Email"]', 'jack@wiredcio.com');
  await page.fill('input[type=password]', 'changeme');
  await page.click('button:has-text("Unlock")'); await sleep(1200);

  console.log('\n== entry point ==');
  // Re-pointed 2026-12-16: per Jack ("i need all leads main scanner and lists
  // thats it really") Documentation moved out of the sidebar footer and into
  // Settings. Same page, one hop away — the assertions below are unchanged in
  // what they check (it is reachable, it opens, its label is readable), only
  // where they look.
  await page.locator('.side-nav-btn', { hasText: 'Settings' }).first().click(); await sleep(400);
  const btn = page.locator('button[aria-label="Open Documentation"]');
  ok('a Documentation entry sits in Settings', await btn.count() === 1);
  ok('  it is named there, not just described',
     /^Documentation$/.test((await btn.locator('.settings-row-label').innerText()).trim()));
  const vis = await btn.evaluate((el) => {
    const cs = getComputedStyle(el.querySelector('.settings-row-label') || el);
    const bgEl = getComputedStyle(el);
    const parse = (c) => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
    const lum = (rgb) => { const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    let bgc = bgEl.backgroundColor;
    if (/rgba\(0, 0, 0, 0\)|transparent/.test(bgc)) bgc = getComputedStyle(document.body).backgroundColor;
    const bg = parse(bgc), fg = parse(cs.color);
    const L1 = lum(fg), L2 = lum(bg);
    return { ratio: (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05), bg: bgc, color: cs.color };
  });
  ok('  its label is readable (>= 4.5:1)', vis.ratio >= 4.5, `${vis.ratio.toFixed(2)}:1  fg ${vis.color} on bg ${vis.bg}`);
  await btn.click(); await sleep(600);
  ok('  it opens the Documentation page', /Documentation/.test(await page.locator('main h2').innerText()));

  console.log('\n== sections ==');
  const wanted = ['How the platform is put together', 'CSP Scanner', 'Custom Scanner September', 'Main Scanner', 'The CSV, column by column', 'Capacity and storage', 'Known limits'];
  for (const w of wanted) ok(`section: ${w}`, await page.locator(`button[aria-label^="Toggle ${w}"]`).count() === 1);

  console.log('\n== each scanner is documented in its own terms ==');
  const openSec = async (name) => { await page.locator(`button[aria-label^="Toggle ${name}"]`).click(); await sleep(350); return page.locator('main').innerText(); };

  // The side-by-side comparison opens by default. Per Jack: main targets
  // main lead sets, custom targets custom sets, CSP is renewals/licensing.
  {
    const t = await page.locator('main').innerText();
    ok('the side-by-side comparison is open first', /The three scanners side by side/.test(t) && /Targets/.test(t));
    ok('  Main targets the main lead data sets', /main lead data sets/i.test(t));
    ok('  Custom targets custom data sets', /Custom data sets/i.test(t));
    ok('  CSP targets renewals and licensing', /licensing renewals/i.test(t));
    ok('  every scanner states how it scores', (t.match(/0–100/g) || []).length >= 3);
  }  const csp = await openSec('CSP Scanner');
  // The docs list the header CANDIDATES the guesser matches on, which are
  // stored without the export's msp_ prefix.
  ok('CSP: names the header candidates it matches', /licensingprogramname/.test(csp) && /partneraccountidname/.test(csp) && /estimatedvalue/.test(csp), '');
  ok('CSP: explains the two-columns-one-hint rule that cost 6,500 phones', /address1_telephone1/.test(csp) && /telephone1/.test(csp));
  ok('CSP: states the score bands from the live rules', /High at 60\+/.test(csp) && /Medium at 25\+/.test(csp), (csp.match(/High at[^.]*/) || [''])[0]);
  ok('CSP: lists the six weighted factors', /Partner lane/.test(csp) && /Billing intent/.test(csp) && /Reachable/.test(csp));
  ok('CSP: explains the dead-language penalties by position', /newest seller entry/.test(csp) && /−35/.test(csp) && /−10/.test(csp));
  ok('CSP: explains the pinned lead', /asking for a partner, none assigned, and annual\s+new upfront/i.test(csp.replace(/\s+/g, ' ')), '');
  ok('CSP: explains the \u25c6 renewal pin and where it ranks',
     /\u25c6 renewal, open lane/.test(csp) && /no partner is on the record/.test(csp)
     && /Top of the table and of every download/.test(csp), '');
  // Matched on each row's "where it ranks" phrase, not on the badge text:
  // the \u2691 chip is also named further up the page, so an indexOf on the
  // badge alone finds that earlier mention instead of the table row.
  ok('CSP: states the pin order, renewals above the perfect lead',
     csp.indexOf('Top of the table and of every download') < csp.indexOf('Directly below the renewals')
     && csp.indexOf('Directly below the renewals') < csp.indexOf('Directly below those')
     && csp.includes('Top of the table and of every download'), '');
  ok('CSP: says the export has no renewal column, so dates come from the notes',
     /no renewal column/i.test(csp) && /read out of the seller notes/i.test(csp), '');
  ok('CSP: keeps a contract renewal apart from a seller forecast close',
     /forecast for their own pipeline/i.test(csp) && /renewed/.test(csp), '');
  ok('CSP: states the renewal bonus from the live constant', /bonus of up to 18 points/i.test(csp.replace(/\s+/g, ' ')), '');
  ok('CSP: says the export is eight columns, not nine', /8-column Apollo shape/.test(csp), (csp.match(/\d+-column Apollo shape/) || [''])[0]);
  // Per Jack: "change all the notes from current form to the main scanner
  // format" — the section documents the Main-format note, clause by clause.
  { const c = csp.replace(/\s+/g, ' ');
    ok('CSP: documents the Notes line in the Main Scanner format',
       /the notes line/i.test(csp) && /Main Scanner\u2019s format/.test(c) && /score and the band/i.test(c), '');
    ok('CSP: documents the renewal timeline and the forecast-close wording', /Timeline: renews/.test(c) && /Forecast close/.test(c), '');
    ok('CSP: the notes line documents the licence count and partner pain',
       /licence count/i.test(c) && /Pain with that partner/i.test(c), '');
    ok('CSP: documents direct vs partner and the ask', /Partner indicated/.test(c) && /No partner indicated/.test(c) && !/direct with Microsoft/i.test(c) /* 11/22 per Jack: never 'direct with Microsoft' */ && /Ask how they buy licensing today/.test(c), ''); }
  ok('CSP: says Product Area carries the priority', /Product Area carries the priority/.test(csp));
  ok('CSP: says there is no product line here', /no product line/i.test(csp));
  ok('CSP: documents which date it filters on', /createdon/.test(csp) && /forecast, not a receipt/.test(csp));

  const smc = await openSec('Custom Scanner September');
  // The Custom tab scores 0–100 now, so this asserts the opposite of what
  // it used to: it must describe BOTH the blob and the scoring model.
  ok('SMC: describes the propensity blob AND its 0–100 score', /propensity/i.test(smc) && /0–100/.test(smc));
  ok('SMC: states its priority bands and its weights', /High at 60/.test(smc) && /Prioritization index/i.test(smc));
  ok('SMC: explains why Fit is not scored twice', /same signal as the stage/i.test(smc));
  ok('SMC: explains the campaign-title rule', /webinar invite list is not buying intent/i.test(smc));

  const main = await openSec('Main Scanner');
  ok('Main: documents the ten-column shape', /Last Name/.test(main));

  const csv = await openSec('The CSV, column by column');
  ok('CSV: warns about columns blank in every row', /Apollo hides those on import/.test(csv));
  ok('CSV: states the CSP export is eight columns, Title and Employees absent',
     /not written at all/.test(csv) && /not in the source/.test(csv), csv.slice(0, 200));
  ok('CSV: gives the CSP spreadsheet letters, Notes last',
     /Company Name is D/.test(csv) && /G and H/.test(csv), csv.slice(0, 200));
  ok('CSV: documents the Company Name recovery chain',
     /Company Name is recovered/.test(csv) && /email domain/.test(csv), csv.slice(0, 200));
  ok('CSV: documents the mangled-phone rule', /5\.25549E\+11/.test(csv));

  const cap = await openSec('Capacity and storage');
  ok('Capacity: gives measured numbers', /9,265/.test(cap) && /2\.3 s/.test(cap));
  ok('Capacity: says what is stored and what is not', /never the\s+rows/.test(cap.replace(/\s+/g, ' ')) || /never the rows/.test(cap.replace(/\s+/g, ' ')));

  const lim = await openSec('Known limits');
  ok('Limits: admits the wants-a-partner over-fire', /over-fires/i.test(lim));
  ok('Limits: says Title and employee count are not exported by CSP', /Title and employee count are not exported/i.test(lim));

  /* ── the six sections added 2026-12-22 ("add rules and a documentation
        tab fully built here"). Each one is checked for the LIVE constant it
        renders, not for prose, so a rule change that contradicts the page
        fails here rather than going unnoticed. ── */
  console.log('\n== rules ==');
  const rules = await openSec('The rules');
  ok('Rules: names all four bands', ['High priority', 'Medium priority', 'Low priority', 'Bad Leads'].every((b) => rules.includes(b)), rules.slice(0, 200));
  ok('Rules: states the live qualify threshold, read from the code', /sits at 10 seats/.test(rules.replace(/\s+/g, ' ')), rules.slice(0, 900));
  // The page said "a seat count under the threshold is Low" until 12/22,
  // and the engine disagrees: 9 clears. docs-rules pins the real boundary;
  // this pins that the page no longer claims the wrong one.
  ok('  ...and does NOT confuse it with the Low-priority floor', /not<\/b> the floor|is not the floor/.test(rules.replace(/\s+/g, ' ')) || /do not read the two as the same rule/.test(rules.replace(/\s+/g, ' ')), rules.slice(0, 900));
  ok('  ...and states the real small-ask boundary', /Five seats clears/.test(rules), rules.slice(0, 600));
  ok('Rules: lists every route into High priority',
     /Names a Dynamics product/.test(rules) && /Asks for a partner/.test(rules) && /Is on Google/.test(rules));
  ok('Rules: lists the four live Bad Lead reasons',
     ['Purchase already made', 'One-person company or under 5', 'Competitor / IT services company', 'Vendor or known partner'].every((r) => rules.includes(r)), rules.slice(0, 600));
  ok('  ...and the one about saying no', /Not interested \/ explicit rejection/.test(rules));
  ok('Rules: says a small seat count is Low, NOT a Bad Lead',
     /never disqualifies it\. These are Low priority/.test(rules.replace(/\s+/g, ' ')), rules.slice(0, 600));
  ok('Rules: names the retired reasons that no longer fire',
     /no longer disqualify anything/.test(rules) && /Personal email domain/.test(rules));
  ok('Rules: says a hand grade wins over the scanner', /wins over the scanner/.test(rules));

  console.log('\n== product lines ==');
  const lines = await openSec('Product lines and the view tabs');
  ok('Lines: names the three live lines',
     ['Dynamics 365', 'Power Platform', 'M365 / Azure'].every((l) => lines.includes(l)), lines.slice(0, 300));
  ok('Lines: lists the Dynamics tabs from the live set',
     /Business Central/.test(lines) && /Sales/.test(lines) && /Everything else/.test(lines));
  ok('Lines: lists the four M365 tabs from the live set',
     ['Azure & migrations', 'Licensing', 'Copilot', 'Security'].every((t) => lines.includes(t)), lines.slice(0, 600));
  ok('Lines: says a view tab never changes the download', /filter and nothing more/.test(lines));
  ok('Lines: explains why Licensing is read last', /swallow/.test(lines));

  console.log('\n== the note ==');
  const note = await openSec('The scanned note');
  ok('Note: says it is written, never quoted', /written by the engine, never lifted/.test(note.replace(/\s+/g, ' ')), note.slice(0, 300));
  ok('Note: states the live rule-set version', /2026-12-\d\d|2026-11-\d\d/.test(note), note.slice(0, 600));
  ok('Note: lists what never appears in it', /An email address, a phone number, a URL/.test(note));
  ok('Note: explains the previous-note line', /previous note/i.test(note));
  ok('Note: says a list keeps its own frozen copy', /frozen when the lead was added/.test(note.replace(/\s+/g, ' ')));

  console.log('\n== all leads ==');
  const al = await openSec('All leads');
  ok('All leads: states the dedupe rule', /same email, or the same full name at the same company/.test(al.replace(/\s+/g, ' ')), al.slice(0, 300));
  ok('All leads: documents the period strip and Count by', /Count by/.test(al));
  ok('All leads: says the raw note is locked behind its own PIN', /behind its own PIN/.test(al));
  ok('  ...and that keyword search reads it without showing it',
     /reads it and shows only which leads matched/.test(al.replace(/\s+/g, ' ')), al.slice(0, 400));

  console.log('\n== lists ==');
  const li = await openSec('Lists');
  ok('Lists: says a row is a snapshot', /snapshot taken when the lead was added/.test(li.replace(/\s+/g, ' ')), li.slice(0, 300));
  ok('Lists: names the live month-list product lines, not a retyped pair',
     /Dynamics 365 and M365 \/ Azure/.test(li), li.slice(0, 500));
  ok('Lists: states the live earliest period', /Apr 2026 onwards/.test(li), li.slice(0, 500));
  ok('Lists: says the delete never touches a list of his', /never touches one of yours/.test(li));
  ok('Lists: documents the sent guard', /another list already sent/.test(li));

  console.log('\n== apollo ==');
  const ap = await openSec('Apollo, and what this platform will not do');
  ok('Apollo: states the read-only default', /refuses any Apollo call which creates, updates/.test(ap.replace(/\s+/g, ' ')), ap.slice(0, 300));
  ok('Apollo: says the refusal happens before the call leaves the page', /before the call leaves the page/.test(ap));
  ok('Apollo: counts the five writes and names where they live',
     /Five writes exist/.test(ap) && /Sequence Scanner/.test(ap) && /Lists/.test(ap), ap.slice(0, 500));
  ok('Apollo: says nothing runs on its own', /no background write, no timer/.test(ap));
  ok('Apollo: states the live enrichment batch cap and credit budget',
     /25 companies a click/.test(ap) && /default 500/.test(ap), ap.slice(0, 900));
  ok('Apollo: says only enrichment spends credits', /Only company enrichment spends credits/.test(ap));

  ok('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${pass + fail} checks passed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
