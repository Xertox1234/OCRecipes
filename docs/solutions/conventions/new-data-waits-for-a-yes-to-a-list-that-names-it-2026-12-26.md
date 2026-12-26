---
title: "Raising the AI permission version is not enough: newly sent data must wait for a yes to a version that names it"
track: knowledge
category: conventions
module: shared
tags: [architecture, typescript, security, api, privacy, consent]
applies_to: ["shared/lib/ai-sharing.ts", "server/lib/ai-sharing-gate.ts", "server/services/**/*.ts"]
created: 2026-12-26
---

# Raising the AI permission version is not enough: newly sent data must wait for a yes to a version that names it
## Rule

When an AI feature starts sending something new:

1. Name it in `AI_SHARED_DATA` and raise `AI_SHARING_VERSION`.
2. Gate the new data on a **fixed** version, the first list that named it. Do not gate on `AI_SHARING_VERSION`.
3. Leave the older features working on the older yes.

## Why

A raised version does nothing by itself. People who said yes before are asked again only because the app compares versions, and until they answer their yes covers what it named and no more. Gating on the current version would switch the feature off for everyone at the next, unrelated raise.

## Examples

```ts
/** The first list that names earlier Coach messages and meals. Never changes. */
const LOOKING_BACK_SINCE = "2026-12-24";
export function allowsLookingBack(status: AiSharingStatus): boolean {
  return status.allowed && (status.version ?? "") >= LOOKING_BACK_SINCE;
}
```

The list ships inside the app, so the server records the version the app says it showed. For an app that does not say, it uses `UNVERSIONED_AI_SHARING_VERSION`.

A "waiting for your permission" line must open the question itself (`openAiSharing()`). The Settings row only offers to turn an outdated yes off.

## Exceptions

A wording change that names nothing new needs no new version.

## Related Files

- `shared/lib/ai-sharing.ts`
