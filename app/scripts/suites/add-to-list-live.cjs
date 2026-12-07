// All leads → Add a bunch of leads to a list.
//
// Per Jack 2026-12-07: "i want to be able to add a bunch of leads to a list
// basically that is all". The control was already there and working, but with
// the dropdown on "+ New list..." and no name typed the button sits DISABLED
// with nothing on screen saying why, so it reads as dead. These checks pin the
// whole path AND the explanation.
const { chromium } = require('playwright');
const os=require('os'), fs=require('fs'), path=require('path');
const q=v=>`"${String(v).replace(/"/g,'""')}"`;
const FILE=path.join(os.tmpdir(),'addlist2.csv');
fs.writeFileSync(FILE,[['Company','Full Name','Title','Email','msp_primaryproductcodename','Comments'].join(','),
 ...[['Acme Mfg','Dana Reed','IT Dir','dana@acmemfg.com','Dynamics 365','Customer wants to evaluate Dynamics 365 Business Central for 40 users and asked for pricing.'],
     ['Borel Health','Sam Price','CIO','sam@borelhealth.com','Microsoft 365','Looking for a Microsoft partner to help with Microsoft 365 licensing and setup, 30 users.']]
 .map(r=>r.map(q).join(','))].join('\n'));
let pass=0,fail=0; const ok=(n,c,d='')=>{c?(pass++,console.log('  ok   '+n)):(fail++,console.log(`  FAIL ${n}${d?' — '+d:''}`));};
(async()=>{
 const b=await chromium.launch(); const p=await (await b.newContext({viewport:{width:1600,height:950}})).newPage();
 const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.setDefaultTimeout(60000);
 await p.addInitScript(()=>{try{localStorage.setItem('apolloAutoSync','off');localStorage.setItem('skipFileNameBox','1');}catch{}});
 await p.goto('http://localhost:4173'); await p.waitForTimeout(800);
 if(await p.locator('input[type=password]').count()){
   await p.fill('input[aria-label="Email"]','jack@wiredcio.com');
   await p.fill('input[type=password]','changeme');
   await p.click('button:has-text("Unlock")'); await p.waitForTimeout(1200);
 }
 await p.locator('.side-nav-btn',{hasText:'Main Scanner'}).first().click(); await p.waitForTimeout(500);
 await p.setInputFiles('input[type=file]',FILE);
 await p.waitForFunction(()=>!!document.querySelector('.data-table tbody tr'),null,{timeout:60000});
 await p.locator('button[aria-label="Save to platform"]').first().click(); await p.waitForTimeout(2500);
 await p.locator('.side-nav-btn',{hasText:'All leads'}).first().click(); await p.waitForTimeout(1500);
 const t=p.locator('.seg-btn',{hasText:'Leads'}).first(); if(await t.count()){await t.click(); await p.waitForTimeout(900);}

 const btn=p.locator('button').filter({hasText:/^Add [\d,]+ to list$/}).first();
 const hint=p.locator('[aria-label="List name needed"]');
 const nameBox=p.locator('input[aria-label="New list name"]');

 ok('the Add-to-list control is on screen', await p.locator('select[aria-label="Add to list"]').count()===1);
 ok('the name box is on screen', await nameBox.count()===1, String(await nameBox.count()));
 ok('the button starts disabled (unnamed new list)', await btn.isDisabled());
 ok('the hint says why', await hint.count()===1 && /name it/i.test(await hint.innerText()),
    await hint.count()? await hint.innerText() : '(no hint)');
 ok('the button explains itself on hover', /Name the new list first/i.test(await btn.getAttribute('title')||''),
    await btn.getAttribute('title')||'(none)');

 await nameBox.fill('Dec test'); await p.waitForTimeout(300);
 ok('typing a name enables it', !(await btn.isDisabled()));
 ok('the hint goes away once named', await hint.count()===0);
 await btn.click(); await p.waitForTimeout(1200);
 const n=p.locator('[aria-label="List notice"]');
 ok('the leads land on the list', await n.count()===1 && /Added 2 to "Dec test"/.test(await n.innerText()),
    await n.count()? await n.innerText() : '(none)');
 ok('no page errors', errs.length===0, errs.join(' | '));
 await b.close();
 console.log(`\n${pass} / ${pass+fail} checks passed`);
 process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
