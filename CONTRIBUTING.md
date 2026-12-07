# Contributing to the GCentral Repos sandbox

This repository is a **board-preview sandbox**, not the live GCentral website. Please do not open pull requests against `gcentral/Website` from this work until the board has approved a change and someone copies the approved files over deliberately.

## How to comment

- Open a **GitHub issue** for feedback, questions, or bugs on the LabVIEW Repos page preview.
- Open a **pull request** if you are proposing a change to this sandbox. Keep discussion on the PR so the team can follow it in one place.

## A few guidelines

- Do not commit secrets, tokens, `.env` files, or a filled-in `reposAnalyticsEndpoint` that points at a private worker with credentials.
- Do not add GitHub Actions that deploy to gcentral.org or push to `gcentral/Website`.
- If you change the Repos page, include a short note (and a screenshot if the UI changed) in the PR.
