import { test } from "node:test";
import assert from "node:assert/strict";
import { check, price } from "../support/helpers.mjs";
import { formatReport } from "../src/check.mjs";

test("files that agree with the facts file pass", async () => {
  const { result } = await check({ facts: [price] }, { "a.md": "Prints from $25.\n", "b.md": "Also from $25 today." });
  assert.equal(result.ok, true);
  assert.equal(result.summary.agree, 2);
  assert.equal(result.problems.length, 0);
});

test("a stale price is reported with the right file and line", async () => {
  const { result } = await check(
    { facts: [price] },
    { "docs/faq.md": "# FAQ\n\nHow much?\n\nPrints from $20 and up. Frames cost extra.\n", "ok.md": "from $25" }
  );
  assert.equal(result.ok, false);
  assert.equal(result.problems.length, 1);
  const p = result.problems[0];
  assert.deepEqual([p.type, p.source, p.line, p.found, p.expected], ["different", "docs/faq.md", 5, "20", "25"]);
  assert.equal(p.sentence, "Prints from $20 and up.");
});

test("the report includes the source line, both values and a problem count", async () => {
  const { result, config } = await check({ facts: [price] }, { "faq.md": "Prints from $20.\n" });
  const text = formatReport(result, config);
  assert.match(text, /faq\.md line 1 says "20", but facts\.json says "25"\./);
  assert.match(text, /1 problem found \(1 different\)/);
});

test("a phone number written three ways counts as the same", async () => {
  const fact = { name: "phone", value: "415 555 0134", normalize: "digits", find: "call (?:\\+?1[ .-])?(\\(?\\d{3}\\)?[ .-]*\\d{3}[ .-]*\\d{4})" };
  const { result } = await check(
    { facts: [fact] },
    { "a.txt": "Call (415) 555-0134", "b.txt": "Call 415.555.0134", "c.txt": "Call +1 415 555 0134", "d.txt": "Call 415 555 0199" }
  );
  assert.equal(result.summary.agree, 3);
  assert.deepEqual(result.problems.map((p) => p.source), ["d.txt"]);
});

test("number normalising ignores thousands separators and trailing zeros", async () => {
  const fact = { name: "edition", value: 1250, normalize: "number", find: "edition of ([\\d,. ]+\\d)" };
  const { result } = await check({ facts: [fact] }, { "a.md": "An edition of 1,250.", "b.md": "An edition of 1250.00", "c.md": "An edition of 1 250", "d.md": "An edition of 1,520" });
  assert.equal(result.summary.agree, 3);
  assert.equal(result.problems.length, 1);
});

test("text normalising ignores case and extra spaces", async () => {
  const fact = { name: "ver", value: "v2.1 Stable", find: "version: ([^\\n]+)" };
  const { result } = await check({ facts: [fact] }, { "a.md": "version:   V2.1   stable  " });
  assert.equal(result.ok, true);
});

test("a never pattern is caught wherever it appears", async () => {
  const fact = { name: "old-name", never: ["ember glow"] };
  const { result } = await check({ facts: [fact] }, { "mail/a.txt": "Hello\nTry EMBER glow\n", "b.txt": "fine" });
  assert.equal(result.problems.length, 1);
  assert.deepEqual([result.problems[0].type, result.problems[0].source, result.problems[0].line, result.problems[0].found], ["forbidden", "mail/a.txt", 2, "EMBER glow"]);
});

test("must_appear_in fails when a file never states the fact", async () => {
  const fact = { ...price, must_appear_in: ["README.md", "docs/*.md"] };
  const { result } = await check({ facts: [fact] }, { "README.md": "Nothing here.", "docs/a.md": "from $25", "docs/b.md": "No price." });
  assert.deepEqual(result.problems.map((p) => [p.type, p.source]), [["missing", "docs/b.md"], ["missing", "README.md"]]);
});

test("must_appear_in files are read even when files does not list them", async () => {
  const fact = { ...price, must_appear_in: ["notes.txt"] };
  const { result } = await check({ files: ["**/*.md"], facts: [fact] }, { "a.md": "from $25", "notes.txt": "from $25" });
  assert.equal(result.ok, true);
});

test("must_appear_in that matches no file is an error naming the fact", async () => {
  await assert.rejects(check({ facts: [{ ...price, must_appear_in: ["nope.md"] }] }, { "a.md": "x" }), /Fact "price": must_appear_in "nope\.md" matches no file/);
});

test("ignore globs and the facts file itself are not read", async () => {
  const { result } = await check({ ignore: ["drafts/**"], facts: [price] }, { "drafts/old.md": "from $5", "a.md": "from $25" });
  assert.equal(result.ok, true);
  assert.equal(result.summary.sources, 1);
});

test("node_modules and .git are never read", async () => {
  const { result } = await check({ facts: [price] }, { "node_modules/x/a.md": "from $1", ".git/b.md": "from $2", "a.md": "from $25" });
  assert.equal(result.ok, true);
});

test("a pattern that matches nothing gives a warning, not a pass in silence", async () => {
  const { result } = await check({ facts: [price] }, { "a.md": "Prices were reworded." });
  assert.equal(result.ok, true);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0].message, /Fact "price": none of its find patterns matched/);
});

test("several find patterns and alternation groups both work", async () => {
  const fact = { name: "p", value: "25", find: ["from \\$(\\d+)", "(\\d+) dollars|costs \\$(\\d+)"] };
  const { result } = await check({ facts: [fact] }, { "a.md": "from $25. 25 dollars. costs $30." });
  assert.equal(result.summary.agree, 2);
  assert.equal(result.problems.length, 1);
  assert.equal(result.problems[0].found, "30");
});

test("a pattern that can match nothing does not hang", async () => {
  const fact = { name: "p", value: "1", find: "(x*)" };
  const { result } = await check({ facts: [fact] }, { "a.md": "abc" });
  assert.equal(result.ok, false);
});

test("html files are read as visible text with real line numbers", async () => {
  const html = `<!doctype html>
<html><head><style>.a:after{content:"from $99"}</style>
<script>var x = "from $98";</script></head>
<body>
<!-- from $97 -->
<img alt="from $96" src="a.png">
<p>Prints
from $20 only.</p>
</body></html>`;
  const { result } = await check({ facts: [price] }, { "page.html": html });
  assert.deepEqual(result.problems.map((p) => [p.line, p.found]), [[8, "20"]]);
});

test("an empty folder is one plain error", async () => {
  await assert.rejects(check({ facts: [price] }, {}), /No files matched/);
});

test("binary files are skipped with a warning", async () => {
  const { result } = await check({ files: ["**/*.txt"], facts: [price] }, { "a.txt": "from $25", "b.txt": "from $9\u0000\u0000" });
  assert.equal(result.ok, true);
  assert.match(result.warnings[0].message, /b\.txt was skipped because it is not a text file/);
});

test("overlapping required globs report a missing statement once per file", async () => {
  const fact = { ...price, must_appear_in: ["*.md", "index.md"] };
  const { result } = await check({ facts: [fact] }, { "index.md": "No prices yet." });
  assert.deepEqual(result.problems.map((p) => p.source), ["index.md"]);
});

test("a short capture cannot hide a longer price at the same position", async () => {
  const short = "\\$(\\d{2})";
  const full = "from \\$(\\d+)";
  for (const find of [[short, full], [full, short]]) {
    const fact = { ...price, value: "18", find };
    const { result } = await check({ facts: [fact] }, { "a.md": "From $180. From $18." });
    assert.equal(result.ok, false);
    assert.equal(result.summary.agree, 1);
    assert.deepEqual(result.problems.map(p => p.found), ["180"]);
  }
});

test("wrapped prices point to the line with the value", async () => {
  const { result } = await check({ facts: [price] }, { "a.md": "from\n$20" });
  assert.equal(result.problems[0].line, 2);
});

test("when all matches are skipped, the error explains why", async () => {
  await assert.rejects(check({ facts: [price] }, { "binary.txt": "from $25\0" }), /binary\.txt was skipped because it is not a text file/);
});

test("an HTML example does not hide later Markdown prices", async () => {
  const guide = ["# Guide", "```html", "<!doctype html>", "<html><body>Example</body></html>", "```", "", "Prints from **$20**."].join("\n");
  const { result } = await check({ facts: [price] }, {
    "guide.md": guide, "readme.markdown": guide, "current.txt": "from $25",
  });
  assert.deepEqual(result.problems.map(p => [p.source, p.line, p.found]), [
    ["guide.md", 7, "20"], ["readme.markdown", 7, "20"],
  ]);
});
