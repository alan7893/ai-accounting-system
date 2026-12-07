"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { EntryCharts } from "@/components/EntryCharts";
import { FilePreview } from "@/components/FilePreview";
import { NatureSelect } from "@/components/NatureSelect";
import { PaymentFields, PaymentSourceTabs } from "@/components/PaymentFields";
import { formatNature, natureKey, type NatureChoice } from "@/lib/nature";
import { PAYMENT_SOURCE_LABELS, type PaymentSource } from "@/lib/payment";
import { statusFromReimbursementDate } from "@/lib/reimbursement";
import type { Company, Entry, MatchMode } from "@/lib/types";

type Props = {
  companies: Company[];
  initialEntries: Entry[];
  natures: NatureChoice[];
  initialPaymentSource?: PaymentSource;
  initialCompanyId?: string;
};

type Draft = {
  company_id: string;
  amount: string;
  currency: string;
  document_date: string;
  claim_day: string;
  nature: string;
  payment_source: PaymentSource;
  counter_account_code: string;
  reimbursement_date: string;
  invoice_number: string;
  vendor_name: string;
  description: string;
};

const MODE_HINT: Record<MatchMode, string> = {
  filter:
    "一般篩選：發票日期、報銷日、金額範圍、報銷狀態與關鍵字可一併使用。公司用上方分頁選擇，會跟這些條件一起生效。關鍵字比對商戶、發票號碼、說明、公司名稱或性質（包含即可）。",
  exact:
    "完全相符：字句須與公司名稱、性質、商戶、發票號碼或說明完全相同（忽略英文大小寫）；金額須與輸入金額完全相同。上方的公司分頁、日期與金額範圍仍然生效。",
  similar:
    "相近：公司名稱或性質相近即可。若填搜尋金額，單據金額須在 ±10% 以內，而且最少容許相差 $1。公司分頁與其他篩選仍然生效。",
};

function newEntryHref(paymentSource: PaymentSource, companyId: string) {
  const params = new URLSearchParams();
  if (paymentSource === "director") params.set("source", "director");
  if (companyId) params.set("companyId", companyId);
  const query = params.toString();
  return query ? `/entries/new?${query}` : "/entries/new";
}

function formatAmount(amount: number, currency: string) {
  return `${currency} ${amount.toLocaleString("zh-HK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function natureLabel(value: string | null, natures: NatureChoice[]) {
  if (!value) return "—";
  const match = natures.find((nature) => natureKey(nature.label) === natureKey(value));
  return match ? formatNature(match) : value;
}

function draftFromEntry(entry: Entry): Draft {
  return {
    company_id: String(entry.company_id),
    amount: String(entry.amount),
    currency: entry.currency,
    document_date: entry.document_date || "",
    claim_day: entry.claim_day || "",
    nature: entry.nature || "",
    payment_source: entry.payment_source === "director" ? "director" : "bank",
    counter_account_code: entry.counter_account_code,
    reimbursement_date: entry.reimbursement_date || "",
    invoice_number: entry.invoice_number || "",
    vendor_name: entry.vendor_name || "",
    description: entry.description || "",
  };
}

export function EntriesBrowser({
  companies,
  initialEntries,
  natures,
  initialPaymentSource = "bank",
  initialCompanyId = "",
}: Props) {
  const [companyId, setCompanyId] = useState(initialCompanyId);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [claimDayFrom, setClaimDayFrom] = useState("");
  const [claimDayTo, setClaimDayTo] = useState("");
  const [amountMin, setAmountMin] = useState("");
  const [amountMax, setAmountMax] = useState("");
  const [q, setQ] = useState("");
  const [searchAmount, setSearchAmount] = useState("");
  const [claimStatus, setClaimStatus] = useState("");
  const [sort, setSort] = useState("");
  const [paymentSource, setPaymentSource] = useState<PaymentSource>(initialPaymentSource);
  const [match, setMatch] = useState<MatchMode>("filter");
  const [entries, setEntries] = useState(initialEntries);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [preview, setPreview] = useState<Entry | null>(null);
  const editFormRef = useRef<HTMLFormElement>(null);

  const visibleEntries = useMemo(
    () =>
      entries.filter((entry) => {
        if (entry.payment_source !== paymentSource) return false;
        if (companyId && String(entry.company_id) !== companyId) return false;
        return true;
      }),
    [entries, paymentSource, companyId],
  );
  const total = useMemo(
    () => visibleEntries.reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0),
    [visibleEntries],
  );
  const editingEntry = visibleEntries.find((entry) => entry.id === editingId) ?? null;

  useEffect(() => {
    if (editingId !== null) editFormRef.current?.scrollIntoView({ block: "nearest" });
  }, [editingId]);

  async function applyFilters(overrides?: { sort?: string; paymentSource?: PaymentSource }) {
    setLoading(true);
    setError(null);
    const sortValue = overrides?.sort ?? sort;
    const source = overrides?.paymentSource ?? paymentSource;
    try {
      const params = new URLSearchParams();
      params.set("match", match);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      if (claimDayFrom) params.set("claimDayFrom", claimDayFrom);
      if (claimDayTo) params.set("claimDayTo", claimDayTo);
      if (amountMin) params.set("amountMin", amountMin);
      if (amountMax) params.set("amountMax", amountMax);
      if (claimStatus) params.set("claimStatus", claimStatus);
      if (q.trim()) params.set("q", q.trim());
      if (match !== "filter" && searchAmount !== "") params.set("searchAmount", searchAmount);
      if (sortValue.startsWith("reimbursement_date:")) {
        const [, direction] = sortValue.split(":");
        params.set("sort", "reimbursement_date");
        params.set("order", direction === "asc" ? "asc" : "desc");
      }
      params.set("paymentSource", source);
      const res = await fetch(`/api/entries?${params.toString()}`);
      const data = (await res.json()) as { entries?: Entry[]; error?: string };
      if (!res.ok) {
        setError(data.error || "篩選失敗。");
        return;
      }
      setEntries(data.entries || []);
    } catch {
      setError("無法連線到伺服器。");
    } finally {
      setLoading(false);
    }
  }

  async function onDelete(id: number) {
    if (!confirm("確定刪除此單據？相關檔案也會一併刪除。")) return;
    const res = await fetch(`/api/entries/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setError(data.error || "刪除失敗。");
      return;
    }
    setEntries((prev) => prev.filter((entry) => entry.id !== id));
    if (editingId === id) {
      setEditingId(null);
      setDraft(null);
    }
  }

  async function onReimbursementDate(entry: Entry, value: string) {
    setBusyId(entry.id);
    setError(null);
    try {
      const res = await fetch(`/api/entries/${entry.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reimbursement_date: value || null }),
      });
      const data = (await res.json()) as { entry?: Entry; error?: string };
      if (!res.ok || !data.entry) {
        setError(data.error || "未能更新已報銷日期。");
        return;
      }
      if (sort.startsWith("reimbursement_date:")) {
        await applyFilters();
      } else {
        setEntries((prev) => prev.map((item) => (item.id === entry.id ? data.entry! : item)));
      }
      if (editingId === entry.id) {
        setDraft((current) =>
          current ? { ...current, reimbursement_date: data.entry?.reimbursement_date || "" } : current,
        );
      }
    } catch {
      setError("無法連線到伺服器。");
    } finally {
      setBusyId(null);
    }
  }

  async function onSaveEdit(event: FormEvent) {
    event.preventDefault();
    if (!draft || editingId === null) return;
    setBusyId(editingId);
    setError(null);
    try {
      const res = await fetch(`/api/entries/${editingId}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          company_id: Number(draft.company_id),
          amount: Number(draft.amount),
          currency: draft.currency,
          document_date: draft.document_date,
          claim_day: draft.claim_day,
          nature: draft.nature,
          payment_source: draft.payment_source,
          counter_account_code: draft.counter_account_code,
          reimbursement_date: draft.reimbursement_date,
          invoice_number: draft.invoice_number,
          vendor_name: draft.vendor_name,
          description: draft.description,
        }),
      });
      const data = (await res.json()) as { entry?: Entry; error?: string };
      if (!res.ok || !data.entry) {
        setError(data.error || "儲存失敗。");
        return;
      }
      setEntries((prev) => prev.map((item) => (item.id === data.entry!.id ? data.entry! : item)));
      setEditingId(null);
      setDraft(null);
    } catch {
      setError("無法連線到伺服器。");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div style={{ display: "grid", gap: "1.1rem" }}>
      <section className="panel ledger-panel rise">
        <div className="company-tabs" role="tablist" aria-label="公司">
          <button
            type="button"
            role="tab"
            className="company-tab"
            aria-selected={companyId === ""}
            onClick={() => setCompanyId("")}
          >
            全部
          </button>
          {companies.map((company) => (
            <button
              key={company.id}
              type="button"
              role="tab"
              className="company-tab"
              title={company.name}
              aria-selected={companyId === String(company.id)}
              onClick={() => setCompanyId(String(company.id))}
            >
              {company.name}
            </button>
          ))}
        </div>
        <div className="page-head">
          <div>
            <h1 className="page-title">單據列表</h1>
            <p className="page-lead">
              上方是公司資料夾。支付分頁仍然分開銀行支付和董事墊支。發票日期是單據上的日期。報銷日是拍照當天。已報銷日期填了就是已報銷，留空就是未報銷。
            </p>
          </div>
          <Link className="btn btn-primary" href={newEntryHref(paymentSource, companyId)}>
            新增單據
          </Link>
        </div>

        <PaymentSourceTabs
          value={paymentSource}
          onChange={(next) => {
            setPaymentSource(next);
            void applyFilters({ paymentSource: next });
          }}
        />
        <p className="field-note" style={{ marginTop: "0.7rem" }}>
          銀行支付預設入 2000-0001 BOC Bank Account。董事墊支預設入 3000-0001 Director C/A。
        </p>

        <div className="mode-switch" role="group" aria-label="搜尋方式">
          {(
            [
              ["filter", "一般篩選"],
              ["exact", "完全相符"],
              ["similar", "相近"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className="btn btn-secondary"
              aria-pressed={match === value}
              onClick={() => setMatch(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="field-note" style={{ marginTop: "0.7rem" }}>
          {MODE_HINT[match]}
        </p>

        <div className="form-grid" style={{ marginTop: "0.9rem" }}>
          <div className="field">
            <label htmlFor="filter-claim">報銷狀態</label>
            <select
              id="filter-claim"
              value={claimStatus}
              onChange={(e) => setClaimStatus(e.target.value)}
            >
              <option value="">全部</option>
              <option value="unclaimed">未報銷</option>
              <option value="claimed">已報銷</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="date-from">發票日期由</label>
            <input
              id="date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="date-to">發票日期至</label>
            <input
              id="date-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="claim-day-from">報銷日由</label>
            <input
              id="claim-day-from"
              type="date"
              value={claimDayFrom}
              onChange={(e) => setClaimDayFrom(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="claim-day-to">報銷日至</label>
            <input
              id="claim-day-to"
              type="date"
              value={claimDayTo}
              onChange={(e) => setClaimDayTo(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="amount-min">金額由</label>
            <input
              id="amount-min"
              type="number"
              inputMode="decimal"
              step="0.01"
              value={amountMin}
              onChange={(e) => setAmountMin(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="amount-max">金額至</label>
            <input
              id="amount-max"
              type="number"
              inputMode="decimal"
              step="0.01"
              value={amountMax}
              onChange={(e) => setAmountMax(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="sort">排序</label>
            <select
              id="sort"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                void applyFilters({ sort: e.target.value });
              }}
            >
              <option value="">發票日期（新到舊）</option>
              <option value="reimbursement_date:desc">已報銷日期（新到舊）</option>
              <option value="reimbursement_date:asc">已報銷日期（舊到新）</option>
            </select>
            <p className="field-note">依已報銷日期排序時，未填日期的單據排在最後。</p>
          </div>
          <div className="field">
            <label htmlFor="q">{match === "filter" ? "關鍵字" : "字句"}</label>
            <input
              id="q"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={
                match === "similar" ? "公司名稱或性質" : match === "exact" ? "完整字句" : "商戶／發票號／說明／性質"
              }
            />
          </div>
          {match !== "filter" ? (
            <div className="field">
              <label htmlFor="search-amount">搜尋金額</label>
              <input
                id="search-amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                value={searchAmount}
                onChange={(e) => setSearchAmount(e.target.value)}
              />
              <p className="field-note">
                {match === "exact" ? "須完全相同。" : "容許 ±10%，最少相差 $1。"}
              </p>
            </div>
          ) : null}
        </div>
        <div style={{ marginTop: "0.9rem", display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
          <button className="btn btn-primary" type="button" onClick={() => void applyFilters()} disabled={loading}>
            {loading ? "篩選中…" : "套用篩選"}
          </button>
          <button
            className="btn btn-secondary"
            type="button"
            onClick={() => {
              setCompanyId("");
              setDateFrom("");
              setDateTo("");
              setClaimDayFrom("");
              setClaimDayTo("");
              setAmountMin("");
              setAmountMax("");
              setQ("");
              setSearchAmount("");
              setClaimStatus("");
              setSort("");
              setMatch("filter");
              setEntries(initialEntries);
              setError(null);
            }}
          >
            重設
          </button>
        </div>
        {error ? <div className="banner err" style={{ marginTop: "0.9rem" }}>{error}</div> : null}
      </section>

      <section className="panel rise" style={{ padding: "1.1rem", borderRadius: "1rem" }}>
        <div className="page-head" style={{ marginBottom: "0.8rem" }}>
          <strong>共 {visibleEntries.length} 筆</strong>
          <span style={{ color: "var(--muted)" }}>
            目前列表金額合計（未換匯）：{total.toLocaleString("zh-HK", { minimumFractionDigits: 2 })}
          </span>
        </div>

        {visibleEntries.length === 0 ? (
          <div className="banner">
            {initialEntries.length === 0 && entries.length === 0
              ? "尚無單據。可先建立公司，再新增並上傳收據。"
              : companyId
                ? "此公司在這個支付方式下沒有符合的單據。可改公司分頁、支付分頁，或放寬篩選。"
                : "此支付方式沒有符合的單據。可改另一個分頁，或放寬篩選。"}
          </div>
        ) : (
          <div className="sheet-block">
            <EntryCharts entries={visibleEntries} natures={natures} />
            <p className="field-note sheet-scroll-hint">向左右滑動可看全部欄位。表頭會固定在表格上方。</p>
            <div className="sheet-scroll" role="region" aria-label="單據表格" tabIndex={0}>
              <table className="sheet">
                <thead>
                  <tr>
                    <th scope="col">發票日期</th>
                    <th scope="col">發票號碼</th>
                    <th scope="col" className="num">金額</th>
                    <th scope="col">性質</th>
                    <th scope="col">商戶</th>
                    <th scope="col">公司</th>
                    <th scope="col">相片 / 檔案</th>
                    <th scope="col">報銷日</th>
                    <th scope="col">已報銷日期</th>
                    <th scope="col">支付</th>
                    <th scope="col">支付帳戶</th>
                    <th scope="col">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleEntries.map((entry, index) => {
                    const editing = editingId === entry.id;
                    const status = statusFromReimbursementDate(entry.reimbursement_date);
                    return (
                      <tr
                        key={entry.id}
                        className={`${index % 2 === 1 ? "sheet-alt" : ""} ${editing ? "sheet-editing" : ""}`.trim()}
                      >
                        <td>{entry.document_date || "—"}</td>
                        <td>{entry.invoice_number || "—"}</td>
                        <td className="num">{formatAmount(entry.amount, entry.currency)}</td>
                        <td>{natureLabel(entry.nature, natures)}</td>
                        <td className="sheet-clip">
                          <div>{entry.vendor_name || "—"}</div>
                          {entry.description ? <div className="sheet-sub">{entry.description}</div> : null}
                        </td>
                        <td>{entry.company_name || "—"}</td>
                        <td>
                          {entry.file_path ? (
                            <button
                              type="button"
                              className="file-link"
                              onClick={() => setPreview(entry)}
                            >
                              {entry.file_name || "查看"}
                            </button>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>{entry.claim_day || "—"}</td>
                        <td className={status === "claimed" ? "claimed-date" : "unclaimed-date"}>
                          <input
                            aria-label={`已報銷日期 ${entry.invoice_number || entry.company_name || entry.id}`}
                            type="date"
                            value={entry.reimbursement_date || ""}
                            disabled={busyId === entry.id}
                            onChange={(event) => onReimbursementDate(entry, event.target.value)}
                          />
                        </td>
                        <td>{PAYMENT_SOURCE_LABELS[entry.payment_source]}</td>
                        <td>
                          {entry.counter_account_code} {entry.counter_account_name}
                        </td>
                        <td>
                          <div className="sheet-actions">
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => {
                                if (editingId === entry.id) {
                                  setEditingId(null);
                                  setDraft(null);
                                  return;
                                }
                                setEditingId(entry.id);
                                setDraft(draftFromEntry(entry));
                              }}
                            >
                              {editing ? "取消" : "修改"}
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger"
                              onClick={() => onDelete(entry.id)}
                            >
                              刪除
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {editingEntry && draft ? (
              <form ref={editFormRef} className="edit-form" onSubmit={onSaveEdit}>
                <p className="field-note">
                  正在修改 {editingEntry.company_name || "這筆單據"}
                  {editingEntry.invoice_number ? ` · ${editingEntry.invoice_number}` : ""}
                </p>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor={`company-${editingEntry.id}`}>公司</label>
                    <select
                      id={`company-${editingEntry.id}`}
                      value={draft.company_id}
                      onChange={(e) => setDraft({ ...draft, company_id: e.target.value })}
                    >
                      {companies.map((company) => (
                        <option key={company.id} value={company.id}>
                          {company.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor={`amount-${editingEntry.id}`}>金額</label>
                    <input
                      id={`amount-${editingEntry.id}`}
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      value={draft.amount}
                      onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`currency-${editingEntry.id}`}>貨幣</label>
                    <input
                      id={`currency-${editingEntry.id}`}
                      value={draft.currency}
                      onChange={(e) =>
                        setDraft({ ...draft, currency: e.target.value.toUpperCase() })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`doc-${editingEntry.id}`}>發票日期</label>
                    <input
                      id={`doc-${editingEntry.id}`}
                      type="date"
                      value={draft.document_date}
                      onChange={(e) => setDraft({ ...draft, document_date: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`day-${editingEntry.id}`}>報銷日</label>
                    <input
                      id={`day-${editingEntry.id}`}
                      type="date"
                      value={draft.claim_day}
                      onChange={(e) => setDraft({ ...draft, claim_day: e.target.value })}
                    />
                  </div>
                  <div className="field" style={{ gridColumn: "1 / -1" }}>
                    <PaymentFields
                      source={draft.payment_source}
                      code={draft.counter_account_code}
                      idPrefix={`edit-${editingEntry.id}`}
                      onSourceChange={(source) =>
                        setDraft((current) =>
                          current ? { ...current, payment_source: source } : current,
                        )
                      }
                      onCodeChange={(code) =>
                        setDraft((current) =>
                          current ? { ...current, counter_account_code: code } : current,
                        )
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`nature-${editingEntry.id}`}>性質</label>
                    <NatureSelect
                      id={`nature-${editingEntry.id}`}
                      value={draft.nature}
                      natures={natures}
                      onChange={(value) => setDraft({ ...draft, nature: value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`reimburse-edit-${editingEntry.id}`}>已報銷日期</label>
                    <input
                      id={`reimburse-edit-${editingEntry.id}`}
                      type="date"
                      value={draft.reimbursement_date}
                      onChange={(e) =>
                        setDraft({ ...draft, reimbursement_date: e.target.value })
                      }
                    />
                    <p className="field-note">填了就是已報銷，留空就是未報銷。這不是報銷日。</p>
                  </div>
                  <div className="field">
                    <label htmlFor={`invoice-${editingEntry.id}`}>發票／收據號碼</label>
                    <input
                      id={`invoice-${editingEntry.id}`}
                      value={draft.invoice_number}
                      onChange={(e) => setDraft({ ...draft, invoice_number: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`vendor-${editingEntry.id}`}>商戶</label>
                    <input
                      id={`vendor-${editingEntry.id}`}
                      value={draft.vendor_name}
                      onChange={(e) => setDraft({ ...draft, vendor_name: e.target.value })}
                    />
                  </div>
                  <div className="field" style={{ gridColumn: "1 / -1" }}>
                    <label htmlFor={`desc-${editingEntry.id}`}>說明</label>
                    <textarea
                      id={`desc-${editingEntry.id}`}
                      rows={2}
                      value={draft.description}
                      onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    />
                  </div>
                </div>
                <button className="btn btn-primary" type="submit" disabled={busyId === editingEntry.id}>
                  {busyId === editingEntry.id ? "儲存中…" : "儲存修改"}
                </button>
              </form>
            ) : null}
          </div>
        )}
      </section>
      {preview?.file_path ? (
        <FilePreview
          filePath={preview.file_path}
          fileName={preview.file_name || preview.file_path}
          mimeType={preview.mime_type}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </div>
  );
}
