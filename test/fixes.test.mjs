import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { check, makeSite, price } from "../support/helpers.mjs";
import { parseConfig, EXAMPLE, FactsError } from "../src/config.mjs";
import { htmlToText, markdownToText, NORMALISERS } from "../src/text.mjs";
import { globToRegExp } from "../src/sources.mjs";

const bin = fileURLToPath(new URL("../bin/facts.mjs", import.meta.url));
const run = (cwd, ...args) => spawnSync(process.execPath, [bin, ...args], { cwd, encoding: "utf8" });
const parse = (text) => parseConfig(text, "/x/facts.json");
const words = (html) => htmlToText(html).replace(/\s+/g, " ").trim();
const tag = { name: "tag", value: "15", find: "start at \\$(\\d+)" };
const found = async (fact, files, options) => (await check({ facts: [fact] }, files, options)).result;

test("runs when started through a symlink", () => {
  const dir = makeSite({ "facts.json": JSON.stringify({ facts: [price] }), "a.md": "from $20" });
  const link = join(dir, "facts-link.mjs");
  symlinkSync(bin, link);
  const r = spawnSync(process.execPath, [link, "check"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /a\.md line 1 says "20"/);
});

test("a space in a pattern matches wrapped, re-spaced and non-breaking text", async () => {
  const files = {
    "a.html": "<p>Our candles start\n     at <strong>$15</strong></p>",
    "b.md": "Candles start\nat $15",
    "c.txt": "Candles start  at   $15",
    "d.html": "<p>Candles start at<br>$15</p>",
    "e.txt": "Candles start at\u00a0$15",
    "f.html": "<p>Candles start at&nbsp$15</p>",
  };
  const r = await found({ name: "p", value: "99", find: "start at \\$(\\d+)" }, files);
  assert.equal(r.problems.length, 6);
});

test("author escapes and classes are not rewritten", async () => {
  const r = await found({ name: "p", value: "99", find: "a[ ]b\\sc (\\d+)" }, { "a.txt": "a b\tc 15\na  b c 16" });
  assert.deepEqual(r.problems.map((p) => p.found), ["15"]);
  assert.doesNotThrow(() => parse(JSON.stringify({ facts: [{ name: "x", value: "1", find: "a ?(\\d+) +b ( )" }] })));
});

test("the shipped price pattern reads dollars and cents, thousands and suffixes", async () => {
  const fact = { name: "p", value: 18, find: "\\$(\\d(?:[\\d,]*\\d)?(?:\\.\\d+)?[a-z]*)" };
  const r = await found(fact, { "a.txt": "$18 ok. $18.00 ok. $18.50 x. $18,000 x. $18k x. $1,800 x. $18, ok" });
  assert.deepEqual(r.problems.map((p) => p.found), ["18.50", "18,000", "18k", "1,800"]);
  assert.equal(r.summary.agree, 3);
});

test("unknown, old and custom tags are inline; block tags still end a sentence", () => {
  assert.equal(words("start at <font color=red>$15</font>"), "start at $15");
  assert.equal(words("start at <price-tag>$15</price-tag> <big>x</big><label>y</label>"), "start at $15 xy");
  assert.equal(words("$<nobr>15</nobr> <img src=coin.png>$15"), "$15 $15");
  assert.ok(htmlToText("a</p><p>b").includes("\u2029"));
});

test("Markdown emphasis, code, escapes and inline HTML do not hide a statement", async () => {
  const r = await found(tag, { "a.md": "start at **$15**\n\nstart at <b>$15</b>\n\nstart at \\$15\n\nstart at `$15`\n\n*candles* start at $15\n\n* a bullet\n* start at __$15__\n" });
  assert.equal(r.summary.agree, 6);
  assert.equal(markdownToText("a\n\n**b**\n`c`\n").split("\n").length, 5);
  assert.equal(markdownToText("* item\n- other"), "* item\n- other");
  assert.equal(markdownToText("snake_case and <https://x.test>"), "snake_case and https://x.test");
  const wrong = await found(tag, { "b.md": "intro\n\nstart at **$20**" });
  assert.equal(wrong.problems[0].line, 3);
});

test("number comparison is numeric and does not guess European formats", () => {
  const n = NORMALISERS.number;
  assert.notEqual(n("12,00"), n("1200"));
  assert.notEqual(n("1.200,00"), n("1200"));
  assert.equal(n(".5"), n("0.5"));
  assert.equal(n("00"), n("0"));
  assert.equal(n("$1,200"), n("1200"));
  assert.equal(n("€ 1 200"), n("1200"));
  assert.equal(n("1,250.00"), "1250");
  assert.equal(n("18,"), "18");
  assert.notEqual(n("18k"), n("18"));
});

test("the init example phone pattern finds +1 and 1- forms, and digits drops a leading 1", async () => {
  const phone = parse(EXAMPLE).facts[1];
  const hit = (text) => { phone.finds[0].re.lastIndex = 0; return phone.finds[0].re.exec(text)?.[1]; };
  assert.equal(NORMALISERS.digits(hit("Call +1 555 010 0199")), "5550100199");
  assert.equal(NORMALISERS.digits(hit("Call 1-555-010-0199")), "5550100199");
  assert.equal(NORMALISERS.digits(hit("Phone (555) 010-0134")), NORMALISERS.digits("555 010 0134"));
  assert.equal(NORMALISERS.digits("+1 415 555 0134"), NORMALISERS.digits("(415) 555-0134"));
});

test("facts init then facts check works in a folder with no README.md", () => {
  const dir = makeSite({ "notes.txt": "Candles start at $25. Call (555) 010-0134." });
  assert.equal(run(dir, "init").status, 0);
  const r = run(dir, "check");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.doesNotMatch(EXAMPLE, /^\s*"must_appear_in"/m);
});

test("Latin-1 named entities decode, with or without the semicolon", async () => {
  assert.equal(words("Caf&eacute; Glow &Eacute;t&eacute; &uuml;ber &frac12; &nbsp&amp&lt"), "Café Glow Été über ½ &<");
  assert.equal(words("&eacute;x &eacutex &bogus;"), "éx éx &bogus;");
  const r = await found({ name: "n", value: "x", find: "(café) glow" }, { "a.html": "<p>Caf&eacute; Glow</p>" });
  assert.equal(r.summary.agree, 0);
  const ok = await found({ name: "n", value: "café", find: "(café) glow" }, { "a.html": "<p>Caf&eacute; Glow</p>" });
  assert.equal(ok.summary.agree, 1);
});

test("a Latin-1 file is read as Windows-1252 with a warning, not as All clear", async () => {
  const dir = makeSite({});
  writeFileSync(join(dir, "a.txt"), Buffer.from("Prints from \xa320 and up.", "latin1"));
  writeFileSync(join(dir, "facts.json"), JSON.stringify({ facts: [{ name: "p", value: "25", find: "from £(\\d+)" }] }));
  const r = run(dir, "check", "--json");
  assert.equal(r.status, 1);
  const out = JSON.parse(r.stdout);
  assert.equal(out.problems[0].found, "20");
  assert.match(out.warnings[0].message, /^a\.txt is not valid UTF-8, so it was read as Windows-1252/);
});

test("a fetched page honours the charset in its Content-Type header", async () => {
  const server = createServer((req, res) => {
    res.setHeader("content-type", req.url === "/h" ? "text/html; charset=ISO-8859-1" : "text/html");
    res.end(Buffer.from("<p>from \xa320</p>", "latin1"));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const fact = { name: "p", value: "25", find: "from £(\\d+)" };
    const { result } = await check({ urls: [`${base}/h`, `${base}/n`], facts: [fact] }, { "a.txt": "from £25" });
    assert.deepEqual(result.problems.map((p) => p.source), [`${base}/h`, `${base}/n`]);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0].message, /\/n is not valid UTF-8/);
  } finally { server.closeAllConnections?.(); server.close(); }
});

test("a JSON number value defaults to number normalising", async () => {
  assert.equal(parse(JSON.stringify({ facts: [{ name: "p", value: 18.5, find: "(\\d+)" }] })).facts[0].normalize, "number");
  const r = await found({ name: "p", value: 18.5, find: "\\$([\\d.]+)" }, { "a.txt": "$18.50" });
  assert.equal(r.ok, true);
  assert.equal(parse(JSON.stringify({ facts: [{ name: "p", value: "18", find: "(\\d+)" }] })).facts[0].normalize, "text");
});

test("a byte-order mark is ignored, and UTF-16 gets a plain message", () => {
  const text = JSON.stringify({ facts: [price] });
  assert.equal(parse("\ufeff" + text).facts.length, 1);
  assert.throws(() => parse(Buffer.from("\ufeff" + text, "utf16le").toString("utf8")), (e) => e instanceof FactsError && /Save the file as UTF-8/.test(e.message));
});

test("a broken glob and an unwritable init path give one sentence, exit 2", () => {
  assert.throws(() => globToRegExp("**/*.{md,txt"), (e) => e instanceof FactsError && /no closing/.test(e.message));
  const dir = makeSite({ "facts.json": JSON.stringify({ files: ["**/*.{md,txt"], facts: [price] }), "a.md": "x" });
  const r = run(dir);
  assert.equal(r.status, 2);
  assert.equal(r.stderr.trim().split("\n").length, 1);
  assert.doesNotMatch(r.stderr, /crashed|\bat /);
  const init = run(dir, "init", "sub/dir/facts.json");
  assert.equal(init.status, 2);
  assert.match(init.stderr, /^Cannot write sub\/dir\/facts\.json \(the folder sub\/dir does not exist/);
  assert.equal(init.stderr.trim().split("\n").length, 1);
});

test("ignore accepts a bare name, a trailing slash and a leading slash", async () => {
  const files = { "drafts/a.md": "from $1", "old/b.md": "from $2", "keep.md": "from $25", "x/drafts/c.md": "from $3", "notes.txt": "from $4" };
  const unfiltered = await found(price, files);
  assert.ok(unfiltered.problems.length > 0);
  for (const ignore of [["drafts", "/old/**", "notes.txt", "x/drafts/"], ["drafts/", "old/", "/notes.txt", "x/drafts"]]) {
    const { result } = await check({ ignore, facts: [price] }, files);
    assert.equal(result.summary.sources, 1);
    assert.equal(result.ok, true);
  }
});

test("custom elements with script, style or template prefixes keep their text", () => {
  assert.equal(words("a <style-guide>b</style-guide> <script-x>c</script-x> <template-y>d</template-y> e"), "a b c d e");
  assert.equal(words("a<style>x{}</style>b"), "a b");
});

test("malformed tags and large mismatch reports stay within the time limit", async () => {
  for (const unit of ["<a ", "<a<a", "<!", '<a "', "<a '", "<?"]) {
    const t0 = Date.now();
    htmlToText(unit.repeat(40000));
    assert.ok(Date.now() - t0 < 1000, `${JSON.stringify(unit)} took ${Date.now() - t0} ms`);
  }
  const t0 = Date.now();
  const r = await found(price, { "a.txt": "from $20\n".repeat(40000) });
  assert.equal(r.summary.different, 40000);
  assert.ok(Date.now() - t0 < 1000, `40000 mismatches took ${Date.now() - t0} ms`);
});

test("case_sensitive must be a boolean", () => {
  assert.throws(() => parse(JSON.stringify({ facts: [{ name: "p", value: "1", find: "(1)", case_sensitive: "false" }] })), /"case_sensitive" must be true or false/);
});

test("an unreadable local file fails the run", { skip: process.getuid?.() === 0 }, async () => {
  const dir = makeSite({ "facts.json": JSON.stringify({ facts: [price] }), "a.md": "from $25", "b.md": "from $25" });
  chmodSync(join(dir, "b.md"), 0);
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /b\.md could not be read: EACCES/);
});

test("overlapping find patterns report one statement once", async () => {
  const fact = { name: "p", value: "25", find: ["from \\$(\\d+)", "prints from \\$(\\d+)"] };
  const r = await found(fact, { "a.txt": "Prints from $20" });
  assert.equal(r.problems.length, 1);
  const never = await found({ name: "n", never: ["ember glow", "ember"] }, { "a.txt": "Ember Glow" });
  assert.equal(never.problems.length, 1);
});

test("terminal escape sequences in a page never reach the report", async () => {
  const { result, config } = await check({ facts: [price] }, { "a.txt": "x \x1b[31mfrom $20\x1b[0m \x1b]0;title\x07 and \x07 more" });
  const { formatReport } = await import("../src/check.mjs");
  const text = formatReport(result, config);
  assert.doesNotMatch(text, /[\x00-\x09\x0b-\x1f\x7f]/);
  assert.match(text, /says "20"/);
});

test("the text normaliser treats curly quotes and accent forms as equal", () => {
  assert.equal(NORMALISERS.text("Don\u2019t \u201cgo\u201d"), NORMALISERS.text("Don't \"go\""));
  assert.equal(NORMALISERS.text("cafe\u0301"), NORMALISERS.text("caf\u00e9"));
});

test("only urls plus --offline says there is nothing to check", () => {
  const dir = makeSite({ "facts.json": JSON.stringify({ urls: ["https://example.invalid/"], facts: [price] }) });
  const r = run(dir, "check", "--offline");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /nothing to check offline/);
  assert.equal(r.stderr.trim().split("\n").length, 1);
});

test("an unreadable directory blocks checks only when it could contain selected files", { skip: process.getuid?.() === 0 || process.platform === "win32" }, () => {
  const dir = makeSite({
    "check.json": JSON.stringify({ files: ["*.md", "emails/*.txt"], facts: [price] }),
    "ignored.json": JSON.stringify({ ignore: ["emails/"], facts: [price] }),
    "unrelated.json": JSON.stringify({ files: ["*.md", "posts/**/*.txt"], facts: [price] }),
    "index.md": "from $25",
    "emails/stale.txt": "from $20",
  });
  const emails = join(dir, "emails");
  chmodSync(emails, 0);
  try {
    const blocked = run(dir, "check", "--config", "check.json");
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /emails.*EACCES/);
    for (const config of ["ignored.json", "unrelated.json"]) {
      assert.equal(run(dir, "check", "--config", config).status, 0);
    }
  } finally {
    chmodSync(emails, 0o700);
  }
});
