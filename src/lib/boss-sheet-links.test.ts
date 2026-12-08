import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ALAN_CLAIM_TAB_GID,
  alanClaimSheetUrl,
  bossSheetRowUrl,
  invBossVoucherUrl,
  parseVoucherQueryParam,
  sheetRowForAlanClaimVoucher,
  suggestedSheetToInvFormula,
} from "@/lib/boss-sheet-links";

describe("boss sheet links", () => {
  it("maps checked Alan claim vouchers to sheet rows without inventing others", () => {
    assert.equal(sheetRowForAlanClaimVoucher(154), 154);
    assert.equal(sheetRowForAlanClaimVoucher(236), 237);
    assert.equal(sheetRowForAlanClaimVoucher(623), 624);
    assert.equal(sheetRowForAlanClaimVoucher(653), 654);
    assert.equal(sheetRowForAlanClaimVoucher(654), null);
    assert.equal(sheetRowForAlanClaimVoucher(655), null);
    assert.equal(sheetRowForAlanClaimVoucher(null), null);
  });

  it("builds Google Sheet row URLs with the Alan claim gid", () => {
    assert.equal(
      bossSheetRowUrl(624),
      `https://docs.google.com/spreadsheets/d/1tbRplMcr2b9MAa1sGzZOPM5SYYq0rD0myNw3kapa2HY/edit#gid=${ALAN_CLAIM_TAB_GID}&range=A624`,
    );
    assert.match(alanClaimSheetUrl(), /gid=1232207355$/);
  });

  it("builds inv deep-links and parses voucher query params", () => {
    assert.equal(invBossVoucherUrl(623), "https://inv.greednews.com/?tab=boss&voucher=623");
    assert.equal(parseVoucherQueryParam("623"), 623);
    assert.equal(parseVoucherQueryParam("0"), null);
    assert.equal(parseVoucherQueryParam("abc"), null);
    assert.match(suggestedSheetToInvFormula(154), /voucher="&F154/);
  });
});
