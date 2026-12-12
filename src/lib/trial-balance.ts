import { getDb, getCompany, listNatures } from "@/lib/db";

/** Dr is positive, Cr is negative (same sign rule as the company's old TB sheet). */
export type TbOpening = {
  account_code: string;
  account_name: string;
  amount: number;
};

export type TbPosting = {
  date: string | null;
  amount: number;
  currency: string;
  debit_code: string;
  debit_name: string;
  credit_code: string;
  credit_name: string;
};

export type TbLine = {
  account_code: string;
  account_name: string;
  opening: number;
  debit: number;
  credit: number;
  movement: number;
  closing: number;
  count: number;
};

export type TrialBalance = {
  companyId: number;
  companyName: string;
  asOf: string | null;
  to: string;
  lines: TbLine[];
  totals: { opening: number; debit: number; credit: number; movement: number; closing: number };
  skipped: { noDate: number; beforeOpening: number; foreignCurrency: number };
  postings: number;
};

const UNCLASSIFIED = "未分類";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function accountKey(code: string, name: string): string {
  return code ? code : `~${name}`;
}

/** Pure part: openings + postings in the window (asOf, to] → TB lines. */
export function computeTrialBalance(input: {
  openings: TbOpening[];
  postings: TbPosting[];
  asOf: string | null;
  to: string;
}): Pick<TrialBalance, "lines" | "totals" | "skipped" | "postings"> {
  const lines = new Map<string, TbLine>();
  const line = (code: string, name: string) => {
    const key = accountKey(code, name);
    let current = lines.get(key);
    if (!current) {
      current = {
        account_code: code,
        account_name: name,
        opening: 0,
        debit: 0,
        credit: 0,
        movement: 0,
        closing: 0,
        count: 0,
      };
      lines.set(key, current);
    } else if (!current.account_name && name) {
      current.account_name = name;
    }
    return current;
  };

  for (const opening of input.openings) {
    line(opening.account_code, opening.account_name).opening += Number(opening.amount) || 0;
  }

  const skipped = { noDate: 0, beforeOpening: 0, foreignCurrency: 0 };
  let used = 0;
  for (const posting of input.postings) {
    if (!posting.date) {
      skipped.noDate += 1;
      continue;
    }
    if (input.asOf && posting.date <= input.asOf) {
      skipped.beforeOpening += 1;
      continue;
    }
    if (posting.date > input.to) continue;
    const amount = Number(posting.amount) || 0;
    if ((posting.currency || "HKD").toUpperCase() !== "HKD") skipped.foreignCurrency += 1;
    const dr = line(posting.debit_code, posting.debit_name);
    const cr = line(posting.credit_code, posting.credit_name);
    dr.debit += amount;
    dr.count += 1;
    cr.credit += amount;
    cr.count += 1;
    used += 1;
  }

  const result = [...lines.values()].map((item) => {
    const movement = round2(item.debit - item.credit);
    return {
      ...item,
      opening: round2(item.opening),
      debit: round2(item.debit),
      credit: round2(item.credit),
      movement,
      closing: round2(item.opening + movement),
    };
  });
  result.sort((a, b) => {
    if (!a.account_code !== !b.account_code) return a.account_code ? -1 : 1;
    return (
      a.account_code.localeCompare(b.account_code) ||
      a.account_name.localeCompare(b.account_name, "zh-HK")
    );
  });

  const sum = (pick: (item: TbLine) => number) => round2(result.reduce((acc, item) => acc + pick(item), 0));
  return {
    lines: result,
    totals: {
      opening: sum((item) => item.opening),
      debit: sum((item) => item.debit),
      credit: sum((item) => item.credit),
      movement: sum((item) => item.movement),
      closing: sum((item) => item.closing),
    },
    skipped,
    postings: used,
  };
}

export function ensureTrialBalanceTables(): void {
  getDb().exec(`
    CREATE TABLE IF NOT EXISTS tb_openings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
      as_of TEXT NOT NULL,
      account_code TEXT NOT NULL DEFAULT '',
      account_name TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL DEFAULT 0,
      source TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_tb_openings_company ON tb_openings(company_id);
  `);
}

export function listOpenings(companyId: number): { asOf: string | null; rows: TbOpening[] } {
  ensureTrialBalanceTables();
  const rows = getDb()
    .prepare(
      `SELECT as_of, account_code, account_name, amount FROM tb_openings
       WHERE company_id = ? ORDER BY account_code, id`,
    )
    .all(companyId) as Array<TbOpening & { as_of: string }>;
  const asOf = rows.reduce<string | null>((max, row) => (!max || row.as_of > max ? row.as_of : max), null);
  return {
    asOf,
    rows: rows
      .filter((row) => row.as_of === asOf)
      .map(({ account_code, account_name, amount }) => ({ account_code, account_name, amount })),
  };
}

/** Replace a company's opening balances (one as-of date per company). */
export function replaceOpenings(
  companyId: number,
  asOf: string,
  rows: TbOpening[],
  source?: string,
): number {
  ensureTrialBalanceTables();
  const db = getDb();
  const insert = db.prepare(
    `INSERT INTO tb_openings (company_id, as_of, account_code, account_name, amount, source)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  db.transaction(() => {
    db.prepare("DELETE FROM tb_openings WHERE company_id = ?").run(companyId);
    for (const row of rows) {
      insert.run(companyId, asOf, row.account_code, row.account_name, row.amount, source ?? null);
    }
  })();
  return rows.length;
}

type RawRow = {
  amount: number;
  currency: string | null;
  document_date: string | null;
  nature: string | null;
  credit_code: string | null;
  credit_name: string | null;
  ledger_kind?: string | null;
  ca_side?: string | null;
};

/** Every document of the company as one Dr (its nature) / Cr (where the money came from) pair. */
export function companyPostings(companyId: number): TbPosting[] {
  const db = getDb();
  const natures = listNatures(companyId);
  const byLabel = new Map(natures.map((n) => [n.label.trim().toLowerCase(), n]));
  const byCode = new Map(natures.filter((n) => n.account_code).map((n) => [n.account_code!, n.label]));

  const debitFor = (nature: string | null) => {
    const label = (nature || "").trim();
    if (!label) return { code: "", name: UNCLASSIFIED };
    const found = byLabel.get(label.toLowerCase());
    if (found?.account_code) return { code: found.account_code, name: found.label };
    return { code: "", name: `${UNCLASSIFIED}：${label}` };
  };
  const creditFor = (code: string | null, name: string | null, fallback: string) => {
    const c = (code || "").trim();
    if (!c) return { code: "", name: fallback };
    return { code: c, name: byCode.get(c) || (name || "").trim() || c };
  };

  const boss = db
    .prepare(
      `SELECT amount, currency, document_date, nature, ledger_kind, ca_side,
              counter_account_code AS credit_code, counter_account_name AS credit_name
       FROM boss_claims WHERE company_id = ?`,
    )
    .all(companyId) as RawRow[];

  // Director C/A account = where the company's Cr (director paid) rows are credited.
  const directorTally = new Map<string, { name: string; n: number }>();
  for (const row of boss) {
    if (row.ledger_kind !== "director_ca" || row.ca_side === "dr" || !row.credit_code) continue;
    const cur = directorTally.get(row.credit_code) || { name: row.credit_name || "", n: 0 };
    cur.n += 1;
    directorTally.set(row.credit_code, cur);
  }
  const director = [...directorTally.entries()].sort((a, b) => b[1].n - a[1].n)[0];

  const toPosting = (row: RawRow, fallbackCredit: string): TbPosting => {
    let dr = debitFor(row.nature);
    if (!dr.code && row.ledger_kind === "director_ca" && row.ca_side === "dr" && director) {
      dr = { code: director[0], name: byCode.get(director[0]) || director[1].name || "Director C/A" };
    }
    const cr = creditFor(row.credit_code, row.credit_name, fallbackCredit);
    return {
      date: row.document_date || null,
      amount: Number(row.amount) || 0,
      currency: row.currency || "HKD",
      debit_code: dr.code,
      debit_name: dr.name,
      credit_code: cr.code,
      credit_name: cr.name,
    };
  };

  const cheques = db
    .prepare(
      `SELECT amount, currency, document_date, nature,
              bank_account_code AS credit_code, bank_account_name AS credit_name
       FROM cheques WHERE company_id = ?`,
    )
    .all(companyId) as RawRow[];
  const employees = db
    .prepare(
      `SELECT amount, currency, document_date, nature, NULL AS credit_code, NULL AS credit_name
       FROM employee_claims WHERE company_id = ?`,
    )
    .all(companyId) as RawRow[];

  return [
    ...boss.map((row) => toPosting(row, "未有支付帳戶")),
    ...cheques.map((row) => toPosting(row, "未有銀行帳戶")),
    ...employees.map((row) => toPosting(row, "應付員工 claim")),
  ];
}

export function buildTrialBalance(input: { companyId: number; to: string }): TrialBalance {
  const company = getCompany(input.companyId);
  if (!company) throw new Error("找不到所選公司。");
  const { asOf, rows } = listOpenings(input.companyId);
  const computed = computeTrialBalance({
    openings: rows,
    postings: companyPostings(input.companyId),
    asOf,
    to: input.to,
  });
  return {
    companyId: company.id,
    companyName: company.name,
    asOf,
    to: input.to,
    ...computed,
  };
}
