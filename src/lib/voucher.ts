/** Historical boss reimbursement vouchers occupy 154–653. New live numbers start at 654. */
export const BOSS_VOUCHER_START = 654;

/** Floor used when computing the next number: max(currentMax, floor) + 1. */
export const BOSS_VOUCHER_FLOOR = BOSS_VOUCHER_START - 1;

/** Settings a company carries for its own voucher sequence. */
export type VoucherSettings = {
  voucher_prefix?: string | null;
  voucher_start?: number | null;
};

export function normalizeVoucherPrefix(value: string | null | undefined): string | null {
  const trimmed = String(value ?? "").trim().toUpperCase();
  return trimmed ? trimmed : null;
}

/**
 * First number of a company's sequence. A company without a prefix is the legacy
 * ledger (Econ & LS) and keeps 654; a prefixed company starts at 1 unless set.
 */
export function voucherStartFor(settings?: VoucherSettings | null): number {
  const start = Number(settings?.voucher_start);
  if (Number.isInteger(start) && start > 0) return start;
  return normalizeVoucherPrefix(settings?.voucher_prefix) ? 1 : BOSS_VOUCHER_START;
}

export function nextBossVoucherNo(
  currentMax: number | null | undefined,
  settings?: VoucherSettings | null,
): number {
  const max = currentMax == null || Number.isNaN(Number(currentMax)) ? 0 : Number(currentMax);
  return Math.max(max, voucherStartFor(settings) - 1) + 1;
}

/** "SA-0001" for prefixed companies, plain "667" for the legacy ledger. */
export function formatVoucherNo(
  voucherNo: number | null | undefined,
  prefix?: string | null,
): string | null {
  if (voucherNo == null) return null;
  const n = Number(voucherNo);
  if (!Number.isInteger(n) || n <= 0) return null;
  const p = normalizeVoucherPrefix(prefix);
  return p ? `${p}-${String(n).padStart(4, "0")}` : String(n);
}

export function bossAttachmentStem(
  voucherNo: number | null | undefined,
  prefix?: string | null,
): string | null {
  return formatVoucherNo(voucherNo, prefix);
}

/** Accepts "667", "SA-0001", "sa-1", "SA1". */
export function parseVoucherLabel(
  value: string | null | undefined,
): { prefix: string | null; number: number } | null {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return null;
  const match = /^([A-Za-z][A-Za-z0-9]*?)?-?(\d+)$/.exec(trimmed);
  if (!match) return null;
  const n = Number(match[2]);
  if (!Number.isInteger(n) || n <= 0) return null;
  return { prefix: normalizeVoucherPrefix(match[1]), number: n };
}
