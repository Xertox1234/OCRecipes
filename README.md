# OCRecipes

OCRecipes is a mobile nutrition tracking app: scan food barcodes and labels with your camera, track nutritional intake, plan meals with recipes, and get AI-powered nutrition advice via chat.

## Stack

- **Frontend** — Expo SDK 54, React Native 0.81, React 19, React Navigation v7, TanStack Query v5, Reanimated 4
- **Backend** — Express.js 5 with TypeScript, Drizzle ORM, PostgreSQL, JWT auth (bcrypt)
- **Shared** — TypeScript types, Drizzle schema, and Zod validation shared between client and server (`shared/`)

The repo is a monorepo: `client/` (Expo app), `server/` (Express API), and `shared/` (code used by both).

## Quick Start

Prerequisites: Node.js 18+, PostgreSQL 13+, and (for native camera builds) Xcode. See [docs/DEV_SETUP.md](docs/DEV_SETUP.md) for the full setup, including required environment variables (`DATABASE_URL`, `JWT_SECRET`, API keys).

```bash
# Install dependencies
npm install

# Push the database schema (first run only, enable pg_trgm — see DEV_SETUP)
npm run db:push

# Start the Express backend (port 3000)
npm run server:dev

# Build and run in the iOS Simulator (recommended for camera features)
npx expo run:ios

# Or run via Expo Go (simpler, but camera is unavailable)
npm run expo:dev
```

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — system overview, data flow, and directory layout
- [docs/API.md](docs/API.md) — REST API reference (routes, auth, request/response shapes)
- [docs/DATABASE.md](docs/DATABASE.md) — database schema and table relationships
- [docs/FRONTEND.md](docs/FRONTEND.md) — client architecture, navigation, and state management
- [docs/DEV_SETUP.md](docs/DEV_SETUP.md) — environment setup, iOS/Android, and troubleshooting
- [docs/USER_GUIDE.md](docs/USER_GUIDE.md) — feature walkthrough from a user's perspective
- [docs/ROADMAP.md](docs/ROADMAP.md) — planned work and direction

## How this repo is built

Most of the code is written with [Claude Code](https://claude.com/claude-code) working inside a set of guardrails that live in the repo. If you are here for the app, `client/`, `server/` and `shared/` are what matter, and the folders below can be skipped.

- [.claude/](.claude) — hooks, agents and skills that guard git, gate merges and run reviews
- [docs/rules/](docs/rules) — binding coding rules per domain
- [docs/solutions/](docs/solutions) — short write-ups of past bugs and fixes; a hook feeds the relevant ones to the agent when it edits matching files, and CI checks their format
- [todos/](todos) — open work items; `todos/archive/` keeps the recently finished ones
- [docs/superpowers/](docs/superpowers) — recent design specs and plans; history, not instructions
- [docs/AI_WORKFLOW.md](docs/AI_WORKFLOW.md) — how the review and merge gates fit together
