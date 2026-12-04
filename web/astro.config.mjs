import { fileURLToPath } from "node:url";

import react from "@astrojs/react";
import { defineConfig } from "astro/config";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const shared = fileURLToPath(new URL("../shared", import.meta.url));

// A static site: pages are built to HTML and React runs only inside islands.
// All data will be fetched from the browser, so there is no server adapter.
export default defineConfig({
  output: "static",
  integrations: [react()],
  // Each page Astro builds (not the legal pages copied from site/, which have
  // no script) lists the fingerprints of its own inline scripts and
  // styles in a content-security-policy <meta> tag, so an injected inline
  // script does not run. The response headers (Caddyfile) add the rest.
  security: { csp: true },
  vite: {
    resolve: {
      // Files under shared/ import each other as "@shared/...". They sit
      // outside this project, so the alias is spelled out for the bundler
      // (tsconfig `paths` only covers the type checker).
      alias: { "@shared": shared },
    },
    server: {
      // Let the dev server read shared/ and the repo-root node_modules that
      // shared/ resolves its own imports from.
      fs: { allow: [repoRoot] },
    },
  },
});
