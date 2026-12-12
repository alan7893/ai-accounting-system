/** Financial years that end at the end of `yearEndMonth` (1–12). */
export type FiscalYear = { key: string; label: string; from: string; to: string };

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function lastDay(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function fiscalYearFor(date: string, yearEndMonth: number): FiscalYear | null {
  const m = /^(\d{4})-(\d{2})-\d{2}/.exec(date || "");
  if (!m || !Number.isInteger(yearEndMonth) || yearEndMonth < 1 || yearEndMonth > 12) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const endYear = month > yearEndMonth ? year + 1 : year;
  return fiscalYearEnding(endYear, yearEndMonth);
}

export function fiscalYearEnding(endYear: number, yearEndMonth: number): FiscalYear {
  const to = `${endYear}-${pad(yearEndMonth)}-${pad(lastDay(endYear, yearEndMonth))}`;
  const startMonth = yearEndMonth === 12 ? 1 : yearEndMonth + 1;
  const startYear = yearEndMonth === 12 ? endYear : endYear - 1;
  const from = `${startYear}-${pad(startMonth)}-01`;
  const label =
    yearEndMonth === 12 ? String(endYear) : `${String(startYear).slice(2)}-${String(endYear).slice(2)}`;
  return { key: String(endYear), label, from, to };
}

/** Distinct financial years for the given dates, newest first. */
export function fiscalYearsOf(dates: Array<string | null | undefined>, yearEndMonth: number): FiscalYear[] {
  const seen = new Map<string, FiscalYear>();
  for (const date of dates) {
    const fy = date ? fiscalYearFor(date, yearEndMonth) : null;
    if (fy && !seen.has(fy.key)) seen.set(fy.key, fy);
  }
  return [...seen.values()].sort((a, b) => b.key.localeCompare(a.key));
}
