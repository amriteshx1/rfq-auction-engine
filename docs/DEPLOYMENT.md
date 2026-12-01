# Deploy the Next.js app to Vercel

This repository contains one Next.js application. Pages and API route handlers deploy together at the repository root. There are no separate frontend/backend services, bindings, Vite proxy, or Express server.

## Project settings

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Root directory | `./` |
| Framework preset | **Next.js** |
| Node.js version | **24.x** |
| Build command | Next.js default (`npm run build`) |
| Output directory | Next.js default; remove previous `dist` overrides |
| Install command | Default, or `npm ci` |

If the project was previously imported with the Services preset, update its framework to Next.js and clear old service/build/output overrides before redeploying the latest `main`. If creating a new project, import the repository root rather than selecting a subdirectory. The old `backend` and `frontend` applications have been removed.

## Database

Set `DATABASE_URL` to the hosted PostgreSQL connection string in Vercel's Production environment variables. It is a server-side secret and must not have a `NEXT_PUBLIC_` prefix. Use the provider's TLS-enabled connection string.

App queries use `DATABASE_URL`. Prisma migrations use `DIRECT_URL` when set, then `DATABASE_URL_UNPOOLED`, then `DATABASE_URL`. For Neon, copy the direct connection string from the Connect dialog with connection pooling turned off and set it as `DIRECT_URL` when running migrations.

Deployments build the app without running migrations. Before using the deployed app, run `npm run db:migrate` separately with `DIRECT_URL` set to the direct connection. The existing migration is preserved without changes; do not reset a deployed database.

Prisma uses an advisory lock during migration. If it times out, check for another active migration or a stuck database session; do not disable the lock or reset the database.

For Preview deployments, use a separate database where possible and migrate it explicitly with `npm run db:migrate`. Previews do not automatically migrate a potentially shared production database. Environment variable changes take effect on a new deployment.

The Prisma client is created lazily at request time and reused across requests. The app can compile pages without opening a database connection; live API requests still require a reachable database.

## Verify the deployment

1. Open `/` and `/rfqs/new` directly; both should load normally.
2. Open `/api/health`; expect `{"status":"ok"}`.
3. Open `/api/rfqs`; expect `{ serverTime, auctions }`.
4. Create an RFQ, submit quotes, and verify rankings, deadline extensions, history, and activity.
5. Refresh an auction details URL directly. Next.js handles the route without a custom SPA fallback.

No public API hostname or CORS configuration is needed because the browser calls `/api` on the same deployment.

## Build troubleshooting

- Check the first error in the deployment log.
- Database errors: confirm the environment scope, endpoint, TLS settings, and migration result. Do not reset a deployed schema.
- `P1002` while acquiring `pg_advisory_lock`: confirm migration logs show the direct endpoint (without `-pooler`), and check whether another deployment is migrating the same database. Runtime pooling is configured separately from the Prisma CLI.
- Dependency/native package errors: use the checked-in lockfile and a clean install. When regenerating a lockfile, use a clean dependency tree and retain Linux and Windows optional packages.
- A deployment built as Services or with a `dist` output override must be switched to Next.js at root `./`.

References: [Next.js deployment](https://nextjs.org/docs/app/getting-started/deploying), [Next.js on Vercel](https://vercel.com/docs/frameworks/full-stack/nextjs), and [Prisma on Vercel](https://www.prisma.io/docs/orm/v7/prisma-client/deployment/serverless/deploy-to-vercel).
