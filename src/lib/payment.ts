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

/** Default person on 老闆 claim and Director C/A rows, for every company. */
export const DEFAULT_BOSS_NAME = "Alan Li";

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

/** One account code row, as stored in a company's 性質 list. */
export type CompanyAccountRow = {
  company_id?: number | null;
  account_code: string | null;
  label: string;
};

export type CompanyCounterAccounts = {
  bank: readonly CounterAccount[];
  director: readonly CounterAccount[];
  /** True when the lists came from the company's own codes, not the legacy defaults. */
  own: boolean;
};

function isBankCode(code: string): boolean {
  return /^2\d{3}-/.test(code);
}

function isDirectorAccount(row: { account_code: string; label: string }): boolean {
  return /^3\d{3}-/.test(row.account_code) && /director/i.test(row.label);
}

/**
 * Bank (2xxx) and Director C/A (3xxx "Director…") accounts from a company's own codes.
 * A company with neither (the legacy Econ list) keeps the built-in defaults.
 */
export function companyCounterAccounts(
  rows: readonly CompanyAccountRow[],
  companyId: number | string | null | undefined,
): CompanyCounterAccounts {
  const id = companyId == null || companyId === "" ? null : Number(companyId);
  const own = rows
    .filter((row) => id != null && row.company_id === id && row.account_code)
    .map((row) => ({ account_code: String(row.account_code).trim(), label: row.label.trim() }))
    .sort((a, b) => a.account_code.localeCompare(b.account_code));
  const bank = own.filter((row) => isBankCode(row.account_code)).map((row) => ({ code: row.account_code, name: row.label }));
  const director = own
    .filter(isDirectorAccount)
    .map((row) => ({ code: row.account_code, name: row.label }));
  if (!bank.length && !director.length) {
    return { bank: BANK_COUNTER_ACCOUNTS, director: DIRECTOR_COUNTER_ACCOUNTS, own: false };
  }
  return {
    bank: bank.length ? bank : BANK_COUNTER_ACCOUNTS,
    director: director.length ? director : DIRECTOR_COUNTER_ACCOUNTS,
    own: true,
  };
}

/** Default Director C/A for a company: the built-in 3001-0001 when present, else the first. */
export function defaultDirectorAccount(accounts: CompanyCounterAccounts): CounterAccount {
  return (
    accounts.director.find((account) => account.code === DEFAULT_BOSS_COUNTER_ACCOUNT.code) ??
    accounts.director[0] ??
    DEFAULT_BOSS_COUNTER_ACCOUNT
  );
}

/** 扣賬卡 default: the company's chosen bank when it is in the list, else the first bank. */
export function defaultDebitAccount(
  accounts: CompanyCounterAccounts,
  preferredCode?: string | null,
): CounterAccount | undefined {
  return findCounterAccount(accounts.bank, preferredCode) ?? accounts.bank[0];
}

export function findCounterAccount(
  list: readonly CounterAccount[],
  code: string | null | undefined,
): CounterAccount | undefined {
  const trimmed = code?.trim();
  return trimmed ? list.find((account) => account.code === trimmed) : undefined;
}
