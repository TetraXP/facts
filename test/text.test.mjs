import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlToText, sentenceAround, NORMALISERS } from "../src/text.mjs";

const words = (html) => htmlToText(html).replace(/\s+/g, " ").trim();

test("script and style blocks vanish, whatever their case", () => {
  assert.equal(words("<p>a</p><SCRIPT type='x'>var s = '<b>$9</b>';</SCRIPT><STYLE>p{}</STYLE><p>b</p>"), "a b");
});

test("a script containing a less-than sign does not end early", () => {
  assert.equal(words("<script>if (a < b && c > d) { x = '</div>' }</script>seen"), "seen");
});

test("angle brackets and price patterns inside quoted attributes stay hidden", () => {
  assert.equal(words('<a href="x" title="from $99 > less" data-x=\'a>b\'>from $25</a>'), "from $25");
  assert.equal(words(`<a title="a < b > c" data-x='<p>from $99</p>'>from $25</a>`), "from $25");
});

test("an unfinished tag cannot consume the next element", () => {
  const text = htmlToText("before <script broken\n<p>from $20</p>");
  assert.equal(text.split("\n")[1].trim(), "from $20");
});

test("comments are ignored, including multi-line and unterminated ones", () => {
  assert.equal(words("a<!-- from $1 \n --> b <!-- dangling from $2"), "a b");
});

test("doctype and processing instructions are ignored", () => {
  assert.equal(words("<!DOCTYPE html><?xml version='1.0'?>hi"), "hi");
});

test("entities are decoded once, named and numeric", () => {
  assert.equal(words("Tom &amp; Jerry &#36;18 &#x24;19 &nbsp;&lt;b&gt; &amp;lt; &bogus; &#xFFFFFFF;"), "Tom & Jerry $18 $19 <b> &lt; &bogus; &#xFFFFFFF;");
});

test("inline tags do not split a word; block tags do", () => {
  assert.equal(words("pri<b>ce</b> <em>from</em> $<span>25</span>"), "price from $25");
  assert.equal(words("<td>one</td><td>two</td>"), "one two");
});

test("newlines inside removed markup are kept, so line numbers match the file", () => {
  const out = htmlToText("<div\n class='a'>one</div>\n<!--\n\n-->\ntwo");
  const lines = out.split("\n");
  assert.equal(lines[1].trim(), "one");
  assert.equal(lines[5].trim(), "two");
  assert.equal(lines.length, 6);
});

test("a lone less-than sign in text stays text", () => {
  assert.equal(words("if 3 < 5 and 7 > 2"), "if 3 < 5 and 7 > 2");
});

test("sentenceAround keeps one sentence and stops at paragraph marks", () => {
  const t = "First one. Prints from $25 and more. Third one.";
  const s = t.indexOf("from");
  assert.equal(sentenceAround(t, s, s + 9), "Prints from $25 and more.");
  assert.equal(sentenceAround(htmlToText("<p>Phone: 415</p><p>Text us</p>"), 7, 12), "Phone: 415");
});

test("sentenceAround stops at Markdown headings and list items", () => {
  const t = "# Shop\nCandles start at $20.\n- Phone 415\n- Email us\n";
  const a = t.indexOf("start");
  assert.equal(sentenceAround(t, a, a + 5), "Candles start at $20.");
  const b = t.indexOf("415");
  assert.equal(sentenceAround(t, b, b + 3), "- Phone 415");
});

test("sentenceAround clips very long runs with an ellipsis", () => {
  const t = "word ".repeat(200) + "TARGET" + " word".repeat(200);
  const i = t.indexOf("TARGET");
  const out = sentenceAround(t, i, i + 6);
  assert.ok(out.startsWith("…") && out.endsWith("…") && out.includes("TARGET") && out.length < 400);
});

test("normalisers", () => {
  assert.equal(NORMALISERS.text("  A   b "), "a b");
  assert.equal(NORMALISERS.number("1,250.00"), "1250");
  assert.equal(NORMALISERS.number("12.50"), "12.5");
  assert.equal(NORMALISERS.digits("+1 (415) 555-0134"), "4155550134", "a leading US country code 1 on 11 digits is dropped");
  assert.equal(NORMALISERS.digits("+44 20 7946 0958"), "442079460958");
});
