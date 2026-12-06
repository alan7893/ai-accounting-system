import { NextResponse } from "next/server";
import { isAuthenticated, isAuthConfigured } from "@/lib/auth";

export async function requireApiAuth(): Promise<NextResponse | null> {
  if (!isAuthConfigured()) {
    return NextResponse.json(
      { error: "伺服器尚未設定 APP_PASSWORD / SESSION_SECRET。" },
      { status: 503 },
    );
  }
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "未登入。" }, { status: 401 });
  }
  return null;
}

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}
