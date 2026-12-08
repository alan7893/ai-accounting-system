import fs from "node:fs";
import { NextResponse } from "next/server";
import { jsonError, requireApiAuth } from "@/lib/api";
import { resolveUploadPath } from "@/lib/storage";

type Params = { params: Promise<{ name: string }> };

export async function GET(_request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  const name = (await params).name;
  const absolute = resolveUploadPath(name);
  if (!absolute) return jsonError("找不到檔案。", 404);

  const data = fs.readFileSync(absolute);
  const ext = name.split(".").pop()?.toLowerCase();
  const type =
    ext === "png"
      ? "image/png"
      : ext === "webp"
        ? "image/webp"
        : ext === "pdf"
          ? "application/pdf"
          : ext === "heic" || ext === "heif"
            ? "image/heic"
            : "image/jpeg";

  return new NextResponse(data, {
    headers: {
      "Content-Type": type,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
