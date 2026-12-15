import { useEffect, useState } from "react";
import { DraftPanel } from "./FollowUps";
import { loadSetting } from "../lib/store";
import { trellusSessionId } from "../lib/trellus";
import {
  COLD_INFO_INSTRUCTIONS,
  DEFAULT_WRITING_INSTRUCTIONS,
  markSent,
  newQuickFollowUp,
  saveFollowUp,
  type FollowUp,
} from "../lib/followups";

// Jack: "just want to be able to drop the link draft the email". One box:
// paste the Trellus link, press Draft. The panel pulls the transcript,
// fills who it was with from Trellus, and drafts. Same panel, same rules
// and same saved prompts as the full Call Follow-ups tool.
export default function QuickDraft({ senderFirst }: { senderFirst: string }) {
  const [link, setLink] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [row, setRow] = useState<FollowUp | null>(null);
  const [recent, setRecent] = useState<FollowUp[]>([]);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [coldPrompt, setColdPrompt] = useState<string | null>(null);

  useEffect(() => {
    loadSetting("writing_instructions").then((v) => setPrompt(v && v.trim() ? v : null)).catch(() => {});
    loadSetting("cold_instructions").then((v) => setColdPrompt(v && v.trim() ? v : null)).catch(() => {});
  }, []);

  function save(next: FollowUp) {
    setRow(next);
    setRecent((prev) => [next, ...prev.filter((r) => r.callId !== next.callId)].slice(0, 8));
    saveFollowUp(next).catch((e) => setErr(String(e?.message || e)));
  }

  function draft(e: React.FormEvent) {
    e.preventDefault();
    const url = link.trim();
    if (!trellusSessionId(url)) {
      setErr("That doesn't look like a Trellus call link. It ends in /transcripts?id=…");
      return;
    }
    setErr(null);
    const existing = recent.find((r) => trellusSessionId(r.trellusUrl) === trellusSessionId(url));
    const next = existing || newQuickFollowUp(url);
    if (!existing) save(next);
    setRow(next);
    setLink("");
  }

  return (
    <div className="fu-quickpage">
      <h1 className="page-title">Draft from a call</h1>
      <form className="fu-quick fu-quick-big" aria-label="Draft from a Trellus link" onSubmit={draft}>
        <input
          className="field"
          autoFocus
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="Paste the Trellus link"
          aria-label="Trellus link"
        />
        <button className="btn btn-primary" type="submit" disabled={!link.trim()}>Draft</button>
      </form>
      {err && <p className="fu-error" role="status">{err}</p>}
      {recent.length > 0 && (
        <ul className="fu-quick-recent" aria-label="Drafted this session">
          {recent.map((r) => (
            <li key={r.callId}>
              <button className="btn btn-ghost btn-sm" onClick={() => setRow(r)}>
                {r.name || "Trellus call"}{r.company ? ` · ${r.company}` : ""}
              </button>
              <span className="fu-muted">{r.status === "sent" ? "Sent" : r.draftBody ? "Drafted" : "Not drafted"}</span>
            </li>
          ))}
        </ul>
      )}
      {row && (
        <DraftPanel
          key={row.callId}
          row={row}
          senderFirst={senderFirst}
          instructions={prompt || DEFAULT_WRITING_INSTRUCTIONS}
          coldInstructions={coldPrompt || COLD_INFO_INSTRUCTIONS}
          onSave={save}
          onClose={() => setRow(null)}
          onMarkSent={(r) => { save(markSent(r)); setRow(null); }}
        />
      )}
    </div>
  );
}
