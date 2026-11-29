#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, FactsError, EXAMPLE } from "../src/config.mjs";
import { runCheck, formatReport } from "../src/check.mjs";

const HELP = `facts: write each true fact once, find every place that says something else.

Usage:
  facts check [--config facts.json] [--json] [--offline] [--strict]
  facts init [path]        write a small example facts.json
  facts --help | --version

check is the default command. Exit code 0: everything agrees. 1: something differs.
2: the tool could not run (see the message).
  --config, -c  path to the facts file (default: facts.json in this folder)
  --json        print the result as JSON
  --offline     do not fetch the "urls" pages
  --strict      treat warnings (a pattern that matched nothing) as failures`;

function parse(argv) {
  const opts = { command: "check", config: "facts.json", json: false, offline: false, strict: false, rest: [] };
  const args = [...argv];
  if (args[0] && !args[0].startsWith("-")) opts.command = args.shift();
  while (args.length) {
    const a = args.shift();
    if (a === "--json") opts.json = true;
    else if (a === "--offline") opts.offline = true;
    else if (a === "--strict") opts.strict = true;
    else if (a === "--help" || a === "-h") opts.command = "help";
    else if (a === "--version" || a === "-v") opts.command = "version";
    else if (a === "--config" || a === "-c") {
      if (!args.length) throw new FactsError("--config needs a path, for example: facts check --config facts.json");
      opts.config = args.shift();
    } else if (a.startsWith("-")) throw new FactsError(`Unknown option ${a}. Run "facts --help" to see the options.`);
    else opts.rest.push(a);
  }
  return opts;
}

async function main(argv) {
  const opts = parse(argv);
  if (opts.command === "help") { console.log(HELP); return 0; }
  if (opts.command === "version") {
    console.log(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version);
    return 0;
  }
  if (opts.command === "init") {
    const target = resolve(opts.rest[0] || "facts.json");
    if (existsSync(target)) throw new FactsError(`${opts.rest[0] || "facts.json"} already exists, so I left it alone. Delete it first or pass another path.`);
    try {
      writeFileSync(target, EXAMPLE);
    } catch (err) {
      const why = err.code === "ENOENT" ? `the folder ${dirname(opts.rest[0])} does not exist, so create it first` : err.code || err.message;
      throw new FactsError(`Cannot write ${opts.rest[0] || "facts.json"} (${why}). Pass another path.`);
    }
    console.log(`Wrote ${opts.rest[0] || "facts.json"}. Edit the example facts, then run: facts check`);
    return 0;
  }
  if (opts.command !== "check") throw new FactsError(`Unknown command "${opts.command}". Use "facts check" or "facts init".`);
  const config = loadConfig(opts.config);
  const result = await runCheck(config, { offline: opts.offline });
  console.log(opts.json ? JSON.stringify(result, null, 2) : formatReport(result, config));
  return result.ok && !(opts.strict && result.warnings.length) ? 0 : 1;
}

// Run only when started directly. Both paths are resolved first, so a symlink to this file still runs.
const real = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (err) => {
      console.error(err instanceof FactsError ? err.message : `facts crashed: ${err?.stack || err}. Please report this.`);
      process.exitCode = 2;
    }
  );
}
