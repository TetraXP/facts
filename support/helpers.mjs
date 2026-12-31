import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { after } from "node:test";
import { parseConfig } from "../src/config.mjs";
import { runCheck } from "../src/check.mjs";

export const bin = fileURLToPath(new URL("../bin/facts.mjs", import.meta.url));
export const run = (cwd, ...args) => spawnSync(process.execPath, [bin, ...args], { cwd, encoding: "utf8" });

export function makeSite(files) {
  const dir = mkdtempSync(join(tmpdir(), "facts-test-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

export async function check(config, files, options) {
  const text = typeof config === "string" ? config : JSON.stringify(config);
  const dir = makeSite({ ...files, "facts.json": text });
  const path = join(dir, "facts.json");
  const parsed = { ...parseConfig(text, path), configPath: path, baseDir: dir };
  return { dir, config: parsed, result: await runCheck(parsed, options) };
}

export const price = { name: "price", value: "25", find: "from \\$(\\d+)" };
