-- GCentral LabVIEW Repos search analytics
-- Workers Analytics Engine SQL API queries for dataset: gcentral_repos_search
--
-- Schema written by the Worker (src/index.js):
--   blob1   = q         lowercase, trimmed, max 100 chars; empty when only filter/sort changed
--   blob2   = filters   lang=...;match=...;min_stars=...
--   blob3   = sort      e.g. relevance, stars:desc, name:asc
--   blob4   = page      e.g. /labview-repos/
--   double1 = results   visible row count after the filter
--   double2 = zero      1 if results = 0, else 0
--   index1  = sort      same as blob3, or 'repos_search' if sort was empty
--   timestamp, _sample_interval  (built in; always SUM(_sample_interval) for counts)
--
-- Retention is about 3 months. IPs and cookies are not stored.
-- Replace ACCOUNT_ID and API_TOKEN in the curl example. Never commit a real token.
--
-- Endpoint:
--   POST https://api.cloudflare.com/client/v4/accounts/ACCOUNT_ID/analytics_engine/sql
--   Authorization: Bearer API_TOKEN
--   Content-Type: text/plain  (raw SQL in the body)
--
-- Token needs Account Analytics Read (and typically Account.Account Analytics).

-- ---------------------------------------------------------------------------
-- Curl example (placeholders only)
-- ---------------------------------------------------------------------------
-- curl -sS -X POST "https://api.cloudflare.com/client/v4/accounts/ACCOUNT_ID/analytics_engine/sql" \
--   -H "Authorization: Bearer API_TOKEN" \
--   --data-binary @- <<'SQL'
-- SELECT SUM(_sample_interval) AS events
-- FROM gcentral_repos_search
-- WHERE timestamp > NOW() - INTERVAL '7' DAY
-- SQL

-- ---------------------------------------------------------------------------
-- Sanity count (use this after wrangler tail to verify events landed)
-- ---------------------------------------------------------------------------
SELECT
  SUM(_sample_interval) AS events
FROM gcentral_repos_search
WHERE timestamp > NOW() - INTERVAL '1' DAY;

-- ---------------------------------------------------------------------------
-- Top queries (non-empty q), last 7 days
-- ---------------------------------------------------------------------------
SELECT
  blob1 AS query,
  SUM(_sample_interval) AS events
FROM gcentral_repos_search
WHERE timestamp > NOW() - INTERVAL '7' DAY
  AND blob1 != ''
  AND blob1 != '[redacted]'
GROUP BY query
ORDER BY events DESC
LIMIT 25;

-- ---------------------------------------------------------------------------
-- Top queries (non-empty q), last 90 days
-- ---------------------------------------------------------------------------
SELECT
  blob1 AS query,
  SUM(_sample_interval) AS events
FROM gcentral_repos_search
WHERE timestamp > NOW() - INTERVAL '90' DAY
  AND blob1 != ''
  AND blob1 != '[redacted]'
GROUP BY query
ORDER BY events DESC
LIMIT 50;

-- ---------------------------------------------------------------------------
-- Top filters, last 7 days
-- (combined label: lang=...;match=...;min_stars=... — including the empty/default bucket)
-- ---------------------------------------------------------------------------
SELECT
  blob2 AS filters,
  SUM(_sample_interval) AS events
FROM gcentral_repos_search
WHERE timestamp > NOW() - INTERVAL '7' DAY
GROUP BY filters
ORDER BY events DESC
LIMIT 25;

-- ---------------------------------------------------------------------------
-- Top filters, last 90 days
-- ---------------------------------------------------------------------------
SELECT
  blob2 AS filters,
  SUM(_sample_interval) AS events
FROM gcentral_repos_search
WHERE timestamp > NOW() - INTERVAL '90' DAY
GROUP BY filters
ORDER BY events DESC
LIMIT 50;

-- ---------------------------------------------------------------------------
-- Top sorts, last 7 days
-- ---------------------------------------------------------------------------
SELECT
  blob3 AS sort,
  SUM(_sample_interval) AS events
FROM gcentral_repos_search
WHERE timestamp > NOW() - INTERVAL '7' DAY
GROUP BY sort
ORDER BY events DESC
LIMIT 25;

-- ---------------------------------------------------------------------------
-- Top sorts, last 90 days
-- ---------------------------------------------------------------------------
SELECT
  blob3 AS sort,
  SUM(_sample_interval) AS events
FROM gcentral_repos_search
WHERE timestamp > NOW() - INTERVAL '90' DAY
GROUP BY sort
ORDER BY events DESC
LIMIT 25;

-- ---------------------------------------------------------------------------
-- Zero-result queries (q is not empty and results = 0), last 7 days
-- ---------------------------------------------------------------------------
SELECT
  blob1 AS query,
  blob2 AS filters,
  blob3 AS sort,
  SUM(_sample_interval) AS events
FROM gcentral_repos_search
WHERE timestamp > NOW() - INTERVAL '7' DAY
  AND double2 = 1
  AND blob1 != ''
  AND blob1 != '[redacted]'
GROUP BY query, filters, sort
ORDER BY events DESC
LIMIT 50;

-- ---------------------------------------------------------------------------
-- Zero-result queries, last 90 days
-- ---------------------------------------------------------------------------
SELECT
  blob1 AS query,
  blob2 AS filters,
  blob3 AS sort,
  SUM(_sample_interval) AS events
FROM gcentral_repos_search
WHERE timestamp > NOW() - INTERVAL '90' DAY
  AND double2 = 1
  AND blob1 != ''
  AND blob1 != '[redacted]'
GROUP BY query, filters, sort
ORDER BY events DESC
LIMIT 50;

-- ---------------------------------------------------------------------------
-- Searches per day, last 7 days (event counts, not unique visitors)
-- ---------------------------------------------------------------------------
SELECT
  toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day,
  SUM(_sample_interval) AS events
FROM gcentral_repos_search
WHERE timestamp > NOW() - INTERVAL '7' DAY
GROUP BY day
ORDER BY day;

-- ---------------------------------------------------------------------------
-- Searches per day, last 90 days
-- ---------------------------------------------------------------------------
SELECT
  toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day,
  SUM(_sample_interval) AS events
FROM gcentral_repos_search
WHERE timestamp > NOW() - INTERVAL '90' DAY
GROUP BY day
ORDER BY day;
