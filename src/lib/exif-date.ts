import exifr from "exifr";
import { claimDayFromExif } from "@/lib/claim-day";

const CAPTURE_PICK = [
  "DateTimeOriginal",
  "DateTimeDigitized",
  "CreateDate",
  "OffsetTimeOriginal",
  "OffsetTimeDigitized",
];

export async function readClaimDayFromImage(bytes: Buffer): Promise<string | null> {
  try {
    const tags = (await exifr.parse(bytes, {
      reviveValues: false,
      pick: CAPTURE_PICK,
    })) as Record<string, unknown> | null | undefined;
    return claimDayFromExif(tags ?? null);
  } catch {
    return null;
  }
}
