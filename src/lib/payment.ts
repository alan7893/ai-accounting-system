export type PaymentSource = "bank" | "director";

export type CounterAccount = {
  code: string;
  name: string;
};

export const BANK_COUNTER_ACCOUNTS: readonly CounterAccount[] = [
  { code: "2000-0001", name: "BOC Bank Account" },
  { code: "2000-0002", name: "BOC Multi Currency Savings Acc" },
];

export const DIRECTOR_COUNTER_ACCOUNTS: readonly CounterAccount[] = [
  { code: "3000-0001", name: "Director C/A" },
  { code: "3001-0001", name: "Director C/A - A" },
  { code: "3001-0002", name: "Director C/A - T" },
];

/** Default counter for new boss reimbursement / Director C/A entries. */
export const DEFAULT_BOSS_COUNTER_ACCOUNT: CounterAccount =
  DIRECTOR_COUNTER_ACCOUNTS.find((account) => account.code === "3001-0001") ??
  DIRECTOR_COUNTER_ACCOUNTS[0];

export const PAYMENT_SOURCE_LABELS: Record<PaymentSource, string> = {
  bank: "銀行支付",
  director: "董事墊支",
};

export function counterAccountsFor(source: PaymentSource): readonly CounterAccount[] {
  return source === "director" ? DIRECTOR_COUNTER_ACCOUNTS : BANK_COUNTER_ACCOUNTS;
}

export function isPaymentSource(value: string | null | undefined): value is PaymentSource {
  return value === "bank" || value === "director";
}

export function resolvePayment(input: {
  source?: string | null;
  code?: string | null;
}):
  | {
      ok: true;
      payment_source: PaymentSource;
      counter_account_code: string;
      counter_account_name: string;
    }
  | { ok: false; error: string } {
  const rawSource = input.source?.trim() ?? "";
  if (rawSource !== "" && !isPaymentSource(rawSource)) {
    return { ok: false, error: "支付方式無效。" };
  }
  const payment_source: PaymentSource = rawSource === "director" ? "director" : "bank";
  const accounts = counterAccountsFor(payment_source);
  const rawCode = input.code?.trim() ?? "";
  const chosen = rawCode ? accounts.find((account) => account.code === rawCode) : accounts[0];
  if (!chosen) {
    return { ok: false, error: "此支付方式不能使用這個支付帳戶。" };
  }
  return {
    ok: true,
    payment_source,
    counter_account_code: chosen.code,
    counter_account_name: chosen.name,
  };
}
