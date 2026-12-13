"use client";

import { useState } from "react";
import type { AiModelId } from "@/lib/ai-model";

type Option = { id: AiModelId; label: string; model: string; available: boolean };

/** 設定: which AI model reads receipts and bank statements. */
export function AiModelSelect({
  options,
  initial,
  serverDefault,
}: {
  options: Option[];
  /** The model in use now, or null when it is the server default and matches no option. */
  initial: AiModelId | null;
  /** Model name of the server default, shown when no option matches it. */
  serverDefault: string | null;
}) {
  const [value, setValue] = useState<string>(initial ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  async function choose(next: string) {
    const previous = value;
    setValue(next);
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ai_model: next }),
      });
      if (!res.ok) throw new Error();
      setMessage({ text: "已儲存。", error: false });
    } catch {
      setValue(previous);
      setMessage({ text: "儲存失敗。", error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel card-pad setting-row">
      <div>
        <label className="setting-title" htmlFor="ai-model">
          AI 辨識模型
        </label>
        <p className="field-note">收據及月結單都用呢個模型。</p>
        {message ? (
          <p className="field-note" style={message.error ? { color: "var(--danger)" } : undefined}>
            {message.text}
          </p>
        ) : null}
      </div>
      <select
        id="ai-model"
        value={value}
        disabled={saving}
        onChange={(event) => void choose(event.target.value)}
      >
        {value === "" ? <option value="">伺服器預設（{serverDefault ?? "未設定"}）</option> : null}
        {options.map((option) => (
          <option key={option.id} value={option.id} disabled={!option.available}>
            {option.label}
            {option.available ? "" : "（未設定 key）"}
          </option>
        ))}
      </select>
    </section>
  );
}
