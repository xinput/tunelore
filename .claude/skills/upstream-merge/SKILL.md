---
name: upstream-merge
description: Merge the latest Yooooomi/your_spotify master into Tunelore, resolving the known conflicts.
disable-model-invocation: true
---

# Upstream merge

Merge `upstream/master` (Yooooomi/your_spotify) into Tunelore. Design: `docs/superpowers/specs/2026-10-01-tunelore-merge-design.md`, sections 2 and 7.

## Steps

1. Make sure the `upstream` remote exists: `git remote add upstream https://github.com/Yooooomi/your_spotify.git` if `git remote -v` lacks it. Then `git fetch upstream` and `git fetch origin`.
2. Show what is coming: `git log --oneline origin/main..upstream/master`. Stop and tell the user if there is nothing new.
3. Cut a branch from an up-to-date `main`: `git switch -c chore/upstream-merge-<YYYY-MM-DD> origin/main`.
4. `git merge upstream/master`. Never push upstream tags to `origin`.
5. Resolve conflicts with the rules below, then run every check from `CLAUDE.md` (typecheck, tests, build, oxlint, oxfmt on Tunelore paths only).
6. Push the branch and open a PR with `gh pr create --repo xinput/tunelore`. List the upstream commits and every conflict with how it was resolved. The user reviews and merges; the merge starts the release.

## Conflict rules

| Where | Resolution |
| --- | --- |
| `version` in the three `package.json` files (root, `apps/server`, `apps/client`) | Keep ours. Tunelore has its own version line; never bump by hand. |
| Upstream workflows (`nightly.yml`, upstream `release.yml`) | Keep them deleted. Our `.github/workflows/` (ci, release, docker) win. |
| Hook-in files: `apps/server/src/app.ts`, `apps/server/src/bin/www.ts`, `apps/server/src/tools/oauth/credentials.ts`, `apps/server/src/tools/apis/spotifyApi.ts`, `apps/client/src/App.tsx`, `apps/client/src/components/Layout/Sider/useLinks.tsx`, `apps/client/src/scenes/ArtistStats/ArtistStats.tsx`, `apps/client/src/scenes/Settings/Settings.tsx`, `apps/client/src/services/theme.ts`, `apps/client/src/index.tsx` | Take upstream's version, then re-apply our small hook-in (router, scheduler, scope, API methods, routes, Radar links, ArtistRadar item, radar settings tab, brand palette, service worker). |
| `apps/server/package.json` dependencies | Take upstream's, keep ours added: `web-push`, `node-cron`, `vitest`, `mongodb-memory-server`, `supertest`. |
| `Dockerfile.server.production`, `apps/client/scripts/run/variables.sh`, `Sider.tsx`, `githubApi.ts` | Expected conflicts. Combine both sides; keep our changes. |
| `apps/client/public/*` (icons, `manifest.json`, `sw.js`), display strings | Keep ours ("Tunelore", not "Your Spotify"). |
| `pnpm-lock.yaml` | Do not hand-merge. Take upstream's, then `pnpm install` to regenerate. |

Anything outside this table: prefer upstream's version, and ask the user when a change touches Tunelore behaviour.

## Formatting

Upstream files fail oxfmt; never reformat them, or the next merge conflicts everywhere. Format only `apps/server/src/tunelore`, `apps/server/test`, `apps/client/src/tunelore` and `apps/client/public/sw.js`.
