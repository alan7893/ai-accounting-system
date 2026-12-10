import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { bookBankLine, listBankLines, setBankLineStatus } from "@/lib/bank-statements";
import { getDb } from "@/lib/db";
import { enqueueLedgerBackup } from "@/lib/google-backup";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("book"), nature: z.string().trim().min(1, "請揀科目。"), vendor_name: z.string().optional() }),
  z.object({ action: z.literal("ignore") }),
  z.object({ action: z.literal("reopen") }),
]);

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("找不到此交易。", 404);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("無效的 JSON。");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message || "資料無效。");
  try {
    if (parsed.data.action === "book") {
      const claim = bookBankLine(id, parsed.data);
      enqueueLedgerBackup({ kind: "boss", record: claim });
    } else {
      setBankLineStatus(id, parsed.data.action);
    }
    return NextResponse.json({ lines: listBankLines(lineStatement(id)) });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "操作失敗。");
  }
}

function lineStatement(lineId: number): number {
  const row = getDb().prepare(`SELECT statement_id FROM bank_statement_lines WHERE id = ?`).get(lineId) as
    | { statement_id: number }
    | undefined;
  return row?.statement_id ?? 0;
}
