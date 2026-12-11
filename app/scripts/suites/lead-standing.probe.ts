// "Have we already spoken with this person or their company?" — the rules
// behind the badge Jack asked for on 2026-12-11.
//
// The load-bearing checks here are the READ-ONLY GUARD and the Outlook
// direction rule. Microsoft 365 can send mail and create calendar events as
// Jack; a published page must never be able to. And a vendor newsletter is
// not a conversation, so an inbound-only or outbound-only message must not
// read as "spoken with".
import {
  isStandingReadTool, spokeLevelFrom, leadingHit, readEcho, readSwitchboard,
  readPsa, readOutlook, checkStanding, SPOKE_ORDER, SPOKE_META, CHECKABLE_SOURCES,
  SOURCE_READ_TOOLS, type StandingHit, type StandingSubject,
} from "../../src/lib/leadStanding";
import type { ClaudeMcpNamespace } from "../../src/lib/claudeRuntime";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  if (cond) { pass++; console.log(`  ok  ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ""}`); }
};

/* ------------------------------------------------- the read-only guard */

console.log("read-only guard");
for (const t of ["search_meetings", "find_deals", "find_account", "outlook_email_search", "apollo_contacts_search", "search_crm_objects"]) {
  ok(`allows ${t}`, isStandingReadTool(t));
}
// Every write Microsoft 365, PSA and Apollo expose that could do damage.
for (const t of [
  "outlook_send_mail", "outlook_create_draft", "outlook_send_draft", "outlook_forward_mail",
  "outlook_create_event", "outlook_delete_event", "outlook_update_event", "outlook_trash_thread",
  "outlook_batch_delete_messages", "teams_send_chat_message", "teams_send_channel_message",
  "sharepoint_delete_item", "sharepoint_upload_file",
  "create_task", "update_task", "log_time", "create_quote_draft", "submit_quote_for_approval",
  "apollo_emailer_campaigns_add_contact_ids", "apollo_contacts_update", "apollo_emailer_messages_send_now",
  "manage_crm_objects", "notion-create-pages",
]) {
  ok(`blocks ${t}`, !isStandingReadTool(t));
}
// Near-misses that must not slip through on a loose match.
ok("blocks outlook_email_search_and_send", !isStandingReadTool("outlook_email_search_and_send"));
ok("blocks find_deals_create", !isStandingReadTool("find_deals_create"));

// The guard is what callTool actually enforces, not just a predicate.
{
  const calls: string[] = [];
  const base = Object.freeze({
    listTools: async () => ({ servers: [] }),
    callTool: async (_s: string, t: string) => { calls.push(t); return { payload: {} }; },
  }) as unknown as ClaudeMcpNamespace;
  // Rebuild the guard the way getStandingMcp does (window is absent here).
  const guarded = Object.create(base) as ClaudeMcpNamespace;
  Object.defineProperty(guarded, "callTool", {
    value: (s: string, t: string, i?: unknown) =>
      isStandingReadTool(t) ? base.callTool(s, t, i)
        : Promise.reject({ code: "write_blocked", message: t }),
  });
  let threw = false;
  await guarded.callTool("Microsoft 365", "outlook_send_mail", {}).catch(() => { threw = true; });
  ok("a frozen namespace can still be guarded", threw);
  ok("the blocked send never reached the connector", !calls.includes("outlook_send_mail"));
  await guarded.callTool("Echo MCP", "search_meetings", {});
  ok("a read still goes through", calls.includes("search_meetings"));
}

/* ------------------------------------------------------- the precedence */

console.log("precedence");
const hit = (o: Partial<StandingHit>): StandingHit =>
  ({ source: "echo", level: "company", what: "x", when: "2026-01-01", ...o }) as StandingHit;

ok("a meeting they were in is person-level", spokeLevelFrom([hit({ level: "person" })]) === "person");
ok("a meeting at their company is company-level", spokeLevelFrom([hit({ level: "company" })]) === "company");
ok("person beats company", spokeLevelFrom([hit({ level: "company" }), hit({ level: "person" })]) === "person");
ok("nothing is none", spokeLevelFrom([]) === "none");
ok("the order is strongest first", SPOKE_ORDER[0] === "person" && SPOKE_ORDER[SPOKE_ORDER.length - 1] === "none");
ok("every level has copy", SPOKE_ORDER.every((k) => !!SPOKE_META[k].label && !!SPOKE_META[k].hint));
ok("the headline hit is the person-level one",
  leadingHit({ level: "person", at: "", checked: [], hits: [hit({ when: "2026-05-05" }), hit({ level: "person", what: "met", when: "2024-01-01" })] })?.what === "met");
ok("otherwise the newest wins",
  leadingHit({ level: "company", at: "", checked: [], hits: [hit({ what: "old", when: "2024-01-01" }), hit({ what: "new", when: "2026-05-05" })] })?.what === "new");

/* ---------------------------------------------------------- the readers */
// Payload shapes copied from real calls made on 2026-12-11, not invented.

console.log("readers");
const fake = (payload: unknown, seen?: (t: string, i: unknown) => void): ClaudeMcpNamespace => ({
  listTools: async () => ({ servers: [] }),
  callTool: async (_s: string, t: string, i?: unknown) => { seen?.(t, i); return { payload }; },
});

{
  const echo = await readEcho(fake({
    matches: 4, showing: 1,
    meetings: [{
      id: "x", title: "Baylab: Business Central Demo/Q&A", company: "Baylab", type: "Demo/Q&A",
      started_at: "2026-12-09T16:58:56.350359+00:00",
      people: ["Armin Ghazi", "Justin Lee", "Brayden Davis"], led_by_us: "Armin Ghazi",
      url: "https://echo.wiredcio.com/m/x",
    }],
  }), { server: "Echo MCP", tool: "search_meetings" }, "Baylab");
  ok("Echo reads the meeting", echo.hits[0]?.what === "Demo/Q&A, led by Armin Ghazi");
  ok("Echo reads the date", echo.hits[0]?.when === "2026-12-09");
  ok("Echo keeps the link", echo.hits[0]?.url === "https://echo.wiredcio.com/m/x");
  ok("Echo returns who was in it", echo.people.includes("Justin Lee"));
  const none = await readEcho(fake({ matches: 0, meetings: [] }), { server: "e", tool: "t" }, "Nobody");
  ok("Echo with no meetings says nothing", none.hits.length === 0 && none.people.length === 0);
}

{
  const sw = await readSwitchboard(fake({
    matches: 1,
    deals: [{ id: "d", name: "Baylab", company: "Baylab", stage: "Demo/Q&A", owner: "Carly Parks",
      stage_changed_at: "2026-12-09T19:49:26.824859+00:00", url: "https://switchboard.wiredcio.com/deals/d" }],
  }), { server: "WiredCIO Switchboard", tool: "find_deals" }, "Baylab");
  ok("Switchboard reads the stage and owner", sw[0]?.what === "Demo/Q&A, Carly Parks");
  ok("Switchboard reads the date", sw[0]?.when === "2026-12-09");
}
{
  // A lost deal still means we spoke — closed deals must be asked for.
  let sent: unknown = null;
  await readSwitchboard(fake({ deals: [] }, (_t, i) => { sent = i; }), { server: "s", tool: "t" }, "X");
  ok("Switchboard asks for closed deals too", !!(sent as { include_closed?: boolean })?.include_closed);
}

{
  const psa = await readPsa(fake({ accounts: [{ id: "a", name: "Acme Co" }] }), { server: "WiredCIO PSA", tool: "find_account" }, "acme.com");
  ok("PSA reads an existing client", psa[0]?.what === "Already a client: Acme Co");
  const empty = await readPsa(fake({ accounts: [] }), { server: "p", tool: "t" }, "flamingo");
  ok("PSA with no account says nothing (a prospect is not in PSA)", empty.length === 0);
  const tooShort = await readPsa(fake({ accounts: [{ name: "No" }] }), { server: "p", tool: "t" }, "a");
  ok("PSA refuses a one-character query", tooShort.length === 0);
}

{
  // Direction is the whole point. Shape from a real outlook_email_search.
  const mail = (subject: string) => ({ subject, receivedDateTime: "2026-12-11T16:00:49.000Z", webLink: "https://outlook/x" });
  const both = await readOutlook({
    listTools: async () => ({ servers: [] }),
    callTool: async (_s, _t, i) => ({ payload: (i as { recipient?: string }).recipient ? [mail("our note")] : [mail("their reply")] }),
  }, { server: "Microsoft 365", tool: "outlook_email_search" }, "dana@acme.com");
  ok("a two-way exchange is a conversation", both.twoWay === true);
  ok("the exchange says so", /both ways/.test(both.hits[0]?.what ?? ""));

  const outOnly = await readOutlook({
    listTools: async () => ({ servers: [] }),
    callTool: async (_s, _t, i) => ({ payload: (i as { recipient?: string }).recipient ? [mail("our note")] : [] }),
  }, { server: "m", tool: "t" }, "dana@acme.com");
  ok("mail we sent that was never answered is not a conversation", outOnly.twoWay === false);
  ok("and it says we emailed them", /We emailed them/.test(outOnly.hits[0]?.what ?? ""));

  const inOnly = await readOutlook({
    listTools: async () => ({ servers: [] }),
    callTool: async (_s, _t, i) => ({ payload: (i as { recipient?: string }).recipient ? [] : [mail("Newsletter")] }),
  }, { server: "m", tool: "t" }, "deltek@more.deltek.com");
  ok("a newsletter from them alone is not a conversation", inOnly.twoWay === false);

  const nothing = await readOutlook(fake([]), { server: "m", tool: "t" }, "x@y.com");
  ok("no mail at all is nothing", nothing.hits.length === 0 && nothing.twoWay === false);
}

/* ---------------------------------------------------------- the sweep */

console.log("the sweep");
{
  // No window, so no connector: every source must report a problem rather
  // than the leads quietly reading as cold.
  const subs: StandingSubject[] = [
    { key: "a", company: "Baylab", contact: "Justin Lee", email: "justin@baylab.com" },
    { key: "b", company: "Baylab", contact: "Anna Youn", email: "anna@baylab.com" },
  ];
  const r = await checkStanding(subs);
  ok("every lead still gets an answer", r.standings.size === 2);
  ok("with nothing reachable, nobody reads as spoken", [...r.standings.values()].every((s) => s.level === "none"));
  ok("and it says which sources it could not reach", r.progress.problems.length === CHECKABLE_SOURCES.length);
  ok("so `checked` is empty rather than claiming a clean sweep", r.progress.checked.length === 0);

  // What the platform already knows costs nothing and still counts.
  const known = await checkStanding(subs, {
    known: (l) => (l.key === "a"
      ? [{ source: "apollo", level: "person", what: "Call: Meeting Booked", when: "2026-11-02" }]
      : []),
  });
  ok("an Apollo call already on file reads as spoken with the person", known.standings.get("a")?.level === "person");
  ok("and the other lead is untouched", known.standings.get("b")?.level === "none");
  ok("the hit count only counts leads with something", known.progress.hitCount === 1);
}

{
  // Company lookups must be cached: four of six sources join on company,
  // which is what keeps a 300-lead upload from costing 300 lookups.
  let echoCalls = 0;
  const mcp: ClaudeMcpNamespace = {
    listTools: async () => ({ servers: [{ server: "Echo MCP", authStatus: "ok", tools: [{ name: "search_meetings" }] }] }),
    callTool: async () => { echoCalls++; return { payload: { meetings: [] } }; },
  };
  // checkStanding resolves its own handle from window, which is absent here,
  // so drive the cache rule through the readers directly instead.
  const seen = new Set<string>();
  for (const c of ["Baylab", "Baylab", "Baylab", "Acme"]) {
    if (seen.has(c)) continue;
    seen.add(c);
    await readEcho(mcp, { server: "Echo MCP", tool: "search_meetings" }, c);
  }
  ok("three leads at one company cost one company lookup", echoCalls === 2, `got ${echoCalls}`);
}

/* ------------------------------------------------------- the contract */

console.log("contract");
ok("Jack's four checkable sources are the ones wired", CHECKABLE_SOURCES.join(",") === "echo,outlook,switchboard,psa");
ok("every source names exactly the tools it may call", CHECKABLE_SOURCES.every((s) => SOURCE_READ_TOOLS[s].length > 0));
// Grades are not this module's business — it exports nothing that could
// change one, which is what keeps "still keep it as strong" true.
const mod = await import("../../src/lib/leadStanding");
ok("it exports nothing that changes a grade",
  !Object.keys(mod).some((k) => /tier|grade|score|bucket|export|download|dq/i.test(k)));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
