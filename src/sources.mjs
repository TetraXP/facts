import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { FactsError } from "./config.mjs";
import { htmlToText, markdownToText, templateToText, looksLikeHtml, stripControls } from "./text.mjs";

const MAX_BYTES = 5_000_000;
export const USER_AGENT = "facts-check/1.0 (consistency checker; reads only pages its owner listed)";

export function globToRegExp(glob) {
  const g = glob.replace(/\\/g, "/").replace(/^\.\//, "");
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

// Honor the declared charset first. Warn only on the Windows-1252 fallback.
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

function reduce(text, kind) {
  if (kind === "template") text = templateToText(text);
  else if (kind === "md") text = markdownToText(text);
  else if (kind === "html" || looksLikeHtml(text)) text = htmlToText(text);
  return stripControls(text);
}

// Only a failed directory read needs this check. A recursive glob can cross any number of levels.
function couldMatchBelow(pattern, directory) {
  const parts = pattern.replace(/\\/g, "/").replace(/^\.\//, "").split("/");
  const segments = directory.split("/");
  for (const [i, segment] of segments.entries()) {
    const part = parts[i];
    if (!part) return false;
    if (part.includes("**") || part.includes("{") && !part.includes("}")) return true;
    if (!globToRegExp(part).test(segment)) return false;
  }
  return parts.length > segments.length;
}

export function walk(baseDir, { include = ["**"], ignore = [] } = {}) {
  const found = [];
  const ignored = ignoreGlobs(ignore).map(globToRegExp);
  const visit = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      const name = relative(baseDir, dir).split(sep).join("/");
      if (name && !include.some(pattern => couldMatchBelow(pattern, name))) return;
      throw new FactsError(`Cannot read directory ${name || "."} (${err.code || err.message}).`);
    }
    for (const e of entries) {
      if (e.name === ".git" || e.name === "node_modules") continue;
      const full = join(dir, e.name);
      const name = relative(baseDir, full).split(sep).join("/");
      if (ignored.some(re => re.test(name) || (e.isDirectory() && re.test(name + "/")))) continue;
      if (e.isDirectory()) visit(full);
      else if (e.isFile()) found.push(name);
    }
  };
  visit(baseDir);
  return found.sort();
}

export function expand(globs, allFiles) {
  const res = globs.map(globToRegExp);
  return allFiles.filter((f) => res.some((re) => re.test(f)));
}

export function readLocal(baseDir, rel) {
  const full = join(baseDir, rel);
  try {
    // The file can grow between the size check and the read.
    const buf = statSync(full).size > MAX_BYTES ? null : readFileSync(full);
    if (!buf || buf.byteLength > MAX_BYTES) return { id: rel, skipped: "it is larger than 5 MB" };
    if (buf.subarray(0, 8000).includes(0)) return { id: rel, skipped: "it is not a text file" };
    const { text, fallback } = decodeBytes(buf);
    const kind = /\.(liquid|njk|twig|jinja2?|j2)$/i.test(rel) ? "template"
      : /\.(md|markdown)$/i.test(rel) ? "md"
      : /\.html?$|\.xhtml$/i.test(rel) ? "html" : "text";
    return { id: rel, text: reduce(text, kind), ...(fallback ? { warning: FALLBACK(rel) } : {}) };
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
    const type = (res.headers.get("content-type") || "").toLowerCase();
    const mediaType = type.split(";")[0].trim();
    if (!res.ok || (mediaType && !/^text\/|html|xml/.test(mediaType))) {
      res.body?.cancel().catch(() => {});
      const error = res.ok ? `it is not a text page (${mediaType})` : `the server answered ${res.status}`;
      return { id: url, error };
    }
    if (!res.body) return { id: url, text: "" };
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) {
          reader.cancel().catch(() => {});
          return { id: url, error: "the page is larger than 5 MB" };
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const charset = /charset\s*=\s*["']?([\w.:-]+)/.exec(type)?.[1];
    const { text: body, fallback } = decodeBytes(Buffer.concat(chunks), charset);
    const kind = mediaType === "text/markdown" ? "md" : /html|xml/.test(mediaType) ? "html" : "text";
    return { id: url, text: reduce(body, kind), ...(fallback ? { warning: FALLBACK(url) } : {}) };
  } catch (err) {
    const timedOut = err?.name === "TimeoutError" || err?.name === "AbortError";
    return { id: url, error: timedOut ? `no answer within ${timeoutMs / 1000} seconds` : `${err?.cause?.code || err?.message || "request failed"}` };
  }
}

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
