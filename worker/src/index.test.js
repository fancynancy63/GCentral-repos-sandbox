import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./index.js";
import {
  MAX_BODY_BYTES,
  MAX_Q_CHARS,
  ALLOWED_ORIGINS,
  handleRequest,
  normalizeEvent,
  sanitizeQ,
  toDataPoint,
} from "./lib.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const source =
  readFileSync(path.join(here, "index.js"), "utf8") +
  "\n" +
  readFileSync(path.join(here, "lib.js"), "utf8");

function mockEnv(points) {
  return {
    REPOS_SEARCH: {
      writeDataPoint(pt) {
        points.push(pt);
      },
    },
  };
}

function req(method, { origin, body, contentType, contentLength, url } = {}) {
  const headers = {};
  if (origin) headers.Origin = origin;
  if (contentType) headers["Content-Type"] = contentType;
  if (contentLength !== undefined) headers["Content-Length"] = String(contentLength);
  const init = { method, headers };
  if (body !== undefined) init.body = body;
  return new Request(url || "https://gcentral.org/api/repos-event", init);
}

test("source never reads client IP headers or sets cookies", () => {
  const readsHeader = /headers\.get\s*\(\s*['"][^'"]+['"]/gi;
  const accessed = [...source.matchAll(readsHeader)].map((m) => m[0]);
  for (const call of accessed) {
    assert.equal(/connecting-ip|forwarded-for|x-real-ip|true-client-ip/i.test(call), false, call);
  }
  assert.equal(/headers\.set\s*\(\s*['"]Set-Cookie['"]/i.test(source), false);
});

test("sanitizeQ lowercases, trims, and truncates", () => {
  assert.equal(sanitizeQ("  LabVIEW DAQ  "), "labview daq");
  assert.equal(sanitizeQ("A".repeat(MAX_Q_CHARS + 25)).length, MAX_Q_CHARS);
  assert.equal(sanitizeQ("user@example.com"), "[redacted]");
  assert.equal(sanitizeQ("ghp_notarealtoken"), "[redacted]");
});

test("normalizeEvent and toDataPoint shape", () => {
  const event = normalizeEvent({
    q: "  Actors  ",
    filters: "lang=LabVIEW;match=ext-lvproj;min_stars=2",
    sort: "stars:desc",
    results: 0,
    page: "/labview-repos/",
  });
  assert.deepEqual(event, {
    q: "actors",
    filters: "lang=LabVIEW;match=ext-lvproj;min_stars=2",
    sort: "stars:desc",
    page: "/labview-repos/",
    results: 0,
    zero: 1,
  });
  const point = toDataPoint(event);
  assert.deepEqual(point.blobs, [event.q, event.filters, event.sort, event.page]);
  assert.deepEqual(point.doubles, [0, 1]);
  assert.deepEqual(point.indexes, ["stars:desc"]);
});

test("OPTIONS preflight from an allowed origin returns 204 and CORS", async () => {
  const origin = "http://localhost:1313";
  const res = await handleRequest(req("OPTIONS", { origin }), mockEnv([]));
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), origin);
  assert.equal(res.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS");
  assert.equal(res.headers.get("Set-Cookie"), null);
});

test("OPTIONS from a disallowed origin is 403 without ACAO", async () => {
  const res = await handleRequest(req("OPTIONS", { origin: "https://evil.example" }), mockEnv([]));
  assert.equal(res.status, 403);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), null);
});

test("POST JSON writes a data point and returns 204, no cookies", async () => {
  const points = [];
  const body = JSON.stringify({
    q: "  LabVIEW DAQ  ",
    filters: "lang=LabVIEW;match=;min_stars=0",
    sort: "relevance",
    results: 12,
    page: "/labview-repos/",
  });
  const res = await handleRequest(
    req("POST", {
      origin: "https://test.gcentral.org",
      contentType: "application/json",
      body,
    }),
    mockEnv(points)
  );
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://test.gcentral.org");
  assert.equal(res.headers.get("Set-Cookie"), null);
  assert.equal(points.length, 1);
  assert.equal(points[0].blobs[0], "labview daq");
  assert.equal(points[0].blobs[1], "lang=LabVIEW;match=;min_stars=0");
  assert.equal(points[0].blobs[2], "relevance");
  assert.equal(points[0].blobs[3], "/labview-repos/");
  assert.deepEqual(points[0].doubles, [12, 0]);
  assert.deepEqual(points[0].indexes, ["relevance"]);
});

test("text/plain JSON body is accepted (sendBeacon-friendly)", async () => {
  const points = [];
  const body = JSON.stringify({
    q: "vipm",
    filters: "lang=;match=;min_stars=0",
    sort: "stars:desc",
    results: 3,
    page: "/labview-repos/",
  });
  const res = await handleRequest(
    req("POST", {
      origin: "https://www.gcentral.org",
      contentType: "text/plain",
      body,
    }),
    mockEnv(points)
  );
  assert.equal(res.status, 204);
  assert.equal(points[0].blobs[0], "vipm");
});

test("oversize Content-Length is 413 and does not write", async () => {
  const points = [];
  const res = await handleRequest(
    req("POST", {
      origin: "http://localhost:1313",
      contentType: "application/json",
      contentLength: MAX_BODY_BYTES + 1,
      body: "{}",
    }),
    mockEnv(points)
  );
  assert.equal(res.status, 413);
  assert.equal(points.length, 0);
});

test("invalid JSON is 400", async () => {
  const points = [];
  const res = await handleRequest(
    req("POST", {
      origin: "http://localhost:1313",
      contentType: "application/json",
      body: "not-json",
    }),
    mockEnv(points)
  );
  assert.equal(res.status, 400);
  assert.equal(points.length, 0);
});

test("GET is 405", async () => {
  const res = await handleRequest(req("GET", { origin: "http://localhost:1313" }), mockEnv([]));
  assert.equal(res.status, 405);
});

test("disallowed origin POST is 403 and does not write", async () => {
  const points = [];
  const res = await handleRequest(
    req("POST", {
      origin: "https://evil.example",
      contentType: "application/json",
      body: JSON.stringify({ q: "x", results: 1 }),
    }),
    mockEnv(points)
  );
  assert.equal(res.status, 403);
  assert.equal(points.length, 0);
});

test("missing Analytics Engine binding still returns 204", async () => {
  const res = await handleRequest(
    req("POST", {
      origin: "http://127.0.0.1:1313",
      contentType: "application/json",
      body: JSON.stringify({ q: "teststand", results: 1, page: "/labview-repos/" }),
    }),
    {}
  );
  assert.equal(res.status, 204);
});

test("default export fetch delegates to the handler", async () => {
  const points = [];
  const res = await worker.fetch(
    req("POST", {
      origin: "https://gcentral.org",
      contentType: "application/json",
      body: JSON.stringify({ q: "", filters: "lang=;match=;min_stars=0", sort: "forks:desc", results: 0, page: "/labview-repos/" }),
    }),
    mockEnv(points)
  );
  assert.equal(res.status, 204);
  assert.equal(points[0].doubles[1], 1);
  assert.ok(ALLOWED_ORIGINS.includes("https://gcentral.org"));
});
