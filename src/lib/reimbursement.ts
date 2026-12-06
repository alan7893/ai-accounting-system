import type { ClaimStatus } from "@/lib/types";

const HONG_KONG_OFFSET_MS = 8 * 60 * 60 * 1000;

const TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

export function statusFromReimbursementDate(value: string | null | undefined): ClaimStatus {
  if (value == null || value.trim() === "") return "unclaimed";
  return "claimed";
}

export function hongKongDateFromTimestamp(value: string | null | undefined): string | null {
  if (value == null) return null;
  const text = value.trim();
  if (!text) return null;
  const match = text.match(TIMESTAMP_RE);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidYmd(year, month, day)) return null;
  if (match[4] === undefined) return formatYmd(year, month, day);

  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (hour > 23 || minute > 59 || second > 60) return null;

  const offsetMinutes = match[7] ? parseOffsetMinutes(match[7]) : 0;
  if (offsetMinutes === null) return null;

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second) - offsetMinutes * 60_000;
  const shifted = new Date(utcMs + HONG_KONG_OFFSET_MS);
  return formatYmd(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
}

function parseOffsetMinutes(zone: string): number | null {
  if (zone === "Z" || zone === "z") return 0;
  const match = zone.match(/^([+-])(\d{2}):?(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[2]);
  const minutes = Number(match[3]);
  if (hours > 14 || minutes > 59) return null;
  return (match[1] === "-" ? -1 : 1) * (hours * 60 + minutes);
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isValidYmd(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
