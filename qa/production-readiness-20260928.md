# Sales CRM Production Readiness QA

## 2026-09-29 Disposable Release QA (release0929; No Deployment)

**Scope and verdict:** local QA frontend `127.0.0.1:4177`, API `127.0.0.1:3001`, and database `sales_crm_qa_20260929_release` only. The new-record browser lifecycle reached a balanced partial payment, but this is **not production GO**. No external email, contract send/sign, live payment gateway, production record, commit, push, or deployment was used.

### Separate Release Checks

These results were supplied by the concurrent release QA work; this lifecycle task did not rerun those suites. A read-only query in this task independently counted **81 applied, non-rolled-back migrations** in the named disposable database.

| Check | Supplied result |
| --- | --- |
| Disposable Prisma | 81 migrations applied; client generation, migration status, and strict schema verification passed. |
| Browser route sweep | 55 visits, 0 errors after the per-user limiter was raised to 4,000/min; Sales tenant legacy routes returned 403. |
| Authenticated rate limit | 110 requests for each of two QA identities returned 200. This tests that workload, not abuse protection at other rates. |
| Organization create transaction | Earlier disposable DB/API probe `qa/tests/organization-create-transaction.mjs` found company, contact, and outbox creation atomic; beta could not read the new records, and a forced Contact insert failure rolled back all three. Supplementary evidence, not part of this browser run. |
| Frontend final | Full 42 files/142 tests passed after the Lead conversion-state edit; `npx tsc --noEmit -p tsconfig.app.json` and exact `npm run build` (including corporate-site prebuild) passed. Lint exited 0 with 52 warnings. |
| Backend interim | Full-suite attempt had 164 passing items and 2 transient compile failures while security code was being edited. |
| Backend final | Integrated full run: 169/169 suites, 1,365 passed, 4 todo; backend build passed. After the bounded per-user rate-limit increase, its 2 focused suites/4 tests and the backend build passed. Clean CI will repeat the full suite on the final commit. |
| Deployment safety | `node deploy/test-sales-deploy.mjs`: 25/25 local disposable release/rollback cases passed. This does not verify the current production backup or provider behavior. |

### Chrome Lifecycle Evidence

`qa/tests/disposable-lifecycle-smoke.mjs` used the seeded alpha QA login through Chrome, blocked non-loopback browser requests, and performed writes through the UI. The journey was resumed on the same synthetic lead after script-selector corrections; it was not one uninterrupted run from an empty tenant. Two earlier retry leads, `a57297a2-d06c-42df-b955-849fad2daab2` and `67399cd4-b134-4e95-a176-3df6c5a90336`, remain `NEW` in the disposable DB and were not cleaned up. The post-fix CAD 123.45 Proposal branch ran from the already-qualified Lead/Deal through Bookkeeping in one browser session; the final idempotent readback run exited 0 with 11 PASS, 0 FAIL.

| Stage | Observed record and result |
| --- | --- |
| Lead -> account/contact/deal | Lead `e54899be-e0a6-4162-b32d-3e472284af51` (QUALIFIED) linked Organization `2926c3fe-8996-4a73-a67f-43d971e12d8b`, Contact `d4b28166-cc5b-443c-8e24-6dab3a88ce40`, and Deal `75ef1e40-ed41-4872-be88-553f3a43e4dc`. Creation and qualification used browser controls; API readback checked links. |
| Proposal | After the concurrent `Quotes.tsx` rate-input fix, CAD 123.45 had no native `stepMismatch`; browser creation produced draft Quote `7eb53998-4107-4d8f-aaab-5d2fb83c4f20` (`QT-00002`), subtotal CAD 123.45, total CAD 139.50. Read-only SQL confirmed draft Proposal mirror `590f78e6-99ed-4d14-810f-1bb3d623d06c` linked to that Quote, Deal, and Organization. |
| Contract/Documents | Draft Contract `85383892-f05d-4930-8a90-459700e10568` (`CT-00002`) retained account, Contact, Deal, and Quote links. Its PDF was saved as Document `ed779620-157f-4109-8d05-aab5c5192ca2` and appeared in Documents with the Contract link. Repeating the save returned the same Document ID. |
| Invoice/Payment | Contract-derived Invoice `a6fe9bc9-d569-4658-ad4a-1ca260e6e498` (`INV-00002`) totaled CAD 139.50. The browser recorded manual BANK_TRANSFER payment `41ed117b-2f1f-4f29-b86c-38f7e90340ee` for CAD 12.34 with a synthetic reference; Invoice became PARTIALLY_PAID with CAD 127.16 due. Repeating contract invoice creation returned the same Invoice ID. No gateway collection was tested. |
| Bookkeeping | Exactly one POSTED payment-source transaction `0fbf6b28-128a-48f1-860b-59da39f69015` linked that payment. Journal `2183ad1a-4b7c-4594-b2c9-f3bf57d2441d` had CAD 12.34 debits and CAD 12.34 credits; the transaction was visible on the Bookkeeping page. |
| Isolation/safety | Seeded beta QA admin received HTTP 404 for all 10 alpha Lead, Organization, Contact, Deal, Quote, Contract, Invoice, Payment, Document, and journal detail reads. One Google Fonts request was blocked; no external API request, send/sign write, or browser page error occurred. |

**Resolved during QA (browser-verified):** a newly created Lead with status `NEW`, `converted=false`, linked account/contact, and no Deal had been displayed as **Converted** with Convert hidden. After the concurrent Lead detail fix, Chrome showed Convert on existing `NEW` lead `67399cd4-b134-4e95-a176-3df6c5a90336`, with no Converted banner or View Deal. The Convert dialog opened; it was canceled without submitting. Existing qualified Lead `e54899be-e0a6-4162-b32d-3e472284af51` showed View Deal and no Converted banner. The focused conversion-state unit tests passed 4/4 per the concurrent test run.

**Resolved during QA:** before the concurrent Quotes form edit, CAD 123.45 in the Proposal rate field set native `stepMismatch`, and clicking Create sent no POST. After that edit, the same rate persisted and the decimal branch completed. This task did not edit `Quotes.tsx`.

**Uncertified:** the browser accepted a manual partial payment against a draft, unsent Invoice; whether that is allowed for deposits needs an explicit business-rule decision. Recipient mail, legal signature, full payment/refund, real gateway settlement, provider-backed storage, and multi-worker effects were deliberately not exercised. Historical ledger/provider gates remain open; the final backend and frontend suites and builds passed.

## 2026-09-29 Production Release Attempt and Recovery

- Release `6c3e97a` passed clean CI and both isolated VPS builds. All 16 pending production migrations applied, and strict Prisma schema verification passed while preserving the two historical email backup tables. The new backend then failed its first PM2 reload because production lacked `ADMIN_JWT_SECRET` and `SETTINGS_ENCRYPTION_KEY`; the deployment withheld the new frontend. This was a **failed deployment**, not a successful release.
- The previous backend assets were restored with an atomic exchange. PM2 restarted the old backend under its previous Node 20 runtime, the process list was saved, and `https://salesapi.zodo.ca/api/health` again reported a healthy database. The previous frontend remained published. The migrations are now present in the live database; no historical bookkeeping backfill or data rewrite was performed.
- Forward fix: the release script validates production secrets after building and **before migration**. A dedicated settings encryption key can read existing tenant ciphertext created under the JWT access key, while new writes use the dedicated key. The old environment file was backed up root-only before any SMTP change. The no-reply SMTP environment was verified against Hostinger and is owner-only; the new admin/settings secrets are not yet present at this checkpoint.
- Focused key-rotation tests and backend TypeScript build passed; the deploy safety suite now has 25 passing cases, including a missing-secret pre-migration refusal. A local full-suite rerun hit `ENOSPC` in Jest's generated transform cache after 1,078 assertions passed; the task-specific cache was removed. Clean CI must pass again before another production attempt.

## 2026-09-29 No-Reply Mail and Release Verification

**Release scope:** new-record and system-mail corrections; historical bookkeeping remains unchanged for accountant review. Passing tests do not certify every Sales CRM module or legacy financial report.

- A fresh Hostinger snapshot of VPS `82.197.94.229` completed at **2026-09-29 14:58** in hPanel and expires **2026-09-30**. It was not restored. The existing root-only database dump and uploads archive remain on the VPS; the database dump was also verified from an encrypted off-host copy during the prior rehearsal.
- Hostinger identifies `no-reply@zodo.ca` as an active Free Business Email mailbox. From the VPS, SMTP authentication at `smtp.hostinger.com:465` succeeded and a self-addressed test message was accepted. hPanel Delivery logs showed that message as delivered. External inbox placement, IMAP, and every customer-facing template remain unverified by this probe. No mailbox password was written to source control.
- Platform-generated proposal, contract, invoice, and reminder mail now explicitly selects the configured system sender while retaining tenant display branding; personal Zodo Mail remains on its own configured mailbox. The authenticated SMTP identity is used as From to avoid provider sender-address rejection. Missing system SMTP fails explicitly; send failures are not treated as delivered. Mailbox configuration and test endpoints no longer permit `emails.view`-only users to mutate settings.
- Customer invoice reminders can resolve a linked Contact email or invoice email in addition to the Company email. Failed reminders have bounded retry after a backoff while atomic claims remain in place. Contract fallback mail attaches a PDF rather than directing an unauthenticated recipient to a private CRM route. OTP resend preserves an existing valid code if delivery fails; the OTP store is still process-local and needs shared storage for multi-instance signup.
- Frontend invoice creation no longer adopts an arbitrary existing Deal invoice as its edit target. Proposal quick actions carry the canonical Quote ID into contract/invoice creation. SMTP-only mailbox setup is accepted; IMAP is optional for sending.
- Latest local verification: backend **160 suites, 1,268 passed, 4 todo**; backend build passed; frontend **33 files, 106 tests passed**, TypeScript passed, lint exited zero with 53 warnings; 24 deploy safety cases passed; `git diff --check` passed. The exact local frontend `npm run build` stopped in the corporate-site prebuild with `ENOSPC` on this Mac. It must pass in the isolated release checkout/CI before any migration or service restart.
- The populated production clone previously applied all 16 pending migrations and passed schema verification; the live database has not been migrated at this checkpoint. Historical single-sided rows and unproven opening balances are **not** repaired by this release. Do not represent historical balance sheets as accountant-certified.

## 2026-09-29 New-Record Integration Continuation (No Deployment)

**Verdict: NO-GO for production promotion.** The user directed that historical bookkeeping rows remain unchanged for later accountant review, so this continuation targeted new-record behavior. No production migration, process restart, frontend publish, accounting backfill, or tenant entitlement change was performed. A current Hostinger VPS snapshot has not yet been confirmed, and live mail/payment/storage provider delivery remains unverified.

- Reworked statement imports so a same-amount debit and credit have distinct fingerprints; old directionless fingerprints remain recognizable but are held for review when direction is unknown. Mixed-account and mixed-currency files fail before upload, sessions are claimed before processing/posting, and finalized rows cannot be edited or reposted. Potential duplicates require review. Ordinary e-transfers no longer become internal transfers from their description alone; cross-account auto-matches require stronger evidence. File creation, raw-row staging, and session counters now share a serializable transaction, so a failed row write does not reserve the upload checksum. Selected statement KPI labels are distinguished from posted ledger totals.
- CSV posting now commits the bookkeeping transaction, balanced journal, and raw-row link in one serializable transaction with bounded concurrent-write retries. A fresh disposable bank upload was processed, manually classified as Software expense, and finalized through the local API: one CAD 12.34 expense transaction, one linked two-line journal with CAD 12.34 total debits and credits, and one FINALIZED raw row. After the upload transaction refactor, the browser uploaded and posted a second synthetic CAD 7.89 bank expense; a read-only database query confirmed FINALIZED raw status, POSTED transaction/journal, and equal CAD 7.89 debits/credits. The local Bookkeeping page displayed the transactions; no real tenant records were used.
- Manual refunds require a mapped expense category and balanced journal; unsupported free-form adjustments are directed to journal entries. Cash/bank reports include active CHECKING/SAVINGS/CASH asset subtypes. Invoice payment is rejected on cancelled invoices before bookkeeping setup, with a second guard inside the serializable payment transaction. Automation no longer reports a draft invoice as created when the tenant setting disabled that action.
- Onboarding persists an explicitly selected invoice prefix and payment terms without resetting existing defaults when finance preferences are omitted. Users with invoice-create permission can fetch tenant-scoped defaults at `GET /invoices/defaults`; the new invoice form applies them and warns if unavailable. In the disposable browser, the QA prefix `QA-INV-` and 14-day due date appeared correctly. Onboarding now states that saved teammate details are not sent as invitations; unsupported proposal-prefix and billing-cycle controls are hidden. Deal-linked invoice Back/Cancel return to the working Deal query route.
- Verification after integration: backend **157 suites, 1,241 passed, 4 todo, 0 failed**; backend build passed; frontend **30 files, 93 tests passed**; frontend TypeScript passed; exact frontend build including corporate-site prebuild passed; frontend lint exited zero with 54 pre-existing warnings. Disposable PostgreSQL reported 80 migrations up to date, Prisma Client generation passed, strict schema verification passed, and 24 deploy-script safety cases passed. Browser proof covers invoice defaults and two posted bank transactions, not a full live-provider Lead-to-Customer lifecycle.
- Release gates: confirm a fresh Hostinger snapshot and restoration path, finish controlled staging certification for SMTP/IMAP and other configured external providers, verify the complete post-integration browser lifecycle and multi-instance workers, review existing tenant finance entitlements/Proposal mirrors, and keep historical financial reports labeled for accountant review until the legacy rows are reconciled. The deploy workflow's SSH secrets and a side-by-side Node 22 runtime were prepared earlier, but no real deployment of this branch was attempted.

## 2026-09-29 Populated Production Clone Rehearsal (No Deployment)

**Verdict: NO-GO pending a verified current Hostinger snapshot and deployment/runtime certification.** After the clone audit, the user directed that historical transactions and balances be left unchanged for a later accountant review. This narrows the release scope to correct behavior for new records; it does not certify legacy financial reports. The running production checkout, database schema, processes, and frontend assets were not changed.

- Created a fresh root-only custom-format PostgreSQL dump and a root-only uploads archive on the Sales CRM VPS. `pg_restore --list` and the uploads tar listing passed. Restored the dump to a separate disposable database on the same host; key CRM and finance table row counts matched the source. An encrypted copy of the database dump was transferred off-host and verified by decrypting and comparing SHA-256. The encrypted uploads copy remains on the VPS because the local machine lacks space. A current Hostinger VPS snapshot has been requested but is not yet confirmed; a same-host archive is not disaster recovery.
- In a detached checkout at release `6692581`, the restored clone applied all 16 pending migrations, reached 80 applied migrations, passed the strict Prisma schema verifier, generated Prisma Client, and built the backend. No migration was applied to the live database. The VPS runs Node 20.20.0; the dependency installation warned that `sanitize-html@2.17.7` requires Node >=22.12.0. A successful build does not resolve that runtime support mismatch.
- The clone has 641 `POSTED` bookkeeping transactions across four tenants, no posted journals, and no reconciled transactions. All 641 remain without balanced journal links. Three tenants have 544 CSV-imported rows without the original raw/import-session links. Those rows have absent or wrong income/expense category-to-account mappings; the current backfill guard correctly marks them `NEEDS_REVIEW` and refuses to post guessed offsets. The fourth tenant has 97 invoice-payment rows eligible for individual review, but two nonzero openings totaling CAD 433 lack dated opening journals.
- One tenant's system Bank Account holds CAD -59,520 despite zero opening balance and zero linked transactions, transfers, or account audit rows. Its origin is unproven. A separate tenant's CAD 383.92 balance-sheet difference is tied to credit-card statement imports: card payments/credits were typed as `INCOME`, and a liability card account has a CAD -191.96 balance. Some credits are actual card payments and others are refunds/rewards, so an undifferentiated revenue backfill would be wrong. The four balance-sheet differences observed were CAD 383.92, CAD -59,520, CAD 0, and CAD 433. The balanced tenant still has unmapped categories, so balance alone is insufficient evidence.
- Tenant configuration inventory found seven older finance tenants with a parent `finance` grant but no granular finance children in their `availableModules`, and one partial-granular tenant. The existing repair tool requires a reviewed manifest; no blanket grants were applied. Quote/Proposal mirror dry-run found one missing mirror and no conflicts in the tenant with a Quote; it was not applied to production.
- The deploy script was updated in this branch to require an operator-attested backup reference, complete both builds before migration, and check `/api/health` after restart; its later 24-case safety suite passed. This does not verify a Hostinger snapshot from SSH. SSH deploy secrets and a side-by-side Node 22 runtime were prepared after this clone rehearsal, but neither the runtime switch nor a real release was performed. Complete snapshot and restore-path confirmation, staging-provider certification, and the post-integration browser lifecycle before promotion to `main`.
- New-record fixes in this branch: mapped credit-card charges now post balanced expense/liability journals; credit-card statement credits are held for explicit payment/refund/reward review rather than labeled sales income; statement account selection validates tenant, active status, account type, and currency before file creation. The card picker and summary align with those rules. A tenant-scoped bookkeeping warning identifies older posted transactions without linked journals; it does not modify them. A read-only CSV summary groups unresolved rows by reason without printing customer data.

## 2026-09-29 Release Hold and Schema Rehearsal (No Deployment)

**Verdict: NO-GO.** The user chose to hold the release until an accountant reviews the historical balanced-journal backfill. Production has 641 posted bookkeeping transactions and no journal entries; the existing verified backup remains on the VPS. Do not migrate, restart, or publish this release until the reviewed backfill, tenant-by-tenant parity, and rollback plan are approved. The production checkout, database, and services remain unchanged.

- Added migration `20260929120000_reconcile_import_id_defaults`, which drops only database-generated `id` defaults from three import tables; it neither deletes nor rewrites rows. Replaced the schema gate with a strict Prisma diff verifier that preserves exactly the two named historical email backup tables and rejects any other drift. The backup tables are not dropped.
- A fresh disposable local PostgreSQL database applied all 80 migrations, generated Prisma Client, reported migrations up to date, and passed schema verification. A simulated upgrade restored the three legacy defaults, reapplied the new migration, and passed with the two backup tables present. An additional unexpected table caused the verifier to fail as intended. The disposable database was removed afterward.
- Backend: 147 suites, 1,146 tests passed, 4 todo; `npm run build` passed. The exact frontend `npm run build`, including corporate-site prebuild, passed. These checks do not certify the populated production clone against this new migration, the historical ledger backfill, provider integrations, or the end-to-end staging journey.
- Before any deployment, make a verified encrypted off-host database backup and inventory/back up uploaded files or object storage. The current database dump is on the same VPS and is not a complete disaster-recovery copy; the deploy script does not enforce a backup gate. Repeat the migration and schema-gate rehearsal on a fresh restored production backup; obtain accountant-approved tenant-level historical backfill and report parity; configure and verify the missing SSH deploy secrets; then complete staging provider and browser certification. Do not merge or deploy solely on the local green checks.

## 2026-09-29 Production Database Preflight (No Deployment)

**Verdict: NO-GO.** A pinned-host-key SSH session reached the Sales CRM VPS. The running checkout remained at `ff71f655af442f9eceb8da1f3c01aae6906be981`, three commits behind the current `origin/main` baseline. Its production database (`sales_zodo_crm`) reported 64 applied migrations and no pending migrations for the running code. No production checkout, migration, process, or frontend asset was changed.

- The live database contains 641 `POSTED` bookkeeping transactions across four tenants, zero reconciled transactions, and zero `BookkeepingJournalEntry` rows. This confirms that historical balanced-journal backfill and report parity are material deployment gates, not an empty-data hypothetical.
- A root-only (`0600`) 109,018,905-byte custom-format `pg_dump` was saved at `/var/backups/sales-zodo-crm/preflight-20260929-e852540.dump`. `pg_restore --list` succeeded and the archive restored successfully to a disposable same-host database. Treat this file as sensitive customer data and apply the normal backup retention policy.
- The disposable database retained the 641/0 transaction/journal counts. Against release `e852540`, all 15 pending migrations applied and Prisma reported 79 migrations up to date. The migrated clone still had 641 posted transactions and no journals; the migrations do not repair historical accounting.
- The required `prisma migrate diff --from-schema-datasource ... --to-schema-datamodel ... --exit-code` gate returned **2**, not zero. It found production-only `email_repair_backup_20260527` and `email_attachment_repair_backup_20260527` tables and unexpected `gen_random_uuid()` ID defaults on `ImportSession`, `RawTransaction`, and `UploadedFile`. The current deploy script would stop after applying production migrations and before restarting the backend. Preserve the backup tables; resolve this drift without weakening the verification gate, then repeat the clone rehearsal.
- The disposable database and detached code worktree were removed after testing. The backup remains. The live database and service were not modified. The current workflow still lacks its SSH-key secrets, so transport also needs a reviewed repair before deployment.

## 2026-09-29 Checkpoint Publication

The complete 545-path worktree, including 15 Prisma migrations, was committed as `c8533b2` and pushed to `codex/full-production-readiness-20260928`. This is a review checkpoint, not a production release. `main` and production remain unchanged. The local backend suite, backend build, frontend suite/build, disposable Prisma migration status, and schema diff passed. Production deployment remains blocked by the historical accounting and staging gates below and by missing `VPS_HOST`, `VPS_USER`, and `VPS_SSH_PRIVATE_KEY` Actions secrets required by the modified deploy workflow. Do not apply the historical reconciliation migration to production without a backup, populated-data review, and rollback rehearsal.

## 2026-09-29 Production Release Preflight

**Deployment stopped before commit, push, migration, or restart.** The user authorized a production release, but this checkout is not a safe release artifact: it has 540 modified or untracked paths (374 tracked files with over 26,000 added lines), including 15 untracked Prisma migrations and changes to the deploy workflow. The current NO-GO gates below remain unresolved. No local change was promoted to `main`.

- `origin/main` is `d950d794a40d0ee9c03f2a56d9150909f83b50db`; this worktree is based on that commit and all readiness changes remain uncommitted. Fetch succeeded with the repository owner's existing GitHub authentication, without altering global auth settings.
- The modified `.github/workflows/deploy.yml` requires `VPS_HOST`, `VPS_USER`, and `VPS_SSH_PRIVATE_KEY`. Repository Actions secrets list only `SALES_DEPLOY_WEBHOOK_TOKEN`, `SALES_DEPLOY_WEBHOOK_URL`, and `VPS_PASSWORD`; the new SSH deploy job would fail before reaching the server. The last listed successful `Deploy to VPS` workflow run was on 2026-09-20, using the earlier password-based workflow.
- The production API `/health` returned OK and `https://sales.zodo.ca/` returned HTTP 200 during this read-only preflight. These checks do not validate the uncommitted build, database migration, or any tenant workflow.
- Release requires an isolated reviewed commit, working CI/deploy credentials, a production migration preflight with hard stop, and the historical ledger/provider staging gates below. Never promote the mixed worktree solely because local builds passed.

## 2026-09-29 Current Integration Checkpoint

**Verdict: NO-GO.** Local automated checks and the disposable browser journey are stronger, but the historical ledger, existing-tenant migrations/entitlements, live-provider staging, and a complete post-integration browser lifecycle have not been certified. No production credentials or data were used; no deployment, commit, or push was performed. The older checkpoints below are historical and their blockers/results are superseded where this section says otherwise.

### Completed This Continuation

- [x] Preserved the pre-existing dirty worktree. All development stayed in this repository and the disposable local PostgreSQL environment.
- [x] Made uncertain automation effects operator-visible as tenant-admin `NEEDS_REVIEW`; failed-event requeue is blocked until evidence-backed resolution. Local tests cover retry and partial-effect safety.
- [x] Added a dry-run and guarded apply/rollback workflow for legacy finance child-module entitlements; no existing tenant was upgraded automatically. Added Quote/Proposal mirror inventory/repair tooling for reviewed use.
- [x] Made Lead, Quote compatibility, Deal, Contract, invoice, payment, and expense source transitions durable through tenant-scoped outbox writes where the transaction boundary permits. Derived customer-success `onboarding.started` is now enqueued with a deterministic tenant-scoped key.
- [x] Browser-tested disposable Lead -> Contact/Organization -> Deal -> Draft Proposal -> Draft Contract -> Draft Invoice and PDF Documents links. Deal stage changes no longer fabricate sent Proposals or invoices. Duplicate Deal/Sales task producers were removed for future events; the old QA rows remain as evidence.
- [x] Fixed contract-derived invoice contact-email snapshot and invoice send fallback. The Sales dashboard now derives Open/Won Deals and pipeline value from Deal records instead of Lead status. Reports navigation and route guards now respect the tenant's `reports` module grant; missing grants remain disabled.
- [x] Corrected the dashboard task KPI label from `Tasks Due` to `Open Tasks`, matching the backend's pending-task count; the disposable browser showed the corrected label and live count after the local API restart.
- [x] Browser-created a second disposable Deal with an assigned owner. The owner picker initially sent a global User ID where the API requires a tenant Employee ID; it now uses employee IDs and excludes suspended/inactive memberships. Its `deal.stageChanged` event exposed a Task creator foreign-key failure; the worker now resolves the actor to a tenant Employee ID. The failed event was requeued through Automation Repair and reached `DELIVERED`; Tasks showed one kickoff and one proposal follow-up for that Deal. Two distinct notification reminders were scheduled, and no Quote or invoice was fabricated. A 390 x 844 mobile Tasks view was also checked.
- [x] Proposal acceptance onboarding now resolves the Deal from the tenant-scoped Proposal record, with an explicit no-link guard; missing event fields cannot select an unrelated tenant Deal. Unit tests cover a direct Deal link, a Quote link, and an unlinked Proposal. Live acceptance/signing remains a staging gate.
- [x] Replayed 79 migrations on a fresh disposable PostgreSQL database and checked populated QA database status and zero Prisma schema diff. The exact frontend `npm run build`, including corporate-site prebuild, now passes.

### Open Gates

- [ ] Review a sanitized copy of each affected tenant's historical ledger and design an accountant-approved, reversible, effective-dated balanced-journal backfill. Do not rewrite posted or reconciled history silently. Assets = Liabilities + Equity and old/new report parity are not certified for production data.
- [ ] Review finance entitlements and historical Quote/Proposal mirrors tenant by tenant. Dry-run tooling exists; no blanket module enablement or production repair has been executed. The disposable QA tenant lacked `reports` and its API correctly returned 403; its sidebar is now hidden by the same grant.
- [ ] Complete post-integration desktop/mobile browser lifecycle through send/sign/payment/refund/bookkeeping/customer-success in a controlled staging setup. The local browser verified draft and document paths, but deliberately did not send external mail, sign a legal contract, or perform a real payment.
- [ ] Certify SMTP/IMAP, payment gateway, storage, CAPTCHA, AI, SMS, and multi-instance workers with non-production staging credentials and provider logs. Unit tests/mocks do not prove external delivery or exactly-once email acceptance.

### Latest Verification

| Check | Result |
| --- | --- |
| Backend focused tests | Deal stage and Sales automation 115 passed; onboarding durability and Sales automation 100 passed; contract/invoice email fallback 79 passed; revised Deal creator tests 29 passed. |
| Backend full suite/build | `npm test -- --runInBand --no-cache --silent`: 146 suites, 1,138 passed, 4 todo, 0 failed; `npm run build` passed. Jest exited cleanly. The upload-surface test emitted a Redis `ECONNRESET` log after connection close; this is not a failing assertion, but needs follow-up if it occurs outside test teardown. |
| Frontend tests | `npm test -- --run`: 27 files, 88 passed. |
| Frontend typecheck | `npx tsc --noEmit -p tsconfig.app.json`: passed. |
| Frontend lint | `npm run lint`: exit 0; 54 warnings, 0 errors. |
| Frontend exact build | `npm run build`: 11 corporate pages, 22 HTML/21 required outputs, 4,374 Vite modules; passed. |
| Prisma | 79 migrations up to date on disposable QA DB; populated schema diff zero. No production migration was applied. |
| Historical ledger audit | Read-only audit of the disposable QA tenant exited 0 with a balanced CAD 0.00 sheet and no unresolved rows. This tenant has no posted transactions, so the result does not certify an existing tenant's ledger or backfill. |
| Browser repair and mobile | One failed disposable `deal.stageChanged` outbox row was requeued in Automation Repair and reached `DELIVERED`; Tasks showed the linked follow-up. The Tasks page remained usable at 390 x 844 after closing mobile navigation; viewport override was reset. |
| Git whitespace | `git diff --check` passed. |

### Deployment Preconditions

1. Review the tenant-specific ledger, module entitlements, and Quote/Proposal mirror inventories; approve explicit repair manifests and test apply/rollback on a sanitized snapshot.
2. Obtain controlled staging provider credentials; run two-worker, failover, SMTP/IMAP, payment/refund, storage, CAPTCHA, AI, and SMS certification with provider-side evidence.
3. Set backend `PRODUCT_VARIANT=sales-crm` and frontend `VITE_PUBLIC_PRODUCT_VARIANT=sales-crm`; verify legacy roofing flags and tenant module settings cannot enable roofing workers for Sales CRM tenants. Take and verify a database backup. Apply reviewed additive migrations before backend restart; abort on any migration or schema-diff failure. Regenerate Prisma Client, then build and restart backend, workers, and schedulers from the same commit.
4. Complete health, authorization, outbox, mail, finance, and desktop/mobile lifecycle smoke tests before deploying frontend assets. Keep the previous frontend build and a compatible database rollback path available.

## Prior Integration Checkpoint (Historical)

**Verdict: NO-GO for production.** The Sales CRM is substantially stronger, but passing unit tests and a clean disposable migration replay do not certify historical accounting data, existing tenant entitlements, external delivery, or the complete browser journey after the latest changes. No production data, deployment, commit, or push was touched.

The detailed browser journey further below is a **historical QA snapshot from an earlier continuation**. Its 44 visited routes and seeded lifecycle remain useful evidence, but its 77-migration count, test totals, runtime URLs, and statements that events are entirely in-process or servers are running are superseded by this checkpoint.

### Changes Integrated

| Area | Current result |
| --- | --- |
| Durable events | Added a tenant-scoped transactional `DomainEventOutbox`, atomic claims, per-handler acknowledgements, lease recovery, terminal exhaustion, and tenant-admin retry/audit. Lead creation/conversion, core deal/contract/proposal transitions, invoice/payment/expense source events are enqueued with their source writes. |
| Automation safety | Stable listener IDs, idempotency effect-start tracking, and `NEEDS_REVIEW` for an uncertain post-effect acknowledgement. A delayed proposal send no longer reenrolls an already accepted proposal in engagement. Alternate billing payment writes now enqueue their events transactionally. |
| Sales records | Quote remains the user-facing Proposal source of truth with a transactionally maintained Proposal mirror. Contract and deal events are conditionally persisted. Contract-signed invoice creation shares one tenant-unique automation key with the UI path; unambiguous historical drafts may be adopted without creating a second invoice. |
| Bookkeeping | New source, manual, recurring, and mapped CSV postings use Decimal arithmetic and balanced journals. Over-refunds are rejected. Unmapped imports remain pending for review; wrong-currency rows are not silently posted. Reconciled mutations remain protected. |
| Security | Billing child-module and timeline gates require the corresponding module and permission. Public signature audit IP uses the trusted Express `req.ip` path. Default and signup/onboarding finance grants now include the child module slugs for new tenants. |
| Frontend | Notification paging/filters, Time Tracking calendar, Calls deep links/mobile dialogs, and mapped recurring account/category selection were corrected and tested. |

### Remaining Deploy Blockers

1. **High: historical ledger correction is incomplete.** Older posted single-sided bookkeeping/import rows cannot simply be backfilled into balanced journals without an audited effective-date and opening-balance policy. New postings fail closed, but the historical corpus requires a tenant-by-tenant review and a reversible backfill before accountant-grade reports are certified. See `backend/src/modules/accounting-engine/ledger/bookkeeping.service.ts` around the legacy import review path and `backend/tests/unit/bookkeeping-double-entry-invariants.spec.ts`.
2. **High: not every business transition is durable yet.** Lead status/qualification/contacted events are still emitted from the process after persistence (`backend/src/modules/leads/leads.service.ts:873`), and some Quote/deal compatibility events remain in-process (`backend/src/modules/quotes/quotes.service.ts:725`, `backend/src/modules/projects/projects.service.ts:1475`). A crash can lose these automations. Finish transactional enqueue or an equivalent durable handoff for those paths.
3. **High: existing tenant module entitlements need an upgrade plan.** New defaults, signup plans, and onboarding now grant `invoices`, `payments`, `subscriptions`, `pricing-plans`, and `bookkeeping` with `finance` (`backend/src/modules/auth/signup-access.ts`, `backend/src/modules/tenants/tenant-onboarding.config.ts`). Existing tenants with only the old `finance` umbrella can still receive 403 on newly gated billing/timeline routes. Backfill only the intended enabled children after a tenant-settings audit; do not blindly enable disabled products.
4. **High: external effects cannot be certified locally.** SMTP/IMAP, SMS, payment gateway, CAPTCHA, AI, storage, and real multi-instance workers have not passed a controlled staging run. An SMTP acceptance followed by a database acknowledgement failure is now held for `NEEDS_REVIEW`, but manual reconciliation and provider-level idempotency are still necessary for reliable exactly-once email behavior (`backend/src/modules/automation/automation-idempotency.service.ts:226`).
5. **Medium: historical Quote/Proposal mirrors need reconciliation.** The live sales path is defined in `backend/src/modules/quotes/SALES_PROPOSAL_COMPAT.md` and new transitions sync transactionally, but older records require an audited backfill and duplicate-resolution policy before both models can be treated as consistent.
6. **Medium: browser regression is incomplete after integration.** The earlier disposable browser pass covered 44 routes. The later frontend pass exercised Notifications, Time Tracking, Calls, login/dashboard, and mobile states against a disposable mock API, not every changed business flow. The complete live-provider lifecycle still needs staging QA.
7. **Environment: exact frontend prebuild could not complete locally.** `npm run build` failed with `ENOSPC` while copying `corporate-site` assets; the disk had about 116 MiB effective free space. Frontend TypeScript, 64 tests, and direct Vite production build passed. Repeat the exact npm build on a runner with sufficient disk before release.

### Current Verification

| Check | Result |
| --- | --- |
| Backend full suite, `npm test -- --runInBand --no-cache --silent --shard=N/4` for N=1..4 | 138 suites passed; 1,036 tests passed; 4 todo; 0 failed. One shard warned about an open Jest handle after passing. |
| Backend `npm run build` | Passed. |
| Frontend `npm test` | 19 files, 64 tests passed. |
| Frontend `npx tsc --noEmit -p tsconfig.app.json` | Passed. |
| Frontend `npx vite build` | Passed, 4,370 modules transformed. This bypasses `prebuild`, so it is not a substitute for `npm run build`. |
| Frontend `npm run build` | Blocked by local `ENOSPC` in `corporate-site/build.mjs` asset copy before Vite. |
| Prisma `npm run prisma:generate` | Passed. |
| Fresh disposable PostgreSQL `npx prisma migrate deploy`, `migrate status`, and `migrate diff --exit-code` | 79 migrations applied; up to date; zero schema diff. Disposable database removed afterward. No production migration applied. |
| `git diff --check` | Passed. |

### Deploy Order When Blockers Are Resolved

1. Review tenant settings and historical ledger/Proposal backfill against a sanitized production snapshot; take a tested database backup and rollback point.
2. Complete durable transitions and provider/staging certification; rerun the full browser lifecycle and the exact frontend build on a machine with free disk.
3. Apply reviewed, additive migrations to the deployment database **before** starting the new backend. Regenerate Prisma Client and build backend/frontend assets from the same commit. Never restart on a failed migration.
4. Restart backend, workers, and schedulers together; verify health, outbox claims/retries, entitlement access, and no duplicate mail or financial postings. Deploy frontend assets only after backend smoke tests pass.
5. Keep previous assets available for rollback. A migrated database may not be compatible with an older backend; test downgrade or restore before relying on rollback.

Bigcapital was used as an accounting-architecture reference, not copied into this repository. Its upstream [repository](https://github.com/bigcapitalhq/bigcapital) is AGPL-3.0; any direct code reuse would require a separate licensing decision. The current scope is this CRM's ledger safety, not feature parity with Bigcapital.

## Earlier Browser QA Snapshot (Superseded Where Noted)

Date: 2026-09-28
Branch: `codex/full-production-readiness-20260928`
Application: disposable local environment only
Frontend: `http://127.0.0.1:4176`
Backend: `http://127.0.0.1:3000`

## Verdict

The tested runtime is materially safer and the complete automated suite is green. The migration history is reproducible, and the Deal -> Proposal -> Contract browser flow now preserves its context. This is still **not approved for production**: automation events are only delivered in process, the bookkeeping ledger is not a fully balanced double-entry ledger, the Quote/Proposal aggregate is split, and external-provider staging checks have not been run.

The previous 2,271-line migration gap is closed by two guarded reconciliation migrations. A clean replay now applies 77 migrations and yields zero schema diff. A populated QA clone accepts the same migrations. The deploy script stops if the production schema differs after migration.

## Coverage Summary

- Page routes inventoried: 44
- Page routes visited in a real browser: 44
- Active application pages reached: 43
- Intentionally gated Sales CRM route: 1 (`/inspections`)
- Explicitly recorded deep workflow, persistence, permission, responsive, and automation checks: at least 62
- Backend test suites: 126 passed of 126
- Backend tests: 893 passed, 4 todo, 0 failed
- Frontend test files: 10 passed of 10
- Frontend tests: 46 passed, 0 failed
- Backend TypeScript build: passed
- Frontend production build: passed
- Frontend TypeScript check: passed (zero diagnostics)

The original 56 deep checks exclude ordinary route navigation. Additional browser checks covered the collected-revenue dashboard KPI, Services edit/deactivate/reactivate/search, Deal-linked Proposal creation and display, and Proposal selection in a Deal-linked Contract draft.

## Route Inventory

Visited and recorded:

- Core: Dashboard, Calendar, Tasks
- CRM: Leads, Lead Sources, Forms, Organizations, Contacts, Deals, Notes
- Sales work: Task Pipeline, Meetings, Calls, Time Tracking, Sequences, Email Templates
- Finance: Proposals, Contracts, Invoices, Payments, Bookkeeping, Services, Subscriptions, Pricing Plans
- Communication: Zodo Mail, Chats, Notifications, Documents
- AI: Sales Assistant, Email Generator, Lead Scoring, Deal Insights
- Team: Users, Roles, Employees
- Analytics: Reports, Forecast, Website Analytics
- Settings: Settings, Integrations, Automation, Data Import, Help Center
- Legacy gate: Inspections correctly unavailable to the Sales CRM tenant

`/integrations` now shows the actual SMTP, IMAP, website analytics, and lead-capture configuration workspaces. Saved settings are not proof of live provider connectivity.

## Module Status

| Module | Status | Browser and test result |
| --- | --- | --- |
| Authentication/session | Fixed | Admin, sales, restricted, and second-tenant sessions exercised. Tenant branding/query caches now reset on identity change. |
| Dashboard | Fixed | Real role label and permission-aware create actions; stale cross-tenant cache path removed. Revenue now uses tenant-scoped net collected payments and shows unavailable when its source fails. Browser QA showed CAD 5,000 from a partial payment. |
| Calendar/Meetings/Calls | Working | Routes, CRUD permission contracts, tenant scoping, and validation covered by focused tests. |
| Tasks/Task Pipeline | Working | Automated task deduplication, task pipeline permissions, repository behavior, and route guards verified. |
| Leads | Fixed | Create, reload, qualification, validation, duplicate handling, conversion idempotency, and unavailable cross-tenant state verified. |
| Lead Sources | Fixed | Tenant-safe configuration, endpoint validation, generic field mapping, and sync isolation covered. |
| Form Builder | Fixed | Create, configure choice field, save, publish, hosted render, invalid submit, valid submit, duplicate handling, tracking, and analytics verified. |
| Organizations/Contacts | Working | Lead conversion created and linked one organization and contact. Tenant-scoped data access and duplicate matching covered. |
| Deals/Pipeline | Working with limitation | Deal creation and stage behavior work without legacy invoice side effects. Creating a Proposal from a Deal now preselects it; the saved Proposal appears in the Deal's Proposal tab. The underlying Quote/Proposal split remains. |
| Notes/Activities/Time Tracking | Working | Routes load; timeline permission and time-tracking service/permission tests pass. |
| Sequences/Email Templates | Partial | Pages and permission surfaces load. Live third-party email delivery was not executed. |
| Proposals | Partial | Generic proposal creation, line items, persistence, PDF/copy safeguards, public-link security, and generic delivery tests pass. Deal context now persists. The user-facing Proposal workspace still uses Quote endpoints while a separate Proposal model exists. |
| Contracts | Working with limitation | Create, detail, responsive modal, PDF save, idempotent status behavior, and invoice creation work. Create UI now exposes Company, Contact, Deal, and Proposal selection; selecting a Proposal prefills value and terms. Canonical backend relation still stores a Quote ID. |
| Invoices | Fixed | Contract-derived invoice, totals, PDF document, partial-payment balance, lifecycle integrity, and transaction boundaries verified. Fake recent activity removed. |
| Payments | Fixed | Partial payment persisted; failure/refund/partial-refund/void accounting paths and tenant isolation covered by tests. |
| Bookkeeping | Partial | Empty filter 422 and impossible import dates repaired. Payment produced one tenant-scoped income transaction. Refund and expense sign handling, opening cash flow, current earnings on balance sheet, reconciliation safety, and mixed-currency fail-closed behavior have focused tests. The ledger is still single-sided rather than a complete double-entry system. |
| Documents/Files | Fixed | Generated contract/invoice PDFs visible and previewable. Upload cleanup, linked-entity tenant validation, share token, and attachment path protections pass. |
| Expenses | Working in backend | Validation and accounting integrity covered. No standalone Sales CRM navigation is exposed; bookkeeping is the finance workspace. |
| Notifications | Fixed | Pagination validation, permission behavior, tenant isolation, and route mapping tests pass. |
| Zodo Mail | Partial | Tenant-mailer selection, attachment authorization, HTML sanitization, scheduler claims, and failure semantics pass. Live SMTP/IMAP was not exercised. |
| Chats | Working | Route permissions and service tests pass; page loads in the browser. |
| Automation/Reminders | Fixed | Deterministic idempotency, leases, retries, atomic claims, stuck-worker recovery, module checks, and Sales CRM legacy gates pass. |
| Users/Roles/Employees | Fixed | Permission aliases, explicit module permissions, role display, invitation/membership behavior, and restricted UI/API states verified. |
| Reports/Forecast/Analytics | Fixed | Real records replace synthetic values; report validation and date recognition tests pass. |
| Website Analytics | Fixed | Site/tracking tenant scoping, public recording DTO, validation, and lead-source behavior covered. |
| Sales AI | Working with limitation | Query permissions and scoring routes pass. Live OpenAI-provider calls were not executed. |
| Services/Subscriptions/Pricing | Partial | Services edit, deactivate, reactivate, search, permission visibility, server pagination, and tenant-wide KPI summary were repaired and browser-checked. External subscription/payment-provider behavior was not exercised. |
| Integrations | Partial | SMTP, IMAP, website analytics, and lead-capture settings route to existing workspaces; real provider handshakes were not certified. |
| Data Import | Working by tests | CSV parsing, tenant isolation, queue behavior, formula-injection protection, and import-session ownership pass. |
| Help Center | Working | Page renders and navigation is valid. |
| Inspections/roofing workflows | Correctly gated | Sales CRM tenant cannot use the route or legacy roofing automations. Shared legacy code remains behind explicit gates. |

## Lead-to-Customer Journey

The following disposable records were created through the local browser and inspected in the database/API. No production data was touched.

1. Created Lead `QA Lead` (`457bf4eb-cd41-44db-a222-97980a0d63c2`).
2. Qualified the lead. The flow created and linked:
   - Organization `47965398-e0ce-46d0-beae-addb5238b5ee`
   - Contact `99bdd923-061b-4515-b6f5-d1e9b929888e`
   - Deal `b76c93ce-fea9-40e9-be6d-6e3bd9cfd897`
3. Verified lead assignment, qualification tasks, notification, and conversion idempotency.
4. Created generic proposal `QT-00001` with line items and a total of CAD 13,560. Subsequently, a Deal-initiated disposable proposal `QT-00002` for CAD 282.50 retained its Deal link and appeared under that Deal's Proposal tab.
5. Created contract `CT-00001`, saved its PDF to Documents, and reopened its responsive detail view.
6. Created contract invoice `INV-00002`; subtotal CAD 13,560, HST CAD 1,762.80, total CAD 15,322.80.
7. Recorded a CAD 5,000 partial payment. Invoice status became `PARTIALLY_PAID`; balance became CAD 10,322.80.
8. Verified exactly one posted bookkeeping income transaction for the invoice payment.
9. Verified generated contract and invoice PDFs in Documents and opened the contract preview.

The UI now carries Deal context into Proposal creation and Contract drafting. The underlying Quote/Proposal model split still prevents us from declaring one canonical proposal aggregate.

## Form Builder Journey

- Created form `QA-20260928 Website Demo Request` (`41fa924f-94ed-419b-b3aa-227b9510e605`).
- Added Full Name, Email, Phone, Company, Message, and a required Business Need dropdown.
- Configured choices and field mapping, saved, published, and loaded the hosted public form.
- Blank submission was blocked by browser validation.
- Valid submission persisted tracking and unmapped data.
- A matching phone triggered `FLAG_DUPLICATE`; submission status became `DUPLICATE` and did not create a duplicate side effect.
- A separate public submission created a source-linked lead with exactly one follow-up task and one owner notification.
- View and submission counters updated; conversion rate reached 100% for the test form.

## Defects Fixed

### Security and tenancy

- Bound refresh tokens to the authenticated tenant and hardened refresh-token rotation.
- Recursively strip untrusted `tenantId` input and strengthened entity-level tenant guards.
- Cleared React Query and workspace-branding state when user/tenant identity changes.
- Neutralized the unauthenticated login brand instead of exposing the previous tenant.
- Added tenant-safe public token, form, proposal, quote, file, email attachment, analytics, and import checks.
- Hid restricted-user create controls while preserving backend authorization as the source of truth.

### Sales workflow

- Made lead conversion and qualification deal creation atomic and retry-safe.
- Prevented duplicate `lead.created` follow-up tasks by reusing the bootstrap task.
- Removed Sales CRM calls to legacy project invoice synchronization.
- Replaced a legacy `Roofing job` invoice fallback with generic service/deal wording.
- Made contract lifecycle transitions and proposal delivery idempotent.
- Corrected invoice payment, failure, refund, partial-refund, and void accounting behavior.
- Removed fake proposal/payment/dashboard-style analytics where touched and replaced them with real records.
- Replaced the dashboard Revenue KPI with tenant-scoped net collected payments, including partial receipts and refunds, and a distinct unavailable state on query failure.
- Passed Deal context into Proposal creation and made Deal-linked Contract drafts expose Proposal selection with value and terms prefill.

### Automation and communication

- Added deterministic tenant-scoped idempotency leases with retry limits, claim tokens, and heartbeats.
- Added atomic reminder claiming and stuck-processing recovery for multi-instance workers.
- Mark reminders `SENT` only after the side effect succeeds; failures retain actionable errors.
- Disabled all legacy roofing proposal/conversion/reminder listeners for Sales CRM deployments.
- Prevented proposal status from becoming `SENT` before the tenant mailer succeeds.
- Protected email HTML and attachment download paths.

### Finance and documents

- Normalized blank bookkeeping query filters that previously returned 422.
- Enforced tenant/import-session ownership in imports and transfer matching.
- Protected reconciled/accounting state and CSV exports.
- Added orphan cleanup and tenant/folder checks for uploaded documents.
- Removed fake invoice recent activity in favor of real payment/sent/created timestamps.
- Corrected balance-sheet current earnings, journal contribution to profit and loss, cash-flow opening context, expense refund direction, and mixed-currency report handling.
- Added a tenant-scoped Services summary and server-side list pagination; edit now clears optional fields and status actions match API permissions.
- Aligned Deal/Lead Lead Source page-size requests with backend validation and stopped hiding lead-source schema errors as empty data.

### Representative files

- `frontend/src/App.tsx`
- `frontend/src/features/settings/context/workspace-branding.tsx`
- `frontend/src/pages/Login.tsx`
- `frontend/src/pages/Index.tsx`
- `frontend/src/pages/Invoice.tsx`
- `frontend/src/pages/Contracts.tsx`
- `backend/src/modules/leads/leads.service.ts`
- `backend/src/modules/leads/deal-conversion.service.ts`
- `backend/src/modules/forms/forms.service.ts`
- `backend/src/modules/projects/projects.service.ts`
- `backend/src/modules/projects/live-invoice-sync.service.ts`
- `backend/src/modules/invoices/invoices.service.ts`
- `backend/src/modules/contracts/contracts.service.ts`
- `backend/src/modules/quotes/quotes.service.ts`
- `backend/src/modules/automation/automation-idempotency.service.ts`
- `backend/src/modules/automation/sales-automation.service.ts`
- `backend/src/modules/accounting-engine/ledger/bookkeeping.service.ts`
- `backend/src/modules/documents/documents.service.ts`

## Remaining Issues

### High: business events are not durable

`backend/src/common/events/event-bus.ts` queues listeners with `setImmediate` in the current process. A crash between the source-record commit and listener execution loses the automation event. Idempotency prevents duplicate effects but does not recover missing effects. A transactional outbox plus leased worker/replay is required for guaranteed delivery.

### High: bookkeeping is not a fully balanced double-entry ledger

Financial statement corrections and source-sync idempotency are tested, but account movements are still represented by single-sided transaction balances in key paths. The system cannot enforce Assets = Liabilities + Equity for every posted source. Transfer direction on imported bank statements and opening-balance effective dates also need explicit treatment before claiming accountant-grade statements.

### High: proposal implementation is split between Quote and Proposal models/endpoints

Actual: the user-facing Proposals workspace still uses legacy Quote endpoints while canonical Proposal models/services also exist.
Impact: relationship and automation behavior can diverge depending on which path created the record.
Required fix: choose the canonical sales proposal aggregate, migrate compatible records, and keep Quote only as an explicitly separate feature if still required.

### Medium: destructive and external branches were not all executed live

Not executed against real providers: actual customer email/SMS, SMTP/IMAP mailbox synchronization, payment gateway collection/refund, CAPTCHA verification, OpenAI calls, and cloud storage. Automated failure/success contracts pass, but provider credentials and deliverability need a controlled staging certification.

### Medium: alternative lifecycle paths need a staging browser pass

Declined/expired proposal, declined/expired contract, lost deal, disqualified/no-response lead, fully paid onboarding, failed payment, full/partial refund, void, and expense receipt/reversal are covered in code/tests where present but were not all driven through live provider-backed UI in this disposable run.

### Medium: integration settings are not provider certification

The Integrations page links to real configuration screens, but a saved SMTP/IMAP setting, tracker, or lead source has not been validated with production-like provider credentials in this local run.

### Low: legacy roofing code remains in the shared build

Roofing/inspection chunks remain compiled because this repository serves more than one product variant. Sales CRM route/module/automation gates passed. Continued regression coverage is required so those chunks never become reachable for Sales CRM tenants.

## Role and Tenant Isolation

- Alpha Admin: full QA workspace access.
- Alpha Sales User: representative sales workflows available.
- Alpha Restricted Viewer: create controls hidden; direct create API denied with 403.
- Beta Admin: separate tenant branding and cache state.
- Beta requesting Alpha lead by direct URL/API: safe unavailable state / 404.
- Tenant switches no longer retain the previous tenant's React Query or workspace-branding cache.
- Public form resolves tenant only through its public identifier and cannot choose `tenantId` from the request.

No credentials are stored in this report.

## Automation Evidence

- Duplicate lead events create one first follow-up task.
- Duplicate proposal/contract/payment paths are guarded by deterministic keys or source uniqueness.
- Two-worker reminder claims are covered by atomic-claim tests.
- Failed keys can retry within configured limits; completed keys remain blocking.
- Stuck reminder claims recover after lease timeout.
- Sales CRM product variant overrides stale roofing environment flags.
- Disabled modules skip their side effects and record the reason.
- Payment sync created one bookkeeping transaction for one payment source.

## Test and Build Results

Commands run from this branch:

```text
backend: npm test -- --runInBand --no-cache
Result: 126 suites passed; 893 tests passed; 4 todo; 0 failed

backend: npm run build
Result: passed

frontend: npm test -- --run
Result: 10 files passed; 46 tests passed; 0 failed

frontend: npm run build
Result: passed; corporate-site generated-output validation also passed

backend: DATABASE_URL=<fresh-qa-db> npx prisma migrate deploy
Result: 77 migrations applied successfully from an empty PostgreSQL database

backend: DATABASE_URL=<populated-qa-clone> npx prisma migrate deploy
Result: both reconciliation migrations applied successfully to existing data

backend: npx prisma migrate diff --from-migrations ... --to-schema-datamodel ... --exit-code
Result: zero diff

backend: npm run prisma:verify-schema
Result: zero diff on both fresh and populated QA databases

frontend: npx tsc --noEmit -p tsconfig.app.json --pretty false
Result: passed with zero diagnostics
```

## Review Access

- Frontend: `http://127.0.0.1:4176`
- Backend health/API base: `http://127.0.0.1:3000`
- Review roles: Alpha Admin, Alpha Sales User, Alpha Restricted Viewer, Beta Admin

The disposable local servers were running during this earlier browser pass; they are not currently running. Credentials are intentionally omitted.

## Deployment Decision

Do not deploy this branch to production yet. First:

1. Prove the reconciliation migration against a sanitized production snapshot and backup/restore drill.
2. Implement transactional outbox delivery for source-of-truth CRM events and verify crash/replay behavior.
3. Define and implement balanced journal postings for every bookkeeping source and a reliable opening-balance policy.
4. Decide and migrate the canonical Proposal versus Quote architecture.
5. Run a credentialed staging certification for SMTP/IMAP, payment/refund, CAPTCHA, AI, SMS, and storage providers.
