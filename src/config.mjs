// Reads and checks facts.json. Every problem here is a FactsError: one plain sentence.
import { readFileSync } from "node:fs";
import { dirname, resolve, basename } from "node:path";
import { NORMALISERS } from "./text.mjs";

export class FactsError extends Error {}

const TOP_KEYS = ["files", "ignore", "urls", "facts"];
const FACT_KEYS = ["name", "value", "normalize", "find", "never", "must_appear_in", "case_sensitive"];
const DEFAULT_FILES = ["**/*.md", "**/*.markdown", "**/*.html", "**/*.htm", "**/*.txt"];

// Remove // and /* */ comments and trailing commas, but never touch text inside strings.
// Comments become spaces and newlines stay, so line numbers in error messages stay right.
export function stripComments(text) {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];
    if (inString) {
      out += c;
      if (c === "\\" && next !== undefined) { out += next; i++; }
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") { out += " "; i++; }
      i--;
    } else if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end === -1 ? text.length : end + 2;
      for (; i < stop; i++) out += text[i] === "\n" ? "\n" : " ";
      i--;
    } else out += c;
  }
  // Second pass: a comma right before ] or } is allowed (people leave them behind).
  let result = "";
  inString = false;
  for (let i = 0; i < out.length; i++) {
    const c = out[i];
    if (inString) {
      result += c;
      if (c === "\\" && out[i + 1] !== undefined) { result += out[i + 1]; i++; }
      else if (c === '"') inString = false;
    } else if (c === '"') { inString = true; result += c; }
    else if (c === ",") {
      let j = i + 1;
      while (j < out.length && /\s/.test(out[j])) j++;
      result += out[j] === "]" || out[j] === "}" ? " " : c;
    } else result += c;
  }
  return result;
}

function list(value, where, what) {
  if (value === undefined) return [];
  const items = Array.isArray(value) ? value : [value];
  for (const item of items) {
    if (typeof item !== "string" || item === "") {
      throw new FactsError(`${where}: "${what}" must be a text or a list of texts. Fix it in the facts file.`);
    }
  }
  return items;
}

// A literal space in a pattern means "any run of whitespace", so wrapped or re-spaced text still matches.
// Escapes (\s, \ ) and character classes are left exactly as the author wrote them.
export function spacesToWhitespace(source) {
  let out = "";
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "\\") { out += c + (source[i + 1] ?? ""); i++; }
    else if (c === "[") {
      let j = i + 1;
      while (j < source.length && source[j] !== "]") j += source[j] === "\\" ? 2 : 1;
      out += source.slice(i, j + 1);
      i = j;
    } else if (c === " ") {
      const q = source[i + 1];
      if (q === "?" || q === "*") { out += "\\s*"; i++; }
      else if (q === "+") { out += "\\s+"; i++; }
      else if (q === "{") out += "\\s";
      else out += "\\s+";
    } else out += c;
  }
  return out;
}

function compile(source, fact, setting) {
  let re;
  const spaced = spacesToWhitespace(source);
  try {
    // "d" gives the position of each capture group, so two patterns that find the same statement count once.
    re = new RegExp(spaced, fact.case_sensitive ? "gd" : "gid");
  } catch (err) {
    throw new FactsError(
      `Fact "${fact.name}": the ${setting} pattern ${JSON.stringify(source)} is not a valid regular expression (${err.message}). Fix that pattern in the facts file.`
    );
  }
  if (setting === "find") {
    const groups = new RegExp(spaced + "|", fact.case_sensitive ? "" : "i").exec("").length - 1;
    if (groups < 1) {
      throw new FactsError(
        `Fact "${fact.name}": the find pattern ${JSON.stringify(source)} has no capture group. Put parentheses around the part that holds the value, like (\\d+).`
      );
    }
  }
  return re;
}

export function parseConfig(text, configPath) {
  const label = basename(configPath);
  if (text.includes("\u0000")) {
    throw new FactsError(`${label} is not plain text (it looks like UTF-16). Save the file as UTF-8 and run the check again.`);
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  let raw;
  try {
    raw = JSON.parse(stripComments(text));
  } catch (err) {
    const byLine = /line (\d+) column/.exec(err.message);
    const at = /position (\d+)/.exec(err.message);
    const n = byLine ? Number(byLine[1]) : at ? stripComments(text).slice(0, Number(at[1])).split("\n").length : 0;
    const why = err.message.replace(/\s+/g, " ").slice(0, 100);
    throw new FactsError(`${label} is not valid JSON${n ? ` near line ${n}` : ""} (${why}). Fix it, or run "facts init" in an empty folder to see a working example.`);
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new FactsError(`${label} must hold one JSON object with a "facts" list. Run "facts init" to see an example.`);
  }
  for (const key of Object.keys(raw)) {
    if (!TOP_KEYS.includes(key)) {
      throw new FactsError(`${label}: unknown setting "${key}". The allowed ones are ${TOP_KEYS.join(", ")}.`);
    }
  }
  if (!Array.isArray(raw.facts) || raw.facts.length === 0) {
    throw new FactsError(`${label} has no facts. Add at least one entry to the "facts" list.`);
  }
  const urls = list(raw.urls, label, "urls");
  for (const url of urls) {
    if (!/^https?:\/\//i.test(url)) throw new FactsError(`${label}: the address ${JSON.stringify(url)} must start with http:// or https://.`);
  }
  const seen = new Set();
  const facts = raw.facts.map((entry, i) => {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      throw new FactsError(`${label}: fact number ${i + 1} must be an object with a name, a value and a find pattern.`);
    }
    if (typeof entry.name !== "string" || entry.name.trim() === "") {
      throw new FactsError(`${label}: fact number ${i + 1} has no "name". Give each fact a short unique name.`);
    }
    const fact = { ...entry, name: entry.name.trim() };
    for (const key of Object.keys(fact)) {
      if (!FACT_KEYS.includes(key)) {
        throw new FactsError(`Fact "${fact.name}": unknown setting "${key}". The allowed ones are ${FACT_KEYS.join(", ")}.`);
      }
    }
    if (seen.has(fact.name)) throw new FactsError(`Two facts are named "${fact.name}". Give each fact its own name.`);
    seen.add(fact.name);
    const where = `Fact "${fact.name}"`;
    const finds = list(fact.find, where, "find");
    const nevers = list(fact.never, where, "never");
    const mustIn = list(fact.must_appear_in, where, "must_appear_in");
    if (finds.length === 0 && nevers.length === 0) {
      throw new FactsError(`${where} needs a "find" pattern, a "never" pattern, or both.`);
    }
    if (finds.length > 0 && !(typeof fact.value === "string" || typeof fact.value === "number")) {
      throw new FactsError(`${where} has a find pattern but no "value". Add the true value as text or a number.`);
    }
    if (mustIn.length > 0 && finds.length === 0) {
      throw new FactsError(`${where} uses "must_appear_in" but has no "find" pattern to look for.`);
    }
    if (fact.case_sensitive !== undefined && typeof fact.case_sensitive !== "boolean") {
      throw new FactsError(`${where}: "case_sensitive" must be true or false without quotes, not ${JSON.stringify(fact.case_sensitive)}.`);
    }
    const normalize = fact.normalize ?? (typeof fact.value === "number" ? "number" : "text");
    if (!Object.hasOwn(NORMALISERS, normalize)) {
      throw new FactsError(`${where}: "normalize" must be one of ${Object.keys(NORMALISERS).join(", ")}.`);
    }
    return {
      name: fact.name,
      value: fact.value === undefined ? "" : String(fact.value),
      normalize,
      finds: finds.map((s) => ({ source: s, re: compile(s, fact, "find") })),
      nevers: nevers.map((s) => ({ source: s, re: compile(s, fact, "never") })),
      mustAppearIn: mustIn,
    };
  });
  return {
    label,
    files: list(raw.files, label, "files").length ? list(raw.files, label, "files") : DEFAULT_FILES,
    ignore: list(raw.ignore, label, "ignore"),
    urls,
    facts,
  };
}

export function loadConfig(configPath) {
  const path = resolve(configPath);
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    throw new FactsError(`Cannot read ${configPath}. Run "facts init" to create one, or pass --config with the right path.`);
  }
  return { ...parseConfig(text, path), configPath: path, baseDir: dirname(path) };
}

export const EXAMPLE = `// facts.json: write each true fact once. "facts check" finds every place that says something else.
// Comments like this one are allowed. Run: facts check
{
  // Which local files to read (globs, relative to this file). Default: every .md, .html and .txt file.
  "files": ["**/*.md", "**/*.html", "**/*.txt"],
  "ignore": ["node_modules/**", "drafts/**"],

  // Pages to fetch and read as well. Leave the list empty to stay offline.
  "urls": [],

  "facts": [
    {
      "name": "starting-price",
      "value": "25",
      // "number" ignores thousands commas and trailing zeros, so $1,250.00 equals 1250.
      "normalize": "number",
      // One capture group (the parentheses) holds the part that must equal the value.
      "find": "(?:start|starting|from) (?:at )?\\\\$(\\\\d(?:[\\\\d,]*\\\\d)?(?:\\\\.\\\\d+)?[a-z]*)",
      // Wording that must not appear anywhere:
      "never": ["old product name"]
      // To demand that a file states this fact, add: "must_appear_in": ["README.md"]
    },
    {
      "name": "support-phone",
      "value": "555 010 0134",
      // "digits" ignores spaces, dashes and brackets, so any way of writing the number counts.
      "normalize": "digits",
      "find": "(?:call|phone)[^\\\\d\\\\n]{0,25}(?:\\\\+?1[\\\\s.-]+)?(\\\\(?\\\\d{3}\\\\)?[\\\\s.-]*\\\\d{3}[\\\\s.-]*\\\\d{4})"
    }
  ]
}
`;
