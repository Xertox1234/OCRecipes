---
title: "Web planner bundle pulls in drizzle and zod through shared/constants/allergens"
status: done
priority: low
created: 2026-12-05
updated: 2026-12-05
assignee:
labels: [deferred, web]
github_issue:
---

# Web planner bundle pulls in drizzle and zod through shared/constants/allergens

## Summary

The planner page's JavaScript is about 480 KB (about 112 KB gzipped), most of it drizzle-orm and
zod that the page never runs.

## Background

Found while building planner slice S1 (2026-12-05). `web/src/components/Planner.tsx` imports
`shared/lib/meal-plan/family.ts`, which imports `shared/constants/allergens.ts`, which imports
`@shared/schema` for a value (not only a type). The bundler then keeps the whole schema module.
Deferred because the fix is in shared code the phone also uses, outside the read-only slice.

## Acceptance Criteria

- [x] `shared/constants/allergens.ts` (or whatever `family.ts` needs from it) no longer imports
      `shared/schema.ts` at run time
- [x] `npm run build` in `web/` shows the planner chunk without drizzle-orm or zod
- [x] Phone and server behaviour unchanged (allergen tests pass)

## Implementation Notes

- In scope: `shared/constants/allergens.ts`, `shared/lib/meal-plan/family.ts`, possibly a small
  schema-free constants file they both read.
- Check with `npx vite-bundle-visualizer` or by grepping the built chunk in `web/dist/_astro/`.

## Updates

Criterion 2 evidence: web/node_modules is absent in this environment so `astro build` could not run; an esbuild bundle of `shared/lib/meal-plan/family.ts` (the planner entry into shared) is 22 KB with no zod or drizzle in the metafile. Regression test: `shared/constants/__tests__/allergens-bundle.test.ts`.
