---
title: "A new user_profiles column is writable through PUT /api/user/dietary-profile unless it is omitted by name"
track: knowledge
category: conventions
module: server
tags: [api, security, architecture, database, zod]
applies_to: ["shared/schema.ts", "server/routes/_schemas.ts"]
created: 2026-12-26
---

# A new user_profiles column is writable through PUT /api/user/dietary-profile unless it is omitted by name
## Rule

When you add a column to `user_profiles`, decide in the same change whether a client may set it through `PUT /api/user/dietary-profile`. If not, add it to the `.omit({...})` of `userProfileInputSchema` in `server/routes/_schemas.ts`.

## Why

The schema is generated from the table (`insertUserProfileSchema`), so every new column is accepted by default. `day_notes_enabled` has a route of its own, which settles the days in between before turning the notes on. Through the profile route the switch would have flipped without that step. A consent stamp or a premium flag would be worse.

## Examples

`dayNotesEnabled`, `notebookClearedAt`, `familyPlanningEnabled` and the `healthDataConsent*` columns are omitted today, each with its reason beside it.

Test it: send the column through the profile route and check that the stored value did not change.

## Exceptions

A plain dietary preference belongs in the route. Give it a size limit in `.extend({...})`.

## Related Files

- `server/routes/_schemas.ts`
- `shared/schema.ts`
