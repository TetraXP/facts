import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig, stripComments, FactsError, EXAMPLE } from "../src/config.mjs";

const parse = (text) => parseConfig(text, "/x/facts.json");
const fact = (extra) => JSON.stringify({ facts: [{ name: "price", value: "25", find: "(\\d+)", ...extra }] });

test("comments and trailing commas are allowed, but not inside strings", () => {
  const text = `// top
{ "facts": [ /* block */ { "name": "u", "value": "http://a.test // not a comment", "find": "(x)", }, ], }`;
  const cfg = parse(text);
  assert.equal(cfg.facts[0].value, "http://a.test // not a comment");
});

test("stripComments keeps line numbers", () => {
  assert.equal(stripComments("a // c\n/* x\ny */ b").split("\n").length, 3);
});

test("a bad regular expression names the fact and the pattern", () => {
  assert.throws(() => parse(fact({ find: "(unclosed" })), (e) => e instanceof FactsError && /Fact "price": the find pattern "\(unclosed" is not a valid regular expression/.test(e.message));
  assert.throws(() => parse(fact({ never: "[" })), /Fact "price": the never pattern "\[" is not a valid regular expression/);
});

test("a find pattern without a capture group names the fact", () => {
  assert.throws(() => parse(fact({ find: "from \\d+" })), /Fact "price": the find pattern "from \\\\d\+" has no capture group/);
  assert.throws(() => parse(fact({ find: "(?:a)(?=b)" })), /no capture group/);
});

test("named capture groups count", () => {
  assert.doesNotThrow(() => parse(fact({ find: "(?<n>\\d+)" })));
});

test("typos in setting names are errors, not silent", () => {
  assert.throws(() => parse(fact({ finds: "(x)" })), /Fact "price": unknown setting "finds"/);
  assert.throws(() => parse('{"fact": []}'), /unknown setting "fact"/);
});

test("invalid JSON and rule settings identify the line or offending field", () => {
  assert.throws(() => parse("{ nope"), /facts\.json is not valid JSON near line 1/);
  assert.throws(() => parse('{\n\n"facts": 1 "x": 2}'), /near line 3/);
  assert.throws(() => parse('{"facts": []}'), /no facts/);
  assert.throws(() => parse('{"facts":[{"value":"1","find":"(1)"}]}'), /no "name"/);
  assert.throws(() => parse('{"facts":[{"name":"a","find":"(1)"}]}'), /Fact "a" has a find pattern but no "value"/);
  assert.throws(() => parse('{"facts":[{"name":"a"}]}'), /needs a "find" pattern/);
  assert.throws(() => parse(fact({ normalize: ["number"] })), /"normalize" must be one of/);
  assert.throws(() => parse(fact({ normalize: "fancy" })), /"normalize" must be one of/);
  assert.throws(() => parse(fact({ must_appear_in: 5 })), /"must_appear_in" must be a nonempty string/);
  assert.throws(() => parse('{"urls":["ftp://x"],"facts":[{"name":"a","value":"1","find":"(1)"}]}'), /must start with http/);
  assert.throws(() => parse(JSON.stringify({ facts: [{ name: "a", value: "1", find: "(1)" }, { name: "a", value: "1", find: "(1)" }] })), /Two facts are named "a"/);
});

test("the example written by init is a valid, working config", () => {
  const cfg = parse(EXAMPLE);
  assert.deepEqual(cfg.facts.map((f) => f.name), ["starting-price", "support-phone"]);
  assert.deepEqual(cfg.urls, []);
  const m = cfg.facts[0].finds[0].re.exec("Prints start at $25.");
  assert.equal(m[1], "25");
});

test("comment and trailing comma support does not hide malformed JSON", () => {
  assert.throws(() => parse(fact({}) + "\n/* not closed"), /not valid JSON near line 2/);
  assert.throws(() => parse('{"files": [/* none */,], "facts": [{"name":"old","never":"stale"}]}'), /not valid JSON/);
  assert.throws(() => parse('{"facts": [{,}]}'), /not valid JSON/);
});

test("an incomplete URL is a config error even before fetching", () => {
  assert.throws(() => parse('{"urls":["https://"],"facts":[{"name":"old","never":"stale"}]}'), /https:\/\/.*valid URL/);
});
