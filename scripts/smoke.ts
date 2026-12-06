/**
 * Smoke path (no OpenAI key required):
 * create company → store a fake receipt image → save entry linked to file → list/filter.
 *
 * Usage:
 *   npx tsx scripts/smoke.ts
 */
import fs from "node:fs";
import path from "node:path";
import { createCompany, createEntry, deleteCompany, deleteEntry, listEntries } from "../src/lib/db";
import { ensureDataDirs, getUploadsDir } from "../src/lib/paths";
import { deleteUpload } from "../src/lib/storage";

async function main() {
  process.env.DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "tmp-smoke");
  ensureDataDirs();

  const company = createCompany({
    name: "煙測有限公司",
    br_number: "12345678",
    tax_id: "A123456",
    notes: "smoke test",
  });

  const fileName = `smoke_${Date.now()}.png`;
  const absolute = path.join(getUploadsDir(), fileName);
  // Minimal valid 1x1 PNG
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  fs.writeFileSync(absolute, png);

  const entry = createEntry({
    company_id: company.id,
    amount: 128.5,
    currency: "HKD",
    document_date: "2026-03-01",
    claim_day: "2026-03-02",
    nature: "交通",
    reimbursement_date: "2026-03-04",
    now: "2026-03-02T09:30:00+08:00",
    invoice_number: "SMOKE-001",
    vendor_name: "測試商戶",
    description: "煙測單據",
    file_path: fileName,
    file_name: "receipt.png",
    mime_type: "image/png",
    extraction_status: "manual",
  });

  if (entry.document_date !== "2026-03-01" || entry.claim_day !== "2026-03-02") {
    throw new Error("Smoke failed: invoice date and Claim day were conflated.");
  }
  if (entry.reimbursement_date !== "2026-03-04" || entry.claim_status !== "claimed") {
    throw new Error("Smoke failed: reimbursement date did not mark the entry claimed.");
  }
  if (entry.claimed_at !== "2026-03-02T09:30:00+08:00") {
    throw new Error("Smoke failed: first claim time was not recorded.");
  }
  if (entry.nature !== "交通") {
    throw new Error("Smoke failed: nature was not stored.");
  }

  const filtered = listEntries({
    companyId: company.id,
    dateFrom: "2026-03-01",
    dateTo: "2026-03-01",
    amountMin: 100,
    amountMax: 200,
  });
  const claimDayOnly = listEntries({
    claimDayFrom: "2026-03-02",
    claimDayTo: "2026-03-02",
  });
  const invoiceOnClaimDay = listEntries({
    dateFrom: "2026-03-02",
    dateTo: "2026-03-02",
  });
  if (!claimDayOnly.some((item) => item.id === entry.id)) {
    throw new Error("Smoke failed: Claim day filter missed the entry.");
  }
  if (invoiceOnClaimDay.some((item) => item.id === entry.id)) {
    throw new Error("Smoke failed: invoice date filter matched Claim day.");
  }

  const found = filtered.some((e) => e.id === entry.id && e.file_path === fileName);
  if (!found) {
    throw new Error("Smoke failed: entry not found after filter.");
  }

  if (!fs.existsSync(absolute)) {
    throw new Error("Smoke failed: uploaded file missing.");
  }

  deleteEntry(entry.id);
  deleteUpload(fileName);
  deleteCompany(company.id);

  console.log("SMOKE_OK");
  console.log(
    JSON.stringify(
      {
        companyId: company.id,
        entryId: entry.id,
        file: fileName,
        filteredCount: filtered.length,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
