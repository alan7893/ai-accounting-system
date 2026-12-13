/**
 * Director C/A month-by-month summary (pure, safe for client components).
 * Sign: Cr − Dr, positive = company owes the director.
 */

export type CaMonthRow = {
  document_date: string | null;
  amount: number | string | null;
  /** "dr" = company paid the director; anything else counts as Cr. */
  side: "cr" | "dr";
};

/** Reference figures for one month from an older book (e.g. the old Google Sheet). */
export type CaReferenceMonth = { ym: string; cr: number; dr: number };

export type CaMonth = {
  ym: string;
  count: number;
  opening: number;
  cr: number;
  dr: number;
  closing: number;
  reference: { cr: number; dr: number; diffCr: number; diffDr: number } | null;
};

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * One line per month, oldest first. `opening` is the balance before the first month.
 * Months present only in `reference` are listed too (with zero website figures),
 * as long as they fall inside [from, to] when those are given.
 */
export function caMonthlySummary(input: {
  rows: readonly CaMonthRow[];
  opening?: number;
  reference?: readonly CaReferenceMonth[];
  from?: string | null;
  to?: string | null;
}): { months: CaMonth[]; undated: number } {
  const byMonth = new Map<string, { cr: number; dr: number; count: number }>();
  let undated = 0;
  for (const row of input.rows) {
    const date = row.document_date ?? "";
    if (!/^\d{4}-\d{2}/.test(date)) {
      undated += 1;
      continue;
    }
    const ym = date.slice(0, 7);
    const month = byMonth.get(ym) ?? { cr: 0, dr: 0, count: 0 };
    const amount = Number(row.amount) || 0;
    if (row.side === "dr") month.dr += amount;
    else month.cr += amount;
    month.count += 1;
    byMonth.set(ym, month);
  }
  const fromYm = input.from ? input.from.slice(0, 7) : null;
  const toYm = input.to ? input.to.slice(0, 7) : null;
  const refs = new Map<string, CaReferenceMonth>();
  for (const ref of input.reference ?? []) {
    if (fromYm && ref.ym < fromYm) continue;
    if (toYm && ref.ym > toYm) continue;
    refs.set(ref.ym, ref);
  }
  const keys = [...new Set([...byMonth.keys(), ...refs.keys()])].sort();
  let balance = input.opening ?? 0;
  const months: CaMonth[] = keys.map((ym) => {
    const month = byMonth.get(ym) ?? { cr: 0, dr: 0, count: 0 };
    const opening = balance;
    balance = opening + month.cr - month.dr;
    const ref = refs.get(ym);
    return {
      ym,
      count: month.count,
      opening: round(opening),
      cr: round(month.cr),
      dr: round(month.dr),
      closing: round(balance),
      reference: ref
        ? { cr: ref.cr, dr: ref.dr, diffCr: round(month.cr - ref.cr), diffDr: round(month.dr - ref.dr) }
        : null,
    };
  });
  return { months, undated };
}
