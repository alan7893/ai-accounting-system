import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isPaid, statusFromPaidAt } from "@/lib/paid-at";

describe("paid_at status", () => {
  it("treats empty as unpaid", () => {
    assert.equal(statusFromPaidAt(null), "unpaid");
    assert.equal(statusFromPaidAt(""), "unpaid");
    assert.equal(statusFromPaidAt("  "), "unpaid");
    assert.equal(isPaid(null), false);
  });

  it("treats a date as paid", () => {
    assert.equal(statusFromPaidAt("2026-12-08"), "paid");
    assert.equal(isPaid("2026-12-08"), true);
  });
});
