import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import Database from "better-sqlite3";
import {
  closeDb,
  createCompany,
  createEntry,
  listEntries,
  setReimbursementDate,
  updateEntry,
} from "./db";

describe("ledger dates", { concurrency: 1 }, () => {
test("Claim day stays separate from the invoice date, reimbursement date, and search", () => {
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
      now: "2026-01-01T00:00:00+08:00",
    });

    assert.equal(receipt.document_date, "2026-03-01");
    assert.equal(receipt.claim_day, "2026-03-15");
    assert.equal(receipt.nature, "餐飲");
    assert.equal(receipt.reimbursement_date, null);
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
      reimbursement_date: "2026-02-03",
      now: "2026-02-01T08:15:00+08:00",
    });
    assert.equal(claimed?.reimbursement_date, "2026-02-03");
    assert.equal(claimed?.claim_status, "claimed");
    assert.equal(claimed?.claimed_at, "2026-02-01T08:15:00+08:00");
    assert.equal(claimed?.claim_day, "2026-03-15");

    const cleared = updateEntry(receipt.id, {
      company_id: company.id,
      amount: 100,
      currency: "HKD",
      document_date: "2026-03-01",
      claim_day: "2026-03-15",
      nature: "餐飲",
      reimbursement_date: null,
      now: "2026-04-09T21:00:00+08:00",
    });
    assert.equal(cleared?.reimbursement_date, null);
    assert.equal(cleared?.claim_status, "unclaimed");
    assert.equal(cleared?.claimed_at, "2026-02-01T08:15:00+08:00");
    assert.equal(cleared?.claim_day, "2026-03-15");

    const claimedAgain = updateEntry(receipt.id, {
      company_id: company.id,
      amount: 100,
      currency: "HKD",
      document_date: "2026-03-01",
      claim_day: "2026-03-15",
      nature: "餐飲",
      description: "已改說明",
      reimbursement_date: "2026-05-20",
      now: "2026-05-01T09:00:00+08:00",
    });
    assert.equal(claimedAgain?.description, "已改說明");
    assert.equal(claimedAgain?.reimbursement_date, "2026-05-20");
    assert.equal(claimedAgain?.claim_status, "claimed");
    assert.equal(claimedAgain?.claimed_at, "2026-02-01T08:15:00+08:00");
    assert.equal(claimedAgain?.claim_day, "2026-03-15");

    createEntry({
      company_id: other.id,
      amount: 108,
      currency: "HKD",
      document_date: "2026-03-02",
      claim_day: "2026-03-02",
      nature: "文具",
      vendor_name: "星巴克咖啡（香港）",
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

    const statusOff = setReimbursementDate(receipt.id, null, "2026-06-01T01:02:03+08:00");
    assert.equal(statusOff?.reimbursement_date, null);
    assert.equal(statusOff?.claim_status, "unclaimed");
    assert.equal(statusOff?.claimed_at, "2026-02-01T08:15:00+08:00");
    assert.equal(statusOff?.claim_day, "2026-03-15");
    assert.equal(statusOff?.document_date, "2026-03-01");
    const statusOn = setReimbursementDate(
      receipt.id,
      "2026-06-06",
      "2026-07-01T01:02:03+08:00",
    );
    assert.equal(statusOn?.reimbursement_date, "2026-06-06");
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
    assert.equal(legacy?.reimbursement_date, null);
    assert.equal(legacy?.claim_status, "unclaimed");
    assert.equal(legacy?.claimed_at, null);

    const claimedLegacy = updateEntry(legacy.id, {
      company_id: legacy.company_id,
      amount: 12,
      currency: "HKD",
      document_date: "2025-01-01",
      reimbursement_date: "2026-02-02",
      now: "2026-02-02T03:04:05+08:00",
    });
    assert.equal(claimedLegacy?.reimbursement_date, "2026-02-02");
    assert.equal(claimedLegacy?.claim_status, "claimed");
    assert.equal(claimedLegacy?.claimed_at, "2026-02-02T03:04:05+08:00");
    assert.equal(claimedLegacy?.claim_day, null);
    assert.equal(claimedLegacy?.document_date, "2025-01-01");
  } finally {
    closeDb();
    process.env.DATA_DIR = previous;
    fs.rmSync(legacyDir, { recursive: true, force: true });
  }
});

test("entries sort by reimbursement date with undated rows last", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-sort-"));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  closeDb();
  try {
    const company = createCompany({ name: "排序公司" });
    const early = createEntry({
      company_id: company.id,
      amount: 10,
      currency: "HKD",
      document_date: "2026-05-01",
      claim_day: "2026-05-02",
      reimbursement_date: "2026-01-10",
      now: "2026-01-10T09:00:00+08:00",
    });
    const later = createEntry({
      company_id: company.id,
      amount: 20,
      currency: "HKD",
      document_date: "2026-01-01",
      claim_day: "2026-01-02",
      reimbursement_date: "2026-04-02",
      now: "2026-04-02T09:00:00+08:00",
    });
    const open = createEntry({
      company_id: company.id,
      amount: 30,
      currency: "HKD",
      document_date: "2026-03-01",
      claim_day: "2026-04-02",
    });

    assert.deepEqual(
      listEntries({}).map((entry) => entry.id),
      [early.id, open.id, later.id],
    );
    assert.deepEqual(
      listEntries({ sort: "reimbursement_date", order: "desc" }).map((entry) => entry.id),
      [later.id, early.id, open.id],
    );
    assert.deepEqual(
      listEntries({ sort: "reimbursement_date", order: "asc" }).map((entry) => entry.id),
      [early.id, later.id, open.id],
    );
    assert.equal(open.reimbursement_date, null);
    assert.equal(open.claim_status, "unclaimed");
    assert.equal(early.claim_day, "2026-05-02");
    assert.notEqual(early.claim_day, early.reimbursement_date);
  } finally {
    closeDb();
    process.env.DATA_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("existing claimed rows take a Hong Kong reimbursement date and unclaimed rows stay empty", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-migrate-"));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  closeDb();
  try {
    const raw = new Database(path.join(dir, "ledger.sqlite"));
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
        claim_day TEXT,
        nature TEXT,
        claim_status TEXT NOT NULL DEFAULT 'unclaimed',
        claimed_at TEXT,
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
    `);
    const insert = raw.prepare(`
      INSERT INTO entries (
        company_id, amount, currency, document_date, claim_day, nature, claim_status, claimed_at
      ) VALUES (1, @amount, 'HKD', @document_date, @claim_day, @nature, @claim_status, @claimed_at)
    `);
    const claimed = Number(
      insert.run({
        amount: 10,
        document_date: "2025-12-01",
        claim_day: "2025-12-02",
        nature: "餐飲",
        claim_status: "claimed",
        claimed_at: "2026-02-01T16:30:00Z",
      }).lastInsertRowid,
    );
    const toggledOff = Number(
      insert.run({
        amount: 11,
        document_date: "2025-11-01",
        claim_day: "2025-11-03",
        nature: "交通",
        claim_status: "unclaimed",
        claimed_at: "2026-01-15T10:00:00+08:00",
      }).lastInsertRowid,
    );
    const claimedWithoutTime = Number(
      insert.run({
        amount: 12,
        document_date: "2025-10-01",
        claim_day: "2026-03-15",
        nature: "文具",
        claim_status: "claimed",
        claimed_at: null,
      }).lastInsertRowid,
    );
    const claimedGarbage = Number(
      insert.run({
        amount: 13,
        document_date: "2025-09-01",
        claim_day: "2025-09-02",
        nature: null,
        claim_status: "claimed",
        claimed_at: "not-a-date",
      }).lastInsertRowid,
    );
    raw.close();

    const migrated = listEntries({});
    const byId = new Map(migrated.map((entry) => [entry.id, entry]));

    assert.equal(byId.get(claimed)?.reimbursement_date, "2026-02-02");
    assert.equal(byId.get(claimed)?.claim_status, "claimed");
    assert.equal(byId.get(claimed)?.claimed_at, "2026-02-01T16:30:00Z");
    assert.equal(byId.get(claimed)?.claim_day, "2025-12-02");
    assert.equal(byId.get(claimed)?.document_date, "2025-12-01");

    assert.equal(byId.get(toggledOff)?.reimbursement_date, null);
    assert.equal(byId.get(toggledOff)?.claim_status, "unclaimed");
    assert.equal(byId.get(toggledOff)?.claimed_at, "2026-01-15T10:00:00+08:00");
    assert.equal(byId.get(toggledOff)?.claim_day, "2025-11-03");

    assert.equal(byId.get(claimedWithoutTime)?.reimbursement_date, null);
    assert.equal(byId.get(claimedWithoutTime)?.claim_day, "2026-03-15");
    assert.notEqual(byId.get(claimedWithoutTime)?.reimbursement_date, "2026-03-15");
    assert.equal(byId.get(claimedWithoutTime)?.claim_status, "unclaimed");

    assert.equal(byId.get(claimedGarbage)?.reimbursement_date, null);
    assert.equal(byId.get(claimedGarbage)?.claim_status, "unclaimed");

    const edited = new Database(path.join(dir, "ledger.sqlite"));
    edited
      .prepare(`UPDATE entries SET reimbursement_date = '2020-01-01' WHERE id = ?`)
      .run(claimed);
    edited.close();
    closeDb();

    const kept = listEntries({}).find((entry) => entry.id === claimed);
    assert.equal(kept?.reimbursement_date, "2020-01-01");
    assert.equal(kept?.claim_status, "claimed");

    const cleared = setReimbursementDate(claimed, null, "2026-08-01T00:00:00+08:00");
    assert.equal(cleared?.reimbursement_date, null);
    assert.equal(cleared?.claim_status, "unclaimed");
    assert.equal(cleared?.claimed_at, "2026-02-01T16:30:00Z");
    closeDb();
    const afterRestart = listEntries({}).find((entry) => entry.id === claimed);
    assert.equal(afterRestart?.reimbursement_date, null);
    assert.equal(afterRestart?.claim_status, "unclaimed");
    assert.equal(afterRestart?.claimed_at, "2026-02-01T16:30:00Z");
    assert.equal(afterRestart?.claim_day, "2025-12-02");
  } finally {
    closeDb();
    process.env.DATA_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("claim status shown by the ledger follows the reimbursement date, not the stored flag", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-derived-"));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  closeDb();
  try {
    const company = createCompany({ name: "狀態公司" });
    const entry = createEntry({
      company_id: company.id,
      amount: 5,
      currency: "HKD",
      reimbursement_date: "2026-04-01",
      now: "2026-04-01T08:00:00+08:00",
    });
    const raw = new Database(path.join(dir, "ledger.sqlite"));
    raw.prepare(`UPDATE entries SET claim_status = 'unclaimed' WHERE id = ?`).run(entry.id);
    raw.close();
    closeDb();

    const derived = listEntries({}).find((item) => item.id === entry.id);
    assert.equal(derived?.reimbursement_date, "2026-04-01");
    assert.equal(derived?.claim_status, "claimed");
    assert.equal(listEntries({ claimStatus: "claimed" }).some((item) => item.id === entry.id), true);
    assert.equal(
      listEntries({ claimStatus: "unclaimed" }).some((item) => item.id === entry.id),
      false,
    );
  } finally {
    closeDb();
    process.env.DATA_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
});
