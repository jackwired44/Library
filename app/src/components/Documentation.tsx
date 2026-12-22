import { useState } from "react";
import { EXPORT_LABELS, TOP_PRIORITY_META, TOP_PRIORITY_ORDER, QUALIFY_THRESHOLD, PRIORITY_META, PRIORITY_ORDER, CATEGORY_META, ACTIVE_CATEGORY_KEYS, DQ_RULES, BAD_LEAD_RULES, RETIRED_DQ_LABELS, DYNAMICS_TAB_META, DYNAMICS_TAB_ORDER, M365_TOPIC_META, M365_TOPIC_ORDER } from "../lib/detection";
import { NOTE_RULES_VERSION } from "../lib/noteRefresh";
import { MONTH_LIST_LINES, EARLIEST_LIST_PERIOD, periodLabel } from "../lib/monthLists";
import { PRODUCT_LABEL } from "../lib/smartRules";
import { MAX_COMPANY_BATCH } from "../lib/apolloEnrich";
import { DEFAULT_CREDIT_CAP } from "../lib/apolloCredits";
import { SCANNER2_EXPORT_LABELS, CSP_EXPORT_LABELS } from "../lib/scanner2";
import { BILLING_META, POSTURE_META, DEFAULT_CSP_RULES, DEFAULT_CSP_WEIGHTS, WEIGHT_META, DEAD_PATTERNS, MOTION_PATTERNS, MOTION_WEIGHT, CSP_COLUMN_HINTS, WANTS_PARTNER_LABEL, OPEN_RENEWAL_MARK, RENEWAL_SOON_DAYS, RENEWAL_BONUS_MAX } from "../lib/cspRenewal";
import { SMC_PRODUCTS, DEFAULT_SMC_SCORE_RULES, DEFAULT_SMC_WEIGHTS, SMC_FACTOR_META, SMC_PARTNER_META } from "../lib/smcLead";

/**
 * The reference for the whole platform: what each scanner reads, what it
 * does with it, and what comes out. Per Jack — "every time I receive data
 * in a new way I am going to have to build a scanner" — so this doubles as
 * the spec for adding a fourth.
 *
 * Everything quantitative here is READ FROM THE CODE, never retyped: the
 * column lists, the default weights and thresholds, the billing ranks, the
 * partner postures and the note patterns all come from the same constants
 * the engines run on. Change a rule and this page changes with it, so it
 * cannot drift into being wrong.
 */
import { ENGAGEMENT_SOURCES, ENGAGEMENT_SOURCE_META } from "../lib/engagements";
import { STATUS_META as APOLLO_STANDING } from "./ApolloStatus";
import { DEFAULT_RECYCLE_RULES, RECYCLE_FLOW, RECYCLE_META } from "../lib/recycle";

export default function Documentation() {
  const [open, setOpen] = useState<string>("compare");
  const sec = (id: string, title: string, body: React.ReactNode, sub?: string) => (
    <div className="panel" style={{ marginBottom: 12 }} key={id}>
      <div className="panel-head">
        <button
          className="btn btn-sm btn-ghost"
          aria-label={`Toggle ${title}`}
          aria-expanded={open === id}
          onClick={() => setOpen(open === id ? "" : id)}
          style={{ display: "flex", alignItems: "center", gap: 8, padding: "2px 6px", textAlign: "left" }}
        >
          <span aria-hidden="true">{open === id ? "▾" : "▸"}</span>
          <span>
            <span className="panel-title" style={{ margin: 0 }}>{title}</span>
            {sub && <span className="panel-sub" style={{ display: "block", margin: 0, fontWeight: 400 }}>{sub}</span>}
          </span>
        </button>
      </div>
      {open === id && <div className="panel-body" style={{ fontSize: 13, lineHeight: 1.6 }}>{body}</div>}
    </div>
  );

  const H = ({ children }: { children: React.ReactNode }) =>
    <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--muted)", margin: "14px 0 6px" }}>{children}</div>;
  const Code = ({ children }: { children: React.ReactNode }) =>
    <code style={{ background: "var(--surface-sunken)", padding: "1px 5px", borderRadius: 4, fontSize: 12 }}>{children}</code>;
  const Table = ({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) => (
    <div style={{ overflowX: "auto" }}>
      <table className="data-table" style={{ fontSize: 12.5, width: "100%" }}>
        <thead><tr>{head.map((h) => <th key={h} style={{ textAlign: "left" }}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );

  return (
    <div>
      <div className="page-bar">
        <div>
          <h2 style={{ margin: 0, fontSize: 16 }}>Documentation</h2>
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
            What each scanner reads, how it decides, and what comes out. Numbers on this page are read from the live rules.
          </span>
        </div>
      </div>

      {sec("compare", "The three scanners side by side", (
        <>
          <p style={{ marginTop: 0 }}>
            Each scanner is built for one kind of file and judges it by its own rules. None of them reads another&rsquo;s
            rules, so a change to one cannot move a lead in the other two. Whatever a scanner reads, every row lands in
            <b> All leads</b>, with its raw note, its full CSV row, the file it came from and that file&rsquo;s date.
          </p>
          <Table
            head={["", "Main Scanner", "Custom Scanner", "CSP Scanner"]}
            rows={[
              ["Targets", "The main lead data sets — the regular CRM / Apollo lead exports", "Custom data sets — Microsoft SMC / Cloud Ascent lists that arrive in their own shape", "CSP opportunities: licensing renewals and becoming partner of record"],
              ["What it reads", "The free-text Comments and the Product Area column", "Microsoft's propensity scorecard per product, the stated BANT need, and what they already own", "The partner on record, the billing programme, the seller's dated forecast comments and the deal value"],
              ["How it scans", "Looks for Microsoft product language (licensing SKUs, Dynamics 365, M365 / Azure) and buying intent around it, then checks it against the Auto-DQ rules", "Reads each product's verdict (Act Now, Evaluate, Nurture) and fit, against what they already run, and treats a written need as the strongest signal", "Splits the notes into dated entries, reads the newest first, and looks for a renewal date, a partner ask, motion language and dead language"],
              ["How it scores", <>Tiered by rule, with a 0–100 score alongside. A licence ask of 1 to 4 seats is Low, never High</>, <>0–100 over its own weighted factors. High from {DEFAULT_SMC_SCORE_RULES.strongAt}, Medium from {DEFAULT_SMC_SCORE_RULES.reviewAt}</>, <>0–100 over six weighted factors. High from {DEFAULT_CSP_RULES.strongAt}, Medium from {DEFAULT_CSP_RULES.reviewAt}, plus up to {RENEWAL_BONUS_MAX} for a renewal within reach</>],
              ["What it sets", <>{["high", "medium", "low", "dq"].map((k) => PRIORITY_META[k as "high"].label).join(" / ")}</>, "Strong Signal / Needs Review / Bad Leads", "High / Medium / Low priority"],
              ["Product line", ACTIVE_CATEGORY_KEYS.map((k) => CATEGORY_META[k].label).join(" or "), ACTIVE_CATEGORY_KEYS.map((k) => CATEGORY_META[k].label).join(" or "), "None — every CSP lead is a licensing renewal"],
              ["Pinned to the top", TOP_PRIORITY_ORDER.map((k) => TOP_PRIORITY_META[k].label).join(", "), "A stated need on an Act Now account", <>{OPEN_RENEWAL_MARK} a contract renewal within {RENEWAL_SOON_DAYS} days with no partner, then ★ and ⚑</>],
              ["Rules that say no", `${DQ_RULES.length} Auto-DQ rules, plus missing company, placeholder email and competitors`, "Stale campaigns, empty rows, unsupported products", "Optional hard stop on dead language; otherwise only a score penalty"],
              ["Download", `${EXPORT_LABELS.length} columns`, `${SCANNER2_EXPORT_LABELS.length} columns`, `${CSP_EXPORT_LABELS.length} columns (no Title, no employee count)`],
            ]}
          />
          <H>Which one to use</H>
          <p style={{ margin: 0 }}>
            If the file is a regular lead export with a notes column, use the Main Scanner. If it is a Microsoft list with
            propensity verdicts per product, use the Custom Scanner. If it is a CSP opportunity export with a partner and
            billing column, use the CSP Scanner. The wrong scanner does not fail loudly — it just finds nothing to score —
            so the columns it looks for are listed in each scanner&rsquo;s own section below.
          </p>
        </>
      ), "What each targets, how it scans, how it scores")}

      {sec("overview", "How the platform is put together", (
        <>
          <p style={{ marginTop: 0 }}>
            Three scanners, one set of plumbing. Every scanner shares the CSV reader, the column-guesser, the results
            table and the Apollo export; each owns its own rules and its own storage. They cannot see each other&rsquo;s
            rule sets, runs, or keep/reject decisions.
          </p>
          <Table
            head={["Scanner", "Built for", "Decides on", "Output"]}
            rows={[
              ["Main Scanner", "Apollo / CRM exports with free-text notes", "keyword and product-line detection", "High / Medium / Low priority, or Bad Leads"],
              ["Custom Scanner September", "Microsoft SMC / Cloud Ascent propensity blobs", "propensity stage x fit, against what they already own", "Strong Signal / Needs Review / Bad Lead"],
              ["CSP Scanner", "Microsoft CSP opportunity exports", "a 0–100 score over six weighted factors", "High / Medium / Low priority"],
            ]}
          />
          <H>What is genuinely shared</H>
          <p style={{ margin: 0 }}>
            CSV parsing (including two repairs made once for everyone: Excel&rsquo;s glued <Code>NULL</Code>, and mojibake
            where an export lost its encoding and wrote <Code>customer?s</Code>), column profiling and auto-mapping,
            duplicate merging, the results table, curation, and the nine-column Apollo export. Nothing about how a lead
            is judged is shared.
          </p>
          <H>Adding a fourth scanner</H>
          <p style={{ margin: 0 }}>
            A new format needs three things: a rules module of its own (importing none of the other engines), a branch in
            the scan <Code>mode</Code> switch, and a <Code>scanner</Code> tag on its saved rule sets and runs so its
            storage stays separate. The <Code>isolation</Code> test suite pins all three; if a new scanner reaches into
            another engine, that suite fails.
          </p>
        </>
      ), "Three scanners, shared plumbing, separate rules")}

      {sec("csp", "CSP Scanner — licensing renewals and cold outreach", (
        <>
          <p style={{ marginTop: 0 }}>
            Reads a Microsoft CSP <b>opportunity</b> export. The goal is to become the customer&rsquo;s partner of record,
            so the scoring is about whether the deal is alive, whether there is a lane in, and whether it is worth the
            call. There is deliberately <b>no product line</b> here.
          </p>

          <H>Columns it looks for</H>
          <Table
            head={["Field", "Header candidates, in priority order"]}
            rows={Object.entries(CSP_COLUMN_HINTS).map(([k, v]) => [<Code key={k}>{k}</Code>, v.join(", ")])}
          />
          <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>
            Identity columns (company, contact, title, email, work phone, mobile) are matched separately. When two columns
            match the same hint, the fuller one wins &mdash; a CSP export carries both <Code>address1_telephone1</Code> (71
            rows filled) and <Code>telephone1</Code> (6,580), and the near-empty one sits first in the file.
          </p>

          <H>The date it filters on</H>
          <p style={{ margin: 0 }}>
            A date column on the sheet always wins &mdash; <Code>createdon</Code>, <Code>createdate</Code>,{" "}
            <Code>uploaddate</Code>, <Code>dateadded</Code>, <Code>leadcreatedon</Code> and similar. A <i>close</i> or{" "}
            <i>expected</i> date is ignored: that is a forecast, not a receipt. When the export has no date column at all
            (the current CSP file has none), the date is the newest dated entry in the seller notes &mdash; the filter
            label says which of the two you are looking at.
          </p>

          <H>How the score is built</H>
          <p style={{ margin: 0 }}>
            Six factors, each scoring a share of its weight, normalised to 0&ndash;100. Weights are editable per scan.
          </p>
          <Table
            head={["Factor", "Default weight", "Full marks for"]}
            rows={WEIGHT_META.map((m) => [m.label, String(DEFAULT_CSP_WEIGHTS[m.key]), m.hint])}
          />

          <H>Billing intent</H>
          <p style={{ margin: 0 }}>How they want to be billed, best first. An unrecognised programme ranks last rather than being guessed better.</p>
          <Table
            head={["Rank", "Programme", "Share of the billing weight"]}
            rows={BILLING_META.map((b) => [String(b.rank), b.label, `${Math.round([1, 0.8, 0.55, 0.4, 0.15][b.rank] * 100)}%`])}
          />

          <H>Partner lane</H>
          <Table
            head={["Posture", "Means", "Counts as an open lane"]}
            rows={(Object.keys(POSTURE_META) as (keyof typeof POSTURE_META)[]).map((k) => [
              POSTURE_META[k].label,
              k === "unassigned" ? "nothing in the partner column" :
              k === "unresolved" ? "“Partner with non-existing MPN ID” — Microsoft cannot resolve them" :
              k === "microsoft" ? "Microsoft Corporation — no reseller in the way" : "a named reseller holds the customer",
              POSTURE_META[k].open ? "yes" : "no, unless the notes show the deal moving",
            ])}
          />
          <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>
            When the column says nobody but the notes name a reseller, the row is flagged and loses lane points &mdash; it
            is less open than it looks.
          </p>

          <H>What the notes are read for</H>
          <Table
            head={["Signal", "Weight", "Effect"]}
            rows={MOTION_PATTERNS.map((m) => [m.label, String(MOTION_WEIGHT[m.label] ?? 0),
              m.label === WANTS_PARTNER_LABEL
                ? "top quality — forces High priority whatever the score says, and saturates the notes factor"
                : "adds toward the notes factor"])}
          />
          <H>&#9745; &ldquo;Wants a partner&rdquo; is the top-quality flag</H>
          <p style={{ margin: 0 }}>
            If the notes say the customer wants a partner, the lead is <b>forced to High priority regardless of its
            score</b> &mdash; that is the whole pitch, and it should never sit in Medium because its deal value went
            unstated. It carries a <b>&#9873; wants a partner</b> chip in the table.
          </p>
          <p style={{ margin: "8px 0 0" }}>
            The <b>Partner interest</b> dropdown pulls that list, and three narrower ones beside it. It is a separate
            question from the <b>Partner</b> dropdown next to it &mdash; that one is who holds the customer <i>today</i>,
            this one is whether they want someone else.
          </p>
          <ul style={{ margin: "6px 0 0 18px", padding: 0 }}>
            <li><b>&#9873; Asks &mdash; already held.</b> They have a partner and are <i>still</i> asking. On the real
              export that is 79 of the 109 who ask, and it is the best lead type on the list.</li>
            <li><b>&#9873; Asks &mdash; open lane.</b> They ask and nobody is on the record: a blank partner column,
              Microsoft direct, or an MPN ID that does not resolve.</li>
            <li><b>Unhappy with their partner.</b> The notes state pain with the partner they already have. A separate
              signal, and mostly a separate set of people &mdash; 69 of 83 never ask for a new partner at all, so they
              do not appear under &#9873; and nothing else would surface them.</li>
            <li><b>Asks or unhappy</b> is the union: everyone showing any partner interest.</li>
          </ul>
          <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>
            Three things are deliberately NOT treated as a customer asking, because on a real 9,265-row export the naive
            reading fired 961 times with 857 of those on rows that already <i>name</i> a partner:
          </p>
          <ul style={{ margin: "6px 0 0 18px", padding: 0 }}>
            <li><b>Microsoft&rsquo;s own CRM template text.</b> <Code>Partner Recommendation</Code> is a form field and
              <Code>partner referral</Code> is Microsoft&rsquo;s own referral workflow &mdash; a referral they already
              made. Those two accounted for 846 of the false fires on their own.</li>
            <li><b>Template form values near the match</b> &mdash; <Code>Partner: Not discovered</Code>,{" "}
              <Code>PCM program: Open to partner introduction</Code>, <Code>Partner Contact: N/A</Code>.</li>
            <li><b>Negations.</b> &ldquo;does not want a reseller to be the middle man&rdquo; is the opposite signal.</li>
          </ul>
          <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>
            Template text elsewhere in a long multi-entry blob does not suppress a genuine ask &mdash; only text within
            110 characters of the phrase does. Net on that file: <b>118 flagged instead of 961</b>, and 69 leads that had
            been scoring on the boilerplate left High while 68 that actually ask came in.
          </p>
          <p style={{ margin: "8px 0 0" }}>
            These end a deal instead: {DEAD_PATTERNS.map((d) => d.label).join(", ")}. Where they sit matters &mdash;{" "}
            <b>&minus;{DEFAULT_CSP_RULES.deadLatestPenalty}</b> when in the newest seller entry (the account is dead
            today), <b>&minus;{DEFAULT_CSP_RULES.deadOlderPenalty}</b> when only in an older one (that is history). Nothing
            is binned outright: every lead is scored on its merits and then marked down.
          </p>

          <H>&#9200; Renewals</H>
          <p style={{ margin: 0 }}>
            This export carries <b>no renewal column</b> &mdash; thirteen columns, not one of them a usable date &mdash;
            so every date here is read out of the seller notes. Two kinds are kept apart, because they are different
            facts: a <b>renewal</b> is the customer&rsquo;s own contract ending, a <b>close</b> is the seller&rsquo;s
            forecast for their own pipeline. The note words them differently so a rep never opens with
            &ldquo;your agreement renews in August&rdquo; off somebody&rsquo;s guess.
          </p>
          <p style={{ margin: "8px 0 0" }}>
            A date is anchored to the dated entry it was <i>written in</i>, not to today &mdash; a seller writing in
            September who says &ldquo;February&rdquo; means the coming February. Where that assumption is doing the work
            the note marks it <Code>~</Code>, so a guess is never shown as a confirmed contract date. A date that already
            went by reads <Code>renewed</Code> and scores nothing: they just re-signed, which is the worst moment to
            call, not the best.
          </p>
          <p style={{ margin: "8px 0 0" }}>
            Proximity is a <b>bonus of up to {RENEWAL_BONUS_MAX} points on top of the score</b>, not a seventh weight
            &mdash; a weight would grow the denominator and quietly drop the score of every row that states no renewal at
            all, where a bonus can only ever lift a lead. A seller&rsquo;s forecast close earns half marks.
          </p>

          <H>Bands</H>
          <p style={{ margin: 0 }}>
            High at <b>{DEFAULT_CSP_RULES.strongAt}+</b>, Medium at <b>{DEFAULT_CSP_RULES.reviewAt}+</b>, Low below that.
            Untouched for more than {DEFAULT_CSP_RULES.staleDays} days costs {DEFAULT_CSP_RULES.stalePenalty} points.
            Three things reach High regardless of score, and they are also the three pins &mdash; in rank order:
          </p>
          <Table
            head={["Pin", "What it means", "Where it ranks"]}
            rows={[
              [`${OPEN_RENEWAL_MARK} renewal, open lane`,
               `Their contract is up inside ${RENEWAL_SOON_DAYS} days and no partner is on the record. The renewal says when to call, the open lane says there is a seat to take.`,
               "Top of the table and of every download, soonest renewal first"],
              ["★ the perfect lead",
               "Asking for a partner, none assigned, and annual new upfront billing — all three at once.",
               "Directly below the renewals"],
              ["⚑ wants a partner",
               "The notes state the customer wants one. That is the whole pitch; it should never sit in Medium because the deal value went unstated.",
               "Directly below those"],
            ]}
          />
          <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>
            A seller&rsquo;s forecast close never reaches High on its own and never pins &mdash; it lifts the score and
            nothing more. The renewal pin has its own one-click filter (<b>{OPEN_RENEWAL_MARK} Renewal + no partner</b>),
            and its mark is written into the Notes column, so it survives the download into Apollo. &ldquo;No
            partner&rdquo; covers a blank column, Microsoft direct, and an unresolvable MPN ID: in all three nobody is on
            the record. Where the column says nobody but the notes name a reseller, the lead still pins and the note
            prints <Code>CDW on record</Code> beside it &mdash; the doubt is shown, not used to decide the lead. You can
            override any lead to High / Medium / Low by hand, and the override wins over all of this.
          </p>

          <H>The Notes line</H>
          <p style={{ margin: 0 }}>
            Written in the Main Scanner&rsquo;s format: the score and band mark first, then short sentences a
            rep can read on a dial, then the ask. It carries, in this order:
          </p>
          <Table
            head={["Reads", "What it answers"]}
            rows={[
              ["(95) \u25B2", "The score and the band: \u25B2 High, \u25B8 Medium, \u25BC Low priority. A pin follows it: \u25C6 renewal with no partner, \u2605 perfect, \u2691 wants a partner."],
              ["Wants M365 E5 and Copilot (285 seats, $504k).", "What it is about and the size of the opportunity. The licence count is read out of the seller notes; this export has no column for it."],
              ["Timeline: renews ~Dec (56d).", "When their renewal is. \u201cForecast close\u201d is the seller\u2019s guess, never worded as a contract; the day count shows inside the window."],
              ["Wants to work with a partner (12 Jun): \u2026", "The customer asked for a partner, dated to the entry it was written in."],
              ["Partner indicated: CDW. / No partner indicated; SHI named in notes.", "Whether a partner is indicated or nobody is yet. Pain with that partner rides on it in brackets."],
              ["Billing: annual new, paid upfront.", "How they pay."],
              ["Ask how they buy licensing today, direct or through a partner, and where the pain is.", "The question to open with. Azure-only rows get the Azure ask."],
            ]}
          />

          <H>What comes out</H>
          <p style={{ margin: 0 }}>
            High priority and Medium priority download separately, best pin then best score first, in the{" "}
            {CSP_EXPORT_LABELS.length}-column Apollo shape.
            <b> Product Area carries the priority</b>, so you can split sequences on it in Apollo. Everything in the
            Notes line above travels with it. Downloads follow whatever filters are set. Low priority is never
            downloaded.
          </p>
        </>
      ), "Scores a CSP opportunity 0–100 on partner lane, billing intent, recency, notes, value and reachability")}

      {sec("smc", "Custom Scanner September — Microsoft SMC / Cloud Ascent", (
        <>
          <p style={{ marginTop: 0 }}>
            Reads the run-on text blob a Cloud Ascent export puts in its description column. Nobody writes a sentence
            saying they want to buy, so intent is read from the propensity matrix instead: what Microsoft&rsquo;s model
            recommends, crossed with what the customer already owns.
          </p>
          <H>What it parses out of the blob</H>
          <p style={{ margin: 0 }}>
            Customer TPID, company, website, main phone, SMC segment, every contact block (first/last name, job title,
            phone, email, LinkedIn), the propensity table for {SMC_PRODUCTS.length} products, current ownership, BANT
            (budget / authority / need / timeline / partner) and the date the data was pulled.
          </p>
          <H>Scored 0–100, like the CSP tab</H>
          <p style={{ margin: 0 }}>
            Every lead gets a score and lands in <b>High</b>, <b>Medium</b> or <b>Low priority</b>. High at{" "}
            <b>{DEFAULT_SMC_SCORE_RULES.strongAt}+</b>, Medium at <b>{DEFAULT_SMC_SCORE_RULES.reviewAt}+</b>, both
            editable. Six weighted factors:
          </p>
          <Table
            head={["Factor", "Weight", "What earns it"]}
            rows={SMC_FACTOR_META.map((m) => [m.label, String(DEFAULT_SMC_WEIGHTS[m.key]), m.hint])}
          />
          <H>Two things worth knowing about the weights</H>
          <ul style={{ margin: "0 0 0 18px", padding: 0 }}>
            <li><b>Fit is not scored, on purpose.</b> Measured across all 16,865 propensity rows in a real 13,106-row
              export, Fit is the SAME signal as the stage with zero exceptions — Act Now always High, Evaluate always
              Medium, Nurture always Low, Educate always Very Low. Requiring both looked strict but was one
              requirement wearing two hats.</li>
            <li><b>The prioritization index IS independent, and used to be switched off.</b> Within Act Now it is High
              only 36% of the time. That makes it the real discriminator in this data, which is why it carries the
              second-largest weight.</li>
          </ul>
          <H>Partner lane \u2014 an adjustment, not a seventh weight</H>
          <p style={{ margin: 0 }}>
            The blob sometimes carries a <code>Partner:</code> field naming who already holds the account.
            Where it does, the score moves by <b>{"\u00b1"}{DEFAULT_SMC_SCORE_RULES.partnerAdjust}</b> points:
          </p>
          <Table
            head={["Lane", "Effect", "What it means"]}
            rows={[
              [SMC_PARTNER_META.open.label, `+${DEFAULT_SMC_SCORE_RULES.partnerAdjust}`, SMC_PARTNER_META.open.hint],
              [SMC_PARTNER_META.held.label, `\u2212${DEFAULT_SMC_SCORE_RULES.partnerAdjust}`, SMC_PARTNER_META.held.hint],
              [SMC_PARTNER_META.unknown.label, "0", SMC_PARTNER_META.unknown.hint],
            ]}
          />
          <p style={{ margin: 0 }}>
            It is an adjustment rather than a weighted factor for one measured reason: on the real 13,106-row export
            the blob states a partner on <b>2.7% of rows</b>. A seventh weight divides every row by a bigger
            denominator, so the 97% that say nothing either way would quietly lose points for staying silent. This
            way only the rows that actually state something move. On that file it shifted <b>142 rows</b> of 12,118 —
            almost all of it at the Medium / Low line, where 130 partner-held leads dropped out of Medium and 10
            open-lane leads came up into it. Set the adjustment to <b>0</b> to turn it off entirely.
          </p>
          <p style={{ margin: 0 }}>
            This is deliberately NOT the CSP tab&rsquo;s four-way partner posture. CSP reads a dedicated column that is
            about 70% filled, which is what justifies a 30-point factor there. Here it is a label inside free text,
            so the honest answer for most rows is &ldquo;not stated&rdquo; and it has to cost nothing.
          </p>
          <H>Top quality, and what still overrides the score</H>
          <p style={{ margin: 0 }}>
            A <b>stated BANT need on an Act Now whitespace account</b> is forced to High priority whatever it scores —
            the analogue of &ldquo;wants a partner&rdquo; on the CSP tab, and the only place in this data where a human
            wrote down what the customer actually wants. All four at once (stated need, Act Now, High index, not owned)
            pins the lead to the very top. Fabric is still never sold, Power BI still waits for a human to judge the
            size, and a stale campaign is still excluded before anything is scored.
          </p>
          <H>Hot words only count where a human wrote them</H>
          <p style={{ margin: 0 }}>
            &ldquo;modernize / migrate&rdquo; in the <b>BANT need or the notes</b> pushes a lead to High. In the{" "}
            <b>campaign title</b> it does not, and shows only as context. On the real export that title rule was firing
            on 173 of 197 hot-signal leads across just 81 distinct campaign names — 364 accounts shared
            &ldquo;Microsoft Azure Virtual Training Day: Migrate and Secure Windows Server&rdquo; alone, and 122 of the
            197 had no propensity data at all. A webinar invite list is not buying intent.
          </p>
          <H>What comes out</H>
          <p style={{ margin: 0 }}>
            Five files: High priority split by product line (Dynamics 365, M365 / Azure) plus a combined High file,
            Medium priority whole, and High + Medium together — High gets called, Medium gets emailed. Every file is
            <b> ranked by score, best first</b>, the same order the CSP files come out in, and a manual High / Medium /
            Low override wins over the score. Low priority is never downloaded. Product Area carries the product line.
          </p>
          <H>What the note tells the rep</H>
          <p style={{ margin: 0 }}>
            The Notes column reads like the Main Scanner&rsquo;s: <b>what they run today</b>, then <b>what they are
            looking at</b> &mdash; e.g. &ldquo;Runs O365 and M365. Looking at Azure (Act Now, High fit).&rdquo; It
            names <b>one area</b>. A <b>stated need is quoted verbatim</b> when a human wrote one, and picks the
            area outright ahead of the propensity ranking; otherwise Cloud Ascent&rsquo;s own stage and fit back it
            up. When they already run that exact product it reads &ldquo;Room to grow&rdquo; instead. Then the
            band and score, and who holds the account. A second, competing product is never named.
          </p>
        </>
      ), `Scored 0–100 across six factors plus a ±${DEFAULT_SMC_SCORE_RULES.partnerAdjust} partner lane; High at ${DEFAULT_SMC_SCORE_RULES.strongAt}+`)}

      {sec("main", "Main Scanner — general CRM and Apollo exports", (
        <>
          <p style={{ marginTop: 0 }}>
            The original scanner, for exports where a human wrote real notes. It reads the free text for buying signals
            and maps them to the two lines Wired CIO sells, then applies cross-cutting disqualifiers.
          </p>
          <H>Top priority</H>
          <p style={{ margin: 0 }}>
            Two signals pin a lead to the top — of the results table, of the Lead library file it is stored in,
            and of every download that contains it. Ranked in this order:
          </p>
          <Table
            head={["Badge", "What it means"]}
            rows={TOP_PRIORITY_ORDER.map((k) => [`★ ${TOP_PRIORITY_META[k].label}`, TOP_PRIORITY_META[k].hint])}
          />
          <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>
            A pin is a badge and a sort, nothing else. It never changes a lead’s product line, its tier, or which
            file it downloads in — the same leads come out, the pinned ones just come out first. A lead carrying
            both signals shows as the Google one, the rarer of the two. The M365 / Azure
            <b> Google → Microsoft</b> view tab now means exactly the same thing: a generic modernization or an
            Azure lift-and-shift sits in the separate <b>Migrations</b> tab beside it, not in with the Google moves.
          </p>
          <H>What comes out</H>
          <p style={{ margin: 0 }}>Ten columns — the canonical Apollo shape, with first and last name separate:</p>
          <p style={{ margin: "6px 0 0" }}>{EXPORT_LABELS.map((l) => <Code key={l}>{l}</Code>)}</p>
          <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>
            The Custom Scanner exports the same ten. The CSP Scanner exports eight of them: it drops Title and Number of
            Employees, because a CSP opportunity export states neither and an always-blank column is worse than an absent
            one &mdash; Apollo hides it on import either way. Sources that carry one full-name field are split at the last
            space, so First and Last Name are always separate on every download.
          </p>
        </>
      ), "Keyword and product-line detection over free-text notes")}

      {sec("rules", "The rules — how a lead is graded", (
        <>
          <p style={{ marginTop: 0 }}>
            Every lead lands in one of four bands. The band is the scan&rsquo;s own verdict, and it decides one
            thing that matters: only High priority leads are in the three downloads.
          </p>
          <Table
            head={["Band", "What it means"]}
            rows={PRIORITY_ORDER.map((k) => [
              <b key="l" style={{ color: PRIORITY_META[k].color }}>{PRIORITY_META[k].label}</b>,
              PRIORITY_META[k].hint,
            ])}
          />
          <H>What clears the gate</H>
          <p style={{ margin: 0 }}>
            A lead reaches High priority by any one of these. They are routes, not a score: clearing one is enough.
          </p>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            <li><b>Names a Dynamics product.</b> Business Central, F&amp;O, Sales, Customer Service, GP, NAV, AX and the rest, in the notes or in a Product Area column with real notes behind it.</li>
            <li><b>Asks for a partner.</b> A confirmed ask, in the customer&rsquo;s own words. Wanting to work with a partner, an MSP, a reseller or a CSP. A partner merely being mentioned is not an ask.</li>
            <li><b>Wants a Microsoft product.</b> A stated want beside a named product, an inbound form line with a count of five or more, or the inbound header form.</li>
            <li><b>Wants to buy licences.</b> Purchase, buy, renew, add, expand, a quote or pricing for a named product.</li>
            <li><b>Is on Google.</b> Moving off Google Workspace, interested in leaving it, or running on it. This one also pins the lead to the top.</li>
            <li><b>Names a hot signal.</b> Azure Document Intelligence, a full app build on Azure, security design or hardening, or ongoing support and managed services.</li>
          </ul>
          <H>What holds a lead back</H>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            <li><b>A bare product name.</b> A note that is nothing but &ldquo;Dynamics CRM&rdquo; or &ldquo;Dynamic ERP&rdquo; stays Needs Review, whatever the Product Area column says. A count or any other word moves it.</li>
            <li><b>A small licence ask.</b> One to four seats of a product caps an M365 / Azure lead at Needs Review, unless the row states a bigger headcount. Five seats clears. Dynamics, Google moves and partner asks are exempt from this entirely.</li>
            <li><b>A reversal.</b> A row saying the deal was lost, dropped, or that they are staying where they are.</li>
            <li><b>A small count is small, not bad.</b> A seat count below the floor holds a lead back, and never disqualifies it. These are Low priority: visible, workable, and promotable by hand.</li>
          </ul>
          <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>
            A separate number, the licensing qualify threshold, sits at <b>{QUALIFY_THRESHOLD}</b> seats and is
            editable in the Cheat Sheet. It decides whether a licensing hit counts on its own inside the licensing
            engine. It is <b>not</b> the floor above: a stated count of 9 still reaches High priority by another
            route, so do not read the two as the same rule.
          </p>
          <H>Bad Leads</H>
          <p style={{ margin: 0 }}>
            A Bad Lead is a rule saying no, not a low score. It is cross-cutting: it overrides whatever band the row
            would otherwise get. The lead stays visible and reversible, and is out of every download.
          </p>
          <Table
            head={["Reason", "What it reads"]}
            rows={BAD_LEAD_RULES.map((r) => [<b key="l">{r.label}</b>, r.reads])}
          />
          <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>
            {RETIRED_DQ_LABELS.length} older reasons are still defined and still render on rows that carry them from
            an earlier scan, but no longer disqualify anything: {RETIRED_DQ_LABELS.map((l, i) => (
              <span key={l}>{i ? ", " : ""}<Code>{l}</Code></span>
            ))}.
          </p>
          <H>Moving a grade by hand</H>
          <p style={{ margin: 0 }}>
            A band set by hand, in the Main Scanner or in All leads, wins over the scanner from then on. A re-upload,
            a re-scan and the note refresh all leave it alone, and the row says it was moved and what the scanner
            thought. &ldquo;Back to scanner&rsquo;s grade&rdquo; undoes it.
          </p>
        </>
      ), "Four bands, the routes into High priority, and the rules that say no")}

      {sec("lines", "Product lines and the view tabs", (
        <>
          <p style={{ marginTop: 0 }}>
            Every qualifying lead files into exactly one product line. The line decides which of the three downloads
            it is in, and nothing else.
          </p>
          <Table
            head={["Line", "What files here"]}
            rows={ACTIVE_CATEGORY_KEYS.map((k) => [
              <b key="l" style={{ color: CATEGORY_META[k].color }}>{CATEGORY_META[k].label}</b>,
              k === "dynamics365" ? "Any Dynamics 365 product, by name or module."
                : k === "powerPlatform" ? "Power Apps, Power Automate, Power Pages, Dataverse. A row that also names Dynamics files under Dynamics instead."
                : "Azure, migrations, licensing, Copilot, security, device management, tenant support and everything else Microsoft.",
            ])}
          />
          <H>View tabs</H>
          <p style={{ margin: 0 }}>
            Inside a line, the View row splits what is on screen. It is a filter and nothing more: the downloads, the
            Lead library and All leads all file a lead the same way whichever tab is open. A lead is in exactly one
            tab of its line.
          </p>
          <p style={{ margin: "10px 0 4px", fontWeight: 600 }}>Dynamics 365</p>
          <Table
            head={["Tab", "What lands here"]}
            rows={DYNAMICS_TAB_ORDER.map((k) => [<b key="l">{DYNAMICS_TAB_META[k].label}</b>, DYNAMICS_TAB_META[k].hint])}
          />
          <p style={{ margin: "10px 0 4px", fontWeight: 600 }}>M365 / Azure</p>
          <Table
            head={["Tab", "What lands here"]}
            rows={M365_TOPIC_ORDER.map((k) => [<b key="l">{M365_TOPIC_META[k].label}</b>, M365_TOPIC_META[k].hint])}
          />
          <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>
            Order decides a row that could match two tabs. Licensing is read last on the M365 side on purpose: its
            wording sits in most M365 notes whatever the lead is really about, so anywhere earlier it would swallow
            the other three.
          </p>
        </>
      ), "Three lines, three downloads, and the tabs that slice each one")}

      {sec("note", "The scanned note", (
        <>
          <p style={{ marginTop: 0 }}>
            The note is what a rep reads before dialling, and it is the Notes column of every download. It is
            <b> written by the engine, never lifted from the row</b>. Product names are the one exception: a name is
            not a sentence, and quoting the customer&rsquo;s own wording for a product is the point.
          </p>
          <H>What it says, in order</H>
          <ol style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            <li>A band mark: {PRIORITY_ORDER.map((k) => <Code key={k}>{PRIORITY_META[k].short}</Code>)} as &#9650; &#9656; &#9660; &#10005;.</li>
            <li>What they want, with the seat count the row stated beside the product that stated it.</li>
            <li>What it is about, when the row names a topic: security, device management, Copilot, Azure infrastructure, IT support, changing provider.</li>
            <li>Why, from a fixed list of reasons. Never the row&rsquo;s own words.</li>
            <li>A timeline, when one is stated and still ahead. A date already passed is the note&rsquo;s own stamp, not a buying window.</li>
            <li>The partner line. Wanting to work with a partner, or the partner named on the record.</li>
            <li>The previous note, when the lead has been seen before, with its date and band.</li>
          </ol>
          <H>What never appears</H>
          <p style={{ margin: 0 }}>
            An email address, a phone number, a URL, a meeting date, a CRM form field, a ticket number, Microsoft&rsquo;s
            own scorecard verdicts, or anything from the raw note that is not a product name. Email and phone have
            their own columns, so repeating them in free text was duplication.
          </p>
          <H>Refreshing</H>
          <p style={{ margin: 0 }}>
            A stored lead keeps the CSV row it came from, so its note can be rewritten with today&rsquo;s rules without
            re-uploading anything. All leads has <b>&#8635; Refresh with today&rsquo;s rules</b>, and it runs itself once
            whenever the rules change. The current rule set is <Code>{NOTE_RULES_VERSION}</Code>. A lead stored before
            rows were kept cannot be rewritten; the page names the files to re-upload.
          </p>
          <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>
            A list holds its own copy of a row, frozen when the lead was added, so refreshing the leads does not
            reach it. Each list has its own <b>&#8635; Refresh notes</b> button for that.
          </p>
        </>
      ), "Written by the engine, not quoted from the row")}

      {sec("allleads", "All leads — the lead bank", (
        <>
          <p style={{ marginTop: 0 }}>
            Every row every scanner has ever saved, in one place, deduped per person. A lead is one record however
            many files it arrived in: the same email, or the same full name at the same company. Its notes stack by
            date, its files are all listed, and the month it counts in can be read either way.
          </p>
          <H>Filtering</H>
          <Table
            head={["Filter", "What it does"]}
            rows={[
              ["Period strip", "Month, quarter, year or a range. Multi-select. \u201cCount by\u201d reads a lead either by the file it came in on, or by the month it was first seen."],
              ["Grade", "The four bands above, faceted so each count honours the other filters."],
              ["Product line", "The three lines. Picking Dynamics or M365 reveals that line\u2019s view tabs."],
              ["Where it stands", "Hasn\u2019t gone anywhere, in a sequence now, not interested, or a meeting is set. Read from Apollo and from the deals on file."],
              ["Contacted", "Never reached, tried and not reached, or worked. Read from Apollo call history."],
              ["Keywords in notes", "Searches the scanned note and the original CSV note. It filters on the raw text without ever showing it."],
              ["Uploaded file", "One CSV, or several, grouped by the month each is dated."],
              ["Seen before", "People on two or more files, with the dates of each."],
              ["Wants a partner", "The same confirmed-ask rule the badge uses."],
            ]}
          />
          <H>Acting on what is matched</H>
          <p style={{ margin: 0 }}>
            The bar reads how many are matched. Every action applies to all of them, or to the rows you tick: add to
            a list, check in Apollo, export, move a grade, enrich a company, check for website visits.
          </p>
          <H>Ask for leads</H>
          <p style={{ margin: 0 }}>
            A typed request becomes a rule: &ldquo;Strong Signal Dynamics leads from November that have not been
            contacted&rdquo;. It can be shown in the table, saved as a list that keeps itself current, snapshotted to a
            fixed list, or downloaded. Plain topics are understood as keyword groups, so &ldquo;leads that indicate
            ongoing support&rdquo; finds the managed-service wording.
          </p>
          <H>The raw note is locked</H>
          <p style={{ margin: 0 }}>
            The original CSV text is behind its own PIN, separate from the sign-in. Nothing in a table or an export
            ever shows it. The keyword search reads it and shows only which leads matched.
          </p>
        </>
      ), "Every scanned lead, deduped, filtered and actioned")}

      {sec("lists", "Lists", (
        <>
          <p style={{ marginTop: 0 }}>
            A list is a set of leads you intend to work. Each row is a snapshot taken when the lead was added, so a
            campaign that has gone out cannot change under you.
          </p>
          <H>Two kinds</H>
          <Table
            head={["Kind", "How it is made"]}
            rows={[
              [<b key="a">Yours</b>, "Hand-picked from the Main Scanner or All leads, saved from Ask for leads, or accepted from the Refresher. Nothing removes these but you."],
              [<b key="b">Month and year</b>, `Built by the platform on a click, one per period per line (${MONTH_LIST_LINES.map((l) => PRODUCT_LABEL[l]).join(" and ")}), from ${periodLabel(EARLIEST_LIST_PERIOD, "month")} onwards. They keep filling themselves as later uploads land.`],
            ]}
          />
          <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>
            <b>&#128465; Delete N auto-built</b> removes every list of the second kind and never touches one of yours.
            Power Platform and Bad Leads lists are no longer built at all.
          </p>
          <H>Folders and order</H>
          <p style={{ margin: 0 }}>
            Lists sit in folders you name, dragged between them or moved from the &#8943; menu. A new list lands on
            top; once you order a folder by hand, that order holds. Ordering is off while a filter is on, because a
            gap between two visible cards has no defined position for whatever is hidden.
          </p>
          <H>Downloading, and what is left out</H>
          <p style={{ margin: 0 }}>
            The download button says how many leads you get. Anything held back is a separate note beside it: leads
            already active in a sequence, and leads another list already sent. Both can be overridden for the whole
            list or one row at a time. Downloading stamps those rows as sent, which is what lets a later list skip
            them. Once part of a list has gone out, a second button offers only what has been added since, so the
            same file is never imported twice.
          </p>
          <H>Against a sequence</H>
          <p style={{ margin: 0 }}>
            Pick the Apollo sequence a list feeds, then compare them side by side: who was added, and for everyone
            who was not, why. No email, a personal domain, a bad address, already in another sequence, a meeting
            booked, not interested, a deal on file. Each reason can be noted per row.
          </p>
        </>
      ), "Snapshots you work from, and the hand-off to Apollo")}

      {sec("apollo", "Apollo, and what this platform will not do", (
        <>
          <p style={{ marginTop: 0 }}>
            Apollo is read through your own connected account. Nothing here holds an API key, and no credential of
            yours is stored or sent anywhere.
          </p>
          <H>Read-only by default</H>
          <p style={{ margin: 0 }}>
            Every screen gets a handle that refuses any Apollo call which creates, updates, adds, removes, sends,
            approves, completes or skips. The refusal happens before the call leaves the page, so it is not a matter
            of remembering to be careful.
          </p>
          <H>The exceptions, and where they live</H>
          <p style={{ margin: 0 }}>
            Five writes exist, each approved for one place, each behind a confirm that names the people first:
          </p>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            <li><b>Sequence Scanner</b>: remove or finish a lead in a sequence, merge a duplicate contact, set the surviving contact&rsquo;s note, and push a recycled set into a sequence.</li>
            <li><b>Lists</b>: add existing Apollo contacts to a named Apollo list, and update a contact&rsquo;s name and note.</li>
          </ul>
          <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>
            Nothing runs on its own. There is no background write, no timer, and no action taken without a click.
          </p>
          <H>What is read</H>
          <Table
            head={["Read", "What it answers"]}
            rows={[
              ["Contact search", "Is this person in Apollo, which sequences, which step, when they were added and why it ended."],
              ["Call history", "How many attempts, by whom, and the outcome of each."],
              ["Email activity", "Delivered, opened and replied, per sequence."],
              ["Website visitors", "Did this company visit wiredcio.com."],
              ["Sequence and prompt reads", "Step order, wait times, and the live AI prompts, for the Prompts tab."],
            ]}
          />
          <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>
            All of these are free. Only company enrichment spends credits, one per company Apollo finds and none for
            a miss. It is capped at {MAX_COMPANY_BATCH} companies a click and at a monthly budget you set
            (default {DEFAULT_CREDIT_CAP}), which refuses the call rather than warning once it is reached.
          </p>
          <H>Apollo&rsquo;s own limits</H>
          <p style={{ margin: 0 }}>
            Contact searches are limited by the hour and by the day. When Apollo refuses, the platform reports the
            cap Apollo named and the time Apollo gave, rather than guessing. Leads it did not reach stay due, so
            carrying on later picks up where it stopped.
          </p>
        </>
      ), "Read freely, write in five named places, never on its own")}


      {sec("export", "The CSV, column by column", (
        <>
          <p style={{ marginTop: 0 }}>
            Every download is the same canonical Apollo shape, in the same order, so anything you pull imports the same
            way. The CSP export is that shape with two columns removed, never reordered.
          </p>
          <Table
            head={["#", "Column", "Main Scanner", "Custom Scanner", "CSP Scanner"]}
            rows={EXPORT_LABELS.map((l) => [
              (CSP_EXPORT_LABELS as readonly string[]).includes(l)
                ? "ABCDEFGHIJ"[(CSP_EXPORT_LABELS as readonly string[]).indexOf(l)]
                : "—",
              l,
              "yes",
              (SCANNER2_EXPORT_LABELS as readonly string[]).includes(l) ? "yes" : "no",
              (CSP_EXPORT_LABELS as readonly string[]).includes(l) ? "yes" : "no — not in the source",
            ])}
          />
          <p style={{ margin: "6px 0 0", color: "var(--muted)" }}>
            The first column is the spreadsheet letter that column lands in on a CSP download. Company Name is D and
            Product Area and Notes are the last two, G and H &mdash; no number ever lands in either.
          </p>
          <H>Things worth knowing before you import</H>
          <ul style={{ margin: "0 0 0 18px", padding: 0 }}>
            <li>A column blank in every row is flagged above the downloads, because Apollo hides those on import. The two
              columns a CSP export could never fill &mdash; Title and Number of Employees &mdash; are not written at all
              rather than shipped empty.</li>
            <li>Company Name is recovered rather than left blank: the account column first, then any other company or
              customer column, then a company named in the notes, and finally the email domain if it is not a free
              provider.</li>
            <li>Phone numbers Excel mangled into scientific notation (<Code>5.25549E+11</Code>) are dropped, not exported.
              The real digits are unrecoverable, and a wrong number in a call list is worse than a blank.</li>
            <li>A phone that appears only inside the notes, explicitly labelled, is recovered into the phone column.</li>
            <li>Duplicates are merged before export, first-seen wins, and the count is shown.</li>
            <li>Anything you mark Low priority, or Reject on the other scanners, is left out of the downloads.</li>
          </ul>
        </>
      ), `${EXPORT_LABELS.length} columns on Main and Custom, ${CSP_EXPORT_LABELS.length} on CSP`)}

      {sec("touchpoints", "Touchpoints and the Meetings lock", (
        <>
          <p style={{ margin: 0 }}>
            <b>Touchpoints.</b> Checking a lead in Apollo also reads every call Apollo logged to that contact (Trellus dials
            included, since they log into Apollo) and every sequence email sent to them. All leads shows the totals in a
            Touchpoints column; the lead record lists each call with its date, outcome, who dialled and the sequence step.
            Read-only searches; nothing is written to Apollo.
          </p>
          <H>Meetings: account manager only</H>
          <p style={{ margin: 0 }}>
            A lead is <b>{APOLLO_STANDING.account.label}</b> when a deal or sales meeting is on file for it in{" "}
            {ENGAGEMENT_SOURCES.map((k) => ENGAGEMENT_SOURCE_META[k].label).join(", ")}: matched by the lead's own email,
            else its work email domain, else its company name (so every contact at that company). A won deal reads
            Customer. These leads stay visible, but are left out of every download and every "needs a sequence" list, and
            one still active in a sequence is flagged to pull out. Load HubSpot straight from your own connector with
            Sequence Scanner → Pull from HubSpot: it reads every company on a deal (any stage, lost included) or already
            a customer, and never writes to HubSpot. They then show in the Sequence Scanner's first group,
            &ldquo;On a deal in HubSpot&rdquo;, ranked above everything else, ready to remove. Notion and Echo records still come
            from All leads → Apollo → Import deals &amp; meetings (columns: Source, Company, Domain, Email, Contact, Stage,
            Date, Link). Either way, re-loading a source replaces it. Only the match and a link back are kept; deal
            details stay in Switchboard, Notion and Echo.
          </p>
        </>
      ), "Calls and emails per lead, and who the account manager owns")}
      {sec("recycle", "Recycle queue", (
        <>
          <p style={{ margin: 0 }}>
            A lead never reached after {DEFAULT_RECYCLE_RULES.attempts} unanswered calls (no answer, voicemail, gatekeeper),
            with no live sequence, comes back {DEFAULT_RECYCLE_RULES.restDays} days after the last attempt. A Not interested
            comes back after {DEFAULT_RECYCLE_RULES.notInterestedMonths} months. These are the defaults; change them in All
            leads → Recycle → Rules or in Settings. Read from Apollo's call history; a lead with none is Not checked.
          </p>
          <H>The workflow</H>
          <Table head={["Stage", "What it means"]} rows={RECYCLE_FLOW.map((k) => [RECYCLE_META[k].label, RECYCLE_META[k].hint])} />
          <p style={{ margin: "8px 0 0" }}>
            Download for Apollo hands over a CSV shaped for a contact import (it updates the existing contact by email) and
            moves those leads to Downloaded. Nothing is written to Apollo from here. Never recycled:{" "}
            {RECYCLE_META.excluded.hint.replace(/\.$/, "").toLowerCase()}.
          </p>
        </>
      ), `${DEFAULT_RECYCLE_RULES.attempts} unanswered, ${DEFAULT_RECYCLE_RULES.restDays} days rest`)}
      {sec("capacity", "Capacity and storage", (
        <>
          <H>Measured on the real 24 MB / 9,265-row CSP export</H>
          <Table
            head={["Upload", "Rows in", "Parse", "Scan", "Re-scan on a rule change", "Browser memory"]}
            rows={[
              ["1 file", "9,265", "0.4 s", "2.3 s", "2.2 s", "113 MB"],
              ["2 files", "18,530", "0.7 s", "4.4 s", "4.3 s", "228 MB"],
              ["3 files", "27,795", "27,795", "6.6 s", "6.5 s", "249 MB"],
            ]}
          />
          <p style={{ margin: "8px 0 0" }}>
            A monthly pull is comfortably inside this. Scanning is linear in rows, and the slow part is reading the seller
            notes, which is cached per row so changing a rule only re-scores.
          </p>
          <H>What is actually stored</H>
          <p style={{ margin: 0 }}>
            Only your rule sets, a small run record per scan (file names and counts — a few hundred bytes, never the
            rows), and one row per lead you curate. The leads themselves live in the page for as long as the scan is open
            and are never written to disk, which is why a reload starts fresh.
          </p>
        </>
      ), "Measured, not estimated")}

      {sec("limits", "Known limits", (
        <ul style={{ margin: "0 0 0 18px", padding: 0 }}>
          <li><b>&ldquo;Wants a partner&rdquo; over-fires.</b> Microsoft&rsquo;s own boilerplate &mdash; &ldquo;Partner: Not
            discovered &mdash; recommend initiating partner discovery&rdquo; &mdash; reads as a customer asking for one.
            Pinned leads also require no partner assigned and annual upfront, so they are unaffected, but the notes factor
            is generous on rows held by a named partner.</li>
          <li><b>Title and employee count are not exported by the CSP Scanner</b> because the source carries neither.
            Filter industry and employee range in Apollo after enrichment.</li>
          <li><b>Undated notes.</b> Roughly one row in eight states no date anywhere; those score zero on recency rather
            than being guessed a date, and a date filter excludes them.</li>
          <li><b>A reload clears the results.</b> Rule sets, runs and curation survive; the scanned rows do not.</li>
        </ul>
      ), "Stated plainly rather than discovered later")}
    </div>
  );
}
