# GCentral Repos search analytics Worker

Local, undeployed Cloudflare Worker that will record settled search, filter, and sort events from the LabVIEW Repos page (`/labview-repos/`) into Workers Analytics Engine.

**This project was built only. It has not been deployed.** There are no Cloudflare credentials on this machine. Do not run `wrangler login` or `wrangler deploy` here. Do not POST to gcentral.org or test.gcentral.org.

Dataset: `gcentral_repos_search`  
Worker name: `gcentral-repos-analytics`  
Intended route (commented in `wrangler.toml`): `gcentral.org/api/repos-event*`

The local Hugo page will not send events until `reposAnalyticsEndpoint` is set in site config. It is empty by default.

## What it stores

Each event is one Analytics Engine data point:

| Field | Contents |
|---|---|
| `blob1` | `q` — lowercase, trimmed, max 100 characters |
| `blob2` | `filters` — `lang=...;match=...;min_stars=...` |
| `blob3` | `sort` — e.g. `relevance`, `stars:desc` |
| `blob4` | `page` — `/labview-repos/` |
| `double1` | visible result count |
| `double2` | `1` if results are zero, else `0` |
| `index1` | sort, or `repos_search` if sort is empty |

No cookies are set. The Worker never reads or stores `CF-Connecting-IP` or other client IPs. Obvious emails and token-like prefixes in `q` are stored as `[redacted]`. Retention is about **three months**. The free Workers Analytics Engine allowance (100,000 writes/day) is enough at current traffic if events stay debounced.

Allowed browser origins: `https://gcentral.org`, `https://www.gcentral.org`, `https://test.gcentral.org`, `http://localhost:1313`, `http://127.0.0.1:1313`.

## Deploy steps (needs Nancy's Cloudflare access)

Run these on a machine where Nancy can sign in to the GCentral Cloudflare account. Do not do this from the agent box.

1. Install Node.js if needed, then from this directory: `npm install`.
2. Sign in, pick the GCentral account:
   - Interactive: `npx wrangler login`
   - Or set `CLOUDFLARE_API_TOKEN` and, if the account is ambiguous, `CLOUDFLARE_ACCOUNT_ID`. The token needs:
     - **Workers Scripts: Edit** (to deploy the Worker)
     - **Account Analytics: Read** (to run the SQL API queries in `queries.sql`)
3. Deploy: `npx wrangler deploy`  
   Confirm the Worker name `gcentral-repos-analytics` and the Analytics Engine dataset binding `REPOS_SEARCH` → `gcentral_repos_search`.
4. Attach a URL, one of:
   - Uncomment the route in `wrangler.toml` (`gcentral.org/api/repos-event*`) and deploy again. Also add a matching route for `www.gcentral.org` and/or `test.gcentral.org` if those hosts should send events.
   - Or use the `workers.dev` URL printed by `wrangler deploy` (for example `https://gcentral-repos-analytics.<subdomain>.workers.dev`) and skip the custom route until the Repos page is live on gcentral.org.
5. Point the site at that URL. In `/workspace/gcentral/site/config/_default/params.toml` set:
   ```toml
   reposAnalyticsEndpoint = "https://gcentral.org/api/repos-event"
   ```
   or the `workers.dev` URL. Leave it `""` (the default) to keep the client disabled. Rebuild and publish the Hugo site after changing this. The Repos page is local-only today, so publishing the page and setting the endpoint are separate follow-ups.
6. Optional but recommended: a Cloudflare WAF / Rate Limiting rule on `POST /api/repos-event*` so abuse is limited at the edge without storing IPs in the dataset.

## Verify events are arriving

1. In one terminal, on the signed-in machine: `npx wrangler tail gcentral-repos-analytics`.
2. Open `/labview-repos/` on an allowed origin with `reposAnalyticsEndpoint` set, type a search, wait about a second, or change a filter or sort. You should see a POST and a 204. The first paint of the page must *not* send an event.
3. Wait a minute or two, then run a count query against the SQL API (placeholders only):

```bash
curl -sS -X POST "https://api.cloudflare.com/client/v4/accounts/ACCOUNT_ID/analytics_engine/sql" \
  -H "Authorization: Bearer API_TOKEN" \
  --data-binary "SELECT SUM(_sample_interval) AS events FROM gcentral_repos_search WHERE timestamp > NOW() - INTERVAL '1' DAY"
```

A non-zero `events` value means data landed. Use the saved queries in `queries.sql` for top queries, top filters, top sorts, zero-result queries, and searches per day (7- and 90-day windows).

There is no visual dashboard yet. The SQL API (or later Grafana) is the dashboard for the board-meeting first look.

## Project layout

- `src/index.js` — Worker entry. Exports only the default `fetch` handler (the workerd runtime rejects other named exports on the entry module).
- `src/lib.js` — validation, CORS, sanitization, and `writeDataPoint` shaping.
- `src/index.test.js` — Node unit tests (`npm test`).
- `wrangler.toml` — Worker name `gcentral-repos-analytics`, dataset `gcentral_repos_search`, custom route commented out.
- `queries.sql` — SQL API queries and a curl example with `ACCOUNT_ID` / `API_TOKEN` placeholders.

## Local development (no account, no deploy)

```bash
cd /workspace/gcentral/repos-analytics-worker
npm install
npm test
npx wrangler dev --local --port 8787
```

Then, in another terminal:

```bash
curl -i -X POST "http://127.0.0.1:8787/api/repos-event" \
  -H "Origin: http://localhost:1313" \
  -H "Content-Type: application/json" \
  --data '{"q":"labview daq","filters":"lang=LabVIEW;match=;min_stars=0","sort":"relevance","results":12,"page":"/labview-repos/"}'
```

Expect `204 No Content` and `Access-Control-Allow-Origin: http://localhost:1313`. Wrangler 4 no longer has an `--offline` flag; `--local` (the default, not `--remote`) is enough and does not deploy. The Analytics Engine binding appears in **local** mode and writes are a no-op or are not queryable via the SQL API, so this only proves the HTTP handler, CORS, and validation. Dataset rows appear only after a real deploy.

The Hugo client is wired in `site/layouts/labview-repos/list.html`. It debounces search typing by 700 ms, sends immediately on filter or sort changes and on search blur, skips the initial page-load `apply()`, and uses `navigator.sendBeacon` or `fetch` with `keepalive`. It does nothing while `reposAnalyticsEndpoint` is empty.

## Pending

- **Deploy** the Worker (needs Nancy's Cloudflare login or API token). Not done, by design.
- **Set `reposAnalyticsEndpoint`** after a URL exists, then rebuild and publish the Hugo site.
- The **Repos page is not live on gcentral.org** yet, so even a deployed Worker will see no production traffic until that page is published.
- Confirm whether the custom route should also cover `www.gcentral.org` and `test.gcentral.org`.
- No visual dashboard — only SQL in `queries.sql`. A nicer UI (Grafana, D1, Umami, or Plausible) can wait until there is real traffic.
- Optional WAF / rate-limit rule on the ingest path.
- Analytics Engine keeps about three months of data; longer retention would need D1 or another store later.
