import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import Database from "better-sqlite3";
import { closeDb, createCompany, createEntry, listEntries, setClaimStatus, updateEntry } from "./db";

test("Claim day stays separate from the invoice date, claim status, and search in the ledger", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-"));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  closeDb();

  try {
    const company = createCompany({ name: "星巴克咖啡（香港）" });
    const other = createCompany({ name: "其他公司" });

    const receipt = createEntry({
      company_id: company.id,
      amount: 100,
      currency: "HKD",
      document_date: "2026-03-01",
      claim_day: "2026-03-15",
      nature: "餐飲",
      vendor_name: "星巴克銅鑼灣",
      invoice_number: "INV-100",
      description: "下午茶",
      claim_status: "unclaimed",
      now: "2026-01-01T00:00:00+08:00",
    });

    assert.equal(receipt.document_date, "2026-03-01");
    assert.equal(receipt.claim_day, "2026-03-15");
    assert.equal(receipt.nature, "餐飲");
    assert.equal(receipt.claim_status, "unclaimed");
    assert.equal(receipt.claimed_at, null);

    const onInvoiceDay = listEntries({ dateFrom: "2026-03-01", dateTo: "2026-03-01" });
    const onClaimDayAsInvoice = listEntries({ dateFrom: "2026-03-15", dateTo: "2026-03-15" });
    const onClaimDay = listEntries({ claimDayFrom: "2026-03-15", claimDayTo: "2026-03-15" });
    assert.equal(onInvoiceDay.some((entry) => entry.id === receipt.id), true);
    assert.equal(onClaimDayAsInvoice.some((entry) => entry.id === receipt.id), false);
    assert.equal(onClaimDay.some((entry) => entry.id === receipt.id), true);

    const claimed = updateEntry(receipt.id, {
      company_id: company.id,
      amount: 100,
      currency: "HKD",
      document_date: "2026-03-01",
      claim_day: "2026-03-15",
      nature: "餐飲",
      claim_status: "claimed",
      now: "2026-02-01T08:15:00+08:00",
    });
    assert.equal(claimed?.claim_status, "claimed");
    assert.equal(claimed?.claimed_at, "2026-02-01T08:15:00+08:00");

    const toggledOff = updateEntry(receipt.id, {
      company_id: company.id,
      amount: 100,
      currency: "HKD",
      document_date: "2026-03-01",
      claim_day: "2026-03-15",
      nature: "餐飲",
      claim_status: "unclaimed",
      now: "2026-04-09T21:00:00+08:00",
    });
    assert.equal(toggledOff?.claim_status, "unclaimed");
    assert.equal(toggledOff?.claimed_at, "2026-02-01T08:15:00+08:00");

    const toggledOn = updateEntry(receipt.id, {
      company_id: company.id,
      amount: 100,
      currency: "HKD",
      document_date: "2026-03-01",
      claim_day: "2026-03-15",
      nature: "餐飲",
      description: "已改說明",
      claim_status: "claimed",
      now: "2026-05-01T09:00:00+08:00",
    });
    assert.equal(toggledOn?.description, "已改說明");
    assert.equal(toggledOn?.claimed_at, "2026-02-01T08:15:00+08:00");

    createEntry({
      company_id: other.id,
      amount: 108,
      currency: "HKD",
      document_date: "2026-03-02",
      claim_day: "2026-03-02",
      nature: "文具",
      vendor_name: "星巴克咖啡（香港）",
      claim_status: "unclaimed",
    });

    const exact = listEntries({ match: "exact", q: "星巴克咖啡（香港）", searchAmount: 100 });
    assert.deepEqual(
      exact.map((entry) => entry.id),
      [receipt.id],
    );

    const partial = listEntries({ match: "exact", q: "星巴克", searchAmount: 100 });
    assert.equal(partial.length, 0);

    const similar = listEntries({ match: "similar", q: "星巴克", searchAmount: 100 });
    assert.deepEqual(
      similar.map((entry) => entry.company_name),
      ["星巴克咖啡（香港）"],
    );

    const vendorOnly = listEntries({ match: "similar", q: "星巴克", companyId: other.id });
    assert.equal(vendorOnly.length, 0);

    const keyword = listEntries({ q: "餐飲" });
    assert.equal(keyword.some((entry) => entry.id === receipt.id), true);

    const unclaimed = listEntries({ claimStatus: "unclaimed" });
    assert.equal(unclaimed.some((entry) => entry.id === receipt.id), false);
    const claimedRows = listEntries({ claimStatus: "claimed" });
    assert.equal(claimedRows.some((entry) => entry.id === receipt.id), true);

    const statusOff = setClaimStatus(receipt.id, "unclaimed", "2026-06-01T01:02:03+08:00");
    assert.equal(statusOff?.claim_status, "unclaimed");
    assert.equal(statusOff?.claimed_at, "2026-02-01T08:15:00+08:00");
    assert.equal(statusOff?.claim_day, "2026-03-15");
    assert.equal(statusOff?.document_date, "2026-03-01");
    const statusOn = setClaimStatus(receipt.id, "claimed", "2026-07-01T01:02:03+08:00");
    assert.equal(statusOn?.claim_status, "claimed");
    assert.equal(statusOn?.claimed_at, "2026-02-01T08:15:00+08:00");
    assert.equal(statusOn?.claim_day, "2026-03-15");
  } finally {
    closeDb();
    process.env.DATA_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-legacy-"));
  process.env.DATA_DIR = legacyDir;
  closeDb();
  try {
    const raw = new Database(path.join(legacyDir, "ledger.sqlite"));
    raw.exec(`
      CREATE TABLE companies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        br_number TEXT,
        tax_id TEXT,
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
        amount REAL NOT NULL,
        currency TEXT NOT NULL DEFAULT 'HKD',
        document_date TEXT,
        invoice_number TEXT,
        vendor_name TEXT,
        description TEXT,
        file_path TEXT,
        file_name TEXT,
        mime_type TEXT,
        extraction_status TEXT NOT NULL DEFAULT 'manual',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO companies (name) VALUES ('舊公司');
      INSERT INTO entries (company_id, amount, currency, document_date)
      VALUES (1, 12, 'HKD', '2025-01-01');
    `);
    raw.close();

    const [legacy] = listEntries({});
    assert.equal(legacy?.document_date, "2025-01-01");
    assert.equal(legacy?.claim_day, null);
    assert.equal(legacy?.nature, null);
    assert.equal(legacy?.claim_status, "unclaimed");
    assert.equal(legacy?.claimed_at, null);

    const claimedLegacy = updateEntry(legacy.id, {
      company_id: legacy.company_id,
      amount: 12,
      currency: "HKD",
      document_date: "2025-01-01",
      claim_status: "claimed",
      now: "2026-02-02T03:04:05+08:00",
    });
    assert.equal(claimedLegacy?.claimed_at, "2026-02-02T03:04:05+08:00");
    assert.equal(claimedLegacy?.claim_day, null);
    assert.equal(claimedLegacy?.document_date, "2025-01-01");
  } finally {
    closeDb();
    process.env.DATA_DIR = previous;
    fs.rmSync(legacyDir, { recursive: true, force: true });
  }
});
