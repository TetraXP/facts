import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { makeSite, price, run } from "../support/helpers.mjs";

const cfg = JSON.stringify({ facts: [price] });

test("exit 0 when everything agrees, and check is the default command", () => {
  const dir = makeSite({ "facts.json": cfg, "a.md": "from $25" });
  const r = run(dir);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /All clear: 1 statement agrees with facts\.json/);
});

test("exit 1 when anything differs, with the problem on stdout", () => {
  const dir = makeSite({ "facts.json": cfg, "a.md": "x\nfrom $20" });
  const r = run(dir, "check");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /a\.md line 2 says "20"/);
});

test("--json prints machine output with the same exit code", () => {
  const dir = makeSite({ "facts.json": cfg, "a.md": "from $20" });
  const r = run(dir, "check", "--json");
  assert.equal(r.status, 1);
  const out = JSON.parse(r.stdout);
  assert.equal(out.ok, false);
  assert.equal(out.problems[0].line, 1);
  assert.equal(out.summary.different, 1);
});

test("invalid configurations and arguments exit with code 2", () => {
  const dir = makeSite({ "facts.json": JSON.stringify({ facts: [{ name: "bad", value: "1", find: "(" }] }), "a.md": "x" });
  const r = run(dir);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Fact "bad": the find pattern "\(" is not a valid regular expression/);
  assert.equal(r.stderr.trim().split("\n").length, 1);
  const missing = run(makeSite({ "a.md": "x" }));
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /Cannot read facts\.json\. Run "facts init"/);
  assert.equal(run(dir, "--nope").status, 2);
  assert.equal(run(dir, "frobnicate").status, 2);
});

test("--strict turns a warning into a failure", () => {
  const dir = makeSite({ "facts.json": cfg, "a.md": "nothing relevant" });
  assert.equal(run(dir).status, 0);
  assert.equal(run(dir, "--strict").status, 1);
});

test("--config reads another file, and paths are relative to that file", () => {
  const dir = makeSite({ "conf/site.json": cfg, "conf/a.md": "from $25", "a.md": "from $99" });
  const r = run(dir, "--config", "conf/site.json");
  assert.equal(r.status, 0);
});

test("init writes an example, then refuses to overwrite it", () => {
  const dir = makeSite({});
  const first = run(dir, "init");
  assert.equal(first.status, 0);
  assert.ok(existsSync(join(dir, "facts.json")));
  const before = readFileSync(join(dir, "facts.json"), "utf8");
  const again = run(dir, "init");
  assert.equal(again.status, 2);
  assert.match(again.stderr, /already exists/);
  assert.equal(readFileSync(join(dir, "facts.json"), "utf8"), before);
});

test("--help and --version work", () => {
  assert.match(run(process.cwd(), "--help").stdout, /Usage:/);
  assert.match(run(process.cwd(), "--version").stdout, /^\d+\.\d+\.\d+/);
});

test("an unexpected path never falls back to the default config", () => {
  const dir = makeSite({ "facts.json": cfg, "a.md": "from $25" });
  const result = run(dir, "check", "another.json", "--offline");
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--config/);
  assert.equal(result.stdout, "");
  assert.equal(run(dir, "init", "a.json", "b.json").status, 2);
  assert.equal(existsSync(join(dir, "a.json")), false);
});

test("init points to the selected config and rejects misplaced --config", () => {
  const dir = makeSite({ "prices.txt": "from $25" });
  const rejected = run(dir, "init", "--config", "project.json");
  assert.equal(rejected.status, 2);
  assert.equal(existsSync(join(dir, "facts.json")), false);
  const created = run(dir, "init", "project.json");
  assert.equal(created.status, 0);
  assert.match(created.stdout, /facts check --config "project.json"/);
  assert.equal(run(dir, "check", "--config", "project.json").status, 0);
});

test("--config needs a path before the next option", () => {
  const r = run(makeSite({}), "--config", "--offline");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--config needs a path/);
});
