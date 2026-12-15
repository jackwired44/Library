// Sequence Control embed: mounts this tool inside the "Follow-ups" tab of the Sequence Control
// page. It renders in a shadow root so its styles and Sequence Control's never touch each other,
// and the host element is kept alive across Sequence Control's re-renders (see mountFollowUps in
// sequence-hygiene/src/app.js), so switching tabs never loses a draft in progress.
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import css from "./styles.css";

// The standalone page styles <html>/<body>; inside a shadow root those become the host.
const scoped = (css as unknown as string)
  .replace(/:root\[data-theme="dark"\]/g, ':host([data-theme="dark"])')
  .replace(/:root:not\(\[data-theme="light"\]\)/g, ':host(:not([data-theme="light"]))')
  .replace(/:root/g, ":host")
  .replace(/html,\s*body\s*\{/g, ":host {")
  .replace(/body::before\s*\{[^}]*\}/g, "")
  .replace(/(^|\})\s*body\s*\{/g, "$1 :host {");

const EMBED_CSS = `
:host { display: block; }
.shell.shell-embedded { min-height: 0; }
.shell-embedded .main { padding: 0; max-width: none; }
.shell-embedded .fu-conns { position: static; margin: 0 0 14px; max-width: none; }
.fu-embed-note { margin: 0 0 10px; font-size: 12px; color: var(--muted); }
`;

let root: ReactDOM.Root | null = null;
export function mount(host: HTMLElement): void {
  if (root) return;
  const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = scoped + EMBED_CSS;
  const container = document.createElement("div");
  shadow.append(style, container);
  root = ReactDOM.createRoot(container);
  root.render(<React.StrictMode><App embedded /></React.StrictMode>);
}
