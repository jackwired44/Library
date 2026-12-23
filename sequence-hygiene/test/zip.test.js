// The Documentation tab's zip writer: output must open in a standard unzip tool with files intact. Made-up content only.
const test = require("node:test"), assert = require("node:assert");
const fs = require("fs"), os = require("os"), path = require("path"), { spawnSync } = require("child_process");
const { makeZip, crc32 } = require("../src/zip.js");

test("crc32 matches the standard check value", () => {
  assert.strictEqual(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

test("zip opens in Python's zipfile with every file byte-for-byte", () => {
  const files = [{ name: "START-HERE.md", text: "# Hi\n" }, { name: "src/a.js", text: "const s = \"é — ✓\";\n" }, { name: "test/e2e/b.js", text: "x".repeat(5000) }];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shzip-")), zp = path.join(dir, "t.zip");
  fs.writeFileSync(zp, makeZip(files));
  const py = "import sys,zipfile,json;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(json.dumps({n:z.read(n).decode('utf-8') for n in z.namelist()}))";
  const r = spawnSync("python3", ["-I", "-c", py, zp], { encoding: "utf8" });
  assert.strictEqual(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout);
  for (const f of files) assert.strictEqual(got[f.name], f.text);
  assert.strictEqual(Object.keys(got).length, files.length);
});

test("the Whole build zip carries every file git tracks, 1:1", () => {
  const { sourceFiles } = require("../scripts/sourceFiles.js");
  const root = path.join(__dirname, "..");
  const r = require("child_process").spawnSync("git", ["ls-files", "."], { cwd: root, encoding: "utf8" });
  if (r.status !== 0) return; // unzipped copy with no git: nothing to compare against
  const tracked = r.stdout.trim().split("\n").filter(Boolean).sort();
  const embedded = sourceFiles(root);
  assert.deepEqual(tracked.filter((f) => !embedded.includes(f)), [], "every tracked file is in the zip");
  assert.deepEqual(embedded.filter((f) => !tracked.includes(f)), [], "nothing untracked sneaks into the zip");
});
