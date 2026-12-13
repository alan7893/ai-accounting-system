"use client";

import Link from "next/link";
import { FormEvent, Fragment, type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { FilePreview } from "@/components/FilePreview";
import { NatureSelect } from "@/components/NatureSelect";
import { keepSelectedTabInView } from "@/lib/tab-scroll";
import { fiscalYearsOf } from "@/lib/fiscal-year";
import { caMonthlySummary, type CaReferenceMonth } from "@/lib/ca-monthly";
import {
  ALAN_CLAIM_TAB_NAME,
  alanClaimSheetUrl,
  bossSheetRowUrl,
  sheetGidForLedgerKind,
} from "@/lib/boss-sheet-links";
import { invoiceDateRange, hongKongCalendar, type InvoicePeriod } from "@/lib/hk-period";
import { formatNature, natureKey, type NatureChoice } from "@/lib/nature";
import {
  companyCounterAccounts,
  defaultDebitAccount,
  defaultDirectorAccount,
  findCounterAccount,
  type CompanyCounterAccounts,
} from "@/lib/payment";
import { statusFromPaidAt } from "@/lib/paid-at";
import {
  applyColumnFilters,
  columnFiltersActive,
  columnsForTab,
  nextSortState,
  sortRowsByColumn,
  uniqueSelectOptions,
  type ColumnFilterMap,
  type SortState,
  type TableColumnDef,
} from "@/lib/table-columns";
import type {
  BossClaim,
  BossLedgerKind,
  Cheque,
  Company,
  DocumentsTab,
  EmployeeClaim,
  CaSide,
} from "@/lib/types";

type Props = {
  companies: Company[];
  initialEmployeeClaims: EmployeeClaim[];
  initialBossClaims: BossClaim[];
  initialDirectorClaims: BossClaim[];
  initialBankClaims: BossClaim[];
  initialCheques: Cheque[];
  natures: NatureChoice[];
  initialTab?: DocumentsTab;
  initialCompanyId?: string;
  /** Deep-link from Google Sheet: /?tab=boss&voucher=623 */
  initialVoucher?: number | null;
  /** Files per company not yet tied to a voucher. */
  looseCounts?: Record<string, number>;
  /** Director C/A monthly figures from the old book, per company id. */
  caReference?: Record<string, CaReferenceMonth[]>;
};

type Draft = {
  company_id: string;
  amount: string;
  currency: string;
  document_date: string;
  nature: string;
  paid_at: string;
  invoice_number: string;
  vendor_name: string;
  description: string;
  has_warranty: boolean;
  employee_name?: string;
  claim_day?: string;
  boss_name?: string;
  counter_account_code?: string;
  ledger_kind?: BossLedgerKind;
  ca_side?: CaSide;
  writer_name?: string;
  cheque_number?: string;
  cheque_date?: string;
  bank_account_code?: string;
};

type PreviewDoc = {
  file_path: string;
  file_name: string | null;
  mime_type: string | null;
};

const DATE_PRESETS: { id: InvoicePeriod; label: string }[] = [
  { id: "month", label: "本月" },
  { id: "last-month", label: "上月" },
  { id: "quarter", label: "本季" },
  { id: "year", label: "今年" },
];

const TAB_LABELS: Record<DocumentsTab, string> = {
  employee: "員工 claim",
  boss: "老闆 claim",
  director_ca: "Director C/A",
  bank: "銀行支出",
  cheque: "支票",
};

const KIND_TABS: DocumentsTab[] = ["boss", "director_ca", "bank", "employee", "cheque"];

function hongKongToday(now = new Date()): string {
  const { year, month, day } = hongKongCalendar(now);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const NEW_HREF: Record<DocumentsTab, string> = {
  employee: "/employee-claims/new",
  boss: "/boss-claims/new",
  director_ca: "/director-ca/new",
  bank: "/bank-expenses/new",
  cheque: "/cheques/new",
};

const API_PATH: Record<DocumentsTab, string> = {
  employee: "/api/employee-claims",
  boss: "/api/boss-claims",
  director_ca: "/api/boss-claims",
  bank: "/api/boss-claims",
  cheque: "/api/cheques",
};

/** Which boss_claims ledger_kind each boss-ledger tab lists. */
const TAB_LEDGER_KIND: Partial<Record<DocumentsTab, BossLedgerKind>> = {
  boss: "reimbursement",
  director_ca: "director_ca",
  bank: "debit_card",
};

const LEDGER_KIND_LABELS: Record<BossLedgerKind, string> = {
  reimbursement: "老闆 claim（公司付現金畀董事）",
  director_ca: "Director C/A（抵銷董事往來）",
  debit_card: "銀行支出（銀行直接付）",
};

function tabForLedgerKind(kind: BossLedgerKind): DocumentsTab {
  return kind === "director_ca" ? "director_ca" : kind === "debit_card" ? "bank" : "boss";
}

function isBossTab(tab: DocumentsTab): boolean {
  return tab === "boss" || tab === "director_ca" || tab === "bank";
}

/** Director C/A row where the company paid the director (Dr); everything else counts as Cr. */
function isCaDebit(row: unknown): boolean {
  const b = row as Partial<BossClaim>;
  return b?.ledger_kind === "director_ca" && b?.ca_side === "dr";
}

function CaSideTag({ row }: { row: unknown }) {
  const b = row as Partial<BossClaim>;
  if (b?.ledger_kind !== "director_ca") return null;
  return b.ca_side === "dr" ? (
    <span className="ca-side-tag is-dr" title="公司付給董事（Dr Director C/A／Cr 銀行）">Dr</span>
  ) : (
    <span className="ca-side-tag is-cr" title="董事代公司付款（Dr 費用／Cr Director C/A）">Cr</span>
  );
}

function money(value: number) {
  return value.toLocaleString("zh-HK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Signed money: "−" for negatives (Cr − Dr balances, differences). */
function signedMoney(value: number) {
  return `${value < 0 ? "−" : ""}${money(Math.abs(value))}`;
}

function CaMonthlyTable({
  summary,
  hasReference,
  onPick,
}: {
  summary: ReturnType<typeof caMonthlySummary>;
  hasReference: boolean;
  onPick: (ym: string) => void;
}) {
  const { months, undated } = summary;
  if (months.length === 0) {
    return (
      <div className="empty-state">
        <p className="empty-title">呢段時間冇 Director C/A 單據</p>
      </div>
    );
  }
  const sum = months.reduce(
    (acc, m) => {
      acc.cr += m.cr;
      acc.dr += m.dr;
      acc.count += m.count;
      if (m.reference) {
        acc.refCr += m.reference.cr;
        acc.refDr += m.reference.dr;
        acc.diffCr += m.reference.diffCr;
        acc.diffDr += m.reference.diffDr;
      }
      return acc;
    },
    { cr: 0, dr: 0, count: 0, refCr: 0, refDr: 0, diffCr: 0, diffDr: 0 },
  );
  const off = (value: number) => Math.abs(value) >= 0.5;
  const mismatches = months.filter((m) => m.reference && (off(m.reference.diffCr) || off(m.reference.diffDr))).length;
  return (
    <div className="sheet-block">
      <p className="field-note" style={{ margin: 0 }}>
        結餘＝Cr − Dr，正數＝公司欠董事，負數＝董事欠公司。撳月份睇嗰個月嘅單據。
        {hasReference
          ? ` 差額＝網站 − 舊 Sheet，紅色＝唔夾（${mismatches} 個月）。舊 Sheet 冇記嘅月份，差額欄留空。`
          : ""}
        {undated ? ` 另有 ${undated} 筆冇日期，冇計入。` : ""}
      </p>
      <div className="table-wrap">
        <table className="sheet tb-table ca-monthly-table">
          <thead>
            <tr>
              <th>月份</th>
              <th className="num">張數</th>
              <th className="num">月初結餘</th>
              <th className="num">Cr</th>
              <th className="num">Dr</th>
              <th className="num">月尾結餘</th>
              {hasReference ? (
                <>
                  <th className="num ref-col">舊 Sheet Cr</th>
                  <th className="num ref-col">舊 Sheet Dr</th>
                  <th className="num">差額 Cr</th>
                  <th className="num">差額 Dr</th>
                </>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {months.map((m) => {
              const bad = m.reference && (off(m.reference.diffCr) || off(m.reference.diffDr));
              return (
                <tr key={m.ym} className={bad ? "ca-month-off" : undefined}>
                  <td>
                    {m.count ? (
                      <button type="button" className="link-button" onClick={() => onPick(m.ym)}>
                        {m.ym}
                      </button>
                    ) : (
                      m.ym
                    )}
                  </td>
                  <td className="num">{m.count}</td>
                  <td className="num">{signedMoney(m.opening)}</td>
                  <td className="num">{money(m.cr)}</td>
                  <td className="num">{money(m.dr)}</td>
                  <td className="num">{signedMoney(m.closing)}</td>
                  {hasReference ? (
                    m.reference ? (
                      <>
                        <td className="num ref-col">{money(m.reference.cr)}</td>
                        <td className="num ref-col">{money(m.reference.dr)}</td>
                        <td className={`num${off(m.reference.diffCr) ? " diff-off" : ""}`}>
                          {off(m.reference.diffCr) ? signedMoney(m.reference.diffCr) : "✓"}
                        </td>
                        <td className={`num${off(m.reference.diffDr) ? " diff-off" : ""}`}>
                          {off(m.reference.diffDr) ? signedMoney(m.reference.diffDr) : "✓"}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="num ref-col">—</td>
                        <td className="num ref-col">—</td>
                        <td className="num" />
                        <td className="num" />
                      </>
                    )
                  ) : null}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th>合計</th>
              <th className="num">{sum.count}</th>
              <th className="num">{signedMoney(months[0].opening)}</th>
              <th className="num">{money(sum.cr)}</th>
              <th className="num">{money(sum.dr)}</th>
              <th className="num">{signedMoney(months[months.length - 1].closing)}</th>
              {hasReference ? (
                <>
                  <th className="num ref-col">{money(sum.refCr)}</th>
                  <th className="num ref-col">{money(sum.refDr)}</th>
                  <th className={`num${off(sum.diffCr) ? " diff-off" : ""}`}>{signedMoney(sum.diffCr)}</th>
                  <th className={`num${off(sum.diffDr) ? " diff-off" : ""}`}>{signedMoney(sum.diffDr)}</th>
                </>
              ) : null}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function formatAmount(amount: number, currency: string) {
  return `${currency} ${amount.toLocaleString("zh-HK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function natureLabel(value: string | null, natures: NatureChoice[], companyId?: number | null) {
  if (!value) return "—";
  const same = (nature: NatureChoice) => natureKey(nature.label) === natureKey(value);
  const match =
    natures.find((nature) => same(nature) && nature.company_id === companyId) ?? natures.find(same);
  return match ? formatNature(match) : value;
}

function personLabel(tab: DocumentsTab, row: EmployeeClaim | BossClaim | Cheque): string {
  if (tab === "employee") return (row as EmployeeClaim).employee_name;
  if (isBossTab(tab)) return (row as BossClaim).boss_name;
  return (row as Cheque).writer_name;
}

function draftFromRow(tab: DocumentsTab, row: EmployeeClaim | BossClaim | Cheque): Draft {
  const base: Draft = {
    company_id: String(row.company_id),
    amount: String(row.amount),
    currency: row.currency,
    document_date: row.document_date || "",
    nature: row.nature || "",
    paid_at: row.paid_at || "",
    invoice_number: row.invoice_number || "",
    vendor_name: row.vendor_name || "",
    description: row.description || "",
    has_warranty: Boolean(row.has_warranty),
  };
  if (tab === "employee") {
    const e = row as EmployeeClaim;
    return { ...base, employee_name: e.employee_name, claim_day: e.claim_day || "" };
  }
  if (isBossTab(tab)) {
    const b = row as BossClaim;
    return {
      ...base,
      boss_name: b.boss_name,
      counter_account_code: b.counter_account_code || "",
      ledger_kind: b.ledger_kind,
      ca_side: b.ca_side,
    };
  }
  const c = row as Cheque;
  return {
    ...base,
    writer_name: c.writer_name,
    cheque_number: c.cheque_number || "",
    cheque_date: c.cheque_date || "",
    bank_account_code: c.bank_account_code || "",
  };
}

function accountsFor(natures: NatureChoice[], companyId: string | number | null | undefined): CompanyCounterAccounts {
  return companyCounterAccounts(
    natures.map((n) => ({ company_id: n.company_id ?? null, account_code: n.account_code ?? null, label: n.label })),
    companyId,
  );
}

/** Cr Director C/A row whose nature is a bank account: the director put money into the company. */
function isCaDeposit(row: unknown, natures: NatureChoice[]): boolean {
  const b = row as Partial<BossClaim>;
  if (b?.ledger_kind !== "director_ca" || b?.ca_side === "dr" || !b?.nature) return false;
  const label = b.nature.trim().toLowerCase();
  return accountsFor(natures, b.company_id).bank.some((account) => account.name.trim().toLowerCase() === label);
}

function newHref(tab: DocumentsTab, companyId: string) {
  const params = new URLSearchParams();
  if (companyId) params.set("companyId", companyId);
  const query = params.toString();
  const base = NEW_HREF[tab];
  return query ? `${base}?${query}` : base;
}

type ClaimRow = EmployeeClaim | BossClaim | Cheque;

function counterAccountLabel(row: BossClaim) {
  const code = row.counter_account_code || "";
  const name = row.counter_account_name || "";
  return `${code} ${name}`.trim() || "—";
}

function filterValueForColumn(
  tab: DocumentsTab,
  row: ClaimRow,
  column: string,
  natures: NatureChoice[],
): string | number | null | boolean {
  switch (column) {
    case "name":
      return personLabel(tab, row);
    case "voucher_no":
      return isBossTab(tab)
        ? ((row as BossClaim).voucher_label ?? (row as BossClaim).voucher_no ?? null)
        : null;
    case "document_date":
      return row.document_date;
    case "invoice_number":
      return row.invoice_number;
    case "amount":
      return Number(row.amount) || 0;
    case "nature":
      return natureLabel(row.nature, natures, row.company_id);
    case "vendor_name":
      return row.vendor_name;
    case "company_name":
      return row.company_name || null;
    case "claim_day":
      return tab === "employee" ? (row as EmployeeClaim).claim_day : null;
    case "counter_account":
      return isBossTab(tab) ? counterAccountLabel(row as BossClaim) : null;
    case "cheque_number":
      return tab === "cheque" ? (row as Cheque).cheque_number : null;
    case "cheque_date":
      return tab === "cheque" ? (row as Cheque).cheque_date : null;
    case "has_attachment":
      return Boolean(row.file_path);
    case "has_warranty":
      return Boolean(row.has_warranty);
    case "paid_at":
      return statusFromPaidAt(row.paid_at);
    default:
      return null;
  }
}

function sortValueForColumn(
  tab: DocumentsTab,
  row: ClaimRow,
  column: string,
  natures: NatureChoice[],
): string | number | null | boolean {
  if (column === "paid_at") return row.paid_at;
  if (column === "voucher_no") return isBossTab(tab) ? ((row as BossClaim).voucher_no ?? null) : null;
  return filterValueForColumn(tab, row, column, natures);
}

function selectOptionLabel(columnId: string, value: string): string {
  if (columnId === "paid_at") {
    if (value === "paid") return "已付";
    if (value === "unpaid") return "未付";
  }
  if (columnId === "has_warranty") {
    if (value === "true") return "有保養";
    if (value === "false") return "無保養";
  }
  if (columnId === "has_attachment") {
    if (value === "true") return "有附件";
    if (value === "false") return "無附件";
  }
  return value;
}

export function ClaimsBrowser({
  companies,
  initialEmployeeClaims,
  initialBossClaims,
  initialDirectorClaims,
  initialBankClaims,
  initialCheques,
  natures,
  initialTab = "boss",
  initialCompanyId = "",
  initialVoucher = null,
  looseCounts = {},
  caReference = {},
}: Props) {
  const [tab, setTab] = useState<DocumentsTab>(initialTab);
  const [companyId, setCompanyId] = useState(initialCompanyId);
  /** Director C/A financial-year tab ("" = all years). */
  const [fyKey, setFyKey] = useState("");
  /** Director C/A: rows or the month-by-month summary. */
  const [caView, setCaView] = useState<"list" | "monthly">("list");
  /** Director C/A: show one month only ("YYYY-MM"), picked from the summary. */
  const [caMonth, setCaMonth] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [paidStatus, setPaidStatus] = useState("");
  const [hasWarranty, setHasWarranty] = useState("");
  const [sort, setSort] = useState("");
  const [q, setQ] = useState("");
  const [employeeClaims, setEmployeeClaims] = useState(initialEmployeeClaims);
  const [bossClaims, setBossClaims] = useState(initialBossClaims);
  const [directorClaims, setDirectorClaims] = useState(initialDirectorClaims);
  const [bankClaims, setBankClaims] = useState(initialBankClaims);
  const [cheques, setCheques] = useState(initialCheques);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [preview, setPreview] = useState<PreviewDoc | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [columnSort, setColumnSort] = useState<SortState | null>(null);
  // Phones get one card per row instead of the wide table (see MOBILE_QUERY).
  const narrow = useNarrowScreen();
  const [columnFilters, setColumnFilters] = useState<ColumnFilterMap>(() => {
    if (initialVoucher != null && isBossTab(initialTab)) {
      return { voucher_no: { mode: "equals", value: String(initialVoucher) } };
    }
    return {};
  });
  const [highlightVoucher, setHighlightVoucher] = useState<number | null>(
    initialVoucher != null && isBossTab(initialTab)
      ? initialVoucher
      : null,
  );
  const editFormRef = useRef<HTMLFormElement>(null);
  const highlightedRowRef = useRef<HTMLElement | null>(null);

  // One company picked: its name in every row adds nothing.
  const tableColumns = useMemo(
    () => columnsForTab(tab).filter((column) => !(companyId && column.id === "company_name")),
    [tab, companyId],
  );

  const yearEndMonth = companies.find((company) => String(company.id) === companyId)?.year_end_month ?? null;
  const fiscalYears = useMemo(() => {
    if (tab !== "director_ca" || !companyId || !yearEndMonth) return [];
    return fiscalYearsOf(
      directorClaims.filter((row) => String(row.company_id) === companyId).map((row) => row.document_date),
      yearEndMonth,
    );
  }, [tab, companyId, yearEndMonth, directorClaims]);
  const activeFy = fiscalYears.find((fy) => fy.key === fyKey) ?? null;
  /** Director C/A balance (Cr − Dr) of everything dated before the chosen year. */
  const caOpening = useMemo(() => {
    if (!activeFy) return null;
    let balance = 0;
    for (const row of directorClaims) {
      if (String(row.company_id) !== companyId) continue;
      if (!row.document_date || row.document_date >= activeFy.from) continue;
      balance += (isCaDebit(row) ? -1 : 1) * (Number(row.amount) || 0);
    }
    return balance;
  }, [activeFy, directorClaims, companyId]);

  const rows = useMemo(() => {
    const list =
      tab === "employee"
        ? employeeClaims
        : tab === "boss"
          ? bossClaims
          : tab === "director_ca"
            ? directorClaims
            : tab === "bank"
              ? bankClaims
              : cheques;
    return list.filter(
      (row) =>
        (!companyId || String(row.company_id) === companyId) &&
        (!activeFy ||
          (row.document_date != null &&
            row.document_date >= activeFy.from &&
            row.document_date <= activeFy.to)) &&
        (tab !== "director_ca" || !caMonth || (row.document_date ?? "").startsWith(caMonth)),
    );
  }, [tab, employeeClaims, bossClaims, directorClaims, bankClaims, cheques, companyId, activeFy, caMonth]);

  const companyReference = useMemo(
    () => (companyId ? (caReference[companyId] ?? []) : []),
    [caReference, companyId],
  );
  /** Month-by-month Director C/A for the picked company and year (column filters ignored). */
  const caMonthly = useMemo(() => {
    if (tab !== "director_ca" || !companyId) return null;
    const list = directorClaims.filter(
      (row) =>
        String(row.company_id) === companyId &&
        (!activeFy ||
          (row.document_date != null &&
            row.document_date >= activeFy.from &&
            row.document_date <= activeFy.to)),
    );
    return caMonthlySummary({
      rows: list.map((row) => ({
        document_date: row.document_date,
        amount: row.amount,
        side: isCaDebit(row) ? "dr" : "cr",
      })),
      opening: caOpening ?? 0,
      reference: companyReference,
      from: activeFy?.from ?? null,
      to: activeFy?.to ?? null,
    });
  }, [tab, companyId, directorClaims, activeFy, caOpening, companyReference]);

  const displayedRows = useMemo(() => {
    const filtered = applyColumnFilters(rows, columnFilters, (row, column) =>
      filterValueForColumn(tab, row, column, natures),
    );
    if (!columnSort) return filtered;
    const def = tableColumns.find((column) => column.id === columnSort.column);
    if (!def || def.interactive === false) return filtered;
    return sortRowsByColumn(filtered, {
      column: columnSort.column,
      direction: columnSort.direction,
      valueType: def.valueType,
      getValue: (row, column) => sortValueForColumn(tab, row, column, natures),
    });
  }, [rows, columnFilters, columnSort, tab, natures, tableColumns]);

  const total = useMemo(
    () => displayedRows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0),
    [displayedRows],
  );
  const caTotals = useMemo(() => {
    if (tab !== "director_ca") return null;
    let cr = 0;
    let deposit = 0;
    let dr = 0;
    for (const row of displayedRows) {
      const amount = Number(row.amount) || 0;
      if (isCaDebit(row)) dr += amount;
      else if (isCaDeposit(row, natures)) deposit += amount;
      else cr += amount;
    }
    const opening = caOpening ?? 0;
    return { cr, deposit, dr, opening, hasOpening: caOpening != null, balance: opening + cr + deposit - dr };
  }, [displayedRows, tab, caOpening, natures]);
  const paidCount = displayedRows.filter((row) => statusFromPaidAt(row.paid_at) === "paid").length;
  const unpaidCount = displayedRows.length - paidCount;

  const presetRanges = DATE_PRESETS.map((preset) => ({
    ...preset,
    ...invoiceDateRange(preset.id),
  }));
  const activePreset =
    presetRanges.find((preset) => preset.from === dateFrom && preset.to === dateTo)?.id ?? "";

  const initialTotal =
    initialEmployeeClaims.length +
    initialBossClaims.length +
    initialDirectorClaims.length +
    initialBankClaims.length +
    initialCheques.length;
  const bookEmpty = initialTotal === 0;

  const filtersNarrow =
    Boolean(companyId) ||
    q.trim() !== "" ||
    paidStatus !== "" ||
    hasWarranty !== "" ||
    dateFrom !== "" ||
    dateTo !== "" ||
    sort !== "" ||
    columnSort !== null ||
    columnFiltersActive(columnFilters);

  useEffect(() => {
    if (editingId !== null) editFormRef.current?.scrollIntoView({ block: "nearest" });
  }, [editingId]);

  useEffect(() => {
    if (highlightVoucher == null) return;
    const node = highlightedRowRef.current;
    if (!node) return;
    node.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [highlightVoucher, displayedRows, narrow]);

  function setRowsForTab(kind: DocumentsTab, next: EmployeeClaim[] | BossClaim[] | Cheque[]) {
    if (kind === "employee") setEmployeeClaims(next as EmployeeClaim[]);
    else if (kind === "boss") setBossClaims(next as BossClaim[]);
    else if (kind === "director_ca") setDirectorClaims(next as BossClaim[]);
    else if (kind === "bank") setBankClaims(next as BossClaim[]);
    else setCheques(next as Cheque[]);
  }

  function clearColumnControls() {
    setColumnSort(null);
    setColumnFilters({});
  }

  function resetFilters() {
    setCompanyId("");
    setDateFrom("");
    setDateTo("");
    setPaidStatus("");
    setHasWarranty("");
    setSort("");
    setQ("");
    clearColumnControls();
    setEmployeeClaims(initialEmployeeClaims);
    setBossClaims(initialBossClaims);
    setDirectorClaims(initialDirectorClaims);
    setBankClaims(initialBankClaims);
    setCheques(initialCheques);
    setError(null);
  }

  function setColumnFilter(columnId: string, mode: "contains" | "equals", value: string) {
    setColumnFilters((prev) => {
      const next = { ...prev };
      if (!value.trim()) {
        delete next[columnId];
      } else {
        next[columnId] = { mode, value };
      }
      return next;
    });
  }

  function selectOptionsForColumn(column: TableColumnDef): string[] {
    if (column.id === "paid_at") return ["unpaid", "paid"];
    if (column.id === "has_warranty" || column.id === "has_attachment") return ["true", "false"];
    return uniqueSelectOptions(
      rows.map((row) => filterValueForColumn(tab, row, column.id, natures)),
    );
  }

  function fillInvoicePreset(period: InvoicePeriod) {
    const range = invoiceDateRange(period);
    setDateFrom(range.from);
    setDateTo(range.to);
  }

  async function applyFilters(overrides?: { sort?: string; kind?: DocumentsTab }) {
    setLoading(true);
    setError(null);
    const kind = overrides?.kind ?? tab;
    const sortValue = overrides?.sort ?? sort;
    try {
      const params = new URLSearchParams();
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      if (paidStatus) params.set("paidStatus", paidStatus);
      if (hasWarranty === "yes") params.set("hasWarranty", "1");
      if (hasWarranty === "no") params.set("hasWarranty", "0");
      if (q.trim()) params.set("q", q.trim());
      if (sortValue === "paid_at:desc") {
        params.set("sort", "paid_at");
        params.set("order", "desc");
      } else if (sortValue === "paid_at:asc") {
        params.set("sort", "paid_at");
        params.set("order", "asc");
      }
      const ledgerKind = TAB_LEDGER_KIND[kind];
      if (ledgerKind) params.set("ledgerKind", ledgerKind);
      const res = await fetch(`${API_PATH[kind]}?${params.toString()}`);
      const data = (await res.json()) as {
        claims?: EmployeeClaim[] | BossClaim[] | Cheque[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "篩選失敗。");
        return;
      }
      setRowsForTab(kind, data.claims || []);
    } catch {
      setError("無法連線到伺服器。");
    } finally {
      setLoading(false);
    }
  }

  function setterForBossTab(kind: DocumentsTab) {
    return kind === "director_ca" ? setDirectorClaims : kind === "bank" ? setBankClaims : setBossClaims;
  }

  /** Replace the row in its tab, or move it when its kind (tab) changed. */
  function updateBossRow(id: number, claim: BossClaim) {
    const target = tabForLedgerKind(claim.ledger_kind);
    if (target === tab) {
      setterForBossTab(tab)((prev) => prev.map((row) => (row.id === id ? claim : row)));
      return;
    }
    setterForBossTab(tab)((prev) => prev.filter((row) => row.id !== id));
    setterForBossTab(target)((prev) => [claim, ...prev.filter((row) => row.id !== id)]);
  }

  async function onDelete(id: number) {
    if (!confirm("確定刪除此記錄？相關檔案也會一併刪除。")) return;
    const res = await fetch(`${API_PATH[tab]}/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setError(data.error || "刪除失敗。");
      return;
    }
    if (tab === "employee") {
      setEmployeeClaims((prev) => prev.filter((row) => row.id !== id));
    } else if (tab === "boss") {
      setBossClaims((prev) => prev.filter((row) => row.id !== id));
    } else if (tab === "director_ca") {
      setDirectorClaims((prev) => prev.filter((row) => row.id !== id));
    } else if (tab === "bank") {
      setBankClaims((prev) => prev.filter((row) => row.id !== id));
    } else {
      setCheques((prev) => prev.filter((row) => row.id !== id));
    }
    if (editingId === id) {
      setEditingId(null);
      setDraft(null);
    }
  }

  async function patchPaidAt(id: number, value: string | null) {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`${API_PATH[tab]}/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ paid_at: value }),
      });
      const data = (await res.json()) as {
        claim?: EmployeeClaim | BossClaim | Cheque;
        error?: string;
      };
      if (!res.ok || !data.claim) {
        setError(data.error || "未能更新已付日期。");
        return;
      }
      if (tab === "employee") {
        setEmployeeClaims((prev) =>
          prev.map((row) => (row.id === id ? (data.claim as EmployeeClaim) : row)),
        );
      } else if (isBossTab(tab)) {
        updateBossRow(id, data.claim as BossClaim);
      } else {
        setCheques((prev) =>
          prev.map((row) => (row.id === id ? (data.claim as Cheque) : row)),
        );
      }
      if (editingId === id) {
        setDraft((current) =>
          current ? { ...current, paid_at: data.claim?.paid_at || "" } : current,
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
      const body: Record<string, unknown> = {
        company_id: Number(draft.company_id),
        amount: Number(draft.amount),
        currency: draft.currency,
        document_date: draft.document_date,
        nature: draft.nature,
        paid_at: draft.paid_at,
        invoice_number: draft.invoice_number,
        vendor_name: draft.vendor_name,
        description: draft.description,
        has_warranty: Boolean(draft.has_warranty),
      };
      if (tab === "employee") {
        body.employee_name = draft.employee_name;
        body.claim_day = draft.claim_day;
      } else if (isBossTab(tab)) {
        const accounts = accountsFor(natures, draft.company_id);
        body.boss_name = draft.boss_name;
        const kind: BossLedgerKind = draft.ledger_kind ?? TAB_LEDGER_KIND[tab] ?? "reimbursement";
        body.ledger_kind = kind;
        const side: CaSide = kind === "director_ca" ? draft.ca_side ?? "cr" : "cr";
        body.ca_side = side;
        if (kind === "director_ca" && side === "cr") {
          body.counter_account_code =
            draft.counter_account_code || defaultDirectorAccount(accounts).code;
        } else {
          // 老闆 claim and 銀行支出 both leave the company's bank; an older code is kept as is.
          body.counter_account_code =
            draft.counter_account_code ||
            defaultDebitAccount(
              accounts,
              companies.find((company) => company.id === Number(draft.company_id))?.debit_account_code,
            )?.code;
        }
      } else {
        body.writer_name = draft.writer_name;
        body.cheque_number = draft.cheque_number;
        body.cheque_date = draft.cheque_date;
        body.bank_account_code = draft.bank_account_code;
      }
      const res = await fetch(`${API_PATH[tab]}/${editingId}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as {
        claim?: EmployeeClaim | BossClaim | Cheque;
        error?: string;
      };
      if (!res.ok || !data.claim) {
        setError(data.error || "儲存失敗。");
        return;
      }
      if (tab === "employee") {
        setEmployeeClaims((prev) =>
          prev.map((row) => (row.id === data.claim!.id ? (data.claim as EmployeeClaim) : row)),
        );
      } else if (isBossTab(tab)) {
        updateBossRow(data.claim!.id, data.claim as BossClaim);
      } else {
        setCheques((prev) =>
          prev.map((row) => (row.id === data.claim!.id ? (data.claim as Cheque) : row)),
        );
      }
      setEditingId(null);
      setDraft(null);
    } catch {
      setError("無法連線到伺服器。");
    } finally {
      setBusyId(null);
    }
  }

  const editingRow = rows.find((row) => row.id === editingId) ?? null;
  const today = hongKongToday();

  const editForm =
    editingRow && draft ? (
        <form ref={editFormRef} className="edit-form" onSubmit={onSaveEdit}>
          <p className="field-note">正在修改 #{editingRow.id}</p>
          <div className="form-grid">
            {tab === "employee" ? (
              <>
                <div className="field">
                  <label htmlFor={`edit-employee-${editingRow.id}`}>員工姓名</label>
                  <input
                    id={`edit-employee-${editingRow.id}`}
                    value={draft.employee_name || ""}
                    onChange={(e) => setDraft({ ...draft, employee_name: e.target.value })}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor={`edit-claim-day-${editingRow.id}`}>報銷日</label>
                  <input
                    id={`edit-claim-day-${editingRow.id}`}
                    type="date"
                    value={draft.claim_day || ""}
                    onChange={(e) => setDraft({ ...draft, claim_day: e.target.value })}
                  />
                </div>
              </>
            ) : null}
            {isBossTab(tab) ? (
              <>
                <div className="field">
                  <label htmlFor={`edit-kind-${editingRow.id}`}>分類</label>
                  <select
                    id={`edit-kind-${editingRow.id}`}
                    value={draft.ledger_kind ?? TAB_LEDGER_KIND[tab] ?? "reimbursement"}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        ledger_kind: e.target.value as BossLedgerKind,
                        counter_account_code: "",
                      })
                    }
                  >
                    {(Object.keys(LEDGER_KIND_LABELS) as BossLedgerKind[]).map((kind) => (
                      <option key={kind} value={kind}>
                        {LEDGER_KIND_LABELS[kind]}
                      </option>
                    ))}
                  </select>
                </div>
                {draft.ledger_kind === "director_ca" ? (
                  <div className="field">
                    <label htmlFor={`edit-side-${editingRow.id}`}>Dr／Cr</label>
                    <select
                      id={`edit-side-${editingRow.id}`}
                      value={draft.ca_side ?? "cr"}
                      onChange={(e) =>
                        setDraft({ ...draft, ca_side: e.target.value as CaSide, counter_account_code: "" })
                      }
                    >
                      <option value="cr">Cr：董事代公司付款（有收據）</option>
                      <option value="dr">Dr：公司付給董事（銀行轉賬）</option>
                    </select>
                  </div>
                ) : null}
                <div className="field">
                  <label htmlFor={`edit-boss-${editingRow.id}`}>
                    {draft.ledger_kind === "debit_card" ? "名稱" : "董事姓名"}
                  </label>
                  <input
                    id={`edit-boss-${editingRow.id}`}
                    value={draft.boss_name || ""}
                    onChange={(e) => setDraft({ ...draft, boss_name: e.target.value })}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor={`edit-voucher-${editingRow.id}`}>憑證號</label>
                  <input
                    id={`edit-voucher-${editingRow.id}`}
                    value={(editingRow as BossClaim).voucher_label ?? (editingRow as BossClaim).voucher_no ?? ""}
                    readOnly
                  />
                </div>
                <div className="field">
                  <label htmlFor={`edit-counter-${editingRow.id}`}>
                    {draft.ledger_kind === "director_ca" && draft.ca_side !== "dr" ? "董事帳戶" : "付款帳戶"}
                  </label>
                  <select
                    id={`edit-counter-${editingRow.id}`}
                    value={draft.counter_account_code || ""}
                    onChange={(e) => setDraft({ ...draft, counter_account_code: e.target.value })}
                  >
                    {(() => {
                      const accounts = accountsFor(natures, draft.company_id);
                      const list =
                        draft.ledger_kind === "director_ca" && draft.ca_side !== "dr"
                          ? accounts.director
                          : accounts.bank;
                      const current = draft.counter_account_code || "";
                      const old = editingRow as BossClaim;
                      const options =
                        current && !findCounterAccount(list, current)
                          ? [
                              {
                                code: current,
                                name: current === old.counter_account_code ? old.counter_account_name || "" : "",
                              },
                              ...list,
                            ]
                          : list;
                      return [{ code: "", name: "預設" }, ...options];
                    })().map((account) => (
                      <option key={account.code || "default"} value={account.code}>
                        {account.code ? `${account.code} ${account.name}` : account.name}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            ) : null}
            {tab === "cheque" ? (
              <>
                <div className="field">
                  <label htmlFor={`edit-writer-${editingRow.id}`}>開票人</label>
                  <input
                    id={`edit-writer-${editingRow.id}`}
                    value={draft.writer_name || ""}
                    onChange={(e) => setDraft({ ...draft, writer_name: e.target.value })}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor={`edit-bank-${editingRow.id}`}>銀行帳戶</label>
                  <select
                    id={`edit-bank-${editingRow.id}`}
                    value={draft.bank_account_code || ""}
                    onChange={(e) =>
                      setDraft({ ...draft, bank_account_code: e.target.value })
                    }
                  >
                    {(() => {
                      const list = accountsFor(natures, draft.company_id).bank;
                      const current = draft.bank_account_code || "";
                      return current && !findCounterAccount(list, current)
                        ? [{ code: current, name: "（舊）" }, ...list]
                        : list;
                    })().map((account) => (
                      <option key={account.code} value={account.code}>
                        {account.code} {account.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor={`edit-cheque-no-${editingRow.id}`}>支票號碼</label>
                  <input
                    id={`edit-cheque-no-${editingRow.id}`}
                    value={draft.cheque_number || ""}
                    onChange={(e) => setDraft({ ...draft, cheque_number: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`edit-cheque-date-${editingRow.id}`}>支票日期</label>
                  <input
                    id={`edit-cheque-date-${editingRow.id}`}
                    type="date"
                    value={draft.cheque_date || ""}
                    onChange={(e) => setDraft({ ...draft, cheque_date: e.target.value })}
                  />
                </div>
              </>
            ) : null}
            <div className="field">
              <label htmlFor={`edit-company-${editingRow.id}`}>公司</label>
              <select
                id={`edit-company-${editingRow.id}`}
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
              <label htmlFor={`edit-amount-${editingRow.id}`}>金額</label>
              <input
                id={`edit-amount-${editingRow.id}`}
                type="number"
                inputMode="decimal"
                step="0.01"
                value={draft.amount}
                onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
                required
              />
            </div>
            <div className="field">
              <label htmlFor={`edit-currency-${editingRow.id}`}>貨幣</label>
              <input
                id={`edit-currency-${editingRow.id}`}
                value={draft.currency}
                onChange={(e) =>
                  setDraft({ ...draft, currency: e.target.value.toUpperCase() })
                }
              />
            </div>
            <div className="field">
              <label htmlFor={`edit-doc-${editingRow.id}`}>發票日期</label>
              <input
                id={`edit-doc-${editingRow.id}`}
                type="date"
                value={draft.document_date}
                onChange={(e) => setDraft({ ...draft, document_date: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor={`edit-nature-${editingRow.id}`}>性質</label>
              <NatureSelect
                id={`edit-nature-${editingRow.id}`}
                value={draft.nature}
                natures={natures}
                companyId={draft.company_id}
                onChange={(value) => setDraft({ ...draft, nature: value })}
              />
            </div>
            <div className="field">
              <label htmlFor={`edit-paid-${editingRow.id}`}>已付日期</label>
              <input
                id={`edit-paid-${editingRow.id}`}
                type="date"
                value={draft.paid_at}
                onChange={(e) => setDraft({ ...draft, paid_at: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor={`edit-invoice-${editingRow.id}`}>發票號碼</label>
              <input
                id={`edit-invoice-${editingRow.id}`}
                value={draft.invoice_number}
                onChange={(e) => setDraft({ ...draft, invoice_number: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor={`edit-vendor-${editingRow.id}`}>商戶</label>
              <input
                id={`edit-vendor-${editingRow.id}`}
                value={draft.vendor_name}
                onChange={(e) => setDraft({ ...draft, vendor_name: e.target.value })}
              />
            </div>
            <div className="field" style={{ gridColumn: "1 / -1" }}>
              <label htmlFor={`edit-desc-${editingRow.id}`}>說明</label>
              <textarea
                id={`edit-desc-${editingRow.id}`}
                rows={2}
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </div>
            <div className="field" style={{ gridColumn: "1 / -1" }}>
              <label
                htmlFor={`edit-warranty-${editingRow.id}`}
                style={{ display: "flex", gap: "0.55rem", alignItems: "center", cursor: "pointer" }}
              >
                <input
                  id={`edit-warranty-${editingRow.id}`}
                  type="checkbox"
                  checked={Boolean(draft.has_warranty)}
                  disabled={!editingRow.file_path}
                  onChange={(e) => setDraft({ ...draft, has_warranty: e.target.checked })}
                />
                <span>有保養{!editingRow.file_path ? "（需有上傳檔案）" : ""}</span>
              </label>
            </div>
          </div>
          <button className="btn btn-primary" type="submit" disabled={busyId === editingRow.id}>
            {busyId === editingRow.id ? "儲存中…" : "儲存修改"}
          </button>
        </form>
    ) : null;

  return (
    <div className="list-page">
      <section className="panel ledger-panel rise">
        <div className="company-tabs folder-tabs" role="tablist" aria-label="公司" ref={keepSelectedTabInView}>
          <button
            type="button"
            role="tab"
            className="company-tab folder-tab"
            aria-selected={companyId === ""}
            onClick={() => { setCompanyId(""); setCaMonth(""); }}
          >
            全部
          </button>
          {companies.map((company) => (
            <button
              key={company.id}
              type="button"
              role="tab"
              className="company-tab folder-tab"
              title={company.name}
              aria-selected={companyId === String(company.id)}
              onClick={() => { setCompanyId(String(company.id)); setCaMonth(""); }}
            >
              {company.name}
            </button>
          ))}
        </div>
        <div className="title-row">
          <h1 className="page-title">單據列表</h1>
        </div>

        <div className="company-tabs" role="tablist" aria-label="單據類型" style={{ marginTop: "0.85rem" }}>
          {KIND_TABS.map((kind) => (
            <button
              key={kind}
              type="button"
              role="tab"
              className="company-tab"
              aria-selected={tab === kind}
              onClick={() => {
                setTab(kind);
                setEditingId(null);
                setDraft(null);
                setHighlightVoucher(null);
                clearColumnControls();
                void applyFilters({ kind });
              }}
            >
              {TAB_LABELS[kind]}
            </button>
          ))}
        </div>
        {tab === "director_ca" && companyId ? (
          fiscalYears.length > 0 ? (
            <div className="fy-tabs" role="tablist" aria-label="財政年度">
              <button
                type="button"
                role="tab"
                className="fy-tab"
                aria-selected={!activeFy}
                onClick={() => {
                  setFyKey("");
                  setCaMonth("");
                }}
              >
                全部年度
              </button>
              {fiscalYears.map((fy) => (
                <button
                  key={fy.key}
                  type="button"
                  role="tab"
                  className="fy-tab"
                  title={`${fy.from} 至 ${fy.to}`}
                  aria-selected={activeFy?.key === fy.key}
                  onClick={() => {
                    setFyKey(fy.key);
                    setCaMonth("");
                  }}
                >
                  {fy.label}
                </button>
              ))}
            </div>
          ) : !yearEndMonth ? (
            <p className="field-note" style={{ marginTop: "0.65rem" }}>
              喺「<Link className="file-link" href="/companies">公司</Link>」設定年結月份，就可以按財政年度分頁。
            </p>
          ) : null
        ) : null}
        {tab === "director_ca" && companyId ? (
          <div className="ca-view-pick" role="tablist" aria-label="Director C/A 檢視">
            <button
              type="button"
              role="tab"
              className="fy-tab"
              aria-selected={caView === "list"}
              onClick={() => setCaView("list")}
            >
              明細
            </button>
            <button
              type="button"
              role="tab"
              className="fy-tab"
              aria-selected={caView === "monthly"}
              onClick={() => setCaView("monthly")}
            >
              每月匯總
            </button>
            {caMonth ? (
              <button type="button" className="btn btn-secondary ca-month-chip" onClick={() => setCaMonth("")}>
                只顯示 {caMonth} ✕
              </button>
            ) : null}
          </div>
        ) : null}
        {(() => {
          const selected = companies.find((company) => String(company.id) === companyId);
          if (!selected?.sheet_id) return null;
          return (
            <p className="field-note" style={{ marginTop: "0.65rem" }}>
              <a
                className="file-link"
                href={`https://docs.google.com/spreadsheets/d/${selected.sheet_id}/edit`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Google Sheet
              </a>
              {looseCounts[companyId] ? (
                <>
                  {" · "}
                  <Link className="file-link" href={`/files?companyId=${companyId}`}>
                    {looseCounts[companyId]} 個檔案未對應
                  </Link>
                </>
              ) : null}
            </p>
          );
        })()}
        {tab === "boss" &&
        !companies.find((company) => String(company.id) === companyId)?.voucher_prefix ? (
          <p className="field-note" style={{ marginTop: "0.65rem" }}>
            對照舊表：
            <a
              className="file-link"
              href={alanClaimSheetUrl()}
              target="_blank"
              rel="noopener noreferrer"
            >
              打開 Google Sheet「{ALAN_CLAIM_TAB_NAME}」
            </a>
          </p>
        ) : null}

        <form
          style={{ marginTop: "0.9rem" }}
          onSubmit={(event) => {
            event.preventDefault();
            void applyFilters();
          }}
        >
          <div className="filter-bar">
            <div className="search-field">
              <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
                <path d="M16 16.5 20 20.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
              <input
                id="claims-q"
                value={q}
                aria-label="關鍵字"
                enterKeyHint="search"
                onChange={(e) => setQ(e.target.value)}
                placeholder="姓名／商戶／發票號／憑證號／說明／性質／保養"
              />
            </div>
            <button className="btn btn-primary" type="submit" disabled={loading}>
              {loading ? "篩選中…" : "套用"}
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              aria-expanded={filtersOpen}
              aria-controls="claims-advanced-filters"
              onClick={() => setFiltersOpen((open) => !open)}
            >
              篩選
            </button>
          </div>

          <div id="claims-advanced-filters" className="filter-drawer" hidden={!filtersOpen}>
            <div className="field">
              <label htmlFor="filter-paid">付款狀態</label>
              <select
                id="filter-paid"
                value={paidStatus}
                onChange={(e) => setPaidStatus(e.target.value)}
              >
                <option value="">全部</option>
                <option value="unpaid">未付</option>
                <option value="paid">已付</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="filter-warranty">保養</label>
              <select
                id="filter-warranty"
                value={hasWarranty}
                onChange={(e) => setHasWarranty(e.target.value)}
              >
                <option value="">全部</option>
                <option value="yes">有保養</option>
                <option value="no">無保養</option>
              </select>
            </div>

            <div>
              <div className="shortcut-row" role="group" aria-label="發票日期快捷">
                {presetRanges.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="btn btn-secondary"
                    aria-pressed={activePreset === preset.id}
                    onClick={() => fillInvoicePreset(preset.id)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className={`range-pair ${activePreset ? "is-filled" : ""}`} style={{ marginTop: "0.55rem" }}>
                <div className="field">
                  <label htmlFor="claims-date-from">發票日期由</label>
                  <input
                    id="claims-date-from"
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                  />
                </div>
                <span className="range-arrow" aria-hidden="true">
                  →
                </span>
                <div className="field">
                  <label htmlFor="claims-date-to">發票日期至</label>
                  <input
                    id="claims-date-to"
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="field">
              <label htmlFor="claims-sort">排序</label>
              <select
                id="claims-sort"
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value);
                  setColumnSort(null);
                  void applyFilters({ sort: e.target.value });
                }}
              >
                <option value="">發票日期（新到舊）</option>
                <option value="paid_at:desc">已付日期（新到舊）</option>
                <option value="paid_at:asc">已付日期（舊到新）</option>
              </select>
            </div>

            <div className="filter-actions">
              <button className="btn btn-primary" type="submit" disabled={loading}>
                {loading ? "篩選中…" : "套用篩選"}
              </button>
              <button className="btn btn-secondary" type="button" onClick={resetFilters}>
                重設篩選
              </button>
            </div>
          </div>
        </form>
        {error ? (
          <div className="banner err" style={{ marginTop: "0.9rem" }}>
            {error}
          </div>
        ) : null}
      </section>

      <section className="hero-card" aria-label="目前列表合計">
        <p className="hero-kicker">
          {TAB_LABELS[tab]} · 共 {displayedRows.length} 筆
          {displayedRows.length !== rows.length ? `（篩選自 ${rows.length}）` : ""}
        </p>
        {caTotals ? (
          <>
            <p className="hero-total">
              {money(Math.abs(caTotals.balance))}
              <span className="ca-owe">{caTotals.balance >= 0 ? "公司欠董事" : "董事欠公司"}</span>
            </p>
            <div className="ca-formula" aria-label="計法">
              {caTotals.hasOpening ? (
                <>
                  <span className="ca-term is-open">
                    <span className="ca-term-label">年初結餘</span>
                    <span className="ca-term-value">{caTotals.opening < 0 ? "−" : ""}{money(Math.abs(caTotals.opening))}</span>
                  </span>
                  <span className="ca-op">+</span>
                </>
              ) : null}
              <span className="ca-term is-cr">
                <span className="ca-term-label">Cr 董事代付（費用）</span>
                <span className="ca-term-value">{money(caTotals.cr)}</span>
              </span>
              {caTotals.deposit ? (
                <>
                  <span className="ca-op">+</span>
                  <span className="ca-term is-deposit">
                    <span className="ca-term-label">Cr 董事入錢</span>
                    <span className="ca-term-value">{money(caTotals.deposit)}</span>
                  </span>
                </>
              ) : null}
              <span className="ca-op">−</span>
              <span className="ca-term is-dr">
                <span className="ca-term-label">Dr 公司付董事</span>
                <span className="ca-term-value">{money(caTotals.dr)}</span>
              </span>
              <span className="ca-op">=</span>
              <span className="ca-term is-total">
                <span className="ca-term-label">{caTotals.balance >= 0 ? "公司欠董事" : "董事欠公司"}</span>
                <span className="ca-term-value">{caTotals.balance < 0 ? "−" : ""}{money(Math.abs(caTotals.balance))}</span>
              </span>
            </div>
            <p className="hero-note">
              正數＝公司欠董事，負數＝董事欠公司 · {activeFy ? `${activeFy.label} 年度（${activeFy.from} 至 ${activeFy.to}）` : "全部年度"}
              {caMonth ? ` · 只計 ${caMonth}` : ""} · 只計目前列表 · 未換匯
            </p>
          </>
        ) : (
          <>
            <p className="hero-total">
              {total.toLocaleString("zh-HK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <p className="hero-note">目前列表金額合計 · 未換匯</p>
          </>
        )}
        <div className="hero-meta">
          <span className="hero-badge is-open">
            未付 <strong>{unpaidCount}</strong>
          </span>
          <span className="hero-badge is-claimed">
            已付 <strong>{paidCount}</strong>
          </span>
        </div>
      </section>

      {tab === "director_ca" && caView === "monthly" && caMonthly ? (
        <section className="panel rise card-pad" aria-label="Director C/A 每月匯總">
          <CaMonthlyTable
            summary={caMonthly}
            hasReference={companyReference.length > 0}
            onPick={(ym) => {
              setCaMonth(ym);
              setCaView("list");
            }}
          />
        </section>
      ) : (
      <section className="panel rise card-pad">
        {rows.length === 0 ? (
          <div className="empty-state">
            <p className="empty-title">{bookEmpty ? "尚無單據" : filtersNarrow ? "沒有符合的單據" : "此類別沒有單據"}</p>
            <p className="empty-copy">
              {bookEmpty
                ? "可先建立公司，再新增並上傳收據。"
                : "可調整篩選或新增一筆。"}
            </p>
            {filtersNarrow && !bookEmpty ? (
              <button className="btn btn-secondary" type="button" onClick={resetFilters}>
                重設篩選
              </button>
            ) : null}
          </div>
        ) : (
          <div className="sheet-block">
            {(columnSort || columnFiltersActive(columnFilters)) && (
              <div className="filter-actions" style={{ margin: 0 }}>
                <button className="btn btn-secondary" type="button" onClick={clearColumnControls}>
                  清除欄位排序／篩選
                </button>
              </div>
            )}
            {narrow ? (
              <ClaimCards
                tab={tab}
                rows={displayedRows}
                natures={natures}
                editingId={editingId}
                busyId={busyId}
                today={today}
                highlightVoucher={highlightVoucher}
                highlightedRowRef={highlightedRowRef}
                columnSort={columnSort}
                onSort={setColumnSort}
                onClearColumns={clearColumnControls}
                onPreview={setPreview}
                onPaidAt={(id, value) => void patchPaidAt(id, value)}
                onEdit={(row) => {
                  if (editingId === row.id) {
                    setEditingId(null);
                    setDraft(null);
                    return;
                  }
                  setEditingId(row.id);
                  setDraft(draftFromRow(tab, row));
                }}
                onDelete={(id) => void onDelete(id)}
                editForm={editForm}
              />
            ) : (
              <div className="sheet-scroll" role="region" aria-label="單據表格" tabIndex={0}>
                <table className="sheet">
                  <thead>
                    <tr>
                      {tableColumns.map((column) => {
                        if (column.interactive === false) {
                          return (
                            <th key={column.id} scope="col" className={column.className}>
                              {column.label}
                            </th>
                          );
                        }
                        const active = columnSort?.column === column.id;
                        const direction = active ? columnSort?.direction : null;
                        const filter = columnFilters[column.id];
                        const filterMode = column.filterControl === "select" ? "equals" : "contains";
                        return (
                          <th
                            key={column.id}
                            scope="col"
                            className={`sheet-col-head${column.className ? ` ${column.className}` : ""}`}
                          >
                            <button
                              type="button"
                              className={`sheet-sort-btn${active ? " is-active" : ""}`}
                              aria-label={`依${column.label}排序`}
                              aria-pressed={active ? true : undefined}
                              onClick={() => setColumnSort(nextSortState(columnSort, column.id))}
                            >
                              <span>{column.label}</span>
                              <span className="sheet-sort-indicator" aria-hidden="true">
                                {direction === "asc" ? "↑" : direction === "desc" ? "↓" : "↕"}
                              </span>
                            </button>
                            {column.filterControl === "select" ? (
                              <select
                                className="sheet-col-filter"
                                aria-label={`篩選${column.label}`}
                                value={filter?.value ?? ""}
                                onChange={(event) =>
                                  setColumnFilter(column.id, filterMode, event.target.value)
                                }
                                onClick={(event) => event.stopPropagation()}
                              >
                                <option value="">全部</option>
                                {selectOptionsForColumn(column).map((option) => (
                                  <option key={option} value={option}>
                                    {selectOptionLabel(column.id, option)}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                className="sheet-col-filter"
                                type="search"
                                size={1}
                                enterKeyHint="search"
                                placeholder="包含…"
                                aria-label={`篩選${column.label}`}
                                value={filter?.value ?? ""}
                                onChange={(event) =>
                                  setColumnFilter(column.id, filterMode, event.target.value)
                                }
                                onClick={(event) => event.stopPropagation()}
                              />
                            )}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {displayedRows.length === 0 ? (
                      <tr>
                        <td colSpan={tableColumns.length}>
                          <div className="empty-state" style={{ padding: "1.2rem 0.5rem" }}>
                            <p className="empty-title">沒有符合欄位篩選的單據</p>
                            <button className="btn btn-secondary" type="button" onClick={clearColumnControls}>
                              清除欄位排序／篩選
                            </button>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                    {displayedRows.map((row, index) => {
                      const editing = editingId === row.id;
                      const paid = statusFromPaidAt(row.paid_at);
                      const bossRow = isBossTab(tab) ? (row as BossClaim) : null;
                      const isHighlighted =
                        highlightVoucher != null && bossRow?.voucher_no === highlightVoucher;
                      const sheetHref =
                        bossRow?.sheet_row != null
                          ? bossSheetRowUrl(
                              bossRow.sheet_row,
                              sheetGidForLedgerKind(bossRow.ledger_kind),
                            )
                          : null;
                      return (
                        <tr
                          key={row.id}
                          ref={isHighlighted ? (highlightedRowRef as RefObject<HTMLTableRowElement>) : undefined}
                          data-voucher-no={bossRow?.voucher_no ?? undefined}
                          className={`${index % 2 === 1 ? "sheet-alt" : ""} ${editing ? "sheet-editing" : ""} ${isHighlighted ? "sheet-highlight" : ""}`.trim()}
                        >
                          <td>{personLabel(tab, row)}</td>
                          {isBossTab(tab) ? (
                            <td>
                              <div className="voucher-cell">
                                <span>{bossRow?.voucher_label ?? bossRow?.voucher_no ?? "—"}</span>
                                {sheetHref ? (
                                  <a
                                    className="file-link"
                                    href={sheetHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={`Google Sheet 第 ${bossRow?.sheet_row} 列`}
                                  >
                                    Sheet
                                  </a>
                                ) : null}
                              </div>
                            </td>
                          ) : null}
                          <td>{row.document_date || "—"}</td>
                          <td>{row.invoice_number || "—"}</td>
                          <td className="num">
                            <CaSideTag row={row} />
                            {formatAmount(row.amount, row.currency)}
                          </td>
                          <td>{natureLabel(row.nature, natures, row.company_id)}</td>
                          <td className="sheet-clip">
                            <div>{row.vendor_name || "—"}</div>
                            {row.description ? <div className="sheet-sub">{row.description}</div> : null}
                          </td>
                          {companyId ? null : <td className="sheet-wrap">{row.company_name || "—"}</td>}
                          {tab === "employee" ? (
                            <td>{(row as EmployeeClaim).claim_day || "—"}</td>
                          ) : null}
                          {isBossTab(tab) ? (
                            <td>
                              {(row as BossClaim).counter_account_code}{" "}
                              {(row as BossClaim).counter_account_name}
                            </td>
                          ) : null}
                          {tab === "cheque" ? (
                            <>
                              <td>{(row as Cheque).cheque_number || "—"}</td>
                              <td>{(row as Cheque).cheque_date || "—"}</td>
                            </>
                          ) : null}
                          <td>
                            {row.file_path ? (
                              <button
                                type="button"
                                className="file-link"
                                onClick={() =>
                                  setPreview({
                                    file_path: row.file_path!,
                                    file_name: row.file_name,
                                    mime_type: row.mime_type,
                                  })
                                }
                              >
                                {row.file_name || "查看"}
                              </button>
                            ) : (
                              "—"
                            )}
                            {isBossTab(tab)
                              ? ((row as BossClaim).extra_files ?? []).map((extra, i) => (
                                  <button
                                    key={extra.id}
                                    type="button"
                                    className="file-link file-extra"
                                    title={extra.file_name || extra.file_path}
                                    onClick={() =>
                                      setPreview({
                                        file_path: extra.file_path,
                                        file_name: extra.file_name,
                                        mime_type: extra.mime_type,
                                      })
                                    }
                                  >
                                    +{i + 1}
                                  </button>
                                ))
                              : null}
                          </td>
                          <td>{row.has_warranty ? "有保養" : "—"}</td>
                          <td className={paid === "paid" ? "claimed-date" : "unclaimed-date"}>
                            <div className="reimburse-cell">
                              <span className={`status-badge ${paid === "paid" ? "is-claimed" : "is-open"}`}>
                                {paid === "paid" ? "已付" : "未付"}
                              </span>
                              <input
                                aria-label={`已付日期 ${row.invoice_number || row.id}`}
                                type="date"
                                value={row.paid_at || ""}
                                disabled={busyId === row.id}
                                onChange={(event) => void patchPaidAt(row.id, event.target.value || null)}
                              />
                              <PaidShortcuts
                                busy={busyId === row.id}
                                onToday={() => void patchPaidAt(row.id, today)}
                                onClear={() => void patchPaidAt(row.id, null)}
                              />
                            </div>
                          </td>
                          <td>
                            <div className="sheet-actions">
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => {
                                  if (editingId === row.id) {
                                    setEditingId(null);
                                    setDraft(null);
                                    return;
                                  }
                                  setEditingId(row.id);
                                  setDraft(draftFromRow(tab, row));
                                }}
                              >
                                {editing ? "取消" : "修改"}
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger"
                                onClick={() => void onDelete(row.id)}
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
            )}
            {narrow ? null : editForm}
          </div>
        )}
      </section>
      )}

      {preview?.file_path ? (
        <FilePreview
          filePath={preview.file_path}
          fileName={preview.file_name || preview.file_path}
          mimeType={preview.mime_type}
          onClose={() => setPreview(null)}
        />
      ) : null}

      <Link
        className={`fab${filtersOpen ? " is-hidden" : ""}`}
        href={newHref(tab, companyId)}
        aria-hidden={filtersOpen ? true : undefined}
        tabIndex={filtersOpen ? -1 : undefined}
      >
        <span className="fab-plus" aria-hidden="true">
          +
        </span>
        新增{TAB_LABELS[tab]}
      </Link>
    </div>
  );
}

function PaidShortcuts({
  busy,
  onToday,
  onClear,
}: {
  busy: boolean;
  onToday: () => void;
  onClear: () => void;
}) {
  return (
    <div className="paid-shortcuts" style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", marginTop: "0.35rem" }}>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onToday}>
        今日
      </button>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClear}>
        清除
      </button>
    </div>
  );
}
const MOBILE_QUERY = "(max-width: 720px)";

/** True on phone-width screens. Starts false so the server render and first paint match. */
function useNarrowScreen(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(MOBILE_QUERY);
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}

const CARD_SORTS: { value: string; label: string; sort: SortState | null }[] = [
  { value: "", label: "預設次序", sort: null },
  { value: "document_date:desc", label: "日期（新→舊）", sort: { column: "document_date", direction: "desc" } },
  { value: "document_date:asc", label: "日期（舊→新）", sort: { column: "document_date", direction: "asc" } },
  { value: "amount:desc", label: "金額（大→細）", sort: { column: "amount", direction: "desc" } },
  { value: "amount:asc", label: "金額（細→大）", sort: { column: "amount", direction: "asc" } },
  { value: "voucher_no:desc", label: "憑證號（大→細）", sort: { column: "voucher_no", direction: "desc" } },
];

/** Phone layout: one card per row with the same data and actions as the table. */
function ClaimCards({
  tab,
  rows,
  natures,
  editingId,
  busyId,
  today,
  highlightVoucher,
  highlightedRowRef,
  columnSort,
  onSort,
  onClearColumns,
  onPreview,
  onPaidAt,
  onEdit,
  onDelete,
  editForm,
}: {
  tab: DocumentsTab;
  rows: ClaimRow[];
  natures: NatureChoice[];
  editingId: number | null;
  busyId: number | null;
  today: string;
  highlightVoucher: number | null | undefined;
  highlightedRowRef: RefObject<HTMLElement | null>;
  columnSort: SortState | null;
  onSort: (sort: SortState | null) => void;
  onClearColumns: () => void;
  onPreview: (doc: PreviewDoc) => void;
  onPaidAt: (id: number, value: string | null) => void;
  onEdit: (row: ClaimRow) => void;
  onDelete: (id: number) => void;
  /** The edit form, shown under the card being edited. */
  editForm: ReactNode;
}) {
  const sortValue = columnSort ? `${columnSort.column}:${columnSort.direction}` : "";
  const sortKnown = CARD_SORTS.some((option) => option.value === sortValue);
  return (
    <div className="claim-cards">
      <label className="claim-cards-sort">
        <span>排序</span>
        <select
          value={sortKnown ? sortValue : ""}
          onChange={(event) =>
            onSort(CARD_SORTS.find((option) => option.value === event.target.value)?.sort ?? null)
          }
        >
          {CARD_SORTS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {rows.length === 0 ? (
        <div className="empty-state" style={{ padding: "1.2rem 0.5rem" }}>
          <p className="empty-title">沒有符合欄位篩選的單據</p>
          <button className="btn btn-secondary" type="button" onClick={onClearColumns}>
            清除欄位排序／篩選
          </button>
        </div>
      ) : null}
      {rows.map((row) => {
        const bossRow = isBossTab(tab) ? (row as BossClaim) : null;
        const paid = statusFromPaidAt(row.paid_at);
        const editing = editingId === row.id;
        const isHighlighted = highlightVoucher != null && bossRow?.voucher_no === highlightVoucher;
        const reference =
          bossRow?.voucher_label ??
          (bossRow?.voucher_no != null ? String(bossRow.voucher_no) : null) ??
          (tab === "cheque" ? (row as Cheque).cheque_number : null) ??
          row.invoice_number;
        const nature = natureLabel(row.nature, natures, row.company_id);
        const files: { key: string; label: string; doc: PreviewDoc }[] = [
          ...(row.file_path
            ? [
                {
                  key: "main",
                  label: "查看檔案",
                  doc: { file_path: row.file_path, file_name: row.file_name, mime_type: row.mime_type },
                },
              ]
            : []),
          ...(bossRow?.extra_files ?? []).map((extra, i) => ({
            key: `extra-${extra.id}`,
            label: `附件 +${i + 1}`,
            doc: { file_path: extra.file_path, file_name: extra.file_name, mime_type: extra.mime_type },
          })),
        ];
        return (
          <Fragment key={row.id}>
            <article
              ref={isHighlighted ? (highlightedRowRef as RefObject<HTMLElement>) : undefined}
              className={`claim-card${editing ? " is-editing" : ""}${isHighlighted ? " is-highlight" : ""}`}
            >
              <div className="claim-card-top">
                <span className="claim-card-ref">{reference || `#${row.id}`}</span>
                <span className="claim-card-amount">
                  <CaSideTag row={row} />
                  {formatAmount(row.amount, row.currency)}
                </span>
              </div>
              <div className="claim-card-vendor">{row.vendor_name || "—"}</div>
              {row.description ? <div className="claim-card-desc">{row.description}</div> : null}
              <dl className="claim-card-meta">
                <div>
                  <dt>日期</dt>
                  <dd>{row.document_date || "—"}</dd>
                </div>
                <div>
                  <dt>{tab === "employee" ? "員工" : tab === "cheque" ? "開票人" : "姓名"}</dt>
                  <dd>{personLabel(tab, row)}</dd>
                </div>
                {nature && nature !== "—" ? (
                  <div>
                    <dt>性質</dt>
                    <dd>{nature}</dd>
                  </div>
                ) : null}
                {bossRow?.counter_account_code ? (
                  <div>
                    <dt>帳戶</dt>
                    <dd>
                      {bossRow.counter_account_code} {bossRow.counter_account_name}
                    </dd>
                  </div>
                ) : null}
                {tab === "employee" && (row as EmployeeClaim).claim_day ? (
                  <div>
                    <dt>報銷日</dt>
                    <dd>{(row as EmployeeClaim).claim_day}</dd>
                  </div>
                ) : null}
                {tab === "cheque" && (row as Cheque).cheque_date ? (
                  <div>
                    <dt>支票日期</dt>
                    <dd>{(row as Cheque).cheque_date}</dd>
                  </div>
                ) : null}
                {row.has_warranty ? (
                  <div>
                    <dt>保養</dt>
                    <dd>有保養</dd>
                  </div>
                ) : null}
              </dl>
              {files.length > 0 ? (
                <div className="claim-card-files">
                  {files.map((file) => (
                    <button key={file.key} type="button" className="file-link" onClick={() => onPreview(file.doc)}>
                      {file.label}
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="claim-card-paid">
                <span className={`status-badge ${paid === "paid" ? "is-claimed" : "is-open"}`}>
                  {paid === "paid" ? "已付" : "未付"}
                </span>
                <input
                  aria-label={`已付日期 ${reference || row.id}`}
                  type="date"
                  value={row.paid_at || ""}
                  disabled={busyId === row.id}
                  onChange={(event) => onPaidAt(row.id, event.target.value || null)}
                />
                <PaidShortcuts
                  busy={busyId === row.id}
                  onToday={() => onPaidAt(row.id, today)}
                  onClear={() => onPaidAt(row.id, null)}
                />
              </div>
              <div className="claim-card-actions">
                <button type="button" className="btn btn-secondary" onClick={() => onEdit(row)}>
                  {editing ? "取消" : "修改"}
                </button>
                <button type="button" className="btn btn-danger" onClick={() => onDelete(row.id)}>
                  刪除
                </button>
              </div>
            </article>
            {editing ? editForm : null}
          </Fragment>
        );
      })}
    </div>
  );
}
