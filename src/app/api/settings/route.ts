import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { getAutoExtract, setSetting } from "@/lib/db";

const schema = z.object({ auto_extract: z.boolean() });

export async function GET() {
  const denied = await requireApiAuth();
  if (denied) return denied;
  return NextResponse.json({ auto_extract: getAutoExtract() });
}

export async function PUT(request: Request) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("無效的 JSON。");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError("資料無效。");
  setSetting("auto_extract", parsed.data.auto_extract ? "1" : "0");
  return NextResponse.json({ auto_extract: getAutoExtract() });
}
