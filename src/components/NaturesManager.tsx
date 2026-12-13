"use client";

import { FormEvent, useState } from "react";
import { formatNature } from "@/lib/nature";
import type { Company, Nature } from "@/lib/types";

type Props = {
  initialNatures: Nature[];
  companies: Company[];
};

type Draft = {
  account_code: string;
  label: string;
};

function draftFrom(nature: Nature): Draft {
  return { account_code: nature.account_code ?? "", label: nature.label };
}

export function NaturesManager({ initialNatures, companies }: Props) {
  const [companyId, setCompanyId] = useState(companies[0] ? String(companies[0].id) : "");
  const [allNatures, setAllNatures] = useState(initialNatures);
  const natures = allNatures.filter((nature) => String(nature.company_id) === companyId);
  const companyName = companies.find((company) => String(company.id) === companyId)?.name ?? "";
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
    setAllNatures(data.natures);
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
        body: JSON.stringify({ company_id: Number(companyId), account_code: accountCode, label }),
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
      setMessage("已儲存。更改名稱會更新這間公司使用這個性質的單據；科目編號在這間公司內不可重複。");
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

  async function onSeedDefaults() {
    if (!companyId) return;
    if (!confirm(`為「${companyName}」加入預設的 23 個費用科目？已有的編號或名稱會保留，不會覆蓋。`)) return;
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/natures/seed", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ company_id: Number(companyId) }),
      });
      const data = (await res.json()) as { added?: number; error?: string };
      if (!res.ok) {
        setError(data.error || "無法加入預設科目。");
        return;
      }
      await refresh();
      setMessage(`已為「${companyName}」加入 ${data.added ?? 0} 個預設科目，可再逐項修改。`);
    } catch {
      setError("無法連線到伺服器。");
    } finally {
      setLoading(false);
    }
  }

  const canCreate = Boolean(companyId) && accountCode.trim().length > 0 && label.trim().length > 0;

  return (
    <div className="stack">
      <section className="panel rise card-pad">
        <h1 className="page-title">科目</h1>
        {companies.length === 0 ? (
          <div className="banner warn" style={{ marginTop: "0.9rem" }}>
            尚未有公司。請先到「公司」頁新增公司，再為它設定科目編號。
          </div>
        ) : (
          <div className="field" style={{ marginTop: "1rem" }}>
            <label htmlFor="nature-company">公司</label>
            <select
              id="nature-company"
              value={companyId}
              onChange={(event) => {
                setCompanyId(event.target.value);
                setMessage(null);
                setError(null);
              }}
            >
              {companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}
                </option>
              ))}
            </select>
          </div>
        )}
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
            {loading ? "新增中…" : "加入"}
          </button>
          {companyId ? (
            <button type="button" className="btn btn-secondary" disabled={loading} onClick={onSeedDefaults}>
              加入預設科目
            </button>
          ) : null}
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

      <section className="panel rise card-pad">
        <h2 className="page-title page-title-sm" style={{ marginBottom: "0.8rem" }}>
          {companyName ? `「${companyName}」的性質（${natures.length}）` : "現有性質"}
        </h2>
        {natures.length === 0 ? (
          <div className="banner">這間公司尚未加入性質。可逐項新增，或按「加入預設費用科目」。</div>
        ) : (
          <>
            <p className="field-note" style={{ marginBottom: "0.6rem" }}>
              改完按「儲存」。更改名稱只會更新這間公司已使用此性質的單據；科目編號在這間公司內必須唯一；仍有單據使用的性質不能刪除。
            </p>
            <div className="nature-table" role="table" aria-label="現有性質">
              <div className="nature-row nature-row-head" role="row">
                <span role="columnheader">科目編號</span>
                <span role="columnheader">性質名稱</span>
                <span role="columnheader" className="nature-row-actions-head">操作</span>
              </div>
              {natures.map((nature) => {
                const draft = drafts[nature.id] ?? draftFrom(nature);
                const changed =
                  draft.account_code !== (nature.account_code ?? "") || draft.label !== nature.label;
                return (
                  <div key={nature.id} className="nature-row" role="row">
                    <input
                      aria-label={`${formatNature({ account_code: nature.account_code, label: nature.label })} 科目編號`}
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
                    <input
                      aria-label={`${formatNature({ account_code: nature.account_code, label: nature.label })} 性質名稱`}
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
                    <div className="nature-row-actions">
                      <button
                        type="button"
                        className={`btn btn-sm ${changed ? "btn-primary" : "btn-secondary"}`}
                        disabled={!changed}
                        onClick={() => onSave(nature.id)}
                      >
                        儲存
                      </button>
                      <button type="button" className="btn btn-sm btn-danger" onClick={() => onDelete(nature)}>
                        刪除
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
