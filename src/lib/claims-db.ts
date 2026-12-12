import fs from "node:fs";
import path from "node:path";
import { sheetRowForAlanClaimVoucher } from "@/lib/boss-sheet-links";
import { backfillBossSheetRows, getCompany, getDb, listNatures } from "@/lib/db";
import { hongKongCalendar } from "@/lib/hk-period";
import { isPaid, statusFromPaidAt } from "@/lib/paid-at";
import {
  companyCounterAccounts,
  defaultDebitAccount,
  defaultDirectorAccount,
  findCounterAccount,
  resolvePayment,
  type CompanyCounterAccounts,
} from "@/lib/payment";
import { deleteUpload, rollbackStagedAttachment, stageAttachmentRename } from "@/lib/storage";
import type {
  BossClaim,
  BossLedgerKind,
  Cheque,
  ClaimKind,
  DocumentFilters,
  EmployeeClaim,
  ReportRow,
  ReportSummary,
  ExtraFile,
  CaSide,
} from "@/lib/types";
import {
  bossAttachmentStem,
  formatVoucherNo,
  nextBossVoucherNo,
  normalizeVoucherPrefix,
} from "@/lib/voucher";

const EMPLOYEE_COLUMNS = `
  e.id, e.employee_name, e.company_id, c.name AS company_name, e.amount, e.currency,
  e.document_date, e.invoice_number, e.vendor_name, e.description, e.nature, e.claim_day, e.paid_at,
  e.has_warranty,
  e.file_path, e.file_name, e.mime_type, e.extraction_status, e.drive_file_id, e.legacy_entry_id,
  e.created_at, e.updated_at
`;

const BOSS_COLUMNS = `
  e.id, e.boss_name, e.company_id, c.name AS company_name, e.amount, e.currency,
  e.document_date, e.invoice_number, e.vendor_name, e.description, e.nature,
  e.counter_account_code, e.counter_account_name, e.paid_at, e.voucher_no, e.sheet_row, e.ledger_kind, e.ca_side,
  c.voucher_prefix AS voucher_prefix,
  e.has_warranty,
  e.file_path, e.file_name, e.mime_type, e.extraction_status, e.drive_file_id, e.legacy_entry_id,
  e.created_at, e.updated_at
`;

const CHEQUE_COLUMNS = `
  e.id, e.writer_name, e.cheque_number, e.cheque_date, e.bank_account_code, e.bank_account_name,
  e.company_id, c.name AS company_name, e.amount, e.currency,
  e.document_date, e.invoice_number, e.vendor_name, e.description, e.nature, e.paid_at,
  e.has_warranty,
  e.file_path, e.file_name, e.mime_type, e.extraction_status, e.drive_file_id, e.legacy_entry_id,
  e.created_at, e.updated_at
`;

export const CLAIM_KIND_LABELS: Record<ClaimKind, string> = {
  employee: "員工 claim",
  boss: "老闆 claim",
  cheque: "支票",
};

export function hongKongToday(now = new Date()): string {
  const { year, month, day } = hongKongCalendar(now);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function emptyToNull(value?: string | null): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function nextText(value: string | null | undefined, existing: string | null): string | null {
  if (value === undefined) return existing;
  return emptyToNull(value);
}

function orderSql(alias: string, filters: DocumentFilters): string {
  if (filters.sort === "paid_at") {
    const direction = filters.order === "asc" ? "ASC" : "DESC";
    return `
      ORDER BY
        CASE WHEN ${alias}.paid_at IS NULL OR ${alias}.paid_at = '' THEN 1 ELSE 0 END ASC,
        ${alias}.paid_at ${direction},
        ${alias}.id DESC
    `;
  }
  return `ORDER BY COALESCE(${alias}.document_date, ${alias}.created_at) DESC, ${alias}.id DESC`;
}

function buildWhere(
  alias: string,
  filters: DocumentFilters,
  extraNameColumns: string[] = [],
  options?: { includeVoucherNo?: boolean },
): { where: string[]; params: Record<string, unknown> } {
  const where: string[] = [];
  const params: Record<string, unknown> = {};
  if (filters.companyId) {
    where.push(`${alias}.company_id = @companyId`);
    params.companyId = filters.companyId;
  }
  if (filters.dateFrom) {
    where.push(`${alias}.document_date >= @dateFrom`);
    params.dateFrom = filters.dateFrom;
  }
  if (filters.dateTo) {
    where.push(`${alias}.document_date <= @dateTo`);
    params.dateTo = filters.dateTo;
  }
  if (filters.amountMin !== undefined && !Number.isNaN(filters.amountMin)) {
    where.push(`${alias}.amount >= @amountMin`);
    params.amountMin = filters.amountMin;
  }
  if (filters.amountMax !== undefined && !Number.isNaN(filters.amountMax)) {
    where.push(`${alias}.amount <= @amountMax`);
    params.amountMax = filters.amountMax;
  }
  if (filters.paidStatus === "paid") {
    where.push(`${alias}.paid_at IS NOT NULL AND ${alias}.paid_at != ''`);
  } else if (filters.paidStatus === "unpaid") {
    where.push(`(${alias}.paid_at IS NULL OR ${alias}.paid_at = '')`);
  }
  if (filters.hasWarranty === true) {
    where.push(`${alias}.has_warranty = 1`);
  } else if (filters.hasWarranty === false) {
    where.push(`(${alias}.has_warranty = 0 OR ${alias}.has_warranty IS NULL)`);
  }
  if (filters.q?.trim()) {
    const qText = filters.q.trim();
    const nameOr = extraNameColumns.map((col) => `${alias}.${col} LIKE @q`).join(" OR ");
    const voucherOr = options?.includeVoucherNo
      ? ` OR CAST(${alias}.voucher_no AS TEXT) LIKE @q
          OR (c.voucher_prefix || '-' || printf('%04d', ${alias}.voucher_no)) LIKE @q`
      : "";
    const warrantyOr = /保養/.test(qText) ? ` OR ${alias}.has_warranty = 1` : "";
    where.push(
      `(${nameOr ? `${nameOr} OR ` : ""}${alias}.vendor_name LIKE @q OR ${alias}.invoice_number LIKE @q
        OR ${alias}.description LIKE @q OR ${alias}.nature LIKE @q OR c.name LIKE @q${voucherOr}${warrantyOr})`,
    );
    params.q = `%${qText}%`;
  }
  return { where, params };
}

function isBossLedgerKind(value: string | null | undefined): value is BossLedgerKind {
  return value === "reimbursement" || value === "director_ca" || value === "debit_card";
}

function normalizeBossLedgerKind(value?: string | null): BossLedgerKind {
  return isBossLedgerKind(value) ? value : "reimbursement";
}

function presentBoss(row: BossClaim & { voucher_prefix?: string | null }): BossClaim {
  const { voucher_prefix, ...rest } = row;
  return {
    ...presentPaid(rest as BossClaim),
    voucher_no: row.voucher_no == null ? null : Number(row.voucher_no),
    voucher_label: formatVoucherNo(row.voucher_no, voucher_prefix),
    sheet_row: row.sheet_row == null ? null : Number(row.sheet_row),
    ledger_kind: normalizeBossLedgerKind(row.ledger_kind),
    ca_side: normalizeCaSide(row.ca_side),
  };
}

export function normalizeCaSide(value?: string | null): CaSide {
  return value === "dr" ? "dr" : "cr";
}

function isUniqueConstraintError(error: unknown): boolean {
  const code = (error as { code?: string })?.code || "";
  const message = error instanceof Error ? error.message : String(error);
  return code === "SQLITE_CONSTRAINT_UNIQUE" || /UNIQUE constraint failed/i.test(message);
}

function asWarrantyFlag(value: unknown): boolean {
  return value === true || value === 1 || value === "1";
}

function presentPaid<T extends { paid_at: string | null; has_warranty?: unknown }>(
  row: T,
): T & { has_warranty: boolean } {
  return {
    ...row,
    paid_at: emptyToNull(row.paid_at),
    has_warranty: asWarrantyFlag(row.has_warranty),
  };
}

function warrantyToDb(value: boolean | null | undefined, existing?: boolean): number {
  if (value === undefined) return existing ? 1 : 0;
  return value ? 1 : 0;
}

function reservedPaths(
  db: ReturnType<typeof getDb>,
  exclude?: { table: string; id: number },
): string[] {
  const tables = ["entries", "employee_claims", "boss_claims", "cheques"] as const;
  const names: string[] = [];
  for (const table of tables) {
    const sql =
      exclude?.table === table
        ? `SELECT file_path FROM ${table} WHERE id != ? AND file_path IS NOT NULL AND trim(file_path) != ''`
        : `SELECT file_path FROM ${table} WHERE file_path IS NOT NULL AND trim(file_path) != ''`;
    const rows = (
      exclude?.table === table ? db.prepare(sql).all(exclude.id) : db.prepare(sql).all()
    ) as { file_path: string }[];
    for (const row of rows) names.push(path.basename(row.file_path));
  }
  return names;
}

function applyClaimAttachmentRename(
  table: "employee_claims" | "boss_claims" | "cheques",
  id: number,
): void {
  const db = getDb();
  const selectColumns =
    table === "boss_claims"
      ? `id, invoice_number, document_date, vendor_name, file_path, file_name, mime_type, voucher_no,
         (SELECT voucher_prefix FROM companies WHERE companies.id = boss_claims.company_id) AS voucher_prefix`
      : `id, invoice_number, document_date, vendor_name, file_path, file_name, mime_type`;
  const row = db.prepare(`SELECT ${selectColumns} FROM ${table} WHERE id = ?`).get(id) as
    | {
        id: number;
        invoice_number: string | null;
        document_date: string | null;
        vendor_name: string | null;
        file_path: string | null;
        file_name: string | null;
        mime_type: string | null;
        voucher_no?: number | null;
        voucher_prefix?: string | null;
      }
    | undefined;
  if (!row?.file_path) return;

  const voucherStem =
    table === "boss_claims" ? bossAttachmentStem(row.voucher_no, row.voucher_prefix) : null;
  const staged = stageAttachmentRename({
    entryId: row.id,
    invoiceNumber: voucherStem ?? row.invoice_number,
    documentDate: row.document_date,
    vendorName: row.vendor_name,
    filePath: row.file_path,
    fileName: row.file_name,
    mimeType: row.mime_type,
    reserved: reservedPaths(db, { table, id }),
  });
  if (!staged) return;
  if (staged.filePath === row.file_path && staged.fileName === row.file_name) return;

  try {
    db.prepare(
      `UPDATE ${table} SET file_path = @file_path, file_name = @file_name WHERE id = @id`,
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
    const stillUsed = reservedPaths(db).includes(path.basename(staged.previousPath));
    if (!stillUsed) deleteUpload(staged.previousPath);
  } catch {
    // Keep the new path; orphaned old copy is acceptable.
  }
}

type CommonWrite = {
  company_id: number;
  amount: number;
  currency?: string;
  document_date?: string | null;
  invoice_number?: string | null;
  vendor_name?: string | null;
  description?: string | null;
  nature?: string | null;
  paid_at?: string | null;
  has_warranty?: boolean | null;
  file_path?: string | null;
  file_name?: string | null;
  mime_type?: string | null;
  extraction_status?: EmployeeClaim["extraction_status"];
  legacy_entry_id?: number | null;
  drive_file_id?: string | null;
};

function commonFields(input: CommonWrite) {
  return {
    company_id: input.company_id,
    amount: input.amount,
    currency: (input.currency || "HKD").trim().toUpperCase(),
    document_date: emptyToNull(input.document_date),
    invoice_number: emptyToNull(input.invoice_number),
    vendor_name: emptyToNull(input.vendor_name),
    description: emptyToNull(input.description),
    nature: emptyToNull(input.nature),
    paid_at: emptyToNull(input.paid_at),
    has_warranty: warrantyToDb(input.has_warranty),
    file_path: emptyToNull(input.file_path),
    file_name: emptyToNull(input.file_name),
    mime_type: emptyToNull(input.mime_type),
    extraction_status: input.extraction_status || "manual",
    legacy_entry_id: input.legacy_entry_id ?? null,
    drive_file_id: emptyToNull(input.drive_file_id),
  };
}

// —— Employee claims ——

export function listEmployeeClaims(filters: DocumentFilters = {}): EmployeeClaim[] {
  const { where, params } = buildWhere("e", filters, ["employee_name"]);
  const sql = `
    SELECT ${EMPLOYEE_COLUMNS}
    FROM employee_claims e
    JOIN companies c ON c.id = e.company_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ${orderSql("e", filters)}
  `;
  return (getDb().prepare(sql).all(params) as EmployeeClaim[]).map(presentPaid);
}

export function getEmployeeClaim(id: number): EmployeeClaim | undefined {
  const row = getDb()
    .prepare(
      `SELECT ${EMPLOYEE_COLUMNS}
       FROM employee_claims e
       JOIN companies c ON c.id = e.company_id
       WHERE e.id = ?`,
    )
    .get(id) as EmployeeClaim | undefined;
  return row ? presentPaid(row) : undefined;
}

export function createEmployeeClaim(
  input: CommonWrite & { employee_name: string; claim_day?: string | null },
): EmployeeClaim {
  const name = input.employee_name.trim();
  if (!name) throw new Error("請輸入員工姓名。");
  const fields = commonFields(input);
  const result = getDb()
    .prepare(
      `INSERT INTO employee_claims (
         employee_name, company_id, amount, currency, document_date, invoice_number, vendor_name,
         description, nature, claim_day, paid_at, has_warranty,
         file_path, file_name, mime_type, extraction_status,
         drive_file_id, legacy_entry_id
       ) VALUES (
         @employee_name, @company_id, @amount, @currency, @document_date, @invoice_number, @vendor_name,
         @description, @nature, @claim_day, @paid_at, @has_warranty,
         @file_path, @file_name, @mime_type, @extraction_status,
         @drive_file_id, @legacy_entry_id
       )`,
    )
    .run({
      ...fields,
      employee_name: name,
      claim_day: emptyToNull(input.claim_day),
    });
  const id = Number(result.lastInsertRowid);
  if (fields.legacy_entry_id == null) applyClaimAttachmentRename("employee_claims", id);
  return getEmployeeClaim(id)!;
}

export function updateEmployeeClaim(
  id: number,
  input: Partial<CommonWrite> & {
    employee_name?: string;
    claim_day?: string | null;
  },
): EmployeeClaim | undefined {
  const existing = getEmployeeClaim(id);
  if (!existing) return undefined;
  const employee_name =
    input.employee_name === undefined ? existing.employee_name : input.employee_name.trim();
  if (!employee_name) throw new Error("請輸入員工姓名。");
  getDb()
    .prepare(
      `UPDATE employee_claims
       SET employee_name = @employee_name,
           company_id = @company_id,
           amount = @amount,
           currency = @currency,
           document_date = @document_date,
           invoice_number = @invoice_number,
           vendor_name = @vendor_name,
           description = @description,
           nature = @nature,
           claim_day = @claim_day,
           paid_at = @paid_at,
           has_warranty = @has_warranty,
           updated_at = datetime('now')
       WHERE id = @id`,
    )
    .run({
      id,
      employee_name,
      company_id: input.company_id ?? existing.company_id,
      amount: input.amount ?? existing.amount,
      currency: (input.currency ?? existing.currency).trim().toUpperCase(),
      document_date: nextText(input.document_date, existing.document_date),
      invoice_number: nextText(input.invoice_number, existing.invoice_number),
      vendor_name: nextText(input.vendor_name, existing.vendor_name),
      description: nextText(input.description, existing.description),
      nature: nextText(input.nature, existing.nature),
      claim_day: nextText(input.claim_day, existing.claim_day),
      paid_at: nextText(input.paid_at, existing.paid_at),
      has_warranty: warrantyToDb(input.has_warranty, existing.has_warranty),
    });
  applyClaimAttachmentRename("employee_claims", id);
  return getEmployeeClaim(id);
}

export function setEmployeeClaimPaidAt(
  id: number,
  paidAt: string | null,
): EmployeeClaim | undefined {
  const existing = getEmployeeClaim(id);
  if (!existing) return undefined;
  getDb()
    .prepare(`UPDATE employee_claims SET paid_at = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(emptyToNull(paidAt), id);
  return getEmployeeClaim(id);
}

export function deleteEmployeeClaim(id: number): EmployeeClaim | undefined {
  const existing = getEmployeeClaim(id);
  if (!existing) return undefined;
  getDb().prepare(`DELETE FROM employee_claims WHERE id = ?`).run(id);
  maybeDeleteOrphanUpload(existing.file_path);
  return existing;
}

export function getEmployeeClaimDriveFileId(id: number): string | null {
  const row = getDb().prepare(`SELECT drive_file_id FROM employee_claims WHERE id = ?`).get(id) as
    { drive_file_id: string | null } | undefined;
  const value = row?.drive_file_id?.trim();
  return value ? value : null;
}

export function setEmployeeClaimDriveFileId(id: number, fileId: string): void {
  getDb().prepare(`UPDATE employee_claims SET drive_file_id = ? WHERE id = ?`).run(fileId, id);
}

// —— Boss claims ——

export function listBossClaims(filters: DocumentFilters = {}): BossClaim[] {
  const { where, params } = buildWhere("e", filters, ["boss_name", "counter_account_name"], {
    includeVoucherNo: true,
  });
  // One tab per kind: 老闆 claim (company pays the director), Director C/A, 銀行支出.
  if (filters.ledgerKind) {
    where.push(`e.ledger_kind = @ledgerKind`);
    params.ledgerKind = filters.ledgerKind;
  }
  const sql = `
    SELECT ${BOSS_COLUMNS}
    FROM boss_claims e
    JOIN companies c ON c.id = e.company_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ${orderSql("e", filters)}
  `;
  return withExtraFiles((getDb().prepare(sql).all(params) as BossClaim[]).map(presentBoss));
}

const EXTRA_FILE_COLUMNS = `id, company_id, claim_id, file_path, file_name, mime_type, note, ai_json`;

function withExtraFiles(rows: BossClaim[]): BossClaim[] {
  if (!rows.length) return rows;
  const files = getDb()
    .prepare(
      `SELECT ${EXTRA_FILE_COLUMNS} FROM claim_files
       WHERE claim_kind = 'boss' AND claim_id IS NOT NULL ORDER BY id`,
    )
    .all() as ExtraFile[];
  if (!files.length) return rows;
  const byClaim = new Map<number, ExtraFile[]>();
  for (const f of files) {
    const list = byClaim.get(f.claim_id!) ?? [];
    list.push(f);
    byClaim.set(f.claim_id!, list);
  }
  return rows.map((row) =>
    byClaim.has(row.id) ? { ...row, extra_files: byClaim.get(row.id) } : row,
  );
}

/** Files of a company not yet tied to a voucher. */
export function listLooseFiles(companyId: number): ExtraFile[] {
  return getDb()
    .prepare(
      `SELECT ${EXTRA_FILE_COLUMNS} FROM claim_files
       WHERE company_id = ? AND claim_id IS NULL ORDER BY file_name, id`,
    )
    .all(companyId) as ExtraFile[];
}

export function countLooseFiles(companyId: number): number {
  return (
    getDb()
      .prepare(`SELECT COUNT(*) AS c FROM claim_files WHERE company_id = ? AND claim_id IS NULL`)
      .get(companyId) as { c: number }
  ).c;
}

/** Tie a file to the voucher of its company ("SA-0701" or "701"); null unties it. */
export function linkExtraFile(fileId: number, voucher: string | null): ExtraFile {
  const db = getDb();
  const file = db
    .prepare(`SELECT ${EXTRA_FILE_COLUMNS} FROM claim_files WHERE id = ?`)
    .get(fileId) as ExtraFile | undefined;
  if (!file) throw new Error("找不到檔案。");
  let claimId: number | null = null;
  if (voucher && voucher.trim()) {
    const no = Number(voucher.trim().replace(/^[A-Za-z]+-?/, ""));
    if (!Number.isInteger(no) || no <= 0) throw new Error("憑證號無效。");
    const claim = db
      .prepare(`SELECT id FROM boss_claims WHERE company_id = ? AND voucher_no = ?`)
      .get(file.company_id, no) as { id: number } | undefined;
    if (!claim) throw new Error("此公司沒有這張憑證。");
    claimId = claim.id;
  }
  db.prepare(`UPDATE claim_files SET claim_id = ?, updated_at = datetime('now') WHERE id = ?`).run(
    claimId,
    fileId,
  );
  return db
    .prepare(`SELECT ${EXTRA_FILE_COLUMNS} FROM claim_files WHERE id = ?`)
    .get(fileId) as ExtraFile;
}

export function getBossClaim(id: number): BossClaim | undefined {
  const row = getDb()
    .prepare(
      `SELECT ${BOSS_COLUMNS}
       FROM boss_claims e
       JOIN companies c ON c.id = e.company_id
       WHERE e.id = ?`,
    )
    .get(id) as BossClaim | undefined;
  return row ? withExtraFiles([presentBoss(row)])[0] : undefined;
}

/** Bank + Director C/A accounts from the company's own codes (legacy defaults otherwise). */
export function counterAccountsForCompany(
  companyId: number | null | undefined,
): CompanyCounterAccounts {
  return companyCounterAccounts(companyId == null ? [] : listNatures(companyId), companyId);
}

/**
 * Counter account for a boss-ledger row: a bank account for 銀行支出 (debit_card) and for
 * 老闆 claim (reimbursement: the company pays the director out of the bank), a Director C/A
 * for director_ca. Unknown codes are kept as typed, with no name.
 */
function resolveBossAccount(
  kind: BossLedgerKind,
  code: string | null | undefined,
  companyId: number | null | undefined,
  side: CaSide = "cr",
): {
  counter_account_code: string | null;
  counter_account_name: string | null;
} {
  const accounts = counterAccountsForCompany(companyId);
  if (kind === "debit_card") {
    const bank =
      findCounterAccount(accounts.bank, code) ??
      (code?.trim()
        ? undefined
        : defaultDebitAccount(accounts, getCompany(companyId ?? 0)?.debit_account_code));
    if (bank)
      return {
        counter_account_code: bank.code,
        counter_account_name: bank.name,
      };
    return {
      counter_account_code: code?.trim() || null,
      counter_account_name: null,
    };
  }
  // Director C/A Dr: the company paid the director, so the other side is a bank account.
  if (kind === "reimbursement" || (kind === "director_ca" && side === "dr")) {
    const bank =
      findCounterAccount(accounts.bank, code) ??
      (code?.trim() ? undefined : defaultDebitAccount(accounts, getCompany(companyId ?? 0)?.debit_account_code));
    if (bank) return { counter_account_code: bank.code, counter_account_name: bank.name };
    // An older row paid through a Director C/A code keeps it.
  }
  if (!code?.trim()) {
    const def = defaultDirectorAccount(accounts);
    return { counter_account_code: def.code, counter_account_name: def.name };
  }
  const own = findCounterAccount(accounts.director, code);
  if (own) return { counter_account_code: own.code, counter_account_name: own.name };
  return resolveDirectorAccount(code);
}

function resolveDirectorAccount(code: string): {
  counter_account_code: string | null;
  counter_account_name: string | null;
} {
  const payment = resolvePayment({ source: "director", code });
  if (!payment.ok) {
    return { counter_account_code: code.trim(), counter_account_name: null };
  }
  return {
    counter_account_code: payment.counter_account_code,
    counter_account_name: payment.counter_account_name,
  };
}

/** Next voucher number inside one company's own sequence. */
function peekNextBossVoucherNo(db: ReturnType<typeof getDb>, companyId: number): number {
  const row = db
    .prepare(`SELECT MAX(voucher_no) AS m FROM boss_claims WHERE company_id = ?`)
    .get(companyId) as { m: number | null };
  return nextBossVoucherNo(row.m, getCompany(companyId));
}

function companyHasVoucherPrefix(companyId: number): boolean {
  return Boolean(normalizeVoucherPrefix(getCompany(companyId)?.voucher_prefix));
}

/**
 * Find a boss-ledger row by voucher. With a prefix ("SA") only that company is searched;
 * without one only companies that have no prefix (the legacy numeric ledger).
 */
export function getBossClaimByVoucherNo(
  voucherNo: number,
  prefix?: string | null,
): BossClaim | undefined {
  const p = normalizeVoucherPrefix(prefix);
  const row = getDb()
    .prepare(
      `SELECT ${BOSS_COLUMNS}
       FROM boss_claims e
       JOIN companies c ON c.id = e.company_id
       WHERE e.voucher_no = @voucherNo
         AND ${p ? "UPPER(TRIM(c.voucher_prefix)) = @p" : "(c.voucher_prefix IS NULL OR TRIM(c.voucher_prefix) = '')"}
       ORDER BY e.id
       LIMIT 1`,
    )
    .get({ voucherNo, p }) as BossClaim | undefined;
  return row ? presentBoss(row) : undefined;
}

export function createBossClaim(
  input: CommonWrite & {
    boss_name: string;
    counter_account_code?: string | null;
    counter_account_name?: string | null;
    voucher_no?: number | null;
    sheet_row?: number | null;
    ledger_kind?: BossLedgerKind | null;
    ca_side?: CaSide | null;
    /** When true, skip auto voucher allocation (leave null). Used for rare legacy rows. */
    skip_voucher?: boolean;
  },
): BossClaim {
  const name = input.boss_name.trim();
  if (!name) throw new Error("請輸入老闆姓名。");
  const fields = commonFields(input);
  const ledger_kind = normalizeBossLedgerKind(input.ledger_kind);
  const ca_side = normalizeCaSide(input.ca_side);
  const account =
    input.counter_account_name != null && input.counter_account_code != null
      ? {
          counter_account_code: emptyToNull(input.counter_account_code),
          counter_account_name: emptyToNull(input.counter_account_name),
        }
      : resolveBossAccount(ledger_kind, input.counter_account_code, fields.company_id, ca_side);
  const legacyNumbering = !companyHasVoucherPrefix(fields.company_id);

  const db = getDb();
  const insertSql = `INSERT INTO boss_claims (
         boss_name, company_id, amount, currency, document_date, invoice_number, vendor_name,
         description, nature, counter_account_code, counter_account_name, paid_at,
         voucher_no, sheet_row, ledger_kind, ca_side, has_warranty,
         file_path, file_name, mime_type, extraction_status, drive_file_id, legacy_entry_id
       ) VALUES (
         @boss_name, @company_id, @amount, @currency, @document_date, @invoice_number, @vendor_name,
         @description, @nature, @counter_account_code, @counter_account_name, @paid_at,
         @voucher_no, @sheet_row, @ledger_kind, @ca_side, @has_warranty,
         @file_path, @file_name, @mime_type, @extraction_status, @drive_file_id, @legacy_entry_id
       )`;

  let id = 0;
  let lastError: unknown;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      const run = db.transaction(() => {
        let voucher_no: number | null;
        if (input.skip_voucher) {
          voucher_no = null;
        } else if (input.voucher_no != null) {
          const n = Number(input.voucher_no);
          if (!Number.isInteger(n) || n <= 0) throw new Error("憑證號無效。");
          voucher_no = n;
        } else {
          voucher_no = peekNextBossVoucherNo(db, fields.company_id);
        }
        let sheet_row: number | null;
        if (input.sheet_row === null) {
          sheet_row = null;
        } else if (input.sheet_row != null) {
          const n = Number(input.sheet_row);
          if (!Number.isInteger(n) || n <= 0) throw new Error("sheet_row 無效。");
          sheet_row = n;
        } else {
          sheet_row = legacyNumbering ? sheetRowForAlanClaimVoucher(voucher_no) : null;
        }
        const result = db.prepare(insertSql).run({
          ...fields,
          boss_name: name,
          ...account,
          voucher_no,
          sheet_row,
          ledger_kind,
          ca_side,
        });
        return Number(result.lastInsertRowid);
      });
      id = run.immediate();
      lastError = undefined;
      break;
    } catch (error) {
      lastError = error;
      if (input.voucher_no != null || input.skip_voucher || !isUniqueConstraintError(error)) {
        throw error;
      }
    }
  }
  if (lastError) throw lastError;
  if (!id) throw new Error("無法建立老闆 claim。");
  if (fields.legacy_entry_id == null) applyClaimAttachmentRename("boss_claims", id);
  return getBossClaim(id)!;
}

export function updateBossClaim(
  id: number,
  input: Partial<CommonWrite> & {
    boss_name?: string;
    counter_account_code?: string | null;
    counter_account_name?: string | null;
    ledger_kind?: BossLedgerKind | null;
    ca_side?: CaSide | null;
  },
): BossClaim | undefined {
  const existing = getBossClaim(id);
  if (!existing) return undefined;
  const boss_name = input.boss_name === undefined ? existing.boss_name : input.boss_name.trim();
  if (!boss_name) throw new Error("請輸入老闆姓名。");
  const company_id = input.company_id ?? existing.company_id;
  const ledger_kind = input.ledger_kind
    ? normalizeBossLedgerKind(input.ledger_kind)
    : existing.ledger_kind;
  const ca_side = input.ca_side ? normalizeCaSide(input.ca_side) : existing.ca_side;
  let account = {
    counter_account_code: existing.counter_account_code,
    counter_account_name: existing.counter_account_name,
  };
  if (input.counter_account_code !== undefined || input.counter_account_name !== undefined) {
    if (input.counter_account_name !== undefined) {
      account = {
        counter_account_code: nextText(input.counter_account_code, existing.counter_account_code),
        counter_account_name: nextText(input.counter_account_name, existing.counter_account_name),
      };
    } else {
      account = resolveBossAccount(ledger_kind, input.counter_account_code, company_id, ca_side);
    }
  } else if (
    ledger_kind !== existing.ledger_kind ||
    company_id !== existing.company_id ||
    ca_side !== existing.ca_side
  ) {
    account = resolveBossAccount(ledger_kind, null, company_id, ca_side);
  }
  const db = getDb();
  const save = db.transaction(() => {
    // Moving to another company takes the next number in that company's own sequence.
    if (company_id !== existing.company_id && existing.voucher_no != null) {
      db.prepare(
        `UPDATE boss_claims SET voucher_no = @voucher_no, sheet_row = NULL WHERE id = @id`,
      ).run({ id, voucher_no: peekNextBossVoucherNo(db, company_id) });
    }
    db.prepare(
      `UPDATE boss_claims
       SET boss_name = @boss_name,
           company_id = @company_id,
           amount = @amount,
           currency = @currency,
           document_date = @document_date,
           invoice_number = @invoice_number,
           vendor_name = @vendor_name,
           description = @description,
           nature = @nature,
           counter_account_code = @counter_account_code,
           counter_account_name = @counter_account_name,
           paid_at = @paid_at,
           has_warranty = @has_warranty,
           ledger_kind = @ledger_kind,
           ca_side = @ca_side,
           updated_at = datetime('now')
       WHERE id = @id`,
    ).run({
      id,
      boss_name,
      ledger_kind,
      ca_side,
      company_id,
      amount: input.amount ?? existing.amount,
      currency: (input.currency ?? existing.currency).trim().toUpperCase(),
      document_date: nextText(input.document_date, existing.document_date),
      invoice_number: nextText(input.invoice_number, existing.invoice_number),
      vendor_name: nextText(input.vendor_name, existing.vendor_name),
      description: nextText(input.description, existing.description),
      nature: nextText(input.nature, existing.nature),
      counter_account_code: account.counter_account_code,
      counter_account_name: account.counter_account_name,
      paid_at: nextText(input.paid_at, existing.paid_at),
      has_warranty: warrantyToDb(input.has_warranty, existing.has_warranty),
    });
  });
  save.immediate();
  applyClaimAttachmentRename("boss_claims", id);
  return getBossClaim(id);
}

export function setBossClaimPaidAt(id: number, paidAt: string | null): BossClaim | undefined {
  const existing = getBossClaim(id);
  if (!existing) return undefined;
  getDb()
    .prepare(`UPDATE boss_claims SET paid_at = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(emptyToNull(paidAt), id);
  return getBossClaim(id);
}

/** Set or clear the Google Sheet row for a boss / Director C/A claim. */
export function setBossClaimSheetRow(id: number, sheetRow: number | null): BossClaim | undefined {
  const existing = getBossClaim(id);
  if (!existing) return undefined;
  if (sheetRow != null) {
    const n = Number(sheetRow);
    if (!Number.isInteger(n) || n <= 0) throw new Error("sheet_row 無效。");
    getDb()
      .prepare(`UPDATE boss_claims SET sheet_row = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(n, id);
  } else {
    getDb()
      .prepare(`UPDATE boss_claims SET sheet_row = NULL, updated_at = datetime('now') WHERE id = ?`)
      .run(id);
  }
  return getBossClaim(id);
}

/** Re-apply the checked Alan claim voucher→sheet_row map to existing boss_claims. */
export function applyAlanClaimSheetRows(): { updated: number; mapped: number } {
  return backfillBossSheetRows(getDb());
}

export function deleteBossClaim(id: number): BossClaim | undefined {
  const existing = getBossClaim(id);
  if (!existing) return undefined;
  getDb().prepare(`DELETE FROM boss_claims WHERE id = ?`).run(id);
  // Extra files stay; they go back to the loose list.
  getDb()
    .prepare(`UPDATE claim_files SET claim_id = NULL WHERE claim_kind = 'boss' AND claim_id = ?`)
    .run(id);
  releaseBankLines("boss", id);
  maybeDeleteOrphanUpload(existing.file_path);
  return existing;
}

export function getBossClaimDriveFileId(id: number): string | null {
  const row = getDb().prepare(`SELECT drive_file_id FROM boss_claims WHERE id = ?`).get(id) as
    { drive_file_id: string | null } | undefined;
  const value = row?.drive_file_id?.trim();
  return value ? value : null;
}

export function setBossClaimDriveFileId(id: number, fileId: string): void {
  getDb().prepare(`UPDATE boss_claims SET drive_file_id = ? WHERE id = ?`).run(fileId, id);
}

// —— Cheques ——

export function listCheques(filters: DocumentFilters = {}): Cheque[] {
  const { where, params } = buildWhere("e", filters, [
    "writer_name",
    "cheque_number",
    "bank_account_name",
  ]);
  const sql = `
    SELECT ${CHEQUE_COLUMNS}
    FROM cheques e
    JOIN companies c ON c.id = e.company_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ${orderSql("e", filters)}
  `;
  return (getDb().prepare(sql).all(params) as Cheque[]).map(presentPaid);
}

export function getCheque(id: number): Cheque | undefined {
  const row = getDb()
    .prepare(
      `SELECT ${CHEQUE_COLUMNS}
       FROM cheques e
       JOIN companies c ON c.id = e.company_id
       WHERE e.id = ?`,
    )
    .get(id) as Cheque | undefined;
  return row ? presentPaid(row) : undefined;
}

function resolveBankAccount(
  code: string | null | undefined,
  companyId: number | null | undefined,
): {
  bank_account_code: string | null;
  bank_account_name: string | null;
} {
  const accounts = counterAccountsForCompany(companyId);
  if (!code?.trim()) {
    const def = accounts.bank[0];
    return { bank_account_code: def.code, bank_account_name: def.name };
  }
  const own = findCounterAccount(accounts.bank, code);
  if (own) return { bank_account_code: own.code, bank_account_name: own.name };
  const payment = resolvePayment({ source: "bank", code });
  if (!payment.ok) {
    return { bank_account_code: code.trim(), bank_account_name: null };
  }
  return {
    bank_account_code: payment.counter_account_code,
    bank_account_name: payment.counter_account_name,
  };
}

export function createCheque(
  input: CommonWrite & {
    writer_name: string;
    cheque_number?: string | null;
    cheque_date?: string | null;
    bank_account_code?: string | null;
    bank_account_name?: string | null;
  },
): Cheque {
  const name = input.writer_name.trim();
  if (!name) throw new Error("請輸入開票人姓名。");
  const fields = commonFields(input);
  const account =
    input.bank_account_name != null && input.bank_account_code != null
      ? {
          bank_account_code: emptyToNull(input.bank_account_code),
          bank_account_name: emptyToNull(input.bank_account_name),
        }
      : resolveBankAccount(input.bank_account_code, fields.company_id);
  const result = getDb()
    .prepare(
      `INSERT INTO cheques (
         writer_name, cheque_number, cheque_date, bank_account_code, bank_account_name,
         company_id, amount, currency, document_date, invoice_number, vendor_name,
         description, nature, paid_at, has_warranty,
         file_path, file_name, mime_type, extraction_status,
         drive_file_id, legacy_entry_id
       ) VALUES (
         @writer_name, @cheque_number, @cheque_date, @bank_account_code, @bank_account_name,
         @company_id, @amount, @currency, @document_date, @invoice_number, @vendor_name,
         @description, @nature, @paid_at, @has_warranty,
         @file_path, @file_name, @mime_type, @extraction_status,
         @drive_file_id, @legacy_entry_id
       )`,
    )
    .run({
      ...fields,
      writer_name: name,
      cheque_number: emptyToNull(input.cheque_number),
      cheque_date: emptyToNull(input.cheque_date),
      ...account,
    });
  const id = Number(result.lastInsertRowid);
  if (fields.legacy_entry_id == null) applyClaimAttachmentRename("cheques", id);
  return getCheque(id)!;
}

export function updateCheque(
  id: number,
  input: Partial<CommonWrite> & {
    writer_name?: string;
    cheque_number?: string | null;
    cheque_date?: string | null;
    bank_account_code?: string | null;
    bank_account_name?: string | null;
  },
): Cheque | undefined {
  const existing = getCheque(id);
  if (!existing) return undefined;
  const writer_name =
    input.writer_name === undefined ? existing.writer_name : input.writer_name.trim();
  if (!writer_name) throw new Error("請輸入開票人姓名。");
  let account = {
    bank_account_code: existing.bank_account_code,
    bank_account_name: existing.bank_account_name,
  };
  if (input.bank_account_code !== undefined || input.bank_account_name !== undefined) {
    if (input.bank_account_name !== undefined) {
      account = {
        bank_account_code: nextText(input.bank_account_code, existing.bank_account_code),
        bank_account_name: nextText(input.bank_account_name, existing.bank_account_name),
      };
    } else {
      account = resolveBankAccount(
        input.bank_account_code,
        input.company_id ?? existing.company_id,
      );
    }
  }
  getDb()
    .prepare(
      `UPDATE cheques
       SET writer_name = @writer_name,
           cheque_number = @cheque_number,
           cheque_date = @cheque_date,
           bank_account_code = @bank_account_code,
           bank_account_name = @bank_account_name,
           company_id = @company_id,
           amount = @amount,
           currency = @currency,
           document_date = @document_date,
           invoice_number = @invoice_number,
           vendor_name = @vendor_name,
           description = @description,
           nature = @nature,
           paid_at = @paid_at,
           has_warranty = @has_warranty,
           updated_at = datetime('now')
       WHERE id = @id`,
    )
    .run({
      id,
      writer_name,
      cheque_number: nextText(input.cheque_number, existing.cheque_number),
      cheque_date: nextText(input.cheque_date, existing.cheque_date),
      bank_account_code: account.bank_account_code,
      bank_account_name: account.bank_account_name,
      company_id: input.company_id ?? existing.company_id,
      amount: input.amount ?? existing.amount,
      currency: (input.currency ?? existing.currency).trim().toUpperCase(),
      document_date: nextText(input.document_date, existing.document_date),
      invoice_number: nextText(input.invoice_number, existing.invoice_number),
      vendor_name: nextText(input.vendor_name, existing.vendor_name),
      description: nextText(input.description, existing.description),
      nature: nextText(input.nature, existing.nature),
      paid_at: nextText(input.paid_at, existing.paid_at),
      has_warranty: warrantyToDb(input.has_warranty, existing.has_warranty),
    });
  applyClaimAttachmentRename("cheques", id);
  return getCheque(id);
}

export function setChequePaidAt(id: number, paidAt: string | null): Cheque | undefined {
  const existing = getCheque(id);
  if (!existing) return undefined;
  getDb()
    .prepare(`UPDATE cheques SET paid_at = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(emptyToNull(paidAt), id);
  return getCheque(id);
}

export function deleteCheque(id: number): Cheque | undefined {
  const existing = getCheque(id);
  if (!existing) return undefined;
  getDb().prepare(`DELETE FROM cheques WHERE id = ?`).run(id);
  releaseBankLines("cheque", id);
  maybeDeleteOrphanUpload(existing.file_path);
  return existing;
}

/** Never delete an upload still referenced by entries or another claim row. */
function maybeDeleteOrphanUpload(filePath: string | null | undefined): void {
  if (!filePath?.trim()) return;
  const db = getDb();
  const tables = ["entries", "employee_claims", "boss_claims", "cheques"] as const;
  for (const table of tables) {
    const still = db
      .prepare(`SELECT 1 AS ok FROM ${table} WHERE file_path = ? LIMIT 1`)
      .get(filePath) as { ok: number } | undefined;
    if (still) return;
  }
  deleteUpload(filePath);
}

export function getChequeDriveFileId(id: number): string | null {
  const row = getDb().prepare(`SELECT drive_file_id FROM cheques WHERE id = ?`).get(id) as
    { drive_file_id: string | null } | undefined;
  const value = row?.drive_file_id?.trim();
  return value ? value : null;
}

export function setChequeDriveFileId(id: number, fileId: string): void {
  getDb().prepare(`UPDATE cheques SET drive_file_id = ? WHERE id = ?`).run(fileId, id);
}

// —— Migration from entries ——

export type MigrationReport = {
  backupPath: string;
  before: {
    total: number;
    director: number;
    bank: number;
    paid: number;
    unpaid: number;
    amountSum: number;
  };
  inserted: { boss: number; cheque: number };
  skipped: { boss: number; cheque: number };
  verified: boolean;
  messages: string[];
};

type LegacyEntryRow = {
  id: number;
  company_id: number;
  amount: number;
  currency: string;
  document_date: string | null;
  claim_day: string | null;
  nature: string | null;
  payment_source: string;
  counter_account_code: string | null;
  counter_account_name: string | null;
  reimbursement_date: string | null;
  invoice_number: string | null;
  vendor_name: string | null;
  description: string | null;
  file_path: string | null;
  file_name: string | null;
  mime_type: string | null;
  extraction_status: string;
  drive_file_id: string | null;
  created_at: string;
  updated_at: string;
};

export function backupDatabaseFile(dbPath: string, backupDir?: string): string {
  const dir = backupDir ?? path.dirname(dbPath);
  fs.mkdirSync(/* turbopackIgnore: true */ dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = path.join(dir, `ledger.sqlite.pre-claims-migrate-${stamp}`);
  fs.copyFileSync(/* turbopackIgnore: true */ dbPath, /* turbopackIgnore: true */ backupPath);
  // Also copy WAL/SHM if present so a restore can be consistent.
  for (const suffix of ["-wal", "-shm"] as const) {
    const side = `${dbPath}${suffix}`;
    if (fs.existsSync(/* turbopackIgnore: true */ side)) {
      fs.copyFileSync(
        /* turbopackIgnore: true */ side,
        /* turbopackIgnore: true */ `${backupPath}${suffix}`,
      );
    }
  }
  return backupPath;
}

export function migrateEntriesToClaims(options?: {
  backupDir?: string;
  dbPath?: string;
}): MigrationReport {
  const db = getDb();
  const dbPath = options?.dbPath ?? path.join(process.env.DATA_DIR || "data", "ledger.sqlite");
  // Prefer absolute path from open database when available via pragma.
  const resolvedPath = (
    db.pragma("database_list") as Array<{
      seq: number;
      name: string;
      file: string;
    }>
  ).find((item) => item.name === "main")?.file;
  const fileToBackup = resolvedPath && resolvedPath.length > 0 ? resolvedPath : dbPath;

  // Checkpoint WAL so the main file contains latest pages before copy.
  try {
    db.pragma("wal_checkpoint(TRUNCATE)");
  } catch {
    // Non-fatal; still copy what we can.
  }
  const backupPath = backupDatabaseFile(fileToBackup, options?.backupDir);

  const beforeRows = db
    .prepare(
      `SELECT payment_source,
              COUNT(*) AS c,
              SUM(amount) AS amount_sum,
              SUM(CASE WHEN reimbursement_date IS NOT NULL AND reimbursement_date != '' THEN 1 ELSE 0 END) AS paid
       FROM entries
       GROUP BY payment_source`,
    )
    .all() as Array<{
    payment_source: string;
    c: number;
    amount_sum: number | null;
    paid: number;
  }>;

  let director = 0;
  let bank = 0;
  let paid = 0;
  let amountSum = 0;
  for (const row of beforeRows) {
    if (row.payment_source === "director") director = row.c;
    else bank += row.c;
    paid += row.paid;
    amountSum += Number(row.amount_sum) || 0;
  }
  const total = director + bank;
  const unpaid = total - paid;

  const messages: string[] = [];
  let bossInserted = 0;
  let chequeInserted = 0;
  let bossSkipped = 0;
  let chequeSkipped = 0;

  const directors = db
    .prepare(`SELECT * FROM entries WHERE payment_source = 'director' ORDER BY id`)
    .all() as LegacyEntryRow[];
  const banks = db
    .prepare(
      `SELECT * FROM entries WHERE payment_source = 'bank' OR payment_source IS NULL OR payment_source = '' ORDER BY id`,
    )
    .all() as LegacyEntryRow[];

  const hasBossLegacy = db.prepare(
    `SELECT 1 AS ok FROM boss_claims WHERE legacy_entry_id = ? LIMIT 1`,
  );
  const hasChequeLegacy = db.prepare(
    `SELECT 1 AS ok FROM cheques WHERE legacy_entry_id = ? LIMIT 1`,
  );

  const run = db.transaction(() => {
    for (const row of directors) {
      if (hasBossLegacy.get(row.id)) {
        bossSkipped += 1;
        continue;
      }
      if (!getCompany(row.company_id)) {
        messages.push(`跳過 entries#${row.id}：找不到公司 ${row.company_id}`);
        continue;
      }
      const bossName = emptyToNull(row.counter_account_name) || "Director";
      createBossClaim({
        boss_name: bossName,
        company_id: row.company_id,
        amount: row.amount,
        currency: row.currency,
        document_date: row.document_date,
        invoice_number: row.invoice_number,
        vendor_name: row.vendor_name,
        description: row.description,
        nature: row.nature,
        counter_account_code: row.counter_account_code,
        counter_account_name: row.counter_account_name,
        paid_at: row.reimbursement_date,
        file_path: row.file_path,
        file_name: row.file_name,
        mime_type: row.mime_type,
        extraction_status:
          (row.extraction_status as EmployeeClaim["extraction_status"]) || "manual",
        drive_file_id: row.drive_file_id,
        legacy_entry_id: row.id,
        // Keep migrated MVP rows without historical voucher numbers.
        skip_voucher: true,
        ledger_kind: "reimbursement",
      });
      bossInserted += 1;
    }

    for (const row of banks) {
      if (hasChequeLegacy.get(row.id)) {
        chequeSkipped += 1;
        continue;
      }
      if (!getCompany(row.company_id)) {
        messages.push(`跳過 entries#${row.id}：找不到公司 ${row.company_id}`);
        continue;
      }
      const writer =
        emptyToNull(row.counter_account_name) || emptyToNull(row.counter_account_code) || "Bank";
      createCheque({
        writer_name: writer,
        cheque_number: null,
        cheque_date: null,
        bank_account_code: row.counter_account_code,
        bank_account_name: row.counter_account_name,
        company_id: row.company_id,
        amount: row.amount,
        currency: row.currency,
        document_date: row.document_date,
        invoice_number: row.invoice_number,
        vendor_name: row.vendor_name,
        description: row.description,
        nature: row.nature,
        paid_at: row.reimbursement_date,
        file_path: row.file_path,
        file_name: row.file_name,
        mime_type: row.mime_type,
        extraction_status:
          (row.extraction_status as EmployeeClaim["extraction_status"]) || "manual",
        drive_file_id: row.drive_file_id,
        legacy_entry_id: row.id,
      });
      chequeInserted += 1;
    }
  });
  run();

  const bossTotal = (
    db.prepare(`SELECT COUNT(*) AS c FROM boss_claims WHERE legacy_entry_id IS NOT NULL`).get() as {
      c: number;
    }
  ).c;
  const chequeTotal = (
    db.prepare(`SELECT COUNT(*) AS c FROM cheques WHERE legacy_entry_id IS NOT NULL`).get() as {
      c: number;
    }
  ).c;

  const verified = bossTotal === director && chequeTotal === banks.length;
  if (!verified) {
    messages.push(
      `核對失敗：director=${director} boss_legacy=${bossTotal}; bank_rows=${banks.length} cheque_legacy=${chequeTotal}`,
    );
  } else {
    messages.push("核對通過：來源列數與目標 legacy 列數一致。");
  }

  return {
    backupPath,
    before: { total, director, bank: banks.length, paid, unpaid, amountSum },
    inserted: { boss: bossInserted, cheque: chequeInserted },
    skipped: { boss: bossSkipped, cheque: chequeSkipped },
    verified,
    messages,
  };
}

// —— Reports ——

function monthBounds(month: string): { from: string; to: string } | null {
  const match = month.trim().match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const mon = Number(match[2]);
  if (mon < 1 || mon > 12) return null;
  const last = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return {
    from: `${match[1]}-${match[2]}-01`,
    to: `${match[1]}-${match[2]}-${String(last).padStart(2, "0")}`,
  };
}

export function buildReport(input: { month: string; companyId?: number | null }): ReportSummary {
  const bounds = monthBounds(input.month);
  if (!bounds) throw new Error("月份須為 YYYY-MM。");
  const filters: DocumentFilters = {
    dateFrom: bounds.from,
    dateTo: bounds.to,
    companyId: input.companyId ?? undefined,
  };

  const employees = listEmployeeClaims(filters);
  const bosses = listBossClaims(filters);
  const cheques = listCheques(filters);

  const rows: ReportRow[] = [
    ...employees.map((item) => ({
      kind: "employee" as const,
      id: item.id,
      name: item.employee_name,
      company_id: item.company_id,
      company_name: item.company_name || "",
      amount: item.amount,
      currency: item.currency,
      document_date: item.document_date,
      paid_at: item.paid_at,
      nature: item.nature,
      vendor_name: item.vendor_name,
      invoice_number: item.invoice_number,
    })),
    ...bosses.map((item) => ({
      kind: "boss" as const,
      id: item.id,
      name: item.boss_name,
      company_id: item.company_id,
      company_name: item.company_name || "",
      amount: item.amount,
      currency: item.currency,
      document_date: item.document_date,
      paid_at: item.paid_at,
      nature: item.nature,
      vendor_name: item.vendor_name,
      invoice_number: item.invoice_number,
      voucher_no: item.voucher_no,
      voucher_label: item.voucher_label ?? null,
      ledger_kind: item.ledger_kind,
      ca_side: item.ca_side,
    })),
    ...cheques.map((item) => ({
      kind: "cheque" as const,
      id: item.id,
      name: item.writer_name,
      company_id: item.company_id,
      company_name: item.company_name || "",
      amount: item.amount,
      currency: item.currency,
      document_date: item.document_date,
      paid_at: item.paid_at,
      nature: item.nature,
      vendor_name: item.vendor_name,
      invoice_number: item.invoice_number,
    })),
  ].sort((a, b) => {
    const ad = a.document_date || "";
    const bd = b.document_date || "";
    if (ad !== bd) return bd.localeCompare(ad);
    return b.id - a.id;
  });

  const sum = (items: { amount: number }[]) =>
    items.reduce((acc, item) => acc + (Number(item.amount) || 0), 0);
  const paidCount = (items: { paid_at: string | null }[]) =>
    items.filter((item) => isPaid(item.paid_at)).length;

  const natureMap = new Map<string, { amount: number; count: number }>();
  for (const row of rows) {
    const key = row.nature?.trim() || "未分類";
    const current = natureMap.get(key) || { amount: 0, count: 0 };
    current.amount += Number(row.amount) || 0;
    current.count += 1;
    natureMap.set(key, current);
  }

  return {
    month: input.month,
    companyId: input.companyId ?? null,
    totals: {
      employee: sum(employees),
      boss: sum(bosses),
      cheque: sum(cheques),
    },
    counts: {
      employee: {
        unpaid: employees.length - paidCount(employees),
        paid: paidCount(employees),
      },
      boss: {
        unpaid: bosses.length - paidCount(bosses),
        paid: paidCount(bosses),
      },
      cheque: {
        unpaid: cheques.length - paidCount(cheques),
        paid: paidCount(cheques),
      },
    },
    byNature: [...natureMap.entries()]
      .map(([nature, stats]) => ({ nature, ...stats }))
      .sort((a, b) => b.amount - a.amount || a.nature.localeCompare(b.nature, "zh-HK")),
    bySource: [
      {
        kind: "employee",
        label: CLAIM_KIND_LABELS.employee,
        amount: sum(employees),
        count: employees.length,
      },
      {
        kind: "boss",
        label: CLAIM_KIND_LABELS.boss,
        amount: sum(bosses),
        count: bosses.length,
      },
      {
        kind: "cheque",
        label: CLAIM_KIND_LABELS.cheque,
        amount: sum(cheques),
        count: cheques.length,
      },
    ],
    rows,
  };
}

export { statusFromPaidAt };

/** A deleted row frees any bank statement line that pointed at it. */
function releaseBankLines(kind: "boss" | "cheque", id: number): void {
  getDb()
    .prepare(
      `UPDATE bank_statement_lines
       SET status = CASE WHEN amount > 0 THEN 'income' ELSE 'unmatched' END,
           matched_kind = NULL, matched_id = NULL, updated_at = datetime('now')
       WHERE matched_kind = ? AND matched_id = ?`,
    )
    .run(kind, id);
}

export function getExtraFile(id: number): ExtraFile | undefined {
  return getDb().prepare(`SELECT ${EXTRA_FILE_COLUMNS} FROM claim_files WHERE id = ?`).get(id) as
    | ExtraFile
    | undefined;
}

/** A loose file became the main file of a new claim: drop it from the loose list (file kept). */
export function consumeLooseFile(id: number, filePath: string): void {
  getDb()
    .prepare(`DELETE FROM claim_files WHERE id = ? AND claim_id IS NULL AND file_path = ?`)
    .run(id, filePath);
}
