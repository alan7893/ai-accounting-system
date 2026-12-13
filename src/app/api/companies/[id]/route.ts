import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { deleteCompany, getCompany, updateCompany } from "@/lib/db";

const companySchema = z.object({
  name: z.string().trim().min(1, "請輸入公司名稱"),
  br_number: z.string().trim().optional().nullable(),
  tax_id: z.string().trim().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
  voucher_prefix: z.string().trim().max(8).optional().nullable(),
  voucher_start: z.coerce.number().int().positive().optional().nullable(),
  sheet_id: z.string().trim().max(300).optional().nullable(),
  drive_folder_id: z.string().trim().max(300).optional().nullable(),
  debit_account_code: z.string().trim().max(32).optional().nullable(),
  year_end_month: z.coerce.number().int().min(1).max(12).optional().nullable(),
});

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的公司 ID。");
  const company = getCompany(id);
  if (!company) return jsonError("找不到此公司。", 404);
  return NextResponse.json({ company });
}

export async function PUT(request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的公司 ID。");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("無效的 JSON。");
  }

  const parsed = companySchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "資料無效。");
  }

  try {
    const company = updateCompany(id, parsed.data);
    if (!company) return jsonError("找不到此公司。", 404);
    return NextResponse.json({ company });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "儲存失敗。");
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的公司 ID。");
  const result = deleteCompany(id);
  if (!result.ok) return jsonError(result.reason, 400);
  return NextResponse.json({ ok: true });
}
