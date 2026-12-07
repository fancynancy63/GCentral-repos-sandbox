#!/usr/bin/env python3
"""Fetch GitHub repositories containing LabVIEW code and write data/labview_repos.json.

Queries (GitHub REST search API):
  repo-search  : GET /search/repositories?q=LabVIEW          (works without a token, lower rate limit)
  ext-vi       : GET /search/code?q=extension:vi             (requires GITHUB_TOKEN)
  ext-lvproj   : GET /search/code?q=extension:lvproj         (requires GITHUB_TOKEN)

Results are merged and de-duplicated by repository full_name; each repo records
which queries matched it. Standard library only (no pip installs needed).

Usage:
  export GITHUB_TOKEN=ghp_...        # optional but needed for code search
  python3 scripts/fetch-labview-repos.py [--max-results 1000] [--max-repo-details 1500]
"""
import argparse, json, os, sys, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timezone

API = "https://api.github.com"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "labview_repos.json")
TOKEN = os.environ.get("GITHUB_TOKEN", "").strip()

QUERIES = [
    {"id": "repo-search", "label": "Repo search: LabVIEW", "kind": "repositories", "q": "LabVIEW", "auth": False},
    {"id": "ext-vi", "label": "Code search: extension:vi", "kind": "code", "q": "extension:vi", "auth": True},
    {"id": "ext-lvproj", "label": "Code search: extension:lvproj", "kind": "code", "q": "extension:lvproj", "auth": True},
]


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def request(url, retries=4):
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
               "User-Agent": "gcentral-labview-repos-fetcher"}
    if TOKEN:
        headers["Authorization"] = f"Bearer {TOKEN}"
    for attempt in range(retries + 1):
        req = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r), r.headers
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", "replace")
            remaining = e.headers.get("X-RateLimit-Remaining")
            if e.code in (403, 429) and attempt < retries:
                reset = e.headers.get("X-RateLimit-Reset")
                retry_after = e.headers.get("Retry-After")
                if retry_after:
                    wait = int(retry_after) + 1
                elif remaining == "0" and reset:
                    wait = max(1, int(reset) - int(time.time()) + 2)
                else:
                    wait = 60
                wait = min(wait, 900)
                log(f"  rate limited ({e.code}); sleeping {wait}s")
                time.sleep(wait)
                continue
            if e.code >= 500 and attempt < retries:
                time.sleep(5 * (attempt + 1))
                continue
            raise RuntimeError(f"HTTP {e.code} for {url}: {body[:300]}")
    raise RuntimeError(f"giving up on {url}")


def throttle(headers, kind):
    """Pace search calls: unauth search 10/min, auth repo search 30/min, code search 10/min."""
    remaining = int(headers.get("X-RateLimit-Remaining", "1") or 1)
    reset = int(headers.get("X-RateLimit-Reset", "0") or 0)
    if remaining <= 0 and reset:
        wait = max(1, reset - int(time.time()) + 2)
        log(f"  search quota exhausted; sleeping {wait}s")
        time.sleep(wait)
    else:
        time.sleep(6.5 if (kind == "code" or not TOKEN) else 2.1)


def search(query, max_results):
    per_page = 100
    items, total, incomplete = [], None, False
    pages = (max_results + per_page - 1) // per_page
    for page in range(1, pages + 1):
        params = {"q": query["q"], "per_page": per_page, "page": page}
        if query["kind"] == "repositories":
            params.update({"sort": "stars", "order": "desc"})
        url = f"{API}/search/{query['kind']}?{urllib.parse.urlencode(params)}"
        data, headers = request(url)
        total = data.get("total_count", 0)
        incomplete = incomplete or data.get("incomplete_results", False)
        batch = data.get("items", [])
        items.extend(batch)
        log(f"  [{query['id']}] page {page}: +{len(batch)} (total_count={total})")
        if len(batch) < per_page or len(items) >= min(total, max_results):
            break
        throttle(headers, query["kind"])
    return items[:max_results], total, incomplete


def repo_license(repo):
    """SPDX id, else license key or name. None if GitHub reports no license."""
    lic = repo.get("license")
    if not isinstance(lic, dict):
        return None
    val = lic.get("spdx_id") or lic.get("key") or lic.get("name") or None
    if not val or val == "null":
        return None
    return val


def slim(repo):
    return {
        "full_name": repo["full_name"],
        "html_url": repo.get("html_url"),
        "description": repo.get("description") or "",
        "language": repo.get("language") or "",
        "stars": repo.get("stargazers_count", 0),
        "forks": repo.get("forks_count", 0),
        "created_at": repo.get("created_at"),
        "pushed_at": repo.get("pushed_at"),
        "updated_at": repo.get("updated_at"),
        "archived": bool(repo.get("archived")),
        "fork": bool(repo.get("fork")),
        "license": repo_license(repo),
        "topics": repo.get("topics", []),
        "matched_by": [],
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-results", type=int, default=1000, help="cap per query (GitHub search hard cap is 1000)")
    ap.add_argument("--max-repo-details", type=int, default=1500, help="cap on /repos/{name} lookups for code-search hits")
    args = ap.parse_args()

    repos, query_meta = {}, []
    for q in QUERIES:
        meta = {"id": q["id"], "label": q["label"], "query": q["q"], "endpoint": f"/search/{q['kind']}",
                "status": "ok", "total_count": None, "fetched": 0, "unique_repos": 0, "note": ""}
        if q["auth"] and not TOKEN:
            meta["status"] = "skipped"
            meta["note"] = "GITHUB_TOKEN not set; GitHub code search requires authentication."
            log(f"SKIP {q['id']}: {meta['note']}")
            query_meta.append(meta)
            continue
        log(f"RUN  {q['id']}: {q['q']} ({'token' if TOKEN else 'no token'})")
        try:
            items, total, incomplete = search(q, args.max_results)
        except RuntimeError as e:
            meta["status"] = "error"
            meta["note"] = str(e)[:300]
            log(f"  ERROR: {e}")
            query_meta.append(meta)
            continue
        meta.update(total_count=total, fetched=len(items))
        if incomplete:
            meta["note"] = "GitHub reported incomplete_results (search timed out server-side)."
        if total and total > len(items):
            meta["note"] = (meta["note"] + f" Capped at {len(items)} of {total} results.").strip()
        names = set()
        for it in items:
            repo = it if q["kind"] == "repositories" else it["repository"]
            name = repo["full_name"]
            names.add(name)
            if name not in repos:
                # code-search repository objects lack stars/language/dates; filled in below
                repos[name] = slim(repo) if q["kind"] == "repositories" else {**slim(repo), "_needs_details": True}
            if q["id"] not in repos[name]["matched_by"]:
                repos[name]["matched_by"].append(q["id"])
        meta["unique_repos"] = len(names)
        query_meta.append(meta)

    need = [n for n, r in repos.items() if r.get("_needs_details") or not r.get("created_at")]
    if need:
        log(f"Fetching details for {min(len(need), args.max_repo_details)} of {len(need)} repos missing full metadata")
    for i, name in enumerate(need):
        if i >= args.max_repo_details:
            log(f"  detail cap reached; {len(need) - i} repos keep partial data")
            break
        try:
            data, headers = request(f"{API}/repos/{urllib.parse.quote(name)}")
            matched = repos[name]["matched_by"]
            repos[name] = {**slim(data), "matched_by": matched}
            remaining = int(headers.get("X-RateLimit-Remaining", "100") or 100)
            if remaining < 20:
                reset = int(headers.get("X-RateLimit-Reset", "0") or 0)
                wait = max(1, reset - int(time.time()) + 2) if reset else 30
                log(f"  core rate limit low ({remaining} left); sleeping {wait}s")
                time.sleep(wait)
            elif i % 50 == 49:
                log(f"  details {i+1}/{min(len(need), args.max_repo_details)}")
        except RuntimeError as e:
            log(f"  detail lookup failed for {name}: {e}")
    for r in repos.values():
        r.pop("_needs_details", None)

    missing_created = sum(1 for r in repos.values() if not r.get("created_at"))
    if missing_created:
        log(f"WARNING: {missing_created} repos still missing created_at")

    out = sorted(repos.values(), key=lambda r: (-r["stars"], r["full_name"].lower()))
    languages = sorted({r["language"] for r in out if r["language"]}, key=str.lower)
    payload = {
        "fetched_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "token_used": bool(TOKEN),
        "queries": query_meta,
        "total": len(out),
        "languages": languages,
        "repos": out,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(payload, f, indent=1)
    log(f"Wrote {len(out)} repos to {OUT}")
    for m in query_meta:
        log(f"  {m['id']:12} {m['status']:8} total_count={m['total_count']} fetched={m['fetched']} unique={m['unique_repos']} {m['note']}")


if __name__ == "__main__":
    main()
