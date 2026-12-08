import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bossAttachmentStem, BOSS_VOUCHER_START, nextBossVoucherNo } from "@/lib/voucher";

describe("boss voucher numbering", () => {
  it("starts at 654 when the ledger is empty", () => {
    assert.equal(nextBossVoucherNo(null), BOSS_VOUCHER_START);
    assert.equal(nextBossVoucherNo(undefined), 654);
    assert.equal(nextBossVoucherNo(0), 654);
  });

  it("continues after historical max 653", () => {
    assert.equal(nextBossVoucherNo(653), 654);
    assert.equal(nextBossVoucherNo(654), 655);
    assert.equal(nextBossVoucherNo(700), 701);
  });

  it("builds attachment stems from voucher numbers", () => {
    assert.equal(bossAttachmentStem(154), "154");
    assert.equal(bossAttachmentStem(655), "655");
    assert.equal(bossAttachmentStem(null), null);
    assert.equal(bossAttachmentStem(-1), null);
  });
});
