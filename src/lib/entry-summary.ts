import { formatNature, natureKey, type NatureChoice } from "./nature";

export const UNDATED_DOCUMENT_MONTH_LABEL = "未填發票日期";
export const UNCATEGORIZED_NATURE_LABEL = "未分類";

export type ExpenseAmountRow = {
  amount: number | string | null | undefined;
  document_date?: string | null;
  nature?: string | null;
};

export type ExpenseBucket = {
  key: string;
  label: string;
  total: number;
  count: number;
};

const DOCUMENT_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function summarizeByDocumentMonth(rows: ExpenseAmountRow[]): ExpenseBucket[] {
  const byMonth = new Map<string, ExpenseBucket>();
  let undatedTotal = 0;
  let undatedCount = 0;

  for (const row of rows) {
    const amount = amountOf(row.amount);
    const month = documentMonthOf(row.document_date);
    if (!month) {
      undatedTotal += amount;
      undatedCount += 1;
      continue;
    }
    const existing = byMonth.get(month.key);
    if (existing) {
      existing.total += amount;
      existing.count += 1;
    } else {
      byMonth.set(month.key, {
        key: month.key,
        label: month.label,
        total: amount,
        count: 1,
      });
    }
  }

  const slices = [...byMonth.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map(roundBucket);

  if (undatedCount > 0) {
    slices.push(
      roundBucket({
        key: "undated",
        label: UNDATED_DOCUMENT_MONTH_LABEL,
        total: undatedTotal,
        count: undatedCount,
      }),
    );
  }

  return slices;
}

export function summarizeByNature(
  rows: ExpenseAmountRow[],
  labelFor: (nature: string | null | undefined) => string,
): ExpenseBucket[] {
  const byLabel = new Map<string, ExpenseBucket>();

  for (const row of rows) {
    const label = labelFor(row.nature).trim() || UNCATEGORIZED_NATURE_LABEL;
    const amount = amountOf(row.amount);
    const existing = byLabel.get(label);
    if (existing) {
      existing.total += amount;
      existing.count += 1;
    } else {
      byLabel.set(label, { key: label, label, total: amount, count: 1 });
    }
  }

  return [...byLabel.values()]
    .map(roundBucket)
    .sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      return a.label.localeCompare(b.label, "zh-Hant-HK");
    });
}

export function natureChartLabel(
  nature: string | null | undefined,
  natures: NatureChoice[],
): string {
  const trimmed = nature?.trim() ?? "";
  if (!trimmed) return UNCATEGORIZED_NATURE_LABEL;
  const match = natures.find((item) => natureKey(item.label) === natureKey(trimmed));
  const label = (match ? formatNature(match) : trimmed).trim();
  return label || UNCATEGORIZED_NATURE_LABEL;
}

function documentMonthOf(value: string | null | undefined): { key: string; label: string } | null {
  if (value == null) return null;
  const match = value.trim().match(DOCUMENT_DATE_RE);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return {
    key: `${match[1]}-${match[2]}`,
    label: `${year}年${month}月`,
  };
}

function amountOf(value: number | string | null | undefined): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : 0;
}

function roundBucket(bucket: ExpenseBucket): ExpenseBucket {
  return { ...bucket, total: Math.round(bucket.total * 100) / 100 };
}
