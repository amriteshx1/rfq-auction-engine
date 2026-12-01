# Deploy to Vercel

This repository deploys as one Vercel Services project: Vite at `/`, Express at `/api`, and PostgreSQL hosted separately. The root `vercel.json` defines both services and their build commands. API routing preserves the `/api` prefix; frontend routes under `/rfqs` fall back to `index.html` on direct navigation and refresh.

There are no internal HTTP service calls and no bindings to declare. The Vite service emits static browser assets; the browser calls the public `/api` routes on the same origin. The backend calls PostgreSQL using `DATABASE_URL`, not another Vercel service. If a server-rendered service is introduced later, declare its binding on that caller and read the injected URL at runtime. The localhost proxy in `frontend/vite.config.ts` is for `npm run dev` only and is not used in a production build.

## Vercel import settings

| Setting | Value |
| --- | --- |
| Repository branch | `main` |
| Root directory | `./` |
| Application preset | Services |
| Node.js version | 24.x |
| Service configuration | Use the committed `vercel.json` |

Import the whole repository as one project. Leave global build/output overrides unset: the backend and frontend have their own service settings. The frontend builds to `dist` within its service root; the backend exports its Express app from `backend/src/index.ts`. Local `npm run dev` still starts a port listener.

## Database and environment

Set `DATABASE_URL` to the hosted PostgreSQL connection string in Vercel's project environment variables for Production. This is a server-side secret, not a `VITE_` variable, and should never be committed. Use the provider's TLS-enabled connection string. Docker and local `.env` files are not deployed as a database service.

Production backend builds apply checked-in migrations with `prisma migrate deploy`, then generate the Prisma client and compile TypeScript. This makes the initial tables available on the first production deployment and applies later checked-in migrations on subsequent builds. A migration failure stops the build.

For Preview deployments, configure a separate database if possible. Previews do not apply migrations automatically. Migrate their target database explicitly with `npm run db:migrate` after setting its `DATABASE_URL` in your shell. If Production and Preview intentionally share a database, they also share all RFQs and bids.

## Deploy and verify

1. Ensure Vercel has the latest `main` commit and Production `DATABASE_URL`.
2. Click Deploy, or Redeploy if the project was already imported. New environment values require a deployment to take effect.
3. Open `/api/health`; expect `{"status":"ok"}`. This checks the database connection.
4. Open `/api/rfqs`; expect JSON containing `serverTime` and `auctions`, confirming the schema is available.
5. Open `/rfqs/new` directly and refresh it. Create an RFQ, submit quotes, and check rankings, extensions, and the activity log.

If the build fails, check the first error in the backend service log. Missing `DATABASE_URL`, database connectivity/TLS, and migration errors must be resolved before the backend can serve traffic. Do not run a schema reset on a deployed database.

### Native build dependencies

The lockfile includes Rollup and esbuild optional packages for Linux and Windows. Vercel's Linux build needs `@rollup/rollup-linux-x64-gnu`; a lockfile regenerated from an existing Windows `node_modules` tree can accidentally omit it. Regenerate a lockfile from a clean dependency tree, retain all platform entries, and verify a clean Linux `npm ci` and build before committing it. Avoid regenerating the lockfile while retaining an existing platform-specific dependency tree.

Reference: [Vercel Services](https://vercel.com/docs/services), [service routing](https://vercel.com/docs/services/routing), [Express deployment](https://vercel.com/docs/frameworks/backend/express), and [Prisma on Vercel](https://www.prisma.io/docs/orm/v7/prisma-client/deployment/serverless/deploy-to-vercel).
