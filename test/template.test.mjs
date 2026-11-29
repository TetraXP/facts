// Template files (Liquid, Jinja, Twig, Nunjucks). Added after the first run on a real Shopify theme,
// where a note to developers inside {% comment %} was reported as if a customer could read it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { templateToText } from "../src/text.mjs";

const words = (src) => templateToText(src).replace(/\s+/g, " ").trim();
const BIN = fileURLToPath(new URL("../bin/facts.mjs", import.meta.url));

test("a Liquid comment block is not read, with or without whitespace dashes", () => {
  assert.equal(words("a {% comment %} the old lab name {% endcomment %} b"), "a b");
  assert.equal(words("a {%- comment -%}\n the old lab name\n {%- endcomment -%} b"), "a b");
});

test("an unclosed comment block hides the rest of the file instead of leaking it", () => {
  assert.equal(words("seen {% comment %} never closed, from $9"), "seen");
});

test("inline Liquid comments and Jinja comments are not read", () => {
  assert.equal(words("a {% # note for developers: from $9 %} b {# from $8 #} c"), "a b c");
});

test("logic tags vanish and the words between them stay", () => {
  assert.equal(words("{% if product.available %}Ships in 3 days{% else %}Sold out{% endif %}"), "Ships in 3 daysSold out");
});

test("output tags stay, so a sentence built around a value still reads as a sentence", () => {
  assert.equal(words("<p>From {{ price | money }} each</p>"), "From {{ price | money }} each");
});

test("javascript, stylesheet and style blocks are not read", () => {
  assert.equal(words("a{% javascript %}const s = 'from $9';{% endjavascript %}{% style %}.x{}{% endstyle %}b"), "ab");
});

test("the HTML around the template is reduced to what a visitor reads", () => {
  assert.equal(words('<span class="ship" title="from $1">Ships in 1 to 5 days</span>'), "Ships in 1 to 5 days");
});

test("removed parts keep their line breaks, so reported line numbers stay right", () => {
  const src = "{% comment %}\nnote\n{% endcomment %}\n<p>\nvisible</p>";
  assert.equal(templateToText(src).split("\n").findIndex((l) => l.includes("visible")), 4);
});

test("end to end: a word in a comment passes, the same word a visitor can read is reported on its line", () => {
  const dir = mkdtempSync(join(tmpdir(), "facts-template-"));
  try {
    writeFileSync(join(dir, "facts.json"), JSON.stringify({ files: ["*.liquid"], facts: [{ name: "old-name", never: ["ember glow"] }] }));
    writeFileSync(join(dir, "a.liquid"), "{% comment %}\nDo not bring back Ember Glow.\n{% endcomment %}\n<p>Cedar</p>\n");
    let r = spawnSync(process.execPath, [BIN, "check"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    writeFileSync(join(dir, "b.liquid"), "{% if x %}\n<p>\nNew: Ember Glow</p>\n{% endif %}\n");
    r = spawnSync(process.execPath, [BIN, "check"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /b\.liquid line 3 /);
    assert.doesNotMatch(r.stdout, /a\.liquid/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
