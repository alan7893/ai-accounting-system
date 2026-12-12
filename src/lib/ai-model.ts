// Which AI model reads receipts and bank statements. Picked in 設定 (app_settings "ai_model");
// each choice takes its key from the server's .env.local, never from the database.

export type AiModelId = "deepseek" | "gemini-flash-lite" | "gemini-flash";

type Env = Record<string, string | undefined>;

type AiModelDef = {
  id: AiModelId;
  label: string;
  keyEnv: string;
  baseUrl: (env: Env) => string;
  model: (env: Env) => string;
};

const GEMINI_OPENAI_BASE = "https://generativelanguage.googleapis.com/v1beta/openai/";

export const AI_MODELS: AiModelDef[] = [
  {
    id: "deepseek",
    label: "DeepSeek",
    keyEnv: "DEEPSEEK_API_KEY",
    baseUrl: (env) => env.DEEPSEEK_BASE_URL?.trim() || "https://api.deepseek.com",
    model: (env) => env.DEEPSEEK_VISION_MODEL?.trim() || "deepseek-flash",
  },
  {
    id: "gemini-flash-lite",
    label: "Gemini Flash-Lite",
    keyEnv: "GEMINI_API_KEY",
    baseUrl: () => GEMINI_OPENAI_BASE,
    model: (env) => env.GEMINI_FLASH_LITE_MODEL?.trim() || "gemini-3.5-flash-lite",
  },
  {
    id: "gemini-flash",
    label: "Gemini Flash",
    keyEnv: "GEMINI_API_KEY",
    baseUrl: () => GEMINI_OPENAI_BASE,
    model: (env) => env.GEMINI_FLASH_MODEL?.trim() || "gemini-3.6-flash",
  },
];

export type AiConfig = {
  /** null = the server default from OPENAI_* (no choice saved). */
  id: AiModelId | null;
  label: string;
  apiKey: string;
  baseURL: string | undefined;
  model: string;
};

export function isAiModelId(value: unknown): value is AiModelId {
  return AI_MODELS.some((m) => m.id === value);
}

/**
 * The settings to call the model with, or an error message when the picked model has no key.
 * No saved choice: OPENAI_API_KEY / OPENAI_BASE_URL / OPENAI_VISION_MODEL, as before.
 */
export function resolveAiConfig(
  choice: string | null,
  env: Env,
): { ok: true; config: AiConfig } | { ok: false; reason: string } {
  const def = AI_MODELS.find((m) => m.id === choice);
  if (def) {
    const apiKey = env[def.keyEnv]?.trim();
    if (!apiKey) {
      return { ok: false, reason: `已揀 ${def.label}，但伺服器未設定 ${def.keyEnv}。` };
    }
    return {
      ok: true,
      config: { id: def.id, label: def.label, apiKey, baseURL: def.baseUrl(env), model: def.model(env) },
    };
  }
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, reason: "未設定 OPENAI_API_KEY，自動辨識停用。可手動輸入後儲存。" };
  }
  const model = env.OPENAI_VISION_MODEL?.trim() || "gpt-4o-mini";
  const baseURL = env.OPENAI_BASE_URL?.trim() || undefined;
  const same = AI_MODELS.find((m) => m.model(env) === model && m.baseUrl(env) === baseURL);
  return {
    ok: true,
    config: { id: same?.id ?? null, label: same?.label ?? model, apiKey, baseURL, model },
  };
}

/** Options for the settings menu: which ones have a key on this server. */
export function aiModelOptions(env: Env): { id: AiModelId; label: string; model: string; available: boolean }[] {
  return AI_MODELS.map((m) => ({
    id: m.id,
    label: m.label,
    model: m.model(env),
    available: Boolean(env[m.keyEnv]?.trim()),
  }));
}
