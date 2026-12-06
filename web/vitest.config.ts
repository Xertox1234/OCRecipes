import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// Tests of the web app's own logic that runs the phone's shared code. Vitest
// follows the "@shared/..." alias and shared/'s extension-less imports, which
// Node's own runner cannot. The sign-in tests (session.test.ts) are written
// for Node's runner and stay on it; `npm test` runs both.
export default defineConfig({
  resolve: {
    alias: { "@shared": fileURLToPath(new URL("../shared", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.test.ts"],
    exclude: ["src/lib/session.test.ts", "node_modules", "dist"],
  },
});
