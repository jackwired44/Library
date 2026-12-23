// Sequence Control: the rules engine. Pure functions only. No network, no DOM.
// Raw connector payloads are turned into one normalized shape by the adapt* functions,
// then evaluateRun() applies every rule and returns buckets, statuses, findings and totals.
(function (root) {
  const DAY = 86400000;

  // ---------- normalizing ----------
  const lc = (s) => (s == null ? "" : String(s)).trim().toLowerCase();
  function normEmail(e) { const v = lc(e); return v.includes("@") ? v : ""; }
  function emailDomain(e) { const v = normEmail(e); return v ? v.split("@")[1] : ""; }
  function normDomain(d) {
    let v = lc(d).replace(/^https?:\/\//, "").replace(/^www\./, "");
    return v.split("/")[0];
  }
  const SUFFIXES = new Set(["inc", "incorporated", "llc", "l l c", "ltd", "limited", "corp", "corporation", "co",
    "company", "plc", "lp", "llp", "pc", "pllc", "the", "gmbh", "sa", "ag", "bv"]);
  function companyKey(name) {
    let v = lc(name).replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
    const parts = v.split(" ").filter((p) => p && !SUFFIXES.has(p));
    return parts.join(" ");
  }
  function nameKey(first, last, full) {
    const f = lc(first), l = lc(last);
    const v = f || l ? `${f} ${l}` : lc(full);
    return v.replace(/[^a-z ]+/g, "").replace(/\s+/g, " ").trim();
  }
  function isFree(domain, cfg) { return !domain || (cfg.freeDomains || []).map(lc).includes(lc(domain)); }
  // A date with no time ("2027-03-31") is that calendar day in local time, the same as every date shown on screen.
  const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  const toMs = (s) => {
    if (!s) return null;
    const m = typeof s === "string" && DATE_ONLY_RE.exec(s.trim());
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
    const t = Date.parse(s); return Number.isNaN(t) ? null : t;
  };

  // ---------- adapters (raw connector payload -> normalized) ----------
  function adaptApolloContact(raw) {
    const acc = raw.account || {};
    const custom = raw.typed_custom_fields && typeof raw.typed_custom_fields === "object"
      ? Object.values(raw.typed_custom_fields).filter((v) => typeof v === "string").join(" | ") : "";
    const email = normEmail(raw.email);
    return {
      apolloId: raw.id,
      name: raw.name || [raw.first_name, raw.last_name].filter(Boolean).join(" "),
      first: raw.first_name || "", last: raw.last_name || "",
      email, emailStatus: lc(raw.email_status),
      title: raw.title || "",
      company: raw.organization_name || acc.name || "",
      companyKey: companyKey(raw.organization_name || acc.name || ""),
      domain: normDomain(acc.domain || "") || emailDomain(email),
      accountId: acc.id || raw.account_id || null,
      accountName: acc.name || "",
      stageId: raw.contact_stage_id || null,
      unsubscribed: !!raw.email_unsubscribed,
      callOptedOut: !!raw.call_opted_out,
      ownerId: raw.owner_id || null,
      lastActivity: raw.last_activity_date || null,
      customText: custom,
      enrollments: (raw.contact_campaign_statuses || []).map((s) => ({
        sequenceId: s.emailer_campaign_id, sequenceName: s.emailer_campaign_name || "",
        status: lc(s.status), addedAt: s.added_at || null, finishedAt: s.finished_at || null,
        step: s.current_step_position ?? null, reason: s.inactive_reason || s.finished_reason || "",
        archived: !!s.emailer_campaign_archived, mailbox: s.send_email_from_email_account_id || null,
        addedBy: s.added_by_user_id || null, apolloContactId: raw.id,
      })),
      deals: (raw.deals || []).map((d) => ({
        source: "Apollo", id: d.id, name: d.name || "Apollo deal", stage: d.stage_name || "",
        // closed_date on an open Apollo deal is the expected close date, not something that happened.
        closed: !!d.is_closed, won: !!d.is_won, at: (d.is_closed ? d.closed_date : null) || d.created_at || null,
        closedAt: d.is_closed ? d.closed_date || null : null, openedAt: d.created_at || null,
        link: d.id ? `https://app.apollo.io/#/opportunities/${d.id}` : null,
      })),
      link: `https://app.apollo.io/#/contacts/${raw.id}`,
    };
  }

  const TRELLUS_RE = /https:\/\/app\.trellus\.ai\/\S+/i;
  function splitCallNote(note) {
    const text = note || "";
    const m = text.match(TRELLUS_RE);
    const summary = text
      .replace(TRELLUS_RE, "")
      .replace(/Recording:\s*/gi, "")
      .replace(/Called\s+\+?[\d\s().-]+\s*\([A-Z_ ]+\)\.?/g, "")
      .replace(/\s+/g, " ").trim();
    return { trellusUrl: m ? m[0].replace(/[).,]+$/, "") : null, summary };
  }

  // Returns {ok:false} for a call whose contact_id is not the contact we asked about (the call
  // search can hand back calls for other people, so every result is verified).
  function adaptApolloCall(raw, expectedIds) {
    const ids = new Set([].concat(expectedIds || []));
    if (!raw || !ids.has(raw.contact_id)) return { ok: false, reason: "call belongs to another contact" };
    const { trellusUrl, summary } = splitCallNote(raw.note_text || raw.note);
    return {
      ok: true,
      call: {
        id: raw.id, contactId: raw.contact_id, outcomeId: raw.phone_call_outcome_id || null,
        durationSec: Number(raw.duration) || 0, summary, trellusUrl,
        at: raw.start_time || raw.end_time || null, caller: raw.caller_name || raw.user_id || "",
        sequenceId: raw.emailer_campaign_id || null, sequenceName: raw.campaign_name || "",
        step: raw.campaign_position ?? null, inbound: !!raw.inbound,
        link: `https://app.apollo.io/#/contacts/${raw.contact_id}`,
      },
    };
  }

  function adaptApolloMessage(raw, expectedIds) {
    const ids = new Set([].concat(expectedIds || []));
    if (!raw || !ids.has(raw.contact_id)) return { ok: false, reason: "email belongs to another contact" };
    return {
      ok: true,
      email: {
        id: raw.id, contactId: raw.contact_id, sequenceId: raw.emailer_campaign_id || null,
        status: lc(raw.status), delivered: !!raw.delivered, opened: !!raw.opened, replied: !!raw.replied,
        bounced: !!raw.bounced, unsubscribed: !!raw.unsubscribe, spamBlocked: !!raw.spam_blocked,
        subject: (raw.variant && raw.variant.subject) || raw.subject || "",
        at: raw.completed_at || raw.sent_at || raw.due_at || raw.created_at || null,
        link: raw.emailer_campaign_id ? `https://app.apollo.io/#/sequences/${raw.emailer_campaign_id}` : null,
      },
    };
  }

  const AUTO_REPLY_RE = /\b(automatic reply|auto(?:matic)?[- ]?reply|autoreply|out of (?:the )?office|ooo|undeliverable|delivery status notification|delivery (?:failure|failed|has failed)|failure notice|mail delivery (?:failed|subsystem)|returned mail|away from the office|on vacation|postmaster|address verified|verify your (?:email|address)|confirm your (?:email|address|subscription)|read receipt|read:)\b/i;
  // Mail from a machine (bounces, verifications, no-reply senders) is never a person writing to us.
  const SYSTEM_SENDER_RE = /^(?:postmaster|mailer[-_.]?daemon|no[-_.]?reply|do[-_.]?not[-_.]?reply|donotreply|bounce\w*|notifications?|autoresponder|auto[-_.]?reply|mailbot|system|alerts?)@/i;
  function adaptOutlookMail(raw, mailbox) {
    const from = lc(raw.sender);
    return {
      id: raw.id, from, fromName: raw.senderName || "", subject: raw.subject || "",
      at: raw.receivedDateTime || raw.sentDateTime || null, link: raw.webLink || null,
      mailbox: mailbox || "me", autoReply: AUTO_REPLY_RE.test(raw.subject || "") || SYSTEM_SENDER_RE.test(from) || /^postmaster\b/i.test(raw.senderName || ""),
    };
  }
  function adaptTeamsMessage(raw) {
    const f = raw.from || {};
    return { id: raw.id, from: lc(f.email), fromName: f.displayName || "", text: String(raw.summary || "").replace(/\s+/g, " ").trim(),
      at: raw.createdDateTime || null, link: raw.webUrl || null };
  }
  function adaptCalendarEvent(raw) {
    const att = (raw.attendees || []).map(lc);
    if (raw.organizer) att.push(lc(raw.organizer));
    return {
      id: raw.id, subject: raw.subject || "", at: raw.start && raw.start.dateTime ? raw.start.dateTime : null,
      attendees: [...new Set(att)], cancelled: !!raw.isCancelled, link: raw.webLink || null,
    };
  }
  function adaptEchoMeeting(raw) {
    return {
      id: raw.id, title: raw.title || "", company: raw.company || "", companyKey: companyKey(raw.company || ""),
      track: raw.track || "", type: raw.type || "", at: raw.started_at || null,
      people: (raw.people || []).map((p) => nameKey("", "", p)), link: raw.url || null,
    };
  }
  // Deal status in plain words: open or closed (won / lost), with the date it closed or opened.
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // Local time, the same as the dates under Why and Last touch, so the reason and the date line agree.
  function shortDate(s) { const t = toMs(s); if (!t) return ""; const d = new Date(t); return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; }
  function dealState(d) { return d.won ? "Closed won" : d.closed ? (d.lost ? "Closed lost" : "Closed") : "Open"; }
  function dealReason(d) {
    const when = d.closed ? (d.closedAt ? ` ${shortDate(d.closedAt)}` : ", close date not recorded") : (d.openedAt ? `, opened ${shortDate(d.openedAt)}` : d.changedAt ? `, in this stage since ${shortDate(d.changedAt)}` : "");
    return `${d.source} deal "${d.name}": ${dealState(d)}${when}${d.stage ? ` (stage: ${d.stage})` : ""}`;
  }
  // "won" (also "closedwon"), never "won't" ("Proposal - won't proceed yet" is an open deal).
  const SB_WON_RE = /won(?![a-z'’])/i;
  const SB_CLOSED_RE = /closed|lost|won(?![a-z'’])/i;
  // A Switchboard client room counts only when its status is exactly active ("inactive" is not).
  const isActiveRoom = (status) => /^\s*active\b/i.test(status || "");
  function adaptSwitchboardCompany(raw) {
    const deals = (raw.deals || []).map((d) => ({
      source: "Switchboard", id: d.id, name: d.name || raw.name || "Switchboard deal", stage: d.stage || "",
      closed: !!d.closed_on || SB_CLOSED_RE.test(d.stage || ""), won: SB_WON_RE.test(d.stage || ""), lost: /lost/i.test(d.stage || ""),
      closedAt: d.closed_on || (SB_CLOSED_RE.test(d.stage || "") ? d.stage_changed_at || null : null), openedAt: d.created_at || null, changedAt: d.stage_changed_at || null,
      at: d.closed_on || d.stage_changed_at || d.created_at || null, link: d.url || null,
      clientRoom: d.room_status || (d.room && d.room.status) || null,
    }));
    return { name: raw.name || "", key: companyKey(raw.name || ""), domain: normDomain(raw.domain || ""), deals };
  }
  function adaptHubspotCompany(raw, urlTemplate) {
    const p = raw.properties || {};
    return {
      id: raw.id, name: p.name || raw.displayName || "", key: companyKey(p.name || raw.displayName || ""),
      domain: normDomain(p.domain || ""), lifecycle: lc(p.lifecyclestage), numDeals: Number(p.num_associated_deals) || 0,
      link: urlTemplate ? urlTemplate.replace("{id}", raw.id) : null,
    };
  }
  function adaptHubspotDeal(raw, urlTemplate) {
    const p = raw.properties || {};
    return {
      source: "HubSpot", id: raw.id, name: p.dealname || raw.displayName || "HubSpot deal", stage: p.dealstage || "",
      closed: p.hs_is_closed === "true", won: p.hs_is_closed_won === "true", lost: p.hs_is_closed === "true" && p.hs_is_closed_won !== "true",
      // HubSpot's closedate on an open deal is the expected close date, not something that happened.
      closedAt: p.hs_is_closed === "true" ? p.closedate || null : null, openedAt: p.createdate || null,
      at: (p.hs_is_closed === "true" ? p.closedate : null) || p.createdate || null,
      link: urlTemplate ? urlTemplate.replace("{id}", raw.id) : null,
    };
  }
  function adaptHubspotContact(raw, urlTemplate) {
    const p = raw.properties || {};
    return {
      id: raw.id, email: normEmail(p.email), lifecycle: lc(p.lifecyclestage), numDeals: Number(p.num_associated_deals) || 0,
      link: urlTemplate ? urlTemplate.replace("{id}", raw.id) : null,
    };
  }

  // ---------- call classification (rules 1, 2, 3) ----------
  const GATE_RE = /\b(gatekeeper|receptionist|front[- ]desk|front office|operator|secretary|assistant|voice ?mail|left (?:a |her |him )?(?:message|vm)|no answer|did not answer|didn'?t answer|did not pick up|didn'?t pick up|unavailable|not available|not in (?:the office|today)|out of (?:the )?office|automated (?:system|attendant)|phone tree|ivr|dial[- ]by[- ]name|took (?:a |his |jack'?s |carly'?s )?(?:message|name|number)|pass (?:along|on) the message|transferred)\b/i;
  const DECLINE_RE = /\b(not interested|declined|no interest|not a fit|no need|do not (?:call|contact)|don'?t (?:call|contact)|asked (?:us |jack |carly )?not to|uninterested|happy with (?:their|the|our) current|already have (?:a|an) (?:partner|provider|msp)|no longer interested)\b/i;
  const MEETING_RE = /\b(booked|scheduled (?:a |an )?(?:meeting|call|demo|intro|discovery)|set (?:up )?(?:a |an )?(?:meeting|call|demo|time|intro)|agreed to (?:a |an )?(?:meeting|call|demo|intro)|calendar invite|sent (?:an? )?invite|meeting (?:on|for|next)|demo (?:on|for|next))\b/i;
  const ENGAGED_RE = /\b(quote|pricing|proposal|evaluat\w*|currently looking at|considering|requested (?:more )?(?:info|information|details)|asked (?:for|jack to|carly to|us to) (?:send|more|info|pricing)|send (?:over )?(?:info|information|details|pricing)|call (?:him|her|them) back|follow[- ]up (?:call|meeting) (?:on|for|next))\b/i;
  const SPOKE_RE = /\b(spoke (?:with|to)|talked (?:with|to)|conversation with|had a (?:great |good |brief |quick )?(?:call|conversation|chat)|discussed|connected with|reached (?:him|her|them)|(?:he|she|they) (?:said|mentioned|confirmed|explained|indicated|shared|noted)|told (?:jack|carly|us|him))\b/i;

  // Looks at a call's written summary (Trellus AI summary carried in the Apollo note).
  // Sentences about a gatekeeper or voicemail are set aside first, so "spoke to the receptionist"
  // never counts as a conversation with the prospect.
  // Sentences that say the prospect was NOT reached: someone else asked us to try again, our rep
  // chose not to hold, or the person is away. They are set aside like gatekeeper sentences.
  const NOT_REACHED_RE = /\b(call (?:him |her |them |back )?(?:back )?(?:later|tomorrow|next week|next time|another time|in the (?:morning|afternoon))|try (?:again|back|later)|to reach (?:him|her|them|[A-Z][a-z]+)|(?:wasn'?t|was not|is not|isn'?t) (?:in|there|available|at (?:his|her) desk)|declined to hold|chose not to hold|(?:is|was) on (?:california|pacific|eastern|central|mountain|east coast|west coast) time|(?:is|was) (?:out|away|travel+ing|on vacation|in a meeting))\b/i;
  const OUR_SIDE_RE = /\b(the rep|our rep|the agent|the caller|the sales rep|jack|carly|armin|wired cio)\b[^.]*\b(declined|decided|opted|chose)\b/i;
  // Sentences that say something did NOT happen ("No conversation with the prospect occurred",
  // "No meeting was booked", "cut off before any conversation") are set aside: they are evidence of
  // no contact, never of contact (found misread on real checks, Dec 23, 2026).
  const NEGATED_RE = /\b(?:no|not|never|without|nor|before any|neither|unable to|could ?n[o']t|did ?n[o']t|was ?n[o']t|were ?n[o']t)\b(?:\s+\S+){0,4}?\s+(?:direct\s+)?(?:conversation|meeting|call|demo|discussion|contact|next steps?|follow[- ]?ups?|booked|scheduled|reached|spoke|speak|talk(?:ed)?|engag\w*|connect(?:ed|ion)?|interaction|decision[- ]maker)\b|\b(?:was|were) not (?:booked|scheduled|reached|set)\b/i;
  // Someone other than the prospect picked up: not a conversation with them.
  const OTHER_PERSON_RE = /\b(?:spoke|talked) (?:with|to) (?:an? )?(?:unknown|unidentified|another|different|random) (?:person|individual|man|woman|employee|staff member|colleague)\b|\bsomeone (?:else|who) (?:answered|asked|picked up)\b/i;
  // A person who answered for the prospect (not a voicemail or a missed call).
  const GATE_PERSON_RE = /\b(gatekeeper|receptionist|front[- ]desk|front office|operator|secretary|assistant|someone (?:else|who) (?:answered|picked up))\b/i;
  // A sentence whose subject is a bare pronoun ("She said Mark handles IT"). Right after a gatekeeper
  // sentence it is still the gatekeeper talking, until a sentence names someone.
  // The prospect came on the line: put through, transferred, or they called back.
  const REACHED_RE = /\b(?:put (?:me |us |the call )?through|transferred (?:me|us|the call)?|connected me|patched (?:me )?through|called (?:me |us )?back|returned (?:my |our |the )?call|picked up)\b/i;
  const PRONOUN_LEAD_RE = /^(?:then |and |also |so |but )?(?:she|he|they|it|this person|that person|the person)\b/i;
  // A sentence about our side: our rep, or a subject-less line in a call note ("Mentioned we could
  // set up a demo", "The message offered pricing", "Jack will send pricing"). On a call logged as No
  // answer, Left voicemail or Gatekeeper it is what we said or plan, never the prospect engaging.
  const OUR_SUBJECT_RE = /^(?:then |and |also |so |but )?(?:jack|carly|armin|the rep|our rep|the agent|the caller|the sales rep|wired cio|we|i|(?:the |a |his |her |our )?(?:message|voice ?mail|vm|recording)|offered|introduced (?:myself|ourselves|wired)|left (?:a |my |our )?(?:voice ?mail|vm|message)|plans? to|going to|planning to|promised|followed up|following up|sent|send|sending|emailed|emailing)\b|^(?:then |and |also |so |but )?(?:mentioned|explained|noted) (?:we|our|that we|wired|a demo|pricing|the)\b/i;
  // Our rep had a real conversation ("Jack spoke with Pat"): kept even when the sentence starts with us.
  const TALKED_RE = /\b(spoke (?:with|to)|talked (?:with|to)|conversation with|had a (?:\w+ )?(?:call|conversation|chat) with|connected with|reached (?:him|her|them))\b/i;
  /** Reads a call summary. opts.unreached: the call was logged as No answer, Left voicemail or
   * Gatekeeper, so only a sentence that shows the prospect speaking can override it. */
  function analyzeCallSummary(text, opts) {
    const t = (text || "").trim();
    if (!t) return { kind: "none" };
    const unreached = !!(opts && opts.unreached);
    const sentences = t.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
    let carry = false; // still the gatekeeper (or the voicemail) talking
    const prospect = sentences.filter((s) => {
      const gate = GATE_RE.test(s);
      if (gate && !REACHED_RE.test(s)) { carry = unreached || GATE_PERSON_RE.test(s); return false; }
      if (gate) { carry = false; return false; }
      if (carry && PRONOUN_LEAD_RE.test(s) && !REACHED_RE.test(s)) return false;
      carry = false;
      if (unreached && OUR_SUBJECT_RE.test(s) && !TALKED_RE.test(s)) return false;
      return !NOT_REACHED_RE.test(s) && !OUR_SIDE_RE.test(s) && !OTHER_PERSON_RE.test(s) && (DECLINE_RE.test(s) || !NEGATED_RE.test(s));
    });
    const gateOnly = prospect.length < sentences.length;
    const body = prospect.join(" ");
    const quote = (re) => { const s = prospect.find((x) => re.test(x)); return s || ""; };
    if (DECLINE_RE.test(body)) return { kind: "declined", quote: quote(DECLINE_RE) };
    if (MEETING_RE.test(body)) return { kind: "meeting", quote: quote(MEETING_RE) };
    if (ENGAGED_RE.test(body)) return { kind: "engaged", quote: quote(ENGAGED_RE) };
    if (SPOKE_RE.test(body)) return { kind: "spoke", quote: quote(SPOKE_RE) };
    return { kind: gateOnly ? "gatekeeper" : "none" };
  }

  // -> {effect:'remove'|'review'|'touch', status, rule, reason, connected}
  function classifyCall(call, cfg) {
    const o = cfg.outcomes;
    const label = (cfg.outcomeLabels || {})[call.outcomeId] || (call.outcomeId ? "Unknown outcome" : "No disposition");
    const src = call.trellusUrl ? "Trellus summary (in Apollo call note)" : "Apollo call note";
    const fromSummary = (opts) => {
      const a = analyzeCallSummary(call.summary, opts);
      if (a.kind === "declined") return { inferred: true, effect: "remove", status: "closed", rule: 2, connected: true, reason: `Call logged "${label}" but the summary says they declined: "${a.quote}"`, source: src };
      if (a.kind === "meeting") return { inferred: true, effect: "remove", status: "live", rule: 2, connected: true, reason: `Call logged "${label}" but the summary shows a meeting or follow-up was set: "${a.quote}"`, source: src };
      if (a.kind === "engaged") return { inferred: true, effect: "remove", status: "live", rule: 2, connected: true, reason: `Call logged "${label}" but the summary shows they engaged: "${a.quote}"`, source: src };
      if (a.kind === "spoke") return { inferred: true, effect: "remove", status: "contacted", rule: 2, connected: true, reason: `Call logged "${label}" but the summary says they spoke: "${a.quote}"`, source: src };
      return null;
    };
    switch (call.outcomeId) {
      case o.meetingBooked: case o.infoRequested: case o.callBack: case o.pendingReview:
        return { effect: "remove", status: "live", rule: 1, connected: true, reason: `Call outcome: ${label}`, source: "Apollo calls" };
      case o.notInterested: case o.doNotContact:
        return { effect: "remove", status: "closed", rule: 1, connected: true, reason: `Call outcome: ${label}`, source: "Apollo calls" };
      // Wrong number is a bad phone, not a conversation: it never takes anyone out (Jack, Dec 10, 2026).
      // The summary is never read for it either: a misread summary once finished wrong numbers.
      case o.wrongNumber:
        return { effect: "touch", status: "touched", rule: 1, connected: false, reason: "Call outcome: Wrong number (bad phone, not a conversation)", source: "Apollo calls" };
      case o.gatekeeper: case o.noAnswer: case o.leftVoicemail:
        return fromSummary({ unreached: true }) || { effect: "touch", status: "touched", rule: 3, connected: false, reason: `Call: ${label}`, source: "Apollo calls" };
      case null: case undefined: case "": {
        if (call.durationSec >= cfg.longCallSec) return { effect: "remove", status: "contacted", rule: 2, connected: true, reason: `No-disposition call lasted ${fmtDur(call.durationSec)}`, source: "Apollo calls" };
        const s = fromSummary();
        if (s) return s;
        if (call.durationSec >= cfg.midCallSec && !call.summary) return { inferred: true, effect: "remove", status: "contacted", rule: 2, connected: true, reason: `No-disposition call lasted ${fmtDur(call.durationSec)} with no note`, source: "Apollo calls" };
        return { effect: "touch", status: "touched", rule: 2, connected: false, reason: "Call: No disposition", source: "Apollo calls" };
      }
      default:
        return fromSummary() || { effect: "review", status: "touched", rule: 1, connected: false, reason: "Call outcome not recognized; check it", source: "Apollo calls" };
    }
  }
  function fmtDur(s) { const m = Math.floor(s / 60), r = s % 60; return `${m}m ${String(r).padStart(2, "0")}s`; }

  // ---------- product fit (rule 17) ----------
  function kwRegex(list) {
    const parts = list.map((k) => k.trim()).filter(Boolean)
      .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"));
    return parts.length ? new RegExp(`(?:^|[^A-Za-z0-9])(?:${parts.join("|")})(?![A-Za-z0-9])`, "i") : null;
  }
  // Short all-caps tokens (NAV, GP, AX, ERP) only count when written in capitals.
  function hasKeyword(text, list) {
    const loose = list.filter((k) => !/^[A-Z&]{2,4}$/.test(k.trim()));
    const strict = list.filter((k) => /^[A-Z&]{2,4}$/.test(k.trim()));
    const r1 = kwRegex(loose);
    if (r1 && r1.test(text)) return true;
    return strict.some((k) => new RegExp(`(?:^|[^A-Za-z0-9])${k.replace(/&/g, "&")}(?![A-Za-z0-9])`).test(text));
  }
  // A sequence can be aimed at one product or both ("both" = Dynamics 365 and M365 / Azure).
  const productsOf = (product) => (product === "both" ? ["dynamics", "m365"] : product ? [product] : []);
  // Live call sequences for the product(s): with both, a call sequence for either one counts.
  function callSeqsOf(cfg, product) {
    const cs = cfg.callSequences || {};
    if (product === "both" && cs.both) return cs.both;
    return [...new Set(productsOf(product).flatMap((p) => cs[p] || []))];
  }
  function productFit(text, product, cfg) {
    if (!product) return null;
    const t = text || "";
    const mineList = productsOf(product);
    const mine = mineList.some((p) => hasKeyword(t, cfg.keywords[p] || []));
    const other = Object.keys(cfg.keywords).filter((p) => !mineList.includes(p)).find((p) => hasKeyword(t, cfg.keywords[p]));
    if (mine) return null;
    if (other) return { reason: `Notes point to ${other === "m365" ? "M365 / Azure" : "Dynamics"}, not this sequence's product` };
    return { reason: "No product signal in the notes" };
  }

  // ---------- evaluation ----------
  // Rule 8 status for a finish stage. Only live or closed stages make a whole company count as engaged
  // (isContactMade); the bulk stage read uses the same test (engagesCompany).
  const stageStatus = (name) => (name === "Not Interested" ? "closed" : name === "Review + Email" ? "contacted" : "live");
  const stageEngagesCompany = (name) => !!name && ["live", "closed"].includes(stageStatus(name));
  const STATUS_RANK = { never: 0, touched: 1, contacted: 2, live: 3, closed: 4 };
  const STATUS_LABEL = { never: "Never touched", touched: "Touched, no contact", contacted: "Contacted, went nowhere", live: "Live / next step pending", closed: "Closed" };
  const RULE_LABEL = {
    0: "Source not checked", 1: "Call outcome", 2: "Hidden conversation", 3: "Opted out of calls", 4: "Replied",
    5: "Email blocked", 6: "Real email thread", 7: "Meeting", 8: "Apollo stage", 9: "Deal or proposal", 10: "Active client",
    11: "Earlier sequence ended on contact", 12: "Active in another sequence", 13: "Already in call sequence",
    14: "Colleague in call sequence", 15: "Several from one company", 16: "Duplicate", 17: "Product fit", 18: "Company already engaged",
  };

  let DISABLED = new Set();
  function addF(p, f) { if (!DISABLED.has(f.rule)) p.findings.push(f); }

  // Per-person rules. ctx: {cfg, target, sequences, product, targetEmailOnly, now}
  function personFindings(p, ctx) {
    const { cfg, target } = ctx;
    p.findings = [];
    p.statusEvidence = [];
    const bump = (s) => p.statusEvidence.push(s);

    // Rule 3 / 5: opt-outs and email health
    if (p.callOptedOut) { addF(p, { rule: 3, effect: "remove", status: "closed", reason: "Opted out of calls", source: "Apollo contacts", link: p.link, scope: "person" }); bump("closed"); }
    if (p.unsubscribed) { addF(p, { rule: 5, effect: "remove", status: "closed", reason: "Unsubscribed from email", source: "Apollo contacts", link: p.link, scope: "person" }); bump("closed"); }
    if (!p.email) { addF(p, { rule: 5, effect: "remove", status: "closed", reason: "No email address", source: "Apollo contacts", link: p.link, scope: "person" }); bump("closed"); }
    else if (["invalid", "unavailable", "bounced"].includes(p.emailStatus)) { addF(p, { rule: 5, effect: "remove", status: "closed", reason: `Email status: ${p.emailStatus}`, source: "Apollo contacts", link: p.link, scope: "person" }); bump("closed"); }

    // Rule 8: stage
    if (p.stageId && cfg.removeStages[p.stageId]) {
      const name = cfg.removeStages[p.stageId];
      const st = stageStatus(name);
      addF(p, { rule: 8, effect: "remove", status: st, reason: `Apollo stage: ${name}`, source: "Apollo contacts", link: p.link, scope: "person" }); bump(st);
    } else if (p.stageId && !cfg.okStages[p.stageId] && !(cfg.allStages || {})[p.stageId]) {
      addF(p, { rule: 8, effect: "review", status: null, reason: "Apollo stage not in the settings list", source: "Apollo contacts", link: p.link, scope: "person" });
    }

    // Rules 1-3: calls
    p.callResults = (p.calls || []).map((c) => ({ call: c, cls: classifyCall(c, cfg) }));
    for (const { call, cls } of p.callResults) {
      bump(cls.status);
      if (cls.effect !== "touch") addF(p, { rule: cls.rule, effect: cls.effect, status: cls.status, reason: cls.reason, source: cls.source, at: call.at, link: call.trellusUrl || call.link, scope: "person", inferred: !!cls.inferred });
    }

    // Rules 4-5: Apollo email
    for (const e of p.emails || []) {
      if (e.replied) { addF(p, { rule: 4, effect: "remove", status: "contacted", reason: `Replied to "${e.subject || "a sequence email"}"`, source: "Apollo email", at: e.at, link: e.link, scope: "person" }); bump("contacted"); }
      else if (e.unsubscribed) { addF(p, { rule: 5, effect: "remove", status: "closed", reason: "Unsubscribed via a sequence email", source: "Apollo email", at: e.at, link: e.link, scope: "person" }); bump("closed"); }
      else if (e.bounced || e.spamBlocked) { addF(p, { rule: 5, effect: "remove", status: "closed", reason: e.bounced ? "Email bounced" : "Email spam-blocked", source: "Apollo email", at: e.at, link: e.link, scope: "person" }); bump("closed"); }
      else if (e.delivered || e.status === "completed") bump("touched");
    }

    // Rule 4/6: Outlook mail from the person (auto-replies ignored)
    for (const m of p.outlookMail || []) {
      if (m.autoReply) { bump("touched"); continue; }
      if (m.from === p.email) { addF(p, { rule: 6, effect: "remove", status: "contacted", reason: `Wrote to us: "${m.subject}"`, source: `Outlook (${m.mailbox})`, at: m.at, link: m.link, scope: "person" }); bump("contacted"); }
    }

    // Rule 6: a Teams message from the person (one with no company to file it under)
    for (const m of p.teamsMessages || []) {
      if (m.from !== p.email) continue;
      addF(p, { rule: 6, effect: "remove", status: "contacted", reason: `Messaged us on Teams: "${(m.text || "").slice(0, 120)}"`, source: "Teams", at: m.at, link: m.link, scope: "person" }); bump("contacted");
    }

    // Rule 7: meetings with the person
    for (const m of p.meetings || []) {
      const future = toMs(m.at) && toMs(m.at) > ctx.now;
      const st = future ? "live" : "contacted";
      addF(p, { rule: 7, effect: "remove", status: st, reason: `${future ? "Upcoming" : "Held"} meeting: ${m.title}`, source: m.source, at: m.at, link: m.link, scope: "person" }); bump(st);
    }

    // Rule 9: deals on the person
    for (const d of p.deals || []) {
      const st = d.won ? "closed" : d.closed ? "contacted" : "live";
      addF(p, { rule: d.won ? 10 : 9, effect: "remove", status: st, reason: dealReason(d), source: d.source, at: d.at, link: d.link, scope: "person" }); bump(st);
    }

    // Rule 10: client flags carried on the person (HubSpot lifecycle customer)
    for (const c of p.clientFlags || []) { addF(p, { rule: 10, effect: "remove", status: "closed", reason: c.reason, source: c.source, link: c.link, scope: "person" }); bump("closed"); }

    // Rules 11-13: sequence history
    const others = (p.enrollments || []).filter((e) => e.sequenceId !== target.id);
    for (const e of others) {
      const seqName = e.sequenceName || (ctx.sequences[e.sequenceId] || {}).name || e.sequenceId;
      bump(e.step && e.step > 0 ? "touched" : "touched");
      const reason = lc(e.reason);
      if (e.status === "finished" && reason && cfg.contactEndReasons.some((r) => reason.includes(lc(r)))) {
        addF(p, { rule: 11, effect: "remove", status: "contacted", reason: `"${seqName}" ended: ${e.reason}`, source: "Apollo sequences", at: e.finishedAt, link: `https://app.apollo.io/#/sequences/${e.sequenceId}`, scope: "person" }); bump("contacted");
      }
      if (["active", "paused"].includes(e.status)) {
        addF(p, { rule: 12, effect: "conflict", status: null, reason: `${e.status === "active" ? "Active" : "Paused"} in "${seqName}"`, source: "Apollo sequences", at: e.addedAt, link: `https://app.apollo.io/#/sequences/${e.sequenceId}`, scope: "person", sequenceId: e.sequenceId, apolloContactId: e.apolloContactId });
      }
      const callSeqs = callSeqsOf(cfg, ctx.product);
      if (ctx.targetEmailOnly && callSeqs.includes(e.sequenceId)) {
        addF(p, { rule: 13, effect: "remove", status: null, reason: `Already ${e.status === "finished" ? "went through" : "in"} the call sequence "${seqName}"`, source: "Apollo sequences", at: e.addedAt, link: `https://app.apollo.io/#/sequences/${e.sequenceId}`, scope: "person" });
      }
    }

    // Rule 17: fit (review only)
    const fitText = [p.customText, ...(p.calls || []).map((c) => c.summary), ...(p.deals || []).map((d) => d.name)].filter(Boolean).join(" | ");
    const fit = productFit(fitText, ctx.product, cfg);
    if (fit) addF(p, { rule: 17, effect: "review", status: null, reason: fit.reason, source: "Apollo notes", link: p.link, scope: "person" });

    // Rule 0: per-person source failures
    for (const [src, chk] of Object.entries(p.sourceChecks || {})) {
      if (chk && chk.state === "error") addF(p, { rule: 0, effect: "review", status: null, reason: `${src} not checked: ${chk.reason || "error"}`, source: src, scope: "person" });
    }
    return p;
  }

  // Findings that make a COMPANY count as engaged (rule 18). Contact made, a meeting, a deal or a client.
  const CONTACT_RULES = new Set([1, 2, 4, 6, 7, 8, 9, 10, 11]);
  function isContactMade(f) {
    if (!CONTACT_RULES.has(f.rule) || f.effect !== "remove") return false;
    if (f.rule === 1 && f.status === "touched") return false;
    if (f.rule === 8 && !["live", "closed"].includes(f.status)) return false;
    return true;
  }

  // company index: key -> [{reason, source, at, link, fromPersonId}]
  const SAVED_BOUNCE_RE = /\b(?:postmaster|mailer[- ]daemon|no-?reply|do-?not-?reply|delivery (?:status notification|failure|has failed)|undeliverable|failure notice|returned mail)\b/i;
  const INFERRED_TEXT_RE = /but the summary (?:says|shows)|call lasted [^:]* with no note/i;
  function buildCompanyIndex(people, companySources, cfg) {
    const idx = new Map();
    const put = (k, e) => { if (!k) return; if (!idx.has(k)) idx.set(k, []); idx.get(k).push(e); };
    for (const p of people) {
      for (const f of p.findings) {
        if (!isContactMade(f) || f.scope !== "person") continue;
        const e = { reason: `${p.name || p.email}: ${f.reason}`, source: f.source, at: f.at, link: f.link, fromPersonId: p.uid, kind: f.rule === 10 ? "client" : "contact", inferred: !!f.inferred };
        if (!isFree(p.domain, cfg)) put(`d:${p.domain}`, e);
        put(`n:${p.companyKey}`, e);
      }
    }
    for (const c of companySources || []) {
      // Checks saved before the inferred mark existed still carry the wording, so read it from there too.
      // Saved checks can hold a bounce or no-reply notice read as someone writing to us: never company contact.
      if (SAVED_BOUNCE_RE.test(c.reason || "")) continue;
      const e = { reason: c.reason, source: c.source, at: c.at, link: c.link, fromPersonId: c.fromPersonId || null, kind: c.kind || "contact", inferred: !!c.inferred || INFERRED_TEXT_RE.test(c.reason || "") };
      if (c.domain && !isFree(c.domain, cfg)) put(`d:${normDomain(c.domain)}`, e);
      if (c.companyKey) put(`n:${c.companyKey}`, e);
    }
    return idx;
  }

  function evaluateRun(input) {
    const cfg = input.cfg;
    DISABLED = new Set((cfg.disabledRules || []).map(Number));
    const now = input.now || Date.now();
    const target = input.target;
    const sequences = input.sequences || {};
    const ctx = { cfg, target, sequences, product: input.product, targetEmailOnly: !!input.targetEmailOnly, now };
    const people = input.people.map((p, i) => ({ ...p, uid: p.uid || p.apolloId || `p${i}` }));
    people.forEach((p) => personFindings(p, ctx));
    const inRun = new Set(people.map((p) => p.apolloId));
    const colleagues = (input.colleagues || []).filter((c) => !inRun.has(c.apolloId))
      .map((c, i) => personFindings({ ...c, uid: c.uid || c.apolloId || `c${i}` }, ctx));

    // Rule 18: company already engaged (domain or company-name match)
    const idx = buildCompanyIndex(people.concat(colleagues), input.companySources || [], cfg);
    for (const p of people) {
      const seen = new Set();
      const hits = [];
      const tryKey = (k, basis) => {
        for (const e of idx.get(k) || []) {
          if (e.fromPersonId === p.uid) continue;
          const sig = `${e.source}|${e.reason}|${e.at}`;
          if (seen.has(sig)) continue;
          seen.add(sig); hits.push({ ...e, basis });
        }
      };
      if (!isFree(p.domain, cfg)) tryKey(`d:${p.domain}`, `email domain ${p.domain}`);
      if (p.companyKey) tryKey(`n:${p.companyKey}`, `company name "${p.company}"`);
      for (const h of hits) {
        const client = h.kind === "client";
        addF(p, { rule: client ? 10 : 18, effect: "remove", status: client ? "closed" : null, reason: `${client ? "Company is a client" : "Company already engaged"}: ${h.reason}`, source: h.source, at: h.at, link: h.link, scope: "company", basis: h.basis, inferred: !!h.inferred && !client });
        if (client) p.statusEvidence.push("closed");
      }
    }

    // Rule 14: colleague active in the live call sequence for this product
    const callSeqs = callSeqsOf(cfg, ctx.product);
    const activeCallers = new Map();
    for (const c of colleagues) {
      for (const e of c.enrollments || []) {
        if (callSeqs.includes(e.sequenceId) && ["active", "paused"].includes(e.status)) {
          const keys = [];
          if (!isFree(c.domain, cfg)) keys.push(`d:${c.domain}`);
          if (c.companyKey) keys.push(`n:${c.companyKey}`);
          for (const k of keys) { if (!activeCallers.has(k)) activeCallers.set(k, []); activeCallers.get(k).push({ c, e }); }
        }
      }
    }
    for (const p of people) {
      const keys = [];
      if (!isFree(p.domain, cfg)) keys.push(`d:${p.domain}`);
      if (p.companyKey) keys.push(`n:${p.companyKey}`);
      const hit = keys.flatMap((k) => activeCallers.get(k) || []).find(({ c }) => c.apolloId !== p.apolloId && lc(c.email) !== p.email);
      if (hit) addF(p, { rule: 14, effect: "conflict", status: null, reason: `Colleague ${hit.c.name} is active in call sequence "${hit.e.sequenceName}"`, source: "Apollo sequences", at: hit.e.addedAt, link: hit.c.link, scope: "company", sequenceId: hit.e.sequenceId });
    }

    // Rules 15 and 16 compare people still in the sequence. Anyone already finished or out of it
    // (Check live status, or taken out by Apply) is left out, so a finished copy never makes the live
    // one a duplicate and a finished colleague is never the one to keep.
    const isOutHere = typeof input.isOut === "function" ? input.isOut
      : (p) => !!p.targetStatus && !["active", "paused"].includes(lc(p.targetStatus));
    const stillIn = people.filter((p) => !isOutHere(p));

    // Rule 16: same person twice in this sequence -> keep one
    const groups16 = new Map();
    for (const p of stillIn) {
      const k = p.email ? `e:${p.email}` : `n:${nameKey(p.first, p.last, p.name)}|${p.companyKey}`;
      if (!groups16.has(k)) groups16.set(k, []);
      groups16.get(k).push(p);
    }
    for (const g of groups16.values()) {
      if (g.length < 2) continue;
      g.sort((a, b) => (toMs(a.addedAt) || 0) - (toMs(b.addedAt) || 0));
      g.slice(1).forEach((p) => addF(p, { rule: 16, effect: "remove", status: null, reason: `Duplicate of ${g[0].name || g[0].email} already in this sequence`, source: "Apollo contacts", link: g[0].link, scope: "person" }));
    }

    // Bucket + status, then rule 15 (needs to know who is still a KEEP)
    for (const p of people) finalize(p, ctx);
    const byCompany = new Map();
    for (const p of stillIn) {
      if (p.bucket === "REMOVE") continue;
      const k = !isFree(p.domain, cfg) ? `d:${p.domain}` : p.companyKey ? `n:${p.companyKey}` : null;
      if (!k) continue;
      if (!byCompany.has(k)) byCompany.set(k, []);
      byCompany.get(k).push(p);
    }
    for (const g of byCompany.values()) {
      if (g.length < 2) continue;
      const ranked = g.slice().sort((a, b) => rankKeep(a, cfg) - rankKeep(b, cfg));
      const best = ranked[0];
      best.companyPick = true;
      ranked.slice(1).forEach((p) => { addF(p, { rule: 15, effect: "review", status: null, reason: `${g.length} people from this company in the sequence; ${best.name || best.email} is the suggested one to keep`, source: "Apollo contacts", link: best.link, scope: "company" }); finalize(p, ctx); });
    }
    return { people, companyIndexSize: idx.size };
  }

  function titleRank(title, cfg) {
    const t = lc(title);
    const i = (cfg.titlePriority || []).findIndex((x) => t.includes(lc(x)));
    return i === -1 ? 999 : i;
  }
  function rankKeep(p, cfg) {
    return titleRank(p.title, cfg) * 100 + (p.emailStatus === "verified" ? 0 : 10) + STATUS_RANK[p.status] * 2;
  }

  // A finish that rests only on an inferred reading (a call summary, or a no-note call of middling
  // length) goes to REVIEW for a person to look at, unless Settings say inferred readings may finish.
  // Jack, Dec 23, 2026: "make sure no ones slipping through to waste a quality lead".
  const HELD = new WeakSet();
  function holdInferred(p, ctx) {
    const rem = p.findings.filter((x) => x.effect === "remove");
    p.inferredOnly = false;
    if (!rem.length || !rem.every((x) => x.inferred)) return;
    if (((ctx && ctx.cfg) || {}).inferredFinish === "finish") { p.inferredOnly = true; return; }
    p.inferredOnly = true;
    for (const x of rem) { x.effect = "review"; x.held = true; x.reason = `Check before finishing (read from a summary, not logged): ${x.reason}`; }
  }
  function finalize(p, ctx) {
    if (!HELD.has(p)) { holdInferred(p, ctx); HELD.add(p); }
    const f = p.findings;
    p.bucket = f.some((x) => x.effect === "remove") ? "REMOVE"
      : f.some((x) => x.effect === "conflict") ? "CONFLICTS"
        : f.some((x) => x.effect === "review") ? "REVIEW" : "KEEP";
    let st = "never";
    for (const s of p.statusEvidence.concat(f.map((x) => x.status)).filter(Boolean)) if (STATUS_RANK[s] > STATUS_RANK[st]) st = s;
    p.status = st;
    if (p.bucket === "KEEP") p.keepGroup = st === "never" ? "Never touched" : "Touched, no contact";
    p.totals = totals(p, ctx);
    p.primaryReason = (f.find((x) => x.effect === "remove") || f.find((x) => x.effect === "conflict") || f.find((x) => x.effect === "review") || {}).reason || "";
    return p;
  }

  function totals(p, ctx) {
    const others = (p.enrollments || []).filter((e) => e.sequenceId !== ctx.target.id);
    const calls = (p.callResults || []);
    const emails = p.emails || [];
    let linkedin = 0;
    for (const e of others) {
      const seq = ctx.sequences[e.sequenceId];
      if (!seq || !seq.steps || !e.step) continue;
      const reached = e.status === "finished" ? e.step : e.step - 1;
      linkedin += seq.steps.filter((s) => s.position <= reached && /^linkedin/.test(s.type)).length;
    }
    const meetings = (p.meetings || []).length;
    const sent = emails.filter((e) => e.delivered || e.status === "completed").length;
    const tagged = [
      ...calls.map((c) => [c.call.at, "Call"]), ...emails.map((e) => [e.at, "Email"]), ...(p.meetings || []).map((m) => [m.at, "Meeting"]),
      ...(p.outlookMail || []).map((m) => [m.at, "They wrote"]), ...others.map((e) => [e.addedAt, "Added to a sequence"]),
    ].map(([at, kind]) => [toMs(at), kind]).filter(([x]) => x && x <= ctx.now);
    const times = tagged.map(([x]) => x);
    const lastKind = tagged.length ? tagged.reduce((a, b) => (b[0] > a[0] ? b : a))[1] : "";
    const first = times.length ? Math.min(...times) : null;
    const last = times.length ? Math.max(...times) : null;
    let furthest = null;
    for (const e of others) {
      if (!e.step) continue;
      const seq = ctx.sequences[e.sequenceId];
      const total = seq && seq.numSteps ? seq.numSteps : null;
      if (!furthest || e.step > furthest.step) furthest = { step: e.step, total, sequenceName: e.sequenceName };
    }
    // Every other sequence the person is in now (active or paused) or has been in before.
    const nameOf = (e) => e.sequenceName || (ctx.sequences[e.sequenceId] || {}).name || e.sequenceId;
    const activeElsewhere = others.filter((e) => ["active", "paused"].includes(e.status)).map((e) => ({ sequenceId: e.sequenceId, name: nameOf(e), status: e.status, step: e.step ?? null }));
    const pastSequences = others.filter((e) => !["active", "paused"].includes(e.status)).map((e) => ({ sequenceId: e.sequenceId, name: nameOf(e), status: e.status, reason: e.reason || "", finishedAt: e.finishedAt || null }));
    return {
      activeElsewhere, pastSequences,
      sequences: new Set(others.map((e) => e.sequenceId)).size,
      calls: calls.length, callsConnected: calls.filter((c) => c.cls.connected).length,
      emailsSent: sent, emailsOpened: emails.filter((e) => e.opened).length, emailsReplied: emails.filter((e) => e.replied).length,
      linkedin, meetings,
      touchpoints: calls.length + sent + linkedin + meetings,
      firstTouch: first ? new Date(first).toISOString() : null,
      lastTouch: last ? new Date(last).toISOString() : null, lastTouchKind: lastKind,
      daysSince: last ? Math.floor((ctx.now - last) / DAY) : null,
      furthest,
      furthestLabel: furthest ? `step ${furthest.step}${furthest.total ? ` of ${furthest.total}` : ""}` : "",
    };
  }

  // One row per touchpoint, for the detail panel and the second CSV.
  function touchpoints(p, ctx) {
    const rows = [];
    const seqName = (id) => (ctx.sequences[id] || {}).name || "";
    for (const e of p.enrollments || []) {
      const seq = ctx.sequences[e.sequenceId];
      if (seq && seq.steps && e.step) {
        const reached = e.status === "finished" ? e.step : e.step - 1;
        for (const st of seq.steps.filter((x) => x.position <= reached && /^linkedin/.test(x.type))) {
          rows.push({ kind: "LinkedIn", at: null, sequence: e.sequenceName || seqName(e.sequenceId), step: `step ${st.position}`, type: st.type === "linkedin_step_connect" ? "LinkedIn connect" : "LinkedIn message", result: "Step passed (Apollo keeps no LinkedIn activity record)", link: `https://app.apollo.io/#/sequences/${e.sequenceId}`, source: "Apollo" });
        }
      }
      rows.push({ kind: "Sequence", at: e.addedAt, sequence: e.sequenceName || seqName(e.sequenceId), step: e.step ? `step ${e.step}${seq && seq.numSteps ? ` of ${seq.numSteps}` : ""}` : "", type: "Enrolled", result: `${e.status}${e.reason ? `: ${e.reason}` : ""}${e.finishedAt ? ` (finished ${e.finishedAt.slice(0, 10)})` : ""}`, by: (ctx.cfg.users || {})[e.addedBy] || "", link: `https://app.apollo.io/#/sequences/${e.sequenceId}`, source: "Apollo" });
    }
    for (const { call, cls } of p.callResults || []) {
      rows.push({ kind: "Call", at: call.at, sequence: call.sequenceName || seqName(call.sequenceId), step: call.step ? `step ${call.step}` : "", type: call.inbound ? "Inbound call" : "Call", result: `${(ctx.cfg.outcomeLabels || {})[call.outcomeId] || "No disposition"}${cls.connected ? " (connected)" : ""}`, duration: call.durationSec, by: call.caller, note: call.summary, link: call.trellusUrl || call.link, source: call.trellusUrl ? "Apollo + Trellus" : "Apollo" });
    }
    for (const e of p.emails || []) {
      const res = e.replied ? "Replied" : e.bounced ? "Bounced" : e.unsubscribed ? "Unsubscribed" : e.spamBlocked ? "Spam-blocked" : e.opened ? "Opened" : e.delivered ? "Delivered" : e.status || "";
      rows.push({ kind: "Email", at: e.at, sequence: seqName(e.sequenceId), step: "", type: "Auto email", result: res, subject: e.subject, link: e.link, source: "Apollo" });
    }
    for (const m of p.outlookMail || []) rows.push({ kind: "Email", at: m.at, sequence: "", step: "", type: "Inbound email", result: m.autoReply ? "Auto-reply (ignored)" : "They wrote", subject: m.subject, link: m.link, source: `Outlook (${m.mailbox})` });
    for (const m of p.meetings || []) rows.push({ kind: "Meeting", at: m.at, sequence: "", step: "", type: m.type || "Meeting", result: m.title, link: m.link, source: m.source });
    for (const d of p.deals || []) rows.push({ kind: "Deal", at: d.at, sequence: "", step: "", type: "Deal", result: `${d.name}: ${dealState(d)}${d.closedAt ? ` ${shortDate(d.closedAt)}` : ""}${d.stage ? ` (${d.stage})` : ""}`, link: d.link, source: d.source });
    return rows.sort((a, b) => (toMs(b.at) || 0) - (toMs(a.at) || 0));
  }

  // ---------- rule catalog (what the Rules page shows) ----------
  // effect: what a hit does. params: which settings the rule reads, edited in place on the Rules page.
  const RULES = [
    { id: 1, group: "Phone", name: "Call outcome", effect: "remove", params: [],
      what: "Any logged outcome other than No Answer or Left Voicemail: Meeting Booked, Qualified / Pending Review, Info Requested, Call Back Scheduled, Not Interested, Do Not Contact.",
      why: "A disposition like that means someone already spoke with them." },
    { id: 2, group: "Phone", name: "Hidden conversation", effect: "remove", params: ["longCallSec", "midCallSec", "inferredFinish"],
      what: "A No Disposition or No Answer call that was really a conversation: long enough, or the Trellus summary in the call note says they spoke, set a meeting, asked for a quote, are evaluating, or declined.",
      why: "Trellus logs calls into Apollo with a duration of 0, so the summary is what usually catches these. Sentences about a gatekeeper or voicemail, and sentences that say something did not happen (\"No conversation occurred\", \"No meeting was booked\"), are ignored. By default a finish that rests only on a summary reading or a no-note call goes to Review marked Check before finishing, so a guess never finishes a good lead." },
    { id: 3, group: "Phone", name: "Opted out of calls", effect: "remove", params: [],
      what: "The contact is marked as opted out of calls. Gatekeeper-only calls and calls transferred to voicemail stay in.",
      why: "A hard block." },
    { id: 4, group: "Email", name: "Replied", effect: "remove", params: [],
      what: "They replied to any Apollo email, from anyone at Wired CIO, at any time.", why: "A reply is contact." },
    { id: 5, group: "Email", name: "Email blocked", effect: "remove", params: [],
      what: "Unsubscribed, bounced, spam-blocked, invalid or unavailable email, or no email at all.", why: "Can't be emailed." },
    { id: 6, group: "Email", name: "Real email thread", effect: "remove", params: ["extraMailboxes"],
      what: "They wrote to a Wired CIO mailbox in Outlook. Out-of-office and other auto-replies don't count, and neither do unreplied sequence emails.",
      why: "They engaged one to one." },
    { id: 7, group: "Meetings & CRM", name: "Meeting", effect: "remove", params: ["calendarMonths"],
      what: "An intro, discovery, demo or sales meeting with them: in Echo, or on the Outlook calendar. A meeting with anyone else at their company is caught by rule 18.",
      why: "A meeting is contact, booked or held." },
    { id: 8, group: "Meetings & CRM", name: "Apollo stage", effect: "remove", params: ["removeStages"],
      what: "Their Apollo contact stage is one you've marked as a remove stage.", why: "The stage already says where they stand." },
    { id: 9, group: "Meetings & CRM", name: "Deal or proposal", effect: "remove", params: [],
      what: "A deal or proposal on file for them or their company in Apollo, HubSpot or Switchboard, open or closed.", why: "They're already in the pipeline, or were." },
    { id: 10, group: "Meetings & CRM", name: "Active client", effect: "remove", params: [],
      what: "Their company is a client: HubSpot lifecycle Customer, a closed-won deal, a Switchboard client room, or delivery meetings in Echo. Applies at every contact and title.",
      why: "Clients are never prospected." },
    { id: 11, group: "Sequence history", name: "Earlier sequence ended on contact", effect: "remove", params: ["contactEndReasons"],
      what: "A past sequence ended for one of these reasons.", why: "Apollo already recorded that contact was made." },
    { id: 12, group: "Sequence history", name: "Active in another sequence", effect: "conflict", params: [],
      what: "They're active or paused in a different sequence.", why: "You choose whether to finish them there." },
    { id: 13, group: "Sequence history", name: "Already in the call sequence", effect: "remove", params: ["callSequences"],
      what: "They were ever in your live call sequence for the same product, active or finished. Only applies when the sequence you're checking is email only.",
      why: "The call sequence already covers them." },
    { id: 14, group: "Sequence history", name: "Colleague in the call sequence", effect: "conflict", params: ["callSequences"],
      what: "Someone else at their company is active in your live call sequence for this product.", why: "One outreach per company per motion." },
    { id: 15, group: "Sequence history", name: "Several from one company", effect: "review", params: ["titlePriority"],
      what: "More than one person from the same company is in this sequence. The best one stays in KEEP, the rest go to REVIEW.",
      why: "Pick who carries the conversation." },
    { id: 16, group: "Sequence history", name: "Duplicate", effect: "remove", params: [],
      what: "The same person twice in this sequence: same email, or same name and company.", why: "Keeps one copy." },
    { id: 17, group: "Fit", name: "Product fit", effect: "review", params: ["keywords"],
      what: "Their notes don't mention this sequence's product, or point to the other product. When a sequence is set to both products, either one counts. A bare CRM or sales doesn't count without Dynamics or D365.",
      why: "Never removes, only flags for you to decide." },
    { id: 18, group: "Company", name: "Company already engaged", effect: "remove", params: ["freeDomains"],
      what: "We've talked with, met with, or dealt with anyone at their company, or the company is a client. Matched by email domain or company name.",
      why: "Each hit says which it matched on, so name-only matches can be checked." },
    { id: 0, group: "Sources", name: "Source not checked", effect: "review", params: [],
      what: "A source that should have worked failed for this person during the run.", why: "Nothing is ever silently skipped." },
  ];

  // ---------- actions planning (pure) ----------
  // decisions: {uid: {action:'remove'|'keep'|'move'|'followup'|'skip', moveTo, note,
  //   mode:'finish'|'remove'   how to take them out of the checked sequence (default finish),
  //   others:{sequenceId:'keep'|'finish'|'remove'}   their other active/paused sequences,
  //   finishElsewhere (older saves: true = finish in every other sequence)}}
  // Finish = Apollo "stop": steps stop, history stays. Remove = Apollo "remove": the enrollment is deleted.
  const apolloMode = (m) => (m === "remove" ? "remove" : "stop");
  function otherEnrollments(p) {
    const byId = new Map(((p.totals && p.totals.activeElsewhere) || []).map((e) => [e.sequenceId, e]));
    const seen = new Set(), out = [];
    for (const f of (p.findings || []).filter((x) => x.rule === 12 && x.sequenceId)) {
      if (seen.has(f.sequenceId)) continue;
      seen.add(f.sequenceId);
      const e = byId.get(f.sequenceId) || {};
      out.push({ sequenceId: f.sequenceId, contactId: f.apolloContactId || null, name: e.name || "", status: e.status || "", step: e.step ?? null });
    }
    return out;
  }
  function otherChoice(d, sequenceId) {
    const o = (d && d.others) || {};
    return o[sequenceId] || (d && d.finishElsewhere ? "finish" : "keep");
  }
  function planActions(people, decisions, target, opts) {
    const byUid = new Map(people.map((p) => [p.uid, p]));
    const plan = { removeHere: [], finishElsewhere: [], moveTo: [], tagged: [], kept: [], skipped: [], noSequenceLeft: [], alreadyOut: [] };
    for (const [uid, d] of Object.entries(decisions || {})) {
      const p = byUid.get(uid);
      if (!p || !d) continue;
      const item = { uid, name: p.name, email: p.email, company: p.company, contactId: p.targetContactId || p.apolloId, note: d.note || "" };
      const out = d.action === "remove" || d.action === "move";
      // Already finished, removed or otherwise out of the checked sequence in Apollo: leave as is, nothing to write.
      const outAlready = !!p.targetStatus && !["active", "paused"].includes(p.targetStatus);
      if (out && outAlready) plan.alreadyOut.push({ ...item, status: p.targetStatus, reason: p.targetReason || "" });
      if (out && !outAlready) plan.removeHere.push({ ...item, mode: apolloMode(d.mode), choice: d.mode === "remove" ? "remove" : "finish", reason: d.note || p.primaryReason || "Sequence Control" });
      if (d.action === "move") plan.moveTo.push({ ...item, sequenceId: d.moveTo, mailbox: p.targetMailbox || null });
      if (d.action === "followup") plan.tagged.push(item);
      if (d.action === "keep") plan.kept.push(item);
      if (d.action === "skip") plan.skipped.push(item);
      const others = otherEnrollments(p);
      let stillIn = 0;
      for (const e of others) {
        const c = otherChoice(d, e.sequenceId);
        if (c === "keep") { stillIn++; continue; }
        plan.finishElsewhere.push({ ...item, contactId: e.contactId || item.contactId, sequenceId: e.sequenceId, step: e.step, mode: apolloMode(c), choice: c,
          reason: d.note || (out ? `Finished by Sequence Control: taken out of "${target.name}" too` : `Finished by Sequence Control: being handled in "${target.name}"`) });
      }
      if (out && d.action !== "move" && others.length && !stillIn) plan.noSequenceLeft.push(item);
    }
    return plan;
  }

  // ---------- CSV ----------
  function csvCell(v) {
    const s = v == null ? "" : String(v);
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // keep spreadsheet formulas from running
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  }
  function toCsv(rows, cols) {
    return [cols.map((c) => csvCell(c.label)).join(","), ...rows.map((r) => cols.map((c) => csvCell(typeof c.get === "function" ? c.get(r) : r[c.get])).join(","))].join("\r\n");
  }
  const CONTACT_COLS = [
    { label: "Bucket", get: "bucket" }, { label: "Status", get: (p) => STATUS_LABEL[p.status] },
    { label: "Name", get: "name" }, { label: "Email", get: "email" }, { label: "Title", get: "title" }, { label: "Company", get: "company" },
    { label: "Main reason", get: "primaryReason" },
    { label: "All reasons", get: (p) => p.findings.map((f) => `[${RULE_LABEL[f.rule]}] ${f.reason}`).join(" | ") },
    { label: "Sources", get: (p) => [...new Set(p.findings.map((f) => f.source))].join(" | ") },
    { label: "Sequences", get: (p) => p.totals.sequences }, { label: "Furthest step", get: (p) => p.totals.furthestLabel },
    { label: "Calls", get: (p) => p.totals.calls }, { label: "Calls connected", get: (p) => p.totals.callsConnected },
    { label: "Emails sent", get: (p) => p.totals.emailsSent }, { label: "Emails opened", get: (p) => p.totals.emailsOpened },
    { label: "Emails replied", get: (p) => p.totals.emailsReplied }, { label: "LinkedIn steps", get: (p) => p.totals.linkedin },
    { label: "Meetings", get: (p) => p.totals.meetings }, { label: "Total touchpoints", get: (p) => p.totals.touchpoints },
    { label: "First touch", get: (p) => (p.totals.firstTouch || "").slice(0, 10) }, { label: "Last touch", get: (p) => (p.totals.lastTouch || "").slice(0, 10) },
    { label: "Days since last touch", get: (p) => p.totals.daysSince },
    { label: "Not checked", get: (p) => (p.notChecked || []).join(" | ") },
    { label: "Apollo link", get: "link" },
  ];
  const TOUCH_COLS = [
    { label: "Name", get: "name" }, { label: "Email", get: "email" }, { label: "Company", get: "company" },
    { label: "Kind", get: "kind" }, { label: "Date", get: (r) => (r.at || "").slice(0, 10) }, { label: "Sequence", get: "sequence" },
    { label: "Step", get: "step" }, { label: "Type", get: "type" }, { label: "Result", get: "result" },
    { label: "Duration (s)", get: "duration" }, { label: "By", get: "by" }, { label: "Subject", get: "subject" },
    { label: "Note", get: "note" }, { label: "Source", get: "source" }, { label: "Link", get: "link" },
  ];

  // One Apollo lookup per person returns their longest call plus a count of every outcome.
  // Turn that into call records the rules can score: the longest call as-is, plus one record per
  // other outcome that isn't a plain No Answer. "No Disposition" counts carry no outcome to score.
  function callsFromSummary(contactId, summary, cfg) {
    const out = [];
    if (!summary) return out;
    const lo = summary.longest || null;
    if (lo) { const r = adaptApolloCall({ ...lo, contact_id: lo.contact_id || contactId }, [contactId]); if (r.ok) out.push(r.call); }
    const loOutcome = lo && lo.phone_call_outcome_id;
    for (const f of summary.facets || []) {
      if (!/^[a-f0-9]{24}$/.test(f.value || "") || f.value === cfg.outcomes.noAnswer) continue;
      const n = (Number(f.count) || 0) - (f.value === loOutcome ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const r = adaptApolloCall({ id: `outcome-${contactId}-${f.value}-${i}`, contact_id: contactId, phone_call_outcome_id: f.value, duration: 0, note_text: "" }, [contactId]);
        if (r.ok) out.push(r.call);
      }
    }
    return out;
  }

  // ---------- open sequence tasks (Skip steps screen) ----------
  const TASK_TYPE_LABEL = {
    phone_call: "Call", outreach_manual_email: "Manual email", action_item: "Action item",
    linkedin_step_connect: "LinkedIn connect", linkedin_step_message: "LinkedIn message",
    linkedin_step_view_profile: "LinkedIn view profile", linkedin_step_interact_post: "LinkedIn interact",
  };
  // Keeps only tasks that really belong to the sequence asked for.
  function adaptApolloTask(raw, seqId) {
    const seq = (raw && raw.sequence) || {};
    if (!raw || !raw.id || (seqId && seq.id !== seqId)) return null;
    const c = raw.contact || {};
    return {
      id: raw.id, type: raw.type || "", typeLabel: TASK_TYPE_LABEL[raw.type] || raw.type || "Task",
      step: seq.step_position ?? null, sequenceId: seq.id || null, sequenceName: seq.name || "",
      contactId: c.id || null, name: c.name || "Unknown contact", dueDate: raw.due_date || (raw.due_at || "").slice(0, 10) || null,
      overdue: raw.adherence_status === "overdue", status: raw.status || "scheduled",
      link: c.id ? `https://app.apollo.io/#/contacts/${c.id}` : null,
    };
  }
  // Groups open tasks by step and type, step order first.
  function groupTasksByStep(tasks, opts) {
    const overdueOnly = opts && opts.overdueOnly;
    const groups = new Map();
    for (const t of tasks) {
      if (overdueOnly && !t.overdue) continue;
      const key = `${t.step == null ? "?" : t.step}|${t.type}`;
      if (!groups.has(key)) groups.set(key, { key, step: t.step, type: t.type, typeLabel: t.typeLabel, tasks: [], overdue: 0, earliest: null });
      const g = groups.get(key);
      g.tasks.push(t);
      if (t.overdue) g.overdue += 1;
      if (t.dueDate && (!g.earliest || t.dueDate < g.earliest)) g.earliest = t.dueDate;
    }
    return [...groups.values()].sort((a, b) => (a.step ?? 999) - (b.step ?? 999) || a.typeLabel.localeCompare(b.typeLabel));
  }

  // Follow-up marks for highlighting in a check: the Apollo Follow Up stage, and any call disposition
  // someone logged (every outcome except No answer; a call with no disposition carries none).
  function followUpMarks(p, cfg) {
    const stageName = p && p.stageId ? ((cfg && cfg.allStages) || {})[p.stageId] || ((cfg && cfg.okStages) || {})[p.stageId] || "" : "";
    const followStage = /follow\s*up/i.test(stageName) ? stageName : "";
    const labels = (cfg && cfg.outcomeLabels) || {};
    const noAnswer = cfg && cfg.outcomes && cfg.outcomes.noAnswer;
    const seen = new Map();
    for (const c of (p && p.calls) || []) {
      if (!c.outcomeId || c.outcomeId === noAnswer) continue;
      const label = labels[c.outcomeId] || "Unknown disposition";
      const prev = seen.get(label);
      const at = toMs(c.at) || 0;
      seen.set(label, { label, count: (prev ? prev.count : 0) + 1, at: Math.max(prev ? prev.at : 0, at) });
    }
    const dispositions = [...seen.values()].sort((a, b) => b.at - a.at);
    return { followStage, dispositions, any: !!followStage || dispositions.length > 0 };
  }
  // ---------- Review filters (v59): group findings into reasons, and date windows ----------
  const DRIVER = { REMOVE: "remove", CONFLICTS: "conflict", REVIEW: "review" };
  const DEAL_STATE_RE = /: (Closed won|Closed lost|Closed|Open)\b/;
  /** A short, groupable name for one finding, so "Call outcome: Not interested" from ten calls is one reason. */
  function whyLabel(f) {
    const r = (f && f.reason) || "";
    let m;
    switch (f.rule) {
      case 0: return "Source not checked";
      case 1: return /not recognized/.test(r) ? "Call outcome not recognized" : r.replace(/\s*\(.*\)\s*$/, "");
      case 2: return (m = r.match(/^Call logged "([^"]+)" but the summary/)) ? `Call summary overrides "${m[1]}"` : "Long call, no disposition";
      case 4: return "Replied";
      case 6: return "Wrote to us";
      case 7: return /^Upcoming/.test(r) ? "Upcoming meeting" : "Held meeting";
      case 5: case 8: case 3: return r;
      case 9: case 18: return (m = r.match(DEAL_STATE_RE)) ? `${f.rule === 18 ? "Company deal" : "Deal"}: ${m[1]}` : RULE_LABEL[f.rule];
      case 10: return (m = r.match(DEAL_STATE_RE)) ? `Deal: ${m[1]}` : "Active client";
      case 11: return (m = r.match(/ended: (.+)$/)) ? `Earlier sequence ended: ${m[1]}` : RULE_LABEL[11];
      default: return RULE_LABEL[f.rule] || r;
    }
  }
  /** Reasons a person can be filtered on: what put them in their bucket ("why"), and call dispositions logged on them ("call"). */
  function whyKeys(p, cfg) {
    const out = [];
    const add = (key, label, group) => { if (!out.some((x) => x.key === key)) out.push({ key, label, group }); };
    const eff = DRIVER[p.bucket];
    for (const f of p.findings || []) if (eff && f.effect === eff) { const l = whyLabel(f); add(`w:${l}`, l, "why"); }
    if (p.bucket === "KEEP") { const l = p.keepGroup || "Keep"; add(`w:${l}`, l, "why"); }
    for (const d of followUpMarks(p, cfg).dispositions) add(`c:${d.label}`, `Call logged: ${d.label}`, "call");
    return out;
  }
  /** [start, end] in ms for a date filter, local time. d: {preset, month, from, to}. null = no window. */
  function dateWindow(d, now) {
    const DAY = 86400000, n = now == null ? Date.now() : now, t = new Date(n);
    const dayStart = (s) => { const x = new Date(`${s}T00:00:00`).getTime(); return Number.isFinite(x) ? x : null; };
    const monthOf = (y, m) => [new Date(y, m, 1).getTime(), new Date(y, m + 1, 1).getTime() - 1];
    switch (d && d.preset) {
      case "7": case "30": case "90": return [n - Number(d.preset) * DAY, Infinity];
      case "this-month": return monthOf(t.getFullYear(), t.getMonth());
      case "last-month": return monthOf(t.getFullYear(), t.getMonth() - 1);
      case "month": { const m = /^(\d{4})-(\d{2})$/.exec(d.month || ""); return m ? monthOf(Number(m[1]), Number(m[2]) - 1) : null; }
      case "custom": {
        const a = d.from ? dayStart(d.from) : null, b = d.to ? dayStart(d.to) : null;
        if (a == null && b == null) return null;
        return [a == null ? -Infinity : a, b == null ? Infinity : b + DAY - 1];
      }
      default: return null;
    }
  }
  const inWindow = (ms, w) => !!ms && ms >= w[0] && ms <= w[1];
  /** The most recent call disposition logged for a person, No answer included: { label, at } or null.
   * A fast check only dates the longest call; other outcomes come as undated counts. When any outcome
   * has no date, which was latest is unknown, so the label says so ("Left voicemail Jan 5, 2026 ·
   * also logged, no date: Meeting booked") and carries undated: [labels]. No answer counts are not read in a
   * fast check, so they never show there. */
  function lastDisposition(p, cfg) {
    const labels = (cfg && cfg.outcomeLabels) || {};
    let best = null;
    const undated = [];
    for (const c of (p && p.calls) || []) {
      if (!c.outcomeId) continue;
      const label = labels[c.outcomeId] || "Unknown disposition";
      const at = toMs(c.at);
      if (!at) { if (!undated.includes(label)) undated.push(label); continue; }
      if (!best || at > best.at) best = { label, at };
    }
    if (!undated.length) return best;
    const also = undated.filter((l) => !best || l !== best.label);
    if (!best) return { label: `Logged, no date: ${undated.join(", ")}`, at: 0, undated };
    if (!also.length) return best;
    // The date goes inside the label (at: 0), so it can't read as the date of the undated outcomes.
    return { label: `${best.label} ${shortDate(new Date(best.at).toISOString())} · also logged, no date: ${also.join(", ")}`, at: 0, datedAt: best.at, undated: also };
  }


  // Groups a sequence's enrollments into batches by when they were added. Apollo stamps a bulk add
  // within seconds, so any gap under `gapMin` minutes chains into the same batch. Newest batch first.
  // people: adapted contacts; each batch counts everyone added, and how many are still active or paused.
  function findBatches(people, seqId, gapMin) {
    const gap = (gapMin == null ? 30 : gapMin) * 60000;
    const rows = [];
    for (const p of people || []) {
      const e = (p.enrollments || []).find((x) => x.sequenceId === seqId);
      const ms = e && toMs(e.addedAt);
      if (!ms) continue;
      rows.push({ ms, live: !e.status || ["active", "paused"].includes(e.status), by: e.addedBy || null });
    }
    rows.sort((a, b) => b.ms - a.ms);
    const out = [];
    let cur = null;
    for (const r of rows) {
      if (!cur || cur.fromMs - r.ms > gap) { cur = { fromMs: r.ms, toMs: r.ms, count: 0, live: 0, by: {} }; out.push(cur); }
      cur.fromMs = r.ms; cur.count += 1; if (r.live) cur.live += 1;
      if (r.by) cur.by[r.by] = (cur.by[r.by] || 0) + 1;
    }
    return out.map((b) => ({ from: new Date(b.fromMs).toISOString(), to: new Date(b.toMs).toISOString(), count: b.count, live: b.live,
      by: Object.entries(b.by).sort((x, y) => y[1] - x[1]).map(([id]) => id) }));
  }
  const inBatch = (addedAt, batch) => { const ms = toMs(addedAt); return !!ms && ms >= toMs(batch.from) && ms <= toMs(batch.to); };

  // Who can be brought back into a sequence they left. Opt-outs and bounces never come back:
  // Apollo refuses them anyway, and they asked not to be contacted.
  const NO_BRING_BACK_STATUS = { bounced: "Their email bounced", unsubscribed: "They unsubscribed" };
  const NO_BRING_BACK_RE = /unsubscrib|opt(?:ed)?[\s_-]?out|do[\s_-]?not[\s_-]?contact|\bdnc\b|bounce|spam|complain/i;
  function bringBackBlock(x) {
    if (!x) return "Not found";
    const st = lc(x.status);
    if (NO_BRING_BACK_STATUS[st]) return NO_BRING_BACK_STATUS[st];
    if (x.unsubscribed) return "They unsubscribed";
    if (NO_BRING_BACK_RE.test(x.reason || "")) return "Apollo's reason is an opt-out or bounce";
    return null;
  }

  // Apollo's skipped_contact_ids comes back as a list of ids, or as { reason: [ids] }. Returns id -> readable reason.
  function skippedContacts(payload) {
    const out = new Map(), sk = payload && payload.skipped_contact_ids;
    const label = (r) => String(r || "").replace(/^contacts_|^enrollment_criteria_/, "").replace(/_/g, " ") || "opt-out or enrollment rule";
    if (Array.isArray(sk)) for (const id of sk) out.set(id, "opt-out or enrollment rule");
    else if (sk && typeof sk === "object") for (const [r, ids] of Object.entries(sk)) for (const id of [].concat(ids || [])) out.set(id, label(r));
    return out;
  }

  const api = {
    findBatches, inBatch,
    followUpMarks, lastDisposition, stageStatus, stageEngagesCompany, isActiveRoom, whyLabel, whyKeys, dateWindow, inWindow,
    lc, normEmail, emailDomain, normDomain, companyKey, nameKey, isFree, toMs, fmtDur,
    bringBackBlock, skippedContacts, adaptApolloContact, adaptApolloCall, adaptApolloMessage, adaptOutlookMail, adaptTeamsMessage, adaptCalendarEvent, adaptEchoMeeting,
    adaptSwitchboardCompany, dealState, dealReason, shortDate, adaptHubspotCompany, adaptHubspotDeal, adaptHubspotContact, splitCallNote,
    analyzeCallSummary, classifyCall, productFit, productsOf, callSeqsOf, hasKeyword, evaluateRun, touchpoints, planActions, otherEnrollments, otherChoice, toCsv,
    adaptApolloTask, groupTasksByStep, callsFromSummary, TASK_TYPE_LABEL,
    CONTACT_COLS, TOUCH_COLS, STATUS_LABEL, STATUS_RANK, RULE_LABEL, RULES, isContactMade,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SH_RULES = api;
})(typeof window !== "undefined" ? window : globalThis);
