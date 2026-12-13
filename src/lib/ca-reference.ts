import { getDb } from "@/lib/db";
import type { CaReferenceMonth } from "@/lib/ca-monthly";

/** Monthly Director C/A figures from an older book, kept to compare against. */
export function ensureCaReferenceTable(): void {
  getDb().exec(`
    CREATE TABLE IF NOT EXISTS ca_reference_months (
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
      ym TEXT NOT NULL,
      cr REAL NOT NULL DEFAULT 0,
      dr REAL NOT NULL DEFAULT 0,
      source TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (company_id, ym)
    );
  `);
}

/** Every company's reference months, keyed by company id. */
export function listCaReference(): Record<string, CaReferenceMonth[]> {
  ensureCaReferenceTable();
  const rows = getDb()
    .prepare("SELECT company_id, ym, cr, dr FROM ca_reference_months ORDER BY company_id, ym")
    .all() as Array<CaReferenceMonth & { company_id: number }>;
  const out: Record<string, CaReferenceMonth[]> = {};
  for (const row of rows) {
    (out[String(row.company_id)] ??= []).push({ ym: row.ym, cr: row.cr, dr: row.dr });
  }
  return out;
}

/** Replace one company's reference months. */
export function replaceCaReference(companyId: number, months: CaReferenceMonth[], source?: string): number {
  ensureCaReferenceTable();
  const db = getDb();
  const insert = db.prepare(
    "INSERT INTO ca_reference_months (company_id, ym, cr, dr, source) VALUES (?, ?, ?, ?, ?)",
  );
  db.transaction(() => {
    db.prepare("DELETE FROM ca_reference_months WHERE company_id = ?").run(companyId);
    for (const month of months) insert.run(companyId, month.ym, month.cr, month.dr, source ?? null);
  })();
  return months.length;
}
