# UniDesk

UniDesk is a modular-monolith campus IT service management platform built with Next.js, NestJS, Prisma, and PostgreSQL.

## Quick start

```bash
cp services/api/.env.example services/api/.env
# Replace the Neon URL placeholders with the actual direct and pooled URLs.
npm install
docker compose up --build
```

Open:
- Web: http://localhost:3000
- API: http://localhost:4000/api
- Swagger: http://localhost:4000/docs

## Demo credentials

| Role | Email | Password |
|---|---|---|
| Administrator | admin@unidesk.edu | Set by `DEMO_PASSWORD` |
| Technician | tech1@unidesk.edu | Set by `DEMO_PASSWORD` |
| Faculty | faculty1@unidesk.edu | Set by `DEMO_PASSWORD` |
| Student | student1@unidesk.edu | Set by `DEMO_PASSWORD` |

The development seed does not create or update Super Admin accounts. Create the initial Super Admin separately with `npm run admin:bootstrap`. Seeded demo users share the configured `DEMO_PASSWORD`; use a unique local-only value, never a production password. Login also accepts seeded institutional IDs such as `STU000001`, `EMP000002`, or `EMP000101`.

The demo data assigns Zoe Kim and Eli Stone to Infrastructure Support so team assignment can be tested with multiple technicians.

## Database

```bash
cd services/api
# First set the local-only safeguards and exact database target described below.
npx prisma migrate reset --skip-seed
npm run admin:bootstrap
npm run prisma:seed
```

`migrate reset --skip-seed` is destructive: verify `DATABASE_URL` points to the intended development database before running it. The reset command applies migrations without automatically seeding. Bootstrap and seeding require explicit opt-in flags and exact database targets; they refuse production mode. Seeding requires a strong `DEMO_PASSWORD`, creates missing demo accounts, leaves existing accounts untouched, and refuses mismatched known demo identities. It does not create or modify any Super Admin.

Set these local-only values in `services/api/.env` after confirming the development database target. The target format is `host:port/database` and must match the host and database in `DATABASE_URL`; these examples are placeholders:

```dotenv
UNIDESK_ALLOW_ADMIN_BOOTSTRAP=YES
UNIDESK_ADMIN_BOOTSTRAP_DATABASE_TARGET=localhost:5432/unidesk_dev
UNIDESK_ALLOW_DEMO_SEEDING=YES
UNIDESK_DEMO_DATABASE_TARGET=localhost:5432/unidesk_dev
DEMO_PASSWORD=ChangeMe_LocalDemo_2026!
```

`npm run admin:bootstrap` is one-time: it creates the initial Super Admin identity defined in the bootstrap transaction only if no Super Admin exists and its email/institutional ID are not already used. The initial account must change its password on first login.

### Neon connection configuration

The backend reads `services/api/.env`; this file is local-only and must not be committed. Copy `services/api/.env.example` to `services/api/.env`, then replace both URL placeholders with the corresponding Neon URLs while preserving their SSL parameters.

- `DATABASE_URL` is the Neon direct connection used by Prisma CLI commands and migrations.
- `DATABASE_URL_POOLED` is the Neon pooled connection used by NestJS runtime queries. Runtime startup fails if it is missing; it does not fall back to the direct URL.
- `JWT_SECRET` must be a strong, unique secret. Set production values in Render's environment configuration.
- `CORS_ORIGIN` should be the exact deployed frontend origin in production.
- `RESEND_API_KEY`, `EMAIL_FROM`, and `FRONTEND_URL` are backend-only settings for password-reset email. Use a Resend-verified sender/domain; set `FRONTEND_URL` to the local web origin during development and to the deployed frontend origin in production.

Do not expose database URLs through `NEXT_PUBLIC_*` variables or configure them in Vercel. Only the frontend API URL belongs in the frontend environment.

### Password reset

The backend sends reset links through Resend. Configure the three email variables in `services/api/.env` for local development and in Render's backend environment for production. Never put `RESEND_API_KEY` in the frontend environment. Resend must permit the configured `EMAIL_FROM` address; an unverified custom domain is not assumed to be send-capable. The forgot-password response is intentionally generic to avoid account enumeration and does not guarantee delivery.

The password-reset schema migration is additive. Review its SQL and then apply pending migrations explicitly from the backend directory:

```bash
cd services/api
npx prisma migrate deploy
```

Do not run this against Neon until you have reviewed the migration and approved applying it.

### Initial Super Admin bootstrap

After applying all reviewed Prisma migrations to the intended database, run this from the repository root in an interactive terminal:

```bash
npm run admin:bootstrap --workspace=services/api
```

The command uses the direct `DATABASE_URL` from `services/api/.env`, prompts for a strong password without echoing it, and creates the configured initial Super Admin with a forced password change at first sign-in. It refuses to run if any Super Admin exists or the specified email/institutional ID is already in use; it never promotes or overwrites an existing account. The regular development seed does not create a Super Admin. Do not execute this command until you have confirmed the target database and applied the reviewed migrations.

Check migration status without applying changes:

```bash
cd services/api
npm run prisma:status
```

The initial migration has been applied to Neon. Use the status command above to verify migration state; do not run `migrate dev` against production.

For local development, provide both connection variables in the backend `.env` file. Prisma configuration loads this file relative to the backend configuration, independent of the shell's working directory.

## Commands

```bash
npm run dev
npm run build
npm test
```

## Architecture

Frontend and API are separate applications in an npm monorepo. All database access is handled through Prisma. The API implements JWT authentication, role guards, incident assignment, activity/audit events, asset operations, approvals, notifications, and analytics endpoints.
