/**
 * Hand ordering, the created-month filter, and the Apollo cross-check split.
 *
 * Per Jack, 2026-12-15: "i do want to be able to drag and drop these lists
 * move them in order ... and filter through by keyword dates months etc",
 * and, asked which order wins, "Hand order wins, always"; asked which date,
 * "When the list was made".
 */
import { orderLists, reorderFolder, listFolders, listCreatedMonth, listCreatedMonths, UNFILED, type LeadList } from "../../src/lib/leadLists";
import { splitForListPush, onApolloList, type ApolloListMembers } from "../../src/lib/apolloPush";
import type { PushPlan } from "../../src/lib/apolloPush";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  if (cond) { pass++; console.log(`  ok  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}${extra ? ` — ${extra}` : ""}`); }
};

const L = (id: string, over: Partial<LeadList> = {}): LeadList => ({
  id, name: id, createdAt: "2026-12-01T12:00:00.000Z", rows: [], ...over,
});
const ids = (ls: LeadList[]) => ls.map((l) => l.id).join(",");

console.log("\n— order inside a folder —");
{
  // Lists arrive newest-first (loadLeadListsFromDB sorts that way).
  const none = [L("a"), L("b"), L("c")];
  ok("a folder nobody has dragged in is untouched", ids(orderLists(none)) === "a,b,c", ids(orderLists(none)));

  const all = [L("a", { order: 2 }), L("b", { order: 0 }), L("c", { order: 1 })];
  ok("a fully ordered folder uses the hand order", ids(orderLists(all)) === "b,c,a", ids(orderLists(all)));

  // The whole point of the read rule: a new list lands on TOP of an
  // arrangement without disturbing it.
  const mixed = [L("new"), L("a", { order: 0 }), L("b", { order: 1 })];
  ok("a new list lands above a hand-ordered block", ids(orderLists(mixed)) === "new,a,b", ids(orderLists(mixed)));
  ok("  and the hand order under it is unchanged", ids(orderLists(mixed)).endsWith("a,b"));

  const two = [L("n1"), L("n2"), L("a", { order: 0 })];
  ok("two new lists keep their own newest-first order", ids(orderLists(two)) === "n1,n2,a", ids(orderLists(two)));

  const tie = [L("x", { order: 5 }), L("y", { order: 5 })];
  ok("equal orders keep their incoming order (stable)", ids(orderLists(tie)) === "x,y");

  ok("order 0 is a real order, not a missing one", ids(orderLists([L("p"), L("q", { order: 0 })])) === "p,q");
}

console.log("\n— reordering —");
{
  const f = [L("a"), L("b"), L("c"), L("d")];
  const apply = (ls: LeadList[], patches: { id: string; order: number }[]) => {
    const by = new Map(patches.map((p) => [p.id, p.order]));
    return orderLists(ls.map((l) => (by.has(l.id) ? { ...l, order: by.get(l.id)! } : l)));
  };

  ok("every list in the folder is numbered, not just the moved one",
    reorderFolder(f, "d", 0).length === 4, String(reorderFolder(f, "d", 0).length));
  ok("dropping d at the top puts it first", ids(apply(f, reorderFolder(f, "d", 0))) === "d,a,b,c", ids(apply(f, reorderFolder(f, "d", 0))));
  ok("dropping a at the end puts it last", ids(apply(f, reorderFolder(f, "a", 4))) === "b,c,d,a", ids(apply(f, reorderFolder(f, "a", 4))));
  ok("a downward move lands where the gap was", ids(apply(f, reorderFolder(f, "a", 2))) === "b,a,c,d", ids(apply(f, reorderFolder(f, "a", 2))));
  ok("an upward move lands where the gap was", ids(apply(f, reorderFolder(f, "c", 1))) === "a,c,b,d", ids(apply(f, reorderFolder(f, "c", 1))));
  ok("dropping on its own slot changes nothing", ids(apply(f, reorderFolder(f, "b", 1))) === "a,b,c,d", ids(apply(f, reorderFolder(f, "b", 1))));
  ok("an index past the end is clamped", ids(apply(f, reorderFolder(f, "a", 99))) === "b,c,d,a");
  ok("a list that is not in the folder is refused", reorderFolder(f, "zz", 0).length === 0);
  ok("the result is a contiguous 0..n-1", JSON.stringify(reorderFolder(f, "d", 0).map((p) => p.order).sort((x, y) => x - y)) === "[0,1,2,3]");

  // Re-running the same arrangement must be a no-op, or a second drag would
  // scramble what the first one set.
  const once = apply(f, reorderFolder(f, "d", 0));
  ok("re-applying an arrangement is stable", ids(apply(once, reorderFolder(once, "d", 0))) === "d,a,b,c");
}

console.log("\n— folders still behave —");
{
  const ls = [L("a", { folder: "Nov" }), L("b"), L("c", { folder: "Nov", order: 0 })];
  const fs = listFolders(ls);
  ok("Unfiled sorts last", fs[fs.length - 1].name === UNFILED);
  const nov = fs.find((f) => f.name === "Nov")!;
  ok("the ordering applies inside a folder", ids(nov.lists) === "a,c", ids(nov.lists));
  ok("a list with no folder is Unfiled", fs.find((f) => f.unfiled)!.lists[0].id === "b");
}

console.log("\n— the created-month filter —");
{
  // Jack's answer was the date the LIST was made, so this reads createdAt
  // and never the period a month list happens to cover.
  const ls = [
    L("a", { createdAt: "2026-12-02T18:00:00.000Z" }),
    L("b", { createdAt: "2026-12-20T18:00:00.000Z" }),
    L("c", { createdAt: "2026-11-02T18:00:00.000Z", monthListSlug: "month:2026-08:dynamics" }),
  ];
  const ms = listCreatedMonths(ls);
  ok("months come back newest first", ms.map((m) => m.key).join(",") === "2026-12,2026-11", ms.map((m) => m.key).join(","));
  ok("each month carries its count", ms[0].count === 2 && ms[1].count === 1);
  ok("a month list is filed by when it was MADE, not the month it covers",
    listCreatedMonth(ls[2]) === "2026-11", listCreatedMonth(ls[2]));
  ok("a hand-built list is filterable too", listCreatedMonth(ls[0]) === "2026-12");
}

console.log("\n— the Apollo cross-check split —");
{
  const P = (key: string, over: Partial<PushPlan> = {}): PushPlan => ({
    key, contact: key, company: "Acme", email: `${key}@acme.com`, contactId: "", ...over,
  });
  const members = (over: Partial<ApolloListMembers> = {}): ApolloListMembers => ({
    listId: "a".repeat(24), ids: new Set(), emails: new Set(), nameKeys: new Set(),
    read: 0, total: 0, truncated: false, at: "2026-12-15T10:00:00.000Z", ...over,
  });

  const plans = [
    P("has-id", { contactId: "b".repeat(24) }),
    P("on-list", { contactId: "c".repeat(24) }),
    P("unknown"),
  ];

  const before = splitForListPush(plans);
  ok("without a cross-check, nothing is claimed about the list", before.checked === false);
  ok("  and toAdd is empty rather than a guess", before.toAdd.length === 0);
  ok("  the Apollo-has split still works", before.addable.length === 2 && before.missing.length === 1);

  const m = members({ ids: new Set(["c".repeat(24)]), read: 1, total: 1 });
  const after = splitForListPush(plans, m);
  ok("a cross-check reports itself as done", after.checked === true);
  ok("someone already on the list is left out of toAdd", after.toAdd.map((p) => p.key).join(",") === "has-id", after.toAdd.map((p) => p.key).join(","));
  ok("  and is counted as already on it", after.onList.map((p) => p.key).join(",") === "on-list");
  ok("someone Apollo has never seen stays in missing", after.missing.map((p) => p.key).join(",") === "unknown");
  ok("the three groups account for every plan",
    after.toAdd.length + after.onList.length + after.missing.length === plans.length);

  // The three matchers, in the platform's usual order.
  ok("matches on Apollo's own contact id", onApolloList(members({ ids: new Set(["b".repeat(24)]) }), plans[0]));
  ok("matches on email when the id is not on file",
    onApolloList(members({ emails: new Set(["unknown@acme.com"]) }), plans[2]));
  ok("matches on full name at the same company",
    onApolloList(members({ nameKeys: new Set(["jane roe::acme"]) }),
      P("x", { contact: "Jane Roe", company: "Acme Inc.", email: "" })));
  ok("a first name alone never matches",
    !onApolloList(members({ nameKeys: new Set(["jane::acme"]) }),
      P("x", { contact: "Jane", company: "Acme", email: "" })));
  ok("a different company never matches",
    !onApolloList(members({ nameKeys: new Set(["jane roe::other"]) }),
      P("x", { contact: "Jane Roe", company: "Acme", email: "" })));
  ok("no members read means nobody is on the list", !onApolloList(null, plans[0]));
}

console.log(`\n${pass} / ${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
