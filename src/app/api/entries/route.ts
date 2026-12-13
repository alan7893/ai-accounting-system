import { NextResponse } from "next/server";
import { jsonError, requireApiAuth } from "@/lib/api";
import { parseIsoDate } from "@/lib/claim-day";
import { listEntries } from "@/lib/db";
import type { ClaimStatus, EntrySort, MatchMode, PaymentSource, SortOrder } from "@/lib/types";

/** Legacy entries API: read-only archive after claims migration. */
export async function GET(request: Request) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  const url = new URL(request.url);
  const companyId = url.searchParams.get("companyId");
  const amountMin = url.searchParams.get("amountMin");
  const amountMax = url.searchParams.get("amountMax");
  const matchParam = url.searchParams.get("match");
  const claimParam = url.searchParams.get("claimStatus");

  let match: MatchMode | undefined;
  if (matchParam) {
    if (matchParam !== "filter" && matchParam !== "exact" && matchParam !== "similar") {
      return jsonError("搜尋方式無效。");
    }
    match = matchParam;
  }

  let claimStatus: ClaimStatus | undefined;
  if (claimParam) {
    if (claimParam !== "unclaimed" && claimParam !== "claimed") {
      return jsonError("報銷狀態無效。");
    }
    claimStatus = claimParam;
  }

  const dateFrom = readFilterDate(url.searchParams.get("dateFrom"), "發票日期");
  if (!dateFrom.ok) return jsonError(dateFrom.error);
  const dateTo = readFilterDate(url.searchParams.get("dateTo"), "發票日期");
  if (!dateTo.ok) return jsonError(dateTo.error);
  const claimDayFrom = readFilterDate(url.searchParams.get("claimDayFrom"), "報銷日");
  if (!claimDayFrom.ok) return jsonError(claimDayFrom.error);
  const claimDayTo = readFilterDate(url.searchParams.get("claimDayTo"), "報銷日");
  if (!claimDayTo.ok) return jsonError(claimDayTo.error);

  let sort: EntrySort | undefined;
  const sortParam = url.searchParams.get("sort");
  if (sortParam) {
    if (sortParam !== "document_date" && sortParam !== "reimbursement_date") {
      return jsonError("排序方式無效。");
    }
    sort = sortParam;
  }
  let order: SortOrder | undefined;
  const orderParam = url.searchParams.get("order");
  if (orderParam) {
    if (orderParam !== "asc" && orderParam !== "desc") {
      return jsonError("排序方向無效。");
    }
    order = orderParam;
  }

  let paymentSource: PaymentSource | undefined;
  const paymentParam = url.searchParams.get("paymentSource");
  if (paymentParam) {
    if (paymentParam !== "bank" && paymentParam !== "director") {
      return jsonError("支付方式無效。");
    }
    paymentSource = paymentParam;
  }

  let searchAmount: number | undefined;
  if (url.searchParams.has("searchAmount")) {
    const amount = Number(url.searchParams.get("searchAmount"));
    if (!Number.isFinite(amount)) return jsonError("搜尋金額無效。");
    searchAmount = amount;
  }

  const entries = listEntries({
    companyId: companyId ? Number(companyId) : undefined,
    dateFrom: dateFrom.value,
    dateTo: dateTo.value,
    claimDayFrom: claimDayFrom.value,
    claimDayTo: claimDayTo.value,
    amountMin: amountMin ? Number(amountMin) : undefined,
    amountMax: amountMax ? Number(amountMax) : undefined,
    q: url.searchParams.get("q") || undefined,
    claimStatus,
    match,
    searchAmount,
    sort,
    order,
    paymentSource,
  });

  return NextResponse.json({ entries });
}

export async function POST() {
  const denied = await requireApiAuth();
  if (denied) return denied;
  return jsonError("舊單據入口已關閉。請改用員工 claim、老闆 claim 或支票入數。", 410);
}

function readFilterDate(
  value: string | null,
  label: string,
): { ok: true; value?: string } | { ok: false; error: string } {
  if (!value) return { ok: true, value: undefined };
  const parsed = parseIsoDate(value);
  if (!parsed.ok || !parsed.value) return { ok: false, error: `${label}須為 YYYY-MM-DD。` };
  return { ok: true, value: parsed.value };
}
