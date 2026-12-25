import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { FontFamily } from "../theme";

const CLIENT = join(__dirname, "..", "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === "__tests__" || name === "node_modules") return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

const files = sourceFiles(CLIENT).map((path) => ({
  rel: relative(CLIENT, path),
  code: readFileSync(path, "utf8"),
}));

const naming = (pattern: RegExp) =>
  files.filter(({ code }) => pattern.test(code)).map(({ rel }) => rel);

describe("the app's fonts", () => {
  it("scans the whole client (denominator)", () => {
    expect(files.length).toBeGreaterThan(300);
  });

  it("are the four weights of Familjen Grotesk", () => {
    expect(FontFamily).toEqual({
      regular: "FamiljenGrotesk_400Regular",
      medium: "FamiljenGrotesk_500Medium",
      semiBold: "FamiljenGrotesk_600SemiBold",
      bold: "FamiljenGrotesk_700Bold",
    });
  });

  it("no longer include Poppins", () => {
    expect(naming(/Poppins/i)).toEqual([]);
  });

  it("load every family the app names", () => {
    const app = files.find(({ rel }) => rel === "App.tsx")?.code ?? "";
    const loaded = app.match(/useFonts\(\{([\s\S]*?)\}\)/)?.[1] ?? "";
    for (const family of [...Object.values(FontFamily), "Lexend_600SemiBold"]) {
      expect(loaded, family).toContain(family);
    }
  });

  // A font package's index requires every weight it has, and all of them ship.
  it("come from one weight's folder each", () => {
    expect(naming(/from "@expo-google-fonts\/[\w-]+"/)).toEqual([]);
  });

  it("keep Lexend for the logo", () => {
    expect(naming(/Lexend/).sort()).toEqual(["App.tsx", "components/Logo.tsx"]);
  });
});
