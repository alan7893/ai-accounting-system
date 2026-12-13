import path from "node:path";
import Database from "better-sqlite3";
import { ALAN_CLAIM_SHEET_ROW_BY_VOUCHER } from "@/lib/alan-claim-sheet-rows";
import { formatHongKongTimestamp } from "@/lib/claim-day";
import { nextClaimedAt } from "@/lib/claim";
import { EXPENSE_NATURES } from "@/lib/expense-natures";
import { cleanAccountCode, natureKey } from "@/lib/nature";
import { ensureDataDirs, getDbPath } from "@/lib/paths";
import { resolvePayment } from "@/lib/payment";
import { formatVoucherNo, nextBossVoucherNo, normalizeVoucherPrefix } from "@/lib/voucher";
import { hongKongDateFromTimestamp, statusFromReimbursementDate } from "@/lib/reimbursement";
import { matchesTextAndAmount } from "@/lib/search";
import { deleteUpload, rollbackStagedAttachment, stageAttachmentRename } from "@/lib/storage";
import type { Company, Entry, EntryFilters, Nature, PaymentSource } from "@/lib/types";

let dbInstance: Database.Database | null = null;

const ENTRY_COLUMNS = `
  e.id, e.company_id, c.name AS company_name, e.amount, e.currency,
  e.document_date, e.claim_day, e.nature, e.payment_source, e.counter_account_code, e.counter_account_name,
  e.reimbursement_date, e.claim_status, e.claimed_at,
  e.invoice_number, e.vendor_name, e.description,
  e.file_path, e.file_name, e.mime_type, e.extraction_status,
  e.created_at, e.updated_at
`;

function migrate(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS companies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      br_number TEXT,
      tax_id TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'HKD',
      document_date TEXT,
      claim_day TEXT,
      nature TEXT,
      payment_source TEXT NOT NULL DEFAULT 'bank',
      counter_account_code TEXT NOT NULL DEFAULT '2000-0001',
      counter_account_name TEXT NOT NULL DEFAULT 'BOC Bank Account',
      reimbursement_date TEXT,
      claim_status TEXT NOT NULL DEFAULT 'unclaimed',
      claimed_at TEXT,
      invoice_number TEXT,
      vendor_name TEXT,
      description TEXT,
      file_path TEXT,
      file_name TEXT,
      mime_type TEXT,
      extraction_status TEXT NOT NULL DEFAULT 'manual',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_entries_company ON entries(company_id);
    CREATE INDEX IF NOT EXISTS idx_entries_date ON entries(document_date);
    CREATE INDEX IF NOT EXISTS idx_entries_amount ON entries(amount);
  `);

  ensureColumn(db, "entries", "claim_day", "claim_day TEXT");
  ensureColumn(db, "entries", "nature", "nature TEXT");
  ensureColumn(db, "entries", "reimbursement_date", "reimbursement_date TEXT");
  ensureColumn(db, "entries", "claim_status", "claim_status TEXT NOT NULL DEFAULT 'unclaimed'");
  ensureColumn(db, "entries", "claimed_at", "claimed_at TEXT");
  ensureColumn(db, "entries", "payment_source", "payment_source TEXT NOT NULL DEFAULT 'bank'");
  ensureColumn(
    db,
    "entries",
    "counter_account_code",
    "counter_account_code TEXT NOT NULL DEFAULT '2000-0001'",
  );
  ensureColumn(
    db,
    "entries",
    "counter_account_name",
    "counter_account_name TEXT NOT NULL DEFAULT 'BOC Bank Account'",
  );
  ensureColumn(db, "entries", "drive_file_id", "drive_file_id TEXT");
  db.exec(`
    CREATE TABLE IF NOT EXISTS natures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_code TEXT,
      label TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_entries_claim_day ON entries(claim_day);
    CREATE INDEX IF NOT EXISTS idx_entries_claim ON entries(claim_status);
    CREATE INDEX IF NOT EXISTS idx_entries_reimbursement_date ON entries(reimbursement_date);
    CREATE INDEX IF NOT EXISTS idx_entries_payment_source ON entries(payment_source);
  `);
  ensureColumn(db, "natures", "account_code", "account_code TEXT");
  ensureColumn(db, "natures", "company_id", "company_id INTEGER REFERENCES companies(id)");
  ensureColumn(db, "companies", "voucher_prefix", "voucher_prefix TEXT");
  ensureColumn(db, "companies", "voucher_start", "voucher_start INTEGER");
  ensureColumn(db, "companies", "sheet_id", "sheet_id TEXT");
  ensureColumn(db, "companies", "drive_folder_id", "drive_folder_id TEXT");
  ensureColumn(db, "companies", "debit_account_code", "debit_account_code TEXT");
  ensureColumn(db, "companies", "year_end_month", "year_end_month INTEGER");
  db.exec(`
    CREATE TABLE IF NOT EXISTS bank_statements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
      account_code TEXT,
      account_name TEXT,
      period TEXT,
      file_path TEXT,
      file_name TEXT,
      mime_type TEXT,
      status TEXT NOT NULL DEFAULT 'uploaded',
      error TEXT,
      read_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_bank_statements_company ON bank_statements(company_id);
    CREATE TABLE IF NOT EXISTS bank_statement_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      statement_id INTEGER NOT NULL REFERENCES bank_statements(id) ON DELETE CASCADE,
      line_no INTEGER NOT NULL,
      txn_date TEXT,
      description TEXT,
      amount REAL NOT NULL,
      balance REAL,
      status TEXT NOT NULL DEFAULT 'unmatched',
      matched_kind TEXT,
      matched_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_bank_lines_statement ON bank_statement_lines(statement_id);
    CREATE INDEX IF NOT EXISTS idx_bank_lines_match ON bank_statement_lines(matched_kind, matched_id);
    CREATE TABLE IF NOT EXISTS claim_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
      claim_kind TEXT NOT NULL DEFAULT 'boss',
      claim_id INTEGER,
      file_path TEXT NOT NULL,
      file_name TEXT,
      mime_type TEXT,
      note TEXT,
      ai_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_claim_files_claim ON claim_files(claim_kind, claim_id);
    CREATE INDEX IF NOT EXISTS idx_claim_files_company ON claim_files(company_id);
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  ensureClaimTables(db);
  migrateNaturesPerCompany(db);
  backfillReimbursementDates(db);
  renameStoredAttachments(db);
}

/** employee_claims / boss_claims / cheques — see 2026-12-08 design spec. */
function ensureClaimTables(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS employee_claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_name TEXT NOT NULL,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'HKD',
      document_date TEXT,
      invoice_number TEXT,
      vendor_name TEXT,
      description TEXT,
      nature TEXT,
      claim_day TEXT,
      paid_at TEXT,
      file_path TEXT,
      file_name TEXT,
      mime_type TEXT,
      extraction_status TEXT NOT NULL DEFAULT 'manual',
      drive_file_id TEXT,
      legacy_entry_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS boss_claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      boss_name TEXT NOT NULL,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'HKD',
      document_date TEXT,
      invoice_number TEXT,
      vendor_name TEXT,
      description TEXT,
      nature TEXT,
      counter_account_code TEXT,
      counter_account_name TEXT,
      paid_at TEXT,
      file_path TEXT,
      file_name TEXT,
      mime_type TEXT,
      extraction_status TEXT NOT NULL DEFAULT 'manual',
      drive_file_id TEXT,
      legacy_entry_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cheques (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      writer_name TEXT NOT NULL,
      cheque_number TEXT,
      cheque_date TEXT,
      bank_account_code TEXT,
      bank_account_name TEXT,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'HKD',
      document_date TEXT,
      invoice_number TEXT,
      vendor_name TEXT,
      description TEXT,
      nature TEXT,
      paid_at TEXT,
      file_path TEXT,
      file_name TEXT,
      mime_type TEXT,
      extraction_status TEXT NOT NULL DEFAULT 'manual',
      drive_file_id TEXT,
      legacy_entry_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_employee_claims_company ON employee_claims(company_id);
    CREATE INDEX IF NOT EXISTS idx_employee_claims_date ON employee_claims(document_date);
    CREATE INDEX IF NOT EXISTS idx_employee_claims_paid ON employee_claims(paid_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_employee_claims_legacy ON employee_claims(legacy_entry_id);

    CREATE INDEX IF NOT EXISTS idx_boss_claims_company ON boss_claims(company_id);
    CREATE INDEX IF NOT EXISTS idx_boss_claims_date ON boss_claims(document_date);
    CREATE INDEX IF NOT EXISTS idx_boss_claims_paid ON boss_claims(paid_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_boss_claims_legacy ON boss_claims(legacy_entry_id);

    CREATE INDEX IF NOT EXISTS idx_cheques_company ON cheques(company_id);
    CREATE INDEX IF NOT EXISTS idx_cheques_date ON cheques(document_date);
    CREATE INDEX IF NOT EXISTS idx_cheques_paid ON cheques(paid_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cheques_legacy ON cheques(legacy_entry_id);
  `);
  ensureColumn(db, "boss_claims", "voucher_no", "voucher_no INTEGER");
  ensureColumn(db, "boss_claims", "ledger_kind", "ledger_kind TEXT NOT NULL DEFAULT 'reimbursement'");
  ensureColumn(db, "boss_claims", "sheet_row", "sheet_row INTEGER");
  ensureColumn(db, "boss_claims", "ca_side", "ca_side TEXT NOT NULL DEFAULT 'cr'");
  ensureColumn(db, "employee_claims", "has_warranty", "has_warranty INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "boss_claims", "has_warranty", "has_warranty INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "cheques", "has_warranty", "has_warranty INTEGER NOT NULL DEFAULT 0");
  db.exec(`
    DROP INDEX IF EXISTS idx_boss_claims_voucher;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_boss_claims_company_voucher ON boss_claims(company_id, voucher_no);
    CREATE INDEX IF NOT EXISTS idx_boss_claims_ledger_kind ON boss_claims(ledger_kind);
    CREATE INDEX IF NOT EXISTS idx_boss_claims_sheet_row ON boss_claims(sheet_row);
    CREATE INDEX IF NOT EXISTS idx_employee_claims_warranty ON employee_claims(has_warranty);
    CREATE INDEX IF NOT EXISTS idx_boss_claims_warranty ON boss_claims(has_warranty);
    CREATE INDEX IF NOT EXISTS idx_cheques_warranty ON cheques(has_warranty);
  `);
  backfillBossSheetRows(db);
}

/** Fill sheet_row from the checked Alan claim voucher→row map; never invent rows. */
export function backfillBossSheetRows(db: Database.Database): {
  updated: number;
  mapped: number;
} {
  const update = db.prepare(
    `UPDATE boss_claims
     SET sheet_row = @sheet_row, updated_at = datetime('now')
     WHERE voucher_no = @voucher_no
       AND (sheet_row IS NULL OR sheet_row != @sheet_row)
       AND company_id IN (
         SELECT id FROM companies WHERE voucher_prefix IS NULL OR TRIM(voucher_prefix) = ''
       )`,
  );
  let updated = 0;
  const run = db.transaction(() => {
    for (const [voucher_no, sheet_row] of ALAN_CLAIM_SHEET_ROW_BY_VOUCHER) {
      const result = update.run({ voucher_no, sheet_row });
      updated += Number(result.changes);
    }
  });
  run();
  return { updated, mapped: ALAN_CLAIM_SHEET_ROW_BY_VOUCHER.size };
}

function migrateNaturesPerCompany(db: Database.Database): void {
  // Account codes used to be one global list. Each company now keeps its own list,
  // so the old global unique indexes go and uniqueness is per company.
  db.exec(`
    DROP INDEX IF EXISTS idx_natures_label;
    DROP INDEX IF EXISTS idx_natures_account_code;
  `);
  adoptOrphanNatures(db);
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_natures_company_code ON natures(company_id, account_code);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_natures_company_label ON natures(company_id, label);
  `);
}

/** Natures saved before the per-company change belong to the first company (lowest id). */
function adoptOrphanNatures(db: Database.Database): void {
  const first = db.prepare(`SELECT MIN(id) AS id FROM companies`).get() as { id: number | null };
  if (first.id == null) return;
  db.prepare(`UPDATE natures SET company_id = ? WHERE company_id IS NULL`).run(first.id);
}

/**
 * Adds the default expense chart (23 codes, not 6000-0019) to one company.
 * Codes or names the company already has are left alone, so it is safe to run again.
 */
export function seedDefaultNatures(
  companyId: number,
): { ok: true; added: number } | { ok: false; reason: string } {
  if (!getCompany(companyId)) return { ok: false, reason: "找不到所選公司。" };
  const db = getDb();
  let added = 0;
  db.transaction(() => {
    for (const item of EXPENSE_NATURES) {
      if (natureConflict(companyId, item.account_code, item.label)) continue;
      db.prepare(`INSERT INTO natures (company_id, account_code, label) VALUES (?, ?, ?)`).run(
        companyId,
        item.account_code,
        item.label,
      );
      added += 1;
    }
  })();
  return { ok: true, added };
}

function backfillReimbursementDates(db: Database.Database): void {
  // Only rows still marked claimed and missing 報銷日期. Unclaimed rows stay empty,
  // even when claimed_at remains from an earlier toggle. A date the user already
  // set, or later cleared, is not rewritten.
  const rows = db
    .prepare(
      `SELECT id, claimed_at
       FROM entries
       WHERE claim_status = 'claimed'
         AND (reimbursement_date IS NULL OR reimbursement_date = '')`,
    )
    .all() as { id: number; claimed_at: string | null }[];
  if (rows.length === 0) return;

  const setDate = db.prepare(
    `UPDATE entries
     SET reimbursement_date = @day, claim_status = 'claimed'
     WHERE id = @id AND (reimbursement_date IS NULL OR reimbursement_date = '')`,
  );
  const clearStatus = db.prepare(
    `UPDATE entries
     SET claim_status = 'unclaimed'
     WHERE id = @id AND (reimbursement_date IS NULL OR reimbursement_date = '')`,
  );
  const apply = db.transaction(() => {
    for (const row of rows) {
      const day = hongKongDateFromTimestamp(row.claimed_at);
      if (day) setDate.run({ id: row.id, day });
      else clearStatus.run({ id: row.id });
    }
  });
  apply();
}

function ensureColumn(
  db: Database.Database,
  table: string,
  column: string,
  definition: string,
): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!columns.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
  }
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;
  ensureDataDirs();
  const db = new Database(getDbPath());
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrate(db);
  dbInstance = db;
  return db;
}

export function listCompanies(): Company[] {
  const db = getDb();
  const maxByCompany = new Map(
    (db.prepare(`SELECT company_id, MAX(voucher_no) AS m FROM boss_claims GROUP BY company_id`).all() as Array<{
      company_id: number;
      m: number | null;
    }>).map((row) => [row.company_id, row.m]),
  );
  const rows = db
    .prepare(
      `SELECT id, name, br_number, tax_id, notes, voucher_prefix, voucher_start, sheet_id, drive_folder_id, debit_account_code, year_end_month, created_at, updated_at
       FROM companies
       ORDER BY name COLLATE NOCASE ASC`,
    )
    .all() as Company[];
  return rows.map((company) => ({
    ...company,
    next_voucher_label: formatVoucherNo(
      nextBossVoucherNo(maxByCompany.get(company.id), company),
      company.voucher_prefix,
    ),
  }));
}

export function getCompany(id: number): Company | undefined {
  return getDb()
    .prepare(
      `SELECT id, name, br_number, tax_id, notes, voucher_prefix, voucher_start, sheet_id, drive_folder_id, debit_account_code, year_end_month, created_at, updated_at
       FROM companies WHERE id = ?`,
    )
    .get(id) as Company | undefined;
}

export type CompanyInput = {
  name: string;
  br_number?: string | null;
  tax_id?: string | null;
  notes?: string | null;
  voucher_prefix?: string | null;
  voucher_start?: number | null;
  sheet_id?: string | null;
  drive_folder_id?: string | null;
  debit_account_code?: string | null;
  year_end_month?: number | null;
};

function companyParams(input: CompanyInput, existing?: Company) {
  const pick = <K extends keyof CompanyInput>(key: K) =>
    input[key] === undefined && existing ? (existing as unknown as CompanyInput)[key] : input[key];
  const start = pick("voucher_start");
  return {
    name: input.name.trim(),
    br_number: emptyToNull(input.br_number),
    tax_id: emptyToNull(input.tax_id),
    notes: emptyToNull(input.notes),
    voucher_prefix: normalizeVoucherPrefix(pick("voucher_prefix")),
    voucher_start: start == null || !Number.isInteger(Number(start)) || Number(start) <= 0 ? null : Number(start),
    sheet_id: extractGoogleId(pick("sheet_id")),
    drive_folder_id: extractGoogleId(pick("drive_folder_id")),
    debit_account_code: emptyToNull(pick("debit_account_code")),
    year_end_month: normalizeYearEndMonth(pick("year_end_month")),
  };
}

function normalizeYearEndMonth(value: unknown): number | null {
  const n = Number(value);
  return value != null && value !== "" && Number.isInteger(n) && n >= 1 && n <= 12 ? n : null;
}

/** Accepts a bare id or a Google Sheets / Drive URL and returns the id. */
export function extractGoogleId(value: string | null | undefined): string | null {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return null;
  const fromUrl = /\/(?:d|folders)\/([A-Za-z0-9_-]{10,})/.exec(trimmed) ?? /[?&]id=([A-Za-z0-9_-]{10,})/.exec(trimmed);
  if (fromUrl) return fromUrl[1];
  return /^[A-Za-z0-9_-]{10,}$/.test(trimmed) ? trimmed : null;
}

export function createCompany(input: CompanyInput): Company {
  const params = companyParams(input);
  assertVoucherPrefixFree(params.voucher_prefix, null);
  const result = getDb()
    .prepare(
      `INSERT INTO companies (name, br_number, tax_id, notes, voucher_prefix, voucher_start, sheet_id, drive_folder_id, debit_account_code, year_end_month)
       VALUES (@name, @br_number, @tax_id, @notes, @voucher_prefix, @voucher_start, @sheet_id, @drive_folder_id, @debit_account_code, @year_end_month)`,
    )
    .run(params);
  adoptOrphanNatures(getDb());
  return getCompany(Number(result.lastInsertRowid))!;
}

export function updateCompany(id: number, input: CompanyInput): Company | undefined {
  const existing = getCompany(id);
  if (!existing) return undefined;
  const params = companyParams(input, existing);
  assertVoucherPrefixFree(params.voucher_prefix, id);
  getDb()
    .prepare(
      `UPDATE companies
       SET name = @name,
           br_number = @br_number,
           tax_id = @tax_id,
           notes = @notes,
           voucher_prefix = @voucher_prefix,
           voucher_start = @voucher_start,
           sheet_id = @sheet_id,
           drive_folder_id = @drive_folder_id,
           debit_account_code = @debit_account_code,
           year_end_month = @year_end_month,
           updated_at = datetime('now')
       WHERE id = @id`,
    )
    .run({ id, ...params });
  return getCompany(id);
}

function assertVoucherPrefixFree(prefix: string | null, selfId: number | null): void {
  if (!prefix) return;
  if (!/^[A-Z][A-Z0-9]{0,7}$/.test(prefix)) {
    throw new Error("憑證前綴只可用英文字母及數字（最多 8 個字），並以字母開頭。");
  }
  const clash = getDb()
    .prepare(`SELECT id FROM companies WHERE UPPER(TRIM(voucher_prefix)) = ? AND id IS NOT ?`)
    .get(prefix, selfId);
  if (clash) throw new Error("另一間公司已使用此憑證前綴。");
}

export function deleteCompany(id: number): { ok: true } | { ok: false; reason: string } {
  const db = getDb();
  const counts = [
    (db.prepare(`SELECT COUNT(*) AS c FROM entries WHERE company_id = ?`).get(id) as { c: number }).c,
    (db.prepare(`SELECT COUNT(*) AS c FROM employee_claims WHERE company_id = ?`).get(id) as { c: number })
      .c,
    (db.prepare(`SELECT COUNT(*) AS c FROM boss_claims WHERE company_id = ?`).get(id) as { c: number }).c,
    (db.prepare(`SELECT COUNT(*) AS c FROM cheques WHERE company_id = ?`).get(id) as { c: number }).c,
    (db.prepare(`SELECT COUNT(*) AS c FROM bank_statements WHERE company_id = ?`).get(id) as { c: number }).c,
    (db.prepare(`SELECT COUNT(*) AS c FROM claim_files WHERE company_id = ?`).get(id) as { c: number }).c,
  ];
  if (counts.some((c) => c > 0)) {
    return { ok: false, reason: "此公司仍有單據記錄，無法刪除。" };
  }
  db.prepare(`DELETE FROM natures WHERE company_id = ?`).run(id);
  const result = db.prepare(`DELETE FROM companies WHERE id = ?`).run(id);
  if (result.changes === 0) {
    return { ok: false, reason: "找不到此公司。" };
  }
  return { ok: true };
}

export function listEntries(filters: EntryFilters = {}): Entry[] {
  const where: string[] = [];
  const params: Record<string, unknown> = {};
  const mode = filters.match ?? "filter";

  if (filters.companyId) {
    where.push("e.company_id = @companyId");
    params.companyId = filters.companyId;
  }
  if (filters.dateFrom) {
    where.push("e.document_date >= @dateFrom");
    params.dateFrom = filters.dateFrom;
  }
  if (filters.dateTo) {
    where.push("e.document_date <= @dateTo");
    params.dateTo = filters.dateTo;
  }
  if (filters.claimDayFrom) {
    where.push("e.claim_day >= @claimDayFrom");
    params.claimDayFrom = filters.claimDayFrom;
  }
  if (filters.claimDayTo) {
    where.push("e.claim_day <= @claimDayTo");
    params.claimDayTo = filters.claimDayTo;
  }
  if (filters.amountMin !== undefined && !Number.isNaN(filters.amountMin)) {
    where.push("e.amount >= @amountMin");
    params.amountMin = filters.amountMin;
  }
  if (filters.amountMax !== undefined && !Number.isNaN(filters.amountMax)) {
    where.push("e.amount <= @amountMax");
    params.amountMax = filters.amountMax;
  }
  if (filters.claimStatus === "claimed") {
    where.push("e.reimbursement_date IS NOT NULL AND e.reimbursement_date != ''");
  } else if (filters.claimStatus === "unclaimed") {
    where.push("(e.reimbursement_date IS NULL OR e.reimbursement_date = '')");
  }
  if (filters.paymentSource === "bank" || filters.paymentSource === "director") {
    where.push("e.payment_source = @paymentSource");
    params.paymentSource = filters.paymentSource;
  }
  if (mode === "filter" && filters.q?.trim()) {
    where.push(
      `(e.vendor_name LIKE @q OR e.invoice_number LIKE @q OR e.description LIKE @q OR e.nature LIKE @q OR c.name LIKE @q
        OR e.counter_account_code LIKE @q OR e.counter_account_name LIKE @q
        OR EXISTS (
          SELECT 1 FROM natures n
          WHERE n.label = e.nature AND n.company_id = e.company_id
            AND (n.account_code LIKE @q OR (n.account_code || ' ' || n.label) LIKE @q)
        ))`,
    );
    params.q = `%${filters.q.trim()}%`;
  }

  const sql = `
    SELECT ${ENTRY_COLUMNS}
    FROM entries e
    JOIN companies c ON c.id = e.company_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ${orderBy(filters)}
  `;

  const rows = (getDb().prepare(sql).all(params) as Entry[]).map(presentEntry);
  if (mode !== "exact" && mode !== "similar") return rows;
  return rows.filter((entry) =>
    matchesTextAndAmount(entry, {
      mode,
      wording: filters.q,
      amount: filters.searchAmount,
    }),
  );
}

function orderBy(filters: EntryFilters): string {
  if (filters.sort === "reimbursement_date") {
    const direction = filters.order === "asc" ? "ASC" : "DESC";
    return `
      ORDER BY
        CASE WHEN e.reimbursement_date IS NULL OR e.reimbursement_date = '' THEN 1 ELSE 0 END ASC,
        e.reimbursement_date ${direction},
        e.id DESC
    `;
  }
  return "ORDER BY COALESCE(e.document_date, e.created_at) DESC, e.id DESC";
}

export function getEntryDriveFileId(id: number): string | null {
  const row = getDb()
    .prepare(`SELECT drive_file_id FROM entries WHERE id = ?`)
    .get(id) as { drive_file_id: string | null } | undefined;
  const value = row?.drive_file_id?.trim();
  return value ? value : null;
}

export function setEntryDriveFileId(id: number, fileId: string): void {
  getDb().prepare(`UPDATE entries SET drive_file_id = ? WHERE id = ?`).run(fileId, id);
}

export function getEntry(id: number): Entry | undefined {
  const row = getDb()
    .prepare(
      `SELECT ${ENTRY_COLUMNS}
       FROM entries e
       JOIN companies c ON c.id = e.company_id
       WHERE e.id = ?`,
    )
    .get(id) as Entry | undefined;
  return row ? presentEntry(row) : undefined;
}

export function createEntry(input: {
  company_id: number;
  amount: number;
  currency: string;
  document_date?: string | null;
  claim_day?: string | null;
  nature?: string | null;
  payment_source?: string | null;
  counter_account_code?: string | null;
  reimbursement_date?: string | null;
  invoice_number?: string | null;
  vendor_name?: string | null;
  description?: string | null;
  file_path?: string | null;
  file_name?: string | null;
  mime_type?: string | null;
  extraction_status?: Entry["extraction_status"];
  now?: string;
}): Entry {
  const claim = claimFields(emptyToNull(input.reimbursement_date), null, input.now);
  const payment = paymentForWrite(input);
  const result = getDb()
    .prepare(
      `INSERT INTO entries (
         company_id, amount, currency, document_date, claim_day, nature,
         payment_source, counter_account_code, counter_account_name,
         reimbursement_date, claim_status, claimed_at, invoice_number, vendor_name, description,
         file_path, file_name, mime_type, extraction_status
       ) VALUES (
         @company_id, @amount, @currency, @document_date, @claim_day, @nature,
         @payment_source, @counter_account_code, @counter_account_name,
         @reimbursement_date, @claim_status, @claimed_at, @invoice_number, @vendor_name, @description,
         @file_path, @file_name, @mime_type, @extraction_status
       )`,
    )
    .run({
      company_id: input.company_id,
      amount: input.amount,
      currency: (input.currency || "HKD").trim().toUpperCase(),
      document_date: emptyToNull(input.document_date),
      claim_day: emptyToNull(input.claim_day),
      nature: emptyToNull(input.nature),
      payment_source: payment.payment_source,
      counter_account_code: payment.counter_account_code,
      counter_account_name: payment.counter_account_name,
      reimbursement_date: claim.reimbursement_date,
      claim_status: claim.claim_status,
      claimed_at: claim.claimed_at,
      invoice_number: emptyToNull(input.invoice_number),
      vendor_name: emptyToNull(input.vendor_name),
      description: emptyToNull(input.description),
      file_path: emptyToNull(input.file_path),
      file_name: emptyToNull(input.file_name),
      mime_type: emptyToNull(input.mime_type),
      extraction_status: input.extraction_status || "manual",
    });
  const createdId = Number(result.lastInsertRowid);
  applyAttachmentRename(getDb(), createdId);
  return getEntry(createdId)!;
}

export function updateEntry(
  id: number,
  input: {
    company_id: number;
    amount: number;
    currency: string;
    document_date?: string | null;
    claim_day?: string | null;
    nature?: string | null;
    payment_source?: string | null;
    counter_account_code?: string | null;
    reimbursement_date?: string | null;
    invoice_number?: string | null;
    vendor_name?: string | null;
    description?: string | null;
    now?: string;
  },
): Entry | undefined {
  const existing = getEntry(id);
  if (!existing) return undefined;
  const reimbursementDate = nextText(input.reimbursement_date, existing.reimbursement_date);
  const claim = claimFields(reimbursementDate, existing.claimed_at, input.now);
  const payment = paymentForWrite(input, existing);
  getDb()
    .prepare(
      `UPDATE entries
       SET company_id = @company_id,
           amount = @amount,
           currency = @currency,
           document_date = @document_date,
           claim_day = @claim_day,
           nature = @nature,
           payment_source = @payment_source,
           counter_account_code = @counter_account_code,
           counter_account_name = @counter_account_name,
           reimbursement_date = @reimbursement_date,
           claim_status = @claim_status,
           claimed_at = @claimed_at,
           invoice_number = @invoice_number,
           vendor_name = @vendor_name,
           description = @description,
           updated_at = datetime('now')
       WHERE id = @id`,
    )
    .run({
      id,
      company_id: input.company_id,
      amount: input.amount,
      currency: (input.currency || "HKD").trim().toUpperCase(),
      document_date: nextText(input.document_date, existing.document_date),
      claim_day: nextText(input.claim_day, existing.claim_day),
      nature: nextText(input.nature, existing.nature),
      payment_source: payment.payment_source,
      counter_account_code: payment.counter_account_code,
      counter_account_name: payment.counter_account_name,
      reimbursement_date: claim.reimbursement_date,
      claim_status: claim.claim_status,
      claimed_at: claim.claimed_at,
      invoice_number: nextText(input.invoice_number, existing.invoice_number),
      vendor_name: nextText(input.vendor_name, existing.vendor_name),
      description: nextText(input.description, existing.description),
    });
  applyAttachmentRename(getDb(), id);
  return getEntry(id);
}

export function setReimbursementDate(
  id: number,
  reimbursementDate: string | null,
  now = formatHongKongTimestamp(new Date()),
): Entry | undefined {
  const existing = getEntry(id);
  if (!existing) return undefined;
  const claim = claimFields(emptyToNull(reimbursementDate), existing.claimed_at, now);
  getDb()
    .prepare(
      `UPDATE entries
       SET reimbursement_date = @reimbursement_date,
           claim_status = @claim_status,
           claimed_at = @claimed_at,
           updated_at = datetime('now')
       WHERE id = @id`,
    )
    .run({
      id,
      reimbursement_date: claim.reimbursement_date,
      claim_status: claim.claim_status,
      claimed_at: claim.claimed_at,
    });
  return getEntry(id);
}

export function listNatures(companyId?: number | null): Nature[] {
  const filter = companyId == null ? "" : "WHERE company_id = @companyId";
  return getDb()
    .prepare(
      `SELECT id, company_id, account_code, label, created_at, updated_at
       FROM natures
       ${filter}
       ORDER BY
         company_id ASC,
         CASE WHEN account_code IS NULL OR account_code = '' THEN 1 ELSE 0 END,
         account_code ASC,
         label ASC,
         id ASC`,
    )
    .all(companyId == null ? {} : { companyId }) as Nature[];
}

export function createNature(input: {
  company_id: number;
  account_code: string;
  label: string;
}): { ok: true; nature: Nature } | { ok: false; reason: string } {
  if (!getCompany(input.company_id)) return { ok: false, reason: "找不到所選公司。" };
  const cleaned = cleanNatureInput(input.account_code, input.label);
  if (!cleaned.ok) return cleaned;
  const conflict = natureConflict(input.company_id, cleaned.account_code, cleaned.label);
  if (conflict) return conflict;
  const result = getDb()
    .prepare(`INSERT INTO natures (company_id, account_code, label) VALUES (?, ?, ?)`)
    .run(input.company_id, cleaned.account_code, cleaned.label);
  const nature = getNature(Number(result.lastInsertRowid));
  if (!nature) return { ok: false, reason: "無法新增性質。" };
  return { ok: true, nature };
}

export function updateNature(
  id: number,
  input: { account_code: string; label: string },
): { ok: true; nature: Nature } | { ok: false; reason: string } {
  const current = getNature(id);
  if (!current) return { ok: false, reason: "找不到此性質。" };
  const cleaned = cleanNatureInput(input.account_code, input.label);
  if (!cleaned.ok) return cleaned;
  const conflict = natureConflict(current.company_id, cleaned.account_code, cleaned.label, id);
  if (conflict) return conflict;
  if (cleaned.label === current.label && cleaned.account_code === current.account_code) {
    return { ok: true, nature: current };
  }

  const db = getDb();
  db.transaction(() => {
    db.prepare(
      `UPDATE natures
       SET account_code = ?, label = ?, updated_at = datetime('now')
       WHERE id = ?`,
    ).run(cleaned.account_code, cleaned.label, id);
    if (cleaned.label !== current.label) {
      // Only this company's documents use this nature.
      for (const table of NATURE_TABLES) {
        db.prepare(
          `UPDATE ${table} SET nature = ?, updated_at = datetime('now')
           WHERE nature = ? AND company_id IS ?`,
        ).run(cleaned.label, current.label, current.company_id);
      }
    }
  })();
  const nature = getNature(id);
  if (!nature) return { ok: false, reason: "找不到此性質。" };
  return { ok: true, nature };
}

export function renameNature(
  id: number,
  label: string,
): { ok: true; nature: Nature } | { ok: false; reason: string } {
  const current = getNature(id);
  if (!current?.account_code) return { ok: false, reason: "請輸入科目編號。" };
  return updateNature(id, { account_code: current.account_code, label });
}

export function deleteNature(id: number): { ok: true } | { ok: false; reason: string } {
  const current = getNature(id);
  if (!current) return { ok: false, reason: "找不到此性質。" };
  const db = getDb();
  let count = 0;
  for (const table of NATURE_TABLES) {
    count += (
      db
        .prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE nature = ? AND company_id IS ?`)
        .get(current.label, current.company_id) as { c: number }
    ).c;
  }
  if (count > 0) {
    return {
      ok: false,
      reason: `此性質仍有 ${count} 筆單據使用，無法刪除。請先改那些單據的性質；已儲存的性質會保留。`,
    };
  }
  db.prepare(`DELETE FROM natures WHERE id = ?`).run(id);
  return { ok: true };
}

const NATURE_TABLES = ["entries", "employee_claims", "boss_claims", "cheques"] as const;

export function deleteEntry(id: number): Entry | undefined {
  const existing = getEntry(id);
  if (!existing) return undefined;
  getDb().prepare(`DELETE FROM entries WHERE id = ?`).run(id);
  return existing;
}

function presentEntry(row: Entry): Entry {
  const reimbursement_date = emptyToNull(row.reimbursement_date);
  const payment_source: PaymentSource = row.payment_source === "director" ? "director" : "bank";
  return {
    ...row,
    payment_source,
    counter_account_code: row.counter_account_code || "2000-0001",
    counter_account_name: row.counter_account_name || "BOC Bank Account",
    reimbursement_date,
    claim_status: statusFromReimbursementDate(reimbursement_date),
  };
}

function paymentForWrite(
  input: { payment_source?: string | null; counter_account_code?: string | null },
  existing?: Pick<Entry, "payment_source" | "counter_account_code" | "counter_account_name">,
): { payment_source: PaymentSource; counter_account_code: string; counter_account_name: string } {
  if (
    existing &&
    input.payment_source === undefined &&
    input.counter_account_code === undefined
  ) {
    return {
      payment_source: existing.payment_source,
      counter_account_code: existing.counter_account_code,
      counter_account_name: existing.counter_account_name,
    };
  }

  const sourceChanged =
    existing !== undefined &&
    input.payment_source !== undefined &&
    input.payment_source !== existing.payment_source;
  const code =
    input.counter_account_code === undefined
      ? sourceChanged
        ? null
        : existing?.counter_account_code
      : input.counter_account_code;
  const resolved = resolvePayment({
    source: input.payment_source === undefined ? existing?.payment_source : input.payment_source,
    code,
  });
  if (!resolved.ok) throw new Error(resolved.error);
  return resolved;
}

function claimFields(
  reimbursementDate: string | null,
  existingClaimedAt: string | null,
  now?: string,
): { reimbursement_date: string | null; claim_status: Entry["claim_status"]; claimed_at: string | null } {
  const claim_status = statusFromReimbursementDate(reimbursementDate);
  return {
    reimbursement_date: reimbursementDate,
    claim_status,
    claimed_at: nextClaimedAt({
      existingClaimedAt,
      nextStatus: claim_status,
      now: now ?? formatHongKongTimestamp(new Date()),
    }),
  };
}

function getNature(id: number): Nature | undefined {
  return getDb()
    .prepare(
      `SELECT id, company_id, account_code, label, created_at, updated_at FROM natures WHERE id = ?`,
    )
    .get(id) as Nature | undefined;
}

function cleanNatureInput(
  accountCode: string,
  label: string,
): { ok: true; account_code: string; label: string } | { ok: false; reason: string } {
  const code = cleanAccountCode(accountCode);
  if (!code.ok) return code;
  const cleanedLabel = cleanNatureLabel(label);
  if (!cleanedLabel.ok) return cleanedLabel;
  return { ok: true, account_code: code.account_code, label: cleanedLabel.label };
}

function natureConflict(
  companyId: number | null,
  accountCode: string,
  label: string,
  ignoreId?: number,
): { ok: false; reason: string } | null {
  const codeKey = natureKey(accountCode);
  const labelKey = natureKey(label);
  const pool =
    companyId == null ? listNatures().filter((item) => item.company_id == null) : listNatures(companyId);
  for (const item of pool) {
    if (ignoreId !== undefined && item.id === ignoreId) continue;
    if (item.account_code && natureKey(item.account_code) === codeKey) {
      return { ok: false, reason: "此公司已有相同科目編號。" };
    }
    if (natureKey(item.label) === labelKey) {
      return { ok: false, reason: "此公司已有相同性質。" };
    }
  }
  return null;
}

function cleanNatureLabel(label: string): { ok: true; label: string } | { ok: false; reason: string } {
  const trimmed = label.trim();
  if (!trimmed) return { ok: false, reason: "請輸入性質。" };
  if ([...trimmed].length > 100) return { ok: false, reason: "性質不可超過 100 字。" };
  return { ok: true, label: trimmed };
}

function renameStoredAttachments(db: Database.Database): void {
  const rows = db
    .prepare(
      `SELECT id FROM entries
       WHERE file_path IS NOT NULL AND trim(file_path) != ''
       ORDER BY id`,
    )
    .all() as { id: number }[];
  for (const row of rows) {
    try {
      applyAttachmentRename(db, row.id);
    } catch {
      // Keep the original path when a rename cannot be completed safely.
    }
  }
}

function applyAttachmentRename(db: Database.Database, id: number): void {
  const row = db
    .prepare(
      `SELECT id, invoice_number, document_date, vendor_name, file_path, file_name, mime_type
       FROM entries WHERE id = ?`,
    )
    .get(id) as
    | {
        id: number;
        invoice_number: string | null;
        document_date: string | null;
        vendor_name: string | null;
        file_path: string | null;
        file_name: string | null;
        mime_type: string | null;
      }
    | undefined;
  if (!row?.file_path) return;

  const reserved = db
    .prepare(
      `SELECT file_path FROM entries
       WHERE id != ? AND file_path IS NOT NULL AND trim(file_path) != ''`,
    )
    .all(id) as { file_path: string }[];
  const staged = stageAttachmentRename({
    entryId: row.id,
    invoiceNumber: row.invoice_number,
    documentDate: row.document_date,
    vendorName: row.vendor_name,
    filePath: row.file_path,
    fileName: row.file_name,
    mimeType: row.mime_type,
    reserved: reserved.map((item) => path.basename(item.file_path)),
  });
  if (!staged) return;
  if (staged.filePath === row.file_path && staged.fileName === row.file_name) return;

  try {
    db.prepare(
      `UPDATE entries SET file_path = @file_path, file_name = @file_name WHERE id = @id`,
    ).run({
      id: row.id,
      file_path: staged.filePath,
      file_name: staged.fileName,
    });
  } catch (error) {
    rollbackStagedAttachment(staged);
    throw error;
  }

  if (!staged.copied || staged.previousPath === staged.filePath) return;
  try {
    const still = db
      .prepare(`SELECT 1 AS ok FROM entries WHERE file_path = ? LIMIT 1`)
      .get(staged.previousPath) as { ok: number } | undefined;
    if (!still) deleteUpload(staged.previousPath);
  } catch {
    // The entry already points at the new file. An old copy can stay behind.
  }
}

function nextText(value: string | null | undefined, existing: string | null): string | null {
  if (value === undefined) return existing;
  return emptyToNull(value);
}

function emptyToNull(value?: string | null): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

export function getSetting(key: string): string | null {
  const row = getDb().prepare(`SELECT value FROM app_settings WHERE key = ?`).get(key) as
    | { value: string | null }
    | undefined;
  return row?.value ?? null;
}

export function setSetting(key: string, value: string | null): void {
  getDb()
    .prepare(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .run(key, value);
}

/** AI model picked in 設定 (see ai-model.ts); null = server default from OPENAI_*. */
export function getAiModelChoice(): string | null {
  return getSetting("ai_model");
}

/** Run receipt recognition as soon as a file is picked. On unless turned off in 設定. */
export function getAutoExtract(): boolean {
  return getSetting("auto_extract") !== "0";
}
