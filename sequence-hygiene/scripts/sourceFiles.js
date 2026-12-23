// Every file of the project, the same set git tracks: what the Documentation tab's "Whole build" zip carries.
// Walks the folder instead of asking git, so a rebuild from an unzipped copy (no .git) embeds the same files.
const fs = require("fs");
const path = require("path");
const SKIP_DIRS = new Set(["node_modules", "dist", ".git"]);
const SKIP_FILE = /\.tsbuildinfo$/;
function sourceFiles(root) {
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(p); }
      else if (e.isFile() && !SKIP_FILE.test(e.name)) out.push(p);
    }
  };
  walk("");
  return out.sort();
}
module.exports = { sourceFiles };
