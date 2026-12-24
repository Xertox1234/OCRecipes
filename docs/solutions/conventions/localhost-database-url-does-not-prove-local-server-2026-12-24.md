---
title: A localhost DATABASE_URL does not prove the database server is on this machine
track: knowledge
category: conventions
module: server
tags: [security, database, harness, scripts, prod-safety, fail-closed, port-forward, privacy]
applies_to: ["scripts/feedback-review*.ts", "server/scripts/**/*.ts"]
created: '2026-12-24'
---

# A localhost DATABASE_URL does not prove the database server is on this machine

## Rule

When a script must only touch a local database (it prints user data, or does
something irreversible), a URL-host check is a first gate, not the proof. A
port-forward to a remote server has a `localhost` URL. Ask the connected server
something only a server on this machine can answer, and refuse when the answer
cannot be proved.

`scripts/feedback-review.ts` reads `data_directory` and
`pg_read_file('postmaster.pid')` from the server, then compares that text with
the file at the same path on this machine.

## Why

- `inet_server_addr()` does not separate the cases: a tunnel that ends on the
  remote host's loopback reports loopback, and a Unix socket reports NULL.
- Comparing `pg_postmaster_start_time()` with the start time in
  `postmaster.pid` needs a tolerance: they differed by about 6 seconds on the
  developer Mac (Postgres 18). Comparing the whole file needs none.

## Exceptions

`pg_read_file` needs a superuser, or a role granted EXECUTE on it (membership of
`pg_read_server_files` does not grant that), and the data directory must be readable. A database in a container, or a restricted role, is
refused and needs the script's explicit override flag. Tests mock the query: CI
cannot be assumed to read its Postgres data directory.

## Related Files

- `scripts/feedback-review.ts`
- `scripts/feedback-review-utils.ts`
- `server/storage/chat-feedback-review.ts`

## See Also

- [Fence a prod-dangerous operation at its call site](fail-closed-guard-at-dangerous-op-call-site-2026-06-25.md) — the URL-host gate this adds to
