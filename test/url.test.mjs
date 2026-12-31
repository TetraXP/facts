import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { check, price } from "../support/helpers.mjs";

let server, base;
const seen = [];
before(async () => {
  server = createServer((req, res) => {
    seen.push(req.headers["user-agent"]);
    if (req.url === "/good") { res.setHeader("content-type", "text/html; charset=utf-8"); res.end("<html><body><script>from $1</script><p>Prints from $25.</p></body></html>"); }
    else if (req.url === "/stale") { res.setHeader("content-type", "text/html"); res.end("<html><body>\n\n<p>Prints from <b>$20</b>.</p></body></html>"); }
    else if (req.url === "/old") { res.statusCode = 301; res.setHeader("location", "/stale"); res.end(); }
    else if (req.url === "/gone") { res.statusCode = 404; res.end("no"); }
    else if (req.url === "/image") { res.setHeader("content-type", "image/png"); res.end("x"); }
    else if (req.url === "/plain") { res.setHeader("content-type", "text/plain"); res.end("from $25"); }
    else if (req.url === "/hang") { /* never answers */ }
    else res.end("");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections?.(); server.close(); });

const local = { "a.md": "from $25" };

test("a listed page that agrees passes, and html is reduced to visible text", async () => {
  const { result } = await check({ urls: [`${base}/good`, `${base}/plain`], facts: [price] }, local);
  assert.equal(result.ok, true);
  assert.equal(result.summary.agree, 3);
});

test("a stale page is reported with its address and line, through a redirect", async () => {
  const { result } = await check({ urls: [`${base}/old`], facts: [price] }, local);
  assert.equal(result.problems.length, 1);
  assert.deepEqual([result.problems[0].source, result.problems[0].line, result.problems[0].found], [`${base}/old`, 3, "20"]);
});

test("HTTP errors and non-text responses are reported as unreadable", async () => {
  const { result } = await check({ urls: [`${base}/gone`, `${base}/image`], facts: [price] }, local);
  assert.equal(result.ok, false);
  assert.deepEqual(result.problems.map((p) => p.type), ["unreadable", "unreadable"]);
  assert.match(result.problems[0].message, /could not be read: the server answered 404/);
  assert.match(result.problems[1].message, /not a text page \(image\/png\)/);
});

test("a server that never answers times out instead of hanging", async () => {
  const { result } = await check({ urls: [`${base}/hang`], facts: [price] }, local, { timeoutMs: 300 });
  assert.match(result.problems[0].message, /no answer within 0\.3 seconds/);
});

test("a closed port is reported, not thrown", async () => {
  const { result } = await check({ urls: ["http://127.0.0.1:9/x"], facts: [price] }, local, { timeoutMs: 2000 });
  assert.equal(result.problems[0].type, "unreadable");
});

test("requests carry a clear generic user agent", async () => {
  seen.length = 0;
  await check({ urls: [`${base}/good`], facts: [price] }, local);
  assert.match(seen[0], /^facts-check\/\d/);
});

test("offline skips every url without touching the network", async () => {
  seen.length = 0;
  const { result } = await check({ urls: [`${base}/stale`], facts: [price] }, local, { offline: true });
  assert.equal(result.ok, true);
  assert.equal(seen.length, 0);
});

test("with no urls listed nothing is fetched", async () => {
  seen.length = 0;
  await check({ facts: [price] }, local);
  assert.equal(seen.length, 0);
});

test("fetches each page once, with at most three requests in flight", async () => {
  const urls = Array.from({ length: 9 }, (_, i) => `https://example.com/p${i}`);
  let live = 0, peak = 0;
  const requested = [];
  const fetchImpl = async (url) => {
    requested.push(url);
    peak = Math.max(peak, ++live);
    await new Promise(resolve => setImmediate(resolve));
    live--;
    return new Response("from $25");
  };
  const { result } = await check({ urls: [...urls, urls[0]], facts: [price] }, {}, { fetchImpl });
  assert.equal(peak, 3);
  assert.deepEqual(requested, urls);
  assert.equal(result.summary.agree, urls.length);
});

test("only an undeclared Windows-1252 page warns about fallback decoding", async () => {
  const urls = ["https://example.com/declared", "https://example.com/unknown"];
  const fetchImpl = async (url) => new Response(Buffer.from("<p>from £20</p>", "latin1"), {
    headers: { "content-type": url === urls[0] ? "text/html; charset=ISO-8859-1" : "text/html" },
  });
  const fact = { ...price, find: "from £(\\d+)" };
  const { result } = await check({ urls, facts: [fact] }, {}, { fetchImpl });
  assert.deepEqual(result.problems.map(p => [p.source, p.found]), urls.map(url => [url, "20"]));
  assert.deepEqual(result.warnings.map(w => w.source), [urls[1]]);
  assert.match(result.warnings[0].message, /is not valid UTF-8/);
});

test("must_appear_in can name a listed url", async () => {
  const { result } = await check({ urls: [`${base}/stale`], facts: [{ ...price, must_appear_in: [`${base}/stale`] }] }, local);
  assert.deepEqual(result.problems.map((p) => p.type), ["different"]);
});

test("offline mode skips required URLs regardless of scheme case", async () => {
  const url = "HTTPS://example.com/prices";
  const fact = { ...price, must_appear_in: [url] };
  const { result } = await check({ urls: [url], facts: [fact] }, local, { offline: true });
  assert.deepEqual(result.problems, []);
});

test("a 204 response is an empty page, so a required statement is missing", async () => {
  const url = "https://example.com/prices";
  const fact = { ...price, must_appear_in: [url] };
  const fetchImpl = async () => new Response(null, { status: 204 });
  const { result } = await check({ urls: [url], facts: [fact] }, local, { fetchImpl });
  assert.deepEqual(result.problems.map((p) => p.type), ["missing"]);
});

test("rejected HTTP responses release the body without consuming it", async () => {
  for (const [status, type] of [[404, "text/plain"], [200, "image/png"]]) {
    let cancelled = false;
    const body = new ReadableStream({ cancel() { cancelled = true; } });
    const fetchImpl = async () => new Response(body, { status, headers: { "content-type": type } });
    const { result } = await check({ urls: ["https://example.com/"], facts: [price] }, local, { fetchImpl });
    assert.equal(result.summary.unreadable, 1);
    assert.equal(cancelled, true);
  }
});

test("oversized pages release the reader even when cancellation fails or stalls", { timeout: 2000 }, async () => {
  for (const mode of ["reject", "stall"]) {
    let cancelled = false;
    const body = new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(5_000_001)); },
      cancel() {
        cancelled = true;
        if (mode === "reject") throw new Error("cancel failed");
        return new Promise(() => {});
      },
    });
    const fetchImpl = async () => new Response(body);
    const { result } = await check({ urls: ["https://example.com/"], facts: [price] }, {}, { fetchImpl });
    assert.match(result.problems[0].message, /the page is larger than 5 MB/);
    assert.equal(cancelled, true);
    assert.equal(body.locked, false);
  }
});

test("text/markdown pages use the same formatting rules as Markdown files", async () => {
  const fetchImpl = async () => new Response("Prints from **$20**.", {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
  const { result } = await check({ urls: ["https://example.com/guide"], facts: [price] }, local, { fetchImpl });
  assert.deepEqual(result.problems.map(p => p.found), ["20"]);
});
