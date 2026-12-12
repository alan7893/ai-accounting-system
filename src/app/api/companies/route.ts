import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { createCompany, listCompanies } from "@/lib/db";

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

export async function GET() {
  const denied = await requireApiAuth();
  if (denied) return denied;
  return NextResponse.json({ companies: listCompanies() });
}

export async function POST(request: Request) {
  const denied = await requireApiAuth();
  if (denied) return denied;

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
    const company = createCompany(parsed.data);
    return NextResponse.json({ company }, { status: 201 });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "儲存失敗。");
  }
}
