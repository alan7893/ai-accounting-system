import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { AI_MODELS, type AiModelId } from "@/lib/ai-model";
import { getAiModelChoice, getAutoExtract, setSetting } from "@/lib/db";

const schema = z
  .object({
    auto_extract: z.boolean().optional(),
    ai_model: z.enum(AI_MODELS.map((m) => m.id) as [AiModelId, ...AiModelId[]]).optional(),
  })
  .refine((v) => v.auto_extract !== undefined || v.ai_model !== undefined);

function current() {
  return { auto_extract: getAutoExtract(), ai_model: getAiModelChoice() };
}

export async function GET() {
  const denied = await requireApiAuth();
  if (denied) return denied;
  return NextResponse.json(current());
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
  if (parsed.data.auto_extract !== undefined) {
    setSetting("auto_extract", parsed.data.auto_extract ? "1" : "0");
  }
  if (parsed.data.ai_model !== undefined) setSetting("ai_model", parsed.data.ai_model);
  return NextResponse.json(current());
}
