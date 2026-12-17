// Where does each clause of Jack's broken note come from? Ablate one phrase
// at a time and re-scan. 2026-12-17.
import { parseCSVText } from "../../src/lib/csv";
import { scanParsedFiles } from "../../src/lib/detection";

const BOOKING = `DPG - 11/Dec - 🟢 New booking assigned 🆔 ID: 7144 📌 Opportunity: 7-3IYWD3XWOS - Link 🏢 Client: Community Care Ambulance 🌐 Lynx: 5aba085f-768d-42a5-95ad-12e205bb92bb - Link 🛠️ Service Name: Security 📅 Date: 2/11/2027 ⏰ Time: 09:00 👤 Created by: Daniela Pacheco Guevara (International Supplier) - CLM 🧑‍💼 Assigned to: Jefferson Chaverri Palacios (International Supplier) 📝 Description: Customer is interested in Microsoft 365 security optimization, Office 365 E1/E3 licensing, Microsoft Defender, Intune, Entra ID`;
const SESSION = `DPG - 11/Dec - Microsoft Dedicated advisory session scheduled for February 11, 2027, from 9:00–10:00 AM, with one attendee acceptance recorded. Meeting confirmation email drafted for John Riley. The session will focus on Microsoft 365 security optimization, Office 365 E1/E3 licensing, Microsoft Defender, Intune, Entra ID, and Copilot, including potential Copilot Go Trial eligibility.`;
const UPSELL = ` Additional opportunities to explore include Power Automate Premium, Business Central Essentials, Power BI Pro, Windows Core, Windows Server, Defender for Endpoint Server, Microsoft 365 E5 Security, and Office 365 E3.`;
const NEXT = ` Next steps include validating customer needs, reviewing 2027 projects and renewals, assessing licensing and security gaps, and coordinating specialist sessions based on confirmed interest.`;

const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
function scan(note: string) {
  const csv = ["fullname,companyname,emailaddress1,description", ["John Riley", "Community Care Ambulance", "jriley@ccambulance.com", note].map(esc).join(",")].join("\n") + "\n";
  const out = scanParsedFiles([parseCSVText("b.csv", csv)]);
  const r = out.results[0];
  return r ? { tier: r.tier, cat: r.category, note: r.notesSummary } : { tier: "—", cat: "— (no row)", note: "" };
}

const cases: [string, string][] = [
  ["FULL (what Jack saw)", BOOKING + " " + SESSION + UPSELL + NEXT],
  ["minus the upsell list", BOOKING + " " + SESSION + NEXT],
  ["minus the next-steps list", BOOKING + " " + SESSION + UPSELL],
  ["minus both lists", BOOKING + " " + SESSION],
  ["the Description alone", BOOKING],
  ["the session paragraph alone", SESSION],
  ["upsell list alone", "DPG - 11/Dec -" + UPSELL],
];
for (const [label, note] of cases) {
  const r = scan(note);
  console.log(`\n--- ${label}`);
  console.log(`    ${r.tier} / ${r.cat}`);
  console.log(`    ${r.note}`);
}
