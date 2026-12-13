"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { NatureSelect } from "@/components/NatureSelect";
import { natureKey, natureMismatchMessage, naturesForCompany, type NatureChoice } from "@/lib/nature";
import {
  companyCounterAccounts,
  defaultDebitAccount,
  DEFAULT_BOSS_NAME,
  defaultDirectorAccount,
  findCounterAccount,
  type CompanyAccountRow,
} from "@/lib/payment";
import type { Company } from "@/lib/types";
import { shrinkImage } from "@/lib/shrink-image";

/** Stop waiting for the AI after this long; the form stays open for manual input. */
const EXTRACT_TIMEOUT_MS = 40_000;

export type ClaimComposerMode = "employee" | "boss" | "director_ca" | "bank" | "cheque";

type Props = {
  mode: ClaimComposerMode;
  companies: Company[];
  natures: Array<string | NatureChoice>;
  extractionAvailable: boolean;
  extractionReason?: string;
  initialCompanyId?: string;
  /** Run recognition right after a file is picked (設定 → 上載後自動辨識). */
  autoExtract?: boolean;
  /** Start from a file already on the server (未對應檔案 → 新增). */
  prefill?: ComposerPrefill | null;
};

export type ComposerPrefill = {
  claimFileId: number;
  file: { path: string; name: string; mimeType: string };
  amount?: number | null;
  document_date?: string | null;
  vendor_name?: string | null;
  description?: string | null;
  nature?: string | null;
};

type StoredFile = {
  path: string;
  name: string;
  mimeType: string;
};

type ClaimDaySource = "empty" | "exif" | "user";

const API_PATH: Record<ClaimComposerMode, string> = {
  employee: "/api/employee-claims",
  boss: "/api/boss-claims",
  director_ca: "/api/boss-claims",
  bank: "/api/boss-claims",
  cheque: "/api/cheques",
};

const TAB_PARAM: Record<ClaimComposerMode, string> = {
  employee: "employee",
  boss: "boss",
  director_ca: "director_ca",
  bank: "bank",
  cheque: "cheque",
};

export function ClaimComposer({
  mode,
  companies,
  natures,
  extractionAvailable,
  extractionReason,
  initialCompanyId = "",
  autoExtract = false,
  prefill = null,
}: Props) {
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const claimDaySourceRef = useRef<ClaimDaySource>("empty");
  const claimDayRequest = useRef(0);
  const [dragOver, setDragOver] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [storedFile, setStoredFile] = useState<StoredFile | null>(prefill?.file ?? null);
  const [hasWarranty, setHasWarranty] = useState(false);

  const [companyId, setCompanyId] = useState(
    initialCompanyId && companies.some((company) => String(company.id) === initialCompanyId)
      ? initialCompanyId
      : companies[0]?.id
        ? String(companies[0].id)
        : "",
  );
  const [employeeName, setEmployeeName] = useState("");
  const [bossName, setBossName] = useState(
    mode === "boss" || mode === "director_ca" ? DEFAULT_BOSS_NAME : "",
  );
  const [writerName, setWriterName] = useState("");
  const [counterCode, setCounterCode] = useState("");
  /** Director C/A: "cr" = director paid for the company, "dr" = company paid the director. */
  const [caSide, setCaSide] = useState<"cr" | "dr">("cr");
  /** Cr entry where the director put money into the company bank (Dr bank / Cr C/A). */
  const [caDeposit, setCaDeposit] = useState(false);
  const [bankCode, setBankCode] = useState("");
  /** Last bank picked per company (this browser only). */
  const [lastDebitBank, setLastDebitBank] = useState<Record<string, string>>({});
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem("inv.debitBank") || "{}") as Record<string, string>;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from localStorage after mount
      if (saved && typeof saved === "object") setLastDebitBank(saved);
    } catch {
      // ignore unreadable storage
    }
  }, []);
  const [chequeNumber, setChequeNumber] = useState("");
  const [chequeDate, setChequeDate] = useState("");

  const [amount, setAmount] = useState(prefill?.amount != null ? String(prefill.amount) : "");
  const [currency, setCurrency] = useState("HKD");
  const [documentDate, setDocumentDate] = useState(prefill?.document_date ?? "");
  const [claimDay, setClaimDay] = useState("");
  const [claimDaySource, setClaimDaySource] = useState<ClaimDaySource>("empty");
  const [claimDayHint, setClaimDayHint] = useState<string | null>(null);
  const [paidAt, setPaidAt] = useState("");
  const [nature, setNature] = useState(prefill?.nature ?? "");
  const [natureWarning, setNatureWarning] = useState<string | null>(null);
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [vendorName, setVendorName] = useState(prefill?.vendor_name ?? "");
  const [description, setDescription] = useState(prefill?.description ?? "");
  const [extractionStatus, setExtractionStatus] = useState<
    "manual" | "extracted" | "unavailable"
  >(extractionAvailable ? "manual" : "unavailable");
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const extractAbort = useRef<{ controller: AbortController; reason: "user" | "timeout" | null } | null>(null);
  const fileToken = useRef(0);
  const [saving, setSaving] = useState(false);

  const accounts = useMemo(() => {
    const rows: CompanyAccountRow[] = natures.flatMap((item) =>
      typeof item === "string"
        ? []
        : [{ company_id: item.company_id ?? null, account_code: item.account_code ?? null, label: item.label }],
    );
    return companyCounterAccounts(rows, companyId);
  }, [natures, companyId]);
  const directorDefault = defaultDirectorAccount(accounts);
  const counterValue = findCounterAccount(accounts.director, counterCode)?.code ?? directorDefault.code;
  const bankValue =
    findCounterAccount(accounts.bank, bankCode)?.code ??
    findCounterAccount(accounts.bank, lastDebitBank[companyId])?.code ??
    defaultDebitAccount(
      accounts,
      companies.find((company) => String(company.id) === companyId)?.debit_account_code,
    )?.code ??
    "";

  const personNameOk = useMemo(() => {
    if (mode === "employee") return employeeName.trim().length > 0;
    if (mode === "bank") return true;
    if (mode === "boss" || mode === "director_ca") return bossName.trim().length > 0;
    return writerName.trim().length > 0;
  }, [mode, employeeName, bossName, writerName]);

  const canSave = useMemo(
    () => Boolean(companyId && amount !== "" && !Number.isNaN(Number(amount)) && personNameOk),
    [companyId, amount, personNameOk],
  );

  function rememberClaimDaySource(source: ClaimDaySource) {
    claimDaySourceRef.current = source;
    setClaimDaySource(source);
  }

  function stopExtract() {
    if (extractAbort.current) {
      extractAbort.current.reason = "user";
      extractAbort.current.controller.abort();
    }
  }

  async function assignFile(picked: File | null) {
    const token = ++fileToken.current;
    stopExtract();
    // Claim day comes from the photo's own date, so read it from the original file.
    if (picked && mode === "employee") void loadClaimDay(picked);
    const next = picked ? await shrinkImage(picked) : null;
    if (token !== fileToken.current) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(next);
    setStoredFile(null);
    setSummary(null);
    setNatureWarning(null);
    setHasWarranty(false);
    setPreviewUrl(next && next.type.startsWith("image/") ? URL.createObjectURL(next) : null);
    if (next && autoExtract && extractionAvailable) void runExtract(next);
  }

  const hasDocument = Boolean(file || storedFile);

  async function loadClaimDay(next: File) {
    const requestId = ++claimDayRequest.current;
    setClaimDayHint("正在讀取拍攝日期…");
    try {
      const form = new FormData();
      form.append("file", next);
      const res = await fetch("/api/claim-day", { method: "POST", body: form });
      const data = (await res.json()) as { claim_day?: string | null; error?: string };
      if (requestId !== claimDayRequest.current) return;
      if (!res.ok) {
        setClaimDayHint(data.error || "未能讀取拍攝日期，請手動填寫報銷日。");
        return;
      }
      if (data.claim_day) {
        setClaimDay(data.claim_day);
        rememberClaimDaySource("exif");
        setClaimDayHint("已從相片 EXIF 讀取報銷日（香港時間）。可修改。這不是發票上的日期，也不是已付日期。");
        return;
      }
      if (claimDaySourceRef.current !== "user") {
        setClaimDay("");
        rememberClaimDaySource("empty");
      }
      setClaimDayHint("此檔案沒有 EXIF 拍攝日期，請手動填寫報銷日。不會用檔案儲存時間。");
    } catch {
      if (requestId !== claimDayRequest.current) return;
      setClaimDayHint("未能讀取拍攝日期，請手動填寫報銷日。");
    }
  }

  async function runExtract(target: File | null = file) {
    if (!target) {
      setError("請先選擇收據或發票檔案。");
      return;
    }
    if (!extractionAvailable) {
      setError(extractionReason || "自動辨識不可用。");
      setExtractionStatus("unavailable");
      return;
    }

    setExtracting(true);
    setError(null);
    setInfo(null);
    setNatureWarning(null);
    const job = { controller: new AbortController(), reason: null as "user" | "timeout" | null };
    extractAbort.current = job;
    const timer = window.setTimeout(() => {
      job.reason = "timeout";
      job.controller.abort();
    }, EXTRACT_TIMEOUT_MS);
    try {
      const form = new FormData();
      form.append("file", target);
      if (companyId) form.append("company_id", companyId);
      const res = await fetch("/api/extract", { method: "POST", body: form, signal: job.controller.signal });
      const data = (await res.json()) as {
        error?: string;
        file?: StoredFile & { path: string; name: string; mimeType: string };
        extraction?: {
          matched_company_id: number | null;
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
          raw_summary: string | null;
        };
      };

      if (data.file) {
        setStoredFile({
          path: data.file.path,
          name: data.file.name,
          mimeType: data.file.mimeType,
        });
      }

      if (!res.ok) {
        setExtractionStatus("manual");
        setError(data.error || "自動辨識失敗，請手動輸入。");
        return;
      }

      const ex = data.extraction;
      if (!ex) {
        setError("沒有取得辨識結果。");
        return;
      }

      if (ex.matched_company_id) {
        setCompanyId(String(ex.matched_company_id));
      }
      if (ex.amount !== null && ex.amount !== undefined) setAmount(String(ex.amount));
      if (ex.currency) setCurrency(ex.currency);
      if (ex.document_date) setDocumentDate(ex.document_date);
      if (ex.invoice_number) setInvoiceNumber(ex.invoice_number);
      if (ex.vendor_name) setVendorName(ex.vendor_name);
      if (ex.description) setDescription(ex.description);
      if (ex.nature_mismatch) {
        setNatureWarning(natureMismatchMessage(ex.nature_suggestion));
      } else {
        setNatureWarning(null);
        if (ex.nature) setNature(ex.nature);
      }
      setSummary(ex.raw_summary);
      setExtractionStatus("extracted");
      setInfo(
        ex.nature
          ? "已完成自動辨識。請核對發票日期與金額。報銷日不會自動填寫。性質已按清單填入，請再確認。"
          : "已完成自動辨識。請核對發票日期與金額。報銷日不會自動填寫。",
      );
    } catch {
      if (job.reason) {
        setExtractionStatus("manual");
        setInfo(
          job.reason === "timeout"
            ? "辨識超過 40 秒，已停止。請手動輸入；相片會喺儲存時一齊上載。"
            : "已停止辨識。請手動輸入；相片會喺儲存時一齊上載。",
        );
      } else {
        setError("無法連線到辨識服務。");
      }
    } finally {
      window.clearTimeout(timer);
      if (extractAbort.current === job) extractAbort.current = null;
      setExtracting(false);
    }
  }

  async function onSave(event: FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(null);
    setInfo(null);
    try {
      const form = new FormData();
      if (mode === "employee") {
        form.append("employee_name", employeeName.trim());
        form.append("claim_day", claimDay);
        form.append("claim_day_cleared", claimDaySource === "user" && !claimDay ? "1" : "0");
      } else if (mode === "bank" || mode === "boss") {
        // 銀行支出: the bank pays the expense. 老闆 claim: the company pays the director back.
        const bank = accounts.bank.find((account) => account.code === bankValue);
        form.append("boss_name", mode === "bank" ? bank?.name || "銀行" : bossName.trim());
        form.append("counter_account_code", bankValue);
        form.append("ledger_kind", mode === "bank" ? "debit_card" : "reimbursement");
        try {
          const next = { ...lastDebitBank, [companyId]: bankValue };
          window.localStorage.setItem("inv.debitBank", JSON.stringify(next));
        } catch {
          // storage full or blocked: the choice is just not remembered
        }
      } else if (mode === "director_ca") {
        form.append("boss_name", bossName.trim() || DEFAULT_BOSS_NAME);
        form.append("counter_account_code", caSide === "dr" ? bankValue : counterValue);
        form.append("ledger_kind", "director_ca");
        form.append("ca_side", caSide);
      } else {
        form.append("writer_name", writerName.trim());
        form.append("bank_account_code", bankValue);
        form.append("cheque_number", chequeNumber);
        form.append("cheque_date", chequeDate);
      }
      form.append("company_id", companyId);
      form.append("amount", amount);
      form.append("currency", currency);
      form.append("document_date", documentDate);
      // Director money into the bank: the bank account is the debit side, so it is the nature.
      const depositBank =
        mode === "director_ca" && caSide === "cr" && caDeposit
          ? accounts.bank.find((account) => account.code === bankValue)
          : undefined;
      form.append("nature", depositBank ? depositBank.name : nature);
      form.append("paid_at", paidAt);
      form.append("invoice_number", invoiceNumber);
      form.append("vendor_name", vendorName);
      form.append("description", description);
      form.append("extraction_status", extractionStatus);
      if (storedFile) {
        form.append("file_path", storedFile.path);
        form.append("file_name", storedFile.name);
        form.append("mime_type", storedFile.mimeType);
        if (prefill && storedFile.path === prefill.file.path) {
          form.append("claim_file_id", String(prefill.claimFileId));
        }
      } else if (file) {
        form.append("file", file);
      }
      form.append("has_warranty", hasDocument && hasWarranty ? "1" : "0");

      const res = await fetch(API_PATH[mode], { method: "POST", body: form });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "儲存失敗。");
        return;
      }
      const next = new URLSearchParams();
      next.set("tab", TAB_PARAM[mode]);
      if (companyId) next.set("companyId", companyId);
      router.push(`/?${next.toString()}`);
      router.refresh();
    } catch {
      setError("無法連線到伺服器。");
    } finally {
      setSaving(false);
    }
  }

  if (companies.length === 0) {
    return (
      <div className="banner warn">
        尚未建立公司。請先到「公司」頁新增公司，再登錄單據。
      </div>
    );
  }

  const idPrefix = `claim-${mode}`;

  return (
    <form onSubmit={onSave} style={{ display: "grid", gap: "1.1rem" }}>
      {companyId && naturesForCompany(natures, companyId).length === 0 ? (
        <div className="banner warn">此公司尚未設定性質／科目編號。可先到「設定」為這間公司新增，或暫時留空。</div>
      ) : null}

      {!extractionAvailable ? (
        <div className="banner warn">
          {extractionReason || "自動辨識不可用。"}
        </div>
      ) : (
        null
      )}

      <div
        className={`upload-zone ${dragOver ? "dragover" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const dropped = e.dataTransfer.files?.[0];
          if (dropped) void assignFile(dropped);
        }}
      >
        <div className="upload-actions">
          <button type="button" className="btn btn-primary upload-btn" onClick={() => fileInputRef.current?.click()}>
            拍照
          </button>
          <button type="button" className="btn btn-secondary upload-btn" onClick={() => galleryInputRef.current?.click()}>
            相簿／檔案
          </button>
        </div>
        <p className="upload-note">
          {extracting ? (
            "辨識中…"
          ) : file ? (
            file.name
          ) : storedFile ? (
            <a href={`/api/files/${encodeURIComponent(storedFile.path)}`} target="_blank" rel="noreferrer">
              📎 {storedFile.name}
            </a>
          ) : (
            "可選"
          )}
        </p>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => void assignFile(e.target.files?.[0] || null)}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*,application/pdf,.heic,.heif"
          hidden
          onChange={(e) => void assignFile(e.target.files?.[0] || null)}
        />
      </div>

      {previewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={previewUrl}
          alt="上傳預覽"
          style={{
            width: "100%",
            maxHeight: 320,
            objectFit: "contain",
            borderRadius: "0.8rem",
            border: "1px solid var(--line)",
            background: "#fff",
          }}
        />
      ) : null}

      {file || storedFile ? (
      <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void runExtract()}
          disabled={!file || extracting || !extractionAvailable}
        >
          {extracting ? "辨識中…" : "自動辨識"}
        </button>
        {extracting ? (
          <button type="button" className="btn btn-danger" onClick={stopExtract}>
            停止辨識，手動輸入
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            void assignFile(null);
            if (fileInputRef.current) fileInputRef.current.value = "";
            if (galleryInputRef.current) galleryInputRef.current.value = "";
          }}
        >
          清除檔案
        </button>
      </div>
      ) : null}

      {hasDocument ? (
        <label
          htmlFor={`${idPrefix}-warranty`}
          style={{ display: "flex", gap: "0.55rem", alignItems: "center", cursor: "pointer" }}
        >
          <input
            id={`${idPrefix}-warranty`}
            type="checkbox"
            checked={hasWarranty}
            onChange={(e) => setHasWarranty(e.target.checked)}
          />
          <span>有保養</span>
        </label>
      ) : null}

      {summary ? <div className="banner">{summary}</div> : null}
      {natureWarning ? (
        <div className="banner warn" role="alert">
          {natureWarning}
        </div>
      ) : null}
      {info ? <div className="banner ok">{info}</div> : null}
      {error ? <div className="banner err">{error}</div> : null}

      <div className="form-grid">
        {mode === "employee" ? (
          <div className="field">
            <label htmlFor={`${idPrefix}-employee`}>員工姓名 *</label>
            <input
              id={`${idPrefix}-employee`}
              value={employeeName}
              onChange={(e) => setEmployeeName(e.target.value)}
              required
            />
          </div>
        ) : null}
        {mode === "boss" || mode === "director_ca" ? (
          <div className="field">
            <label htmlFor={`${idPrefix}-boss`}>董事姓名 *</label>
            <input
              id={`${idPrefix}-boss`}
              value={bossName}
              onChange={(e) => setBossName(e.target.value)}
              required
            />
          </div>
        ) : null}
        {mode === "director_ca" ? (
          <div className="field" style={{ gridColumn: "1 / -1" }}>
            <span className="field-label">方向 *</span>
            <div className="ca-side-pick" role="radiogroup" aria-label="Director C/A 方向">
              <button
                type="button"
                role="radio"
                aria-checked={caSide === "cr" && !caDeposit}
                className="ca-side-option is-cr"
                onClick={() => {
                  setCaSide("cr");
                  setCaDeposit(false);
                }}
              >
                <strong>Cr 董事代付</strong>
                <span>董事自己俾錢買公司嘢（有收據），公司欠董事</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={caSide === "cr" && caDeposit}
                className="ca-side-option is-deposit"
                onClick={() => {
                  setCaSide("cr");
                  setCaDeposit(true);
                }}
              >
                <strong>Cr 董事入錢</strong>
                <span>董事過數入公司銀行（借錢俾公司），公司欠董事，冇收據都得</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={caSide === "dr"}
                className="ca-side-option is-dr"
                onClick={() => {
                  setCaSide("dr");
                  setCaDeposit(false);
                  const director = accounts.director.find((a) => a.code === counterValue) ?? accounts.director[0];
                  if (!nature && director) setNature(director.name);
                }}
              >
                <strong>Dr 公司付董事</strong>
                <span>公司銀行過數俾董事（還款、出糧抵銷），冇收據都得</span>
              </button>
            </div>
          </div>
        ) : null}
        {mode === "boss" || mode === "bank" || (mode === "director_ca" && (caSide === "dr" || caDeposit)) ? (
          <div className="field">
            <label htmlFor={`${idPrefix}-debit-bank`}>{mode === "director_ca" && caDeposit ? "收款帳戶" : "付款帳戶"}</label>
            <select
              id={`${idPrefix}-debit-bank`}
              value={bankValue}
              onChange={(e) => setBankCode(e.target.value)}
            >
              {accounts.bank.map((account) => (
                <option key={account.code} value={account.code}>
                  {account.code} {account.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {mode === "director_ca" && caSide === "cr" ? (
          <div className="field">
            <label htmlFor={`${idPrefix}-counter`}>董事往來帳戶</label>
            <select
              id={`${idPrefix}-counter`}
              value={counterValue}
              onChange={(e) => setCounterCode(e.target.value)}
            >
              {accounts.director.map((account) => (
                <option key={account.code} value={account.code}>
                  {account.code} {account.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {mode === "cheque" ? (
          <>
            <div className="field">
              <label htmlFor={`${idPrefix}-writer`}>開票人姓名 *</label>
              <input
                id={`${idPrefix}-writer`}
                value={writerName}
                onChange={(e) => setWriterName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor={`${idPrefix}-bank`}>銀行帳戶</label>
              <select
                id={`${idPrefix}-bank`}
                value={bankValue}
                onChange={(e) => setBankCode(e.target.value)}
              >
                {accounts.bank.map((account) => (
                  <option key={account.code} value={account.code}>
                    {account.code} {account.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${idPrefix}-cheque-no`}>支票號碼</label>
              <input
                id={`${idPrefix}-cheque-no`}
                value={chequeNumber}
                onChange={(e) => setChequeNumber(e.target.value)}
              />
              <p className="field-note">開支票後再填，建立時可不填。</p>
            </div>
            <div className="field">
              <label htmlFor={`${idPrefix}-cheque-date`}>支票日期</label>
              <input
                id={`${idPrefix}-cheque-date`}
                type="date"
                value={chequeDate}
                onChange={(e) => setChequeDate(e.target.value)}
              />
              <p className="field-note">實際開票日期，開支票後再填。</p>
            </div>
          </>
        ) : null}

        <div className="field">
          <label htmlFor={`${idPrefix}-company`}>所屬公司 *</label>
          <select
            id={`${idPrefix}-company`}
            value={companyId}
            onChange={(e) => {
              const next = e.target.value;
              setCompanyId(next);
              // Account codes belong to one company; drop a nature the new company does not have.
              if (
                nature &&
                !naturesForCompany(natures, next).some(
                  (item) => typeof item !== "string" && natureKey(item.label) === natureKey(nature),
                )
              ) {
                setNature("");
              }
            }}
            required
          >
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-amount`}>金額 *</label>
          <input
            id={`${idPrefix}-amount`}
            type="number"
            inputMode="decimal"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-currency`}>貨幣</label>
          <input
            id={`${idPrefix}-currency`}
            value={currency}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-date`}>發票日期</label>
          <input
            id={`${idPrefix}-date`}
            type="date"
            value={documentDate}
            onChange={(e) => setDocumentDate(e.target.value)}
          />
          <p className="field-note">單據上印的日期。</p>
        </div>
        {mode === "employee" ? (
          <div className="field">
            <label htmlFor={`${idPrefix}-claim-day`}>報銷日</label>
            <input
              id={`${idPrefix}-claim-day`}
              type="date"
              value={claimDay}
              onChange={(e) => {
                setClaimDay(e.target.value);
                rememberClaimDaySource("user");
              }}
            />
            <p className="field-note">
              相片拍攝當日（香港時間）。沒有 EXIF 就自己填。不是已付日期。
            </p>
            {claimDayHint ? <p className="field-note">{claimDayHint}</p> : null}
          </div>
        ) : null}
        <div className="field">
          <label htmlFor={`${idPrefix}-paid`}>已付日期</label>
          <input
            id={`${idPrefix}-paid`}
            type="date"
            value={paidAt}
            onChange={(e) => setPaidAt(e.target.value)}
          />
          <p className="field-note">填了代表已付，留空代表未付。</p>
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-nature`}>性質</label>
          {mode === "director_ca" && caSide === "cr" && caDeposit ? (
            <p className="field-note" id={`${idPrefix}-nature`}>
              跟收款帳戶：{accounts.bank.find((account) => account.code === bankValue)?.name ?? "—"}（Dr 銀行 / Cr Director C/A）
            </p>
          ) : (
            <NatureSelect
              id={`${idPrefix}-nature`}
              value={nature}
              natures={natures}
              companyId={companyId}
              onChange={setNature}
            />
          )}
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-invoice`}>發票／收據號碼</label>
          <input
            id={`${idPrefix}-invoice`}
            value={invoiceNumber}
            onChange={(e) => setInvoiceNumber(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-vendor`}>商戶／供應商</label>
          <input
            id={`${idPrefix}-vendor`}
            value={vendorName}
            onChange={(e) => setVendorName(e.target.value)}
          />
        </div>
        <div className="field" style={{ gridColumn: "1 / -1" }}>
          <label htmlFor={`${idPrefix}-desc`}>說明</label>
          <textarea
            id={`${idPrefix}-desc`}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
      </div>

      <div className="save-bar">
        <button className="btn btn-primary" type="submit" disabled={!canSave || saving}>
          {saving ? "儲存中…" : "儲存"}
        </button>
      </div>
    </form>
  );
}