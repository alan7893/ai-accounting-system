const HONG_KONG_OFFSET_MS = 8 * 60 * 60 * 1000;

const CAPTURE_TAGS = [
  ["DateTimeOriginal", "OffsetTimeOriginal"],
  ["DateTimeDigitized", "OffsetTimeDigitized"],
  ["CreateDate", "OffsetTimeDigitized"],
] as const;

const DATE_RE =
  /^(\d{4})[:\-](\d{2})[:\-](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/;

export function formatHongKongTimestamp(date: Date): string {
  const shifted = new Date(date.getTime() + HONG_KONG_OFFSET_MS);
  return `${utcDateParts(shifted)}T${utcTimeParts(shifted)}+08:00`;
}

export function parseIsoDate(
  value: string | null | undefined,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value == null || value.trim() === "") return { ok: true, value: null };
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return { ok: false, error: "日期格式須為 YYYY-MM-DD。" };
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidYmd(year, month, day)) {
    return { ok: false, error: "日期格式須為 YYYY-MM-DD。" };
  }
  return { ok: true, value: `${match[1]}-${match[2]}-${match[3]}` };
}

export function claimDayFromExif(
  tags: Record<string, unknown> | null | undefined,
): string | null {
  if (!tags) return null;
  for (const [dateKey, offsetKey] of CAPTURE_TAGS) {
    const date = exifValueToHongKongDate(tags[dateKey], tags[offsetKey]);
    if (date) return date;
  }
  return null;
}

export function resolveClaimDay(input: {
  manualClaimDay?: string | null;
  manualCleared?: boolean;
  exifClaimDay?: string | null;
  fileSavedAt?: string | null;
}): string | null {
  // fileSavedAt is accepted so callers can pass a file timestamp and prove it is ignored.
  void input.fileSavedAt;
  if (input.manualClaimDay != null && input.manualClaimDay.trim() !== "") {
    const parsed = parseIsoDate(input.manualClaimDay);
    return parsed.ok ? parsed.value : null;
  }
  if (input.manualCleared) return null;
  if (input.exifClaimDay != null && input.exifClaimDay.trim() !== "") {
    const parsed = parseIsoDate(input.exifClaimDay);
    return parsed.ok ? parsed.value : null;
  }
  return null;
}

function exifValueToHongKongDate(raw: unknown, offsetRaw: unknown): string | null {
  const text = naiveExifText(raw);
  if (!text) return null;
  const match = text.match(DATE_RE);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = match[4] === undefined ? 0 : Number(match[4]);
  const minute = match[5] === undefined ? 0 : Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (!isValidYmd(year, month, day) || hour > 23 || minute > 59 || second > 60) {
    return null;
  }

  const offsetMinutes = parseOffsetMinutes(offsetRaw);
  if (offsetMinutes === undefined) {
    return formatYmd(year, month, day);
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second) - offsetMinutes * 60_000;
  return formatYmdFromUtcMs(utcMs);
}

function naiveExifText(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length ? trimmed : null;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    const hour = String(value.getHours()).padStart(2, "0");
    const minute = String(value.getMinutes()).padStart(2, "0");
    const second = String(value.getSeconds()).padStart(2, "0");
    return `${value.getFullYear()}:${month}:${day} ${hour}:${minute}:${second}`;
  }
  return null;
}

function parseOffsetMinutes(offsetRaw: unknown): number | undefined {
  if (offsetRaw == null) return undefined;
  const text = String(offsetRaw).trim();
  if (!text) return undefined;
  if (text === "Z" || text === "z") return 0;
  const match = text.match(/^([+-])(\d{2}):?(\d{2})?$/);
  if (!match) return undefined;
  const hours = Number(match[2]);
  const minutes = match[3] ? Number(match[3]) : 0;
  if (hours > 14 || minutes > 59) return undefined;
  return (match[1] === "-" ? -1 : 1) * (hours * 60 + minutes);
}

function formatYmdFromUtcMs(utcMs: number): string {
  const shifted = new Date(utcMs + HONG_KONG_OFFSET_MS);
  return utcDateParts(shifted);
}

function utcDateParts(date: Date): string {
  return formatYmd(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function utcTimeParts(date: Date): string {
  const hour = String(date.getUTCHours()).padStart(2, "0");
  const minute = String(date.getUTCMinutes()).padStart(2, "0");
  const second = String(date.getUTCSeconds()).padStart(2, "0");
  return `${hour}:${minute}:${second}`;
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isValidYmd(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}
