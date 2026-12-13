import fs from "node:fs";
import path from "node:path";
import {
  backupDatabaseFile,
  createBossClaim,
  getBossClaimByVoucherNo,
} from "@/lib/claims-db";
import { getCompany, getDb, listCompanies } from "@/lib/db";
import { ensureDataDirs, getUploadsDir } from "@/lib/paths";
import type { BossLedgerKind } from "@/lib/types";
import { attachmentExtension } from "@/lib/attachment-name";

export type BossClaimManifestRow = {
  voucher_no: number;
  document_date?: string | null;
  vendor?: string | null;
  vendor_name?: string | null;
  nature?: string | null;
  category?: string | null;
  details?: string | null;
  description?: string | null;
  amount: number;
  claim_date?: string | null;
  paid_at?: string | null;
  attachment_path?: string | null;
  drive_file_id?: string | null;
  company_id?: number | null;
  company_name?: string | null;
  boss_name?: string | null;
  invoice_number?: string | null;
  ledger_kind?: BossLedgerKind | null;
  currency?: string | null;
};

export type BossClaimImportReport = {
  backupPath: string;
  inserted: number;
  skipped: number;
  missingPhotos: number;
  insertedAmount: number;
  skippedAmount: number;
  messages: string[];
};

function emptyToNull(value?: string | null): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function guessMime(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case ".pdf":
      return "application/pdf";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".heic":
    case ".heif":
      return "image/heic";
    case ".jpg":
    case ".jpeg":
    default:
      return "image/jpeg";
  }
}

function parseCsv(text: string): Record<string, string>[] {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return [];
  const headers = splitCsvLine(lines[0]).map((header) => header.trim());
  return lines.slice(1).map((line) => {
    const cells = splitCsvLine(line);
    const row: Record<string, string> = {};
    headers.forEach((header, index) => {
      row[header] = cells[index] ?? "";
    });
    return row;
  });
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === ",") {
      cells.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current);
  return cells;
}

function normalizeRow(raw: Record<string, unknown>): BossClaimManifestRow {
  const get = (...keys: string[]) => {
    for (const key of keys) {
      if (raw[key] !== undefined && raw[key] !== null && String(raw[key]).trim() !== "") {
        return raw[key];
      }
      const found = Object.keys(raw).find((item) => item.toLowerCase() === key.toLowerCase());
      if (found && raw[found] !== undefined && raw[found] !== null && String(raw[found]).trim() !== "") {
        return raw[found];
      }
    }
    return null;
  };

  const voucherRaw = get("voucher_no", "voucher", "憑證號");
  const voucher_no = Number(voucherRaw);
  if (!Number.isInteger(voucher_no) || voucher_no <= 0) {
    throw new Error(`無效憑證號：${String(voucherRaw)}`);
  }
  const amount = Number(get("amount", "amount_hkd", "金額"));
  if (!Number.isFinite(amount)) {
    throw new Error(`憑證 ${voucher_no} 金額無效。`);
  }
  const ledgerRaw = emptyToNull(String(get("ledger_kind", "ledger") ?? ""));
  const ledger_kind =
    ledgerRaw === "director_ca" ? "director_ca" : ledgerRaw === "reimbursement" ? "reimbursement" : "reimbursement";

  return {
    voucher_no,
    amount,
    document_date: emptyToNull(String(get("document_date", "date", "單據日期") ?? "")),
    vendor: emptyToNull(String(get("vendor", "vendor_name", "商戶") ?? "")),
    vendor_name: emptyToNull(String(get("vendor_name", "vendor", "商戶") ?? "")),
    nature: emptyToNull(String(get("nature", "category", "性質") ?? "")),
    category: emptyToNull(String(get("category", "nature", "性質") ?? "")),
    details: emptyToNull(String(get("details", "description", "說明") ?? "")),
    description: emptyToNull(String(get("description", "details", "說明") ?? "")),
    claim_date: emptyToNull(String(get("claim_date", "paid_at", "Claim Date", "報銷日期") ?? "")),
    paid_at: emptyToNull(String(get("paid_at", "claim_date", "Claim Date", "報銷日期") ?? "")),
    attachment_path: emptyToNull(String(get("attachment_path", "file", "attachment", "附件") ?? "")),
    drive_file_id: emptyToNull(String(get("drive_file_id", "drive_id") ?? "")),
    company_id: get("company_id") == null ? null : Number(get("company_id")),
    company_name: emptyToNull(String(get("company_name", "company") ?? "")),
    boss_name: emptyToNull(String(get("boss_name", "name", "老闆") ?? "")),
    invoice_number: emptyToNull(String(get("invoice_number", "invoice") ?? "")),
    ledger_kind,
    currency: emptyToNull(String(get("currency") ?? "")) || "HKD",
  };
}

export function loadBossClaimManifest(manifestPath: string): BossClaimManifestRow[] {
  const absolute = path.resolve(manifestPath);
  if (!fs.existsSync(/* turbopackIgnore: true */ absolute)) {
    throw new Error(`找不到 manifest：${absolute}`);
  }
  const text = fs.readFileSync(/* turbopackIgnore: true */ absolute, "utf8");
  const lower = absolute.toLowerCase();
  let rows: Record<string, unknown>[];
  if (lower.endsWith(".json")) {
    const parsed = JSON.parse(text) as unknown;
    if (Array.isArray(parsed)) rows = parsed as Record<string, unknown>[];
    else if (parsed && typeof parsed === "object" && Array.isArray((parsed as { rows?: unknown }).rows)) {
      rows = (parsed as { rows: Record<string, unknown>[] }).rows;
    } else {
      throw new Error("JSON manifest 須為陣列，或含 rows 陣列的物件。");
    }
  } else if (lower.endsWith(".csv")) {
    rows = parseCsv(text);
  } else {
    throw new Error("Manifest 須為 .json 或 .csv。");
  }
  return rows.map((row, index) => {
    try {
      return normalizeRow(row);
    } catch (error) {
      throw new Error(`第 ${index + 1} 列：${error instanceof Error ? error.message : String(error)}`);
    }
  });
}

function resolveCompanyId(row: BossClaimManifestRow): number {
  if (row.company_id != null && Number.isInteger(Number(row.company_id))) {
    const id = Number(row.company_id);
    if (!getCompany(id)) throw new Error(`找不到公司 id ${id}`);
    return id;
  }
  if (row.company_name) {
    const match = listCompanies().find(
      (company) => company.name.trim().toLowerCase() === row.company_name!.trim().toLowerCase(),
    );
    if (!match) throw new Error(`找不到公司名稱「${row.company_name}」`);
    return match.id;
  }
  const companies = listCompanies();
  if (companies.length === 0) throw new Error("尚未建立公司，無法匯入。");
  return companies[0].id;
}

function copyAttachmentForVoucher(sourcePath: string, voucherNo: number): {
  relativePath: string;
  fileName: string;
  mimeType: string;
} {
  const absoluteSource = path.resolve(sourcePath);
  if (!fs.existsSync(/* turbopackIgnore: true */ absoluteSource)) {
    throw new Error(`找不到附件：${absoluteSource}`);
  }
  ensureDataDirs();
  const uploads = getUploadsDir();
  const ext =
    attachmentExtension({
      filePath: absoluteSource,
      fileName: path.basename(absoluteSource),
    }) || path.extname(absoluteSource).toLowerCase() || ".bin";
  const fileName = `${voucherNo}${ext.startsWith(".") ? ext : `.${ext}`}`;
  const dest = path.join(uploads, fileName);
  // Allow re-import of the same voucher attachment without deleting the file.
  fs.copyFileSync(/* turbopackIgnore: true */ absoluteSource, /* turbopackIgnore: true */ dest);
  return {
    relativePath: fileName,
    fileName,
    mimeType: guessMime(fileName),
  };
}

export function importBossClaimsFromManifest(options: {
  manifestPath: string;
  backupDir?: string;
  dbPath?: string;
}): BossClaimImportReport {
  ensureDataDirs();
  const db = getDb();
  const dbPath = options.dbPath ?? path.join(process.env.DATA_DIR || "data", "ledger.sqlite");
  const resolvedPath = (
    db.pragma("database_list") as Array<{ seq: number; name: string; file: string }>
  ).find((item) => item.name === "main")?.file;
  const fileToBackup = resolvedPath && resolvedPath.length > 0 ? resolvedPath : dbPath;
  try {
    db.pragma("wal_checkpoint(TRUNCATE)");
  } catch {
    // Non-fatal.
  }
  const backupPath = backupDatabaseFile(fileToBackup, options.backupDir);

  const rows = loadBossClaimManifest(options.manifestPath);
  let inserted = 0;
  let skipped = 0;
  let missingPhotos = 0;
  let insertedAmount = 0;
  let skippedAmount = 0;
  const messages: string[] = [];

  for (const row of rows) {
    const existing = getBossClaimByVoucherNo(row.voucher_no);
    if (existing) {
      skipped += 1;
      skippedAmount += Number(row.amount) || 0;
      messages.push(`跳過 voucher ${row.voucher_no}（已存在 #${existing.id}）`);
      continue;
    }

    let file_path: string | null = null;
    let file_name: string | null = null;
    let mime_type: string | null = null;
    if (row.attachment_path) {
      try {
        const copied = copyAttachmentForVoucher(row.attachment_path, row.voucher_no);
        file_path = copied.relativePath;
        file_name = copied.fileName;
        mime_type = copied.mimeType;
      } catch (error) {
        messages.push(
          `voucher ${row.voucher_no} 附件失敗：${error instanceof Error ? error.message : String(error)}（仍匯入，標記缺相片）`,
        );
        missingPhotos += 1;
      }
    } else {
      missingPhotos += 1;
    }

    const company_id = resolveCompanyId(row);
    createBossClaim({
      boss_name: row.boss_name || "Director",
      company_id,
      amount: row.amount,
      currency: row.currency || "HKD",
      document_date: row.document_date,
      invoice_number: row.invoice_number,
      vendor_name: row.vendor_name || row.vendor,
      description: row.description || row.details,
      nature: row.nature || row.category,
      paid_at: row.paid_at || row.claim_date,
      counter_account_code: "3001-0001",
      counter_account_name: "Director C/A - A",
      voucher_no: row.voucher_no,
      ledger_kind: row.ledger_kind || "reimbursement",
      file_path,
      file_name,
      mime_type,
      drive_file_id: row.drive_file_id,
      extraction_status: "manual",
    });
    inserted += 1;
    insertedAmount += Number(row.amount) || 0;
  }

  messages.push(
    `完成：新增 ${inserted}、跳過 ${skipped}、缺相片 ${missingPhotos}；新增合計 ${insertedAmount.toFixed(2)}、跳過合計 ${skippedAmount.toFixed(2)}`,
  );

  return {
    backupPath,
    inserted,
    skipped,
    missingPhotos,
    insertedAmount,
    skippedAmount,
    messages,
  };
}
