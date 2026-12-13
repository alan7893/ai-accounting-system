import { NextResponse } from "next/server";
import { jsonError, requireApiAuth } from "@/lib/api";
import { getBankStatement, readBankStatement } from "@/lib/bank-statements";

export const maxDuration = 120;

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("找不到此月結單。", 404);
  try {
    const lines = await readBankStatement(id);
    return NextResponse.json({ statement: getBankStatement(id), lines });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "讀取失敗。", 502);
  }
}
