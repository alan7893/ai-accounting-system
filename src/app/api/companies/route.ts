import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { createCompany, listCompanies } from "@/lib/db";

const companySchema = z.object({
  name: z.string().trim().min(1, "請輸入公司名稱"),
  br_number: z.string().trim().optional().nullable(),
  tax_id: z.string().trim().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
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

  const company = createCompany(parsed.data);
  return NextResponse.json({ company }, { status: 201 });
}
