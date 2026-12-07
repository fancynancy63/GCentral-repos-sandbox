# LabVIEW Repos page (local addition)

Adds a **LabVIEW Repos** section at `/labview-repos/` (menu: Hub → LabVIEW Repos) listing public GitHub
repositories that contain LabVIEW code. Local only — nothing here has been pushed to GitHub.

## Files
| File | Purpose |
|---|---|
| `scripts/fetch-labview-repos.py` | Queries the GitHub REST search API, merges/dedupes, writes the data file. Python 3 stdlib only. |
| `data/labview_repos.json` | Hugo data file (`.Site.Data.labview_repos`) the page is built from. |
| `content/labview-repos/_index.md` | Section page text. |
| `layouts/labview-repos/list.html` | Template: server-rendered table (works without JS) + vanilla-JS filters and sorting. |
| `config/_default/menus.en.toml` | Added "LabVIEW Repos" under the Hub menu. |
| `.github/workflows/refresh-labview-repos.yml` | Optional scheduled refresh (not pushed). |

## Queries
| id | Endpoint | Query | Token needed |
|---|---|---|---|
| `repo-search` | `GET /search/repositories` | `LabVIEW` (sorted by stars) | No (works anonymously, lower rate limit) |
| `ext-vi` | `GET /search/code` | `extension:vi` | **Yes** |
| `ext-lvproj` | `GET /search/code` | `extension:lvproj` | **Yes** |

Code-search hits only carry partial repo info, so the script calls `GET /repos/{owner}/{repo}` for each unique
repo to get description, language, stars and dates. Each repo records the query ids that matched it ("Matched by").

## GitHub token
1. GitHub → Settings → Developer settings → Personal access tokens.
2. **Fine-grained**: Repository access "Public repositories (read-only)", no extra permissions. **Classic**: no scopes ticked.
3. `export GITHUB_TOKEN=github_pat_...` (sent as `Authorization: Bearer`). Never commit it.

Without `GITHUB_TOKEN`, only `repo-search` runs; `ext-vi`/`ext-lvproj` are skipped with a message and shown as
"skipped" on the page. No data is invented.

## Run locally
```bash
export GITHUB_TOKEN=...                      # optional
python3 scripts/fetch-labview-repos.py       # ~2 min anonymous; longer with code search (10 req/min)
hugo server --bind 0.0.0.0 --port 1313 --baseURL http://localhost:1313/
# open http://localhost:1313/labview-repos/
```
Options: `--max-results N` (per query, default/maximum 1000), `--max-repo-details N` (default 1500).

## Limits and caps
- GitHub search returns at most **1,000 results per query** (10 pages × 100). `LabVIEW` matches ~9,500 repos,
  so the page keeps the top 1,000 by stars; the page shows the cap note.
- Search rate limits: 10 req/min anonymous, 30 req/min authenticated, **10 req/min for code search**. The script
  paces requests and sleeps on 403/429 using `Retry-After` / `X-RateLimit-Reset`.
- Repo detail lookups use the core limit (60/hr anonymous, 5,000/hr with a token).
- GitHub code search only indexes text files under ~384 KB on default branches. LabVIEW `.vi` files are binary, so
  `extension:vi` will likely miss most real VIs; `.lvproj` (XML) is indexed and is the more reliable signal.
  A useful extra query would be `language:LabVIEW` on `/search/repositories` (not enabled, to stick to the 3 asked for).
- Code search results can be non-deterministic and `incomplete_results` may be true; the script records that.

## Hugo version note
`.hugo-version` and `hugo-pages.yml` pin **0.119.0**, while live gcentral.org reports generator **Hugo 0.120.4**.
Both build this site cleanly; the local server runs 0.120.4 extended.
