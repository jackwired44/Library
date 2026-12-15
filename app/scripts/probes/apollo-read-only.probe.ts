// Per Jack: "nothing should be pushed to apollo make a rule". Every Apollo
// call goes through getMcp(), which only lets read tools through.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const srcFile = (f: string) => readFileSync(join(process.cwd(), "src", f), "utf8");
import { isApolloReadOnlyTool, getMcp, getSequenceScannerMcp } from "../../src/lib/apolloEnrich";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d = "") => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log(`  FAIL ${n}${d ? " — " + d : ""}`); } };

const READS = ["apollo_contacts_search", "apollo_emailer_campaigns_search", "apollo_people_match", "apollo_people_bulk_match",
  "apollo_organizations_enrich", "apollo_organizations_bulk_enrich", "apollo_emailer_campaigns_show", "apollo_tasks_search"];
const WRITES = ["apollo_contacts_create", "apollo_contacts_update", "apollo_contacts_bulk_create", "apollo_accounts_create",
  "apollo_emailer_campaigns_add_contact_ids", "apollo_emailer_campaigns_remove_or_stop_contact_ids", "apollo_emailer_campaigns_approve",
  "apollo_emailer_messages_create", "apollo_emailer_messages_send_now", "apollo_sequences_create", "apollo_sequences_update",
  "apollo_tasks_create", "apollo_tasks_complete", "apollo_tasks_skip", "apollo_tasks_update", "apollo_phone_calls_create",
  "apollo_labels_add_entity_ids_to_label_names", "apollo_deals_create", "apollo_email_account_purchase_create"];
for (const t of READS) ok(`read allowed: ${t}`, isApolloReadOnlyTool(t));
for (const t of WRITES) ok(`write blocked: ${t}`, !isApolloReadOnlyTool(t));

// The guard sits on the live handle, not just the helper.
const calls: string[] = [];
(globalThis as any).window = { claude: { use: async () => ({ listTools: async () => ({ servers: [] }), callTool: async (_s: string, t: string) => { calls.push(t); return { payload: {} }; } }) } };
const mcp = await getMcp();
await mcp!.callTool("Apollo.io", "apollo_contacts_search", {});
let refused: any = null;
try { await mcp!.callTool("Apollo.io", "apollo_emailer_campaigns_add_contact_ids", {}); } catch (e) { refused = e; }
ok("a read goes through", calls.includes("apollo_contacts_search"));
ok("a write is refused before it leaves the page", !calls.includes("apollo_emailer_campaigns_add_contact_ids") && refused?.code === "write_blocked", JSON.stringify(refused));

// Sequence Scanner exception (Jack, 2026-11-20): exactly four writes, and
// only on the scanner's own handle.
const sc = await getSequenceScannerMcp();
for (const t of ["apollo_emailer_campaigns_remove_or_stop_contact_ids", "apollo_duplicate_contacts_merge", "apollo_contacts_update", "apollo_emailer_campaigns_add_contact_ids"]) {
  await sc!.callTool("Apollo.io", t, {});
  ok(`scanner handle allows ${t}`, calls.includes(t));
}
for (const t of ["apollo_contacts_create", "apollo_emailer_messages_send_now", "apollo_tasks_complete"]) {
  let r: any = null; try { await sc!.callTool("Apollo.io", t, {}); } catch (e) { r = e; }
  ok(`scanner handle still blocks ${t}`, r?.code === "write_blocked");
}
let r2: any = null; try { await mcp!.callTool("Apollo.io", "apollo_duplicate_contacts_merge", {}); } catch (e) { r2 = e; }
ok("the normal handle still blocks the scanner writes", r2?.code === "write_blocked");

// --- Who may hold the write handle at all, 2026-12-04 ---------------------
// The standing rule is that nothing writes to Apollo unless Jack says so in
// that turn. He has said so exactly twice: the Sequence Scanner (2026-11-20)
// and the Lists name/note push (2026-12-04). Those two files are the whole
// list. A third one appearing here means someone widened Apollo write access
// without being asked to — update this list only alongside Jack's own words.
{
  const MAY_WRITE = ["lib/apolloSequences.ts", "lib/apolloPush.ts"];
  const all = readdirSync(join(process.cwd(), "src", "lib")).filter((f) => f.endsWith(".ts"));
  // The IMPORT, not a mention: apolloLive.ts names the function in a comment
  // explaining who may pass it, and that is documentation, not access. You
  // cannot call it without importing it.
  const imports = (src: string) => /import\s*\{[^}]*\bgetSequenceScannerMcp\b[^}]*\}\s*from/.test(src);
  const holders = all.filter((f) => imports(srcFile(`lib/${f}`)))
    .map((f) => `lib/${f}`).filter((f) => f !== "lib/apolloEnrich.ts");
  ok("only the two approved files take the Apollo write handle",
    holders.every((f) => MAY_WRITE.includes(f)), holders.join(", ") || "(none)");
  ok("  ...and the Lists push is one of them", holders.includes("lib/apolloPush.ts"), holders.join(", "));
  // No component may reach the write handle directly; it goes through a lib.
  const comps = readdirSync(join(process.cwd(), "src", "components")).filter((f) => f.endsWith(".tsx"));
  const bad = comps.filter((f) => imports(srcFile(`components/${f}`)));
  ok("no screen takes the write handle directly", bad.length === 0, bad.join(", "));
}

// --- The Lists push, 2026-12-04 -------------------------------------------
// Per Jack: "push an update in apollo for contacts names and notes on that
// list". Names and notes, and nothing else — label_names in particular would
// REPLACE the contact's Apollo lists.
{
  const src = srcFile("lib/apolloPush.ts");
  // 2026-12-15, RE-POINTED and scoped, not loosened. This was a file-wide
  // "label_names appears nowhere" grep. The file now also holds
  // addToApolloList, where label_names IS the payload — on labels_add, a
  // different tool that ADDS a contact to a list and changes no contact
  // field. The hazard was only ever label_names on contacts_update, which
  // REPLACES the contact's lists, so that is what is checked now: the
  // contacts_update half of the file, by itself.
  const addAt = src.indexOf("export async function addToApolloList");
  ok("the list-add path is where it should be", addAt > 0);
  const updateHalf = src.slice(0, addAt > 0 ? addAt : src.length);
  ok("the contacts_update half is the half being checked",
    updateHalf.includes("typed_custom_fields"), "the update loop must sit before the list-add path");
  ok("the push never sends label_names on contacts_update", !/\blabel_names\s*[:=]/.test(updateHalf),
    "passing it replaces the contact's lists in Apollo");
  for (const f of ["email_opt_out", "contact_stage_id", "owner_id", "call_opted_out"]) {
    ok(`  ...nor ${f}`, !src.includes(f));
  }
  // The list-add path's own body, from the other side: it may name the list,
  // and may never touch a contact FIELD.
  const addHalf = addAt > 0 ? src.slice(addAt) : "";
  for (const f of ["first_name", "last_name", "typed_custom_fields", "updateTool"]) {
    ok(`  the list-add path never sends ${f}`, !addHalf.includes(f));
  }
  ok("contacts_update and labels_add are the only write tools it can reach",
    !/add_contact_ids|remove_or_stop|duplicate_contacts_merge|tasks_|sequences_update|labels_create|labels_update|labels_remove/.test(src));
}

// --- Prompts tab, 2026-12-02 -----------------------------------------------
// Per Jack, verbatim: "do not edit anything in apollo at all ever / unless i
// say so / we are only to update the prompts tab here with what is currently
// in apollo." The Prompts tab reads Apollo and must never write to it — not
// even the four writes the Sequence Scanner is allowed.
ok("reading a sequence's steps is a read", isApolloReadOnlyTool("apollo_emailer_campaigns_show"));
ok("  ...and so is listing sequences", isApolloReadOnlyTool("apollo_emailer_campaigns_search"));
{
  const src = srcFile("lib/apolloPrompts.ts");
  ok("the Prompts reader never takes the Sequence Scanner's write handle", !src.includes("getSequenceScannerMcp"));
  // Every tool it names must pass the read-only test on its own.
  const named = [...src.matchAll(/campaignShowTool|sequencesTool|"(apollo_[a-z_]+)"/g)].map((m) => m[1]).filter(Boolean) as string[];
  ok("every Apollo tool it names is a read tool", named.every(isApolloReadOnlyTool), named.filter((t) => !isApolloReadOnlyTool(t)).join(", "));
  for (const w of ["sequences_update", "update_step_content", "campaigns_approve", "add_contact_ids", "contacts_update"]) {
    ok(`  ...and it never mentions ${w}`, !src.includes(w));
  }
}
{
  const ui = srcFile("components/EmailPrompts.tsx");
  ok("the Prompts tab itself calls no Apollo tool directly", !/callTool/.test(ui));
  // 2026-12-03, re-pointed and STRENGTHENED. This used to grep the file
  // for the word "push" with two exact disclaimer phrasings stripped out,
  // so the tab's own honest "never pushed to Apollo" copy failed it the
  // moment that sentence was reworded — it tested PROSE, not a control.
  // What actually matters is structural: the tab may import exactly one
  // thing that touches Apollo, and that thing only reads.
  {
    const imports = [...ui.matchAll(/import\s+\{([^}]*)\}\s+from\s+"([^"]+)"/g)]
      .filter((m) => /apollo/i.test(m[2]))
      .flatMap((m) => m[1].split(",").map((x) => x.replace(/\btype\b/, "").trim()).filter(Boolean));
    ok("the Prompts tab imports exactly one Apollo function", imports.length === 1, imports.join(", "));
    ok("  ...and it is the read-only puller", imports[0] === "pullApolloPrompts", imports[0]);
    ok("  ...it never reaches the connector itself", !/getMcp|getSequenceScannerMcp|connectApollo|listTools/.test(ui));
  }
}

console.log(`\n${pass}/${pass + fail} checks passed`);
if (fail) process.exit(1);
