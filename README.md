# British Auction RFQ system

A simplified RFQ system with open supplier quotes, L1/L2/L3 ranking, configurable time extensions, forced closure, and an activity trail.

## Deliverables

- [HLD and architecture diagram](docs/HLD.md)
- [Database schema](docs/SCHEMA.md), Prisma schema, and SQL migration
- [Vercel deployment instructions](docs/DEPLOYMENT.md)
- Express / TypeScript backend in `backend`
- React / TypeScript frontend in `frontend`

## Run locally

Requirements: Node.js 24 LTS and PostgreSQL 17 (or Docker Desktop running).

```sh
npm install
docker compose up -d
```

Copy `backend/.env.example` to `backend/.env`. For an existing PostgreSQL instance, set DATABASE_URL to a database you created instead of starting Docker.

```sh
npm run db:generate
npm run db:migrate
npm run dev
```

Open http://127.0.0.1:5173. The frontend proxies `/api` to the backend on port 3001. Times are entered and shown in your browser's local timezone. Create an RFQ with a start time in the past to try bidding immediately. Set close within X minutes to exercise extensions.

All RFQs use British Auctions. No login is required; the normalized carrier name identifies a supplier within each RFQ. Quotes use one shared currency. Repeated quotes must lower that supplier's own previous total. This name-based identification is intended for the assignment, not authenticated supplier access.

## Verify

```sh
npm test
npm run build
```

Unit tests cover timing boundaries, all three triggers, ranking, decimal arithmetic, validation, repeated extensions, and forced-close capping. PostgreSQL HTTP integration tests additionally cover persistence, rollback, concurrent bids, deadline checks after waiting for locks, and errors.

To run integration tests, create a separate PostgreSQL database, apply the migration using its DATABASE_URL, then set TEST_DATABASE_URL to that same URL before running `npm test`. The suite removes only its own records. Without TEST_DATABASE_URL, integration tests are explicitly skipped.

PowerShell example (substitute your test database credentials):

```powershell
$env:DATABASE_URL = 'postgresql://rfq:rfq@localhost:5432/rfq_test?schema=public'
npm run db:migrate
$env:TEST_DATABASE_URL = $env:DATABASE_URL
npm test
```

The production builds are emitted to `backend/dist` and `frontend/dist`. `npm run start -w backend` starts the built API locally. For Vercel, use the committed Services configuration and follow [the deployment guide](docs/DEPLOYMENT.md). Production builds apply database migrations and regenerate the Prisma client automatically.

## Verification notes

All 33 unit and PostgreSQL HTTP integration tests pass, including concurrent bidding, all extension triggers, and deadline checks after lock contention. Both production builds pass. The frontend is verified in isolated headless Chromium on desktop and an emulated mobile viewport; the tests do not use an existing desktop browser profile.

### Browser verification

Start the app against a separate, migrated database using `DATABASE_URL` and `npm run dev`, then run:

```sh
npx playwright install chromium
npm run test:e2e
```

The browser suite creates RFQs and quotes in the running app's database. It covers RFQ creation, required fields, date validation, duplicate references, quote totals, lower repeat bids, rankings, ties, all three triggers, trigger-window boundaries, repeated/capped extensions, bid history, cross-tab polling, opening and closing transitions, disabled bidding, listing filters, route refresh, missing records, and network recovery. `E2E_BASE_URL` defaults to `http://127.0.0.1:5173`.

The desktop and mobile checks also audit WCAG A/AA accessibility with axe, check keyboard focus and horizontal overflow, and save screenshots of all three screens under `.local/qa`. The HTML report is saved under `.local/playwright-report`. Mobile results are Chromium device emulation, not a physical-device or Safari test.

### Design direction

The frontend uses neutral surfaces, readable IBM Plex typography, aligned decimal quotes, clear rank ordering, and a marked forced deadline. This refinement follows [Unslop by Damir Sokolovsky](https://github.com/heydamir/unslop), licensed under CC BY 4.0. Form labels and descriptions are separately associated with controls, and scrollable tables support keyboard focus.

The dependency audit currently reports the Effect ReDoS advisory through Prisma's configuration dependency (three package entries: `effect`, `@prisma/config`, and `prisma`). It remains present after upgrading Prisma to 7.10.1; npm's suggested automatic fix is a breaking downgrade. This remains an unresolved dependency limitation; it is not a passing audit result.
