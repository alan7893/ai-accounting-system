import assert from "node:assert/strict";
import { test } from "node:test";
import {
  matchesTextAndAmount,
  similarAmountTolerance,
} from "./search";

const starbucks = {
  company_name: "星巴克咖啡（香港）",
  nature: "餐飲",
  vendor_name: "星巴克銅鑼灣",
  invoice_number: "INV-100",
  description: "下午茶",
  amount: 100,
};

test("similar amount tolerance is 10 percent and at least $1", () => {
  assert.equal(similarAmountTolerance(100), 10);
  assert.equal(similarAmountTolerance(20), 2);
  assert.equal(similarAmountTolerance(8), 1);
  assert.equal(similarAmountTolerance(5), 1);
  assert.equal(similarAmountTolerance(0), 1);
  assert.equal(similarAmountTolerance(-50), 5);
});

test("exact mode requires the full wording and the exact amount", () => {
  assert.equal(
    matchesTextAndAmount(starbucks, {
      mode: "exact",
      wording: "星巴克咖啡（香港）",
      amount: 100,
    }),
    true,
  );
  assert.equal(
    matchesTextAndAmount(starbucks, {
      mode: "exact",
      wording: "星巴克",
      amount: 100,
    }),
    false,
  );
  assert.equal(
    matchesTextAndAmount(starbucks, {
      mode: "exact",
      wording: "餐飲",
      amount: 100.004,
    }),
    true,
  );
  assert.equal(
    matchesTextAndAmount(starbucks, {
      mode: "exact",
      wording: "餐飲",
      amount: 110,
    }),
    false,
  );
  assert.equal(
    matchesTextAndAmount(
      { ...starbucks, company_name: "Cafe" },
      { mode: "exact", wording: "cafe", amount: 100 },
    ),
    true,
  );
});

test("exact wording may match vendor, invoice number, or description", () => {
  assert.equal(
    matchesTextAndAmount(starbucks, { mode: "exact", wording: "INV-100" }),
    true,
  );
  assert.equal(
    matchesTextAndAmount(starbucks, { mode: "exact", wording: "下午茶" }),
    true,
  );
  assert.equal(
    matchesTextAndAmount(starbucks, { mode: "exact", wording: "星巴克銅鑼灣" }),
    true,
  );
});

test("similar mode matches company name or nature, not vendor alone", () => {
  assert.equal(
    matchesTextAndAmount(starbucks, { mode: "similar", wording: "星巴克" }),
    true,
  );
  assert.equal(
    matchesTextAndAmount(starbucks, { mode: "similar", wording: "餐" }),
    true,
  );
  assert.equal(
    matchesTextAndAmount(
      {
        company_name: "其他公司",
        nature: "文具",
        vendor_name: "星巴克咖啡（香港）",
        amount: 100,
      },
      { mode: "similar", wording: "星巴克" },
    ),
    false,
  );
});

test("similar amount stays inside max(10% of the entered amount, $1)", () => {
  assert.equal(
    matchesTextAndAmount({ ...starbucks, amount: 110 }, { mode: "similar", amount: 100 }),
    true,
  );
  assert.equal(
    matchesTextAndAmount({ ...starbucks, amount: 90 }, { mode: "similar", amount: 100 }),
    true,
  );
  assert.equal(
    matchesTextAndAmount({ ...starbucks, amount: 111 }, { mode: "similar", amount: 100 }),
    false,
  );
  assert.equal(
    matchesTextAndAmount({ ...starbucks, amount: 100 }, { mode: "similar", amount: 90 }),
    false,
  );
  assert.equal(
    matchesTextAndAmount({ ...starbucks, amount: 6 }, { mode: "similar", amount: 5 }),
    true,
  );
  assert.equal(
    matchesTextAndAmount({ ...starbucks, amount: 6.01 }, { mode: "similar", amount: 5 }),
    false,
  );
  assert.equal(
    matchesTextAndAmount(
      { ...starbucks, amount: 18 },
      { mode: "similar", wording: "星巴克", amount: 20 },
    ),
    true,
  );
  assert.equal(
    matchesTextAndAmount(
      { ...starbucks, amount: 17.99 },
      { mode: "similar", wording: "星巴克", amount: 20 },
    ),
    false,
  );
  assert.equal(
    matchesTextAndAmount(starbucks, {
      mode: "similar",
      wording: "星巴克",
      amount: 50,
    }),
    false,
  );
});

test("blank exact or similar wording and amount add no extra constraint", () => {
  assert.equal(matchesTextAndAmount(starbucks, { mode: "exact" }), true);
  assert.equal(matchesTextAndAmount(starbucks, { mode: "similar", wording: "  " }), true);
});
