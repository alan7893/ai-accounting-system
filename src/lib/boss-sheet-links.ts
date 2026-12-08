import type { BossLedgerKind } from "@/lib/types";
import { ALAN_CLAIM_SHEET_ROW_BY_VOUCHER } from "@/lib/alan-claim-sheet-rows";

/** Historical boss reimbursement sheet Alan used before inv. */
export const ALAN_CLAIM_SPREADSHEET_ID = "1tbRplMcr2b9MAa1sGzZOPM5SYYq0rD0myNw3kapa2HY";
export const ALAN_CLAIM_TAB_GID = 1232207355;
export const ALAN_CLAIM_TAB_NAME = "Alan claim";

/** Director C/A historical tab (rows not imported yet; gid reserved for later mapping). */
export const DIRECTOR_CA_TAB_GID = 1317354937;
export const DIRECTOR_CA_TAB_NAME = "Expense 1Jan'21~";

export function alanClaimSheetUrl(): string {
  return `https://docs.google.com/spreadsheets/d/${ALAN_CLAIM_SPREADSHEET_ID}/edit#gid=${ALAN_CLAIM_TAB_GID}`;
}

export function sheetGidForLedgerKind(ledgerKind: BossLedgerKind): number {
  return ledgerKind === "director_ca" ? DIRECTOR_CA_TAB_GID : ALAN_CLAIM_TAB_GID;
}

/** Open Google Sheet at a specific row (column A). */
export function bossSheetRowUrl(sheetRow: number, gid: number = ALAN_CLAIM_TAB_GID): string {
  if (!Number.isInteger(sheetRow) || sheetRow <= 0) {
    throw new Error("sheet_row 無效。");
  }
  return `https://docs.google.com/spreadsheets/d/${ALAN_CLAIM_SPREADSHEET_ID}/edit#gid=${gid}&range=A${sheetRow}`;
}

export function sheetRowForAlanClaimVoucher(voucherNo: number | null | undefined): number | null {
  if (voucherNo == null || !Number.isInteger(voucherNo)) return null;
  return ALAN_CLAIM_SHEET_ROW_BY_VOUCHER.get(voucherNo) ?? null;
}

/** inv deep-link that opens the 老闆 claim tab and highlights a voucher. */
export function invBossVoucherUrl(voucherNo: number, origin = "https://inv.greednews.com"): string {
  if (!Number.isInteger(voucherNo) || voucherNo <= 0) {
    throw new Error("憑證號無效。");
  }
  return `${origin.replace(/\/$/, "")}/?tab=boss&voucher=${voucherNo}`;
}

/**
 * Suggested Google Sheets formula for a cell in the 「Alan claim」 tab
 * (put beside 「Vouchur No.」 in column F; adjust the F-row reference).
 */
export function suggestedSheetToInvFormula(sheetRowExample = 154): string {
  return `=HYPERLINK("https://inv.greednews.com/?tab=boss&voucher="&F${sheetRowExample},"開啟 inv")`;
}

export function parseVoucherQueryParam(value: string | null | undefined): number | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}
