---
title: "Planning session: settle the web brand, then spec the web recipe page"
status: backlog
priority: medium
created: 2026-12-05
updated: 2026-12-13
assignee:
labels: [deferred, web, planning]
github_issue:
human_led: true
blocked_reason: "Owner-led brainstorm for the web recipe page spec (brand settled 2026-12-13: OCRecipes)"
---

# Planning session: settle the web brand, then spec the web recipe page

## Summary

A planning session with the owner, deferred on purpose (owner, 2026-12-05). Two items, in this
order: first decide the brand the web app ships under, then write the next web spec, a recipe page
that unblocks "View recipe", "Create new" and Import on the website.

## Background

The web planner spec (`docs/superpowers/specs/2026-12-02-web-meal-planner-design.md`) is fully
built: slices S1–S5 are merged and live on `ocrecipes.com` (S5 was PR 2263, 2026-12-05). It left
two open questions:

- **Q4, brand.** Should the web app launch as OCRecipes or under its own name? It was first raised in
  `docs/superpowers/specs/2026-10-12-web-cookbook-studio-design.md` (D1, §8 "Branding and
  promotions", open question 1). The address is settled (`ocrecipes.com`, sign-in spec C1); the
  name is not.
- **Q5, recipes on the web.** The owner answered on 2026-12-05: yes, a web recipe page is the
  next spec. "View recipe", "Create new" and Import (the phone's add menu has Import Recipe;
  the web does not draw it) all wait on it.

The owner asked for the brand to be folded into this work, in the order judged best, and for the
session to be filed for later instead of started now.

**Why brand goes first.** The recipe page is the first web page about a dish rather than a plan.
The name appears in its header, page titles and, if recipes are ever shared, in link previews.
Deciding the name after the page is designed means a second pass over everything it touched. The
decision itself should be short, and keeping OCRecipes is a real option, since the site already
runs at `ocrecipes.com` under that name.

## Acceptance Criteria

- [x] Brand decided by the owner and written down: Q4 struck through in the planner spec with the
      answer and date, and the cookbook studio spec's open question 1 updated to match.
- [ ] A design spec for the web recipe page, written in a brainstorming session the owner leads
      (`docs/superpowers/specs/YYYY-MM-DD-web-recipe-page-design.md`), covering at least: view a
      saved recipe (from the planner's meal pane and the recipe list), create a new recipe, and
      import (URL import or other); what is free and what is Premium; mergeable slices.
- [ ] The spec says which existing server routes it reuses and which it needs (none invented
      where a route already exists).
- [ ] Planner spec Q5 updated to point at the new spec.
- [ ] Spec reviewed with `/spec-review` before any build starts.

## Implementation Notes

- This is a human-led planning todo. No autonomous run picks it up (`human_led: true`), and it
  produces specs, not code.
- Settled rulings that bind the spec, so it does not re-ask them:
  - Web stack: Astro, our own editor, and the existing Express/Postgres (no CMS).
  - The web app is its own product, centred on Cookbook Creation. The Cookbooks studio itself
    stays out of scope until the owner says otherwise.
  - Keep the current design within the theme: no identity pass.
  - Paid AI calls need the owner's OK with the cost quoted first.

  All of these are in `docs/OWNER_RULINGS.md` and the specs named above.

- Starting points to read: the planner spec ("Out of scope" and Open questions), the cookbook studio
  spec §8 and §14, `web/DESIGN.md`, `web/README.md`, the phone's recipe screens under `client/`,
  and the recipe routes in `server/routes/` (meal-plan recipes, import).
- Mockups can go on the existing web design canvas artifact (the "Meal Planner" page sits beside
  where a "Recipe" page would go).

## Scope Contract

- **Mechanisms to use:** the brainstorming → spec → `/spec-review` flow; no code.
- **Files in scope:** `docs/superpowers/specs/2026-12-02-web-meal-planner-design.md` (Q4, Q5),
  `docs/superpowers/specs/2026-10-12-web-cookbook-studio-design.md` (brand question), one new
  spec file under `docs/superpowers/specs/`, and this todo.
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- The owner's time. Both decisions are theirs.
- Related small follow-up: `todos/P3-2026-12-05-meal-plan-recipes-route-title-search.md` (search across
  all saved recipes). A recipe list on the web will want it too.

## Risks

- Scope creep into the Cookbooks studio or recipe import with AI parsing (paid). Keep the first
  slices to viewing and creating.
- Renaming later is costly if the brand question is skipped again.

## Updates

### 2026-12-05

- Created on the owner's request after the planner's S5 merged: Q5 answered "yes, next spec", Q4
  folded in, the session deferred.

### 2026-12-13

- Triage: owner decided the brand — the website keeps the name **OCRecipes**. Q4 struck through in
  the planner spec; the cookbook studio spec's D1 row and open question 1 updated to match.
- Left: the web recipe page spec, an owner-led brainstorm (still `human_led`).
