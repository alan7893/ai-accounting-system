import fs from "node:fs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { parseIsoDate, resolveClaimDay } from "@/lib/claim-day";
import { createEntry, getCompany, listEntries, listNatures } from "@/lib/db";
import { acceptSubmittedNature } from "@/lib/nature";
import { readClaimDayFromImage } from "@/lib/exif-date";
import { resolvePayment } from "@/lib/payment";
import { enqueueEntryBackup } from "@/lib/google-backup";
import { resolveUploadPath, saveUpload } from "@/lib/storage";
import type { ClaimStatus, EntrySort, MatchMode, PaymentSource, SortOrder } from "@/lib/types";

const entrySchema = z.object({
  company_id: z.coerce.number().int().positive(),
  amount: z.coerce.number().finite(),
  currency: z.string().trim().min(1).default("HKD"),
  document_date: z.string().trim().optional().nullable(),
  nature: z.string().trim().max(100, "性質請少於 100 字。").optional().nullable(),
  payment_source: z.string().trim().optional().nullable(),
  counter_account_code: z.string().trim().max(32).optional().nullable(),
  reimbursement_date: z.string().trim().optional().nullable(),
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
  const matchParam = url.searchParams.get("match");
  const claimParam = url.searchParams.get("claimStatus");

  let match: MatchMode | undefined;
  if (matchParam) {
    if (matchParam !== "filter" && matchParam !== "exact" && matchParam !== "similar") {
      return jsonError("搜尋方式無效。");
    }
    match = matchParam;
  }

  let claimStatus: ClaimStatus | undefined;
  if (claimParam) {
    if (claimParam !== "unclaimed" && claimParam !== "claimed") {
      return jsonError("報銷狀態無效。");
    }
    claimStatus = claimParam;
  }

  const dateFrom = readFilterDate(url.searchParams.get("dateFrom"), "發票日期");
  if (!dateFrom.ok) return jsonError(dateFrom.error);
  const dateTo = readFilterDate(url.searchParams.get("dateTo"), "發票日期");
  if (!dateTo.ok) return jsonError(dateTo.error);
  const claimDayFrom = readFilterDate(url.searchParams.get("claimDayFrom"), "報銷日");
  if (!claimDayFrom.ok) return jsonError(claimDayFrom.error);
  const claimDayTo = readFilterDate(url.searchParams.get("claimDayTo"), "報銷日");
  if (!claimDayTo.ok) return jsonError(claimDayTo.error);

  let sort: EntrySort | undefined;
  const sortParam = url.searchParams.get("sort");
  if (sortParam) {
    if (sortParam !== "document_date" && sortParam !== "reimbursement_date") {
      return jsonError("排序方式無效。");
    }
    sort = sortParam;
  }
  let order: SortOrder | undefined;
  const orderParam = url.searchParams.get("order");
  if (orderParam) {
    if (orderParam !== "asc" && orderParam !== "desc") {
      return jsonError("排序方向無效。");
    }
    order = orderParam;
  }

  let paymentSource: PaymentSource | undefined;
  const paymentParam = url.searchParams.get("paymentSource");
  if (paymentParam) {
    if (paymentParam !== "bank" && paymentParam !== "director") {
      return jsonError("支付方式無效。");
    }
    paymentSource = paymentParam;
  }

  let searchAmount: number | undefined;
  if (url.searchParams.has("searchAmount")) {
    const amount = Number(url.searchParams.get("searchAmount"));
    if (!Number.isFinite(amount)) return jsonError("搜尋金額無效。");
    searchAmount = amount;
  }

  const entries = listEntries({
    companyId: companyId ? Number(companyId) : undefined,
    dateFrom: dateFrom.value,
    dateTo: dateTo.value,
    claimDayFrom: claimDayFrom.value,
    claimDayTo: claimDayTo.value,
    amountMin: amountMin ? Number(amountMin) : undefined,
    amountMax: amountMax ? Number(amountMax) : undefined,
    q: url.searchParams.get("q") || undefined,
    claimStatus,
    match,
    searchAmount,
    sort,
    order,
    paymentSource,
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
    nature: form.get("nature"),
    payment_source: form.get("payment_source"),
    counter_account_code: form.get("counter_account_code"),
    reimbursement_date: form.get("reimbursement_date"),
    invoice_number: form.get("invoice_number"),
    vendor_name: form.get("vendor_name"),
    description: form.get("description"),
    extraction_status: form.get("extraction_status") || "manual",
  });

  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "資料無效。");
  }

  const documentDate = parseIsoDate(parsed.data.document_date ?? "");
  if (!documentDate.ok) return jsonError("發票日期須為 YYYY-MM-DD。");
  const reimbursementDate = parseIsoDate(parsed.data.reimbursement_date ?? "");
  if (!reimbursementDate.ok) return jsonError("已報銷日期須為 YYYY-MM-DD。");
  const manualClaimDay = parseIsoDate(String(form.get("claim_day") ?? ""));
  if (!manualClaimDay.ok) return jsonError("報銷日須為 YYYY-MM-DD。");
  const nature = acceptSubmittedNature({
    submitted: parsed.data.nature,
    allowed: listNatures(),
  });
  if (!nature.ok) return jsonError(nature.error);
  const payment = resolvePayment({
    source: parsed.data.payment_source,
    code: parsed.data.counter_account_code,
  });
  if (!payment.ok) return jsonError(payment.error);

  if (!getCompany(parsed.data.company_id)) {
    return jsonError("找不到所選公司。", 404);
  }

  let fileMeta: {
    relativePath: string;
    fileName: string;
    mimeType: string;
  } | null = null;
  let imageBytes: Buffer | null = null;

  if (file instanceof File && file.size > 0) {
    try {
      const saved = await saveUpload(file);
      fileMeta = {
        relativePath: saved.relativePath,
        fileName: saved.fileName,
        mimeType: saved.mimeType,
      };
      imageBytes = fs.readFileSync(saved.absolutePath);
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : "上傳失敗。");
    }
  } else {
    const existingPath = String(form.get("file_path") || "").trim();
    const existingName = String(form.get("file_name") || "").trim();
    const existingMime = String(form.get("mime_type") || "").trim();
    if (existingPath) {
      const absolute = resolveUploadPath(existingPath);
      if (!absolute) {
        return jsonError("找不到已上傳的檔案。", 404);
      }
      fileMeta = {
        relativePath: existingPath,
        fileName: existingName || existingPath,
        mimeType: existingMime || "application/octet-stream",
      };
      imageBytes = fs.readFileSync(absolute);
    }
  }

  const manualCleared = form.get("claim_day_cleared") === "1";
  let exifClaimDay: string | null = null;
  if (!manualClaimDay.value && !manualCleared && imageBytes) {
    exifClaimDay = await readClaimDayFromImage(imageBytes);
  }
  const claimDay = resolveClaimDay({
    manualClaimDay: manualClaimDay.value,
    manualCleared,
    exifClaimDay,
  });

  const entry = createEntry({
    ...parsed.data,
    document_date: documentDate.value,
    reimbursement_date: reimbursementDate.value,
    nature: nature.nature,
    payment_source: payment.payment_source,
    counter_account_code: payment.counter_account_code,
    claim_day: claimDay,
    file_path: fileMeta?.relativePath ?? null,
    file_name: fileMeta?.fileName ?? null,
    mime_type: fileMeta?.mimeType ?? null,
  });

  enqueueEntryBackup(entry);
  return NextResponse.json({ entry }, { status: 201 });
}

function readFilterDate(
  value: string | null,
  label: string,
): { ok: true; value?: string } | { ok: false; error: string } {
  if (!value) return { ok: true, value: undefined };
  const parsed = parseIsoDate(value);
  if (!parsed.ok || !parsed.value) return { ok: false, error: `${label}須為 YYYY-MM-DD。` };
  return { ok: true, value: parsed.value };
}
