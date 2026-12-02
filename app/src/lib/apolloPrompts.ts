// Read every email prompt currently live in Apollo.
//
// READ ONLY, and structurally so: it goes through getMcp(), the handle that
// refuses any tool that could create, change, enroll, send or delete. Per
// Jack (2026-12-02), verbatim: "do not edit anything in apollo at all ever /
// unless i say so / we are only to update the prompts tab here with what is
// currently in apollo." The Prompts tab has no write path to Apollo at all —
// not even the four writes the Sequence Scanner is allowed, which go through
// a separate handle this file deliberately never imports. (Naming that
// handle here, even in a comment, is the coupling that invites someone to
// import it later, so it is not named.)
//
// Shape confirmed live against Carly M365 Sequence on 2026-12-02, not from
// memory (apollo_emailer_campaigns_show; sequence reads cost 0 credits):
//   emailer_steps[]      { id, position, type: "auto_email" | "call" | ... }
//   emailer_touches[]    { id, emailer_step_id, emailer_template_id, status,
//                          template_type, unique_delivered, unique_opened,
//                          unique_replied, unique_demoed, open_rate, ... }
//   emailer_templates[]  { id, subject, body_text, created_at, updated_at,
//                          prompt_template: { system_instructions,   <- system
//                                             instructions } }       <- user
// An A/B step is simply two touches sharing one emailer_step_id, in order.
import { describeApolloError } from "./apolloEnrich";
import { connectApollo, type LiveHandle } from "./apolloLive";
import type { ApolloPrompt } from "./promptHistory";

type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A tool result arrives either already parsed or as JSON text. */
function payloadOf(res: unknown): Row {
  const r = res as { payload?: unknown; content?: { text?: string }[] } | undefined;
  if (r?.payload && typeof r.payload === "object") return r.payload as Row;
  const text = r?.content?.[0]?.text;
  if (typeof text === "string") { try { return JSON.parse(text) as Row; } catch { /* not JSON */ } }
  return (res && typeof res === "object" ? (res as Row) : {});
}

/** Wired CIO sells two lines; the sequence name says which. */
export function productAreaOf(sequenceName: string): string {
  const n = sequenceName.toLowerCase();
  if (/dynamic|d365|business central|erp|crm/.test(n)) return "Dynamics 365";
  if (/m365|microsoft 365|azure|licens/.test(n)) return "M365 / Azure";
  return "General";
}

const VARIANTS = "ABCDEFGH";

export interface SequenceRef { id: string; name: string }

export interface PromptPullResult {
  prompts: ApolloPrompt[];
  sequences: SequenceRef[];
  /** Sequences that could not be read, with the real reason. Never folded
   *  into a single generic failure — a sequence we failed to read must not
   *  look like a sequence with no prompts, which would retire its history. */
  failed: { name: string; reason: string }[];
}

/** Every sequence in the account, live. Read rather than taken from a
 *  hardcoded list, which is how the app's own MAIN_SEQUENCES went stale —
 *  it still names two Recycled sequences that no longer exist in Apollo. */
export async function listApolloSequences(h: LiveHandle): Promise<SequenceRef[]> {
  if (!h.sequencesTool) throw new Error("This page's Apollo access doesn't include reading the sequence list.");
  const out: SequenceRef[] = [];
  for (let page = 1; page <= 10; page++) {
    const res = await h.mcp.callTool(h.server, h.sequencesTool, { page: String(page), per_page: "100" }, { cache: false });
    const found = rows(payloadOf(res).emailer_campaigns);
    out.push(...found.filter((c) => !c.archived).map((c) => ({ id: str(c.id), name: str(c.name) })).filter((c) => c.id && c.name));
    if (found.length < 100) break;
  }
  return out;
}

/** Flatten one sequence's email steps into the prompts running in them. */
export function promptsFromCampaign(payload: Row): ApolloPrompt[] {
  const campaign = (payload.emailer_campaign as Row) || {};
  const sequence = str(campaign.name);
  const sequenceId = str(campaign.id);
  const productArea = productAreaOf(sequence);

  const steps = rows(payload.emailer_steps);
  const touches = rows(payload.emailer_touches);
  const templates = new Map(rows(payload.emailer_templates).map((t) => [str(t.id), t]));

  const out: ApolloPrompt[] = [];
  for (const step of steps) {
    const stepId = str(step.id);
    const mine = touches.filter((t) => str(t.emailer_step_id) === stepId);
    if (!mine.length) continue;
    // Only steps that send an email carry a prompt. A call step's "note" and
    // a LinkedIn step's message are not prompts and are left alone.
    const type = str(step.type);
    if (!/email/.test(type)) continue;

    mine.forEach((touch, i) => {
      const tpl = templates.get(str(touch.emailer_template_id));
      if (!tpl) return;
      const pt = (tpl.prompt_template as Row) || {};
      const system = str(pt.system_instructions);
      const user = str(pt.instructions);
      const body = str(tpl.body_text);
      // A step can hold a literal, hand-written email rather than a prompt.
      // Record it as the wording that runs there, flagged, instead of
      // dropping it — "what is used" means whatever actually sends.
      if (!system && !user && !body) return;
      const variant = mine.length > 1 ? `, variant ${VARIANTS[i] || i + 1}` : "";
      out.push({
        sequence,
        sequenceId,
        step: `Step ${num(step.position) ?? i + 1} ${type.replace(/_/g, " ")}${variant}`,
        productArea,
        subject: str(tpl.subject),
        systemPrompt: system,
        userPrompt: user || (system ? "" : body),
        isLiteralBody: !system && !user,
        apolloStatus: str(touch.status),
        touchId: str(touch.id),
        templateId: str(tpl.id),
        // Apollo's own stamp for when this wording last changed. This is the
        // honest start date for a version — far better than the moment we
        // happened to sync.
        apolloUpdatedAt: str(tpl.updated_at) || str(tpl.created_at) || null,
        stats: {
          delivered: num(touch.unique_delivered),
          opened: num(touch.unique_opened),
          replied: num(touch.unique_replied),
          demoed: num(touch.unique_demoed),
          openRate: num(touch.open_rate),
          replyRate: num(touch.reply_rate),
          demoRate: num(touch.demo_rate),
        },
      });
    });
  }
  return out;
}

/** Read the named sequences (or every one in the account). */
export async function pullApolloPrompts(only?: SequenceRef[]): Promise<PromptPullResult> {
  const h = await connectApollo();
  if (!h.campaignShowTool) throw new Error("This page's Apollo access doesn't include reading a sequence's steps, which is where the prompts are.");
  const list = only?.length ? only : await listApolloSequences(h);
  const prompts: ApolloPrompt[] = [];
  const sequences: SequenceRef[] = [];
  const failed: { name: string; reason: string }[] = [];
  for (const seq of list) {
    try {
      const res = await h.mcp.callTool(h.server, h.campaignShowTool, { id: seq.id }, { cache: false });
      const found = promptsFromCampaign(payloadOf(res));
      prompts.push(...found);
      // Only a sequence we actually read counts as read: syncPromptsFromApollo
      // retires slots missing from it, so a failed read must never be in here.
      sequences.push(seq);
    } catch (err) {
      failed.push({ name: seq.name, reason: describeApolloError(err) });
    }
  }
  return { prompts, sequences, failed };
}
