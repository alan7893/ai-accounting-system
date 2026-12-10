import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import OpenAI from "openai";
import { counterAccountsForCompany, createBossClaim, getBossClaim, getCheque } from "@/lib/claims-db";
import { getCompany, getDb, listNatures } from "@/lib/db";
import { isExtractionConfigured } from "@/lib/extract";
import { findCounterAccount } from "@/lib/payment";
import { resolveUploadPath } from "@/lib/storage";

const execFileAsync = promisify(execFile);

/** matched = linked to an existing row; booked = a 扣賬卡 row was created from this line. */
export type BankLineStatus = "unmatched" | "matched" | "booked" | "ignored" | "income";

export type BankStatement = {
  id: number;
  company_id: number;
  company_name?: string;
  account_code: string | null;
  account_name: string | null;
  period: string | null;
  file_path: string | null;
  file_name: string | null;
  mime_type: string | null;
  status: "uploaded" | "reading" | "read" | "failed";
  error: string | null;
  read_at: string | null;
  created_at: string;
  line_count?: number;
  open_count?: number;
};

export type BankLine = {
  id: number;
  statement_id: number;
  line_no: number;
  txn_date: string | null;
  description: string | null;
  amount: number;
  balance: number | null;
  status: BankLineStatus;
  matched_kind: "boss" | "cheque" | null;
  matched_id: number | null;
  /** Voucher / cheque label of the linked row, for display. */
  matched_label?: string | null;
};

export type ParsedLine = {
  txn_date: string | null;
  description: string | null;
  amount: number;
  balance: number | null;
};

/** Days a receipt date may sit away from the bank posting date and still match. */
export const MATCH_WINDOW_DAYS = 7;

const STATEMENT_COLUMNS = `
  s.id, s.company_id, c.name AS company_name, s.account_code, s.account_name, s.period,
  s.file_path, s.file_name, s.mime_type, s.status, s.error, s.read_at, s.created_at,
  (SELECT COUNT(*) FROM bank_statement_lines l WHERE l.statement_id = s.id) AS line_count,
  (SELECT COUNT(*) FROM bank_statement_lines l WHERE l.statement_id = s.id AND l.status = 'unmatched') AS open_count
`;

export function listBankStatements(companyId?: number): BankStatement[] {
  return getDb()
    .prepare(
      `SELECT ${STATEMENT_COLUMNS}
       FROM bank_statements s JOIN companies c ON c.id = s.company_id
       ${companyId ? "WHERE s.company_id = @companyId" : ""}
       ORDER BY COALESCE(s.period, '') DESC, s.id DESC`,
    )
    .all({ companyId: companyId ?? null }) as BankStatement[];
}

export function getBankStatement(id: number): BankStatement | undefined {
  return getDb()
    .prepare(
      `SELECT ${STATEMENT_COLUMNS}
       FROM bank_statements s JOIN companies c ON c.id = s.company_id
       WHERE s.id = ?`,
    )
    .get(id) as BankStatement | undefined;
}

export function createBankStatement(input: {
  company_id: number;
  account_code?: string | null;
  period?: string | null;
  file_path: string;
  file_name: string;
  mime_type: string;
}): BankStatement {
  if (!getCompany(input.company_id)) throw new Error("找不到所選公司。");
  const accounts = counterAccountsForCompany(input.company_id);
  const account = findCounterAccount(accounts.bank, input.account_code) ?? accounts.bank[0];
  const result = getDb()
    .prepare(
      `INSERT INTO bank_statements (company_id, account_code, account_name, period, file_path, file_name, mime_type)
       VALUES (@company_id, @account_code, @account_name, @period, @file_path, @file_name, @mime_type)`,
    )
    .run({
      company_id: input.company_id,
      account_code: account?.code ?? null,
      account_name: account?.name ?? null,
      period: input.period?.trim() || null,
      file_path: input.file_path,
      file_name: input.file_name,
      mime_type: input.mime_type,
    });
  return getBankStatement(Number(result.lastInsertRowid))!;
}

/** Removes the statement and its lines. Rows booked from it stay in the ledger. */
export function deleteBankStatement(id: number): boolean {
  const result = getDb().prepare(`DELETE FROM bank_statements WHERE id = ?`).run(id);
  return result.changes > 0;
}

export function listBankLines(statementId: number): BankLine[] {
  const rows = getDb()
    .prepare(
      `SELECT id, statement_id, line_no, txn_date, description, amount, balance, status, matched_kind, matched_id
       FROM bank_statement_lines WHERE statement_id = ? ORDER BY line_no, id`,
    )
    .all(statementId) as BankLine[];
  return rows.map((row) => ({ ...row, matched_label: matchedLabel(row) }));
}

function matchedLabel(row: Pick<BankLine, "matched_kind" | "matched_id">): string | null {
  if (row.matched_kind === "boss" && row.matched_id) {
    const claim = getBossClaim(row.matched_id);
    return claim ? (claim.voucher_label ?? `#${claim.id}`) : null;
  }
  if (row.matched_kind === "cheque" && row.matched_id) {
    const cheque = getCheque(row.matched_id);
    return cheque ? `支票 ${cheque.cheque_number || `#${cheque.id}`}` : null;
  }
  return null;
}

function getLine(id: number): BankLine | undefined {
  return getDb()
    .prepare(
      `SELECT id, statement_id, line_no, txn_date, description, amount, balance, status, matched_kind, matched_id
       FROM bank_statement_lines WHERE id = ?`,
    )
    .get(id) as BankLine | undefined;
}

function dayDiff(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
}

/** Store parsed lines (replacing earlier ones) and link what can be linked. */
export function saveParsedLines(statementId: number, lines: ParsedLine[], period?: string | null): BankLine[] {
  const db = getDb();
  const run = db.transaction(() => {
    db.prepare(`DELETE FROM bank_statement_lines WHERE statement_id = ?`).run(statementId);
    const insert = db.prepare(
      `INSERT INTO bank_statement_lines (statement_id, line_no, txn_date, description, amount, balance, status)
       VALUES (@statement_id, @line_no, @txn_date, @description, @amount, @balance, @status)`,
    );
    lines.forEach((line, index) => {
      insert.run({
        statement_id: statementId,
        line_no: index + 1,
        txn_date: line.txn_date,
        description: line.description,
        amount: line.amount,
        balance: line.balance,
        status: line.amount > 0 ? "income" : "unmatched",
      });
    });
    db.prepare(
      `UPDATE bank_statements
       SET status = 'read', error = NULL, read_at = datetime('now'),
           period = COALESCE(@period, period), updated_at = datetime('now')
       WHERE id = @id`,
    ).run({ id: statementId, period: period?.trim() || null });
  });
  run();
  autoMatch(statementId);
  return listBankLines(statementId);
}

/**
 * Link each unmatched withdrawal to one boss-ledger row or cheque of the same company:
 * same amount (to the cent), date within MATCH_WINDOW_DAYS, not already linked.
 * Rows booked on the statement's own bank account win over other rows.
 */
export function autoMatch(statementId: number): number {
  const statement = getBankStatement(statementId);
  if (!statement) return 0;
  const db = getDb();
  const taken = new Set(
    (db
      .prepare(`SELECT matched_kind, matched_id FROM bank_statement_lines WHERE matched_id IS NOT NULL`)
      .all() as Array<{ matched_kind: string; matched_id: number }>).map((r) => `${r.matched_kind}:${r.matched_id}`),
  );
  const open = (db
    .prepare(`SELECT * FROM bank_statement_lines WHERE statement_id = ? AND status = 'unmatched' ORDER BY line_no`)
    .all(statementId) as BankLine[]);
  const bossRows = db
    .prepare(
      `SELECT id, amount, document_date, paid_at, counter_account_code, ledger_kind
       FROM boss_claims WHERE company_id = ?`,
    )
    .all(statement.company_id) as Array<{
    id: number;
    amount: number;
    document_date: string | null;
    paid_at: string | null;
    counter_account_code: string | null;
    ledger_kind: string;
  }>;
  const chequeRows = db
    .prepare(`SELECT id, amount, cheque_date, document_date, paid_at FROM cheques WHERE company_id = ?`)
    .all(statement.company_id) as Array<{
    id: number;
    amount: number;
    cheque_date: string | null;
    document_date: string | null;
    paid_at: string | null;
  }>;
  const link = db.prepare(
    `UPDATE bank_statement_lines
     SET status = 'matched', matched_kind = @kind, matched_id = @id, updated_at = datetime('now')
     WHERE id = @line`,
  );
  let linked = 0;
  for (const line of open) {
    if (!line.txn_date) continue;
    const want = Math.round(-line.amount * 100);
    const near = (dates: Array<string | null>) =>
      dates.some((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d) && dayDiff(d, line.txn_date!) <= MATCH_WINDOW_DAYS);
    const bossHits = bossRows
      .filter((r) => Math.round(r.amount * 100) === want && !taken.has(`boss:${r.id}`))
      .filter((r) => near([r.paid_at, r.document_date]))
      .sort((a, b) => Number(b.counter_account_code === statement.account_code) - Number(a.counter_account_code === statement.account_code));
    const chequeHits = chequeRows
      .filter((r) => Math.round(r.amount * 100) === want && !taken.has(`cheque:${r.id}`))
      .filter((r) => near([r.paid_at, r.cheque_date, r.document_date]));
    const hit = bossHits[0]
      ? { kind: "boss" as const, id: bossHits[0].id }
      : chequeHits[0]
        ? { kind: "cheque" as const, id: chequeHits[0].id }
        : null;
    if (!hit) continue;
    link.run({ kind: hit.kind, id: hit.id, line: line.id });
    taken.add(`${hit.kind}:${hit.id}`);
    linked += 1;
  }
  return linked;
}

/** Create a 扣賬卡 row for an unmatched withdrawal and link it. */
export function bookBankLine(lineId: number, input: { nature: string; vendor_name?: string | null }) {
  const line = getLine(lineId);
  if (!line) throw new Error("找不到此交易。");
  if (line.status !== "unmatched") throw new Error("此交易已處理。");
  if (line.amount >= 0) throw new Error("只可入帳支出。");
  const statement = getBankStatement(line.statement_id)!;
  const nature = input.nature.trim();
  const own = listNatures(statement.company_id).find((n) => n.label === nature);
  if (!own) throw new Error("請揀此公司的科目。");
  const claim = createBossClaim({
    boss_name: "扣賬卡",
    company_id: statement.company_id,
    amount: Math.round(-line.amount * 100) / 100,
    currency: "HKD",
    document_date: line.txn_date,
    paid_at: line.txn_date,
    vendor_name: input.vendor_name?.trim() || line.description,
    description: "銀行月結單",
    nature,
    ledger_kind: "debit_card",
    counter_account_code: statement.account_code,
  });
  getDb()
    .prepare(
      `UPDATE bank_statement_lines
       SET status = 'booked', matched_kind = 'boss', matched_id = ?, updated_at = datetime('now')
       WHERE id = ?`,
    )
    .run(claim.id, lineId);
  return claim;
}

export function setBankLineStatus(lineId: number, action: "ignore" | "reopen"): BankLine {
  const line = getLine(lineId);
  if (!line) throw new Error("找不到此交易。");
  if (action === "ignore") {
    getDb()
      .prepare(`UPDATE bank_statement_lines SET status = 'ignored', updated_at = datetime('now') WHERE id = ?`)
      .run(lineId);
  } else {
    // Reopen drops the link only; a row booked from this line stays in the ledger.
    getDb()
      .prepare(
        `UPDATE bank_statement_lines
         SET status = CASE WHEN amount > 0 THEN 'income' ELSE 'unmatched' END,
             matched_kind = NULL, matched_id = NULL, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .run(lineId);
  }
  return { ...getLine(lineId)!, matched_label: null };
}

// ───────────── Reading the statement ─────────────

export function buildStatementPrompt(): string {
  return [
    "You read a Hong Kong bank statement. Return JSON only:",
    '{"period":"YYYY-MM","lines":[{"date":"YYYY-MM-DD","description":"...","amount":-123.45,"balance":1000.00}]}',
    "Rules:",
    "- One item per transaction, in statement order. Skip opening/closing balance and total rows.",
    "- amount: withdrawals / debits are negative, deposits / credits are positive.",
    "- balance: the running balance after the transaction, or null if not shown.",
    "- description: the transaction text as printed (merchant, reference), one line.",
    "- Dates must be full YYYY-MM-DD; use the statement period to fill in the year.",
  ].join("\n");
}

export function parseStatementJson(text: string): { period: string | null; lines: ParsedLine[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^```(?:json)?|```$/gm, "").trim());
  } catch {
    throw new Error("辨識結果無法解析。");
  }
  const obj = (raw ?? {}) as { period?: unknown; lines?: unknown };
  const list = Array.isArray(obj.lines) ? obj.lines : [];
  const lines: ParsedLine[] = [];
  for (const item of list) {
    const r = (item ?? {}) as Record<string, unknown>;
    const amount = toNumber(r.amount);
    if (amount == null || amount === 0) continue;
    const date = typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date.trim()) ? r.date.trim() : null;
    lines.push({
      txn_date: date,
      description: typeof r.description === "string" ? r.description.trim().slice(0, 300) || null : null,
      amount,
      balance: toNumber(r.balance),
    });
  }
  const period = typeof obj.period === "string" && /^\d{4}-\d{2}$/.test(obj.period.trim()) ? obj.period.trim() : null;
  return { period, lines };
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value * 100) / 100;
  if (typeof value === "string") {
    const cleaned = value.replace(/[,\s$HKD]/gi, "");
    const negative = /^\(.*\)$/.test(cleaned) || /DR$/i.test(value.trim());
    const n = Number(cleaned.replace(/[()]/g, "").replace(/DR$|CR$/i, ""));
    if (Number.isFinite(n)) return Math.round((negative ? -Math.abs(n) : n) * 100) / 100;
  }
  return null;
}

async function pdfText(absolutePath: string): Promise<string> {
  const { stdout } = await execFileAsync("pdftotext", ["-layout", absolutePath, "-"], {
    maxBuffer: 20 * 1024 * 1024,
  });
  return stdout;
}

/** AI read: PDF → text → model; image → model with the picture. */
export async function readBankStatement(statementId: number): Promise<BankLine[]> {
  const statement = getBankStatement(statementId);
  if (!statement) throw new Error("找不到此月結單。");
  if (!isExtractionConfigured()) throw new Error("自動辨識不可用。");
  const absolute = statement.file_path ? resolveUploadPath(statement.file_path) : null;
  if (!absolute) throw new Error("找不到月結單檔案。");
  const db = getDb();
  db.prepare(`UPDATE bank_statements SET status = 'reading', error = NULL WHERE id = ?`).run(statementId);
  try {
    const model = process.env.OPENAI_VISION_MODEL?.trim() || "gpt-4o-mini";
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const prompt = buildStatementPrompt();
    let content: OpenAI.Chat.Completions.ChatCompletionContentPart[];
    if ((statement.mime_type || "").includes("pdf")) {
      const text = (await pdfText(absolute)).trim();
      if (!text) throw new Error("此 PDF 沒有文字（可能是掃描檔），請改為上載相片。");
      content = [{ type: "text", text: `${prompt}\n\nSTATEMENT TEXT:\n${text.slice(0, 120_000)}` }];
    } else {
      const base64 = fs.readFileSync(absolute).toString("base64");
      content = [
        { type: "text", text: prompt },
        { type: "image_url", image_url: { url: `data:${statement.mime_type};base64,${base64}` } },
      ];
    }
    const completion = await client.chat.completions.create({
      model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content }],
    });
    const parsed = parseStatementJson(completion.choices[0]?.message?.content || "{}");
    if (!parsed.lines.length) throw new Error("讀唔到交易。");
    return saveParsedLines(statementId, parsed.lines, parsed.period);
  } catch (error) {
    const message = error instanceof Error ? error.message : "讀取失敗。";
    db.prepare(`UPDATE bank_statements SET status = 'failed', error = ? WHERE id = ?`).run(message, statementId);
    throw new Error(message);
  }
}
