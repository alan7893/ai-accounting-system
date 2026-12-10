"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { BankLine, BankStatement } from "@/lib/bank-statements";
import { formatNature } from "@/lib/nature";
import type { Nature } from "@/lib/types";

type Props = {
  initialStatement: BankStatement;
  initialLines: BankLine[];
  natures: Nature[];
  aiAvailable: boolean;
};

type Filter = "todo" | "all";

const money = (n: number) =>
  n.toLocaleString("en-HK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function BankStatementView({ initialStatement, initialLines, natures, aiAvailable }: Props) {
  const router = useRouter();
  const search = useSearchParams();
  const [statement, setStatement] = useState(initialStatement);
  const [lines, setLines] = useState(initialLines);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("todo");
  const [picks, setPicks] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const autoStarted = useRef(false);

  // Expense codes first (6xxx), so the common choice is near the top.
  const natureOptions = useMemo(
    () =>
      [...natures].sort((a, b) => {
        const ea = (a.account_code || "").startsWith("6") ? 0 : 1;
        const eb = (b.account_code || "").startsWith("6") ? 0 : 1;
        return ea - eb || (a.account_code || "").localeCompare(b.account_code || "");
      }),
    [natures],
  );

  const counts = useMemo(() => {
    const c = { unmatched: 0, matched: 0, booked: 0, ignored: 0, income: 0 };
    for (const l of lines) c[l.status] += 1;
    return c;
  }, [lines]);

  const shown = filter === "todo" ? lines.filter((l) => l.status === "unmatched") : lines;

  async function read() {
    setReading(true);
    setError(null);
    try {
      const res = await fetch(`/api/bank-statements/${statement.id}/read`, { method: "POST" });
      const data = (await res.json()) as { statement?: BankStatement; lines?: BankLine[]; error?: string };
      if (!res.ok) {
        setError(data.error || "讀取失敗。");
        setStatement((s) => ({ ...s, status: "failed" }));
        return;
      }
      if (data.statement) setStatement(data.statement);
      setLines(data.lines || []);
      setFilter((data.lines || []).some((l) => l.status === "unmatched") ? "todo" : "all");
    } catch {
      setError("無法連線到伺服器。");
    } finally {
      setReading(false);
    }
  }

  // Fresh upload with ?read=1 → read straight away.
  useEffect(() => {
    if (autoStarted.current) return;
    if (search.get("read") === "1" && aiAvailable && statement.status === "uploaded") {
      autoStarted.current = true;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-off read right after upload
      void read();
      router.replace(`/bank/${statement.id}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(line: BankLine, body: Record<string, unknown>) {
    setBusy(line.id);
    setError(null);
    try {
      const res = await fetch(`/api/bank-statements/lines/${line.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { lines?: BankLine[]; error?: string };
      if (!res.ok) {
        setError(data.error || "操作失敗。");
        return;
      }
      setLines(data.lines || []);
    } catch {
      setError("無法連線到伺服器。");
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!confirm("刪除此月結單？已入帳的單會保留。")) return;
    const res = await fetch(`/api/bank-statements/${statement.id}`, { method: "DELETE" });
    if (res.ok) router.push(`/bank?companyId=${statement.company_id}`);
  }

  return (
    <div className="stack">
      <section className="panel card-pad">
        <div className="title-row">
          <div>
            <Link href={`/bank?companyId=${statement.company_id}`} className="back-link">
              ← 月結單
            </Link>
            <h1 className="page-title">{statement.period || statement.created_at.slice(0, 10)}</h1>
            <p className="page-lead" style={{ margin: "0.2rem 0 0" }}>
              {statement.company_name} · {statement.account_code} {statement.account_name}
            </p>
          </div>
          {statement.file_path ? (
            <a
              className="btn btn-secondary"
              href={`/api/files/${encodeURIComponent(statement.file_path)}`}
              target="_blank"
              rel="noreferrer"
            >
              檔案
            </a>
          ) : null}
        </div>

        <button
          type="button"
          className="btn btn-primary upload-btn"
          style={{ width: "100%", marginTop: "1rem" }}
          onClick={() => void read()}
          disabled={reading || !aiAvailable}
        >
          {reading ? "AI 讀取中…" : statement.status === "read" ? "AI 重新讀取" : "AI 讀取"}
        </button>
        {statement.status === "failed" && statement.error && !error ? (
          <div className="banner err" style={{ marginTop: "0.8rem" }}>
            {statement.error}
          </div>
        ) : null}
        {error ? (
          <div className="banner err" style={{ marginTop: "0.8rem" }}>
            {error}
          </div>
        ) : null}
      </section>

      {lines.length ? (
        <section className="panel card-pad">
          <div className="stat-row">
            <Stat label="未配對" value={counts.unmatched} tone="warn" />
            <Stat label="已配對" value={counts.matched + counts.booked} tone="ok" />
            <Stat label="收入" value={counts.income} />
            <Stat label="略過" value={counts.ignored} />
          </div>
          <div className="mode-switch" style={{ marginTop: "0.9rem" }}>
            <button
              type="button"
              className="btn"
              aria-pressed={filter === "todo"}
              onClick={() => setFilter("todo")}
            >
              未配對
            </button>
            <button type="button" className="btn" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
              全部
            </button>
          </div>

          {shown.length === 0 ? (
            <p className="field-note" style={{ marginTop: "1rem" }}>
              全部已處理
            </p>
          ) : (
            <ul className="txn-list">
              {shown.map((line) => (
                <li key={line.id} className={`txn txn-${line.status}`}>
                  <div className="txn-main">
                    <div className="txn-text">
                      <p className="txn-desc">{line.description || "—"}</p>
                      <p className="txn-date">{line.txn_date || "—"}</p>
                    </div>
                    <p className={`txn-amount ${line.amount < 0 ? "is-out" : "is-in"}`}>
                      {line.amount < 0 ? "−" : "+"}
                      {money(Math.abs(line.amount))}
                    </p>
                  </div>

                  {line.status === "unmatched" ? (
                    <div className="txn-actions">
                      <select
                        aria-label="科目"
                        value={picks[line.id] || ""}
                        onChange={(e) => setPicks({ ...picks, [line.id]: e.target.value })}
                      >
                        <option value="">科目</option>
                        {natureOptions.map((n) => (
                          <option key={n.id} value={n.label}>
                            {formatNature(n)}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={!picks[line.id] || busy === line.id}
                        onClick={() => void act(line, { action: "book", nature: picks[line.id] })}
                      >
                        入帳
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busy === line.id}
                        onClick={() => void act(line, { action: "ignore" })}
                      >
                        略過
                      </button>
                    </div>
                  ) : (
                    <div className="txn-status">
                      <span className={`status-badge ${statusClass(line.status)}`}>
                        {statusText(line)}
                      </span>
                      {line.status !== "income" ? (
                        <button
                          type="button"
                          className="link-btn"
                          disabled={busy === line.id}
                          onClick={() => void act(line, { action: "reopen" })}
                        >
                          撤銷
                        </button>
                      ) : null}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <button type="button" className="link-btn danger" onClick={() => void remove()}>
        刪除月結單
      </button>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "ok" | "warn" }) {
  return (
    <div className={`stat ${tone ? `stat-${tone}` : ""}`}>
      <p className="stat-value">{value}</p>
      <p className="stat-label">{label}</p>
    </div>
  );
}

function statusClass(status: BankLine["status"]): string {
  if (status === "matched" || status === "booked") return "is-claimed";
  return "";
}

function statusText(line: BankLine): string {
  if (line.status === "matched") return `已配對 ${line.matched_label ?? ""}`.trim();
  if (line.status === "booked") return `已入帳 ${line.matched_label ?? ""}`.trim();
  if (line.status === "income") return "收入";
  return "略過";
}
