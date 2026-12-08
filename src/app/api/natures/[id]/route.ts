import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { deleteNature, updateNature } from "@/lib/db";

const natureSchema = z.object({
  account_code: z.string().trim().min(1, "請輸入科目編號。").max(32, "科目編號不可超過 32 字。"),
  label: z.string().trim().min(1, "請輸入性質。").max(100, "性質不可超過 100 字。"),
});

type Params = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的性質 ID。");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("無效的 JSON。");
  }

  const parsed = natureSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "資料無效。");
  }

  const result = updateNature(id, parsed.data);
  if (!result.ok) return jsonError(result.reason, result.reason === "找不到此性質。" ? 404 : 400);
  return NextResponse.json({ nature: result.nature });
}

export async function DELETE(_request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的性質 ID。");
  const result = deleteNature(id);
  if (!result.ok) {
    return jsonError(result.reason, result.reason === "找不到此性質。" ? 404 : 400);
  }
  return NextResponse.json({ ok: true });
}
