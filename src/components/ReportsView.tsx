"use client";

import { useEffect, useState } from "react";
import { hongKongCalendar } from "@/lib/hk-period";
import { statusFromPaidAt } from "@/lib/paid-at";
import type { ClaimKind, Company, ReportSummary } from "@/lib/types";

const CLAIM_KIND_LABELS: Record<ClaimKind, string> = {
  employee: "員工 claim",
  boss: "老闆 claim",
  cheque: "支票",
};

type Props = {
  companies: Company[];
  initialMonth: string;
  initialCompanyId: string;
};

function defaultMonth(): string {
  const { year, month } = hongKongCalendar(new Date());
  return `${year}-${String(month).padStart(2, "0")}`;
}

function formatMoney(amount: number) {
  return amount.toLocaleString("zh-HK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function ReportsView({ companies, initialMonth, initialCompanyId }: Props) {
  const [month, setMonth] = useState(initialMonth || defaultMonth());
  const [companyId, setCompanyId] = useState(initialCompanyId);
  const [report, setReport] = useState<ReportSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadReport() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("month", month);
      if (companyId) params.set("companyId", companyId);
      const res = await fetch(`/api/reports?${params.toString()}`);
      const data = (await res.json()) as { report?: ReportSummary; error?: string };
      if (!res.ok) {
        setError(data.error || "無法載入報告。");
        setReport(null);
        return;
      }
      setReport(data.report || null);
    } catch {
      setError("無法連線到伺服器。");
      setReport(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="list-page">
      <section className="panel rise card-pad">
        <h1 className="page-title">報告</h1>
        <p className="page-lead">
          依發票日期（發票月份）彙總員工 claim、老闆 claim 與支票。選擇月份與公司後按「載入報告」。
        </p>

        <form
          className="form-grid"
          style={{ marginTop: "1rem" }}
          onSubmit={(event) => {
            event.preventDefault();
            void loadReport();
          }}
        >
          <div className="field">
            <label htmlFor="report-month">發票月份</label>
            <input
              id="report-month"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="report-company">公司</label>
            <select id="report-company" value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
              <option value="">全部公司</option>
              {companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ alignSelf: "end" }}>
            <button className="btn btn-primary" type="submit" disabled={loading}>
              {loading ? "載入中…" : "載入報告"}
            </button>
          </div>
        </form>

        {error ? (
          <div className="banner err" style={{ marginTop: "1rem" }}>
            {error}
          </div>
        ) : null}
      </section>

      {report ? (
        <>
          <section className="hero-card" aria-label="月份合計">
            <p className="hero-kicker">
              {report.month}
              {report.companyId ? ` · 公司 #${report.companyId}` : " · 全部公司"}
            </p>
            <p className="hero-total">{formatMoney(grandTotal(report))}</p>
            <p className="hero-note">三類來源金額合計 · 未換匯</p>
          </section>

          <section className="panel rise card-pad">
            <h2 className="page-title" style={{ fontSize: "1.15rem" }}>
              按來源
            </h2>
            <table className="sheet" style={{ marginTop: "0.75rem" }}>
              <thead>
                <tr>
                  <th>類型</th>
                  <th className="num">筆數</th>
                  <th className="num">金額</th>
                  <th>未付</th>
                  <th>已付</th>
                </tr>
              </thead>
              <tbody>
                {(["employee", "boss", "cheque"] as const).map((kind) => (
                  <tr key={kind}>
                    <td>{CLAIM_KIND_LABELS[kind]}</td>
                    <td className="num">{report.counts[kind].unpaid + report.counts[kind].paid}</td>
                    <td className="num">{formatMoney(report.totals[kind])}</td>
                    <td>{report.counts[kind].unpaid}</td>
                    <td>{report.counts[kind].paid}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {report.bySource.length > 0 ? (
              <>
                <h2 className="page-title" style={{ fontSize: "1.15rem", marginTop: "1.25rem" }}>
                  來源明細
                </h2>
                <ul className="filter-chips" style={{ marginTop: "0.5rem" }}>
                  {report.bySource.map((row) => (
                    <li key={row.kind}>
                      {row.label}：{formatMoney(row.amount)}（{row.count} 筆）
                    </li>
                  ))}
                </ul>
              </>
            ) : null}

            {report.byNature.length > 0 ? (
              <>
                <h2 className="page-title" style={{ fontSize: "1.15rem", marginTop: "1.25rem" }}>
                  按性質
                </h2>
                <table className="sheet" style={{ marginTop: "0.75rem" }}>
                  <thead>
                    <tr>
                      <th>性質</th>
                      <th className="num">筆數</th>
                      <th className="num">金額</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.byNature.map((row) => (
                      <tr key={row.nature || "—"}>
                        <td>{row.nature || "（未填）"}</td>
                        <td className="num">{row.count}</td>
                        <td className="num">{formatMoney(row.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : null}
          </section>

          <section className="panel rise card-pad">
            <h2 className="page-title" style={{ fontSize: "1.15rem" }}>
              明細列表
            </h2>
            <div className="sheet-scroll" style={{ marginTop: "0.75rem" }} role="region" tabIndex={0}>
              <table className="sheet">
                <thead>
                  <tr>
                    <th>類型</th>
                    <th>姓名</th>
                    <th>憑證號</th>
                    <th>公司</th>
                    <th>發票日期</th>
                    <th className="num">金額</th>
                    <th>性質</th>
                    <th>商戶</th>
                    <th>發票號碼</th>
                    <th>付款</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((row) => (
                    <tr key={`${row.kind}-${row.id}`}>
                      <td>
                        {row.kind === "boss" && row.ledger_kind === "director_ca"
                          ? row.ca_side === "dr"
                            ? "Director C/A（Dr 公司付董事）"
                            : "Director C/A"
                          : CLAIM_KIND_LABELS[row.kind]}
                      </td>
                      <td>{row.name}</td>
                      <td>{row.voucher_label ?? row.voucher_no ?? "—"}</td>
                      <td>{row.company_name}</td>
                      <td>{row.document_date || "—"}</td>
                      <td className="num">
                        {row.currency} {formatMoney(row.amount)}
                      </td>
                      <td>{row.nature || "—"}</td>
                      <td>{row.vendor_name || "—"}</td>
                      <td>{row.invoice_number || "—"}</td>
                      <td>{statusFromPaidAt(row.paid_at) === "paid" ? row.paid_at : "未付"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}

function grandTotal(report: ReportSummary): number {
  return report.totals.employee + report.totals.boss + report.totals.cheque;
}