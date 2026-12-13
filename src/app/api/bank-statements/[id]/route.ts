import { NextResponse } from "next/server";
import { jsonError, requireApiAuth } from "@/lib/api";
import { deleteBankStatement, getBankStatement, listBankLines } from "@/lib/bank-statements";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  const statement = Number.isInteger(id) ? getBankStatement(id) : undefined;
  if (!statement) return jsonError("找不到此月結單。", 404);
  return NextResponse.json({ statement, lines: listBankLines(id) });
}

export async function DELETE(_request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || !deleteBankStatement(id)) return jsonError("找不到此月結單。", 404);
  return NextResponse.json({ ok: true });
}
