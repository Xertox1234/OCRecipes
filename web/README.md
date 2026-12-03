# OCRecipes web app

An Astro site with React islands. Pages are built to static HTML; data is fetched from the
browser through the existing API. Design: `docs/superpowers/specs/2026-10-12-web-cookbook-studio-design.md`
(stack), `2026-12-02-web-meal-planner-design.md` and `2026-12-02-web-landing-page-design.md`.

This folder is its own project with its own `package.json` and `node_modules`. The root lint,
type check, tests and the phone bundler all skip it.

```bash
npm ci            # in web/; the repo root must be installed too (shared/ resolves from it)
npm run dev       # http://localhost:4321
npm run check     # type check (.astro, .ts, .tsx)
npm run build     # static output in web/dist, plus the legal pages copied from site/
npm run test:build  # checks the built pages: owner rulings, links, no outside fonts
```

Pages: `/` (landing page), `/cookbooks` (Cookbook Studio placeholder), `/build-check` (not for
visitors: proves shared code runs in a build and in an island, until the planner replaces it).
The legal pages (`/privacy`, `/health-privacy`, `/terms`, `/delete-account`) are edited in
`site/` and copied into the build by `scripts/copy-legal.mjs`. Design notes: `DESIGN.md`.

Rules:

- Import only from `shared/` (as `@shared/...`), never from `client/` or `server/`.
- Astro's usage telemetry is switched off in every script.
- No request to another site: fonts (`@fontsource/poppins`), images and video are served from here.
- Nothing here deploys. Hosting (Cloudflare) is a later, owner-approved step.
