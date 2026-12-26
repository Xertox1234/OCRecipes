import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Android can only get a push token when the build carries this file. The repo
// is public, so the file must also never be the service-account key.
const root = path.resolve(__dirname, "../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

type AppConfig = {
  expo: { android: { package: string; googleServicesFile?: string } };
};
type GoogleServices = {
  client: {
    client_info: { android_client_info: { package_name: string } };
  }[];
};

describe("google-services.json", () => {
  const { android } = (JSON.parse(read("app.json")) as AppConfig).expo;

  it("is wired into the Android build", () => {
    expect(android.googleServicesFile).toBe("./google-services.json");
  });

  it("is for this app", () => {
    const { client } = JSON.parse(
      read("google-services.json"),
    ) as GoogleServices;
    expect(
      client.map((c) => c.client_info.android_client_info.package_name),
    ).toContain(android.package);
  });

  it("holds no private key", () => {
    expect(read("google-services.json")).not.toMatch(
      /private_key|service_account/,
    );
  });
});
