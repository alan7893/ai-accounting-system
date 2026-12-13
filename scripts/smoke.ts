/**
 * Smoke path (no OpenAI key required):
 * create company → store fake receipt → employee/boss/cheque claims → report → migrate legacy entries.
 *
 * Usage:
 *   npx tsx scripts/smoke.ts
 */
import fs from "node:fs";
import path from "node:path";
import {
  buildReport,
  createBossClaim,
  createCheque,
  createEmployeeClaim,
  deleteBossClaim,
  deleteCheque,
  deleteEmployeeClaim,
  listBossClaims,
  listCheques,
  listEmployeeClaims,
  migrateEntriesToClaims,
  setEmployeeClaimPaidAt,
} from "../src/lib/claims-db";
import {
  closeDb,
  createCompany,
  createEntry,
  deleteCompany,
  deleteEntry,
} from "../src/lib/db";
import { ensureDataDirs, getUploadsDir } from "../src/lib/paths";
import { deleteUpload } from "../src/lib/storage";

async function main() {
  process.env.DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "tmp-smoke");
  ensureDataDirs();
  closeDb();

  const company = createCompany({
    name: "煙測有限公司",
    br_number: "12345678",
    tax_id: "A123456",
    notes: "smoke test",
  });

  const fileName = `smoke_${Date.now()}.png`;
  const absolute = path.join(getUploadsDir(), fileName);
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  fs.writeFileSync(absolute, png);

  const employee = createEmployeeClaim({
    employee_name: "陳大文",
    company_id: company.id,
    amount: 128.5,
    currency: "HKD",
    document_date: "2026-03-01",
    claim_day: "2026-03-02",
    nature: "Transportation",
    invoice_number: "SMOKE-E-001",
    vendor_name: "測試商戶",
    description: "員工煙測",
    file_path: fileName,
    file_name: "receipt.png",
    mime_type: "image/png",
    extraction_status: "manual",
  });

  if (employee.document_date !== "2026-03-01" || employee.claim_day !== "2026-03-02") {
    throw new Error("Smoke failed: invoice date and claim day were conflated.");
  }
  if (employee.paid_at !== null) {
    throw new Error("Smoke failed: new employee claim should be unpaid.");
  }

  const paid = setEmployeeClaimPaidAt(employee.id, "2026-03-04");
  if (paid?.paid_at !== "2026-03-04") {
    throw new Error("Smoke failed: paid_at was not set.");
  }

  const boss = createBossClaim({
    boss_name: "Alan",
    company_id: company.id,
    amount: 50,
    document_date: "2026-03-05",
    counter_account_code: "3000-0001",
  });
  const cheque = createCheque({
    writer_name: "開票人",
    company_id: company.id,
    amount: 75,
    document_date: "2026-03-06",
    cheque_number: "CHK-9",
    cheque_date: "2026-03-07",
    bank_account_code: "2000-0001",
  });

  if (cheque.cheque_number !== "CHK-9" || cheque.cheque_date !== "2026-03-07") {
    throw new Error("Smoke failed: cheque fields missing.");
  }

  const report = buildReport({ month: "2026-03", companyId: company.id });
  if (report.totals.employee !== 128.5 || report.totals.boss !== 50 || report.totals.cheque !== 75) {
    throw new Error("Smoke failed: report totals incorrect.");
  }
  if (report.counts.employee.paid !== 1 || report.counts.boss.unpaid !== 1) {
    throw new Error("Smoke failed: report paid/unpaid counts incorrect.");
  }

  // Legacy entry migration path
  const legacyDirector = createEntry({
    company_id: company.id,
    amount: 11,
    currency: "HKD",
    document_date: "2026-02-01",
    payment_source: "director",
    counter_account_code: "3001-0001",
    reimbursement_date: "2026-02-02",
    invoice_number: "LEGACY-D",
  });
  const legacyBank = createEntry({
    company_id: company.id,
    amount: 22,
    currency: "HKD",
    document_date: "2026-02-03",
    payment_source: "bank",
    counter_account_code: "2000-0002",
    invoice_number: "LEGACY-B",
  });

  const migration = migrateEntriesToClaims({
    backupDir: path.join(process.env.DATA_DIR, "backups"),
  });
  if (!migration.verified) {
    throw new Error(`Smoke failed: migration verify failed: ${migration.messages.join("; ")}`);
  }
  if (!fs.existsSync(migration.backupPath)) {
    throw new Error("Smoke failed: DB backup missing.");
  }

  const migratedBoss = listBossClaims({ q: "LEGACY-D" });
  const migratedCheque = listCheques({ q: "LEGACY-B" });
  if (migratedBoss.length < 1 || migratedBoss[0].legacy_entry_id !== legacyDirector.id) {
    throw new Error("Smoke failed: director entry not migrated to boss_claims.");
  }
  if (migratedCheque.length < 1 || migratedCheque[0].legacy_entry_id !== legacyBank.id) {
    throw new Error("Smoke failed: bank entry not migrated to cheques.");
  }
  if (migratedBoss[0].paid_at !== "2026-02-02") {
    throw new Error("Smoke failed: paid_at not copied from reimbursement_date.");
  }
  if (migratedCheque[0].cheque_number != null) {
    throw new Error("Smoke failed: migrated cheque should have empty cheque_number.");
  }

  // Cleanup new claim rows (do not delete migrated files shared with entries)
  deleteEmployeeClaim(employee.id);
  deleteUpload(employee.file_path);
  deleteBossClaim(boss.id);
  deleteCheque(cheque.id);
  deleteEntry(legacyDirector.id);
  deleteEntry(legacyBank.id);
  // leave migrated rows; wipe company only if empty — delete migrated first
  for (const row of listBossClaims({ companyId: company.id })) deleteBossClaim(row.id);
  for (const row of listCheques({ companyId: company.id })) deleteCheque(row.id);
  for (const row of listEmployeeClaims({ companyId: company.id })) {
    deleteEmployeeClaim(row.id);
    deleteUpload(row.file_path);
  }
  deleteCompany(company.id);
  closeDb();

  console.log("SMOKE_OK");
  console.log(
    JSON.stringify(
      {
        companyId: company.id,
        employeeId: employee.id,
        bossId: boss.id,
        chequeId: cheque.id,
        reportTotals: report.totals,
        migration,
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
