# mylab

pnpm monorepo:

| Path              | What                                                   |
| ----------------- | ------------------------------------------------------ |
| `apps/api`        | Express 5 + TypeScript API, Drizzle ORM on Postgres    |
| `apps/web`        | React + Vite + TypeScript                              |
| `packages/shared` | Zod schemas, DTO types and constants used by both apps |

Tooling: TypeScript 7, [Biome](https://biomejs.dev) for lint + format, Vitest for tests.

## Prerequisites

- Node.js 22+ and pnpm (`npm install -g pnpm`)
- Docker (Docker Desktop on Windows)

## First-time setup

```sh
pnpm install
cp apps/api/.env.example apps/api/.env      # PowerShell: Copy-Item apps/api/.env.example apps/api/.env
pnpm db:up                                   # Postgres on 127.0.0.1:5432, pgAdmin on http://localhost:5050
pnpm db:migrate
pnpm seed:admin -- --username admin --display-name "Administrator"
```

`seed:admin` prompts for the password (hidden) or reads `SEED_ADMIN_PASSWORD`.
The admin must change the password on first login.

## Development

```sh
pnpm dev          # api on http://127.0.0.1:4000, web on http://localhost:5173
```

The web app calls `/api/*`, and Vite proxies those requests to the API, so the browser
sees a single origin. If you later run the API inside Docker on Windows, use WSL2 or
enable polling for hot reload.

| Command                        | Does                                                           |
| ------------------------------ | -------------------------------------------------------------- |
| `pnpm check` / `check:fix`     | Biome lint + format check (and fix)                            |
| `pnpm typecheck`               | `tsc --noEmit` in every package                                |
| `pnpm test`                    | API integration tests against the `mylab_test` DB              |
| `pnpm build`                   | Build api (tsup) and web (vite)                                |
| `pnpm db:generate -- --name x` | Generate a migration after editing `apps/api/src/db/schema.ts` |
| `pnpm db:migrate`              | Apply pending migrations                                       |
| `pnpm db:down`                 | Stop the containers (data is kept in a volume)                 |

Tests need the containers running. They migrate and truncate the `mylab_test` database,
which is created on first start of the Postgres volume. If your volume predates that,
run `docker compose exec postgres createdb -U mylab mylab_test`.

## Auth design

- Users are created by an admin and log in with a username (no email). They are deactivated, never deleted.
- Passwords are hashed with argon2id (`@node-rs/argon2`, 19 MiB / 2 passes).
- Sessions live in Postgres. Only the SHA-256 of the token is stored. The cookie is
  `httpOnly`, `SameSite=Lax`, and `Secure` in production (it becomes `__Host-mylab_sid`).
  Sessions slide to 8h from the last activity.
- Middleware: `requireAuth` (blocks users with a pending password change except on allowed
  routes), `requireRole`, and an Origin/Referer check on all state-changing `/api` requests.
- Lockout: the account locks for 15 min after 5 consecutive failures. Logins are also rate-limited per IP.
- `audit_log` is append-only: a database trigger rejects UPDATE and DELETE.
