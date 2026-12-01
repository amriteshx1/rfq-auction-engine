# British Auction RFQ system

A single Next.js application for RFQ creation, open supplier quotes, L1/L2/L3 ranking, automatic auction extensions, forced closure, and an activity trail.

## Architecture and deliverables

- Next.js App Router pages in `src/app` and interactive screens in `src/components`
- Next.js API route handlers in `src/app/api`, with auction transactions in `src/server`
- PostgreSQL schema and unchanged migration history in `prisma`
- [HLD and architecture diagram](docs/HLD.md), [schema design](docs/SCHEMA.md), [deployment guide](docs/DEPLOYMENT.md), and [verification notes](docs/VERIFICATION.md)

The UI and API share one application, one domain, one package.json, and one deployment. The API paths remain `/api/health`, `/api/rfqs`, `/api/rfqs/:id`, and `/api/rfqs/:id/bids`.

## Run locally

Requirements: Node.js 24 LTS and PostgreSQL 17 (or Docker Desktop running).

Copy `.env.example` to `.env` and set `DATABASE_URL`. For the local Docker database:

```sh
docker compose up -d
npm ci
npm run db:migrate
npm run dev
```

Open [localhost:3000](http://127.0.0.1:3000). Next.js serves both pages and API routes. Prisma Client is generated during installation and builds. Dates and times are entered and shown in the browser's local timezone; stored timestamps use UTC.

Create an RFQ whose start time is in the past to try bidding immediately. Set close within the trigger window to exercise extensions. All RFQs are British Auctions; no login is required. The normalized carrier name identifies a supplier within an RFQ, and repeat quotes must lower that supplier's previous total. Quotes share one currency.

## Deploy on Vercel

Import the repository root (`./`) with the **Next.js** framework preset and Node.js **24.x**. Add `DATABASE_URL` as a server-side environment variable. The root `vercel.json` selects the production build command; no Services configuration or API proxy is required.

Production builds apply checked-in migrations before building the Next.js app. The schema and migration IDs are unchanged, so existing RFQs and quotes remain compatible. See [deployment instructions](docs/DEPLOYMENT.md) for switching an existing project from Services to Next.js.

## Verify

```sh
npm test
npm run build
```

The unit suite covers ranking, decimal totals, all three triggers, timing boundaries, repeated extensions, validation, and forced-close caps. Set `TEST_DATABASE_URL` to a separate migrated PostgreSQL database to enable the six database/route-handler integration tests. They remove only records created by the suite.

With the application running against a separate test database:

```sh
npx playwright install chromium
npm run test:e2e
```

Browser tests use isolated headless Chromium on desktop and an emulated mobile viewport. They exercise the real Next.js pages and API routes, polling, validation, all triggers, ranking, history, normal/forced closure, error recovery, responsive layout, keyboard access, and axe accessibility audits. Screenshots and reports are saved under `.local`.

`npm run start` serves the production build; `npm run typecheck` checks TypeScript independently.

## Design and dependency notes

The frontend follows [Unslop by Damir Sokolovsky](https://github.com/heydamir/unslop), CC BY 4.0: neutral surfaces, readable IBM Plex typography, aligned quote amounts, and a marked forced deadline.

The Prisma dependency tree still has the Effect ReDoS advisory recorded in the verification notes. This remains a dependency limitation; passing application tests is not a passing dependency audit.
