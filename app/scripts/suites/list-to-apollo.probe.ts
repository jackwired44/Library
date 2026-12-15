// Pushing a Lead List into the Apollo list it was the building block for.
//
// Per Jack, 2026-12-15: "9/10 times the list name here is the apollo name …
// i dont want to keep re importing the same batch of leads causing
// duplicates when i can just push a select amount to apollo that are not
// there but our now added to the list here".
//
// The whole risk is in two places, so that is what this suite reads:
//   1. the REQUEST BODY — it must carry only entity_ids / label_names /
//      modality, and never a field that would overwrite anything;
//   2. the LIST-NAME GUARD — Apollo CREATES a list it has not seen, so a
//      typo would silently make a second one. Nothing may be pushed to a
//      name the real index did not confirm, exactly.
import {
  splitForListPush, apolloListExists, loadApolloLists, addToApolloList,
  type PushPlan,
} from "../../src/lib/apolloPush";
import { SEQUENCE_SCANNER_WRITE_TOOLS, isApolloReadOnlyTool } from "../../src/lib/apolloEnrich";

type Rec = Record<string, unknown>;
let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ""}`); }
};

const planWith = (over: Partial<PushPlan>): PushPlan => ({
  key: "k", contact: "Dana Reed", company: "Acme", email: "d@acme.com",
  contactId: "66e34b81740c50074e3d1bd4", ...over,
});

/* ---------------------------------------------- addable vs. needs a CSV */

console.log("what can be pushed at all");
{
  const got = splitForListPush([
    planWith({ key: "a" }),
    planWith({ key: "b", contactId: "" }),               // Apollo has never seen them
    planWith({ key: "c", contactId: "aaaaaaaaaaaaaaaaaaaaaaaa" }),
  ]);
  ok("a matched contact can be added", got.addable.length === 2);
  ok("one Apollo has never seen cannot", got.missing.length === 1 && got.missing[0].key === "b",
    "adding them would mean CREATING them, which this path never does");
}

/* ------------------------------------------------------- the list guard */

const lists = [
  { id: "6aeba24e00570e001881737e", name: "Target Lead List", cached_count: 127, app_url: "https://app.apollo.io/#/lists/6aeba24e00570e001881737e" },
  { id: "6adf8efd49dbb50014a63baf", name: "Target Leads", cached_count: 10, app_url: "https://app.apollo.io/#/lists/6adf8efd49dbb50014a63baf" },
];

const calls: { tool: string; input: Rec }[] = [];
function connector(tools: string[]) {
  calls.length = 0;
  (globalThis as Rec).window = {
    claude: {
      use: async () => ({
        listTools: async () => ({ servers: [{ server: "Apollo.io", tools: tools.map((name) => ({ name })) }] }),
        callTool: async (_s: string, tool: string, input: Rec) => {
          calls.push({ tool, input });
          if (tool.endsWith("labels_index")) {
            const q = String((input as { q_name?: string }).q_name ?? "").toLowerCase();
            const rows = q ? lists.filter((l) => l.name.toLowerCase().includes(q)) : lists;
            return { payload: { labels: rows } };
          }
          if (tool.endsWith("labels_add_entity_ids_to_label_names")) {
            return { payload: { labels: [{ id: lists[0].id, app_url: lists[0].app_url }] } };
          }
          return { payload: {} };
        },
      }),
      permissions: { request: async () => ({}) },
    },
  };
}
const FULL = ["apollo_contacts_search", "apollo_contacts_update", "apollo_labels_index", "apollo_labels_add_entity_ids_to_label_names"];

console.log("the list-name guard");
connector(FULL);
ok("an exact name is found", (await apolloListExists("Target Lead List"))?.count === 127);
ok("case does not matter", !!(await apolloListExists("target lead list")));
ok("surrounding spaces do not matter", !!(await apolloListExists("  Target Lead List  ")));
ok("a PARTIAL name is NOT a match", (await apolloListExists("Target Lead")) === null,
  "Apollo creates an unknown name, so a near-miss must never pass as found");
ok("a name that does not exist is not invented", (await apolloListExists("Targte Lead Lsit")) === null);
ok("an empty name is refused without a call", (await apolloListExists("   ")) === null);
{
  const all = await loadApolloLists();
  ok("the index reads id, name and count", all.length === 2 && all[0].name === "Target Lead List" && all[0].count === 127);
  ok("it keeps Apollo's own link", all[0].url.includes("app.apollo.io"));
  const idx = calls.filter((c) => c.tool.endsWith("labels_index")).pop()!;
  ok("it only ever asks for CONTACT lists", idx.input.label_modality === "contacts");
}

/* ------------------------------------------------ what goes over the wire */

console.log("the request body");
connector(FULL);
{
  const r = await addToApolloList({
    plans: [planWith({ key: "a" }), planWith({ key: "b", contactId: "aaaaaaaaaaaaaaaaaaaaaaaa" })],
    listName: "Target Lead List",
  });
  const sent = calls.filter((c) => c.tool.endsWith("labels_add_entity_ids_to_label_names"));
  ok("one call is made", sent.length === 1 && r.added === 2);
  const body = sent[0].input;
  ok("it carries exactly three fields", Object.keys(body).sort().join(",") === "entity_ids,label_names,modality",
    Object.keys(body).join(","));
  ok("modality is contacts", body.modality === "contacts");
  ok("the list goes by NAME", Array.isArray(body.label_names) && (body.label_names as string[])[0] === "Target Lead List");
  ok("both ids are sent", Array.isArray(body.entity_ids) && (body.entity_ids as string[]).length === 2);
  ok("no field that could overwrite anything is sent",
    !("first_name" in body) && !("last_name" in body) && !("typed_custom_fields" in body) && !("email" in body),
    "this path must never change a contact, only its list membership");
  ok("Apollo's own link comes back", r.url.includes("app.apollo.io"));
}

console.log("what never goes over the wire");
connector(FULL);
{
  await addToApolloList({ plans: [planWith({ contactId: "" })], listName: "Target Lead List" });
  ok("a contact Apollo has never seen is never sent",
    calls.filter((c) => c.tool.endsWith("labels_add")).length === 0 &&
    !calls.some((c) => c.tool.endsWith("labels_add_entity_ids_to_label_names")));
}
connector(FULL);
{
  await addToApolloList({ plans: [planWith({ contactId: "not-a-real-id" })], listName: "Target Lead List" });
  ok("a malformed id is never sent", !calls.some((c) => c.tool.endsWith("labels_add_entity_ids_to_label_names")),
    "Apollo's schema pins entity_ids to 24 hex chars");
}
connector(FULL);
{
  const dup = planWith({ key: "x" });
  await addToApolloList({ plans: [dup, { ...dup, key: "y" }], listName: "Target Lead List" });
  const body = calls.find((c) => c.tool.endsWith("labels_add_entity_ids_to_label_names"))!.input;
  ok("the same id is only sent once", (body.entity_ids as string[]).length === 1);
}
connector(FULL);
{
  let n = 0;
  const many = Array.from({ length: 250 }, () => planWith({ contactId: (n++).toString(16).padStart(24, "0") }));
  await addToApolloList({ plans: many, listName: "Target Lead List" });
  const sent = calls.filter((c) => c.tool.endsWith("labels_add_entity_ids_to_label_names"));
  ok("250 ids are chunked, never one giant call", sent.length === 3);
  ok("no chunk is over 100", sent.every((c) => (c.input.entity_ids as string[]).length <= 100));
}
{
  let threw = "";
  await addToApolloList({ plans: [planWith({})], listName: "   " }).catch((e) => { threw = String(e?.message ?? e); });
  ok("a blank list name is refused", /No Apollo list named/.test(threw), threw);
}

/* -------------------------------------------------- the grant is honest */

console.log("when the grant is missing the tool");
connector(["apollo_contacts_search", "apollo_contacts_update"]);
{
  let threw = "";
  await addToApolloList({ plans: [planWith({})], listName: "Target Lead List" }).catch((e) => { threw = String(e?.message ?? e); });
  ok("it says exactly which tool is missing", /labels_add_entity_ids_to_label_names/.test(threw), threw);
  ok("and nothing was attempted", !calls.some((c) => c.tool.includes("labels_add")));
  let threw2 = "";
  await apolloListExists("Target Lead List").catch((e) => { threw2 = String(e?.message ?? e); });
  ok("reading the lists says so too", /labels_index/.test(threw2), threw2);
}

/* ----------------------------------------------------- the standing rule */

console.log("the never-write rule");
ok("the new write is on the allowlist, by name",
  (SEQUENCE_SCANNER_WRITE_TOOLS as readonly string[]).includes("labels_add_entity_ids_to_label_names"));
ok("the allowlist is still exactly five",
  SEQUENCE_SCANNER_WRITE_TOOLS.length === 5, String(SEQUENCE_SCANNER_WRITE_TOOLS.length));
ok("the read-only handle still refuses it", !isApolloReadOnlyTool("apollo_labels_add_entity_ids_to_label_names"),
  "only getSequenceScannerMcp may ever send it");
ok("reading the lists IS a read", isApolloReadOnlyTool("apollo_labels_index"));
for (const t of ["apollo_labels_remove_entity_ids_from_label_names", "apollo_labels_create", "apollo_labels_update",
                 "apollo_contacts_bulk_create", "apollo_accounts_create"]) {
  ok(`${t} is still refused`, !(SEQUENCE_SCANNER_WRITE_TOOLS as readonly string[]).includes(t.replace(/^apollo_/, "")));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
