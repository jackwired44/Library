// The seller's own planning language is not the customer's intent.
//
// Per Jack, 2026-12-17, on a real Microsoft booking row: "that lead should
// be m365 not dynamics". Three phantom facts came out of that one row, each
// traced by ablation to a sentence a REP wrote rather than the customer:
//
//   "Additional opportunities to explore include ... Business Central
//    Essentials ..."              -> filed the lead as Dynamics 365
//   "Next steps include ... reviewing 2027 projects and renewals"
//                                 -> "Why: a renewal is coming up."
//   "advisory session scheduled for February 11, 2027"
//                                 -> "Timeline: February 11, 2027."
//
// Before the fix the note read:
//   "Wants Power Automate Premium + Business Central. Why: a renewal is
//    coming up. Timeline: February 11, 2027."
// After:
//   "▲ Security need. Runs Office 365 E1, Intune, Copilot."
//
// The negative cases below matter at least as much: a rep's phrasing must
// not swallow a real customer statement that happens to sit nearby.
import { parseCSVText } from "../../src/lib/csv";
import { scanParsedFiles, derivedReason, extractTimeline, stripSellerPlan } from "../../src/lib/detection";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d = "") => { c ? (pass++, console.log("  PASS", n)) : (fail++, console.log("  FAIL", n, d)); };
const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
function scan(note: string, productArea = "") {
  const csv = ["fullname,companyname,emailaddress1,description,msp_primaryproductcodename",
    ["A B", "Acme Co", "a@acme.com", note, productArea].map(esc).join(",")].join("\n") + "\n";
  const r = scanParsedFiles([parseCSVText("b.csv", csv)]).results[0];
  return { tier: r?.tier ?? "—", cat: String(r?.category ?? "—"), note: r?.notesSummary ?? "" };
}

const BOOKING = `DPG - 11/Dec - 🟢 New booking assigned 🆔 ID: 7144 📌 Opportunity: 7-3IYWD3XWOS - Link 🏢 Client: Community Care Ambulance 📅 Date: 2/11/2027 ⏰ Time: 09:00 📝 Description: Customer is interested in Microsoft 365 security optimization, Office 365 E1/E3 licensing, Microsoft Defender, Intune, Entra ID DPG - 11/Dec - Microsoft Dedicated advisory session scheduled for February 11, 2027, from 9:00–10:00 AM. The session will focus on Microsoft 365 security optimization, Office 365 E1/E3 licensing, Microsoft Defender, Intune, Entra ID, and Copilot. Additional opportunities to explore include Power Automate Premium, Business Central Essentials, Power BI Pro, Windows Core, Windows Server, Defender for Endpoint Server, Microsoft 365 E5 Security, and Office 365 E3. Next steps include validating customer needs, reviewing 2027 projects and renewals, assessing licensing and security gaps, and coordinating specialist sessions based on confirmed interest.`;

console.log("\n== Jack's row ==");
{
  const r = scan(BOOKING);
  ok("it is M365 / Azure, not Dynamics", r.cat === "m365Tenant", r.cat);
  ok("  still Strong Signal — the fix changes the line, not the grade", r.tier === "signal", r.tier);
  ok("  the note never claims Business Central", !/business\s*central/i.test(r.note), r.note);
  ok("  nor Power Automate", !/power\s*automate/i.test(r.note), r.note);
  ok("  no phantom reason", !/renewal is coming up/i.test(r.note), r.note);
  ok("  no phantom timeline", !/Timeline:/i.test(r.note), r.note);
  ok("  it says what the row says: a security need", /security/i.test(r.note), r.note);
}

console.log("\n== the upsell list cannot speak for the customer ==");
ok("a product named only in an upsell list does not make the row Dynamics",
   scan("They want Microsoft 365 security hardening for 40 users. Additional opportunities to explore include Business Central Essentials.").cat === "m365Tenant");
ok("  but the customer's own words still do",
   scan("They are evaluating Business Central for 30 users and want a demo.").cat === "dynamics365");
ok("  and a sentence AFTER the list closes is the customer again",
   scan("Next steps include a follow-up. They are evaluating Business Central for 30 users and want a demo.").cat === "dynamics365");
ok("  'other opportunities' reads the same way",
   scan("They want Microsoft 365 security hardening for 40 users. Other opportunities: Dynamics 365 Sales.").cat === "m365Tenant");

console.log("\n== the WHY is the customer's, not the plan's ==");
ok("a next-steps checklist supplies no reason",
   derivedReason("Next steps include reviewing 2027 projects and renewals.") === "", derivedReason("Next steps include reviewing 2027 projects and renewals."));
ok("  a renewal the customer states still does",
   derivedReason("Their Microsoft agreement is up for renewal in March.") === "Reason: a renewal is coming up.");
ok("  a reason in a sentence beside the checklist survives",
   derivedReason("They were hit by ransomware last quarter. Next steps include reviewing renewals.") === "Reason: hit by ransomware.");
ok("stripSellerPlan keeps everything that is not a plan",
   stripSellerPlan("They want Intune. Next steps include a follow-up call. Budget is approved.") ===
   "They want Intune. Budget is approved.",
   stripSellerPlan("They want Intune. Next steps include a follow-up call. Budget is approved."));
ok("  and leaves a row with no plan language untouched",
   stripSellerPlan("They want Intune and Defender.") === "They want Intune and Defender.");

console.log("\n== a booked meeting is not a buying window ==");
ok("a session scheduled for a date is not a timeline",
   extractTimeline("Advisory session scheduled for February 11, 2027.") === "",
   extractTimeline("Advisory session scheduled for February 11, 2027."));
ok("  a booking header's Date/Time slot is not either",
   extractTimeline("Date: 2/11/2027 Time: 09:00") === "", extractTimeline("Date: 2/11/2027 Time: 09:00"));
ok("  a real buying window still reads",
   extractTimeline("They want to be live by Q2 2027.") === "Q2 2027", extractTimeline("They want to be live by Q2 2027."));
ok("  a labelled Timeline still wins",
   /March 2027/.test(extractTimeline("Timeline: March 2027. Call scheduled for February 11, 2027.")),
   extractTimeline("Timeline: March 2027. Call scheduled for February 11, 2027."));
ok("  a real date after the meeting sentence ends still reads",
   extractTimeline("Call scheduled for February 11, 2027. They want to go live in Q3 2027.") === "Q3 2027",
   extractTimeline("Call scheduled for February 11, 2027. They want to go live in Q3 2027."));
ok("  a plain future date with no meeting around it still reads",
   extractTimeline("They want this done by March 2027.") === "March 2027", extractTimeline("They want this done by March 2027."));

console.log(`\n${pass}/${pass + fail} checks passed`);
if (fail) process.exit(1);
