import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  applyAlanClaimSheetRows,
  buildReport,
  createBossClaim,
  createCheque,
  createEmployeeClaim,
  hongKongToday,
  listBossClaims,
  listCheques,
  listEmployeeClaims,
  migrateEntriesToClaims,
  setBossClaimSheetRow,
  setEmployeeClaimPaidAt,
  updateBossClaim,
} from "@/lib/claims-db";
import { closeDb, createCompany, createEntry, getDb } from "@/lib/db";

describe("claims tables", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "claims-"));
    process.env.DATA_DIR = dataDir;
    closeDb();
    getDb();
  });

  afterEach(() => {
    closeDb();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("creates employee / boss / cheque rows with paid_at semantics", () => {
    const company = createCompany({ name: "測試公司" });
    const employee = createEmployeeClaim({
      employee_name: "陳大文",
      company_id: company.id,
      amount: 100,
      document_date: "2026-12-01",
      nature: "Transportation",
    });
    assert.equal(employee.employee_name, "陳大文");
    assert.equal(employee.paid_at, null);

    const marked = setEmployeeClaimPaidAt(employee.id, hongKongToday(new Date("2026-12-08T04:00:00Z")));
    assert.equal(marked?.paid_at, "2026-12-08");

    const boss = createBossClaim({
      boss_name: "Director",
      company_id: company.id,
      amount: 200,
      counter_account_code: "3000-0001",
      paid_at: "2026-12-02",
    });
    assert.equal(boss.counter_account_code, "3000-0001");
    assert.equal(boss.counter_account_name, "Director C/A");

    const cheque = createCheque({
      writer_name: "Alan",
      company_id: company.id,
      amount: 300,
      cheque_number: "001234",
      cheque_date: "2026-12-03",
      bank_account_code: "2000-0001",
    });
    assert.equal(cheque.cheque_number, "001234");
    assert.equal(cheque.bank_account_name, "BOC Bank Account");

    assert.equal(listEmployeeClaims({ paidStatus: "paid" }).length, 1);
    assert.equal(listBossClaims({ companyId: company.id }).length, 1);
    assert.equal(listCheques({ q: "Alan" }).length, 1);
  });

  it("migrates director→boss and bank→cheque with backup and legacy ids", () => {
    const company = createCompany({ name: "遷移公司" });
    const director = createEntry({
      company_id: company.id,
      amount: 55.5,
      currency: "HKD",
      document_date: "2026-11-10",
      payment_source: "director",
      counter_account_code: "3001-0001",
      reimbursement_date: "2026-11-15",
      invoice_number: "D-1",
      vendor_name: "董事店",
      file_path: "keep-me.png",
      file_name: "keep-me.png",
      mime_type: "image/png",
    });
    const bank = createEntry({
      company_id: company.id,
      amount: 88,
      currency: "HKD",
      document_date: "2026-11-11",
      payment_source: "bank",
      counter_account_code: "2000-0002",
      invoice_number: "B-1",
      file_path: "bank-file.png",
      file_name: "bank-file.png",
      mime_type: "image/png",
    });

    // Touch fake files so paths stay readable after migrate.
    const uploads = path.join(dataDir, "uploads");
    fs.mkdirSync(uploads, { recursive: true });
    fs.writeFileSync(path.join(uploads, "keep-me.png"), "x");
    fs.writeFileSync(path.join(uploads, "bank-file.png"), "y");

    const report = migrateEntriesToClaims({ backupDir: path.join(dataDir, "backups") });
    assert.equal(report.verified, true);
    assert.ok(fs.existsSync(report.backupPath));
    assert.equal(report.inserted.boss, 1);
    assert.equal(report.inserted.cheque, 1);

    const bosses = listBossClaims();
    assert.equal(bosses.length, 1);
    assert.equal(bosses[0].legacy_entry_id, director.id);
    assert.equal(bosses[0].paid_at, "2026-11-15");
    assert.equal(bosses[0].file_path, "keep-me.png");
    assert.equal(bosses[0].counter_account_code, "3001-0001");

    const cheques = listCheques();
    assert.equal(cheques.length, 1);
    assert.equal(cheques[0].legacy_entry_id, bank.id);
    assert.equal(cheques[0].cheque_number, null);
    assert.equal(cheques[0].cheque_date, null);
    assert.equal(cheques[0].bank_account_code, "2000-0002");
    assert.equal(cheques[0].file_path, "bank-file.png");

    // Idempotent re-run
    const again = migrateEntriesToClaims({ backupDir: path.join(dataDir, "backups") });
    assert.equal(again.inserted.boss, 0);
    assert.equal(again.skipped.boss, 1);
    assert.equal(again.inserted.cheque, 0);
    assert.equal(again.skipped.cheque, 1);
    assert.equal(listBossClaims().length, 1);
    assert.equal(listCheques().length, 1);

    // Original files untouched
    assert.ok(fs.existsSync(path.join(uploads, "keep-me.png")));
    assert.ok(fs.existsSync(path.join(uploads, "bank-file.png")));
  });

  it("builds a month report by document_date", () => {
    const company = createCompany({ name: "報告公司" });
    createEmployeeClaim({
      employee_name: "A",
      company_id: company.id,
      amount: 10,
      document_date: "2026-12-05",
      nature: "Telecom",
    });
    createBossClaim({
      boss_name: "B",
      company_id: company.id,
      amount: 20,
      document_date: "2026-12-06",
      nature: "Telecom",
      paid_at: "2026-12-07",
    });
    createCheque({
      writer_name: "C",
      company_id: company.id,
      amount: 30,
      document_date: "2026-11-01",
    });

    const report = buildReport({ month: "2026-12", companyId: company.id });
    assert.equal(report.totals.employee, 10);
    assert.equal(report.totals.boss, 20);
    assert.equal(report.totals.cheque, 0);
    assert.equal(report.counts.employee.unpaid, 1);
    assert.equal(report.counts.boss.paid, 1);
    assert.equal(report.byNature[0]?.nature, "Telecom");
    assert.equal(report.rows.length, 2);
    assert.equal(report.rows.find((row) => row.kind === "boss")?.voucher_no, 654);
  });

  it("assigns sequential voucher numbers starting at 654 without collisions", () => {
    const company = createCompany({ name: "憑證公司" });
    const first = createBossClaim({
      boss_name: "A",
      company_id: company.id,
      amount: 1,
    });
    const second = createBossClaim({
      boss_name: "B",
      company_id: company.id,
      amount: 2,
    });
    assert.equal(first.voucher_no, 654);
    assert.equal(second.voucher_no, 655);
    assert.equal(first.ledger_kind, "reimbursement");
    // 老闆 claim = the company pays the director, so it leaves the bank.
    assert.equal(first.counter_account_code, "2000-0001");
  });

  it("accepts an explicit historical voucher_no and continues after it", () => {
    const company = createCompany({ name: "歷史憑證" });
    const historical = createBossClaim({
      boss_name: "Hist",
      company_id: company.id,
      amount: 10,
      voucher_no: 653,
      counter_account_code: "3001-0001",
    });
    assert.equal(historical.voucher_no, 653);
    assert.equal(historical.sheet_row, 654);
    const next = createBossClaim({
      boss_name: "Next",
      company_id: company.id,
      amount: 11,
    });
    assert.equal(next.voucher_no, 654);
    assert.equal(next.sheet_row, null);
  });

  it("maps Alan claim sheet_row from the checked voucher table and allows later fill", () => {
    const company = createCompany({ name: "Sheet對照" });
    const mapped = createBossClaim({
      boss_name: "A",
      company_id: company.id,
      amount: 1,
      voucher_no: 623,
    });
    assert.equal(mapped.sheet_row, 624);

    const unmapped = createBossClaim({
      boss_name: "B",
      company_id: company.id,
      amount: 2,
      voucher_no: 655,
    });
    assert.equal(unmapped.sheet_row, null);

    const filled = setBossClaimSheetRow(unmapped.id, 999);
    assert.equal(filled?.sheet_row, 999);

    getDb()
      .prepare(`UPDATE boss_claims SET sheet_row = NULL WHERE voucher_no = 623`)
      .run();
    const report = applyAlanClaimSheetRows();
    assert.ok(report.mapped >= 500);
    assert.equal(listBossClaims().find((row) => row.voucher_no === 623)?.sheet_row, 624);
  });

  it("filters boss claims by ledger_kind and defaults Director C/A counter", () => {
    const company = createCompany({ name: "分類公司" });
    createBossClaim({
      boss_name: "報銷",
      company_id: company.id,
      amount: 5,
      ledger_kind: "reimbursement",
    });
    const director = createBossClaim({
      boss_name: "往來",
      company_id: company.id,
      amount: 7,
      ledger_kind: "director_ca",
    });
    assert.equal(director.ledger_kind, "director_ca");
    assert.equal(director.counter_account_code, "3001-0001");
    assert.equal(listBossClaims({ ledgerKind: "reimbursement" }).length, 1);
    assert.equal(listBossClaims({ ledgerKind: "director_ca" }).length, 1);
    assert.equal(listBossClaims().length, 2);
  });

  it("Director C/A rows default to Cr; a Dr row keeps a bank account", () => {
    const company = createCompany({ name: "往來方向" });
    const cr = createBossClaim({ boss_name: "董事", company_id: company.id, amount: 100, ledger_kind: "director_ca" });
    assert.equal(cr.ca_side, "cr");
    assert.equal(cr.counter_account_code, "3001-0001");
    const dr = createBossClaim({
      boss_name: "董事",
      company_id: company.id,
      amount: 40,
      ledger_kind: "director_ca",
      ca_side: "dr",
    });
    assert.equal(dr.ca_side, "dr");
    assert.notEqual(dr.counter_account_code, "3001-0001");
    const back = updateBossClaim(dr.id, { ca_side: "cr" });
    assert.equal(back?.ca_side, "cr");
    assert.equal(back?.counter_account_code, "3001-0001");
  });

  it("names boss attachments after voucher_no", () => {
    const company = createCompany({ name: "附件公司" });
    const uploads = path.join(dataDir, "uploads");
    fs.mkdirSync(uploads, { recursive: true });
    fs.writeFileSync(path.join(uploads, "temp-upload.pdf"), "%PDF-1.4");

    const claim = createBossClaim({
      boss_name: "檔案",
      company_id: company.id,
      amount: 9,
      invoice_number: "T3002",
      file_path: "temp-upload.pdf",
      file_name: "receipt.pdf",
      mime_type: "application/pdf",
    });
    assert.equal(claim.voucher_no, 654);
    assert.equal(claim.file_path, "654.pdf");
    assert.equal(claim.file_name, "654.pdf");
    assert.ok(fs.existsSync(path.join(uploads, "654.pdf")));
  });

  it("allows boss / employee / Director C/A rows with no receipt file", () => {
    const company = createCompany({ name: "無收據" });
    const boss = createBossClaim({
      boss_name: "手動",
      company_id: company.id,
      amount: 123.45,
    });
    assert.equal(boss.file_path, null);
    assert.equal(boss.voucher_no, 654);

    const director = createBossClaim({
      boss_name: "往來手動",
      company_id: company.id,
      amount: 10,
      ledger_kind: "director_ca",
    });
    assert.equal(director.file_path, null);
    assert.equal(director.voucher_no, 655);

    const employee = createEmployeeClaim({
      employee_name: "員工手動",
      company_id: company.id,
      amount: 8,
    });
    assert.equal(employee.file_path, null);
  });

  it("shares one voucher sequence between boss reimbursement and Director C/A", () => {
    const company = createCompany({ name: "共用序號" });
    const a = createBossClaim({
      boss_name: "A",
      company_id: company.id,
      amount: 1,
      ledger_kind: "reimbursement",
    });
    const b = createBossClaim({
      boss_name: "B",
      company_id: company.id,
      amount: 2,
      ledger_kind: "director_ca",
    });
    const c = createBossClaim({
      boss_name: "C",
      company_id: company.id,
      amount: 3,
      ledger_kind: "reimbursement",
    });
    assert.deepEqual([a.voucher_no, b.voucher_no, c.voucher_no], [654, 655, 656]);
  });

  it("stores and filters 有保養 on claim rows", () => {
    const company = createCompany({ name: "保養公司" });
    const uploads = path.join(dataDir, "uploads");
    fs.mkdirSync(uploads, { recursive: true });
    fs.writeFileSync(path.join(uploads, "phone.jpg"), "x");

    createBossClaim({
      boss_name: "有保養",
      company_id: company.id,
      amount: 9999,
      file_path: "phone.jpg",
      file_name: "phone.jpg",
      mime_type: "image/jpeg",
      has_warranty: true,
    });
    createBossClaim({
      boss_name: "無保養",
      company_id: company.id,
      amount: 50,
      has_warranty: false,
    });
    createEmployeeClaim({
      employee_name: "員工有保養",
      company_id: company.id,
      amount: 100,
      has_warranty: true,
    });

    assert.equal(listBossClaims({ hasWarranty: true }).length, 1);
    assert.equal(listBossClaims({ hasWarranty: false }).length, 1);
    assert.equal(listEmployeeClaims({ hasWarranty: true }).length, 1);
    assert.equal(listBossClaims({ hasWarranty: true })[0]?.has_warranty, true);
  });
});
