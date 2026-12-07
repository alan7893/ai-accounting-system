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
  createNature,
  deleteNature,
  getEntry,
  listEntries,
  listNatures,
  updateEntry,
  updateNature,
} from "./db";

const EXPENSE_NATURES: Array<[string, string]> = [
  ["6000-0001", "Office Supply"],
  ["6000-0002", "Entertainment"],
  ["6000-0003", "Postage"],
  ["6000-0004", "Marketing"],
  ["6000-0005", "Bank charge"],
  ["6000-0006", "Service Fee"],
  ["6000-0007", "Gov Expense"],
  ["6000-0008", "Salaries"],
  ["6000-0009", "MPF"],
  ["6000-0010", "Telecom"],
  ["6000-0011", "Transportation"],
  ["6000-0012", "Printing Fee"],
  ["6000-0013", "Rental"],
  ["6000-0014", "Audit Fee"],
  ["6000-0015", "Tax Expense"],
  ["6000-0016", "Electricity and Water"],
  ["6000-0017", "Return Payment"],
  ["6000-0018", "IT Support"],
  ["6000-0020", "Director's Fee"],
  ["6000-0021", "Admin Fee to GCCDA"],
  ["6000-0022", "Charity Donation"],
  ["6000-0023", "Exchange Rate Adj."],
  ["6000-0024", "DIVIDEND"],
];

function useTempDb(prefix: string): { dir: string; restore: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  closeDb();
  return {
    dir,
    restore: () => {
      closeDb();
      process.env.DATA_DIR = previous;
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe("account codes, expense seeds, and payment source", { concurrency: 1 }, () => {
  test("startup seeds the 23 expense natures and does not add 6000-0019", () => {
    const { restore } = useTempDb("seed-");
    try {
      const natures = listNatures();
      assert.equal(EXPENSE_NATURES.length, 23);
      assert.equal(
        EXPENSE_NATURES.some(([code]) => code === "6000-0019"),
        false,
      );
      assert.deepEqual(
        natures.map((nature) => [nature.account_code, nature.label]),
        EXPENSE_NATURES,
      );
      assert.equal(
        natures.some((nature) => nature.account_code === "6000-0019" || nature.label.includes("GCCDA C/A")),
        false,
      );
    } finally {
      restore();
    }
  });

  test("seeding again does not duplicate rows or overwrite a renamed name", () => {
    const { restore } = useTempDb("seed-rename-");
    try {
      const office = listNatures().find((nature) => nature.account_code === "6000-0001");
      assert.ok(office);
      const renamed = updateNature(office.id, { account_code: "6000-0001", label: "文具" });
      assert.equal(renamed.ok, true);
      if (!renamed.ok) return;
      assert.equal(renamed.nature.label, "文具");

      closeDb();
      const again = listNatures().filter((nature) => nature.account_code === "6000-0001");
      assert.equal(again.length, 1);
      assert.equal(again[0]?.label, "文具");
      assert.equal(listNatures().length, 23);
      assert.equal(listNatures().some((nature) => nature.account_code === "6000-0019"), false);
    } finally {
      restore();
    }
  });

  test("an existing account code is left alone, including its name", () => {
    const { dir, restore } = useTempDb("seed-existing-");
    try {
      const raw = new Database(path.join(dir, "ledger.sqlite"));
      raw.exec(`
        CREATE TABLE natures (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          account_code TEXT,
          label TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO natures (account_code, label) VALUES ('6000-0001', '自訂辦公用品');
      `);
      raw.close();

      const office = listNatures().filter((nature) => nature.account_code === "6000-0001");
      assert.equal(office.length, 1);
      assert.equal(office[0]?.label, "自訂辦公用品");
      assert.equal(listNatures().some((nature) => nature.account_code === "6000-0011"), true);
      assert.equal(listNatures().some((nature) => nature.account_code === "6000-0019"), false);
    } finally {
      restore();
    }
  });

  test("account codes are unique, and renaming the label updates entries that use it", () => {
    const { restore } = useTempDb("nature-code-");
    try {
      const created = createNature({ account_code: " 9000-0001 ", label: " 交通 " });
      assert.equal(created.ok, true);
      if (!created.ok) return;
      assert.equal(created.nature.account_code, "9000-0001");
      assert.equal(created.nature.label, "交通");

      const duplicateCode = createNature({ account_code: "9000-0001", label: "車費" });
      assert.equal(duplicateCode.ok, false);
      const duplicateLabel = createNature({ account_code: "9000-0002", label: "交通" });
      assert.equal(duplicateLabel.ok, false);
      const blankCode = createNature({ account_code: "   ", label: "雜費" });
      assert.equal(blankCode.ok, false);

      const company = createCompany({ name: "科目公司" });
      const entry = createEntry({
        company_id: company.id,
        amount: 40,
        currency: "HKD",
        nature: "交通",
      });

      const blocked = deleteNature(created.nature.id);
      assert.equal(blocked.ok, false);
      assert.equal(getEntry(entry.id)?.nature, "交通");

      const renamed = updateNature(created.nature.id, {
        account_code: "9000-0001",
        label: "車費",
      });
      assert.equal(renamed.ok, true);
      assert.equal(getEntry(entry.id)?.nature, "車費");

      const recoded = updateNature(created.nature.id, {
        account_code: "9000-0009",
        label: "車費",
      });
      assert.equal(recoded.ok, true);
      if (!recoded.ok) return;
      assert.equal(recoded.nature.account_code, "9000-0009");
      assert.equal(getEntry(entry.id)?.nature, "車費");

      const takenCode = updateNature(created.nature.id, {
        account_code: "6000-0011",
        label: "車費",
      });
      assert.equal(takenCode.ok, false);
      assert.equal(getEntry(entry.id)?.nature, "車費");
    } finally {
      restore();
    }
  });

  test("entries follow the payment tab, default the counter account, and can switch to another allowed account", () => {
    const { restore } = useTempDb("payment-");
    try {
      const company = createCompany({ name: "支付公司" });
      const bank = createEntry({
        company_id: company.id,
        amount: 10,
        currency: "HKD",
        payment_source: "bank",
      });
      assert.equal(bank.payment_source, "bank");
      assert.equal(bank.counter_account_code, "2000-0001");
      assert.equal(bank.counter_account_name, "BOC Bank Account");

      const omitted = createEntry({
        company_id: company.id,
        amount: 11,
        currency: "HKD",
      });
      assert.equal(omitted.payment_source, "bank");
      assert.equal(omitted.counter_account_code, "2000-0001");

      const savings = createEntry({
        company_id: company.id,
        amount: 12,
        currency: "HKD",
        payment_source: "bank",
        counter_account_code: "2000-0002",
      });
      assert.equal(savings.payment_source, "bank");
      assert.equal(savings.counter_account_code, "2000-0002");
      assert.equal(savings.counter_account_name, "BOC Multi Currency Savings Acc");

      const director = createEntry({
        company_id: company.id,
        amount: 20,
        currency: "HKD",
        payment_source: "director",
      });
      assert.equal(director.payment_source, "director");
      assert.equal(director.counter_account_code, "3000-0001");
      assert.equal(director.counter_account_name, "Director C/A");

      const terry = createEntry({
        company_id: company.id,
        amount: 21,
        currency: "HKD",
        payment_source: "director",
        counter_account_code: "3001-0002",
      });
      assert.equal(terry.counter_account_code, "3001-0002");
      assert.equal(terry.counter_account_name, "Director C/A - T");

      assert.throws(
        () =>
          createEntry({
            company_id: company.id,
            amount: 1,
            currency: "HKD",
            payment_source: "bank",
            counter_account_code: "3000-0001",
          }),
        /支付帳戶/,
      );
      assert.throws(
        () =>
          createEntry({
            company_id: company.id,
            amount: 1,
            currency: "HKD",
            payment_source: "director",
            counter_account_code: "2000-0002",
          }),
        /支付帳戶/,
      );

      const bankRows = listEntries({ paymentSource: "bank" }).map((entry) => entry.id);
      assert.deepEqual(bankRows, [savings.id, omitted.id, bank.id]);
      const directorRows = listEntries({ paymentSource: "director" }).map((entry) => entry.id);
      assert.deepEqual(directorRows, [terry.id, director.id]);

      const moved = updateEntry(bank.id, {
        company_id: company.id,
        amount: 10,
        currency: "HKD",
        payment_source: "director",
        counter_account_code: "3001-0001",
      });
      assert.equal(moved?.payment_source, "director");
      assert.equal(moved?.counter_account_code, "3001-0001");
      assert.equal(moved?.counter_account_name, "Director C/A - A");
      assert.equal(
        listEntries({ paymentSource: "bank" }).some((entry) => entry.id === bank.id),
        false,
      );
      assert.equal(
        listEntries({ paymentSource: "director" }).some((entry) => entry.id === bank.id),
        true,
      );

      const kept = updateEntry(savings.id, {
        company_id: company.id,
        amount: 12,
        currency: "HKD",
        description: "仍是外幣戶",
      });
      assert.equal(kept?.counter_account_code, "2000-0002");
      assert.equal(kept?.counter_account_name, "BOC Multi Currency Savings Acc");
      assert.equal(kept?.payment_source, "bank");
    } finally {
      restore();
    }
  });

  test("older entries without a payment source become bank payments on the default account", () => {
    const { dir, restore } = useTempDb("payment-migrate-");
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
          company_id INTEGER NOT NULL,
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
        INSERT INTO entries (company_id, amount, currency, nature) VALUES (1, 8, 'HKD', '交通');
      `);
      raw.close();

      const [entry] = listEntries({});
      assert.equal(entry?.payment_source, "bank");
      assert.equal(entry?.counter_account_code, "2000-0001");
      assert.equal(entry?.counter_account_name, "BOC Bank Account");
      assert.equal(listEntries({ paymentSource: "bank" }).length, 1);
      assert.equal(listEntries({ paymentSource: "director" }).length, 0);
    } finally {
      restore();
    }
  });

  test("keyword search can find an entry by the nature account code", () => {
    const { restore } = useTempDb("nature-search-");
    try {
      const company = createCompany({ name: "搜尋公司" });
      const entry = createEntry({
        company_id: company.id,
        amount: 30,
        currency: "HKD",
        nature: "Transportation",
        payment_source: "director",
        counter_account_code: "3001-0001",
      });
      const found = listEntries({ q: "6000-0011" });
      assert.equal(found.some((item) => item.id === entry.id), true);
      const byName = listEntries({ q: "Transportation", paymentSource: "director" });
      assert.equal(byName.some((item) => item.id === entry.id), true);
      assert.equal(listEntries({ q: "6000-0011", paymentSource: "bank" }).length, 0);
    } finally {
      restore();
    }
  });
});
