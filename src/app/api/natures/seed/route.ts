import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { seedDefaultNatures } from "@/lib/db";

const seedSchema = z.object({
  company_id: z.coerce.number({ message: "請先選擇公司。" }).int().positive("請先選擇公司。"),
});

/** Copies the default expense chart into one company's list. Existing codes and names stay. */
export async function POST(request: Request) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("無效的 JSON。");
  }
  const parsed = seedSchema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message || "資料無效。");

  const result = seedDefaultNatures(parsed.data.company_id);
  if (!result.ok) return jsonError(result.reason, 404);
  return NextResponse.json({ added: result.added });
}
