---
title: "A test that says something did not happen must first set up everything that would make it happen"
track: knowledge
category: conventions
module: shared
tags: [testing, typescript, vitest, mutation-testing]
applies_to: ["**/__tests__/**/*.test.ts", "**/__tests__/**/*.test.tsx"]
created: 2026-12-26
---

# A test that says something did not happen must first set up everything that would make it happen
## Rule

For every "not called", "not shown" or "nothing sent" assertion, break the code on purpose once and watch the test fail. If it still passes, the test proves nothing.

## Why

Negative assertions pass for many wrong reasons. In the Coach work reviewers and deliberate breaks found these:

| Why it could not fail | Repair |
| --- | --- |
| The request lacked the header that starts the work | Send everything the normal path needs |
| It was checked before the data had loaded | Wait for something that appears with the data, then assert |
| It was checked before the pending state was drawn | Hold the first request open |
| A rejecting stand-in stopped the code earlier | Let the earlier steps succeed |
| The empty mock was also the "off" answer | Give the mock a value that would show |
| The fix had two parts and one test covered both | One test per part |
| The tests were written after a signature change and also passed on the old code | Weaken the fix, not the signature |

## Examples

```ts
// The 409 path must not start the notes. Without the header they never start,
// whatever the route does.
await request(app).post("/api/chat/main").set("X-Timezone", "America/Phoenix");
expect(writeDayNotes).not.toHaveBeenCalled();
```

When tests are written together with the code, make about ten small breaks, one at a time, and list which test caught each. Use a script that restores the file and compares `git diff | shasum` before and after.

More traps:

- A fixture must have the shape the server really writes. Parse it with the real schema.
- Dates: fix the clock. "Yesterday" and the year in a date break at New Year.
- Run a "flaky" test many times on `main` too before calling it a flake.
- Run with `--retry=0`. A retry hides a leak from the test before.

## Exceptions

A type-level guarantee needs no runtime test.

## See Also

- [An uncontrolled input makes the check agree](../logic-errors/an-uncontrolled-ambient-input-makes-the-check-agree-with-what-it-checks-2026-08-31.md)
