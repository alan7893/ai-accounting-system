import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { createEntry, getCompany, listEntries } from "@/lib/db";
import { saveUpload } from "@/lib/storage";

const entrySchema = z.object({
  company_id: z.coerce.number().int().positive(),
  amount: z.coerce.number().finite(),
  currency: z.string().trim().min(1).default("HKD"),
  document_date: z.string().trim().optional().nullable(),
  invoice_number: z.string().trim().optional().nullable(),
  vendor_name: z.string().trim().optional().nullable(),
  description: z.string().trim().optional().nullable(),
  extraction_status: z.enum(["manual", "extracted", "unavailable"]).optional(),
});

export async function GET(request: Request) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  const url = new URL(request.url);
  const companyId = url.searchParams.get("companyId");
  const amountMin = url.searchParams.get("amountMin");
  const amountMax = url.searchParams.get("amountMax");

  const entries = listEntries({
    companyId: companyId ? Number(companyId) : undefined,
    dateFrom: url.searchParams.get("dateFrom") || undefined,
    dateTo: url.searchParams.get("dateTo") || undefined,
    amountMin: amountMin ? Number(amountMin) : undefined,
    amountMax: amountMax ? Number(amountMax) : undefined,
    q: url.searchParams.get("q") || undefined,
  });

  return NextResponse.json({ entries });
}

export async function POST(request: Request) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("multipart/form-data")) {
    return jsonError("請使用 multipart/form-data 上傳。");
  }

  const form = await request.formData();
  const file = form.get("file");

  const parsed = entrySchema.safeParse({
    company_id: form.get("company_id"),
    amount: form.get("amount"),
    currency: form.get("currency") || "HKD",
    document_date: form.get("document_date"),
    invoice_number: form.get("invoice_number"),
    vendor_name: form.get("vendor_name"),
    description: form.get("description"),
    extraction_status: form.get("extraction_status") || "manual",
  });

  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "資料無效。");
  }

  if (!getCompany(parsed.data.company_id)) {
    return jsonError("找不到所選公司。", 404);
  }

  let fileMeta: {
    relativePath: string;
    fileName: string;
    mimeType: string;
  } | null = null;

  if (file instanceof File && file.size > 0) {
    try {
      const saved = await saveUpload(file);
      fileMeta = {
        relativePath: saved.relativePath,
        fileName: saved.fileName,
        mimeType: saved.mimeType,
      };
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : "上傳失敗。");
    }
  } else {
    const existingPath = String(form.get("file_path") || "").trim();
    const existingName = String(form.get("file_name") || "").trim();
    const existingMime = String(form.get("mime_type") || "").trim();
    if (existingPath) {
      // Reuse a file already stored by /api/extract (no path traversal).
      const { resolveUploadPath } = await import("@/lib/storage");
      if (!resolveUploadPath(existingPath)) {
        return jsonError("找不到已上傳的檔案。", 404);
      }
      fileMeta = {
        relativePath: existingPath,
        fileName: existingName || existingPath,
        mimeType: existingMime || "application/octet-stream",
      };
    }
  }

  const entry = createEntry({
    ...parsed.data,
    file_path: fileMeta?.relativePath ?? null,
    file_name: fileMeta?.fileName ?? null,
    mime_type: fileMeta?.mimeType ?? null,
  });

  return NextResponse.json({ entry }, { status: 201 });
}
