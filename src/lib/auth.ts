import { cookies } from "next/headers";
import {
  isAuthConfigured,
  SESSION_COOKIE,
  verifySessionToken,
} from "@/lib/session";

export {
  SESSION_COOKIE,
  createSessionToken,
  isAuthConfigured,
  passwordsMatch,
  sessionCookieOptions,
  verifySessionToken,
} from "@/lib/session";

export function getAppPassword(): string {
  const value = process.env.APP_PASSWORD?.trim();
  if (!value) {
    throw new Error("缺少環境變數 APP_PASSWORD。請參考 .env.example 設定。");
  }
  return value;
}

export async function isAuthenticated(): Promise<boolean> {
  if (!isAuthConfigured()) return false;
  const jar = await cookies();
  return verifySessionToken(jar.get(SESSION_COOKIE)?.value);
}
