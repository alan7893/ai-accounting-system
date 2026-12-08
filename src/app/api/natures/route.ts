import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { createNature, listNatures } from "@/lib/db";

const natureSchema = z.object({
  account_code: z.string().trim().min(1, "請輸入科目編號。").max(32, "科目編號不可超過 32 字。"),
  label: z.string().trim().min(1, "請輸入性質。").max(100, "性質不可超過 100 字。"),
});

export async function GET() {
  const denied = await requireApiAuth();
  if (denied) return denied;
  return NextResponse.json({ natures: listNatures() });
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

  const parsed = natureSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "資料無效。");
  }

  const result = createNature(parsed.data);
  if (!result.ok) return jsonError(result.reason);
  return NextResponse.json({ nature: result.nature }, { status: 201 });
}
