import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { linkExtraFile } from "@/lib/claims-db";

const schema = z.object({ voucher: z.string().trim().max(20).nullable() });

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("找不到檔案。", 404);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("無效的 JSON。");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError("資料無效。");
  try {
    return NextResponse.json({ file: linkExtraFile(id, parsed.data.voucher) });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "操作失敗。");
  }
}
