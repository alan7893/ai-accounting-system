import path from "node:path";

const SAFE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif", ".pdf"]);
const MAX_STEM = 80;

export function sanitizeFileStem(raw: string): string {
  let value = raw.normalize("NFKC");
  value = value.replace(/[\u0000-\u001f\u007f]/g, "");
  value = value.replace(/[\\/:*?"<>|]/g, "-");
  value = value.replace(/\s+/gu, "_");
  value = value.replace(/\.{2,}/g, "-");
  value = value.replace(/-+/g, "-");
  value = value.replace(/_+/g, "_");
  value = value.replace(/^[-_.]+|[-_.]+$/g, "");
  const chars = Array.from(value);
  if (chars.length > MAX_STEM) {
    value = chars.slice(0, MAX_STEM).join("").replace(/[-_.]+$/g, "");
  }
  if (
    !value ||
    value === "." ||
    value === ".." ||
    value.includes("..") ||
    value.includes("/") ||
    value.includes("\\")
  ) {
    return "";
  }
  return value;
}

export function attachmentExtension(source: {
  filePath?: string | null;
  fileName?: string | null;
  mimeType?: string | null;
}): string {
  return safeExtension(source.filePath) || safeExtension(source.fileName) || extensionFromMime(source.mimeType);
}

export function buildAttachmentFileName(input: {
  invoiceNumber?: string | null;
  documentDate?: string | null;
  vendorName?: string | null;
  entryId: number;
  extension: string;
}): string {
  const extension = normalizeExtension(input.extension);
  const invoice = sanitizeFileStem(input.invoiceNumber ?? "");
  const stem = invoice || fallbackStem(input);
  return `${stem}${extension}`;
}

export function uniqueAttachmentFileName(options: {
  desired: string;
  taken: Iterable<string>;
  current?: string | null;
  entryId: number;
}): string {
  const current = options.current ?? "";
  const taken = new Set<string>();
  for (const name of options.taken) {
    if (!name || name === current) continue;
    taken.add(name);
  }
  if (!taken.has(options.desired)) return options.desired;

  const extension = path.extname(options.desired);
  const stem = extension ? options.desired.slice(0, -extension.length) : options.desired;
  const withId = `${stem}-${options.entryId}${extension}`;
  if (!taken.has(withId)) return withId;

  let suffix = 2;
  let candidate = `${stem}-${options.entryId}-${suffix}${extension}`;
  while (taken.has(candidate)) {
    suffix += 1;
    candidate = `${stem}-${options.entryId}-${suffix}${extension}`;
  }
  return candidate;
}

function fallbackStem(input: {
  documentDate?: string | null;
  vendorName?: string | null;
  entryId: number;
}): string {
  const date = sanitizeFileStem(input.documentDate ?? "");
  const vendor = sanitizeFileStem(input.vendorName ?? "");
  return [date, vendor, String(input.entryId)].filter(Boolean).join("_");
}

function normalizeExtension(extension: string): string {
  const trimmed = extension.trim().toLowerCase();
  if (!trimmed) return "";
  const withDot = trimmed.startsWith(".") ? trimmed : `.${trimmed}`;
  return SAFE_EXTENSIONS.has(withDot) ? withDot : "";
}

function safeExtension(name?: string | null): string {
  if (!name) return "";
  return normalizeExtension(path.extname(name));
}

function extensionFromMime(mime?: string | null): string {
  switch ((mime || "").toLowerCase()) {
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
