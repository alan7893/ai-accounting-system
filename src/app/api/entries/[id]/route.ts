import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { deleteEntry, getCompany, getEntry, updateEntry } from "@/lib/db";
import { deleteUpload } from "@/lib/storage";

const entrySchema = z.object({
  company_id: z.coerce.number().int().positive(),
  amount: z.coerce.number().finite(),
  currency: z.string().trim().min(1).default("HKD"),
  document_date: z.string().trim().optional().nullable(),
  invoice_number: z.string().trim().optional().nullable(),
  vendor_name: z.string().trim().optional().nullable(),
  description: z.string().trim().optional().nullable(),
});

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的記錄 ID。");
  const entry = getEntry(id);
  if (!entry) return jsonError("找不到此記錄。", 404);
  return NextResponse.json({ entry });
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

  const parsed = entrySchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "資料無效。");
  }
  if (!getCompany(parsed.data.company_id)) {
    return jsonError("找不到所選公司。", 404);
  }

  const entry = updateEntry(id, parsed.data);
  if (!entry) return jsonError("找不到此記錄。", 404);
  return NextResponse.json({ entry });
}

export async function DELETE(_request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的記錄 ID。");
  const existing = deleteEntry(id);
  if (!existing) return jsonError("找不到此記錄。", 404);
  deleteUpload(existing.file_path);
  return NextResponse.json({ ok: true });
}
