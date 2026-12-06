"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Company, Entry } from "@/lib/types";

type Props = {
  companies: Company[];
  initialEntries: Entry[];
};

function formatAmount(amount: number, currency: string) {
  return `${currency} ${amount.toLocaleString("zh-HK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function EntriesBrowser({ companies, initialEntries }: Props) {
  const [companyId, setCompanyId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [amountMin, setAmountMin] = useState("");
  const [amountMax, setAmountMax] = useState("");
  const [q, setQ] = useState("");
  const [entries, setEntries] = useState(initialEntries);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const total = useMemo(
    () => entries.reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0),
    [entries],
  );

  async function applyFilters() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (companyId) params.set("companyId", companyId);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      if (amountMin) params.set("amountMin", amountMin);
      if (amountMax) params.set("amountMax", amountMax);
      if (q.trim()) params.set("q", q.trim());
      const res = await fetch(`/api/entries?${params.toString()}`);
      const data = (await res.json()) as { entries?: Entry[]; error?: string };
      if (!res.ok) {
        setError(data.error || "篩選失敗。");
        return;
      }
      setEntries(data.entries || []);
    } catch {
      setError("無法連線到伺服器。");
    } finally {
      setLoading(false);
    }
  }

  async function onDelete(id: number) {
    if (!confirm("確定刪除此單據？相關檔案也會一併刪除。")) return;
    const res = await fetch(`/api/entries/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setError(data.error || "刪除失敗。");
      return;
    }
    setEntries((prev) => prev.filter((e) => e.id !== id));
  }

  return (
    <div style={{ display: "grid", gap: "1.1rem" }}>
      <section className="panel rise" style={{ padding: "1.1rem", borderRadius: "1rem" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: "1rem",
            flexWrap: "wrap",
            alignItems: "end",
            marginBottom: "1rem",
          }}
        >
          <div>
            <h1
              style={{
                margin: 0,
                fontFamily: "var(--font-display), serif",
                fontSize: "1.7rem",
              }}
            >
              單據列表
            </h1>
            <p style={{ margin: "0.35rem 0 0", color: "var(--muted)" }}>
              依公司、日期、金額篩選；點檔案可查看原圖／PDF。
            </p>
          </div>
          <Link className="btn btn-primary" href="/entries/new">
            新增單據
          </Link>
        </div>

        <div
          style={{
            display: "grid",
            gap: "0.75rem",
            gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
          }}
        >
          <div className="field">
            <label htmlFor="filter-company">公司</label>
            <select
              id="filter-company"
              value={companyId}
              onChange={(e) => setCompanyId(e.target.value)}
            >
              <option value="">全部</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="date-from">日期由</label>
            <input
              id="date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="date-to">日期至</label>
            <input
              id="date-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="amount-min">金額由</label>
            <input
              id="amount-min"
              type="number"
              step="0.01"
              value={amountMin}
              onChange={(e) => setAmountMin(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="amount-max">金額至</label>
            <input
              id="amount-max"
              type="number"
              step="0.01"
              value={amountMax}
              onChange={(e) => setAmountMax(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="q">關鍵字</label>
            <input
              id="q"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="商戶／發票號／說明"
            />
          </div>
        </div>
        <div style={{ marginTop: "0.9rem", display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
          <button className="btn btn-primary" type="button" onClick={applyFilters} disabled={loading}>
            {loading ? "篩選中…" : "套用篩選"}
          </button>
          <button
            className="btn btn-secondary"
            type="button"
            onClick={() => {
              setCompanyId("");
              setDateFrom("");
              setDateTo("");
              setAmountMin("");
              setAmountMax("");
              setQ("");
              setEntries(initialEntries);
              setError(null);
            }}
          >
            重設
          </button>
        </div>
        {error ? <div className="banner err" style={{ marginTop: "0.9rem" }}>{error}</div> : null}
      </section>

      <section className="panel rise" style={{ padding: "1.1rem", borderRadius: "1rem" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: "0.8rem",
            flexWrap: "wrap",
            marginBottom: "0.8rem",
          }}
        >
          <strong>共 {entries.length} 筆</strong>
          <span style={{ color: "var(--muted)" }}>
            目前列表金額合計（未換匯）：{total.toLocaleString("zh-HK", { minimumFractionDigits: 2 })}
          </span>
        </div>

        {entries.length === 0 ? (
          <div className="banner">尚無單據。可先建立公司，再新增並上傳收據。</div>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>日期</th>
                  <th>公司</th>
                  <th>金額</th>
                  <th className="hide-sm">商戶</th>
                  <th>檔案</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.document_date || "—"}</td>
                    <td>
                      <strong>{entry.company_name}</strong>
                      {entry.invoice_number ? (
                        <div style={{ color: "var(--muted)", fontSize: "0.82rem" }}>
                          #{entry.invoice_number}
                        </div>
                      ) : null}
                    </td>
                    <td>{formatAmount(entry.amount, entry.currency)}</td>
                    <td className="hide-sm">{entry.vendor_name || "—"}</td>
                    <td>
                      {entry.file_path ? (
                        <a
                          href={`/api/files/${encodeURIComponent(entry.file_path)}`}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: "var(--brand-deep)", textDecoration: "underline" }}
                        >
                          {entry.file_name || "查看"}
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-danger"
                        onClick={() => onDelete(entry.id)}
                        style={{ padding: "0.45rem 0.7rem" }}
                      >
                        刪除
                      </button>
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
