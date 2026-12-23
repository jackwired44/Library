// Prompt generator: takes a live Apollo prompt (or a blank one) and makes a version aimed at one
// Wired CIO product area or service. No AI and no network here. Apollo's AI writes the email from
// the prompt, so the prompt is where the angle belongs. Pure functions, made-up data in tests.
(function (root) {
  "use strict";

  const LINES = { broad: "Broad (generic)", dynamics365: "Dynamics 365", m365Tenant: "M365 / Azure", services: "Wired CIO services" };

  // Starter angles. Wording follows Jack's copy rules: no fear, no urgency, none of the banned words.
  const DEFAULT_ANGLES = [
    // Broad angles: for a list where the exact need isn't known yet.
    { id: "dyn-any", line: "broad", name: "Dynamics 365 (any module)", audience: "Owners and operations, finance or sales leaders at small and midsize companies that have looked at Dynamics or have outgrown their current systems",
      pains: "Finance, sales and operations spread across separate tools; workarounds and spreadsheets filling the space between them",
      outcomes: "One Microsoft platform for the parts of the business that matter most, set up around how the team already works",
      proof: "Wired CIO is a Microsoft Solutions Partner that implements and supports Dynamics 365, from Business Central to Sales",
      cta: "Ask whether Dynamics is on their radar now or down the road" },
    { id: "ms-partner", line: "broad", name: "Microsoft partner (all of Microsoft)", audience: "Owners and IT leaders at small and midsize companies that run on Microsoft",
      pains: "Several vendors for licensing, support and projects, and nobody looking at the Microsoft setup as a whole",
      outcomes: "One partner across Microsoft 365, Azure, business systems and licensing, from day to day support to bigger projects",
      proof: "Wired CIO is a Microsoft Solutions Partner that covers all of Microsoft for small and midsize businesses",
      cta: "Ask who they lean on for Microsoft today, in-house or a partner" },
    { id: "m365-support", line: "broad", name: "M365 ongoing support", audience: "Owners, office managers and IT leads at companies on Microsoft 365",
      pains: "Microsoft 365 questions, user changes and licensing handled by whoever has time; nobody owning the setup",
      outcomes: "A partner that handles day to day Microsoft 365 support, licensing and changes, so the team can focus on their work",
      proof: "Wired CIO supports Microsoft 365 day to day and stays on as the business grows",
      cta: "Ask how they handle Microsoft 365 support today, internal or a third party" },
    { id: "bc", line: "dynamics365", name: "Business Central / ERP", audience: "Owners, CFOs and controllers at companies running QuickBooks, Sage, NAV or GP",
      pains: "Month-end close takes too long; inventory, finance and sales live in separate tools; an old on-prem ERP nobody wants to touch",
      outcomes: "One system for finance, inventory and orders; a cleaner close; reporting without exporting to Excel",
      proof: "Wired CIO builds Business Central around how the business already works instead of forcing a generic setup",
      cta: "Ask if a 15 minute look at how they close the month today is worth it" },
    { id: "crm", line: "dynamics365", name: "Dynamics 365 Sales / CRM", audience: "Sales leaders and owners at companies tracking deals in spreadsheets or a CRM the team ignores",
      pains: "Pipeline lives in spreadsheets and inboxes; reps don't update the CRM; forecasting is guesswork",
      outcomes: "A CRM the team uses every day, tied into Outlook and Teams, with a forecast leadership trusts",
      proof: "Wired CIO sets Dynamics 365 Sales up around the real sales process, then trains the team on it",
      cta: "Ask how they track deals today" },
    { id: "fo", line: "dynamics365", name: "Finance & Operations / Supply Chain", audience: "Operations and finance leaders at multi-entity or distribution companies",
      pains: "Multiple entities, warehouses or currencies stitched together by hand",
      outcomes: "One view across entities and locations; planning that matches demand",
      proof: "Wired CIO scopes Finance & Operations projects in phases so the business keeps running during the move",
      cta: "Ask which part of operations takes the most manual work" },
    { id: "dyn-full", line: "dynamics365", name: "Dynamics 365 partner (project to ongoing support)", audience: "Companies looking at Dynamics 365 or already running it, who want one partner for the project, the training and the support after",
      pains: "A Dynamics project with nobody to plan it; a system already live with nobody on hand to support it; a team that was never fully trained on what they have",
      outcomes: "One Dynamics partner from the first project on, with the team trained and supported after go live",
      proof: "Wired CIO implements Dynamics 365, trains the team and supports it after go live",
      cta: "Ask whether they need help getting Dynamics started or keeping it going" },
    { id: "dyn-support", line: "dynamics365", name: "Dynamics 365 ongoing support", audience: "Companies already running Dynamics 365 or Business Central, handled in-house or by a partner who has moved on",
      pains: "Nobody to call when something breaks or needs changing; small fixes and changes waiting weeks; updates and new features nobody has time to look at",
      outcomes: "A Dynamics partner on hand for fixes, changes and updates, so the system keeps up as the business changes",
      proof: "Wired CIO supports Dynamics 365 with ongoing services after go live, not only during the project",
      cta: "Ask who they lean on for Dynamics support today" },
    { id: "dyn-impl", line: "dynamics365", name: "Dynamics 365 implementation", audience: "Companies that have chosen Dynamics 365 or are deciding, and need a partner to plan and run the project",
      pains: "Not sure where to start or what to set up first; worried about disrupting the business during the move; years of data sitting in the old system",
      outcomes: "A phased plan that keeps the business running during the move, with data moved over and the team trained before go live",
      proof: "Wired CIO implements Dynamics 365 and stays on to support it after go live",
      cta: "Ask where they are in choosing or planning a new system" },
    { id: "lic", line: "m365Tenant", name: "M365 licensing review", audience: "IT managers, office managers and finance leads at companies paying for Microsoft 365, direct from Microsoft or through a reseller",
      pains: "Licenses still assigned to people who left; everyone on the same plan whatever their role; add-ons bought once and never checked; a renewal that arrives with no one reviewing it first",
      outcomes: "Each person on the plan their role needs, unused licenses taken off the bill, and a review before every renewal",
      proof: "Wired CIO is a Microsoft partner and reviews licensing against how people work",
      cta: "Offer a no-cost license review of their current Microsoft 365 setup" },
    { id: "csp", line: "m365Tenant", name: "CSP transfer & billing", audience: "Companies buying Microsoft 365 or Azure direct from Microsoft, or through a reseller that only sends the invoice",
      pains: "A credit card on file with Microsoft; a monthly invoice with nobody to call when something changes; adding or removing a user turns into a support ticket with Microsoft",
      outcomes: "Microsoft licensing billed through Wired CIO as their partner, with one contact for license changes, questions and support",
      proof: "Wired CIO is a Microsoft partner, so licensing, billing and day to day support sit with one team",
      cta: "Ask who they buy their Microsoft licensing through today" },
    { id: "azure", line: "m365Tenant", name: "Azure migration & billing", audience: "IT leaders with servers on-site or in a data center, or with a large Azure bill",
      pains: "Aging servers; a data center lease or VMware renewal coming up; an Azure bill that keeps growing",
      outcomes: "A planned move to Azure in stages; a bill that matches what is used",
      proof: "Wired CIO plans the move workload by workload and stays on to manage it afterward",
      cta: "Ask what is still running on-site today" },
    { id: "g2m", line: "m365Tenant", name: "Google Workspace to Microsoft 365", audience: "Companies on Google Workspace that are moving or have moved key teams to Microsoft",
      pains: "Half the company on Google, half on Microsoft; files and calendars in two places",
      outcomes: "Everyone on one platform with mail, files and calendars moved over without downtime",
      proof: "Wired CIO handles the move end to end, including training so people are comfortable on day one",
      cta: "Ask whether a move to Microsoft 365 is on their list this year" },
    { id: "docai", line: "m365Tenant", name: "Azure apps & Document Intelligence", audience: "Operations leaders buried in paperwork: invoices, forms, contracts",
      pains: "People retyping data from PDFs and forms into other systems",
      outcomes: "Documents read and routed automatically into the systems they already use",
      proof: "Wired CIO builds custom apps on Azure around one specific process first, then grows from there",
      cta: "Ask which document their team handles the most by hand" },
    { id: "managed", line: "services", name: "Managed IT", audience: "Owners and office managers at 20 to 250 person companies without a full IT team",
      pains: "IT handled by whoever is most technical; slow fixes; no plan for growth",
      outcomes: "A responsive help desk plus executive-level IT planning, for a predictable monthly cost",
      proof: "Wired CIO gives small and midsize businesses the IT leadership large companies take for granted",
      cta: "Ask who handles IT for them today" },
    { id: "comanaged", line: "services", name: "Co-Managed IT", audience: "IT managers and small internal IT teams who are stretched",
      pains: "A small internal team covering help desk, projects and planning all at once",
      outcomes: "Extra hands for projects and coverage, while the internal team stays in charge",
      proof: "Wired CIO works alongside internal IT instead of replacing it",
      cta: "Ask which projects keep getting pushed back" },
    { id: "security", line: "services", name: "Security & compliance", audience: "Owners and IT leads facing customer security questionnaires, insurance renewals or audits",
      pains: "Security questionnaires from customers and insurers that take days to answer",
      outcomes: "A clear security setup in Microsoft 365, documented and ready for questionnaires and audits",
      proof: "Wired CIO sets up and documents Microsoft security tools the company already pays for",
      cta: "Ask how they handle security questionnaires today" },
    { id: "backup", line: "services", name: "Backup & disaster recovery", audience: "Owners and IT leads who want confidence their data can come back",
      pains: "Backups that have never been tested; no written recovery plan",
      outcomes: "Tested backups and a written plan everyone understands",
      proof: "Wired CIO tests restores on a schedule instead of assuming backups work",
      cta: "Ask when they last restored something from backup" },
    { id: "automation", line: "services", name: "Custom builds & automation", audience: "Leaders whose team runs on workarounds between tools",
      pains: "Copy and paste between systems; approvals by email; tools that don't talk to each other",
      outcomes: "Workflows that move data between systems on their own, built around how the team works",
      proof: "Wired CIO builds integrations and Power Platform workflows tailored to the business",
      cta: "Ask which task their team repeats most every week" },
  ];

  // Word ranges for the email the AI writes. Each replaces any word count the starting prompt sets.
  const LENGTH_RANGES = { short: [50, 70], standard: [70, 90] };
  const LENGTHS = {
    short: "Keep the email between 50 and 70 words, in two short paragraphs. This replaces any word count or paragraph count set anywhere else in these instructions.",
    standard: "Keep the email between 70 and 90 words, in three short paragraphs. This replaces any word count or paragraph count set anywhere else in these instructions.",
  };
  /** A length setting as [min, max] words: "short", "standard", or a custom "custom:60-80". Null for As is or anything invalid. */
  function lengthRange(len) {
    if (LENGTH_RANGES[len]) return LENGTH_RANGES[len];
    const m = String(len || "").match(/^custom:(\d{1,3})-(\d{1,3})$/);
    if (!m) return null;
    const a = +m[1], b = +m[2];
    return a >= 10 && b >= a && b <= 400 ? [a, b] : null;
  }
  /** The instruction a length setting adds to the focus block, or "" for As is. */
  function lengthLine(len) {
    if (LENGTHS[len]) return LENGTHS[len];
    const r = lengthRange(len);
    return r ? `Keep the email between ${r[0]} and ${r[1]} words. This replaces any word count or paragraph count set anywhere else in these instructions.` : "";
  }
  /** The word count a prompt sets for itself, read from its own text: { min, max } or null. */
  function wordLimitOf(text) {
    const t = String(text || "");
    let m = t.match(/(\d{2,3})\s*(?:to|-|–)\s*(\d{2,3})\s*words/i);
    if (m) return { min: +m[1], max: +m[2] };
    m = t.match(/(?:under|no more than|max(?:imum)?(?: of)?|at most|up to)\s*(\d{2,3})\s*words/i) || t.match(/(\d{2,3})\s*words?\s*(?:max(?:imum)?|or less|or fewer|total)/i);
    return m ? { min: null, max: +m[1] } : null;
  }
  // How the email ends. One is always picked; "question" is the default.
  const CTAS = {
    statement: "End with an open-ended statement, not a question. Leave the door open in plain words, for example that they can reach out whenever the timing makes sense. No meeting request.",
    statementQuestion: "End with a short open-ended statement, then one short open question that grows out of what this email said. Write the question fresh for this person and do not assume how they work today or what they use.",
    question: "End with one short, open question that grows out of what this email said. Write it fresh for this person. Do not assume how they work today or what they use, and do not ask for a meeting.",
    soft: "End with a soft offer to share more, no meeting request.",
    call: "End by proposing a short call, low pressure, whenever it makes sense for them. No specific day or time, no booking link.",
  };
  const CTA_LABELS = { statement: "Open statement", statementQuestion: "Statement + question", question: "Question", soft: "Soft offer", call: "Propose a call" };

  // Per Jack: never hand the AI a scripted, assumption-baked question. Without a picked close, it
  // writes its own open question from what the email said.
  const CLOSE_DEFAULT = CTAS.question;
  // Per Jack: the email has to read like a person wrote it.
  const HUMAN = "Write it like a person typing a quick note to one other person: plain words, short sentences, contractions are fine. No dashes of any kind (no em dash, no en dash, no hyphen used as a pause); use a period or a comma instead. No bullet points, no exclamation marks, no colons or semicolons in sentences, no buzzwords, and nothing that reads as written by AI. Never say this is a final attempt, a last note or one more shot. Never state the sender's job title, position or role; that is in the signature. Never end with a signature, a sign off name or the sender's name; stop after the last sentence. Avoid these worn phrases: juggling, running smoothly, worth exploring, thought it made sense to connect, reaching out, circle back, touch base.";
  const ONE_AREA = "Tie the email to this area only. Do not list other Wired CIO services.";
  const MANY_AREAS = "Lead with the one area that best fits this person's title, company and industry. Mention one other at most, briefly. Do not list them all, and do not list other Wired CIO services.";
  // Dynamics is only named when a Dynamics angle is picked. Otherwise systems and platforms stay general.
  const DYN_RE = /dynamics|business central|\bd365\b|\berp\b|\bcrm\b/i;
  const isDynamicsAngle = (a) => a && (a.line === "dynamics365" || a.id === "dyn-any" || DYN_RE.test(a.name || ""));
  const NO_DYNAMICS = "Do not mention Microsoft Dynamics, Business Central or any Dynamics product by name, even if the prompt above does. Speak to their systems and platforms in general terms instead.";
  /** Take Dynamics wording out of copied prompt text when no Dynamics angle is picked. Returns { text, n }. */
  function scrubDynamics(text) {
    let n = 0;
    const DYN = String.raw`(?:Microsoft\s+)?(?:Dynamics(?:\s*365)?(?:\s+(?:Business Central|Sales|CRM|Finance(?:\s+and\s+Operations)?))?|Business Central|D365)`;
    let t = String(text || "")
      .replace(new RegExp(String.raw`,?\s*(?:such as|like|including|for example)\s+${DYN}\b`, "gi"), () => { n++; return ""; })
      .replace(new RegExp(String.raw`\b${DYN}\b`, "gi"), () => { n++; return "Microsoft systems and platforms"; });
    if (n) t = t.replace(/[ \t]{2,}/g, " ").replace(/ +([,.?!])/g, "$1").replace(/,\s*,/g, ",");
    return { text: t, n };
  }
  // From = Jack, Carly or Both swaps the other rep's name in the starting prompt's own text, so the copy never says "I, Carly"
  // when Jack is sending. Pronouns are switched only inside a sentence that names the rep.
  const REP_PRONOUNS = { jack: { him: "him", his: "his", he: "he", her: "him", she: "he" }, carly: { him: "her", his: "her", he: "she", her: "her", she: "she" }, both: { him: "them", his: "their", he: "they", her: "them", she: "they" } };
  // The word after "her": a noun or adjective makes it possessive. An object "her" is followed by
  // punctuation, the end, a preposition, an article, a conjunction, an adverb or an -ing word ("her sending it").
  const NOT_POSSESSIVE = /^(?:to|and|or|but|nor|so|in|on|at|for|with|by|from|about|of|into|over|up|back|again|directly|today|now|then|know|a|an|the|if|when|as|that|this|is|was|has|had|will|would|can|could|should|may|might|once|first|later|soon|too|also|here|there|how|what|why|whether|because|while|after|before|via)$/i;
  const POSSESSIVE_NEXT = (rest) => { const m = /^\s+([A-Za-z']+)/.exec(rest); return !!m && !NOT_POSSESSIVE.test(m[1]) && !/ing$/i.test(m[1]); };
  function swapSender(text, sender) {
    const pro = REP_PRONOUNS[sender];
    if (!pro) return { text: String(text || ""), n: 0 };
    const name = sender === "jack" ? "Jack" : sender === "carly" ? "Carly" : "{{sender_first_name}}";
    let n = 0;
    const out = String(text || "").split(/(?<=[.!?\n])/).map((sent) => {
      if (!/\b(?:Jack|Carly)\b/.test(sent)) return sent;
      let t = sent.replace(/\b(?:Jack|Carly)\b/g, (m) => { if (m !== name) n++; return name; });
      t = t.replace(/\b(him|his|he|her|she)\b/gi, (m, w, at, all) => {
        // "her" before a noun is possessive ("her own inbox"): his or their, never him or them.
        const own = m.toLowerCase() === "her" && POSSESSIVE_NEXT(all.slice(at + m.length));
        const r = own ? { jack: "his", carly: "her", both: "their" }[sender] : pro[m.toLowerCase()];
        if (!r || r === m.toLowerCase()) return m;
        n++;
        return m[0] === m[0].toUpperCase() ? r[0].toUpperCase() + r.slice(1) : r;
      });
      return t;
    }).join("");
    return { text: out, n };
  }
  // ----- focus: the picked area decides what the email is about -----
  // Words that place a sentence in one Wired CIO area. A sentence of the starting prompt that pitches another
  // area, and doesn't mention the picked one, is taken out when the prompt is aimed somewhere else.
  const AREAS = {
    dynamics: /\b(dynamics|business central|d365|erp|crm|finance (?:and|&) operations|supply chain|navision|great plains|quickbooks|sage)\b/i,
    m365: /\b(microsoft 365|m365|office 365|o365|licens\w*|(?:paid|unused|empty|license|user) seats|seats they|per seat|seat count|subscriptions?|tenant|exchange online|sharepoint|intune|copilot)\b/i,
    // Who they buy Microsoft through and how it's billed: the CSP motion, kept apart from a licensing review.
    billing: /\b(csp|billing|billed|invoices?|resellers?|partner of record|credit card)\b/i,
    azure: /\b(azure|document intelligence|cloud migration|on[- ]prem\w*|data cent(?:er|re)|servers?)\b/i,
    google: /\b(google workspace|g suite|gmail)\b/i,
    managed: /\b(help ?desk|managed (?:it|services?)|co-?managed|it support|day to day support|it team)\b/i,
    security: /\b(security|compliance|cmmc|soc ?2|hipaa|nist)\b/i,
    backup: /\b(backups?|disaster recovery)\b/i,
    automation: /\b(custom (?:apps?|builds?|solutions?)|automation|automate|power (?:apps|automate))\b/i,
    // The "we cover all of Microsoft" partner pitch. Right for a broad angle, off-topic for a narrow one.
    broad: /\b(microsoft ecosystems?|entire ecosystem|whole ecosystem|one stop shop|multiple partners|day to day|it team|everything microsoft)\b/i,
  };
  const AREA_LABELS = { dynamics: "Dynamics 365", m365: "Microsoft 365 and licensing", azure: "Azure", google: "Google Workspace", managed: "managed IT and support", security: "security and compliance", backup: "backup and recovery", automation: "custom builds and automation", billing: "CSP and billing", broad: "the whole Microsoft partner pitch" };
  const ANGLE_AREAS = { "dyn-any": ["dynamics"], "dyn-full": ["dynamics", "broad"], "dyn-support": ["dynamics", "broad"], "dyn-impl": ["dynamics"], bc: ["dynamics"], crm: ["dynamics"], fo: ["dynamics"], "m365-support": ["m365", "managed", "broad", "billing"], lic: ["m365"], csp: ["m365", "azure", "billing"], azure: ["azure"], g2m: ["google", "m365"], docai: ["azure", "automation"], managed: ["managed", "broad"], comanaged: ["managed", "broad"], security: ["security"], backup: ["backup"], automation: ["automation"] };
  const WHOLE_ECOSYSTEM = new Set(["ms-partner"]);
  /** The areas the picked angles cover, or null when they cover everything (or can't be told apart). */
  function areasOf(angles) {
    const as = list(angles);
    if (!as.length || as.some((a) => WHOLE_ECOSYSTEM.has(a.id))) return null;
    const own = new Set();
    for (const a of as) {
      const known = ANGLE_AREAS[a.id];
      if (known) { known.forEach((k) => own.add(k)); continue; }
      const text = [a.name, a.audience, a.pains, a.outcomes].filter(Boolean).join(" ");
      const hit = Object.keys(AREAS).filter((k) => AREAS[k].test(text));
      if (!hit.length) return null; // a custom angle we can't place: leave the starting prompt alone
      hit.forEach((k) => own.add(k));
    }
    return [...own];
  }
  // Never removed anywhere: who the writer is, and "don't say X" lists (a banned-word list names lots of things).
  const KEEP_RE = /^\s*(?:\(?\d+[.)]\s*)?(?:you work for|you are|you're|never|do not|don't|avoid|no |not )/i;
  const RULE_RE = /^\s*(?:[-*\d.)]+\s*)?(?:never|do not|don't|avoid|no |not |keep|always|use only|only |must|write|open with|end with|sign|close|format|output)\b/i;
  const TEMPLATE_RE = /reproduce the template|word for word|character for character|fill in a fixed (?:email )?template|copying the template|template'?s wording/i;
  const offArea = (sent, own) => !sent.includes("{{") && Object.keys(AREAS).some((k) => !own.includes(k) && AREAS[k].test(sent)) && !own.some((k) => AREAS[k].test(sent));
  /** Take out sentences that pitch another area. Rules and merge-field lines stay. Returns { text, removed }. */
  function focusText(text, own, opts) {
    const removed = [];
    const keepRules = !(opts && opts.rulesToo);
    const lines = String(text || "").split("\n").map((line) => {
      if (!line.trim()) return line;
      const parts = line.split(/(?<=[.!?])\s+/);
      const kept = parts.filter((sent) => {
        const drop = offArea(sent, own) && !KEEP_RE.test(sent) && !(keepRules && RULE_RE.test(sent));
        if (drop) removed.push(sent.trim());
        return !drop || (opts && opts.slots && SLOT_OF(sent));
      }).map((sent) => (opts && opts.slots && offArea(sent, own) && !KEEP_RE.test(sent) && SLOT_OF(sent) ? SLOT_OF(sent) : sent));
      return kept.length ? kept.join(" ") : (parts.length ? null : line);
    }).filter((l) => l !== null);
    return { text: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim(), removed };
  }
  /** Take out a fixed template's "copy it word for word" instructions. */
  function untemplate(text) {
    const removed = [];
    const lines = String(text || "").split("\n").map((line) => {
      const parts = line.split(/(?<=[.!?])\s+/);
      const kept = parts.filter((sent) => { const d = TEMPLATE_RE.test(sent) || /\b(?:reword|rephrase|verbatim|the template|bracketed slot|not writing an original|ends with the sentence that finishes)\b/i.test(sent); if (d) removed.push(sent.trim()); return !d; });
      return kept.length || !line.trim() ? kept.join(" ") : null;
    }).filter((l) => l !== null);
    return { text: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim(), removed };
  }
  // Where a removed Open with / second paragraph / End with sentence stood, so its replacement goes there.
  const SLOT_OF = (sent) => (/^\s*(?:open with|start with|begin with)\b/i.test(sent) ? "\u0000OPEN\u0000" : /^\s*in the (?:second|middle|next) paragraph\b/i.test(sent) ? "\u0000SECOND\u0000" : /^\s*(?:end with|close with|finish with|end on)\b/i.test(sent) ? "\u0000END\u0000" : "");
  const TOPIC_START = "### Topic for this version";
  const TOPIC_END = "### End of topic";
  function topicBlock(as, template) {
    const name = nameOf(as);
    return [
      `${TOPIC_START}: ${name}`,
      as.length > 1
        ? `This email is about one of these areas, whichever fits this person best: ${as.map((a) => clean(a.name)).join("; ")}. Every paragraph serves that one area.`
        : `This email is about ${proseName(as[0])} and nothing else. Every paragraph serves this topic.`,
      "Anything in the instructions below that names a different product or service is there for format and voice only. Do not pitch it. Keep the voice, length, format and rules below.",
      template ? "Write the email fresh around this topic. Use the user prompt's structure and merge fields, but do not copy any sentence word for word." : "",
      TOPIC_END,
    ].filter(Boolean).join("\n");
  }
  // ----- email flow: built from Timing, Touchpoint and the angles when either is picked -----
  // The starting prompt's own flow ("Open with...", "In the second paragraph...", "End with...") is
  // replaced, so the timing and the areas shape the whole email instead of one line of it.
  const FLOW_RE = /^\s*(?:open with|start with|begin with|in the (?:first|second|third|last|final|next|closing) paragraph|end with|close with|finish with|mention that you|let them know (?:that )?(?:you|we|i)\b|this (?:email )?is (?:a |the |an )?(?:cold|first|second|third|follow|last|final|initial)|this is the (?:first|second|third|last|final)|for this (?:last |final |first |second |third )?email)/i;
  const TIMING_PLAN = {
    newYear: { open: "say, in a few plain words, that we are going into the new year", why: "going into the new year", ask: "going into the new year", focus: "going into the new year", mention: "going into the new year" },
    newQuarter: { open: "acknowledge, in a few plain words, that a new quarter is starting", why: "with a new quarter starting", ask: "for the quarter ahead", focus: "going into the new quarter", mention: "with a new quarter starting" },
    budget: { open: "acknowledge, in a few plain words, that companies are putting next year's plans and budgets together", why: "while those plans come together", ask: "as they plan next year", focus: "while companies plan next year", mention: "with plans and budgets for next year coming together" },
  };
  function timingPlan(o) {
    if (o.timing === "custom") { const x = clean(o.timingText).replace(/[.\s]+$/, ""); return x ? { open: `work in, in a few plain words, ${x}`, why: "with that in mind", ask: "" } : null; }
    return TIMING_PLAN[o.timing] || null;
  }
  // What the closing question asks about, per starter angle. A custom angle uses its own topic.
  const ASKS = { "dyn-any": "a new system like Dynamics 365", "dyn-full": "a Dynamics partner for a new project or for support and training after go live", "dyn-support": "a partner for ongoing Dynamics support", "dyn-impl": "a partner to plan and run a Dynamics 365 project", "ms-partner": "a Microsoft partner to work with", "m365-support": "ongoing support for Microsoft 365", lic: "a review of their Microsoft 365 licensing", csp: "a partner for their Microsoft licensing and billing", bc: "a new ERP like Business Central", crm: "a CRM like Dynamics 365 Sales", fo: "Finance & Operations for their entities and locations", azure: "a move to Azure", g2m: "a move to Microsoft 365", docai: "automating their document work", managed: "a managed IT partner", comanaged: "a partner to back up their IT team", security: "a security and compliance review", backup: "tested backups and a recovery plan", automation: "a custom build or automation" };
  const EARLIER_RE = /reached out|reaching (?:back )?out|call attempts|unable to reach|follow(?:ing)? up|tried (?:calling|to reach)|previous(?:ly)? (?:email|call)|a few times|left (?:a )?voicemail/i;
  function senderFirstName(o, base) {
    const fixed = { jack: "Jack", carly: "Carly", both: "{{sender_first_name}}" }[o.sender];
    if (fixed) return fixed;
    const m = /\b(Jack|Carly)\b/.exec(base || "");
    return m ? m[1] : "{{sender_first_name}}";
  }
  function emailPlan(as, o, base) {
    if (!o.timing && !o.touch) return "";
    const t = timingPlan(o);
    const touch = o.touch || (EARLIER_RE.test(base || "") ? "again" : "first");
    const again = touch !== "first";
    const name = senderFirstName(o, base);
    const intro = again ? `say it's ${name} from Wired CIO, getting back in touch after trying them by phone` : `introduce yourself as ${name} from Wired CIO`;
    const verb = again ? "you wanted to get back in touch" : "you wanted to introduce yourself";
    const firstOf = (x) => clean(String(x || "").split(/;\s*/)[0]).replace(/[.\s]+$/, "");
    const p1 = `Open with "Hi {{contact.first_name}},". In the first sentence, ${intro}. ` + (t
      ? `Then ${openWhy(t, verb)}. This is the reason for the email, so make it clear, in one or two short sentences.`
      : `Then say in one plain line why you are writing to them now.`);
    const p2 = as.length > 1
      ? `In the second paragraph, speak to whichever of these fits this person best: ${as.map((a) => `${proseName(a)}${a.pains ? ` (for example: ${firstOf(a.pains).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())})` : ""}`).join("; or ")}. Make one reasonable assumption from that, in a sentence, and say how Wired CIO helps with it. Pick one area and stay on it.`
      : `In the second paragraph, speak to ${proseName(as[0])}. ${as[0].pains ? `Make one reasonable assumption, whichever fits their title and company: ${clean(as[0].pains).replace(/[.\s]+$/, "")}. ` : ""}${as[0].outcomes ? `Then say how Wired CIO helps with that one thing, in your own words, for example: ${firstOf(as[0].outcomes).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}. Name one or two things, never a list of three.` : ""}`;
    const asks = as.map((a) => ASKS[a.id] || proseName(a)).join(" or ");
    const asksQ = !o.cta || o.cta === "question" || o.cta === "statementQuestion";
    const when = t && t.ask ? ` ${t.ask}` : "";
    const p3 = !asksQ ? "Close the way the closing line in the system prompt says."
      : as.length > 1
      ? `End with one short question, in your own words, asking whether the area you spoke to is something they are looking at${when}. For example: ${as.map((a) => ASKS[a.id] || proseName(a)).join(", or ")}. Ask about that one area only, and do not assume what they use today.`
      : `End with one short question, in your own words, asking whether ${asks} is something they are looking at${when}. Do not assume what they use today.`;
    return ["Write the email in this order. This replaces any other order given below.", `1. ${p1}`, `2. ${p2}`, `3. ${p3}`].join("\n");
  }

  // ----- Weave: work the area, Timing and Touchpoint into the starting prompt's own sentences -----
  // What each starter angle says in the four places a Wired CIO user prompt names the area. Written the way the
  // live sequences word it (Jack's Dynamics Sequence, Carly's Wired Solutions Outbound, the M365 Sequences), so
  // aiming a prompt at an area changes the wording in those spots and nothing else. A custom angle builds its
  // own from its topic, pains and outcomes.
  //   focus:  "For this email focus on our reason for reaching out to be around ___."
  //   around: "... thought it was worth following up given we work with companies ... around ___."
  //   assume: "In the second paragraph, make a reasonable assumption about ___."
  //   ask:    "End with an open ending question around ___."
  //   close:  "End with a closing statement around ___" (a step that ends without a question)
  const MATERIAL = {
    "dyn-any": { later: "them planning for growth and wanting systems that can keep up, and how Dynamics grows with the business without starting over", next: "them using a few separate systems for finance, sales or operations and how bringing them onto one Dynamics platform cuts down the double entry", focus: "Microsoft Dynamics as a platform we implement and support with ongoing services", around: "Microsoft Platforms such as Microsoft Dynamics",
      assume: "them being on systems today that may have some pain points and have they ever considered or heard of Microsoft Dynamics and what it is able to offer, as well as how it connects well with everything else they use from Microsoft",
      ask: "what they are using today for business applications and platforms and let them know we tend to see clients and companies on Dynamics bring multiple systems into one well connected platform and find out if that is something they have ever thought about or may be pursuing",
      close: "Dynamics working well with everything they use from Microsoft as well as how it can bring multiple systems into one platform if they are ever looking to consolidate" },
    "dyn-full": { later: "them having had a project that did not stick, and how training and support after go live is what makes a system get used", next: "them wanting a partner who does not hand the system off after go live, and how Wired CIO stays on to train the team and support it", focus: "Microsoft Dynamics, as one partner from the first project through go live with training and ongoing support after", around: "Microsoft Dynamics, from new projects to training and ongoing support",
      assume: "them either looking at a new system or already being on Dynamics, and how having one partner who runs the project and then stays on for training and ongoing support keeps things simple",
      ask: "what they are using today for business applications and if one Dynamics partner for a new project, or for training and support after go live, is something they have ever thought about or may be pursuing",
      close: "having one Dynamics partner from the project through training and ongoing support" },
    "dyn-support": { later: "them wanting new reports or changes as the business grows, and how an ongoing partner makes those without a new project each time", next: "them having Dynamics in place but changes and fixes waiting on whoever has time, and how an ongoing partner keeps it working for how they run today", focus: "ongoing support for Microsoft Dynamics, as a partner that supports the platform day to day after go live", around: "Microsoft Dynamics and the ongoing support that comes after go live",
      assume: "them already being on Dynamics and how an ongoing Dynamics partner can handle the day to day support and help their team get more out of it",
      ask: "who supports their Dynamics today and if having an ongoing partner for it is something they have ever thought about or may be pursuing",
      close: "having an ongoing Dynamics partner for day to day support and training" },
    "dyn-impl": { later: "them worried about the time a new system takes, and how a phased plan keeps the disruption small", next: "them weighing a new system and not sure where to start, and how a partner can scope the project in phases so the business keeps running", focus: "Microsoft Dynamics implementations, as the partner that plans and runs the project", around: "Microsoft Dynamics implementations",
      assume: "them having systems today that the business may have outgrown and how a Dynamics project, planned and run by one partner, brings those systems into one platform",
      ask: "what they are using today for business applications and if a Dynamics project is something they have ever thought about or may be pursuing",
      close: "planning and running a Dynamics project that brings their systems into one platform" },
    bc: { later: "them wanting reports without exporting to Excel, and how Business Central gives that from the same system", next: "them spending a lot of time on month end close across separate tools, and how Business Central puts finance and inventory in one system", focus: "Dynamics 365 Business Central as the ERP we implement and support with ongoing services", around: "ERP platforms such as Dynamics 365 Business Central",
      assume: "them running finance and operations on accounting software or spreadsheets that may have some pain points today and have they ever considered or heard of Business Central and how it connects with the rest of their Microsoft setup",
      ask: "what they are using today for accounting and ERP and if a platform like Business Central is something they have ever thought about or may be pursuing",
      close: "Business Central bringing finance and operations into one ERP that works with the rest of their Microsoft setup" },
    crm: { later: "them wanting a forecast leadership can trust, and how a CRM the team uses every day gets them there", next: "them keeping the pipeline in spreadsheets and inboxes, and how Dynamics 365 Sales gives the team one place to track deals inside Outlook", focus: "Dynamics 365 Sales as the CRM we implement and support with ongoing services", around: "CRM platforms such as Dynamics 365 Sales",
      assume: "them tracking customers and deals across a few tools today that may have some pain points and have they ever considered or heard of Dynamics 365 Sales and how it works inside Outlook and Teams",
      ask: "what they are using today to track customers and pipeline and if a CRM like Dynamics 365 Sales is something they have ever thought about or may be pursuing",
      close: "Dynamics 365 Sales keeping customers and pipeline in one place inside Outlook and Teams" },
    fo: { later: "them planning inventory or demand by hand, and how Finance and Operations ties planning to what is selling", next: "them tying entities or locations together by hand at month end, and how Finance and Operations gives one view across all of them", focus: "Dynamics 365 Finance and Operations for companies with more than one entity or location", around: "Dynamics 365 Finance and Operations",
      assume: "them running more than one entity or location on systems that may have some pain points today and how Finance and Operations brings them onto one platform",
      ask: "how they manage finance and operations across entities today and if a platform like Finance and Operations is something they have ever thought about or may be pursuing",
      close: "Finance and Operations bringing their entities and locations onto one platform" },
    "ms-partner": { later: "them having a project in mind but no one to run it, and how the same partner who supports them day to day can take it on", next: "them working with more than one vendor for Microsoft today, and how one partner for all of it keeps things simple", focus: "their whole Microsoft setup and to position ourselves as a Microsoft Solutions Partner, from day to day and ongoing support to handling projects or platform implementations", around: "their whole Microsoft setup",
      assume: "them being in Microsoft today and state how a partner can handle ongoing day to day support to projects and implementations. State we tend to see companies using multiple partners where as we can typically cover all of Microsoft as well as platform support in addition to licensing",
      ask: "what they do today for support, internal or a 3rd party, and if it ever makes sense to have a conversation to see if we might be someone worth partnering with",
      close: "having one Microsoft partner for everything from day to day support to projects" },
    "m365-support": { later: "them adding people or changing roles often, and how a support partner handles those changes so nothing gets missed", next: "them having Microsoft 365 questions and user changes handled by whoever has time, and how a support partner owns that so the team can focus on their work", focus: "their Microsoft 365 environment and the ongoing day to day support we provide for it", around: "their Microsoft 365 environment and ongoing support",
      assume: "them relying on Microsoft 365 every day and how a partner for ongoing support takes the day to day questions and changes off their plate",
      ask: "who supports their Microsoft 365 today, internal or a 3rd party, and if an ongoing support partner is something they have ever thought about or may be pursuing",
      close: "having a partner for ongoing Microsoft 365 support" },
    lic: { later: "them not sure which plan each person needs, and how a review explains the options in plain terms", next: "them paying for a few licenses nobody uses anymore, and how a quick review lines each license up with the person using it", focus: "a review of their Microsoft 365 licensing, so they pay for what each person uses", around: "Microsoft 365 licensing",
      assume: "them having Microsoft 365 licenses that grew over time and may not match what each person uses today, and how a licensing review finds the right fit",
      ask: "when they last looked at their Microsoft 365 licensing and if a review is something they have ever thought about or may be pursuing",
      close: "a review of their Microsoft 365 licensing to match what each person uses" },
    csp: { later: "them wanting one invoice and one contact for Microsoft, and how a CSP partner gives them that", next: "them handling Microsoft billing on one side and support on another, and how a CSP partner keeps both with the same team", focus: "moving their Microsoft licensing and billing to Wired CIO as their CSP partner", around: "Microsoft licensing and billing as a CSP partner",
      assume: "them buying Microsoft licensing directly or through a reseller today and how moving it to a CSP partner puts their licensing and billing with a team that also supports it",
      ask: "how they buy their Microsoft licensing today and if moving it to a CSP partner is something they have ever thought about or may be pursuing",
      close: "moving their Microsoft licensing and billing to a CSP partner that also supports it" },
    azure: { later: "them wanting room to grow without buying more hardware, and how Azure lets them add capacity when they need it", next: "them having hardware coming up for renewal, and how moving those workloads to Azure with a partner avoids buying it again", focus: "Azure and moving servers and applications from on site into the cloud", around: "Azure and cloud migrations",
      assume: "them running servers or applications on site today that may have some pain points and have they ever considered moving them to Azure with a partner that plans and supports the move",
      ask: "where their servers and applications run today and if a move to Azure is something they have ever thought about or may be pursuing",
      close: "moving servers and applications to Azure with a partner that plans and supports it" },
    g2m: { later: "them wanting Teams and Outlook to work together for everyone, and how a planned move gets the whole team there", next: "them using Google Workspace alongside a few Microsoft tools, and how one move to Microsoft 365 puts everyone on the same system", focus: "moving from Google Workspace to Microsoft 365", around: "moves from Google Workspace to Microsoft 365",
      assume: "them being on Google Workspace today and how a planned move brings their email and files into Microsoft 365 alongside Teams",
      ask: "what they use today for email and files and if a move to Microsoft 365 is something they have ever thought about or may be pursuing",
      close: "a planned move from Google Workspace to Microsoft 365" },
    docai: { later: "them growing document volume without adding people, and how automation keeps up with it", next: "them spending hours on documents that arrive the same way every time, and how Azure AI can pull that data out for them", focus: "automating document work like invoices and forms with Azure AI", around: "Azure and document automation",
      assume: "them keying in invoices and forms by hand today and how Azure Document Intelligence can read that data for them",
      ask: "how they handle document data entry today and if automating it is something they have ever thought about or may be pursuing",
      close: "automating document data entry with Azure Document Intelligence" },
    managed: { later: "them wanting IT costs they can plan around, and how a managed partner gives a steady monthly cost", next: "them having IT issues land on someone who already has another job, and how a managed IT partner takes that on day to day", focus: "managed IT, with Wired CIO acting as their IT team day to day", around: "managed IT and support",
      assume: "them handling IT with a small team or one person today and how a managed IT partner covers the day to day so they can focus on the business",
      ask: "who handles their IT today, internal or a 3rd party, and if a managed IT partner is something they have ever thought about or may be pursuing",
      close: "having a managed IT partner cover the day to day" },
    comanaged: { later: "them wanting their IT person to have someone to call, and how a partner gives them that backup", next: "them having bigger IT projects waiting behind the day to day work, and how a partner can take on either one", focus: "co-managed IT, with Wired CIO backing up their own IT team", around: "co-managed IT that works alongside an internal team",
      assume: "them having an IT person or team that is stretched today and how a partner can back them up while they keep control",
      ask: "how their IT team is set up today and if backup from a partner is something they have ever thought about or may be pursuing",
      close: "a partner backing up their IT team while they keep control" },
    security: { later: "them being asked by clients or insurers about their security, and how a review gives them a clear answer", next: "them wanting a clear picture of where their Microsoft security settings stand, and how a review gives them that in plain terms", focus: "security and compliance in their Microsoft environment", around: "security and compliance in Microsoft",
      assume: "them having compliance requirements to meet and how a review of their Microsoft security settings helps them meet those with confidence",
      ask: "how they handle security and compliance today and if a review is something they have ever thought about or may be pursuing",
      close: "a review of their Microsoft security and compliance settings" },
    backup: { later: "them having Microsoft 365 data that is not backed up outside Microsoft, and how a backup plan covers it", next: "them not knowing how long it would take to get back up after an outage, and how a tested recovery plan answers that", focus: "backup and recovery for their Microsoft 365 data and systems", around: "backup and disaster recovery",
      assume: "them having backups in place that may not have been tested in a while and how a partner can test them and set up a clear recovery plan",
      ask: "how their backups are handled today and if a tested recovery plan is something they have ever thought about or may be pursuing",
      close: "tested backups and a clear recovery plan" },
    automation: { later: "them having an approval or request process that runs on email, and how a simple app can track it", next: "them copying data between tools by hand, and how an automation can move it for them", focus: "custom builds and automation around how their business works", around: "custom builds and automation on Microsoft platforms",
      assume: "them doing some work by hand or across separate tools today and how a custom build or automation can take that on",
      ask: "where their team spends time on manual work today and if a custom build or automation is something they have ever thought about or may be pursuing",
      close: "a custom build or automation around how their business works" },
  };
  function materialOf(a) {
    if (MATERIAL[a.id]) return MATERIAL[a.id];
    const firstOf = (x) => clean(String(x || "").split(/;\s*/)[0]).replace(/[.\s]+$/, "");
    const name = proseName(a), want = ASKS[a.id] || name;
    return {
      focus: name, around: name,
      assume: a.pains ? `${lowerFirst(firstOf(a.pains))}${a.outcomes ? `, and how Wired CIO helps them get to ${lowerFirst(firstOf(a.outcomes))}` : ""}` : `${name} for a company like theirs, and how Wired CIO helps with it`,
      ask: `whether ${want} is something they have ever thought about or may be pursuing`,
      close: name,
      later: a.pains && String(a.pains).split(/;\s*/)[2] ? lowerFirst(clean(String(a.pains).split(/;\s*/)[2]).replace(/[.\s]+$/, "")) : "",
      next: a.pains && String(a.pains).split(/;\s*/)[1] ? lowerFirst(clean(String(a.pains).split(/;\s*/)[1]).replace(/[.\s]+$/, "")) : "",
    };
  }
  // The four spots in a Wired CIO user prompt where the area is named.
  const FOCUS_SENT_RE = /^\s*for this email,?\s+(?:focus\s+)+on\b/i;
  const LAST_FOCUS_RE = /^\s*for this (?:last|final) email\b/i;
  const AROUND_RE = /(\b(?:industries|theirs|like theirs|companies)\s+around\s+)(.+?)(?=\s+and thought\b|[.!?]?\s*$)/i;
  const MENTION_RE = /^(\s*mention that you (?:reached out|called|tried them)(?: [a-z ]{0,20}?)?)\s+and thought it was worth following up\b/i;
  const ASSUME_RE = /^\s*in the (?:second|middle|next) paragraph,?\s+make a reasonable assumption\b/i;
  const PERSONAL_RE = /^\s*this should be personal\b/i;
  const ASK_END_RE = /^\s*(?:end|close|finish) with (?:an? |one )?(?:open(?: |-)?ending |open |short |simple )?question\b/i;
  const OPEN_RE = /^\s*(?:open with|start with|begin with)\b/i;
  const SECOND_RE = /^\s*in the (?:second|middle|next) paragraph\b/i;
  const END_RE = /^\s*(?:end with|close with|finish with|end on)\b/i;
  // The sentence that says where this email sits. Rewritten for a picked Touchpoint, in the same words.
  const TOUCH_FRAME_RE = /^\s*(?:this (?:email )?is (?:a |the |an |my )?(?:cold|first|second|third|follow|last|final|initial)|this is the (?:first|second|third|last|final))/i;
  const CLOSE_OUT_OPEN_RE = /don't want to be a pest|reached out a few times different ways/i;
  const TOUCH_SENTENCE = {
    first: (n) => `This email is a cold outreach following a few call attempts in the past, in which I, ${n}, was unable to reach the prospect by phone, and it is the first email they get from me.`,
    second: (n) => `This email is a follow up to my earlier email, after a few call attempts in the past in which I, ${n}, was unable to reach the prospect by phone.`,
    third: (n) => `This email follows two earlier emails and a few call attempts in which I, ${n}, was unable to reach the prospect, so keep it shorter than the first.`,
    final: (n) => `This is the last email I, ${n}, send after a few calls and emails with no reply, so keep it brief and leave the door open.`,
  };
  // Leftovers from older Generator versions, so a saved draft used as a starting prompt never stacks them.
  const OLD_ANGLE_RE = /(?:^|\s)Angle for this email:[^\n]*?(?=\s*(?:\n|$|Angle for this email:|You work for))/g;
  const OLD_FOCUS_SENT_RE = /^\s*(?:Make this (?:whole )?email about|Where the instructions below speak generally|The assumption you make about them is one of these|The value you point to:|If the email asks a question, ask it about|Tie the new year to|Keep it to the one partner story|Do not pitch (?:the others|any other Wired CIO service)|Write the email in this order)/i;
  function cleanOld(text) {
    return String(text || "").replace(OLD_ANGLE_RE, "").split("\n").map((line) => line.split(/(?<=[.!?])\s+/).filter((s) => !OLD_FOCUS_SENT_RE.test(s)).join(" "))
      .join("\n").replace(/^\s*\d\.\s*$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  }
  /**
   * Work the picked area, Timing and Touchpoint into the starting prompt's own sentences. The paragraphs, their
   * order, the merge fields and the rules never change: only the wording in the spots that name the area, the
   * sentence that says where the email sits, and a few words of timing. Returns { text, focused }.
   */
  function weave(usr, as, o) {
    const t = timingPlan(o);
    const name = senderFirstName(o, usr);
    const area = !o.keepBase && as.length;
    const mats = as.map(materialOf);
    // Two or more angles: name each one short, and let the email pick the one that fits.
    const many = mats.length > 1, names = as.map(proseName).join(" or ");
    const short = (x) => String(x).split(/\.\s+/)[0];
    const join = (k) => (!many ? mats[0][k]
      : k === "ask" ? `whether ${as.map((a) => ASKS[a.id] || proseName(a)).join(" or ")} is something they have ever thought about or may be pursuing`
      : `${names}, whichever fits them best`);
    const assumeText = () => (many ? `whichever of these fits them best, ${mats.map((m) => short(m.assume)).join(", or ")}` : mats[0].assume);
    const tail = t && t.ask ? `, ${t.ask}` : "";
    const seen = { focus: false, mention: false, open: false, end: false, touch: false };
    const notLast = !!o.touch && o.touch !== "final";
    let skipAssume = false;
    const paras = String(usr || "").split(/\n\s*\n/).map((para) => {
      if (/^\s*(?:\{\{#if|[A-Za-z ]{1,24}:\s*\{\{)/.test(para) || /^\s*writing rules|^\s*\(\d+\)/im.test(para) || /^\s*output only\b/i.test(para)) return para;
      return para.split("\n").map((line) => {
        skipAssume = false;
        return line.split(/(?<=[.!?])\s+/).map((sent) => {
          if (skipAssume && !PERSONAL_RE.test(sent) && !END_RE.test(sent)) return "";
          skipAssume = false;
          if (TOUCH_FRAME_RE.test(sent)) { seen.touch = true; if (o.touch) return TOUCH_SENTENCE[o.touch](name); }
          if (LAST_FOCUS_RE.test(sent)) {
            seen.focus = true;
            // A close out's focus started from, with a Touch that isn't the last email: a normal focus sentence.
            if (notLast) {
              const m = /dive in deeper around\s+(.+?)(?:,\s*and are always\b|\.(?:\s|$))/i.exec(sent);
              const what = area ? `${join("focus")}${t && t.focus ? `, ${t.focus}` : ""}` : m ? m[1].replace(/[.\s]+$/, "") : "";
              return what ? `For this email focus on our reason for reaching out to be around ${what}.` : sent.replace(/^(\s*)For this (?:last|final) email\b/i, "$1For this email");
            }
            if (!area) return sent;
            return `For this last email, keep it brief and high level, and let them know we are always here to dive in deeper around ${join("focus")}, and are always interested in having a conversation to see if it makes sense to go deeper${t && t.focus ? `, ${t.focus}` : ""}.`;
          }
          if (FOCUS_SENT_RE.test(sent)) {
            seen.focus = true;
            if (!area && !(t && t.focus)) return sent;
            const head = area ? `For this email focus on our reason for reaching out to be around ${join("focus")}` : sent.replace(/[.\s]+$/, "");
            return `${head}${t && t.focus ? `, ${t.focus}` : ""}.`;
          }
          let s = sent;
          if (area && AROUND_RE.test(s)) s = s.replace(AROUND_RE, (m, lead) => `${lead}${mats[0].around}`);
          if (t && t.mention && /^\s*mention that/i.test(s) && s.includes(t.mention)) seen.mention = true;
          if (t && t.mention && MENTION_RE.test(s)) { seen.mention = true; s = s.replace(MENTION_RE, (m, lead) => `${lead}, and ${t.mention}, thought it was worth following up again`); }
          if (OPEN_RE.test(s)) {
            seen.open = true;
            // The close out's "I don't want to be a pest" open, on a step that isn't the last email.
            if (notLast && CLOSE_OUT_OPEN_RE.test(s)) return o.touch === "first"
              ? `Open with "Hi {{contact.first_name}}," then introduce yourself in the first sentence as ${name} from Wired CIO.`
              : `Open with something similar to, ${laterOpen(o.touch === "third" ? 3 : 2)}, then introduce yourself in the first sentence as ${name} from Wired CIO.`;
          }
          if (notLast) s = s.replace(/,\s*without repeating the earlier emails?(?=[.,])/i, o.touch === "first" ? "" : "$&").replace(/\bto reach out once more\b/i, o.touch === "first" ? "to reach out" : "$&");
          if (area && ASSUME_RE.test(s)) {
            skipAssume = true;
            return `In the second paragraph, make a reasonable assumption about ${assumeText()}.`;
          }
          if (END_RE.test(s)) {
            seen.end = true;
            if (area) return ASK_END_RE.test(s) && ctaAsks(o.cta) ? `End with an open ending question around ${join("ask")}${tail}.` : `End with a closing statement around ${join("close")}, and to reach out if it is ever worth connecting${tail}.${ASK_END_RE.test(s) ? " No question." : ""}`;
            return tail && ASK_END_RE.test(s) && !s.includes(t.ask) ? `${s.replace(/[.\s]+$/, "")}${tail}.` : s;
          }
          return s;
        }).filter(Boolean).join(" ");
      }).join("\n");
    });
    // No "mention that you reached out" line to carry the timing: one sentence after the Open with line.
    if (t && !seen.mention && !/After the introduction, /.test(paras.join("\n"))) {
      const after = ` After the introduction, ${openWhy(t, "you wanted to get back in touch")}.`;
      let done = false;
      for (let i = 0; i < paras.length && !done; i++) {
        paras[i] = paras[i].split("\n").map((line) => {
          if (done) return line;
          const parts = line.split(/(?<=[.!?])\s+/);
          const k = parts.findIndex((p) => OPEN_RE.test(p));
          if (k < 0) return line;
          done = true; parts[k] = parts[k].replace(/\s+$/, "") + after; return parts.join(" ");
        }).join("\n");
      }
    }
    // A prompt with no line about where the email sits gets one for a picked Touchpoint, after who you are.
    if (o.touch && !seen.touch) {
      const i = paras.findIndex((p) => /^\s*you work for\b/i.test(p));
      if (i >= 0) paras[i] = paras[i].replace(/^(.*?[.!?])(\s|$)/s, `$1 ${TOUCH_SENTENCE[o.touch](name)}$2`);
    }
    // A prompt with no focus sentence gets one, at the end of its "You work for Wired CIO" paragraph.
    if (area && !seen.focus) {
      const i = paras.findIndex((p) => /^\s*you work for\b/i.test(p));
      if (i >= 0) { paras[i] = `${paras[i].replace(/\s+$/, "")} For this email focus on our reason for reaching out to be around ${join("focus")}${t && t.focus ? `, ${t.focus}` : ""}.`; seen.focus = true; }
    }
    let out = paras.join("\n\n");
    if (!String(usr || "").trim() && as.length && (o.timing || o.touch)) {
      out = [`Open with "Hi {{contact.first_name}}," then introduce yourself in the first sentence as ${name} from Wired CIO.${t ? ` After the introduction, ${openWhy(t, "you wanted to introduce yourself")}.` : ""}`,
        `In the second paragraph, make a reasonable assumption about ${assumeText()}. End with an open ending question around ${join("ask")}${tail}.`].join("\n\n");
    }
    return { text: out, focused: seen.focus };
  }

  // How a starter angle reads inside a sentence. A custom angle uses its own topic, else its name.
  const TOPICS = { "dyn-any": "Dynamics 365", "dyn-full": "having one Dynamics 365 partner from the project on, with training and ongoing support after", "dyn-support": "ongoing support for their Dynamics 365", "dyn-impl": "a Dynamics 365 implementation project", "ms-partner": "having one Microsoft partner for all of Microsoft", "m365-support": "ongoing Microsoft 365 support", lic: "a review of their Microsoft 365 licensing", csp: "moving their Microsoft licensing and billing to Wired CIO as their CSP partner" };
  const lowerFirst = (x) => String(x || "").replace(/^[A-Z](?=[a-z])/, (ch) => ch.toLowerCase());
  const proseName = (a) => clean(a.topic) || TOPICS[a.id] || clean(a.name).replace(/\s*\([^)]*\)\s*$/, "");
  /** One short line under the angle: what the email is about. The detail lives in the system prompt. */
  function focusLine(as) {
    return as.length > 1
      ? `Make this email about whichever of these fits this person best: ${as.map(proseName).join(" or ")}.`
      : `Make this email about ${proseName(as[0])}.`;
  }
  function focusParagraph(as, o) {
    if (o && o.__planned) return as.length > 1
      ? `Make this whole email about one of these, whichever fits this person best: ${as.map(proseName).join("; ")}. Do not pitch the others or any other Wired CIO service.`
      : `Make this whole email about ${proseName(as[0])}. ${as[0].audience ? `It is for ${lowerFirst(clean(as[0].audience).replace(/[.\s]+$/, ""))}. ` : ""}${WHOLE_ECOSYSTEM.has(as[0].id) ? "Keep it to the one partner story." : "Do not pitch any other Wired CIO service."}`;
    if (as.length > 1) return `Make this whole email about one of these, whichever fits this person best: ${as.map(proseName).join("; ")}. Do not pitch the others or any other Wired CIO service.`;
    const a = as[0], name = proseName(a), broad = WHOLE_ECOSYSTEM.has(a.id);
    const firstOf = (t) => clean(String(t || "").split(/;\s*/)[0]).replace(/[.\s]+$/, "");
    return [
      `Make this whole email about ${name}.`,
      a.audience && `It is for ${lowerFirst(clean(a.audience).replace(/[.\s]+$/, ""))}.`,
      `Where the instructions below speak generally about their systems, their Microsoft setup, pain points or bringing in a partner, make each of those about ${name} specifically.`,
      a.pains && `The assumption you make about them is one of these: ${clean(a.pains).replace(/[.\s]+$/, "")}. Pick the one that fits their title and company.`,
      a.outcomes && `The value you point to: ${firstOf(a.outcomes)}.`,
      `If the email asks a question, ask it about ${name}.`,
      o && o.timing === "newYear" && a.outcomes && `Tie the new year to ${name}: the year ahead is when they can have this: ${firstOf(a.outcomes)}.`,
      broad ? "Keep it to the one partner story. Do not list every service." : "Do not pitch any other Wired CIO service.",
    ].filter(Boolean).join(" ");
  }


  const FOCUS_START = "### Focus for this version";
  const FOCUS_END = "### End of focus";
  const USER_START = "Angle for this email:";
  // Who the email is from. "both" is for a sequence that sends from Jack's and Carly's mailboxes:
  // Apollo fills {{sender_first_name}} with whichever rep's mailbox sends that email.
  // Each rep's voice, built from how they actually write: their own hand-written Outlook emails
  // (Jack's follow-ups after calls, Carly's own example email and notes to Jack) plus their Apollo
  // emails that got replies, Sep to Dec 2026. Tone and habits only, nothing personal.
  const VOICE_JACK = "Jack's voice. Plain, direct and respectful, like a confident peer who already works in this space. Short paragraphs, one idea each, two or three sentences at most. Opens straight in with no warmup (\"Thanks for taking my call.\", \"Good talking with you earlier.\", \"Tried reaching you earlier this week.\"). Says what he knows about them in plain words (\"Sounds like you're all set on licensing\") and names the specific product, never a vague \"solutions\". When there is something to ask, asks one clear, specific question, the way he would say it out loud. Comfortable with a no and takes the pressure off in a sentence (\"No pressure on our end.\", \"Feel free to reach out whenever the timing makes sense.\"). A friendly last line like \"Have a great weekend\" is his style, with no name after it. Never gushing, never \"I'd love to\", never salesy.";
  const VOICE_CARLY = "Carly's voice. Warm, kind and easy to read, like a helpful person you already like. Opens with a short, friendly line (\"Thanks for the chat today.\", \"Hope your week is going well.\"). Explains what Wired CIO does in everyday words, with a small reassuring detail where it fits (\"We can run all of your tech or back up your IT team while you keep control.\", \"your tenant always stays yours\"). Asks out of genuine curiosity (\"I'm curious what might be driving...\") rather than pushing. Closes softly and openly (\"If this sounds useful, I'd love to hear more about what's on your plate.\", \"Happy to chat whenever it makes sense for you.\"). Never pushy, never asks for a meeting outright, never sounds desperate.";
  // Where this email sits in the sequence. Apollo's AI can't see the earlier emails, so this tells it.
  const TOUCHES = {
    first: "Touchpoint: this is the first email in the sequence and an introduction. They have not had an email from us before, so do not refer to an earlier email or say you are following up. Introduce yourself and Wired CIO plainly in the first sentence, then say in one plain line why you are writing to them now.",
    second: "Touchpoint: this is the second email, a follow up to one earlier email they did not answer. You may mention reaching out once, lightly and in a few words. Bring a new detail or angle instead of repeating the first email.",
    third: "Touchpoint: this is the third email, after two earlier emails with no reply. Keep it shorter than a first email, try a different angle from before, and mention earlier outreach at most once.",
    final: "Touchpoint: this is the last email in the sequence. Keep it brief and gracious and leave the door open. Do not call it a last or final email.",
  };
  const TOUCH_LABELS = { first: "First", second: "Second", third: "Third", final: "Final" };
  // Timing: when the email lands, so it can be framed around it. Never a deadline, never pressure.
  const TIMING_TAIL = "Work it in once, in a few natural words, where it fits. Never as a deadline, never as pressure, and never as the main point of the email.";
  const TIMINGS = {
    newYear: "Timing: this email goes out going into the new year, and that is the reason for writing now. Near the top, say we are going into the new year, then tie it to the topic of this email and the closing question. The email flow in the user prompt says exactly where. Always say it as going into the new year, never as the year wrapping up, ending or closing, and never as the new year coming up or starting, because these emails send over several weeks. Plain words, said once or twice at most. Never as a deadline, never as pressure, no countdowns and no \"before the year gets away from you.\"",
    newQuarter: `Timing: this email goes out at the start of a new quarter. Frame it around what they have planned for the quarter ahead. ${TIMING_TAIL}`,
    budget: `Timing: this email goes out while companies plan next year's budget. Frame it around planning and budgeting for the year ahead. ${TIMING_TAIL}`,
  };
  const TIMING_LABELS = { newYear: "New year", newQuarter: "New quarter", budget: "Budget planning", custom: "Custom" };
  function timingLine(o) {
    const t = (o || {}).timing;
    if (t === "custom") { const x = clean((o || {}).timingText).replace(/[.\s]+$/, ""); return x ? `Timing: ${x}. ${TIMING_TAIL}` : ""; }
    return TIMINGS[t] || "";
  }
  const SENDERS = {
    jack: `Sender: Jack from Wired CIO. Introduce the sender as Jack from Wired CIO in the first sentence only, never again. ${VOICE_JACK}`,
    carly: `Sender: Carly from Wired CIO. Introduce the sender as Carly from Wired CIO in the first sentence only, never again. ${VOICE_CARLY}`,
    both: `Sender: this sequence sends from both Jack's and Carly's mailboxes. Introduce the sender as {{sender_first_name}} from Wired CIO in the first sentence only, never again. Never write a rep's name in place of {{sender_first_name}}, and never mention the other rep. Write in the voice of whoever {{sender_first_name}} is. If it is Jack: ${VOICE_JACK.replace("Jack's voice. ", "")} If it is Carly: ${VOICE_CARLY.replace("Carly's voice. ", "")}`,
  };

  const clean = (s) => String(s || "").trim();
  const stripBlock = (text, start, end) => {
    const t = String(text || "");
    const a = t.indexOf(start);
    if (a < 0) return t.trimEnd();
    const b = end ? t.indexOf(end, a) : -1;
    const tail = b < 0 ? (end ? "" : t.slice(a).replace(/^.*\n?/, "")) : t.slice(b + end.length);
    return (t.slice(0, a) + tail).replace(/\n{3,}/g, "\n\n").trim();
  };

  const list = (a) => (Array.isArray(a) ? a : [a]).filter(Boolean);
  const nameOf = (angles) => list(angles).map((a) => clean(a.name)).join(" + ");

  /** The focus block for one angle, or a combined one when several are picked. */
  function focusBlock(angles, opts) {
    const as = list(angles);
    if (as.length > 1) return multiFocusBlock(as, opts);
    const angle = as[0];
    const o = opts || {};
    const lines = [
      `${FOCUS_START} (Wired CIO: ${clean(angle.name)})`,
      SENDERS[o.sender] || "",
      TOUCHES[o.touch] || "",
      timingLine(o),
      angle.audience && `Who this is for: ${clean(angle.audience)}.`,
      angle.pains && `What they deal with: ${clean(angle.pains)}.`,
      angle.outcomes && `What Wired CIO helps them get to: ${clean(angle.outcomes)}.`,
      angle.proof && `Credibility, in one line at most: ${clean(angle.proof)}.`,
      ONE_AREA,
      isDynamicsAngle(angle) ? "" : NO_DYNAMICS,
      lengthLine(o.length),
      CTAS[o.cta] || CLOSE_DEFAULT,
      HUMAN,
      clean(o.extra) && `Also: ${clean(o.extra)}`,
      FOCUS_END,
    ];
    return lines.filter(Boolean).join("\n");
  }

  function multiFocusBlock(as, opts) {
    const o = opts || {};
    const lines = [`${FOCUS_START} (Wired CIO: ${nameOf(as)})`, SENDERS[o.sender] || "", TOUCHES[o.touch] || "", timingLine(o), "This email can speak to these areas:"].filter(Boolean);
    for (const a of as) {
      lines.push(`${as.indexOf(a) + 1}. ${clean(a.name)}${a.audience ? `. For: ${clean(a.audience)}` : ""}${a.pains ? `. They deal with: ${clean(a.pains)}` : ""}${a.outcomes ? `. Wired CIO helps them get to: ${clean(a.outcomes)}` : ""}.`);
    }
    const proof = as.map((a) => clean(a.proof)).find(Boolean);
    lines.push(
      proof && `Credibility, in one line at most: ${proof}.`,
      MANY_AREAS,
      as.some(isDynamicsAngle) ? "" : NO_DYNAMICS,
      lengthLine(o.length),
      CTAS[o.cta] || CLOSE_DEFAULT,
      HUMAN,
      clean(o.extra) && `Also: ${clean(o.extra)}`,
      FOCUS_END,
    );
    return lines.filter(Boolean).join("\n");
  }

  /**
   * A new version of `base` aimed at `angle` (one angle, or an array of them). Running it twice, or on its own output, replaces the
   * focus block instead of stacking a second one.
   */
  function generate(base, angle, opts) {
    const b = base || {};
    const o = opts || {};
    const sys = stripBlock(stripBlock(b.systemPrompt, FOCUS_START, FOCUS_END), TOPIC_START, TOPIC_END);
    // A user prompt built part by part in the Generator replaces the starting prompt's own.
    const usr0 = nyWording(cleanOld(stripBlock(typeof o.userBody === "string" ? o.userBody : b.userPrompt, USER_START, "\n\n")));
    const as = list(angle);
    const block = focusBlock(as, o);
    // Focus: the picked area leads, the starting prompt's pitch for other areas comes out.
    const own = as.length ? areasOf(as) : null;
    const focus = { areas: own, angleAreas: as.map((a) => areasOf([a])), removed: [], template: false, kept: !!o.keepBase };
    // The area, Timing and Touchpoint go into the starting prompt's own sentences first, so the focus pass
    // below only takes out what still pitches another area.
    const woven = as.length ? weave(usr0, as, o) : { text: usr0, focused: false };
    const usr = woven.text;
    let sysIn = sys, usrIn = usr;
    if (own && !o.keepBase) {
      const s1 = focusText(sysIn, own), u1 = focusText(usrIn, own, { rulesToo: true });
      sysIn = s1.text; usrIn = u1.text;
      focus.removed.push(...s1.removed.map((t) => ({ where: "system", text: t })), ...u1.removed.map((t) => ({ where: "user", text: t })));
      if (TEMPLATE_RE.test(sysIn)) {
        const t = untemplate(sysIn); sysIn = t.text; focus.template = true;
        focus.removed.push(...t.removed.map((x) => ({ where: "system", text: x, why: "copied a fixed template word for word" })));
      }
    }
    focus.plan = !!(as.length && (o.timing || o.touch));
    let sysBase = sysIn, usrBase = usrIn, scrubbed = 0;
    if (as.length && !as.some(isDynamicsAngle)) {
      const a1 = scrubDynamics(sysIn), a2 = scrubDynamics(usrIn);
      sysBase = a1.text; usrBase = a2.text; scrubbed = a1.n + a2.n;
    }
    // A Close that doesn't ask: the starting prompt's closing question becomes a closing statement.
    if (as.length && !ctaAsks(o.cta)) usrBase = closeAsStatement(usrBase, o.cta);
    let senderSwapped = 0;
    if (o.sender) {
      const s1 = swapSender(sysBase, o.sender), s2 = swapSender(usrBase, o.sender);
      sysBase = s1.text; usrBase = s2.text; senderSwapped = s1.n + s2.n;
    }
    // The starting prompt names the area in its own focus sentence, so it needs no angle line of its own.
    const userLine = woven.focused ? "" : `${USER_START} ${nameOf(as)}.`;
    const topic = as.length ? topicBlock(as, focus.template) : "";
    const sysOut = [topic, sysBase, block].filter(Boolean).join("\n\n");
    // Whatever still names another area (rules, or a kept prompt) is listed so it can be checked by eye.
    focus.leftover = own ? [...focusText(sysBase, own, { rulesToo: true }).removed.map((t) => ({ where: "system", text: t })), ...focusText(usrBase, own, { rulesToo: true }).removed.map((t) => ({ where: "user", text: t }))] : [];
    return {
      subject: clean(o.subject) || clean(b.subject),
      systemPrompt: sysOut,
      userPrompt: [userLine, usrBase].filter(Boolean).join("\n\n"),
      focus,
      dynamicsRemoved: scrubbed,
      senderSwapped,
    };
  }


  // ----- Follow-on steps: build step 2, 3 … and the close out from the first email's user prompt -----
  // Same paragraphs, merge fields and rules as the first email. What changes is what the live later steps
  // change (11/23/26 Dynamics Emails, Wired Solutions Outbound): where the email sits, the focus, the open
  // ("not sure if you saw my last email" / "I don't want to be a pest"), a new assumption, and the close.
  const ORDINAL = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"];
  // How a later step opens, in Jack's live wording, varied so a long sequence never repeats back to back.
  const LATER_OPENS = ["not sure if you saw my last email, but wanted to try you again", "I know I've reached out a couple of times now, but wanted to try you once more",
    "wanted to follow up on my earlier note", "I know my emails may have landed at a busy time, but wanted to share one more thought",
    "hope things are going well, wanted to share another way we help companies like theirs", "I wanted to pass along one more idea that might be useful"];
  // Fresh sides of an area for the middle steps of a long sequence, once the angle's own points are used.
  const SIDES = [(a) => `how ${a} fits the way their team works day to day`, (a) => `what getting started with ${a} looks like when a partner plans it with them`,
    (a) => `how ${a} keeps up as the business grows`, (a) => `the time their team spends on manual work that ${a} could take on`,
    (a) => `how a partner keeps ${a} working well after it is set up`, (a) => `the first questions companies like theirs tend to ask about ${a}`,
    (a) => `how ${a} ties into the Microsoft tools they already use`, (a) => `what a short review of where they stand on ${a} could show them`];
  const laterOpen = (step) => LATER_OPENS[(Math.max(2, step) - 2) % LATER_OPENS.length];
  function followOn(firstUser, opts) {
    const o = opts || {};
    let text = nyWording(cleanOld(stripBlock(String(firstUser || ""), USER_START, "\n\n")));
    // A step with its own Timing drops the first email's timing words before its own go in.
    const ownPlan = o.timing && o.timing !== "none" ? timingPlan(o) : null;
    if (o.timing === "none" || (ownPlan && hasOtherTiming(text, ownPlan))) text = stripTiming(text);
    const step = Math.max(2, Number(o.step) || 2), final = !!o.final;
    const name = senderFirstName(o, text);
    const t = o.timing === "none" ? null : timingPlan(o) || (/going into the new year|year (?:is )?wrapping up/i.test(text) ? TIMING_PLAN.newYear : null);
    const as = list(o.angles);
    const dir = clean(o.direction).replace(/[.\s]+$/, "");
    // A step can speak to its own angle. It still ties back to the first email's area.
    // A step can be aimed at one or more areas of its own. Areas the first email already covers narrow
    // the step to them; new areas lead the step and tie back to the first email's area.
    const pick = list(o.stepAngles && o.stepAngles.length ? o.stepAngles : o.stepAngle ? [o.stepAngle] : []);
    const fresh = pick.filter((p) => !as.some((a) => a.id === p.id));
    const narrow = pick.length && !fresh.length ? pick : null;
    const sa = fresh.length ? (pick.length === 1 ? pick[0] : { id: pick.map((p) => p.id).join("+"), name: pick.map((p) => p.name).join(" + ") }) : null;
    const sm = !sa ? null : pick.length === 1 ? materialOf(pick[0]) : (() => {
      const ms = pick.map(materialOf), wants = pick.map((p) => ASKS[p.id] || proseName(p));
      return { focus: `${pick.map(proseName).join(" or ")}, whichever fits them best`, around: ms.map((m) => m.around).join(" and "),
        assume: `whichever of these fits them best, ${ms.map((m) => m.assume).join(", or ")}`, ask: `whether ${wants.join(" or ")} is something they have ever thought about or may be pursuing`, close: pick.map(proseName).join(" or ") };
    })();
        // The area, read from the first email's own focus sentence (or the angles when it has none).
    const fm = /for this email,?\s+(?:focus\s+)+on\s+(?:our reason for reaching out to be around\s+)?(.+?)(?:,\s*(?:going into the new (?:year|quarter)|while companies plan next year))?\.(?:\s|$)/i.exec(text);
    const lm = /for this (?:last|final) email[^.]*?dive in deeper around\s+(.+?)(?:,\s*and are always\b|\.(?:\s|$))/i.exec(text);
    let area = fm ? fm[1].replace(/,\s*whichever fits them best$/i, "") : lm ? lm[1].replace(/,\s*whichever fits them best$/i, "") : as.length ? as.map(proseName).join(" or ") : "their Microsoft setup";
    const areaN = narrow ? narrow.map(proseName).join(" or ") : null;
    const em = /end with an? (?:open(?: |-)?ending |open |short )?question around\s+(.+?)(?:,\s*(?:going into the new (?:year|quarter)|for the quarter ahead|as they plan next year))?\.(?:\s|$)/i.exec(text);
    let askCore = em ? em[1] : `whether ${area} is something they have ever thought about`;
    if (narrow) { area = areaN; askCore = `whether ${narrow.map((p) => ASKS[p.id] || proseName(p)).join(" or ")} is something they have ever thought about or may be pursuing`; }
    const am = /\b(?:industries|theirs|like theirs|companies)\s+around\s+(.+?)(?=\s+and thought\b|\.(?:\s|$))/i.exec(text);
    const around = am ? am[1] : area;
    const NUM = ["", "one", "two", "three", "four", "five", "six", "seven"];
    const earlier = step === 2 ? "my earlier email" : step <= 5 ? `my ${NUM[step - 1]} earlier emails` : "my earlier emails";
    const ny = t ? (t === TIMING_PLAN.newYear ? " in the new year" : t === TIMING_PLAN.newQuarter ? " this quarter" : " as they plan next year") : "";
    const tf = t && t.focus ? `, ${t.focus}` : "";
    // A new assumption for each middle step: the next pain point of the picked area, or the direction given.
    // Each angle's next point first (step 2 takes the first angle's, step 3 the second's), then its main one.
    const pa = narrow || as, pool = pa.length ? [...pa.map((a) => materialOf(a).next), ...pa.map((a) => materialOf(a).later)].filter(Boolean) : [];
    // Once each angle's two points are used, its other pains, then a set of fresh sides of the area, so no two
    // middle steps of a long sequence share an assumption.
    const extraPains = pa.flatMap((a) => { const ps = String(a.pains || "").split(/;\s*/).map((x) => lowerFirst(clean(x).replace(/[.\s]+$/, ""))).filter(Boolean); return [...(MATERIAL[a.id] ? ps.slice(0, 1) : []), ...ps.slice(3)]; });
    const sideOf = pa.length ? pa.map(proseName).join(" or ") : area;
    const sides = SIDES.map((f) => f(sideOf));
    const all = pool.length ? [...pool, ...extraPains.filter((x) => !pool.includes(x)), ...sides] : ["", ...extraPains, ...sides];
    const k = step - 2;
    // Step 2 of an angle with no points of its own keeps the plain "a different side" line.
    const pain = !pa.length || (!pool.length && k === 0) ? "" : k < all.length ? all[k] : `${all[k % all.length]}, this time in email ${step}`;
    let skip = false;
    const seen = { touch: false, open: false, assume: false, end: false };
    const paras = text.split(/\n\s*\n/).map((para) => {
      if (/^\s*(?:\{\{#if|[A-Za-z ]{1,24}:\s*\{\{)/.test(para) || /^\s*output only\b/i.test(para)) return para;
      if (/^\s*writing rules|^\s*\(\d+\)/im.test(para)) {
        if (!final) return para;
        // The close out ends on a statement: the rules say so, the way the live close-outs do.
        return para.split("\n").map((l) => l
          .replace(/followed by (?:the|a) one-line closing ask/i, "followed by a one-line closing statement")
          .replace(/^(\(2\)\s*).*$/i, "$1under 60 words total, end with a statement, not a question")
          .replace(/,\s*plus the question mark on the closing ask/i, "")
          .replace(/no rhetorical questions except the closing ask/i, "no questions at all")).join("\n");
      }
      return para.split("\n").map((line) => { skip = false; return line.split(/(?<=[.!?])\s+/).map(function one(sent) {
        if (skip && !PERSONAL_RE.test(sent) && !END_RE.test(sent)) return "";
        skip = false;
        // The first email's own "No question." after its End line: the End line below sets the step's own ending.
        if (seen.end && /^\s*No questions?\.\s*$/.test(sent)) return "";
        if (/^\s*this (?:email )?is (?:a |the |an |my )?(?:cold|first|second|third|follow|last|final|initial)|^\s*this is the (?:first|second|third|last|final)/i.test(sent))
          return (seen.touch = true) && final ? `This is my last email in this sequence, after a few calls and emails in which I, ${name}, was unable to reach the prospect.`
            : `This email is a follow up to ${earlier}, after a few call attempts in the past in which I, ${name}, was unable to reach the prospect by phone.`;
        if (FOCUS_SENT_RE.test(sent))
          return final ? `For this last email, keep it brief and high level, and let them know we are always here to dive in deeper around ${dir || (sa ? (() => { const extra = fresh.map(proseName).filter((x) => !area.toLowerCase().includes(x.toLowerCase())); return extra.length ? `${area}, as well as ${extra.join(" and ")}` : area; })() : areaN || area)}, and are always interested in having a conversation to see if it makes sense to go deeper${tf}.`
            : dir ? `For this email focus on our reason for reaching out to be around ${dir}${tf}.`
            : sm ? `For this email focus on our reason for reaching out to be around ${sm.focus}, as another way we help alongside ${area}${tf}.`
            : `For this email focus on seeing if they are considering ${area} at all now or in the future${tf}.`;
        if (OPEN_RE.test(sent)) {
          seen.open = true;
          if (final) return `Open with a statement around, I, ${name}, have reached out a few times different ways now and I don't want to be a pest, then let them know I thought it was worth another shot to reach them.`;
          const rest = /introduce yourself in the first sentence as [^,.]+?from Wired CIO(.*)$/i.exec(sent);
          return `Open with something similar to, ${laterOpen(step)}, then introduce yourself in the first sentence as ${name} from Wired CIO${rest ? rest[1] : "."}`;
        }
        if (/^\s*mention that you\b/i.test(sent))
          return final ? `Let them know we have worked with similar companies to theirs around ${around}${t ? `, and ${t === TIMING_PLAN.newYear ? "going into the new year" : `with ${t.why.replace(/^with /, "")}`}, it felt like a good time to reach out once more` : ""}.`
            : `Mention that you have reached out a few times by phone and email${t && t.mention ? `, and ${t.mention}, thought it was worth following up again` : " and thought it was worth following up again"} given we work with companies and organizations in similar fields and industries around ${around}.`;
        if (ASSUME_RE.test(sent) || (SECOND_RE.test(sent) && !PERSONAL_RE.test(sent))) {
          skip = true; seen.assume = true;
          if (final) return `In the second paragraph, keep it to one short line about ${dir || area}, without repeating the earlier emails.`;
          const what = dir ? `${lowerFirst(dir)}, and how Wired CIO helps with it` : sm ? `${sm.assume}. Tie it back to the earlier email in a few words, as part of the same conversation` : pain ? lowerFirst(pain) : `a different side of ${area} than the earlier email${step > 2 ? "s" : ""}, and how Wired CIO helps with it`;
          return `In the second paragraph, make a reasonable assumption about ${what}.${sm ? "" : ` Make it a new point the earlier email${step > 2 ? "s" : ""} did not make.`}`;
        }
        if (END_RE.test(sent))
          return (seen.end = true) && final ? `End with a closing statement around how they can reach out if it ever makes sense to talk about ${dir || area}. The ending should be around feel free to reach out if it is worth connecting at any point${ny}. No questions.`
            : `End with a short open ending question around ${sm ? sm.ask : askCore}${t && t.ask ? `, ${t.ask}` : ""}${sm ? "" : `, asked a different way than the earlier email${step > 2 ? "s" : ""}`}.`;
        return sent;
      }).filter(Boolean).join(" "); }).join("\n");
    });
    // A starting prompt without one of these lines still gets it, in the paragraph it belongs to.
    const prose = paras.map((p, i) => (!/^\s*(?:\{\{#if|[A-Za-z ]{1,24}:\s*\{\{)/.test(p) && !/^\s*writing rules|^\s*\(\d+\)/im.test(p) && !/^\s*output only/i.test(p) ? i : -1)).filter((i) => i >= 0);
    const ctx = prose.find((i) => /^\s*you work for/i.test(paras[i]));
    const firstBody = prose.find((i) => i !== ctx);
    const lastBody = prose.filter((i) => i !== ctx).pop();
    if (!seen.touch && ctx !== undefined) {
      const line = final ? `This is my last email in this sequence, after a few calls and emails in which I, ${name}, was unable to reach the prospect.` : `This email is a follow up to ${earlier}, after a few call attempts in the past in which I, ${name}, was unable to reach the prospect by phone.`;
      paras[ctx] = paras[ctx].replace(/^(.*?[.!?])(\s|$)/s, `$1 ${line}$2`);
    }
    if (!seen.open && firstBody !== undefined) paras[firstBody] = `${final ? `Open with a statement around, I, ${name}, have reached out a few times different ways now and I don't want to be a pest, then let them know I thought it was worth another shot to reach them.` : `Open with something similar to, ${laterOpen(step)}, then introduce yourself in the first sentence as ${name} from Wired CIO.`} ${paras[firstBody]}`;
    if (lastBody !== undefined) {
      if (!seen.assume) {
        const what = dir ? `${lowerFirst(dir)}, and how Wired CIO helps with it` : sm ? sm.assume : pain ? lowerFirst(pain) : `a different side of ${area}, and how Wired CIO helps with it`;
        const line = final ? `Keep the middle to one short line about ${dir || area}, without repeating the earlier emails.` : `Make a reasonable assumption about ${what}.`;
        paras[lastBody] = /\bend with\b/i.test(paras[lastBody]) ? paras[lastBody].replace(/(\s*)(End with)/i, `$1${line} $2`) : `${paras[lastBody]} ${line}`;
      }
      if (!seen.end) paras[lastBody] = `${paras[lastBody]} ${final ? `End with a closing statement around how they can reach out if it ever makes sense to talk about ${dir || area}. The ending should be around feel free to reach out if it is worth connecting at any point${ny}. No questions.` : `End with a short open ending question around ${sm ? sm.ask : askCore}${t && t.ask ? `, ${t.ask}` : ""}.`}`;
    }
    return paras.join("\n\n");
  }
  /** The same system prompt for another touchpoint: its Touchpoint line swapped, everything else as is. */
  /** The system prompt for a later step: its own touchpoint line (swapped, or added before the end of
   * the focus block when the prompt has none) and, on the close out, an ending with no question. */
  // ----- Tone and A/B/C delivery tests, per step -----
  // Tone: how it sounds, picked for the persona. One line in the system prompt, never in the user prompt's outline.
  const TONES = {
    warm: { label: "Warm and friendly", persona: "Owners, office managers", line: "Tone: warm and friendly, like a helpful person they already like. Easy, kind words, never pushy." },
    direct: { label: "Direct and brief", persona: "CFOs, busy executives", line: "Tone: direct and brief. Respect their time, get to the point in plain words, no warm up and no filler." },
    consultative: { label: "Consultative", persona: "IT leaders, operations leads", line: "Tone: consultative. Sound like someone who has seen this many times and is offering a useful view, not selling." },
    peer: { label: "Casual peer", persona: "Founders, small business owners", line: "Tone: casual, one business owner to another. Relaxed, plain, the way you would text a colleague." },
    formal: { label: "Polished and formal", persona: "Senior executives, regulated industries", line: "Tone: polished and professional. Full sentences, no slang, calm and respectful." },
    technical: { label: "Technical and specific", persona: "IT managers, system admins", line: "Tone: technical and specific. Name the Microsoft area plainly and talk about the work, not benefits." },
  };
  /** Set or swap the Tone line in a system prompt. "" leaves it as it is. */
  function applyTone(sys, tone) {
    const t0 = TONES[tone]; let s = String(sys || "");
    if (!t0) return s;
    const t = { line: `${t0.line} This replaces any tone or voice described above.` };
    if (/^Tone:[^\n]*$/m.test(s)) return s.replace(/^Tone:[^\n]*$/m, t.line);
    return /^### End of focus/m.test(s) ? s.replace(/^### End of focus/m, `${t.line}\n### End of focus`) : `${s.replace(/\s+$/, "")}\n\n${t.line}`;
  }
  // Delivery: how a B or C version says the same outline. Each changes the same few spots only: one
  // line in the system prompt, one sentence after the opening, one after the assumption, and how the close is phrased.
  const DELIVERIES = {
    observation: { label: "Observation first", sys: "Delivery: leads with one plain observation about companies like theirs, then gets to who we are and why we are writing.", open: "For delivery, start the body with one short, plain observation about companies like theirs in their industry, then the introduction.", lead: "Then", second: "Say the assumption as a plain observation, the way you would say it to a peer.", mention: "Then mention that", assume: "share a plain observation, the way you would say it to a peer, about", end: "End with a short, curious question around", endFinal: "End with a short, easy closing statement around", rule4: "(4) write it as a plain observation from someone who knows the space. Vary sentence length" },
    brief: { label: "Short and direct", sys: "Delivery: short and direct. Fewer words than usual, one idea per sentence, nothing extra.", open: "For delivery, keep it short and direct, with the introduction and the reason for writing in one sentence.", lead: "In a few words,", second: "Say the main point in one sentence, then one sentence on how we help.", mention: "In a few words, mention that", assume: "say in one sentence a reasonable assumption about", end: "End with one short, direct question around", endFinal: "End with a one-line closing statement around", rule4: "(4) short sentences, one idea each, nothing extra" },
    value: { label: "Value first", sys: "Delivery: opens with the help we give, then who we are, then the reason for writing.", open: "For delivery, say in a few plain words what we help companies like theirs with before the introduction.", lead: "After that,", second: "Put how Wired CIO helps ahead of the main point.", mention: "After that, mention that", assume: "lead with how Wired CIO helps, then make a reasonable assumption about", end: "End with a short open question around", endFinal: "End with a short closing statement around", rule4: "(4) lead each paragraph with the help, then the reason. Vary sentence length" },
    similar: { label: "Similar companies", sys: "Delivery: frames it around what we see with similar companies, never naming one and never inventing detail.", open: "For delivery, work in one plain line about what we see with similar companies, with no names and nothing made up.", lead: "In passing,", second: "Frame the main point as something we often see with companies like theirs.", mention: "In passing, mention that", assume: "say what we often see with companies like theirs around", end: "End with a short question, asked the way you would ask a peer, around", endFinal: "End with a short closing statement, in a peer's words, around", rule4: "(4) talk about what similar companies see, never name one. Vary sentence length" },
    personal: { label: "Personal note", sys: "Delivery: reads as a personal note from the sender to this one person, plain and human.", open: "For delivery, add one short line on why the sender wanted to write to them specifically, based on their title or industry only.", lead: "In your own words,", second: "Keep the main point personal, as the sender's own read of their role.", mention: "In your own words, mention that", assume: "give your own honest read, as the sender, on", end: "End with a short, personal question around", endFinal: "End with a short, personal closing statement around", rule4: "(4) write it like a personal note to one person. Vary sentence length" },
  };
  const VARIANT_DEFAULTS = { B: "observation", C: "brief" };
  /** A B or C version of a step: the same outline, delivered differently, optionally in its own tone.
   * The same spots change for every delivery: the system Delivery line, a delivery sentence after the
   * opening, how the Mention line, the assumption and the close are phrased, and writing rule (4). */
  function variantOf(sys, usr, v) {
    const o = v || {}, d = DELIVERIES[o.delivery];
    let S_ = applyTone(sys, o.tone), U = String(usr || "");
    if (!d) return { systemPrompt: S_, userPrompt: U };
    S_ = /^Delivery:[^\n]*$/m.test(S_) ? S_.replace(/^Delivery:[^\n]*$/m, d.sys) : /^### End of focus/m.test(S_) ? S_.replace(/^### End of focus/m, `${d.sys}\n### End of focus`) : `${S_.replace(/\s+$/, "")}\n\n${d.sys}`;
    let opened = false, said = false, assumed = false;
    U = U.split("\n").map((line) => {
      if (/^\(4\)/.test(line)) return d.rule4;
      return line.split(/(?<=[.!?])\s+(?=[A-Z(])/).map((x) => {
        if (!opened && OPEN_RE.test(x)) { opened = true; return `${x} ${d.open}`; }
        if (!said && /^\s*Mention that\b/.test(x)) { said = true; return x.replace(/^(\s*)Mention that\b/, `$1${d.mention}`); }
        if (!said && /^\s*Let them know\b/.test(x)) { said = true; return x.replace(/^(\s*)Let them know\b/, `$1${d.lead} let them know`); }
        if (/make a reasonable assumption about\b/i.test(x)) { assumed = true; return x.replace(/make a reasonable assumption about\b/i, d.assume); }
        if (/keep it to one short line about\b/i.test(x)) { assumed = true; return x.replace(/keep it to one short line about\b/i, `keep it to one short line, ${d.lead.replace(/,$/, "").toLowerCase()}, about`); }
        if (END_RE.test(x)) return x.replace(/^(\s*)(?:End|Close|Finish) with (?:an? |one )?(?:short |simple )?(?:open(?: |-)?ending |open |short )?question around/i, `$1${d.end}`)
          .replace(/^(\s*)(?:End|Close|Finish) with an? (?:short |brief )?closing(?: statement)? around/i, `$1${d.endFinal}`);
        return x;
      }).join(" ");
    }).join("\n");
    const tail = [opened ? "" : d.open, assumed ? "" : d.second].filter(Boolean).join(" ");
    if (tail) U = /\n\n(?=Writing rules|Output only)/.test(U) ? U.replace(/\n\n(?=Writing rules|Output only)/, ` ${tail}\n\n`) : `${U.replace(/\s+$/, "")} ${tail}`;
    return { systemPrompt: S_, userPrompt: U };
  }
  /** What a B or C version must do: keep the outline, change the delivery. */
  function benchmarkVariant(a, v, delivery) {
    const d = DELIVERIES[delivery] || {}, kept = sameAs(`${a.systemPrompt}\n${a.userPrompt}`, `${v.systemPrompt}\n${v.userPrompt}`);
    const u = v.userPrompt || "", spots = [d.open, d.mention, `${d.lead} let them know`, d.assume, d.second, "keep it to one short line, ", d.end, d.endFinal, d.rule4].filter((x) => x && u.includes(x)).length;
    const paras = (t) => String(t || "").split(/\n\n+/).length;
    const merge = (t) => (String(t).match(/\{\{[^}]+\}\}/g) || []).join(" ");
    return [
      { id: "kept", label: `Keeps at least 75% of A (${Math.round(kept * 100)}%)`, ok: kept >= 0.75, why: "too much changed" },
      { id: "changed", label: `Changes the delivery in at least 4 places (${spots})`, ok: spots >= 4 && kept < 1, why: "" },
      { id: "format", label: "Same paragraphs and merge fields as A", ok: paras(a.userPrompt) === paras(u) && merge(a.userPrompt) === merge(u), why: "the outline changed" },
      { id: "delivery", label: "Delivery line in the system prompt", ok: !d.sys || String(v.systemPrompt).includes(d.sys), why: "missing" },
    ];
  }
  /** How much of A a version keeps, by words in sentences left exactly as they were (0 to 1). */
  function sameAs(a, b) {
    const sents = (t) => String(t || "").split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
    const B = new Set(sents(b)); let keep = 0, all = 0;
    for (const x of sents(a)) { const n = x.split(/\s+/).length; all += n; if (B.has(x)) keep += n; }
    return all ? keep / all : 1;
  }
  /** Whether a prompt carries timing words from a plan other than `own`. */
  function hasOtherTiming(text, own) {
    const mine = new Set([own.focus, own.ask, own.mention, own.why].filter(Boolean));
    const other = Object.values(TIMING_PLAN).filter((t) => t !== own).flatMap((t) => [t.focus, t.ask, t.mention]).filter((x) => x && !mine.has(x));
    return other.some((x) => String(text || "").includes(x)) || (own !== TIMING_PLAN.newYear && / in the new year\b/.test(String(text || "")));
  }
  /** Take timing wording out of a prompt (for a step set to no timing, or to a different timing). */
  function stripTiming(text) {
    const tails = Object.values(TIMING_PLAN).flatMap((t) => [t.focus, t.ask, t.mention]).filter(Boolean);
    let s = String(text || "").replace(/\s*After the introduction, [^.]*?you wanted to (?:get back in touch|introduce yourself)\./g, "");
    for (const x of new Set(tails)) s = s.split(`, and ${x}, thought`).join(" and thought").split(`, ${x}`).join("").split(` ${x}`).join("");
    return s.replace(/ in the new year\b/g, "").replace(/^Timing:[^\n]*\n?/m, "");
  }
  const ctaAsks = (cta) => !cta || !CTAS[cta] || cta === "question" || cta === "statementQuestion";
  /** A user prompt's closing question, and the writing rules that allow it, turned into a closing statement for a Close that doesn't ask. */
  function closeAsStatement(usr, cta) {
    return String(usr || "").replace(/End with (?:a short |an? |one )?(?:short )?open ending question around (.+?)(?:, asked a different way than the earlier emails?)?\./, (m, x) => `End with a short closing statement around ${x.replace(/^whether (.+?) is something they have ever thought about(?: or may be pursuing)?/i, "$1, and that we are here if it is ever worth a conversation")}, leaving the door open${cta === "call" ? ", with a low pressure offer of a short call" : cta === "soft" ? ", with a soft offer to share more" : ""}. No question.`)
      .replace(/one question max in the email/i, "end with a statement, not a question")
      .replace(/, plus the question mark on the closing ask/i, "")
      .replace(/followed by the one-line closing ask/i, "followed by a one-line closing statement")
      .replace(/no rhetorical questions except the closing ask/i, "no questions at all")
      .replace(/No question\.(?:\s+No questions?\.)+/g, "No question.");
  }
  /** One step's own settings, applied on top of what it was built from. Each key left empty keeps the
   * first email's: sender (jack/carly/both), timing (none or a timing), length ("short", "standard" or
   * "custom:60-75"), cta (a close). Returns { systemPrompt, userPrompt }. */
  function adjustStep(sys, usr, set, opts) {
    const o = set || {}, final = !!(opts && opts.final);
    let S_ = applyTone(sys, o.tone), U = String(usr || "");
    if (o.sender && SENDERS[o.sender]) {
      // Swap names first, then set the Sender line, so the Both line keeps each rep's own voice by name.
      S_ = swapSender(S_, o.sender).text; U = swapSender(U, o.sender).text;
      S_ = /^Sender:[^\n]*$/m.test(S_) ? S_.replace(/^Sender:[^\n]*$/m, SENDERS[o.sender]) : S_.replace(/^### End of focus/m, `${SENDERS[o.sender]}\n### End of focus`);
    }
    if (o.timing) {
      const line = o.timing === "none" ? "" : TIMINGS[o.timing] || "";
      S_ = /^Timing:[^\n]*$/m.test(S_) ? S_.replace(/^Timing:[^\n]*\n?/m, line ? `${line}\n` : "") : line ? S_.replace(/^### End of focus/m, `${line}\n### End of focus`) : S_;
    }
    const r = o.length ? lengthRange(o.length) : null;
    if (r) {
      const ll = lengthLine(o.length);
      S_ = /^Keep the email between[^\n]*$/m.test(S_) ? S_.replace(/^Keep the email between[^\n]*$/m, ll) : S_.replace(/^### End of focus/m, `${ll}\n### End of focus`);
      S_ = S_.replace(/Every email is \d{2,3} words max/i, `Every email is ${r[1]} words max`);
      U = U.replace(/\(2\)\s*(?:\d{2,3} to \d{2,3}|under \d{2,3}) words total/i, `(2) ${r[0]} to ${r[1]} words total`);
    }
    // "As step 1": a later step keeps the first email's Close, read from the system prompt it was built from.
    const inherited = !o.cta && !final ? Object.keys(CTAS).find((k) => new RegExp(`^${CTAS[k].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m").test(S_)) : "";
    if (inherited && !ctaAsks(inherited)) U = closeAsStatement(U, inherited);
    if (o.cta && CTAS[o.cta]) {
      const ctaRe = new RegExp(`^(?:${Object.values(CTAS).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}|End with a short, warm closing statement that leaves the door open\\. No question\\.)$`, "m");
      S_ = ctaRe.test(S_) ? S_.replace(ctaRe, CTAS[o.cta]) : S_.replace(/^### End of focus/m, `${CTAS[o.cta]}\n### End of focus`);
      const asks = o.cta === "question" || o.cta === "statementQuestion";
      if (!asks && !final) U = closeAsStatement(U, o.cta);
      if (asks && final) {
        U = U.replace(/ No questions\./, " Then one short, open question that grows out of the email.")
          .replace(/end with a statement, not a question/i, "one question max, at the end")
          .replace(/no questions at all/i, "no rhetorical questions except the closing ask");
      }
    }
    return { systemPrompt: S_, userPrompt: U };
  }
  /** Older New year wording ("year wrapping up", "new one starting") becomes "going into the new year",
   * since a sequence's emails send over several weeks. */
  /** "say that going into the new year, you wanted…" reads once, not twice. */
  function openWhy(t, tail) {
    return t === TIMING_PLAN.newYear ? `say in a few plain words that going into the new year, ${tail}` : `${t.open}, and say that ${t.why}, ${tail}`;
  }
  function nyWording(text) {
    return String(text || "")
      .replace(/^Timing: this email goes out as one year closes[^\n]*/m, TIMINGS.newYear)
      .replace(/,? ?(?:and )?with the year (?:is )?wrapping up and (?:a|the) new one (?:is )?starting,/gi, ", and going into the new year,")
      .replace(/with the year (?:is )?wrapping up and (?:a|the) new one (?:is )?starting/gi, "going into the new year")
      .replace(/with the new year (?:starting|coming up|ahead)/gi, "going into the new year")
      .replace(/acknowledge,? in a few plain words,? that the year is wrapping up and a new one is starting/gi, "say, in a few plain words, that we are going into the new year");
  }
  function retouchSystem(sys, touch, stepAngle) {
    const line = TOUCHES[touch];
    let s = nyWording(sys);
    if (!line) return s;
    if (stepAngle && stepAngle.name) {
      const add = `This email leads with ${stepAngle.name}, as part of the same conversation as the areas above. Tie it back to them in a few words.`;
      s = /^### End of topic/m.test(s) ? s.replace(/^### End of topic/m, `${add}\n### End of topic`) : `${add}\n\n${s}`;
    }
    if (/^Touchpoint:.*$/m.test(s)) s = s.replace(/^Touchpoint:.*$/m, line);
    else if (touch !== "first") s = /^### End of focus/m.test(s) ? s.replace(/^### End of focus/m, `${line}\n### End of focus`) : `${s.replace(/\s+$/, "")}\n\n${line}`;
    if (touch === "final") {
      s = s.replace(/(?:End|Close|Finish) with a short open[- ]ended statement, then one short open question[^.]*\.(?:\s*Write the question fresh[^.]*\.)?/i, "End with a short, warm closing statement that leaves the door open. No question.")
        .replace(/(?:End|Close|Finish) with (?:one |a )?(?:short )?(?:open[- ]ended |open )?question[^.]*\./i, "End with a short, warm closing statement that leaves the door open. No question.")
        .replace(/Never say this is a final attempt, a last note or one more shot\./i, "Never call this a final attempt or a last note.");
    }
    return s;
  }

  // ----- Benchmarks: what a built user prompt must include, checked on every build -----
  // Each check names what it looks for, so a miss says exactly what is wrong.
  const CLOSE_OUT_WORDS_RE = /This is my last email|For this (?:last|final) email|don't want to be a pest/i;
  function benchmark(base, angles, opts, out) {
    const o = opts || {}, as = list(angles), b = base || {}, res = [];
    const add = (id, label, ok, why) => res.push({ id, label, ok: !!ok, why: ok ? "" : why || "" });
    const src = String(typeof o.userBody === "string" ? o.userBody : b.userPrompt || "");
    const u = String((out && out.userPrompt) || "");
    const paras = (x) => String(x).split(/\n\s*\n/).filter((p) => p.trim());
    const live = /^\s*you work for wired cio/i.test(cleanOld(src));
    const prose = paras(u).filter((p) => !/^\s*(?:\{\{#if|[A-Za-z ]{1,24}:\s*\{\{)/.test(p) && !/^\s*writing rules|^\s*\(\d+\)/im.test(p) && !/^\s*output only/i.test(p)).join("\n");
    if (src.trim()) {
      add("format", "Same paragraphs, in the same order", paras(u).length - (/^Angle for this email:/.test(u) ? 1 : 0) === paras(cleanOld(src)).length, `${paras(cleanOld(src)).length} paragraphs before, ${paras(u).length} after`);
      const merge = paras(src).filter((p) => /^\s*[A-Za-z ]{1,24}:\s*\{\{/m.test(p));
      add("merge", "Merge fields kept word for word", merge.every((p) => u.includes(p.trim())), "a merge-field block changed");
      const rules = paras(src).find((p) => /^\s*writing rules/im.test(p));
      const nm = (x) => String(x).replace(/\b(?:Jack|Carly|\{\{sender_first_name\}\})\b/g, "NAME").replace(/\b(?:him|her|them|his|their|he|she|they)\b/g, "P");
      // A Close that doesn't ask changes the question rules, the same way a later step's Close does.
      const want = rules && (as.length && !ctaAsks(o.cta) ? closeAsStatement(rules.trim(), o.cta) : rules.trim());
      if (rules) add("rules", "Writing rules kept", nm(u).includes(nm(want)), "the writing rules changed");
    }
    if (as.length) {
      if (live) {
        add("no-angle-line", "No angle line added", !/Angle for this email:/.test(u), "an Angle for this email line was added");
        add("one-focus", "One focus sentence", (u.match(/For this (?:last )?email,? (?:focus )+on|For this last email/g) || []).length === 1, "zero or several focus sentences");
      }
      if (!o.keepBase) {
        const fs = (/For this (?:last )?email[^.]*\./.exec(u) || [""])[0];
        const named = as.some((a) => fs.includes(materialOf(a).focus) || fs.includes(proseName(a)));
        if (live) add("area", "Focus sentence names the area", named, "the focus sentence doesn't name the picked area");
        const own = areasOf(as);
        if (own) {
          const off = focusText(prose.split("\n").filter((l) => !/^\s*you work for/i.test(l)).join("\n"), own, { rulesToo: true }).removed;
          add("on-area", "Nothing pitches another area", !off.length, off[0] ? `“${off[0].slice(0, 90)}”` : "");
        }
      }
    }
    const t = timingPlan(o);
    if (t && t.focus) add("timing", "Timing worked into its own lines", u.includes(t.focus) || u.includes(t.mention || "\u0000") || u.includes(t.open), "the timing never reaches the user prompt");
    if (!o.timing) add("no-timing", "No timing words when no Timing is picked", !/going into the new (?:year|quarter)|year (?:is )?wrapping up/i.test(u) || /going into the new (?:year|quarter)|year (?:is )?wrapping up/i.test(src), "timing words without a Timing");
    if (o.touch && o.touch !== "final") add("touch-clean", "No close out wording", !CLOSE_OUT_WORDS_RE.test(u), (CLOSE_OUT_WORDS_RE.exec(u) || [""])[0]);
    if (o.touch && live) add("touch", "Touchpoint sentence matches", u.includes(TOUCH_SENTENCE[o.touch](senderFirstName(o, src))), "the call-attempts sentence wasn't set for the touchpoint");
    const name = { jack: "Jack", carly: "Carly" }[o.sender];
    if (name) add("sender", `Written as ${name}`, !new RegExp(`\\b${name === "Jack" ? "Carly" : "Jack"}\\b`).test(u), `the other rep's name is still in it`);
    const hits = copyCheck(prose).map((h) => h.word);
    add("words", "No banned or pressure words", !hits.length, hits.join(", "));
    add("dashes", "No em or en dashes", !/[\u2013\u2014]/.test(prose), "a dash in the prompt's own words");
    if (as.length && (!o.cta || o.cta === "question")) {
      const closing = /\bend with (?:a |an )?closing\b/i.test(src);
      add("close", closing ? "Keeps its closing statement, about the area" : "Ends with a question about the area", closing ? /End with a closing statement around/.test(u) : /end with (?:an? |one )?(?:open(?: |-)?ending |short |open )?question/i.test(u) || !/\bend with\b/i.test(src), closing ? "the closing statement wasn't aimed" : "no closing question");
    } else if (as.length && !ctaAsks(o.cta)) add("close", "Ends on a statement (its Close)", !/\bend with (?:an? |one )?(?:short )?(?:open(?: |-)?ending |short |open )?question\b/i.test(u), "the closing question was kept");
    return res;
  }
  /** Benchmarks for a whole sequence built from one first email: each step's own and how they connect. */
  /** meta[i] (optional) is that step's own { touch, cta }, so a step set to the close out, or to end on a
   * statement, is checked against what was picked instead of its position. */
  function benchmarkSequence(steps, area, meta) {
    const res = [];
    const add = (step, id, label, ok, why) => res.push({ step, id, label, ok: !!ok, why: ok ? "" : why || "" });
    const paras = (x) => String(x).split(/\n\s*\n/).filter((p) => p.trim()).length;
    const pick = (u, re) => (re.exec(u) || [""])[0];
    const n = steps.length;
    steps.forEach((u, i) => {
      const m = (meta && meta[i]) || {};
      const s = i + 1, last = m.touch ? m.touch === "final" : i === n - 1 && n > 1;
      // A later step left on "As step 1" keeps the first email's Close.
      const cta = m.cta || (i > 0 && !last && meta && meta[0] && meta[0].cta) || "";
      const asks = cta ? ctaAsks(cta) : !last;
      add(s, "format", "Same paragraphs as step 1", paras(u) === paras(steps[0]), `${paras(steps[0])} vs ${paras(u)}`);
      if (area) add(s, "area", "Ties back to the sequence's area", u.includes(area), "doesn't name the sequence's area");
      if (i === 0) return;
      add(s, "touch", "Says which email this is", last ? /This is my last email/.test(u) : /This email is a follow up to my/.test(u), "the call-attempts sentence wasn't moved on");
      add(s, "open", "Opens differently from the step before", pick(u, /Open with[^.]*\./) !== pick(steps[i - 1], /Open with[^.]*\./), "same opening line as the previous step");
      if (!last) { const mine = pick(u, /make a reasonable assumption about[^.]*\./i); add(s, "new-point", "A new assumption, not the earlier ones", !!mine && steps.slice(0, i).every((p) => pick(p, /make a reasonable assumption about[^.]*\./i) !== mine), mine ? "repeats an earlier step's assumption" : "no assumption"); }
      if (!asks) add(s, "close", last ? "Close out ends on a statement" : "Ends on a statement (its Close)", /No questions?\./.test(u) && /end with a statement, not a question|no questions at all/.test(u), "the step still asks a question");
      else add(s, "question", "Ends with a question", /End with (?:a short |an |one short, )?(?:open ending |direct |curious |personal )?question\b|Then one short, open question/i.test(u), "no closing question");
    });
    return res;
  }

  // ----- copy check: Jack's banned words and fear/urgency language -----
  const BANNED = ["streamline", "streamlining", "synergy", "value proposition", "touch base", "game changer", "revolutionary",
    "transformative", "supercharge", "delve", "unparalleled", "groundbreaking", "cutting-edge", "cutting edge", "innovative",
    "seamless", "robust", "leverage", "utilize", "best-in-class", "holistic", "proactive", "cyber threats", "cybersecurity",
    "hacked", "breach", "attacked", "vulnerability", "gaps", "critical", "urgent",
    // Rule (13) of the live prompts bans these too.
    "cyber", "security risks", "cobbled", "risk", "danger"];
  // Wired CIO's house list. Checked in the emails a mock draft writes; Jack's own live prompt wording is left as is.
  const HOUSE = ["ecosystem", "just", "simply", "actually", "empower", "unlock", "harness", "elevate", "bespoke", "journey", "landscape", "shape"];
  const FEAR = ["act now", "don't miss", "last chance", "limited time", "before it's too late", "asap", "risk of", "exposed"];
  const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Longest first, so "risk of" is matched before "risk".
  const WORD_RE = new RegExp(`\\b(${BANNED.concat(FEAR).sort((a, b) => b.length - a.length).map(esc).join("|")})\\b`, "gi");
  const HOUSE_RE = new RegExp(`\\b(${HOUSE.map(esc).join("|")})\\b`, "gi");
  // A line that lists words to avoid ("Never use: synergy, leverage") is a rule, not copy.
  const RULE_LINE_RE = /\b(never use|do not use|don't use|avoid|banned|forbidden|no words like|words to avoid)\b/i;

  /** Banned or fear words in text a reader would see, skipping lines that tell the AI what to avoid. */
  function copyCheck(text, opts) {
    const hits = new Map();
    const res = opts && opts.house ? [WORD_RE, HOUSE_RE] : [WORD_RE];
    for (const line of String(text || "").split("\n")) {
      if (RULE_LINE_RE.test(line)) continue;
      for (const m of res.flatMap((re) => [...line.matchAll(re)])) {
        const k = m[1].toLowerCase();
        hits.set(k, (hits.get(k) || 0) + 1);
      }
    }
    return [...hits.entries()].map(([word, count]) => ({ word, count }));
  }

  // ----- Mock drafts: write sample emails from a prompt and score them against how it was built -----
  // Made-up people only. Never real prospect data.
  const MOCK_CONTACTS = [
    { first_name: "Dana", last_name: "Sample", title: "Controller", company: "Acme Distributing", industry: "Wholesale" },
    { first_name: "Marcus", last_name: "Sample", title: "Operations Manager", company: "Brightline Dental Group", industry: "Health Care" },
    { first_name: "Elena", last_name: "Sample", title: "IT Manager", company: "Summit Logistics", industry: "Logistics" },
  ];
  /** Fill Apollo merge fields and {{#if}} blocks with a made-up contact, the way Apollo would at send time. */
  function fillMerge(text, c, senderFirst) {
    const val = { "contact.first_name": c.first_name, "contact.last_name": c.last_name, "contact.title": c.title, "account.name": c.company, "account.primary_industry": c.industry, first_name: c.first_name, company: c.company, title: c.title, sender_first_name: senderFirst || "Jack" };
    return String(text || "")
      .replace(/\{\{#if ([\w.]+)\}\}([\s\S]*?)\{\{#endif\}\}/g, (m, k, inner) => (val[k] ? inner : ""))
      .replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, k) => (k in val ? val[k] : m));
  }
  /** The single message sent to Claude to stand in for Apollo's AI. */
  function mockRequest(prompt, c, senderFirst) {
    return [
      "You are Apollo.io's email-writing AI. Below are the system prompt and the user prompt for one email step. Follow them exactly as Apollo's AI would, and write that one email.",
      "Output only the email body. No subject line, no notes, nothing before or after it.",
      "", "=== SYSTEM PROMPT ===", fillMerge(prompt.systemPrompt, c, senderFirst),
      "", "=== USER PROMPT ===", fillMerge(prompt.userPrompt, c, senderFirst),
    ].join("\n");
  }
  // The wordings TIMINGS.newYear rules out: the year wrapping up, ending or closing, or the new year starting.
  const NY_WRONG_RE = /\byear (?:is )?(?:wrapping|closing|ending|winding)\b|\bend of the year\b|\bnew one (?:is )?(?:starting|coming)\b|\bnew year (?:is )?(?:starting|coming up|begins|is here)\b|\bturn of the year\b/i;
  const TIMING_CHECK = {
    newYear: { re: /new year/i, label: "Brings in the new year" },
    newQuarter: { re: /quarter/i, label: "Brings in the new quarter" },
    budget: { re: /budget|plans? for next year|planning/i, label: "Brings in budget planning" },
  };
  /**
   * Score one written email against how its prompt was built. Each check comes from a setting that
   * was picked, so the rating says whether the prompt does its job, not whether the email is "good".
   * Returns { checks: [{label, ok, detail}], passed, total, rating } with rating out of 10.
   */
  function scoreDraft(email, built, opts, c, senderFirst) {
    const e = String(email || "").trim();
    const o = opts || {};
    const f = (built && built.focus) || {};
    const words = e.split(/\s+/).filter(Boolean).length;
    const checks = [];
    const add = (label, ok, detail) => checks.push({ label, ok: !!ok, detail: ok ? "" : detail || "" });
    add(`Opens with "Hi ${c.first_name},"`, e.startsWith(`Hi ${c.first_name},`));
    const sender = senderFirst || "Jack";
    add(`Introduces ${sender} from Wired CIO near the top`, new RegExp(`\\b${sender}\\b[^.]{0,40}Wired CIO|Wired CIO[^.]{0,20}\\b${sender}\\b`).test(e.split(/\n\s*\n/).slice(0, 2).join(" ")));
    const tc = TIMING_CHECK[o.timing];
    if (tc) add(tc.label, tc.re.test(e));
    if (o.timing === "newYear") add("Says going into the new year, never the year ending or starting", !NY_WRONG_RE.test(e), (NY_WRONG_RE.exec(e) || [""])[0]);
    if (o.timing === "newYear") add("Treats the new year as the reason for writing", /(?:new year|year ahead)[^.?]*(?:wanted|reconnect|get back|introduce|thought)/i.test(e) || /(?:wanted|reconnect|get back|introduce)[^.?]*(?:new year|new one|year ahead)/i.test(e));
    // Each picked angle on its own: a broad one (Microsoft partner) is met by the partner story.
    const per = f.angleAreas || (f.areas ? [f.areas] : []);
    if (per.length) {
      const hit = per.some((ks) => (ks ? ks.some((k) => AREAS[k] && AREAS[k].test(e)) : /\bpartner\b/i.test(e)));
      add(per.length > 1 ? "Speaks to one of the picked areas" : "Speaks to the picked area", hit);
      if (per.every(Boolean)) {
        const own = [...new Set(per.flat())];
        const strays = Object.keys(AREAS).filter((k) => !own.includes(k) && k !== "broad" && AREAS[k].test(e));
        add("Pitches nothing outside it", !strays.length, strays.length ? `Also mentions ${strays.map((k) => AREA_LABELS[k] || k).join(", ")}` : "");
      }
    }
    const cta = o.cta || "question";
    if (cta === "question" || cta === "statementQuestion") add("Ends with one question", /\?\s*$/.test(e) && (e.match(/\?/g) || []).length === 1, `${(e.match(/\?/g) || []).length} question marks`);
    if (o.timing === "newYear" && (cta === "question" || cta === "statementQuestion")) add("The closing question looks to the new year", /(?:new year|year ahead|this year|next year)[^?]*\?\s*$/i.test(e));
    const range = lengthRange(o.length) || (() => { const l = wordLimitOf(built ? built.userPrompt : "") || wordLimitOf(built ? built.systemPrompt : ""); return l ? [l.min || 0, l.max] : null; })();
    if (range) add(`${range[0] ? `${range[0]} to ` : "Up to "}${range[1]} words`, words >= (range[0] || 0) - 5 && words <= range[1] + 5, `${words} words`);
    add("No dashes", !/[\u2014\u2013]|\s-\s/.test(e));
    const banned = copyCheck(e, { house: true });
    add("No banned or pressure words", !banned.length, banned.map((b) => b.word).join(", "));
    add("No signature or sign-off", !/\n\s*(?:best|thanks|thank you|regards|cheers|jack|carly)[,.!]?\s*$/i.test(e));
    add("No links", !/https?:\/\/|www\./i.test(e));
    const passed = checks.filter((x) => x.ok).length;
    return { checks, passed, total: checks.length, rating: Math.round((passed / checks.length) * 100) / 10, words };
  }

  /** A prompt split into its paragraphs, so single parts can be reused word for word. */
  function splitParts(text) {
    return stripBlock(String(text || ""), USER_START, "\n\n").split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  }

  function newAngle(patch) {
    return { id: `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, line: "services", name: "", audience: "", pains: "", outcomes: "", proof: "", cta: "", custom: true, ...patch };
  }
  /** Saved angles win over defaults with the same id; deleted defaults stay deleted. */
  function mergeAngles(saved, removed) {
    const gone = new Set(removed || []);
    const byId = new Map(DEFAULT_ANGLES.filter((a) => !gone.has(a.id)).map((a) => [a.id, a]));
    for (const a of saved || []) if (a && a.id && !gone.has(a.id)) byId.set(a.id, a);
    return [...byId.values()];
  }

  const api = { benchmark, benchmarkSequence, MATERIAL, followOn, retouchSystem, nyWording, adjustStep, stripTiming, TONES, applyTone, DELIVERIES, VARIANT_DEFAULTS, variantOf, sameAs, benchmarkVariant, MOCK_CONTACTS, fillMerge, mockRequest, scoreDraft, AREAS, AREA_LABELS, areasOf, focusText, TOPIC_START, TOPIC_END, TIMINGS, TIMING_LABELS, TIMING_TAIL, timingLine, swapSender, scrubDynamics, NO_DYNAMICS, isDynamicsAngle, TOUCHES, TOUCH_LABELS, LINES, DEFAULT_ANGLES, LENGTHS, LENGTH_RANGES, lengthRange, lengthLine, wordLimitOf, CTAS, CTA_LABELS, SENDERS, HUMAN, CLOSE_DEFAULT, BANNED, FEAR, HOUSE, ONE_AREA, MANY_AREAS, FOCUS_START, FOCUS_END, focusBlock, generate, nameOf, copyCheck, splitParts, newAngle, mergeAngles };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SH_GEN = api;
})(typeof window !== "undefined" ? window : globalThis);
