import { readFileSync } from "fs";
import { parseCSVText } from "../../src/lib/csv";
import { scanParsedFiles, exportRowsForBucket, ACTIVE_BUCKET_KEYS } from "../../src/lib/detection";
import { leadInputsFromResults, leadInputsFromNoSignal } from "../../src/lib/leadFiling";
import { listRowForLead } from "../../src/components/ApolloStatus";
import { campaignRow } from "../../src/lib/campaignExport";

const noLast = (s: unknown) => { const t = String(s || "").trim(); return !t.split(/\s+/).slice(1).join(" ").trim(); };
const pct = (a: number, b: number) => b ? `${Math.round(a / b * 100)}%` : "0%";

for (const path of process.argv.slice(2)) {
  const pf = parseCSVText(path.split("/").pop()!, readFileSync(path, "utf8"));
  const scan = scanParsedFiles([pf as any]);

  let dl = 0, dlBad = 0;
  for (const bk of ACTIVE_BUCKET_KEYS)
    for (const r of exportRowsForBucket(scan.results, bk)) { dl++; if (!String(r["Last Name"] || "").trim()) dlBad++; }

  const inputs = [...leadInputsFromResults(scan.results), ...leadInputsFromNoSignal(scan.noSignalRows)];
  const leads = inputs.map((i, n) => ({ ...i, key: `k${n}`, firstSeenAt: "", lastSeenAt: "", sourceFiles: [i.sourceFile] })) as any[];

  const storeBad = leads.filter((l) => noLast(l.contact)).length;
  let lrBad = 0, cmpBad = 0;
  const ex: string[] = [];
  for (const l of leads) {
    const lr = listRowForLead(l, null);
    if (!String(lr["Last Name"] || "").trim()) { lrBad++; if (ex.length < 10) ex.push(JSON.stringify(l.contact)); }
    if (!String(campaignRow(l, [])["Last Name"] || "").trim()) cmpBad++;
  }
  console.log(`\n=== ${path.split("/").pop()} ===  scanned ${scan.results.length} / no-signal ${scan.noSignalRows.length}`);
  console.log(`Main download      ${dl} rows, missing last ${dlBad} (${pct(dlBad, dl)})`);
  console.log(`stored contact     ${leads.length} leads, no last name ${storeBad} (${pct(storeBad, leads.length)})`);
  console.log(`All leads export   missing last ${lrBad} (${pct(lrBad, leads.length)})`);
  console.log(`campaign export    missing last ${cmpBad} (${pct(cmpBad, leads.length)})`);
  if (ex.length) console.log("examples:", ex.join(", "));
}
