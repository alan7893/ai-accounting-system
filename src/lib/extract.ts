import fs from "node:fs";
import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import OpenAI from "openai";
import { resolveAiConfig, type AiConfig } from "@/lib/ai-model";
import { getAiModelChoice, listCompanies, listNatures } from "@/lib/db";
import { formatNature, resolveExtractedNature, type NatureChoice } from "@/lib/nature";
import type { ExtractionResult } from "@/lib/types";

type PromptCompany = {
  id: number;
  name: string;
  br_number?: string | null;
  tax_id?: string | null;
};

/** The model picked in 設定, with its key from .env.local. */
export function currentAiConfig(): AiConfig | null {
  const resolved = resolveAiConfig(getAiModelChoice(), process.env);
  return resolved.ok ? resolved.config : null;
}

/** An OpenAI-compatible client for the picked model (DeepSeek and Gemini both speak this API). */
export function aiClient(config: AiConfig): OpenAI {
  return new OpenAI({ apiKey: config.apiKey, baseURL: config.baseURL });
}

export function isExtractionConfigured(): boolean {
  return currentAiConfig() !== null;
}

export function getExtractionStatus(): {
  available: boolean;
  model: string | null;
  reason?: string;
} {
  const resolved = resolveAiConfig(getAiModelChoice(), process.env);
  if (!resolved.ok) {
    return { available: false, model: null, reason: resolved.reason };
  }
  return { available: true, model: resolved.config.model };
}

export async function extractFromDocument(params: {
  absolutePath: string;
  mimeType: string;
  fileName: string;
  /** The company picked on the form, if any. Its own account codes are used. */
  companyId?: number | null;
}): Promise<ExtractionResult> {
  const ai = currentAiConfig();
  if (!ai) {
    throw new Error(`自動辨識不可用：${getExtractionStatus().reason ?? "未設定 AI 模型。"}`);
  }

  const isPdf = params.mimeType === "application/pdf" || /\.pdf$/i.test(params.fileName);
  if (!params.mimeType.startsWith("image/") && !isPdf) {
    throw new Error("自動辨識支援圖片及 PDF。");
  }

  const companies = listCompanies();
  const allNatures = listNatures().map((nature) => ({
    company_id: nature.company_id,
    account_code: nature.account_code,
    label: nature.label,
  }));
  // Each company has its own codes. With a company picked, only its list goes to the model;
  // otherwise the model sees every company's list and the answer is checked again below
  // against the company it matched.
  const picked = params.companyId ?? null;
  const natures =
    picked == null
      ? allNatures.filter(
          (n, i) => allNatures.findIndex((m) => formatNature(m) === formatNature(n)) === i,
        )
      : allNatures.filter((n) => n.company_id === picked);
  // PDF: the first page as a picture, so scans read the same way as photos.
  const buffer = isPdf ? await pdfFirstPageJpeg(params.absolutePath) : fs.readFileSync(params.absolutePath);
  const imageMime = isPdf ? "image/jpeg" : params.mimeType;
  const base64 = buffer.toString("base64");
  const model = ai.model;
  const client = aiClient(ai);
  const prompt = buildExtractionPrompt({
    companies,
    natures,
    fileName: params.fileName,
  });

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
              url: `data:${imageMime};base64,${base64}`,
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

  return mapExtractionPayload(parsed, companies, natures, {
    allNatures,
    pickedCompanyId: picked,
  });
}

export function buildExtractionPrompt(input: {
  companies: PromptCompany[];
  natures: Array<string | NatureChoice>;
  fileName: string;
}): string {
  const companyList = input.companies
    .map(
      (company) =>
        `- id=${company.id}; name=${company.name}; br=${company.br_number || ""}; tax=${company.tax_id || ""}`,
    )
    .join("\n");
  const natureList = input.natures.length
    ? input.natures.map((nature) => `- ${promptNature(nature)}`).join("\n")
    : "(尚無性質。nature 必須為 null，不可自創名稱。)";

  return `你是香港私人帳簿助手。請從收據／發票影像擷取欄位，並以 JSON 回傳（不要 markdown）。
欄位：
- company_name: 文件所屬公司名稱（買家／本公司），若無法判斷則 null
- matched_company_id: 若能對應下列公司清單中的一間，填其 id，否則 null
- amount: 應付／總金額數字（不含貨幣符號），無法判斷則 null
- currency: 貨幣代碼，如 HKD、USD、CNY；無法判斷則 null
- document_date: 文件上印的發票日期，格式 YYYY-MM-DD；無法判斷則 null。這不是拍照日期。
- invoice_number: 發票／收據號碼；無法判斷則 null
- vendor_name: 供應商／商戶名稱；無法判斷則 null
- description: 簡短說明（商品或服務摘要）；無法判斷則 null
- nature: 性質。只能填「已知性質清單」中的「科目編號 名稱」、科目編號，或名稱；沒有合理對應則 null。不可自創名稱或科目編號，也不可改寫成清單以外的字。
- nature_suggestion: 若 nature 為 null，填一個簡短繁體中文分類建議，供使用者考慮加入清單；否則 null。這只是建議，不是性質。
- raw_summary: 一兩句繁體中文摘要

不要填寫報銷日（拍照日期）或報銷日期。

已知公司清單：
${companyList || "(尚無公司)"}

已知性質清單（只能從中選擇）：
${natureList}

檔名：${input.fileName}
只回傳 JSON 物件。`;
}

export function mapExtractionPayload(
  parsed: Record<string, unknown>,
  companies: Array<{ id: number }>,
  natures: Array<string | NatureChoice>,
  scope?: { allNatures: NatureChoice[]; pickedCompanyId: number | null },
): ExtractionResult {
  const matchedId = toNullableNumber(parsed.matched_company_id);
  const knownIds = new Set(companies.map((company) => company.id));
  const companyForNature =
    matchedId !== null && knownIds.has(matchedId) ? matchedId : (scope?.pickedCompanyId ?? null);
  const allowed =
    scope && companyForNature !== null
      ? scope.allNatures.filter((n) => n.company_id === companyForNature)
      : natures;
  const nature = resolveExtractedNature({
    rawNature: toNullableString(parsed.nature),
    rawSuggestion: toNullableString(parsed.nature_suggestion),
    allowed,
  });

  return {
    company_name: toNullableString(parsed.company_name),
    amount: toNullableNumber(parsed.amount),
    currency: toNullableString(parsed.currency)?.toUpperCase() || null,
    document_date: toNullableString(parsed.document_date),
    invoice_number: toNullableString(parsed.invoice_number),
    vendor_name: toNullableString(parsed.vendor_name),
    description: toNullableString(parsed.description),
    nature: nature.nature,
    nature_suggestion: nature.mismatch ? nature.suggestion : null,
    nature_mismatch: nature.mismatch,
    matched_company_id: matchedId !== null && knownIds.has(matchedId) ? matchedId : null,
    raw_summary: toNullableString(parsed.raw_summary),
  };
}

function promptNature(nature: string | NatureChoice): string {
  if (typeof nature === "string") return nature;
  return formatNature(nature);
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

const execFileAsync = promisify(execFile);

/** First page of a PDF as JPEG bytes (poppler pdftoppm). */
export async function pdfFirstPageJpeg(absolutePath: string): Promise<Buffer> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pdfpage-"));
  try {
    const stem = path.join(dir, "p");
    await execFileAsync("pdftoppm", ["-f", "1", "-l", "1", "-r", "150", "-jpeg", "-singlefile", absolutePath, stem]);
    return fs.readFileSync(`${stem}.jpg`);
  } catch {
    throw new Error("無法讀取此 PDF。");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
