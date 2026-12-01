# Database schema

The executable definition is `prisma/schema.prisma`; the initial SQL migration includes database checks as well as Prisma-managed keys and indexes. Both schema and migration contents are preserved from the earlier implementation; the Next.js migration changes their location, not stored data.

```mermaid
erDiagram
    RFQ ||--o{ SUPPLIER : identifies
    RFQ ||--o{ BID : receives
    SUPPLIER ||--o{ BID : submits
    RFQ ||--o{ ACTIVITY_LOG : records
    BID ||--o{ ACTIVITY_LOG : produces
```

| Table | Fields and constraints |
| --- | --- |
| `rfqs` | UUID ID; unique reference (80 chars); name (200 chars); UTC start, original close, current close, forced close; service date; positive integer X/Y minutes; trigger enum; created timestamp |
| `suppliers` | UUID ID; RFQ foreign key; carrier display name and normalized name (200 chars); unique `(rfqId, normalizedName)` |
| `bids` | UUID ID; RFQ and supplier foreign keys; freight/origin/destination/total as DECIMAL(18,2); positive transit days; validity date; submission timestamp |
| `activity_logs` | UUID ID; RFQ and bid foreign keys; BID_SUBMITTED or TIME_EXTENDED enum; occurrence timestamp; reason; nullable previous/new close timestamps |

Composite foreign keys ensure a bid belongs to a supplier within the same RFQ, and each activity points to a bid in the same RFQ. References are restricted on delete; quotes and activity are not editable through the API.

Database checks enforce start < original close < forced close, original close <= current close <= forced close, positive X/Y, nonnegative component charges, positive total equal to the component sum, positive transit time, and well-formed extension log timestamps. The strict original-close validation stays valid after current close reaches forced close.

Indexes cover RFQ creation order, RFQ bid retrieval by time/ID, supplier bid history, and chronological RFQ activity. Supplier uniqueness also supports name resolution during quote submission.

Current supplier rankings are computed from bids and never stored as mutable rank columns. Status and lowest bid are derived, avoiding stale persisted values after deadlines or supplier improvements. The original deadline remains immutable while extensions update only the current deadline.
