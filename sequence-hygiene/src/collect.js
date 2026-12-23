// Sequence Control: connector layer. Calls the viewer's own claude.ai connectors through the
// Artifact `mcp` capability, keeps Apollo inside its rate limits, checkpoints progress so a run
// can stop and resume, and hands normalized data to the rules engine.
(function (root) {
  const R = root.SH_RULES;
  const SERVERS = {
    apollo: "Apollo.io",
    hubspot: "HubSpot",
    echo: "Echo MCP",
    switchboard: "WiredCIO Switchboard",
    m365: "Microsoft 365",
  };
  // Apollo tools that spend credits (enrichment, reveals, people/company database search). This tool
  // only reads your own Apollo records and sequences, which are free; anything matching is refused.
  const CREDIT_TOOL_RE = /enrich|_match|reveal|mixed_people|mixed_companies|people_api_search|bulk_create|contacts_create|accounts_create|job_postings|email_validation|phone_validation|agent_/;
  /** Credits Apollo says a call actually spent, from its mcp_credits block (0 when there is none). */
  function creditsSpent(o) {
    const c = o && typeof o === "object" ? o.mcp_credits : null;
    if (!c || typeof c !== "object") return 0;
    const v = [c.actual_spend, c.actual, c.credits_used, c.spent, c.consumed].find((x) => x != null);
    const n = typeof v === "object" && v ? Object.values(v).reduce((a, x) => a + (Number(x) || 0), 0) : Number(v) || 0;
    return n > 0 ? n : 0;
  }
  const MANIFEST = [
    { server: SERVERS.apollo, tools: ["apollo_emailer_campaigns_search", "apollo_contacts_search", "apollo_phone_calls_search",
      "apollo_emailer_messages_search", "apollo_emailer_campaigns_remove_or_stop_contact_ids", "apollo_emailer_campaigns_add_contact_ids",
      "apollo_tasks_search", "apollo_tasks_skip", "apollo_tasks_complete", "apollo_users_search", "apollo_emailer_campaigns_show"] },
    { server: SERVERS.hubspot, tools: ["search_crm_objects"] },
    { server: SERVERS.echo, tools: ["search_meetings"] },
    { server: SERVERS.switchboard, tools: ["get_company"] },
    { server: SERVERS.m365, tools: ["outlook_email_search", "outlook_calendar_search", "chat_message_search"] },
  ];
  const APOLLO_ALLOWED = new Set(MANIFEST[0].tools);
  // The Follow-ups tab (followups/) calls the viewer's connectors on its own, outside the Collector.
  // These are the extra tools it needs on top of MANIFEST; the page's publish grants both lists.
  // outlook_create_draft only saves a draft in Outlook, on a click. No send tool is granted, ever.
  const FOLLOWUPS_MANIFEST = [
    { server: SERVERS.apollo, tools: ["apollo_phone_calls_search", "apollo_users_search", "apollo_users_api_profile", "apollo_contacts_activity_history"] },
    { server: SERVERS.m365, tools: ["outlook_email_search", "outlook_create_draft", "get_granted_scopes"] },
    { server: "Trellus", tools: ["trellus_get_session", "trellus_bootstrap"] },
  ];
  // Data this tool cannot read, listed on every run. Trellus is not here: it is read from Apollo call notes.
  const ALWAYS_UNAVAILABLE = [
    { source: "HubSpot logged activity", reason: "Your HubSpot connection can read contacts, companies and deals, but not logged emails, calls, meetings and notes. Reconnect HubSpot in claude.ai Settings, Connectors, and approve the activity permissions to add them." },
  ];
  const HARD_DENIALS = new Set(["needs_reauth", "server_not_connected", "selection_required", "not_in_manifest", "blocked_by_policy", "approval_required", "not_granted", "capability_disabled", "capability_removed", "server_not_found"]);
  const FIXES = {
    needs_reauth: "Reconnect it in claude.ai Settings → Connectors.",
    server_not_connected: "Add it in claude.ai Settings → Connectors.",
    selection_required: "Choose which connector to use when claude.ai asks.",
    not_in_manifest: "It was turned off for this page. Turn it back on from the page's permissions menu.",
    approval_required: "Allow it when claude.ai asks.",
    blocked_by_policy: "Your organization blocks this tool.",
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Runs fn over items, `size` at a time. Every item settles before the first error is rethrown,
  // so finished work is never thrown away.
  async function pool(items, size, fn) {
    let i = 0, firstErr = null;
    const worker = async () => {
      while (i < items.length && !firstErr) {
        const item = items[i++];
        try { await fn(item); } catch (e) { if (!firstErr) firstErr = e; }
      }
    };
    await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
    if (firstErr) throw firstErr;
  }

  class SourceDown extends Error { constructor(source, code, msg) { super(msg); this.source = source; this.code = code; } }
  class BudgetHit extends Error { constructor(tool, resumeAt) { super(`Apollo limit reached for ${tool}`); this.tool = tool; this.resumeAt = resumeAt; } }
  class Stopped extends Error { constructor() { super("Stopped"); } }

  // Every JSON text block of a tool result. Some connectors (Microsoft 365) return one block per item.
  function blocks(result) {
    const out = [];
    for (const b of (result && result.content) || []) {
      if (b.type !== "text") continue;
      try { out.push(JSON.parse(b.text)); } catch { /* plain text block */ }
    }
    if (!out.length && result && result.payload && typeof result.payload === "object") out.push(result.payload);
    return out;
  }

  class Collector {
    constructor({ mcp, store, cfg, log }) {
      this.mcp = mcp; this.store = store; this.cfg = cfg; this.log = log || (() => {});
      this.down = {}; // source -> reason, for the whole run
      this.stopFlag = false;
      // Stop aborts reads in flight and wakes anything waiting, so it takes effect in seconds, not minutes.
      this.ac = typeof AbortController !== "undefined" ? new AbortController() : null;
      this.budget = { stamps: {} };
      this.inflight = {}; this.waiters = {};
    }
    // Per-source cap on calls in flight. Outlook (Microsoft Graph) throttles hard, so it gets 2.
    // Teams chat search is a separate Microsoft service, so it has its own lane of 2 and stops
    // queuing behind Outlook mail and calendar reads.
    async slot(key) {
      const cap = key === "m365" || key === "m365chat" ? 2 : 4;
      this.inflight[key] = this.inflight[key] || 0;
      while (this.inflight[key] >= cap) {
        if (this.stopFlag) throw new Stopped();
        await new Promise((r) => (this.waiters[key] = this.waiters[key] || []).push(r));
      }
      if (this.stopFlag) throw new Stopped();
      this.inflight[key] += 1;
    }
    free(key) {
      this.inflight[key] -= 1;
      const w = (this.waiters[key] || []).shift();
      if (w) w();
    }
    stop() {
      this.stopFlag = true;
      if (this.ac) this.ac.abort();
      for (const k of Object.keys(this.waiters)) { const ws = this.waiters[k] || []; this.waiters[k] = []; ws.forEach((w) => w()); }
    }
    // A wait that ends early when Stop is pressed.
    nap(ms) {
      if (this.stopFlag) return Promise.reject(new Stopped());
      return new Promise((res, rej) => {
        const t = setTimeout(done, ms);
        const sig = this.ac && this.ac.signal;
        function done() { if (sig) sig.removeEventListener("abort", onAbort); res(); }
        function onAbort() { clearTimeout(t); rej(new Stopped()); }
        if (sig) sig.addEventListener("abort", onAbort, { once: true });
      });
    }
    noteLimit(e) { this.limitUntil = this.limitUntil || {}; this.limitUntil[e.tool] = Math.max(this.limitUntil[e.tool] || 0, e.resumeAt); }

    async loadBudget() { this.budget = (await this.store.get("budget")) || { stamps: {} }; }
    async saveBudget() { await this.store.set("budget", this.budget); }
    spend(tool) {
      const lim = (this.cfg.budgets || {})[tool];
      if (!lim) return;
      const now = Date.now();
      const arr = (this.budget.stamps[tool] || []).filter((t) => now - t < 86400000);
      const hour = arr.filter((t) => now - t < 3600000);
      if (hour.length >= lim.hour) throw new BudgetHit(tool, hour[0] + 3600000);
      if (arr.length >= lim.day) throw new BudgetHit(tool, arr[0] + 86400000);
      arr.push(now);
      this.budget.stamps[tool] = arr;
    }
    budgetLeft(tool) {
      const lim = (this.cfg.budgets || {})[tool];
      const now = Date.now();
      const arr = (this.budget.stamps[tool] || []).filter((t) => now - t < 3600000);
      return lim ? lim.hour - arr.length : Infinity;
    }

    // One connector call. Read-only calls get one retry when the error says a retry may work.
    async call(key, tool, input, { write = false } = {}) {
      if (this.stopFlag) throw new Stopped();
      if (key === "apollo" && CREDIT_TOOL_RE.test(tool)) throw new Error(`Blocked: ${tool} spends Apollo credits, and this tool never does.`);
      // Allow-list too: an Apollo tool this page doesn't list is refused, so a new credit tool can't slip past the name check.
      if (key === "apollo" && !APOLLO_ALLOWED.has(tool)) throw new Error(`Blocked: ${tool} isn't one of the free Apollo tools this page uses.`);
      if (key === "apollo" && this.creditTrip) throw new SourceDown("apollo", "credit_spend", this.creditTrip);
      const server = SERVERS[key];
      if (this.down[key]) throw new SourceDown(key, "down", this.down[key]);
      if (key === "apollo") {
        // Once Apollo says a tool is at its hourly limit, don't ask again until it resets.
        const until = (this.limitUntil || {})[tool];
        if (until && until > Date.now()) throw new BudgetHit(tool, until);
        try { this.spend(tool); } catch (e) { if (e instanceof BudgetHit) this.noteLimit(e); throw e; }
      }
      const lane = key === "m365" && tool === "chat_message_search" ? "m365chat" : key;
      await this.slot(lane);
      try { return await this.callInner(key, server, tool, input, write); }
      catch (e) { if (e instanceof BudgetHit) this.noteLimit(e); throw e; }
      finally { this.free(lane); }
    }
    // Reads get a time limit and stop with the Stop button. Writes never do: a cancelled write has an unknown outcome.
    readOpts() {
      const sigs = [];
      if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) sigs.push(AbortSignal.timeout(this.readTimeoutMs || 90000));
      if (this.ac) sigs.push(this.ac.signal);
      if (!sigs.length) return undefined;
      return { signal: sigs.length > 1 && AbortSignal.any ? AbortSignal.any(sigs) : sigs[sigs.length - 1] };
    }
    async callInner(key, server, tool, input, write) {
      let throttled = 0;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (this.stopFlag) throw new Stopped();
        try {
          // Reads get a time limit so one slow source can't stall a whole check. Writes never do:
          // a cancelled write has an unknown outcome.
          const opts = write ? { cache: false } : this.readOpts();
          const res = await this.mcp.callTool(server, tool, input, opts);
          const bl = blocks(res);
          // Tripwire: Apollo reports credit spend in an mcp_credits block. None of our tools should ever
          // spend any; if one does, stop every Apollo call for the rest of this check and say why.
          if (key === "apollo") {
            const spent = Math.max(creditsSpent(res.payload), ...bl.map(creditsSpent), 0);
            if (spent > 0) {
              this.creditTrip = `Apollo reported ${spent} credit${spent === 1 ? "" : "s"} spent by ${tool}. Apollo reads are stopped for this check so nothing else is spent. Tell Claude which check this was.`;
              this.down[key] = this.creditTrip;
              if (this.onCredit) this.onCredit(tool, spent);
            }
          }
          return { payload: res.payload, blocks: bl };
        } catch (e) {
          if (this.stopFlag) throw new Stopped();
          const code = (e && e.code) || "upstream_error";
          if (HARD_DENIALS.has(code)) {
            this.down[key] = `${server}: ${FIXES[code] || e.message || code}`;
            throw new SourceDown(key, code, this.down[key]);
          }
          const text = `${(e && e.message) || ""} ${JSON.stringify((e && e.result) || "")}`;
          // A source asking us to slow down (Microsoft Graph 429 and similar): wait as asked, then retry.
          if (!write && key !== "apollo" && /RATE_LIMITED|TooManyRequests|Too many requests|\b429\b/i.test(text) && throttled < 4) {
            const m = text.match(/(?:retryAfterSeconds|graphRetryAfterSeconds)\\?"?\s*:\s*(\d+)/) || text.match(/wait of (\d+) seconds/i);
            const waitS = Math.min(m ? Number(m[1]) : 30, 120);
            throttled += 1; attempt -= 1;
            if (this.onWait) this.onWait(`${server} asked to slow down; waiting ${waitS}s`);
            await this.nap(waitS * 1000 + Math.random() * 1500);
            continue;
          }
          if (key === "apollo" && /RATE_LIMIT|maximum number of api calls/i.test(text)) {
            const m = text.match(/retry_after_seconds\\?"?\s*:\s*(\d+)/) || text.match(/Wait (\d+) seconds/i);
            // A per-minute limit asks for a few seconds: wait that out and carry on instead of pausing the check.
            const secs = m ? Number(m[1]) : null;
            if (secs != null && secs <= 90 && throttled < 6) {
              throttled += 1; attempt -= 1;
              if (this.onWait) this.onWait(`Apollo asked to slow down; waiting ${secs}s`);
              await this.nap((secs + 1) * 1000 + Math.random() * 1000);
              continue;
            }
            throw new BudgetHit(tool, Date.now() + ((m ? Number(m[1]) : 3600) + 30) * 1000);
          }
          if (!write && e && (e.retryable || code === "cancelled") && attempt === 0) { await this.nap(Math.min(e.retryAfterMs || 1500, 60000) + Math.random() * 800); continue; }
          throw Object.assign(new Error(`${server} ${tool}: ${e && e.message ? e.message : code}`), { code });
        }
      }
    }
  }

  // ---------- Apollo ----------
  const CONTACT_FIELDS = [{ contacts: ["id", "name", "first_name", "last_name", "email", "email_status", "title", "organization_name",
    "contact_stage_id", "email_unsubscribed", "call_opted_out", "owner_id", "last_activity_date", "typed_custom_fields", "deals",
    { account: ["id", "name", "domain"] },
    { contact_campaign_statuses: ["id", "emailer_campaign_id", "emailer_campaign_name", "status", "added_at", "finished_at",
      "current_step_position", "inactive_reason", "send_email_from_email_account_id", "added_by_user_id", "emailer_campaign_archived"] }] }];

  async function listSequences(col) {
    const out = {};
    for (let page = 1; page < 40; page++) {
      const { payload } = await col.call("apollo", "apollo_emailer_campaigns_search", { page: String(page), per_page: "50" });
      for (const s of (payload && payload.emailer_campaigns) || []) {
        out[s.id] = {
          id: s.id, name: s.name, active: !!s.active, archived: !!s.archived, owner: s.user_id,
          numSteps: s.num_steps || (s.emailer_steps || []).length,
          steps: (s.emailer_steps || []).map((x) => ({ position: x.position, type: x.type })),
          delivered: s.unique_delivered || 0, scheduled: s.unique_scheduled || 0, link: s.sequence_url,
        };
      }
      const pg = payload && payload.pagination;
      if (!pg || page >= pg.total_pages) break;
    }
    return out;
  }

  // One sequence in full: steps, touches (A/B), and each email template's subject and AI prompts.
  // READ ONLY. The Prompts screen never writes to Apollo.
  async function sequenceDetail(col, id) {
    const { payload } = await col.call("apollo", "apollo_emailer_campaigns_show", { id });
    if (!payload || !payload.emailer_campaign) throw new Error("Apollo returned no sequence");
    return payload;
  }

  // Teammates in the Apollo account, so each sequence can show its owner by name.
  async function listUsers(col) {
    const out = {};
    for (let page = 1; page < 10; page++) {
      const { payload } = await col.call("apollo", "apollo_users_search", { page, per_page: 100 });
      for (const u of (payload && payload.users) || []) out[u.id] = u.name || [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email || "";
      const pg = payload && payload.pagination;
      if (!pg || page >= pg.total_pages) break;
    }
    return out;
  }

  async function sequenceContacts(col, seqId, onPage) {
    const people = [];
    let total = null;
    for (let page = 1; page <= 500; page++) {
      const { payload } = await col.call("apollo", "apollo_contacts_search", { emailer_campaign_ids: [seqId], per_page: 100, page, fields: CONTACT_FIELDS });
      for (const c of (payload && payload.contacts) || []) people.push(R.adaptApolloContact(c));
      const pg = payload && payload.pagination;
      total = pg ? pg.total_entries : people.length;
      if (onPage) onPage(people.length, total);
      if (!pg || page >= pg.total_pages) break;
    }
    if (total != null && people.length !== total) throw new Error(`Apollo returned ${people.length} of ${total} contacts in the sequence; run again to retry`);
    return people;
  }

  // Everything Apollo holds for one person, across every contact record that shares the email.
  // opts.dupLookup: also look for older contact records with the same email (one contacts search each;
  // Apollo allows 400 an hour account-wide, so this is only done for smaller lists).
  // opts.fast: one call lookup per record (longest call + outcome counts) instead of every call page.
  // opts.flags / opts.notes: emails and call summaries already read in bulk, keyed by Apollo contact id.
  async function apolloPerson(col, p, opts) {
    const o = opts || { dupLookup: true };
    p.duplicateRecords = [];
    const ids = new Set([p.apolloId]);
    // A person whose email had no second Apollo record a few days ago is not looked up again until that
    // window passes. Anyone who has ever had a duplicate is looked up fresh on every check.
    const dc = o.dupCache && o.dupCache.get(p.apolloId);
    const dupFresh = !!(dc && dc.dupNoneAt && o.dupReuseMs && Date.now() - dc.dupNoneAt < o.dupReuseMs && dc.dupEmail === p.email);
    p.dupFrom = dupFresh ? "no second record found on the last look" : "";
    if (p.email && o.dupLookup !== false && !dupFresh) {
      const { payload } = await col.call("apollo", "apollo_contacts_search", { q_keywords: p.email, per_page: 25, fields: CONTACT_FIELDS });
      const found = ((payload && payload.contacts) || []).some((raw) => R.normEmail(raw.email) === p.email && raw.id !== p.apolloId);
      if (!found && o.callCacheOut) o.callCacheOut.set(p.apolloId, { ...(o.callCacheOut.get(p.apolloId) || {}), dupNoneAt: Date.now(), dupEmail: p.email, at: Date.now() });
      for (const raw of (payload && payload.contacts) || []) {
        if (R.normEmail(raw.email) !== p.email || raw.id === p.apolloId) continue;
        const dup = R.adaptApolloContact(raw);
        ids.add(dup.apolloId);
        p.duplicateRecords = (p.duplicateRecords || []).concat({ id: dup.apolloId, link: dup.link });
        p.enrollments = p.enrollments.concat(dup.enrollments.filter((e) => !p.enrollments.some((x) => x.sequenceId === e.sequenceId && x.apolloContactId === e.apolloContactId)));
        p.deals = p.deals.concat(dup.deals);
        if (dup.unsubscribed) p.unsubscribed = true;
        if (dup.callOptedOut) p.callOptedOut = true;
        if (!p.stageId && dup.stageId) p.stageId = dup.stageId;
        if (dup.customText) p.customText = [p.customText, dup.customText].filter(Boolean).join(" | ");
      }
    }
    p.apolloIds = [...ids];
    p.calls = []; p.rejected = 0;
    if (o.fast) {
      for (const id of ids) {
        let summary;
        const lastAct = id === p.apolloId ? (p.lastActivity || null) : undefined;
        const cached = o.callCache && o.callCache.get(id);
        if (lastAct === null && !(o.notes && o.notes.get(id))) {
          // Apollo records no activity at all for this contact: no calls to look up.
          summary = { longest: null, facets: [] }; p.callsFrom = "no activity on record";
        } else if (cached && lastAct !== undefined && cached.lastActivity === lastAct) {
          summary = cached; p.callsFrom = "saved from an earlier check (no new activity since)";
        } else {
          const { payload } = await col.call("apollo", "apollo_phone_calls_search", { contact_id: id, per_page: 1, sort_by_field: "duration" });
          const lo = payload && payload.phone_calls && payload.phone_calls[0];
          if (lo && lo.contact_id && lo.contact_id !== id) p.rejected += 1;
          const keep = lo && (!lo.contact_id || lo.contact_id === id) ? lo : null;
          summary = {
            longest: keep && { id: keep.id, contact_id: keep.contact_id, phone_call_outcome_id: keep.phone_call_outcome_id, duration: keep.duration, start_time: keep.start_time, end_time: keep.end_time,
              caller_name: keep.caller_name, user_id: keep.user_id, emailer_campaign_id: keep.emailer_campaign_id, campaign_name: keep.campaign_name, inbound: keep.inbound, note_text: (keep.note_text || keep.note || "").slice(0, 1500) },
            facets: ((payload && payload.faceting && payload.faceting.phone_call_stats_facets) || []).filter((f) => f.count > 0).map((f) => ({ value: f.value, count: f.count })),
          };
          if (o.callCacheOut && lastAct !== undefined) o.callCacheOut.set(id, { ...(o.callCacheOut.get(id) || {}), ...summary, lastActivity: lastAct, at: Date.now() });
        }
        p.calls.push(...R.callsFromSummary(id, summary, col.cfg).map(trimCall));
        for (const n of ((o.notes && o.notes.get(id)) || []).slice(0, 8)) {
          if (p.calls.some((x) => x.id === n.id)) continue;
          // This call is already in the outcome counts: swap one counted placeholder for the real call.
          const k = p.calls.findIndex((x) => String(x.id).startsWith("outcome-") && x.outcomeId && x.outcomeId === n.outcomeId);
          if (k >= 0) p.calls.splice(k, 1);
          p.calls.push(trimCall(n));
        }
      }
      p.emails = [];
      for (const id of ids) for (const e of (o.flags && o.flags.get(id)) || []) p.emails.push(e);
      return;
    }
    for (const id of ids) {
      for (let page = 1; page <= 4; page++) {
        const { payload } = await col.call("apollo", "apollo_phone_calls_search", { contact_id: id, per_page: 50, page });
        for (const raw of (payload && payload.phone_calls) || []) {
          const r = R.adaptApolloCall(raw, [id]);
          if (r.ok) p.calls.push(trimCall(r.call)); else p.rejected += 1;
        }
        const pg = payload && payload.pagination;
        if (!pg || page >= pg.total_pages) break;
      }
    }
    p.emails = [];
    if (p.email) {
      for (let page = 1; page <= 3; page++) {
        const { payload } = await col.call("apollo", "apollo_emailer_messages_search", { q_keywords: p.email, per_page: "50", page: String(page) });
        for (const raw of (payload && payload.emailer_messages) || []) {
          const r = R.adaptApolloMessage(raw, [...ids]);
          if (r.ok) p.emails.push(r.email); else p.rejected += 1;
        }
        const pg = payload && payload.pagination;
        if (!pg || page >= pg.total_pages) break;
      }
    }
  }
  function trimCall(c) { return { ...c, summary: (c.summary || "").slice(0, 800) }; }

  // ---------- company-level sources ----------
  // Who to ask Outlook and Teams about: the company domain once, plus every address in the company that is
  // not on that domain (a personal email, or a second domain after a rebrand), each by its exact sender.
  function senderPlan(company, freeDomain) {
    const dom = !freeDomain && company.domain ? R.lc(company.domain) : null;
    const addrs = [...new Set([...(company.emails || [])].filter(Boolean).map((e) => R.lc(e).trim()))]
      .filter((e) => e && (!dom || !e.endsWith("@" + dom)));
    return { dom, addrs };
  }
  async function companySources(col, company, cfg, bulk, opts) {
    const light = opts && opts.light; // everyone at this company is already a remove: skip the slow per-company lookups
    // company: {key, name, domain, emails:Set, people:[{uid,nameKey,email}]}
    const found = { sources: [], personMeetings: {}, personMail: {}, personTeams: {}, personClient: {}, personDeals: {}, checks: {} };
    const freeDomain = R.isFree(company.domain, cfg);
    // One person with a personal email and no company name: only their own mail, Teams and calendar apply.
    const personOnly = !!company.personOnly;
    const sameCo = (name, domain) => (company.key && R.companyKey(name) === company.key) || (!freeDomain && domain && R.normDomain(domain) === company.domain);

    // Switchboard: deals, proposals, client rooms
    if (light) found.checks.Switchboard = { state: "checked", skipped: true };
    else if (!personOnly) try {
      if (company.name) {
        const { payload } = await col.call("switchboard", "get_company", { company: company.name });
        for (const raw of (payload && payload.companies) || []) {
          const c = R.adaptSwitchboardCompany(raw);
          if (!sameCo(c.name, c.domain)) continue;
          for (const d of c.deals) {
            const client = d.won || R.isActiveRoom(d.clientRoom);
            found.sources.push({ companyKey: company.key, domain: freeDomain ? null : company.domain, kind: client ? "client" : "contact", reason: R.dealReason(d), source: "Switchboard", at: d.at, link: d.link, dealState: R.dealState(d) });
          }
        }
      }
      found.checks.Switchboard = { state: "checked" };
    } catch (e) { found.checks.Switchboard = failState(e); }

    // Echo: recorded sales and delivery meetings (from the bulk pull when there is one)
    if (personOnly) { /* no company to look up */ }
    else if (bulk && bulk.echo) {
      for (const m of bulk.echo.get(company.key) || []) {
        if (m.track !== "Sales" && m.track !== "Delivery") continue;
        found.sources.push({ companyKey: company.key, domain: freeDomain ? null : company.domain, kind: m.track === "Delivery" ? "client" : "contact", reason: `Echo ${m.track.toLowerCase()} meeting "${m.title}"`, source: "Echo", at: m.at, link: m.link });
        for (const pp of company.people) if (pp.nameKey && m.people.includes(pp.nameKey)) (found.personMeetings[pp.uid] = found.personMeetings[pp.uid] || []).push({ title: m.title, at: m.at, link: m.link, source: "Echo", type: m.type });
      }
      found.checks.Echo = { state: "checked" };
    } else try {
      if (company.name) {
        const { payload } = await col.call("echo", "search_meetings", { company: company.name, limit: 50 });
        for (const raw of (payload && payload.meetings) || []) {
          const m = R.adaptEchoMeeting(raw);
          if (m.track === "Internal" || m.companyKey !== company.key) continue;
          found.sources.push({ companyKey: company.key, domain: freeDomain ? null : company.domain, kind: m.track === "Delivery" ? "client" : "contact", reason: `Echo ${m.track.toLowerCase()} meeting "${m.title}"`, source: "Echo", at: m.at, link: m.link });
          for (const pp of company.people) if (pp.nameKey && m.people.includes(pp.nameKey)) {
            (found.personMeetings[pp.uid] = found.personMeetings[pp.uid] || []).push({ title: m.title, at: m.at, link: m.link, source: "Echo", type: m.type });
          }
        }
      }
      found.checks.Echo = { state: "checked" };
    } catch (e) { found.checks.Echo = failState(e); }

    // HubSpot: company lifecycle + deals (from the bulk pull when there is one)
    if (personOnly) { /* no company to look up */ }
    else if (bulk && bulk.hubspot) {
      const hits = [...(bulk.hubspot.byKey.get(company.key) || []), ...(!freeDomain && company.domain ? bulk.hubspot.byDomain.get(company.domain) || [] : [])];
      for (const hc of [...new Map(hits.map((h) => [h.id, h])).values()]) {
        const client = hc.lifecycle === "customer";
        if (client) found.sources.push({ companyKey: company.key, domain: freeDomain ? null : company.domain, kind: "client", reason: `HubSpot lifecycle stage is Customer (${hc.name})`, source: "HubSpot", link: hc.link });
        if (hc.numDeals > 0) {
          // The bulk list only carries a deal count; read the deals so each shows open or closed and when.
          let deals = null;
          try { deals = await hubspotDeals(col, "companies", hc.id); } catch { deals = null; }
          if (deals && deals.length) for (const d of deals) found.sources.push({ companyKey: company.key, domain: freeDomain ? null : company.domain, kind: d.won ? "client" : "contact", reason: R.dealReason(d), source: "HubSpot", at: d.at, link: d.link, dealState: R.dealState(d) });
          else found.sources.push({ companyKey: company.key, domain: freeDomain ? null : company.domain, kind: "contact", reason: `HubSpot company has ${hc.numDeals} deal${hc.numDeals === 1 ? "" : "s"} (${hc.name}); open or closed couldn't be read`, source: "HubSpot", link: hc.link });
        } else if (!client) found.sources.push({ companyKey: company.key, domain: freeDomain ? null : company.domain, kind: "contact", reason: `HubSpot company record (${hc.name})`, source: "HubSpot", link: hc.link });
      }
      found.checks.HubSpot = { state: "checked" };
    } else try {
      const q = !freeDomain && company.domain ? company.domain : company.name;
      if (q) {
        const { payload } = await col.call("hubspot", "search_crm_objects", { objectType: "COMPANY", query: q, limit: 10,
          properties: ["name", "domain", "lifecyclestage", "num_associated_deals"], chatInsights: { userIntent: "Check whether a company is a client or has deals", satisfaction: "NEUTRAL" } });
        for (const raw of (payload && payload.results) || []) {
          const hc = R.adaptHubspotCompany(raw, payload.urlTemplate);
          if (!sameCo(hc.name, hc.domain)) continue;
          if (hc.lifecycle === "customer") found.sources.push({ companyKey: company.key, domain: freeDomain ? null : company.domain, kind: "client", reason: `HubSpot lifecycle stage is Customer (${hc.name})`, source: "HubSpot", link: hc.link });
          if (hc.numDeals > 0) {
            for (const d of await hubspotDeals(col, "companies", hc.id)) {
              found.sources.push({ companyKey: company.key, domain: freeDomain ? null : company.domain, kind: d.won ? "client" : "contact", reason: R.dealReason(d), source: "HubSpot", at: d.at, link: d.link, dealState: R.dealState(d) });
            }
          }
        }
      }
      found.checks.HubSpot = { state: "checked" };
    } catch (e) { found.checks.HubSpot = failState(e); }

    // Apollo calls and stages for anyone at the company (from the bulk reads)
    for (const [label, idx] of [["calls", bulk && bulk.calls], ["stages", bulk && bulk.stages]]) {
      if (!idx || personOnly) continue;
      const hits = [...(idx.byKey.get(company.key) || []), ...(!freeDomain && company.domain ? idx.byDomain.get(company.domain) || [] : [])];
      for (const e of [...new Set(hits)]) found.sources.push({ ...e, companyKey: company.key, domain: freeDomain ? null : company.domain });
      found.checks[label === "calls" ? "Apollo calls (company)" : "Apollo stages (company)"] = { state: "checked" };
    }

    // Outlook: anything they (or anyone at their domain) wrote to us, in each mailbox
    if (light) found.checks.Outlook = { state: "checked", skipped: true };
    else try {
      const mailboxes = [null].concat(cfg.extraMailboxes || []);
      const { dom, addrs } = senderPlan(company, freeDomain);
      const senders = (dom ? [dom] : []).concat(addrs);
      for (const box of mailboxes) {
        for (const sender of senders) {
          const input = { sender, limit: 25 };
          if (box) input.mailboxOwnerEmail = box;
          const { blocks: bl } = await col.call("m365", "outlook_email_search", input);
          for (const raw of bl.filter((b) => b && b.id && b.sender)) {
            const m = R.adaptOutlookMail(raw, box || "your mailbox");
            const person = company.people.find((pp) => pp.email && pp.email === m.from);
            if (person) (found.personMail[person.uid] = found.personMail[person.uid] || []).push(m);
            else if (!m.autoReply && !freeDomain && m.from.endsWith(`@${company.domain}`)) {
              found.sources.push({ companyKey: company.key, domain: company.domain, kind: "contact", reason: `${m.fromName || m.from} wrote to us: "${m.subject}"`, source: `Outlook (${m.mailbox})`, at: m.at, link: m.link });
            }
          }
        }
      }
      found.checks.Outlook = { state: "checked" };
    } catch (e) { found.checks.Outlook = failState(e); }

    // Teams: any chat message sent by someone at this company.
    if (light) found.checks.Teams = { state: "checked", skipped: true };
    else try {
      // One search for the whole company domain (Teams' sender filter takes a domain), instead of one per person.
      // Then each address off that domain (a personal one like gmail, or a second company domain) is searched
      // by its exact sender, so strangers there never count.
      const { dom, addrs } = senderPlan(company, freeDomain);
      const senders = (dom ? [dom] : []).concat(addrs);
      for (const sender of senders) {
        const byDomain = sender === dom;
        const { blocks: bl } = await col.call("m365", "chat_message_search", { query: "*", sender, limit: byDomain ? 25 : 10, offset: 0 });
        for (const raw of bl.filter((b) => b && b.id && b.from)) {
          const m = R.adaptTeamsMessage(raw);
          if (byDomain ? !(m.from || "").endsWith("@" + dom) : m.from !== sender) continue;
          // A person with no company to file under (a personal email and no company name) gets it as their own.
          const solo = personOnly && company.people.find((pp) => pp.email && pp.email === m.from);
          if (solo) { (found.personTeams[solo.uid] = found.personTeams[solo.uid] || []).push(m); continue; }
          found.sources.push({ companyKey: company.key, domain: freeDomain ? null : company.domain, kind: "contact", reason: `${m.fromName || m.from} messaged us on Teams: "${m.text.slice(0, 120)}"`, source: "Teams", at: m.at, link: m.link });
        }
      }
      found.checks.Teams = { state: "checked" };
    } catch (e) { found.checks.Teams = failState(e); }
    return found;
  }

  // ---------- bulk company data (one pass per run instead of one call per company) ----------
  async function bulkEcho(col, onProgress) {
    const meetings = [];
    for (const track of ["Sales", "Delivery"]) {
      let until = null;
      for (let page = 0; page < 30; page++) {
        const input = { track, limit: 100 };
        if (until) input.until = until;
        const { payload } = await col.call("echo", "search_meetings", input);
        const batch = (payload && payload.meetings) || [];
        meetings.push(...batch);
        if (onProgress) onProgress(meetings.length);
        if (batch.length < 100) break;
        const oldest = batch.map((m) => m.started_at).sort()[0];
        const next = oldest ? oldest.slice(0, 10) : null;
        if (!next || next === until) break;
        until = next;
      }
    }
    const byKey = new Map();
    const seen = new Set();
    for (const raw of meetings) {
      if (seen.has(raw.id)) continue;
      seen.add(raw.id);
      const m = R.adaptEchoMeeting(raw);
      if (!m.companyKey || m.companyKey === "unlinked") continue;
      if (!byKey.has(m.companyKey)) byKey.set(m.companyKey, []);
      byKey.get(m.companyKey).push(m);
    }
    return byKey;
  }
  async function bulkHubspot(col) {
    const byKey = new Map(), byDomain = new Map();
    let offset = 0;
    for (let page = 0; page < 50; page++) {
      const input = { objectType: "COMPANY", limit: 200, properties: ["name", "domain", "lifecyclestage", "num_associated_deals"],
        filterGroups: [{ filters: [{ propertyName: "lifecyclestage", operator: "EQ", value: "customer" }] }, { filters: [{ propertyName: "num_associated_deals", operator: "GT", value: "0" }] }],
        chatInsights: { userIntent: "Find client and deal companies to clean a prospecting sequence", satisfaction: "NEUTRAL" } };
      if (offset) input.offset = offset;
      const { payload } = await col.call("hubspot", "search_crm_objects", input);
      const results = (payload && payload.results) || [];
      for (const raw of results) {
        const c = R.adaptHubspotCompany(raw, payload.urlTemplate);
        if (c.key) { if (!byKey.has(c.key)) byKey.set(c.key, []); byKey.get(c.key).push(c); }
        if (c.domain) { if (!byDomain.has(c.domain)) byDomain.set(c.domain, []); byDomain.get(c.domain).push(c); }
      }
      offset = payload && payload.offset;
      if (!results.length || !offset || (payload.total != null && offset >= payload.total)) break;
    }
    return { byKey, byDomain };
  }

  // Every Apollo call whose outcome or written (Trellus) summary shows we reached someone, found by
  // searching call notes. Reading all calls (tens of thousands, mostly No Answer) would use Apollo's
  // whole hourly allowance; the note search returns only calls that have something written.
  async function bulkCalls(col, cfg, onProgress) {
    const byKey = new Map(), byDomain = new Map(), byContact = new Map(), seen = new Set(), items = [];
    let read = 0;
    const add = (map, k, e) => { if (!k) return; if (!map.has(k)) map.set(k, []); map.get(k).push(e); };
    for (const kw of cfg.callKeywords || []) {
      for (let page = 1; page <= (cfg.callKeywordPages || 10); page++) {
        const { payload } = await col.call("apollo", "apollo_phone_calls_search", { q_keywords: kw, per_page: 100, page, sort_by_field: "start_time" });
        const calls = (payload && payload.phone_calls) || [];
        for (const raw of calls) {
          if (seen.has(raw.id)) continue;
          seen.add(raw.id); read += 1;
          const r = R.adaptApolloCall(raw, [raw.contact_id]);
          if (!r.ok) continue;
          const cls = R.classifyCall(r.call, cfg);
          if (!(cls.connected || (cls.effect === "remove" && cls.status !== "touched"))) continue;
          const c = raw.contact || {}, acc = raw.account || {};
          const e = { fromPersonId: raw.contact_id, kind: "contact", source: r.call.trellusUrl ? "Trellus summary (in Apollo call note)" : "Apollo calls",
            reason: `${c.name || "A colleague"} (${c.title || "contact"}): ${cls.reason}`, at: r.call.at, link: r.call.trellusUrl || r.call.link, inferred: !!cls.inferred };
          add(byKey, R.companyKey(c.organization_name || acc.name || ""), e);
          add(byDomain, R.normDomain(acc.domain || "") || R.emailDomain(c.email || ""), e);
          add(byContact, raw.contact_id, r.call);
          items.push({ k: R.companyKey(c.organization_name || acc.name || ""), d: R.normDomain(acc.domain || "") || R.emailDomain(c.email || ""), e, call: { ...r.call, summary: (r.call.summary || "").slice(0, 1500) } });
        }
        if (onProgress) onProgress(read);
        const pg = payload && payload.pagination;
        if (!pg || page >= pg.total_pages || !calls.length) break;
      }
    }
    return { byKey, byDomain, byContact, items };
  }
  // Rebuild the bulk call index from saved items (so a resume or a re-check doesn't read it again).
  function bulkCallsFromItems(items) {
    const byKey = new Map(), byDomain = new Map(), byContact = new Map();
    const add = (map, k, e) => { if (!k) return; if (!map.has(k)) map.set(k, []); map.get(k).push(e); };
    for (const it of items || []) { add(byKey, it.k, it.e); add(byDomain, it.d, it.e); add(byContact, it.e.fromPersonId, it.call); }
    return { byKey, byDomain, byContact, items: items || [] };
  }
  // Replies, bounces, unsubscribes and spam blocks, read once per sequence instead of once per person.
  async function bulkMessageFlags(col, seqIds, onProgress) {
    const byContact = new Map();
    let n = 0;
    for (const sid of seqIds) {
      for (const flag of ["replied", "bounced", "unsubscribed", "spam_blocked"]) {
        for (let page = 1; page <= 20; page++) {
          const { payload } = await col.call("apollo", "apollo_emailer_messages_search", { emailer_campaign_id: sid, emailer_message_stats: [flag], per_page: "100", page: String(page) });
          const msgs = (payload && payload.emailer_messages) || [];
          for (const raw of msgs) {
            if (!raw.contact_id) continue;
            const r = R.adaptApolloMessage({ ...raw, emailer_campaign_id: raw.emailer_campaign_id || sid, replied: raw.replied || flag === "replied", bounced: raw.bounced || flag === "bounced", unsubscribe: raw.unsubscribe || flag === "unsubscribed", spam_blocked: raw.spam_blocked || flag === "spam_blocked" }, [raw.contact_id]);
            if (!r.ok) continue;
            if (!byContact.has(raw.contact_id)) byContact.set(raw.contact_id, []);
            if (!byContact.get(raw.contact_id).some((x) => x.id === r.email.id)) byContact.get(raw.contact_id).push(r.email);
            n += 1;
          }
          const pg = payload && payload.pagination;
          if (!pg || page >= pg.total_pages || !msgs.length) break;
        }
      }
      if (onProgress) onProgress(n);
    }
    return byContact;
  }
  async function bulkStageContacts(col, cfg) {
    const byKey = new Map(), byDomain = new Map();
    const add = (map, k, e) => { if (!k) return; if (!map.has(k)) map.set(k, []); map.get(k).push(e); };
    // Only stages that make a company count as engaged (live or closed), the same as a colleague found
    // one by one (rule 8 via isContactMade). Review + Email is "contacted" and never engages a company.
    const stageIds = Object.keys(cfg.removeStages || {}).filter((id) => R.stageEngagesCompany(cfg.removeStages[id]));
    if (!stageIds.length) return { byKey, byDomain };
    for (let page = 1; page <= 20; page++) {
      const { payload } = await col.call("apollo", "apollo_contacts_search", { contact_stage_ids: stageIds, per_page: 100, page,
        fields: [{ contacts: ["id", "name", "title", "email", "organization_name", "contact_stage_id", { account: ["name", "domain"] }] }] });
      for (const c of (payload && payload.contacts) || []) {
        if (!R.stageEngagesCompany(cfg.removeStages[c.contact_stage_id])) continue;
        const e = { fromPersonId: c.id, kind: "contact", source: "Apollo contacts", reason: `${c.name || "A colleague"} is at Apollo stage ${cfg.removeStages[c.contact_stage_id] || "?"}`, link: `https://app.apollo.io/#/contacts/${c.id}` };
        add(byKey, R.companyKey(c.organization_name || (c.account && c.account.name) || ""), e);
        add(byDomain, R.normDomain((c.account && c.account.domain) || "") || R.emailDomain(c.email || ""), e);
      }
      const pg = payload && payload.pagination;
      if (!pg || page >= pg.total_pages) break;
    }
    return { byKey, byDomain };
  }

  // The deals on one HubSpot company or contact, each with open/closed, won and dates.
  async function hubspotDeals(col, objectType, id) {
    const { payload } = await col.call("hubspot", "search_crm_objects", { objectType: "DEAL", limit: 20,
      filterGroups: [{ associatedWith: [{ objectType, operator: "EQUAL", objectIdValues: [Number(id)] }] }],
      properties: ["dealname", "dealstage", "closedate", "createdate", "hs_is_closed", "hs_is_closed_won"], chatInsights: { userIntent: "Check whether a prospect's deals are open or closed, and when", satisfaction: "NEUTRAL" } });
    return ((payload && payload.results) || []).map((rd) => R.adaptHubspotDeal(rd, payload.urlTemplate));
  }
  // HubSpot contact record: client lifecycle or deals on the person.
  // HubSpot contacts for many emails at once: 100 to a search (HubSpot's IN filter) instead of one search
  // per person. Returns email -> [{ raw, urlTemplate }]. Throws if any search fails or comes back cut
  // short, so the caller falls back to one search per person rather than missing a contact.
  const HS_IN_MAX = 100;
  async function hubspotContactsByEmail(col, emails) {
    const list = [...new Set(emails.map(R.normEmail).filter(Boolean))];
    const found = new Map();
    const chunks = [];
    for (let i = 0; i < list.length; i += HS_IN_MAX) chunks.push(list.slice(i, i + HS_IN_MAX));
    await pool(chunks, 2, async (chunk) => {
      const { payload } = await col.call("hubspot", "search_crm_objects", { objectType: "CONTACT", limit: 200,
        filterGroups: [{ filters: [{ propertyName: "email", operator: "IN", values: chunk }] }],
        properties: ["email", "lifecyclestage", "num_associated_deals"], chatInsights: { userIntent: "Check whether contacts are clients or have deals", satisfaction: "NEUTRAL" } });
      const results = (payload && payload.results) || [];
      if (payload && payload.total != null && payload.total > results.length) throw new Error("HubSpot returned part of a batch");
      for (const raw of results) {
        const e = R.normEmail(raw && raw.properties && raw.properties.email);
        if (e) found.set(e, (found.get(e) || []).concat({ raw, urlTemplate: payload.urlTemplate }));
      }
    });
    return found;
  }
  // pre: the result of hubspotContactsByEmail for this run; without it, the person is searched on their own.
  async function hubspotPerson(col, p, pre) {
    if (!p.email) return;
    let hits;
    if (pre) hits = pre.get(R.normEmail(p.email)) || [];
    else {
      const { payload } = await col.call("hubspot", "search_crm_objects", { objectType: "CONTACT", query: p.email, limit: 5,
        properties: ["email", "lifecyclestage", "num_associated_deals"], chatInsights: { userIntent: "Check whether a contact is a client or has deals", satisfaction: "NEUTRAL" } });
      hits = ((payload && payload.results) || []).map((raw) => ({ raw, urlTemplate: payload.urlTemplate }));
    }
    for (const { raw, urlTemplate } of hits) {
      const hc = R.adaptHubspotContact(raw, urlTemplate);
      if (hc.email !== p.email) continue;
      if (hc.lifecycle === "customer") p.clientFlags = (p.clientFlags || []).concat({ reason: "HubSpot lifecycle stage is Customer", source: "HubSpot", link: hc.link });
      if (hc.numDeals > 0) {
        let deals = null;
        try { deals = await hubspotDeals(col, "contacts", hc.id); } catch { deals = null; }
        p.deals = (p.deals || []).concat(deals && deals.length ? deals
          : [{ source: "HubSpot", name: `${hc.numDeals} deal${hc.numDeals > 1 ? "s" : ""} on the HubSpot contact (open or closed couldn't be read)`, stage: "", closed: false, won: false, link: hc.link }]);
      }
    }
  }

  // Outlook calendar, once per run: every event with someone outside Wired CIO.
  const OWN_DOMAINS = ["wiredcio.com", "wired-cio.com", "wiredcio.co", "wiredcio.us", "wiredcio.net", "grandstrategygroup.com"];
  async function calendarIndex(col, cfg, onProgress) {
    const byEmail = new Map(), byDomain = new Map(), seen = new Set();
    const months = cfg.calendarMonths || 24;
    const end = new Date(); end.setMonth(end.getMonth() + 3);
    const total = months + 3;
    let done = 0;
    const month = async (m) => {
      const to = new Date(end); to.setMonth(end.getMonth() - m);
      const from = new Date(to); from.setMonth(to.getMonth() - 1);
      for (let offset = 0; offset <= 1000; offset += 25) {
        const { blocks: bl } = await col.call("m365", "outlook_calendar_search", { query: "*", afterDateTime: from.toISOString(), beforeDateTime: to.toISOString(), limit: 25, offset });
        const events = bl.filter((b) => b && b.id && b.attendees);
        for (const raw of events) {
          const ev = R.adaptCalendarEvent(raw);
          if (ev.cancelled || seen.has(ev.id)) continue;
          seen.add(ev.id);
          const external = ev.attendees.filter((a) => a.includes("@") && !OWN_DOMAINS.includes(a.split("@")[1]));
          for (const a of external) {
            if (!byEmail.has(a)) byEmail.set(a, []);
            byEmail.get(a).push(ev);
            const d = a.split("@")[1];
            if (!byDomain.has(d)) byDomain.set(d, []);
            if (!byDomain.get(d).includes(ev)) byDomain.get(d).push(ev);
          }
        }
        const more = bl.find((b) => b && b.nextOffset != null);
        if (!more) break;
      }
      done += 1;
      if (onProgress) onProgress(done, total);
    };
    await pool(Array.from({ length: total }, (_, m) => m), 2, month);
    return { byEmail, byDomain };
  }

  function failState(e) {
    if (e instanceof BudgetHit || e instanceof Stopped) throw e;
    return { state: "error", reason: e && e.message ? e.message : "error" };
  }

  // ---------- writes ----------
  // Live sequence status for people already in a check: one contacts search per 100 ids (READ ONLY, 0 credits).
  // Returns {apolloContactId: enrollments[]} in the same shape a check stores.
  const LIVE_FIELDS = [{ contacts: ["id", { contact_campaign_statuses: ["id", "emailer_campaign_id", "emailer_campaign_name", "status", "added_at", "finished_at",
    "current_step_position", "inactive_reason", "send_email_from_email_account_id", "added_by_user_id", "emailer_campaign_archived"] }] }];
  async function liveEnrollments(col, contactIds, onPage) {
    const ids = [...new Set(contactIds.filter((x) => typeof x === "string" && x))];
    const out = {};
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      const { payload } = await col.call("apollo", "apollo_contacts_search", { contact_ids: chunk, per_page: 100, page: 1, fields: LIVE_FIELDS });
      for (const c of (payload && payload.contacts) || []) out[c.id] = R.adaptApolloContact(c).enrollments;
      if (onPage) onPage(Math.min(i + 100, ids.length), ids.length);
    }
    return out;
  }

  async function removeOrStop(col, contactIds, sequenceId, mode, reason) {
    const input = { contact_ids: contactIds, emailer_campaign_ids: [sequenceId], mode };
    if (mode === "stop") input.stop_reason = reason || "Sequence Control";
    return col.call("apollo", "apollo_emailer_campaigns_remove_or_stop_contact_ids", input, { write: true });
  }
  async function addToSequence(col, contactIds, sequenceId, mailbox, status) {
    return col.call("apollo", "apollo_emailer_campaigns_add_contact_ids", {
      id: sequenceId, emailer_campaign_id: sequenceId, contact_ids: contactIds, send_email_from_email_account_id: mailbox, status: status || "active",
    }, { write: true });
  }

  // ---------- Skip steps ----------
  async function sequenceTasks(col, seqId, onPage) {
    const tasks = [];
    let total = 0, dropped = 0;
    for (let page = 1; page <= 100; page++) {
      const { payload } = await col.call("apollo", "apollo_tasks_search", { emailer_campaign_id: seqId, task_status: "scheduled", per_page: 100, page, sort_by_field: "task_due_at", sort_ascending: true });
      for (const raw of (payload && payload.tasks) || []) { const t = R.adaptApolloTask(raw, seqId); if (t) tasks.push(t); else dropped += 1; }
      const pg = payload && payload.pagination;
      total = pg ? pg.total_entries : tasks.length;
      if (onPage) onPage(tasks.length, total);
      if (!pg || page >= pg.total_pages) break;
    }
    // Paging can shift while reading; keep each task once.
    const seen = new Set();
    return { tasks: tasks.filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true))), total, dropped };
  }
  // Complete = the step was really done (call placed, message sent). Apollo then moves the
  // person to the next step, which can send that step's automatic email.
  async function completeTask(col, taskId, note) {
    return col.call("apollo", "apollo_tasks_complete", note ? { id: taskId, note } : { id: taskId }, { write: true });
  }
  async function skipTask(col, taskId, note) {
    return col.call("apollo", "apollo_tasks_skip", note ? { id: taskId, note } : { id: taskId }, { write: true });
  }

  // ---------- grouping and guesses (pure, used by the page) ----------
  // People grouped into the companies the company-level sources check. A personal email with no company
  // name still gets an entry of its own, so their Outlook, Teams and calendar are checked.
  function companiesOf(people, cfg) {
    const map = new Map();
    for (const p of people) {
      const free = R.isFree(p.domain, cfg);
      const id = !free && p.domain ? `d:${p.domain}` : p.companyKey ? `n:${p.companyKey}` : p.email ? `e:${p.email}` : null;
      if (!id) continue;
      if (!map.has(id)) map.set(id, { id, key: p.companyKey, name: p.company, domain: free ? "" : p.domain, emails: new Set(), people: [], ...(id.startsWith("e:") ? { personOnly: true } : {}) });
      const c = map.get(id);
      if (p.email) c.emails.add(p.email);
      c.people.push({ uid: p.apolloId, nameKey: R.nameKey(p.first, p.last, p.name), email: p.email });
    }
    return [...map.values()];
  }
  // The product a sequence name points to. Whole words only: "erp" sits inside "Enterprise" and
  // "Interpreting". "Dynamics 365" on its own is not Microsoft 365.
  function guessProduct(name) {
    const n = name || "";
    // Whole words, but "Dynamics365", "D365Sales", "BusinessCentral" and "ERPs" still count.
    const dyn = /dynamics|\bd\s*365|business\s*central|\berps?\b|\bcrms?\b/i.test(n);
    if (dyn && /m365|\b365\b|azure|licens|copilot|office/i.test(n.replace(/(?:dynamics|\bd)\s*365/gi, ""))) return "both";
    if (dyn) return "dynamics";
    if (/m365|365|azure|licens|copilot|office/i.test(n)) return "m365";
    return "";
  }
  // The people a pass still has to check: the pass's order (everyone, or the recheck list) from the cursor on.
  function peopleLeft(count, retryList, cursor) {
    return (retryList || Array.from({ length: count }, (_, k) => k)).slice(cursor || 0);
  }

  root.SH_COLLECT = {
    SERVERS, MANIFEST, FOLLOWUPS_MANIFEST, ALWAYS_UNAVAILABLE, OWN_DOMAINS, Collector, pool, SourceDown, BudgetHit, Stopped, blocks,
    listSequences, sequenceContacts, apolloPerson, companySources, bulkEcho, bulkHubspot, bulkCalls, bulkCallsFromItems, bulkMessageFlags, bulkStageContacts, hubspotPerson, hubspotContactsByEmail, calendarIndex, removeOrStop, liveEnrollments, addToSequence, sequenceTasks, skipTask, completeTask, listUsers, sequenceDetail, CREDIT_TOOL_RE, APOLLO_ALLOWED, creditsSpent,
    companiesOf, guessProduct, peopleLeft, senderPlan,
  };
})(typeof window !== "undefined" ? window : globalThis);
