export type InvoicePeriod = "month" | "last-month" | "quarter" | "year";

export type YmdRange = {
  from: string;
  to: string;
};

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function ymd(year: number, month: number, day: number) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function lastDayOfMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function hongKongCalendar(now: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return { year: read("year"), month: read("month"), day: read("day") };
}

/** Invoice-date bounds for a shortcut, using the Hong Kong calendar date. */
export function invoiceDateRange(period: InvoicePeriod, now = new Date()): YmdRange {
  const { year, month } = hongKongCalendar(now);
  if (period === "month") {
    return { from: ymd(year, month, 1), to: ymd(year, month, lastDayOfMonth(year, month)) };
  }
  if (period === "last-month") {
    const previousMonth = month === 1 ? 12 : month - 1;
    const previousYear = month === 1 ? year - 1 : year;
    return {
      from: ymd(previousYear, previousMonth, 1),
      to: ymd(previousYear, previousMonth, lastDayOfMonth(previousYear, previousMonth)),
    };
  }
  if (period === "quarter") {
    const startMonth = Math.floor((month - 1) / 3) * 3 + 1;
    const endMonth = startMonth + 2;
    return {
      from: ymd(year, startMonth, 1),
      to: ymd(year, endMonth, lastDayOfMonth(year, endMonth)),
    };
  }
  return { from: ymd(year, 1, 1), to: ymd(year, 12, 31) };
}
