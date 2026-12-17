// Does the Dynamics brief carry the band mark the M365 brief carries?
import { parseCSVText } from "../../src/lib/csv";
import { scanParsedFiles } from "../../src/lib/detection";
const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
function scan(note: string) {
  const csv = ["fullname,companyname,emailaddress1,description", ["A B", "Acme Co", "a@acme.com", note].map(esc).join(",")].join("\n") + "\n";
  const r = scanParsedFiles([parseCSVText("b.csv", csv)]).results[0];
  return r ? `${r.tier.padEnd(7)} ${String(r.category).padEnd(12)} ${JSON.stringify(r.notesSummary)}` : "no row";
}
console.log("dynamics :", scan("We are evaluating Dynamics 365 Business Central for 30 users and want a demo."));
console.log("m365     :", scan("We need a partner for Microsoft 365 security hardening across 40 users."));
console.log("dyn weak :", scan("They mentioned Dynamics 365 Business Central in passing."));
