---
title: "An AI eval must stop on its own gaps, or a right answer is scored as a wrong one"
track: knowledge
category: conventions
module: server
tags: [ai-prompting, testing, evals, coach]
applies_to: ["evals/**/*.ts"]
created: 2026-12-26
---

# An AI eval must stop on its own gaps, or a right answer is scored as a wrong one
## Rule

An eval's stand-ins and parsers must report "the test could not tell" apart from "the model was wrong".

## Why

A paid run that scores its own faults as the model's sends you off to change a prompt that was fine.

## Examples

From the Coach card eval (`evals/runner-coach-cards.ts`):

- **Unknown reads throw.** `evals/lib/made-up/storage.ts` stops on any storage call it has no answer for. An empty answer would read as "the Coach chose no card".
- **Blame the right run.** With two runs at once, keep misses per run in `AsyncLocalStorage`. A shared list blamed the innocent one.
- **Stand-in data for every card kind the prompt offers**, or a right answer crashes the run and is lost.
- **"No card parsed" is not "chose words".** Compare what was written with what was read. A readable chips block can hide a broken card beside it.
- **Use the app's own flag list.** An eval that builds the prompt from its own copy drifts from what people get.
- **Do not score what the server fills in.** A check on a number the server wrote cannot fail.
- **Prove the free parts for free.** A local stand-in AI that composes a card only when the prompt offers it tests the capability flag. One that never answers tests the timeout.
- **A stand-in that matches fixed words cannot judge wording.** That needs a paid run and the owner's OK.

## Exceptions

None for paid runs.

## Related Files

- `evals/lib/made-up/storage.ts`
- `evals/lib/card-run.ts`

## See Also

- [A live AI check that passes on swallowed errors](../logic-errors/live-ai-check-passes-on-reply-text-when-service-swallows-errors-2026-11-03.md)
