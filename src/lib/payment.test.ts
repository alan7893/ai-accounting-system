import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BANK_COUNTER_ACCOUNTS,
  DIRECTOR_COUNTER_ACCOUNTS,
  resolvePayment,
} from "./payment";

test("bank payments default to 2000-0001 BOC Bank Account", () => {
  const result = resolvePayment({ source: "bank" });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.payment_source, "bank");
  assert.equal(result.counter_account_code, "2000-0001");
  assert.equal(result.counter_account_name, "BOC Bank Account");
  assert.equal(result.counter_account_code, BANK_COUNTER_ACCOUNTS[0]?.code);
});

test("an omitted payment source defaults to the bank account", () => {
  const result = resolvePayment({});
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.payment_source, "bank");
  assert.equal(result.counter_account_code, "2000-0001");
  assert.equal(result.counter_account_name, "BOC Bank Account");
});

test("director payments default to 3000-0001 Director C/A", () => {
  const result = resolvePayment({ source: "director" });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.payment_source, "director");
  assert.equal(result.counter_account_code, "3000-0001");
  assert.equal(result.counter_account_name, "Director C/A");
  assert.equal(result.counter_account_code, DIRECTOR_COUNTER_ACCOUNTS[0]?.code);
});

test("a bank payment can switch only to the other bank account", () => {
  const savings = resolvePayment({ source: "bank", code: "2000-0002" });
  assert.equal(savings.ok, true);
  if (!savings.ok) return;
  assert.equal(savings.counter_account_code, "2000-0002");
  assert.equal(savings.counter_account_name, "BOC Multi Currency Savings Acc");

  const directorAccount = resolvePayment({ source: "bank", code: "3000-0001" });
  assert.equal(directorAccount.ok, false);

  const expense = resolvePayment({ source: "bank", code: "6000-0011" });
  assert.equal(expense.ok, false);
});

test("a director payment can switch only among the director current accounts", () => {
  const alan = resolvePayment({ source: "director", code: "3001-0001" });
  assert.equal(alan.ok, true);
  if (!alan.ok) return;
  assert.equal(alan.counter_account_code, "3001-0001");
  assert.equal(alan.counter_account_name, "Director C/A - A");

  const terry = resolvePayment({ source: "director", code: "3001-0002" });
  assert.equal(terry.ok, true);
  if (!terry.ok) return;
  assert.equal(terry.counter_account_code, "3001-0002");
  assert.equal(terry.counter_account_name, "Director C/A - T");

  const bank = resolvePayment({ source: "director", code: "2000-0001" });
  assert.equal(bank.ok, false);
  const blank = resolvePayment({ source: "director", code: "   " });
  assert.equal(blank.ok, true);
  if (!blank.ok) return;
  assert.equal(blank.counter_account_code, "3000-0001");
});

test("an unknown payment source is rejected", () => {
  const result = resolvePayment({ source: "cash" });
  assert.equal(result.ok, false);
});

test("counter accounts stay the two bank accounts and three director accounts", () => {
  assert.deepEqual(
    BANK_COUNTER_ACCOUNTS.map((account) => `${account.code} ${account.name}`),
    ["2000-0001 BOC Bank Account", "2000-0002 BOC Multi Currency Savings Acc"],
  );
  assert.deepEqual(
    DIRECTOR_COUNTER_ACCOUNTS.map((account) => `${account.code} ${account.name}`),
    ["3000-0001 Director C/A", "3001-0001 Director C/A - A", "3001-0002 Director C/A - T"],
  );
});
