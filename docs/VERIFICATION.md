# Browser and design verification

## Frontend design

Direction: an exact, practical procurement workspace drawn from freight tender sheets. The leading quote and forced deadline carry emphasis; navigation and other chrome remain neutral.

- Spacing: consistent control heights and section padding, compact navigation, aligned table amounts.
- Color: neutral surfaces, three text roles, one restrained green accent; semantic orange for forced closure.
- Icons: one line-icon family, reduced decorative icons and removed button arrows.
- Copy: RFQ, supplier, and deadline terminology replaces promotional copy.
- Type: IBM Plex Sans and Mono, sentence-case labels, readable dates and statuses, tabular amounts.
- Layout: a fluid desktop workspace and stacked mobile forms with contained table scrolling.
- Details: visible keyboard focus, separate labels and descriptions, field errors, L1 highlighting, and a marked forced deadline.
- Visuals: actual quote rankings and deadline information provide the visual emphasis; no generated decorative imagery.
- Motion: color transitions only, with reduced-motion support.

Guidance and attribution: [Unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky, CC BY 4.0.

## Browser verification

Result: **18 browser tests passed** (nine scenarios on each viewport), **43 backend/configuration tests passed**, production builds passed, and axe reported no WCAG A/AA violations across the three tested screens at either viewport.

Migration configuration regression tests verify the direct Neon endpoint, explicit/integration URL overrides, preserved credentials/TLS/schema parameters, unchanged runtime pooling, local database support, and errors without credential disclosure. Production migration commands keep advisory locking enabled and retry only advisory-lock `P1002` timeouts.

The single Next.js application also passed a clean Node 24 Linux install and production build. Its relocated migration hook reported no pending migrations against the existing local test schema. The built app returned 200 for `/`, `/rfqs/new`, `/api/health`, and `/api/rfqs`, and JSON 404 for an unknown API route. Existing schema and migration contents were checked against the previous revision and are unchanged.

The executable suite is `e2e/auctions.spec.ts`, using isolated headless Chromium with temporary profiles against the single Next.js app. It does not control the user's Chrome window. Each scenario runs at a 1440px desktop viewport and a 390px mobile viewport with Asia/Kolkata time. Database integration tests in `src/server` exercise the same Web Request/Response handlers used by the Next.js API routes; browser tests cover their HTTP routing.

| Scenario | Checked behavior |
| --- | --- |
| RFQ creation | Required fields, valid creation, equal close/forced-close rejection, duplicate reference errors |
| Quotes and history | Decimal totals, repeat-bid rejection, supplier normalization, L1/L2 ordering, retained history |
| Bid trigger | Y added to current close; repeated extension; partial extension capped at forced close |
| Rank triggers | First bid establishes ranks; non-L1 changes differ from L1 changes; correct activity reasons |
| Window and ties | No extension outside X; equal totals preserve earlier supplier ordering |
| Scheduled / normal closure | Form opens at start, disables at close, later API submissions rejected |
| Forced closure | Capped deadline closes as Force Closed; later submissions rejected |
| Navigation and refresh | Listing filters, direct-route reload, missing RFQs, failed polling and recovery, cross-tab updates |
| Presentation and access | No page-level overflow, readable critical text, keyboard navigation, WCAG A/AA axe audits on all three screens |

Screenshots are saved to `.local/qa`; failure screenshots and traces go to `.local/test-results`, and the HTML report goes to `.local/playwright-report`.

The checks caught and resolved: help text becoming part of input names, insufficient sidebar-text contrast, and non-focusable scrollable tables. The move to Next.js preserves auction business rules, row locks, timestamp checks after lock acquisition, and all public API response shapes.

## Limits

Mobile testing uses device emulation. Firefox, Safari, physical devices, and load testing are not covered. Automated accessibility checks are supplemented by screenshot inspection but do not replace a full assistive-technology audit. The dependency advisory already recorded in README remains unresolved.
