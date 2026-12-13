import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createBossClaim } from "@/lib/claims-db";
import { closeDb, createCompany, createNature, getDb } from "@/lib/db";
import { accountEntries, buildTrialBalance, computeTrialBalance, replaceOpenings } from "@/lib/trial-balance";

describe("computeTrialBalance", () => {
  it("adds postings after the opening date and stays balanced", () => {
    const tb = computeTrialBalance({
      asOf: "2025-11-30",
      to: "2026-11-30",
      openings: [
        { account_code: "2000-0001", account_name: "Bank", amount: 500 },
        { account_code: "3000-0002", account_name: "Director C/A", amount: -500 },
      ],
      postings: [
        { date: "2025-11-30", amount: 999, currency: "HKD", debit_code: "6000-0009", debit_name: "Meal", credit_code: "3000-0002", credit_name: "Director C/A" },
        { date: "2025-12-05", amount: 80, currency: "HKD", debit_code: "6000-0009", debit_name: "Meal", credit_code: "3000-0002", credit_name: "Director C/A" },
        { date: "2026-01-10", amount: 200, currency: "HKD", debit_code: "3000-0002", debit_name: "Director C/A", credit_code: "2000-0001", credit_name: "Bank" },
        { date: null, amount: 7, currency: "HKD", debit_code: "", debit_name: "未分類", credit_code: "2000-0001", credit_name: "Bank" },
        { date: "2027-01-01", amount: 5, currency: "HKD", debit_code: "6000-0009", debit_name: "Meal", credit_code: "2000-0001", credit_name: "Bank" },
      ],
    });
    const byCode = Object.fromEntries(tb.lines.map((l) => [l.account_code, l]));
    assert.equal(byCode["6000-0009"].closing, 80);
    assert.equal(byCode["3000-0002"].closing, -500 - 80 + 200);
    assert.equal(byCode["2000-0001"].closing, 300);
    assert.equal(tb.totals.closing, 0);
    assert.equal(tb.postings, 2);
    assert.deepEqual(tb.skipped, { noDate: 1, beforeOpening: 1, foreignCurrency: 0 });
  });
});

describe("accountEntries", () => {
  it("lists both sides of one account inside the window", () => {
    const postings = [
      { date: "2025-12-05", amount: 80, currency: "HKD", debit_code: "6000-0009", debit_name: "Meal", credit_code: "3000-0002", credit_name: "Director C/A" },
      { date: "2025-12-01", amount: 200, currency: "HKD", debit_code: "3000-0002", debit_name: "Director C/A", credit_code: "2000-0001", credit_name: "Bank" },
      { date: "2025-11-01", amount: 9, currency: "HKD", debit_code: "3000-0002", debit_name: "Director C/A", credit_code: "2000-0001", credit_name: "Bank" },
    ];
    const rows = accountEntries({ postings, asOf: "2025-11-30", to: "2026-11-30", key: "3000-0002" });
    assert.deepEqual(rows.map((r) => [r.date, r.side, r.amount, r.other_code]), [
      ["2025-12-01", "dr", 200, "2000-0001"],
      ["2025-12-05", "cr", 80, "6000-0009"],
    ]);
  });
});

describe("buildTrialBalance", () => {
  let dataDir: string;
  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tb-"));
    process.env.DATA_DIR = dataDir;
    closeDb();
    getDb();
  });
  afterEach(() => {
    closeDb();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("maps natures to account codes and Director C/A Dr rows to the bank", () => {
    const company = createCompany({ name: "TB 公司" });
    createNature({ company_id: company.id, account_code: "6100-0001", label: "Lunch" });
    createNature({ company_id: company.id, account_code: "3100-0002", label: "Director C/A" });
    replaceOpenings(company.id, "2025-11-30", [
      { account_code: "2100-0001", account_name: "Bank", amount: 1000 },
      { account_code: "3100-0002", account_name: "Director C/A", amount: -1000 },
    ]);
    createBossClaim({
      boss_name: "董事", company_id: company.id, amount: 60, document_date: "2025-12-03",
      nature: "Lunch", ledger_kind: "director_ca", counter_account_code: "3100-0002", counter_account_name: "Director C/A",
    });
    createBossClaim({
      boss_name: "董事", company_id: company.id, amount: 300, document_date: "2025-12-04",
      nature: "Director C/A", ledger_kind: "director_ca", ca_side: "dr",
      counter_account_code: "2100-0001", counter_account_name: "Bank",
    });
    createBossClaim({ boss_name: "董事", company_id: company.id, amount: 9, document_date: "2025-12-05", nature: "Mystery" });
    createBossClaim({
      boss_name: "董事", company_id: company.id, amount: 50, document_date: "2025-12-06",
      ledger_kind: "director_ca", ca_side: "dr", counter_account_code: "2100-0001", counter_account_name: "Bank",
    });

    const tb = buildTrialBalance({ companyId: company.id, to: "2026-11-30" });
    const byKey = Object.fromEntries(tb.lines.map((l) => [l.account_code || l.account_name, l]));
    assert.equal(tb.asOf, "2025-11-30");
    assert.equal(byKey["6100-0001"].closing, 60);
    assert.equal(byKey["3100-0002"].closing, -1000 - 60 + 300 + 50);
    assert.equal(byKey["2100-0001"].closing, 1000 - 300 - 50);
    assert.ok(byKey["未分類：Mystery"]);
    assert.equal(tb.totals.closing, 0);
  });
});
