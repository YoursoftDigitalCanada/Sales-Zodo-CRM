# Sales Proposal compatibility

For Sales CRM tenants, `Quote` remains the compatibility source of truth for
amounts, line items, signing status, the user-facing Quote ID, Contract
`quoteId`, and existing Quote public links. The intended one `Proposal` row per Quote is the
tenant-scoped mirror for Deal, Contact, and Sales automation context. The
Proposal API and Proposal public links continue to use their own existing IDs
and tokens. Roofing tenants keep their separately gated legacy workflow.

Sales creation and lifecycle writes lock the Quote row before the Proposal row.
Creation, send, accept, decline, and first-view `proposal.*` events are enqueued
in the same transaction as their database state change. Outbox consumers must
still be idempotent. Sales does not emit the legacy `quote.*` or
`proposal.generated` automation events.

## Remaining non-atomic work

- SMTP/SMS delivery happens outside the database transaction. A durable
  delivery claim and a pre-reserved public token reduce retry duplicates and
  broken links, but a process crash between provider acceptance and recording
  the claim can still send twice. Provider-level idempotency or a leased
  delivery job is needed for a stronger guarantee.
- Quote signature reminders are stored in an in-memory map and are lost on
  restart. Activity logging and some PDF/file side effects also happen outside
  the lifecycle transaction. Proposal-link signing records signature evidence
  on both rows, but accepted PDF artifacts still need a single reconciled
  storage policy. Legacy roofing events remain transient.
- Existing Sales Quotes without a Proposal mirror keep their Quote IDs and
  public links. A missing mirror is created on a later supported write, but
  historic events are not reconstructed automatically.

## Historical mirror audit

Run `npx ts-node scripts/proposal-mirror-repair.ts --tenant-id=<tenant-id>`
against a reviewed non-production snapshot first. The dry run inventories
missing and duplicate mirrors, linked Deals, Contracts, Invoices, documents,
reminders, signed contracts, and cross-tenant references. `REVIEW` findings
are never changed automatically. The report hash covers the complete finding
set; retain the report for human review.

Only after resolving every `REVIEW` finding, a tenant administrator can apply
missing-mirror creation with `--apply --confirm-tenant=<tenant-id>
--operator-user-id=<admin-user-id> --reviewed-report-sha256=<dry-run-hash>`.
Each Quote is locked and rechecked in its own transaction before creation,
with an audit log recording the reviewed hash. An existing aligned mirror is
left alone, and no historical delivery or automation events are replayed.
Apply can be partial if a later Quote changes; rerun the dry run and review a
new hash before retrying. This is not a production-data migration approval.

## Data migration before a canonical model switch

1. Inventory Sales Quotes with zero or multiple Proposal rows per
   `(tenantId, quoteId)`. Resolve duplicates by preserving every externally
   referenced Proposal ID and public token; do not silently delete rows.
2. Backfill missing mirrors in tenant-scoped transactions after validating
   Deal, Contact, Client, and Lead ownership. Map Quote status and timestamps
   without replaying historic customer email or automation events.
3. Reconcile Quote/Proposal status, Deal links, and signed artifacts in a
   staging clone. Add a unique `(tenantId, quoteId)` constraint only after
   duplicates are resolved. This module does not change schema or migrations.
4. Keep Quote IDs and Quote public-token routing until the Sales UI, Contract
   relation, external API clients, and old links are explicitly migrated with
   compatibility redirects or aliases. Verify counts and rollback on a
   production-like snapshot before changing the source of truth.
