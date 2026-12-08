import assert from "node:assert/strict";
import { test } from "node:test";
import { describeActiveFilters, type ListFilterFields } from "./list-filters";

const empty: ListFilterFields = {
  claimStatus: "",
  dateFrom: "",
  dateTo: "",
  claimDayFrom: "",
  claimDayTo: "",
  amountMin: "",
  amountMax: "",
  sort: "",
};

test("default list controls are not active filters", () => {
  assert.deepEqual(describeActiveFilters(empty), []);
});

test("a from/to pair is one visible filter, and blank sides stay marked", () => {
  assert.deepEqual(
    describeActiveFilters({
      ...empty,
      claimStatus: "unclaimed",
      dateFrom: "2026-12-01",
      dateTo: "2026-12-31",
      claimDayTo: "2026-12-07",
      amountMin: "100",
      sort: "reimbursement_date:asc",
    }),
    [
      "未報銷",
      "發票日期 2026-12-01 → 2026-12-31",
      "報銷日 … → 2026-12-07",
      "金額 100 → …",
      "排序：已報銷日期（舊到新）",
    ],
  );
});
