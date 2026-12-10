"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import type { BankStatement } from "@/lib/bank-statements";
import { keepSelectedTabInView } from "@/lib/tab-scroll";
import { companyCounterAccounts, defaultDebitAccount } from "@/lib/payment";
import type { Company, Nature } from "@/lib/types";

type Props = {
  companies: Company[];
  natures: Nature[];
  statements: BankStatement[];
  initialCompanyId: string;
};

export function BankStatementsHome({ companies, natures, statements, initialCompanyId }: Props) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [companyId, setCompanyId] = useState(initialCompanyId);
  const [accountCode, setAccountCode] = useState("");
  const [period, setPeriod] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const company = companies.find((c) => String(c.id) === companyId);
  const banks = useMemo(() => companyCounterAccounts(natures, companyId).bank, [natures, companyId]);
  const bankValue =
    banks.find((b) => b.code === accountCode)?.code ??
    defaultDebitAccount(companyCounterAccounts(natures, companyId), company?.debit_account_code)?.code ??
    "";
  const rows = statements.filter((s) => String(s.company_id) === companyId);

  async function upload(file: File | null) {
    if (!file || !companyId) return;
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("company_id", companyId);
      form.append("account_code", bankValue);
      form.append("period", period);
      form.append("file", file);
      const res = await fetch("/api/bank-statements", { method: "POST", body: form });
      const data = (await res.json()) as { statement?: BankStatement; error?: string };
      if (!res.ok || !data.statement) {
        setError(data.error || "上載失敗。");
        return;
      }
      router.push(`/bank/${data.statement.id}?read=1`);
    } catch {
      setError("無法連線到伺服器。");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="stack">
      <section className="panel card-pad">
        <h1 className="page-title" style={{ marginBottom: "0.9rem" }}>
          銀行月結單
        </h1>
        <div className="pill-row" role="tablist" aria-label="公司" ref={keepSelectedTabInView}>
          {companies.map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              className="company-tab"
              aria-selected={String(c.id) === companyId}
              onClick={() => {
                setCompanyId(String(c.id));
                setAccountCode("");
              }}
            >
              {c.name}
            </button>
          ))}
        </div>

        <div className="form-grid-2" style={{ marginTop: "1rem" }}>
          <div className="field">
            <label htmlFor="bank-account">銀行</label>
            <select id="bank-account" value={bankValue} onChange={(e) => setAccountCode(e.target.value)}>
              {banks.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.code} {b.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="bank-period">月份</label>
            <input id="bank-period" type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
          </div>
        </div>

        <button
          type="button"
          className="btn btn-primary upload-btn"
          style={{ width: "100%", marginTop: "0.9rem" }}
          disabled={uploading || !companyId}
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? "上載中…" : "上載月結單"}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,image/*,.heic,.heif"
          hidden
          onChange={(e) => void upload(e.target.files?.[0] || null)}
        />
        {error ? (
          <div className="banner err" style={{ marginTop: "0.8rem" }}>
            {error}
          </div>
        ) : null}
      </section>

      <section className="panel card-pad">
        {rows.length === 0 ? (
          <p className="field-note" style={{ margin: 0 }}>
            未有月結單
          </p>
        ) : (
          <ul className="statement-list">
            {rows.map((s) => (
              <li key={s.id}>
                <Link href={`/bank/${s.id}`} className="statement-item">
                  <div>
                    <p className="statement-title">{s.period || s.created_at.slice(0, 10)}</p>
                    <p className="statement-sub">
                      {s.account_code} {s.account_name}
                    </p>
                  </div>
                  <StatementBadge statement={s} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function StatementBadge({ statement }: { statement: BankStatement }) {
  if (statement.status === "failed") return <span className="status-badge is-error">失敗</span>;
  if (statement.status !== "read") return <span className="status-badge">未讀取</span>;
  if ((statement.open_count ?? 0) > 0) {
    return <span className="status-badge is-open">{statement.open_count} 筆未配對</span>;
  }
  return <span className="status-badge is-claimed">已完成</span>;
}
