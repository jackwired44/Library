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
