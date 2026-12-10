"use client";

import { useState } from "react";

export function AutoExtractToggle({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    const next = !on;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ auto_extract: next }),
      });
      if (!res.ok) throw new Error();
      setOn(next);
    } catch {
      setError("儲存失敗。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel card-pad setting-row">
      <div>
        <p className="setting-title">上載後自動辨識</p>
        {error ? <p className="field-note" style={{ color: "var(--danger)" }}>{error}</p> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="上載後自動辨識"
        className={`switch ${on ? "is-on" : ""}`}
        onClick={toggle}
        disabled={saving}
      >
        <span />
      </button>
    </section>
  );
}
