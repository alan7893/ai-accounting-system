import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  attachmentExtension,
  buildAttachmentFileName,
  uniqueAttachmentFileName,
} from "@/lib/attachment-name";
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

export type StagedAttachment = {
  filePath: string;
  fileName: string;
  previousPath: string;
  copied: boolean;
};

export function stageAttachmentRename(input: {
  entryId: number;
  invoiceNumber?: string | null;
  documentDate?: string | null;
  vendorName?: string | null;
  filePath: string;
  fileName?: string | null;
  mimeType?: string | null;
  reserved?: Iterable<string>;
  uploadsDir?: string;
}): StagedAttachment | null {
  const uploadsDir = input.uploadsDir ?? getUploadsDir();
  fs.mkdirSync(uploadsDir, { recursive: true });
  const sourceAbs = safeUploadPath(uploadsDir, input.filePath);
  if (!sourceAbs || !fs.existsSync(/* turbopackIgnore: true */ sourceAbs)) return null;

  const desired = buildAttachmentFileName({
    invoiceNumber: input.invoiceNumber,
    documentDate: input.documentDate,
    vendorName: input.vendorName,
    entryId: input.entryId,
    extension: attachmentExtension({
      filePath: input.filePath,
      fileName: input.fileName,
      mimeType: input.mimeType,
    }),
  });
  if (!desired || desired.includes("..") || desired.includes("/") || desired.includes("\\")) {
    return null;
  }

  const currentName = path.basename(input.filePath);
  let existing: string[] = [];
  try {
    existing = fs.readdirSync(uploadsDir);
  } catch {
    existing = [];
  }
  const taken = new Set<string>([...existing, ...(input.reserved ?? [])]);

  for (let attempt = 0; attempt < 50; attempt += 1) {
    const next = uniqueAttachmentFileName({
      desired,
      taken,
      current: currentName,
      entryId: input.entryId,
    });
    if (
      !next ||
      next.includes("..") ||
      next.includes("/") ||
      next.includes("\\") ||
      path.basename(next) !== next
    ) {
      return null;
    }
    if (next === currentName) {
      return {
        filePath: currentName,
        fileName: next,
        previousPath: input.filePath,
        copied: false,
      };
    }
    const dest = safeUploadPath(uploadsDir, next);
    if (!dest) {
      taken.add(next);
      continue;
    }
    try {
      fs.copyFileSync(/* turbopackIgnore: true */ sourceAbs, dest, fs.constants.COPYFILE_EXCL);
      return {
        filePath: next,
        fileName: next,
        previousPath: input.filePath,
        copied: true,
      };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EEXIST") {
        taken.add(next);
        continue;
      }
      throw error;
    }
  }
  throw new Error("無法為附件取得不重複的檔名。");
}

export function rollbackStagedAttachment(
  staged: StagedAttachment,
  uploadsDir = getUploadsDir(),
): void {
  if (!staged.copied) return;
  const absolute = safeUploadPath(uploadsDir, staged.filePath);
  if (absolute && fs.existsSync(/* turbopackIgnore: true */ absolute)) {
    fs.unlinkSync(/* turbopackIgnore: true */ absolute);
  }
}

function safeUploadPath(uploadsDir: string, relativePath: string): string | null {
  if (!relativePath || relativePath.includes("..") || path.isAbsolute(relativePath)) return null;
  const baseDir = path.resolve(uploadsDir);
  const absolute = path.resolve(uploadsDir, relativePath);
  if (absolute !== baseDir && !absolute.startsWith(baseDir + path.sep)) return null;
  if (absolute === baseDir) return null;
  return absolute;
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
