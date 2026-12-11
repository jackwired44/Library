// "Have we already spoken with this person or their company?" in the real
// browser, against real IndexedDB.
//
// Per Jack 2026-12-11: "i just want to be able to note when i upload leads if
// we have already spoken with the person or their company before adding the
// lead again to a sequence", and "still keep it as strong but make it known
// where it stands".
//
// The two checks that matter most: a lead that HAS been spoken to keeps its
// Strong Signal grade and still downloads (the whole point of "keep it as
// strong"), and a source that could not be reached is reported rather than
// quietly reading as cold.
const { chromium } = require('playwright');
const os=require('os'), fs=require('fs'), path=require('path');
const q=v=>`"${String(v).replace(/"/g,'""')}"`;
const FILE=path.join(os.tmpdir(),'standing.csv');
fs.writeFileSync(FILE,[['Company','Full Name','Title','Email','msp_primaryproductcodename','Comments'].join(','),
 ...[['Baylab','Justin Lee','COO','justin@baylab.com','Dynamics 365','Customer wants to evaluate Dynamics 365 Business Central for 40 users and asked for pricing.'],
     ['Acme Mfg','Dana Reed','IT Dir','dana@acmemfg.com','Dynamics 365','Customer wants Dynamics 365 Business Central for 25 users and asked for a demo.'],
     ['Borel Health','Sam Price','CIO','sam@borelhealth.com','Microsoft 365','Looking for a Microsoft partner to help with Microsoft 365 licensing and setup, 30 users.']]
 .map(r=>r.map(q).join(','))].join('\n'));
let pass=0,fail=0; const ok=(n,c,d='')=>{c?(pass++,console.log('  ok   '+n)):(fail++,console.log(`  FAIL ${n}${d?' — '+d:''}`));};
(async()=>{
 const b=await chromium.launch(); const p=await (await b.newContext({viewport:{width:1600,height:950}})).newPage();
 const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.setDefaultTimeout(60000);
 await p.addInitScript(()=>{try{localStorage.setItem('apolloAutoSync','off');localStorage.setItem('skipFileNameBox','1');localStorage.setItem('allLeadsHiddenParts2','[]');}catch{}});
 await p.goto('http://localhost:4173'); await p.waitForTimeout(800);
 if(await p.locator('input[type=password]').count()){
   await p.fill('input[aria-label="Email"]','jack@wiredcio.com');
   await p.fill('input[type=password]','changeme');
   await p.click('button:has-text("Unlock")'); await p.waitForTimeout(1200);
 }
 await p.locator('.side-nav-btn',{hasText:'Main Scanner'}).first().click(); await p.waitForTimeout(500);
 await p.setInputFiles('input[type=file]',FILE);
 await p.waitForFunction(()=>!!document.querySelector('.data-table tbody tr'),null,{timeout:60000});
 await p.locator('button[aria-label="Save to platform"]').first().click(); await p.waitForTimeout(3000);

 // ---- at upload, the strip reports the check honestly -------------------
 const strip=p.locator('[aria-label="Spoken before check"]');
 const stripText=await strip.count()? await strip.innerText():'';
 ok('the upload strip mentions the prior-contact check', /spoken to before|spoken before|Checking whether/i.test(stripText), stripText.slice(0,220));
 ok('outside the artifact viewer it names the sources it could not reach',
    /Not checked:/i.test(stripText) && /Echo|Outlook|Switchboard|PSA/i.test(stripText), stripText.slice(0,260));
 ok('and it never claims the leads are cold when nothing answered',
    !/has been spoken to before/i.test(stripText) || /Not checked:/i.test(stripText));

 await p.locator('.side-nav-btn',{hasText:'All leads'}).first().click(); await p.waitForTimeout(1500);
 const tab=p.locator('.seg-btn',{hasText:'Leads'}).first(); if(await tab.count()){await tab.click(); await p.waitForTimeout(900);}

 // ---- the column and the filter exist -----------------------------------
 ok('All leads has a Spoken before column', await p.locator('th[data-col="spoken"]').count()===1);
 const head=await p.locator('th[data-col="spoken"]').getAttribute('title')||'';
 ok('the column says it never changes the grade', /never changes the grade/i.test(head), head.slice(0,160));
 ok('it names the sources it reads', /Echo/.test(head)&&/Outlook/.test(head)&&/Switchboard/.test(head)&&/PSA/.test(head));
 const filt=p.locator('select[aria-label="Spoken before"]');
 ok('there is a Spoken before filter', await filt.count()===1);
 const opts=await filt.locator('option').allInnerTexts();
 ok('the filter offers every level plus not-checked',
    opts.some(o=>/Spoken with this person/i.test(o)) && opts.some(o=>/Spoken with their company/i.test(o)) && opts.some(o=>/Not checked/i.test(o)),
    opts.join(' | '));
 ok('unchecked leads read as "—", never as "no contact"',
    (await p.locator('td[data-col="spoken"]').first().innerText()).trim()==='—');

 // ---- the check button --------------------------------------------------
 const more=p.locator('button[aria-label="More actions"]');
 if(await more.count()) { await more.first().click(); await p.waitForTimeout(600); }
 const bar=p.locator('button').filter({hasText:/Check [\d,]+ leads?/}).first();
 ok('the actions bar offers the check', await bar.count()===1);
 const t=await bar.getAttribute('title')||'';
 ok('the button promises read-only and no credits', /[Rr]ead-only/.test(t)&&/no credits/i.test(t), t.slice(0,140));
 ok('and promises it changes no grade or download', /never changes a grade or a download/i.test(t), t.slice(0,200));

 // ---- a lead that HAS been spoken to still keeps its grade --------------
 // Planted straight into IndexedDB, because reaching a real connector is
 // only possible inside the artifact viewer.
 const before=await p.evaluate(async()=>{
   const db=await new Promise((res,rej)=>{const r=indexedDB.open('wiredCioUnifiedLeadScannerLibrary_v1');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
   const all=await new Promise((res,rej)=>{const r=db.transaction('leads').objectStore('leads').getAll();r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
   const l=all.find(x=>/baylab/i.test(x.company||''));
   return l?{key:l.key,tier:l.tier,line:l.productArea}:null;
 });
 ok('the Baylab lead was stored', !!before, JSON.stringify(before));
 ok('the scanner gave it a grade', !!(before&&before.tier), String(before&&before.tier));

 await p.evaluate(async(key)=>{
   const db=await new Promise((res,rej)=>{const r=indexedDB.open('wiredCioUnifiedLeadScannerLibrary_v1');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
   const tx=db.transaction('leads','readwrite'); const st=tx.objectStore('leads');
   const l=await new Promise((res,rej)=>{const r=st.get(key);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
   l.standing={level:'person',at:new Date().toISOString(),checked:['echo','switchboard'],
     hits:[{source:'echo',level:'person',what:'Demo/Q&A, led by Armin Ghazi',when:'2026-12-09',url:'https://echo.wiredcio.com/m/x'}]};
   st.put(l); await new Promise(r=>{tx.oncomplete=r;});
 },before.key);
 await p.reload(); await p.waitForTimeout(2500);
 if(await p.locator('input[type=password]').count()){
   await p.fill('input[aria-label="Email"]','jack@wiredcio.com');
   await p.fill('input[type=password]','changeme');
   await p.click('button:has-text("Unlock")'); await p.waitForTimeout(1500);
 }
 await p.locator('.side-nav-btn',{hasText:'All leads'}).first().click(); await p.waitForTimeout(1800);
 const tab2=p.locator('.seg-btn',{hasText:'Leads'}).first(); if(await tab2.count()){await tab2.click(); await p.waitForTimeout(900);}

 const row=p.locator('tbody tr').filter({hasText:'Baylab'}).first();
 const cell=row.locator('td[data-col="spoken"]');
 ok('the badge shows on the spoken-to lead', /Spoken with/i.test(await cell.innerText()), await cell.innerText());
 ok('the badge quotes the evidence on hover', /Demo\/Q&A, led by Armin Ghazi/.test(await cell.getAttribute('title')||''), await cell.getAttribute('title')||'');
 ok('the badge links back to the meeting', await cell.locator('a[href*="echo.wiredcio.com"]').count()===1);

 // THE point of the whole feature: it is a note, not a demotion.
 // THE invariant: noting that we have spoken to them changes NOTHING about
 // how the scanner graded the lead.
 const after=await p.evaluate(async(k)=>{
      const db=await new Promise((res)=>{const r=indexedDB.open('wiredCioUnifiedLeadScannerLibrary_v1');r.onsuccess=()=>res(r.result);});
      const l=await new Promise((res)=>{const r=db.transaction('leads').objectStore('leads').get(k);r.onsuccess=()=>res(r.result);});
      return {tier:l.tier,line:l.productArea};
    },before.key);
 ok('the grade is EXACTLY what the scanner gave it', after.tier===before.tier, `${before.tier} -> ${after.tier}`);
 ok('and its product line is untouched', after.line===before.line, `${before.line} -> ${after.line}`);

 // ---- the filter actually narrows --------------------------------------
 const f=p.locator('select[aria-label="Spoken before"]');
 const personOpt=await f.locator('option').filter({hasText:/Spoken with this person/}).first().getAttribute('value');
 await f.selectOption(personOpt); await p.waitForTimeout(900);
 const rows=await p.locator('tbody tr').count();
 ok('filtering to "spoken with this person" leaves just that lead', rows===1, String(rows));
 ok('a chip says the filter is on', await p.locator('.chip',{hasText:/Spoken with this person/}).count()>0);
 await f.selectOption('unchecked'); await p.waitForTimeout(900);
 // The upload sweep could reach no connector here, so those two were never
 // really checked — they must read as Not checked, not as "no contact".
 ok('"Not checked" shows the two no source could answer for', await p.locator('tbody tr').count()===2, String(await p.locator('tbody tr').count()));
 await f.selectOption(''); await p.waitForTimeout(700);
 ok('clearing it restores all three', await p.locator('tbody tr').count()===3);

 ok('no page errors', errs.length===0, errs.join(' | '));
 await b.close();
 console.log(`\n${pass} passed, ${fail} failed`);
 process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
