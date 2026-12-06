import assert from "node:assert/strict";
import { test } from "node:test";
import { hongKongDateFromTimestamp, statusFromReimbursementDate } from "./reimbursement";

test("a reimbursement date means claimed and an empty value means unclaimed", () => {
  assert.equal(statusFromReimbursementDate("2026-03-04"), "claimed");
  assert.equal(statusFromReimbursementDate(null), "unclaimed");
  assert.equal(statusFromReimbursementDate(undefined), "unclaimed");
  assert.equal(statusFromReimbursementDate(""), "unclaimed");
  assert.equal(statusFromReimbursementDate("   "), "unclaimed");
});

test("claimed_at becomes the Hong Kong calendar date", () => {
  assert.equal(hongKongDateFromTimestamp("2026-02-01T08:15:00+08:00"), "2026-02-01");
  assert.equal(hongKongDateFromTimestamp("2026-02-01T23:30:00+08:00"), "2026-02-01");
  assert.equal(hongKongDateFromTimestamp("2026-02-01T16:30:00Z"), "2026-02-02");
  assert.equal(hongKongDateFromTimestamp("2026-01-31T16:00:00Z"), "2026-02-01");
  assert.equal(hongKongDateFromTimestamp("2026-02-01T18:30:00-05:00"), "2026-02-02");
  assert.equal(hongKongDateFromTimestamp("2026-02-01 16:30:00"), "2026-02-02");
  assert.equal(hongKongDateFromTimestamp("2026-03-15"), "2026-03-15");
});

test("a claimed time that cannot be read does not invent a reimbursement date", () => {
  assert.equal(hongKongDateFromTimestamp(null), null);
  assert.equal(hongKongDateFromTimestamp(""), null);
  assert.equal(hongKongDateFromTimestamp("not-a-date"), null);
  assert.equal(hongKongDateFromTimestamp("2026-02-31T00:00:00Z"), null);
});
