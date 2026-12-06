import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { ensureDataDirs, getUploadsDir } from "@/lib/paths";

const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
]);

export function isAllowedMime(mime: string): boolean {
  return ALLOWED_MIME.has(mime.toLowerCase());
}

export async function saveUpload(file: File): Promise<{
  relativePath: string;
  fileName: string;
  mimeType: string;
  absolutePath: string;
}> {
  ensureDataDirs();
  const mimeType = file.type || "application/octet-stream";
  if (!isAllowedMime(mimeType)) {
    throw new Error("僅支援 JPEG、PNG、WebP、HEIC 圖片或 PDF。");
  }

  const original = file.name || "document";
  const ext = path.extname(original).toLowerCase() || guessExt(mimeType);
  const storedName = `${new Date().toISOString().slice(0, 10)}_${randomUUID()}${ext}`;
  const absolutePath = path.join(getUploadsDir(), storedName);
  const buffer = Buffer.from(await file.arrayBuffer());
  fs.writeFileSync(absolutePath, buffer);

  return {
    relativePath: storedName,
    fileName: original,
    mimeType,
    absolutePath,
  };
}

export function resolveUploadPath(relativePath: string): string | null {
  if (!relativePath || relativePath.includes("..") || path.isAbsolute(relativePath)) {
    return null;
  }
  const absolute = path.join(getUploadsDir(), relativePath);
  if (!absolute.startsWith(getUploadsDir())) return null;
  if (!fs.existsSync(/* turbopackIgnore: true */ absolute)) return null;
  return absolute;
}

export function deleteUpload(relativePath: string | null | undefined): void {
  if (!relativePath) return;
  const absolute = resolveUploadPath(relativePath);
  if (absolute && fs.existsSync(/* turbopackIgnore: true */ absolute)) {
    fs.unlinkSync(/* turbopackIgnore: true */ absolute);
  }
}

function guessExt(mime: string): string {
  switch (mime) {
    case "image/jpeg":
      return ".jpg";
    case "image/png":
      return ".png";
    case "image/webp":
      return ".webp";
    case "image/heic":
    case "image/heif":
      return ".heic";
    case "application/pdf":
      return ".pdf";
    default:
      return "";
  }
}
