import assert from "node:assert/strict";
import { test } from "node:test";
import { hongKongCalendar, invoiceDateRange } from "./hk-period";

test("Hong Kong calendar rolls forward just after UTC midnight", () => {
  assert.deepEqual(hongKongCalendar(new Date("2026-03-31T16:30:00Z")), {
    year: 2026,
    month: 4,
    day: 1,
  });
  assert.deepEqual(hongKongCalendar(new Date("2026-03-31T15:30:00Z")), {
    year: 2026,
    month: 3,
    day: 31,
  });
});

test("this month and last month follow the Hong Kong date, including January", () => {
  const newYear = new Date("2026-01-01T00:30:00+08:00");
  assert.deepEqual(invoiceDateRange("month", newYear), {
    from: "2026-01-01",
    to: "2026-01-31",
  });
  assert.deepEqual(invoiceDateRange("last-month", newYear), {
    from: "2025-12-01",
    to: "2025-12-31",
  });

  const leap = new Date("2028-03-01T10:00:00+08:00");
  assert.deepEqual(invoiceDateRange("last-month", leap), {
    from: "2028-02-01",
    to: "2028-02-29",
  });
  const common = new Date("2026-03-01T10:00:00+08:00");
  assert.deepEqual(invoiceDateRange("last-month", common), {
    from: "2026-02-01",
    to: "2026-02-28",
  });
});

test("quarter and year shortcuts cover the Hong Kong calendar period", () => {
  const aprilEve = new Date("2026-03-31T16:30:00Z");
  assert.deepEqual(invoiceDateRange("quarter", aprilEve), {
    from: "2026-04-01",
    to: "2026-06-30",
  });
  assert.deepEqual(invoiceDateRange("year", aprilEve), {
    from: "2026-01-01",
    to: "2026-12-31",
  });

  const december = new Date("2026-12-31T23:30:00+08:00");
  assert.deepEqual(invoiceDateRange("quarter", december), {
    from: "2026-10-01",
    to: "2026-12-31",
  });
  assert.deepEqual(invoiceDateRange("month", december), {
    from: "2026-12-01",
    to: "2026-12-31",
  });
});
