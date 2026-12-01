# British Auction RFQ system

## Architecture

```mermaid
flowchart LR
    Supplier[Buyer / Supplier browser] --> UI[Next.js App Router pages]
    UI -->|JSON HTTP / two-second polling| API[Next.js API route handlers]
    API --> Rules[Auction rules and ranking]
    API -->|Prisma transactions| DB[(PostgreSQL)]
    Rules --> API
```

One Next.js application serves auction listing, RFQ creation, auction details, and the API under `/api`. App Router pages render the existing React screens; native route handlers call the shared auction services. The API owns validation, decimal calculations, server time, rankings, and extensions. PostgreSQL persists RFQs, suppliers, immutable bid history, and activity logs. No authentication or ordinary RFQ workflow is included in this assignment.

UI routes live in `src/app`; interactive components in `src/components`; transaction and validation code in `src/server`; schema and migrations in `prisma`. Prisma is created lazily and reused across requests. The database schema, migration ID, and public API contracts are preserved during the move from Express/Vite to Next.js. API reads explicitly disable caching so polling sees current bids and deadlines.

## Bid processing

1. Validate the request's carrier, charges, transit days, and validity date.
2. Start a transaction; acquire `SELECT ... FOR UPDATE` on the RFQ row.
3. Read its current state and database `clock_timestamp()` **after acquiring the lock**. Accept only `start <= time < current close` and `time < forced close`.
4. Resolve the supplier by whitespace-normalized, case-insensitive carrier name within that RFQ. A repeat quote must strictly lower its own previous total.
5. Calculate ranks before the quote, insert the quote, and calculate ranks afterward.
6. Evaluate the configured trigger in `[current close − X minutes, current close)`.
7. If triggered, set `current close = min(current close + Y minutes, forced close)`. Write an extension event only when the deadline actually moves.
8. Persist bid and extension events and commit together. Any failure rolls back the entire transaction.

The row lock serializes competing requests for the same RFQ while different RFQs remain independent. All bid-writing code follows this lock discipline. RFQ details and listing use repeatable-read snapshots to avoid mixing pre-extension and post-extension data.

## Rules and defaults

- Single selected trigger: any bid received, any existing supplier rank changed, or existing L1 replaced by another supplier.
- First bid establishes ranks; it does not count as a rank change. A new entrant counts when it moves an existing supplier's rank.
- Each supplier's current quote is its latest accepted quote. Since repeat quotes strictly decrease, it is also that supplier's lowest quote. All earlier quotes remain in history.
- Total = freight + origin + destination. Database and backend arithmetic use decimal values, never floating point. The API accepts monetary strings; frontend totals are indicative until accepted by the API.
- Equal totals sort by earlier submission, then bid ID. Sequential ranks are L1, L2, L3, and so on.
- Before start, the listing uses Active with the start time visible and submission disabled, preserving the assignment's three statuses.
- At the current deadline: Closed if the deadline is before forced close; Force Closed if an extension reached forced close. A normally closed auction stays Closed when the forced time later passes.
- No scheduler is needed for correctness. Status is derived on reads; every write checks the authoritative database clock. The frontend polls every two seconds and updates its countdown every second using a server-time offset.
- UTC timestamps are displayed in browser-local time. Pickup/service and quote-validity fields are calendar dates. Quotes share one currency; no exchange conversion is performed.
- X and Y are positive integer minutes. Dates must be valid, start must precede initial close, and forced close must strictly follow initial close. Extensions may equal forced close.

## API contract

| Method | Path | Response |
| --- | --- | --- |
| POST | `/api/rfqs` | 201: created RFQ |
| GET | `/api/rfqs` | `{ serverTime, auctions: [...] }`, including status, lowestBid, and bidCount |
| GET | `/api/rfqs/:id` | RFQ, serverTime, status, rankings, all bids, activityLogs |
| POST | `/api/rfqs/:id/bids` | 201: `{ bid, extended, currentCloseAt, serverTime }` |
| GET | `/api/health` | Database connectivity check |

RFQ creation fields: `referenceId`, `name`, `bidStartAt`, `bidCloseAt`, `forcedCloseAt`, `serviceDate`, `triggerWindowMinutes`, `extensionMinutes`, `triggerType`. Trigger values: `BID_RECEIVED`, `ANY_RANK_CHANGE`, `L1_CHANGE`. All created RFQs have British Auction enabled.

Quote fields: `carrierName`, `freightCharges`, `originCharges`, `destinationCharges`, `transitTimeDays`, `validUntil`. Monetary fields are decimal strings with at most two fractional digits. Timestamp fields are ISO 8601 strings with a timezone; date fields use YYYY-MM-DD.

Errors use `{ message, fields? }`: 400 for invalid input, 404 for missing RFQs, 409 for duplicate references, invalid repeat bids, or auctions unavailable for bidding; 500 for unexpected server failures. Detailed internal errors stay in server logs.

## Success metrics

Bid history supports measuring bids per RFQ and comparing opening vs final lowest prices. Original and current deadlines plus extension logs identify extended vs non-extended auctions. These stored facts support analysis of the assignment's success metrics; no analytics dashboard or causal price-improvement claim is included.
