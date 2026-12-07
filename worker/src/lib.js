/**
 * GCentral LabVIEW Repos search-analytics ingest Worker.
 *
 * Accepts POST JSON { q, filters, sort, results, page }, writes one
 * Analytics Engine data point, and returns 204.
 *
 * Privacy rules (do not relax these):
 * - Never read, log, or store CF-Connecting-IP, X-Forwarded-For, or any IP.
 * - Never set cookies.
 * - Truncate and lowercase q; redact obvious emails / token prefixes.
 * - Allowlisted origins only.
 *
 * Analytics Engine is a no-op under `wrangler dev --local`; the handler
 * still validates and returns 204.
 */

export const MAX_BODY_BYTES = 4096;
export const MAX_Q_CHARS = 100;
export const MAX_FILTERS_CHARS = 200;
export const MAX_SORT_CHARS = 64;
export const MAX_PAGE_CHARS = 100;

export const ALLOWED_ORIGINS = Object.freeze([
  "https://gcentral.org",
  "https://www.gcentral.org",
  "https://test.gcentral.org",
  "http://localhost:1313",
  "http://127.0.0.1:1313",
]);

const ALLOWED_ORIGIN_SET = new Set(ALLOWED_ORIGINS);

export function isOriginAllowed(origin) {
  return Boolean(origin) && ALLOWED_ORIGIN_SET.has(origin);
}

export function corsHeaders(origin) {
  const headers = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (isOriginAllowed(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

export function sanitizeQ(raw) {
  const s = String(raw ?? "").trim().toLowerCase().slice(0, MAX_Q_CHARS);
  if (!s) return "";
  const at = s.indexOf("@");
  if (at >= 0) {
    const domain = s.slice(at + 1);
    if (/\.[a-z]{2,}$/i.test(domain)) return "[redacted]";
  }
  if (/^(ghp_|github_pat_|gho_|ghu_|ghs_|sk-|akia)/i.test(s)) return "[redacted]";
  return s;
}

export function normalizeEvent(input) {
  const q = sanitizeQ(input?.q);
  const filters = String(input?.filters ?? "").trim().slice(0, MAX_FILTERS_CHARS);
  const sort = String(input?.sort ?? "").trim().slice(0, MAX_SORT_CHARS);
  const page = String(input?.page ?? "").trim().slice(0, MAX_PAGE_CHARS);
  const resultsNum = Number(input?.results);
  const results = Number.isFinite(resultsNum) ? Math.max(0, Math.floor(resultsNum)) : 0;
  const zero = results === 0 ? 1 : 0;
  return { q, filters, sort, page, results, zero };
}

export function toDataPoint(event) {
  return {
    blobs: [event.q, event.filters, event.sort, event.page],
    doubles: [event.results, event.zero],
    // Index by sort so "top sorts" and sort-sliced queries are cheap.
    // Empty sort falls back to a constant event type.
    indexes: [event.sort || "repos_search"],
  };
}

function jsonHeaders(origin, extra) {
  return {
    ...corsHeaders(origin),
    ...(extra || {}),
  };
}

export async function handleRequest(request, env) {
  const origin = request.headers.get("Origin") || "";
  const headers = jsonHeaders(origin);

  if (request.method === "OPTIONS") {
    if (origin && !isOriginAllowed(origin)) {
      return new Response(null, { status: 403, headers });
    }
    return new Response(null, { status: 204, headers });
  }

  if (request.method !== "POST") {
    return new Response(null, {
      status: 405,
      headers: { ...headers, Allow: "POST, OPTIONS" },
    });
  }

  if (origin && !isOriginAllowed(origin)) {
    return new Response(null, { status: 403, headers });
  }

  const declared = request.headers.get("Content-Length");
  if (declared && Number(declared) > MAX_BODY_BYTES) {
    return new Response(null, { status: 413, headers });
  }

  let bodyBuf;
  try {
    bodyBuf = await request.arrayBuffer();
  } catch {
    return new Response(null, { status: 400, headers });
  }
  if (bodyBuf.byteLength > MAX_BODY_BYTES) {
    return new Response(null, { status: 413, headers });
  }

  let parsed;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bodyBuf);
    parsed = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400, headers });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return new Response(null, { status: 400, headers });
  }

  const event = normalizeEvent(parsed);
  const point = toDataPoint(event);

  // Write only through the bound Analytics Engine dataset. If the binding is
  // missing (typical under wrangler dev --local), still return 204 so the
  // client path can be tested. Never write request headers or client address.
  if (env && env.REPOS_SEARCH && typeof env.REPOS_SEARCH.writeDataPoint === "function") {
    env.REPOS_SEARCH.writeDataPoint(point);
  }

  return new Response(null, { status: 204, headers });
}
