# The website as one small image: build the pages, then serve them with Caddy.
#
# Build context is the REPO ROOT, not web/: the pages import shared/ (which
# resolves its own imports from the root node_modules) and the legal pages are
# copied in from site/. On Railway: no root directory, Dockerfile path
# `web/Dockerfile`.
FROM node:24-slim AS build
WORKDIR /repo
ENV CI=1

# Root packages, for shared/ only. The root install scripts set up git hooks
# and phone build folders, which a website build has no use for.
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

COPY web/package.json web/package-lock.json web/
RUN npm ci --prefix web --no-audit --no-fund

COPY shared shared
COPY site site
COPY web web
# The same build and built-page checks as CI: a build that breaks an owner
# ruling does not become an image.
RUN npm run build --prefix web && npm run test:build --prefix web

FROM caddy:2-alpine
COPY web/Caddyfile /etc/caddy/Caddyfile
# A config Caddy cannot read fails the build, not the running site.
RUN caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
COPY --from=build /repo/web/dist /srv
