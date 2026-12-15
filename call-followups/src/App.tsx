import { useEffect, useState } from "react";
import FollowUps from "./components/FollowUps";
import QuickDraft from "./components/QuickDraft";

// Built twice: the full tool, and a one-box "drop the link, draft the
// email" page (VITE_QUICK=1, npm run build:quick).
const QUICK = import.meta.env.VITE_QUICK === "1";
import { storageMode } from "./lib/store";
import { checkAccess, connectionStatus, checkConnectionHealth, type AccessCheck, type ConnHealth } from "./lib/apolloCalls";

// Access, per Jack: "make simple access jack and carly". No password. The
// page asks the viewer's own Apollo connector who they are and only opens
// for Jack or Carly. claude.ai sharing still decides who can open the page.
export default function App() {
  const [mode, setMode] = useState<"cloud" | "browser" | null>(null);
  const [access, setAccess] = useState<AccessCheck | null>(null);

  // Connection agent (Jack: "add an agent to manage these and show their
  // health status"). A real read-only call to each connector on open and
  // every 5 minutes, plus a light listing check every minute in between.
  const [conns, setConns] = useState<ConnHealth[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [openConn, setOpenConn] = useState(false);
  async function deepCheck() {
    setChecking(true);
    try { setConns(await checkConnectionHealth()); } catch { /* keep last result */ }
    setChecking(false);
  }
  async function lightCheck() {
    try {
      const lite = await connectionStatus();
      setConns((prev) => prev && prev.map((c) => {
        const l = lite.find((x) => x.name === c.name);
        // Listing can only spot a connector that dropped off or needs sign-in.
        return l && (l.state === "broken" || l.state === "off") && c.state === "ok" ? { ...c, ...l, checkedAt: new Date().toISOString() } : c;
      }));
    } catch { /* ignore */ }
  }
  useEffect(() => {
    if (access?.status !== "ok") return;
    void deepCheck();
    const light = setInterval(lightCheck, 60000);
    const deep = setInterval(deepCheck, 300000);
    return () => { clearInterval(light); clearInterval(deep); };
  }, [access?.status]);
  const bad = conns?.filter((c) => c.state !== "ok").length || 0;

  function verify() {
    setAccess(null);
    checkAccess().then(setAccess).catch(() => setAccess({ status: "error", message: "Couldn't check who you are. Try again." }));
  }

  useEffect(() => {
    storageMode().then(setMode).catch(() => setMode("browser"));
    verify();
  }, []);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="brand-mark" aria-hidden="true">W</span>
          <span className="topbar-name">{QUICK ? "Quick Follow-up" : "Call Follow-ups"}</span>
          <span className="topbar-sub">Wired CIO</span>
        </div>
        <div className="topbar-right">
          {access?.status === "ok" && <span className="topbar-hint">Signed in as {access.user.name}</span>}
          {access?.status === "ok" && mode && (
            <span className="topbar-hint" title={mode === "cloud" ? "Statuses and drafts are saved to your claude.ai account." : "Statuses and drafts are saved in this browser only."}>
              {mode === "cloud" ? "Saved to your account" : "Saved in this browser"}
            </span>
          )}
        </div>
      </header>
      <main className="main">
        {access?.status === "ok" ? (
          QUICK ? <QuickDraft senderFirst={(access.user.name || "").split(/\s+/)[0] || ""} /> : <FollowUps />
        ) : (
          <div className="fu-gate">
            {!access && <p>Checking who you are…</p>}
            {access?.status === "denied" && (
              <>
                <h1 className="page-title">This tool is for Jack and Carly</h1>
                <p className="fu-muted">You're signed in to Apollo as {access.user?.name || "someone else"}. Ask Jack if you need access.</p>
              </>
            )}
            {(access?.status === "error" || access?.status === "unavailable") && (
              <>
                <h1 className="page-title">Connect Apollo to continue</h1>
                <p className="fu-muted">{access.message}</p>
                <button className="btn btn-primary" onClick={verify}>Try again</button>
              </>
            )}
          </div>
        )}
      </main>
      {access?.status === "ok" && (
        <aside className={`fu-conns${openConn ? " open" : ""}`} aria-label="Connection health">
          <button className="fu-conns-head" onClick={() => setOpenConn((v) => !v)} aria-expanded={openConn}>
            <span className="fu-conn-name">Connections</span>
            <span className="fu-conn-detail">{checking && !conns ? "Checking…" : bad ? `${bad} need${bad === 1 ? "s" : ""} attention · ${openConn ? "hide" : "see fix"}` : "All healthy"}</span>
          </button>
          {(conns || []).map((c) => (
            <div key={c.name} className="fu-conn-block">
              <div className="fu-conn" title={c.detail}>
                <span className={`fu-dot fu-dot-${c.state}`} aria-hidden="true" />
                <span className="fu-conn-name">{c.name}</span>
                <span className="fu-conn-detail">
                  {c.state === "ok" ? "Healthy" : c.state === "broken" ? "Broken" : c.state === "pending" ? "Not checked" : "Not set up"}
                  {c.ms != null && c.state === "ok" ? ` · ${c.ms} ms` : ""}
                </span>
              </div>
              {openConn && (
                <div className="fu-conn-more">
                  <div>{c.detail}</div>
                  {c.fix && <div className="fu-conn-fix">Fix: {c.fix}</div>}
                </div>
              )}
            </div>
          ))}
          <div className="fu-conn-foot">
            <button className="fu-conn-recheck" onClick={() => void deepCheck()} disabled={checking}>{checking ? "Checking…" : "Run check"}</button>
            {conns?.[0]?.checkedAt && <span className="fu-muted">Last {new Date(conns[0].checkedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>}
          </div>
        </aside>
      )}
    </div>
  );
}
