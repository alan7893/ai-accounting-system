import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { parseIsoDate } from "@/lib/claim-day";
import { deleteCheque, getCheque, setChequePaidAt, updateCheque } from "@/lib/claims-db";
import { getCompany } from "@/lib/db";
import { readNature } from "@/lib/document-api";
import { enqueueLedgerBackup } from "@/lib/google-backup";

const updateSchema = z.object({
  writer_name: z.string().trim().min(1, "請輸入開票人姓名。").optional(),
  company_id: z.coerce.number().int().positive().optional(),
  amount: z.coerce.number().finite().optional(),
  currency: z.string().trim().min(1).optional(),
  document_date: z.string().trim().optional().nullable(),
  nature: z.string().trim().max(100, "性質請少於 100 字。").optional().nullable(),
  cheque_number: z.string().trim().optional().nullable(),
  cheque_date: z.string().trim().optional().nullable(),
  bank_account_code: z.string().trim().max(32).optional().nullable(),
  paid_at: z.string().trim().optional().nullable(),
  invoice_number: z.string().trim().optional().nullable(),
  vendor_name: z.string().trim().optional().nullable(),
  description: z.string().trim().optional().nullable(),
  has_warranty: z.boolean().optional(),
});

const paidSchema = z.object({
  paid_at: z.union([z.string(), z.null()]),
});

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的記錄 ID。");
  const claim = getCheque(id);
  if (!claim) return jsonError("找不到此記錄。", 404);
  return NextResponse.json({ claim });
}

export async function PUT(request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的記錄 ID。");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("無效的 JSON。");
  }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message || "資料無效。");

  const existing = getCheque(id);
  if (!existing) return jsonError("找不到此記錄。", 404);

  const documentDate = normalizeDate(parsed.data.document_date);
  if (!documentDate.ok) return jsonError("發票日期須為 YYYY-MM-DD。");
  const paidAt = normalizeDate(parsed.data.paid_at);
  if (!paidAt.ok) return jsonError("已付日期須為 YYYY-MM-DD。");
  const chequeDate = normalizeDate(parsed.data.cheque_date);
  if (!chequeDate.ok) return jsonError("支票日期須為 YYYY-MM-DD。");
  if (parsed.data.company_id !== undefined && !getCompany(parsed.data.company_id)) {
    return jsonError("找不到所選公司。", 404);
  }

  let nature = parsed.data.nature;
  if (nature !== undefined) {
    const decision = readNature(
      nature,
      existing.nature,
      parsed.data.company_id ?? existing.company_id,
    );
    if (!decision.ok) return jsonError(decision.error);
    nature = decision.nature;
  }

  try {
    const claim = updateCheque(id, {
      ...parsed.data,
      document_date: documentDate.value,
      paid_at: paidAt.value,
      cheque_date: chequeDate.value,
      nature,
    });
    if (!claim) return jsonError("找不到此記錄。", 404);
    enqueueLedgerBackup({ kind: "cheque", record: claim });
    return NextResponse.json({ claim });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "儲存失敗。");
  }
}

export async function PATCH(request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的記錄 ID。");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("無效的 JSON。");
  }
  const parsed = paidSchema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message || "已付日期無效。");
  const paidAt = parseIsoDate(parsed.data.paid_at ?? "");
  if (!paidAt.ok) return jsonError("已付日期須為 YYYY-MM-DD。");
  const claim = setChequePaidAt(id, paidAt.value);
  if (!claim) return jsonError("找不到此記錄。", 404);
  enqueueLedgerBackup({ kind: "cheque", record: claim });
  return NextResponse.json({ claim });
}

export async function DELETE(_request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的記錄 ID。");
  const existing = deleteCheque(id);
  if (!existing) return jsonError("找不到此記錄。", 404);
  return NextResponse.json({ ok: true });
}

function normalizeDate(
  value: string | null | undefined,
): { ok: true; value: string | null | undefined } | { ok: false } {
  if (value === undefined) return { ok: true, value: undefined };
  const parsed = parseIsoDate(value);
  if (!parsed.ok) return { ok: false };
  return { ok: true, value: parsed.value };
}
