import assert from "node:assert/strict";
import { test } from "node:test";
import {
  claimDayFromExif,
  formatHongKongTimestamp,
  parseIsoDate,
  resolveClaimDay,
} from "./claim-day";

test("naive EXIF capture time keeps its calendar date in Hong Kong", () => {
  // 20:00 with no offset must stay 1 Mar. Treating it as UTC and shifting
  // to Hong Kong would incorrectly roll the date to 2 Mar.
  assert.equal(
    claimDayFromExif({ DateTimeOriginal: "2026:03:01 20:00:00" }),
    "2026-03-01",
  );
});

test("EXIF offset is converted to the Asia/Hong_Kong calendar date", () => {
  assert.equal(
    claimDayFromExif({
      DateTimeOriginal: "2026:03:02 00:30:00",
      OffsetTimeOriginal: "+09:00",
    }),
    "2026-03-01",
  );
  assert.equal(
    claimDayFromExif({
      DateTimeOriginal: "2026:03:01 20:00:00",
      OffsetTimeOriginal: "-05:00",
    }),
    "2026-03-02",
  );
  assert.equal(
    claimDayFromExif({
      DateTimeOriginal: "2026:03:01 18:00:00",
      OffsetTimeOriginal: "Z",
    }),
    "2026-03-02",
  );
});

test("capture date prefers DateTimeOriginal over later file-change tags", () => {
  assert.equal(
    claimDayFromExif({
      DateTimeOriginal: "2026:04:05 10:00:00",
      ModifyDate: "2020:01:01 00:00:00",
      FileModifyDate: "2020:01:01 00:00:00",
    }),
    "2026-04-05",
  );
});

test("file modification timestamps are not a Claim day", () => {
  assert.equal(
    claimDayFromExif({
      ModifyDate: "2026:12:06 10:41:00",
      DateTime: "2026:12:06 10:41:00",
      FileModifyDate: "2026:12:06 10:41:00",
    }),
    null,
  );
  assert.equal(claimDayFromExif(null), null);
  assert.equal(claimDayFromExif({ DateTimeOriginal: "not-a-date" }), null);
});

test("falls back to digitized or create date only when original is absent", () => {
  assert.equal(
    claimDayFromExif({ DateTimeDigitized: "2026:05:06 09:00:00" }),
    "2026-05-06",
  );
  assert.equal(claimDayFromExif({ CreateDate: "2026-07-08 01:02:03" }), "2026-07-08");
});

test("manual Claim day wins, a deliberate clear stays empty, and file save time is ignored", () => {
  assert.equal(
    resolveClaimDay({
      manualClaimDay: "2026-06-01",
      exifClaimDay: "2026-06-02",
      fileSavedAt: "2026-12-06T10:41:00+08:00",
    }),
    "2026-06-01",
  );
  assert.equal(
    resolveClaimDay({
      manualCleared: true,
      exifClaimDay: "2026-06-02",
      fileSavedAt: "2026-12-06T10:41:00+08:00",
    }),
    null,
  );
  assert.equal(
    resolveClaimDay({
      exifClaimDay: null,
      fileSavedAt: "2026-12-06T10:41:00+08:00",
    }),
    null,
  );
  assert.equal(
    resolveClaimDay({ exifClaimDay: "2026-06-02", fileSavedAt: "2020-01-01" }),
    "2026-06-02",
  );
});

test("parseIsoDate accepts empty and real calendar dates only", () => {
  assert.deepEqual(parseIsoDate(""), { ok: true, value: null });
  assert.deepEqual(parseIsoDate("2026-03-01"), { ok: true, value: "2026-03-01" });
  assert.equal(parseIsoDate("2026-02-31").ok, false);
  assert.equal(parseIsoDate("01/03/2026").ok, false);
});

test("formatHongKongTimestamp uses Asia/Hong_Kong with a fixed +08:00 offset", () => {
  assert.equal(
    formatHongKongTimestamp(new Date("2026-03-01T16:30:00Z")),
    "2026-03-02T00:30:00+08:00",
  );
});
