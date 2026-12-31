import { FactsError } from "./config.mjs";
import { NORMALISERS, sentenceAround, lineFinder, stripControls } from "./text.mjs";
import { walk, expand, readLocal, fetchPages } from "./sources.mjs";

function captures(patterns, text) {
  const byOffset = new Map();
  for (const { re } of patterns) {
    re.lastIndex = 0;
    for (const match of text.matchAll(re)) {
      const group = match.indices.findIndex((range, i) => i > 0 && range !== undefined);
      if (group === -1) continue;
      const [offset] = match.indices[group];
      const value = match[group];
      // A prefix match must not hide a longer value at the same offset.
      const previous = byOffset.get(offset);
      if (!previous || value.length > previous.value.length) {
        byOffset.set(offset, { value, start: match.index, end: match.index + match[0].length });
      }
    }
  }
  return byOffset;
}

function selectFiles(config) {
  const requiredFiles = config.facts.flatMap(f => f.mustAppearIn).filter(id => !/^https?:\/\//i.test(id));
  const candidates = walk(config.baseDir, {
    include: [...config.files, ...requiredFiles],
    ignore: config.ignore,
  }).filter(file => file !== config.label);
  const wanted = new Set(expand(config.files, candidates));

  // must_appear_in files are read even when "files" does not list them.
  const required = new Map();
  for (const fact of config.facts) {
    const ids = new Set();
    for (const entry of fact.mustAppearIn) {
      if (/^https?:\/\//i.test(entry)) {
        if (!config.urls.includes(entry)) {
          throw new FactsError(`Fact "${fact.name}": must_appear_in lists ${entry}, which is not in "urls". Add it to "urls" too.`);
        }
        ids.add(entry);
        continue;
      }
      const hits = expand([entry], candidates);
      if (hits.length === 0) {
        throw new FactsError(`Fact "${fact.name}": must_appear_in "${entry}" matches no file. Check the name, or remove it.`);
      }
      hits.forEach((h) => { wanted.add(h); ids.add(h); });
    }
    required.set(fact.name, ids);
  }

  return { files: [...wanted].sort(), required };
}

async function readSources(config, files, { offline, fetchImpl, timeoutMs }) {
  const sources = [];
  const problems = [];
  const warnings = [];
  function addSource(source) {
    const { id, skipped, error, warning } = source;
    if (skipped) {
      warnings.push({ source: id, message: `${id} was skipped because ${skipped}.` });
    } else if (error) {
      problems.push({
        type: "unreadable", fact: null, source: id, line: null, found: null, expected: null, sentence: null,
        message: `${id} could not be read: ${error}.`,
      });
    } else {
      sources.push({ id, text: source.text, lineOf: lineFinder(source.text) });
      if (warning) warnings.push({ source: id, message: warning });
    }
  }
  for (const rel of files) addSource(readLocal(config.baseDir, rel));
  if (!offline && config.urls.length) {
    const pages = await fetchPages(config.urls, { fetchImpl, timeoutMs });
    pages.forEach(addSource);
  }
  if (sources.length === 0 && problems.length === 0) {
    if (warnings.length) throw new FactsError(`All matching files were skipped. ${warnings[0].message}`);
    if (offline && config.urls.length) {
      throw new FactsError(`There is nothing to check offline: ${config.label} lists only web pages ("urls") and no local file matched. Run it again without --offline.`);
    }
    throw new FactsError(`No files matched the "files" patterns in ${config.label}, so there is nothing to check. Check the patterns, or run the command from the right folder.`);
  }

  return { sources, problems, warnings };
}

export async function runCheck(config, options = {}) {
  const { files, required } = selectFiles(config);
  const { sources, problems, warnings } = await readSources(config, files, options);
  const unavailable = new Set(problems.map(p => p.source));
  if (options.offline) {
    for (const url of config.urls) unavailable.add(url);
  }
  let agree = 0;
  for (const fact of config.facts) {
    const normalize = NORMALISERS[fact.normalize];
    const want = normalize(fact.value);
    const statedIn = new Set();
    for (const src of sources) {
      const values = captures(fact.finds, src.text);
      if (values.size) statedIn.add(src.id);
      for (const [offset, { value, start, end }] of values) {
        if (normalize(value) === want) { agree++; continue; }
        problems.push({
          type: "different", fact: fact.name, source: src.id, line: src.lineOf(offset),
          found: value.trim(), expected: fact.value, sentence: sentenceAround(src.text, start, end),
        });
      }
      const forbidden = new Set();
      for (const { re } of fact.nevers) {
        re.lastIndex = 0;
        for (const m of src.text.matchAll(re)) {
          if (forbidden.has(m.index)) continue;
          forbidden.add(m.index);
          problems.push({
            type: "forbidden", fact: fact.name, source: src.id, line: src.lineOf(m.index),
            found: m[0].trim(), expected: null, sentence: sentenceAround(src.text, m.index, m.index + m[0].length),
          });
        }
      }
    }
    for (const id of required.get(fact.name)) {
      if (unavailable.has(id)) continue;
      if (!statedIn.has(id)) {
        problems.push({ type: "missing", fact: fact.name, source: id, line: null, found: null, expected: fact.value, sentence: null });
      }
    }
    if (fact.finds.length > 0 && statedIn.size === 0 && required.get(fact.name).size === 0) {
      warnings.push({ source: null, message: `Fact "${fact.name}": none of its find patterns matched anything. Either nothing states it, or the pattern no longer fits the wording.` });
    }
  }

  const order = new Map(config.facts.map((f, i) => [f.name, i]));
  problems.sort((a, b) => (order.get(a.fact) ?? 1e9) - (order.get(b.fact) ?? 1e9) || String(a.source).localeCompare(String(b.source)) || (a.line ?? 0) - (b.line ?? 0));
  const count = (t) => problems.filter((p) => p.type === t).length;
  return {
    ok: problems.length === 0,
    summary: {
      facts: config.facts.length, sources: sources.length, agree,
      different: count("different"), forbidden: count("forbidden"), missing: count("missing"), unreadable: count("unreadable"),
      warnings: warnings.length,
    },
    problems,
    warnings,
  };
}

const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const agreeing = (n) => (n === 1 ? "1 statement agrees" : `${n} statements agree`);

export function formatReport(result, config) {
  const s = result.summary;
  const lines = [`facts: ${plural(s.facts, "fact")} checked against ${plural(s.sources, "source")}.`, ""];
  let current;
  for (const p of result.problems) {
    if (p.fact !== current) {
      current = p.fact;
      const fact = config.facts.find((f) => f.name === p.fact);
      if (fact) lines.push(fact.value !== "" ? `${p.fact}  (${config.label} says: "${fact.value}")` : p.fact);
      else lines.push("pages that could not be read");
    }
    const where = p.line ? `${p.source} line ${p.line}` : p.source;
    if (p.type === "different") {
      lines.push(`  ${where} says "${p.found}", but ${config.label} says "${p.expected}".`, `    "${p.sentence}"`);
    } else if (p.type === "forbidden") {
      lines.push(`  ${where} uses wording this fact forbids: "${p.found}".`, `    "${p.sentence}"`);
    } else if (p.type === "missing") {
      lines.push(`  ${where} never states this fact (it should say "${p.expected}").`);
    } else lines.push(`  ${p.message}`);
    lines.push("");
  }
  for (const w of result.warnings) lines.push(`warning: ${w.message}`);
  if (result.warnings.length) lines.push("");
  const bad = result.problems.length;
  if (bad === 0) lines.push(`All clear: ${agreeing(s.agree)} with ${config.label}.${s.warnings ? ` ${plural(s.warnings, "warning")}.` : ""}`);
  else {
    const parts = [["different", s.different], ["forbidden", s.forbidden], ["missing", s.missing], ["unreadable", s.unreadable]]
      .filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`);
    lines.push(`${plural(bad, "problem")} found (${parts.join(", ")}). ${agreeing(s.agree)}. ${plural(s.warnings, "warning")}.`);
  }
  return stripControls(lines.join("\n"));
}
