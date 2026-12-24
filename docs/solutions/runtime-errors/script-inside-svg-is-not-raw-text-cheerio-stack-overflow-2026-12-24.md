---
title: "A <script> inside <svg> is not raw text: cheerio .text() on it can overflow the stack"
track: bug
category: runtime-errors
tags: [security, api, architecture, cheerio, html-parsing]
module: server
applies_to: ["server/services/recipe-import.ts"]
symptoms: ["RangeError Maximum call stack size exceeded from $(el).text() on a small deeply nested page", "A reachability note says an advisory cannot fire because script elements hold only raw text"]
severity: medium
created: 2026-12-24
---

# A `<script>` inside `<svg>` is not raw text

## Problem

While triaging `domutils` advisory GHSA-f3vc-4w2g-4762 (deep documents overflow the
stack during text extraction), the recipe URL import looked safe: it reads text only
from `script[type="application/ld+json"]`, and HTML script content is a single raw
text node.

## Symptoms

- `$(el).text()` throws `RangeError` for `<svg><script type="application/ld+json">`
  followed by 20,000 `<g>` (about 60 KB). The same nesting placed after a normal
  HTML script does not throw.

## Root Cause

Inside `<svg>` or `<math>` the parser is in foreign content. A `script` there is an
ordinary element whose children are parsed as elements, so it can be arbitrarily
deep. A CSS type selector still matches it.

## Solution

Not fixed: both URL-import routes catch the error, so only that request fails, and
the `domutils` fix (4.1.0) needs a `cheerio` release that depends on it.

## Prevention

- Do not argue that a selector's matches are flat or shallow because of the tag name.
  Run the hostile input through the same calls, including an `<svg>`-wrapped copy.
- Keep parsing of fetched pages inside a `try`/`catch` path.

## Related Files

- `server/services/recipe-import.ts`
- `server/routes/recipe-import.ts`
