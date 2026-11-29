// The README tells people to run `npx --yes github:TetraXP/facts check`. That only works while the
// package ships its command and every file the command loads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const pkg = JSON.parse(readFileSync(root + "package.json", "utf8"));

test("the package ships its command and everything the command imports", () => {
  assert.equal(pkg.bin.facts, "bin/facts.mjs");
  assert.ok(existsSync(root + pkg.bin.facts));
  assert.ok(readFileSync(root + pkg.bin.facts, "utf8").startsWith("#!/usr/bin/env node"), "the command needs a shebang line to run through npx");
  const shipped = (file) => pkg.files.some((dir) => file === dir || file.startsWith(dir + "/"));
  const sources = ["bin/facts.mjs", ...readdirSync(root + "src").map((f) => "src/" + f)];
  for (const file of sources) {
    assert.ok(shipped(file), `${file} is not covered by "files" in package.json`);
    for (const m of readFileSync(root + file, "utf8").matchAll(/from\s+"(\.{1,2}\/[^"]+)"/g)) {
      const target = new URL(m[1], new URL(file, "file:///x/")).pathname.slice(3);
      assert.ok(shipped(target), `${file} imports ${target}, which "files" leaves out`);
    }
  }
  assert.equal(pkg.dependencies, undefined, "facts has no dependencies");
});
