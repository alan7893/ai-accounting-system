export type Company = {
  id: number;
  name: string;
  br_number: string | null;
  tax_id: string | null;
  notes: string | null;
  /** Voucher prefix shown before the number, e.g. "SA" -> SA-0001. Empty = plain number (legacy). */
  voucher_prefix: string | null;
  /** First voucher number for this company. Null = default (1 with a prefix, 654 without). */
  voucher_start: number | null;
  /** Google Sheet that receives this company's backup rows. */
  sheet_id: string | null;
  /** Google Drive folder that receives this company's attachments. */
  drive_folder_id: string | null;
  /** Bank account (2xxx code) a 扣賬卡 row uses by default. */
  debit_account_code: string | null;
  /** Financial year ends at the end of this month (1–12), e.g. 11 = 30 Nov. */
  year_end_month?: number | null;
  /** Next voucher this company will get, e.g. "SA-0003" (list views only). */
  next_voucher_label?: string | null;
  created_at: string;
  updated_at: string;
};

export type ClaimStatus = "unclaimed" | "claimed";

export type MatchMode = "filter" | "exact" | "similar";

export type EntrySort = "document_date" | "reimbursement_date";

export type PaymentSource = "bank" | "director";

export type SortOrder = "asc" | "desc";

export type Nature = {
  id: number;
  company_id: number | null;
  account_code: string | null;
  label: string;
  created_at: string;
  updated_at: string;
};

export type Entry = {
  id: number;
  company_id: number;
  company_name?: string;
  amount: number;
  currency: string;
  document_date: string | null;
  claim_day: string | null;
  nature: string | null;
  payment_source: PaymentSource;
  counter_account_code: string;
  counter_account_name: string;
  reimbursement_date: string | null;
  claim_status: ClaimStatus;
  claimed_at: string | null;
  invoice_number: string | null;
  vendor_name: string | null;
  description: string | null;
  file_path: string | null;
  file_name: string | null;
  mime_type: string | null;
  extraction_status: "manual" | "extracted" | "unavailable";
  created_at: string;
  updated_at: string;
};

export type ExtractionResult = {
  company_name: string | null;
  amount: number | null;
  currency: string | null;
  document_date: string | null;
  invoice_number: string | null;
  vendor_name: string | null;
  description: string | null;
  nature: string | null;
  nature_suggestion: string | null;
  nature_mismatch: boolean;
  matched_company_id: number | null;
  raw_summary: string | null;
};

export type EntryFilters = {
  companyId?: number;
  dateFrom?: string;
  dateTo?: string;
  claimDayFrom?: string;
  claimDayTo?: string;
  amountMin?: number;
  amountMax?: number;
  q?: string;
  claimStatus?: ClaimStatus;
  match?: MatchMode;
  searchAmount?: number;
  sort?: EntrySort;
  order?: SortOrder;
  paymentSource?: PaymentSource;
};

export type ExtractionStatus = "manual" | "extracted" | "unavailable";

export type PaidStatus = "unpaid" | "paid";

export type ClaimKind = "employee" | "boss" | "cheque";

/** Documents-page tab; director_ca is a filtered view of boss_claims. */
export type DocumentsTab = ClaimKind | "director_ca" | "bank";

/** debit_card = paid straight from the company bank account (no director advance). */
export type BossLedgerKind = "reimbursement" | "director_ca" | "debit_card";
/** Director C/A side: cr = director paid for the company; dr = company paid the director (e.g. a DBS transfer). */
export type CaSide = "cr" | "dr";

export type DocumentFilters = {
  companyId?: number;
  dateFrom?: string;
  dateTo?: string;
  amountMin?: number;
  amountMax?: number;
  q?: string;
  paidStatus?: PaidStatus;
  sort?: "document_date" | "paid_at";
  order?: SortOrder;
  ledgerKind?: BossLedgerKind;
  /** true = only 有保養; false = only without; omit = all */
  hasWarranty?: boolean;
};

/** Shared invoice/receipt fields on the three new ledgers. */
export type DocumentBase = {
  id: number;
  company_id: number;
  company_name?: string;
  amount: number;
  currency: string;
  document_date: string | null;
  invoice_number: string | null;
  vendor_name: string | null;
  description: string | null;
  nature: string | null;
  paid_at: string | null;
  has_warranty: boolean;
  file_path: string | null;
  file_name: string | null;
  mime_type: string | null;
  extraction_status: ExtractionStatus;
  drive_file_id?: string | null;
  legacy_entry_id: number | null;
  created_at: string;
  updated_at: string;
};

export type EmployeeClaim = DocumentBase & {
  employee_name: string;
  claim_day: string | null;
};

export type BossClaim = DocumentBase & {
  boss_name: string;
  counter_account_code: string | null;
  counter_account_name: string | null;
  voucher_no: number | null;
  /** Display form of voucher_no with the company prefix, e.g. "SA-0001" or "667". */
  voucher_label?: string | null;
  /** Google Sheet row on the historical tab; null until mapped. Never invent. */
  sheet_row: number | null;
  ledger_kind: BossLedgerKind;
  /** Only used on Director C/A rows. */
  ca_side: CaSide;
  /** More files for the same voucher (e.g. a second page or a duplicate copy). */
  extra_files?: ExtraFile[];
};

export type ExtraFile = {
  id: number;
  company_id: number;
  claim_id: number | null;
  file_path: string;
  file_name: string | null;
  mime_type: string | null;
  note: string | null;
  /** What AI read from the file: amount, document_date, vendor_name, description, nature. */
  ai_json?: string | null;
};

export type Cheque = DocumentBase & {
  writer_name: string;
  cheque_number: string | null;
  cheque_date: string | null;
  bank_account_code: string | null;
  bank_account_name: string | null;
};

export type ReportRow = {
  kind: ClaimKind;
  id: number;
  name: string;
  company_id: number;
  company_name: string;
  amount: number;
  currency: string;
  document_date: string | null;
  paid_at: string | null;
  nature: string | null;
  vendor_name: string | null;
  invoice_number: string | null;
  voucher_no?: number | null;
  voucher_label?: string | null;
  ledger_kind?: BossLedgerKind | null;
  ca_side?: CaSide | null;
};

export type ReportSummary = {
  month: string;
  companyId: number | null;
  totals: {
    employee: number;
    boss: number;
    cheque: number;
  };
  counts: {
    employee: { unpaid: number; paid: number };
    boss: { unpaid: number; paid: number };
    cheque: { unpaid: number; paid: number };
  };
  byNature: Array<{ nature: string; amount: number; count: number }>;
  bySource: Array<{ kind: ClaimKind; label: string; amount: number; count: number }>;
  rows: ReportRow[];
};
