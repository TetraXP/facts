// Finding local files (a tiny glob) and fetching listed pages politely.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { FactsError } from "./config.mjs";
import { htmlToText, markdownToText, templateToText, looksLikeHtml, stripControls } from "./text.mjs";

const MAX_BYTES = 5_000_000;
export const USER_AGENT = "facts-check/1.0 (consistency checker; reads only pages its owner listed)";

export function globToRegExp(glob) {
  let g = glob.replace(/\\/g, "/").replace(/^\.\//, "");
  let out = "";
  let depth = 0;
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*" && g[i + 1] === "*") {
      if (g[i + 2] === "/") { out += "(?:.*/)?"; i += 2; }
      else { out += ".*"; i += 1; }
    } else if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else if (c === "{") { out += "(?:"; depth++; }
    else if (c === "}" && depth > 0) { out += ")"; depth--; }
    else if (c === "," && depth > 0) out += "|";
    else out += c.replace(/[.+^$()|[\]\\{}]/g, "\\$&");
  }
  if (depth > 0) throw new FactsError(`The file pattern "${glob}" has a "{" with no closing "}". Fix it in the facts file.`);
  try {
    return new RegExp("^" + out + "$");
  } catch {
    throw new FactsError(`The file pattern "${glob}" is not a valid file pattern. Fix it in the facts file.`);
  }
}

// "drafts", "drafts/" and "/drafts/**" all mean the same folder. A bare name may also be a single file.
export function ignoreGlobs(list) {
  const out = [];
  for (const entry of list) {
    const g = entry.replace(/\\/g, "/").replace(/^(?:\.?\/)+/, "");
    if (g.endsWith("/")) out.push(g + "**");
    else out.push(g, g + "/**");
  }
  return out;
}

// Text from bytes: UTF-8 if it is valid, else the declared charset, else Windows-1252 (with a flag so the caller can warn).
export function decodeBytes(buf, charset) {
  if (charset && !/^utf-?8$/i.test(charset)) {
    try { return { text: new TextDecoder(charset).decode(buf) }; } catch { /* unknown name: fall through */ }
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(buf) };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(buf), fallback: true };
  }
}

const FALLBACK = (id) => `${id} is not valid UTF-8, so it was read as Windows-1252 (Latin-1) text.`;

function reduce(id, text, kind) {
  const reduced = kind === "template" ? templateToText(text) : kind === "html" ? htmlToText(text) : kind === "md" ? markdownToText(text) : text;
  return stripControls(reduced);
}

// Every file under baseDir as a posix path, skipping .git and node_modules and not following links.
export function walk(baseDir) {
  const found = [];
  const visit = (dir) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name === ".git" || e.name === "node_modules") continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) visit(full);
      else if (e.isFile()) found.push(relative(baseDir, full).split(sep).join("/"));
    }
  };
  visit(baseDir);
  return found.sort();
}

export function expand(globs, allFiles) {
  const res = globs.map(globToRegExp);
  return allFiles.filter((f) => res.some((re) => re.test(f)));
}

// Returns { id, text } (maybe with a warning), { id, skipped } for files too big or not text, or { id, error }.
export function readLocal(baseDir, rel) {
  const full = join(baseDir, rel);
  try {
    if (statSync(full).size > MAX_BYTES) return { id: rel, skipped: "it is larger than 5 MB" };
    const buf = readFileSync(full);
    if (buf.subarray(0, 8000).includes(0)) return { id: rel, skipped: "it is not a text file" };
    const { text, fallback } = decodeBytes(buf);
    const kind = /\.(liquid|njk|twig|jinja2?|j2)$/i.test(rel) ? "template"
      : /\.html?$|\.xhtml$/i.test(rel) || looksLikeHtml(text) ? "html" : /\.(md|markdown)$/i.test(rel) ? "md" : "text";
    return { id: rel, text: reduce(rel, text, kind), ...(fallback ? { warning: FALLBACK(rel) } : {}) };
  } catch (err) {
    return { id: rel, error: err.code || err.message };
  }
}

async function fetchOne(url, { fetchImpl, timeoutMs }) {
  try {
    const res = await fetchImpl(url, {
      headers: { "user-agent": USER_AGENT, accept: "text/html,text/plain;q=0.9,*/*;q=0.1" },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { id: url, error: `the server answered ${res.status}` };
    const type = (res.headers.get("content-type") || "").toLowerCase();
    if (type && !/^text\/|html|xml/.test(type)) return { id: url, error: `it is not a text page (${type.split(";")[0]})` };
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) { await reader.cancel(); return { id: url, error: "the page is larger than 5 MB" }; }
      chunks.push(value);
    }
    const charset = /charset\s*=\s*["']?([\w.:-]+)/.exec(type)?.[1];
    const { text: body, fallback } = decodeBytes(Buffer.concat(chunks), charset);
    return { id: url, text: reduce(url, body, /html|xml/.test(type) || looksLikeHtml(body) ? "html" : "text"), ...(fallback ? { warning: FALLBACK(url) } : {}) };
  } catch (err) {
    const timedOut = err?.name === "TimeoutError" || err?.name === "AbortError";
    return { id: url, error: timedOut ? `no answer within ${timeoutMs / 1000} seconds` : `${err?.cause?.code || err?.message || "request failed"}` };
  }
}

// A few at a time, never more than `concurrency` requests in flight.
export async function fetchPages(urls, { fetchImpl = fetch, timeoutMs = 10_000, concurrency = 3 } = {}) {
  const unique = [...new Set(urls)];
  const results = new Array(unique.length);
  let next = 0;
  const worker = async () => {
    while (next < unique.length) {
      const i = next++;
      results[i] = await fetchOne(unique[i], { fetchImpl, timeoutMs });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, worker));
  return results;
}
