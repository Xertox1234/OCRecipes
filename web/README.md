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
npm run build     # static output in web/dist
npm run test:build  # checks the built page (run after build)
```

Rules:

- Import only from `shared/` (as `@shared/...`), never from `client/` or `server/`.
- Astro's usage telemetry is switched off in every script.
- Nothing here deploys. Hosting (Cloudflare) is a later, owner-approved step.
