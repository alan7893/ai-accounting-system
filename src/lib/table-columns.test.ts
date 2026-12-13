import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyColumnFilters,
  compareColumnValues,
  nextSortState,
  sortRowsByColumn,
  type ColumnFilterMap,
  type SortState,
} from "./table-columns";

type Sample = {
  id: number;
  name: string;
  voucher_no: number | null;
  nature: string | null;
  vendor_name: string | null;
  paid_status: "paid" | "unpaid";
  has_warranty: boolean;
  has_attachment: boolean;
};

const samples: Sample[] = [
  {
    id: 1,
    name: "Alan",
    voucher_no: 10,
    nature: "交通",
    vendor_name: "Uber",
    paid_status: "paid",
    has_warranty: false,
    has_attachment: true,
  },
  {
    id: 2,
    name: "Betty",
    voucher_no: null,
    nature: "膳食",
    vendor_name: "Cafe",
    paid_status: "unpaid",
    has_warranty: true,
    has_attachment: false,
  },
  {
    id: 3,
    name: "Alan",
    voucher_no: 2,
    nature: "交通",
    vendor_name: "MTR",
    paid_status: "unpaid",
    has_warranty: false,
    has_attachment: true,
  },
  {
    id: 4,
    name: "Chris",
    voucher_no: 100,
    nature: "雜項",
    vendor_name: null,
    paid_status: "paid",
    has_warranty: false,
    has_attachment: false,
  },
];

function valueOf(row: Sample, column: string): string | number | null | boolean {
  switch (column) {
    case "name":
      return row.name;
    case "voucher_no":
      return row.voucher_no;
    case "nature":
      return row.nature;
    case "vendor_name":
      return row.vendor_name;
    case "paid_status":
      return row.paid_status;
    case "has_warranty":
      return row.has_warranty;
    case "has_attachment":
      return row.has_attachment;
    default:
      return null;
  }
}

test("voucher_no compares numerically, not as text", () => {
  assert.equal(compareColumnValues(2, 10, "number"), -1);
  assert.equal(compareColumnValues(100, 2, "number"), 1);
  assert.equal(compareColumnValues(10, 10, "number"), 0);
});

test("null voucher numbers group at the end for ascending and start for descending", () => {
  const asc = sortRowsByColumn(samples, {
    column: "voucher_no",
    direction: "asc",
    valueType: "number",
    getValue: valueOf,
  });
  assert.deepEqual(
    asc.map((row) => row.voucher_no),
    [2, 10, 100, null],
  );

  const desc = sortRowsByColumn(samples, {
    column: "voucher_no",
    direction: "desc",
    valueType: "number",
    getValue: valueOf,
  });
  assert.deepEqual(
    desc.map((row) => row.voucher_no),
    [null, 100, 10, 2],
  );
});

test("text sort is case-insensitive and keeps nulls at the empty end", () => {
  const rows = [
    { id: 1, vendor_name: "zeta" },
    { id: 2, vendor_name: null },
    { id: 3, vendor_name: "Alpha" },
  ];
  const asc = sortRowsByColumn(rows, {
    column: "vendor_name",
    direction: "asc",
    valueType: "text",
    getValue: (row, column) => (column === "vendor_name" ? row.vendor_name : null),
  });
  assert.deepEqual(
    asc.map((row) => row.vendor_name),
    ["Alpha", "zeta", null],
  );
});

test("nextSortState starts ascending then toggles descending on the same column", () => {
  const first: SortState | null = nextSortState(null, "voucher_no");
  assert.deepEqual(first, { column: "voucher_no", direction: "asc" });
  const second = nextSortState(first, "voucher_no");
  assert.deepEqual(second, { column: "voucher_no", direction: "desc" });
  const third = nextSortState(second, "voucher_no");
  assert.deepEqual(third, { column: "voucher_no", direction: "asc" });
  const switched = nextSortState(third, "name");
  assert.deepEqual(switched, { column: "name", direction: "asc" });
});

test("column filters support contains text and exact dropdown values", () => {
  const filters: ColumnFilterMap = {
    name: { mode: "equals", value: "Alan" },
    nature: { mode: "contains", value: "交" },
  };
  const filtered = applyColumnFilters(samples, filters, valueOf);
  assert.deepEqual(
    filtered.map((row) => row.id),
    [1, 3],
  );
});

test("boolean and paid-status dropdown filters match exact values", () => {
  const filters: ColumnFilterMap = {
    paid_status: { mode: "equals", value: "unpaid" },
    has_warranty: { mode: "equals", value: "true" },
    has_attachment: { mode: "equals", value: "false" },
  };
  const filtered = applyColumnFilters(samples, filters, valueOf);
  assert.deepEqual(
    filtered.map((row) => row.id),
    [2],
  );
});

test("empty filter values are ignored", () => {
  const filters: ColumnFilterMap = {
    name: { mode: "contains", value: "   " },
    nature: { mode: "equals", value: "" },
  };
  const filtered = applyColumnFilters(samples, filters, valueOf);
  assert.equal(filtered.length, samples.length);
});
