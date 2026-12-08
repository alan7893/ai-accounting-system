import { Suspense } from "react";
import { LoginForm } from "@/components/LoginForm";
import { isAuthConfigured } from "@/lib/session";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  const configured = isAuthConfigured();

  return (
    <main className="app-shell login-shell">
      <section className="panel rise login-card">
        <p className="brand-name" style={{ fontSize: "1.7rem" }}>
          GreedNews 帳簿
        </p>
        <p className="brand-sub">inv.greednews.com</p>
        <p className="page-lead login-lead">私人存取。請輸入環境變數設定的密碼。</p>
        {!configured ? (
          <div className="banner warn">
            尚未設定 <code>APP_PASSWORD</code> 與 <code>SESSION_SECRET</code>。
            請複製 <code>.env.example</code> 為 <code>.env.local</code> 後重啟。
          </div>
        ) : (
          <Suspense fallback={<div className="banner">載入登入表單…</div>}>
            <LoginForm />
          </Suspense>
        )}
      </section>
    </main>
  );
}
