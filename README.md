# British Auction RFQ system

A single Next.js application for RFQ creation, open supplier quotes, L1/L2/L3 ranking, automatic auction extensions, forced closure, and an activity trail.

## Assignment deliverables

| Required deliverable | Included in this submission |
| --- | --- |
| Simple HLD with architecture diagram | [Architecture and request flow below](#high-level-design-hld), plus the [detailed HLD](docs/HLD.md) |
| Schema design for database tables | [Table relationships and fields below](#database-schema-design), the [schema notes](docs/SCHEMA.md), [Prisma schema](prisma/schema.prisma), and [SQL migration](prisma/migrations/20261201000000_initial/migration.sql) |
| Backend code | [Next.js API route handlers](src/app/api) and [auction logic, validation, and database transactions](src/server) |
| Frontend code | [Next.js pages and layout](src/app) and [interactive forms, auction tables, and activity log](src/components) |

## High-level design (HLD)

The UI and API share one Next.js application, one domain, one package.json, and one deployment. PostgreSQL stores the auction state and bid history.

```mermaid
flowchart LR
    Browser[Buyer / supplier browser]
    subgraph App[Next.js application]
        Pages[App Router pages and React components]
        API[API route handlers]
        Rules[Validation, ranking, and extension rules]
        Data[Prisma transactions]
        Pages -->|JSON requests / 2-second polling| API
        API --> Rules
        Rules --> Data
    end
    Browser --> Pages
    Data --> DB[(PostgreSQL)]
```

### Responsibilities and bid flow

- **Frontend:** RFQ creation, auction listing, quote submission, supplier rankings, current/forced deadlines, and activity history. A countdown updates every second; auction data refreshes every two seconds.
- **API and auction services:** validate dates and quote fields, calculate decimal totals, rank suppliers, enforce bidding windows, and evaluate the selected extension trigger.
- **Database:** persist RFQs, suppliers, every accepted quote, and bid/extension events. Constraints protect date ordering, charge totals, and table relationships.

For each bid, the server locks the RFQ row in a transaction, reads database time **after acquiring the lock**, and rejects bidding before start or at/after the current close. It records the quote, compares supplier rankings before and after the bid, and evaluates the configured trigger against `[current close - X minutes, current close)`.

When the trigger matches:

```text
new close = min(current close + Y minutes, forced close)
```

The bid, any deadline change, and activity events commit together. Concurrent bids for the same RFQ are serialized by the row lock. Status is derived from server time: **Active** before the current close, **Closed** at an ordinary deadline, or **Force Closed** once the forced deadline is reached after extensions have pushed the current close up to it. A normally closed auction stays Closed when the forced time later passes.

| API | Purpose |
| --- | --- |
| `POST /api/rfqs` | Create an RFQ and its British Auction configuration |
| `GET /api/rfqs` | List auctions, lowest bids, deadlines, and status |
| `GET /api/rfqs/:id` | Fetch configuration, supplier ranks, quotes, and activity |
| `POST /api/rfqs/:id/bids` | Submit a quote and evaluate extensions atomically |
| `GET /api/health` | Check database connectivity |

See [the detailed HLD](docs/HLD.md) for API fields, trigger semantics, tie handling, and validation behavior.

## Database schema design

```mermaid
erDiagram
    rfqs ||--o{ suppliers : identifies
    rfqs ||--o{ bids : receives
    suppliers ||--o{ bids : submits
    rfqs ||--o{ activity_logs : records
    bids ||--o{ activity_logs : produces

    rfqs {
        uuid id PK
        varchar referenceId UK
        varchar name
        timestamptz bidStartAt
        timestamptz originalCloseAt
        timestamptz currentCloseAt
        timestamptz forcedCloseAt
        date serviceDate
        int triggerWindowMinutes
        int extensionMinutes
        enum triggerType
        timestamptz createdAt
    }
    suppliers {
        uuid id PK
        uuid rfqId FK
        varchar carrierName
        varchar normalizedName
    }
    bids {
        uuid id PK
        uuid rfqId FK
        uuid supplierId FK
        decimal freightCharges
        decimal originCharges
        decimal destinationCharges
        decimal totalPrice
        int transitTimeDays
        date validUntil
        timestamptz submittedAt
    }
    activity_logs {
        uuid id PK
        uuid rfqId FK
        uuid bidId FK
        enum eventType
        timestamptz occurredAt
        text reason
        timestamptz previousCloseAt
        timestamptz newCloseAt
    }
```

| Table | Design decisions |
| --- | --- |
| `rfqs` | Stores original and current close times separately. Trigger type is `BID_RECEIVED`, `ANY_RANK_CHANGE`, or `L1_CHANGE`; X/Y are positive integer minutes. Reference IDs are unique. |
| `suppliers` | Each supplier belongs to an RFQ. Unique `(rfqId, normalizedName)` identifies repeat quotes by case-insensitive, whitespace-normalized carrier name. |
| `bids` | Retains every accepted quote. All four monetary fields use `DECIMAL(18,2)`. Total equals freight + origin + destination charges. |
| `activity_logs` | Stores `BID_SUBMITTED` and `TIME_EXTENDED` events with their reason and timestamp. Previous/new close fields are nullable for bid events and required for extensions. |

- Database checks enforce `start < original close < forced close` and `original close <= current close <= forced close`. Extensions can equal, but never exceed, forced close.
- Composite foreign keys keep suppliers, bids, and activity events within the same RFQ. Bid charges are nonnegative, the total is positive, and transit time is positive.
- Indexes support RFQ listing, bid history by RFQ/time, supplier history, and chronological activity retrieval.
- Supplier rankings use each supplier's latest accepted quote; earlier quotes remain in history. Rankings and statuses are derived rather than stored as mutable columns.

See [schema notes](docs/SCHEMA.md) for key/index details, [the Prisma schema](prisma/schema.prisma) for the executable definition, and [the SQL migration](prisma/migrations/20261201000000_initial/migration.sql) for constraints.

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

Neon pooling stays enabled for application requests. Migration commands automatically use the matching direct Neon endpoint to support PostgreSQL advisory locks; `DIRECT_URL` or `DATABASE_URL_UNPOOLED` can override the migration connection. These values are server-side secrets.

## Verify

```sh
npm test
npm run build
```

The unit suite covers ranking, decimal totals, all three triggers, timing boundaries, repeated extensions, validation, forced-close caps, and pooled/direct migration connection selection. Set `TEST_DATABASE_URL` to a separate migrated PostgreSQL database to enable the six database/route-handler integration tests. They remove only records created by the suite.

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
