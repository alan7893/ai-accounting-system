import fs from "node:fs";
import { parseIsoDate, resolveClaimDay } from "@/lib/claim-day";
import { readClaimDayFromImage } from "@/lib/exif-date";
import { acceptSubmittedNature } from "@/lib/nature";
import { listNatures } from "@/lib/db";
import { resolveUploadPath, saveUpload } from "@/lib/storage";

export type SavedFileMeta = {
  relativePath: string;
  fileName: string;
  mimeType: string;
};

export async function readUploadedFile(form: FormData): Promise<{
  fileMeta: SavedFileMeta | null;
  imageBytes: Buffer | null;
  error?: string;
}> {
  const file = form.get("file");
  if (file instanceof File && file.size > 0) {
    try {
      const saved = await saveUpload(file);
      return {
        fileMeta: {
          relativePath: saved.relativePath,
          fileName: saved.fileName,
          mimeType: saved.mimeType,
        },
        imageBytes: fs.readFileSync(saved.absolutePath),
      };
    } catch (error) {
      return {
        fileMeta: null,
        imageBytes: null,
        error: error instanceof Error ? error.message : "上傳失敗。",
      };
    }
  }

  const existingPath = String(form.get("file_path") || "").trim();
  const existingName = String(form.get("file_name") || "").trim();
  const existingMime = String(form.get("mime_type") || "").trim();
  if (!existingPath) return { fileMeta: null, imageBytes: null };

  const absolute = resolveUploadPath(existingPath);
  if (!absolute) {
    return { fileMeta: null, imageBytes: null, error: "找不到已上傳的檔案。" };
  }
  return {
    fileMeta: {
      relativePath: existingPath,
      fileName: existingName || existingPath,
      mimeType: existingMime || "application/octet-stream",
    },
    imageBytes: fs.readFileSync(absolute),
  };
}

export function readOptionalDate(
  value: FormDataEntryValue | null | undefined,
  label: string,
): { ok: true; value: string | null } | { ok: false; error: string } {
  const parsed = parseIsoDate(String(value ?? ""));
  if (!parsed.ok) return { ok: false, error: `${label}須為 YYYY-MM-DD。` };
  return { ok: true, value: parsed.value };
}

export function readFilterDate(
  value: string | null,
  label: string,
): { ok: true; value?: string } | { ok: false; error: string } {
  if (!value) return { ok: true, value: undefined };
  const parsed = parseIsoDate(value);
  if (!parsed.ok || !parsed.value) return { ok: false, error: `${label}須為 YYYY-MM-DD。` };
  return { ok: true, value: parsed.value };
}

export function readNature(
  submitted: string | null | undefined,
  existing: string | null | undefined,
  companyId: number,
): { ok: true; nature: string | null } | { ok: false; error: string } {
  // Each company has its own account codes, so only that company's list is allowed.
  return acceptSubmittedNature({
    submitted,
    allowed: listNatures(companyId),
    existing,
  });
}

export async function resolveClaimDayFromForm(
  form: FormData,
  imageBytes: Buffer | null,
): Promise<{ ok: true; value: string | null } | { ok: false; error: string }> {
  const manualClaimDay = parseIsoDate(String(form.get("claim_day") ?? ""));
  if (!manualClaimDay.ok) return { ok: false, error: "報銷日須為 YYYY-MM-DD。" };
  const manualCleared = form.get("claim_day_cleared") === "1";
  let exifClaimDay: string | null = null;
  if (!manualClaimDay.value && !manualCleared && imageBytes) {
    exifClaimDay = await readClaimDayFromImage(imageBytes);
  }
  return {
    ok: true,
    value: resolveClaimDay({
      manualClaimDay: manualClaimDay.value,
      manualCleared,
      exifClaimDay,
    }),
  };
}

export function readPaidStatusParam(
  value: string | null,
): { ok: true; value?: "paid" | "unpaid" } | { ok: false; error: string } {
  if (!value) return { ok: true, value: undefined };
  if (value !== "paid" && value !== "unpaid") return { ok: false, error: "已付狀態無效。" };
  return { ok: true, value };
}

export function readHasWarrantyParam(
  value: string | null,
): { ok: true; value?: boolean } | { ok: false; error: string } {
  if (!value) return { ok: true, value: undefined };
  if (value === "1" || value === "true" || value === "yes") return { ok: true, value: true };
  if (value === "0" || value === "false" || value === "no") return { ok: true, value: false };
  return { ok: false, error: "有保養篩選無效。" };
}

export function readHasWarrantyFlag(value: FormDataEntryValue | null | undefined): boolean {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}
