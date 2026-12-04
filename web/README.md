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
npm test          # unit tests (Node's own runner, no browser); add each new test file to the script
npm run build     # static output in web/dist, plus the legal pages copied from site/
npm run test:build  # checks the built pages: owner rulings, links, no outside fonts
```

Pages: `/` (landing page), `/cookbooks` (Cookbook Studio placeholder), `/build-check` (not for
visitors: proves shared code runs in a build and in an island, until the planner replaces it).
`/sign-in`, `/forgot-password` and `/account` are the sign-in pages
(`docs/superpowers/specs/2026-12-03-web-sign-in-design.md`).
The legal pages (`/privacy`, `/health-privacy`, `/terms`, `/delete-account`) are edited in
`site/` and copied into the build by `scripts/copy-legal.mjs`. Design notes: `DESIGN.md`.

Sign-in in development: the pages call the API from the browser, and the API treats a request as
"the website" only when it comes from exactly `http://localhost:4321`. Run `npm run dev` on that
port and the API on `:3000`, or point the pages at another API with `PUBLIC_API_ORIGIN`
(`PUBLIC_API_ORIGIN=http://localhost:3101 npm run dev`). A production build with nothing set
talks to `https://api.ocrecipes.com`. The sign-in is an HttpOnly cookie on the API host: page
code never sees a token, and every API call goes through `call()` in `src/lib/session.ts`.

Rules:

- Import only from `shared/` (as `@shared/...`), never from `client/` or `server/`.
- Astro's usage telemetry is switched off in every script.
- No request to another site: fonts (`@fontsource/poppins`), images and video are served from here.
- Nothing here deploys. Hosting (Cloudflare) is a later, owner-approved step.
