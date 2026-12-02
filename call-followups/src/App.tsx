import { useEffect, useState } from "react";
import FollowUps from "./components/FollowUps";
import { storageMode } from "./lib/store";
import { checkAccess, type AccessCheck } from "./lib/apolloCalls";

// Access, per Jack: "make simple access jack and carly". No password. The
// page asks the viewer's own Apollo connector who they are and only opens
// for Jack or Carly. claude.ai sharing still decides who can open the page.
export default function App() {
  const [mode, setMode] = useState<"cloud" | "browser" | null>(null);
  const [access, setAccess] = useState<AccessCheck | null>(null);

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
          <span className="topbar-name">Call Follow-ups</span>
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
          <FollowUps />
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
    </div>
  );
}
