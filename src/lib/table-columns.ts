import type { DocumentsTab } from "@/lib/types";

export type SortDirection = "asc" | "desc";

export type SortState = {
  column: string;
  direction: SortDirection;
};

export type ColumnValueType = "text" | "number" | "boolean";

export type ColumnFilterMode = "contains" | "equals";

export type ColumnFilter = {
  mode: ColumnFilterMode;
  value: string;
};

export type ColumnFilterMap = Record<string, ColumnFilter | undefined>;

export type FilterControl = "text" | "select";

export type TableColumnDef = {
  id: string;
  label: string;
  valueType: ColumnValueType;
  filterControl: FilterControl;
  /** Extra CSS class for the th/td (e.g. num). */
  className?: string;
  /** Only show on these tabs; omit = all tabs. */
  tabs?: DocumentsTab[];
  /** Hide from sort/filter (e.g. actions column). */
  interactive?: boolean;
};

/** Columns for the 單據列表 sheet; tab-specific columns use `tabs`. */
export const DOCUMENT_TABLE_COLUMNS: TableColumnDef[] = [
  {
    id: "name",
    label: "姓名",
    valueType: "text",
    filterControl: "select",
  },
  {
    id: "voucher_no",
    label: "憑證號",
    valueType: "number",
    filterControl: "text",
    tabs: ["boss", "director_ca", "bank"],
  },
  {
    id: "document_date",
    label: "發票日期",
    valueType: "text",
    filterControl: "text",
  },
  {
    id: "invoice_number",
    label: "發票號碼",
    valueType: "text",
    filterControl: "text",
  },
  {
    id: "amount",
    label: "金額",
    valueType: "number",
    filterControl: "text",
    className: "num",
  },
  {
    id: "nature",
    label: "性質",
    valueType: "text",
    filterControl: "select",
  },
  {
    id: "vendor_name",
    label: "商戶",
    valueType: "text",
    filterControl: "select",
  },
  {
    id: "company_name",
    label: "公司",
    valueType: "text",
    filterControl: "select",
  },
  {
    id: "claim_day",
    label: "報銷日",
    valueType: "text",
    filterControl: "text",
    tabs: ["employee"],
  },
  {
    id: "counter_account",
    label: "支付帳戶",
    valueType: "text",
    filterControl: "select",
    tabs: ["boss", "director_ca", "bank"],
  },
  {
    id: "cheque_number",
    label: "支票號碼",
    valueType: "text",
    filterControl: "text",
    tabs: ["cheque"],
  },
  {
    id: "cheque_date",
    label: "支票日期",
    valueType: "text",
    filterControl: "text",
    tabs: ["cheque"],
  },
  {
    id: "has_attachment",
    label: "相片 / 檔案",
    valueType: "boolean",
    filterControl: "select",
  },
  {
    id: "has_warranty",
    label: "保養",
    valueType: "boolean",
    filterControl: "select",
  },
  {
    id: "paid_at",
    label: "已付日期",
    valueType: "text",
    filterControl: "select",
  },
  {
    id: "actions",
    label: "操作",
    valueType: "text",
    filterControl: "text",
    interactive: false,
  },
];

export function columnsForTab(tab: DocumentsTab): TableColumnDef[] {
  return DOCUMENT_TABLE_COLUMNS.filter(
    (column) => !column.tabs || column.tabs.includes(tab),
  );
}

export function nextSortState(current: SortState | null, column: string): SortState {
  if (current?.column === column) {
    return {
      column,
      direction: current.direction === "asc" ? "desc" : "asc",
    };
  }
  return { column, direction: "asc" };
}

function isBlank(value: string | number | null | boolean | undefined): boolean {
  if (value == null) return true;
  if (typeof value === "string") return value.trim() === "";
  return false;
}

export function compareColumnValues(
  a: string | number | null | boolean | undefined,
  b: string | number | null | boolean | undefined,
  valueType: ColumnValueType,
): number {
  const aBlank = isBlank(a);
  const bBlank = isBlank(b);
  if (aBlank && bBlank) return 0;
  if (aBlank) return 1;
  if (bBlank) return -1;

  if (valueType === "number") {
    const an = typeof a === "number" ? a : Number(a);
    const bn = typeof b === "number" ? b : Number(b);
    if (Number.isNaN(an) && Number.isNaN(bn)) return 0;
    if (Number.isNaN(an)) return 1;
    if (Number.isNaN(bn)) return -1;
    return an === bn ? 0 : an < bn ? -1 : 1;
  }

  if (valueType === "boolean") {
    const ab = Boolean(a);
    const bb = Boolean(b);
    return ab === bb ? 0 : ab ? 1 : -1;
  }

  return String(a).localeCompare(String(b), "zh-HK", { sensitivity: "base", numeric: true });
}

export function sortRowsByColumn<T>(
  rows: T[],
  options: {
    column: string;
    direction: SortDirection;
    valueType: ColumnValueType;
    getValue: (row: T, column: string) => string | number | null | boolean | undefined;
  },
): T[] {
  const factor = options.direction === "asc" ? 1 : -1;
  return [...rows].sort((left, right) => {
    const cmp = compareColumnValues(
      options.getValue(left, options.column),
      options.getValue(right, options.column),
      options.valueType,
    );
    if (cmp !== 0) return cmp * factor;
    return 0;
  });
}

function matchesFilter(
  raw: string | number | null | boolean | undefined,
  filter: ColumnFilter,
): boolean {
  const needle = filter.value.trim();
  if (!needle) return true;

  if (filter.mode === "equals") {
    if (typeof raw === "boolean") {
      return String(raw) === needle;
    }
    if (raw == null) return needle === "" || needle === "—";
    return String(raw) === needle;
  }

  if (raw == null) return false;
  return String(raw).toLowerCase().includes(needle.toLowerCase());
}

export function applyColumnFilters<T>(
  rows: T[],
  filters: ColumnFilterMap,
  getValue: (row: T, column: string) => string | number | null | boolean | undefined,
): T[] {
  const active = Object.entries(filters).filter(([, filter]) => filter && filter.value.trim() !== "");
  if (active.length === 0) return rows;
  return rows.filter((row) =>
    active.every(([column, filter]) => matchesFilter(getValue(row, column), filter!)),
  );
}

export function uniqueSelectOptions(
  values: Array<string | number | null | boolean | undefined>,
): string[] {
  const set = new Set<string>();
  for (const value of values) {
    if (value == null || value === "") continue;
    if (typeof value === "boolean") set.add(String(value));
    else set.add(String(value));
  }
  return [...set].sort((a, b) => a.localeCompare(b, "zh-HK", { sensitivity: "base", numeric: true }));
}

export function columnFiltersActive(filters: ColumnFilterMap): boolean {
  return Object.values(filters).some((filter) => Boolean(filter?.value.trim()));
}
