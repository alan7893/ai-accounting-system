import { NextResponse } from "next/server";
import { jsonError, requireApiAuth } from "@/lib/api";
import { getEntry } from "@/lib/db";

type Params = { params: Promise<{ id: string }> };

const CLOSED =
  "舊單據入口已關閉。請改用員工 claim、老闆 claim 或支票。entries 僅供唯讀核對。";

export async function GET(_request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的記錄 ID。");
  const entry = getEntry(id);
  if (!entry) return jsonError("找不到此記錄。", 404);
  return NextResponse.json({ entry });
}

export async function PUT() {
  const denied = await requireApiAuth();
  if (denied) return denied;
  return jsonError(CLOSED, 410);
}

export async function PATCH() {
  const denied = await requireApiAuth();
  if (denied) return denied;
  return jsonError(CLOSED, 410);
}

export async function DELETE() {
  const denied = await requireApiAuth();
  if (denied) return denied;
  return jsonError(CLOSED, 410);
}
