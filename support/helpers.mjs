import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { parseConfig } from "../src/config.mjs";
import { runCheck } from "../src/check.mjs";

// Builds a throwaway folder from { "path": "contents" } and returns its path.
export function makeSite(files) {
  const dir = mkdtempSync(join(tmpdir(), "facts-test-"));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

// Writes facts.json (an object or text) into a fresh folder with the given files, then runs the check.
export async function check(config, files, options) {
  const dir = makeSite({ ...files, "facts.json": typeof config === "string" ? config : JSON.stringify(config) });
  const path = join(dir, "facts.json");
  const parsed = { ...parseConfig(typeof config === "string" ? config : JSON.stringify(config), path), configPath: path, baseDir: dir };
  return { dir, config: parsed, result: await runCheck(parsed, options) };
}

export const price = { name: "price", value: "25", find: "from \\$(\\d+)" };
