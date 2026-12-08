import { NextResponse } from "next/server";
import { jsonError, requireApiAuth } from "@/lib/api";
import { readClaimDayFromImage } from "@/lib/exif-date";

export async function POST(request: Request) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("multipart/form-data")) {
    return jsonError("請使用 multipart/form-data 上傳。");
  }

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return jsonError("請上傳收據或發票檔案。");
  }

  const claim_day = await readClaimDayFromImage(Buffer.from(await file.arrayBuffer()));
  return NextResponse.json({ claim_day });
}
