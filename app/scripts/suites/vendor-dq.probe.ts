// Vendor / known-partner Auto-DQ (Main Scanner only).
// Per Jack 12/10: "If it ever says microsoft is the company its a bad lead
// or amazon or someone like that", + "VELOSIO also is a known partner",
// "western computer", "cdw", scoped "just for main scanner and all leads".
import { isVendorOrKnownPartner, VENDOR_DQ_LABEL, scanParsedFiles } from "../../src/lib/detection";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) { pass++; } else { fail++; console.log("  FAIL -", name); } };

/* ---- the names Jack named ---- */
ok("Microsoft is a vendor", isVendorOrKnownPartner("Microsoft"));
ok("Microsoft Corporation", isVendorOrKnownPartner("Microsoft Corporation"));
ok("MICROSOFT, uppercase", isVendorOrKnownPartner("MICROSOFT"));
ok("Microsoft Federal (prefix)", isVendorOrKnownPartner("Microsoft Federal"));
ok("Amazon", isVendorOrKnownPartner("Amazon"));
ok("Amazon.com, Inc.", isVendorOrKnownPartner("Amazon.com, Inc."));
ok("Amazon Web Services", isVendorOrKnownPartner("Amazon Web Services"));
ok("Velosio", isVendorOrKnownPartner("Velosio"));
ok("Velosio LLC", isVendorOrKnownPartner("Velosio LLC"));
ok("Western Computer", isVendorOrKnownPartner("Western Computer"));
ok("CDW", isVendorOrKnownPartner("CDW"));
ok("CDW Corporation", isVendorOrKnownPartner("CDW Corporation"));
ok("CDW Government", isVendorOrKnownPartner("CDW Government"));

/* ---- "someone like that" ---- */
ok("Google", isVendorOrKnownPartner("Google"));
ok("Oracle", isVendorOrKnownPartner("Oracle"));
ok("SAP", isVendorOrKnownPartner("SAP"));
ok("IBM", isVendorOrKnownPartner("IBM"));
ok("SHI International", isVendorOrKnownPartner("SHI International"));
ok("Insight Enterprises", isVendorOrKnownPartner("Insight Enterprises"));
ok("Moser Consulting", isVendorOrKnownPartner("Moser Consulting"));

/* ---- the false positives this rule must NOT create ----
   Every one of these is a shape a real SMB prospect takes. */
ok("Amazon Hose & Rubber is a real business", !isVendorOrKnownPartner("Amazon Hose & Rubber Co."));
ok("Amazon Produce Network", !isVendorOrKnownPartner("Amazon Produce Network"));
ok("Amazon Dental", !isVendorOrKnownPartner("Amazon Dental Care"));
ok("Oracle Lighting is a real business", !isVendorOrKnownPartner("Oracle Lighting"));
ok("Apple Valley Dental", !isVendorOrKnownPartner("Apple Valley Dental"));
ok("Insight alone is a common word", !isVendorOrKnownPartner("Insight Physical Therapy"));
ok("Dell Dental", !isVendorOrKnownPartner("Dell Dental Group"));
ok("Crayon Creative", !isVendorOrKnownPartner("Crayon Creative Studio"));
ok("a blank company", !isVendorOrKnownPartner(""));
ok("undefined", !isVendorOrKnownPartner(undefined));

/* ---- domains. The 36-lead trap, from Jack's own real contact data ---- */
ok("microsoft.com is Microsoft", isVendorOrKnownPartner("Contoso", "jane@microsoft.com"));
ok("a microsoft.com subdomain", isVendorOrKnownPartner("Contoso", "jane@corp.microsoft.com"));
ok("cdw.com", isVendorOrKnownPartner("Acme", "rep@cdw.com"));
ok("velosio.com", isVendorOrKnownPartner("Acme", "rep@velosio.com"));
// These eight are the real tenant domains measured in allnames.json.
for (const d of [
  "spineandjoints.onmicrosoft.com", "faithchristianacademy9978.onmicrosoft.com",
  "keplerdefense.onmicrosoft.us", "lindamoodhh.onmicrosoft.com",
  "fathomrobotics.onmicrosoft.us", "whiteeagle.onmicrosoft.us",
  "envirotech.onmicrosoft.us", "seafas.onmicrosoft.com",
]) {
  ok(`tenant domain ${d} is a CUSTOMER, not Microsoft`, !isVendorOrKnownPartner("Spine and Joints", `dr@${d}`));
}
ok("a gmail address never decides this", !isVendorOrKnownPartner("Acme Dental", "someone@gmail.com"));
ok("amazonaws.com is not amazon.com", !isVendorOrKnownPartner("Acme", "ops@mycorp-amazonaws.com"));

/* ---- end to end through the real scan ---- */
const headers = ["Company Name", "First Name", "Email", "Comments"];
const row = (co: string, em: string, note: string) =>
  ({ "Company Name": co, "First Name": "Jane", Email: em, Comments: note });
const NOTE = "Looking to buy Microsoft 365 E3 licenses for 200 users and wants a partner to help.";

const scan = (co: string, em: string) =>
  scanParsedFiles([{ name: "t.csv", fields: headers, data: [row(co, em, NOTE)] }]);

const vendor = scan("Microsoft Corporation", "jane@contoso.com");
ok("Microsoft lands in Bad Leads", vendor.results[0]?.tier === "dq");
ok("...with the reason named", (vendor.results[0]?.dqReasons || []).includes(VENDOR_DQ_LABEL));

const partner = scan("Velosio", "jane@velosio.com");
ok("Velosio lands in Bad Leads", partner.results[0]?.tier === "dq");

const real = scan("Spine and Joints", "dr@spineandjoints.onmicrosoft.com");
ok("the tenant-domain lead is still Strong Signal", real.results[0]?.tier === "signal");
ok("...and carries no vendor reason", !(real.results[0]?.dqReasons || []).includes(VENDOR_DQ_LABEL));

const hose = scan("Amazon Hose & Rubber Co.", "buyer@amazonhose.com");
ok("Amazon Hose & Rubber is still Strong Signal", hose.results[0]?.tier === "signal");

console.log(`\nvendor-dq: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
