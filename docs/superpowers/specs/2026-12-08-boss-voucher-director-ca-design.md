# Boss voucher numbers & Director C/A tab — design

| Item | Detail |
| --- | --- |
| Product | invoice (`alan7893/ai-accounting-system`) |
| Date | 2026-12-08 |
| Base branch | `cursor/employee-claims-impl-ed60` |
| Status | Owner decisions locked; implement in this PR |

## Decisions (owner)

1. Sequential **`voucher_no`** on `boss_claims`, separate from `invoice_number` (receipt number, e.g. T3002).
2. Historical reimbursement claims keep vouchers **154–653**. New creates allocate from **654** upward. Concurrent creates must not share a number.
3. Stored attachment basename follows voucher: `154.pdf`, `655.jpg` (keep original extension).
4. List must open/view attachments including PDF. HEIC preview not required (existing lightbox).
5. Reimbursement date = `paid_at`. Import uses sheet column K “Claim Date”.
6. Counter account for new/imported boss reimbursement claims and Director C/A entries: **`3001-0001` Director C/A - A**. Existing two rows on `3000-0001` stay unchanged; leave their `voucher_no` null.
7. Fourth documents tab **「Director C/A」**, separate from 老闆 claim. Entries there are director current-account settlements with counter `3001-0001` automatic. 老闆 claim tab shows only reimbursement claims.
8. Prefer small schema change (`ledger_kind` on `boss_claims`) — not a new subsystem. Do **not** import historical Director C/A vouchers 1510–1561.
9. Local-manifest importer only (no Drive/sheet fetch in this change).

## Schema

On `boss_claims`:

| Column | Type | Notes |
| --- | --- | --- |
| `voucher_no` | `INTEGER NULL` | Unique when set. Existing rows stay null. |
| `ledger_kind` | `TEXT NOT NULL DEFAULT 'reimbursement'` | `'reimbursement'` \| `'director_ca'` |

Indexes: unique on `voucher_no` (SQLite allows multiple NULLs).

Missing photos: `file_path` / `file_name` / `mime_type` remain null. UI already shows `—` in the file column. No extra flag column.

## Numbering

- Constant floor: historical max **653** → next live number starts at **654**.
- Allocate inside an immediate SQLite transaction:  
  `next = max(COALESCE(MAX(voucher_no), 0), 653) + 1`, insert, commit.
- Unique index + retry on `SQLITE_CONSTRAINT_UNIQUE` for concurrent races.
- Import may supply an explicit `voucher_no` (idempotent key); skips auto-allocation.
- Attachment rename for boss rows uses `String(voucher_no)` as stem when present; otherwise keeps invoice-based naming (null-voucher legacy rows).

## UI / API

- Documents tabs: 員工 claim \| 老闆 claim \| **Director C/A** \| 支票.
- `listBossClaims({ ledgerKind })` filters; boss tab → `reimbursement`, Director C/A tab → `director_ca`.
- New entry: `/boss-claims/new` (reimbursement, default counter `3001-0001`) and `/director-ca/new` (locked counter `3001-0001`, `ledger_kind=director_ca`).
- List shows **憑證號** (`voucher_no`) for both boss-related tabs; file cell opens `FilePreview` (PDF iframe already supported).
- Reports: add `voucher_no` column when present on boss rows; Director C/A rows remain under boss source totals (same table).

## Importer

Command: `npm run import:boss-claims -- --manifest path/to/manifest.json|csv`

Manifest row fields:

- `voucher_no` (required, unique key)
- `document_date`
- `vendor` / `vendor_name`
- `nature` / `category`
- `details` / `description`
- `amount` (HKD)
- `claim_date` / `paid_at` (Claim Date → `paid_at`)
- `attachment_path` (optional local path)
- `drive_file_id` (optional)
- `company_id` or `company_name` (optional; default first company / match by name)
- `boss_name` (optional; default `Director`)
- `ledger_kind` (optional; default `reimbursement`)

Behaviour:

- Backup SQLite (and wal/shm) before writes.
- Idempotent: skip if `voucher_no` already exists.
- Copy attachment into uploads as `{voucher_no}{ext}`; two vouchers may share one source path (copied twice under each voucher name).
- Never delete existing rows or uploads.
- Print inserted/skipped counts and amount totals.
