import fs from "fs";
import path from "path";

// A tripwire, not a proof: every place a route mints a session must answer
// through sendSession (server/lib/web-session.ts), which keeps the token out
// of the reply body on the website. A new minting site that answers with
// res.json would hand the token to page script.
// Spec: docs/superpowers/specs/2026-12-03-web-sign-in-design.md §3.
describe("every session a route issues is answered through sendSession", () => {
  const ROUTES_DIR = path.join(process.cwd(), "server", "routes");
  const files = fs
    .readdirSync(ROUTES_DIR)
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  const source = (f: string) =>
    fs.readFileSync(path.join(ROUTES_DIR, f), "utf8");
  const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;

  const MINT = /\b(?:issueSession|generateToken)\(/g;
  const SEND = /\bsendSession\(/g;

  const minting = files.filter((f) => count(source(f), MINT) > 0);

  it("finds the route modules that mint sessions (the scan is not empty)", () => {
    expect(minting.sort()).toEqual([
      "auth-mfa.ts",
      "auth-password.ts",
      "auth-social.ts",
      "auth.ts",
    ]);
    expect(
      minting.reduce((total, f) => total + count(source(f), MINT), 0),
    ).toBe(10);
  });

  it.each(minting)("%s sends once for every session it mints", (f) => {
    const text = source(f);
    expect(count(text, SEND)).toBe(count(text, MINT));
  });

  it.each(minting)("%s never passes a minted session to res.json", (f) => {
    expect(source(f)).not.toMatch(
      /\.json\(\s*(?:await\s+)?(?:issueSession|generateToken)\(/,
    );
  });
});
