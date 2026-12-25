---
title: "A script that exports anything must run main() only when invoked directly: importing it otherwise runs it, with the real keys from .env"
track: knowledge
category: conventions
module: shared
tags: [harness, testing, scripts, env, entry-point, paid-api]
applies_to: ["scripts/**/*.ts"]
created: 2026-12-25
---

# A script that exports anything must guard its main()

## Rule

A file under `scripts/` that a test or another module can import calls `main()` only behind a check
that it is the file being run. Before importing an existing script in a test, read its last lines.

## Why

A bare `main()` at the bottom runs on import. The first test for `scripts/generate-app-assets.ts`
imported the old version, which loaded `.env` and called a paid image service with the real key. A
"failing test first" run is enough to do it. Scripts here also write files and touch the database.

## Examples

```typescript
// Bad: runs for whoever imports the file
main();

// Good
if (process.argv[1]?.endsWith("generate-app-assets.ts")) {
  void main();
}
```

If the script has no guard yet, add it before writing the test that imports the file.

## Related Files

- `scripts/generate-app-assets.ts`
- `scripts/__tests__/generate-app-assets.test.ts`

## See Also

- [Dynamic import for env-dependent modules in scripts](dynamic-import-env-dependent-modules-in-scripts-2026-08-10.md) — the other import-time trap in scripts
