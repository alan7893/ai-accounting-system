import fs from "node:fs";
import OpenAI from "openai";
import { listCompanies } from "@/lib/db";
import type { ExtractionResult } from "@/lib/types";

export function isExtractionConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

export function getExtractionStatus(): {
  available: boolean;
  model: string | null;
  reason?: string;
} {
  if (!isExtractionConfigured()) {
    return {
      available: false,
      model: null,
      reason: "未設定 OPENAI_API_KEY，自動辨識停用。可手動輸入後儲存。",
    };
  }
  return {
    available: true,
    model: process.env.OPENAI_VISION_MODEL?.trim() || "gpt-4o-mini",
  };
}

export async function extractFromDocument(params: {
  absolutePath: string;
  mimeType: string;
  fileName: string;
}): Promise<ExtractionResult> {
  if (!isExtractionConfigured()) {
    throw new Error("自動辨識不可用：未設定 OPENAI_API_KEY。");
  }

  if (!params.mimeType.startsWith("image/")) {
    throw new Error(
      "此 MVP 的自動辨識目前支援圖片（JPEG／PNG／WebP／HEIC）。PDF 請手動輸入欄位；檔案仍可一併儲存。",
    );
  }

  const companies = listCompanies();
  const companyList = companies
    .map(
      (c) =>
        `- id=${c.id}; name=${c.name}; br=${c.br_number || ""}; tax=${c.tax_id || ""}`,
    )
    .join("\n");

  const buffer = fs.readFileSync(params.absolutePath);
  const base64 = buffer.toString("base64");
  const model = process.env.OPENAI_VISION_MODEL?.trim() || "gpt-4o-mini";
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

  // 性質 and 報銷日 stay manual. Do not ask the model to classify a receipt or invent a capture date.
  const prompt = `你是香港私人帳簿助手。請從收據／發票影像擷取欄位，並以 JSON 回傳（不要 markdown）。
欄位：
- company_name: 文件所屬公司名稱（買家／本公司），若無法判斷則 null
- matched_company_id: 若能對應下列公司清單中的一間，填其 id，否則 null
- amount: 應付／總金額數字（不含貨幣符號），無法判斷則 null
- currency: 貨幣代碼，如 HKD、USD、CNY；無法判斷則 null
- document_date: 文件日期，格式 YYYY-MM-DD；無法判斷則 null
- invoice_number: 發票／收據號碼；無法判斷則 null
- vendor_name: 供應商／商戶名稱；無法判斷則 null
- description: 簡短說明（商品或服務摘要）；無法判斷則 null
- raw_summary: 一兩句繁體中文摘要

已知公司清單：
${companyList || "(尚無公司)"}

檔名：${params.fileName}
只回傳 JSON 物件。`;

  const completion = await client.chat.completions.create({
    model,
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          {
            type: "image_url",
            image_url: {
              url: `data:${params.mimeType};base64,${base64}`,
            },
          },
        ],
      },
    ],
  });

  const text = completion.choices[0]?.message?.content || "{}";
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error("模型回傳無法解析為 JSON。");
  }

  const matchedId = toNullableNumber(parsed.matched_company_id);
  const knownIds = new Set(companies.map((c) => c.id));

  return {
    company_name: toNullableString(parsed.company_name),
    amount: toNullableNumber(parsed.amount),
    currency: toNullableString(parsed.currency)?.toUpperCase() || null,
    document_date: toNullableString(parsed.document_date),
    invoice_number: toNullableString(parsed.invoice_number),
    vendor_name: toNullableString(parsed.vendor_name),
    description: toNullableString(parsed.description),
    matched_company_id:
      matchedId !== null && knownIds.has(matchedId) ? matchedId : null,
    raw_summary: toNullableString(parsed.raw_summary),
  };
}

function toNullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s.length ? s : null;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n =
    typeof value === "number" ? value : Number(String(value).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}
