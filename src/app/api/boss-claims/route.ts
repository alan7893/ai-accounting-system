import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { createBossClaim, listBossClaims, consumeLooseFile } from "@/lib/claims-db";
import { getCompany } from "@/lib/db";
import {
  readFilterDate,
  readHasWarrantyFlag,
  readHasWarrantyParam,
  readNature,
  readOptionalDate,
  readPaidStatusParam,
  readUploadedFile,
} from "@/lib/document-api";
import { enqueueLedgerBackup } from "@/lib/google-backup";
import { DEFAULT_BOSS_NAME } from "@/lib/payment";
import type { BossLedgerKind } from "@/lib/types";

const schema = z.object({
  boss_name: z.string().trim().optional().nullable(),
  company_id: z.coerce.number().int().positive(),
  amount: z.coerce.number().finite(),
  currency: z.string().trim().min(1).default("HKD"),
  document_date: z.string().trim().optional().nullable(),
  nature: z.string().trim().max(100, "性質請少於 100 字。").optional().nullable(),
  counter_account_code: z.string().trim().max(32).optional().nullable(),
  paid_at: z.string().trim().optional().nullable(),
  invoice_number: z.string().trim().optional().nullable(),
  vendor_name: z.string().trim().optional().nullable(),
  description: z.string().trim().optional().nullable(),
  extraction_status: z.enum(["manual", "extracted", "unavailable"]).optional(),
  ledger_kind: z.enum(["reimbursement", "director_ca", "debit_card"]).optional(),
  ca_side: z.enum(["cr", "dr"]).optional(),
});

export async function GET(request: Request) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  const url = new URL(request.url);
  const dateFrom = readFilterDate(url.searchParams.get("dateFrom"), "發票日期");
  if (!dateFrom.ok) return jsonError(dateFrom.error);
  const dateTo = readFilterDate(url.searchParams.get("dateTo"), "發票日期");
  if (!dateTo.ok) return jsonError(dateTo.error);
  const paidStatus = readPaidStatusParam(url.searchParams.get("paidStatus"));
  if (!paidStatus.ok) return jsonError(paidStatus.error);

  let sort: "document_date" | "paid_at" | undefined;
  const sortParam = url.searchParams.get("sort");
  if (sortParam) {
    if (sortParam !== "document_date" && sortParam !== "paid_at") {
      return jsonError("排序方式無效。");
    }
    sort = sortParam;
  }
  let order: "asc" | "desc" | undefined;
  const orderParam = url.searchParams.get("order");
  if (orderParam) {
    if (orderParam !== "asc" && orderParam !== "desc") return jsonError("排序方向無效。");
    order = orderParam;
  }

  const companyId = url.searchParams.get("companyId");
  const amountMin = url.searchParams.get("amountMin");
  const amountMax = url.searchParams.get("amountMax");
  const ledgerParam = url.searchParams.get("ledgerKind");
  let ledgerKind: BossLedgerKind | undefined;
  if (ledgerParam) {
    if (ledgerParam !== "reimbursement" && ledgerParam !== "director_ca" && ledgerParam !== "debit_card") {
      return jsonError("ledgerKind 無效。");
    }
    ledgerKind = ledgerParam;
  }
  const hasWarranty = readHasWarrantyParam(url.searchParams.get("hasWarranty"));
  if (!hasWarranty.ok) return jsonError(hasWarranty.error);

  const claims = listBossClaims({
    companyId: companyId ? Number(companyId) : undefined,
    dateFrom: dateFrom.value,
    dateTo: dateTo.value,
    amountMin: amountMin ? Number(amountMin) : undefined,
    amountMax: amountMax ? Number(amountMax) : undefined,
    q: url.searchParams.get("q") || undefined,
    paidStatus: paidStatus.value,
    sort,
    order,
    ledgerKind,
    hasWarranty: hasWarranty.value,
  });
  return NextResponse.json({ claims });
}

export async function POST(request: Request) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("multipart/form-data")) {
    return jsonError("請使用 multipart/form-data 上傳。");
  }

  const form = await request.formData();
  const parsed = schema.safeParse({
    boss_name: form.get("boss_name"),
    company_id: form.get("company_id"),
    amount: form.get("amount"),
    currency: form.get("currency") || "HKD",
    document_date: form.get("document_date"),
    nature: form.get("nature"),
    counter_account_code: form.get("counter_account_code"),
    paid_at: form.get("paid_at"),
    invoice_number: form.get("invoice_number"),
    vendor_name: form.get("vendor_name"),
    description: form.get("description"),
    extraction_status: form.get("extraction_status") || "manual",
    ledger_kind: form.get("ledger_kind") || "reimbursement",
    ca_side: form.get("ca_side") || undefined,
  });
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "資料無效。");
  }

  const documentDate = readOptionalDate(parsed.data.document_date, "發票日期");
  if (!documentDate.ok) return jsonError(documentDate.error);
  const paidAt = readOptionalDate(parsed.data.paid_at, "已付日期");
  if (!paidAt.ok) return jsonError(paidAt.error);
  const nature = readNature(parsed.data.nature, undefined, parsed.data.company_id);
  if (!nature.ok) return jsonError(nature.error);
  if (!getCompany(parsed.data.company_id)) return jsonError("找不到所選公司。", 404);

  const uploaded = await readUploadedFile(form);
  if (uploaded.error) return jsonError(uploaded.error, uploaded.error.includes("找不到") ? 404 : 400);

  const ledger_kind = parsed.data.ledger_kind || "reimbursement";
  // 銀行支出 has no person behind it; the bank statement is the record.
  const boss_name =
    parsed.data.boss_name?.trim() || (ledger_kind === "debit_card" ? "銀行" : DEFAULT_BOSS_NAME);
  if (!boss_name) return jsonError("請輸入老闆姓名。");
  const counter_account_code = parsed.data.counter_account_code || null;
  const hasFile = Boolean(uploaded.fileMeta?.relativePath);
  const has_warranty = hasFile ? readHasWarrantyFlag(form.get("has_warranty")) : false;

  try {
    const claim = createBossClaim({
      ...parsed.data,
      boss_name,
      ledger_kind,
      counter_account_code,
      document_date: documentDate.value,
      paid_at: paidAt.value,
      nature: nature.nature,
      has_warranty,
      file_path: uploaded.fileMeta?.relativePath ?? null,
      file_name: uploaded.fileMeta?.fileName ?? null,
      mime_type: uploaded.fileMeta?.mimeType ?? null,
      extraction_status: hasFile ? parsed.data.extraction_status || "manual" : "manual",
    });
    const looseId = Number(form.get("claim_file_id"));
    if (Number.isInteger(looseId) && looseId > 0 && uploaded.fileMeta) {
      consumeLooseFile(looseId, uploaded.fileMeta.relativePath);
    }
    enqueueLedgerBackup({ kind: "boss", record: claim });
    return NextResponse.json({ claim }, { status: 201 });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "儲存失敗。");
  }
}
