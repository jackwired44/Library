// Reproduce Jack's broken note on the Microsoft booking row (2026-12-17).
import { parseCSVText } from "../../src/lib/csv";
import { scanParsedFiles } from "../../src/lib/detection";

const NOTE = `DPG - 11/Dec - 🟢 New booking assigned 🆔 ID: 7144 📌 Opportunity: 7-3IYWD3XWOS - Link 🏢 Client: Community Care Ambulance 🌐 Lynx: 5aba085f-768d-42a5-95ad-12e205bb92bb - Link 🛠️ Service Name: Security 📅 Date: 2/11/2027 ⏰ Time: 09:00 👤 Created by: Daniela Pacheco Guevara (International Supplier) - CLM 🧑‍💼 Assigned to: Jefferson Chaverri Palacios (International Supplier) 📝 Description: Customer is interested in Microsoft 365 security optimization, Office 365 E1/E3 licensing, Microsoft Defender, Intune, Entra ID DPG - 11/Dec - Microsoft Dedicated advisory session scheduled for February 11, 2027, from 9:00–10:00 AM, with one attendee acceptance recorded. Meeting confirmation email drafted for John Riley. The session will focus on Microsoft 365 security optimization, Office 365 E1/E3 licensing, Microsoft Defender, Intune, Entra ID, and Copilot, including potential Copilot Go Trial eligibility. Additional opportunities to explore include Power Automate Premium, Business Central Essentials, Power BI Pro, Windows Core, Windows Server, Defender for Endpoint Server, Microsoft 365 E5 Security, and Office 365 E3. Next steps include validating customer needs, reviewing 2027 projects and renewals, assessing licensing and security gaps, and coordinating specialist sessions based on confirmed interest.`;

const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
const head = ["fullname", "companyname", "emailaddress1", "msp_forecastcomments", "msp_partneraccountidname", "msp_primaryproductcodename"];
const row = ["John Riley", "Community Care Ambulance", "jriley@ccambulance.com", NOTE, "CDW Logistics LLC", ""];
const csv = head.join(",") + "\n" + row.map(esc).join(",") + "\n";

const parsed = parseCSVText("booking.csv", csv);
const out = scanParsedFiles([parsed]);
console.log("rowsScanned", out.rowsScanned, "results", out.results.length, "noSignal", out.noSignalRows?.length);
if (out.noSignalRows?.length) console.log("noSignal note:", out.noSignalRows[0].notesSummary);
const r = out.results[0];
if (!r) { console.log("NO ROW — scan produced nothing"); process.exit(0); }
console.log("tier      :", r.tier);
console.log("category  :", r.category, "| auto:", r.autoCategory);
console.log("band      :", r.priorityBand, "score", r.mainScore?.score);
console.log("dynView   :", (r as any).isBusinessCentral, "salesCrm", (r as any).isSalesCrm);
console.log("dq        :", r.dqReasons);
console.log("NOTE      :", r.notesSummary);
