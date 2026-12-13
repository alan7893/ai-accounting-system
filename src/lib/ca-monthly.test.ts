import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { caMonthlySummary } from "@/lib/ca-monthly";

describe("caMonthlySummary", () => {
  it("rolls the balance month by month and compares with the reference", () => {
    const { months, undated } = caMonthlySummary({
      opening: 100,
      rows: [
        { document_date: "2025-09-03", amount: 30, side: "cr" },
        { document_date: "2025-09-10", amount: 50, side: "dr" },
        { document_date: "2025-10-01", amount: "20", side: "cr" },
        { document_date: null, amount: 5, side: "cr" },
      ],
      reference: [
        { ym: "2025-09", cr: 80, dr: 50 },
        { ym: "2025-11", cr: 10, dr: 0 },
        { ym: "2024-01", cr: 1, dr: 1 },
      ],
      from: "2024-12-01",
      to: "2025-11-30",
    });
    assert.equal(undated, 1);
    assert.deepEqual(
      months.map((m) => [m.ym, m.opening, m.cr, m.dr, m.closing, m.count]),
      [
        ["2025-09", 100, 30, 50, 80, 2],
        ["2025-10", 80, 20, 0, 100, 1],
        ["2025-11", 100, 0, 0, 100, 0],
      ],
    );
    assert.deepEqual(months[0].reference, { cr: 80, dr: 50, diffCr: -50, diffDr: 0 });
    assert.equal(months[1].reference, null);
    assert.deepEqual(months[2].reference, { cr: 10, dr: 0, diffCr: -10, diffDr: 0 });
  });
});
