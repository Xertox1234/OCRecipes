#!/usr/bin/env bash
# Starts the Postgres that ships on GitHub's ubuntu-26.04 runner and creates the
# CI database, with nothing to download. It replaces a `services: postgres`
# container: pulling that image failed jobs before any test ran, first on Docker
# Hub's rate limit (#2387), then on the AWS public mirror's ("Data limit
# exceeded", 2026-12-24).
#
# Usage: DATABASE_URL=postgresql://ocrecipes:ocrecipes@localhost:5432/ocrecipes_test \
#          bash scripts/ci/start-postgres.sh
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must be set}"
PG_MAJOR=18 # production's major version (Railway)

# Fail plainly if a runner image stops shipping this major, instead of testing
# on another version unnoticed.
if [ ! -d "/etc/postgresql/$PG_MAJOR/main" ]; then
  echo "::error::No Postgres $PG_MAJOR on this runner image. Found: $(ls /etc/postgresql 2>/dev/null | tr '\n' ' ')"
  exit 1
fi

# Before the server starts, so the server can use the locale.
if ! locale -a | grep -ix 'en_US.utf8' >/dev/null; then
  sudo locale-gen en_US.UTF-8
fi

sudo systemctl start "postgresql@$PG_MAJOR-main.service"
for _ in $(seq 1 30); do
  if pg_isready -q -h localhost -p 5432; then break; fi
  sleep 1
done
pg_isready -h localhost -p 5432

# What the official image gave us: a superuser role that owns the database, and
# en_US sorting (the runner's own cluster default can differ).
sudo -u postgres psql -v ON_ERROR_STOP=1 -q <<'SQL'
CREATE ROLE ocrecipes LOGIN SUPERUSER PASSWORD 'ocrecipes';
CREATE DATABASE ocrecipes_test OWNER ocrecipes TEMPLATE template0 ENCODING 'UTF8' LOCALE 'en_US.UTF-8';
SQL

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
  -c "CREATE EXTENSION IF NOT EXISTS pg_trgm;" \
  -c "SELECT version(), datcollate FROM pg_database WHERE datname = current_database();"
