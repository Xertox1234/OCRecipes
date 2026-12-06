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
npm test          # unit tests: session.test.ts on Node's own runner, everything else on Vitest (picked up by name)
npm run build     # static output in web/dist, plus the legal pages copied from site/
npm run test:build  # checks the built pages: owner rulings, links, no outside fonts
npm run test:live -- https://<host>  # checks a deployed copy: pages, 404, headers
```

Pages: `/` (landing page), `/cookbooks` (Cookbook Studio placeholder), `/build-check` (not for
visitors: proves shared code runs in a build and in an island, until the planner replaces it).
`/sign-in`, `/forgot-password` and `/account` are the sign-in pages
(`docs/superpowers/specs/2026-12-03-web-sign-in-design.md`).
`/meal-plan` is the planner (`docs/superpowers/specs/2026-12-02-web-meal-planner-design.md`;
so far: read, confirm as eaten, who it's for, remove, add from saved recipes, Simple Entry, Suggest a meal and Change this meal). Its logic is in `src/lib/planner.ts`, its API calls in
`src/lib/planner-data.ts`. Recipe photos show only from an `https://` address (production:
`img.ocrecipes.com`, allowed in the Caddyfile's `img-src`); a development API stores photos as
relative paths, so local cells show the title instead.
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
- Hosting is described below. The real address still needs the owner's DNS step.

## Hosting (Railway)

The site runs as one service, `ocrecipes-web`, in the Railway project `OCRecipes`, beside the API
and Postgres. It is not declared in `.railway/railway.ts`, which owns only the API: a
`railway config plan` must still say `0 to destroy` and touch only `service.OCRecipes`. Railway builds
`web/Dockerfile` with the repo root as the build context and deploys on every push to `main` that
touches `web/`, `shared/`, `site/` or the root package files.

- `web/Dockerfile`: installs, builds, runs `npm run test:build`, then copies `dist/` into a Caddy
  image. A build that fails the built-page checks is not deployed.
- `web/Caddyfile`: the response headers (content security policy included; each page Astro builds adds
  the fingerprints of its own inline scripts in a `<meta>` tag, `security.csp` in `astro.config.mjs`), caching (files under
  `/_astro/` for good, everything else checked each time), the 404 page, `www` → bare domain, and
  `X-Robots-Tag: noindex` on every address except `ocrecipes.com`.
- Service settings that live on Railway, not in the repo: Dockerfile path `web/Dockerfile`, no
  root directory, healthcheck `/`, the watch paths above.
- After a deploy or a `Caddyfile` change: `npm run test:live -- https://<host>`.

Sign-in works only on `ocrecipes.com`: the cookie is `SameSite=Lax` and the API accepts one web
origin (`WEB_ORIGIN`). On the `*.up.railway.app` address the pages load but cannot sign in.
