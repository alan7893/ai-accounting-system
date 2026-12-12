import assert from "node:assert/strict";
import test from "node:test";
import { aiModelOptions, isAiModelId, resolveAiConfig } from "./ai-model";

const env = {
  DEEPSEEK_API_KEY: "ds-key",
  DEEPSEEK_BASE_URL: "https://api.deepseek.com",
  DEEPSEEK_VISION_MODEL: "deepseek-flash",
  GEMINI_API_KEY: "g-key",
  OPENAI_API_KEY: "g-key",
  OPENAI_BASE_URL: "https://generativelanguage.googleapis.com/v1beta/openai/",
  OPENAI_VISION_MODEL: "gemini-3.5-flash-lite",
};

test("a saved choice uses that provider's own key, base URL and model", () => {
  const ds = resolveAiConfig("deepseek", env);
  assert.ok(ds.ok);
  assert.deepEqual(
    { key: ds.config.apiKey, base: ds.config.baseURL, model: ds.config.model },
    { key: "ds-key", base: "https://api.deepseek.com", model: "deepseek-flash" },
  );
  const flash = resolveAiConfig("gemini-flash", env);
  assert.ok(flash.ok);
  assert.equal(flash.config.apiKey, "g-key");
  assert.equal(flash.config.model, "gemini-3.6-flash");
  assert.match(flash.config.baseURL ?? "", /generativelanguage/);
});

test("no saved choice falls back to OPENAI_* and names the matching option", () => {
  const r = resolveAiConfig(null, env);
  assert.ok(r.ok);
  assert.equal(r.config.id, "gemini-flash-lite");
  assert.equal(r.config.model, "gemini-3.5-flash-lite");
  const other = resolveAiConfig(null, { OPENAI_API_KEY: "k", OPENAI_VISION_MODEL: "gpt-4o-mini" });
  assert.ok(other.ok);
  assert.equal(other.config.id, null);
  assert.equal(other.config.baseURL, undefined);
});

test("a picked model with no key is unavailable, with the missing variable named", () => {
  const r = resolveAiConfig("gemini-flash", { DEEPSEEK_API_KEY: "x" });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.reason, /GEMINI_API_KEY/);
  assert.equal(resolveAiConfig(null, {}).ok, false);
});

test("options say which models have a key; ids are checked", () => {
  const options = aiModelOptions({ GEMINI_API_KEY: "g" });
  assert.deepEqual(
    options.map((o) => [o.id, o.available]),
    [
      ["deepseek", false],
      ["gemini-flash-lite", true],
      ["gemini-flash", true],
    ],
  );
  assert.ok(isAiModelId("gemini-flash"));
  assert.ok(!isAiModelId("gpt"));
});
