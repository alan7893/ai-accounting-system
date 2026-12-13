"use client";

import { FormEvent, useMemo, useState } from "react";
import { companyCounterAccounts } from "@/lib/payment";
import type { Company, Nature } from "@/lib/types";

type Props = {
  initialCompanies: Company[];
  natures?: Nature[];
};

export function CompaniesManager({ initialCompanies, natures = [] }: Props) {
  const [companies, setCompanies] = useState(initialCompanies);
  const [name, setName] = useState("");
  const [br, setBr] = useState("");
  const [taxId, setTaxId] = useState("");
  const [notes, setNotes] = useState("");
  const [prefix, setPrefix] = useState("");
  const [voucherStart, setVoucherStart] = useState("");
  const [sheet, setSheet] = useState("");
  const [folder, setFolder] = useState("");
  const [debitCode, setDebitCode] = useState("");
  const [yearEnd, setYearEnd] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const title = useMemo(
    () => (editingId ? "編輯公司" : "新增公司"),
    [editingId],
  );

  function resetForm() {
    setEditingId(null);
    setName("");
    setBr("");
    setTaxId("");
    setNotes("");
    setPrefix("");
    setVoucherStart("");
    setSheet("");
    setFolder("");
    setDebitCode("");
    setYearEnd("");
  }

  function startEdit(company: Company) {
    setEditingId(company.id);
    setName(company.name);
    setBr(company.br_number || "");
    setTaxId(company.tax_id || "");
    setNotes(company.notes || "");
    setPrefix(company.voucher_prefix || "");
    setVoucherStart(company.voucher_start ? String(company.voucher_start) : "");
    setSheet(company.sheet_id || "");
    setFolder(company.drive_folder_id || "");
    setDebitCode(company.debit_account_code || "");
    setYearEnd(company.year_end_month ? String(company.year_end_month) : "");
    setMessage(null);
    setError(null);
  }

  async function refresh() {
    const res = await fetch("/api/companies");
    const data = (await res.json()) as { companies: Company[] };
    setCompanies(data.companies);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const payload = {
        name,
        br_number: br,
        tax_id: taxId,
        notes,
        voucher_prefix: prefix,
        voucher_start: voucherStart.trim() ? Number(voucherStart) : null,
        sheet_id: sheet,
        drive_folder_id: folder,
        debit_account_code: debitCode,
        year_end_month: yearEnd ? Number(yearEnd) : null,
      };
      const res = await fetch(
        editingId ? `/api/companies/${editingId}` : "/api/companies",
        {
          method: editingId ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "儲存失敗。");
        return;
      }
      await refresh();
      resetForm();
      setMessage(editingId ? "已更新公司資料。" : "已新增公司。");
    } catch {
      setError("無法連線到伺服器。");
    } finally {
      setLoading(false);
    }
  }

  async function onDelete(id: number) {
    if (!confirm("確定刪除此公司？")) return;
    setError(null);
    setMessage(null);
    const res = await fetch(`/api/companies/${id}`, { method: "DELETE" });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error || "刪除失敗。");
      return;
    }
    await refresh();
    if (editingId === id) resetForm();
    setMessage("已刪除公司。");
  }

  return (
    <div className="stack">
      <section className="panel rise card-pad">
        <h1 className="page-title page-title-sm" style={{ marginBottom: "1rem" }}>
          {title}
        </h1>
        <form
          onSubmit={onSubmit}
          style={{ display: "grid", gap: "0.85rem", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}
        >
          <div className="field" style={{ gridColumn: "1 / -1" }}>
            <label htmlFor="name">公司名稱 *</label>
            <input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="br">商業登記號碼（BR）</label>
            <input id="br" value={br} onChange={(e) => setBr(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="tax">稅務編號 / Tax ID</label>
            <input id="tax" value={taxId} onChange={(e) => setTaxId(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="prefix">憑證前綴</label>
            <input
              id="prefix"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value.toUpperCase())}
              placeholder="SA"
              maxLength={8}
            />
          </div>
          <div className="field">
            <label htmlFor="vstart">憑證起始號</label>
            <input
              id="vstart"
              type="number"
              min={1}
              value={voucherStart}
              onChange={(e) => setVoucherStart(e.target.value)}
              placeholder={prefix.trim() ? "1" : "654"}
            />
          </div>
          <div className="field">
            <label htmlFor="sheet">Google Sheet</label>
            <input id="sheet" value={sheet} onChange={(e) => setSheet(e.target.value)} placeholder="連結" />
          </div>
          <div className="field">
            <label htmlFor="folder">Drive 資料夾</label>
            <input id="folder" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="連結" />
          </div>
          {editingId ? (
            <div className="field">
              <label htmlFor="debit">預設銀行</label>
              <select id="debit" value={debitCode} onChange={(e) => setDebitCode(e.target.value)}>
                <option value="">—</option>
                {companyCounterAccounts(natures, editingId).bank.map((account) => (
                  <option key={account.code} value={account.code}>
                    {account.code} {account.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="field">
            <label htmlFor="year-end">年結月份</label>
            <select id="year-end" value={yearEnd} onChange={(e) => setYearEnd(e.target.value)}>
              <option value="">—</option>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  {m} 月底
                </option>
              ))}
            </select>
            <p className="field-note">Director C/A 會按呢個分財政年度。</p>
          </div>
          <div className="field" style={{ gridColumn: "1 / -1" }}>
            <label htmlFor="notes">備註</label>
            <textarea id="notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
            <button className="btn btn-primary" type="submit" disabled={loading}>
              {loading ? "儲存中…" : "儲存"}
            </button>
            {editingId ? (
              <button className="btn btn-secondary" type="button" onClick={resetForm}>
                取消編輯
              </button>
            ) : null}
          </div>
        </form>
        {message ? <div className="banner ok" style={{ marginTop: "1rem" }}>{message}</div> : null}
        {error ? <div className="banner err" style={{ marginTop: "1rem" }}>{error}</div> : null}
      </section>

      <section className="panel rise card-pad">
        <h2 className="page-title page-title-sm" style={{ marginBottom: "1rem" }}>
          公司列表（{companies.length}）
        </h2>
        {companies.length === 0 ? (
          <div className="banner">尚未建立公司。請先新增至少一間公司，再登錄單據。</div>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>名稱</th>
                  <th className="hide-sm">BR</th>
                  <th className="hide-sm">稅務編號</th>
                  <th>下一張</th>
                  <th>Sheet</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {companies.map((company) => (
                  <tr key={company.id}>
                    <td>
                      <strong>{company.name}</strong>
                      {company.notes ? (
                        <div style={{ color: "var(--muted)", fontSize: "0.85rem", marginTop: "0.25rem" }}>
                          {company.notes}
                        </div>
                      ) : null}
                    </td>
                    <td className="hide-sm">{company.br_number || "—"}</td>
                    <td className="hide-sm">{company.tax_id || "—"}</td>
                    <td>{company.next_voucher_label ?? "—"}</td>
                    <td>
                      {company.sheet_id ? (
                        <a
                          href={`https://docs.google.com/spreadsheets/d/${company.sheet_id}/edit`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          開啟
                        </a>
                      ) : company.voucher_prefix ? (
                        <span className="status-badge is-open">未設定</span>
                      ) : (
                        "預設"
                      )}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                        <button className="btn btn-secondary" type="button" onClick={() => startEdit(company)}>
                          編輯
                        </button>
                        <button className="btn btn-danger" type="button" onClick={() => onDelete(company.id)}>
                          刪除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
