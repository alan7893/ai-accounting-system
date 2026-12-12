import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  createBossClaim,
  createCheque,
  getBossClaimByVoucherNo,
  listBossClaims,
  updateBossClaim,
} from "@/lib/claims-db";
import {
  closeDb,
  createCompany,
  createNature,
  extractGoogleId,
  getDb,
  listCompanies,
  updateCompany,
} from "@/lib/db";
import { companyBackupTarget } from "@/lib/google-backup";
import { formatVoucherNo, nextBossVoucherNo, parseVoucherLabel } from "@/lib/voucher";

describe("voucher labels", () => {
  it("pads prefixed numbers and keeps legacy numbers plain", () => {
    assert.equal(formatVoucherNo(1, "SA"), "SA-0001");
    assert.equal(formatVoucherNo(12345, "wcl"), "WCL-12345");
    assert.equal(formatVoucherNo(667, null), "667");
    assert.equal(formatVoucherNo(null, "SA"), null);
  });

  it("starts a prefixed company at 1 and the legacy ledger at 654", () => {
    assert.equal(nextBossVoucherNo(null, { voucher_prefix: "SA" }), 1);
    assert.equal(nextBossVoucherNo(5, { voucher_prefix: "SA" }), 6);
    assert.equal(nextBossVoucherNo(null, { voucher_prefix: "SA", voucher_start: 2326 }), 2326);
    assert.equal(nextBossVoucherNo(null, null), 654);
    assert.equal(nextBossVoucherNo(666, {}), 667);
  });

  it("parses typed voucher labels", () => {
    assert.deepEqual(parseVoucherLabel("SA-0001"), { prefix: "SA", number: 1 });
    assert.deepEqual(parseVoucherLabel("667"), { prefix: null, number: 667 });
    assert.equal(parseVoucherLabel("SA-"), null);
  });

  it("reads Google ids from links", () => {
    assert.equal(
      extractGoogleId("https://docs.google.com/spreadsheets/d/1hIIyhsdwk2Ydmd3Nrps44R5Mx6Bk0GtU5h9T-xsApWI/edit#gid=0"),
      "1hIIyhsdwk2Ydmd3Nrps44R5Mx6Bk0GtU5h9T-xsApWI",
    );
    assert.equal(
      extractGoogleId("https://drive.google.com/drive/folders/0B6XQOU6eDxuVSlVwUlk2REtEWWM?usp=sharing"),
      "0B6XQOU6eDxuVSlVwUlk2REtEWWM",
    );
    assert.equal(extractGoogleId("  "), null);
    assert.equal(extractGoogleId("not a link"), null);
  });
});

describe("company backup target", () => {
  const config = { spreadsheetId: "DEFAULT_SHEET", folderId: "DEFAULT_FOLDER" };

  it("uses the company's own sheet and folder", () => {
    assert.deepEqual(
      companyBackupTarget(config, { name: "SA", voucher_prefix: "SA", sheet_id: "S1", drive_folder_id: "F1" }),
      { ok: true, spreadsheetId: "S1", folderId: "F1" },
    );
  });

  it("skips a prefixed company with no sheet instead of writing to another company's sheet", () => {
    const target = companyBackupTarget(config, {
      name: "Warren",
      voucher_prefix: "WCL",
      sheet_id: null,
      drive_folder_id: null,
    });
    assert.equal(target.ok, false);
  });

  it("keeps the default sheet for the legacy company", () => {
    assert.deepEqual(
      companyBackupTarget(config, { name: "Econ", voucher_prefix: null, sheet_id: null, drive_folder_id: null }),
      { ok: true, spreadsheetId: "DEFAULT_SHEET", folderId: "DEFAULT_FOLDER" },
    );
  });
});

describe("per-company vouchers and accounts", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "company-vouchers-"));
    process.env.DATA_DIR = dataDir;
    closeDb();
    getDb();
  });

  afterEach(() => {
    closeDb();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  function boss(companyId: number, extra: Record<string, unknown> = {}) {
    return createBossClaim({ boss_name: "Alan", company_id: companyId, amount: 10, ...extra });
  }

  it("numbers each company separately and shows the prefix", () => {
    const econ = createCompany({ name: "Econ" });
    const sa = createCompany({ name: "Strategic Advisory", voucher_prefix: "sa" });
    assert.equal(sa.voucher_prefix, "SA");

    assert.equal(boss(econ.id).voucher_no, 654);
    const first = boss(sa.id);
    const second = boss(sa.id);
    assert.equal(first.voucher_no, 1);
    assert.equal(first.voucher_label, "SA-0001");
    assert.equal(second.voucher_label, "SA-0002");
    assert.equal(boss(econ.id).voucher_label, "655");

    assert.equal(getBossClaimByVoucherNo(1, "SA")?.id, first.id);
    assert.equal(getBossClaimByVoucherNo(1), undefined);
    assert.equal(getBossClaimByVoucherNo(654)?.company_id, econ.id);

    const next = Object.fromEntries(listCompanies().map((c) => [c.name, c.next_voucher_label]));
    assert.deepEqual(next, { Econ: "656", "Strategic Advisory": "SA-0003" });

    const found = listBossClaims({ q: "SA-0002" });
    assert.deepEqual(
      found.map((row) => row.id),
      [second.id],
    );
  });

  it("refuses a voucher prefix another company already uses", () => {
    createCompany({ name: "A", voucher_prefix: "SA" });
    assert.throws(() => createCompany({ name: "B", voucher_prefix: "sa" }), /前綴/);
  });

  it("moving a row to another company takes that company's next number", () => {
    const a = createCompany({ name: "A", voucher_prefix: "AA" });
    const b = createCompany({ name: "B", voucher_prefix: "BB" });
    boss(b.id);
    const row = boss(a.id);
    const moved = updateBossClaim(row.id, { company_id: b.id });
    assert.equal(moved?.voucher_label, "BB-0002");
  });

  it("books 銀行支出 and 老闆 claim to the company's bank, Director C/A to its own Director C/A", () => {
    const warren = createCompany({ name: "Warren", voucher_prefix: "WCL" });
    createNature({ company_id: warren.id, account_code: "2000-0001", label: "DBS bank account" });
    createNature({ company_id: warren.id, account_code: "3000-0002", label: "Director C/A" });
    createNature({ company_id: warren.id, account_code: "6000-0001", label: "Office Supply" });

    const debit = createBossClaim({
      boss_name: "扣賬卡",
      company_id: warren.id,
      amount: 50,
      ledger_kind: "debit_card",
    });
    assert.equal(debit.ledger_kind, "debit_card");
    assert.equal(debit.counter_account_code, "2000-0001");
    assert.equal(debit.counter_account_name, "DBS bank account");
    assert.equal(debit.file_path, null);

    const paid = boss(warren.id);
    assert.equal(paid.counter_account_code, "2000-0001");

    const advance = boss(warren.id, { ledger_kind: "director_ca" });
    assert.equal(advance.counter_account_code, "3000-0002");
    assert.equal(advance.counter_account_name, "Director C/A");

    // Each kind has its own tab.
    assert.equal(listBossClaims({ ledgerKind: "reimbursement", companyId: warren.id }).length, 1);
    assert.equal(listBossClaims({ ledgerKind: "director_ca", companyId: warren.id }).length, 1);
    assert.equal(listBossClaims({ ledgerKind: "debit_card", companyId: warren.id }).length, 1);

    const switched = updateBossClaim(advance.id, { ledger_kind: "debit_card" });
    assert.equal(switched?.counter_account_code, "2000-0001");
    const back = updateBossClaim(advance.id, { ledger_kind: "director_ca" });
    assert.equal(back?.counter_account_code, "3000-0002");

    const gc = createCompany({ name: "GCCDA", voucher_prefix: "GC" });
    createNature({ company_id: gc.id, account_code: "2000-0001", label: "BOC-Saving" });
    createNature({ company_id: gc.id, account_code: "2000-0003", label: "HSBC" });
    updateCompany(gc.id, { name: "GCCDA", debit_account_code: "2000-0003" });
    const hsbc = createBossClaim({ boss_name: "扣賬卡", company_id: gc.id, amount: 1, ledger_kind: "debit_card" });
    assert.equal(hsbc.counter_account_name, "HSBC");

    const cheque = createCheque({ writer_name: "Alan", company_id: warren.id, amount: 1 });
    assert.equal(cheque.bank_account_code, "2000-0001");
  });

  it("keeps the built-in accounts for a company with no bank or director codes", () => {
    const econ = createCompany({ name: "Econ" });
    const row = boss(econ.id, { ledger_kind: "director_ca" });
    assert.equal(row.counter_account_code, "3001-0001");
    const debit = createBossClaim({ boss_name: "扣賬卡", company_id: econ.id, amount: 1, ledger_kind: "debit_card" });
    assert.equal(debit.counter_account_code, "2000-0001");
    assert.equal(debit.counter_account_name, "BOC Bank Account");
  });

  it("saves sheet and folder links as ids", () => {
    const c = createCompany({ name: "C" });
    const updated = updateCompany(c.id, {
      name: "C",
      sheet_id: "https://docs.google.com/spreadsheets/d/1abcdefghijKLMNOP/edit",
      drive_folder_id: "https://drive.google.com/drive/folders/0Babcdefghij",
    });
    assert.equal(updated?.sheet_id, "1abcdefghijKLMNOP");
    assert.equal(updated?.drive_folder_id, "0Babcdefghij");
    // A later edit that leaves the fields out keeps them.
    const again = updateCompany(c.id, { name: "C2" });
    assert.equal(again?.sheet_id, "1abcdefghijKLMNOP");
  });
});
