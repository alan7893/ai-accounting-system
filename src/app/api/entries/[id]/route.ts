import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireApiAuth } from "@/lib/api";
import { parseIsoDate } from "@/lib/claim-day";
import { deleteEntry, getCompany, getEntry, setClaimStatus, updateEntry } from "@/lib/db";
import { deleteUpload } from "@/lib/storage";

const entrySchema = z.object({
  company_id: z.coerce.number().int().positive(),
  amount: z.coerce.number().finite(),
  currency: z.string().trim().min(1).default("HKD"),
  document_date: z.string().trim().optional().nullable(),
  claim_day: z.string().trim().optional().nullable(),
  nature: z.string().trim().max(100, "性質請少於 100 字。").optional().nullable(),
  claim_status: z.enum(["unclaimed", "claimed"]).optional(),
  invoice_number: z.string().trim().optional().nullable(),
  vendor_name: z.string().trim().optional().nullable(),
  description: z.string().trim().optional().nullable(),
});

const claimSchema = z.object({
  claim_status: z.enum(["unclaimed", "claimed"]),
});

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的記錄 ID。");
  const entry = getEntry(id);
  if (!entry) return jsonError("找不到此記錄。", 404);
  return NextResponse.json({ entry });
}

export async function PUT(request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的記錄 ID。");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("無效的 JSON。");
  }

  const parsed = entrySchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "資料無效。");
  }
  const documentDate = normalizeUpdateDate(parsed.data.document_date);
  if (!documentDate.ok) return jsonError("發票日期須為 YYYY-MM-DD。");
  const claimDay = normalizeUpdateDate(parsed.data.claim_day);
  if (!claimDay.ok) return jsonError("報銷日須為 YYYY-MM-DD。");
  if (!getCompany(parsed.data.company_id)) {
    return jsonError("找不到所選公司。", 404);
  }

  const entry = updateEntry(id, {
    ...parsed.data,
    document_date: documentDate.value,
    claim_day: claimDay.value,
  });
  if (!entry) return jsonError("找不到此記錄。", 404);
  return NextResponse.json({ entry });
}

export async function PATCH(request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的記錄 ID。");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("無效的 JSON。");
  }

  const parsed = claimSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "報銷狀態無效。");
  }
  const entry = setClaimStatus(id, parsed.data.claim_status);
  if (!entry) return jsonError("找不到此記錄。", 404);
  return NextResponse.json({ entry });
}

export async function DELETE(_request: Request, { params }: Params) {
  const denied = await requireApiAuth();
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return jsonError("無效的記錄 ID。");
  const existing = deleteEntry(id);
  if (!existing) return jsonError("找不到此記錄。", 404);
  deleteUpload(existing.file_path);
  return NextResponse.json({ ok: true });
}

function normalizeUpdateDate(
  value: string | null | undefined,
): { ok: true; value: string | null | undefined } | { ok: false } {
  if (value === undefined) return { ok: true, value: undefined };
  const parsed = parseIsoDate(value);
  if (!parsed.ok) return { ok: false };
  return { ok: true, value: parsed.value };
}
