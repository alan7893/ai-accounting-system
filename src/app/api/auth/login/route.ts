import { NextResponse } from "next/server";
import {
  createSessionToken,
  getAppPassword,
  isAuthConfigured,
  passwordsMatch,
  sessionCookieOptions,
} from "@/lib/auth";

export async function POST(request: Request) {
  if (!isAuthConfigured()) {
    return NextResponse.json(
      { error: "伺服器尚未設定 APP_PASSWORD / SESSION_SECRET。" },
      { status: 503 },
    );
  }

  let body: { password?: string };
  try {
    body = (await request.json()) as { password?: string };
  } catch {
    return NextResponse.json({ error: "請提供密碼。" }, { status: 400 });
  }

  const password = body.password ?? "";
  if (!passwordsMatch(password, getAppPassword())) {
    return NextResponse.json({ error: "密碼不正確。" }, { status: 401 });
  }

  const token = createSessionToken();
  const response = NextResponse.json({ ok: true });
  const opts = sessionCookieOptions(token);
  response.cookies.set(opts.name, opts.value, opts);
  return response;
}
