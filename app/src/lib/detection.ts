// Detection engine — ported from legacy/unified-tool.js PARTs 1-4. Same
// rules, same regexes, now typed. See ../../../CLAUDE.md "Detection
// engine" for the human-readable rule summary; this is the source of truth.

export type Tier = "signal" | "mention" | "dq";
// "dataPlatform" is kept as a valid key/bucket ONLY so anything already
// filed under the old "Power BI / Azure / Fabric" category (Library files,
// History entries saved before this merge) keeps rendering correctly —
// see CLAUDE.md "Category merge". No new scan ever produces it: Power
// BI/Azure/Fabric hits now route into "m365Tenant" (relabeled "M365 /
// Azure") alongside Tenant Support/Migration/Licensing. ACTIVE_CATEGORY_KEYS
// / ACTIVE_BUCKET_KEYS below are what new UI (filters, bulk-move, Final
// Downloads) should iterate over — exactly the two live categories.
// "powerPlatform" (2026-11-22, per Jack): "make power apps its own category
// pull it away from dynamics unless it says dynamics in the note". A third
// live product line with its own chip and download file. A Power Platform
// row whose note DOES say Dynamics stays in Dynamics 365, on the Power
// Platform view tab (DynamicsTab "power").
export type CategoryKey = "m365Tenant" | "dynamics365" | "powerPlatform" | "dataPlatform";
export type BucketKey = "m365Tenant" | "dynamics" | "powerPlatform" | "dataPlatform";
export const ACTIVE_CATEGORY_KEYS: CategoryKey[] = ["dynamics365", "powerPlatform", "m365Tenant"];
export const ACTIVE_BUCKET_KEYS: BucketKey[] = ["dynamics", "powerPlatform", "m365Tenant"];

export interface CategoryMeta {
  label: string;
  color: string;
  bg: string;
  bucket: BucketKey;
}

export const CATEGORY_META: Record<CategoryKey, CategoryMeta> = {
  m365Tenant: { label: "M365 / Azure", color: "#B34A1F", bg: "#FBE7DB", bucket: "m365Tenant" },
  dynamics365: { label: "Dynamics 365", color: "#5B3FC4", bg: "#EEEAFC", bucket: "dynamics" },
  powerPlatform: { label: "Power Platform", color: "#0B6F86", bg: "#DFF2F6", bucket: "powerPlatform" },
  // Legacy only — see the type comment above.
  dataPlatform: { label: "Power BI / Azure / Fabric (legacy)", color: "#1470A0", bg: "#E1F1FA", bucket: "dataPlatform" },
};

export const BUCKET_META: Record<BucketKey, { label: string; slug: string }> = {
  m365Tenant: { label: "M365 / Azure", slug: "m365-azure" },
  dynamics: { label: "Dynamics", slug: "dynamics" },
  powerPlatform: { label: "Power Platform", slug: "power-platform" },
  // Legacy only — see the CategoryKey type comment above.
  dataPlatform: { label: "Power BI / Azure / Fabric (legacy)", slug: "power-bi-azure-fabric" },
};

export const BUCKET_LABEL: Record<BucketKey, string> = {
  m365Tenant: CATEGORY_META.m365Tenant.label,
  dynamics: CATEGORY_META.dynamics365.label,
  powerPlatform: CATEGORY_META.powerPlatform.label,
  dataPlatform: CATEGORY_META.dataPlatform.label,
};

// Default-category priority when a row trips more than one bucket — a
// default only, every row stays manually reassignable regardless.
const CATEGORY_PRIORITY: CategoryKey[] = ["dynamics365", "powerPlatform", "m365Tenant"];

/* ------------------------------------------------------------------ */
/* Licensing (Microsoft SKU / seat-count) engine                        */
/* ------------------------------------------------------------------ */
// Exported (not just used internally) so the Cheat Sheet can list the exact
// SKUs/reasons this file matches instead of a hand-copied list that could
// drift from the real rules.
export const SKU_CATALOGUE: { label: string; pattern: RegExp }[] = [
  { label: "Microsoft 365 Business Basic", pattern: /\b(m(?:icrosoft)?\s*365\s*business\s*basic|biz\s*basic)\b/i },
  { label: "Microsoft 365 Business Standard", pattern: /\b(m(?:icrosoft)?\s*365\s*business\s*std|m(?:icrosoft)?\s*365\s*business\s*standard|business\s*standard)\b/i },
  { label: "Microsoft 365 Business Premium", pattern: /\b(m(?:icrosoft)?\s*365\s*business\s*prem(?:ium)?|business\s*premium|biz\s*prem)\b/i },
  { label: "Office 365 E1", pattern: /\bo(?:ffice)?\s*365\s*e1\b/i },
  { label: "Office 365 E3", pattern: /\bo(?:ffice)?\s*365\s*e3\b/i },
  { label: "Microsoft 365 E3", pattern: /\b(m(?:icrosoft)?\s*365\s*e3|spe[\s_-]?e3)\b/i },
  { label: "Microsoft 365 E5", pattern: /\b(m(?:icrosoft)?\s*365\s*e5|spe[\s_-]?e5)\b/i },
  { label: "Microsoft 365 E7", pattern: /\bm(?:icrosoft)?\s*365\s*e7\b/i },
  { label: "Microsoft 365 F1 / F3 (Frontline)", pattern: /\b(m(?:icrosoft)?\s*365\s*f1|m(?:icrosoft)?\s*365\s*f3|frontline\s*license)\b/i },
  { label: "Enterprise Mobility + Security (EMS)", pattern: /\b(ems\s*e[35]|enterprise\s*mobility\s*\+?\s*security)\b/i },
  { label: "Power BI Pro / Premium", pattern: /\bpower\s*bi\s*(pro|premium)?\b/i },
  { label: "Microsoft 365 Copilot", pattern: /\b(m(?:icrosoft)?\s*365\s*copilot|copilot\s*licens\w*|copilot\s*seats?)\b/i },
  { label: "Defender for Business / Office 365 / Endpoint", pattern: /\bdefender\s*for\s*(business|office\s*365|endpoint)\b/i },
  { label: "Entra ID P1 / P2", pattern: /\bentra\s*id\s*(?:p[12]\b|plan\s*[12]\b)/i },
  { label: "Teams Phone", pattern: /\bteams\s*phone\b/i },
  { label: "Teams Calling Plan", pattern: /\bteams\s*calling\s*plan\b/i },
  { label: "Intune", pattern: /\bintune\b/i },
  { label: "Bare E3 / E5 mention", pattern: /(?<![a-z0-9])(e[35])(?![a-z0-9])/i },
  // --- Added after a capture audit found these missing outright. Each is
  // a product Wired CIO actually sells, so a row naming one was
  // previously invisible: not Needs Review, not a Bad Lead, absent.
  { label: "Microsoft 365 Government (G1/G3/G5)", pattern: /\b(m(?:icrosoft)?\s*365\s*g[135]|o(?:ffice)?\s*365\s*g[135]|gcc\s*high|\bgcc\b)\b/i },
  { label: "Microsoft 365 Education (A1/A3/A5)", pattern: /\b(m(?:icrosoft)?\s*365\s*a[135]|o(?:ffice)?\s*365\s*a[135])\b/i },
  { label: "Microsoft 365 Business Basic", pattern: /\bbusiness\s*basic\b/i },
  { label: "Microsoft 365 Apps", pattern: /\b(m(?:icrosoft)?\s*365\s*apps|office\s*365\s*pro\s*plus|o365\s*proplus|proplus)\b/i },
  { label: "Exchange Online", pattern: /\bexchange\s*online\b/i },
  { label: "SharePoint Online", pattern: /\bsharepoint(?:\s*online)?\b/i },
  { label: "OneDrive for Business", pattern: /\bonedrive(?:\s*for\s*business)?\b/i },
  { label: "Windows 365 / Cloud PC", pattern: /\b(windows\s*365|cloud\s*pc)\b/i },
  { label: "Azure Virtual Desktop", pattern: /\b(azure\s*virtual\s*desktop|\bavd\b|windows\s*virtual\s*desktop|\bwvd\b)\b/i },
  { label: "Teams Rooms", pattern: /\bteams\s*rooms?\b/i },
  { label: "Microsoft Copilot", pattern: /\bcopilot\b/i },
  { label: "Intune / Endpoint Manager", pattern: /\b(endpoint\s*manager|microsoft\s*endpoint)\b/i },
  { label: "Microsoft Purview", pattern: /\bpurview\b/i },
  { label: "Visio", pattern: /\bvisio\b/i },
  { label: "Project (Plan 1/3/5)", pattern: /\bproject\s*plan\s*[135]\b/i },
];
// Digits that belong to a PRODUCT NAME, never to a seat count. Masked out
// of the window before any count pattern runs.
//
// This was silently destroying large licensing leads. In "348 Microsoft
// 365 E3 licenses" the first count pattern found the "3" of "E3" sitting
// directly before "licenses" and read the count as 3 — under the
// 15-seat threshold, so a 348-seat renewal was auto-DQ'd as a Bad Lead.
// Every SKU with a digit does it: E3->3, E5->5, G3->3, F1->1, P1->1.
//
// Order matters: the longer "microsoft 365" style tokens are stripped
// before the bare plan codes, so "365" can never be left behind to be
// read as a count either (which is what sank the earlier attempt at
// widening the adjacency rule).
const PRODUCT_TOKEN_RE = new RegExp(
  [
    // Any product word in front of 365. "Agent 365", "Copilot 365" and
    // "MS 365" are all real phrasings in Jack's files that were being read
    // as a seat count of 365.
    "\\b(?:microsoft|ms|office|dynamics|windows|agent|copilot)\\s*365\\b",
    // Trailing characters too: "M365BP and E5 licenses" read as 365,
    // because \b[mo]365\b cannot match when "BP" follows the digits.
    "\\b[maod]365\\w*",
    "\\bd\\s*365\\b",
    // A bare 365 carrying a plan code — "upgrading 365 E3 Licenses to E5".
    // The E3 is masked by the plan-code rule below; without this the 365
    // in front of it survives as a number.
    "\\b365(?=\\s*[efgap][1-7]\\b)",
    "\\bpower\\s*bi\\b",
    "\\bsql\\s*server\\s*\\d{4}\\b",
    "\\bserver\\s*\\d{4}\\b",
    "\\bwindows\\s*(?:1[01]|7|8)\\b",
    "\\bexchange\\s*\\d{4}\\b",
    // A product's version year is not a seat count: "Windows 11 Enterprise
    // LTSC 2024 seats" read as 2024 seats (a real Sep/Oct export row, 11/6).
    "\\b(?:ltsc|ltsb|office|visio|project|sharepoint|outlook|skype\\s*for\\s*business)\\s*(?:19|20)\\d{2}\\b",
    // Plan/SKU codes: E1/E3/E5/E7, F1/F3, G1/G3/G5, A1/A3/A5, P1/P2, plus
    // "Plan 1"/"Plan 2".
    "(?<![a-z0-9])[efgap][1-7](?![a-z0-9])",
    "\\bplan\\s*[12]\\b",
    // Version numbers — "current version which is 15" was a real false read.
    "\\bv(?:ersion)?\\s*\\d{1,4}(?:\\.\\d+)*\\b",
  ].join("|"),
  "gi"
);
// Replaced with same-length spaces so every index in the window still
// lines up with the original text.
function maskProductTokens(win: string): string {
  return win.replace(PRODUCT_TOKEN_RE, (m) => " ".repeat(m.length));
}

const COUNT_PATTERNS: RegExp[] = [
  // A number, then optionally a couple of product words, then the unit —
  // so "348 Microsoft 365 G3 licenses" reads as 348. Safe only because
  // the product tokens above are masked first; without that, the gap
  // would let "365" itself be read as the count.
  /(\d{1,4})\s*\+?\s*(?:[A-Za-z][\w-]*\s+){0,3}(users?|seats?|licenses?|licences?|employees?|people|mailboxes?)\b/i,
  /\b(users?|seats?|licenses?|licences?)\s*(?:for\s*)?[:-]?\s*(\d{1,4})\b/i,
  /\bx\s*(\d{1,4})\b/i,
  /(\d{1,4})\s*x\b/i,
];
const WINDOW = 65;
export const QUALIFY_THRESHOLD = 10; // seats/users below this auto-DQ - 20 -> 15 -> 10, each step per Jack

// User-editable layer on top of the rules above (see CLAUDE.md and the
// Cheat Sheet) — a per-installation override, never a change to the base
// rules themselves. Jack can raise/lower the qualify threshold and add
// extra plain-text trigger words per category; a custom keyword match
// always counts as a Strong Signal trigger for that category, same as a
// built-in one. Persisted via lib/ruleOverrides.ts; every scan call below
// defaults to DEFAULT_RULE_OVERRIDES when none is supplied, so nothing
// here behaves differently until Jack actually sets an override.
export interface RuleOverrides {
  qualifyThreshold: number;
  customKeywords: Record<CategoryKey, string[]>;
}
export const DEFAULT_RULE_OVERRIDES: RuleOverrides = {
  qualifyThreshold: QUALIFY_THRESHOLD,
  customKeywords: { dynamics365: [], powerPlatform: [], dataPlatform: [], m365Tenant: [] },
};

/**
 * Digits that are contact details, never seat counts.
 *
 * Jack: "Service - Copilot Studio - 2 users. bad lead for main scanner."
 * That row DID land in Bad Leads, but testing it surfaced why its
 * neighbours did not. scanRowLicensing joins EVERY column into one string,
 * so the Phone and Email columns sit inside the +/-65 char window the count
 * is read from, and COUNT_PATTERNS allows up to three words between a
 * number and its unit. On one identical note reading "Business Standard-2
 * users" (true count: 2):
 *
 *   phone 312-555-0100 -> count 100    Strong Signal
 *   phone 312-555-0199 -> count 199    Strong Signal
 *   phone 312-555-7777 -> count 7777   Strong Signal
 *   no phone           -> count 3      (the 3 came out of p3@x3.com)
 *
 * bestCount then takes Math.max over every hit, so the junk always wins
 * over the real number. A two-seat lead qualifies as Strong Signal because
 * of the digits in its phone number.
 *
 * Masked BEFORE counting only. SKU matching still reads the untouched
 * text, so which rows match is completely unaffected.
 */
const CONTACT_DIGITS_RE =
  /\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b|(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}(?:\s*(?:x|ext\.?)\s*\d{1,6})?/gi;
function maskContactDigits(text: string): string {
  return text.replace(CONTACT_DIGITS_RE, (m) => "#".repeat(m.length));
}

/** Both masks, applied to the WHOLE row text exactly once per scan. Every
 *  replacement is the same length as what it replaces, so the result is a
 *  positional mirror of the original and can be sliced with the same
 *  indices. */
function maskAll(text: string): string {
  return maskProductTokens(maskContactDigits(text));
}

/**
 * `masked` MUST be maskAll(haystack) — masked over the WHOLE text, then
 * sliced here. Not sliced then masked.
 *
 * That ordering is the entire fix for a real qualification bug. A +/-65
 * window cuts wherever it lands, so "Microsoft 365" straddling the edge
 * arrives as "osoft 365" - and `\bmicrosoft\s*365\b` cannot match a word
 * it can only see half of. The product token escaped masking and the bare
 * 365 was read as a seat count. 85 real rows in Jack's own file carried a
 * licensing count of exactly 365, off snippets like "osoft 365 usage with
 * mixed licenses" and "crosoft 365 licenses: 26 Business Premium" - the
 * second one had a real count of 26 sitting right there and lost to a
 * number that was half a product name.
 *
 * Masking is length-preserving by construction (same-length spaces / #s),
 * so masking first costs nothing and every index still lines up.
 */
function extractCountNear(haystack: string, masked: string, matchIndex: number, matchLength: number) {
  const start = Math.max(0, matchIndex - WINDOW);
  const end = Math.min(haystack.length, matchIndex + matchLength + WINDOW);
  const win = haystack.slice(start, end);
  const searchable = masked.slice(start, end);
  // NEAREST WINS, and that is a correctness fix, not a preference.
  //
  // This used to be `searchable.match(re)`, which is non-global and so
  // returns only the LEFTMOST count in the window. With two counts inside
  // one window the verdict therefore depended on SENTENCE ORDER — the same
  // two facts, written the other way round, qualified differently:
  //
  //   "Copilot Studio - 2 users. ...Copilot to 40 users."  -> 2  -> Low
  //   "...Copilot to 40 users. Copilot Studio - 2 users."  -> 40 -> High
  //
  // Jack hit the second one and reported it as "(50) High on a 2-user
  // row". Order-dependence is indefensible either way, so the count is now
  // the one written NEAREST to this product — the same rule
  // countWrittenBeside already uses for the chip, so the number that
  // qualifies a row and the number shown beside it can no longer disagree.
  // Ties go to the larger number, preserving the old Math.max behaviour
  // for the genuinely ambiguous case.
  const skuFrom = matchIndex - start;
  const skuTo = skuFrom + matchLength;
  let best: number | null = null;
  let bestDist = Infinity;
  for (const re of COUNT_PATTERNS) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    for (let m = g.exec(searchable); m; m = g.exec(searchable)) {
      if (m[0].length === 0) { g.lastIndex++; continue; }
      const num = parseInt(m[1] && /^\d+$/.test(m[1]) ? m[1] : m[2], 10);
      if (Number.isNaN(num)) continue;
      const to = m.index + m[0].length;
      const dist = m.index >= skuTo ? m.index - skuTo : to <= skuFrom ? skuFrom - to : 0;
      if (dist < bestDist || (dist === bestDist && best !== null && num > best)) {
        best = num;
        bestDist = dist;
      }
    }
  }
  return { count: best, window: win.trim() };
}

/**
 * The count to SHOW beside one SKU chip - the number written nearest to
 * that product, or null.
 *
 * Deliberately separate from extractCountNear above, which stays exactly
 * as it is because it feeds the qualify threshold and changing it would
 * change which leads qualify. This one answers a different question: not
 * "is there a seat count in this row" but "what number did the customer
 * write next to THIS product".
 *
 * extractCountNear cannot answer that. It reads a wide symmetric window
 * and `.match()` returns only the FIRST occurrence, so in "Microsoft 365
 * E3 for 5 users, and Microsoft 365 Copilot for 300 users" the Copilot
 * chip picked up the 5 - the number belonging to the product before it.
 * Here every candidate is located and the CLOSEST one wins, and only
 * within a short reach, so a product with no number of its own shows none
 * rather than borrowing its neighbour's.
 */
const CHIP_COUNT_REACH = 60;
/** `masked` is maskAll(full text) — see extractCountNear on why the mask
 *  must come before the slice, never after. */
function countWrittenBeside(masked: string, matchIndex: number, matchLength: number): number | null {
  // A number written directly in front of the product IS its count:
  // "55 Business Standard and 26 Business Premium licenses". Without this
  // both chips read 26 — the pattern scan only knows counts that carry a
  // unit word, and the one unit word in that sentence belongs to Premium.
  const lead = /(?:^|[^\d.,$])(\d{1,6})\s*[x×]?\s*$/.exec(masked.slice(Math.max(0, matchIndex - 10), matchIndex));
  if (lead) {
    const n = parseInt(lead[1], 10);
    if (n > 0 && !(n >= 1900 && n <= 2100)) return n;
  }
  const start = Math.max(0, matchIndex - CHIP_COUNT_REACH);
  const end = Math.min(masked.length, matchIndex + matchLength + CHIP_COUNT_REACH);
  const win = masked.slice(start, end);
  const anchorAt = matchIndex - start;
  let best: { n: number; d: number } | null = null;
  for (const re of COUNT_PATTERNS) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    let m: RegExpExecArray | null;
    while ((m = g.exec(win)) !== null) {
      const raw = m[1] && /^\d+$/.test(m[1]) ? m[1] : m[2];
      const n = parseInt(raw, 10);
      if (!Number.isNaN(n)) {
        // distance from the number to the nearest edge of the SKU match
        const d = m.index < anchorAt
          ? anchorAt - (m.index + m[0].length)
          : m.index - (anchorAt + matchLength);
        if (best === null || Math.abs(d) < Math.abs(best.d)) best = { n, d };
      }
      if (m.index === g.lastIndex) g.lastIndex++;
    }
  }
  return best ? best.n : null;
}

/**
 * One SKU match, as the row actually wrote it.
 *
 * Per Jack: "dont make assumptions on the detected sku use the info
 * given." The engine used to record only the CATALOGUE LABEL and throw the
 * matched text away, so the badge asserted things the row never said.
 * Measured over 6,091 real rows carrying a licensing hit: 4,679 (77%)
 * displayed a name the row never wrote - "Power BI" shown as "Power BI Pro
 * / Premium" (a tier nobody stated), "Microsoft 365 F3" shown as
 * "Microsoft 365 F1 / F3", "e5" shown as "Bare E3 / E5 mention".
 */
export interface LicensingHit {
  /** The catalogue label. The stable key the RULES read - never displayed
   *  on its own, because it is the engine's word, not the customer's. */
  sku: string;
  /** Verbatim from the row. This is what gets shown. */
  matched: string;
  /** A count found beside THIS hit, or null. Never borrowed from another
   *  SKU's number: 867 real rows displayed a count that sat nowhere near
   *  the product it was pinned to ("Business Basic - 818" where the 818
   *  belonged to something else entirely). */
  count: number | null;
}

/**
 * How many SKU chips the Detected column shows before collapsing the rest.
 *
 * Jack pasted two real rows, seven and six chips deep, under one badge.
 * Measured across his two files: 6,091 rows carry a licensing hit, 1,200 of
 * them carry MORE THAN THREE chips, and the worst single row carries 18 -
 * "Microsoft 365 E3 ·790 | E5 ·10 | Copilot ·10 | Business Standard |
 * Business Premium | Business Basic | Exchange Online | Teams Rooms | Visio
 * | Project Plan 3 | Defender for Office 365 ·818 | Purview | Intune". That
 * is a licence inventory, not a reason to call.
 */
export const SKU_CHIPS_SHOWN = 2;

/**
 * Which SKU chips to show, and which to fold into a "+N" pill.
 *
 * Nothing is dropped - the caller shows the rest on hover. The only
 * judgement here is ORDER:
 *
 *  1. SKUs the row put a seat count against, LARGEST COUNT FIRST. That is
 *     the scale of the account and the reason to call. Row order is a poor
 *     tie-break on its own: on the heaviest real row it surfaced
 *     "Power BI Premium ·38" and hid "Microsoft 365 E3 ·1335", purely
 *     because the 38 appeared earlier in a 4,000-character note.
 *  2. SKUs with no count, in the row's own reading order.
 *
 * Still the row's own words throughout - this reorders what is shown and
 * invents nothing.
 *
 * Deliberately display-only. `skus` and `count` on LicensingResult are
 * untouched, so qualification, downloads and the Lead Library all see
 * exactly what they saw before.
 */
export function splitLicensingHits(
  hits: LicensingHit[],
  max: number = SKU_CHIPS_SHOWN
): { shown: LicensingHit[]; hidden: LicensingHit[] } {
  if (hits.length <= max) return { shown: hits, hidden: [] };
  const ordered = hits
    .map((h, i) => ({ h, i }))
    .sort((a, b) => {
      const ac = a.h.count != null ? 0 : 1;
      const bc = b.h.count != null ? 0 : 1;
      if (ac !== bc) return ac - bc;                    // counted first
      if (ac === 0 && a.h.count !== b.h.count) return b.h.count! - a.h.count!;
      return a.i - b.i;                                  // else row order
    })
    .map((x) => x.h);
  return { shown: ordered.slice(0, max), hidden: ordered.slice(max) };
}

export interface LicensingResult {
  skus: string[];
  count: number | null;
  snippet: string;
  status: "qualified" | "review" | "dq";
  /** Every match, in the row's own words. Deliberately additive: `skus`
   *  and `count` keep their exact meaning so qualification is untouched. */
  hits: LicensingHit[];
}

// Returns null if nothing found. A confirmed count under the qualify
// threshold still comes back (status: "dq") rather than vanishing —
// visible in Bad Leads, not silently dropped. `qualifyThreshold` defaults
// to the built-in QUALIFY_THRESHOLD; pass RuleOverrides.qualifyThreshold to
// use Jack's own override instead.
export function scanRowLicensing(row: Record<string, unknown>, columns: string[], qualifyThreshold: number = QUALIFY_THRESHOLD): LicensingResult | null {
  const fields = columns.map((c) => String(row[c] ?? ""));
  const combined = fields.join("   ");
  const masked = maskAll(combined);
  const hits: { sku: string; matched: string; count: number | null; chipCount: number | null; snippet: string; at: number; len: number }[] = [];
  for (const sku of SKU_CATALOGUE) {
    const re = new RegExp(sku.pattern.source, sku.pattern.flags.includes("g") ? sku.pattern.flags : sku.pattern.flags + "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(combined)) !== null) {
      // "a non-Intune MDM" names the product they are NOT buying (11/6).
      if (/\bnon[-\s]?$/i.test(combined.slice(Math.max(0, m.index - 4), m.index))) {
        if (m.index === re.lastIndex) re.lastIndex++;
        continue;
      }
      const { count, window } = extractCountNear(combined, masked, m.index, m[0].length);
      // m[0] is what the row actually wrote - keep it, it is the whole point.
      hits.push({
        sku: sku.label, matched: m[0].replace(/\s+/g, " ").trim(),
        count,                                            // rules: unchanged
        chipCount: countWrittenBeside(masked, m.index, m[0].length), // display
        snippet: window, at: m.index, len: m[0].length,
      });
      if (m.index === re.lastIndex) re.lastIndex++;
    }
  }
  if (hits.length === 0) return null;
  const skuSet = [...new Set(hits.map((h) => h.sku))];
  const countsFound = hits.map((h) => h.count).filter((c): c is number => c !== null);
  const bestCount = countsFound.length ? Math.max(...countsFound) : null;
  const bestSnippetHit = hits.find((h) => h.count === bestCount && bestCount !== null) || hits[0];
  const status: LicensingResult["status"] = bestCount === null ? "review" : bestCount < qualifyThreshold ? "dq" : "qualified";
  // ONE CHIP PER PRODUCT, worded the way the row worded it.
  //
  // Two things had to be separated here. The engine's catalogue label is
  // the stable identity of a product; the row's text is what the customer
  // actually called it. The old badge showed the first label and hid the
  // rest. Showing every raw match instead just repeated one product back
  // in several phrasings, because a long note says "Copilot" five times
  // and several catalogue patterns match the same span.
  //
  // So: group by catalogue SKU, then within each group display the LONGEST
  // phrasing the row used - the most specific thing the customer wrote,
  // never a name invented for them - and the count belonging to that SKU
  // rather than the batch maximum.
  const byLabel = new Map<string, typeof hits>();
  for (const h of hits) {
    const g = byLabel.get(h.sku);
    if (g) g.push(h); else byLabel.set(h.sku, [h]);
  }
  const shown: LicensingHit[] = [...byLabel.values()]
    .map((group) => {
      const longest = group.reduce((a, b) => (b.len > a.len ? b : a));
      const counted = group.find((h) => h.chipCount !== null);
      return {
        sku: longest.sku,
        matched: longest.matched,
        // A count only if one was found beside THIS product. Never the
        // batch max: 867 real rows pinned another product's number here.
        count: counted ? counted.chipCount : null,
        at: Math.min(...group.map((h) => h.at)),
      };
    })
    .sort((a, b) => a.at - b.at);                // the order the row reads

  // Finally, drop a product whose wording is contained in another's. The
  // catalogue carries deliberate catch-alls ("Bare E3 / E5 mention",
  // "Microsoft Copilot") so a row that says ONLY "E3" still registers - but
  // when the row also wrote "Microsoft 365 E3", the bare one is the same
  // mention seen through a wider net, not a second product. Decided purely
  // on the customer's own text, so nothing is assumed about which SKU a
  // catch-all "really" meant.
  const specific = shown.filter((h) => !shown.some((o) =>
    o !== h && o.matched.length > h.matched.length
      && o.matched.toLowerCase().includes(h.matched.toLowerCase())));



  return {
    skus: skuSet, count: bestCount, snippet: bestSnippetHit.snippet, status,
    hits: specific.map(({ sku, matched, count }) => ({ sku, matched, count })),
  };
}

/* ------------------------------------------------------------------ */
/* Platform (Dynamics / Power BI / Fabric / Azure / Migration) engine   */
/* ------------------------------------------------------------------ */
const TENANT_SUPPORT_LABEL = "Tenant Support";
const MIGRATION_LABEL = "Migration / Modernization";
// Shared with TENANT_SUPPORT_LABEL's Strong Signal boost below — see
// GOOGLE_TO_MICROSOFT_RE/ONGOING_PARTNER_RE.
// Google -> Microsoft. Per Jack, a Google Workspace move is a top-priority
// pin. Measured 2026-10-13 against 23 realistic phrasings, the old pattern
// missed 11 of 16 real moves ("G-Suite" with a hyphen, Gmail -> Outlook,
// Google Drive -> SharePoint, "Google to M365", "moving off Google
// Workspace") and pinned 3 that were not moves to Microsoft (the reverse
// direction, and one done two years ago). Direction matters, so:
//   1. a Google product, then "to / onto / into …" a Microsoft destination
//      (a bare mention of both — "emailed from Gmail, asked about Outlook" —
//      is not a move);
//   2. a Microsoft product that REPLACES / is chosen INSTEAD OF / moves FROM Google;
//   3. a move verb pointed straight at Google ("migrate off Google",
//      "leaving Google", "moving from GSuite");
//   4. "Google to Microsoft/M365/O365/Office 365".
// A bare "Google" is never a source on its own — "found us on Google",
// Google Analytics and Google Ads are not a mailbox. A move already made
// is excluded separately (GOOGLE_MOVE_DONE_RE, googleMoveIn).
// Widened 2026-10-16 per Jack, "make sure no google migration leads slip
// through": "Google Workplace" (the common misnaming), "GWS", "G.Suite",
// Google Chat / Voice / email, and bare "Teams" as a destination ("Google
// Meet to Teams") all produced no row before.
const G_SRC = "(?:google\\s*work(?:space|place)s?|gws|g[\\s.-]?suite|google\\s*apps|gmail|google\\s*(?:mail|e-?mail|drive|docs|sheets|calendar|meet|chat|voice))";
const MS_DST = "(?:microsoft(?:\\s*365)?|office\\s*365|o365|m365|outlook|exchange(?:\\s*online)?|sharepoint|one\\s*drive|(?:ms\\s*|microsoft\\s*)?teams(?:\\s*phone)?)";
const GOOGLE_TO_MICROSOFT_SRC =
  `\\b${G_SRC}\\b.{0,120}?\\b(?:to|onto|into|towards?|over\\s*to|for|with)\\s*(?:the\\s*|a\\s*)?(?:\\w+\\s*){0,2}?${MS_DST}\\b` +
  `|\\b${MS_DST}\\b.{0,60}?\\b(?:replac\\w*|instead\\s*of|away\\s*from|off\\s*of|from)\\b.{0,20}?\\b${G_SRC}\\b` +
  `|\\b(?:migrat\\w*|mov(?:e|es|ed|ing)|switch\\w*|transition\\w*|leav\\w*|get(?:ting)?)\\s*(?:\\w+\\s*){0,2}?(?:off(?:\\s*of)?|from|away\\s*from)\\s*(?:of\\s*)?(?:google|${G_SRC})\\b` +
  `|\\bleav(?:e|es|ing)\\s*(?:google|${G_SRC})\\b` +
  `|\\bgoogle\\s*(?:to|->|→)\\s*(?:microsoft|m365|o365|office\\s*365)\\b` +
  // 5. Simply ON Google. Per Jack: "if a company is on google looking to
  //    move over thats a lead, if they are interested thats a lead, if
  //    theyre on google thats a lead." Google's business suite named
  //    outright, or "on / uses / runs" Gmail, Google mail or Drive. A bare
  //    "on Google" is not enough: "found us on Google" is a search. Not Google
  //    Ads, Analytics, Search, Maps, reviews or Cloud, and not an
  //    @gmail.com address (the lookbehind) — none of those is a mailbox
  //    platform the company runs on.
  `|(?<!@)\\b(?:google\\s*work(?:space|place)s?|gws|g[\\s.-]?suite|google\\s*apps\\s*(?:for\\s*(?:work|business))?|gmail\\s*for\\s*(?:business|work))\\b` +
  // Email hosted with Google, or Google named as the current platform:
  // "their email is hosted with Google", "Current platform: Google".
  `|\\b(?:hosted|hosts?)\\s+(?:with|on|by|through)\\s+google\\b|\\be-?mail\\s+(?:is\\s+)?(?:still\\s+)?(?:with|on|through|via)\\s+google\\b` +
  `|\\bcurrent(?:ly)?\\s*(?:e-?mail\\s*|mail\\s*)?(?:platform|provider|system|suite|environment)\\s*(?:is|:|-)\\s*google\\b` +
  // On Google in plain words: "currently on Google", "still using Google",
  // "Google for email", "Google as their productivity suite".
  `|\\b(?:currently|still|today|now)\\s+(?:on|using|uses|with|in)\\s+google\\b(?!\\s*(?:ads|analytics|search|maps|reviews?|cloud|my\\s*business|business\\s*profile))` +
  `|\\bgoogle\\s+(?:for|as)\\s+(?:their\\s+|our\\s+|the\\s+)?(?:e-?mail|mail|productivity|documents?|docs|files?|file\\s*storage|collaboration|calendar|office)\\b` +
  // Considering it: a comparison against Google, or Google vs Microsoft.
  `|\\bcompar\\w*\\s+(?:against|to|with|between)\\s+(?:their\\s+|the\\s+)?(?:current\\s+)?(?:google|${G_SRC})\\b` +
  `|\\b(?:google|${G_SRC})\\s*(?:vs\\.?|versus|or)\\s*${MS_DST}\\b|\\b${MS_DST}\\s*(?:vs\\.?|versus|or)\\s*(?:google|${G_SRC})\\b` +
  // Google Cloud -> Azure is a Google -> Microsoft move too. A bare GCP
  // mention ("multi-cloud, AWS and Google") is not; it needs direction.
  `|\\b(?:google\\s*cloud(?:\\s*platform)?|gcp)\\b.{0,80}?\\b(?:to|onto|into|over\\s*to)\\s*(?:the\\s*)?(?:microsoft\\s*)?azure\\b` +
  `|\\b(?:migrat\\w*|mov(?:e|es|ing)|switch\\w*|leav\\w*)\\s*(?:\\w+\\s*){0,2}?(?:off(?:\\s*of)?|from|away\\s*from)\\s*(?:google\\s*cloud(?:\\s*platform)?|gcp)\\b` +
  `|\\b(?:on|uses?|using|runs?|running)\\s+(?:gmail|google\\s*(?:mail|drive|email)|google\\s+for\\s+(?:their\\s+)?(?:e-?mail|mail))\\b(?!\\s*(?:ads|analytics|search|maps|reviews?|cloud|my\\s*business|business\\s*profile))`;
const ONGOING_PARTNER_SRC =
  "\\b(msp|managed\\s*(?:it\\s*)?services?|managed\\s*service\\s*providers?|co-?managed\\s*it|outsourced?\\s*it|it\\s*outsourcing|long[\\s-]?term\\s*(?:partner|relationship)|ongoing\\s*(?:it\\s*)?support|dedicated\\s*(?:it\\s*)?partner|trusted\\s*(?:it\\s*)?partner|strategic\\s*(?:it\\s*)?partner|extension\\s*of\\s*(?:our|their|my)\\s*team|third[\\s-]?party\\s*(?:support|help|it)|3rd[\\s-]?party\\s*(?:support|help|it)|committed\\s*(?:it\\s*)?relationship|(?:full|deep)\\s*(?:partner\\s*)?engagement|partner\\s*engagement)\\b";
// Security design/hardening work — hot per Jack's ask, part of the
// original "security measures" scope named when M365/Azure was merged.
// Microsoft workloads Wired CIO sells that had no platform-engine entry at
// all — they existed only as licensing SKUs, so without a seat count over
// the threshold they could never reach Strong Signal no matter how clear
// the intent ("Purview for compliance, bringing in a partner" sat in Needs
// Review). Spliced into Tenant Support's pattern below rather than given
// their own category, so they inherit exactly its tightened gating: a bare
// mention is still only Needs Review, and partner/CSP language, a real
// seat count, a Google->Microsoft move or security-design work is what
// promotes them.
const MS_WORKLOAD_SRC =
  "\\b(purview|sharepoint(?:\\s*online)?|onedrive(?:\\s*for\\s*business)?|exchange\\s*online|teams\\s*rooms?|teams\\s*phone|intune|endpoint\\s*manager|microsoft\\s*endpoint|windows\\s*365|cloud\\s*pc|azure\\s*virtual\\s*desktop|avd|virtual\\s*desktop|copilot|microsoft\\s*sentinel|defender\\s*for\\s*(?:business|office\\s*365|endpoint|cloud|identity)|m(?:icrosoft)?\\s*365\\s*[aeg][1-7]|o(?:ffice)?\\s*365\\s*[aeg][1-7]|gcc\\s*high|business\\s*(?:basic|standard|premium))\\b";

// Per Jack (11/6): "anything indicating msp or ongoing support" is a lead.
// Two phrasings the patterns above missed, found on a real-shaped row that
// produced no lead at all ("current IT provider is unresponsive and they
// want a new partner for ongoing Microsoft 365 support"): leaving or
// replacing the provider they have, and ongoing support for a named
// Microsoft product rather than "IT support". Tenant Support only.
const PROVIDER_SWITCH_SRC =
  "\\b(?:new|another|different|replacement|better)\\s+(?:(?:it|msp|managed\\s+services?|tech\\w*|support|microsoft)\\s+(?:provider|partner|company|vendor)|msp)\\b" +
  "|\\b(?:want\\w*|need\\w*|looking\\s+for|seek\\w*)\\s+(?:a\\s+)?(?:new|another|different)\\s+partner\\b" +
  "|\\b(?:switch\\w*|replac\\w*|leav\\w*|mov\\w*\\s+away\\s+from)\\s+(?:their\\s+|our\\s+|the\\s+)?(?:current\\s+)?(?:(?:it|msp|support)\\s+(?:providers?|partners?|vendors?|company)|msps?|it\\s+partners?)\\b" +
  "|\\b(?:current|existing)\\s+(?:it\\s+provider|it\\s+partner|msp|it\\s+support|support\\s+provider)\\s+(?:is|has\\s+been|was)\\s+(?:not\\s+)?(?:unresponsive|slow|poor|bad|not\\s+responsive|not\\s+meeting|lacking|letting)" +
  "|\\bongoing\\s+(?:microsoft\\s*365|m365|office\\s*365|o365|azure|technical|tech|cloud|tenant)\\s+support\\b";
export const PROVIDER_SWITCH_RE = new RegExp(PROVIDER_SWITCH_SRC, "i");

const SECURITY_DESIGN_SRC =
  "\\bsecurity\\s*(?:design|architecture|hardening|posture|assessment|audit|review)\\b|\\bharden(?:ing)?\\s*(?:our|their|my)?\\s*security\\b";

const PLATFORM_CATALOGUE: { label: string; pattern: RegExp }[] = [
  {
    label: "Dynamics 365",
    pattern:
      // Extended after a capture audit: the module names below were only
      // ever used for the seat-count RANKING (DYNAMICS_CRM_RE/
      // DYNAMICS_ERP_RE), never for matching — so a row that named only
      // "Field Service" or "Project Operations" produced no Dynamics hit
      // at all. Legacy product names (Navision/Great Plains/Axapta) are
      // what an older shop actually calls its ERP, and Power Platform is
      // the same implementation practice Jack sells Dynamics through.
      //
      // Per Jack, "dynamics filtering needs to be more specific … it is
      // loose": module names that are also everyday English — customer
      // service, field service, human resources, supply chain, customer
      // engagement — only count WITH a Dynamics prefix. "Our customer
      // service team" or "the supply chain team" is not a Dynamics lead. Product names that only mean the
      // product (Business Central, Finance and Operations, Customer
      // Insights, Project Operations, Dataverse, the legacy names) still
      // count on their own.
      /\b(dynamics\s*365|d\s*365|dyn\s*365|dynamics?\s*crm|dynamics\s*erp|dynamics\s*\(\s*bc|dynamics\s*ax|dynamics\s*nav|dynamics\s*gp|business\s*central|finance\s*(?:and|&)\s*operations|customer\s*insights?|project\s*operations|(?:microsoft\s*)?dynamics\s*(?:customer\s*(?:engagement|service)|field\s*service|human\s*resources|supply\s*chain(?:\s*management)?|sales)|erp|navision|great\s*plains|axapta|power\s*apps|power\s*automate|power\s*platform|power\s*pages|dataverse|common\s*data\s*service)\b/i,
  },
  {
    label: "Power BI",
    pattern:
      /\bpower\s*bi\b|\b(analytic(?:al|s)?\s*dashboards?|data\s*dashboards?|reporting\s*dashboards?|kpi\s*dashboards?|real-?time\s*dashboards?|business\s*intelligence|bi\s*(?:tool|platform|solution)|data\s*visuali[sz]ations?|data\s*viz|analytics\s*platform|leverage\w*\s*(?:our|their|my)?\s*data|make\s*sense\s*of\s*(?:our|their|the|my)?\s*data|data[\s-]?driven\s*decisions?|self-?service\s*(?:bi|reporting)|data\s*insights?)\b/i,
  },
  { label: "Microsoft Fabric", pattern: /\b(microsoft\s*fabric|onelake)\b/i },
  { label: "Azure", pattern: /\bazure\b/i },
  {
    label: MIGRATION_LABEL,
    pattern:
      /\b(data\s*migration|cloud\s*migration|legacy\s*system|migrating(?:\s*(?:off|from|to))?|moving\s*(?:off|away\s*from)|re-?platform(?:ing)?|lift\s*and\s*shift|moderniz\w+|on-?prem\s*to\s*cloud|mov(?:e|ing)\s+(?:[\w-]+\s+){1,6}?to\s+(?:the\s+)?cloud)\b/i,
  },
  {
    label: TENANT_SUPPORT_LABEL,
    pattern: new RegExp(
      `${GOOGLE_TO_MICROSOFT_SRC}|\\btenant\\s*(?:creation|setup|set\\s*up|provisioning|onboarding|migration|support)\\b|\\b(?:create|creating|set(?:ting)?\\s*up|stand(?:ing)?\\s*up|provision(?:ing)?)\\s*(?:a\\s*)?(?:new\\s*)?tenant\\b|\\bnew\\s*tenant\\b|${ONGOING_PARTNER_SRC}|${PROVIDER_SWITCH_SRC}|${SECURITY_DESIGN_SRC}|${MS_WORKLOAD_SRC}|\\bit\\s*support\\b|\\btechnical\\s*support\\b|\\bhelp\\s*desk\\b|\\bhelpdesk\\b|\\bsupport\\s*(?:contract|plan|request|team)\\b|\\bsupport\\s*ticket(?!\\s*(?:id|no|num|number|#|:))\\b|\\bneed(?:s|ing)?\\s*(?:it\\s*)?support\\b|\\blooking\\s*for\\s*(?:it\\s*)?support\\b`,
      "i"
    ),
  },
];
// Power BI/Microsoft Fabric/Azure now roll into "m365Tenant" ("M365 /
// Azure") alongside Tenant Support/Migration/Licensing — see the
// CategoryKey comment above and CLAUDE.md "Category merge". Nothing here
// still routes to "dataPlatform"; that key only survives for rendering
// data filed before this merge.
const PLATFORM_LABEL_TO_KEY: Record<string, CategoryKey> = {
  "Dynamics 365": "dynamics365",
  "Power BI": "m365Tenant",
  "Microsoft Fabric": "m365Tenant",
  Azure: "m365Tenant",
  [MIGRATION_LABEL]: "m365Tenant",
  [TENANT_SUPPORT_LABEL]: "m365Tenant",
};

// `\w+` required at least one letter AFTER the stem, so the bare verb
// never matched: "want a partner to implement." and "ready to deploy."
// both failed while "implementing"/"deploying" passed. `\w*` fixes it.
const TRIGGER_WORDS_RE =
  /\b(migrat\w*|implement\w*|replac\w*|upgrad\w*|evaluat\w*|rfp|roll\s*out|go[\s-]?live|deploy\w*|modern\w*|switch\w*|outgrow\w*|budget|timeline|planning\s*to|looking\s*to|looking\s*at|considering|this\s*year|next\s*quarter|q[1-4]\b)/i;
const LICENSE_COUNT_RE = /\b(?!1\s*(?:users?|seats?|licenses?|licences?|suers)\b)\d+\s*(?:users?|seats?|licenses?|licences?|suers)\b/i;
const GROWTH_OVERLOAD_RE =
  /\b(growing\s*(?:fast|rapidly|quickly)?|growth|scaling\s*(?:up|fast)?|too\s*much\s*on\s*(?:our|my|their)\s*plate|stretched\s*(?:too\s*)?thin|wearing\s*too\s*many\s*hats|understaffed|short[\s-]?staffed|overwhelmed|can'?t\s*keep\s*up|need(?:s|ing)?\s*(?:extra|additional|outside|external|more)\s*help|no\s*(?:internal\s*)?it\s*(?:staff|team|department)|don'?t\s*have\s*(?:an\s*)?it\s*(?:staff|team|department)|outgrow\w+)\b/i;
// M365 Tenant Strong Signal boost, per Jack's ask: an actual Google->
// Microsoft migration, or MSP/CSP/partner-being-brought-in language, is a
// real buying-intent signal on its own — unlike a bare "IT support"/"help
// desk" mention (still part of the category match above, just not
// promoted to Strong Signal by itself).
const GOOGLE_TO_MICROSOFT_RE = new RegExp(GOOGLE_TO_MICROSOFT_SRC, "i");
/** A Google move that already happened — "migrated from Google Workspace
 *  two years ago", "moved off Gmail last year", "already on Microsoft 365
 *  since leaving Google". Not a project to call about. */
const GOOGLE_MOVE_DONE_RE =
  /\b(?:migrated|moved|switched|transitioned|converted)\b[^.;]{0,100}\b(?:ago|last\s*year|previously|already|back\s*in|in\s*20\d\d|years?\s*back)\b|\balready\s*(?:on|migrated|moved|using)\b[^.;]{0,40}\b(?:microsoft|m365|o365|office\s*365)\b/i;
/** Still on Google — overrides the "already done" reading. "Already using
 *  Microsoft 365 for Teams but email still on Google Workspace" and "switched
 *  phone systems previously but still on Google Workspace" are live Google
 *  leads; the done-language there is about something else. */
const GOOGLE_STILL_ON_RE = new RegExp(
  `\\bstill\\s+(?:on|using|uses|use|in|with|running|hosted\\s+(?:on|with|by))\\s+(?:the\\s+)?(?:google|${G_SRC})\\b` +
  `|\\b(?:google|${G_SRC})\\b[^.;]{0,30}\\bstill\\b`, "i");

/**
 * A Dynamics user count written the way people actually write one. Per
 * Jack: "make sure dynamics leads always include the user count if there is
 * one noted." The shared count reader only knows users / seats / licenses /
 * employees, so "a 30-person sales team", "12 reps", "30 techs", "8 agents"
 * and "user count: 22" were dropped from the note. Dynamics-only and
 * display/ranking-only: it never feeds the licensing threshold.
 */
const DYN_HEADCOUNT_RE =
  /\b(\d{1,5})(?:\s*\+)?[\s-]*(?:person|people|reps?|sales\s*reps?|agents?|techs?|technicians?|consultants?|engineers?|workers?|members?|staff|employees|users?|named\s*users?|seats?|licen[cs]es?)\b|\b(?:(?:user|seat|licen[cs]e)\s*count\s*(?:is|of)?|users?|seats?|licen[cs]es?)\s*[:\-–]?\s*(\d{1,5})\b(?!\s*[-/.]\s*\d)/i;
/**
 * The CRM's one-line form entry: "Service Industry - D365 Sales - 50",
 * "service - dynamics 365 - Transformational Health Network - 5". The
 * number closing a short line like that IS the user count — it is the
 * form's quantity field — but it carries no unit word, so every other
 * reader missed it. Short lines only (a long note ending in a number is a
 * date, a ticket or a phone), and the line must name a Dynamics product.
 */
export function formLineCount(notes: string): number | null {
  const t = String(notes || "").replace(/\s+/g, " ").trim();
  if (!t || t.length > 140) return null;
  const m = /[-–:,]\s*(\d{1,5})\s*(?:users?|seats?|licen[cs]es?)?\s*\.?$/i.exec(t);
  if (!m) return null;
  const n = Number(m[1]);
  if (!n || (n >= 1900 && n <= 2100)) return null;
  return n;
}
export function dynamicsHeadcountIn(text: string): number | null {
  // Read off the masked text, so "Microsoft 365 users" is never 365 users
  // (it was, on 9 rows of Jack's Sep/Oct Strong Signal export, 11/6).
  const m = DYN_HEADCOUNT_RE.exec(maskAll(text));
  if (!m) return null;
  const n = Number(m[1] ?? m[2]);
  // A year is never a headcount.
  if (!n || (n >= 1900 && n <= 2100)) return null;
  return n;
}

/** Going the OTHER way — Microsoft onto Google. Not a lead for us. */
const GOOGLE_REVERSE_RE = new RegExp(
  `\\b${MS_DST}\\b.{0,60}?\\b(?:to|onto|into|over\\s*to)\\s*(?:the\\s*)?${G_SRC}\\b` +
  `|\\b(?:mov\\w*|switch\\w*|migrat\\w*|transition\\w*)\\s*(?:over\\s*)?(?:to|onto)\\s*${G_SRC}\\b`, "i");
/** A Google lead: on Google Workspace, interested in leaving it, or moving
 *  to Microsoft — and not a move already made or one going the other way. */
export function googleMoveIn(text: string): boolean {
  // Per Jack: "if it indicates at all they are on google or considering a
  // migration at all tag it" — so staying on Google by choice still tags
  // (they ARE on Google). Only a move already made, or one going the other
  // way, is excluded.
  if (!GOOGLE_TO_MICROSOFT_RE.test(text) || GOOGLE_REVERSE_RE.test(text)) return false;
  return !GOOGLE_MOVE_DONE_RE.test(text) || GOOGLE_STILL_ON_RE.test(text);
}
export const ONGOING_PARTNER_RE = new RegExp(ONGOING_PARTNER_SRC, "i");
// Security design/hardening work is also a Strong Signal boost, same
// footing as the Google->Microsoft/ongoing-partner language above.
const SECURITY_DESIGN_RE = new RegExp(SECURITY_DESIGN_SRC, "i");
// Power BI/Azure qualification, tightened per Jack's rules audit: a bare
// product mention no longer counts on its own for either bucket — see
// CLAUDE.md "Power BI / Azure — tightened qualification".
// Power BI only counts when there's language about actually bringing in a
// partner/vendor/consultant/reseller/CSP for it — generic "we want better
// dashboards" text alone no longer qualifies.
// This gate decides whether Power BI, Azure, Fabric and Migration count as
// a hit at all, and it promotes Tenant Support and Dynamics - so anything
// it misses is a lead that never surfaces.
//
// It used to require the noun IMMEDIATELY after the verb
// ("need\s*(?:a\s*)?partner"), which meant the two most natural phrasings
// both failed: "need a MICROSOFT partner" (a word in between) and "WANT a
// partner" ("want" was not a listed verb at all). The verb and the noun
// are now matched separately with a short gap allowed between them, plus
// the standalone forms that carry the same meaning without a verb.
const PARTNER_VERB_SRC =
  "(?:look(?:ing)?\\s*(?:for|at|into)|search(?:ing)?\\s*for|bring(?:ing)?\\s*(?:in|on)|need(?:s|ing)?|want(?:s|ing)?|seek(?:s|ing)?|hir(?:e|ing)|engag(?:e|ing)|onboard(?:ing)?|evaluat(?:e|ing)|consider(?:ing)?|work(?:ing)?\\s*with|partner(?:ing)?\\s*with|select(?:ing)?|choos(?:e|ing)|switch(?:ing)?\\s*to|mov(?:e|ing)\\s*to)";
const PARTNER_NOUN_SRC =
  "(?:implementation\\s*partner|managed\\s*service\\s*provider|systems?\\s*integrator|solution\\s*provider|partner|vendor|consultant|consultancy|consulting\\s*firm|reseller|integrator|msp|csp)";
export const PARTNER_ENGAGEMENT_RE = new RegExp(
  [
    // verb ... noun, with up to three words of slack between them
    "\\b" + PARTNER_VERB_SRC + "\\b(?:\\s+[\\w'-]+){0,3}?\\s+\\b" + PARTNER_NOUN_SRC + "\\b",
    // standalone phrasings that mean the same thing without a verb
    "\\b(?:with|through|via|using)\\s+(?:a\\s+|an\\s+|our\\s+|their\\s+|the\\s+)?(?:new\\s+|outside\\s+|external\\s+|microsoft\\s+)?" + PARTNER_NOUN_SRC + "\\b",
    "\\bpartner[\\s-]led\\b",
    "\\boutsourc\\w*",
    "\\bcsp\\b",
    "\\bcloud\\s*solution\\s*provider\\b",
  ].join("|"),
  "i"
);

/**
 * A CONFIRMED ask for a partner - the only thing that earns the
 * "Wants a partner" top-priority badge.
 *
 * Per Jack: "dont make assumptions with the detected tag wants a partner
 * only put that if it is confirmed." He was right, and by a mile. The badge
 * ran on `ONGOING_PARTNER_RE || PARTNER_ENGAGEMENT_RE` - both of which are
 * QUALIFICATION GATES, built to answer "is a partner anywhere in this
 * story", never "did this customer ask for one". Measured over 7,876 real
 * seller-written notes: that fired on 3,839 of them (49%), of which only
 * ~511 (13%) contained an actual ask. The rest were Microsoft's own CRM
 * template language (1,242), accounts that ALREADY have a partner (352),
 * and bare mentions (1,734).
 *
 * The CSP engine reached the same three-part shape for the same reason,
 * and this is deliberately its own copy rather than a shared import: the
 * three engines must never import each other (the `isolation` suite
 * asserts it), so each can be tuned without silently changing the others.
 *
 * SCOPE: this changes the BADGE and the pin order, nothing else.
 * ONGOING_PARTNER_RE and PARTNER_ENGAGEMENT_RE keep their existing jobs
 * untouched - promoting M365/Azure to Strong Signal, and gating Power BI /
 * Migration / Fabric. No lead changes tier, category or download file.
 */
/** The nouns that can earn the badge. Deliberately NOT PARTNER_NOUN_SRC:
 *  that list is a qualification gate and includes bare "csp", "provider"
 *  and "vendor", all far too overloaded to signal an ask. In a CSP export
 *  "CSP" is the BILLING PROGRAMME, so "want them to go CSP" and "switching
 *  to CSP" are programme moves, not somebody shopping. A genuine "looking
 *  for a CSP partner" still matches here, on "partner". */
const PARTNER_ASK_NOUN_SRC =
  "(?:implementation\\s*partner|managed\\s*service\\s*provider|systems?\\s*integrator"
  + "|solution\\s*provider|partner|reseller|consultant|consultancy|consulting\\s*firm|integrator|msp)";

const PARTNER_ASK_RE = new RegExp(
  [
    // A shopping verb reaching a partner noun, up to three words apart.
    // The verb list is deliberately SHORT. Measuring the first draft over
    // 7,876 real notes showed the permissive verbs were all pulling in
    // Microsoft's internal workflow language rather than customer intent:
    //   need/needs (200)  - "Need" is a BANT and hygiene FIELD LABEL in
    //                       these exports ("Validated ... Sales Stage,
    //                       Need, Source"), not somebody needing anything
    //   evaluating (112)  - nearly always evaluating a PROJECT, with a
    //                       partner word elsewhere in the note
    //   engage/-ing (100) - the seller's own action: "DAS to engage with
    //                       the partner", "Re-engaged partner to confirm
    //                       opportunity status"
    //   requested (35)    - "CLM requested to follow up", internal
    // None of those is a customer asking for a partner, so none of them
    // is here. Only verbs that mean somebody is shopping survive.
    "\\b(?:look(?:ing|s)?\\s+for|search(?:ing)?\\s+for|shopping\\s+for|in\\s+the\\s+market\\s+for"
      + "|want(?:s|ing)?|seek(?:s|ing)?|bring(?:ing)?\\s+(?:in|on)|hir(?:e|ing)"
      + "|switch(?:ing)?\\s+to|open\\s+to)\\b"
      + "(?:\\s+[\\w'-]+){0,3}?\\s+\\b" + PARTNER_ASK_NOUN_SRC + "\\b",
    // "need a CSP", "want an MSP" - a shopping verb, an ARTICLE, and the
    // noun directly after it. The article and the adjacency are what make
    // this safe: "need" was pulled from the verb list above because it is
    // a BANT/hygiene FIELD LABEL in these exports, but "Sales Stage, Need,
    // Source and Partner" and "Need: Copilot ... Partner: SIS LLC" both
    // lack an article and are far from the noun, so neither matches here.
    // Bare "csp" is allowed ONLY in this shape, for the same reason -
    // "want them to go CSP" and "switching to CSP" have no article.
    "\\b(?:need(?:s|ing)?|want(?:s|ing)?|look(?:ing|s)?\\s+for|seek(?:s|ing)?)\\s+(?:a|an)\\s+(?:new\\s+)?"
      + "(?:csp|msp|partner|reseller|consultant|consultancy|integrator)\\b",
  ].join("|"),
  "i",
);

/**
 * Leaving, or never had one. These are asks with no verb needed - and they
 * get their own pattern because each one NAMES the incumbent by nature
 * ("unhappy with their current reseller"), so running them through the
 * incumbency guard below would reject the very phrasings that prove intent.
 * Caught live: "Unhappy with their current reseller, switching partners"
 * scored null on the first draft.
 */
const PARTNER_LEAVING_RE =
  /\bno\s+partner\s+(?:yet|identified|selected|in\s+place|assigned)\b|\bunhappy\s+with\s+(?:their\s+|our\s+)?(?:current\s+)?(?:partner|reseller|provider|msp)\b|\bswitch(?:ing)?\s+(?:partners?|resellers?|msps?)\b/i;

const PARTNER_DESIRE_RE =
  /\b(?:want(?:s|ed|ing)?|would\s+like|'d\s+like|prefer(?:s|red|ring)?|open|interested|look(?:s|ing)?|plan(?:s|ning)?|hop(?:e|es|ing))\s+(?:to|in)\s+(?:work(?:ing)?\s+with|partner(?:ing)?\s+with|engag(?:e|ing)\s+with|bring(?:ing)?\s+(?:in|on))\s+(?:a|an)\s+(?:new\s+|local\s+|microsoft\s+|certified\s+|trusted\s+)?(?:partner|msp|csp|reseller|consultant|consultancy|integrator|it\s+provider|managed\s+service\s+provider)\b/i;

/** The seller's OWN partner activity, not the customer's ask. Measured:
 *  21 of the first draft's 605 survivors were Microsoft staff working
 *  their own partner - "DAS to engage with the partner", "Re-engaged
 *  partner to confirm opportunity status", "To validate with the partner",
 *  "Partner has been informed about this deal". */
const PARTNER_SELLER_ACTIVITY_RE =
  /\b(?:re-?engag\w*|engag\w*|validat\w*|confirm\w*|align\w*|updat\w*|check\w*|follow(?:ed|ing)?\s*up)\s+(?:\w+\s+){0,2}with\s+(?:the|our|their)\s+(?:partner|reseller|msp|csp)\b|\bre-?engaged?\s+(?:the\s+)?partner\b|\bpartner\s+(?:has\s+been\s+)?informed\b|\bpartner\s+engaging\s+with\b|\b(?:das|clm|poe)\b[^.]{0,40}\bpartner\b/i;

/** Microsoft's own CRM form and workflow language. A partner word inside
 *  this context is a field label, not a customer asking for anything. */
const PARTNER_TEMPLATE_RE =
  /(?:partner\s*:\s*(?:not\s+)?discovered|partner\s+not\s+discovered|recommend\s+initiating\s+partner\s+discovery|partner\s+recommendation|partner\s+referral|partner\s+poc|partner\s+summary|partner\s+contact\s*:|solution\s+(?:area|play)|opportunity\s+insights|orchestration\s+note|task\s+subject)/i;

/** They already HAVE one. Per Jack's own earlier flag on this same badge:
 *  "Working with a vendor already on the ERP side" was being pinned as a
 *  partner-seeker. Having a partner is the opposite of wanting one. */
const PARTNER_INCUMBENT_RE =
  /\b(?:current|existing|incumbent|already|their|our)\s+(?:[\w'-]+\s+){0,2}(?:partner|reseller|msp|csp|provider|vendor)\b|\b(?:work(?:s|ing)?|partnered)\s+with\s+(?:a\s+|an\s+|the\s+|their\s+|our\s+)?(?:current\s+|existing\s+)?(?:partner|reseller|msp|csp|provider|vendor)\b|\bpartner\s+of\s+record\b/i;

/** "not looking for a partner" is not "looking for a partner". */
const PARTNER_NEGATION_RE =
  /\b(?:do(?:es)?\s+n[o']t|did\s+n[o']t|not\s+seeking|not\s+looking|no\s+longer|never|without\s+a)\s+(?:[\w'-]+\s+){0,3}(?:want|need|seek|require|involv|partner|reseller|msp)/i;

/** How far either side of the ask to read for context. 110 characters,
 *  matching the CSP engine: wide enough to catch the label a form value
 *  hangs off, narrow enough not to reach an unrelated sentence. */
const PARTNER_CONTEXT_CHARS = 110;

/**
 * Did this customer actually ask for a partner? One named function rather
 * than an inline test, because it is the single question the badge turns
 * on and it has to be readable.
 */
export function partnerAskConfirmed(text: string): boolean {
  return partnerAskMatch(text) !== null;
}

/** The exact phrase that earned the badge, or null. Separate from the
 *  boolean so a "why is this tagged?" answer is always available - and so
 *  the suite can assert on WHAT matched rather than only that something
 *  did, which is how the first draft's over-fire hid. */
export function partnerAskMatch(text: string): string | null {
  const t = String(text ?? "");
  // Leaving-the-incumbent forms first, and WITHOUT the incumbency guard -
  // naming the current partner is what makes them an ask.
  const leaving = PARTNER_LEAVING_RE.exec(t);
  if (leaving && !blockedNearby(t, leaving, false)) return leaving[0];
  // "want to work with a partner", "would like to partner with an MSP" —
  // a desire verb and an ARTICLE before the noun. Per Jack: "make it known
  // in the notes if they want to work with a partner". Checked without the
  // incumbency guard, which reads "work with a partner" as already having
  // one; the article ("a"/"an", not "their"/"the") is what marks it new.
  const desire = PARTNER_DESIRE_RE.exec(t);
  if (desire && !blockedNearby(t, desire, false)) return desire[0];
  const m = PARTNER_ASK_RE.exec(t);
  if (!m) return null;
  return blockedNearby(t, m, true) ? null : m[0];
}

/** Is the context around a match something that cancels it? Template
 *  language, the seller's own partner activity and negation always cancel;
 *  incumbency only for the verb+noun form (see PARTNER_LEAVING_RE). */
function blockedNearby(t: string, m: RegExpExecArray, checkIncumbent: boolean): boolean {
  const around = t.slice(
    Math.max(0, m.index - PARTNER_CONTEXT_CHARS),
    Math.min(t.length, m.index + m[0].length + PARTNER_CONTEXT_CHARS),
  );
  return PARTNER_TEMPLATE_RE.test(around)
    || PARTNER_SELLER_ACTIVITY_RE.test(around)
    || PARTNER_NEGATION_RE.test(around)
    || (checkIncumbent && PARTNER_INCUMBENT_RE.test(around));
}

// Azure Document Intelligence and full custom-app builds are hot per
// Jack's ask — shared sub-patterns so Azure's own gate and Fabric's project
// gate below both recognize them the same way.
const DOCUMENT_INTELLIGENCE_RE = /\bdocument\s*intelligence\b/i;
const APP_BUILD_RE =
  /\b(?:build(?:ing)?|develop(?:ing)?|creat(?:e|ing))\s*(?:an?\s*)?(?:app|application|custom\s*app|custom\s*application|custom\s*solution)\b|\bapp\s*development\b|\bfull\s*(?:app|application)\s*build\b/i;
// Azure now qualifies on: on-prem-to-cloud migration (AZURE_MIGRATION_
// OVERRIDE_RE below), Azure billing/cost language, looking for a partner/
// CSP to route that billing through, Azure Document Intelligence, or a
// full custom-app build on Azure — all hot per Jack's ask. Generic
// "usage/VMs/adoption" scale language still doesn't qualify by itself.
const AZURE_BILLING_RE =
  /\b(azure\s*(?:billing|invoic\w*|cost\s*management|spend|bill)|billing\s*(?:for|on|through|via)\s*azure|route\s*(?:our|their|my)?\s*(?:azure\s*)?billing|billing\s*(?:to\s*)?(?:go|run)\s*through)\b/i;
// Microsoft Fabric, per Jack's ask: a bare "Microsoft Fabric"/"OneLake"
// mention no longer counts on its own — it only qualifies when it ties
// into a larger project: an Azure tie-in, custom app/solution development,
// or (Azure) Document Intelligence specifically.
const FABRIC_PROJECT_RE = new RegExp(`\\bazure\\b|${DOCUMENT_INTELLIGENCE_RE.source}|${APP_BUILD_RE.source}`, "i");
/**
 * Microsoft's own PROPENSITY SCORECARD, which is a model's guess, not
 * anything a customer said.
 *
 * Per Jack, looking at real Strong Signal rows: "these are bad leads not
 * strong signals." Measured on his 13,106-row export, 2,912 of 3,408
 * Strong Signal rows (85%) qualified off text in this shape, and 482 of
 * those carried a verdict that explicitly says the lead is COLD —
 * "D365 Sales Pro: Nurture (Low Fit)", "Very Low Prioritization Index".
 * We were calling a lead hot on the strength of a scorecard saying it is
 * not.
 *
 * The model's own ladder is Act Now > Evaluate > Nurture > Educate. Only
 * the top rung is treated as a real buying signal; the rest qualifies the
 * row but can never make it High priority, and the cold rungs do not
 * qualify it at all.
 */
const PROPENSITY_SCORECARD_RE =
  /\bprioritization\s+index\b|\b(?:act\s+now|evaluate|nurture|educate)\b\s*\(|\((?:high|medium|low|very\s+low|unknown)\s+fit\)?/i;
/**
 * The scorecard lists MANY products in ONE blob, each with its own
 * verdict:
 *
 *   … - M365: Evaluate (Medium Fit; Low Prioritization Index)
 *       - D365 BC: Act Now (High Fit; Very Low Prioritization Index)
 *       - D365 F&O: Unknown (Unknown Fit; Unknown Prioritization Index)
 *
 * so "is there an Act Now anywhere near this match" is almost always yes.
 * Measured: that read qualified 634 rows off a verdict belonging to a
 * DIFFERENT product than the one that matched. The only verdict that
 * counts is the one written directly after the product that matched —
 * which is what this reads.
 *
 * Returns null when the match is not a scorecard entry at all.
 */
/**
 * Microsoft's own CAMPAIGN IDENTIFIER, e.g.
 *
 *   Opportunity Generated US~US~FY25~CMP~Modernize Accounting/ERP Systems
 *   with D365 Bus Central - VDS~SRAIM521867_22  US ALLIANCE PAPER
 *
 * "Modernize Accounting/ERP Systems with D365 Bus Central" is the name of a
 * marketing play Microsoft ran. It is not a customer asking for Business
 * Central, and it matched Dynamics on "D365 Bus Central" and "ERP".
 *
 * This has to be POSITIONAL, not a row-level test, and the measurement is
 * the reason: "Opportunity Generated" appears on 11,770 of 13,106 rows in
 * the real SMC export — it is a CRM row-type label, and one such row reads
 * "Opportunity Generated … Budget: $1000 Authority: Richard Folkedahl
 * Need: Copilot", which is real BANT content. Disqualifying the row would
 * have suppressed 90% of the file. Only a product named INSIDE the campaign
 * string is discounted; the same product named anywhere else in the row
 * still counts.
 *
 * The span runs from the `~CMP~` marker to the `VDS~SR…` source code that
 * closes it (or to the end of the sentence, whichever comes first).
 */
function insideCampaignCode(text: string, matchIndex: number): boolean {
  const before = text.slice(Math.max(0, matchIndex - CAMPAIGN_REACH), matchIndex);
  const cmp = before.lastIndexOf("~CMP~");
  if (cmp < 0) return false;
  const since = before.slice(cmp);
  // Passing the source code, or a sentence end, means the campaign string
  // already closed and this match is ordinary row text.
  return !/VDS~SR/i.test(since) && !/[.!?]\s/.test(since);
}

/* --- THE SELLER'S OWN PLANNING LANGUAGE ------------------------------- *
 * Per Jack, 2026-12-17, on a real Microsoft booking row: "that lead should
 * be m365 not dynamics". The row's Description says the customer is
 * interested in M365 security (Defender, Intune, Entra ID, E1/E3) and it
 * filed as Dynamics 365, because further down a rep had written:
 *
 *   "Additional opportunities to explore include Power Automate Premium,
 *    Business Central Essentials, Power BI Pro, Windows Core, ..."
 *
 * That is a rep's upsell wish-list, not the customer naming a product —
 * the same mistake as reading a campaign name or a propensity scorecard
 * verdict as intent, and it is handled the same way: the match is still
 * kept so the row stays visible, it simply cannot speak for the customer.
 *
 * The same row's "Next steps include ... reviewing 2027 projects and
 * renewals" was being read as the customer's REASON ("a renewal is coming
 * up"). Also ours, also not a reason they gave.
 *
 * Deliberately narrow: these are whole phrases that only introduce a
 * seller's own list. "opportunities" or "next" alone would eat real prose.
 */
const SELLER_LIST_OPENER_RE =
  /\b(?:additional|other|further|potential|upsell|cross[\s-]?sell)\s+opportunit\w*(?:\s+to\s+explore)?\b|\bopportunities\s+to\s+explore\b|\bnext\s+steps?\s+(?:include|are|:)|\baction\s+items?\s*:|\bwe\s+(?:could|can)\s+also\s+(?:offer|explore|pitch|position)\b|\balso\s+worth\s+exploring\b/i;
/** How far back a seller-list opener can sit and still own this match. */
const SELLER_LIST_REACH = 320;

/**
 * Is this match inside a seller's own list rather than the customer's
 * words? True when a list opener sits behind it with no sentence end in
 * between — the same span test insideCampaignCode uses.
 */
function insideSellerList(text: string, matchIndex: number): boolean {
  const before = text.slice(Math.max(0, matchIndex - SELLER_LIST_REACH), matchIndex);
  const g = new RegExp(SELLER_LIST_OPENER_RE.source, "gi");
  let last = -1;
  for (const m of before.matchAll(g)) last = m.index + m[0].length;
  if (last < 0) return false;
  // A sentence ended after the opener, so the list already closed and this
  // match is ordinary row text again.
  return !/[.!?]\s/.test(before.slice(last));
}

/**
 * The row with the seller's own planning sentences removed. Used where a
 * clause is derived from the text as a whole and so has no match index to
 * test — the WHY, above all.
 */
export function stripSellerPlan(text: string): string {
  const t = String(text || "");
  if (!SELLER_LIST_OPENER_RE.test(t)) return t;
  const out: string[] = [];
  // Split on sentence ends, keeping them, then drop any sentence a list
  // opener starts. A list that runs over several sentences keeps only its
  // first dropped — which is the one naming the products.
  for (const s of t.split(/(?<=[.!?])\s+/)) {
    if (!SELLER_LIST_OPENER_RE.test(s)) out.push(s);
  }
  return out.join(" ").trim();
}

function propensityVerdictAfter(text: string, matchEnd: number): { hot: boolean } | null {
  const m =
    /^[\w\s/&.+-]{0,25}:\s*(act\s+now|evaluate|nurture|educate|unknown)\s*\(\s*(high|medium|low|very\s+low|unknown)\s+fit/i
      .exec(text.slice(matchEnd, matchEnd + 90));
  if (!m) return null;
  return { hot: /act\s+now/i.test(m[1]) && /^high$/i.test(m[2].trim()) };
}
const DYNAMICS_SPECIFIC_INSTANCE_RE =
  /\b(business\s*central|finance\s*(?:and|&)\s*operations|customer\s*engagement|customer\s*insights|contact\s*center|supply\s*chain(?:\s*management)?|dynamics\s*crm|dynamics\s*ax|dynamics\s*nav|dynamics\s*gp|dynamics\s*365\s*sales|dynamics\s*365\s*field\s*service|dynamics\s*365\s*project\s*operations|dynamics\s*365\s*customer\s*service|dynamics\s*365\s*marketing|dynamics\s*365\s*human\s*resources)\b/i;
// Dynamics 365 leads rank in three blocks (see CLAUDE.md "Dynamics 365
// module-type ranking"): Business Central/ERP first, Sales/CRM next, then
// everything else (a bare "Dynamics 365"/"D365" mention with no specific
// module named) — seat count still breaks ties within each block.
const DYNAMICS_ERP_RE = /\b(business\s*central|finance\s*(?:and|&)\s*operations|supply\s*chain(?:\s*management)?|dynamics\s*ax|dynamics\s*nav|dynamics\s*gp|erp)\b/i;
const DYNAMICS_CRM_RE =
  /\b(dynamics\s*365\s*sales|dynamics\s*crm|customer\s*engagement|customer\s*insights|contact\s*center|dynamics\s*365\s*customer\s*service|dynamics\s*365\s*marketing|dynamics\s*365\s*field\s*service|dynamics\s*365\s*project\s*operations|dynamics\s*365\s*human\s*resources|crm)\b/i;
const DYNAMICS_ESTIMATED_COUNT_RE =
  /\b(?:estimated|approx(?:imately)?|roughly|about|around|a\s*handful\s*of|a\s*few|several|dozens?\s*of|hundreds?\s*of)\b.{0,25}\b(?:users?|seats?|licenses?|licences?|suers|employees?|people|staff)\b/i;
const DYNAMICS_MULTI_MODULE_RE = /\berp\b.{0,30}\bcrm\b|\bcrm\b.{0,30}\berp\b/i;
// Business Central / ERP tab trigger — per Jack, exactly three keywords:
// "Business Central," "ERP," "erp" (the last two are just case variants,
// already covered by the /i flag). Deliberately narrower than
// DYNAMICS_ERP_RE's whole ERP tier — a lead that only says "Finance and
// Operations" or "Supply Chain Management" with no "Business Central" or
// bare "ERP" wording doesn't trigger this tab, even though it shares the
// same module-tier ranking block. Drives the Scanner's separate Business
// Central / ERP tab within the Dynamics 365 category (see CLAUDE.md
// "Business Central view"), same pattern as isGoogleToMicrosoft within
// M365/Azure — this is one of a growing set of these keyword-triggered
// sub-filters, meant to make filed leads easier to slice once stored.
const BUSINESS_CENTRAL_RE = /\b(business\s*central|erp|d\s*365\s*bc|dynamics\s*(?:365\s*)?\(?\s*bc)\b/i;
// Sales / CRM tab trigger — same pattern, exactly three keywords per
// Jack: "Sales," "CRM," "crm" (the last two just case variants). Also
// narrower than the full DYNAMICS_CRM_RE tier (which also covers Customer
// Engagement/Insights/Contact Center/Field Service/Marketing/Project
// Operations/Human Resources) — a lead that only says "Customer
// Engagement" with no bare "Sales" or "CRM" wording doesn't trigger this
// tab, even though it shares the same module-tier ranking block.
//
// Tightened per Jack: "for sales it should have a note about a sales
// platform — Microsoft Dynamics Sales or Customer Insights — not Field
// Service, F&O or BC." A bare "sales" matched any sales team, sales stage
// or sales/distribution line, which is what made this tab loose. Now it
// takes a SALES PLATFORM: Dynamics 365 Sales (Pro / Enterprise / Premium),
// Sales Hub, Dynamics CRM or a CRM, or Customer Insights.
const SALES_CRM_RE =
  /\b(?:(?:microsoft\s*)?(?:dynamics(?:\s*365)?|d\s*365)\s*(?:for\s*)?sales(?:\s*(?:pro(?:fessional)?|enterprise|premium|hub))?|sales\s*(?:pro(?:fessional)?|hub)|dynamics?\s*crm|crm|customer\s*insights?)\b/i;
/** Everything else tab, per Jack: Finance and Operations and supply chain.
 *  Dynamics 365 Finance is the F&O app. (Field Service goes to Sales / CRM /
 *  Customer Service — "just not if its tied to" F&O or supply chain, which
 *  this already catches.) */
const DYNAMICS_OTHER_TAB_RE =
  /\b(?:finance\s*(?:and|&)\s*operations|f\s*&\s*o|fno|fin\s*ops|(?:dynamics\s*(?:365\s*)?|d\s*365\s*)finance|supply\s*chain|(?:d|dynamics\s*)365\s*scm)\b/i;
/** The customer-facing apps beside Sales: they go to Sales / CRM / Customer
 *  Service, per Jack ("customer service should be with sales / crm"). */
const FRONT_OFFICE_RE = /\b(?:customer\s*(?:service|engagement|insights?)|contact\s*center|field\s*service|(?:dynamics\s*(?:365\s*)?|d\s*365\s*)marketing)\b/i;
/** Finance and Operations in any wording (F&O, F and O, FnO, Fin Ops,
 *  Finance & Ops, D365 Finance, Finance and Supply Chain): per Jack,
 *  "anything to do with fno is anything else", so it wins over everything. */
const DYNAMICS_FNO_TAB_RE =
  /\b(?:finance\s*(?:and|&)\s*(?:operations|ops|supply\s*chain)|f\s*(?:&|and)\s*o|fno|fin\s*&?\s*ops|(?:dynamics\s*(?:365\s*)?|d\s*365\s*)finance)\b/i;
/** Back-office Dynamics that is a BC / ERP conversation, per Jack ("Project
 *  Operations … should be with bc erp"): Project Operations, HR, Commerce,
 *  the legacy ERPs, and Power Platform build work. */
const DYNAMICS_BACK_OFFICE_RE =
  /\b(?:project\s*operations|human\s*resources|(?:dynamics\s*(?:365\s*)?|d\s*365\s*)commerce|dynamics\s*(?:gp|nav|ax|sl)|navision|great\s*plains|axapta)\b/i;
/** Power Platform wording (Power Apps, Power Automate, Power Pages, Power
 *  Platform, Dataverse). Per Jack (2026-11-22) it is its own product line
 *  unless the note also names Dynamics, and its own Dynamics view tab when
 *  it does. Power BI is not part of it (that stays M365 / Azure). */
export const POWER_PLATFORM_RE =
  /\b(?:power\s*(?:apps|automate|platform|pages)|powerapps|dataverse|common\s*data\s*service)\b/i;
/** The note names Dynamics itself (or a Dynamics product): such a Power
 *  Platform row stays in Dynamics 365. */
const DYNAMICS_NAMED_RE =
  /\bdynamics?\b|\bd\s*365\b|\bdyn\s*365\b|\bbusiness\s*central\b|\bfinance\s*(?:and|&)\s*operations\b|\bnavision\b|\bgreat\s*plains\b|\baxapta\b/i;
/**
 * Microsoft's propensity scorecard lists every product with the model's
 * verdict ("D365 F&O: Unknown (Unknown Fit; …)", "Has D365: No"). None of it
 * is the customer talking, and it names F&O, BC and Sales Pro on nearly every
 * row that carries one — so reading it for the View tabs blocked every real
 * BC lead with a scorecard (F&O "wins") and every Sales lead too. The tab
 * tests read the row with the scorecard taken out.
 */
const SCORECARD_ENTRY_RE =
  /[\w\s/&.+-]{0,30}:\s*(?:act\s+now|evaluate|nurture|educate|unknown)\s*\([^)]{0,80}\)|\bhas\s+[\w\s]{1,12}:\s*(?:yes|no)\b/gi;
export function stripScorecard(text: string): string {
  return text.replace(SCORECARD_ENTRY_RE, " ");
}
/**
 * What a Dynamics lead is looking for, said in plain words rather than by
 * product name: a sales platform / CRM, accounting / ERP, project
 * management, or customer insights. Lets a Product Area code count when
 * the notes describe the need without naming Dynamics.
 */
const PLATFORM_SALES_RE =
  /\b(?:crm|sales\s*(?:platform|system|tool|software|pipeline|process|team\s*(?:tool|system))|pipeline\s*(?:management|tracking)|track(?:ing)?\s*(?:leads|deals|opportunities|customers)|contact\s*management|customer\s*relationship|salesforce|hubspot|zoho)\b/i;
const PLATFORM_ACCOUNTING_RE =
  /\b(?:erp|accounting\s*(?:system|software|platform|package|tool)?|financials?\s*(?:system|software|platform)|general\s*ledger|bookkeeping|accounts\s*(?:payable|receivable)|inventory\s*(?:management|system)|order\s*management|quickbooks|netsuite|sage|xero|great\s*plains|business\s*central)\b/i;
const PLATFORM_PROJECT_RE =
  /\b(?:project\s*(?:management|accounting|tracking|operations)|resource\s*(?:planning|scheduling|management)|time\s*(?:and|&)\s*expense|professional\s*services\s*automation|psa\b)/i;
const PLATFORM_INSIGHTS_RE =
  /\b(?:customer\s*(?:insights?|data\s*platform|journeys?|360)|marketing\s*automation|customer\s*segmentation|unified\s*customer\s*(?:view|profile))\b/i;
/** The notes back a Dynamics code: they say Dynamics, or describe one of
 *  the platforms Dynamics is. Scorecard text never counts. */
export function dynamicsBackedByNotes(notes: unknown): boolean {
  const t = stripScorecard(String(notes ?? ""));
  return /\b(?:dynamics|d\s*365)\b/i.test(t) || PLATFORM_SALES_RE.test(t) || PLATFORM_ACCOUNTING_RE.test(t) ||
    PLATFORM_PROJECT_RE.test(t) || PLATFORM_INSIGHTS_RE.test(t);
}
/**
 * Is this note about a NEW platform? Per Jack, a Dynamics lead has to be.
 * Any one of:
 *  - a move word (evaluating, implementing, replacing, moving to, demo,
 *    pricing, quote, new CRM/ERP, alternative to …) in the SAME sentence as,
 *    and right beside, a platform — a Dynamics product, or one described
 *    (CRM, ERP, accounting system, project management, customer insights);
 *  - a booking or lead record whose subject is the platform ("Service
 *    Name: Dynamics CRM and ERP", "Products: Dynamics 365 Business Central");
 *  - the CRM's inbound form line, "Service - D365 Sales - 50 users": a
 *    short request naming the product it wants.
 * Microsoft's scorecard is removed first and never counts. A note that is
 * only about a platform they already run, or names Dynamics in passing,
 * does not qualify.
 */
const NEW_MOVE_RE =
  /\b(?:evaluat\w*|looking\s*(?:at|for|into|to)|consider\w*|interest\w*\s*in|explor\w*|implement\w*|deploy\w*|roll(?:ing)?[\s-]*out|go[\s-]*live|replac\w*|switch\w*|mov(?:e|ing)\s*(?:to|off|from|away|onto)|migrat\w*\s*(?:to|onto|off|from)|transition\w*\s*(?:to|onto)|upgrad\w*|moderni[sz]\w*|standardi[sz]\w*\s*on|build\w*\s*(?:internal\s*)?apps|consolidat\w*\s*(?:data\s*)?into|new\s*(?:crm|erp|system|platform|accounting|software|solution)|need\w*\s*(?:a|an)\s*(?:new\s*)?(?:crm|erp|system|platform|solution|accounting)|demo(?:s|ed|ing)?|quote\w*|pricing|proposal|purchas\w*|buy\w*|outgr\w*|select\w*|rfp|wants?\s*(?:to\s*)?(?:get|use|start|move|buy|implement)|would\s*like(?=\s+(?:to\s+(?:get|use|start|move|implement|have|purchase|buy|see|discuss|learn)|(?:microsoft\s+)?(?:dynamics|d\s*365|business\s*central|a\s+demo|a\s+quote|pricing)))|alternative\s*to)\b/i;
/** The platforms Jack means — sales/CRM, accounting/ERP, project
 *  management, customer insights — plus the legacy Dynamics ERPs and Power
 *  Platform, which the Dynamics bucket has always sold through (the
 *  qualification suite holds a partner-led Power Platform build as Strong).
 *  Copilot Studio is not a platform here. */
const PLATFORM_WORD_RE =
  /\b(?:dynamics(?!\s*365\s*(?:copilot))|d\s*365|business\s*central|finance\s*(?:and|&)\s*operations|f\s*&\s*o|customer\s*(?:insights?|engagement)|field\s*service|project\s*operations|power\s*(?:apps|automate|platform|pages)|powerapps|dataverse|great\s*plains|navision|axapta|crm|erp|accounting\s*(?:system|software|platform|package)|project\s*management\s*(?:system|software|platform|tool)|customer\s*data\s*platform|marketing\s*automation|sales\s*platform)\b/gi;
/** A booking or lead record whose subject IS the platform:
 *  "Service Name: Dynamics CRM and ERP", "Products: Dynamics 365 Business
 *  Central", "Scope: Dynamics". */
const LABELLED_PLATFORM_RE =
  /\b(?:service\s*name|scope|products?(?:\s*of\s*interest)?|interest(?:ed)?\s*in|need)\s*[:?]+\s*(?:microsoft\s*)?(?:dynamics|d\s*365|business\s*central|crm\b|erp\b)/i;
/** A Microsoft campaign identifier ("~CMP~Modernize Accounting/ERP Systems
 *  with D365 Bus Central - VDS~SR…") is the name of a marketing play, not
 *  the lead saying anything. */
function withoutCampaignCodes(text: string): string {
  return text.replace(/~CMP~[^.!?]*?(?:VDS~SR\S*|(?=[.!?])|$)/g, " ");
}
/** The inbound form line naming a Dynamics product, on a row whose Product
 *  Area is a Dynamics code: "Dynamics 365 Business Central", "Services -
 *  Dynamics 365 Business Central -", "Dynamic ERP". Short, no question. */
function dynamicsInboundLine(notes: string, productArea: unknown): boolean {
  if (!/^\s*dynamics/i.test(String(productArea ?? ""))) return false;
  const t = notes.replace(/\s+/g, " ").trim();
  return t.length > 0 && t.length <= 80 && !t.includes("?") &&
    /\b(?:dynamics?|d\s*365|business\s*central|crm|erp|customer\s*(?:engagement|insights?)|field\s*service|project\s*operations|finance\s*(?:and|&)\s*operations|supply\s*chain)\b/i.test(t);
}
export function newPlatformSignal(notes: unknown): boolean {
  const t = stripScorecard(String(notes ?? "")).replace(/\s+/g, " ").trim();
  if (!t) return false;
  const hasPlatform = (x: string) => { PLATFORM_WORD_RE.lastIndex = 0; const r = PLATFORM_WORD_RE.test(x); PLATFORM_WORD_RE.lastIndex = 0; return r; };
  // The inbound form line: "Service - D365 Sales - 50 users".
  // The number must be a quantity, not a timestamp ("2026-09-25 … Need help
  // with Dynamics 365" is a question, not a request for seats).
  if (t.length <= 140 && hasPlatform(t) &&
      (formLineCount(t) != null || /\b\d{1,5}\s*(?:users?|seats?|licen[cs]es?)\b|\b(?:users?|seats?)\s*[:\-–]?\s*\d{1,5}\b/i.test(t))) return true;
  if (LABELLED_PLATFORM_RE.test(t)) return true;
  // Sentence by sentence: the move has to be about the platform, not about
  // something else the same paragraph mentions.
  const sentences = t.split(/(?<=[.!?;])\s+|\s+-\s+|\s*\?{2,}\s*|\s\*\s|\s•\s/);
  for (const sen of sentences) {
    PLATFORM_WORD_RE.lastIndex = 0;
    for (let m = PLATFORM_WORD_RE.exec(sen); m; m = PLATFORM_WORD_RE.exec(sen)) {
      const near = sen.slice(Math.max(0, m.index - 90), m.index + m[0].length + 50);
      if (NEW_MOVE_RE.test(near)) { PLATFORM_WORD_RE.lastIndex = 0; return true; }
    }
  }
  PLATFORM_WORD_RE.lastIndex = 0;
  return false;
}

/** Per Jack (11/6), looking at M365 / Azure Needs Review: "like all these
 *  needs review look strong". An M365 / Azure lead is Strong when the notes
 *  state a want right beside a Microsoft product — wants, needs, would
 *  like, looking for, interested in, evaluating, implementing, rolling out,
 *  a quote, a demo, pricing — or the inbound form line carries a count of
 *  at least the qualify threshold ("Microsoft Defender for Identity - 60").
 *  Same sentence-by-sentence test newPlatformSignal uses for Dynamics;
 *  Microsoft's scorecard and campaign names never count. */
const M365_PRODUCT_RE =
  /\b(?:microsoft\s*365|m\s*365|office\s*365|o\s*365|azure|avd|windows\s*365|defender|intune|entra|purview|sentinel|copilot|power\s*bi|fabric|onelake|sharepoint|teams\s*(?:phone|premium|rooms|calling)|exchange\s*online|business\s*(?:basic|standard|premium)|e[1357]\b|g[135]\b|f[13]\b|ems\b|document\s*intelligence|microsoft\s*(?:licen[cs]\w*|tenant|cloud))/gi;
const M365_WANT_RE =
  /\b(?:wants?|wanting|would\s*like|need(?:s|ed|ing)?|looking\s*(?:at|for|into|to)|interest\w*\s*in|evaluat\w*|consider\w*|explor\w*|implement\w*|deploy\w*|roll(?:ing)?[\s-]*out|adopt\w*|set\s*up|purchas\w*|buy\w*|quote\w*|pricing|demo(?:s|ed)?|proposal|expand\w*|upgrad\w*|migrat\w*|mov(?:e|ing)\s*(?:to|off|from|onto)|replac\w*|switch\w*|build\w*|requir\w*|request\w*|plan(?:s|ning)?\s*to)\b/i;
/** Wanting to buy licences: "want to purchase 40 E3 licenses", "need 484
 *  licenses of copilot", "quote for Business Premium licenses", "looking
 *  to add 20 more licenses", "license purchase". */
const LICENSE_PURCHASE_RE =
  /\b(?:purchas\w*|buy\w*|order\w*|acquir\w*|add(?:ing)?|need(?:s|ed)?|want\w*|would\s+like|looking\s+(?:to|for)|interest\w*\s+in|request\w*|quote\s+for|pricing\s+(?:for|on)|renew\w*|increase\w*|expand\w*|upgrad\w*)\s+(?:to\s+)?(?:\w+\s+){0,6}?licen[cs]es?\b|\blicen[cs]e\s+(?:purchase|order|quote|request|expansion|increase)\b|\bneed\s*:\s*(?:\d+\s+)?(?:\w+\s+){0,4}licen[cs]es?\b/i;
export function m365WantSignal(notes: unknown, threshold: number): boolean {
  const t = withoutCampaignCodes(stripScorecard(String(notes ?? ""))).replace(/\s+/g, " ").trim();
  if (!t) return false;
  const hasProduct = (x: string) => { M365_PRODUCT_RE.lastIndex = 0; const r = M365_PRODUCT_RE.test(x); M365_PRODUCT_RE.lastIndex = 0; return r; };
  const n = formLineCount(t);
  if (n != null && n >= threshold && hasProduct(t)) return true;
  // Microsoft's inbound form: "Beverage - Azure App Service - The customer
  // stated that they want to build a secure internal platform ...". The
  // product is in the header and the want is in the sentence after it.
  const head = /^[^.]{0,120}?\s[-–]\s([^-–.]{2,60})\s[-–]\s/.exec(t);
  if (head && hasProduct(head[1]) && M365_WANT_RE.test(t.slice(head[0].length, head[0].length + 300))) return true;
  const sentences = t.split(/(?<=[.!?;])\s+|\s+-\s+|\s*\?{2,}\s*|\s\*\s|\s•\s/);
  for (const sen of sentences) {
    M365_PRODUCT_RE.lastIndex = 0;
    for (let m = M365_PRODUCT_RE.exec(sen); m; m = M365_PRODUCT_RE.exec(sen)) {
      const near = sen.slice(Math.max(0, m.index - 90), m.index + m[0].length + 50);
      if (M365_WANT_RE.test(near)) { M365_PRODUCT_RE.lastIndex = 0; return true; }
    }
  }
  M365_PRODUCT_RE.lastIndex = 0;
  return false;
}

/** The note says nothing but a Dynamics product name: "Dynamics CRM",
 *  "dynamics crm", "Services - Dynamics 365 Business Central -", "Dynamic
 *  ERP", "dynamics 365 customer engagement". Form-line chrome (Service,
 *  Products, f1, Microsoft, Online) is not content. A count, or any other
 *  word, makes it more than a bare mention. */
const BARE_DYN_STRIP_RE =
  /\b(?:microsoft|ms|dynamics?|d\s*365|365|crm|erp|online|business\s*central|bc|sales(?:\s*hub)?|customer\s*(?:engagement|insights?|service)|field\s*service|finance(?:\s*(?:and|&)\s*operations)?|f\s*&\s*o|fno|supply\s*chain(?:\s*management)?|scm|project\s*operations|human\s*resources|commerce|marketing|contact\s*center|services?|products?|solutions?|interest(?:ed)?(?:\s*in)?|f1|f3|n\/a)\b/gi;
export function bareDynamicsMention(notes: unknown): boolean {
  const t = withoutCampaignCodes(String(notes ?? "")).replace(/\s+/g, " ").trim();
  if (!t || t.length > 80 || /\d/.test(t.replace(/\b(?:d\s*365|365)\b/gi, ""))) return false;
  if (!/\bdynamics?\b|\bd\s*365\b/i.test(t)) return false;
  return t.replace(BARE_DYN_STRIP_RE, " ").replace(/[^a-z]+/gi, "").length === 0;
}

function hasBareTrailingCount(afterText: string) {
  const snippet = afterText.slice(0, 80);
  const terminatorIdx = snippet.search(/[.!?\n]/);
  const clause = (terminatorIdx === -1 ? snippet : snippet.slice(0, terminatorIdx + 1)).trim();
  return /^[a-z\s:,/&-]*(?:^|[\s:,-])(?!1\s*[.,]?$)(?!(?:19|20)\d{2}\s*[.,]?$)\d{1,4}\s*[.,]?$/i.test(clause);
}
function hasBareLeadingCount(beforeText: string) {
  const snippet = beforeText.slice(-80);
  const terminatorIdx = snippet.search(/[.!?\n](?=[^.!?\n]*$)/);
  const clause = (terminatorIdx === -1 ? snippet : snippet.slice(terminatorIdx + 1)).trim();
  const m = /^(\d{1,4})\b(?:[\s:,/&-]|[a-z])*$/i.exec(clause);
  if (!m) return false;
  if (m[1] === "1") return false;
  if (/^(?:19|20)\d{2}$/.test(m[1])) return false;
  return true;
}
// Azure-flavored migration language always stays in Power BI/Azure/Fabric,
// never the generic Migration signal (which rolls up into M365 Tenant).
const AZURE_MIGRATION_OVERRIDE_RE =
  /\bazure\b[^.!?\n]{0,80}\bmigrat\w*\b|\bmigrat\w*\b[^.!?\n]{0,80}\bazure\b|\bon-?prem\w*\s*(?:to|into|→)\s*(?:the\s*)?cloud\b|\bon-?prem\w*\b[^.!?\n]{0,80}\bazure\b|\bazure\b[^.!?\n]{0,80}\bon-?prem\w*\b|\blift\s*and\s*shift\b[^.!?\n]{0,80}\bazure\b|\bazure\b[^.!?\n]{0,80}\blift\s*and\s*shift\b/i;

const DATE_RE =
  /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s*\d{0,2}(?:st|nd|rd|th)?,?\s*\d{0,4}\b|\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b|\b(?:19|20)\d{2}\b|\bQ[1-4]\b|\b(?:this|next|last)\s+(?:year|quarter|month|week)\b/i;
const BILLING_BANT_RE =
  /\$\s?\d[\d,]*(?:\.\d{1,2})?\b|\b\d+\s*(?:k|thousand|million)\b|\b(budget|pricing|price|quote|quoted|cost|contract|renewal|renew\w*|invoice|deadline|timeline|decision[\s-]?maker|approv\w*|procurement|purchase\s*order|\bpo\b|per\s*(?:seat|user|month|year))\b/i;
const SERIAL_RE = /\b(?:serial|order|invoice|case|ticket|ref(?:erence)?)\s*#?\s*[:-]?\s*[a-z0-9-]{4,}\b|\b[a-z]{1,3}-?\d{4,}\b|\b\d{5,}\b/i;
// Email/phone already have their own dedicated export columns — see
// CLAUDE.md — so a candidate summary sentence carrying either is dropped
// here rather than shown a second time in the Matched snippet/Notes text.
const EMAIL_RE = /\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b/i;
// A sentence splitter breaks on the dot, so "Pothiyel@tsworks.com" arrives
// here as the unit "Pothiyel@tsworks." — which EMAIL_RE cannot match any
// more, because its TLD went to the next unit. The truncated form was being
// quoted as a lead's matched snippet. Anything with word characters either
// side of an @ is an address fragment, whole or not.
const EMAIL_FRAGMENT_RE = /\b[\w.+-]+@[\w-]{2,}/i;
const PHONE_RE = /(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/;
// A CRM contact-field dump is not a sentence the lead said. One real row
// quoted "Com Main Phone Number: +1 (480) (314)(3070) First Name: Fernando
// Last Name: Lopez Job Title: VP of IT Phone: …" as its reason to call.
// PHONE_RE misses that number because the export mangles it into two
// bracketed groups, so the phone guard never fired — but the labels give
// the block away regardless of how the digits are formatted, and catch the
// whole class rather than one broken phone format.
const CONTACT_FIELD_RE =
  /\b(?:first|last|full)\s*name\s*:|\bjob\s*title\s*:|\b(?:main\s*)?phone(?:\s*number)?\s*:|\bmobile\s*:|\be-?mail\s*:/i;
/** Per Jack: "no url link or weird characters should ever be in notes". */
const URL_RE = /\b(?:https?:\/\/|www\.)\S*[^\s.,;:)]|\b[\w.-]+\.(?:com|net|org|io|co|us|ai|gov|edu)\/\S*[^\s.,;:)]/gi;
/** Mangled text: mojibake ("â€™", "Ã©"), the replacement character, and
 *  zero-width / control characters. */
// Control characters are matched on purpose: they are what gets stripped.
// eslint-disable-next-line no-control-regex
const MOJIBAKE_RE = /(?:\u00e2\u20ac[\u0080-\u00BF\u2122\u0153\uFFFD"]?|\u00c3[\u0080-\u00BF]|\u00c2(?=[\s\u00A0-\u00BF])|\uFFFD|[\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF]|[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F])/g;
/** The final pass over every Main Scanner note: no links, no mangled
 *  characters, and anything outside plain text and normal punctuation is
 *  dropped — except the score/band marks (▲ ▼ ▸ ✕) Jack asked for. */
export function cleanNoteText(note: string): string {
  return String(note || "")
    .replace(URL_RE, "")
    .replace(MOJIBAKE_RE, "")
    .replace(/[^\x20-\x7E\u00A0-\u00FF\u2010-\u2027\u2030-\u205E\u00B7\u25B2\u25B8\u25BC\u2715]/g, "")
    .replace(/\(\s*\)/g, "")
    .replace(/\s['"]\s/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}
/** A clock time or a named day. "today" is left out on purpose: in these
 *  notes it nearly always means "currently" ("on SAP today"). */
const TIME_RE = /\b\d{1,2}(?:[:.][0-5]\d)?\s*(?:a\.?m\.?|p\.?m\.?)(?![a-z])|\b(?:[01]?\d|2[0-3]):[0-5]\d\b|\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(?:tomorrow|yesterday|tonight)\b/i;
/**
 * Per Jack: "if a note has date or time just scrap it unless its a direct
 * meeting with microsoft". A meeting WITH Microsoft itself (not a Microsoft
 * partner) is the one dated sentence worth keeping, date included.
 */
const MS_MEETING_RE = /\b(?:meeting|call|session|workshop|briefing|demo|review|sync)\s+(?:(?:is|was|has\s+been)\s+)?(?:scheduled\s+|booked\s+|set\s+(?:up\s+)?)?with\s+(?:the\s+)?(?:microsoft|msft)\b(?!\s+(?:partners?|resellers?|csp))|\b(?:microsoft|msft)\s+(?:meeting|call|session|workshop|briefing)\b|\bmeet(?:ing)?\s+(?:directly\s+)?with\s+(?:the\s+)?(?:microsoft|msft)\b(?!\s+(?:partners?|resellers?|csp))/i;
export function isMicrosoftMeeting(s: string): boolean { return MS_MEETING_RE.test(s); }
/** Carries a date or a time, and is not a direct meeting with Microsoft. */
export function isDatedSentence(s: string): boolean {
  return (DATE_RE.test(s) || TIME_RE.test(s)) && !MS_MEETING_RE.test(s);
}
function hasForbiddenContent(s: string) {
  URL_RE.lastIndex = 0;
  if (URL_RE.test(s)) { URL_RE.lastIndex = 0; return true; }
  URL_RE.lastIndex = 0;
  return isDatedSentence(s) || BILLING_BANT_RE.test(s) || SERIAL_RE.test(s) || EMAIL_RE.test(s)
    || EMAIL_FRAGMENT_RE.test(s) || PHONE_RE.test(s) || CONTACT_FIELD_RE.test(s)
    // Microsoft's propensity scorecard is not a sentence the lead said, and
    // quoting it produced the fragments Jack flagged — "Unknown
    // Prioritization Index) - D365 Sales Pro: Evaluate (Medium Fit." opens
    // mid-parenthetical, never closes the bracket it opens, and
    // normalizeSentence puts a full stop on the end so it reads as a
    // finished statement. Where the notes are nothing but scorecard, the
    // honest derived summary is shown instead.
    || PROPENSITY_SCORECARD_RE.test(s);
}
/**
 * What a category is ABOUT, for the "why did this match" line. These are
 * descriptions of the RULE, never of the lead.
 *
 * They used to be written in the lead's own voice and emitted as
 * "Interested in <blurb>." whenever no real sentence could be quoted from
 * the row. Jack caught what that does to real CRM data: a row whose entire
 * note read "ACG - 17/Sep - ACG 9/17/21 Created growth optty for Copilot
 * whitespace, 451 seats recommended by KYC" went into a Final Download
 * saying "Interested in setting up or supporting their M365 tenant — new
 * tenant creation, migrating from Google, or ongoing IT support." Not one
 * clause of that is in the note. It invented a Google migration — the
 * highest-value signal in this tool — on a lead with no Google anything,
 * in a file that gets called from.
 *
 * A snippet may only ever say what the row actually contains. Where there
 * is no quotable sentence, say so, and state the evidence that did match.
 */
const CATEGORY_BLURBS: Record<string, string> = {
  "Dynamics 365": "Dynamics 365 / CRM / ERP",
  "Power BI": "Power BI with partner involvement",
  "Microsoft Fabric": "Microsoft Fabric tied to a larger project",
  Azure: "Azure migration, billing or app build",
  [MIGRATION_LABEL]: "migration / modernization with partner involvement",
  [TENANT_SUPPORT_LABEL]: "M365 tenant / licensing / support",
};
/** Marks a summary as derived rather than quoted, so harder evidence can be
 *  preferred over it and it can never be mistaken for the lead's own words. */
const NO_QUOTE_MARKER = "no quotable sentence in the source notes";
export function isDerivedSummary(summary: string): boolean {
  return summary.includes(NO_QUOTE_MARKER);
}
/**
 * The honest fallback: names the rule that matched and admits there is no
 * quote. `facts` carries anything concrete the engine actually extracted
 * (named SKUs, a stated seat count) so the line stays useful rather than
 * being just an apology.
 */
function fallbackSummary(categories: string[], facts = "") {
  const what = categories.length
    ? categories.map((c) => CATEGORY_BLURBS[c] || c).join(" and ")
    : "";
  const lead = facts && what ? `Matched ${what} — ${facts}`
    : facts ? facts
    : what ? `Matched ${what}`
    : "";
  return lead ? `${lead} (${NO_QUOTE_MARKER}).` : "";
}
const SIGNAL_WINDOW = 70;
// Wider view used only by the qualification GATES (Power BI / Azure /
// Fabric / Migration), never for the displayed snippet.
const GATE_WINDOW = 260;
/** How much real note text a row needs before a bare CRM product code is
 *  allowed to call itself Strong Signal. Short enough to admit a genuine
 *  one-line note, long enough to exclude "F1", "Direct" and an empty cell. */
const MIN_SUPPORTING_NOTE_CHARS = 25;
/** How far back to look for an unclosed `~CMP~` campaign marker. */
const CAMPAIGN_REACH = 160;
function collapseAbbreviations(text: string) {
  return text.replace(/\b(?:[A-Z]\.){2,}/g, (match, offset: number, full: string) => {
    const letters = match.replace(/\./g, "");
    const after = full.slice(offset + match.length);
    const looksLikeSentenceEnd = /^\s+[A-Z]/.test(after) || after.trim() === "";
    return looksLikeSentenceEnd ? `${letters}.` : letters;
  });
}
function cleanText(raw: unknown): string {
  if (!raw) return "";
  let t = String(raw);
  t = t.replace(/<[^>]*>/g, " ");
  t = t.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&#39;/g, "'").replace(/&quot;/gi, '"');
  t = collapseAbbreviations(t);
  t = t.replace(/\s+/g, " ").trim();
  return t;
}
function normalizeSentence(s: string) {
  let t = s.trim();
  t = t.replace(/^(and|but|so|because|which|who|that)\s+/i, "");
  if (!t) return "";
  t = t.charAt(0).toUpperCase() + t.slice(1);
  t = t.replace(/[,;:\s-]+$/, "");
  if (!/[.!?]$/.test(t)) t += ".";
  return t;
}
/**
 * Language that REVERSES whatever came before it. If a cut drops one of
 * these and the kept half has none, the quote now says the opposite of the
 * note and must not be shown.
 */
const REVERSAL_RE =
  /\b(but|however|although|though|unfortunately|instead|declin(?:e|ed|es|ing)|cancel(?:led|ed|s|ling)?|not\s+(?:to\s+)?(?:proceed|move|moving|go|going|interested|looking(?!\s+for\s+anything\b)|pursu\w*|happening)|no\s+longer|never|won'?t|will\s+not|decided\s+(?:against|not)|passed\s+on|put\s+on\s+hold|on\s+hold|pushed\s+(?:back|out)|went\s+with|chose\s+\w+\s+instead|stay(?:ing)?\s+(?:on|with)|renew(?:ed|ing)\s+with|opted\s+(?:not|out)|backed\s+out|fell\s+through|dead|lost)\b/i;

/**
 * Truncate a quote without lying by omission.
 *
 * Per Jack: "we cannot have inaccurate notes in matched snippet." A cut
 * that silently drops the end of a sentence AND closes with a full stop
 * reads as a complete statement, which is how this shipped:
 *
 *   note    "...evaluating Business Central ... and has finally decided
 *            not to proceed with it."
 *   snippet "The customer has been evaluating Dynamics 365 Business
 *            Central for their finance team for several quarters now and
 *            has finally."
 *
 * Every word of that is in the note and it still tells a rep the exact
 * opposite of the truth. Two rules now:
 *  - a cut is always visibly elliptical, never closed with a full stop, so
 *    the reader knows text was removed;
 *  - if the removed half contains reversal language the kept half does
 *    not, the quote is refused outright (`safe: false`) and the caller
 *    falls back to the derived, clearly-labelled summary instead.
 */
function truncateAtWord(s: string, maxLen: number): { text: string; safe: boolean } {
  if (s.length <= maxLen) return { text: s, safe: true };
  const cut = s.slice(0, maxLen - 1);
  const lastSpace = cut.lastIndexOf(" ");
  const head = (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim().replace(/[,;:\s-]+$/, "");
  const tail = s.slice(head.length);
  if (REVERSAL_RE.test(tail) && !REVERSAL_RE.test(head)) return { text: "", safe: false };
  return { text: head + "…", safe: true };
}
function splitSentences(text: string) {
  return (text.match(/[^.!?;\n]+[.!?;]*/g) || []).map((s) => s.trim()).filter(Boolean);
}
function splitIntoUnits(text: string) {
  let units = splitSentences(text);
  if (units.length <= 1 && text.length > 160) {
    let clauses = text.split(/,\s+(?:and|but|so|because|who|which|that)\s+|,\s+/i).map((c) => c.trim()).filter(Boolean);
    if (clauses.length <= 1) clauses = text.split(/\s+and\s+|\s+but\s+|\s+so\s+/i).map((c) => c.trim()).filter(Boolean);
    if (clauses.length > 1) units = clauses;
  }
  return units;
}
function scoreSentence(s: string) {
  let score = 0;
  if (TRIGGER_WORDS_RE.test(s)) score += 3;
  for (const cat of PLATFORM_CATALOGUE) if (cat.pattern.test(s)) score += 2;
  if (/\d/.test(s)) score += 1;
  score += Math.min(s.length, 120) / 120;
  return score;
}
const SUMMARY_MAX_LEN = 130;
/** Significant words of a piece of text, for comparing two of them. */
function significantWords(s: string): Set<string> {
  return new Set(
    cleanText(s).toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 3),
  );
}
function sharedWordCount(s: string, words: Set<string>): number {
  if (!words.size) return 0;
  let n = 0;
  for (const w of significantWords(s)) if (words.has(w)) n++;
  return n;
}
/**
 * `anchor` is the snippet of the hit that actually QUALIFIED the row.
 *
 * Without it this function ranked every sentence in the note by a generic
 * heuristic and showed the winner, with no connection to why the lead
 * qualified at all. Measured on real files, the displayed snippet shared
 * NOT ONE significant word with the qualifying hit on 34% of Strong Signal
 * rows (CSP export) and 9% (SMC export) — which is why a row that
 * qualified on real intent buried in a 4,000-character note could display
 * "Microsoft Fabric." or "Service - Copilot Studio - 2 users." and read
 * like a junk lead. Per Jack: "still main scanner strong signals bad
 * leads."
 *
 * Now the quote must come from a sentence that actually relates to the
 * evidence. Where the note has no such sentence — the hit came from
 * another column, typically Product Area — nothing is quoted and the
 * clearly-labelled derived summary is shown instead.
 */
function summarizeNotes(raw: unknown, categories: string[], maxLen = SUMMARY_MAX_LEN, facts = "", anchor = ""): string {
  const text = cleanText(raw);
  if (!text) return fallbackSummary(categories, facts);
  const clean = splitIntoUnits(text).map((s) => s.trim()).filter((s) => s && !hasForbiddenContent(s));
  if (clean.length === 0) return fallbackSummary(categories, facts);
  const anchorWords = anchor ? significantWords(anchor) : new Set<string>();
  let pool = clean;
  if (anchorWords.size) {
    const related = clean.filter((s) => sharedWordCount(s, anchorWords) > 0);
    if (related.length === 0) return fallbackSummary(categories, facts);
    pool = related;
  }
  const ranked = pool
    .map((s) => ({ s, score: scoreSentence(s) + 2 * sharedWordCount(s, anchorWords) }))
    .sort((a, b) => b.score - a.score);
  const fitting = ranked.find((c) => normalizeSentence(c.s).length <= maxLen);
  const chosen = (fitting || ranked[0]).s;

  // A long sentence gets clause-split by splitIntoUnits, and the clause
  // carrying the product name outscores the one carrying the verdict. That
  // shipped this, which is the whole reason this guard exists:
  //
  //   note    "They were planning a full migration from Google Workspace
  //            over to Microsoft 365 for all of their offices and every
  //            subsidiary team, but they renewed with Google instead."
  //   snippet "They were planning a full migration from Google Workspace
  //            over to Microsoft 365 for all of their offices and every
  //            subsidiary..."
  //
  // Verbatim, elliptical, and it still advertises a Google -> Microsoft
  // migration — the highest-value signal in this tool — on a lead that
  // renewed with Google. If the sentence the clause came from reverses it
  // and the clause does not carry that reversal, the clause may not stand
  // in for the sentence.
  const parent = splitSentences(text).find((sent) => sent.includes(chosen)) || "";
  if (parent && REVERSAL_RE.test(parent) && !REVERSAL_RE.test(chosen)) {
    return fallbackSummary(categories, facts);
  }

  // A clause lifted out of a longer sentence is a PARTIAL quote, even when
  // it fits and drops nothing that reverses it. Presenting it closed with a
  // full stop reads as the whole of what the lead said, so mark it as cut.
  const bare = (t: string) => t.trim().replace(/[.!?,;:\s]+$/, "");
  const partial = !!parent && bare(parent).length > bare(chosen).length;
  const sentence = normalizeSentence(chosen);
  if (sentence.length <= maxLen) {
    return partial ? sentence.replace(/\.$/, "…") : sentence;
  }
  const cut = truncateAtWord(sentence, maxLen);
  // Refused: the cut would have hidden a reversal. Say nothing rather than
  // say the opposite of the note.
  return cut.safe ? cut.text : fallbackSummary(categories, facts);
}
function summarizeFromSnippets(snippets: string[], categories: string[], facts = ""): string {
  const unique = [...new Set(snippets.map((s) => cleanText(s)))].filter((s) => !hasForbiddenContent(s));
  if (unique.length === 0) return fallbackSummary(categories, facts);
  const sentence = normalizeSentence(unique[0]);
  if (sentence.length <= SUMMARY_MAX_LEN) return sentence;
  const cut = truncateAtWord(sentence, SUMMARY_MAX_LEN);
  return cut.safe ? cut.text : fallbackSummary(categories, facts);
}

interface PlatformHit {
  category: string;
  /** A Dynamics hit on nothing but the bare word "ERP" or "CRM" — no
   *  Dynamics product named. Loses the category tie to a real M365/Azure
   *  hit (see autoCategory). */
  genericDynamics?: boolean;
  snippet: string;
  hasTrigger: boolean;
  fromProductArea?: boolean;
  seatCount?: number | null;
  // 0 = Business Central/ERP, 1 = Sales/CRM, 2 = no specific module named.
  moduleTier?: number;
  // Google Workspace/G Suite -> Microsoft 365 migration language, OR any
  // other migration-flavored hit already qualifying as Strong Signal
  // within M365/Azure (generic Migration/Modernization, Azure's own
  // on-prem-to-cloud migration hits) — see CLAUDE.md "Google -> Microsoft
  // view". Drives the Scanner's separate Google->Microsoft tab within the
  // M365/Azure category; doesn't change category/bucket/export.
  isGoogleToMicrosoft?: boolean;
  // Google Workspace / G Suite / Gmail-for-business moving to Microsoft
  // 365, and NOTHING else. Deliberately narrower than isGoogleToMicrosoft
  // above, which was widened to cover every migration-flavored hit - per
  // Jack, "google migrations to microsoft need to be flagged as top
  // priority", which is the first of those three disjuncts only. A generic
  // legacy-modernization or an Azure lift-and-shift is a normal Strong
  // Signal; this is the one that gets pinned.
  isGoogleWorkspaceMigration?: boolean;
  // They are looking to bring in a partner / MSP / CSP / reseller /
  // consultant, or want an ongoing IT relationship. Per Jack, "anyone
  // looking specifically to work with a partner also to be included" as
  // top priority. Both gates already exist and already decide whether
  // several categories count as a hit at all, so anything matching here
  // on a scored row is language the engine already treats as real intent.
  // Category-agnostic on purpose: someone shopping for a partner is a
  // Wired CIO lead whatever product they name.
  isPartnerSeeking?: boolean;
  // "Business Central" specifically, within a Dynamics 365 hit — same
  // pattern as isGoogleToMicrosoft, drives the Scanner's separate
  // Business Central tab within the Dynamics 365 category.
  isBusinessCentral?: boolean;
  // "Sales"/"CRM" specifically, within a Dynamics 365 hit — same pattern,
  // drives the Scanner's separate Sales / CRM tab.
  isSalesCrm?: boolean;
}
export interface PlatformResult {
  categories: string[];
  tier: "signal" | "mention";
  snippet: string;
  notesSummary: string;
  hits: PlatformHit[];
  // The highest seat/user/license count found near a Dynamics 365 match, if
  // any — used to rank Dynamics leads highest-count-first (see CLAUDE.md
  // "Dynamics 365 seat-count ranking"). null when no number was stated;
  // never guessed at or defaulted to 0.
  dynamicsSeatCount: number | null;
  // The most specific Dynamics module block this row belongs in (lowest
  // wins if more than one is named) — see DYNAMICS_ERP_RE/DYNAMICS_CRM_RE
  // above. Defaults to 2 ("the rest") when no Dynamics hit exists at all.
  dynamicsModuleTier: number;
  // True if any hit is Google->Microsoft migration language specifically.
  isGoogleToMicrosoft: boolean;
  // True if any hit is a literal Google Workspace -> Microsoft 365 move.
  isGoogleWorkspaceMigration: boolean;
  // True if any hit carries partner/MSP/CSP-engagement language.
  isPartnerSeeking: boolean;
  // True if any hit is "Business Central" specifically.
  isBusinessCentral: boolean;
  // True if any hit is "Sales"/"CRM" specifically.
  isSalesCrm: boolean;
  // The Dynamics row's tab is Power Platform (see dynamicsTabOfText).
  isPowerPlatform: boolean;
}

// Jack's own custom trigger words (see RuleOverrides), plain text — not
// regex — matched as a simple case-insensitive substring so a typo-prone
// UI field can never produce a broken/catastrophic pattern. A match always
// counts as hasTrigger: true, since the entire point of adding one is "if
// you see this, treat it as a real signal."
const CUSTOM_KEYWORD_LABEL: Record<CategoryKey, string> = { dynamics365: "Dynamics 365", powerPlatform: "Dynamics 365", dataPlatform: "Power BI", m365Tenant: TENANT_SUPPORT_LABEL };
function escapeForLiteralMatch(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function matchCustomKeywords(combined: string, customKeywords: Record<CategoryKey, string[]> | undefined): PlatformHit[] {
  if (!customKeywords) return [];
  const hits: PlatformHit[] = [];
  (Object.keys(customKeywords) as CategoryKey[]).forEach((key) => {
    customKeywords[key].forEach((raw) => {
      const word = raw.trim();
      if (!word) return;
      const re = new RegExp(escapeForLiteralMatch(word), "gi");
      let m: RegExpExecArray | null;
      while ((m = re.exec(combined)) !== null) {
        const start = Math.max(0, m.index - SIGNAL_WINDOW);
        const end = Math.min(combined.length, m.index + m[0].length + SIGNAL_WINDOW);
        hits.push({ category: CUSTOM_KEYWORD_LABEL[key], snippet: combined.slice(start, end).trim(), hasTrigger: true });
        if (m.index === re.lastIndex) re.lastIndex++;
      }
    });
  });
  return hits;
}

/** The three Dynamics tabs, decided on what the lead SAID (notes + Product
 *  Area). One rule, used by the scan and by All leads' Dynamics filter:
 *  F&O → Everything else; Business Central named → BC / ERP; supply chain →
 *  Everything else; ERP / back office / an accounting or project need with
 *  no customer-facing app named → BC / ERP; the rest → Sales / CRM. */
export type DynamicsTab = "bc" | "sales" | "power" | "other";
export const DYNAMICS_TAB_ORDER: DynamicsTab[] = ["bc", "sales", "other"];
export const DYNAMICS_TAB_META: Record<DynamicsTab, { label: string; hint: string }> = {
  bc: { label: "Business Central / ERP", hint: "Business Central, ERP, Project Operations, GP/NAV/AX, accounting or project needs" },
  sales: { label: "Sales / CRM / Customer Service", hint: "Dynamics Sales, CRM, Customer Service, Field Service, Customer Insights, a bare Dynamics 365" },
  power: { label: "Power Platform", hint: "Power Apps, Power Automate, Power Pages, Power Platform, Dataverse, on a note that also names Dynamics" },
  other: { label: "Everything else (F&O, supply chain)", hint: "Finance and Operations, Dynamics 365 Finance, supply chain" },
};
export function dynamicsTabOfText(said: string): DynamicsTab {
  // "if the word business central is in it its good to go to business
  // central erp not everything else": naming BC outright beats supply
  // chain. A bare "ERP" does not.
  const namesBc = /\bbusiness\s*central\b|\bd\s*365\s*bc\b|\bdynamics\s*(?:365\s*)?\(?\s*bc\b/i.test(said);
  // …except Finance and Operations: "if fno is there everything else".
  if (DYNAMICS_FNO_TAB_RE.test(said) || (!namesBc && DYNAMICS_OTHER_TAB_RE.test(said))) return "other";
  // Per Jack (2026-11-22, later the same day): "power platform should be its
  // own full category … but if it says that and dynamics put into dynamics".
  // Power Platform is a product line, not a Dynamics tab: a Dynamics note
  // that also names Power Apps sits in its normal Dynamics tab. "power" stays
  // in the type only so rows saved with it still render.
  // An accounting or project need only counts when no customer-facing app is
  // named: a Sales lead "on Sage today" is still a Sales lead.
  const namesFrontOffice = SALES_CRM_RE.test(said) || FRONT_OFFICE_RE.test(said);
  if (BUSINESS_CENTRAL_RE.test(said) || DYNAMICS_BACK_OFFICE_RE.test(said)
    || (!namesFrontOffice && (PLATFORM_ACCOUNTING_RE.test(said) || PLATFORM_PROJECT_RE.test(said)))) return "bc";
  return "sales";
}

export function scanRowPlatform(
  row: Record<string, unknown>,
  columns: string[],
  commentsValue: unknown,
  productAreaValue: unknown,
  customKeywords?: Record<CategoryKey, string[]>
): PlatformResult | null {
  const fields = columns.map((c) => String(row[c] ?? ""));
  const combined = fields.join("   ");
  const masked = maskAll(combined);
  const hits: PlatformHit[] = matchCustomKeywords(combined, customKeywords);
  // Where each column sits inside `combined`, so a match can be read within
  // its own cell. Two leaks this closes, both found on a real row whose
  // notes said only "Locked out of teams":
  //  - The Product Area cell was matched HERE as well as by its own gated
  //    path below, so a bare product code skipped the "needs real notes"
  //    gate entirely.
  //  - The bare-number rule read across cell boundaries, so the PHONE
  //    column beside it ("15307032113") counted as a seat number.
  const spans: [number, number][] = [];
  { let at = 0; for (const f of fields) { spans.push([at, at + f.length]); at += f.length + 3; } }
  const cellOf = (i: number): [number, number] => spans.find(([a, b]) => i >= a && i < b) ?? [0, combined.length];
  const paStr = String(productAreaValue ?? "").trim();
  const paIdx = paStr ? fields.findIndex((f) => f.trim() === paStr) : -1;
  const paSpan = paIdx >= 0 ? spans[paIdx] : null;
  for (const cat of PLATFORM_CATALOGUE) {
    const re = new RegExp(cat.pattern.source, cat.pattern.flags.includes("g") ? cat.pattern.flags : cat.pattern.flags + "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(combined)) !== null) {
      // "No ERP", "no separate database platform, no ERP", "without a CRM":
      // a bare ERP/CRM the row says they DON'T have is not a Dynamics lead.
      // Found on a real Azure-migration row that filed as Dynamics 365 off
      // "no ERP; CRM is Zoho".
      if (cat.label === "Dynamics 365" && /^(?:erp|crm)$/i.test(m[0]) &&
          /\b(?:no|not|without|don'?t\s+have|doesn'?t\s+have|lack(?:s|ing)?)\s+(?:an?\s+|any\s+|separate\s+)?$/i.test(combined.slice(Math.max(0, m.index - 30), m.index))) {
        continue;
      }
      // "a server hosting their ERP system": an ERP or CRM the row HOSTS on
      // infrastructure is the workload, not a Dynamics lead. Only a bare
      // word, and only when no Dynamics product is named anywhere.
      if (cat.label === "Dynamics 365" && /^(?:erp|crm)$/i.test(m[0]) &&
          /\b(?:hosting|hosts?|hosted|run(?:s|ning)?\s+(?:on|in)|servers?\s+(?:for|running|hosting))\s+(?:\w+\s+){0,2}$/i.test(combined.slice(Math.max(0, m.index - 40), m.index)) &&
          !/\b(?:dynamics|d\s*365|business\s*central|navision|great\s*plains)\b/i.test(combined)) {
        continue;
      }
      if (paSpan && m.index >= paSpan[0] && m.index < paSpan[1]) continue;
      const [cellStart, cellEnd] = cellOf(m.index);
      let start = Math.max(0, m.index - SIGNAL_WINDOW);
      let end = Math.min(combined.length, m.index + m[0].length + SIGNAL_WINDOW);
      let extended = 0;
      while (end < combined.length && /\w/.test(combined[end]) && extended < 15) { end++; extended++; }
      extended = 0;
      while (start > 0 && /\w/.test(combined[start - 1]) && extended < 15) { start--; extended++; }
      const win = combined.slice(start, end).trim();
      // The GATE below asks a different question than the snippet does:
      // "is there evidence anywhere near this mention that it is a real
      // engagement", not "what sentence should I show". Real CRM notes run
      // several sentences, so a +/-70 char snippet window routinely put
      // the partner/billing language out of reach and the whole hit was
      // dropped - the lead vanished rather than landing in Needs Review.
      // The gate gets a wider view; the snippet stays tight.
      const gateWin = combined
        .slice(Math.max(0, m.index - GATE_WINDOW), Math.min(combined.length, m.index + m[0].length + GATE_WINDOW))
        .trim();

      // Power BI and Azure no longer qualify on a bare product mention —
      // see PARTNER_ENGAGEMENT_RE/AZURE_BILLING_RE above. Skip the hit
      // entirely (not just its Strong Signal trigger) if the window
      // doesn't clear the tightened bar for that specific bucket.
      if (cat.label === "Power BI" && !PARTNER_ENGAGEMENT_RE.test(gateWin)) {
        if (m.index === re.lastIndex) re.lastIndex++;
        continue;
      }
      if (
        cat.label === "Azure" &&
        !(AZURE_MIGRATION_OVERRIDE_RE.test(gateWin) || AZURE_BILLING_RE.test(gateWin) || PARTNER_ENGAGEMENT_RE.test(gateWin) || DOCUMENT_INTELLIGENCE_RE.test(gateWin) || APP_BUILD_RE.test(gateWin))
      ) {
        if (m.index === re.lastIndex) re.lastIndex++;
        continue;
      }
      if (cat.label === "Microsoft Fabric" && !FABRIC_PROJECT_RE.test(gateWin)) {
        if (m.index === re.lastIndex) re.lastIndex++;
        continue;
      }
      // Migration/Modernization, tightened per Jack's ask, same bar as
      // Power BI: "legacy system"/"re-platforming"/"lift and shift" alone
      // no longer counts — needs partner/vendor/consultant/MSP/CSP
      // language nearby to prove it's a real engagement, not just
      // background color in the notes.
      if (cat.label === MIGRATION_LABEL && !PARTNER_ENGAGEMENT_RE.test(gateWin)) {
        if (m.index === re.lastIndex) re.lastIndex++;
        continue;
      }

      // Microsoft's propensity scorecard, if that is all this window is.
      // Only the model's top rung ("Act Now"/"High Fit") is treated as a
      // real buying signal; "Evaluate (Medium Fit)" is a guess and
      // "Nurture (Low Fit)" is the model saying this is NOT a lead. The
      // hit is kept either way so the row stays visible and reviewable —
      // it just can no longer promote itself to Strong Signal.
      // A match inside the scorecard can only trigger on ITS OWN verdict
      // being the model's top rung. A match in scorecard context with no
      // verdict attached to it cannot trigger either — we have no reading
      // for that product, and borrowing a neighbour's is the bug above.
      const paVerdict = propensityVerdictAfter(combined, m.index + m[0].length);
      const scorecardOnly =
        (paVerdict !== null || PROPENSITY_SCORECARD_RE.test(win)) && !(paVerdict?.hot ?? false);
      // A product named inside a Microsoft campaign identifier is the
      // campaign's own wording, not the customer's — see insideCampaignCode.
      const campaignOnly = insideCampaignCode(combined, m.index);
      // A product named only inside a rep's own upsell / next-steps list is
      // the rep talking, not the customer — see insideSellerList.
      const sellerListOnly = insideSellerList(combined, m.index);
      // The match IS a scorecard entry ("D365 Sales Pro: Educate (…)"), not
      // just near one — the narrower test, so a real sentence that happens
      // to sit beside a scorecard keeps its product line and its tab.
      const hasFlag = /\bhas\s+$/i.test(combined.slice(Math.max(0, m.index - 6), m.index)) &&
        /^\s*:\s*(?:yes|no)\b/i.test(combined.slice(m.index + m[0].length, m.index + m[0].length + 8));
      const weakDyn = (paVerdict !== null && !paVerdict.hot) || campaignOnly || hasFlag || sellerListOnly;
      hits.push({
        category: cat.label,
        snippet: win,
        hasTrigger: !scorecardOnly && !campaignOnly && !sellerListOnly && (
          // Power BI/Azure/Fabric/Migration hits already cleared the
          // strict gate above — by definition that's a real opportunity,
          // not just a mention.
          cat.label === "Power BI" ||
          cat.label === "Azure" ||
          cat.label === "Microsoft Fabric" ||
          cat.label === MIGRATION_LABEL ||
          // Generic trigger words ("upgrade," "budget," "this year," etc.)
          // still promote Dynamics 365 on their own (an original, documented
          // rule) but no longer Tenant Support — "we need support on
          // upgrade from our current version" is generic IT-support
          // language, not real M365/Azure buying intent, and shouldn't
          // auto-promote just because it contains the word "upgrade."
          // Tenant Support's own tightened boost list right below is its
          // only path to Strong Signal now, on top of a real license count.
          (cat.label !== TENANT_SUPPORT_LABEL && TRIGGER_WORDS_RE.test(win)) ||
          LICENSE_COUNT_RE.test(win) ||
          (cat.label === TENANT_SUPPORT_LABEL &&
            (GROWTH_OVERLOAD_RE.test(win) || googleMoveIn(win) || ONGOING_PARTNER_RE.test(win) || PROVIDER_SWITCH_RE.test(win) || PARTNER_ENGAGEMENT_RE.test(win) || SECURITY_DESIGN_RE.test(win))) ||
          // The "bare number sits next to the match" rule is Dynamics-365-
          // specific by design (see CLAUDE.md) — it used to run for every
          // category, so a support-ticket number, a software version
          // ("...current version which is 15."), or any other stray digit
          // near a generic "support"/"legacy system" mention got misread
          // as a seat count and wrongly promoted to Strong Signal. Real
          // seat/user/license counts elsewhere still count via
          // LICENSE_COUNT_RE above, which requires an actual unit word.
          // Partner/vendor/consultant/MSP/CSP language is already what
          // proves intent for Power BI, Azure, Fabric and Migration, and
          // what promotes Tenant Support. It was never wired to Dynamics,
          // so "want a partner to implement Field Service for 30 techs"
          // sat in Needs Review. Same evidence, same conclusion.
          (cat.label === "Dynamics 365" &&
            (PARTNER_ENGAGEMENT_RE.test(win) ||
              ONGOING_PARTNER_RE.test(win) ||
              DYNAMICS_MULTI_MODULE_RE.test(win) ||
              (DYNAMICS_SPECIFIC_INSTANCE_RE.test(win) && (LICENSE_COUNT_RE.test(win) || DYNAMICS_ESTIMATED_COUNT_RE.test(win))) ||
              hasBareTrailingCount(combined.slice(m.index + m[0].length, Math.min(cellEnd, m.index + m[0].length + 80))) ||
              hasBareLeadingCount(combined.slice(Math.max(cellStart, m.index - 80), m.index))))),
        // Same seat/user/license number extraction the licensing engine
        // uses, reused here so a Dynamics lead's real count (not just
        // "a count was mentioned") survives into the result for ranking.
        seatCount: cat.label === "Dynamics 365"
          ? extractCountNear(combined, masked, m.index, m[0].length).count ?? dynamicsHeadcountIn(win)
          : null,
        moduleTier: cat.label === "Dynamics 365" ? (DYNAMICS_ERP_RE.test(win) ? 0 : DYNAMICS_CRM_RE.test(win) ? 1 : 2) : undefined,
        // Per Jack: the Google->Microsoft tab should also pick up any
        // other migration-flavored lead that's already qualifying as
        // Strong Signal within M365/Azure — generic Migration/
        // Modernization hits (already gated behind partner-engagement
        // language, so any hit here is already Strong Signal) and
        // Azure's own on-prem-to-cloud migration hits specifically (not
        // Azure hits that qualified via billing/partner language instead).
        isGoogleToMicrosoft:
          (cat.label === TENANT_SUPPORT_LABEL && googleMoveIn(win)) ||
          cat.label === MIGRATION_LABEL ||
          (cat.label === "Azure" && AZURE_MIGRATION_OVERRIDE_RE.test(win)),
        isGoogleWorkspaceMigration: cat.label === TENANT_SUPPORT_LABEL && googleMoveIn(win),
        isPartnerSeeking: partnerAskConfirmed(win),
        isBusinessCentral: cat.label === "Dynamics 365" && !weakDyn && BUSINESS_CENTRAL_RE.test(stripScorecard(win)),
        isSalesCrm: cat.label === "Dynamics 365" && !weakDyn && SALES_CRM_RE.test(stripScorecard(win)),
        // Weak: the bare word, Microsoft's scorecard, or a campaign name —
        // none of them is the customer asking for Dynamics.
        genericDynamics: cat.label === "Dynamics 365" && (/^(?:erp|crm)$/i.test(m[0]) || weakDyn),
      });
      if (m.index === re.lastIndex) re.lastIndex++;
    }
  }
  if (productAreaValue) {
    const paText = String(productAreaValue);
    // A Product Area value is a CRM PRODUCT CODE, not the lead saying
    // anything. This path deliberately treated a hit here as automatic
    // Strong Signal, which is how a row whose Product Area read "Dynamics
    // 365" and whose notes were EMPTY came out Strong Signal — per Jack,
    // "these are bad leads not strong signals". Power BI / Azure / Fabric
    // / Migration were already gated below; Dynamics 365 and Tenant
    // Support were not, and that asymmetry is the bug.
    //
    // The row still matches its category and stays fully visible — it
    // just lands in Needs Review rather than promoting itself off a
    // product code with nothing behind it. (isCrmMetadataOnly only fires
    // on non-empty metadata, so the empty case has to be caught here.)
    const paComments = cleanText(commentsValue);
    const paSupported = paComments.length >= MIN_SUPPORTING_NOTE_CHARS && !isCrmMetadataOnly(paComments);
    for (const cat of PLATFORM_CATALOGUE) {
      if (!cat.pattern.test(paText)) continue;
      // A Product Area column tagged "Power BI"/"Azure"/"Microsoft Fabric"
      // is still just a category label, not proof of partner/billing/
      // project intent — check the WHOLE row's text (Product Area rarely
      // carries that language itself) before letting it through under the
      // same tightened bar.
      if (cat.label === "Power BI" && !PARTNER_ENGAGEMENT_RE.test(combined)) continue;
      if (
        cat.label === "Azure" &&
        !(AZURE_MIGRATION_OVERRIDE_RE.test(combined) || AZURE_BILLING_RE.test(combined) || PARTNER_ENGAGEMENT_RE.test(combined) || DOCUMENT_INTELLIGENCE_RE.test(combined) || APP_BUILD_RE.test(combined))
      )
        continue;
      if (cat.label === "Microsoft Fabric" && !FABRIC_PROJECT_RE.test(combined)) continue;
      if (cat.label === MIGRATION_LABEL && !PARTNER_ENGAGEMENT_RE.test(combined)) continue;
      hits.push({
        category: cat.label,
        snippet: cleanText(paText),
        // A Dynamics Product Area code is Strong only when the notes back it:
        // they mention Dynamics, or they describe the kind of platform
        // Dynamics is (sales/CRM, accounting/ERP, project management,
        // customer insights). Per Jack, after a Dynamics CRM code sat on a
        // note about AI agent architecture and came out Strong Sales/CRM.
        hasTrigger: paSupported && (cat.label !== "Dynamics 365" || dynamicsBackedByNotes(paComments)),
        fromProductArea: true,
        moduleTier: cat.label === "Dynamics 365" ? (DYNAMICS_ERP_RE.test(paText) ? 0 : DYNAMICS_CRM_RE.test(paText) ? 1 : 2) : undefined,
        isGoogleToMicrosoft:
          (cat.label === TENANT_SUPPORT_LABEL && googleMoveIn(paText)) ||
          cat.label === MIGRATION_LABEL ||
          (cat.label === "Azure" && AZURE_MIGRATION_OVERRIDE_RE.test(paText)),
        isGoogleWorkspaceMigration: cat.label === TENANT_SUPPORT_LABEL && googleMoveIn(paText),
        isPartnerSeeking: partnerAskConfirmed(paText),
        isBusinessCentral: cat.label === "Dynamics 365" && BUSINESS_CENTRAL_RE.test(paText),
        isSalesCrm: cat.label === "Dynamics 365" && SALES_CRM_RE.test(paText),
      });
    }
  }
  // Per Jack (11/6): "Looking for a Microsoft partner to help us with our
  // Microsoft 365 licensing and setup, 30 users" — "yes this is strong".
  // Partner language used to be a gate only, so a row asking for a partner
  // and naming nothing in the catalogue never became a lead. A CONFIRMED
  // ask (partnerAskMatch: customer intent, never template, negation or an
  // incumbent) now creates an M365 / Azure lead on its own.
  if (hits.length === 0) {
    const askText = cleanText(commentsValue) || combined;
    const ask = partnerAskMatch(askText);
    if (ask) {
      const at = Math.max(0, askText.indexOf(ask));
      hits.push({
        category: TENANT_SUPPORT_LABEL,
        snippet: askText.slice(Math.max(0, at - 70), Math.min(askText.length, at + ask.length + 70)),
        hasTrigger: true,
        isGoogleToMicrosoft: false,
        isGoogleWorkspaceMigration: false,
        isPartnerSeeking: true,
        isBusinessCentral: false,
        isSalesCrm: false,
      });
    }
  }
  if (hits.length === 0) return null;
  const categories = [...new Set(hits.map((h) => h.category))];
  const tier: "signal" | "mention" = hits.some((h) => h.hasTrigger) ? "signal" : "mention";
  const bestHit = hits.find((h) => h.fromProductArea) || hits.find((h) => h.hasTrigger) || hits[0];
  // Anchored to the hit that actually qualified the row, so the quote shown
  // is evidence for the verdict rather than whichever sentence a generic
  // ranker happened to like. See summarizeNotes.
  const notesSummary = commentsValue
    ? summarizeNotes(commentsValue, categories, SUMMARY_MAX_LEN, "", bestHit.snippet)
    : summarizeFromSnippets(hits.map((h) => h.snippet), categories, "");
  const isGoogleToMicrosoft = hits.some((h) => h.isGoogleToMicrosoft);
  const isGoogleWorkspaceMigration = hits.some((h) => h.isGoogleWorkspaceMigration);
  const isPartnerSeeking = hits.some((h) => h.isPartnerSeeking);
  // Per Jack (2026-10-28), which replaces the earlier keyword tabs: every
  // Dynamics lead lands in exactly one of three tabs, decided top-down.
  //   Everything else  = Finance and Operations, always ("if fno is there
  //                      everything else"); supply chain too, unless the
  //                      note names Business Central.
  //   BC / ERP         = Business Central or the word ERP anywhere (a
  //                      partner named "ERP Transformation" counts), and
  //                      back-office modules: Project Operations, HR,
  //                      Commerce, GP/NAV/AX/SL, Power Platform, or an
  //                      accounting / project-management need.
  //   Sales / CRM / Customer Service = everything else Dynamics: Sales,
  //                      CRM, Customer Service, Field Service, Marketing,
  //                      Customer Insights, and a bare "Wants Dynamics 365".
  // Read the notes and the Product Area only: a contact titled "VP of Supply
  // Chain" or an address like supplychain@… is not what the lead wants, and
  // was sending real Business Central leads to Everything else. A file with
  // no notes column falls back to the whole row.
  const notesText = String(commentsValue ?? "").trim();
  const said = stripScorecard(notesText ? `${notesText}   ${paStr}` : combined);
  const hasDynamics = hits.some((h) => h.category === "Dynamics 365");
  // "if the word business central is in it its good to go to business
  // central erp not everything else": naming BC outright beats F&O and
  // supply chain. A bare "ERP" does not.
  const tab = hasDynamics ? dynamicsTabOfText(said) : null;
  const isBusinessCentral = tab === "bc";
  const isSalesCrm = tab === "sales";
  const isPowerPlatform = tab === "power";
  const notes = stripScorecard(String(commentsValue ?? ""));
  const dynamicsCounts = hits.filter((h) => h.category === "Dynamics 365" && h.seatCount != null).map((h) => h.seatCount as number);
  const dynamicsSeatCount = dynamicsCounts.length
    ? Math.max(...dynamicsCounts)
    : hasDynamics ? formLineCount(notes) ?? dynamicsHeadcountIn(notes) : null;
  const dynamicsModuleTiers = hits.filter((h) => h.category === "Dynamics 365" && h.moduleTier != null).map((h) => h.moduleTier as number);
  const dynamicsModuleTier = dynamicsModuleTiers.length ? Math.min(...dynamicsModuleTiers) : 2;
  return { categories, tier, snippet: bestHit.snippet, notesSummary, hits, dynamicsSeatCount, dynamicsModuleTier, isGoogleToMicrosoft, isGoogleWorkspaceMigration, isPartnerSeeking, isBusinessCentral, isSalesCrm, isPowerPlatform };
}

// Free/personal email providers — shared source of truth for both the
// "Personal email domain" Auto-DQ rule below and lib/contacts.ts's
// deriveCompanyWebsite (a gmail/outlook/etc. address should never DQ-
// exempt a lead OR be used to guess a company website). Single list, two
// consumers, so the two never drift apart — see CLAUDE.md "Double check
// websites are pulled through cross checking the contacts email."
export const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "outlook.com",
  "hotmail.com", "live.com", "msn.com", "icloud.com", "me.com", "mac.com",
  "aol.com", "protonmail.com", "proton.me", "mail.com", "gmx.com",
  "yandex.com", "zoho.com", "comcast.net", "verizon.net", "att.net",
]);
export function getEmailDomain(email: unknown): string | null {
  const e = String(email || "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 0) return null;
  const domain = e.slice(at + 1).trim();
  return domain && domain.includes(".") ? domain : null;
}
export function isFreeEmailDomain(domain: string): boolean {
  return FREE_EMAIL_DOMAINS.has(domain);
}
// Two-word carve-out label — per Jack's explicit ask to "make a two word
// phrase for this." See the Auto-DQ rule and scanRowUnified's carve-out
// logic below for what it means and when it fires.
export const PERSONAL_PROSPECT_LABEL = "Personal Prospect";

/* ------------------------------------------------------------------ */
/* Auto-DQ ("Bad Leads") — cross-cutting, always wins over category/tier */
/* ------------------------------------------------------------------ */
export const CRM_OPPORTUNITY_DQ_LABEL = "Existing CRM opportunity notes, not a fresh lead";
export const SMALL_PROJECT_DQ_LABEL = "Small one-off project / free consultancy request";
export const PURCHASE_DONE_DQ_LABEL = "Purchase already made or in progress";
export const UNDER_FIVE_DQ_LABEL = "One-person company or under 5";
/** The only Bad Lead reasons that fire (11/6). Per Jack: "if it is an it
 *  service firm yes bad lead if it is a software firm yes bad lead if it is
 *  an msp yes bad lead if it explicity says one person company or under 5
 *  yes bad lead thats it for now". Kept as safety nets on top of his four:
 *  not interested / unsubscribe (nobody who asked to be removed gets
 *  called) and purchase already made (his own 10-16 call). Every other
 *  DQ_RULES entry stays defined (older History / Library rows still carry
 *  those labels) but no longer fires. */
export const ACTIVE_DQ_LABELS = new Set<string>([
  PURCHASE_DONE_DQ_LABEL, UNDER_FIVE_DQ_LABEL, "Not interested / explicit rejection",
]);
export const DQ_RULES: { label: string; pattern: RegExp }[] = [
  {
    // Per Jack, on "The purchase is pending because the admin assistant has
    // the payment card": "nothing like this this is bad lead". The customer
    // has already bought (or is mid-checkout) on their own — a closed
    // transaction, not someone to call. Deliberately NOT "direct purchase"
    // on its own: "55 Business Standard … purchased directly; no partner
    // today" is a real lead.
    label: PURCHASE_DONE_DQ_LABEL,
    pattern:
      /\bpurchase\s+(?:is\s+)?(?:pending|completed|complete|done|finali[sz]ed)\b|\b(?:completed|made|finali[sz]ed)\s+the\s+purchase\b|\bclose\s+as:\s*won\b|\bproof\s+of\s+purchase\b|\bpending\s+payment\b|\bpayment\s+card\b|\balready\s+(?:purchased|bought)\b/i,
  },
  {
    // Per Jack (11/6): "if it explicity says one person company or under 5
    // yes bad lead". The explicit counts 1-4 are handled in underFiveCompany
    // (they need a guard against a bigger headcount elsewhere in the row).
    label: UNDER_FIVE_DQ_LABEL,
    pattern:
      /\bone[\s-]*(?:person|man|woman)\s*(?:company|business|shop|operation|firm|office|show)\b|\bfor\s*(?:1|one)\s*person\b|\bjust\s*(?:me|myself)\b|\bfor\s*myself\b|\bsolo\s*(?:practitioner|business|owner|operator|consultant|attorney|practice)\b|\bsole\s*proprietor(?:ship)?\b|\bself-?employed\b|\bsolopreneur\b|\bfreelance(?:r)?\b|\bindependent\s*contractor\b/i,
  },
  {
    label: "Not interested / explicit rejection",
    pattern:
      // 11/6: narrowed to real opt-outs. On the 9/30 and 10/30 files every
      // "not interested" / "not a fit" hit was a seller note ("at first they
      // were not interested, but...", "not interested in Project
      // Operations", "if the first [partner] is not a fit").
      /\bdecided\s*against\b|\bwent\s*with\s*(?:a\s*)?competitor\b|\bdo\s*not\s*contact\b|\bunsubscribe\b|\bremove\s*me\b|\bstop\s*contacting\b|^\s*not\s*interested\.?\s*$/i,
  },
  {
    label: "Happy with current provider / locked in",
    pattern: /\bhappy\s*with\s*(?:our|their|my|the)?\s*current\b|\bsatisfied\s*with\s*(?:our|their|my|the)?\s*current\b|\bjust\s*renewed\b|\bjust\s*signed\b|\blocked\s*in(?:to)?\b|\bunder\s*contract\b/i,
  },
  { label: "Personal / non-business use", pattern: /\bfor\s*personal\s*use\b|\bhome\s*use\b|\bhobby\s*project\b|\bfor\s*school\b|\bstudent\s*project\b/i },
  {
    label: "Basic support / login issue",
    pattern:
      /\bpassword\s*reset\b|\bforgot(?:ten)?\s*(?:my\s*)?password\b|\bcan'?t\s*log\s*in\b|\bcannot\s*log\s*in\b|\blocked\s*out\b|\blog-?in\s*(?:issue|problem|trouble)\b|\busername\s*(?:issue|problem|reset|recovery)\b|\baccount\s*login\b|\bhow\s*do\s*i\s*(?:log\s*in|reset\s*my\s*password)\b/i,
  },
  {
    label: "Wants direct Microsoft support",
    pattern: /\bcontact\s*microsoft\s*support\b|\bmicrosoft\s*support\s*(?:ticket|case|line)\b|\bopen\s*a\s*case\s*with\s*microsoft\b|\bcall\s*microsoft\b|\bmicrosoft\s*technical\s*support\b/i,
  },
  // Per Jack: the goal is a longer-term partner engagement, not a one-off
  // job or free advice — added when tightening M365/Azure.
  {
    label: SMALL_PROJECT_DQ_LABEL,
    pattern:
      /\bone[\s-]?off\s*(?:project|job|gig)\b|\bsmall\s*project\b|\bone[\s-]?time\s*project\b|\bquick\s*(?:project|job|gig)\b|\bshort[\s-]?term\s*project\b|\bfree\s*consult(?:ation|ing)?\b|\bpick\s*(?:your|someone'?s|my)\s*brain\b|\bjust\s*(?:need|want)(?:s|ing)?\s*(?:some\s*)?(?:free\s*)?advice\b|\bquick\s*question\b|\bno\s*budget\b|\bnot\s*looking\s*to\s*(?:hire|engage|pay)\b/i,
  },
  // Per Jack, with real examples: "Nicole Vargas is the owner of this
  // opportunity and Partner: SIS LLC" / "...key to advancing the sales
  // cycle." This is internal CRM/Dynamics 365 Opportunity-record notes
  // describing a deal someone else is ALREADY tracking — third-person
  // pipeline-management language, not a fresh lead's own expressed
  // interest. Excluded regardless of what platform/licensing language
  // happens to also be nearby (e.g. "security posture").
  // A bare "Partner: <name>" line no longer trips it (11/6, per Jack: "fix
  // what is in bad leads"): on the 9/30 and 10/30 exports all 99 rows this
  // rule DQ'd tripped ONLY on that line, inside real BANT notes ("evaluating
  // Dynamics 365 Business Central for 20 users, Budget $26,400").
  {
    label: CRM_OPPORTUNITY_DQ_LABEL,
    pattern:
      /\bowner\s*of\s*this\s*opportunity\b|\bopportunity\s*owner\b|\badvancing\s*the\s*sales\s*cycle\b|\bexecutive\s*engagement\b/i,
  },
];
export const PLACEHOLDER_EMAIL_RE = /^(?:test|noemail|none|na|asdf|example|foo|bar|sample|placeholder|xxx+)@|@(?:test|example)\.(?:com|org|net)$/i;
// Per Jack: "we always make emails with personals like @gmail or @aol etc
// a bad lead" — cross-cutting Auto-DQ like every other DQ_RULES entry,
// EXCEPT scanRowUnified below carves it out into PERSONAL_PROSPECT_LABEL
// instead of a flat DQ when the row's own content already cleared Strong
// Signal on its own merits. A personal-email row that DIDN'T already
// clear Strong Signal (or that trips another DQ rule too) is still a
// plain Bad Lead, same as before.
export const PERSONAL_EMAIL_DQ_LABEL = "Personal email domain";

// Per Jack: "stuff like f1 company partner or something is a bad lead."
// Grounded in real rows from his own 500-row export (see CLAUDE.md's
// "Full Strong Signal audit"): 1st care Palliative and Hospice and
// D'Amico Hospitality had a Comments field containing nothing but
// "F1 / Company Tenant Partner" — a CRM product-code + partner-type
// label, not a person saying anything — yet they cleared Strong Signal
// purely off a msp_primaryproductcodename column hit.
//
// Deliberately a WHOLE-FIELD test, not a substring one like every other
// DQ_RULES entry: a real lead that mentions F1 licenses inside an actual
// sentence ("F1 licenses for 200 frontline workers") must NOT be DQ'd.
// This only fires when the row's free text is nothing BUT that metadata.
export const CRM_METADATA_ONLY_DQ_LABEL = "CRM metadata only, no lead content";
// Label-ish tokens that carry no buying intent on their own. Anything
// left over after stripping these (and punctuation) counts as real content.
const CRM_METADATA_TOKEN_RE =
  /\b(?:f1|f3|e1|e3|e5|g1|g3|g5|company|tenant|partner|customer|account|prospect|lead|contact|reseller|csp|direct|indirect|n\/?a|na|null|none|unknown|tbd|pending)\b/gi;
// A real note runs longer than a field label; this cap keeps the rule off
// genuine prose even if every word in it happened to be on the list above.
const CRM_METADATA_MAX_LEN = 60;
export function isCrmMetadataOnly(text: unknown, company?: unknown): boolean {
  let trimmed = String(text || "").trim();
  // "F1 / US-Rx Care Tenant Partner" — the form drops the customer's own
  // name into the label, which is still only a label. Taken out first.
  const co = String(company || "").trim();
  if (trimmed && co.length >= 3) {
    trimmed = trimmed.replace(new RegExp(co.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), " ").trim();
  }
  // Empty comments aren't this rule's business — a row can legitimately
  // qualify off a product-area column with no notes at all.
  if (!trimmed) return false;
  if (trimmed.length > CRM_METADATA_MAX_LEN) return false;
  const residue = trimmed.replace(CRM_METADATA_TOKEN_RE, " ").replace(/[^a-z0-9]+/gi, " ").trim();
  return residue.length === 0;
}

export interface ResolvedFields {
  firstName?: string;
  lastName?: string;
  fullName?: string;
  title?: string;
  company?: string;
  email?: string;
  workPhone?: string;
  mobilePhone?: string;
  employees?: string;
  productArea?: string;
  comments?: string;
}

/* ------------------------------------------------------------------ */
/* Competitor / peer Auto-DQ                                            */
/* ------------------------------------------------------------------ */
// Per Jack: "if the company is an msp, it partner, microsoft partner,
// computer software or network and security for cloud or tech its going
// to be a bad signal going forward automatically when uploaded and
// enriched."
//
// Wired CIO IS an MSP and a Microsoft partner, so another MSP, IT
// services firm, Microsoft partner or security/cloud vendor is a peer or
// a competitor, not a prospect. This is cross-cutting like every other
// Auto-DQ: it overrides whatever category/tier the row would otherwise
// get, and the lead stays visible and reversible, just excluded from the
// three CSV downloads.
//
// TWO independent signals, deliberately kept apart because they are not
// equally trustworthy:
//
//   1. INDUSTRY, from an enriched company profile (Apollo, or a bulk
//      export import). This is the reliable one — Apollo's industry
//      values are a fixed vocabulary, so matching them is exact rather
//      than a guess. Applied by applyCompetitorDQ (below), which runs
//      AFTER a scan because a profile may not exist at scan time and may
//      only arrive later via enrichment.
//   2. COMPANY NAME, at scan time, from the row itself. This one can
//      only ever be a heuristic, so it is deliberately NARROW: whole
//      phrases that essentially only appear in the name of an IT
//      services business ("managed services", "IT solutions", "cyber
//      security"), never single broad words like "technologies",
//      "systems", "digital" or "solutions", which sit in the names of
//      plenty of manufacturers, clinics and logistics firms.
export const COMPETITOR_DQ_LABEL = "Competitor / IT services company";

// Apollo's own industry vocabulary, matched whole. Adding a value here
// is a real product decision — it disqualifies every company carrying it.
export const COMPETITOR_INDUSTRIES: string[] = [
  "information technology & services",
  "information technology and services",
  "computer software",
  "computer & network security",
  "computer and network security",
  "computer networking",
  "computer hardware",
  "internet",
  "it services and it consulting",
  "cloud computing",
  "managed services",
  "software development",
  "computer software & services",
];

export function isCompetitorIndustry(industry: string | undefined | null): boolean {
  const v = String(industry || "").trim().toLowerCase();
  if (!v) return false;
  return COMPETITOR_INDUSTRIES.includes(v);
}

// Narrow on purpose — see the note above. Every entry is a multi-word
// phrase or an unambiguous acronym.
const COMPETITOR_NAME_RE =
  /\b(software|softworks|saas\b|managed\s+(?:it\s+)?services?(?:\s+provider)?|msp\b|it\s+services|it\s+solutions|it\s+consulting|it\s+support|microsoft\s+partner|gold\s+partner|solution\s+provider|cyber\s*security|network\s+security|network\s+solutions|cloud\s+solutions|cloud\s+services|computer\s+services|computer\s+solutions|tech\s+solutions|technology\s+solutions|technology\s+partners?|systems?\s+integrator|value\s+added\s+reseller|\bvar\b|it\s*(?:&|and)\s*(?:security|cyber\w*|networks?|network\s+services|communications|cloud|telecom\w*)|data\s*cent(?:er|re)\s+(?:systems|solutions|services)|(?!(?:bio|fin|med|agri?|food|clean|edu?|health|legal|ins|prop|reg|nano|aero|auto|pharma|marine|geo|petro|green|ag)tech)\w+tech\s+(?:solutions|services|consulting))\b/i;

export function isCompetitorName(companyName: string | undefined | null): boolean {
  const v = String(companyName || "").trim();
  return v.length > 0 && COMPETITOR_NAME_RE.test(v);
}

/**
 * The lead THEMSELVES says they are a Microsoft partner or an IT company.
 *
 * Per Jack: "make sure if it indicates they are a microsoft partner to push
 * to bad leads", and "yeah if it an it company or mic partner that wants
 * dynamics for themselves bad lead".
 *
 * THE TRAP THIS EXISTS TO AVOID, measured on the real seven-file upload:
 * 59 rows carry "Partner: Microsoft Corporation", which means MICROSOFT is
 * their partner of record — they buy direct, the opposite signal and
 * exactly the kind of lead Jack wants. Only 2 rows say the customer IS a
 * partner. A rule matching "Microsoft partner" anywhere would have dumped
 * 59 good leads to catch 2, so this matches SUBJECT POSITION only: someone
 * saying it ABOUT the customer, never a field naming who their partner is.
 *
 *   "The customer is a Microsoft partner and would like to learn more
 *    about how Dynamics 365 could support..."        -> DQ (Allovus)
 *   "They are a Microsoft partner, comfortable with
 *    implementation..."                              -> DQ (Micro Support)
 *   "Timeline: 3/30/2027 Partner: Microsoft Corporation" -> kept
 */
const LEAD_IS_PARTNER_RE = new RegExp(
  // "<subject> is/are (a) [microsoft] [gold/silver/certified] partner|MSP|reseller|VAR"
  String.raw`\b(?:the\s+)?(?:customer|client|company|account|they|prospect|this\s+(?:company|account|customer))\s+(?:is|are)\s+(?:also\s+)?(?:a|an)?\s*` +
  String.raw`(?:microsoft\s+)?(?:gold\s+|silver\s+|certified\s+|solutions?\s+|cloud\s+)?` +
  String.raw`(?:partner|reseller|msp|csp|var|managed\s+service\s+provider|it\s+(?:services\s+)?(?:company|firm|provider)|software\s+(?:company|firm|vendor|developer|business|house|startup)|saas\s+(?:company|provider|vendor|startup)|(?:it|tech(?:nology)?)\s+(?:services\s+)?(?:consultancy|consulting\s+firm))\b` +
  // ...or a first-person claim in a quoted customer note.
  String.raw`|\bwe\s+are\s+(?:a|an)\s+(?:microsoft\s+)?(?:gold\s+|silver\s+|certified\s+)?(?:partner|reseller|msp|csp)\b`,
  "i",
);

/** True when the row's own words say the LEAD is a partner / IT company. */
export function leadClaimsToBePartner(text: string | undefined | null): boolean {
  return LEAD_IS_PARTNER_RE.test(String(text || ""));
}

/**
 * The email domain read as TEXT — the scanner has no network, so it cannot
 * look a domain up. Per Jack: "just run the company domain to check when
 * scanning". A domain like "cloudservicesmsp.com" says the same thing a
 * company called that would, so the same narrow patterns apply to it.
 *
 * Domain labels run words together, so the phrase patterns in
 * COMPETITOR_NAME_RE will not match a domain directly. These are the
 * unspaced forms, and they are deliberately the LONG ones only: a domain
 * containing "it" or "tech" says nothing, while "managedservices" does.
 */
const COMPETITOR_DOMAIN_RE =
  /(software|softworks|managedservices?|itservices|itsolutions|itconsulting|itsupport|msp\d*\.|cybersecurity|networksolutions|cloudsolutions|cloudservices|techsolutions|technologysolutions|computerservices|systemsintegrat)/i;

/** True when the email DOMAIN reads as an IT services business. Free
 *  providers are skipped — a gmail address says nothing about an employer. */
export function isCompetitorDomain(email: string | undefined | null): boolean {
  const d = getEmailDomain(email);
  if (!d || isFreeEmailDomain(d)) return false;
  return COMPETITOR_DOMAIN_RE.test(d.replace(/[.-]/g, (m) => (m === "-" ? "" : ".")));
}

/** A company name reduced to its distinctive words: "Moser Consulting, Inc."
 *  -> "moser consulting". */
function companyCore(name: unknown): string {
  return String(name || "").toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b(?:inc|llc|l\.l\.c|ltd|limited|corp|corporation|co|company|plc|lp|llp|pllc|pc|group|the)\b\.?/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}
/** 11/9, per Jack ("execute" on the Sep/Oct audit, Moser Consulting): the
 *  row names the lead's OWN company as the partner of record — in the notes
 *  ("Partner: Moser Consulting") or as the Product Area value. A company that
 *  is its own partner is a partner, not a prospect. */
function namesItselfAsPartner(resolved: ResolvedFields): boolean {
  const co = companyCore(resolved.company);
  if (co.length < 4) return false;
  const same = (x: string) => { const p = companyCore(x); return p.length >= 4 && (p === co || (p.length >= 6 && (co.startsWith(p + " ") || p.startsWith(co + " ")))); };
  const pa = String(resolved.productArea || "").trim();
  if (pa && !/\b(?:microsoft|dynamics|azure|m365|o365|office|power|copilot|intune|teams|direct)\b/i.test(pa) && same(pa)) return true;
  const re = /\bpartner(?:\s+(?:of\s+record|name|account))?\s*(?:on\s+record)?\s*[:\-]\s*([A-Za-z0-9][^.;|\n]{2,60})/gi;
  const text = String(resolved.comments || "");
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const cand = m[1].split(/\s{2,}|\s+(?:timeline|budget|authority|need|stage|status|owner|close)\b/i)[0];
    if (same(cand)) return true;
  }
  return false;
}
/** 11/9 (TAT Technologies on a nexustek.com address): the contact's email is
 *  at a DIFFERENT company whose domain reads as an IT firm — an MSP working
 *  on a client's behalf, not the client. Narrow on purpose: the domain must
 *  carry an IT word and share nothing with the company name. */
const IT_DOMAIN_WORD_RE = /(?:tek|techno\w*|cyber\w*|itsolutions|itservices|itsupport|itgroup|itpartners|managedit|msp|netsolutions|networksolutions|cloudsolutions|cloudservices|systemsintegrat\w*)/i;
function onItFirmDomain(resolved: ResolvedFields): boolean {
  const d = getEmailDomain(resolved.email);
  if (!d || isFreeEmailDomain(d)) return false;
  const label = d.split(".").slice(-2, -1)[0] || "";
  if (!IT_DOMAIN_WORD_RE.test(label)) return false;
  const co = companyCore(resolved.company).replace(/\s+/g, "");
  if (!co) return false;
  const words = companyCore(resolved.company).split(" ").filter((w) => w.length >= 3);
  // Shares any real word (or its first 4 letters) with the company: their own domain.
  if (words.some((w) => label.includes(w) || label.includes(w.slice(0, 4)))) return false;
  if (co.includes(label) || label.includes(co.slice(0, 5))) return false;
  // Initials ("tat" for TAT Technologies) count as their own domain too.
  const initials = companyCore(resolved.company).split(" ").map((w) => w[0]).join("");
  if (initials.length >= 2 && label.startsWith(initials)) return false;
  return true;
}

/**
 * 12/10, per Jack: "If it ever says microsoft is the company its a bad lead
 * or amazon or someone like that", then three partners named in the same
 * breath: "VELOSIO also is a known partner", "western computer", "cdw".
 *
 * Two kinds of company that can never be a prospect — the platform vendor
 * itself (you do not sell Microsoft licensing to Microsoft) and a known
 * Microsoft partner or reseller (a peer, the same reasoning as the
 * competitor rule above).
 *
 * THE TRAP THIS EXISTS TO AVOID, measured on 3,652 real contacts from
 * Jack's own uploads: 36 of them sit on a "<their-own-name>.onmicrosoft.com"
 * or ".onmicrosoft.us" address — spineandjoints, faithchristianacademy,
 * keplerdefense. That is an M365 TENANT domain, which means they are a
 * Microsoft customer: the strongest buying signal there is. A rule matching
 * "microsoft" anywhere in a domain would have destroyed all 36. Not one
 * real contact was at microsoft.com, amazon.com, cdw.com, velosio.com or
 * westerncomputer.com.
 *
 * So: the NAME is matched WHOLE (after companyCore strips Inc/LLC/Corp),
 * and the DOMAIN only as that registered domain or a subdomain of it,
 * never as a substring. "Amazon Hose & Rubber" and "Oracle Lighting" are
 * real businesses and stay leads.
 */
export const VENDOR_DQ_LABEL = "Vendor or known partner, not a prospect";

/** Matched WHOLE against the company's core name. Adding a line here is a
 *  real product decision: it disqualifies every lead at that company. */
export const VENDOR_COMPANY_NAMES: string[] = [
  // The platform vendors themselves — Jack's "microsoft ... or amazon or
  // someone like that". Each is listed with the variants companyCore
  // cannot reduce ("Amazon.com, Inc." -> "amazon com").
  "microsoft", "amazon", "amazon com", "amazon web services", "aws",
  "google", "alphabet", "oracle", "salesforce", "sap", "ibm",
  // Known Microsoft partners / resellers / distributors. The first three
  // are Jack's own; the rest appear as a partner of record in his files.
  "velosio", "western computer", "cdw", "cdw government", "cdw g",
  "shi", "shi international", "insight enterprises", "crayon",
  "softwareone", "software one", "dell", "dell marketing",
  "sentinel technologies", "netwize", "nexustek", "rkon", "udt",
  "moser consulting", "encore business solutions", "executech",
  "folio3", "eide bailly", "ampcus", "prutech solutions", "gisi",
];

/** Brands with no ordinary English meaning, where a name that STARTS with
 *  one is the same company ("Microsoft Federal"). Deliberately tiny: a
 *  prefix rule on "amazon" or "oracle" would eat a real business. */
const VENDOR_NAME_PREFIXES = ["microsoft", "velosio"];

/** Registered domains. Matched as the domain itself or a subdomain of it.
 *  NEVER as a substring — see the note above on ".onmicrosoft.com". */
export const VENDOR_DOMAINS: string[] = [
  "microsoft.com", "amazon.com", "aws.amazon.com", "google.com",
  "oracle.com", "salesforce.com", "sap.com", "ibm.com",
  "cdw.com", "velosio.com", "westerncomputer.com", "shi.com",
  "insight.com", "crayon.com", "softwareone.com", "dell.com",
];

/** True when the LEAD'S OWN COMPANY is a platform vendor or a known partner. */
export function isVendorOrKnownPartner(
  companyName: string | undefined | null,
  email?: string | undefined | null,
): boolean {
  const core = companyCore(companyName);
  if (core) {
    if (VENDOR_COMPANY_NAMES.includes(core)) return true;
    if (VENDOR_NAME_PREFIXES.some((p) => core.startsWith(p + " "))) return true;
  }
  const d = getEmailDomain(email);
  if (d && !isFreeEmailDomain(d)) {
    const dl = d.toLowerCase();
    if (VENDOR_DOMAINS.some((v) => dl === v || dl.endsWith("." + v))) return true;
  }
  return false;
}

/** An explicit COMPANY SIZE of 1-4 (employees, staff, a 3-person firm,
 *  "company of 2"), with no bigger headcount stated anywhere in the same row.
 *  11/9, per Jack ("execute" on the Sep/Oct audit): under 5 is about how big
 *  the company is, never how many licences they want. "Power Automate - 1
 *  user" at MONARCH STEEL is a small ask, not a small company; that case is
 *  capped at Needs Review in scanRowUnified (smallLicenceAsk), not a Bad Lead. */
const SMALL_COUNT_RE = /(?<![\d.,$])\b([1-4]|one|two|three|four)\s*-?\s*(?:full[\s-]*time\s+)?(?:employees?|staff\s+members?|(?:person|man|people|employee)\s+(?:company|business|firm|shop|operation|office|practice))\b|\b(?:company|business|firm|shop|practice)\s+(?:of|with)\s+(?:only\s+|just\s+)?([1-4]|one|two|three|four)\s*(?:employees?|people|staff|persons?)?\b(?![\d.,])|\b(?:employees?|employee\s+count|headcount|company\s+size)\s*[:\-–]\s*([1-4])\b(?![\d.,])/i;
const BIG_COUNT_RE = /(?<![\d.,$])\b(?:[5-9]|[1-9]\d{1,5}|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|forty|fifty|hundreds?|thousands?)\+?\s*-?\s*(?:named\s+)?(?:users?|seats?|licen[cs]es?|employees?|people|persons?|staff|workers|members|devices|endpoints|locations)\b|\b(?:users?|seats?|licen[cs]es?|employees?)\s*[:\-–]\s*(?:[5-9]|[1-9]\d{1,5})\b/i;
/** A licence ask of 1-4 with no bigger headcount in the row. */
const SMALL_LICENCE_RE = /(?<![\d.,$])\b([1-4]|one|two|three|four)\s*-?\s*(?:named\s+)?(?:users?|seats?|licen[cs]es?)\b|\b(?:users?|seats?|licen[cs]es?)\s*[:\-–]\s*([1-4])\b(?![\d.,])|[-–]\s*([1-4])\s*(?:users?|seats?)?\s*$/i;
export function underFiveCompany(text: string, employees?: string): boolean {
  const t = String(text || "").replace(/\s+/g, " ");
  if (BIG_COUNT_RE.test(t)) return false;
  // The file's own Number of Employees column, when it states 1-4.
  const e = String(employees ?? "").trim();
  if (/^[1-4]$/.test(e)) return true;
  if (/^\d+$/.test(e) && Number(e) >= 5) return false;
  return SMALL_COUNT_RE.test(t);
}
function smallLicenceAsk(text: string, licCount: number | null | undefined, employees?: string): boolean {
  const t = String(text || "").replace(/\s+/g, " ");
  if (BIG_COUNT_RE.test(t)) return false;
  if (/^\d+$/.test(String(employees ?? "").trim()) && Number(employees) >= 5) return false;
  return (licCount != null && licCount >= 1 && licCount < 5) || SMALL_LICENCE_RE.test(t);
}
function getDQReasons(combinedText: string, resolved: ResolvedFields): string[] {
  const reasons: string[] = [];
  for (const rule of DQ_RULES) if (ACTIVE_DQ_LABELS.has(rule.label) && rule.pattern.test(combinedText)) reasons.push(rule.label);
  if (underFiveCompany(combinedText, resolved.employees) && !reasons.includes(UNDER_FIVE_DQ_LABEL)) reasons.push(UNDER_FIVE_DQ_LABEL);
  // A sub-threshold seat count is NOT a disqualification. Per Jack, on his
  // own example ("Service - Copilot Studio - 2 users"): "this is low
  // anything like this is low, the only reason it could be worth engaging
  // still if the company is large enough and a right industry but dont
  // filter that here." A rule saying no (not interested, a competitor, a
  // personal address) is a Bad Lead; a small number is just small. It lands
  // at Low priority instead — visible, workable, and still out of the three
  // Strong Signal downloads, which only ever carry the top band.
  // 11/6: missing company, placeholder email, personal email and
  // CRM-metadata-only no longer make a Bad Lead (see ACTIVE_DQ_LABELS).
  // Company-NAME signal only. The far more reliable industry signal needs
  // an enriched profile, which detection has no access to — see
  // applyCompetitorDQ, run right after a scan and again after enrichment.
  // Three independent company-side signals, none of which needs a network
  // call: the company NAME, the email DOMAIN read as text, and the row's
  // own words saying the customer IS a partner / IT company. The far more
  // reliable industry signal needs an enriched profile, which detection has
  // no access to — see applyCompetitorDQ, run right after a scan and again
  // after enrichment.
  if (isCompetitorName(resolved.company as string)
      || isCompetitorDomain(resolved.email as string)
      || leadClaimsToBePartner(combinedText)
      || namesItselfAsPartner(resolved)
      || onItFirmDomain(resolved)) {
    reasons.push(COMPETITOR_DQ_LABEL);
  }
  // 12/10: the lead's own company IS Microsoft, a hyperscaler, or a known
  // partner (Velosio, Western Computer, CDW). Main Scanner only, like every
  // other rule in this file.
  if (isVendorOrKnownPartner(resolved.company as string, resolved.email as string)) {
    reasons.push(VENDOR_DQ_LABEL);
  }
  return reasons;
}

/**
 * Every Bad Lead reason that can fire today, in the order getDQReasons
 * tests them, with a plain line on what each one reads.
 *
 * This exists so the Documentation tab lists the LIVE rules rather than a
 * retyped copy of them: a rule retired from ACTIVE_DQ_LABELS drops off the
 * page by itself, and a new one has to be added here to be missing from it.
 * CLAUDE.md's own rule for that page is that prose restating a constant is
 * a bug, and this is how the Bad Lead half obeys it.
 */
const DQ_READS: Record<string, string> = {
  [PURCHASE_DONE_DQ_LABEL]: "The notes say the deal is already bought, or pending payment.",
  [UNDER_FIVE_DQ_LABEL]: "The COMPANY is 1 to 4 people, from its own words or the Number of Employees column. A licence ask of 1 to 4 seats is a different rule, and that one is Low priority rather than a Bad Lead.",
  [COMPETITOR_DQ_LABEL]: "An IT services firm, an MSP, or a software company, read from the company name, the email domain, the row saying so, or an enriched industry. They are a peer, not a prospect.",
  [VENDOR_DQ_LABEL]: "The lead's own company is Microsoft, another platform vendor, or a named partner such as Velosio, Western Computer or CDW.",
};
export const BAD_LEAD_RULES: { label: string; reads: string }[] = [
  // The DQ_RULES half first, in the order getDQReasons tests them, then the
  // company-side rules it pushes directly. UNDER_FIVE_DQ_LABEL is in BOTH
  // (a DQ_RULES pattern and its own underFiveCompany check), so the second
  // pass skips anything already listed — otherwise the page printed it
  // twice. Caught by docs-rules counting documented against active.
  ...DQ_RULES.filter((r) => ACTIVE_DQ_LABELS.has(r.label)).map((r) => ({
    label: r.label,
    reads: DQ_READS[r.label]
      ?? "The notes say no: unsubscribe, do not contact, remove me, went with someone else.",
  })),
  ...[UNDER_FIVE_DQ_LABEL, COMPETITOR_DQ_LABEL, VENDOR_DQ_LABEL]
    .filter((l) => !ACTIVE_DQ_LABELS.has(l))
    .map((l) => ({ label: l, reads: DQ_READS[l] })),
];

/** Reasons still defined, and still shown on rows that carry them from an
 *  earlier scan, that no longer disqualify anything. */
export const RETIRED_DQ_LABELS: string[] =
  DQ_RULES.filter((r) => !ACTIVE_DQ_LABELS.has(r.label)).map((r) => r.label)
    .concat([PERSONAL_EMAIL_DQ_LABEL, CRM_METADATA_ONLY_DQ_LABEL]);

/* ------------------------------------------------------------------ */
/* Unified scan — runs both engines, resolves to one product line       */
/* ------------------------------------------------------------------ */
export interface ScanResult {
  categories: CategoryKey[];
  autoCategory: CategoryKey;
  category: CategoryKey; // mutable — manual reassignment changes this
  tier: Tier;
  /** The 0–100 score, built from the Strong Signal indicators this scan
   *  already computed. Ranking and display only — it never decides tier. */
  mainScore: MainScore;
  /** High / Medium / Low / Bad Leads. High == cleared the promotion gate,
   *  so this tags leads without redrawing any line. See priorityOf.
   *  NOT to be confused with ResultRow.priority, which is the MANUAL star
   *  a person sets by hand — different concept, hence the distinct name. */
  priorityBand: Priority;
  dqReasons: string[];
  licensing: LicensingResult | null;
  platform: { snippet: string } | null;
  notesSummary: string;
  // Highest Dynamics 365 seat/user/license count stated, if any — null
  // means none was stated, never a guessed 0. See "Dynamics 365 seat-count
  // ranking" in CLAUDE.md.
  dynamicsSeatCount: number | null;
  // 0 = Business Central/ERP, 1 = Sales/CRM, 2 = no specific module named —
  // see "Dynamics 365 module-type ranking" in CLAUDE.md.
  dynamicsModuleTier: number;
  // True for a Google Workspace/G Suite -> Microsoft 365 migration lead,
  // or any other migration-flavored lead already qualifying as Strong
  // Signal within M365/Azure — drives the Scanner's separate Google->
  // Microsoft tab within the M365/Azure category (see "Google -> Microsoft
  // view" in CLAUDE.md). Doesn't change category/bucket/export — still
  // exactly one of the two active categories, still one of the two
  // download files.
  isGoogleToMicrosoft: boolean;
  // TOP PRIORITY. A literal Google Workspace / G Suite -> Microsoft 365
  // move, and only that - see isGoogleWorkspaceMigration on PlatformHit.
  // Per Jack these are the huge opps, so they carry a badge and sort to
  // the top of the results table and of every Main Scanner download.
  // Like every other flag here it does NOT change category, tier, bucket
  // or which download a lead lands in - only the order and the badge.
  isGoogleWorkspaceMigration: boolean;
  // TOP PRIORITY, the other way in. They are shopping for a partner / MSP
  // / CSP / consultant, or want an ongoing IT relationship - per Jack,
  // pinned alongside the Google migrations. Same contract: badge and
  // order only, never category, tier, bucket or which file it downloads in.
  isPartnerSeeking: boolean;
  // The row states they want a partner, anywhere in its notes — the same
  // confirmed-ask rule as the ⚑ badge (partnerAskMatch), read over the
  // whole note rather than one hit's window, and never when they say they
  // want to buy direct. Per Jack: "filter by … if someone states they want
  // a partner". Drives the Scanner filter only; changes nothing else.
  wantsPartner: boolean;
  // True for a Business Central lead — drives the Scanner's separate
  // Business Central tab within the Dynamics 365 category (see "Business
  // Central view" in CLAUDE.md). Doesn't change category/bucket/export.
  isBusinessCentral: boolean;
  // True for a "Sales"/"CRM" Dynamics 365 lead — drives the Scanner's
  // separate Sales / CRM tab, same pattern as isBusinessCentral.
  isSalesCrm: boolean;
  // Dynamics 365 row on the Power Platform view tab (2026-11-22).
  isPowerPlatform: boolean;
  // Azure Document Intelligence named in the notes: part of the merged
  // "Migrations & Document Intelligence" M365 / Azure view tab.
  isDocumentIntelligence: boolean;
  // True when this row's email is on a free/personal provider (gmail,
  // aol, etc.) but its OWN content already cleared Strong Signal — see
  // PERSONAL_EMAIL_DQ_LABEL/PERSONAL_PROSPECT_LABEL above. Carved out of
  // Auto-DQ instead of being a flat Bad Lead: stays in its normal
  // category/tier, just visibly tagged. Never true for a row that DIDN'T
  // clear Strong Signal on its own, or that trips another DQ rule too —
  // those stay plain Bad Leads.
  isPersonalProspect: boolean;
}

export function scanRowUnified(row: Record<string, unknown>, columns: string[], resolved: ResolvedFields, overrides: RuleOverrides = DEFAULT_RULE_OVERRIDES): ScanResult | null {
  const licensing = scanRowLicensing(row, columns, overrides.qualifyThreshold);
  const platform = scanRowPlatform(row, columns, resolved.comments || null, resolved.productArea || null, overrides.customKeywords);
  if (!licensing && !platform) return null;

  const categorySet = new Set<CategoryKey>();
  if (platform) {
    // Azure-flavored migration language used to get redirected into the
    // separate Power BI/Azure/Fabric bucket instead of the generic
    // Migration one — now a no-op, since both roll into "m365Tenant"
    // either way after the category merge (see CLAUDE.md).
    platform.hits.forEach((h) => {
      const key = PLATFORM_LABEL_TO_KEY[h.category];
      if (key) categorySet.add(key);
    });
  }
  let licensingTier: Tier | null = null;
  if (licensing) {
    categorySet.add("m365Tenant");
    licensingTier = licensing.status === "qualified" ? "signal" : "mention";
  }
  if (categorySet.size === 0) return null;
  const categories = [...categorySet];
  // Dynamics wins a tie — but not on a bare "ERP"/"CRM" alone. Per Jack's
  // real row: an Azure migration lead whose note also said "CRM is Zoho"
  // filed as Dynamics 365. When every Dynamics hit is just the generic word
  // and the row has a real M365/Azure hit, M365/Azure is the lead.
  const dynHits = platform?.hits.filter((h) => h.category === "Dynamics 365") ?? [];
  const genericDynOnly = dynHits.length > 0 && dynHits.every((h) => h.genericDynamics);
  let autoCategory: CategoryKey = genericDynOnly && categorySet.has("m365Tenant")
    ? "m365Tenant"
    : CATEGORY_PRIORITY.find((k) => categorySet.has(k)) || categories[0];
  let tier: Tier = (platform && platform.tier === "signal") || licensingTier === "signal" ? "signal" : "mention";

  // The hardest evidence available, stated as fact rather than as intent:
  // named Microsoft SKUs and a confirmed seat count are things the row
  // actually says, unlike a category description.
  const licensingFacts = licensing
    ? [licensing.hits.map((h) => h.count != null ? `${h.matched} (${h.count})` : h.matched).join(", "),
       licensing.count ? `${licensing.count} seats stated` : ""].filter(Boolean).join(", ")
    : "";

  let notesSummary: string;
  if (platform) {
    notesSummary = platform.notesSummary;
    // The platform side could not quote the row, but the licensing side
    // extracted real facts from it. Prefer the facts. This is the ACG case:
    // the engine HAD "Microsoft Copilot, 451 seats" in hand and threw it
    // away for a generic tenant-support blurb naming a Google migration
    // that was never mentioned.
    if (licensingFacts && isDerivedSummary(notesSummary)) {
      notesSummary = fallbackSummary(platform.categories, licensingFacts);
    }
  } else {
    const scrubbed = summarizeFromSnippets([licensing!.snippet], []);
    notesSummary = scrubbed || fallbackSummary([], licensingFacts);
  }

  // THE SNIPPET MUST SHOW THE EVIDENCE THAT QUALIFIED THE ROW.
  //
  // Per Jack, three times: "the matched snippets are not good." The
  // platform and licensing engines pick their text independently, so a row
  // that cleared the bar on a real 40-seat count could still quote a
  // different sentence about the same product — "Service - Copilot Studio
  // - 2 users." — and read as a High lead justified by a 2-seat deal.
  //
  // So when a CONFIRMED qualifying count is what carried the row, and the
  // chosen summary does not contain that number, re-quote from the
  // licensing engine's own winning window instead. Only swaps when the
  // replacement actually shows the count, so a row with no quotable
  // sentence keeps its honest derived summary rather than trading one
  // wrong quote for another.
  if (licensing && licensing.status === "qualified" && licensing.count != null) {
    const countRe = new RegExp(`\\b${licensing.count}\\b`);
    if (!countRe.test(notesSummary)) {
      // Quote the sentence that actually carries the number, out of the
      // licensing engine's own winning window. If no clean sentence there
      // states it — the count sits in a fragment, or in a sentence carrying
      // an email/phone/date we never quote — fall back to the labelled
      // derived summary, which states the seat count as a fact. Either way
      // the number the reader sees is the number that qualified the row.
      // Search the WHOLE note before the winning window: the window is
      // only +/-65 chars, so it routinely cuts the very sentence that
      // states the count in half, and a half sentence is not quotable.
      const findUnit = (text: string) =>
        splitIntoUnits(text)
          .map((s) => cleanText(s))
          .find((s) => s && countRe.test(s) && !hasForbiddenContent(s));
      const quoted =
        findUnit(cleanText(resolved.comments)) || findUnit(licensing.snippet);
      notesSummary = quoted
        ? normalizeSentence(quoted)
        : fallbackSummary(platform ? platform.categories : [], licensingFacts);
    }
  }


  const combinedForDQ = columns.map((c) => String(row[c] ?? "")).join("   ");
  // Per Jack (2026-11-22): Power Platform is its own product line "unless it
  // says dynamics in the note". The match and every grading rule stay the
  // Dynamics ones (dynLike below), so a Power Platform lead grades exactly as
  // it did before; only the product line (chip, download file) moves.
  const ppNote = stripScorecard(String(resolved.comments ?? "").trim());
  const ppSaid = ppNote ? `${ppNote}   ${resolved.productArea || ""}` : stripScorecard(combinedForDQ);
  if (autoCategory === "dynamics365" && POWER_PLATFORM_RE.test(ppSaid) && !DYNAMICS_NAMED_RE.test(ppNote || stripScorecard(combinedForDQ))) {
    autoCategory = "powerPlatform";
    const i = categories.indexOf("dynamics365");
    if (i >= 0) categories[i] = "powerPlatform";
  }
  const dynLike = autoCategory === "dynamics365" || autoCategory === "powerPlatform";
  // Azure Document Intelligence, for the merged M365 / Azure view tab.
  const isDocumentIntelligence = DOCUMENT_INTELLIGENCE_RE.test(ppSaid);
  let dqReasons = getDQReasons(combinedForDQ, resolved);
  // 11/9: a licence count of 1-4 is no longer a Bad Lead (under 5 is company
  // size only). It caps the row at Needs Review below (smallLicenceAsk).
  // THE SEAT FLOOR IS A LICENSING RULE ONLY. IT DOES NOT APPLY TO DYNAMICS.
  //
  // Per Jack, two rulings that look contradictory and are not:
  //   "Service - Copilot Studio - 2 users. this is low anything like this
  //    is low"                                              -> Low
  //   "(30) ▼ Sales & Distributions-Dynamics ERP-5 Users.
  //    THIS IS STRONG NOT NEEDS REVIEW"                     -> Strong Signal
  //
  // The difference is what is being sold, not how big the number is. A
  // licensing deal IS the seats — three seats of Business Standard is a
  // tiny deal and always will be. An ERP or CRM implementation is a
  // PROJECT, and its value is not seat-proportional: a five-user Business
  // Central rollout is a real engagement. So a confirmed sub-threshold
  // count from the LICENSING engine still pulls the tier down, and a
  // Dynamics seat count never does — it stays what it always was, a
  // ranking key for the module-tier sort.
  //
  // This settles the question CLAUDE.md had carried open for several
  // sessions ("whether Dynamics should share the seat floor is his product
  // decision"). It is also why Conrey Electric — a 10-seat Business
  // Central deal Jack personally re-promoted — was always safe: it was
  // never the threshold that protected it, it is that the rule should not
  // have reached Dynamics at all.
  //
  // Dropping this for licensing too would NOT work, and that is worth
  // keeping: the platform engine qualifies "Copilot Studio - 2 users" on
  // its own gate (LICENSE_COUNT_RE sees a real "N users" phrase), so with
  // no demotion it comes out Strong Signal. The count has to actually pull
  // the tier down for the licensing case.
  const subThreshold = !!(licensing && licensing.status === "dq");
  // A Google -> Microsoft move is never demoted by seat count, the Dynamics
  // new-platform test or the small-project rule. Per Jack: "if theyre on
  // google thats a lead" and "make sure no google migration leads slip
  // through". It is a migration project, not a licensing deal, so the same
  // reasoning that exempts Dynamics from the seat floor applies. Every other
  // Auto-DQ (not interested, competitor, CRM opportunity notes, happy with
  // current provider, ...) still wins.
  const googleLead = !!platform?.isGoogleWorkspaceMigration;
  // Per Jack: "those are hot leads" — any Google tag is Strong Signal.
  if (googleLead) tier = "signal";
  // 11/6: no more seat-floor demotion — under 5 is a Bad Lead (getDQReasons),
  // and 5 or more with a stated want is Strong (below).
  // Per Jack: "dynamics leads have to have a signal indicating it is truly
  // about a new platform". A Dynamics lead stays Strong only when the notes
  // show they are moving onto a platform — see newPlatformSignal. Without
  // one it is Needs Review: still visible, still filed under Dynamics.
  if (tier === "signal" && dynLike && !googleLead && !newPlatformSignal(resolved.comments)) tier = "mention";
  // The other direction. Per Jack: "alot of the needs review for dynamics
  // from august and september should be strong". The Dynamics hit's own
  // Strong test only knew trigger words and seat counts, so "wants to use
  // Dynamics 365 CRM for their sales team ... get a quote, and see a product
  // demo" sat at Needs Review. A Dynamics lead now goes Strong when the
  // notes show the move (newPlatformSignal: evaluating, wants, would like,
  // a quote, a demo, pricing ... beside the platform), or when Product Area
  // is a Dynamics code and the note is the short inbound line naming the
  // product ("Dynamics 365 Business Central", "Dynamic ERP"). Campaign
  // names never count. Every Auto-DQ still wins.
  if (tier === "mention" && dynLike && !subThreshold) {
    const said = withoutCampaignCodes(String(resolved.comments ?? ""));
    if (newPlatformSignal(said) || dynamicsInboundLine(said, resolved.productArea)) tier = "signal";
  }
  // Per Jack (11/6): "anything to do with microsoft dynamics is a strong
  // lead". This replaces the 10-13 "must be about a new platform" demotion
  // and the 11-05 intent promotion above for every row that actually names
  // a Dynamics product — in the notes, or as a Product Area code with real
  // notes behind it. What stays out, per his earlier calls: Dynamics seen
  // only as Microsoft's propensity scorecard verdict, a campaign name, a
  // "has X: yes" flag, the bare word ERP/CRM, or a Product Area code over
  // empty notes. Every Auto-DQ still wins (below).
  const realDynamics = dynHits.some((h) => !h.genericDynamics && (!h.fromProductArea || h.hasTrigger));
  if (dynLike && realDynamics) tier = "signal";
  // ...except a note that is nothing but the product name. Per Jack (11/6):
  // "if it just straight up says dynamics crm like needs review does yeah
  // leave it there", "those lots of time are inaccurate lead".
  if (dynLike && !googleLead && bareDynamicsMention(resolved.comments)) tier = "mention";
  // Per Jack (11/6): a customer asking for a partner is Strong ("yes this
  // is strong"). A confirmed sub-threshold licensing count still pulls it
  // to Needs Review — "Copilot Studio - 2 users ... this is low".
  if (platform?.isPartnerSeeking) tier = "signal";
  if (tier === "mention" && autoCategory === "m365Tenant" &&
      m365WantSignal(resolved.comments, 5)) tier = "signal";
  // Per Jack (11/6): "if they want to purchase licenses yes strong lead".
  if (tier === "mention" && LICENSE_PURCHASE_RE.test(withoutCampaignCodes(String(resolved.comments ?? combinedForDQ)))) tier = "signal";
  // 11/9, per Jack ("execute" on the Sep/Oct audit): a row whose note says
  // the deal was lost or reversed ("decided to stay on QuickBooks", "the
  // project is cancelled") is Needs Review, not Strong. Same test that makes
  // the note read "Looked at … Reversed: …" / "Row reverses: …", so the
  // grade and the note always agree. A Google lead keeps its Strong (his
  // 10-16 rule: staying on Google still means they are on Google).
  if (tier === "signal" && !googleLead && reversalClause(cleanText(resolved.comments) || combinedForDQ)) tier = "mention";
  // 11/9: a licence ask of 1-4 ("Service - Copilot Studio - 2 users",
  // "Power Automate - 1 user") is small, not a small company: Needs Review,
  // never a Bad Lead. A bigger headcount anywhere in the row, or a Number of
  // Employees of 5+, lifts the cap. Dynamics is exempt (a project, not a
  // seat deal), and so are a Google move and a partner ask.
  if (tier === "signal" && !dynLike && !googleLead && !platform?.isPartnerSeeking &&
      smallLicenceAsk(String(resolved.comments ?? ""), licensing?.count, resolved.employees)) tier = "mention";
  // A Google lead also survives the CRM-opportunity rule: on Jack's 9/30
  // file every real Google row was a Microsoft seller's opportunity note,
  // and all of them were landing in Bad Leads.
  if (googleLead) dqReasons = dqReasons.filter((r) => r !== SMALL_PROJECT_DQ_LABEL && r !== CRM_OPPORTUNITY_DQ_LABEL);
  // Personal-email carve-out: if the ONLY DQ reason is a free/personal
  // email domain AND the row already cleared Strong Signal on its own
  // content, don't DQ it — tag it PERSONAL_PROSPECT_LABEL and let it
  // stay in its normal category/tier instead. Any other DQ reason present
  // (alone or alongside the personal-email one) still DQs the row as
  // usual — cross-cutting Auto-DQ always wins, same as every other rule.
  let isPersonalProspect = false;
  if (dqReasons.length === 1 && dqReasons[0] === PERSONAL_EMAIL_DQ_LABEL && tier === "signal") {
    isPersonalProspect = true;
    dqReasons = [];
  }
  // 11/6: a personal address no longer makes a Bad Lead, but a Strong lead
  // on one is still tagged Personal Prospect so it reads as one.
  { const d = getEmailDomain(resolved.email); if (tier === "signal" && dqReasons.length === 0 && d && isFreeEmailDomain(d)) isPersonalProspect = true; }
  if (dqReasons.length > 0) tier = "dq";

  // Per Jack: "Score main scanner leads now using all the strong signal
  // indicators and rules we have set and lets start doing that."
  //
  // The engine below has existed and been documented for a while with no
  // callers. This is the call. It reads only indicators the scan already
  // computed, so the score is a VIEW of the existing rules rather than a
  // second, competing opinion — and `priorityOf` keeps High == cleared the
  // promotion gate, so the three downloads, Lead Library filing and
  // History all still see exactly the set they saw before.
  const hotKind: MainScoreInput["hotKind"] =
    DOCUMENT_INTELLIGENCE_RE.test(combinedForDQ) ? "docIntelligence"
      : APP_BUILD_RE.test(combinedForDQ) ? "appBuild"
      : ONGOING_PARTNER_RE.test(combinedForDQ) || PARTNER_ENGAGEMENT_RE.test(combinedForDQ) ? "partner"
      : SECURITY_DESIGN_RE.test(combinedForDQ) ? "security"
      : "none";
  const scoreEmailDomain = getEmailDomain(resolved.email);
  const mainScore = scoreMainLead({
    tier,
    isGoogleWorkspaceMigration: platform ? platform.isGoogleWorkspaceMigration : false,
    isPartnerSeeking: platform ? platform.isPartnerSeeking : false,
    isGoogleToMicrosoft: platform ? platform.isGoogleToMicrosoft : false,
    isBusinessCentral: platform ? platform.isBusinessCentral : false,
    isSalesCrm: platform ? platform.isSalesCrm : false,
    dynamicsModuleTier: platform ? platform.dynamicsModuleTier : 2,
    dynamicsSeatCount: platform ? platform.dynamicsSeatCount : null,
    licensingCount: licensing ? licensing.count ?? null : null,
    hasNamedSku: !!licensing && licensing.hits.length > 0,
    hotKind,
    hasPhone: !!String(resolved.workPhone || resolved.mobilePhone || "").trim(),
    hasEmail: !!String(resolved.email || "").trim(),
    hasCompany: !!String(resolved.company || "").trim(),
    personalEmail: !!scoreEmailDomain && isFreeEmailDomain(scoreEmailDomain),
    qualifyThreshold: overrides.qualifyThreshold,
  });
  // Needs Review splits here. `subThreshold` is the same confirmed count
  // that pulled the tier down two blocks up — a real deal that is simply
  // small. `namesSpecificProduct` is a licensing SKU hit or an identified
  // Dynamics module (tier 2 is "everything else", i.e. Dynamics matched but
  // no module was named). Small, or generic, is Low; specific is Medium.
  const priorityBand = priorityOf({
    tier,
    subThreshold: !!subThreshold,
    namesSpecificProduct:
      (!!licensing && licensing.hits.length > 0) ||
      (!!platform && platform.dynamicsModuleTier != null && platform.dynamicsModuleTier < 2),
  });
  // The Notes line is a CALL BRIEF, not a quote — per Jack, "this is how
  // main scanner notes should come from now on" and "this helps the reps
  // including myself when calling these contacts". Everything before "Ask"
  // is still taken from the row; see buildCallBrief. Falls back to the
  // quoted summary only if the row gave nothing to state, which cannot
  // happen on a scored row (it named a product to get here) but keeps the
  // function total rather than relying on that.
  notesSummary = cleanNoteText(buildCallBrief(
    dynLike ? "dynamics365" : autoCategory,
    licensing,
    platform,
    cleanText(resolved.comments) || combinedForDQ,
    resolved.productArea || "",
    resolved.company || "",
    resolved.email || "",
  ) || notesSummary);
  // Per Jack: "i dont need a score for dynamics". The Dynamics line is
  // facts the row stated; a score and band mark in front of it is the
  // engine talking over the lead. Every other product line keeps the head,
  // which Jack asked for separately ("put a score and then priority symbol
  // being high or low").
  notesSummary = dynLike
    ? notesSummary
    : formatMatchedSnippet(notesSummary, mainScore.score, priorityBand);

  return {
    categories,
    autoCategory,
    category: autoCategory,
    tier,
    mainScore,
    priorityBand,
    dqReasons,
    licensing,
    platform: platform ? { snippet: platform.snippet } : null,
    notesSummary,
    dynamicsSeatCount: platform ? platform.dynamicsSeatCount : null,
    dynamicsModuleTier: platform ? platform.dynamicsModuleTier : 2,
    isGoogleToMicrosoft: platform ? platform.isGoogleToMicrosoft : false,
    isGoogleWorkspaceMigration: platform ? platform.isGoogleWorkspaceMigration : false,
    isPartnerSeeking: platform ? platform.isPartnerSeeking : false,
    wantsPartner: (platform ? platform.isPartnerSeeking : false)
      || partnerStanceOf(cleanText(resolved.comments) || combinedForDQ).wantsPartner,
    isBusinessCentral: platform ? platform.isBusinessCentral : false,
    isSalesCrm: platform ? platform.isSalesCrm : false,
    isPowerPlatform: platform ? platform.isPowerPlatform : false,
    isDocumentIntelligence,
    isPersonalProspect,
  };
}

/* ------------------------------------------------------------------ */
/* Priority scoring (Main Scanner)                                      */
/* ------------------------------------------------------------------ */
/**
 * Per Jack: "lets start scoring main scanner leads in high medium and low
 * priority" — the same 0-100 shape the CSP and Custom tabs already use, so
 * all three scanners are read and tuned the same way.
 *
 * What this DOES change: Needs Review splits into Medium and Low priority,
 * and every lead carries a score you can rank by.
 *
 * What it deliberately does NOT change, on day one:
 *  - Which leads are High. A lead is High if and only if it is `signal`,
 *    i.e. it cleared the SAME promotion gate it always had. The score ranks
 *    WITHIN the band and splits the rest; it does not redraw the top line.
 *    Move `highAt`/`mediumAt` to change that deliberately.
 *  - The three CSV downloads, Lead Library filing, History and Contact.tier,
 *    all of which read `tier` and are untouched.
 *  - Auto-DQ. It stays cross-cutting and still produces Bad Leads, which are
 *    NOT renamed "Low priority" — a competitor or a "not interested" is
 *    disqualified, not merely weak, and dressing that up would lose real
 *    information.
 */
export interface MainWeights {
  hotSignal: number;
  intent: number;
  seats: number;
  specificity: number;
  reach: number;
  hygiene: number;
}
export const DEFAULT_MAIN_WEIGHTS: MainWeights = {
  hotSignal: 34, intent: 22, seats: 16, specificity: 12, reach: 10, hygiene: 6,
};
export const MAIN_FACTOR_META: { key: keyof MainWeights; label: string; hint: string }[] = [
  { key: "hotSignal", label: "Hot signal", hint: "Google \u2192 Microsoft is full marks \u2014 per Jack, those are huge opps. Then Document Intelligence / an Azure app build, then partner engagement or security design." },
  { key: "intent", label: "Qualified intent", hint: "The lead cleared its category's promotion gate: a trigger word, a stated count, or one of the hot signals. This is what makes a lead High." },
  { key: "seats", label: "Stated seat count", hint: "A confirmed user/seat/licence number, scaled \u2014 the qualify threshold earns part marks, 250+ seats earns all of it." },
  { key: "specificity", label: "Named product", hint: "A specific product or module beats a generic mention. Business Central / ERP ranks above Sales / CRM, which ranks above everything else." },
  { key: "reach", label: "Reachable", hint: "A phone and an email you can actually work it with." },
  { key: "hygiene", label: "Clean record", hint: "A real company name and a work email rather than a personal one." },
];

export type Priority = "high" | "medium" | "low" | "dq";
// Per Jack: "we need the priority set up here high medium and low."
//
// Medium was briefly dropped because the FIRST attempt at it split the
// non-signal rows on an uncalibrated score threshold, and non-signal
// scores cluster far too hard for that to mean anything (1,048/4/7,474 on
// one real file, 1,851/451/0 on the other). The band is back, but drawn
// CATEGORICALLY rather than on a score cutoff — see priorityOf. The score
// still only ranks within a band; it never draws one.
export const PRIORITY_ORDER: Priority[] = ["high", "medium", "low", "dq"];
/** The mark that leads every matched snippet, per Jack: "put a score and
 *  then priority symbol being high or low". Deliberately not ★ or ⚑, which
 *  already mean the top-priority pin and a partner ask elsewhere. */
export const PRIORITY_SYMBOL: Record<Priority, string> = {
  high: "\u25B2", medium: "\u25B8", low: "\u25BC", dq: "\u2715",
};
/* ------------------------------------------------- the Main call brief */

/**
 * Per Jack, naming what a rep needs while the phone is ringing:
 * *"highlevel what its about and a high level or two pain point questions
 * or how its handled today or would like it to be"*, then, per product
 * line: M365 — *"indicate who handles it do they go direct or do they have
 * a partner and if theres any pain"*; Dynamics — *"be about dynamics and
 * what platform theyre on today and the pain theyre epxerincing"*. Then:
 * *"pose two high level very short questions"* and *"dont make assumptions
 * just use the data"*.
 *
 * So the line is: **what the row says · what else the row says · two short
 * questions**, and the honesty rule that makes it safe is positional —
 *
 *   - everything before "Ask" is taken from the row: a stated seat count,
 *     and a product named in the row's OWN wording (`LicensingHit.matched`
 *     / the Dynamics phrase the row wrote), never a catalogue label;
 *   - everything after "Ask" is visibly a question we are posing, so it
 *     can never be read back as something the lead said.
 *
 * Measured on 555 Strong Signal rows across four of Jack's real Main files:
 * only 6% name the platform they run today, 6% carry pain language and 14%
 * mention a partner (noisily). So the ask is what a rep gets ~90% of the
 * time, which is why it carries the line rather than decorating it.
 */

/** Platforms a lead might be running TODAY — the thing you are replacing.
 *  Only ever quoted when the row names one; never inferred. */
const INCUMBENT_PLATFORM_RE =
  /\b(QuickBooks|Sage(?:\s*(?:50|100|200|300|X3|Intacct))?|NetSuite|SAP(?:\s*B1|\s*Business\s*One)?|Salesforce|HubSpot|Great\s*Plains|Epicor|Infor|Acumatica|Odoo|Xero|Peachtree|Syspro|Macola|JD\s*Edwards|Zoho|Pipedrive|FreshBooks|Deltek|Viewpoint|Foundation|Striven)\b/i;
/** Pain, in the lead's own words. Quoted, never summarised into a verdict. */
const PAIN_RE =
  // `manual\s+[\w-]+` rather than `\w+`: the row wrote "manual
  // double-entry" and the un-hyphenated class quoted it as "manual double".
  /\b(outgrow\w*|manual\s+[\w-]+|double[- ]entry|duplicate\s+entry|disconnect\w*|siloed?|no\s+visibility|lack\s+of\s+visibility|workaround\w*|end\s+of\s+life|unsupported|clunky|cumbersome|bottleneck|error[- ]prone|outdated|no\s+longer\s+supported)\b/i;
/** The product phrase a Dynamics row actually wrote, longest form first so
 *  "Dynamics 365 Business Central" beats a bare "Business Central". */
const DYNAMICS_PRODUCT_RE = new RegExp(
  [
    // Modules that name themselves unambiguously, with or without the
    // "Dynamics 365" prefix the row may or may not have written.
    String.raw`(?:dynamics\s*365\s*|d365\s*)?(?:business\s*central|finance\s*(?:and|&)\s*operations|supply\s*chain(?:\s*management)?|customer\s*engagement|customer\s*insights)`,
    // Words that are ALSO ordinary CRM form labels, so they only count as a
    // product when the row actually prefixed them: a bare "Sales" matched
    // "Sales Stage: Qualify" and rendered "15 seats on Sales".
    String.raw`(?:dynamics\s*365\s*|d365\s*)(?:customer\s*service|field\s*service|project\s*operations|human\s*resources|marketing|sales)`,
    String.raw`(?:dynamics\s*365\s*|d\s*365\s*)(?:finance|commerce|business\s*central\s*premium|sales\s*(?:enterprise|professional|pro|premium))`,
    String.raw`d\s*365\s*bc|dynamics\s*\(\s*bc|(?:dynamics\s*365\s*|d\s*365\s*)(?:f\s*&\s*o|fin\s*ops)`,
    String.raw`dynamics\s*(?:ax|nav|gp|sl|erp|mrp)`,
    String.raw`dynamics?\s*crm`,
    String.raw`power\s*(?:apps|automate|pages|platform)(?:\s*premium)?|powerapps|dataverse`,
    String.raw`dynamics\s*365`,
    String.raw`d365`,
  ].map((p) => `\\b(?:${p})\\b`).join("|"),
  "gi",
);
/** The longest phrasing the row used, searched across BOTH the hit's own
 *  ±70 window and the whole row. The window alone clipped
 *  "Dynamics 365 Business Central" down to "Dynamics 365" and the note then
 *  dropped the module Jack specifically asked it to name. Same
 *  longest-form-wins rule the SKU chips already follow. */
/** Every Dynamics product the NOTES name, in reading order, longest
 *  wording kept and anything contained in another dropped — so a row
 *  asking for "Business Central Premium + Supply Chain Management" names
 *  both instead of whichever phrase happened to be longer. Microsoft's
 *  scorecard is removed first: "D365 BC: Nurture (Low Fit)" is the model,
 *  not the lead. At most `max`, since past that it is an inventory. */
export function dynamicsProductsNamed(text: string, max = 2): string[] {
  const t = stripScorecard(String(text || ""));
  const found: { at: number; s: string }[] = [];
  DYNAMICS_PRODUCT_RE.lastIndex = 0;
  for (let m = DYNAMICS_PRODUCT_RE.exec(t); m; m = DYNAMICS_PRODUCT_RE.exec(t)) {
    found.push({ at: m.index, s: m[0].replace(/\s+/g, " ").replace(/\(\s*bc$/i, "BC").trim() });
  }
  // Compared without the "Dynamics 365"/"D365" prefix, so "Dynamics 365
  // Sales" and "D365 Sales" are one product, not two.
  const core = (x: string) => x.toLowerCase().replace(/^(?:microsoft\s*)?(?:dynamics\s*365|d\s*365)\s*/, "").trim() || x.toLowerCase();
  const out: { at: number; s: string }[] = [];
  for (const f of found) {
    const k = core(f.s);
    if (out.some((o) => core(o.s).includes(k))) continue;
    for (let i = out.length - 1; i >= 0; i--) if (k.includes(core(out[i].s))) out.splice(i, 1);
    out.push(f);
  }
  // A bare "Dynamics 365"/"D365" adds nothing beside a named module.
  const named = out.filter((o) => !/^(?:dynamics\s*365|d\s*365)$/i.test(o.s));
  return (named.length ? named : out).sort((a, b) => a.at - b.at).slice(0, max).map((o) => o.s);
}
function longestDynamicsProduct(...texts: string[]): string {
  let best = "";
  for (const t of texts) {
    if (!t) continue;
    DYNAMICS_PRODUCT_RE.lastIndex = 0;
    for (let m = DYNAMICS_PRODUCT_RE.exec(t); m; m = DYNAMICS_PRODUCT_RE.exec(t)) {
      if (m[0].trim().length > best.length) best = m[0].trim();
    }
  }
  return best;
}

/** A seat count the row states, for rows where NO licensing SKU matched and
 *  so the licensing engine never read one — "Looking to move from Google
 *  Workspace to Microsoft 365 for 120 users" names no catalogue SKU, and
 *  the 120 was being dropped despite Jack's "if theres a user count do
 *  attach that and keep it in the notes".
 *
 *  The haystack is the hit's own matched context (which for the broad
 *  tenant/migration patterns is the whole row) rather than an offset into
 *  the comments: those two strings are not the same text, so anchoring one
 *  into the other silently returned nothing.
 *
 *  It still goes through maskAll + extractCountNear exactly as the
 *  licensing engine does, so a product's own digits can never be read as a
 *  headcount ("Microsoft 365" never becomes 365 seats) and a bare number
 *  without "users"/"seats"/"licenses" beside it is not a count at all —
 *  which is also what keeps a phone number or a ticket id out.
 *
 *  The clause it feeds says "120 seats stated." and deliberately does NOT
 *  name a product: the row stated a count and named no SKU, so joining the
 *  two would assert something the row never wrote. Same rule the licensing
 *  path already follows when no single SKU carried the count.
 */
const HEADCOUNT_RE =
  /\b(\d{1,3}(?:,\d{3})+|\d{1,6})\s*\+?\s*(?:named\s*|full[- ]time\s*|active\s*|licensed\s*)?(users?|seats?|licen[cs]es?|employees?|staff|people)\b/gi;
/** The first user count and the first employee count the notes write —
 *  company size and seats are different facts, so each is kept apart. */
function statedHeadcount(fullText: string): { users: number | null; employees: number | null } {
  const masked = maskAll(stripScorecard(String(fullText || "")));
  const out = { users: null as number | null, employees: null as number | null };
  HEADCOUNT_RE.lastIndex = 0;
  for (let m = HEADCOUNT_RE.exec(masked); m; m = HEADCOUNT_RE.exec(masked)) {
    const n = Number(m[1].replace(/,/g, ""));
    if (!n || n < 2 || (n >= 1900 && n <= 2100)) continue;
    if (/employ|staff|people/i.test(m[2])) out.employees ??= n;
    else out.users ??= n;
  }
  return out;
}
function seatsStatedInRow(platform: PlatformResult | null, fullText: string): number | null {
  const text = platform?.hits[0]?.snippet || fullText;
  if (!text) return null;
  const { count } = extractCountNear(text, maskAll(text), 0, text.length);
  return count != null && count > 0 ? count : null;
}

/** How near a word has to sit to a match before it is about the same thing.
 *  The engine's own ±70 convention, not a whole-row scan: a platform named
 *  in a signature block is not what they run. */
const BRIEF_WINDOW = 160;
function nearestIn(text: string, around: string, re: RegExp): string {
  if (!text) return "";
  const at = around ? text.toLowerCase().indexOf(around.slice(0, 40).toLowerCase()) : -1;
  const slice = at < 0 ? text : text.slice(Math.max(0, at - BRIEF_WINDOW), at + around.length + BRIEF_WINDOW);
  return re.exec(slice)?.[0]?.trim() ?? "";
}

/** Conjunctions are IN REVERSAL_RE because they gate a truncation, but
 *  quoting one says nothing: the first pass rendered `Row reverses: "but"`.
 *  So the brief quotes the CLAUSE the reversal lives in — the words after
 *  the conjunction — which is what actually tells a rep what happened:
 *  "decided to stay on QuickBooks for now", "the project is cancelled". */
/** REVERSAL_RE minus the bare conjunctions: the verbs that actually say a
 *  deal died. Searched for DIRECTLY, because looking for any reversal and
 *  then testing whether it was substantive found the first "but" in the
 *  window and stopped — which silently missed real ones ("...staying on
 *  SAP", "...staying on CrowdStrike") whenever a "but" happened to sit
 *  earlier in the same window. */
const SUBSTANTIVE_REVERSAL_RE =
  // 11/9: tightened, because this now also moves a lead from Strong to
  // Needs Review. On Jack's 9/30 and 10/30 files the broad form fired on
  // "lost or deleted data", "won't be until the end of December", "you
  // cancelled the old invites" and "will not require a Microsoft partner".
  // Each verb now needs the deal (or the move) as its object.
  /\b(declin(?:e|ed|es|ing)\b(?!\s+(?:in|of|by|to\s+be)\b)|cancel(?:led|ed|s|ling)?\b(?!\s+(?:the\s+)?(?:old\s+|original\s+|previous\s+)?(?:invites?|invitations?|meetings?|calls?|appointments?|sessions?))|not\s+(?:to\s+)?(?:proceed\w*|mov(?:e|ing)\s+(?:forward|ahead)|go(?:ing)?\s+(?:forward|ahead)|(?<!(?:at\s+first|initially|originally)\b[^.]{0,25})interested(?![^.]{0,30}\b(?:and\s+then|but|however|then|until|at\s+first))|pursu\w*|happening|going\s+to\s+(?:proceed|move|buy|purchase)|approved)|no\s+longer\s+(?:interested|a\s+priority|pursu\w*|moving|looking|need\w*|considering|planning)|(?:won'?t|will\s+not)\s+(?:be\s+)?(?:proceed\w*|mov\w*\s+forward|pursu\w*|purchas\w*|buy\w*|implement\w*|renew\w*|switch\w*|replac\w*)|decided\s+(?:against|not)|passed\s+on|put\s+on\s+hold|(?:is|was|are|been|currently|now)\s+on\s+hold|went\s+with|chose\s+\w+\s+instead|stay(?:ing)?\s+(?:on|with)\s+(?!top\b)|renew(?:ed|ing)\s+with|opted\s+(?:not|out)|backed\s+out|fell\s+through|(?:deal|opportunity|project)\s+(?:is\s+)?dead|(?:closed|marked\s+as|mark\s+as)\s+lost|lost\s+(?:the\s+)?(?:deal|opportunity)|status(?:\s+reason)?\s*[:\-]\s*lost)\b/i;
function reversalClause(text: string): string {
  // Search the whole row, not just the anchor window: a verdict is often
  // written in a later sentence than the product it reverses.
  const hit = SUBSTANTIVE_REVERSAL_RE.exec(text)?.[0];
  if (!hit) return "";
  const sentence = splitSentences(text).find((x) => SUBSTANTIVE_REVERSAL_RE.test(x)) || "";
  if (!sentence) return "";
  // Quote the clause the verdict lives in, not the whole sentence: the
  // half before "but" is usually the evaluation they have now abandoned.
  const parts = sentence.split(/,?\s*\b(?:but|however|although|though|unfortunately|instead)\b\s*/i)
    .map((x) => x.trim()).filter(Boolean);
  const chosen = parts.find((x) => SUBSTANTIVE_REVERSAL_RE.test(x)) || sentence;
  const clean = chosen.replace(/[.;]+$/, "").trim();
  if (clean.length <= 70) return clean;
  // Cutting from the FRONT of an over-long clause quotes the evaluating
  // half and drops the verdict - precisely the lie the original truncation
  // guard existed to stop. Cut from the verdict instead.
  const m = SUBSTANTIVE_REVERSAL_RE.exec(clean);
  const from = m ? clean.slice(m.index).trim() : clean;
  return from.length > 70 ? `${from.slice(0, 70).trim()}\u2026` : from;
}

/**
 * The ask, by AREA. Per Jack, naming the three and the tie-break:
 *   Licensing → "how they manage it today, direct or through a partner"
 *   Dynamics  → "ever looked at the platform, what they run today," and
 *                — per Jack correcting the first wording, "not where it
 *                falls short but what the high level pain points are" —
 *                the pain points
 *   Azure     → "how it is managed today, internal IT or an external partner"
 * plus "licensing stores with m365 so thats there", "dynamics is its own",
 * and the default: "if its general it or m365/azure go with the azure".
 *
 * The area follows WHERE THEY ARE GOING, not what they already run — in
 * Jack's own target line the lead "Runs O365 and M365" and the ask is still
 * the Azure one, because Azure is what the opportunity is about. So within
 * M365 / Azure: an Azure-flavoured direction takes the Azure ask; otherwise
 * a named licensing SKU makes it a licensing conversation; otherwise it is
 * general IT, which Jack's rule also sends to the Azure ask.
 *
 * Every ask ends with the pain probe — "and where the pain is" — EXCEPT
 * where the row already stated its pain, since asking for something the row
 * has already told us wastes one of only two questions. Same reason the
 * Dynamics ask drops "what they run today" once an incumbent is known.
 */
/** What the lead is about, when it is one of the topics Jack wants asked
 *  about directly (11/6): "if the lead is about azure document intelligence,
 *  security anything indicating msp or ongoing support the scanned note is
 *  direct", then "azure infrastructure or migrations everything". */
type BriefTopic = "docintel" | "switch" | "support" | "security" | "devices" | "copilot" | "migration" | "azureInfra";
/** Device management (11/6, per Jack: "device management, intune"). */
const DEVICE_TOPIC_RE = /\b(?:intune|endpoint\s+manager|device\s+management|manag\w*\s+(?:their\s+|our\s+|the\s+)?(?:devices|laptops|endpoints|phones|mobile\s+devices)|\bmdm\b|\bmam\b|mobile\s+device\s+management|autopilot|enrol\w*\s+(?:\w+\s+){0,3}(?:devices?|laptops?|phones?))\b/i;
/** Rolling out Copilot (11/6, per Jack: "rolling out co pilot"). */
const COPILOT_TOPIC_RE = /\bcopilot\b/i;
const SUPPORT_TOPIC_RE = /\b(?:msp|managed\s+(?:it|services?|service\s+provider)|co-?managed|outsourc\w*\s+(?:it|their\s+it|our\s+it)|it\s+outsourcing|it\s+support|help\s*desk|service\s+desk|ongoing\s+(?:it|tech\w*)\s+support|manag\w*\s+(?:their\s+it|our\s+it|it\s+(?:for|going))\b|(?:no|without)\s+(?:internal|in-house|dedicated)\s+it|extension\s+of\s+(?:our|their)\s+team)\b/i;
/** Weaker support wording: a partner to run something. Azure
 *  infrastructure wins over it, so "AVD … wants a partner to manage it"
 *  is asked about Azure. */
const SUPPORT_WEAK_RE = /\b(?:partner\s+to\s+(?:manage|support|run|maintain)|manage\s+it\s+ongoing|ongoing\s+(?:\w+\s+){0,2}support|ongoing\s+management)\b/i;
const SECURITY_TOPIC_RE = /\b(?:cyber\s*security|cybersecurity|security\s+(?:evaluation|assessment|posture|gaps?|infrastructure|requirements?|review|audit|hardening|maturity|program|tools?|monitoring|concerns?)|endpoint\s+(?:protection|security|detection)|antivirus|anti-?virus|\bedr\b|\bxdr\b|\bmdr\b|phishing|ransomware|breach\w*|data\s+loss\s+prevention|\bdlp\b|conditional\s+access|\bmfa\b|multi-?factor|identity\s+(?:protection|and\s+access)|zero\s+trust|\bsiem\b)\b/i;
const AZURE_INFRA_RE = /\b(?:azure\s+(?:virtual\s+machines?|vms?|virtual\s+desktop|infrastructure|landing\s+zone|hosting|backup|site\s+recovery|files|sql|storage|subscription|environment|tenant|reserved\s+instances?|consumption|credits?|costs?|spend|billing)|\bavd\b|landing\s+zone|vms?\s+(?:in|on)\s+azure|(?:on|in)\s+azure\b|disaster\s+recovery|data\s*cent(?:er|re))\b/i;
const MIGRATION_TOPIC_RE = /\b(?:migrat\w*|lift[\s-]+and[\s-]+shift|on[\s-]?prem\w*\s+to|mov(?:e|es|ing)\s+(?:\w+\s+){0,3}(?:to|into|onto)\s+(?:the\s+)?(?:cloud|azure))\b/i;

/** The first of Jack's direct topics the row is about, in order of how
 *  specific it is. Null leaves the area ask (licensing / Azure) in place. */
function briefTopicOf(fullText: string, platform: PlatformResult | null): BriefTopic | null {
  if (DOCUMENT_INTELLIGENCE_RE.test(fullText)) return "docintel";
  if (PROVIDER_SWITCH_RE.test(fullText)) return "switch";
  if (SUPPORT_TOPIC_RE.test(fullText)) return "support";
  if (SECURITY_TOPIC_RE.test(fullText)) return "security";
  if (DEVICE_TOPIC_RE.test(fullText)) return "devices";
  if (platform?.isGoogleToMicrosoft || MIGRATION_TOPIC_RE.test(fullText)) return "migration";
  if (AZURE_INFRA_RE.test(fullText)) return "azureInfra";
  if (SUPPORT_WEAK_RE.test(fullText)) return "support";
  if (COPILOT_TOPIC_RE.test(fullText)) return "copilot";
  return null;
}

// Per Jack, 11/22: "remove this style of ending for the scanned notes" —
// he chose ending on the facts, so Dynamics and licensing briefs state
// what the row says and stop. Then: "switch back azure notes ... to how
// they were" — the Azure ask is restored, verbatim, and ONLY for Azure.
// He called that line gold when it first shipped. stripAsk
// (lib/leadStore) still strips the old endings from notes stored before.
/**
 * A few words on WHY, derived from a fixed vocabulary — never the row's own
 * sentence. Per Jack, 11/23: "want + one short reason", then "no do not
 * quote any sentences". Only the first match shows, and a row that gives no
 * clear reason simply says nothing.
 */
const REASONS: [RegExp, string][] = [
  [/\bransomware|crypto-?locker\b/i, "Reason: hit by ransomware."],
  [/\b(?:breach|hacked|compromised|phish\w*\s+attack)\b/i, "Reason: a security incident."],
  [/\bend[\s-]of[\s-](?:life|support)|EOL\b|no longer supported\b/i, "Reason: current system is end of life."],
  [/\boutgrow\w*|too small for|no longer (?:scales|meets)|cannot keep up\b/i, "Reason: outgrowing what they run."],
  [/\b(?:acquisition|acquired|merger|merging|spin[\s-]?off|divest\w*)\b/i, "Reason: an acquisition or merger."],
  [/\b(?:renewal|renew\w*|contract (?:ends|expiring|expires|up for))\b/i, "Reason: a renewal is coming up."],
  [/\b(?:unresponsive|poor support|bad experience|unhappy|dissatisf\w*|frustrat\w*)\b/i, "Reason: unhappy with who they have."],
  [/\bcompliance|HIPAA|SOC\s*2|CMMC|FedRAMP|audit requirement\b/i, "Reason: a compliance requirement."],
  [/\bconsolidat\w*|too many (?:vendors|tools|systems)\b/i, "Reason: consolidating systems."],
  [/\bcost|pricing|too expensive|save money|reduce spend\b/i, "Reason: cost."],
  [/\bmanual\s+\w+|double[\s-]entry|spreadsheet\w*\b/i, "Reason: manual work today."],
  // Not a bare "grow": "Created growth optty for Copilot whitespace" is
  // the seller's own CRM jargon, not a reason the customer gave.
  [/\b(?:growing fast|rapid growth|new (?:office|site|location)|adding (?:staff|headcount|people)|hiring)\b/i, "Reason: growth."],
];
export function derivedReason(text: string): string {
  // 2026-12-17: the seller's own planning sentences are not a reason the
  // customer gave. "Next steps include ... reviewing 2027 projects and
  // renewals" was reading as "Reason: a renewal is coming up."
  const t = stripSellerPlan(String(text || ""));
  for (const [re, say] of REASONS) if (re.test(t)) return say;
  return "";
}
function azureAsk(knowsPain: boolean): string {
  return `Ask how Azure is managed today, internal IT or an external partner${knowsPain ? "" : ", and where the pain is"}.`;
}

/* --- WHAT THEY WANT TO DO -------------------------------------------- *
 * Per Jack, 11/23, pasting his Apollo note beside the platform's:
 *   "▲ Wants Azure Document Intelligence. Digitize large volumes of paper
 *    records, categorize, store and retrieve them electronically"   (his)
 *   "▲ Wants Azure Document Intelligence. Ask how Azure is managed today…"
 * — "1st one is better be more like that if high level details".
 *
 * These CRM rows carry a LABELLED "Business Need:" / "Need:" field, and
 * that field IS the high-level statement of what they are trying to do.
 * Reading a labelled field is the same thing the form-line product reader
 * already does — it is not quoting a sentence out of the prose, which is
 * the thing 11/23 stopped. Nothing here is inferred: absent field, absent
 * clause.
 */
const NEED_FIELD_RE =
  /\b(?:business|customer|client)?\s*needs?\s*[-:]\s*([^]{12,400}?)(?=\s*(?:recommended\s+solution|product\s+scenario|current\s+infrastructure|next\s+steps?|timeline|partner|budget|authority|solution|products?|tpid|tenantid|notes|contact)\s*[-:]|$)/i;
/** Longest sensible length for the clause; his own example is ~105 chars. */
export const NEED_MAX = 150;
/** A statement about the business runs at least this long. */
const NEED_MIN_WORDS = 8;
/** …and still says this much once the product names are masked out. */
const NEED_MIN_PLAIN_WORDS = 6;
/** What they want to DO. Without one of these the field is a product list. */
const NEED_VERB_IN_STATEMENT =
  /\b(?:want\w*|need\w*|look\w*|plan\w*|consolidat\w*|digitiz\w*|migrat\w*|mov(?:e|es|ing)|replac\w*|adopt\w*|implement\w*|upgrad\w*|expand\w*|automat\w*|improv\w*|reduc\w*|protect\w*|classif\w*|organiz\w*|stor(?:e|es|ing|age)|retriev\w*|build\w*|set\s+up|roll(?:ing)?\s+out|manage\w*|secur\w*|evaluat\w*|explor\w*|modernis\w*|moderniz\w*|streamlin\w*|integrat\w*|deploy\w*|support\w*)\b/i;

/** The row's own labelled Need field, as one short clause. "" when absent. */
export function needStatement(fullText: string): string {
  const t = stripCrmChrome(cleanText(fullText));
  const m = NEED_FIELD_RE.exec(t);
  if (!m) return "";
  // Bullets become a comma list; a bare "-" separator is not punctuation.
  const parts = m[1]
    .split(/\s+[-\u2022]\s+/)
    .map((x) => x.replace(/^[\s\-\u2022]+/, "").replace(/[\s;,.]+$/, "").trim())
    .filter((x) => x.length >= 8 && !hasForbiddenContent(x) && !/^\[/.test(x));
  if (!parts.length) return "";
  let out = "";
  for (const part of parts) {
    const next = out ? `${out}, ${part}` : part;
    // Keep whole clauses only — a half-sentence reads worse than one fact.
    if (next.length > NEED_MAX) break;
    out = next;
  }
  // No whole clause fits: say nothing rather than half a thought.
  if (!out) return "";
  out = out.replace(/[\s,;.\u2026]+$/, "");
  // A Need field is often just a product list ("Power bi embedded",
  // "Microsoft 365 E3, E5, F3, F1"), which is an inventory, not a need —
  // and worse than the product clause it would replace. A real statement
  // says what they want to DO, so it carries a verb.
  if (!NEED_VERB_IN_STATEMENT.test(out)) return "";
  // Measured on the real files: "Upgrade", "implementation" and "Calling
  // Plan" let plain licence lists through the verb test ("18 M365 E3
  // (Upgrade from user licensing) 2 M365 Copilot … CSP annual"). A real
  // statement is a sentence about the business, so it survives having the
  // product names masked out and does not OPEN on a product or a number.
  const words = out.split(/\s+/).filter(Boolean);
  if (words.length < NEED_MIN_WORDS) return "";
  if (/^(?:\d|\()/.test(out) || PRODUCT_TOKEN_RE.test(words[0])) return "";
  const plain = maskAll(out).replace(/[^A-Za-z\s]+/g, " ").split(/\s+/)
    .filter((w) => w.length >= 3 && !/^X+$/.test(w));
  if (plain.length < NEED_MIN_PLAIN_WORDS) return "";
  return out.length >= 12 ? `${normalizeSentence(out)}` : "";
}

/* --- WHO HANDLES IT / WHERE THEY ARE GOING -------------------------- *
 * Per Jack, on the M365 line: "indicate who handles it do they go direct
 * or do they have a partner", and on the shape generally: "Microsoft is
 * already pitching them an Azure Virtual Desktop workload."
 *
 * Both come out of the Product Area column (`msp_primaryproductcodename`),
 * which the real files fill on 655 of 742 Strong Signal rows. Measured, it
 * carries THREE different kinds of value and they mean different things:
 *
 *   460  a Microsoft product   (M365, Dynamics 365, Azure, Power BI,
 *                               Security, Intune, Exchange Online …)
 *                              → what the opportunity is about
 *    66  Microsoft itself      ("Microsoft Corporation", "Direct")
 *                              → they go direct
 *   129  another company       (Sentinel Technologies, Netwize, CDW,
 *                               Insight, Ingram Micro, Crayon …)
 *                              → a partner sits on the record
 *
 * The third reading is corroborated rather than assumed: 64 of those 129
 * rows ALSO use partner/reseller/CSP wording in their own Comments, against
 * 52 of 460 on the product-valued rows — 50% against 11%.
 */
// The two regexes that used to live here — one for "is this Microsoft
// itself", one for "is this a product" — were replaced by
// classifyProductArea, which answers both plus "is this a SEGMENT label"
// from one rule. Two rules that can disagree about the same value is how
// 253 rows came to say "Microsoft is already pitching them Growth" while
// 29 others filed "Baseline" as the partner on record.
/** For the "is the direction just what we already said they run?" test.
 *  M365 / O365 / Office 365 / Microsoft 365 are one product family written
 *  four ways, so they fold to one token — otherwise a row running
 *  "Microsoft 365 Business Standard" reads "Microsoft is already pitching
 *  them M365", which restates the clause before it. */
const normaliseName = (s: string) =>
  s.toLowerCase()
    .replace(/\b(?:microsoft|ms)\s*365\b|\bm365\b|\boffice\s*365\b|\bo365\b/g, " m365 ")
    .replace(/[^a-z0-9]+/g, "");

/**
 * The direction clause, or "" when the column says nothing usable.
 * `company`/`email` are passed only to catch the column holding the
 * CUSTOMER'S OWN name — real on this data: a Datadog contact on a
 * @datadoghq.com address carries Product Area "Datadog", which is not a
 * partner and must not be reported as one.
 */
function directionClause(productArea: string, company: string, email: string, runs: string): string {
  // A trailing period on the column value ("MTKWeb Solutions Inc.") would
  // otherwise land next to the clause's own, printing "Inc..".
  const pa = String(productArea || "").replace(/\s+/g, " ").trim().replace(/\.+$/, "");
  if (!pa || pa.length > 60) return "";
  // A bare account number says nothing a rep can use.
  if (!/[a-z]/i.test(pa)) return "";
  // Microsoft's own segment taxonomy is neither a product nor a partner.
  // Printing it as either is the defect Jack caught: 253 real rows said
  // "Microsoft is already pitching them Growth" and the most common
  // "Partner on record" value was "Baseline" (29 rows). A segment label
  // says nothing about the lead, so the clause is omitted entirely.
  const kind = classifyProductArea(pa).kind;
  if (kind === "segment" || kind === "none") return "";
  // Per Jack, 11/22: "no more saying direct with microsoft in the scanned
  // notes", then "do not have partner say microsoft or microsoft
  // corporation just put 'no partner indicated'". Microsoft itself in the
  // partner column means nobody real holds this customer, so it is stated
  // as that rather than named as a partner.
  if (kind === "microsoft") return NO_PARTNER_LINE;
  if (kind === "product") {
    // Naming the direction when it is already what we just said they run
    // is noise, not information.
    const a = normaliseName(pa);
    const b = normaliseName(runs);
    if (a && b && (b.includes(a) || a.includes(b))) return "";
    return `Microsoft is already pitching them ${pa}.`;
  }
  // A company name — but first rule out the customer's own.
  const own = [company, (email.split("@")[1] || "").split(".")[0]].map(normaliseName).filter(Boolean);
  const paKey = normaliseName(pa);
  if (own.some((o) => o && (o.includes(paKey) || paKey.includes(o)))) return "";
  // Per Jack, 11/22: "change when listing partner to 'partner indicated'
  // and name the partner listed".
  return `Partner indicated: ${pa}.`;
}
/** Per Jack, 11/22: Microsoft in the partner column is not a partner. */
export const NO_PARTNER_LINE = "No partner indicated.";

/**
 * Build the Main Scanner's Notes line. Returns "" when the row gives
 * nothing to state, so the caller keeps whatever it had.
 */
/* ------------------------------------------------------------------ */
/* Product Area — one column holding five different KINDS of value       */
/* ------------------------------------------------------------------ */
/**
 * Per Jack: "we need to clean some of the product areas and their variable
 * format up."
 *
 * Charted across his real seven-file upload: 457 DISTINCT values over 5,599
 * rows, and they are not all the same kind of thing.
 *
 *   real Microsoft products   Azure 820, M365 621, Dynamics 365 141, ...
 *   Microsoft SEGMENT labels  Baseline 392, AI Business Solutions 159,
 *                             Growth 110, Cloud and AI Platforms 75
 *   Microsoft itself          Microsoft Corporation 302, Direct 33,
 *                             Microsoft Corp 15, Microsoft corporation 7
 *   partner / reseller names  Rubrik 29, Insight 27, CDW Logistics LLC 16
 *   non-Microsoft vendors     Datadog 14, Dbt Labs 9, Blue Yonder 6 + 5
 *
 * The brief read whatever was there as either a product or a partner, so
 * 253 real rows said "Microsoft is already pitching them Growth" and the
 * most common "Partner on record" value was "Baseline" (29 rows). A segment
 * label is Microsoft's own org taxonomy — it says nothing about the lead,
 * so it contributes NOTHING rather than being printed wrong.
 */
export type ProductAreaKind = "product" | "microsoft" | "partner" | "segment" | "none";

/** Microsoft's internal solution-area / segment taxonomy. Not products, and
 *  not partners — these name how Microsoft organises its own sales motion. */
const PA_SEGMENTS = new Set([
  "baseline", "growth", "ai business solutions", "cloud and ai platforms",
  "business applications", "modern work", "modern work and security",
  "azure infrastructure", "unmanaged", "scale", "corporate", "smb", "smc",
]);

/** Microsoft itself in the partner slot: nobody else is on the record. */
const PA_MICROSOFT_RE = /^(?:microsoft(?:\s+(?:corp|corporation|services|inc))?|direct|ms\s+direct|microsoft\s+direct)$/i;

/**
 * A value naming an actual Microsoft product. Matched on the normalised
 * value so "Dynamics CRM Online" and "dynamics crm online" agree.
 *
 * ANCHORED, carrying forward the reason the regex this replaces gave: a
 * reseller whose name merely CONTAINS a product word ("MCIT Business
 * Solutions", "Azure Data Group") is a partner, not a product. Unanchored,
 * every one of those companies would be silently reclassified.
 */
const PA_PRODUCT_RE =
  // "Microsoft " may lead any of these: a real row's Product Area read
  // "Microsoft Defender for Identity" and, unmatched here, came out as
  // "Partner indicated: Microsoft Defender." Microsoft is never a partner.
  /^(?:microsoft\s+)?(azure|m365|o365|office\s*365|microsoft\s*365|w365|windows\s*365|dynamics|d365|business\s*central|power\s*(?:bi|apps|automate|platform|pages)|fabric|copilot|intune|entra|purview|defender|exchange|sharepoint|teams|sql\s*server|windows\s*server|visio|project|surface|viva|onedrive|security|developer\s+tools|microsoft\s+services)\b/i;

/**
 * Words that may legitimately FOLLOW a product name in a Product Area
 * value: editions, plans, modules, and the SKU letters.
 *
 * Anchoring PA_PRODUCT_RE is not enough on its own — "^(azure|...)" still
 * matches "Azure Data Group", "Project Partners LLC" and "Teams Connect
 * Inc", all of which are companies. So a value counts as a product only
 * when EVERY word after the product phrase is itself product wording;
 * anything else ("group", "partners", "connect") means a company that
 * happens to be named after a Microsoft product.
 */
const PA_PRODUCT_TAIL = new Set([
  "online", "premium", "standard", "basic", "pro", "plan", "plans", "edition",
  "server", "central", "sales", "service", "services", "marketing", "field",
  "finance", "operations", "supply", "chain", "insights", "engagement",
  "customer", "studio", "copilot", "apps", "automate", "platform", "bi",
  "crm", "erp", "consumption", "increase", "other", "and", "for", "the",
  "p1", "p2", "e1", "e3", "e5", "f1", "f3", "g1", "g3", "g5", "a1", "a3", "a5",
  "365", "intelligence", "document", "defender", "identity", "security",
]);

function isProductValue(norm: string): boolean {
  const m = PA_PRODUCT_RE.exec(norm);
  if (!m) return false;
  const rest = norm.slice(m[0].length).trim();
  if (!rest) return true;
  // "Defender for Identity", "Defender for Office 365" — Microsoft's own
  // naming. A real row's Product Area read "Microsoft Defender for
  // Identity" and came out as "Partner indicated: Microsoft Defender for."
  if (/^for\b/.test(rest)) return true;
  return rest.split(/\s+/).every((w) => PA_PRODUCT_TAIL.has(w) || /^\d+$/.test(w));
}

/** Case, punctuation and legal-suffix normalisation, so "CDW Logistics LLC"
 *  and "CDW Logistics" are one value, as are the three spellings of
 *  "Microsoft Corporation". */
export function normalizeProductArea(v: unknown): string {
  return String(v || "")
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .replace(/\b(inc|llc|l\.?l\.?c|ltd|limited|corp(?!oration)|plc|gmbh|pty|co)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** What kind of thing this Product Area value is. */
export function classifyProductArea(value: unknown): { kind: ProductAreaKind; label: string } {
  const raw = String(value || "").trim();
  if (!raw) return { kind: "none", label: "" };
  const norm = normalizeProductArea(raw);
  if (!norm) return { kind: "none", label: "" };
  // A bare account number says nothing.
  if (/^\d+$/.test(norm)) return { kind: "none", label: "" };
  if (PA_SEGMENTS.has(norm)) return { kind: "segment", label: raw };
  if (PA_MICROSOFT_RE.test(norm)) return { kind: "microsoft", label: raw };
  if (isProductValue(norm)) return { kind: "product", label: raw };
  return { kind: "partner", label: raw };
}

/* ------------------------------------------------------------------ */
/* Timeline                                                             */
/* ------------------------------------------------------------------ */
/**
 * When they say they want to move. Per Jack's Dynamics spec: "i just need
 * the platform in dyanmics mentioned the user count if theres info on a
 * partner and timeline".
 *
 * A labelled "Timeline:" field wins — these CRM exports carry one on 5% of
 * Dynamics rows and it is unambiguous. Otherwise a real date, quarter or
 * relative window.
 *
 * DELIBERATELY NOT budget language. A draft pattern matching "budget" hit
 * 121 real rows, and reading them showed the overwhelming majority say the
 * OPPOSITE of a timeline — "do not yet have a defined budget", "do not
 * currently have enough information to establish a budget". A timeline has
 * to name a time.
 */
const TIMELINE_LABEL_RE =
  /\bTimeline\s*:\s*([^]{1,60}?)(?=\s+(?:Partner|TPID|TenantId|Budget|Authority|Need|BANT|Notes|Next\s+Steps|Solution|Product|Customer)\s*:|[.;]|$)/i;
/* A date that belongs to a BOOKED MEETING is not a buying timeline.
 * Per Jack, 2026-12-17: his row said "advisory session scheduled for
 * February 11, 2027" and the note read "Timeline: February 11, 2027",
 * which reads as when they want to buy. It is when the call is.
 * This governs the Timeline clause only — the separate rule that a meeting
 * WITH MICROSOFT may be quoted as written (isMicrosoftMeeting) is
 * untouched, because that is the row's sentence, not a derived claim. */
const MEETING_DATE_RE =
  /\b(?:session|meeting|call|appointment|demo|webinar|workshop|briefing|review|sync|consultation)\b[^.;]{0,40}?\b(?:scheduled|booked|set|planned|arranged|confirmed)\s+(?:for|on)\s*$|\b(?:scheduled|booked|set|arranged)\s+(?:for|on)\s*$|\bmeeting\s+(?:on|for)\s*$|\bcalendar\s+invite\s+(?:for|on)\s*$/i;
/** A booking record's own header: "📅 Date: 2/11/2027 ⏰ Time: 09:00".
 *  A Date immediately followed by a Time is an appointment slot. */
const BOOKING_SLOT_BEFORE_RE = /\bdate\s*:\s*$/i;
const BOOKING_SLOT_AFTER_RE = /^\s*[^\w]{0,4}\s*time\s*:/i;
/** True when the date at `at` is a meeting date, not a buying window. */
function isMeetingDate(text: string, at: number, len = 0): boolean {
  const before = text.slice(Math.max(0, at - 90), at);
  if (MEETING_DATE_RE.test(before)) return true;
  return BOOKING_SLOT_BEFORE_RE.test(before) && BOOKING_SLOT_AFTER_RE.test(text.slice(at + len, at + len + 24));
}

const TIMELINE_PATTERNS: RegExp[] = [
  /\bQ[1-4]\s*(?:FY)?\s?20\d{2}\b/i,
  /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+20\d{2}\b/i,
  /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+20\d{2}\b/i,
  /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/,
  /\b(?:next|within|in)\s+(?:the\s+)?(?:\d+|a few|couple of|six|three|twelve)\s*(?:-\s*\d+\s*)?(?:month|week|quarter)s?\b/i,
  /\bend of (?:the )?(?:year|quarter|month|20\d{2})\b/i,
  /\b(?:this|next)\s+(?:year|quarter|fiscal year)\b/i,
  /\b(?:end of|by)\s+Q[1-4]\b/i,
];

/** The row's own words for when, or "" when it never says. Never inferred. */
export function extractTimeline(text: string | undefined | null): string {
  const t = String(text || "").replace(/\s+/g, " ");
  if (!t) return "";
  const labelled = TIMELINE_LABEL_RE.exec(t);
  if (labelled) {
    const v = labelled[1].trim().replace(/[,;]$/, "");
    // A label whose value says there ISN'T one is not a timeline.
    // "Timeline: Not explicitly mentioned" is a label saying there ISN'T
    // one. Any "not ..." phrase, however long, is the absence of a date.
    if (v && !/^(?:not\b.*|n\/?a|none|tbd|unknown|pending|-+|next|to be \w+)$/i.test(v)) {
      return v.length > 48 ? v.slice(0, 45).trimEnd() + "\u2026" : v;
    }
  }
  for (const re of TIMELINE_PATTERNS) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    for (const m of t.matchAll(g)) if (!isMeetingDate(t, m.index, m[0].length)) return m[0].trim();
  }
  return "";
}

/* ------------------------------------------------------------------ */
/* Already on Dynamics, or on a rival                                   */
/* ------------------------------------------------------------------ */
/** Per Jack: "most of this will not alr be on dynamics so if it indicates
 *  they are let me know." An existing Dynamics customer is an expansion
 *  conversation, not a net-new one. */
const ALREADY_ON_DYNAMICS_RE =
  /\b(?:current(?:ly)?|existing|already|today|in\s+place)\b[^.]{0,50}\b(?:dynamics|d365|business\s*central)\b|\b(?:is|are)\s+a\s+current\s+(?:d365|dynamics)\s+customer\b|\b(?:expand|grow)\w*\s+(?:their\s+)?(?:usage|footprint)\b[^.]{0,40}\b(?:dynamics|d365|dataverse)\b/i;

/** On a COMPETING CRM/ERP today — a displacement angle, and a different
 *  conversation from a greenfield evaluation. */
const RIVAL_PLATFORM_RE =
  /\b(salesforce|netsuite|\bsap\b|zoho|hubspot|quickbooks|sage|oracle\s+(?:erp|netsuite|fusion)|infor|epicor|acumatica|odoo|pipedrive|monday\.com|freshsales)\b/i;

export function alreadyOnDynamics(text: string | undefined | null): boolean {
  return ALREADY_ON_DYNAMICS_RE.test(String(text || ""));
}
/** The rival named, or "" — quoted so the brief never asserts one. */
export function rivalPlatformNamed(text: string | undefined | null): string {
  const m = RIVAL_PLATFORM_RE.exec(String(text || ""));
  return m ? m[0] : "";
}

/**
 * The Dynamics line: platform, seats, partner, timeline, pain — each only
 * when the row says it. See the note inside buildCallBrief for the
 * measurement behind dropping the generated question.
 *
 *   Dynamics 365 Business Central \u00b7 20 seats \u00b7 partner: CDW Logistics \u00b7 3/30/2027
 *   Dynamics CRM \u00b7 10 seats
 *   Dynamics 365 Sales \u00b7 already on Dynamics \u00b7 "manual double-entry"
 */
/* --- PARTNER OR DIRECT, from the notes -------------------------------- *
 * Per Jack: "make it known in the notes if they want to work with a
 * partner also for anything or if it says direct". Read off the row's own
 * words. A partner ask uses the same confirmed-ask rule as the ⚑ badge
 * (partnerAskMatch), so the note and the badge can never disagree.
 */
const WANTS_DIRECT_RE = /\b(?:move|moving|shift\w*|switch\w*)\s+(?:away\s+from\s+(?:their|the|its)\s+(?:current\s+)?(?:partner|reseller|csp|provider)\s+and\s+)?(?:back\s+to\s+)?(?:buy\w*|purchas\w*|go\w*)?\s*direct(?:ly)?\b|\bwants?\s+to\s+(?:buy|purchase|go|work)\s+direct(?:ly)?\b|\brequest\w*\s+(?:a\s+)?direct\s+microsoft\s+contact\b/i;
const BUYS_DIRECT_RE = /\bpurchas\w*\s+directly\b|\bdirect\s+purchase\b|\bbuy\w*\s+direct(?:ly)?\s+(?:from|with|through)\s+microsoft\b|\bdirect\s+with\s+microsoft\b|\bpartner\s*:\s*no\b|\bno\s+partner\s+(?:today|yet|currently|in\s+place|involved|on\s+record)\b|\bwithout\s+a\s+partner\b|\bthrough\s+the\s+admin\s+(?:center|centre|portal)\b|\bmicrosoft\s+direct\s+customer\b/i;
export type PartnerStance = { wantsPartner: boolean; wantsDirect: boolean; buysDirect: boolean };
export function partnerStanceOf(fullText: string): PartnerStance {
  const t = String(fullText || "").replace(/\s+/g, " ");
  const wantsDirect = WANTS_DIRECT_RE.test(t);
  return { wantsPartner: !wantsDirect && partnerAskConfirmed(t), wantsDirect, buysDirect: !wantsDirect && BUYS_DIRECT_RE.test(t) };
}
/** One short sentence, or "". */
function partnerStanceLine(st: PartnerStance): string {
  if (st.wantsDirect) return "Wants to buy direct from Microsoft.";
  // Per Jack, 11/22: never "direct with Microsoft" in a note.
  if (st.wantsPartner) return "Wants to work with a partner.";
  return "";
}

/** Why they want it, in the row's own words. Per Jack: "for dynamics we
 *  want to know they want it, reason why they want it, current platform if
 *  states what they are on today and by when". Only a stated reason — a
 *  "because …", "to replace …", "outgrowing …" clause — never inferred. */
// Per Jack, 11/23: "no do not quote any sentences". The Dynamics reason
// used to lift its clause out of the row; it now comes from the same fixed
// vocabulary every other reason does.
function dynamicsReason(fullText: string): string {
  // The derived reason is a full sentence ("Reason: manual work today.");
  // the Dynamics brief says "Why:", so the label and the trailing stop are
  // dropped and the caller re-adds the stop.
  return derivedReason(fullText).replace(/^Reason:\s*/, "").replace(/\.\s*$/, "");
}

/** The row's own product wording, cased as Microsoft writes it. Not a
 *  rename — "business central" and "Power platform" are the same names the
 *  row used, just not shouted back in the row's arbitrary casing. */
const PRODUCT_CASE: [RegExp, string][] = [
  [/\bbusiness central\b/gi, "Business Central"],
  [/\bpower platform\b/gi, "Power Platform"],
  [/\bpower apps\b/gi, "Power Apps"],
  [/\bpower automate\b/gi, "Power Automate"],
  [/\bpower pages\b/gi, "Power Pages"],
  [/\bpower bi\b/gi, "Power BI"],
  [/\bdataverse\b/gi, "Dataverse"],
  [/\bsupply chain( management)?\b/gi, (m: string) => /management/i.test(m) ? "Supply Chain Management" : "Supply Chain"],
  [/\bfinance and operations\b/gi, "Finance and Operations"],
  [/\bfield service\b/gi, "Field Service"],
  [/\bcustomer service\b/gi, "Customer Service"],
  [/\bcustomer insights\b/gi, "Customer Insights"],
  [/\bcustomer engagement\b/gi, "Customer Engagement"],
  [/\bproject operations\b/gi, "Project Operations"],
  [/\bhuman resources\b/gi, "Human Resources"],
  [/\bdynamics\b/gi, "Dynamics"],
  [/\bd365\b/gi, "D365"],
  [/\bcrm\b/gi, "CRM"],
  [/\berp\b/gi, "ERP"],
  [/\bsales\b/gi, "Sales"],
] as [RegExp, string][];
export function properProduct(name: string): string {
  let out = String(name || "").trim();
  for (const [re, to] of PRODUCT_CASE) out = out.replace(re, to as unknown as string);
  return out.replace(/^[a-z]/, (c) => c.toUpperCase());
}

function buildDynamicsBrief(
  platform: PlatformResult | null,
  fullText: string,
  productArea: string,
  company: string,
  email: string,
): string {
  const dynHit = platform?.hits.find((h) => h.category === "Dynamics 365");
  const anchorText = dynHit?.snippet ?? "";
  const parts: string[] = [];

  // 1. WHAT THEY WANT, with the user count in parentheses when stated.
  // Legacy Dynamics (GP, NAV, AX, SL) named beside a current product is
  // what they run TODAY, not what they want — per Jack, "if they are on
  // dynamics nav or gp that is important info".
  const LEGACY_DYN_RE = /^(?:(?:microsoft\s+)?dynamics\s+)?(?:gp|nav|ax|sl|great\s+plains|navision)$/i;
  const named = dynamicsProductsNamed(fullText);
  const legacy = named.filter((n) => LEGACY_DYN_RE.test(n.trim()));
  const wanted = named.filter((n) => !LEGACY_DYN_RE.test(n.trim()));
  const onLegacy = legacy.length > 0 && wanted.length > 0 ? legacy.join(" + ") : "";
  const product = (onLegacy ? wanted : named).join(" + ") || longestDynamicsProduct(anchorText) || "Dynamics 365";
  const seats = platform?.dynamicsSeatCount ?? null;
  let count = "";
  if (seats != null && seats > 0) {
    const asEmployees = new RegExp(`\\b${seats}\\b\\s*\\+?\\s*(?:full[- ]time\\s*)?(?:employees?|staff|people|person)\\b(?!\\s*(?:will|would|who|that)?\\s*(?:use|using|need|be\\s*using|on\\s*it))`, "i").test(fullText);
    count = ` (${seats} ${asEmployees ? (seats === 1 ? "employee" : "employees") : (seats === 1 ? "user" : "users")})`;
  }
  // Only a row that names Sales / CRM / Customer Insights reads as a sales
  // platform; Customer Service or a bare Dynamics 365 keeps its own name.
  // Per Jack, 11/23: "make sure dynamics is straight forward ... just the
  // interest". The old "Wants a sales platform: Dynamics 365 Sales" read
  // as a preamble in front of the product it was already naming, so the
  // product is simply named. The Sales / CRM branch still exists to supply
  // a NAME when the product itself does not carry one.
  if (platform?.isSalesCrm && SALES_CRM_RE.test(fullText)) {
    const said = SALES_CRM_RE.exec(fullText)?.[0]?.trim() ?? "";
    const salesName = /sales|insights|crm|engagement/i.test(product) ? product : said && !/^crm$/i.test(said) ? said : "Dynamics 365 Sales / CRM";
    parts.push(`Wants ${properProduct(salesName)}${count}.`);
  } else parts.push(`Wants ${properProduct(product)}${count}.`);
  // A row that reversed itself must never read as a live want.
  const reversal = reversalClause(fullText);
  if (reversal) parts[0] = parts[0].replace(/^Wants /, "Looked at ");

  // 2. WHY, only when they said.
  const reason = dynamicsReason(fullText) || nearestIn(fullText, anchorText, PAIN_RE);
  if (reason) parts.push(`Why: ${reason.replace(/^[a-z]/, (c) => c.toLowerCase())}.`);

  // 3. WHAT THEY ARE ON TODAY, per Jack: "most of this will not alr be on
  //    dynamics so if it indicates they are let me know."
  if (onLegacy) parts.push(`On ${onLegacy} today.`);
  else if (alreadyOnDynamics(fullText)) parts.push("Already on Dynamics.");
  else {
    const rival = rivalPlatformNamed(fullText);
    if (rival) parts.push(`On ${rival} today.`);
    else if (/\b(?:on|using|use|run(?:s|ning)?(?:\s+on)?|track\w*\s+in)\s+(?:excel|spreadsheets?)\b/i.test(fullText)) parts.push("On spreadsheets today.");
  }

  // 4. BY WHEN, only a date or window still ahead.
  const when = wantedTimeline(fullText);
  if (when) parts.push(`Timeline: ${when.replace(/[.\s]+$/, "")}.`);

  // 5. WHO HANDLES IT. Product Area first (a real partner or Microsoft
  //    direct, never a segment label or the customer's own name), then
  //    what the notes say — see partnerStanceOf.
  const pa = classifyProductArea(productArea);
  const st = partnerStanceOf(fullText);
  if (st.wantsDirect) parts.push("Wants to buy direct from Microsoft.");
  else {
    // Per Jack, 11/22: no "Direct with Microsoft" clause; Microsoft in the
    // partner column reads as nobody holding them, and a real partner is
    // "Partner indicated: <name>".
    if (st.buysDirect) { /* said nothing */ }
    // "No partner indicated. Wants a partner." said the same thing twice,
    // the second half contradicting the first. The ask wins.
    else if (pa.kind === "microsoft" && !st.wantsPartner) parts.push(NO_PARTNER_LINE);
    else if (pa.kind === "partner" && !isOwnCompany(pa.label, company, email)) parts.push(`Partner indicated: ${firstWords(pa.label, 3)}.`);
    if (st.wantsPartner) parts.push("Wants a partner.");
  }

  // Per Jack, 11/23: never quote the row. The verdict still shows, and
  // still moves the grade to Needs Review (see reversalClause).
  if (reversal) parts.push("Reversed: an earlier evaluation was dropped.");

  return parts.join(" ");
}

/** The Product Area sometimes repeats the customer's own name, which is not
 *  a partner. Compared on the normalised name and on the email domain. */
function isOwnCompany(value: string, company: string, email: string): boolean {
  const v = normalizeProductArea(value);
  if (!v) return true;
  if (v === normalizeProductArea(company)) return true;
  const d = getEmailDomain(email);
  return !!d && !isFreeEmailDomain(d) && d.split(".")[0] === v.replace(/\s+/g, "");
}


/** Keep a partner name short — "CDW Logistics LLC" is CDW Logistics. */
function firstWords(s: string, n: number): string {
  const w = String(s || "").trim().split(/\s+/).slice(0, n).join(" ");
  // Never end a name on a dangling connective — a three-word cut of
  // "Microsoft Defender for Identity" read "Microsoft Defender for".
  // A name already ending in a stop ("Dell Marketing L.P.") must not take
  // a second one from the caller's sentence.
  return w.replace(/[(,;:].*$/, "").replace(/\s+(?:for|of|and|&|the|with|to)$/i, "").replace(/\.$/, "").trim();
}

/**
 * The brief's FIRST sentence, taken from the raw note. Per Jack: "the matched
 * snippet should change for the first sentence be more relevant to the raw
 * note in main scanner".
 *
 * It used to open on "Runs <SKUs>.", which says nothing about what the lead
 * wrote and is often false: "service-M365 A1-14 user" is an inbound form
 * ASKING for M365 A1, not running it, and a long note about migrating three
 * Hyper-V VMs to Azure opened on no fact at all.
 *
 *  - A short CRM form line ("Service Industry - D365 Business Central - 20
 *    users") becomes "Wants <product> for <N> users." Both parts are the
 *    row's own words.
 *  - A real note gives its most relevant sentence: the one saying what the
 *    customer wants, sharing words with the match that qualified the row,
 *    stripped of CRM chrome (emails, timestamps, "Referrer:", "Comment |",
 *    the "LF - 24/Sep -" seller tags, the "<industry> - <product> -" lead-in)
 *    and of "The customer stated that", which becomes "They".
 *  - Nothing quotable (contact fields, dates, scorecard text) gives "", and
 *    the brief falls back to what it said before.
 */
const NOTE_LEAD_MAX = 110;
/** Per Jack: "less specific for the reps". Keep a sentence's main clause
 *  and drop the detail hung off it ("…with a focus on Agent Service and
 *  Foundry IQ", "…to ensure seamless integration"), when what is left
 *  still says something. */
const DETAIL_TAIL_RE = /\s+(?:with\s+a\s+focus\s+on|focus(?:ed|ing)\s+on|to\s+ensure|in\s+order\s+to|such\s+as|including|which|that\s+will|leveraging|as\s+well\s+as)\b|,\s+(?:and|which|including|as|with|while|where|so|replace|plus)\b|\s*[;(]|\s+[-–]\s+/i;
function mainClause(s: string): string {
  const m = DETAIL_TAIL_RE.exec(s);
  if (!m || m.index < 25) return s;
  return s.slice(0, m.index).replace(/[,;:\s-]+$/, "") + ".";
}
const LEAD_PRODUCT_RE = /\b(microsoft|m365|o365|office|d365|dynamics|azure|entra|intune|purview|copilot|power\s*(?:bi|apps|automate|platform)|teams|business\s*(?:central|basic|standard|premium)|defender|exchange|sharepoint|onedrive|fabric|e[1357]|f[13]|a[135]|g[135]|crm|erp|windows\s*365|visio|project)\b/i;
const LEAD_INTENT_RE = /\b(want\w*|looking|evaluat\w*|interest\w*|planning|plan\s+to|seek\w*|need\w*|migrat\w*|mov(?:e|ing)|explor\w*|consider\w*|upgrad\w*|replac\w*|request\w*|asked|purchas\w*|buy\w*|implement\w*|deploy\w*|shift\w*|switch\w*|expand\w*|frustrat\w*|struggl\w*|help|assist\w*)\b/i;
function stripCrmChrome(t: string): string {
  return t
    // Mangled apostrophes and dashes repaired, links dropped, before any
    // sentence is chosen — see cleanNoteText.
    .replace(/â€™|â€˜/g, "'").replace(/â€œ|â€\u009d|â€\u201d/g, "\"").replace(/â€“|â€”/g, "-")
    .replace(/(?:\s+(?:see|at|visit|link|url)\s*:?)?\s*(?:https?:\/\/|www\.)\S*[^\s.,;:)]/gi, " ")
    .replace(/\s['"]\s/g, " ")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, " ")
    .replace(/\b\d{4}-\d\d-\d\d(?:[ T]\d\d:\d\d(?::\d\d)?)?(?:\s*(?:PDT|PST|EDT|EST|CDT|CST|UTC))?\s*:?/g, " ")
    .replace(/\bReferrer\s*:[^;|]*[;|]?/gi, " ")
    .replace(/\bSupport\s*Ticket\s*ID\s*:.*$/i, " ")
    .replace(/\bComments?\s*:/gi, " ")
    .replace(/\bComment\s*\|/gi, " ")
    .replace(/(?:^|\s)[A-Z]{2,4}\s*-\s*\d{1,2}\/[A-Za-z]{3,9}\s*-\s*/g, " ")
    .replace(/\b1C[0-9A-F]{2}\b/g, " ")
    .replace(/\*\*|__/g, "")
    // Microsoft's mandatory-field form: "First Comment (Mandatory fields):
    // - Tenant ID: <guid> - Organization details: …". The headers and IDs
    // are form chrome; each " - Label:" starts a new field, so it becomes a
    // sentence break rather than gluing every field into one "sentence".
    .replace(/\b(?:(?:first|second|third|fourth|final|third\s+and\s+final)\s+)?comment\s*\(mandatory\s+fields\)\s*:?/gi, " ")
    .replace(/\b(?:tenant|account|referral|opportunity)\s*id\s*:\s*[\w-]+/gi, " ")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, " ")
    .replace(/\bclose\s+as\s*:\s*\w+/gi, " ")
    .replace(/\s[-–]\s(?=[A-Z][\w ()/&]{2,40}:)/g, ". ")
    .replace(/\b(?:organi[sz]ation\s+details|forecast\s+status|reason\s+of\s+the\s+forecast\s+status|pop\s*\(proof\s+of\s+purchase\))\s*:\s*/gi, ". ")
    .replace(/(?:^|\s)(?:\d{1,2}\)\s*)+(?=\S)/g, " ")
    .replace(/\.(?:\s*\.)+/g, ".")
    .replace(/^[\s:;|,.-]+/, "")
    .replace(/\s+/g, " ")
    .trim();
}
const FORM_LABEL_RE = /^(?:f[13]\s+)?(?:support\s+(?:f[13]\s+)?)?(?:services?(?:\s+industry)?|support|product|education|industry|user|users|government|healthcare|retail|manufacturing)$/i;
const MEETING_CHROME_RE = /\b(follow[- ]up\s+meeting|next\s+(?:conversation|step|meeting|call)|meeting\s+notes|has\s+been\s+scheduled|agreed\s+to\s+(?:hold|meet)|generated\s+by\s+ai|check\s+for\s+accuracy|i'?m\s+following\s+up|my\s+role|opportunity\s+(?:is\s+being\s+)?created|growth\s+opportunity\s+created|not\s+been\s+contacted|new\s+booking|assigned\s+to|created\s+by)\b/i;
/** The seller chasing their own pipeline, not anything the customer said. */
const SELLER_CHATTER_RE = /\b(follow[- ]?up\s+sent|requesting\s+an\s+update|no\s+confirmation|pending\s+(?:partner\s+)?feedback|forecast\w*|pipeline\s+visibility|remain\w*\s+under\s+review|ACR)\b/i;
const CUSTOMER_SUBJECT_RE = /\b(customer|client|they|their|company|organi[sz]ation|team|we|cu)\b/i;
function cleanLeadSentence(u: string): string {
  const t = u.trim()
    .replace(/^[-–•*\s]+/, "")
    .replace(/^(?:situation|description|business\s+need|need|objective|summary|context|current\s+infrastructure|scope)\s*[:-]\s*/i, "")
    .replace(/^(.{0,100}?)\s+-\s+(?=(?:the\s+)?(?:customer|client|they|we|company|our)\b)/i, "")
    .replace(/^(?:the\s+)?(?:customer|client)\s+(?:has\s+)?(?:stated|said|mentioned|confirmed|indicated|noted|shared|explained|expressed)\s+(?:that\s+)?(?=they\b)/i, "")
    // "Truist Bank - Truist Plaza Branch in Atlanta, United States, to …"
    .replace(/\s+-\s+[^,.]{0,60}?\bin\s+[A-Z][\w .]+,\s+(?:United States|USA|US|Canada|United Kingdom|UK)\b,?/g, "")
    // Section banners: "Help Needed from Microsoft ==========".
    .replace(/^.{0,60}?={3,}\s*/, "")
    .replace(/^cu\b/i, "Customer")
    .replace(/\bCU\b/g, "customer");
  return t.trim();
}
function stripTimelinePhrase(u: string): string {
  let out = u;
  for (const re of TIMELINE_PATTERNS) {
    // Numeric dates stay: in these exports they are usually the note's own
    // stamp, and hasForbiddenContent is what keeps those out of a lead.
    if (re.source.includes("[/-]")) continue;
    const g = new RegExp(`\\s*(?:\\b(?:by|in|before|until|starting|from|around|during)\\s+)?(?:${re.source})`, "gi");
    out = out.replace(g, "");
  }
  return out.replace(/\s+([.,;])/g, "$1").replace(/\s{2,}/g, " ").trim();
}
const PRODUCT_FIELD_CLAUSE_RE = /;|\b(?:they|we|our|their|i|is|are|was|run|runs|renew\w*|review\w*|created|recommended|looking|need\w*|want\w*|this|follow)\b|\bfor\b(?!\s+(?:business|enterprise|education|frontline|government|teams|office|microsoft|m365|o365|endpoint|identity|servers?|cloud|storage|sql))|\d+\/\d+/i;
function isProductField(sg: string): boolean {
  const pieces = sg.replace(/\s+etc\.?$/i, "").split(/\s+(?:and|&|plus|with)\s+|\s*[,+]\s*/i).map((x) => x.trim()).filter(Boolean);
  if (!pieces.length || pieces.length > 4 || sg.split(/\s+/).length > 16) return false;
  if (!pieces.some((p) => LEAD_PRODUCT_RE.test(p))) return false;
  return pieces.every((p) => p.split(/\s+/).length <= 10 && !PRODUCT_FIELD_CLAUSE_RE.test(p));
}
// A CRM form line is a few dash-separated fields ending in a quantity —
// "product - Juneau Bone and Joint Clinic - Microsoft 365 Business Premium
// and Microsoft Teams Phone Standard- 30". It is a FIELD LIST, not a
// sentence, so reading it back as "Wants <products> for N users" is not
// quoting the row (11/23): the product name is the row's own wording, which
// "dont make assumptions on the detected sku" requires, and nothing else of
// the row survives.
function formLineFields(fullText: string): { products: string[]; said: string[]; n: number | null } | null {
  const t = stripCrmChrome(cleanText(fullText)).replace(/\s(?:Notes|Description|Summary|Overview)\s*:\s+/g, ". ");
  if (!t || t.length > 160 || /[.!?]\s+\S/.test(t)) return null;
  // A hyphen inside a word is not a field break: "via a non-Intune MDM"
  // split into "non" + "Intune MDM" and read as "Wants Intune MDM", the
  // opposite of the note (11/6).
  const segs = t.split(/\s*[-–:]\s+|\s+[-–:]\s*|(?<!\b(?:non|co|re|pre|multi|cross|self|anti|sub|semi|e|on|off|third|end|real|full|part|high|low|well))(?<=[a-z0-9)])-(?=[A-Za-z0-9])/i).map((x) => x.trim()).filter(Boolean);
  let n: number | null = null;
  for (const sg of segs.slice(-2)) {
    const q = /^(?:users?\s*)?(\d{1,6})\s*(?:users?|seats?|licen[cs]es?)?\.?$/i.exec(sg);
    if (q) n = Number(q[1]);
  }
  const said: string[] = [];
  const products: string[] = [];
  for (const raw of segs) {
    if (FORM_LABEL_RE.test(raw) || /^(?:users?\s*)?\d{1,6}\s*(?:users?|seats?|licen[cs]es?)?\.?$/i.test(raw)) continue;
    const sg = raw.replace(/[.;,]+$/, "").replace(/\s+f[13]\s+services?$/i, "").replace(/^(?:f[13]\s+)?(?:support\s+(?:f[13]\s+)?)?(?:services?(?:\s+industry)?\s+)?/i, "").trim();
    if (!sg) continue;
    if (sg.split(/\s+/).length >= 5 && LEAD_INTENT_RE.test(sg)) said.push(sg);
    // A product field is a short noun phrase — "Microsoft 365 E3", not a
    // clause like "reviewed E3 renewal, 90 seats" or "They run Office 365".
    // A field may list several ("Microsoft 365 Business Premium and
    // Microsoft Teams Phone Standard"): each piece is checked on its own,
    // so a two-product field is not quoted back whole as if raw (11/22).
    // A trailing form LABEL is not part of the product name: a real row
    // reads "… - 30 Business Premium Timeline - 06/02/2027", which rendered
    // "Wants 30 Business Premium Timeline." beside its own Timeline line.
    else if (isProductField(sg)) products.push(sg.replace(/\s+etc\.?$/i, "").replace(/\s+(?:timeline|budget|authority|need|quantity|qty|seats?|users?|licen[cs]es?)$/i, "").trim());
  }
  if (n != null && (n <= 0 || (n >= 1900 && n <= 2100))) n = null;
  const named = products.filter(Boolean);
  return named.length ? { products: named, said, n } : null;
}

/** "Wants Microsoft 365 Business Premium for 30 users." — "" when the row is not a form line. */
export function formLineWant(fullText: string): string {
  const f = formLineFields(fullText);
  if (!f) return "";
  return f.n != null
    ? `Wants ${f.products.join(" + ")} for ${f.n} ${f.n === 1 ? "user" : "users"}.`
    : `Wants ${f.products.join(" + ")}.`;
}

function noteLead(fullText: string, anchor: string, skip?: RegExp): string {
  // "…Referral ID: 7426… Notes: Microsoft Partner is engaging…" — a label
  // opens the real sentence, so break there or it is glued to the IDs.
  const t = stripCrmChrome(cleanText(fullText)).replace(/\s(?:Notes|Description|Summary|Overview)\s*:\s+/g, ". ");
  if (!t) return "";
  const finish = (x: string) => {
    const cut = truncateAtWord(mainClause(cleanLeadSentence(x)), NOTE_LEAD_MAX);
    if (!cut.safe || !cut.text) return "";
    const out = normalizeSentence(cut.text);
    return out.endsWith("….") ? out.slice(0, -1) : out;
  };
  // A BANT block's "Need" field IS what the customer wants, in one line.
  const need = /\bNeed\s*[-:]\s*(.{15,220}?)(?=\s+(?:Timeline|Partner|Budget|Authority)\s*[-:]|$)/i.exec(t);
  if (need && LEAD_PRODUCT_RE.test(need[1]) && !hasForbiddenContent(need[1])) {
    const out = finish(need[1]);
    if (out) return out;
  }
  const form = formLineFields(t);
  if (form) {
    const ask = formLineWant(t);
    const keep = form.said.filter((x) => !isDatedSentence(x));
    if (!keep.length) return ask;
    const said1 = normalizeSentence(cleanLeadSentence(keep[0]));
    // Document Intelligence is the thing they want: it leads.
    return /document\s*intelligence/i.test(ask) ? `${ask} ${said1}` : `${said1} ${ask}`;
  }
  const anchorWords = new Set((anchor.toLowerCase().match(/[a-z][a-z0-9]{3,}/g) ?? []));
  let best = "", bestScore = -1;
  splitSentences(t).forEach((raw, i) => {
    // The timeline is reported on its own line, so a date inside the
    // sentence ("… by Q1 2027") is cut rather than costing the sentence.
    // Per Jack: a sentence carrying a date or time is scrapped outright,
    // unless it is a direct meeting with Microsoft — then it stays as written.
    // A relative time ("last month", "this year") says when, not a date:
    // it is cut, so "They had a phishing incident last month and want a
    // security assessment" still leads instead of being scrapped whole.
    const whole = cleanLeadSentence(raw.replace(RELATIVE_TIME_RE, " ").replace(/\s+([,.;])/g, "$1").replace(/\s{2,}/g, " "));
    const msMeeting = isMicrosoftMeeting(whole);
    if (!msMeeting && isDatedSentence(whole)) return;
    const u = msMeeting ? whole : stripTimelinePhrase(whole);
    if (u.length < 25 || hasForbiddenContent(u)) return;
    let sc = 0;
    // Per Jack: "anything indicating cybersecurity or it support or a
    // partner needs to be direct as its written" — that need leads.
    // Only a sentence that says someone NEEDS it — not a bare feature list
    // ("License utilization, security posture, device compliance) …") and
    // not the seller describing their own pitch ("We also discussed …").
    NEED_VERB_RE.lastIndex = 0;
    const needVerb = NEED_VERB_RE.test(u); NEED_VERB_RE.lastIndex = 0;
    const sellerPitch = /^(?:we\s+(?:also\s+)?(?:discussed|introduced|presented|shared|positioned)|requested\s+discussion\s+areas)\b/i.test(u) || /^[^.]*\)\s/.test(u) && !/\(/.test(u.split(")")[0]);
    if ((NEED_TOPIC_RE.test(u) && needVerb && !sellerPitch) || partnerAskMatch(u)) sc += 5;
    if (LEAD_INTENT_RE.test(u)) sc += 3;
    if (LEAD_PRODUCT_RE.test(u)) sc += 2;
    if (CUSTOMER_SUBJECT_RE.test(u)) sc += 1;
    if (MEETING_CHROME_RE.test(u) && !msMeeting) sc -= 4;
    if (SELLER_CHATTER_RE.test(u)) return;
    if (skip && skip.test(u)) sc -= 6;
    if (/\b\d{2,6}\s*(?:users?|seats?|licen[cs]es?|employees)\b/i.test(u)) sc += 1;
    let shared = 0;
    for (const w of u.toLowerCase().match(/[a-z][a-z0-9]{3,}/g) ?? []) if (anchorWords.has(w)) shared++;
    sc += Math.min(shared, 3);
    if (i === 0) sc += 0.5;
    if (sc > bestScore) { bestScore = sc; best = u; }
  });
  if (!best || bestScore < 4) return "";
  // A security / IT-support / partner need is kept as written — not cut
  // down to its main clause, which is exactly where the need usually sits
  // ("evaluating E5, primarily for antivirus and endpoint protection").
  if (NEED_TOPIC_RE.test(best) || partnerAskMatch(best)) return finishAsWritten(best) || finish(best);
  return finish(best);
}
const RELATIVE_TIME_RE = /\s*\b(?:in\s+|during\s+|over\s+)?(?:the\s+)?(?:last|this|next|past)\s+(?:few\s+)?(?:weeks?|months?|quarters?|years?)\b/gi;
/** Cybersecurity and IT-support needs, as the row words them. */
const NEED_TOPIC_RE = /\b(?:cyber\s*security|cybersecurity|security\s+(?:evaluation|assessment|posture|gaps?|infrastructure|requirements?|capabilities|concerns?|stack|review|audit|hardening|maturity|program|tools?)|secur(?:e|ing)\s+(?:their|the|our)\s+\w+|endpoint\s+(?:protection|security|detection)|antivirus|anti-?virus|\bedr\b|\bxdr\b|\bmdr\b|phishing|ransomware|data\s+loss\s+prevention|\bdlp\b|conditional\s+access|identity\s+(?:protection|and\s+access)|zero\s+trust|\bsiem\b|it\s+support|help\s*desk|service\s+desk|managed\s+(?:it|services?|service\s+provider)|\bmsp\b|co-?managed|outsourc\w*\s+(?:it|their\s+it)|ongoing\s+(?:\w+\s+){0,2}support|document\s*intelligence|azure\s+(?:virtual\s+machines?|vms?|virtual\s+desktop|infrastructure|landing\s+zone|hosting|backup|site\s+recovery)|\bavd\b|landing\s+zone|disaster\s+recovery|migrat\w*|lift[\s-]+and[\s-]+shift|(?:new|another|different)\s+(?:it\s+)?(?:provider|partner|msp)|switch\w*\s+(?:\w+\s+){0,2}(?:providers?|partners?|msps?)|\bmfa\b|multi-?factor|defender|purview|sentinel|intune|endpoint\s+manager|device\s+management|\bmdm\b|mobile\s+device\s+management|autopilot|enrol\w*\s+(?:\w+\s+){0,3}(?:devices?|laptops?|phones?)|copilot(?:\s+studio)?|(?:roll\w*[\s-]*out|rollout|adoption|deploy\w*)\s+(?:of\s+)?(?:microsoft\s+365\s+)?copilot)\b/i;
const NEED_VERB_RE = /\b(?:need\w*|want\w*|looking|seek\w*|interest\w*|request\w*|requir\w*|priorit\w*|goals?|focus\w*|evaluat\w*|explor\w*|plan\w*|help|assist\w*|improv\w*|strengthen\w*|expand\w*|implement\w*|deploy\w*|use|using|build\w*|migrat\w*|mov(?:e|ing)|host\w*|manag\w*|switch\w*|replac\w*|digiti[sz]\w*|extract\w*|automat\w*|set\s*up|configur\w*|roll\w*[\s-]*out|rollout|enrol\w*|adopt\w*|ask)\b/gi;
function finishAsWritten(sentence: string): string {
  let u = cleanLeadSentence(sentence);
  const topic = NEED_TOPIC_RE.exec(u) ?? (partnerAskMatch(u) ? { index: u.toLowerCase().indexOf("partner") } : null);
  // A sentence that fits whole is kept whole: cutting it at the need verb
  // split "Customer's current IT provider is unresponsive and they want a
  // new partner …" into a lead and a duplicate pain quote.
  if (u.length > NOTE_LEAD_MAX + 30 && topic) {
    // Start at the need verb nearest before the topic, so the line reads
    // "needs a security evaluation …" rather than opening mid-sentence.
    let start = 0;
    for (const m of u.matchAll(NEED_VERB_RE)) { if (m.index! <= topic.index && topic.index - m.index! <= 80) { start = m.index!; break; } }
    u = u.slice(start);
    u = u.charAt(0).toUpperCase() + u.slice(1);
  }
  const cut = truncateAtWord(u, NOTE_LEAD_MAX + 30);
  if (!cut.safe || !cut.text) return "";
  const out = normalizeSentence(cut.text);
  return out.endsWith("….") ? out.slice(0, -1) : out;
}
/** The counts in the facts clause the lead sentence does not already
 *  carry: the biggest seat/user count, and an employee count — per Jack,
 *  "make sure we are not missing any user count or employee count". */
function seatsLine(what: string, lead = ""): string {
  const has = (n: number) => new RegExp(`\\b${n}\\b`).test(lead);
  const users = [...what.matchAll(/\b(\d[\d,]*)\s*(seats?|users)\b/g)].map((m) => ({ n: Number(m[1].replace(/,/g, "")), u: m[2] }));
  const top = users.sort((a, b) => b.n - a.n)[0];
  const emp = /\b(\d[\d,]*)\s*employees\b/.exec(what);
  const out: string[] = [];
  if (top && !has(top.n)) out.push(`${top.n} ${/^user/.test(top.u) ? "users" : "seats"}.`);
  if (emp && !has(Number(emp[1].replace(/,/g, "")))) out.push(`${emp[1]} employees.`);
  return out.length ? ` ${out.join(" ")}` : "";
}

/**
 * Per Jack, on a real partner-led Azure note: "big thing here is they are
 * looking for azure architecture support and might need ongoing support".
 * When the row asks for help building or running something on Azure, say
 * that in one line.
 */
const AZURE_HELP_RE = /\b(help\s+needed|seek\w*\s+(?:microsoft'?s\s+)?(?:assistance|help|support)|need\w*\s+(?:help|support|assistance|guidance)|looking\s+for\s+(?:help|support|guidance)|architecture\s+(?:support|guidance|help)|technical\s+architecture)\b/i;
/** The help request itself, or one bullet of its list. */
function azureSupportClause(fullText: string): string {
  if (!/\bazure\b/i.test(fullText) || !AZURE_HELP_RE.test(fullText)) return "";
  // Per Jack, "a bit less specific": the need, not a list of areas.
  return "Looking for Azure architecture support.";
}

/* --- MIGRATIONS: what is moving, and when ---------------------------- *
 * Per Jack: "for migrations just need to know what they are wanting to
 * migrate and if theres a clear timeline". Read off the row's own words;
 * when the row never says what is moving, this returns "" and the normal
 * brief is used instead — nothing is guessed.
 */
const MIGRATION_DEST = "(azure|the\\s+cloud|cloud|microsoft\\s*365|m365|office\\s*365|o365|sharepoint(?:\\s+online)?|one\\s*drive|(?:ms\\s+|microsoft\\s+)?teams|exchange\\s+online|microsoft|fabric|intune|entra(?:\\s+id)?)";
const MIGRATION_WHAT_RE = new RegExp(
  "\\b(?:migrat\\w*|mov(?:e|es|ing)|transition\\w*|lift(?:ing)?\\s+and\\s+shift\\w*|re-?host\\w*|shift\\w*)\\s+" +
  "(?:(?:all|their|our|the|its|entire|existing|remaining|current|of|over|off)\\s+)*" +
  "([^.;:!?]{3,70}?)\\s+(?:to|into|onto)\\s+(?:the\\s+)?" + MIGRATION_DEST + "\\b", "i");
const MIGRATION_FROM_RE = new RegExp(
  "\\bfrom\\s+(?:their\\s+|the\\s+|an?\\s+)?([^.;:!?]{3,50}?)\\s+(?:to|into)\\s+(?:the\\s+)?" + MIGRATION_DEST + "\\b", "i");
const MIGRATION_BARE_RE = new RegExp(
  "\\b(?:migrat\\w*|mov(?:e|ing))\\s+(?:entirely|fully|completely)?\\s*(?:to|into)\\s+(?:the\\s+)?" + MIGRATION_DEST + "\\b", "i");
const titleDest = (d: string) => {
  const t = d.replace(/^the\s+/i, "").trim();
  if (/^azure$/i.test(t)) return "Azure";
  if (/^(?:cloud)$/i.test(t)) return "the cloud";
  if (/^(?:m365|microsoft\s*365|o365|office\s*365)$/i.test(t)) return "Microsoft 365";
  return t.replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bOnedrive\b/, "OneDrive").replace(/\bSharepoint\b/, "SharePoint");
};
/** Is this timeline phrase still ahead (or undatable, like "next quarter")?
 *  A date that already passed is the note's own stamp or a meeting that
 *  happened — never when they want it. */
/** Today in Central time (the platform's clock, per Jack: "cst time"), at
 *  local midnight, so a date that is today still counts as ahead wherever
 *  the browser is. Kept inline: this file imports nothing. Same answer as
 *  lib/centralTime.ts's centralToday. */
// Building an Intl formatter costs ~0.1 ms, and this ran for every timeline
// phrase in every note: ~190 ms per 40,000-lead pass. The answer only
// changes at midnight, so it is kept for a minute.
let centralTodayCache = { at: 0, ms: 0 };
let centralFmt: Intl.DateTimeFormat | null = null;
function centralTodayMs(): number {
  const now = Date.now();
  if (now - centralTodayCache.at < 60_000) return centralTodayCache.ms;
  centralFmt ??= new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" });
  const p: Record<string, string> = {};
  for (const x of centralFmt.formatToParts(new Date(now))) p[x.type] = x.value;
  centralTodayCache = { at: now, ms: new Date(Number(p.year), Number(p.month) - 1, Number(p.day)).getTime() };
  return centralTodayCache.ms;
}
function timelineAhead(phrase: string): boolean {
  const now = centralTodayMs();
  const q = /\bQ([1-4])\s*(?:FY)?\s?(20\d{2})\b/i.exec(phrase);
  if (q) return new Date(Number(q[2]), Number(q[1]) * 3, 0).getTime() >= now;
  const num = /\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/.exec(phrase);
  if (num) { const y = Number(num[3]) < 100 ? 2000 + Number(num[3]) : Number(num[3]); const d = new Date(y, Number(num[1]) - 1, Number(num[2])); return !isNaN(d.getTime()) && d.getTime() >= now; }
  const md = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(?:(\d{1,2}),?\s+)?(20\d{2})\b/i.exec(phrase);
  if (md) { const m = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(md[1].toLowerCase()) / 3; const d = new Date(Number(md[3]), m, md[2] ? Number(md[2]) : 28); return d.getTime() >= now; }
  return true;
}
/** When they want it: the row's labelled "Timeline:", else a quarter,
 *  month or relative window — near `at` when given — that is still ahead. */
/**
 * A timeline is a DATE or a WINDOW, never the sentence around it. Per Jack,
 * 11/23: "no do not quote any sentences" — a labelled value was dragging
 * the rest of the row in behind it ("Timeline: 2/10/2027 Partner Name:
 * Microsoft Corporation", "Timeline: Customer anticipates exceeding 300
 * licenses a…"). Keep the date or window and drop whatever follows.
 */
function tightenTimeline(v: string): string {
  const date = /^\s*(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2})/.exec(v);
  if (date) return date[1];
  const month = /^\s*((?:early|mid|late|end of|beginning of|start of)?\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?(?:\s+\d{4})?)/i.exec(v);
  if (month) return month[1].trim();
  const q = /^\s*(Q[1-4](?:\s+(?:of\s+)?\d{4})?|[Hh][12]\s*\d{4}|FY\s*\d{2,4})/.exec(v);
  if (q) return q[1].trim();
  const rel = /^\s*((?:within|in|next|over the next|by)\s+(?:the\s+)?(?:\d+|a|one|two|three|six|twelve)?\s*(?:-\s*\d+\s*)?(?:day|week|month|quarter|year)s?)/i.exec(v);
  if (rel) return rel[1].trim();
  // Nothing date-shaped at all is prose, not a timeline — so it is dropped
  // rather than quoted ("Timeline: Customer anticipates exceeding 300
  // licenses around\u2026").
  return "";
}
export function wantedTimeline(fullText: string, at = -1): string {
  const t = String(fullText || "").replace(/\s+/g, " ");
  const labelled = TIMELINE_LABEL_RE.exec(t);
  if (labelled) {
    const v = labelled[1].trim().replace(/[,;]$/, "");
    if (v && !/^(?:not\b.*|n\/?a|none|tbd|unknown|pending|-+|next|to be \w+)$/i.test(v) && timelineAhead(v)) return tightenTimeline(v);
  }
  const from = at >= 0 ? Math.max(0, at - 200) : 0;
  const scope = at >= 0 ? t.slice(from, at + 300) : t;
  for (const re of TIMELINE_PATTERNS) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    // A booked meeting's date is not a buying window — see isMeetingDate.
    for (const m of scope.matchAll(g)) if (timelineAhead(m[0]) && !isMeetingDate(t, from + m.index, m[0].length)) return m[0].trim();
  }
  return "";
}
function migrationClause(fullText: string, google: boolean): { what: string; when: string; bare?: boolean } | null {
  const t = stripCrmChrome(cleanText(fullText));
  if (google) {
    const g = new RegExp(G_SRC, "i").exec(t);
    const src = g ? g[0].replace(/\s+/g, " ").replace(/^gmail$/i, "Gmail").replace(/^google\s*work\w*$/i, "Google Workspace") : "Google";
    const d = new RegExp(MS_DST, "i").exec(t.slice(g ? g.index : 0));
    return { what: `Moving off ${src} to ${d ? titleDest(d[0]) : "Microsoft 365"}.`, when: wantedTimeline(t, g ? g.index : 0) };
  }
  // Per Jack: "if a company is looking to migrate to azure or on prem to
  // azure just be direct with the notes". On-prem → Azure, and a named
  // workload moving to Azure, read as one plain line.
  // What is moving, in the row's words: "migrate 3 on-prem Hyper-V servers
  // to Azure" reads "Migrating 3 on-prem Hyper-V servers to Azure."
  const named = /\b(?:migrat\w*|mov(?:e|ing)|lift(?:ing)?\s+and\s+shift\w*)\s+((?:(?!to\b|into\b|onto\b)[\w&/-]+\s+){1,7}?)(?:to|into|onto)\s+(?:the\s+)?(azure|cloud)\b/i.exec(t);
  if (named) {
    const obj = named[1].trim().replace(/^(?:our|their|the|its|all|a)\s+/i, "");
    if (obj && !/^(?:it|them|this|that|everything|entirely|fully|completely|over|forward)$/i.test(obj) && !/^(?:from|off|away)\b/i.test(obj) && !/\b(?:google|gmail|workspace)\b/i.test(obj)) {
      return { what: `Migrating ${obj} to ${titleDest(named[2])}.`, when: wantedTimeline(t, named.index) };
    }
  }
  const onPrem = /\bon[\s-]?prem(?:ise|ises)?\b[^.;]{0,80}?\b(?:to|into|→|->)\s+(?:the\s+)?(azure|cloud)\b/i.exec(t);
  if (onPrem) return { what: `Migrating on-prem to ${titleDest(onPrem[1])}.`, when: wantedTimeline(t, onPrem.index) };
  const workload = /\b(server\s+estate|servers?|vms?|virtual\s+machines?|workloads?|infrastructure|data\s*cent(?:er|re)s?|databases?|file\s+servers?|applications?|apps?)\b[^.;]{0,60}?\b(?:move|moving|migrat\w*|lift(?:ing)?\s+and\s+shift\w*)\s+(?:to|into)\s+(azure)\b/i.exec(t);
  if (workload) {
    const noun = workload[1].toLowerCase().replace(/^vms?$/, "VMs").replace(/^server estate$/, "the server estate");
    return { what: `Migrating ${noun} to Azure.`, when: wantedTimeline(t, workload.index) };
  }
  let at = 0;
  for (const raw of splitSentences(t)) {
    const pos = t.indexOf(raw, at); if (pos >= 0) at = pos;
    const u = cleanLeadSentence(raw);
    if (hasForbiddenContent(u) || SELLER_CHATTER_RE.test(u)) continue;
    const m = MIGRATION_WHAT_RE.exec(u);
    if (m) {
      const what = m[1].replace(/^(?:from|off)\s+/i, "").replace(/\s+/g, " ").trim();
      if (what.split(" ").length <= 9 && !/\b(?:forward|ahead|away|quickly|along)\b$/i.test(what) && !/^(?:entirely|fully|completely|everything)$/i.test(what)) {
        return { what: `Migrating ${what} to ${titleDest(m[2])}.`, when: wantedTimeline(t, at) };
      }
      // "We want to move entirely to cloud" — no object, but a plain
      // statement of the whole move.
      if (/^(?:entirely|fully|completely|everything)$/i.test(what)) {
        return { what: `Moving ${what.toLowerCase()} to ${titleDest(m[2])}.`, when: wantedTimeline(t, at) };
      }
    }
    const f = MIGRATION_FROM_RE.exec(u);
    if (f && f[1].split(" ").length <= 7) return { what: `Moving from ${f[1].trim()} to ${titleDest(f[2])}.`, when: wantedTimeline(t, at) };
  }
  // "move entirely to the cloud" names no object. It is only used when the
  // row has no better opening line of its own (see buildCallBrief).
  const b = MIGRATION_BARE_RE.exec(t);
  if (b) return { what: `Moving to ${titleDest(b[1])}.`, when: wantedTimeline(t, b.index), bare: true };
  return null;
}

export function buildCallBrief(
  category: CategoryKey,
  licensing: LicensingResult | null,
  platform: PlatformResult | null,
  fullText: string,
  productArea = "",
  company = "",
  email = "",
): string {
  const dynamics = category === "dynamics365";

  // ----------------------------------------------------------------
  // DYNAMICS: facts only, no score, no generated question.
  //
  // Per Jack: "pull back on the matched snippet for dynamics i want that a
  // bit shorter and more focused on the real notes", "i dont need a score
  // for dynamics", and the spec itself: "i just need the platform in
  // dyanmics mentioned the user count if theres info on a partner and
  // timeline ... if theymention a pain they havce".
  //
  // Measured before changing it: Dynamics notes ran a median 179 chars and
  // the generated "Ask ..." sentence was 59% of ALL Dynamics note text,
  // firing on 591 of 591 rows — and 529 of those carried the IDENTICAL
  // 106-character sentence. A constant printed 529 times is not
  // information; a rep learns it once. Facts only takes the median to ~55.
  //
  // Every clause is omitted unless the row states it, so a thin row reads
  // short rather than padded. On the real files only 43% state a seat
  // count, 37% any timeline and 7% a pain.
  if (dynamics) return buildDynamicsBrief(platform, fullText, productArea, company, email);

  // WHAT IT IS ABOUT — the row's own wording for the product, and a count
  // it actually stated. A Dynamics row reads its product from the DYNAMICS
  // hit, never from the licensing engine: on a real Business Central lead
  // whose long note also mentions Power BI, taking the licensing hit
  // rendered "5 seats on Power BI Premium" on a Business Central call.
  const dynHit = platform?.hits.find((h) => h.category === "Dynamics 365");
  const hits = licensing?.hits ?? [];
  // A count only ever gets attached to the product that STATED it. The
  // row-level licensing count is the best number anywhere in the row, which
  // is not the same thing: "400 seats on Visio / SharePoint" pinned a 400
  // to two products, neither of which wrote it. Same defect class Jack
  // already called out as "Business Basic · 818".
  const counted = hits.filter((h) => h.count != null && h.count > 0)
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))[0];
  const seats = dynamics ? (platform?.dynamicsSeatCount ?? null) : (counted?.count ?? null);
  const platformSeats = dynamics || seats != null ? null : seatsStatedInRow(platform, fullText);

  // WHAT THEY RUN — per Jack's target line, "Runs O365 and M365." The
  // licensing SKUs the row named, in its own wording, each carrying only
  // the count IT stated ("if theres a user count do attach that and keep
  // it in the notes"). Capped at three: past that it is a licence
  // inventory, the same thing the SKU chips were condensed for.
  const runsList = hits.map((h) => h.matched).filter(Boolean).slice(0, RUNS_NAMED_MAX);
  const runsProduct = runsList.join(" and ");
  const withSeats = (name: string) => {
    const h = hits.find((x) => x.matched === name && x.count != null && x.count > 0);
    return h ? `${name} (${h.count} ${h.count === 1 ? "seat" : "seats"})` : name;
  };
  const runs = runsList.length
    ? `Runs ${runsList.map(withSeats).join(runsList.length === 2 ? " and " : ", ")}.`
    : "";

  const product = dynamics
    ? longestDynamicsProduct(dynHit?.snippet ?? "", fullText) || "Dynamics 365"
    : runsProduct;
  // The Dynamics clause is about the Dynamics product in play, not an
  // installed base — a Dynamics lead is usually evaluating it, not running
  // it. Per Jack: "if dynamics be about dynamics and what platform theyre
  // on today anf the pain theyre epxerincing".
  const whatBase = dynamics
    ? (seats != null && seats > 0
        ? `${seats} seats on ${product}.`
        // The row stated a count but no single product carried it, so the
        // two are reported as the separate facts they are rather than
        // joined into a claim the row never made.
        : licensing?.count
          ? `${product}. ${licensing.count} seats stated.`
          : `${product}, no seat count stated.`)
    : runs
      || (licensing?.count ? `${licensing.count} seats stated.` : "")
      // Per Jack, "if theres a user count do attach that and keep it in the
      // notes" — and a row can state one with no SKU to hang it on at all.
      // "Looking to move from Google Workspace to Microsoft 365 for 120
      // users" has no catalogue SKU, so the licensing engine never ran and
      // the 120 was being dropped. Read it off the hit that DID qualify the
      // row, with the same masked window the licensing engine uses so a
      // product's own digits can never be mistaken for a headcount.
      || (platformSeats != null ? `${platformSeats} seats stated.` : "");
  // Per Jack: "make sure we are not missing any user count or employee
  // count if listed in the raw notes". When nothing above carried a number,
  // the first count the notes state rides along, worded as what it is —
  // users or employees — and never attached to a product it wasn't
  // written beside. Read off the masked text, so "Microsoft 365" is never
  // 365 people.
  // "Microsoft 365 E5" has digits but no count — test for a count clause.
  const hc = dynamics ? { users: null, employees: null } : statedHeadcount(fullText);
  const hasCount = /\b\d+ (?:seats?|users)\b/.test(whatBase);
  const headcount = [
    !hasCount && hc.users != null ? `${hc.users} users stated.` : "",
    hc.employees != null && !new RegExp(`\\b${hc.employees}\\b`).test(whatBase) ? `${hc.employees} employees.` : "",
  ].filter(Boolean).join(" ");
  const what = [whatBase, headcount].filter(Boolean).join(" ");
  // Arithmetic on a number the row stated — not a judgement about the
  // customer. Only above a threshold, so it means something when it shows.
  const size = seats != null && seats >= LARGE_ESTATE_SEATS ? " Large estate." : "";

  // WHERE THEY ARE GOING / WHO HANDLES IT — see directionClause.
  const directionFull = directionClause(productArea, company, email, runsProduct || product);
  // Per Jack: "it doesnt matter if microsoft is pitching them we can still
  // partner with them" — that clause is dropped everywhere. Who handles it
  // (a named partner, or direct) still stays.
  const direction = /^Microsoft is already pitching/.test(directionFull) ? "" : directionFull;
  // Partner or direct, from the notes. Skipped when the Product Area
  // already said "Goes direct with Microsoft", so it is never said twice.
  const st = partnerStanceOf(fullText);
  const columnDirect = classifyProductArea(productArea).kind === "microsoft";
  const stanceRaw = partnerStanceLine(columnDirect && st.wantsPartner ? { ...st, buysDirect: true } : st);
  // Never said twice: the Product Area already said direct, or the opening
  // line already says they need a partner (checked once the lead is known).
  const stanceBase = stanceRaw;
  // A row can qualify on a platform gate alone — an Azure migration, a
  // Google→Microsoft move — naming no SKU and carrying no usable Product
  // Area. 19 of 742 real Strong Signal rows land here. Rather than open on
  // the ask with nothing in front of it, name the thing that matched and
  // say plainly that the row carries no product detail.
  const matchedArea = platform?.hits[0]?.category ?? "";
  // Per Jack: a security, IT-support, provider-switch, device-management,
  // Copilot or Azure-infrastructure need LEADS the note. It used to be a
  // fallback only, so once 11/23 stopped the note quoting the row, a
  // security row with a seat count read "80 seats stated." and never said
  // what they wanted. The topic is said first, then the products/count.
  const TOPIC_SAYS: Partial<Record<BriefTopic, string>> = {
    switch: "Wants to change IT provider.",
    support: "Wants IT support or a managed service.",
    security: "Security need.",
    devices: "Device management (Intune).",
    copilot: "Copilot.",
    azureInfra: "Azure infrastructure.",
  };
  const topicKey = briefTopicOf(fullText, platform);
  const topicSays = topicKey ? TOPIC_SAYS[topicKey] ?? "" : "";
  // Nothing else to say: the topic admits the row carries no more.
  const topicAlone = topicSays ? topicSays.replace(/\.$/, "; the row gives no more detail.") : "";
  // A CRM form line states the want outright — "Wants Microsoft 365
  // Business Premium and Microsoft Teams Phone Standard for 30 users." It
  // wins over the derived product clause, which would otherwise say the
  // same products again as "Runs …" and lose the field's own count (11/22).
  const formWant = formLineWant(fullText);
  const noted = formWant
    || (what || direction
      ? what
      : topicAlone || (matchedArea ? `${matchedArea}, no products or seat count named in the row.` : ""));
  // The first sentence leads with what the raw note says. The SKU clause
  // stays only when it carries a count the lead sentence does not, and then
  // says "Mentions", since naming a product is not the same as running it.

  const azureHelp = azureSupportClause(fullText);
  // Per Jack: Azure Document Intelligence "has to be known" — a row that
  // names it always says so, even when its opening line does not.
  const wantsDocIntel = DOCUMENT_INTELLIGENCE_RE.test(fullText);
  // The help request is already said by azureHelp, so the lead goes to what
  // the row is about rather than repeating it.
  // Per Jack, 11/23: "i want the scanner to just give a straight forward
  // high level few words what the raw note indicates they want", and "no
  // do not quote any sentences". The brief no longer lifts the row's own
  // sentence: every clause below is derived. The row's PRODUCT WORDING is
  // still its own (a name is not a sentence, and "dont make assumptions on
  // the detected sku" still stands) — what goes is the quoted prose.
  // Never said twice: once the opening clause is the engine's own wording,
  // "Wants IT support or a managed service." already says they want a
  // partner, so the stance line is dropped rather than repeating it.
  const opener = `${topicSays || topicAlone} ${formWant}`;
  const stance = /\b(?:partner|msp|csp|reseller|consultant|integrator|managed\s+service)/i.test(opener) && /^Wants to work with a partner\.$/.test(stanceBase) ? "" : stanceBase;
  // "Direct with Microsoft today, wants to work with a partner." already
  // says what the Product Area's "Goes direct with Microsoft." would.
  const dirShown = direction;
  // Document Intelligence leads the note: it is the thing they want, and
  // the row's own sentence (what the documents are) follows it.
  const stated = [
    wantsDocIntel ? "Wants Azure Document Intelligence." : "",
    // The topic leads whenever the row names one AND there is detail after
    // it; with no detail, `noted` already carries the longer wording.
    (what || formWant) && topicSays ? topicSays : "",
    wantsDocIntel && (!what || noted === "Wants Azure Document Intelligence.") ? "" : noted,
    azureHelp].filter(Boolean).join(" ");

  // WHAT ELSE THE ROW SAYS — quoted, windowed to the match, dropped when
  // absent. Never inferred: ~94% of real rows say none of this.
  const anchor = dynHit?.snippet || licensing?.snippet || "";
  const incumbent = dynamics ? nearestIn(fullText, anchor, INCUMBENT_PLATFORM_RE) : "";
  // Per Jack, M365 / Azure notes should be "more focused on the pain point".
  // The windowed PAIN_RE quote comes first; failing that, any pain the row
  // states anywhere (statedPain), still quoted, never inferred.
  // A row that walked the deal back states no reason: on a real row that
  // "renewed with Google instead" the renewal pattern read as a live
  // renewal coming up, which is the opposite of what happened.
  const pain = reversalClause(fullText) ? "" : derivedReason(fullText);

  // A LEAD THAT SAID NO STILL READS AS A LIVE DEAL WITHOUT THIS.
  //
  // Caught by snippet-truth, and it is the worst thing this change could
  // have shipped: "We looked at Dynamics 365 Business Central, but decided
  // to stay on QuickBooks for now" produced "On QuickBooks today. Ask what
  // is forcing the change" — nothing is forcing a change, they just
  // declined. "Azure migration was scoped, but the project is cancelled"
  // scored 62 High and asked who owns the Azure bill.
  //
  // The old quoting path had REVERSAL_RE and refused to quote across one; a
  // written brief has to carry it instead, because it is no longer limited
  // to one sentence. The forward-looking questions are wrong on these rows,
  // so the reversal replaces them with the only two worth asking.
  const reversal = reversalClause(fullText);
  const known = [
    incumbent ? `On ${incumbent} today.` : "",
    pain,
  ].filter(Boolean).join(" ");
  if (reversal) {
    return sentenceCase([
      stated ? `${stated}${size}` : "",
      dirShown,
      // A partner ask the row then walked back is not a live ask.
      /^Wants to work with a partner/.test(stance) ? "" : stance,
      known,
      "Row reverses an earlier evaluation.",
    ].filter(Boolean).join(" "));
  }

  // MIGRATIONS: what is moving and when, then the ask — nothing else.
  const migrating = !!(platform?.isGoogleToMicrosoft || platform?.isGoogleWorkspaceMigration);
  const mig = migrating ? migrationClause(fullText, !!platform?.isGoogleWorkspaceMigration) : null;
  // A bare "moving to the cloud" only stands in when the row has no
  // opening line of its own — never over a real one like "Customer has 6
  // copilot licenses and want to expand across all 305 E3 users".
  // The move leads unless it is BARE — "moving to the cloud", no object —
  // and the row names products with real counts. "Customer has 6 copilot
  // licenses and want to expand across all 305 E3 users", which Jack
  // called out as the right note, keeps its products even when a vague
  // move is mentioned further down. (Before 11/23 this compared the row's
  // quoted opening sentence; the note no longer quotes one, so it is read
  // off the counted products instead.)
  const hasCountedProducts = hits.some((h) => h.count != null && h.count > 0);
  const migration = mig && (!mig.bare || !hasCountedProducts) ? mig.what : "";
  if (migration && mig) {
    const when = mig.when;
    return sentenceCase([
      // A stated user/employee count still rides along — per Jack, never
      // drop one.
      what ? `${migration}${seatsLine(what, migration)}` : migration,
      when ? `Timeline: ${when.replace(/[.\s]+$/, "")}.` : "",
      // The migration line does not show the opening sentence, so a partner
      // ask in it still has to be said here.
      stanceBase,
      // An Azure move keeps the Azure ask; a Microsoft 365 / Google move
      // ends on the facts.
      /\b(?:Azure|the cloud)\.$/.test(migration) ? azureAsk(false) : "",
    ].filter(Boolean).join(" "));
  }

  // Per Jack: "we need to know exactly what they want and if theres a
  // timeline of when they want it".
  // Azure is decided by the DIRECTION, not the installed base: the Product
  // Area column, or the hit that qualified the row.
  const azureDirection = !dynamics && (
    /\bazure\b/i.test(productArea) ||
    (platform?.hits ?? []).some((h) => h.category === "Azure" || h.category === "Microsoft Fabric") ||
    !!azureHelp || hits.length === 0);

  const whenWanted = wantedTimeline(fullText);
  const whenLine = whenWanted && !stated.toLowerCase().includes(whenWanted.toLowerCase()) ? `Timeline: ${whenWanted.replace(/[.\s]+$/, "")}.` : "";
  // Per Jack, 11/23: a row that states a Need gets that detail instead of
  // the generic ask — "1st one is better be more like that if high level
  // details". The ask exists to get what the row did not say; when the row
  // DID say it, asking is noise. It also beats the "Runs …" clause, which
  // on his own example listed a product the row only floated for later.
  const need = needStatement(fullText);
  const wantLine = need
    ? [topicSays || (wantsDocIntel ? "Wants Azure Document Intelligence." : ""), need]
        .filter(Boolean).join(" ") || stated
    : stated;
  return sentenceCase([
    wantLine ? `${wantLine}${size}` : "",
    whenLine,
    dirShown,
    stance,
    known,
    azureDirection && !need ? azureAsk(!!pain) : "",
  ].filter(Boolean).join(" "));
}
/** The brief opens with the row's OWN wording for the product, which is
 *  often lowercase in a CRM note ("customer engagement, no seat count
 *  stated."). Capitalising the first letter is sentence casing, not a
 *  rewrite: every other character, including the quoted wording itself,
 *  is left exactly as the row wrote it. */
const sentenceCase = (s: string) => s.replace(/^[a-z]/, (c) => c.toUpperCase());
/** At most this many named SKUs in the "Runs …" clause. Past three it is a
 *  licence inventory rather than a reason to call — the same judgement
 *  SKU_CHIPS_SHOWN already makes for the Detected column. */
const RUNS_NAMED_MAX = 3;
/** A stated seat count at or above this reads as a large estate. Purely a
 *  band on a number the row gave; nothing is inferred about the company. */
export const LARGE_ESTATE_SEATS = 500;

/** "(72) ▲ We are looking for a partner to migrate 240 users…" — the score
 *  first, then the band mark, then whatever the row actually said. This is
 *  also the CSV Notes column, so an export carries the same read. */
export function formatMatchedSnippet(summary: string, score: number | null | undefined, band: Priority): string {
  // Per Jack (11/22): "do not do scores anymore" — the number is gone from
  // the note; the priority symbol he asked for by name stays. The score
  // itself is still computed and still drives the band, this is the note
  // text only. `score` is kept in the signature so every caller and the
  // band it passes are unchanged.
  void score;
  const body = String(summary || "").trim();
  const head = PRIORITY_SYMBOL[band];
  return body ? `${head} ${body}` : head;
}
/** The inverse of formatMatchedSnippet: the row's own words, with the
 *  score/band head removed. Anything asserting the snippet is VERBATIM has
 *  to compare against this, not the displayed string — the head is metadata
 *  the engine adds, and that guarantee still has to hold underneath it. */
export function stripSnippetPrefix(snippet: string): string {
  // The score is optional: a no-signal line opens on the mark alone.
  return String(snippet || "").replace(/^(?:\(\d{1,3}\)\s*)?[\u25B2\u25B8\u25BC\u2715]\s*/, "");
}
/** The scanned note for a row the engine found no Dynamics / M365 / Azure /
 *  licensing signal in. Per Jack: Needs Review and Bad Leads "should store
 *  as scanned with the new note" and "no visibility of the raw note without
 *  the pin code" — these rows used to store the raw CSV note verbatim, so
 *  the scanned note and the locked raw note read the same. One short line:
 *  the mark, that nothing qualified, then the row's most relevant sentence
 *  picked and cleaned the same way the Main brief opens. */
export function noSignalNote(raw: unknown, says = "No Dynamics, M365, Azure or licensing signal."): string {
  const lead = noteLead(String(raw ?? ""), "");
  return cleanNoteText(`${PRIORITY_SYMBOL.low} ${says}${lead ? ` ${lead}` : ""}`);
}
/** Whether a stored note is already a scanned note (score or mark head, or
 *  the no-signal line) rather than raw CSV text. */
export function looksScanned(note: string): boolean {
  const top = String(note || "").split("\n")[0].replace(/^\d{4}-\d{2}-\d{2} · /, "").trim();
  return /^(?:\(\d{1,3}\)\s*)?[▲▸▼✕◆★⚑]/.test(top);
}
export const PRIORITY_META: Record<Priority, { label: string; short: string; color: string; bg: string; hint: string }> = {
  high:   { label: "High priority",   short: "High",   color: "#0E7A72", bg: "#E3F3F1", hint: "Cleared the promotion gate. These are the calls, and they are the only leads in the downloads." },
  medium: { label: "Medium priority", short: "Medium", color: "#9A5B22", bg: "#FBF0E2", hint: "Did not clear the gate, but the row says something real — a named product with language behind it, and no count ruling it out. Worth a read before you drop it." },
  low:    { label: "Low priority",    short: "Low",    color: "#5B6B72", bg: "#EEF1F2", hint: "A confirmed seat count under the threshold, or a bare product code with nothing written behind it. Real but small, or unevidenced. Still visible and still promotable by hand." },
  dq:     { label: "Bad Leads",       short: "Bad",    color: "#B5443B", bg: "#FBEAE8", hint: "Auto-disqualified. Not a low score \u2014 a rule said no. Still visible and reversible, never downloaded." },
};


export interface MainScore {
  score: number;
  breakdown: string[];
  factorPoints: Record<keyof MainWeights, number>;
  /** Google \u2192 Microsoft. Pinned to the very top of High, whatever it scores. */
  pinned: boolean;
}

/** Everything the score reads, so it can be computed without a ResultRow. */
export interface MainScoreInput {
  tier: Tier;
  /** The literal Google Workspace -> Microsoft 365 move. This is what
   *  pins, per Jack; isGoogleToMicrosoft below is the WIDER migrations
   *  flag (it also covers generic modernization and Azure lift-and-shift)
   *  and is only a partial hot signal. Nothing calls this engine yet -
   *  see CLAUDE.md - but the two must not disagree when it is wired. */
  isGoogleWorkspaceMigration: boolean;
  isPartnerSeeking: boolean;
  isGoogleToMicrosoft: boolean;
  isBusinessCentral: boolean;
  isSalesCrm: boolean;
  dynamicsModuleTier: number;
  dynamicsSeatCount: number | null;
  licensingCount: number | null;
  hasNamedSku: boolean;
  hotKind: "none" | "docIntelligence" | "appBuild" | "partner" | "security";
  hasPhone: boolean;
  hasEmail: boolean;
  hasCompany: boolean;
  personalEmail: boolean;
  qualifyThreshold: number;
}

/** 250 seats is where the seat factor saturates: past that it is a big
 *  deal either way, and scaling further would let one huge number drown
 *  every other factor. */
const SEAT_SATURATION = 250;

export function scoreMainLead(
  input: MainScoreInput,
  weights: MainWeights = DEFAULT_MAIN_WEIGHTS,
): MainScore {
  const w = weights;
  const total = w.hotSignal + w.intent + w.seats + w.specificity + w.reach + w.hygiene || 1;
  const breakdown: string[] = [];
  const raw: Record<keyof MainWeights, number> = { hotSignal: 0, intent: 0, seats: 0, specificity: 0, reach: 0, hygiene: 0 };
  const add = (k: keyof MainWeights, label: string, fraction: number) => {
    const pts = w[k] * Math.max(0, Math.min(1, fraction));
    raw[k] = pts;
    if (pts > 0) breakdown.push(`${label} +${Math.round((100 * pts) / total)}`);
  };

  // Google -> Microsoft is full marks, per Jack: "companies going from
  // google to microsoft are huge opps." Everything else hot sits below it.
  const hotFraction =
    input.isGoogleWorkspaceMigration ? 1
      : input.hotKind === "docIntelligence" || input.hotKind === "appBuild" ? 0.75
      : input.isGoogleToMicrosoft ? 0.7
      : input.hotKind === "partner" ? 0.6
      : input.hotKind === "security" ? 0.5
      : 0;
  add("hotSignal",
      input.isGoogleWorkspaceMigration ? "Google \u2192 Microsoft migration"
        : input.hotKind === "docIntelligence" ? "Azure Document Intelligence"
        : input.hotKind === "appBuild" ? "custom app build on Azure"
        : input.hotKind === "partner" ? "bringing in a partner"
        : input.hotKind === "security" ? "security design work"
        : "no hot signal",
      hotFraction);

  // The gate the lead already had to clear. Weighted so that clearing it is
  // on its own enough to reach the default High line — which is what keeps
  // today's Strong Signal set exactly as it is.
  add("intent", input.tier === "signal" ? "cleared the promotion gate" : "mention only, gate not cleared",
      input.tier === "signal" ? 1 : 0);

  const count = input.licensingCount ?? input.dynamicsSeatCount;
  const floor = Math.max(1, input.qualifyThreshold);
  add("seats",
      count == null ? "no stated seat count" : `${count} seats stated`,
      count == null ? 0 : Math.max(0.35, Math.min(1, count / SEAT_SATURATION)) * (count >= floor ? 1 : 0.4));

  // Business Central / ERP above Sales / CRM above everything else — the
  // same precedence the Dynamics ranking and the View tabs already use.
  const spec =
    input.isBusinessCentral || input.dynamicsModuleTier === 0 ? 1
      : input.isSalesCrm || input.dynamicsModuleTier === 1 ? 0.7
      : input.hasNamedSku ? 0.5
      : 0;
  add("specificity",
      input.isBusinessCentral || input.dynamicsModuleTier === 0 ? "Business Central / ERP"
        : input.isSalesCrm || input.dynamicsModuleTier === 1 ? "Sales / CRM"
        : input.hasNamedSku ? "a named Microsoft SKU"
        : "generic mention, no named product",
      spec);

  add("reach",
      input.hasPhone && input.hasEmail ? "phone + email" : input.hasPhone ? "phone only" : input.hasEmail ? "email only" : "no phone or email",
      (input.hasPhone ? 0.6 : 0) + (input.hasEmail ? 0.4 : 0));

  add("hygiene",
      !input.hasCompany ? "no company name"
        : input.personalEmail ? "personal email domain"
        : "company named, work email",
      (input.hasCompany ? 0.6 : 0) + (input.personalEmail || !input.hasEmail ? 0 : 0.4));

  const sum = (Object.keys(raw) as (keyof MainWeights)[]).reduce((n, k) => n + raw[k], 0);
  const score = Math.round((100 * sum) / total);
  const factorPoints = Object.fromEntries(
    (Object.keys(raw) as (keyof MainWeights)[]).map((k) => [k, Math.round((100 * raw[k]) / total)]),
  ) as Record<keyof MainWeights, number>;
  const pinned = input.isGoogleWorkspaceMigration || input.isPartnerSeeking;
  if (pinned) {
    const why = topPriorityReason(input) as TopPriorityReason;
    breakdown.unshift(`\u2605 ${TOP_PRIORITY_META[why].label} \u2014 pinned to the top`);
  }
  return { score, breakdown, factorPoints, pinned };
}

/** What `priorityOf` needs beyond the tier to split Needs Review in two. */
export interface PriorityInput {
  tier: Tier;
  /** A CONFIRMED seat/user/licence count below the qualify threshold, from
   *  either engine. Per Jack, on his own example — "Service - Copilot
   *  Studio - 2 users … this is low anything like this is low, the only
   *  reason it could be worth engaging still if the company is large
   *  enough and a right industry but dont filter that here." A real deal,
   *  just small: Low, not Bad. */
  subThreshold?: boolean;
  /** The row names a SPECIFIC Microsoft product — a licensing SKU hit, or a
   *  Dynamics module identified as ERP/Business Central or Sales/CRM —
   *  rather than only tripping a generic category pattern. Absent on a bare
   *  Tier, which therefore reads as Low: the conservative default, and
   *  byte-identical to the two-band behaviour every existing caller had. */
  namesSpecificProduct?: boolean;
}

/**
 * The band. Auto-DQ always wins, then the promotion gate decides High, and
 * Needs Review splits into Medium and Low. Keeping `tier === "signal"` as
 * the High test guarantees the downloads, the Lead Library and History see
 * exactly the set they saw before scoring existed — this function has never
 * moved a lead into or out of a file, and still doesn't.
 *
 * THE MEDIUM/LOW SPLIT IS CATEGORICAL, NOT A SCORE CUTOFF, and that is the
 * whole point. The first attempt used an uncalibrated score threshold of 30
 * and was removed, because non-signal scores cluster hard (`intent` is 22 of
 * 108 and binary on tier, and little else varies on a row that did not
 * qualify): the two real files landed 1,048/4/7,474 and 1,851/451/0. A band
 * that is empty on one file and holds everything on the other is not a band.
 *
 * Measured on both real files, the two occupy DISJOINT score ranges at this
 * tier — Bookleads clusters at 24 (max 48), CSP at 36 — so `>=25` empties
 * Low on one file and `>=40` is wrong on the other. There is no cutoff that
 * works for both, and there never will be while the score leans on
 * `hasNamedSku`, which is 9% of one file and 89% of the other.
 *
 * So the split is drawn from two things the row actually says, both of which
 * Jack has ruled on directly. A confirmed count under the threshold is Low:
 * real, but small. Matching only a generic category pattern — no SKU, no
 * identified Dynamics module — is Low: unevidenced. Naming a specific
 * product with nothing ruling it out is Medium: worth a read. That splits
 * 691/6,930 and 477/156 on the two files, populated and meaningful on both.
 *
 * Takes a bare Tier as well, so existing callers and suites are unchanged:
 * without `namesSpecificProduct` a mention row reads Low, which is exactly
 * what the two-band version returned.
 */
export function priorityOf(input: Tier | PriorityInput): Priority {
  const it: PriorityInput = typeof input === "string" ? { tier: input } : input;
  if (it.tier === "dq") return "dq";
  if (it.tier === "signal") return "high";
  return it.subThreshold || !it.namesSpecificProduct ? "low" : "medium";
}

/** Rank for the table and the downloads: pinned first, then score, then
 *  file order via the caller's stable index. Mirrors compareCspLeads and
 *  compareSmcScores so all three scanners sort alike. */
export function compareMainScores(a: MainScore | undefined, b: MainScore | undefined): number {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
  return b.score - a.score;
}

/* ------------------------------------------------------------------ */
/* Column resolution                                                    */
/* ------------------------------------------------------------------ */
function normalizeKey(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}
export function guessColumn(columns: string[], candidates: string[], taken: ReadonlySet<string> = new Set()): string | null {
  const normCols = columns.map((c) => ({ raw: c, norm: normalizeKey(c) })).filter((c) => !taken.has(c.raw));
  for (const cand of candidates) {
    const normCand = normalizeKey(cand);
    const found = normCols.find((c) => c.norm === normCand) || normCols.find((c) => c.norm.includes(normCand));
    if (found) return found.raw;
  }
  return null;
}
export interface FieldDef {
  key: keyof ResolvedFields;
  label: string;
  candidates: string[];
}
export const FIELD_DEFS: FieldDef[] = [
  { key: "firstName", label: "First Name", candidates: ["firstname", "givenname"] },
  { key: "lastName", label: "Last Name", candidates: ["lastname", "surname", "familyname"] },
  { key: "fullName", label: "Full Name", candidates: ["fullname", "contactname", "leadname", "personname"] },
  { key: "title", label: "Title", candidates: ["title", "jobtitle"] },
  { key: "company", label: "Company Name", candidates: ["companyname", "company", "account", "organization"] },
  { key: "email", label: "Email", candidates: ["email", "emailaddress"] },
  {
    key: "workPhone",
    label: "Work Direct Phone",
    candidates: ["workdirectphone", "workphone", "directphone", "businessphone", "officephone", "primaryphone", "telephone", "phonenumber", "directdial", "phone", "nocolumnname"],
  },
  { key: "mobilePhone", label: "Mobile Phone", candidates: ["mobilephone", "cellphone", "cellnumber", "mobilenumber", "mobile", "cell"] },
  { key: "employees", label: "Number of Employees", candidates: ["numberofemployees", "employees", "headcount", "companysize", "numemployees"] },
  {
    key: "productArea",
    label: "Product Area",
    // "primaryproductcodename" added after a real Wired CIO export
    // (msp_PrimaryProductCodeName) came through unrecognized — its content
    // still got caught by the general column scan, but skipped the more
    // lenient "hit in the Product Area column is automatically Strong
    // Signal" path (scanRowPlatform's productAreaValue branch) entirely.
    candidates: ["mspsolutionareaname", "productarea", "solutionarea", "primaryproductcodename"],
  },
  { key: "comments", label: "Notes", candidates: ["notes", "comments", "notessummary", "description", "callnotes", "background", "details", "summary", "message", "about", "bio"] },
];
export const PHONE_LIKE_RE = /phone|mobile|\bcell\b|\btel\b|direct\s*dial/i;
export const EXPORT_LABELS = ["First Name", "Last Name", "Title", "Company Name", "Email", "Work Direct Phone", "Mobile Phone", "Number of Employees", "Product Area", "Notes"] as const;
export type ExportLabel = (typeof EXPORT_LABELS)[number];
export type ExportRow = Record<ExportLabel, string>;

export function getFullName(f: ResolvedFields): string {
  const combined = `${f.firstName || ""} ${f.lastName || ""}`.trim();
  return combined || String(f.fullName || "").trim();
}

// Manual, per-lead status tracking — entirely separate from the detection
// engine above (nothing here is auto-set). See CLAUDE.md "Lead status".
// Call dispositions — Jack's own two-bucket taxonomy, which mirrors the
// Engage build spec's `call_disposition.connected` flag: did we actually
// reach the person, or not.
//
//   Reached them   — Meeting Booked, Call Back Scheduled, Info Requested,
//                    Not Interested, Do Not Contact
//   Didn't reach   — Gatekeeper / Front Desk, Left Voicemail, No Answer,
//                    Wrong Number
//
// `connected` is not decorative: it drives sequence advancement. Reaching
// someone finishes their active enrollments (see lib/sequences.ts's
// isTerminalDisposition), because once a real conversation has happened
// the cadence must stop rather than keep automating at them. That rule
// matters more the moment real email sending exists, which is the
// direction this is being built toward.
//
// Two dispositions that shipped earlier ("No contact made", "Other") are
// RETIRED rather than deleted: they stay in DISPOSITION_META with their
// original labels and colours so any lead already stamped with one keeps
// rendering correctly, but they're absent from DISPOSITION_ORDER so no
// picker offers them again. Same "don't rewrite already-filed data" rule
// the rest of this app follows.
export type BuiltInDisposition =
  | "none"
  | "meeting-booked"
  | "call-back-scheduled"
  | "info-requested"
  | "not-interested"
  | "do-not-contact"
  | "gatekeeper"
  | "left-voicemail"
  | "no-answer"
  | "wrong-number"
  // Retired — never offered, still rendered.
  | "no-contact"
  | "other";
// Widened to any string so a user-defined disposition id can be stored on a
// row/contact. The literal union above is kept in the type so every existing
// comparison (=== "meeting-booked", etc.) still autocompletes and typechecks.
export type Disposition = BuiltInDisposition | (string & {});

export type DispositionGroup = "none" | "reached" | "not-reached";
export const DISPOSITION_GROUP_LABEL: Record<DispositionGroup, string> = {
  none: "",
  reached: "Reached them",
  "not-reached": "Didn't reach them",
};

export interface DispositionMeta {
  label: string;
  color: string;
  bg: string;
  // True when the rep actually spoke to the person. Drives enrollment
  // finishing — see the note above.
  connected: boolean;
  group: DispositionGroup;
  // Retired built-ins render but are never offered in a picker.
  retired?: boolean;
}

export const DISPOSITION_META: Record<BuiltInDisposition, DispositionMeta> = {
  none: { label: "No disposition", color: "#9aa1ac", bg: "#F4F6F7", connected: false, group: "none" },

  // --- Reached them -------------------------------------------------
  // Blue for meeting booked, kept from the original set because the row
  // tint and the BOOKED stamp are already built on this exact colour.
  "meeting-booked": { label: "Meeting booked", color: "#0A66C2", bg: "#EAF3FC", connected: true, group: "reached" },
  "call-back-scheduled": { label: "Call back scheduled", color: "#0F7A72", bg: "#DFF3F1", connected: true, group: "reached" },
  "info-requested": { label: "Info requested", color: "#3A4B8C", bg: "#EEF2FF", connected: true, group: "reached" },
  // Red, kept from the original set — this one auto-crosses the row out.
  "not-interested": { label: "Not interested", color: "#B5443B", bg: "#FBEAE8", connected: true, group: "reached" },
  // A harder red than Not interested: this is a real opt-out, and it also
  // blocks any future sequence enrollment (lib/sequences.ts).
  "do-not-contact": { label: "Do not contact", color: "#7A2E28", bg: "#F7E3E1", connected: true, group: "reached" },

  // --- Didn't reach them --------------------------------------------
  gatekeeper: { label: "Gatekeeper / front desk", color: "#4C6167", bg: "#EEF1F2", connected: false, group: "not-reached" },
  "left-voicemail": { label: "Left voicemail", color: "#7A3E8C", bg: "#F4EAF7", connected: false, group: "not-reached" },
  "no-answer": { label: "No answer", color: "#8A5A00", bg: "#FBF3E7", connected: false, group: "not-reached" },
  "wrong-number": { label: "Wrong number", color: "#6B5B4A", bg: "#F2EEE9", connected: false, group: "not-reached" },

  // --- Retired (rendered, never offered) ----------------------------
  "no-contact": { label: "No contact made", color: "#8A5A00", bg: "#FBF3E7", connected: false, group: "not-reached", retired: true },
  other: { label: "Other", color: "#3A4B8C", bg: "#EEF2FF", connected: false, group: "not-reached", retired: true },
};

// Only the selectable built-ins, in display order. Retired keys are
// deliberately absent — every picker and filter row iterates this.
export const DISPOSITION_ORDER: BuiltInDisposition[] = [
  "none",
  "meeting-booked",
  "call-back-scheduled",
  "info-requested",
  "not-interested",
  "do-not-contact",
  "gatekeeper",
  "left-voicemail",
  "no-answer",
  "wrong-number",
];

// Checks DISPOSITION_META, not DISPOSITION_ORDER, so a retired built-in
// still resolves to its real label/colour instead of falling through to
// dispositionMetaFor's "(removed)" path.
export function isBuiltInDisposition(key: string): key is BuiltInDisposition {
  return Object.prototype.hasOwnProperty.call(DISPOSITION_META, key);
}

export interface ResultRow {
  id: string;
  row: { __f: ResolvedFields } & Record<string, unknown>;
  sourceFile: string;
  crossedOut: boolean;
  isDuplicate: boolean;
  duplicateOfId: string | null;
  duplicateGroupSize?: number;
  dupKey?: string | null;
  category: CategoryKey;
  autoCategory: CategoryKey;
  categories: CategoryKey[];
  tier: Tier;
  /** Score and band — see ScanResult. Optional so a row restored from an
   *  older History entry or Lead Library file still loads; such a row
   *  simply has no score until it is re-scanned. */
  mainScore?: MainScore;
  priorityBand?: Priority;
  dqReasons: string[];
  licensing: LicensingResult | null;
  platform: { snippet: string } | null;
  notesSummary: string;
  dynamicsSeatCount: number | null;
  dynamicsModuleTier: number;
  isGoogleToMicrosoft: boolean;
  /** Literal Google Workspace -> Microsoft 365. Pinned to the top of the
   *  table and of every download; see ScanResult above. */
  isGoogleWorkspaceMigration: boolean;
  /** Shopping for a partner / MSP / CSP. Pinned the same way, just below
   *  the Google migrations. */
  isPartnerSeeking: boolean;
  /** The notes state they want a partner — see ScanResult. Optional: a row
   *  restored from History before it existed falls back to its ⚑ badge. */
  wantsPartner?: boolean;
  isBusinessCentral: boolean;
  isSalesCrm: boolean;
  /** Optional: rows saved before 2026-11-22 never carried these. */
  isPowerPlatform?: boolean;
  isDocumentIntelligence?: boolean;
  isPersonalProspect: boolean;
  // Manual status tracking (see DISPOSITION_META above) — never set by the
  // scan itself, always "none"/false/null until someone sets it by hand.
  disposition: Disposition;
  dispositionNote: string;
  priority: boolean;
  // A priority lead can be tagged with a month/year that's NOT necessarily
  // when it was uploaded — e.g. backfiling an older lead as "a priority for
  // September 2025" — see CLAUDE.md. Format: YYYY-MM. Only meaningful when
  // priority is true; left alone (not auto-cleared) if priority toggles off,
  // so re-enabling remembers the last month picked.
  priorityMonth: string | null;
  // Present only on shallow copies made for a combined History view.
  __sourceEntryId?: string;
  __sourceRowId?: string;
}

// A generational suffix belongs to the person's name and stays attached to
// the last name ("Dana Lee, Jr." → Dana / Lee Jr.).
const NAME_SUFFIX_RE = /^(?:jr|sr|i{1,3}|iv|v)\.?\*?$/i;
// A professional credential is not part of the name and is dropped. Jack's
// Dynamics export is full of them — "Melanie Hicks, RN", "Brady Beecham,
// MD", "Mohammad Tariq Fareed, MD, FAAFP" — and reading one as a surname
// put "RN" in Apollo's First Name field.
const NAME_CREDENTIAL_RE = /^(?:m\.?d|d\.?o|r\.?n|l\.?p\.?n|l\.?v\.?n|n\.?p|p\.?a(?:-c)?|aprn|crna|cnm|r\.?ph|pharm\.?d|d\.?d\.?s|d\.?m\.?d|d\.?v\.?m|o\.?d|d\.?c|ph\.?d|ed\.?d|psy\.?d|j\.?d|esq|m\.?b\.?a|m\.?p\.?h|m\.?s\.?n|b\.?s\.?n|m\.?s|m\.?a|b\.?a|b\.?s|c\.?p\.?a|c\.?f\.?a|p\.?e|p\.?m\.?p|cissp|fac[ps]|faafp|m\.?h\.?a|chcio|rhia|cphimss?)\.?\*?$/i;

// Per Jack's real November exports (2026-11-30): the CRM writes a comma
// name as "FIRST, LAST" — "Rocky, Wall" (rocky.wall@…), "Andrew, Figura"
// (afigura@…), "Milo, Gomez" (milo@…). Of the 22 distinct comma names
// across his two files, 8 are First, Last — every one confirmed against
// the email address — 13 are a credential, and NOT ONE is "Last, First".
// This function previously assumed Last, First, so it reversed all 8 and
// made surnames of the credentials.
/** Is this word a credential rather than a surname? "RN", "MD", "FAAFP".
 *  Exported for lib/apolloPush.ts, which uses it to tell a BROKEN Apollo
 *  name (a credential sitting in last_name) from a real one. */
export function isNameCredential(word: string): boolean {
  return NAME_CREDENTIAL_RE.test(word.trim());
}

export function splitFullName(full: string): [string, string] {
  let t = String(full || "").replace(/\s+/g, " ").trim();
  if (!t) return ["", ""];
  // Strip trailing credentials, repeatedly: "…, MD, FAAFP" carries two.
  // A trailing bare comma ("Mike Mays,") goes the same way.
  for (;;) {
    const m = /^(.*?),\s*([^,]*)$/.exec(t);
    if (!m) break;
    const tail = m[2].trim();
    if (tail && !NAME_CREDENTIAL_RE.test(tail)) break;
    t = m[1].trim();
  }
  if (!t) return ["", ""];
  // What is left with one comma is "First, Last" — unless the tail is a
  // generational suffix, which belongs to the last name.
  const comma = /^([^,]+),\s*([^,]+)$/.exec(t);
  if (comma && !NAME_SUFFIX_RE.test(comma[2].trim())) return [comma[1].trim(), comma[2].trim()];
  const clean = t.replace(/,\s*(?=\S)/, " ");
  const at = clean.indexOf(" ");
  return at < 0 ? [clean, ""] : [clean.slice(0, at), clean.slice(at + 1).trim()];
}

export function buildExportRow(r: Pick<ResultRow, "row" | "category" | "notesSummary">): ExportRow {
  const f = r.row.__f;
  // 11/9, per Jack ("execute" on the Sep/Oct audit): when the file only has
  // a full-name column, split it, or Apollo's {{first_name}} greets "Hi
  // Adriana Urista-Firsich". First word is the first name, the rest the last
  // name ("Mary Ann Lee" -> "Mary" / "Ann Lee"); "Lee, Mary" is read as
  // last, first. A one-word name stays in First Name.
  let first = f.firstName || "";
  let last = f.lastName || "";
  if (!first && !last && f.fullName) [first, last] = splitFullName(f.fullName);
  return {
    "First Name": first,
    "Last Name": last,
    Title: f.title || "",
    "Company Name": f.company || "",
    Email: f.email || "",
    "Work Direct Phone": f.workPhone || "",
    "Mobile Phone": f.mobilePhone || "",
    "Number of Employees": f.employees || "",
    "Product Area": CATEGORY_META[r.category].label,
    Notes: r.notesSummary || "",
  };
}

/* ------------------------------------------------------------------ */
/* Duplicate detection — exact full-name + company match, batch-scoped  */
/* ------------------------------------------------------------------ */
export function normalizeDupKey(s: unknown): string {
  return String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
}
// Which copy of a duplicated lead is worth keeping. Lower sorts first.
//
// This used to be "whichever one was seen first", which made the result
// depend on the order the files happened to be dropped in — the same
// person can appear in a broad list with thin notes AND in a targeted
// export carrying the real detail, and first-seen would keep whichever
// landed first. Jack hit this directly: the same files scanned twice gave
// 170 Strong Signal / 18 Needs review one way and 188 / 0 the other, with
// identical processed and no-signal counts. Reproduced exactly — 50 rows
// flipped between Strong Signal and Needs review on file order alone.
//
// Keeping the strongest copy instead makes the outcome order-independent
// AND never downgrades a lead that has a good version somewhere in the
// batch. Every key below is deterministic, so re-scanning the same rows
// in any order now always produces the same survivor.
function duplicateKeepRank(r: ResultRow): [number, number, number] {
  const tierRank = r.tier === "signal" ? 0 : r.tier === "mention" ? 1 : 2;
  const f = r.row.__f;
  // Then the more complete record — an outbound lead you can actually
  // reach beats one you can't.
  const filled = (f.email ? 1 : 0) + (f.workPhone || f.mobilePhone ? 1 : 0) + (f.title ? 1 : 0);
  // Then the one carrying more evidence, so the kept row's snippet and
  // seat count come from the richer source text.
  const evidence = String(f.comments || "").length;
  return [tierRank, -filled, -evidence];
}

/**
 * Re-apply manual per-row work to a fresh scan of the same batch.
 *
 * Adding or removing a file post-scan re-runs the whole batch (it has to:
 * duplicate detection is batch-scoped, so a lead merged away against a
 * file you just dropped must come back). That rebuilds every ResultRow
 * from scratch, which would silently throw away dispositions, tier
 * promotions, category moves, cross-outs and stars.
 *
 * Keyed on `dupKey` — name + company, the same key duplicate detection
 * and the Lead Lists already use — never on `id`, which is
 * `fileIndex-rowIndex` and therefore shifts the moment a file leaves the
 * set. A row missing either half has no key and keeps nothing; that is
 * the same "can't key it reliably" rule as everywhere else, and the
 * caller reports the number so it is never silent.
 *
 * Only genuine EDITS carry, not the engine's own verdict:
 *  - disposition / note / crossedOut / priority always start "none"/false
 *    from a scan, so any other value is a person's doing.
 *  - `category` is compared against `autoCategory`, which is the engine's
 *    own pick, so only a real reassignment carries.
 *  - `tier` has no auto- twin, so it is compared against the FRESH row's
 *    tier. Detection is deterministic over identical row text, so a
 *    difference can only be a manual toggle — and letting it win is
 *    deliberate: a lead you promoted by hand stays promoted even if a
 *    rule (Auto-DQ included) would put it back.
 *
 * Runs LAST, after applyStickyState and applyCompetitorDQ, for that
 * reason: the person's own call outranks anything re-derived.
 *
 * Returns how many rows carried something.
 */
export function carryRowEdits(fresh: ResultRow[], previous: ResultRow[]): number {
  // Every keyable previous row goes in, not just ones that look edited:
  // a tier change is only detectable against its fresh twin below, so a
  // row whose ONLY edit is a tier toggle has to still be reachable.
  const edited = new Map<string, ResultRow>();
  for (const p of previous) if (p.dupKey) edited.set(p.dupKey, p);
  let carried = 0;
  for (const r of fresh) {
    if (!r.dupKey) continue;
    const p = edited.get(r.dupKey);
    if (!p) continue;
    let touched = false;
    if (p.disposition !== "none") { r.disposition = p.disposition; touched = true; }
    if (p.dispositionNote) { r.dispositionNote = p.dispositionNote; touched = true; }
    if (p.crossedOut) { r.crossedOut = true; touched = true; }
    if (p.priority) { r.priority = true; r.priorityMonth = p.priorityMonth; touched = true; }
    if (p.category !== p.autoCategory) { r.category = p.category; touched = true; }
    if (p.tier !== r.tier) { r.tier = p.tier; touched = true; }
    if (touched) carried++;
  }
  return carried;
}

/**
 * Edited rows a re-scan CANNOT carry — the number actually worth putting
 * in front of someone, since everything keyable survives.
 *
 * A row with manual work but no name or company has no `dupKey`, so
 * `carryRowEdits` can't match it to anything and its edits are genuinely
 * lost. Tier-only edits aren't counted: `tier` has no auto- twin to
 * compare against outside a fresh scan, so this under-reports rather
 * than inventing a number it can't stand behind.
 */
export function countUncarryableEdits(rows: ResultRow[]): number {
  return rows.filter((r) =>
    !r.dupKey &&
    (r.disposition !== "none" ||
      !!r.dispositionNote ||
      r.crossedOut ||
      r.priority ||
      r.category !== r.autoCategory)
  ).length;
}

/** A shared inbox is not a person, so two people on info@ are never merged. */
const ROLE_MAILBOX_RE = /^(?:info|sales|admin|administrator|contact|contactus|office|support|hello|hi|accounts?|accounting|billing|it|team|help|helpdesk|service|services|enquiries|inquiries|inquiry|mail|email|noreply|no-reply|hr|marketing|orders?|reception|frontdesk|general)$/i;
function dupEmailKey(email: unknown): string {
  const e = normalizeDupKey(email);
  const at = e.indexOf("@");
  if (at < 1 || at === e.length - 1 || /\s/.test(e)) return "";
  if (ROLE_MAILBOX_RE.test(e.slice(0, at))) return "";
  return e;
}
export function markDuplicateLeads(results: ResultRow[]): void {
  // 11/9, per Jack ("execute" on the Sep/Oct audit): the same email is the
  // same person too. On his Sep/Oct export 46 people appeared twice because
  // the company was written two ways ("&" / "and", "LLC"). Rows are linked
  // when they share EITHER key — exact name + company, or the same personal
  // email (shared inboxes like info@ never count) — and every linked set is
  // one group. dupKey stays the name + company key: carryRowEdits keys on it.
  const parent = results.map((_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const firstByKey = new Map<string, number>();
  const link = (key: string, i: number) => {
    const j = firstByKey.get(key);
    if (j == null) { firstByKey.set(key, i); return; }
    const a = find(i), b = find(j);
    if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
  };
  const keyed: boolean[] = [];
  results.forEach((r, i) => {
    const f = r.row.__f;
    const nameKey = normalizeDupKey(getFullName(f));
    const companyKey = normalizeDupKey(f.company);
    r.isDuplicate = false;
    r.duplicateOfId = null;
    r.dupKey = null;
    keyed[i] = false;
    if (nameKey && companyKey) {
      r.dupKey = `${nameKey}|||${companyKey}`;
      link(r.dupKey, i);
      keyed[i] = true;
    }
    const ek = dupEmailKey(f.email);
    if (ek) { link(`email:${ek}`, i); keyed[i] = true; }
  });
  const groups = new Map<number, ResultRow[]>();
  results.forEach((r, i) => {
    // A row with neither key can't be matched reliably — never grouped.
    if (!keyed[i]) return;
    const root = find(i);
    const g = groups.get(root);
    if (g) g.push(r);
    else groups.set(root, [r]);
  });
  groups.forEach((group) => {
    let keep = group[0];
    let keepRank = duplicateKeepRank(keep);
    // Strict > only, so an equal-ranking row never displaces the earlier
    // one — position in the batch is the final, stable tie-break.
    group.forEach((r, i) => {
      if (i === 0) return;
      const rank = duplicateKeepRank(r);
      for (let k = 0; k < rank.length; k++) {
        if (rank[k] === keepRank[k]) continue;
        if (rank[k] < keepRank[k]) { keep = r; keepRank = rank; }
        break;
      }
    });
    group.forEach((r) => {
      r.duplicateGroupSize = group.length;
      if (r === keep) return;
      r.isDuplicate = true;
      r.duplicateOfId = keep.id;
    });
  });
}

export interface ParsedFile {
  name: string;
  fields: string[];
  data: Record<string, unknown>[];
}

// A repeat that duplicate detection removed, kept in a light shape so the
// merge is auditable instead of just a number. Per Jack, after a combined
// upload of three overlapping exports came back 110 short of the sum of
// the three: a count alone can't tell you whether 110 leads were merged
// or lost, and those are very different things.
export interface DuplicateRow {
  id: string;
  sourceFile: string;
  company: string;
  contact: string;
  title: string;
  email: string;
  phone: string;
  // The surviving (first-seen) row this one was merged into, and which
  // file that row came from — so a cross-file merge is visible as such.
  mergedIntoSourceFile: string;
  groupSize: number;
}

// Column-guessing + per-row field resolution, factored out of the scan
// pass below so other consumers (lib/contacts.ts) can resolve every raw
// row's fields — including ones with no detection signal at all — without
// duplicating this logic or running the detection engine over them.
export function computeFileFieldMapping(pf: ParsedFile): Partial<Record<keyof ResolvedFields, string>> {
  const fileMapping: Partial<Record<keyof ResolvedFields, string>> = {};
  // Claim as we go. Without this, Work Direct Phone and Mobile Phone both
  // matched "mobilephone" on a Dynamics export and telephone1 was never
  // read at all — the work number was simply lost from every download.
  const claimed = new Set<string>();
  FIELD_DEFS.forEach((f) => {
    const col = guessColumn(pf.fields, f.candidates, claimed) || undefined;
    fileMapping[f.key] = col;
    if (col) claimed.add(col);
  });
  const claimedCols = new Set(Object.values(fileMapping).filter(Boolean) as string[]);
  const unclaimedPhoneCols = pf.fields.filter((c) => !claimedCols.has(c) && PHONE_LIKE_RE.test(c));
  if (!fileMapping.workPhone && unclaimedPhoneCols.length > 0) fileMapping.workPhone = unclaimedPhoneCols.shift();
  if (!fileMapping.mobilePhone && unclaimedPhoneCols.length > 0) fileMapping.mobilePhone = unclaimedPhoneCols.shift();
  return fileMapping;
}
export function resolveRowFields(row: Record<string, unknown>, fileMapping: Partial<Record<keyof ResolvedFields, string>>): ResolvedFields {
  const resolved: ResolvedFields = {};
  FIELD_DEFS.forEach((f) => {
    const col = fileMapping[f.key];
    (resolved as Record<string, unknown>)[f.key] = col ? row[col] ?? "" : "";
  });
  return resolved;
}

// A row with zero Dynamics/M365/licensing signal — scanRowUnified returns
// null for it, so it never becomes a ResultRow (see CLAUDE.md's "Rows
// scanned" accounting sections). Deliberately NOT a ResultRow lookalike —
// it never ran through detection at all, so giving it a tier/category
// would misrepresent it. Enough for Jack to manually review the lead
// itself, not just identify it (Scanner's "Non Relevant" tab, per Jack:
// "i want to be able to review every lead if i want to... for manual
// review purposes"); read-only, never downloaded/filed, and deliberately
// NOT persisted into History (see CLAUDE.md "Non Relevant tab" — History
// already has no cap on what it retains forever, and this would only add
// to that).
export interface NoSignalRow {
  id: string;
  sourceFile: string;
  company: string;
  contact: string;
  title: string;
  email: string;
  phone: string;
  notes: string;
  // Same condensed one-line summary every scored row shows, so the
  // Non Relevant tab reads like the rest of the app instead of dumping
  // the raw comment field. Email/phone/date/serial content is scrubbed
  // out by the same rules, so nothing leaks into it that already has its
  // own column.
  notesSummary: string;
}

// The mapping + scan pass — runs once per upload/reload, feeds both the
// Scanner/History entry (every row, every tier) and the Library save (just
// the Strong Signal rows).
/* ------------------------------------------------- blocked companies */
/**
 * Companies that are never a lead, on ANY scanner.
 *
 * Per Jack: *"for any scanner if there ever is a company called contess
 * remove it instantly"*, and — confirmed before building — the match is
 * **exactly "Contess"** and the row is **dropped outright**, not shown as
 * a Bad Lead.
 *
 * Exact, not a prefix, and that is the whole safety of it: **Contessa** is
 * a real US frozen-food business and a prefix match would silently delete
 * it with nothing on screen to say so. Confirmed with Jack rather than
 * guessed — nothing in any of his uploaded files matches either spelling,
 * so the data could not settle it.
 *
 * Normalisation is case- and punctuation-insensitive so "contess",
 * "Contess.", "CONTESS  " and "Contess, Inc" all read the same — the
 * trailing legal suffix is stripped for the same reason, since a CRM
 * export writes the same company a dozen ways. Everything else about the
 * name has to match exactly.
 *
 * This lives here and imports nothing, so the `isolation` suite's hard
 * rule — this file imports nothing at all — still holds. The composer
 * reads this one definition rather than keeping a second copy that could
 * drift, the same consolidation the free-email domain list already went
 * through.
 */
export const BLOCKED_COMPANIES: readonly string[] = ["contess"];

/** Lowercase, drop a trailing legal suffix, strip punctuation, collapse
 *  whitespace. "Contess, Inc." and "CONTESS" both become "contess". */
function normalizeBlockedName(name: string): string {
  return String(name || "")
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .replace(/\b(inc|llc|l\.?l\.?c|ltd|limited|corp|corporation|co|company|plc|gmbh|sa|sas|bv|pty)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** True when this company name is on the blocklist. Exact match after
 *  normalisation — "Contessa" is NOT blocked. */
export function isBlockedCompany(name: string | null | undefined): boolean {
  const key = normalizeBlockedName(name ?? "");
  return key.length > 0 && BLOCKED_COMPANIES.includes(key);
}

export function scanParsedFiles(
  parsedFiles: ParsedFile[],
  overrides: RuleOverrides = DEFAULT_RULE_OVERRIDES
): { results: ResultRow[]; rowsScanned: number; duplicatesRemoved: number; blockedRemoved: number; noSignalRows: NoSignalRow[]; duplicateRows: DuplicateRow[] } {
  let rowsScanned = 0;
  const results: ResultRow[] = [];
  const noSignalRows: NoSignalRow[] = [];
  parsedFiles.forEach((pf, fileIdx) => {
    rowsScanned += pf.data.length;
    const fileMapping = computeFileFieldMapping(pf);
    pf.data.forEach((row, i) => {
      const resolved = resolveRowFields(row, fileMapping);
      const scan = scanRowUnified(row, pf.fields, resolved, overrides);
      if (!scan) {
        noSignalRows.push({
          id: `nosignal-${fileIdx}-${i}`,
          sourceFile: pf.name,
          company: resolved.company || "",
          contact: getFullName(resolved),
          title: resolved.title || "",
          email: resolved.email || "",
          phone: resolved.workPhone || resolved.mobilePhone || "",
          notes: resolved.comments || "",
          notesSummary: summarizeNotes(resolved.comments, []),
        });
        return;
      }
      results.push({
        id: `${fileIdx}-${i}`,
        row: { ...row, __f: resolved },
        sourceFile: pf.name,
        crossedOut: false,
        isDuplicate: false,
        duplicateOfId: null,
        disposition: "none",
        dispositionNote: "",
        priority: false,
        priorityMonth: null,
        ...scan,
      });
    });
  });
  markDuplicateLeads(results);
  // Per Jack: a duplicate (exact name+company match within this same
  // upload) should never be possible in the uploaded leads at all, not
  // just flagged and excluded from downloads — the first-seen row of a
  // duplicate group is kept, every repeat is dropped here so it never
  // reaches the Scanner table, History, or the Library to begin with.
  const deduped = results.filter((r) => !r.isDuplicate);
  const duplicatesRemoved = results.length - deduped.length;
  // Record WHO was merged, and into which row, before the repeats are
  // gone. Without this the merge is a bare number you have to trust.
  const byId = new Map(results.map((r) => [r.id, r]));
  const duplicateRows: DuplicateRow[] = results
    .filter((r) => r.isDuplicate)
    .map((r) => {
      const f = r.row.__f;
      const kept = r.duplicateOfId ? byId.get(r.duplicateOfId) : undefined;
      return {
        id: `dup-${r.id}`,
        sourceFile: r.sourceFile,
        company: f.company || "",
        contact: getFullName(f),
        title: f.title || "",
        email: f.email || "",
        phone: f.workPhone || f.mobilePhone || "",
        mergedIntoSourceFile: kept?.sourceFile || r.sourceFile,
        groupSize: r.duplicateGroupSize || 2,
      };
    });
  // A blocked company is dropped outright — before the Scanner table,
  // History, the Lead Library or any download can see it. Applied AFTER
  // dedupe so the duplicate count still means what it says, and to
  // noSignalRows too: a blocked company has no business showing up in the
  // Non Relevant tab either.
  const keptRows = deduped.filter((r) => !isBlockedCompany(r.row.__f.company));
  const keptNoSignal = noSignalRows.filter((r) => !isBlockedCompany(r.company));
  const blockedRemoved =
    (deduped.length - keptRows.length) + (noSignalRows.length - keptNoSignal.length);
  return {
    results: keptRows,
    rowsScanned,
    duplicatesRemoved,
    blockedRemoved,
    noSignalRows: keptNoSignal,
    duplicateRows,
  };
}

// Dynamics 365 ranking, top to bottom: Business Central/ERP leads first,
// then Sales/CRM, then everything else with no specific module named (see
// CLAUDE.md "Dynamics 365 module-type ranking") — and WITHIN each of those
// three blocks, a stated seat/user/license count wins over one that isn't,
// higher count outranking lower ("21 User" outranks "15 users"). A lead
// with no stated count is never treated as a count of 0; it just sinks
// below every counted lead in its own block, in whatever order it was
// already in (stable sort). Applies only where the caller chooses to use
// it (Dynamics 365 views specifically).
// `desc` flips which end of the seat-count secondary key comes first
// (greatest-to-least by default, per Jack's standing rule) — an uncounted
// lead stays pinned below every counted lead in its own block either way;
// the toggle never promotes "no count" above a real one.
export function sortByDynamicsSeatCount<T extends { dynamicsSeatCount?: number | null; dynamicsModuleTier?: number }>(rows: T[], desc: boolean = true): T[] {
  return [...rows].sort((a, b) => {
    const tierDiff = (a.dynamicsModuleTier ?? 2) - (b.dynamicsModuleTier ?? 2);
    if (tierDiff !== 0) return tierDiff;
    const aCount = a.dynamicsSeatCount ?? null;
    const bCount = b.dynamicsSeatCount ?? null;
    if (aCount === null && bCount === null) return 0;
    if (aCount === null) return 1;
    if (bCount === null) return -1;
    return desc ? bCount - aCount : aCount - bCount;
  });
}

/**
 * TOP PRIORITY. Per Jack, in two goes: "google migrations to microsoft need
 * to be flagged as top priority for leads in main scanner", then "anyone
 * looking specifically to work with a partner also to be included with
 * that."
 *
 * Two reasons, ranked. A Google Workspace -> Microsoft 365 move comes
 * first because Jack called those the huge opps; someone shopping for a
 * partner follows, because he added them as "also". A row that is both is
 * shown as the Google one - it is the rarer and more specific signal.
 *
 * Deliberately a BADGE and a SORT, not a tier or a bucket. A pinned lead
 * keeps its own category, its own tier and the same download file it
 * always landed in - it just sits at the top of whatever list it is
 * already in, so a rep working down the table or the CSV hits them first.
 * Nothing is renamed, no lead moves file, no count moves.
 */
export type TopPriorityReason = "google" | "partner";
export const TOP_PRIORITY_META: Record<TopPriorityReason, { label: string; hint: string }> = {
  google: {
    label: "Google \u2192 MS",
    hint: "Moving from Google Workspace / G Suite to Microsoft 365 \u2014 top priority, ranked first in the table and in every download.",
  },
  partner: {
    label: "Wants a partner",
    hint: "Looking to bring in a partner, MSP, CSP, reseller or consultant, or asking for an ongoing IT relationship \u2014 top priority, ranked above unpinned leads.",
  },
};
/** Ranked order, highest first. Exported so the Documentation view lists
 *  them from the constant rather than restating them in prose. */
export const TOP_PRIORITY_ORDER: TopPriorityReason[] = ["google", "partner"];
const TOP_PRIORITY_RANK = TOP_PRIORITY_ORDER;

/** Why a lead is pinned, or null if it is not. The single source of truth
 *  for both the badge and the sort, so the two can never disagree. */
export function topPriorityReason(
  r: { isGoogleWorkspaceMigration?: boolean; isPartnerSeeking?: boolean },
): TopPriorityReason | null {
  return r.isGoogleWorkspaceMigration ? "google" : r.isPartnerSeeking ? "partner" : null;
}

/**
 * Pinned leads to the top, Google migrations above partner-seekers, then
 * everything else in the order it arrived. Stable within each block, so
 * whatever ranking ran before this one (the Dynamics seat-count sort) is
 * preserved underneath it rather than scrambled.
 */
/**
 * Which M365 / Azure View tab a lead belongs to.
 *
 * Per Jack: "where is the google to microsoft tab under m365azure i want it
 * to be more specific for those migrations." The tab was filtering on
 * isGoogleToMicrosoft, which he had previously widened to cover EVERY
 * migration-flavored hit - so a tab labelled "Google -> Microsoft" was
 * mostly generic legacy-modernization and Azure lift-and-shift. Confirmed
 * with him before changing it, because the M365 / Azure tab set is a locked
 * invariant: it is now four tabs, not three.
 *
 * Mutually exclusive by construction, Google taking priority - the same
 * precedence rule the Business Central / Sales-CRM tabs already use, so a
 * lead can never appear under two tabs at once.
 *
 * One source of truth for the Scanner and the Lead Library; the Library's
 * stored rows carry the same two flags under `__` names and resolve through
 * storedM365SubView (lib/library.ts).
 */
// 2026-11-22, per Jack ("better filter azure document intelligence and
// migrations so merge those three as one"): Google -> Microsoft, the other
// migrations and Azure Document Intelligence are ONE tab now. Three tabs:
// All, Migrations & Document Intelligence, Everything else.
export type M365SubView = "migration" | "other";
export const M365_SUB_VIEWS: M365SubView[] = ["migration", "other"];
export const M365_SUB_VIEW_META: Record<M365SubView, { label: string; hint: string }> = {
  migration: {
    label: "Migrations & Document Intelligence",
    hint: "Google Workspace -> Microsoft 365, every other migration (legacy, re-platforming, on-prem to Azure), and Azure Document Intelligence.",
  },
  other: {
    label: "Everything else",
    hint: "Licensing, Azure billing, CSP / partner engagement, tenant support and security design.",
  },
};
export function m365SubViewOf(r: { isGoogleWorkspaceMigration?: boolean; isGoogleToMicrosoft?: boolean; isDocumentIntelligence?: boolean }): M365SubView {
  if (r.isGoogleWorkspaceMigration || r.isGoogleToMicrosoft || r.isDocumentIntelligence) return "migration";
  return "other";
}

/* M365 / Azure sub-categories (Main Scanner view filter only).
   Per Jack (2026-11-22): "filter further with dynamics and m365/azure with
   their sub categories" … "so i can add them just in the scanner".
   Re-cut (2026-11-23), per Jack: "for azure dont need to break it down that
   much mainly just migrations together with azure doc intelligence app builds
   and it support AND ONLY IT ONE NOT MULTIPLE SUB CATEORGIES JUST DO FOUR SUB
   CATEGORIES LICENSING COPILOT SECURITY DEVICE MANAGEMNET SHULD BE TOGETHER".
   So: FOUR sub-categories, and a lead lands in exactly ONE.
   Read from the row's own notes and Product Area, never from our scanned
   note (its closing question would tag everything "Licensing"). Display and
   filtering only: grade, category and downloads are untouched. */
export type M365Topic = "azure" | "licensing" | "copilot" | "security";
export const M365_TOPIC_ORDER: M365Topic[] = ["azure", "licensing", "copilot", "security"];
export const M365_TOPIC_META: Record<M365Topic, { label: string; hint: string }> = {
  azure: { label: "Azure & migrations", hint: "Migrations (Google → Microsoft, on-prem to Azure, tenant or data moves), Azure Document Intelligence and custom app builds, Azure infrastructure and billing, Power BI / Fabric, and IT support / MSP" },
  licensing: { label: "Licensing", hint: "M365 / Office 365 plans and seats: buying, renewing, adding, true-ups" },
  copilot: { label: "Copilot", hint: "Microsoft 365 Copilot or Copilot Studio" },
  security: { label: "Security & device management", hint: "Security assessments and hardening, Defender, Purview, Sentinel, MFA, phishing, ransomware — and Intune, Endpoint Manager, MDM, Autopilot" },
};
/* The ten signals a row is read for are UNCHANGED from the 2026-11-22 build;
   only how they GROUP changed. Re-splitting a bucket later is an edit to
   M365_SIGNAL_TOPIC, not a rules rewrite. */
type M365Signal = "google" | "migration" | "docintel" | "infra" | "licensing" | "copilot" | "security" | "devices" | "support" | "powerbi";
const M365_SIGNAL_TOPIC: Record<M365Signal, M365Topic> = {
  google: "azure", migration: "azure", docintel: "azure", infra: "azure", support: "azure", powerbi: "azure",
  licensing: "licensing",
  copilot: "copilot",
  security: "security", devices: "security",
};
/* One lead, one bucket, so a row matching several is resolved here.
   Licensing is LAST on purpose: its wording ("licenses", "seats") sits in
   most M365 notes whatever the lead is actually about, so anywhere earlier
   it would swallow the other three. */
const M365_TOPIC_PRECEDENCE: M365Topic[] = ["azure", "copilot", "security", "licensing"];
const M365_SIGNAL_RE: Record<M365Signal, RegExp> = {
  google: /\b(?:google\s*workspace|g\s*\.?\s*suite|gsuite|google\s+(?:workplace|apps|email|mail|chat|drive|voice))\b/i,
  migration: /\b(?:on-?prem\w*\s+(?:to|into)\s+(?:azure|the\s+cloud|cloud)|lift[\s-]+and[\s-]+shift|tenant[\s-]+to[\s-]+tenant|(?:tenant|data|server|mailbox|email|file|sharepoint|domain)\s+migrat\w*|migrat\w*\s+(?:\w+[\s-]+){0,3}(?:to|into)\s+(?:azure|microsoft|m365|office\s*365|the\s+cloud|cloud|sharepoint|exchange))/i,
  docintel: /\b(?:document\s*intelligence|form\s+recognizer|(?:custom|bespoke)\s+(?:app|application|solution)s?\b[^.]{0,40}\bazure|build\w*\s+(?:an?\s+)?(?:app|application)s?\s+(?:on|in)\s+azure)/i,
  infra: /\b(?:azure\s+(?:virtual\s+machines?|vms?|virtual\s+desktop|infrastructure|landing\s+zone|hosting|backup|site\s+recovery|subscriptions?|consumption|credits?|billing|costs?|spend)|\bavd\b|landing\s+zone|disaster\s+recovery|site\s+recovery)/i,
  licensing: /\b(?:licen[cs]\w*|seats?\b|true[\s-]?ups?|renew\w*\s+(?:\w+\s+){0,3}(?:office|microsoft|m365|o365|subscriptions?)|(?:m365|microsoft\s*365|office\s*365|o365)\s+(?:e[1357]|f[13]|a[135]|g[135]|business\s+(?:basic|standard|premium)))/i,
  copilot: /\bco-?pilot\b/i,
  security: /\b(?:cyber\s*security|security\s+(?:assessment|evaluation|posture|review|audit|hardening|gaps?|design|architecture|concerns?|program)|defender|purview|sentinel|\bmfa\b|multi-?factor|phishing|ransomware|conditional\s+access|zero\s+trust|\bedr\b|\bxdr\b|\bmdr\b|\bsiem\b|\bdlp\b|data\s+loss\s+prevention|soc\s*2|hipaa|cmmc)/i,
  devices: /\b(?:intune|endpoint\s+manager|device\s+management|\bmdm\b|autopilot)\b/i,
  support: /\b(?:it\s+support|help\s*desk|service\s+desk|managed\s+(?:it|services?|service\s+provider)|\bmsp\b|co-?managed|outsourc\w*\s+(?:it|their\s+it)|ongoing\s+(?:\w+\s+){0,2}support|(?:new|another|different)\s+(?:it\s+)?(?:provider|partner|msp))/i,
  powerbi: /\b(?:power\s*bi|microsoft\s+fabric|onelake)\b/i,
};
const m365TopicCache = new WeakMap<object, M365Topic | null>();
/** The one M365 / Azure sub-category a scanned row belongs to, or null when
 *  the row talks about none of them. */
export function m365TopicOf(r: { row: { __f: ResolvedFields } & Record<string, unknown>; isGoogleWorkspaceMigration?: boolean; isGoogleToMicrosoft?: boolean; isDocumentIntelligence?: boolean }): M365Topic | null {
  if (m365TopicCache.has(r)) return m365TopicCache.get(r) ?? null;
  const f = r.row.__f || ({} as ResolvedFields);
  let text = `${f.comments || ""}   ${f.productArea || ""}`;
  if (!String(f.comments || "").trim()) {
    text += "   " + Object.entries(r.row).filter(([k, v]) => k !== "__f" && typeof v === "string").map(([, v]) => v).join("   ");
  }
  // The scan's own flags, which read more than these regexes do.
  const out = m365TopicOfText(text, !!(r.isGoogleWorkspaceMigration || r.isGoogleToMicrosoft || r.isDocumentIntelligence));
  m365TopicCache.set(r, out);
  return out;
}

/** The same precedence over plain text, for a lead whose original CSV row is
 *  no longer to hand — the stored-lead twin of dynamicsTabOfText. A lead
 *  scanned since 2026-12-07 carries StoredLead.m365View, read off the real
 *  row; this is the fallback for one filed before that, and for one with no
 *  saved CSV row to re-scan. `azure` is passed when the scan's own
 *  Google / migration / Document-Intelligence flags fired, which read more
 *  than these regexes do. */
export function m365TopicOfText(text: string, azure = false): M365Topic | null {
  const found = new Set<M365Topic>();
  for (const [k, re] of Object.entries(M365_SIGNAL_RE) as [M365Signal, RegExp][]) {
    if (re.test(text)) found.add(M365_SIGNAL_TOPIC[k]);
  }
  if (azure) found.add("azure");
  return M365_TOPIC_PRECEDENCE.find((t) => found.has(t)) ?? null;
}

export function sortTopPriorityBy<T>(rows: T[], reasonOf: (r: T) => TopPriorityReason | null): T[] {
  const buckets: T[][] = [[], [], []];
  for (const r of rows) {
    const why = reasonOf(r);
    buckets[why ? TOP_PRIORITY_RANK.indexOf(why) : 2].push(r);
  }
  return buckets[0].length || buckets[1].length ? [...buckets[0], ...buckets[1], ...buckets[2]] : rows;
}

/** The ResultRow/ExportRow shape. A stored Library row keeps the same
 *  flags under `__` names and goes through sortTopPriorityBy directly —
 *  see sortStoredTopPriorityFirst in library.ts. One ordering rule, two
 *  field shapes, so a filed lead ranks exactly as it did in the Scanner. */
export function sortTopPriorityFirst<T extends { isGoogleWorkspaceMigration?: boolean; isPartnerSeeking?: boolean }>(rows: T[]): T[] {
  return sortTopPriorityBy(rows, topPriorityReason);
}

// Shared by the Scanner's "Final downloads" buttons and History's per-entry
// redownload buttons, so the two never diverge on what counts as a bucket's
// export rows (Strong Signal only, Dynamics ranked by seat count). A
// duplicate (per markDuplicateLeads — exact name+company match within this
// same batch) is excluded here the same way a Bad Lead already is: still
// fully visible and flagged in the Scanner table, just never downloaded
// twice. The first-seen row of a duplicate group (isDuplicate: false)
// still exports normally — only the repeat(s) get pulled.
export function exportRowsForBucket(results: ResultRow[], bucketKey: BucketKey): ExportRow[] {
  let rows = results.filter((r) => r.tier === "signal" && !r.isDuplicate && CATEGORY_META[r.category].bucket === bucketKey);
  if (bucketKey === "dynamics") rows = sortByDynamicsSeatCount(rows);
  // Top priority rides above the per-bucket ranking, so a Google ->
  // Microsoft lead is the first row of the CSV that contains it.
  return sortTopPriorityFirst(rows).map(buildExportRow);
}
