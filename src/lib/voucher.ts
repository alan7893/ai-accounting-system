/** Historical boss reimbursement vouchers occupy 154–653. New live numbers start at 654. */
export const BOSS_VOUCHER_START = 654;

/** Floor used when computing the next number: max(currentMax, floor) + 1. */
export const BOSS_VOUCHER_FLOOR = BOSS_VOUCHER_START - 1;

export function nextBossVoucherNo(currentMax: number | null | undefined): number {
  const max = currentMax == null || Number.isNaN(Number(currentMax)) ? 0 : Number(currentMax);
  return Math.max(max, BOSS_VOUCHER_FLOOR) + 1;
}

export function bossAttachmentStem(voucherNo: number | null | undefined): string | null {
  if (voucherNo == null) return null;
  const n = Number(voucherNo);
  if (!Number.isInteger(n) || n <= 0) return null;
  return String(n);
}
