import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { listBossClaims } from "@/lib/claims-db";
import { closeDb, createCompany, getDb } from "@/lib/db";
import { importBossClaimsFromManifest } from "@/lib/import-boss-claims";

describe("import boss claims from local manifest", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "boss-import-"));
    process.env.DATA_DIR = dataDir;
    closeDb();
    getDb();
  });

  afterEach(() => {
    closeDb();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("imports JSON rows idempotently, copies shared attachments, and backs up the db", () => {
    createCompany({ name: "匯入公司" });
    const sourceDir = path.join(dataDir, "source");
    fs.mkdirSync(sourceDir, { recursive: true });
    const shared = path.join(sourceDir, "shared.jpg");
    fs.writeFileSync(shared, "fake-image");
    const solo = path.join(sourceDir, "solo.pdf");
    fs.writeFileSync(solo, "%PDF");

    const manifestPath = path.join(dataDir, "manifest.json");
    fs.writeFileSync(
      manifestPath,
      JSON.stringify([
        {
          voucher_no: 246,
          document_date: "2024-01-02",
          vendor: "Shop A",
          nature: "Meals",
          details: "Lunch",
          amount: 100,
          claim_date: "2024-01-10",
          attachment_path: shared,
        },
        {
          voucher_no: 247,
          document_date: "2024-01-03",
          vendor: "Shop B",
          category: "Taxi",
          details: "Ride",
          amount: 50.5,
          paid_at: "2024-01-11",
          attachment_path: shared,
        },
        {
          voucher_no: 248,
          document_date: "2024-01-04",
          vendor: "Shop C",
          amount: 20,
          claim_date: "2024-01-12",
          attachment_path: solo,
        },
        {
          voucher_no: 249,
          document_date: "2024-01-05",
          vendor: "No Photo",
          amount: 5,
          claim_date: "2024-01-13",
        },
      ]),
    );

    const report = importBossClaimsFromManifest({
      manifestPath,
      backupDir: path.join(dataDir, "backups"),
    });
    assert.equal(report.inserted, 4);
    assert.equal(report.skipped, 0);
    assert.equal(report.missingPhotos, 1);
    assert.equal(report.insertedAmount, 175.5);
    assert.ok(fs.existsSync(report.backupPath));

    const uploads = path.join(dataDir, "uploads");
    assert.ok(fs.existsSync(path.join(uploads, "246.jpg")));
    assert.ok(fs.existsSync(path.join(uploads, "247.jpg")));
    assert.ok(fs.existsSync(path.join(uploads, "248.pdf")));
    assert.equal(fs.readFileSync(path.join(uploads, "246.jpg"), "utf8"), "fake-image");
    assert.equal(fs.readFileSync(path.join(uploads, "247.jpg"), "utf8"), "fake-image");

    const rows = listBossClaims({ ledgerKind: "reimbursement" });
    assert.equal(rows.length, 4);
    const byVoucher = new Map(rows.map((row) => [row.voucher_no, row]));
    assert.equal(byVoucher.get(246)?.file_path, "246.jpg");
    assert.equal(byVoucher.get(247)?.file_path, "247.jpg");
    assert.equal(byVoucher.get(248)?.paid_at, "2024-01-12");
    assert.equal(byVoucher.get(249)?.file_path, null);
    assert.equal(byVoucher.get(246)?.counter_account_code, "3001-0001");

    const again = importBossClaimsFromManifest({
      manifestPath,
      backupDir: path.join(dataDir, "backups"),
    });
    assert.equal(again.inserted, 0);
    assert.equal(again.skipped, 4);
    assert.equal(listBossClaims().length, 4);
  });
});
