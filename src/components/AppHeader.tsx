"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

const links = [
  { href: "/", label: "單據" },
  { href: "/bank", label: "月結單" },
  { href: "/reports", label: "報告" },
  { href: "/trial-balance", label: "TB" },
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
    <header className="site-header">
      <div className="site-header-inner">
        <div className="brand-lockup">
          <p className="brand-name">GreedNews 帳簿</p>
          <p className="brand-sub">inv.greednews.com</p>
        </div>
        <nav className="nav-scroll" aria-label="主要">
          {links.map((link) => {
            const active = link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className="nav-link"
                aria-current={active ? "page" : undefined}
              >
                {link.label}
              </Link>
            );
          })}
          <button type="button" className="nav-link" onClick={logout}>
            登出
          </button>
        </nav>
      </div>
    </header>
  );
}
