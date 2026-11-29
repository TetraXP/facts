// The comparison itself: read every source, run every pattern, list what disagrees.
import { FactsError } from "./config.mjs";
import { NORMALISERS, sentenceAround, lineFinder, stripControls } from "./text.mjs";
import { walk, expand, ignoreGlobs, readLocal, fetchPages } from "./sources.mjs";

function* matchesOf(re, text) {
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m[0] === "") re.lastIndex++;
    yield m;
  }
}

export async function runCheck(config, { offline = false, fetchImpl, timeoutMs } = {}) {
  const all = walk(config.baseDir);
  const configRel = config.configPath.slice(config.baseDir.length + 1);
  const skipIgnored = expand(ignoreGlobs(config.ignore), all);
  const candidates = all.filter((f) => f !== configRel && !skipIgnored.includes(f));
  const wanted = new Set(expand(config.files, candidates));

  // must_appear_in files are read even when "files" does not list them.
  const required = new Map(); // fact name -> source ids
  for (const fact of config.facts) {
    const ids = [];
    for (const entry of fact.mustAppearIn) {
      if (/^https?:\/\//i.test(entry)) {
        if (!config.urls.includes(entry)) {
          throw new FactsError(`Fact "${fact.name}": must_appear_in lists ${entry}, which is not in "urls". Add it to "urls" too.`);
        }
        ids.push(entry);
        continue;
      }
      const hits = expand([entry], candidates);
      if (hits.length === 0) {
        throw new FactsError(`Fact "${fact.name}": must_appear_in "${entry}" matches no file. Check the name, or remove it.`);
      }
      hits.forEach((h) => { wanted.add(h); ids.push(h); });
    }
    required.set(fact.name, ids);
  }

  const sources = [];
  const problems = [];
  const warnings = [];
  for (const rel of [...wanted].sort()) {
    const s = readLocal(config.baseDir, rel);
    if (s.skipped) warnings.push({ source: rel, message: `${rel} was skipped because ${s.skipped}.` });
    else if (s.error) problems.push({ type: "unreadable", fact: null, source: rel, line: null, found: null, expected: null, sentence: null, message: `${rel} could not be read: ${s.error}.` });
    else sources.push(s);
  }
  const wantsUrls = config.urls.length > 0 && !offline;
  if (wantsUrls) {
    for (const page of await fetchPages(config.urls, { fetchImpl, timeoutMs })) {
      if (page.error) problems.push({ type: "unreadable", fact: null, source: page.id, line: null, found: null, expected: null, sentence: null, message: `${page.id} could not be read: ${page.error}.` });
      else sources.push(page);
    }
  }
  for (const s of sources) if (s.warning) warnings.push({ source: s.id, message: s.warning });
  if (sources.length === 0 && problems.length === 0 && offline && config.urls.length > 0) {
    throw new FactsError(`There is nothing to check offline: ${config.label} lists only web pages ("urls") and no local file matched. Run it again without --offline.`);
  }
  if (sources.length === 0 && problems.length === 0) {
    throw new FactsError(`No files matched the "files" patterns in ${config.label}, so there is nothing to check. Check the patterns, or run the command from the right folder.`);
  }

  let agree = 0;
  const statementsByFact = new Map();
  for (const fact of config.facts) {
    const want = NORMALISERS[fact.normalize](fact.value);
    let seen = 0;
    const statedIn = new Set();
    for (const src of sources) {
      const lineOf = lineFinder(src.text);
      const counted = new Set(); // where each statement starts, so two patterns never report one statement twice
      for (const { re } of fact.finds) {
        for (const m of matchesOf(re, src.text)) {
          const group = m.slice(1).findIndex((g) => g !== undefined);
          if (group === -1) continue;
          const captured = m[group + 1];
          const at = m.indices[group + 1][0];
          if (counted.has(at)) continue;
          counted.add(at);
          seen++;
          statedIn.add(src.id);
          if (NORMALISERS[fact.normalize](captured) === want) { agree++; continue; }
          problems.push({
            type: "different", fact: fact.name, source: src.id, line: lineOf(m.index),
            found: captured.trim(), expected: fact.value, sentence: sentenceAround(src.text, m.index, m.index + m[0].length),
          });
        }
      }
      const forbidden = new Set();
      for (const { re } of fact.nevers) {
        for (const m of matchesOf(re, src.text)) {
          if (forbidden.has(m.index)) continue;
          forbidden.add(m.index);
          problems.push({
            type: "forbidden", fact: fact.name, source: src.id, line: lineOf(m.index),
            found: m[0].trim(), expected: null, sentence: sentenceAround(src.text, m.index, m.index + m[0].length),
          });
        }
      }
    }
    statementsByFact.set(fact.name, seen);
    for (const id of required.get(fact.name)) {
      if (id.startsWith("http") && !sources.some((s) => s.id === id)) continue; // already reported as unreadable
      if (!statedIn.has(id)) {
        problems.push({ type: "missing", fact: fact.name, source: id, line: null, found: null, expected: fact.value, sentence: null });
      }
    }
    if (fact.finds.length > 0 && seen === 0 && required.get(fact.name).length === 0) {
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
