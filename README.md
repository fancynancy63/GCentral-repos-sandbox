# GCentral LabVIEW Repos sandbox

This is a **board-preview sandbox** for the GCentral LabVIEW Repos page. It is **not the live site**.

The live GCentral website is [gcentral.org](https://www.gcentral.org/), and its source of record is the [`gcentral/Website`](https://github.com/gcentral/Website) repository (default branch `master`). Nothing in this sandbox is deployed there. Use this repo to review the Repos page upgrades and comment in issues and pull requests.

The sandbox is a copy of the live Hugo + [Blowfish](https://github.com/nunocoracao/blowfish) site, so the Repos page renders in the same header, navigation, colors, fonts, and footer as gcentral.org, plus the local Repos page work described below.

## How to run it locally

You need [Hugo Extended](https://gohugo.io/installation/) **0.120.4** (or a close 0.12x extended release).

```bash
git clone --recursive https://github.com/fancynancy63/GCentral-repos-sandbox.git
cd GCentral-repos-sandbox
hugo server
```

If you already cloned without `--recursive`:

```bash
git submodule update --init --recursive
hugo server
```

Then open the URL Hugo prints (usually `http://localhost:1313/`) and go to **Hub → LabVIEW Repos**, or open `/labview-repos/` directly.

The analytics endpoint (`reposAnalyticsEndpoint` in `config/_default/params.toml`) is left empty, because the Cloudflare Worker is not deployed. The page will not send search events until that value is set to a Worker URL.

## Repos page features

These are the preview changes on `/labview-repos/`:

- **LabVIEW relevance** is the default sort.
- **Created** sort, using a creation date on every repo.
- **License** filter, with multi-select (any of the licenses you pick).
- **Hide archived** and **Hide forks** toggles, both on by default.
- A page hook that will send search events to the `gcentral-repos-analytics` Worker once `reposAnalyticsEndpoint` is set.

The Worker source lives in `worker/` (no deploy from this machine). See `worker/README.md` and `README-LABVIEW-REPOS.md` for more detail.

## Cloudflare Pages preview

To get a live preview, connect this repository to Cloudflare Pages:

- **Framework preset:** Hugo (or None)
- **Build command:** `hugo --minify -b $CF_PAGES_URL`
- **Build output directory:** `public`
- **Environment variables:**
  - `HUGO_VERSION=0.120.4`
  - `HUGO_EXTENDED=true` (extended edition)
- **Submodules:** enable Git submodules so `themes/blowfish` is checked out during the build (Pages: *Builds* → *Build configuration*, or set `HUGO_THEME` is unnecessary because `config` already sets `theme = "blowfish"`; the submodule itself must be initialized).

In the Cloudflare Pages UI, turn on submodule checkout if it is not on by default. Equivalent in a Pages build: the clone must be recursive so `themes/blowfish` is present at the pinned commit.

After the first preview deploy, share the `*.pages.dev` URL with the board. Do not point a gcentral.org DNS record at this project.

## GitHub Actions

The live site's GitHub Actions workflows were left out of this sandbox. They are not needed for the board preview, and this repo should not deploy to gcentral.org or GitHub Pages as if it were the production site.

## Theme and look

Blowfish is a Git submodule at `themes/blowfish`, pointing at the public [`nunocoracao/blowfish`](https://github.com/nunocoracao/blowfish) repo, pinned to the same commit the live site uses (`9d440a8856e962be16221125d11a1f9db2035e14`, v2.56.0). Color scheme, appearance, header, footer, menus (plus a LabVIEW Repos item), custom CSS, Mulish font, logos, favicons, and layout overrides match `gcentral/Website`.

Firebase view/like credentials were removed from this public sandbox, so view and like counts will not appear. Everything else about the chrome of the site is unchanged.

## Commenting

Please leave feedback in GitHub issues and pull requests. See [CONTRIBUTING.md](CONTRIBUTING.md).
