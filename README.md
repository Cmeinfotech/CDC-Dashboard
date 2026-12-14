# CDC Sales Analytics Dashboard

The dashboard runs on Vinext and uses MySQL through Drizzle. Amazon sync workers run on Node.js and store encrypted report files on disk.

## Prerequisites

- Node.js `>=22.13.0`

## Quick Start

### Small transfer ZIP (Windows)

Run `npm run zip:transfer`. The compressed archive is saved in `outputs/`.
It includes source code and project data, while skipping dependencies, generated
builds, caches, old archives, local runtime storage (`data-store`), credentials
(`.env*`, `.auth`, private keys), and Git history. This is a source transfer,
not a full backup of local database/runtime state. Keep any required runtime
data and environment settings separately. On the receiving computer, extract
the ZIP, configure `.env`, and run `npm ci` before starting the app.

```bash
npm install
npm run dev
npm run build
```

## CDC backend

The CDC dashboard uses MySQL. The current baseline schema is in `database/cdc_mysql.sql`. The optional D1 example is independent of CDC.

- `POST /api/uploads` validates and imports Product Catalog, Business Report, and Order Excel workbooks.
- Every successful upload is an immutable snapshot. A new catalog is compared only with the latest previous catalog.
- Catalog comparison records missing ASINs, replacement ASINs matched by SKU, and field-by-field changes across every supplied catalog column.
- `GET /api/dashboard`, `GET /api/tracking`, and `GET /api/uploads` power the existing UI.
- `POST /api/tracking/merge` preserves a confirmed previous-to-current ASIN link in history.
- Order imports intentionally exclude buyer contact and shipping-address fields.

## Production deployment

1. Provision the Node.js host, HTTPS endpoint, encrypted persistent storage, and MySQL database. Review the deployment and Amazon data controls in `SECURITY_REVIEW.md`. Apply `database/cdc_mysql.sql` to a new empty CDC database. For an existing database, back it up and compare its schema with `db/schema.ts` before applying changes.
2. Set the production service environment through the host's secret store. Configure `APP_ORIGIN` to the exact HTTPS origin. Configure dashboard authentication, database credentials, the remote MySQL CA, and the Amazon integration. Enable the existing security, database encryption, and retention flags only after the corresponding controls are verified. Keep the Amazon data key and dashboard session secret stable across deployment and backup restores.
3. Run `npm ci` and `npm test` from the source root. Start the built application with `npm start` using the approved production environment. Keep the source scripts and their runtime available on the sync host.
4. Restore the authorized MySQL backup and encrypted report storage if migrating hosts. Confirm the runtime working directory and persistent paths used for `outputs/amazon-cdc`, `AMAZON_MONITOR_DATA_DIR`, and the dashboard user store. Run `node scripts/check-amazon-database-sync.mjs` with the same environment as the dashboard to check CDC snapshot counts without writing data.
5. Schedule `npm run amazon:auto-sync -- --interval-minutes 1440 --timezone Asia/Kolkata` once per day on the deployment host if daily morning refresh is required. Use a single scheduler, run from the project root, and pass the production environment to the worker. Verify a completed run, including the Dashboard database job, and check the dashboard's last-update timestamp. A schedule on a development workstation tracks only that workstation's worker.
6. On the deployed HTTPS URL, verify anonymous requests reach sign-in, authorized login works, and Sales Analytics, Orders, Sales & Profit, Inventory, and Account Health load. Compare two date ranges and one product selection against known data. Shipment cards use the previous calendar year. Fulfillment Orders uses the selected range.

## Useful Commands

- `npm run dev`: start local development
- `npm run build`: verify the vinext build output
- `npm test`: build the production bundle and run the automated test suite
- `npm run amazon:sync`: manually refresh the Amazon catalog, listings, and Account Health.
- `npm run amazon:auto-sync:configure`: save the automatic-sync status. On Windows, run `scripts/install-amazon-auto-sync-task.ps1` once to create the daily Task Scheduler job. The worker runs sequentially, preserves the existing encrypted data on a failed pull, and does not run overlapping syncs.
- `npm run amazon:reset-pull-data`: clear only saved Amazon pull storage. It does not delete dashboard Excel uploads or the application database.
- `npm run amazon:backfill`: pull two calendar years of Amazon order-report history in 30-day, resumable report batches, then future daily syncs refresh the most recent seven days.
- `npm run amazon:sync-database`: replace the configured CDC dashboard account’s catalog and order records with the latest encrypted Amazon pull. Daily automation runs this after the Amazon pulls finish.

## Learn More

- [vinext Documentation](https://github.com/cloudflare/vinext)
- [Drizzle MySQL Guide](https://orm.drizzle.team/docs/get-started/mysql-new)

Sales & Profit uses the saved Amazon SP-API order reports and latest catalog snapshot, rather than the reference workbook. Open Sales & Profit below Amazon Account Health, choose dates, and use **Pull latest from Amazon** to refresh orders, financial transactions and listings. Scheduled Amazon sync also refreshes financial transactions for the last 60 days. Manual pulls include the preceding comparison period.

Financial pulls try Finances API 2024-06-19, then the account-authorized v0 Financial Events API when the modern endpoint denies access. Legacy component amounts and original events are retained; unavailable legacy net totals are not fabricated. Account-level/undated events are preserved separately from dated marketplace summaries. Failed pulls preserve the last complete finance snapshot and show an error. Transactions and fee breakdowns retain currency, status and posted date; sales use order purchase date. Product/handling costs are seller inputs, so actual profit remains unavailable until those costs are supplied. The supplied metric-logic reference authorizes a $2/unit estimated handling charge. Provisional profit deducts this handling only and is labelled separately from actual profit. Actual cost/profit and refund-adjusted order counts remain unavailable until their required source inputs are available. Order headline counts follow COUNT(order records), not distinct order IDs.

Sales & Profit stock joins catalog seller SKUs to FBA Inventory fulfillable quantities; merchant listings retain their listing quantity. The page pull also refreshes FBA inventory. Prior-period stock remains unavailable without an appropriate historical snapshot.

Six-month Sales & Profit history covers the rolling calendar range shown in its own panel; boundary months are labelled partial. Monthly FBA ledger balances use US SELLABLE-disposition warehouse units and are separate from active/fulfillable listing counts. Completed broad finance backfills are retained in the encrypted history snapshot. Actual dated stock snapshots are used for prior-period comparisons, and subsequent inventory pulls preserve same-day catalog/stock observations for future comparisons.
