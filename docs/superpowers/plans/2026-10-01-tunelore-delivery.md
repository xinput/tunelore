# Tunelore Delivery (Plan 3 of 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Tunelore as GHCR images with its own CI, automatic release line starting at `0.1.0`, a compose file, and remove the imported Spotinews copy.

**Architecture:** Three GitHub workflows: `ci.yml` (gate), `release.yml` (auto patch bump after green CI on `main`, modelled on `xinput/almanac`'s `release.yml`), `docker.yml` (amd64 images on `v*` tags and on dispatch). Dockerfiles stay nearly unchanged.

**Tech Stack:** GitHub Actions, docker buildx, GHCR, pnpm, docker compose.

**Spec:** `docs/superpowers/specs/2026-10-01-tunelore-merge-design.md` (section 7)

**Depends on:** Task 1 can run any time (CI only needs `test` scripts from Plan 1 Task 1). Task 4 runs last, after Plans 1 and 2 and the manual acceptance in Plan 2 Task 8.

## Global Constraints

- Images: `ghcr.io/xinput/tunelore-server` (`Dockerfile.server.production`), `ghcr.io/xinput/tunelore-client` (`Dockerfile.client.production`), `linux/amd64` only, tags `vX.Y.Z` and `latest`.
- Versions are never bumped by hand. Only `release.yml` bumps. Upstream tags are never pushed to `origin`.
- `ci.yml` must pass before release and image builds run.
- Compose: `server`, `client`, `mongo:8`; database name `tunelore`.
- Pushing workflow files needs a token with `workflow` scope.
- Commits: `git -c user.name=xinput -c user.email=xinput@proton.me commit …`.

## Decisions this plan adds to the spec

1. The version lives in the root `package.json` (spec) **and** is mirrored into `apps/server/package.json` and `apps/client/package.json`, because the server's `/version` route reads `apps/server/package.json`. `release.yml` bumps all three in one commit. Task 2 sets all three to `0.1.0` once — this is the initial version line, not a bump.
2. Upstream's update check (`apps/server/src/tools/apis/githubApi.ts`) compares against `yooooomi/your_spotify` releases. With Tunelore at `0.1.0` it would always report "update available". Task 2 points it at `xinput/tunelore` (private: the API answers 404, `lastVersion()` returns nothing, no update badge) and the sidebar release link at `https://github.com/xinput/tunelore/releases`. **This edits two upstream files outside the spec's hook-in list — confirm before executing Task 2.**
3. Every green push to `main` releases, including docs-only commits (same as Almanac).

## Review Focus

1. **Tag pushed by `GITHUB_TOKEN` does not trigger `docker.yml`**: `release.yml` must dispatch `docker.yml` explicitly at the new tag (`gh workflow run docker.yml --ref vX.Y.Z`). Verified in Task 3 Step 4.
2. **`main` moved while CI ran**: bump push must fail rather than release a commit CI did not test (checkout `workflow_run.head_sha`, plain `git push origin HEAD:main`). Task 3.
3. **Bot bump commit re-triggers the chain**: guard on author email `41898282+github-actions[bot]@users.noreply.github.com`. Task 3.
4. **`mongodb-memory-server` binary download in CI**: cache `~/.cache/mongodb-binaries` so CI does not fail on a slow mirror. Task 1.
5. **Server image boots without the new optional env vars** (`TICKETMASTER_API_KEY`, `JAMBASE_API_KEY`, `RELEASE_CRON`, `EVENTS_DEFAULT_RADIUS_KM` unset): container starts, logs no error for them. Task 4 Step 2.

---

### Task 1: CI workflow, remove upstream workflows

**Files:**
- Delete: `.github/workflows/nightly.yml`, `.github/workflows/release.yml` (upstream versions)
- Create: `.github/workflows/ci.yml`

`ci.yml` (`name: CI`): on `push` (all branches) and `pull_request`. One job on `ubuntu-latest`: checkout, `pnpm/action-setup` (version from `packageManager` if set, else latest 10), `actions/setup-node` with `node-version: 25` and pnpm cache, `pnpm install --frozen-lockfile`, cache `~/.cache/mongodb-binaries` keyed on `pnpm-lock.yaml`, then:

```bash
pnpm --filter @your_spotify/server typecheck
pnpm --filter @your_spotify/client typecheck
pnpm --filter @your_spotify/server lint
pnpm --filter @your_spotify/client lint
pnpm --filter @your_spotify/server test
```

- [ ] **Step 1: Write `ci.yml`; delete the two upstream workflows.**
- [ ] **Step 2: Validate locally** — `npx --yes action-validator .github/workflows/ci.yml` (or `actionlint` if installed). Expected: no errors. Run the five commands above locally; all exit 0.
- [ ] **Step 3: Commit** — `git commit -m "ci: add Tunelore CI and drop upstream image workflows"`
- [ ] **Step 4: Push the branch and check the run** — `gh run watch` on the CI run. Expected: green.

---

### Task 2: Version line and update check

**Files:**
- Modify: `package.json` (root): `"name": "@tunelore/root"`, `"version": "0.1.0"`, `"repository": "git@github.com:xinput/tunelore.git"`
- Modify: `apps/server/package.json`, `apps/client/package.json`: `"version": "0.1.0"` (package names stay `@your_spotify/*` so upstream merges and filters keep working)
- Modify (needs confirmation, decision 2): `apps/server/src/tools/apis/githubApi.ts` (repo path), `apps/client/src/components/Layout/Sider/Sider.tsx` (release link)

- [ ] **Step 1: Edit the files.**
- [ ] **Step 2: Verify** — `grep -h '"version"' package.json apps/server/package.json apps/client/package.json` prints `0.1.0` three times; server typecheck and build exit 0.
- [ ] **Step 3: Commit** — `git commit -m "chore: start Tunelore version line at 0.1.0"`

---

### Task 3: Release and image workflows

**Files:**
- Create: `.github/workflows/release.yml`, `.github/workflows/docker.yml`

`release.yml` (`name: Release`): copy the structure of `/home/claude/projects/almanac/.github/workflows/release.yml` (trigger `workflow_run` of `CI` on `main`, `conclusion == 'success'`, `event == 'push'`, repository guard `xinput/tunelore`, bot-author guard, `concurrency: release`, `permissions: contents: write, actions: write`, checkout `head_sha` with `fetch-depth: 0`, hand-bump detection via missing tag, release notes from `git log prev_tag..HEAD`, bot git identity, tag, `gh release create`, dispatch). Differences:
- Read the version with `node -p "require('./package.json').version"`.
- Bump all three `package.json` files with `npm version "$new" --no-git-tag-version --allow-same-version` in the root, `apps/server` and `apps/client`. Commit message `chore: bump version to X.Y.Z`; `git add package.json apps/server/package.json apps/client/package.json`.
- Dispatch `gh workflow run docker.yml --ref "v${version}"`.
- Drop the self-hosted-runner install step (use `ubuntu-latest`, which ships git and gh).

`docker.yml` (`name: Docker`): on `push: tags: ["v*"]` and `workflow_dispatch`. Permissions `contents: read`, `packages: write`. Matrix over `{ name: server, file: Dockerfile.server.production }` and `{ name: client, file: Dockerfile.client.production }`. Steps: checkout, `docker/setup-buildx-action`, `docker/login-action` to `ghcr.io` with `GITHUB_TOKEN`, `docker/metadata-action` with `images: ghcr.io/xinput/tunelore-${{ matrix.name }}` and tags `type=semver,pattern={{version}},prefix=v` plus `type=raw,value=latest`, `docker/build-push-action` with `platforms: linux/amd64`, `push: true`, GHA cache scoped per matrix name.

- [ ] **Step 1: Write both workflows.**
- [ ] **Step 2: Validate** — `actionlint` / `action-validator` on both files, no errors.
- [ ] **Step 3: Commit** — `git commit -m "ci: auto-release Tunelore and build GHCR images"`
- [ ] **Step 4: Verify on GitHub after merge to `main`** — CI green → the first Release run sees `0.1.0` without a tag and releases `v0.1.0` as is (hand-bump branch). Expected: tag `v0.1.0`, GitHub release `v0.1.0`, Docker run started by dispatch, both packages visible under `ghcr.io/xinput/` with tags `v0.1.0` and `latest`. Next push to `main` produces `v0.1.1`.

---

### Task 4: Compose, cut-over notes, remove legacy

**Files:**
- Create: `docker-compose.tunelore.yml`
- Modify: `Dockerfile.server.production` (`ENV MONGO_ENDPOINT=mongodb://mongo:27017/tunelore`)
- Modify: `README.md` (section "Run Tunelore": compose usage, env table from spec §7, Spotify dashboard callback note, cut-over steps 1–4 from spec §7, iOS push note)
- Delete: `legacy/spotinews/`

`docker-compose.tunelore.yml`: services `server` (`ghcr.io/xinput/tunelore-server:latest`, port 8080, `depends_on: mongo`, env `API_ENDPOINT`, `CLIENT_ENDPOINT`, `SPOTIFY_PUBLIC`, `SPOTIFY_SECRET`, `MONGO_ENDPOINT: mongodb://mongo:27017/tunelore`, commented optional `RELEASE_CRON`, `TICKETMASTER_API_KEY`, `JAMBASE_API_KEY`, `EVENTS_DEFAULT_RADIUS_KM`), `client` (`ghcr.io/xinput/tunelore-client:latest`, port 3000, `API_ENDPOINT`), `mongo` (`mongo:8`, volume `./tunelore_db:/data/db`). All `restart: unless-stopped`.

- [ ] **Step 1: Write compose file, Dockerfile env, README section.**
- [ ] **Step 2: Smoke test** — `docker compose -f docker-compose.tunelore.yml config` exits 0. Build locally: `docker build -f Dockerfile.server.production -t tl-server . && docker build -f Dockerfile.client.production -t tl-client .`; run with images swapped to the local tags and dummy Spotify keys; `curl -s localhost:8080/version` answers JSON; server log contains no `[error]` line about the optional Tunelore variables (Review Focus 5).
- [ ] **Step 3: Delete `legacy/spotinews/`**, confirm `grep -rn "legacy/spotinews" --exclude-dir=node_modules . | grep -v docs/superpowers` is empty.
- [ ] **Step 4: Commit** — `git commit -m "chore: add Tunelore compose and remove imported Spotinews"`

## Self-review notes

- Spec §7 Images → Task 3; Workflows → Tasks 1, 3; Versions → Task 2 (+ Task 3 bump); Compose + env table → Task 4; Cut-over → README in Task 4; Upstream merges → no task (manual, documented in spec); "Spotinews code removed when the merge is done" (spec header) → Task 4.
