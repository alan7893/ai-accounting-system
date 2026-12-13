import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fiscalYearFor, fiscalYearsOf } from "@/lib/fiscal-year";

describe("fiscal years", () => {
  it("splits a 30 Nov year end", () => {
    assert.deepEqual(fiscalYearFor("2025-12-01", 11), { key: "2026", label: "25-26", from: "2025-12-01", to: "2026-11-30" });
    assert.equal(fiscalYearFor("2025-11-30", 11)?.label, "24-25");
  });
  it("handles March and December year ends", () => {
    assert.deepEqual(fiscalYearFor("2026-03-31", 3), { key: "2026", label: "25-26", from: "2025-04-01", to: "2026-03-31" });
    assert.equal(fiscalYearFor("2024-02-10", 2)?.to, "2024-02-29");
    assert.deepEqual(fiscalYearFor("2026-07-01", 12), { key: "2026", label: "2026", from: "2026-01-01", to: "2026-12-31" });
  });
  it("lists years newest first and skips blanks", () => {
    assert.deepEqual(
      fiscalYearsOf(["2024-01-01", null, "2025-12-05", "2024-06-01", "bad"], 11).map((fy) => fy.label),
      ["25-26", "23-24"],
    );
  });
});
