---
title: "Change an intent pattern only with an old-versus-new comparison over generated sentences"
track: knowledge
category: conventions
module: server
tags: [architecture, testing, ai-prompting, regex, coach]
applies_to: ["server/services/coach-intent-classifier.ts", "server/services/**/*intent*.ts"]
created: 2026-12-26
---

# Change an intent pattern only with an old-versus-new comparison over generated sentences
## Rule

Before changing a pattern in `coach-intent-classifier.ts`, generate a few thousand sentences from parts (opening × owner × adjective × noun × ending), run the old and the new version, and read every sentence that changed sides.

## Why

Each hand-picked example that gets fixed breaks a neighbour. "My" is the clearest case. "Show me my chili recipe" asks for a saved recipe. "Based on my goals suggest a recipe" asks for a new one. A gap that allows any words between "my" and "recipe" joins the two.

## Examples

- Probe both directions: sentences that must be routed, and close neighbours that must not.
- A word on a stop list needs its other uses checked. "Looking" stops the gap in "looking for a recipe" but also in "my best looking pasta recipe".
- Include possessives ("my doctor's advice"), plurals, bare nouns and curly apostrophes.
- Keep digits and number words tied to what they count. A free gap between them refuses unrelated numbers.
- Key a lookup by user text with a `Map`. A plain object answers for "constructor".

## Exceptions

A new fixed phrase that shares no words with an existing pattern needs only its own rows.

## Related Files

- `server/services/coach-intent-classifier.ts`
