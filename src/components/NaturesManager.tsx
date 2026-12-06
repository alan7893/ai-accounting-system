"use client";

import { FormEvent, useState } from "react";
import type { Nature } from "@/lib/types";

type Props = {
  initialNatures: Nature[];
};

export function NaturesManager({ initialNatures }: Props) {
  const [natures, setNatures] = useState(initialNatures);
  const [label, setLabel] = useState("");
  const [drafts, setDrafts] = useState<Record<number, string>>(() =>
    Object.fromEntries(initialNatures.map((nature) => [nature.id, nature.label])),
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function refresh() {
    const res = await fetch("/api/natures");
    const data = (await res.json()) as { natures?: Nature[]; error?: string };
    if (!res.ok || !data.natures) {
      setError(data.error || "無法讀取性質清單。");
      return;
    }
    setNatures(data.natures);
    setDrafts(Object.fromEntries(data.natures.map((nature) => [nature.id, nature.label])));
  }

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/natures", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "無法新增性質。");
        return;
      }
      setLabel("");
      await refresh();
      setMessage("已新增性質。單據只能從這份清單選擇，系統不會自動新增。");
    } catch {
      setError("無法連線到伺服器。");
    } finally {
      setLoading(false);
    }
  }

  async function onRename(id: number) {
    setError(null);
    setMessage(null);
    const next = drafts[id] ?? "";
    try {
      const res = await fetch(`/api/natures/${id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label: next }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "無法重新命名。");
        return;
      }
      await refresh();
      setMessage("已重新命名。使用這個性質的單據會一併改成新名稱。");
    } catch {
      setError("無法連線到伺服器。");
    }
  }

  async function onDelete(nature: Nature) {
    if (!confirm(`確定刪除性質「${nature.label}」？`)) return;
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/natures/${nature.id}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "無法刪除性質。");
        return;
      }
      await refresh();
      setMessage("已刪除性質。");
    } catch {
      setError("無法連線到伺服器。");
    }
  }

  return (
    <div style={{ display: "grid", gap: "1.1rem" }}>
      <section className="panel rise" style={{ padding: "1.1rem", borderRadius: "1rem" }}>
        <h1 className="page-title">設定</h1>
        <p className="page-lead">
          在這裡管理「性質」。新增單據時只能從這份清單選擇。自動辨識也只會從清單配對；對不上就留空，並顯示模型想到的名稱，不會自動建立新性質。
        </p>
        <p className="field-note" style={{ marginTop: "0.7rem" }}>
          「報銷日」是拍照當天，「報銷日期」是你提交或完成報銷的日子。兩者都不是性質。
        </p>
        <form onSubmit={onCreate} style={{ display: "grid", gap: "0.75rem", marginTop: "1rem" }}>
          <div className="field">
            <label htmlFor="nature-label">新增性質</label>
            <input
              id="nature-label"
              value={label}
              maxLength={100}
              autoComplete="off"
              onChange={(event) => setLabel(event.target.value)}
              placeholder="例如：交通、餐飲"
              required
            />
          </div>
          <button className="btn btn-primary" type="submit" disabled={loading || !label.trim()}>
            {loading ? "新增中…" : "加入清單"}
          </button>
        </form>
        {message ? (
          <div className="banner ok" style={{ marginTop: "0.9rem" }}>
            {message}
          </div>
        ) : null}
        {error ? (
          <div className="banner err" style={{ marginTop: "0.9rem" }} role="alert">
            {error}
          </div>
        ) : null}
      </section>

      <section className="panel rise" style={{ padding: "1.1rem", borderRadius: "1rem" }}>
        <h2
          style={{
            margin: "0 0 0.8rem",
            fontFamily: "var(--font-display), serif",
            fontSize: "1.35rem",
          }}
        >
          現有性質
        </h2>
        {natures.length === 0 ? (
          <div className="banner">尚未加入性質。可先新增，之後在單據裡選擇。</div>
        ) : (
          <div className="entry-list">
            {natures.map((nature) => (
              <article key={nature.id} className="entry-card">
                <div className="nature-row">
                  <div className="field">
                    <label htmlFor={`nature-${nature.id}`}>性質</label>
                    <input
                      id={`nature-${nature.id}`}
                      value={drafts[nature.id] ?? nature.label}
                      maxLength={100}
                      autoComplete="off"
                      onChange={(event) =>
                        setDrafts((prev) => ({ ...prev, [nature.id]: event.target.value }))
                      }
                    />
                  </div>
                  <button type="button" className="btn btn-secondary" onClick={() => onRename(nature.id)}>
                    重新命名
                  </button>
                  <button type="button" className="btn btn-danger" onClick={() => onDelete(nature)}>
                    刪除
                  </button>
                </div>
                <p className="field-note">
                  重新命名會更新已使用此性質的單據。若仍有單據使用，刪除會被拒絕，單據上的性質會保留。
                </p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
