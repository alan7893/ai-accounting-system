import Database from "better-sqlite3";
import { ensureDataDirs, getDbPath } from "@/lib/paths";
import type { Company, Entry, EntryFilters } from "@/lib/types";

let dbInstance: Database.Database | null = null;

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
  return getDb()
    .prepare(
      `SELECT id, name, br_number, tax_id, notes, created_at, updated_at
       FROM companies
       ORDER BY name COLLATE NOCASE ASC`,
    )
    .all() as Company[];
}

export function getCompany(id: number): Company | undefined {
  return getDb()
    .prepare(
      `SELECT id, name, br_number, tax_id, notes, created_at, updated_at
       FROM companies WHERE id = ?`,
    )
    .get(id) as Company | undefined;
}

export function createCompany(input: {
  name: string;
  br_number?: string | null;
  tax_id?: string | null;
  notes?: string | null;
}): Company {
  const result = getDb()
    .prepare(
      `INSERT INTO companies (name, br_number, tax_id, notes)
       VALUES (@name, @br_number, @tax_id, @notes)`,
    )
    .run({
      name: input.name.trim(),
      br_number: emptyToNull(input.br_number),
      tax_id: emptyToNull(input.tax_id),
      notes: emptyToNull(input.notes),
    });
  return getCompany(Number(result.lastInsertRowid))!;
}

export function updateCompany(
  id: number,
  input: {
    name: string;
    br_number?: string | null;
    tax_id?: string | null;
    notes?: string | null;
  },
): Company | undefined {
  const existing = getCompany(id);
  if (!existing) return undefined;
  getDb()
    .prepare(
      `UPDATE companies
       SET name = @name,
           br_number = @br_number,
           tax_id = @tax_id,
           notes = @notes,
           updated_at = datetime('now')
       WHERE id = @id`,
    )
    .run({
      id,
      name: input.name.trim(),
      br_number: emptyToNull(input.br_number),
      tax_id: emptyToNull(input.tax_id),
      notes: emptyToNull(input.notes),
    });
  return getCompany(id);
}

export function deleteCompany(id: number): { ok: true } | { ok: false; reason: string } {
  const count = getDb()
    .prepare(`SELECT COUNT(*) AS c FROM entries WHERE company_id = ?`)
    .get(id) as { c: number };
  if (count.c > 0) {
    return { ok: false, reason: "此公司仍有單據記錄，無法刪除。" };
  }
  const result = getDb().prepare(`DELETE FROM companies WHERE id = ?`).run(id);
  if (result.changes === 0) {
    return { ok: false, reason: "找不到此公司。" };
  }
  return { ok: true };
}

export function listEntries(filters: EntryFilters = {}): Entry[] {
  const where: string[] = [];
  const params: Record<string, unknown> = {};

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
  if (filters.amountMin !== undefined && !Number.isNaN(filters.amountMin)) {
    where.push("e.amount >= @amountMin");
    params.amountMin = filters.amountMin;
  }
  if (filters.amountMax !== undefined && !Number.isNaN(filters.amountMax)) {
    where.push("e.amount <= @amountMax");
    params.amountMax = filters.amountMax;
  }
  if (filters.q?.trim()) {
    where.push(
      `(e.vendor_name LIKE @q OR e.invoice_number LIKE @q OR e.description LIKE @q OR c.name LIKE @q)`,
    );
    params.q = `%${filters.q.trim()}%`;
  }

  const sql = `
    SELECT e.id, e.company_id, c.name AS company_name, e.amount, e.currency,
           e.document_date, e.invoice_number, e.vendor_name, e.description,
           e.file_path, e.file_name, e.mime_type, e.extraction_status,
           e.created_at, e.updated_at
    FROM entries e
    JOIN companies c ON c.id = e.company_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY COALESCE(e.document_date, e.created_at) DESC, e.id DESC
  `;

  return getDb().prepare(sql).all(params) as Entry[];
}

export function getEntry(id: number): Entry | undefined {
  return getDb()
    .prepare(
      `SELECT e.id, e.company_id, c.name AS company_name, e.amount, e.currency,
              e.document_date, e.invoice_number, e.vendor_name, e.description,
              e.file_path, e.file_name, e.mime_type, e.extraction_status,
              e.created_at, e.updated_at
       FROM entries e
       JOIN companies c ON c.id = e.company_id
       WHERE e.id = ?`,
    )
    .get(id) as Entry | undefined;
}

export function createEntry(input: {
  company_id: number;
  amount: number;
  currency: string;
  document_date?: string | null;
  invoice_number?: string | null;
  vendor_name?: string | null;
  description?: string | null;
  file_path?: string | null;
  file_name?: string | null;
  mime_type?: string | null;
  extraction_status?: Entry["extraction_status"];
}): Entry {
  const result = getDb()
    .prepare(
      `INSERT INTO entries (
         company_id, amount, currency, document_date, invoice_number,
         vendor_name, description, file_path, file_name, mime_type, extraction_status
       ) VALUES (
         @company_id, @amount, @currency, @document_date, @invoice_number,
         @vendor_name, @description, @file_path, @file_name, @mime_type, @extraction_status
       )`,
    )
    .run({
      company_id: input.company_id,
      amount: input.amount,
      currency: (input.currency || "HKD").trim().toUpperCase(),
      document_date: emptyToNull(input.document_date),
      invoice_number: emptyToNull(input.invoice_number),
      vendor_name: emptyToNull(input.vendor_name),
      description: emptyToNull(input.description),
      file_path: emptyToNull(input.file_path),
      file_name: emptyToNull(input.file_name),
      mime_type: emptyToNull(input.mime_type),
      extraction_status: input.extraction_status || "manual",
    });
  return getEntry(Number(result.lastInsertRowid))!;
}

export function updateEntry(
  id: number,
  input: {
    company_id: number;
    amount: number;
    currency: string;
    document_date?: string | null;
    invoice_number?: string | null;
    vendor_name?: string | null;
    description?: string | null;
  },
): Entry | undefined {
  const existing = getEntry(id);
  if (!existing) return undefined;
  getDb()
    .prepare(
      `UPDATE entries
       SET company_id = @company_id,
           amount = @amount,
           currency = @currency,
           document_date = @document_date,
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
      document_date: emptyToNull(input.document_date),
      invoice_number: emptyToNull(input.invoice_number),
      vendor_name: emptyToNull(input.vendor_name),
      description: emptyToNull(input.description),
    });
  return getEntry(id);
}

export function deleteEntry(id: number): Entry | undefined {
  const existing = getEntry(id);
  if (!existing) return undefined;
  getDb().prepare(`DELETE FROM entries WHERE id = ?`).run(id);
  return existing;
}

function emptyToNull(value?: string | null): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}
