// Builds dist/sequence-hygiene.html: one self-contained page (styles and scripts inlined).
// Run: node sequence-hygiene/build.js
const fs = require("fs");
const path = require("path");
const src = (f) => fs.readFileSync(path.join(__dirname, "src", f), "utf8");
const scripts = ["config.js", "rules.js", "collect.js", "demo.js", "prompts.js", "promptSeeds.js", "references.js","generator.js", "seqbuild.js", "zip.js", "followups.bundle.js", "app.js"].map(src).join("\n;\n")
  .replace(/<\/script/gi, "<\\/script");
// The build's own source, embedded so the Documentation tab can hand it back as a zip: every project file, 1:1.
const rel = (...p) => path.join(__dirname, ...p);
const sourceFiles = require("./scripts/sourceFiles.js").sourceFiles(__dirname);
const bundle = JSON.stringify(sourceFiles.map((name) => ({ name, text: fs.readFileSync(rel(name), "utf8") }))).replace(/</g, "\\u003c");
const html = src("shell.html").replace("/*STYLES*/", () => src("styles.css")).replace("/*SCRIPTS*/", () => scripts)
  + `\n<script type="application/json" id="sh-source">${bundle}</script>\n`;
fs.mkdirSync(path.join(__dirname, "dist"), { recursive: true });
const out = path.join(__dirname, "dist", "sequence-hygiene.html");
fs.writeFileSync(out, html);
console.log(`Wrote ${out} (${(html.length / 1024).toFixed(1)} KB)`);
