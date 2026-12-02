// Builds the page, then runs every browser test in this folder one after another.
// Each test serves dist/sequence-hygiene.html with a fake window.claude (made-up data only),
// drives it in headless Chromium, and prints PASS/FAIL lines. Exits non-zero if any check fails.
// Needs Playwright with Chromium installed (require("playwright") must resolve).
const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs"), path = require("path");

const root = path.join(__dirname, "../..");
execFileSync(process.execPath, [path.join(root, "build.js")], { stdio: "inherit" });

const only = process.argv.slice(2);
const files = fs.readdirSync(__dirname).filter((f) => f.endsWith(".js") && f !== "run.js" && (!only.length || only.some((o) => f.includes(o)))).sort();
let pass = 0, fail = 0;
const failed = [];
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { encoding: "utf8", timeout: 180000 });
  const out = `${r.stdout || ""}${r.stderr || ""}`;
  const p = (out.match(/^PASS /gm) || []).length, x = (out.match(/^FAIL /gm) || []).length;
  pass += p; fail += x;
  const crashed = r.status !== 0 && x === 0;
  console.log(`${x || crashed ? "✗" : "✓"} ${f}: ${p} passed${x ? `, ${x} failed` : ""}${crashed ? " (crashed)" : ""}`);
  if (x || crashed) { failed.push(f); console.log(out.split("\n").filter((l) => /^FAIL|Error|Timeout/.test(l)).slice(0, 6).map((l) => `    ${l}`).join("\n")); }
}
console.log(`\n${pass} checks passed, ${fail} failed across ${files.length} files`);
process.exit(failed.length ? 1 : 0);
