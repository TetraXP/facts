import { test } from "node:test";
import assert from "node:assert/strict";
import { globToRegExp } from "../src/sources.mjs";

const hit = (g, p) => globToRegExp(g).test(p);

test("globs", () => {
  assert.ok(hit("**/*.md", "README.md"));
  assert.ok(hit("**/*.md", "a/b/c.md"));
  assert.ok(!hit("*.md", "a/b.md"));
  assert.ok(hit("docs/*.md", "docs/a.md"));
  assert.ok(!hit("docs/*.md", "docs/x/a.md"));
  assert.ok(hit("drafts/**", "drafts/x/y.txt"));
  assert.ok(hit("**/*.{html,htm}", "a/b.htm"));
  assert.ok(hit("file?.txt", "file1.txt"));
  assert.ok(hit("./a.md", "a.md"));
  assert.ok(!hit("a.md", "axmd"), "dots are literal");
});
