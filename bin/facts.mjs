#!/usr/bin/env node
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, FactsError, EXAMPLE } from "../src/config.mjs";
import { runCheck, formatReport } from "../src/check.mjs";

const HELP = `facts: check files and web pages against the rules in facts.json.

Usage:
  facts check [--config facts.json] [--json] [--offline] [--strict]
  facts init [path]        write a small example facts.json
  facts --help | --version

check is the default command. Exit code 0: passed. 1: problems found or strict warnings.
2: the tool could not run (see the message).
  --config, -c  path to the facts file (default: facts.json in this folder)
  --json        print the result as JSON
  --offline     do not fetch the "urls" pages
  --strict      fail on any warning`;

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
      if (opts.command === "init") throw new FactsError("Use facts init [path] to choose the output file.");
      if (!args[0] || args[0].startsWith("-")) throw new FactsError("--config needs a path, for example: facts check --config facts.json");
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
    if (opts.rest.length > 1) throw new FactsError("facts init accepts one output path.");
    const path = opts.rest[0] || "facts.json";
    try {
      writeFileSync(path, EXAMPLE, { flag: "wx" });
    } catch (err) {
      if (err.code === "EEXIST") throw new FactsError(`${path} already exists. Pass a different path to facts init.`);
      const why = err.code === "ENOENT" ? `the folder ${dirname(path)} does not exist, so create it first` : err.code || err.message;
      throw new FactsError(`Cannot write ${path} (${why}). Pass another path.`);
    }
    const next = path === "facts.json" ? "facts check" : `facts check --config ${JSON.stringify(path)}`;
    console.log(`Wrote ${path}. Edit the example facts, then run: ${next}`);
    return 0;
  }
  if (opts.command !== "check") throw new FactsError(`Unknown command "${opts.command}". Use "facts check" or "facts init".`);
  if (opts.rest.length) throw new FactsError("Use --config to select a facts file.");
  const config = loadConfig(opts.config);
  const result = await runCheck(config, { offline: opts.offline });
  console.log(opts.json ? JSON.stringify(result, null, 2) : formatReport(result, config));
  return result.ok && !(opts.strict && result.warnings.length) ? 0 : 1;
}

// npm links the command through a symlink, so compare resolved paths.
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
