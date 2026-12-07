import assert from "node:assert/strict";
import { test } from "node:test";
import {
  natureChartLabel,
  summarizeByDocumentMonth,
  summarizeByNature,
} from "./entry-summary";

test("groups invoice amounts by document month and keeps undated rows in 未填發票日期", () => {
  const slices = summarizeByDocumentMonth([
    { amount: 10, document_date: "2026-03-15" },
    { amount: 2.5, document_date: "2026-03-01" },
    { amount: 7, document_date: "2026-01-09" },
    { amount: 4, document_date: null },
    { amount: 1, document_date: "" },
    { amount: 3, document_date: "not-a-date" },
    { amount: 0.5, document_date: "2026-13-01" },
  ]);

  assert.deepEqual(slices, [
    { key: "2026-01", label: "2026年1月", total: 7, count: 1 },
    { key: "2026-03", label: "2026年3月", total: 12.5, count: 2 },
    { key: "undated", label: "未填發票日期", total: 8.5, count: 4 },
  ]);
});

test("month totals add amounts as stored and do not convert currency", () => {
  const slices = summarizeByDocumentMonth([
    { amount: 100, document_date: "2026-04-01" },
    { amount: 20, document_date: "2026-04-02" },
  ]);

  assert.equal(slices.length, 1);
  assert.equal(slices[0]?.label, "2026年4月");
  assert.equal(slices[0]?.total, 120);
  assert.equal(slices[0]?.count, 2);
});

test("omits the undated month bucket when every invoice has a date", () => {
  const slices = summarizeByDocumentMonth([{ amount: 1, document_date: "2026-05-01" }]);
  assert.deepEqual(
    slices.map((slice) => slice.label),
    ["2026年5月"],
  );
});

test("groups amounts by nature label, uses 未分類 when nature is empty, and sorts by total", () => {
  const slices = summarizeByNature(
    [
      { amount: 10, nature: "交通" },
      { amount: 5, nature: "交通" },
      { amount: 3, nature: null },
      { amount: 1, nature: "   " },
      { amount: 8, nature: "餐飲" },
      { amount: 8, nature: "文具" },
    ],
    (nature) => {
      if (nature === "交通") return "6000-0011 Transportation";
      if (nature === "餐飲") return "6000-0020 Meals";
      if (nature === "文具") return "6000-0001 Office Supply";
      return nature?.trim() ?? "";
    },
  );

  assert.deepEqual(
    slices.map((slice) => ({ label: slice.label, total: slice.total, count: slice.count })),
    [
      { label: "6000-0011 Transportation", total: 15, count: 2 },
      { label: "6000-0001 Office Supply", total: 8, count: 1 },
      { label: "6000-0020 Meals", total: 8, count: 1 },
      { label: "未分類", total: 4, count: 2 },
    ],
  );
});

test("natureChartLabel shows the account code and name, or 未分類", () => {
  const natures = [{ account_code: "6000-0011", label: "Transportation" }];

  assert.equal(natureChartLabel("Transportation", natures), "6000-0011 Transportation");
  assert.equal(natureChartLabel(" transportation ", natures), "6000-0011 Transportation");
  assert.equal(natureChartLabel(null, natures), "未分類");
  assert.equal(natureChartLabel("  ", natures), "未分類");
  assert.equal(natureChartLabel("舊分類", natures), "舊分類");
});
