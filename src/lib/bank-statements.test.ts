import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  bookBankLine,
  createBankStatement,
  listBankLines,
  listBankStatements,
  parseStatementJson,
  saveParsedLines,
  setBankLineStatus,
} from "@/lib/bank-statements";
import { createBossClaim, deleteBossClaim, getBossClaim } from "@/lib/claims-db";
import { closeDb, createCompany, createNature, getDb } from "@/lib/db";

describe("statement JSON", () => {
  it("keeps signed amounts and drops zero or broken rows", () => {
    const parsed = parseStatementJson(
      JSON.stringify({
        period: "2026-11",
        lines: [
          { date: "2026-11-03", description: "POS PARKNSHOP", amount: -88.5, balance: 1000 },
          { date: "2026-11-04", description: "SALARY", amount: "5,000.00", balance: null },
          { date: "2026-11-05", description: "FEE", amount: "(12.00)" },
          { date: "bad", description: "x", amount: 0 },
        ],
      }),
    );
    assert.equal(parsed.period, "2026-11");
    assert.deepEqual(
      parsed.lines.map((l) => l.amount),
      [-88.5, 5000, -12],
    );
  });

  it("reads JSON wrapped in a code fence", () => {
    const parsed = parseStatementJson('```json\n{"lines":[{"date":"2026-11-01","description":"A","amount":-1}]}\n```');
    assert.equal(parsed.lines.length, 1);
  });
});

describe("bank statement matching", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bank-"));
    process.env.DATA_DIR = dataDir;
    closeDb();
    getDb();
  });

  afterEach(() => {
    closeDb();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  function setup() {
    const warren = createCompany({ name: "Warren", voucher_prefix: "WCL" });
    createNature({ company_id: warren.id, account_code: "2000-0001", label: "DBS bank account" });
    createNature({ company_id: warren.id, account_code: "3000-0002", label: "Director C/A" });
    createNature({ company_id: warren.id, account_code: "6000-0001", label: "Meal" });
    const statement = createBankStatement({
      company_id: warren.id,
      account_code: "2000-0001",
      file_path: "s.pdf",
      file_name: "s.pdf",
      mime_type: "application/pdf",
    });
    return { warren, statement };
  }

  it("links a withdrawal to a receipt with the same amount within 7 days", () => {
    const { warren, statement } = setup();
    const receipt = createBossClaim({
      boss_name: "扣賬卡",
      company_id: warren.id,
      amount: 88.5,
      document_date: "2026-11-01",
      ledger_kind: "debit_card",
    });
    const lines = saveParsedLines(statement.id, [
      { txn_date: "2026-11-03", description: "POS CAFE", amount: -88.5, balance: null },
      { txn_date: "2026-11-30", description: "POS SHOP", amount: -88.5, balance: null },
      { txn_date: "2026-11-04", description: "DEPOSIT", amount: 500, balance: null },
    ]);
    assert.equal(lines[0].status, "matched");
    assert.equal(lines[0].matched_id, receipt.id);
    assert.equal(lines[0].matched_label, "WCL-0001");
    // Same amount but 29 days away, and the receipt is already taken.
    assert.equal(lines[1].status, "unmatched");
    assert.equal(lines[2].status, "income");
    assert.equal(listBankStatements(warren.id)[0].open_count, 1);
  });

  it("books an unmatched withdrawal as a 扣賬卡 row on the statement bank", () => {
    const { statement } = setup();
    const [line] = saveParsedLines(statement.id, [
      { txn_date: "2026-11-10", description: "POS NOODLE", amount: -45, balance: null },
    ]);
    const claim = bookBankLine(line.id, { nature: "Meal" });
    assert.equal(claim.ledger_kind, "debit_card");
    assert.equal(claim.counter_account_code, "2000-0001");
    assert.equal(claim.amount, 45);
    assert.equal(claim.vendor_name, "POS NOODLE");
    assert.equal(claim.voucher_label, "WCL-0001");
    assert.equal(listBankLines(statement.id)[0].status, "booked");
    assert.throws(() => bookBankLine(line.id, { nature: "Meal" }), /已處理/);
  });

  it("refuses a code from another company", () => {
    const { statement } = setup();
    const other = createCompany({ name: "Other" });
    createNature({ company_id: other.id, account_code: "6000-0099", label: "Other only" });
    const [line] = saveParsedLines(statement.id, [
      { txn_date: "2026-11-10", description: "X", amount: -1, balance: null },
    ]);
    assert.throws(() => bookBankLine(line.id, { nature: "Other only" }), /科目/);
  });

  it("frees the line when the linked row is deleted, and reopen keeps booked rows", () => {
    const { warren, statement } = setup();
    const receipt = createBossClaim({ boss_name: "A", company_id: warren.id, amount: 10, document_date: "2026-11-02" });
    const [line] = saveParsedLines(statement.id, [
      { txn_date: "2026-11-02", description: "A", amount: -10, balance: null },
    ]);
    assert.equal(line.status, "matched");
    deleteBossClaim(receipt.id);
    assert.equal(listBankLines(statement.id)[0].status, "unmatched");

    const booked = bookBankLine(line.id, { nature: "Meal" });
    setBankLineStatus(line.id, "reopen");
    assert.equal(listBankLines(statement.id)[0].status, "unmatched");
    assert.ok(getBossClaim(booked.id));
  });
});
