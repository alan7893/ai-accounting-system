import { NextResponse } from "next/server";
import { jsonError, requireApiAuth } from "@/lib/api";
import { createBankStatement, listBankStatements } from "@/lib/bank-statements";
import { readUploadedFile } from "@/lib/document-api";

export async function GET(request: Request) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const companyId = Number(new URL(request.url).searchParams.get("companyId")) || undefined;
  return NextResponse.json({ statements: listBankStatements(companyId) });
}

export async function POST(request: Request) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const form = await request.formData();
  const companyId = Number(form.get("company_id"));
  if (!Number.isInteger(companyId) || companyId <= 0) return jsonError("請先選擇公司。");
  const uploaded = await readUploadedFile(form);
  if (uploaded.error) return jsonError(uploaded.error);
  if (!uploaded.fileMeta) return jsonError("請選擇月結單檔案。");
  try {
    const statement = createBankStatement({
      company_id: companyId,
      account_code: String(form.get("account_code") || "") || null,
      period: String(form.get("period") || "") || null,
      file_path: uploaded.fileMeta.relativePath,
      file_name: uploaded.fileMeta.fileName,
      mime_type: uploaded.fileMeta.mimeType,
    });
    return NextResponse.json({ statement }, { status: 201 });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "上載失敗。");
  }
}
