import assert from "node:assert/strict";
import { test } from "node:test";
import { nextClaimedAt } from "./claim";

const first = "2026-02-01T08:15:00+08:00";
const later = "2026-04-09T21:00:00+08:00";

test("creating an unclaimed entry does not record a claim time", () => {
  assert.equal(
    nextClaimedAt({
      existingClaimedAt: null,
      nextStatus: "unclaimed",
      now: first,
    }),
    null,
  );
});

test("the first transition to claimed records that moment", () => {
  assert.equal(
    nextClaimedAt({
      existingClaimedAt: null,
      nextStatus: "claimed",
      now: first,
    }),
    first,
  );
});

test("later toggles keep the first claimed-at time", () => {
  assert.equal(
    nextClaimedAt({
      existingClaimedAt: first,
      nextStatus: "unclaimed",
      now: later,
    }),
    first,
  );
  assert.equal(
    nextClaimedAt({
      existingClaimedAt: first,
      nextStatus: "claimed",
      now: later,
    }),
    first,
  );
});
