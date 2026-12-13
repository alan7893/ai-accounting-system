import { hongKongToday } from "@/lib/claims-db";
import { listCompanies } from "@/lib/db";
import Link from "next/link";
import { accountKey, buildTrialBalance, type TbEntry, type TbLine } from "@/lib/trial-balance";

export const dynamic = "force-dynamic";

function money(value: number): string {
  if (Math.abs(value) < 0.005) return "–";
  const text = Math.abs(value).toLocaleString("en-HK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return value < 0 ? `(${text})` : text;
}

function first(value?: string | string[]): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function isPnl(line: TbLine): boolean {
  return /^[56]/.test(line.account_code);
}

export default async function TrialBalancePage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string | string[]; to?: string | string[]; account?: string | string[] }>;
}) {
  const params = await searchParams;
  const companies = listCompanies();
  const companyParam = first(params.companyId);
  const company =
    companies.find((item) => String(item.id) === companyParam) ||
    companies.find((item) => /strategic/i.test(item.name)) ||
    companies[0];
  const toParam = first(params.to);
  const to = toParam && /^\d{4}-\d{2}-\d{2}$/.test(toParam) ? toParam : hongKongToday();
  const account = first(params.account) || null;
  const tb = company ? buildTrialBalance({ companyId: company.id, to, account }) : null;
  const pageHref = (key?: string) => {
    const q = new URLSearchParams({ companyId: String(company?.id ?? ""), to });
    if (key) q.set("account", key);
    return `/trial-balance?${q.toString()}${key ? "#tb-detail" : ""}`;
  };
  const picked = tb && account ? tb.lines.find((l) => accountKey(l.account_code, l.account_name) === account) : null;
  const docHref = (entry: TbEntry) => {
    if (!entry.ref || !company) return null;
    const q = new URLSearchParams({ companyId: String(company.id), tab: entry.ref.tab });
    if (entry.ref.voucher_no != null) q.set("voucher", String(entry.ref.voucher_no));
    return `/?${q.toString()}`;
  };
  const pnl = tb ? tb.lines.filter(isPnl) : [];
  const income = pnl.filter((l) => l.account_code.startsWith("5")).reduce((a, l) => a + l.movement, 0);
  const expense = pnl.filter((l) => l.account_code.startsWith("6")).reduce((a, l) => a + l.movement, 0);
  const balanced = tb ? Math.abs(tb.totals.closing) < 0.01 : true;

  return (
    <main className="app-shell">
      <div className="list-page">
        <section className="panel rise card-pad">
          <h1 className="page-title">試算表 TB</h1>
          <p className="page-lead">
            期初＝舊帳（Google Sheet TB）結餘；之後每張單據按發票日期入帳：Dr 性質科目、Cr 支付帳戶。Dr 正數，Cr 用括號。
          </p>
          <form className="form-grid" style={{ marginTop: "1rem" }} method="get">
            <div className="field">
              <label htmlFor="tb-company">公司</label>
              <select id="tb-company" name="companyId" defaultValue={company ? String(company.id) : ""}>
                {companies.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="tb-to">截至</label>
              <input id="tb-to" name="to" type="date" defaultValue={to} required />
            </div>
            <div className="field" style={{ alignSelf: "end" }}>
              <button className="btn btn-primary" type="submit">
                計算
              </button>
            </div>
          </form>
        </section>

        {tb ? (
          <>
            <section className="hero-card" aria-label="TB 摘要">
              <p className="hero-kicker">
                {tb.companyName} · {tb.asOf ? `期初 ${tb.asOf}` : "未有期初"} → {tb.to}
              </p>
              <p className="hero-total">{money(income + expense)}</p>
              <p className="hero-note">
                本期 Loss/(Profit)：收入 {money(income)} · 支出 {money(expense)} · {tb.postings} 張單據
              </p>
            </section>

            {!tb.asOf ? (
              <div className="banner warn">呢間公司未有期初結餘，下面只係由第一張單據開始計。</div>
            ) : null}
            {!balanced ? (
              <div className="banner err">Dr／Cr 唔平：期末合計 {money(tb.totals.closing)}。</div>
            ) : null}
            {tb.skipped.noDate || tb.skipped.foreignCurrency ? (
              <div className="banner warn">
                {tb.skipped.noDate ? `${tb.skipped.noDate} 張單據冇發票日期，未計入。` : ""}
                {tb.skipped.foreignCurrency
                  ? ` ${tb.skipped.foreignCurrency} 張係外幣，按原金額計（未換匯）。`
                  : ""}
              </div>
            ) : null}

            <section className="panel rise card-pad">
              <div className="sheet-scroll" role="region" tabIndex={0} aria-label="試算表">
                <table className="sheet tb-table">
                  <thead>
                    <tr>
                      <th>科目編號</th>
                      <th>科目</th>
                      <th className="num">期初 {tb.asOf ?? ""}</th>
                      <th className="num">Dr</th>
                      <th className="num">Cr</th>
                      <th className="num">本期變動</th>
                      <th className="num">期末 {tb.to}</th>
                      <th className="num">單據</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tb.lines.map((line) => {
                      const key = accountKey(line.account_code, line.account_name);
                      return (
                      <tr
                        key={key}
                        className={[line.account_code ? "" : "tb-unclassified", key === account ? "tb-picked" : ""].join(" ").trim() || undefined}
                      >
                        <td>{line.account_code || "—"}</td>
                        <td>
                          {line.count > 0 ? (
                            <Link className="file-link" href={pageHref(key)} scroll={false} title="睇明細">
                              {line.account_name}
                            </Link>
                          ) : (
                            line.account_name
                          )}
                        </td>
                        <td className="num">{money(line.opening)}</td>
                        <td className="num">{money(line.debit)}</td>
                        <td className="num">{money(-line.credit)}</td>
                        <td className="num">{money(line.movement)}</td>
                        <td className="num">{money(line.closing)}</td>
                        <td className="num">{line.count || "–"}</td>
                      </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th colSpan={2}>合計（應該係 0）</th>
                      <th className="num">{money(tb.totals.opening)}</th>
                      <th className="num">{money(tb.totals.debit)}</th>
                      <th className="num">{money(-tb.totals.credit)}</th>
                      <th className="num">{money(tb.totals.movement)}</th>
                      <th className="num">{money(tb.totals.closing)}</th>
                      <th />
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="page-lead" style={{ marginTop: "0.75rem" }}>
                撳科目名睇嗰個科目嘅單據明細。未有科目編號嘅行（未分類）即係單據冇揀性質，或者性質唔喺設定嘅科目表。收入未入網站，所以收入科目只會有期初。
              </p>
            </section>

            {picked && tb.entries ? (
              <section className="panel rise card-pad" id="tb-detail">
                <div className="title-row">
                  <h2 className="page-title" style={{ fontSize: "1.15rem" }}>
                    {picked.account_code ? `${picked.account_code} ` : ""}
                    {picked.account_name} · 明細
                  </h2>
                  <Link className="btn btn-secondary btn-sm" href={pageHref()} scroll={false}>
                    關閉
                  </Link>
                </div>
                <p className="page-lead">
                  期初 {money(picked.opening)} + Dr {money(picked.debit)} − Cr {money(picked.credit)} = 期末 {money(picked.closing)} · {tb.entries.length} 行
                </p>
                <div className="sheet-scroll" role="region" tabIndex={0} aria-label="科目明細">
                  <table className="sheet tb-table">
                    <thead>
                      <tr>
                        <th>日期</th>
                        <th>憑證</th>
                        <th>商戶／說明</th>
                        <th>對方科目</th>
                        <th className="num">Dr</th>
                        <th className="num">Cr</th>
                        <th className="num">累計</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        let running = picked.opening;
                        return tb.entries.map((entry, index) => {
                          running += entry.side === "dr" ? entry.amount : -entry.amount;
                          const href = docHref(entry);
                          return (
                            <tr key={`${entry.ref?.tab}-${entry.ref?.id}-${entry.side}-${index}`}>
                              <td>{entry.date}</td>
                              <td>
                                {href ? (
                                  <Link className="file-link" href={href}>
                                    {entry.ref?.voucher_label || "開單據"}
                                  </Link>
                                ) : (
                                  entry.ref?.voucher_label || "—"
                                )}
                              </td>
                              <td className="sheet-clip">
                                <div>{entry.ref?.vendor || "—"}</div>
                                {entry.ref?.description ? <div className="sheet-sub">{entry.ref.description}</div> : null}
                              </td>
                              <td>
                                {entry.other_code ? `${entry.other_code} ` : ""}
                                {entry.other_name}
                              </td>
                              <td className="num">{entry.side === "dr" ? money(entry.amount) : ""}</td>
                              <td className="num">{entry.side === "cr" ? money(-entry.amount) : ""}</td>
                              <td className="num">{money(running)}</td>
                            </tr>
                          );
                        });
                      })()}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}
          </>
        ) : null}
      </div>
    </main>
  );
}
