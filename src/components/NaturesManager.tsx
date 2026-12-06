"use client";

import { FormEvent, useState } from "react";
import { formatNature } from "@/lib/nature";
import type { Nature } from "@/lib/types";

type Props = {
  initialNatures: Nature[];
};

type Draft = {
  account_code: string;
  label: string;
};

function draftFrom(nature: Nature): Draft {
  return { account_code: nature.account_code ?? "", label: nature.label };
}

export function NaturesManager({ initialNatures }: Props) {
  const [natures, setNatures] = useState(initialNatures);
  const [accountCode, setAccountCode] = useState("");
  const [label, setLabel] = useState("");
  const [drafts, setDrafts] = useState<Record<number, Draft>>(() =>
    Object.fromEntries(initialNatures.map((nature) => [nature.id, draftFrom(nature)])),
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
    setDrafts(Object.fromEntries(data.natures.map((nature) => [nature.id, draftFrom(nature)])));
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
        body: JSON.stringify({ account_code: accountCode, label }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "無法新增性質。");
        return;
      }
      setAccountCode("");
      setLabel("");
      await refresh();
      setMessage("已新增性質。單據只能從這份清單選擇，系統不會自動新增。");
    } catch {
      setError("無法連線到伺服器。");
    } finally {
      setLoading(false);
    }
  }

  async function onSave(id: number) {
    setError(null);
    setMessage(null);
    const next = drafts[id] ?? { account_code: "", label: "" };
    try {
      const res = await fetch(`/api/natures/${id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(next),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "無法儲存性質。");
        return;
      }
      await refresh();
      setMessage("已儲存。更改名稱會更新使用這個性質的單據；科目編號不可與其他性質重複。");
    } catch {
      setError("無法連線到伺服器。");
    }
  }

  async function onDelete(nature: Nature) {
    if (!confirm(`確定刪除性質「${formatNature(nature)}」？`)) return;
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

  const canCreate = accountCode.trim().length > 0 && label.trim().length > 0;

  return (
    <div style={{ display: "grid", gap: "1.1rem" }}>
      <section className="panel rise" style={{ padding: "1.1rem", borderRadius: "1rem" }}>
        <h1 className="page-title">設定</h1>
        <p className="page-lead">
          每個性質有科目編號和名稱，例如 6000-0011 Transportation。新增單據時只能從這份清單選擇。自動辨識也只會從清單配對；對不上就留空，並顯示模型想到的名稱，不會自動建立新性質。
        </p>
        <p className="field-note" style={{ marginTop: "0.7rem" }}>
          啟動時會補上費用科目（6 字頭，不含 6000-0019）。若你改過名稱，不會被覆蓋。科目編號不可重複。
        </p>
        <form onSubmit={onCreate} style={{ display: "grid", gap: "0.75rem", marginTop: "1rem" }}>
          <div className="nature-fields">
            <div className="field">
              <label htmlFor="nature-code">科目編號</label>
              <input
                id="nature-code"
                value={accountCode}
                maxLength={32}
                autoComplete="off"
                autoCapitalize="off"
                onChange={(event) => setAccountCode(event.target.value)}
                placeholder="6000-0011"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="nature-label">性質名稱</label>
              <input
                id="nature-label"
                value={label}
                maxLength={100}
                autoComplete="off"
                onChange={(event) => setLabel(event.target.value)}
                placeholder="Transportation"
                required
              />
            </div>
          </div>
          <button className="btn btn-primary" type="submit" disabled={loading || !canCreate}>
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
            {natures.map((nature) => {
              const draft = drafts[nature.id] ?? draftFrom(nature);
              return (
                <article key={nature.id} className="entry-card">
                  <strong>{formatNature({ account_code: draft.account_code, label: draft.label })}</strong>
                  <div className="nature-fields">
                    <div className="field">
                      <label htmlFor={`nature-code-${nature.id}`}>科目編號</label>
                      <input
                        id={`nature-code-${nature.id}`}
                        value={draft.account_code}
                        maxLength={32}
                        autoComplete="off"
                        autoCapitalize="off"
                        onChange={(event) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [nature.id]: { ...draft, account_code: event.target.value },
                          }))
                        }
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`nature-${nature.id}`}>性質名稱</label>
                      <input
                        id={`nature-${nature.id}`}
                        value={draft.label}
                        maxLength={100}
                        autoComplete="off"
                        onChange={(event) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [nature.id]: { ...draft, label: event.target.value },
                          }))
                        }
                      />
                    </div>
                  </div>
                  <div className="nature-actions">
                    <button type="button" className="btn btn-secondary" onClick={() => onSave(nature.id)}>
                      儲存
                    </button>
                    <button type="button" className="btn btn-danger" onClick={() => onDelete(nature)}>
                      刪除
                    </button>
                  </div>
                  <p className="field-note">
                    更改名稱會更新已使用此性質的單據。科目編號必須唯一。若仍有單據使用，刪除會被拒絕。
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
