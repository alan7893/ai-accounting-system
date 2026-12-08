import Link from "next/link";

export const dynamic = "force-dynamic";

const ENTRY_LINKS = [
  { href: "/employee-claims/new", title: "員工 claim", desc: "員工報銷，含報銷日（相片拍攝日）" },
  { href: "/boss-claims/new", title: "老闆 claim", desc: "老闆墊支，董事往來帳戶" },
  { href: "/cheques/new", title: "支票", desc: "支票付款單據，號碼與日期可稍後補填" },
] as const;

export default function LegacyNewEntryPage() {
  return (
    <main className="app-shell">
      <section className="panel rise card-pad">
        <h1 className="page-title">新增單據</h1>
        <p className="page-lead" style={{ marginBottom: "1.25rem" }}>
          請選擇要建立嘅單據類型。舊版「銀行支付／董事墊支」表單已改為以下三個入口。
        </p>
        <div style={{ display: "grid", gap: "0.85rem" }}>
          {ENTRY_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="btn btn-secondary"
              style={{ textAlign: "left", padding: "1rem 1.1rem", display: "block" }}
            >
              <strong style={{ display: "block", fontSize: "1.05rem" }}>{item.title}</strong>
              <span style={{ color: "var(--muted)", fontSize: "0.92rem" }}>{item.desc}</span>
            </Link>
          ))}
        </div>
        <p className="field-note" style={{ marginTop: "1.25rem" }}>
          <Link href="/">返回單據列表</Link>
        </p>
      </section>
    </main>
  );
}