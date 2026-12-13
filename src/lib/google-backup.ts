import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { formatHongKongTimestamp } from "@/lib/claim-day";
import {
  getBossClaimDriveFileId,
  getChequeDriveFileId,
  getEmployeeClaimDriveFileId,
  setBossClaimDriveFileId,
  setChequeDriveFileId,
  setEmployeeClaimDriveFileId,
} from "@/lib/claims-db";
import { getCompany, getEntryDriveFileId, setEntryDriveFileId } from "@/lib/db";
import { GOOGLE_BACKUP_SCOPES, redactGoogleSecrets } from "@/lib/google-oauth";
import { PAYMENT_SOURCE_LABELS } from "@/lib/payment";
import { resolveUploadPath } from "@/lib/storage";
import type { BossClaim, Cheque, Company, EmployeeClaim, Entry } from "@/lib/types";
import { normalizeVoucherPrefix } from "@/lib/voucher";

/**
 * Optional Drive upload + Sheets row backup.
 *
 * Server env only (do not commit secrets). User OAuth wins when it is set,
 * because a service account has no storage quota in personal My Drive:
 * - GOOGLE_OAUTH_CLIENT_ID
 * - GOOGLE_OAUTH_CLIENT_SECRET
 * - GOOGLE_OAUTH_REFRESH_TOKEN
 * - GOOGLE_OAUTH_TOKEN_FILE: JSON with client_id, client_secret, refresh_token
 *   (optional access_token and expiry / expiry_date). Env values override the file.
 * Service account is used only when OAuth is not configured:
 * - GOOGLE_SERVICE_ACCOUNT_JSON, or
 * - GOOGLE_SERVICE_ACCOUNT_FILE / GOOGLE_APPLICATION_CREDENTIALS
 * - GOOGLE_DRIVE_FOLDER_ID: default 19huwvs5NaNCGRVrPbgCVvUde59V93snt
 * - GOOGLE_SHEETS_BACKUP_ID: default 1R1VXKUEcX4MXNL5ZXAMg2SwU1Lpdj-X0LPk2oa0WlLQ
 * - GOOGLE_SHEETS_TAB: tab title; when unset, the first tab is used
 *
 * Scopes: full Drive (`drive`, not `drive.file`) and Spreadsheets.
 * Missing credentials skip the backup and leave the local save unchanged.
 */

export const DEFAULT_DRIVE_FOLDER_ID = "19huwvs5NaNCGRVrPbgCVvUde59V93snt";
export const DEFAULT_SHEETS_BACKUP_ID = "1R1VXKUEcX4MXNL5ZXAMg2SwU1Lpdj-X0LPk2oa0WlLQ";

export const SHEET_HEADERS = [
  "單據ID",
  "發票日期",
  "發票號碼",
  "金額",
  "貨幣",
  "性質",
  "商戶",
  "公司",
  "報銷日",
  "已報銷日期",
  "支付",
  "支付帳戶",
  "說明",
  "相片連結",
  "更新時間",
  "憑證號",
] as const;

export type SheetHeader = (typeof SHEET_HEADERS)[number];

const SKIP_CREDENTIALS =
  "Google backup skipped: credentials are not set. Set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REFRESH_TOKEN, or GOOGLE_OAUTH_TOKEN_FILE. Service account fallback: GOOGLE_SERVICE_ACCOUNT_JSON, GOOGLE_SERVICE_ACCOUNT_FILE, or GOOGLE_APPLICATION_CREDENTIALS.";

const OAUTH_INCOMPLETE =
  "Google backup skipped: OAuth credentials are incomplete. Set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REFRESH_TOKEN, or provide client_id, client_secret, and refresh_token in GOOGLE_OAUTH_TOKEN_FILE.";

export type ServiceAccountKey = {
  client_email: string;
  private_key: string;
} & Record<string, unknown>;

export type OAuthUserCredentials = {
  client_id: string;
  client_secret: string;
  refresh_token: string;
  access_token?: string;
  expiry_date?: number;
};

export type BackupConfig =
  | { configured: false; reason: string }
  | {
      configured: true;
      mode: "oauth";
      folderId: string;
      spreadsheetId: string;
      sheetTab: string | null;
      oauth: OAuthUserCredentials;
    }
  | {
      configured: true;
      mode: "service_account";
      folderId: string;
      spreadsheetId: string;
      sheetTab: string | null;
      credentials: ServiceAccountKey;
    };

export type DriveFileRef = {
  id: string;
  name?: string | null;
  webViewLink?: string | null;
  webContentLink?: string | null;
};

export type DrivePort = {
  findByEntryId(entryId: number): Promise<DriveFileRef | null>;
  create(input: {
    name: string;
    mimeType: string;
    body: Buffer;
    entryId: number;
  }): Promise<DriveFileRef>;
  update(input: {
    fileId: string;
    name: string;
    mimeType: string;
    body: Buffer;
    entryId: number;
  }): Promise<DriveFileRef>;
};

export type SheetsPort = {
  load(): Promise<{ headers: string[]; rows: string[][] }>;
  writeRow(index: number, values: string[]): Promise<void>;
  appendRow(values: string[]): Promise<void>;
};

export type LocalAttachment = {
  fileName: string;
  mimeType: string;
  body: Buffer;
};

export type BackupSyncResult = {
  status: "synced" | "skipped" | "failed";
  reason?: string;
  photoLink?: string;
};

type EnvLike = {
  readonly [key: string]: string | undefined;
};

type SyncDeps = {
  env?: EnvLike;
  config?: BackupConfig;
  drive?: DrivePort;
  sheets?: SheetsPort;
  readLocalFile?: (record: {
    file_path: string | null;
    file_name: string | null;
    mime_type: string | null;
  }) => LocalAttachment | null;
  recallDriveFileId?: (entryId: number) => string | null;
  rememberDriveFileId?: (entryId: number, fileId: string) => void;
  now?: Date;
  log?: (message: string) => void;
  /** Company lookup for the per-company sheet; defaults to the DB unless config is injected. */
  lookupCompany?: (companyId: number) => Company | undefined;
};

export type CompanyBackupTarget =
  | { ok: true; spreadsheetId: string; folderId: string }
  | { ok: false; reason: string };

/**
 * Each company writes to its own Google Sheet (companies.sheet_id) and Drive folder.
 * A company with a voucher prefix but no sheet is skipped, so its rows never land in
 * another company's sheet. The legacy company (no prefix, no sheet) keeps the env sheet.
 */
export function companyBackupTarget(
  config: { spreadsheetId: string; folderId: string },
  company: Pick<Company, "name" | "voucher_prefix" | "sheet_id" | "drive_folder_id"> | undefined,
): CompanyBackupTarget {
  const sheet = company?.sheet_id?.trim();
  const folder = company?.drive_folder_id?.trim();
  if (sheet) return { ok: true, spreadsheetId: sheet, folderId: folder || config.folderId };
  if (company && normalizeVoucherPrefix(company.voucher_prefix)) {
    return { ok: false, reason: `Google backup skipped: ${company.name} has no Google Sheet set.` };
  }
  return { ok: true, spreadsheetId: config.spreadsheetId, folderId: folder || config.folderId };
}

function safeGetCompany(companyId: number): Company | undefined {
  try {
    return getCompany(companyId);
  } catch {
    return undefined;
  }
}

export function describeGoogleBackupConfig(env: EnvLike): BackupConfig {
  const resources = {
    folderId: readOptionalId(env.GOOGLE_DRIVE_FOLDER_ID, DEFAULT_DRIVE_FOLDER_ID),
    spreadsheetId: readOptionalId(env.GOOGLE_SHEETS_BACKUP_ID, DEFAULT_SHEETS_BACKUP_ID),
    sheetTab: env.GOOGLE_SHEETS_TAB?.trim() || null,
  };
  const oauth = readOAuth(env);
  if (oauth.status === "ok") {
    return { configured: true, mode: "oauth", ...resources, oauth: oauth.oauth };
  }
  if (oauth.status === "error") return { configured: false, reason: oauth.reason };
  const credentials = readCredentials(env);
  if (!credentials.ok) return { configured: false, reason: credentials.reason };
  return { configured: true, mode: "service_account", ...resources, credentials: credentials.credentials };
}

export function entryToSheetCells(
  entry: Entry,
  input: { photoLink?: string | null; updatedAt: string },
): Record<SheetHeader, string> {
  return ledgerToSheetCells({ kind: "entry", record: entry }, input);
}

export function valuesForHeaders(
  headers: readonly string[],
  cells: { readonly [key: string]: string | undefined },
  existing?: readonly string[],
): { ok: true; values: string[] } | { ok: false; reason: string } {
  if (!headers.includes("單據ID")) {
    return { ok: false, reason: "sheet header row is missing 單據ID." };
  }
  return {
    ok: true,
    values: headers.map((header, index) => {
      if (Object.prototype.hasOwnProperty.call(cells, header)) return cells[header] ?? "";
      return existing?.[index] ?? "";
    }),
  };
}

export type LedgerBackupKind = "entry" | "employee" | "boss" | "cheque";

export type LedgerBackupItem =
  | { kind: "entry"; record: Entry }
  | { kind: "employee"; record: EmployeeClaim }
  | { kind: "boss"; record: BossClaim }
  | { kind: "cheque"; record: Cheque };

const backupTails = new Map<string, Promise<void>>();

function backupQueueKey(item: LedgerBackupItem): string {
  return `${item.kind}:${item.record.id}`;
}

/** Sheet / Drive identity. Migrated rows keep the legacy entry id so existing sheet rows update. */
export function ledgerSheetId(item: LedgerBackupItem): string {
  const legacy =
    item.kind === "entry"
      ? null
      : "legacy_entry_id" in item.record
        ? item.record.legacy_entry_id
        : null;
  if (legacy != null) return String(legacy);
  if (item.kind === "entry") return String(item.record.id);
  if (item.kind === "employee") return `員工#${item.record.id}`;
  if (item.kind === "boss") return `老闆#${item.record.id}`;
  return `支票#${item.record.id}`;
}

function paymentLabel(item: LedgerBackupItem): string {
  if (item.kind === "entry") {
    return item.record.payment_source === "bank" || item.record.payment_source === "director"
      ? PAYMENT_SOURCE_LABELS[item.record.payment_source]
      : "";
  }
  if (item.kind === "employee") return "員工 claim";
  if (item.kind === "boss") {
    if (item.record.ledger_kind === "debit_card") return "銀行支出";
    if (item.record.ledger_kind === "director_ca") return "Director C/A";
    return "老闆 claim";
  }
  return "支票";
}

function paymentAccount(item: LedgerBackupItem): string {
  if (item.kind === "entry") {
    return [cellText(item.record.counter_account_code), cellText(item.record.counter_account_name)]
      .filter(Boolean)
      .join(" ");
  }
  if (item.kind === "boss") {
    return [cellText(item.record.counter_account_code), cellText(item.record.counter_account_name)]
      .filter(Boolean)
      .join(" ");
  }
  if (item.kind === "cheque") {
    const chequeBits = [
      cellText(item.record.cheque_number) ? `支票 ${item.record.cheque_number}` : "",
      cellText(item.record.bank_account_code),
      cellText(item.record.bank_account_name),
    ];
    return chequeBits.filter(Boolean).join(" ");
  }
  return "";
}

function claimDayOf(item: LedgerBackupItem): string {
  if (item.kind === "entry" || item.kind === "employee") {
    return cellText(item.record.claim_day);
  }
  return "";
}

function paidAtOf(item: LedgerBackupItem): string {
  if (item.kind === "entry") return cellText(item.record.reimbursement_date);
  return cellText(item.record.paid_at);
}

export function ledgerToSheetCells(
  item: LedgerBackupItem,
  input: { photoLink?: string | null; updatedAt: string },
): Record<SheetHeader, string> {
  const record = item.record;
  return {
    單據ID: ledgerSheetId(item),
    發票日期: cellText(record.document_date),
    發票號碼: cellText(record.invoice_number),
    金額: Number.isFinite(record.amount) ? String(record.amount) : "",
    貨幣: cellText(record.currency),
    性質: cellText(record.nature),
    商戶: cellText(record.vendor_name),
    公司: cellText(record.company_name),
    報銷日: claimDayOf(item),
    已報銷日期: paidAtOf(item),
    支付: paymentLabel(item),
    支付帳戶: paymentAccount(item),
    說明: cellText(record.description),
    相片連結: cellText(input.photoLink),
    更新時間: input.updatedAt,
    憑證號:
      item.kind === "boss"
        ? (item.record.voucher_label ?? (item.record.voucher_no == null ? "" : String(item.record.voucher_no)))
        : "",
  };
}

/** Runs after the local save. Does not block the HTTP response, and keeps one entry's uploads in order. */
export function enqueueEntryBackup(
  entry: Entry,
  run: (entry: Entry) => Promise<unknown> = (item) => syncEntryBackup(item),
): void {
  enqueueLedgerBackup({ kind: "entry", record: entry }, (item) => {
    if (item.kind !== "entry") return Promise.resolve();
    return run(item.record);
  });
}

export function enqueueLedgerBackup(
  item: LedgerBackupItem,
  run: (item: LedgerBackupItem) => Promise<unknown> = (payload) => syncLedgerBackup(payload),
): void {
  const key = backupQueueKey(item);
  const previous = backupTails.get(key) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(() => run(item))
    .then(
      () => undefined,
      () => undefined,
    );
  backupTails.set(key, next);
  void next.finally(() => {
    if (backupTails.get(key) === next) backupTails.delete(key);
  });
}

export async function syncEntryBackup(entry: Entry, deps: SyncDeps = {}): Promise<BackupSyncResult> {
  return syncLedgerBackup({ kind: "entry", record: entry }, deps);
}

export async function syncLedgerBackup(
  item: LedgerBackupItem,
  deps: SyncDeps = {},
): Promise<BackupSyncResult> {
  const log = deps.log ?? defaultLog;
  const baseConfig = deps.config ?? describeGoogleBackupConfig(deps.env ?? process.env);
  if (!baseConfig.configured) {
    log(baseConfig.reason);
    return { status: "skipped", reason: baseConfig.reason };
  }
  const lookup = deps.lookupCompany ?? (deps.config ? () => undefined : safeGetCompany);
  const target = companyBackupTarget(baseConfig, lookup(item.record.company_id));
  if (!target.ok) {
    log(target.reason);
    return { status: "skipped", reason: target.reason };
  }
  const config = {
    ...baseConfig,
    spreadsheetId: target.spreadsheetId,
    folderId: target.folderId,
    // GOOGLE_SHEETS_TAB names a tab in the default sheet only; company sheets use their first tab.
    sheetTab: target.spreadsheetId === baseConfig.spreadsheetId ? baseConfig.sheetTab : null,
  };

  try {
    const updatedAt = formatHongKongTimestamp(deps.now ?? new Date());
    let photoLink = "";
    const record = item.record;
    if (record.file_path?.trim()) {
      const file = (deps.readLocalFile ?? readStoredAttachmentFromRecord)(record);
      if (!file) {
        throw new Error("local attachment is missing, so the sheet row was left unchanged.");
      }
      const drive = deps.drive ?? (await createDrivePort(config));
      const sheetId = ledgerSheetId(item);
      const uploaded = await uploadLedgerAttachment(drive, sheetId, file, () =>
        recallDriveFileId(item, deps),
      );
      photoLink = preferredDriveLink(uploaded);
      rememberDriveFileId(item, uploaded.id, deps);
    }

    const sheets = deps.sheets ?? (await createSheetsPort(config));
    await upsertLedgerSheetRow(sheets, item, photoLink, updatedAt);
    const message = `Google backup synced ${item.kind} ${item.record.id}.`;
    log(message);
    return { status: "synced", photoLink };
  } catch (error) {
    const reason = `Google backup failed: ${safeErrorMessage(error)}`;
    log(reason);
    return { status: "failed", reason };
  }
}

function recallDriveFileId(item: LedgerBackupItem, deps: SyncDeps): string | null {
  if (deps.recallDriveFileId && item.kind === "entry") {
    return deps.recallDriveFileId(item.record.id);
  }
  if (item.kind === "entry") return getEntryDriveFileId(item.record.id);
  if (item.kind === "employee") return getEmployeeClaimDriveFileId(item.record.id);
  if (item.kind === "boss") return getBossClaimDriveFileId(item.record.id);
  return getChequeDriveFileId(item.record.id);
}

function rememberDriveFileId(item: LedgerBackupItem, fileId: string, deps: SyncDeps): void {
  if (deps.rememberDriveFileId && item.kind === "entry") {
    deps.rememberDriveFileId(item.record.id, fileId);
    return;
  }
  if (item.kind === "entry") setEntryDriveFileId(item.record.id, fileId);
  else if (item.kind === "employee") setEmployeeClaimDriveFileId(item.record.id, fileId);
  else if (item.kind === "boss") setBossClaimDriveFileId(item.record.id, fileId);
  else setChequeDriveFileId(item.record.id, fileId);
}

export function preferredDriveLink(file: DriveFileRef): string {
  return file.webViewLink?.trim() || file.webContentLink?.trim() || "";
}

export function isMissingDriveFile(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; status?: unknown; response?: { status?: unknown } };
  return record.code === 404 || record.code === "404" || record.status === 404 || record.response?.status === 404;
}

type OAuthRead =
  | { status: "ok"; oauth: OAuthUserCredentials }
  | { status: "absent" }
  | { status: "error"; reason: string };

function readOAuth(env: EnvLike): OAuthRead {
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() ?? "";
  const refreshToken = env.GOOGLE_OAUTH_REFRESH_TOKEN?.trim() ?? "";
  const filePath = env.GOOGLE_OAUTH_TOKEN_FILE?.trim() ?? "";
  if (clientId && clientSecret && refreshToken) {
    return {
      status: "ok",
      oauth: {
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
      },
    };
  }
  if (!filePath && !clientId && !clientSecret && !refreshToken) return { status: "absent" };

  let fromFile: Partial<OAuthUserCredentials> = {};
  if (filePath) {
    const parsed = readOAuthFile(filePath);
    if (parsed.status !== "ok") return parsed;
    fromFile = parsed.fields;
  }
  const merged: OAuthUserCredentials = {
    client_id: clientId || fromFile.client_id || "",
    client_secret: clientSecret || fromFile.client_secret || "",
    refresh_token: refreshToken || fromFile.refresh_token || "",
  };
  if (fromFile.access_token) merged.access_token = fromFile.access_token;
  if (fromFile.expiry_date != null) merged.expiry_date = fromFile.expiry_date;
  if (!merged.client_id || !merged.client_secret || !merged.refresh_token) {
    return { status: "error", reason: OAUTH_INCOMPLETE };
  }
  return { status: "ok", oauth: merged };
}

function readOAuthFile(
  filePath: string,
): { status: "ok"; fields: Partial<OAuthUserCredentials> } | { status: "error"; reason: string } {
  let text: string;
  try {
    // The path comes from env and may sit outside this project. Ignore it so
    // Turbopack does not trace the whole repository while bundling the route.
    text = fs.readFileSync(/* turbopackIgnore: true */ filePath, "utf8");
  } catch {
    return { status: "error", reason: "Google backup skipped: could not read the OAuth token file." };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return { status: "error", reason: "Google backup skipped: OAuth token file is not valid JSON." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { status: "error", reason: OAUTH_INCOMPLETE };
  }
  const record = parsed as Record<string, unknown>;
  const fields: Partial<OAuthUserCredentials> = {};
  const fileClientId = readNonEmptyString(record.client_id);
  const fileClientSecret = readNonEmptyString(record.client_secret);
  const fileRefreshToken = readNonEmptyString(record.refresh_token);
  const fileAccessToken = readNonEmptyString(record.access_token);
  if (fileClientId) fields.client_id = fileClientId;
  if (fileClientSecret) fields.client_secret = fileClientSecret;
  if (fileRefreshToken) fields.refresh_token = fileRefreshToken;
  if (fileAccessToken) fields.access_token = fileAccessToken;
  const expiry = readExpiry(record);
  if (expiry != null) fields.expiry_date = expiry;
  return { status: "ok", fields };
}

function readNonEmptyString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function readExpiry(record: Record<string, unknown>): number | undefined {
  const raw = record.expiry_date !== undefined ? record.expiry_date : record.expiry;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const asNumber = Number(trimmed);
    if (Number.isFinite(asNumber)) return asNumber;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function readCredentials(
  env: EnvLike,
): { ok: true; credentials: ServiceAccountKey } | { ok: false; reason: string } {
  const inline = env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (inline !== undefined && inline.trim() !== "") {
    return parseServiceAccountJson(inline, "GOOGLE_SERVICE_ACCOUNT_JSON");
  }
  const filePath =
    env.GOOGLE_SERVICE_ACCOUNT_FILE?.trim() || env.GOOGLE_APPLICATION_CREDENTIALS?.trim() || "";
  if (!filePath) return { ok: false, reason: SKIP_CREDENTIALS };
  let text: string;
  try {
    // The path comes from env and may sit outside this project. Ignore it so
    // Turbopack does not trace the whole repository while bundling the route.
    text = fs.readFileSync(/* turbopackIgnore: true */ filePath, "utf8");
  } catch {
    return {
      ok: false,
      reason: "Google backup skipped: could not read the service account file.",
    };
  }
  return parseServiceAccountJson(text, "service account file");
}

function parseServiceAccountJson(
  text: string,
  source: string,
): { ok: true; credentials: ServiceAccountKey } | { ok: false; reason: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return { ok: false, reason: `Google backup skipped: ${source} is not valid JSON.` };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      reason: "Google backup skipped: service account JSON is missing client_email or private_key.",
    };
  }
  const record = parsed as Record<string, unknown>;
  const clientEmail = typeof record.client_email === "string" ? record.client_email.trim() : "";
  const privateKey = typeof record.private_key === "string" ? normalizePrivateKey(record.private_key) : "";
  if (!clientEmail || !privateKey) {
    return {
      ok: false,
      reason: "Google backup skipped: service account JSON is missing client_email or private_key.",
    };
  }
  return {
    ok: true,
    credentials: {
      ...record,
      client_email: clientEmail,
      private_key: privateKey,
    },
  };
}

function normalizePrivateKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "";
  if (trimmed.includes("\n")) return trimmed;
  return trimmed.replace(/\\n/g, "\n");
}

function readOptionalId(raw: string | undefined, fallback: string): string {
  const trimmed = raw?.trim();
  return trimmed ? trimmed : fallback;
}

function cellText(value: string | null | undefined): string {
  if (value == null) return "";
  return value.trim();
}

function defaultLog(message: string): void {
  if (message.startsWith("Google backup synced")) console.info(message);
  else console.warn(message);
}

function safeErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "unknown error";
  return redactGoogleSecrets(message).replace(/\s+/g, " ").slice(0, 300);
}

function readStoredAttachmentFromRecord(record: {
  file_path: string | null;
  file_name: string | null;
  mime_type: string | null;
}): LocalAttachment | null {
  if (!record.file_path?.trim()) return null;
  const absolute = resolveUploadPath(record.file_path);
  if (!absolute) return null;
  const fileName = path.basename(record.file_name?.trim() || record.file_path);
  if (!fileName || fileName === "." || fileName === "..") return null;
  return {
    fileName,
    mimeType: record.mime_type?.trim() || "application/octet-stream",
    body: fs.readFileSync(/* turbopackIgnore: true */ absolute),
  };
}

async function uploadLedgerAttachment(
  drive: DrivePort,
  sheetId: string,
  file: LocalAttachment,
  recall: () => string | null,
): Promise<DriveFileRef> {
  const name = path.basename(file.fileName);
  if (!name || name === "." || name === "..") {
    throw new Error("attachment file name is empty.");
  }
  const numericId = Number(sheetId);
  const entryIdForDrive = Number.isInteger(numericId) ? numericId : hashLedgerKey(sheetId);
  const payload = {
    name,
    mimeType: file.mimeType || "application/octet-stream",
    body: file.body,
    entryId: entryIdForDrive,
  };
  const knownId = recall()?.trim() || "";
  if (knownId) {
    try {
      return await drive.update({ fileId: knownId, ...payload });
    } catch (error) {
      if (!isMissingDriveFile(error)) throw error;
    }
  }
  if (Number.isInteger(numericId)) {
    const existing = await drive.findByEntryId(numericId);
    if (existing?.id) return drive.update({ fileId: existing.id, ...payload });
  }
  return drive.create(payload);
}

/** Stable positive int for non-numeric sheet ids (Drive appProperties still use entryId). */
function hashLedgerKey(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return (hash % 900_000_000) + 100_000_000;
}

async function upsertLedgerSheetRow(
  sheets: SheetsPort,
  item: LedgerBackupItem,
  photoLink: string,
  updatedAt: string,
): Promise<void> {
  const grid = await sheets.load();
  const cells = ledgerToSheetCells(item, { photoLink, updatedAt });
  const idIndex = grid.headers.indexOf("單據ID");
  const targetId = ledgerSheetId(item);
  const existingIndex =
    idIndex < 0
      ? -1
      : grid.rows.findIndex((row) => (row[idIndex] ?? "").trim() === targetId);
  const aligned = valuesForHeaders(
    grid.headers,
    cells,
    existingIndex >= 0 ? grid.rows[existingIndex] : undefined,
  );
  if (!aligned.ok) throw new Error(aligned.reason);
  if (existingIndex >= 0) await sheets.writeRow(existingIndex, aligned.values);
  else await sheets.appendRow(aligned.values);
}

type GoogleApis = typeof import("googleapis");

async function loadGoogle(): Promise<GoogleApis["google"]> {
  try {
    const loaded = await import("googleapis");
    return loaded.google;
  } catch {
    throw new Error("googleapis is not installed.");
  }
}

export function googleAuth(
  config: Extract<BackupConfig, { configured: true }>,
  google: GoogleApis["google"],
) {
  if (config.mode === "oauth") {
    const client = new google.auth.OAuth2({
      clientId: config.oauth.client_id,
      clientSecret: config.oauth.client_secret,
    });
    client.setCredentials({
      refresh_token: config.oauth.refresh_token,
      ...(config.oauth.access_token ? { access_token: config.oauth.access_token } : {}),
      ...(config.oauth.expiry_date != null ? { expiry_date: config.oauth.expiry_date } : {}),
    });
    return client;
  }
  return new google.auth.GoogleAuth({
    credentials: config.credentials,
    scopes: [...GOOGLE_BACKUP_SCOPES],
  });
}

export async function createDrivePort(
  config: Extract<BackupConfig, { configured: true }>,
  google?: GoogleApis["google"],
): Promise<DrivePort> {
  const sdk = google ?? (await loadGoogle());
  const drive = sdk.drive({ version: "v3", auth: googleAuth(config, sdk) });
  const folderId = config.folderId;

  return {
    async findByEntryId(entryId) {
      const id = String(Math.trunc(entryId));
      if (!/^\d+$/.test(id)) throw new Error("invalid entry id.");
      const listed = await drive.files.list({
        q: `appProperties has { key='entryId' and value='${id}' } and trashed = false`,
        fields: "files(id, name, webViewLink, webContentLink)",
        pageSize: 1,
        spaces: "drive",
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });
      return toDriveRef(listed.data.files?.[0]);
    },
    async create(input) {
      const created = await drive.files.create({
        requestBody: {
          name: input.name,
          parents: [folderId],
          appProperties: { entryId: String(input.entryId) },
        },
        media: { mimeType: input.mimeType, body: Readable.from(input.body) },
        fields: "id, name, webViewLink, webContentLink",
        supportsAllDrives: true,
      });
      return requireDriveRef(drive, created.data);
    },
    async update(input) {
      const updated = await drive.files.update({
        fileId: input.fileId,
        requestBody: {
          name: input.name,
          appProperties: { entryId: String(input.entryId) },
        },
        media: { mimeType: input.mimeType, body: Readable.from(input.body) },
        fields: "id, name, webViewLink, webContentLink",
        supportsAllDrives: true,
      });
      return requireDriveRef(drive, updated.data);
    },
  };
}

type DriveFileJson = {
  id?: string | null;
  name?: string | null;
  webViewLink?: string | null;
  webContentLink?: string | null;
};

function toDriveRef(file: DriveFileJson | undefined): DriveFileRef | null {
  if (!file?.id) return null;
  return {
    id: file.id,
    name: file.name,
    webViewLink: file.webViewLink,
    webContentLink: file.webContentLink,
  };
}

async function requireDriveRef(
  drive: ReturnType<GoogleApis["google"]["drive"]>,
  file: DriveFileJson,
): Promise<DriveFileRef> {
  const ref = toDriveRef(file);
  if (!ref) throw new Error("Drive did not return a file id.");
  if (ref.webViewLink || ref.webContentLink) return ref;
  const fetched = await drive.files.get({
    fileId: ref.id,
    fields: "id, name, webViewLink, webContentLink",
    supportsAllDrives: true,
  });
  return toDriveRef(fetched.data) ?? ref;
}

export async function createSheetsPort(
  config: Extract<BackupConfig, { configured: true }>,
  google?: GoogleApis["google"],
): Promise<SheetsPort> {
  const sdk = google ?? (await loadGoogle());
  const sheets = sdk.sheets({ version: "v4", auth: googleAuth(config, sdk) });
  const spreadsheetId = config.spreadsheetId;
  const tab = await resolveSheetTab(sheets, spreadsheetId, config.sheetTab);
  const quoted = quoteSheetName(tab);

  return {
    async load() {
      const response = await sheets.spreadsheets.values.get({
        spreadsheetId,
        range: quoted,
      });
      const grid = response.data.values ?? [];
      const headers = (grid[0] ?? []).map((value) => String(value ?? "").trim());
      const rows = grid.slice(1).map((row) => {
        const copy = row.map((value) => (value == null ? "" : String(value)));
        while (copy.length < headers.length) copy.push("");
        return copy;
      });
      return { headers, rows };
    },
    async writeRow(index, values) {
      const rowNumber = index + 2;
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `${quoted}!A${rowNumber}`,
        valueInputOption: "RAW",
        requestBody: { values: [values] },
      });
    },
    async appendRow(values) {
      await sheets.spreadsheets.values.append({
        spreadsheetId,
        range: `${quoted}!A1`,
        valueInputOption: "RAW",
        insertDataOption: "INSERT_ROWS",
        requestBody: { values: [values] },
      });
    },
  };
}

async function resolveSheetTab(
  sheets: ReturnType<GoogleApis["google"]["sheets"]>,
  spreadsheetId: string,
  preferred: string | null,
): Promise<string> {
  if (preferred) return preferred;
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: "sheets.properties.title",
  });
  const title = meta.data.sheets?.find((sheet) => sheet.properties?.title)?.properties?.title;
  if (!title) throw new Error("spreadsheet has no tabs.");
  return title;
}

function quoteSheetName(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}
