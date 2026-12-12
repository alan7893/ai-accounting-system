import { NextResponse } from "next/server";
import { jsonError, requireApiAuth } from "@/lib/api";
import { extractFromDocument, getExtractionStatus } from "@/lib/extract";
import { saveUpload } from "@/lib/storage";

export async function GET() {
  const denied = await requireApiAuth();
  if (denied) return denied;
  return NextResponse.json(getExtractionStatus());
}

export async function POST(request: Request) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  const status = getExtractionStatus();
  if (!status.available) {
    return NextResponse.json(
      {
        error: status.reason,
        available: false,
      },
      { status: 503 },
    );
  }

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return jsonError("請上傳收據或發票檔案。");
  }

  let saved;
  try {
    saved = await saveUpload(file);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "上傳失敗。");
  }

  try {
    const extraction = await extractFromDocument({
      absolutePath: saved.absolutePath,
      mimeType: saved.mimeType,
      fileName: saved.fileName,
      companyId: Number(form.get("company_id")) || null,
    });
    return NextResponse.json({
      available: true,
      file: {
        path: saved.relativePath,
        name: saved.fileName,
        mimeType: saved.mimeType,
      },
      extraction,
    });
  } catch (error) {
    return NextResponse.json(
      {
        available: true,
        file: {
          path: saved.relativePath,
          name: saved.fileName,
          mimeType: saved.mimeType,
        },
        error: error instanceof Error ? error.message : "辨識失敗。",
      },
      { status: 422 },
    );
  }
}
