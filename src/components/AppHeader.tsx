"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

const links = [
  { href: "/", label: "單據" },
  { href: "/entries/new", label: "新增單據" },
  { href: "/companies", label: "公司" },
  { href: "/settings", label: "設定" },
];

export function AppHeader() {
  const pathname = usePathname();
  const router = useRouter();

  if (pathname === "/login") return null;

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="app-shell rise" style={{ paddingBottom: 0 }}>
      <div
        className="panel"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "0.85rem",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0.95rem 1.1rem",
          borderRadius: "1rem",
        }}
      >
        <div>
          <p
            style={{
              margin: 0,
              fontFamily: "var(--font-display), serif",
              fontSize: "1.35rem",
              letterSpacing: "0.02em",
              color: "var(--brand-deep)",
            }}
          >
            GreedNews 帳簿
          </p>
          <p style={{ margin: "0.15rem 0 0", color: "var(--muted)", fontSize: "0.85rem" }}>
            invoice.greednews.com · 私人收據／發票記錄
          </p>
        </div>
        <nav style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem", alignItems: "center" }}>
          {links.map((link) => {
            const active =
              link.href === "/"
                ? pathname === "/"
                : pathname.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className="btn btn-secondary"
                style={{
                  background: active ? "rgba(15, 92, 76, 0.1)" : undefined,
                  borderColor: active ? "var(--brand)" : undefined,
                  color: active ? "var(--brand-deep)" : undefined,
                  padding: "0.55rem 0.85rem",
                }}
              >
                {link.label}
              </Link>
            );
          })}
          <button type="button" className="btn btn-secondary" onClick={logout}>
            登出
          </button>
        </nav>
      </div>
    </header>
  );
}
