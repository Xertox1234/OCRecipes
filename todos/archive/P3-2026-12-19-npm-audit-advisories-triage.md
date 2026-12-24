---
title: "Triage the seven npm audit advisories (css-what chain, semver, minimatch)"
status: done
priority: low
created: 2026-12-19
updated: 2026-12-24
assignee:
labels: [deferred, security, dependencies]
github_issue:
---

# Triage the seven npm audit advisories

## Summary

`npm audit` reported seven advisories during the 2026-12-19 Coach v2 audit. None is in Coach v2 code; they are repo-wide and were outside that audit's window.

## Background

Reported by the audit's scanner step, not assessed further: reachability and severity of each were not checked. Five are one chain (`css-what` → `css-select` → `cheerio-select` → `cheerio`, reached through `react-native-svg`); the others are `semver` (ReDoS in range parsing) and `minimatch` (cache-key weighting, Low).

## Acceptance Criteria

- [x] Re-run `npm audit --json` and record each advisory's severity and whether the package ships in the app, runs on the server, or is build tooling only.
- [ ] Update what can be updated without a major bump (`npm audit fix` without `--force`); never in the main checkout while executors run.
- [x] For what remains, write one line each: why it is not reachable, or what upgrade it waits for. A High or Critical one that is reachable goes to the owner, not into this todo.

## Implementation Notes

- `react-native-svg` is pinned by the Expo SDK; do not bump it outside an SDK upgrade.
- Files: `package.json`, `package-lock.json`.

## Updates

### 2026-12-24

Criterion 2 moved to Dependabot PR #2295 for `minimatch` only: the `semver` advisory is fixed here, and no other advisory has a non-major fix.

Fresh `npm audit --json` for both npm projects (the "seven" above is stale). GitHub's 22 open Dependabot alerts match: 13 on the root lockfile and 9 on `web/`, 12 distinct advisories. Before this change npm counted 12 affected packages in the root (8 High, 3 Moderate, 1 Low) and 5 in `web/` (2 High, 3 Moderate). No Critical.

"Server" and "app" mean the code loads there. **No High advisory is reachable.**

| Advisory (package)                                                                             | Severity | Project | Where it lives                                                                                                                                                   | Outcome and reason                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------- | -------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GHSA-wp8c-jm64-5g84 (`parse5`)                                                                 | High     | root    | server (`cheerio`, `server/services/recipe-import.ts`)                                                                                                           | Not reachable: the page is decoded with `TextDecoder`, which never yields the unpaired surrogates the crash needs (tested; a hand-built string does throw), and both routes catch errors. Waits for a `cheerio` release on `parse5` 8.1.1. |
| GHSA-42h4-gpjh-8xhf (`domutils` `removeSubsets`)                                               | High     | root    | server (`cheerio`)                                                                                                                                               | Not reachable: the import's one selector passes a single node (instrumented). Waits for a `cheerio` release on `domutils` 4.1.0.                                                                                                           |
| GHSA-67qx-9g9r-35qr (`domutils` `getFeed`)                                                     | High     | root    | server (`cheerio`)                                                                                                                                               | Not reachable: no `getFeed`/`parseFeed` call in our code or in `cheerio`. Same wait.                                                                                                                                                       |
| GHSA-qx47-vpjg-465w (`domutils` `find`/`findAll`)                                              | Moderate | root    | server (`cheerio`)                                                                                                                                               | **May be reachable**: the selector runs `findAll` over the whole fetched page (read from `css-select` source; slow case not measured). Signed-in, rate-limited, 5 MB cap. Same wait.                                                       |
| GHSA-f3vc-4w2g-4762 (`domutils` text extraction)                                               | Moderate | root    | server (`cheerio`)                                                                                                                                               | **Reachable, caught**: a `script` inside `<svg>` can hold nested elements, so a 60 KB page (20,000 x `<g>`) makes `$(el).text()` overflow the stack (reproduced). Both URL routes catch the error, so that one request fails. Same wait.   |
| GHSA-5pwf-qwq7-cwxj, GHSA-pvqx-4ghw-x6gp (`domutils`)                                          | Moderate | root    | server (`cheerio`)                                                                                                                                               | Not expected to be reachable (inferred): `findOne` and position comparison are not used by the one selector. Same wait.                                                                                                                    |
| GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942, GHSA-9j36-46c5-8qff (`css-what`)                     | Moderate | root    | server (`cheerio`); in `react-native-svg` only behind its `/css` entry, which nothing imports, so not in the app bundle (inferred from the import graph)         | Not reachable: the only selector is a string literal. Waits for `cheerio`, and for an Expo SDK upgrade that moves `react-native-svg`.                                                                                                      |
| GHSA-rfgr-cjwv-66j6 (`semver` 6 and 7)                                                         | Moderate | root    | server (`jsonwebtoken`, with fixed ranges); otherwise Babel, Expo config, Reanimated/Worklets scripts, Stryker and other tooling (inferred from the dependents)  | **Fixed here**: 7.8.6 and 6.3.2.                                                                                                                                                                                                           |
| GHSA-3924-r96c-gp9w (`minimatch`)                                                              | Low      | root    | build tooling (`@expo/fingerprint`, Stryker, `ts-morph`, `glob` under Sentry's bundler plugins and `babel-plugin-module-resolver`; inferred from the dependents) | Left to #2295 (11.0.11). `npm audit fix` picked 11.0.22, published two days earlier, which also moves `@isaacs/nonrecursive-glob-match`, a package in no advisory.                                                                         |
| `domutils` and `css-what` chain in `web/` (the same six `domutils` and three `css-what` above) | High     | web     | build tooling: `astro` → `svgo` → `css-select`; the site is a static build with no server adapter                                                                | Not reachable at run time. Waits for `svgo`/`astro` releases on the fixed versions.                                                                                                                                                        |

The other names npm lists (`cheerio-select`, `css-select`, `htmlparser2`, the two `parse5-*` adapters, `react-native-svg`, `svgo`, `astro`) are flagged only for depending on the packages above. The offered `--force` fixes (`cheerio` 0.22.0, `react-native-svg` 10.0.0, `astro` 5.15.9) are major downgrades and were not applied.
