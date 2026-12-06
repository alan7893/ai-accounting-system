"use client";

import { FormEvent, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Company } from "@/lib/types";

type Props = {
  companies: Company[];
  extractionAvailable: boolean;
  extractionReason?: string;
};

type StoredFile = {
  path: string;
  name: string;
  mimeType: string;
};

export function EntryComposer({
  companies,
  extractionAvailable,
  extractionReason,
}: Props) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [storedFile, setStoredFile] = useState<StoredFile | null>(null);

  const [companyId, setCompanyId] = useState(
    companies[0]?.id ? String(companies[0].id) : "",
  );
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("HKD");
  const [documentDate, setDocumentDate] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [vendorName, setVendorName] = useState("");
  const [description, setDescription] = useState("");
  const [extractionStatus, setExtractionStatus] = useState<
    "manual" | "extracted" | "unavailable"
  >(extractionAvailable ? "manual" : "unavailable");
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);

  const canSave = useMemo(
    () => Boolean(companyId && amount !== "" && !Number.isNaN(Number(amount))),
    [companyId, amount],
  );

  function assignFile(next: File | null) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(next);
    setStoredFile(null);
    setSummary(null);
    setPreviewUrl(next && next.type.startsWith("image/") ? URL.createObjectURL(next) : null);
  }

  async function runExtract() {
    if (!file) {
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
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/extract", { method: "POST", body: form });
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
      setSummary(ex.raw_summary);
      setExtractionStatus("extracted");
      setInfo("已完成自動辨識，請核對後再儲存。");
    } catch {
      setError("無法連線到辨識服務。");
    } finally {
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
      form.append("company_id", companyId);
      form.append("amount", amount);
      form.append("currency", currency);
      form.append("document_date", documentDate);
      form.append("invoice_number", invoiceNumber);
      form.append("vendor_name", vendorName);
      form.append("description", description);
      form.append("extraction_status", extractionStatus);
      if (storedFile) {
        form.append("file_path", storedFile.path);
        form.append("file_name", storedFile.name);
        form.append("mime_type", storedFile.mimeType);
      } else if (file) {
        form.append("file", file);
      }

      const res = await fetch("/api/entries", { method: "POST", body: form });
      const data = (await res.json()) as { error?: string; entry?: { id: number } };
      if (!res.ok) {
        setError(data.error || "儲存失敗。");
        return;
      }
      router.push("/");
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

  return (
    <form onSubmit={onSave} style={{ display: "grid", gap: "1.1rem" }}>
      {!extractionAvailable ? (
        <div className="banner warn">
          {extractionReason || "自動辨識不可用。仍可手動填寫並儲存。"}
        </div>
      ) : (
        <div className="banner ok">已啟用自動辨識（圖片）。儲存前請務必核對欄位。</div>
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
          if (dropped) assignFile(dropped);
        }}
        onClick={() => fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click();
        }}
      >
        <p style={{ margin: 0, fontFamily: "var(--font-display), serif", fontSize: "1.2rem" }}>
          拍照或上傳收據／發票
        </p>
        <p style={{ margin: "0.45rem 0 0", color: "var(--muted)" }}>
          支援手機相機、相簿與桌面拖放（JPEG／PNG／WebP／HEIC／PDF）
        </p>
        {file ? (
          <p style={{ margin: "0.8rem 0 0", color: "var(--brand-deep)" }}>
            已選擇：{file.name}
          </p>
        ) : null}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,application/pdf,.heic,.heif"
          capture="environment"
          hidden
          onChange={(e) => assignFile(e.target.files?.[0] || null)}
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

      <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={runExtract}
          disabled={!file || extracting || !extractionAvailable}
        >
          {extracting ? "辨識中…" : "自動辨識"}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            assignFile(null);
            if (fileInputRef.current) fileInputRef.current.value = "";
          }}
        >
          清除檔案
        </button>
      </div>

      {summary ? <div className="banner">{summary}</div> : null}
      {info ? <div className="banner ok">{info}</div> : null}
      {error ? <div className="banner err">{error}</div> : null}

      <div
        style={{
          display: "grid",
          gap: "0.85rem",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
        }}
      >
        <div className="field">
          <label htmlFor="company">所屬公司 *</label>
          <select
            id="company"
            value={companyId}
            onChange={(e) => setCompanyId(e.target.value)}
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
          <label htmlFor="amount">金額 *</label>
          <input
            id="amount"
            type="number"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="currency">貨幣</label>
          <input
            id="currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
          />
        </div>
        <div className="field">
          <label htmlFor="date">文件日期</label>
          <input
            id="date"
            type="date"
            value={documentDate}
            onChange={(e) => setDocumentDate(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="invoice">發票／收據號碼</label>
          <input
            id="invoice"
            value={invoiceNumber}
            onChange={(e) => setInvoiceNumber(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="vendor">商戶／供應商</label>
          <input
            id="vendor"
            value={vendorName}
            onChange={(e) => setVendorName(e.target.value)}
          />
        </div>
        <div className="field" style={{ gridColumn: "1 / -1" }}>
          <label htmlFor="desc">說明</label>
          <textarea
            id="desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
      </div>

      <button className="btn btn-primary" type="submit" disabled={!canSave || saving}>
        {saving ? "儲存中…" : "核對完成，儲存單據"}
      </button>
    </form>
  );
}
