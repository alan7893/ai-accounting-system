import assert from "node:assert/strict";
import { test } from "node:test";
import {
  acceptSubmittedNature,
  formatNature,
  natureMismatchMessage,
  resolveExtractedNature,
} from "./nature";

const allowed = ["交通", "餐飲", "Office"];

test("a new entry can only keep a nature that is already on the list", () => {
  assert.deepEqual(acceptSubmittedNature({ submitted: "交通", allowed }), {
    ok: true,
    nature: "交通",
  });
  assert.deepEqual(acceptSubmittedNature({ submitted: "  office ", allowed }), {
    ok: true,
    nature: "Office",
  });
  assert.deepEqual(acceptSubmittedNature({ submitted: "", allowed }), {
    ok: true,
    nature: null,
  });
  assert.deepEqual(acceptSubmittedNature({ submitted: null, allowed }), {
    ok: true,
    nature: null,
  });

  const rejected = acceptSubmittedNature({ submitted: "臨時交通", allowed });
  assert.equal(rejected.ok, false);
  if (!rejected.ok) {
    assert.match(rejected.error, /性質/);
  }
});

test("a legacy nature stays until the user picks one from the list", () => {
  assert.deepEqual(
    acceptSubmittedNature({
      submitted: "舊分類",
      allowed,
      existing: "舊分類",
    }),
    { ok: true, nature: "舊分類" },
  );

  const changed = acceptSubmittedNature({
    submitted: "另一個臨時名稱",
    allowed,
    existing: "舊分類",
  });
  assert.equal(changed.ok, false);
});

test("extraction assigns a nature only when it is on the list", () => {
  assert.deepEqual(
    resolveExtractedNature({
      rawNature: "餐飲",
      rawSuggestion: "午餐",
      allowed,
    }),
    { nature: "餐飲", suggestion: null, mismatch: false },
  );

  assert.deepEqual(
    resolveExtractedNature({
      rawNature: " office ",
      rawSuggestion: null,
      allowed,
    }),
    { nature: "Office", suggestion: null, mismatch: false },
  );
});

test("extraction reports a mismatch and does not write a new nature", () => {
  assert.deepEqual(
    resolveExtractedNature({
      rawNature: "計程車",
      rawSuggestion: "的士",
      allowed,
    }),
    { nature: null, suggestion: "的士", mismatch: true },
  );

  assert.deepEqual(
    resolveExtractedNature({
      rawNature: "計程車",
      rawSuggestion: null,
      allowed,
    }),
    { nature: null, suggestion: "計程車", mismatch: true },
  );

  assert.deepEqual(
    resolveExtractedNature({
      rawNature: null,
      rawSuggestion: "文具",
      allowed,
    }),
    { nature: null, suggestion: "文具", mismatch: true },
  );

  assert.deepEqual(
    resolveExtractedNature({
      rawNature: "交通",
      rawSuggestion: "的士",
      allowed: [],
    }),
    { nature: null, suggestion: "的士", mismatch: true },
  );
});

test("an empty extraction does not invent a mismatch warning", () => {
  assert.deepEqual(
    resolveExtractedNature({
      rawNature: null,
      rawSuggestion: null,
      allowed,
    }),
    { nature: null, suggestion: null, mismatch: false },
  );
});

const coded = [
  { account_code: "6000-0011", label: "Transportation" },
  { account_code: "6000-0002", label: "Entertainment" },
];

test("a nature is shown as account code plus name", () => {
  assert.equal(
    formatNature({ account_code: "6000-0011", label: "Transportation" }),
    "6000-0011 Transportation",
  );
  assert.equal(formatNature({ account_code: null, label: "交通" }), "交通");
});

test("extraction assigns a listed nature from its name, code, or code plus name", () => {
  assert.deepEqual(
    resolveExtractedNature({
      rawNature: "Transportation",
      rawSuggestion: null,
      allowed: coded,
    }),
    { nature: "Transportation", suggestion: null, mismatch: false },
  );
  assert.deepEqual(
    resolveExtractedNature({
      rawNature: "6000-0011 Transportation",
      rawSuggestion: "的士",
      allowed: coded,
    }),
    { nature: "Transportation", suggestion: null, mismatch: false },
  );
  assert.deepEqual(
    resolveExtractedNature({
      rawNature: "6000-0002",
      rawSuggestion: "餐飲",
      allowed: coded,
    }),
    { nature: "Entertainment", suggestion: null, mismatch: false },
  );
});

test("extraction does not invent a nature from an account code that is not on the list", () => {
  assert.deepEqual(
    resolveExtractedNature({
      rawNature: "6000-0019 GCCDA C/A",
      rawSuggestion: "GCCDA",
      allowed: coded,
    }),
    { nature: null, suggestion: "GCCDA", mismatch: true },
  );
  assert.deepEqual(
    resolveExtractedNature({
      rawNature: "6000-0099",
      rawSuggestion: null,
      allowed: coded,
    }),
    { nature: null, suggestion: "6000-0099", mismatch: true },
  );
});

test("a submitted nature can be the code or the code plus name, and is stored as the list name", () => {
  assert.deepEqual(
    acceptSubmittedNature({ submitted: "6000-0011 Transportation", allowed: coded }),
    { ok: true, nature: "Transportation" },
  );
  assert.deepEqual(acceptSubmittedNature({ submitted: "6000-0002", allowed: coded }), {
    ok: true,
    nature: "Entertainment",
  });
  const rejected = acceptSubmittedNature({ submitted: "6000-0019", allowed: coded });
  assert.equal(rejected.ok, false);
});

test("the mismatch warning names the suggestion and says it was not saved", () => {
  const message = natureMismatchMessage("的士");
  assert.match(message, /自動配對性質失敗/);
  assert.match(message, /未寫入性質/);
  assert.match(message, /的士/);
  assert.match(message, /不會自動新增/);
  assert.equal(message.includes("性質：的士") || message.includes("nature:"), false);
});
