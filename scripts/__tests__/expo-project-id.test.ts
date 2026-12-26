import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";

/**
 * Registering a phone for push needs EXPO_PUBLIC_PROJECT_ID inlined into the
 * bundle (client/lib/push-token-registration.ts). Without it the app skips
 * registration in silence, and every build up to 5.4.0 shipped that way. So
 * each release profile and each OTA script must carry app.json's own id.
 */

const repoRoot = path.resolve(__dirname, "..", "..");
const readJson = (file: string) =>
  JSON.parse(fs.readFileSync(path.join(repoRoot, file), "utf8"));

const projectId: string = readJson("app.json").expo.extra.eas.projectId;

describe("EXPO_PUBLIC_PROJECT_ID reaches every release bundle", () => {
  it("app.json names the project", () => {
    expect(projectId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it.each(["preview", "production"])("eas.json %s build", (profile) => {
    expect(readJson("eas.json").build[profile].env.EXPO_PUBLIC_PROJECT_ID).toBe(
      projectId,
    );
  });

  // production-apk (the Samsung build) gets its env by extending production.
  it("eas.json production-apk inherits production's env", () => {
    const apk = readJson("eas.json").build["production-apk"];
    expect(apk.extends).toBe("production");
    expect(apk.env).toBeUndefined();
  });

  it.each(["update:preview", "update:production"])("npm run %s", (script) => {
    const command: string = readJson("package.json").scripts[script];
    const beforeShell = command.split(" sh -c ")[0];
    expect(beforeShell.split(" ")).toContain(
      `EXPO_PUBLIC_PROJECT_ID=${projectId}`,
    );
  });
});
