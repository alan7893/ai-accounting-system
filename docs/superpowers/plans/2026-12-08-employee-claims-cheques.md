# Employee / Boss Claims / Cheques Implementation Plan

> **For agentic workers:** Execute task-by-task. Spec: `docs/superpowers/specs/2026-12-08-employee-claims-cheques-design.md`.

**Goal:** Ship three separate ledgers (員工 claim / 老闆 claim / 支票) with entry UI, lists, `/reports`, safe SQLite migration from `entries`, and Drive/Sheets backup coverage.

**Architecture:** Add `employee_claims`, `boss_claims`, `cheques` tables; CRUD + filters in `src/lib/claims-db.ts`; shared upload/OCR composer modes; list browser with three tabs; reports aggregating by `document_date` month. After migration, `entries` writes stop; files and Drive ids are preserved.

**Tech Stack:** Next.js App Router, SQLite (`better-sqlite3` ^12.6.2 for Node 20), existing auth/OCR/backup.

## Global Constraints

- Node 20 production; `better-sqlite3` ^12.6.2 (not v13 / Node 22).
- No secrets / `.env.local` / `secrets/` in commits.
- Traditional Chinese (Hong Kong) UI.
- Migration backs up DB first; never deletes uploads.
- Bank import / auto-reconcile / bank charges out of scope.

## File map

| Area | Files |
| --- | --- |
| Types / paid_at | `src/lib/types.ts`, `src/lib/paid-at.ts` |
| Schema + CRUD + migrate | `src/lib/db.ts` (tables), `src/lib/claims-db.ts`, `scripts/migrate-entries-to-claims.ts` |
| APIs | `src/app/api/employee-claims/**`, `boss-claims/**`, `cheques/**`, `reports/route.ts`; freeze writes on `entries` |
| UI entry | `ClaimComposer.tsx`, pages under `/employee-claims/new`, `/boss-claims/new`, `/cheques/new` |
| UI list | `ClaimsBrowser.tsx`, update `app/page.tsx`, `AppHeader.tsx` |
| Reports | `app/reports/page.tsx`, `ReportsView.tsx` |
| Backup | `src/lib/google-backup.ts` (prefixed record keys) |
| Tests | `src/lib/claims*.test.ts`, extend `scripts/smoke.ts` |
| Deps | `package.json` pin better-sqlite3 |

## Tasks

- [ ] 1. Pin better-sqlite3; types; schema; claims CRUD; migration script + tests
- [ ] 2. API routes for three resources + paid_at PATCH; freeze entries writes
- [ ] 3. Entry composers (3 routes) reusing OCR upload
- [ ] 4. List browser with tabs, filters, mark paid today
- [ ] 5. `/reports` summaries + detail
- [ ] 6. Extend Google backup for new record kinds
- [ ] 7. Smoke + unit tests + `npm run build`
- [ ] 8. Commit, push, PR → `cursor/invoice-mvp-a8eb`
