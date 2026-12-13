---
title: "IAP: transient store errors, startup config checks, revoke ordering and alerting"
status: backlog
priority: medium
created: 2026-10-29
updated: 2026-12-13
assignee:
labels: [deferred, iap, security]
github_issue:
human_led: true
blocked_reason: "IAP — human-led with sandbox verification; never autonomously dispatched"
---

# IAP: transient store errors, startup config checks, revoke ordering and alerting

## Summary

A group of in-app-purchase reliability and detection gaps that must be handled by a human with sandbox verification.

## Background

Audit findings (all IAP, surface-only by rule): M-rel-6 — transient Apple OCSP / Google API errors return HTTP 200 success:false INVALID_RECEIPT, indistinguishable from a bad receipt (`server/services/receipt-validation.ts` ~148-157, ~376-401; `server/routes/subscription.ts` ~198-244). M-rel-7 — production IAP/RTDN config is not validated at startup; `APPLE_ENVIRONMENT` silently defaults to SANDBOX (`server/lib/env.ts` ~165-215). M-obs-2 — a bare `catch {}` around `getGoogleAccessToken()` makes every Android purchase fail with no log (`receipt-validation.ts` ~361-363). M-obs-3 — receipt verification and Pub/Sub OIDC failures log but never alert (`receipt-validation.ts` ~169-179, ~373-388; `store-notifications.ts` ~97, ~112). M-obs-4 — the client's charged-but-unclaimed purchase warning is a no-op in production builds (`client/lib/iap/expo-iap-adapter.ts` ~116-119, `client/lib/logger.ts` ~23-28). L-rel-8 — a revoke notification arriving before the local transaction row is dropped with 200. L-rel-9 — the Google OAuth token fetch is not single-flight. L-cq-1 — the Google Pub/Sub payload is JSON.parsed without Zod (`store-notifications.ts` ~132-146). L-data-8 — account deletion cascades the transactions ledger, so one store transaction can be re-claimed by a new account.

Found by the 2026-10-29 pre-launch audit (manifest `docs/audits/2026-10-29-pre-launch.md`, local-only); deferred from the unattended overnight run because it needs a decision or verification that run could not make.

## Acceptance Criteria

- [ ] Each item above is fixed or explicitly accepted by the owner, one PR per cluster
- [ ] Transient store failures return a distinct retryable code; the client keeps the receipt for retry
- [ ] validateEnv warns/fails on half-configured IAP in production
- [ ] Verification and RTDN failures reach Sentry (rate-limited)
- [ ] Sandbox purchase + restore + refund checks pass (launch-prep checklist)

## Implementation Notes

Never delegate (CLAUDE.md: IAP receipt validation is excluded from cheap workers and autonomous fixes). Paid Apps agreement waits for launch (owner ruling 2026-10-28) — sandbox checks follow that.

## Scope Contract

- **Files in scope:** `server/services/receipt-validation.ts`, `server/services/store-notifications.ts`, `server/routes/subscription.ts`, `server/lib/env.ts`, `server/storage/users.ts` (transactions), `client/lib/iap/expo-iap-adapter.ts`, `client/lib/logger.ts` and tests
- No new mechanisms, files, or abstractions beyond those listed.

## Updates

### 2026-10-29

- Initial creation (pre-launch audit, overnight run)

### 2026-11-06: code fixes (owner unlocked this human-led todo for the code part, interactive /goal session)

Each item checked against the code first:

- **M-obs-2 — already fixed** before this run: the Google token fetch logs, reports to Sentry and returns `STORE_API_ERROR`.
- **M-rel-7 — already fixed**: `iapConfigWarnings` in `server/lib/env.ts` warns on half-configured Apple/Google IAP, a missing bundle id, `APPLE_ENVIRONMENT` not "production" in production, and missing Pub/Sub audience/email.
- **M-rel-6 — fixed (Apple half).** Google outages already answered `STORE_API_ERROR`. Apple `RETRYABLE_VERIFICATION_FAILURE` and unexpected errors now do too (were `INVALID_RECEIPT`). The client already keeps every non-success transaction unfinished (`entitlementError` in `client/lib/iap/purchase-utils.ts`), and shows "store unavailable" for this code.
- **L-rel-9 — fixed**: the Google OAuth token exchange is single-flight; a failed exchange is not cached.
- **M-obs-3 — fixed**: a failed Pub/Sub OIDC check is reported to Sentry, at most once an hour. Apple verification failures were already `log.error` (Sentry).
- **L-cq-1 — fixed**: Zod on the decoded RTDN payload.
- **L-rel-8 — fixed (Apple)**: a REFUND/REVOKE with no local row throws so Apple redelivers. Google needs nothing: a later claim re-reads Play's live state, which is already revoked.
- **M-obs-4 — NOT changed, owner decision.** The "store delivered a purchase with none pending" path also catches unsolicited deliveries such as iOS renewal transactions at launch, so making it `logger.error` could page Sentry on every renewal. Options: leave it, or report it once per session.
- **L-data-8 — NOT changed, owner decision.** Account deletion cascades the `transactions` ledger, so a store transaction can be re-claimed by a new account. Fixing it needs a migration (keep or anonymise ledger rows on delete) and a data-retention ruling for the right-to-erasure path.
- **Still open**: the sandbox purchase/restore/refund checks (launch-gated), M-obs-4, L-data-8.

### 2026-11-06: owner rulings on M-obs-4 and L-data-8

- **M-obs-4 — owner: report once per app session.** Done in its own PR (`fix/iap-unclaimed-purchase-report`): an unsolicited store purchase reaches Sentry at most once per session (StoreKit also redelivers renewals this way).
- **L-data-8 — owner: keep anonymised records, refined version.** The literal "never re-claimable" option would also stop a user restoring a subscription they still pay for after deleting their account and signing up again. The actual abuse is narrower and Apple-only: refund → delete the account (which cascaded the refund record away) → replay the pre-refund receipt on a new account. Google needs nothing (a claim re-reads Play's live state). Implemented on `fix/iap-ledger-keep-on-delete`:
  - Migration `0038_transactions_keep_on_account_delete.sql`: `transactions.user_id` nullable, FK `ON DELETE SET NULL`. `deleteUser` blanks the row's `receipt` first (the app never sets `appAccountToken`, so the receipt carries no account link anyway).
  - `claimTransactionAndUpgrade`: an ownerless row is taken over by the claiming account (`created`) unless it was refunded and the receipt predates the refund (`revoked`); the row lock makes a second concurrent claimant a `conflict`.
  - Store notifications on an ownerless row still record refunds/expiries; a renewal returns `ownerless` and extends no one.
  - **Prod migration must be applied and verified BEFORE that PR merges** (owner runs or authorises it).
- **Landed 2026-11-06:** #1765 (server fixes) and #1766 (M-obs-4) merged. Prod migration 0038 applied (owner-authorised via the Railway CLI); prod verify printed `YES|n`. #1767 carries L-data-8. **Left on this todo: only the launch-gated sandbox purchase/restore/refund checks.**

### 2026-11-19

- **Added from the 2026-11-19 reliability audit (L-rel-5):** the Apple receipt verifier and the #1857 first-claim status check (`server/services/apple-subscription-status.ts:19-107`, `receipt-validation.ts:125-144`, `routes/subscription.ts:78-101`) are pinned to one `APPLE_ENVIRONMENT`. With `production`, a TestFlight / App Review sandbox purchase fails, and the status call would return 404 → `STORE_API_ERROR` + a Sentry event on every retry. Apple's documented approach is production first, then sandbox on "not found". Also: the status call's `Promise.race` timeout does not abort the underlying HTTP request. Check both during the launch-gated sandbox pass.

### 2026-12-13

- Owner decision (triage): **fix the L-rel-5 code now**, not at the launch pass. Apple receipt
  verification and the first-claim status check try production first and fall back to sandbox on
  "not found" (Apple's documented order), and the status call's timeout aborts the HTTP request.
  Done by hand in an interactive session (IAP is never delegated), with tests. The sandbox
  purchase/restore/refund checks stay launch-gated.
- **L-rel-5 fixed** (`fix/iap-apple-env-fallback`). With `APPLE_ENVIRONMENT=production`:
  - Receipts and store notifications go to the production verifier first. When it answers
    `INVALID_ENVIRONMENT`, the sandbox verifier is tried. The signature chain is checked before
    the environment, so only Apple-signed payloads ever reach the sandbox step. A notification's
    inner transaction is read by the verifier that accepted the notification. A notification also
    moves on for `INVALID_APP_IDENTIFIER`: Apple leaves `appAppleId` out of sandbox notifications
    and the library checks the app id before the environment. The sandbox verifier still checks
    the bundle id. A receipt never moves on for that verdict, since transactions carry no app id.
  - The first-claim status check asks production first, and asks the sandbox only on 404
    `TRANSACTION_ID_NOT_FOUND` (4040010). That miss is neither logged nor reported.
  - Any other deploy stays sandbox-only.
  - The status call's timeout now aborts the HTTP request: a library client subclass sends each
    request through global `fetch` with its own `AbortSignal.timeout(10s)`. The timeout is
    10 seconds per environment attempt.
- **Left on this todo:** only the launch-gated sandbox purchase/restore/refund checks.
