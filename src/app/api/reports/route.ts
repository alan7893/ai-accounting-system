import { NextResponse } from "next/server";
import { jsonError, requireApiAuth } from "@/lib/api";
import { buildReport } from "@/lib/claims-db";
import { getCompany } from "@/lib/db";

export async function GET(request: Request) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  const url = new URL(request.url);
  const month = (url.searchParams.get("month") || "").trim();
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return jsonError("月份須為 YYYY-MM。");
  }

  const companyParam = url.searchParams.get("companyId");
  let companyId: number | null = null;
  if (companyParam) {
    companyId = Number(companyParam);
    if (!Number.isInteger(companyId) || companyId <= 0) {
      return jsonError("公司無效。");
    }
    if (!getCompany(companyId)) return jsonError("找不到所選公司。", 404);
  }

  try {
    const report = buildReport({ month, companyId });
    return NextResponse.json({ report });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "報告失敗。");
  }
}
