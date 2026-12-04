// Pushing names and notes from a Lead List back into Apollo.
//
// Per Jack 2026-12-04: "i want an ability from lists to push an update in
// apollo for contacts names and notes on that list since i had first name
// upload issues and new notes scanned", then "need to fix names that didnt
// pull over the last name but also want this to be a button i click and
// override to push the new note over".
//
// This is the only code in the platform that edits Apollo contact data, and
// Apollo's own schema calls the update destructive and irreversible. The
// load-bearing checks here are the NEGATIVE ones: what must never be sent
// (label_names, which replaces a contact's lists) and what must never be
// overwritten (a name a human already fixed in Apollo).
import { nameFix, noteFix, planFor, hasChange, applyPush, previewPush, type PushPlan } from "../../src/lib/apolloPush";
import { FIELD_NOTE } from "../../src/lib/apolloSequences";
import type { StoredLead } from "../../src/lib/leadStore";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d = "") => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log(`  FAIL ${n}${d ? " — " + d : ""}`); } };

type Rec = Record<string, unknown>;
const lead = (o: Partial<StoredLead>): StoredLead => ({
  key: "k1", contact: "Rocky Wall", company: "McAirlaids", email: "rocky.wall@mcairlaids.com",
  notes: "2026-11-17 · ▲ Wants Microsoft 365 E3 for 40 users.", ...o,
} as StoredLead);

/* ============================ nameFix ================================= */
// Jack's actual case: the bad upload put the whole name in First Name.
ok("whole name crammed in First Name is fixed",
  nameFix("Rocky Wall", { first_name: "Rocky, Wall", last_name: "" })?.last === "Wall");
ok("  ...and the reason says so",
  /whole name/.test(nameFix("Rocky Wall", { first_name: "Rocky, Wall", last_name: "" })?.reason || ""));
ok("a blank last name is filled in",
  nameFix("Andrew Figura", { first_name: "Andrew", last_name: "" })?.last === "Figura");
ok("a credential as the surname is replaced",
  nameFix("Melanie Hicks", { first_name: "Melanie", last_name: "RN" })?.last === "Hicks");
ok("  ...and names the credential it found",
  /RN/.test(nameFix("Melanie Hicks", { first_name: "Melanie", last_name: "RN" })?.reason || ""));
ok("a comma left in First Name is fixed",
  nameFix("Leland Albro", { first_name: "Leland,", last_name: "Albro" })?.first === "Leland");

/* ---- the negatives: when Apollo's name must be left alone ------------ */
ok("a DIFFERENT but intact Apollo name is never overwritten",
  nameFix("Robert Wall", { first_name: "Bob", last_name: "Wall" }) === null,
  "someone shortened it by hand in Apollo; ours does not win");
ok("  ...nor a different surname spelling",
  nameFix("Ann Smyth", { first_name: "Ann", last_name: "Smith" }) === null);
ok("a one-word source name never blanks Apollo's last name",
  nameFix("Vinod", { first_name: "Vinod", last_name: "Kumar" }) === null,
  "we have no last name to give, so pushing would destroy theirs");
ok("  ...even when Apollo's last name is empty too",
  nameFix("Vinod", { first_name: "Vinod", last_name: "" }) === null);
ok("a name already correct costs no write",
  nameFix("Rocky Wall", { first_name: "Rocky", last_name: "Wall" }) === null);

/* ============================ noteFix ================================= */
const withNote = (n: string): Rec => ({ typed_custom_fields: { [FIELD_NOTE]: n } });
ok("a changed note is pushed", !!noteFix(lead({}), withNote("old note")));
ok("  ...carrying our scanned note", noteFix(lead({}), withNote("old"))?.note?.includes("Microsoft 365 E3") === true);
ok("  ...and reports what Apollo holds now", noteFix(lead({}), withNote("old note"))?.current === "old note");
ok("an identical note costs no write", (() => {
  const l = lead({});
  const mine = noteFix(l, withNote(""))!.note;
  return noteFix(l, withNote(mine)) === null;
})());
ok("a lead with no note of its own never blanks Apollo's",
  noteFix(lead({ notes: "" }), withNote("their note")) === null);
ok("an empty Apollo note field is filled", noteFix(lead({}), {})?.note !== undefined);

/* ============================ planFor ================================= */
const apolloRow = (o: Rec = {}): Rec => ({
  id: "66e34b81740c50074e3d1bd4", first_name: "Rocky, Wall", last_name: "",
  email: "rocky.wall@mcairlaids.com", organization_name: "McAirlaids", ...o,
});
ok("a matched lead plans both a name and a note", (() => {
  const p = planFor(lead({}), [apolloRow()]);
  return !!p.nameReason && p.note !== undefined && hasChange(p);
})());
ok("  ...and carries Apollo's id from the search", planFor(lead({}), [apolloRow()]).contactId === "66e34b81740c50074e3d1bd4");
ok("no Apollo match is skipped, not guessed", (() => {
  const p = planFor(lead({}), []);
  return !hasChange(p) && /Not found/.test(p.skip || "");
})());
ok("a contact id Apollo did not give in the right shape is refused", (() => {
  const p = planFor(lead({}), [apolloRow({ id: "nope" })]);
  return !hasChange(p) && /usable contact id/.test(p.skip || "");
})());
ok("a lead already matching Apollo has nothing to push", (() => {
  const l = lead({});
  const mine = noteFix(l, {})!.note;
  const p = planFor(l, [apolloRow({ first_name: "Rocky", last_name: "Wall", typed_custom_fields: { [FIELD_NOTE]: mine } })]);
  return !hasChange(p) && /Already matches/.test(p.skip || "");
})());

/* ================= what actually goes over the wire ==================== */
// Everything below runs applyPush against a fake connector and reads the
// REAL call payloads, because the whole risk of this feature is in what the
// request body carries.
const calls: { tool: string; input: Rec }[] = [];
(globalThis as Rec).window = {
  claude: {
    use: async () => ({
      listTools: async () => ({ servers: [{ server: "Apollo.io", tools: [{ name: "apollo_contacts_search" }, { name: "apollo_contacts_update" }] }] }),
      callTool: async (_s: string, tool: string, input: Rec) => {
        calls.push({ tool, input });
        if (tool.endsWith("contacts_search")) return { payload: { contacts: [apolloRow()] } };
        return { payload: {} };
      },
    }),
    permissions: { request: async () => ({}) },
  },
};

const plan: PushPlan = {
  key: "k1", contact: "Rocky Wall", company: "McAirlaids", email: "r@x.com",
  contactId: "66e34b81740c50074e3d1bd4",
  first: "Rocky", last: "Wall", nameReason: "whole name sat in First Name",
  note: "▲ Wants Microsoft 365 E3 for 40 users.",
};

const { results } = await applyPush({ plans: [plan], onProgress: () => {} });
const sent = calls.filter((c) => c.tool.endsWith("contacts_update"));
ok("the update is actually sent", sent.length === 1 && results[0].ok);
ok("label_names is NEVER sent", !("label_names" in sent[0].input),
  "Apollo REPLACES a contact's lists when it is present");
ok("only id, names and the note field are sent", (() => {
  const keys = Object.keys(sent[0].input).sort().join(",");
  return keys === "first_name,id,last_name,typed_custom_fields";
})(), Object.keys(sent[0].input).join(","));
ok("  ...no email, stage, owner or phone is touched",
  !["email", "contact_stage_id", "owner_id", "direct_phone", "title", "organization_name"].some((k) => k in sent[0].input));
ok("the note goes into Apollo's Note custom field",
  (sent[0].input.typed_custom_fields as Rec)[FIELD_NOTE] === plan.note);
ok("the id sent is the one the search returned", sent[0].input.id === "66e34b81740c50074e3d1bd4");

/* ---- a name-only plan sends no note, and vice versa ------------------ */
calls.length = 0;
await applyPush({ plans: [{ ...plan, note: undefined }], onProgress: () => {} });
ok("a name-only push sends no note field",
  !("typed_custom_fields" in calls.filter((c) => c.tool.endsWith("update"))[0].input));
calls.length = 0;
await applyPush({ plans: [{ ...plan, first: undefined, last: undefined, nameReason: undefined }], onProgress: () => {} });
ok("a note-only push sends no name fields", (() => {
  const i = calls.filter((c) => c.tool.endsWith("update"))[0].input;
  return !("first_name" in i) && !("last_name" in i);
})());

/* ---- nothing to push writes nothing ---------------------------------- */
calls.length = 0;
const none = await applyPush({ plans: [{ key: "k", contact: "x", company: "", email: "", contactId: "", skip: "Not found in Apollo" }], onProgress: () => {} });
ok("a skipped plan is never written", calls.filter((c) => c.tool.endsWith("update")).length === 0 && none.results.length === 0);

/* ---- the preview pass writes NOTHING ---------------------------------- */
calls.length = 0;
const pre = await previewPush({ leads: [lead({})], onProgress: () => {} });
ok("the preview only ever reads", calls.every((c) => c.tool.endsWith("contacts_search")),
  calls.map((c) => c.tool).join(","));
ok("  ...and still works out the change", hasChange(pre.plans[0]) && !!pre.plans[0].nameReason);

console.log(`\n${pass}/${pass + fail} checks passed`);
if (fail) process.exit(1);
