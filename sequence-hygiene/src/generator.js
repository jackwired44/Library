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
    { id: "ms-partner", line: "broad", name: "Microsoft partner (whole ecosystem)", audience: "Owners and IT leaders at small and midsize companies that run on Microsoft",
      pains: "Several vendors for licensing, support and projects, and nobody looking at the Microsoft setup as a whole",
      outcomes: "One partner across Microsoft 365, Azure, business systems and licensing, from day to day support to bigger projects",
      proof: "Wired CIO is a Microsoft Solutions Partner that covers the whole Microsoft ecosystem for small and midsize businesses",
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
      outcomes: "A CRM the team actually uses, tied into Outlook and Teams, with a forecast leadership trusts",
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
      proof: "Wired CIO is a Microsoft partner and reviews licensing against how people actually work",
      cta: "Offer a no-cost license review of their current Microsoft 365 setup" },
    { id: "csp", line: "m365Tenant", name: "CSP transfer & billing", audience: "Companies buying Microsoft 365 or Azure direct from Microsoft, or through a reseller that only sends the invoice",
      pains: "A credit card on file with Microsoft; a monthly invoice with nobody to call when something changes; adding or removing a user turns into a support ticket with Microsoft",
      outcomes: "Microsoft licensing billed through Wired CIO as their partner, with one contact for license changes, questions and support",
      proof: "Wired CIO is a Microsoft partner, so licensing, billing and day to day support sit with one team",
      cta: "Ask who they buy their Microsoft licensing through today" },
    { id: "azure", line: "m365Tenant", name: "Azure migration & billing", audience: "IT leaders with servers on-site or in a data center, or with a large Azure bill",
      pains: "Aging servers; a data center lease or VMware renewal coming up; an Azure bill that keeps growing",
      outcomes: "A planned move to Azure in stages; a bill that matches what is actually used",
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
  function swapSender(text, sender) {
    const pro = REP_PRONOUNS[sender];
    if (!pro) return { text: String(text || ""), n: 0 };
    const name = sender === "jack" ? "Jack" : sender === "carly" ? "Carly" : "{{sender_first_name}}";
    let n = 0;
    const out = String(text || "").split(/(?<=[.!?\n])/).map((sent) => {
      if (!/\b(?:Jack|Carly)\b/.test(sent)) return sent;
      let t = sent.replace(/\b(?:Jack|Carly)\b/g, (m) => { if (m !== name) n++; return name; });
      t = t.replace(/\b(him|his|he|her|she)\b/gi, (m) => {
        const r = pro[m.toLowerCase()];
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
        return !drop;
      });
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
    newYear: { open: "acknowledge, in a few plain words, that the year is wrapping up and a new one is starting", why: "with the new year starting", ask: "for the new year" },
    newQuarter: { open: "acknowledge, in a few plain words, that a new quarter is starting", why: "with a new quarter starting", ask: "for the quarter ahead" },
    budget: { open: "acknowledge, in a few plain words, that companies are putting next year's plans and budgets together", why: "while those plans come together", ask: "as they plan next year" },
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
      ? `Then ${t.open}, and say that ${t.why}, ${verb}. This is the reason for the email, so make it clear, in one or two short sentences.`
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

  // How a starter angle reads inside a sentence. A custom angle uses its own topic, else its name.
  const TOPICS = { "dyn-any": "Dynamics 365", "dyn-full": "having one Dynamics 365 partner from the project on, with training and ongoing support after", "dyn-support": "ongoing support for their Dynamics 365", "dyn-impl": "a Dynamics 365 implementation project", "ms-partner": "having one Microsoft partner for all of Microsoft", "m365-support": "ongoing Microsoft 365 support", lic: "a review of their Microsoft 365 licensing", csp: "moving their Microsoft licensing and billing to Wired CIO as their CSP partner" };
  const lowerFirst = (x) => String(x || "").replace(/^[A-Z](?=[a-z])/, (ch) => ch.toLowerCase());
  const proseName = (a) => clean(a.topic) || TOPICS[a.id] || clean(a.name).replace(/\s*\([^)]*\)\s*$/, "");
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
  const VOICE_CARLY = "Carly's voice. Warm, kind and easy to read, like a helpful person you already like. Opens with a short, friendly line (\"Thanks for the chat today.\", \"Hope your week is going well.\"). Explains what Wired CIO does in everyday words, with a small reassuring detail where it fits (\"We can run all of your tech or simply back up your IT team while you keep control.\", \"your tenant always stays yours\"). Asks out of genuine curiosity (\"I'm curious what might be driving...\") rather than pushing. Closes softly and openly (\"If this sounds useful, I'd love to hear more about what's on your plate.\", \"Happy to chat whenever it makes sense for you.\"). Never pushy, never asks for a meeting outright, never sounds desperate.";
  // Where this email sits in the sequence. Apollo's AI can't see the earlier emails, so this tells it.
  const TOUCHES = {
    first: "Touchpoint: this is the first email in the sequence and an introduction. They have not had an email from us before, so do not refer to an earlier email or say you are following up. Introduce yourself and Wired CIO plainly in the first sentence, then say in one plain line why you are writing to them now.",
    second: "Touchpoint: this is the second email, a follow up to one earlier email they did not answer. You may mention reaching out once, lightly and in a few words. Bring a new detail or angle instead of repeating the first email.",
    third: "Touchpoint: this is the third email, after two earlier emails with no reply. Keep it shorter than a first email, try a different angle from before, and mention earlier outreach at most once.",
    final: "Touchpoint: this is the last email in the sequence. Keep it brief and gracious and leave the door open. Do not call it a last or final email, and no breakup lines.",
  };
  const TOUCH_LABELS = { first: "First", second: "Second", third: "Third", final: "Final" };
  // Timing: when the email lands, so it can be framed around it. Never a deadline, never pressure.
  const TIMING_TAIL = "Work it in once, in a few natural words, where it fits. Never as a deadline, never as pressure, and never as the main point of the email.";
  const TIMINGS = {
    newYear: "Timing: this email goes out as one year closes and the next begins, going into the new year, and that is the reason for writing now. Near the top, acknowledge the year wrapping up and the new one starting, then tie the new year to the topic of this email and the closing question. The email flow in the user prompt says exactly where. Plain words, said once or twice at most. Never as a deadline, never as pressure, no countdowns and no \"before the year gets away from you.\"",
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
    const usr = stripBlock(typeof o.userBody === "string" ? o.userBody : b.userPrompt, USER_START, "\n\n");
    const as = list(angle);
    const block = focusBlock(as, o);
    // Focus: the picked area leads, the starting prompt's pitch for other areas comes out.
    const own = as.length ? areasOf(as) : null;
    const focus = { areas: own, angleAreas: as.map((a) => areasOf([a])), removed: [], template: false, kept: !!o.keepBase };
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
    // Email flow from Timing / Touchpoint: the starting prompt's own flow sentences step aside.
    const plan = as.length ? emailPlan(as, o, usr) : "";
    focus.plan = !!plan;
    // A starting prompt whose system and user prompts set different word limits leaves Apollo's AI to guess.
    const ls = wordLimitOf(sys), lu = wordLimitOf(usr);
    if (ls && lu && (ls.max !== lu.max || (ls.min || 0) !== (lu.min || 0)) && !lengthLine(o.length)) focus.limitClash = { system: ls, user: lu };
    if (plan && !o.keepBase) {
      const kept = [];
      usrIn = usrIn.split("\n").map((line) => {
        if (!line.trim() || /^\s*(?:\{\{#if|[A-Za-z ]{1,24}:\s*\{\{)/.test(line)) return line;
        const parts = line.split(/(?<=[.!?])\s+/);
        const keep = parts.filter((sent) => { const d = FLOW_RE.test(sent); if (d) kept.push(sent.trim()); return !d; });
        return keep.length ? keep.join(" ") : null;
      }).filter((l) => l !== null).join("\n").replace(/\n{3,}/g, "\n\n").trim();
      focus.removed.push(...kept.map((t) => ({ where: "user", text: t, why: "replaced by the email flow for your Timing and Touchpoint" })));
    }
    let sysBase = sysIn, usrBase = usrIn, scrubbed = 0;
    if (as.length && !as.some(isDynamicsAngle)) {
      const a1 = scrubDynamics(sysIn), a2 = scrubDynamics(usrIn);
      sysBase = a1.text; usrBase = a2.text; scrubbed = a1.n + a2.n;
    }
    let senderSwapped = 0;
    if (o.sender) {
      const s1 = swapSender(sysBase, o.sender), s2 = swapSender(usrBase, o.sender);
      sysBase = s1.text; usrBase = s2.text; senderSwapped = s1.n + s2.n;
    }
    const userLine = as.length ? `${USER_START} ${nameOf(as)}. ${focusParagraph(as, { ...o, __planned: !!plan })}${plan ? `\n\n${plan}` : ""}` : `${USER_START} ${nameOf(as)}.`;
    const topic = as.length ? topicBlock(as, focus.template) : "";
    const sysOut = [topic, sysBase, block].filter(Boolean).join("\n\n");
    // Whatever still names another area (rules, or a kept prompt) is listed so it can be checked by eye.
    focus.leftover = own ? [...focusText(sysBase, own, { rulesToo: true }).removed.map((t) => ({ where: "system", text: t })), ...focusText(usrBase, own, { rulesToo: true }).removed.map((t) => ({ where: "user", text: t }))] : [];
    return {
      subject: clean(o.subject) || clean(b.subject),
      systemPrompt: sysOut,
      userPrompt: usrBase ? `${userLine}\n\n${usrBase}` : userLine,
      focus,
      dynamicsRemoved: scrubbed,
      senderSwapped,
    };
  }

  // ----- copy check: Jack's banned words and fear/urgency language -----
  const BANNED = ["streamline", "streamlining", "synergy", "value proposition", "touch base", "game changer", "revolutionary",
    "transformative", "supercharge", "delve", "unparalleled", "groundbreaking", "cutting-edge", "cutting edge", "innovative",
    "seamless", "robust", "leverage", "utilize", "best-in-class", "holistic", "proactive", "cyber threats", "cybersecurity",
    "hacked", "breach", "attacked", "vulnerability", "gaps", "critical", "urgent"];
  const FEAR = ["act now", "don't miss", "last chance", "limited time", "before it's too late", "asap", "risk of", "exposed"];
  const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const WORD_RE = new RegExp(`\\b(${BANNED.concat(FEAR).map(esc).join("|")})\\b`, "gi");
  // A line that lists words to avoid ("Never use: synergy, leverage") is a rule, not copy.
  const RULE_LINE_RE = /\b(never use|do not use|don't use|avoid|banned|forbidden|no words like|words to avoid)\b/i;

  /** Banned or fear words in text a reader would see, skipping lines that tell the AI what to avoid. */
  function copyCheck(text) {
    const hits = new Map();
    for (const line of String(text || "").split("\n")) {
      if (RULE_LINE_RE.test(line)) continue;
      for (const m of line.matchAll(WORD_RE)) {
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
  const TIMING_CHECK = {
    newYear: { re: /new year|new one|year ahead|year (?:is )?(?:wrapping|closing|ending|winding)|end of the year|turn of the year/i, label: "Brings in the new year" },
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
    const add = (label, ok, detail) => checks.push({ label, ok: !!ok, detail: detail || "" });
    add(`Opens with "Hi ${c.first_name},"`, e.startsWith(`Hi ${c.first_name},`));
    const sender = senderFirst || "Jack";
    add(`Introduces ${sender} from Wired CIO near the top`, new RegExp(`\\b${sender}\\b[^.]{0,40}Wired CIO|Wired CIO[^.]{0,20}\\b${sender}\\b`).test(e.split(/\n\s*\n/).slice(0, 2).join(" ")));
    const tc = TIMING_CHECK[o.timing];
    if (tc) add(tc.label, tc.re.test(e));
    if (o.timing === "newYear") add("Treats the new year as the reason for writing", /(?:new year|new one|year ahead)[^.?]*(?:wanted|reconnect|get back|introduce|thought)/i.test(e) || /(?:wanted|reconnect|get back|introduce)[^.?]*(?:new year|new one|year ahead)/i.test(e));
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
    const banned = copyCheck(e);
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

  const api = { MOCK_CONTACTS, fillMerge, mockRequest, scoreDraft, AREAS, AREA_LABELS, areasOf, focusText, TOPIC_START, TOPIC_END, TIMINGS, TIMING_LABELS, TIMING_TAIL, timingLine, swapSender, scrubDynamics, NO_DYNAMICS, isDynamicsAngle, TOUCHES, TOUCH_LABELS, LINES, DEFAULT_ANGLES, LENGTHS, LENGTH_RANGES, lengthRange, lengthLine, wordLimitOf, CTAS, CTA_LABELS, SENDERS, HUMAN, CLOSE_DEFAULT, BANNED, FEAR, ONE_AREA, MANY_AREAS, FOCUS_START, FOCUS_END, focusBlock, generate, nameOf, copyCheck, splitParts, newAngle, mergeAngles };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SH_GEN = api;
})(typeof window !== "undefined" ? window : globalThis);
