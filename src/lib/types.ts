export type Company = {
  id: number;
  name: string;
  br_number: string | null;
  tax_id: string | null;
  notes: string | null;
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
