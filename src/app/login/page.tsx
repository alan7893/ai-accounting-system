import { Suspense } from "react";
import { LoginForm } from "@/components/LoginForm";
import { isAuthConfigured } from "@/lib/session";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  const configured = isAuthConfigured();

  return (
    <main
      className="app-shell"
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
      }}
    >
      <section
        className="panel rise"
        style={{
          width: "min(440px, 100%)",
          padding: "1.6rem 1.35rem",
          borderRadius: "1.15rem",
        }}
      >
        <p
          style={{
            margin: 0,
            fontFamily: "var(--font-display), serif",
            fontSize: "1.85rem",
            color: "var(--brand-deep)",
          }}
        >
          GreedNews 帳簿
        </p>
        <p style={{ margin: "0.45rem 0 1.2rem", color: "var(--muted)" }}>
          私人存取。請輸入環境變數設定的密碼。
        </p>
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
