"use client";

import Link from "next/link";
import { useState } from "react";
import { FilePreview } from "@/components/FilePreview";
import type { Company, ExtraFile } from "@/lib/types";

type Props = { company: Company; initialFiles: ExtraFile[] };

export function LooseFiles({ company, initialFiles }: Props) {
  const [files, setFiles] = useState(initialFiles);
  const [vouchers, setVouchers] = useState<Record<number, string>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const [preview, setPreview] = useState<ExtraFile | null>(null);
  const prefix = company.voucher_prefix ? `${company.voucher_prefix}-` : "";

  async function link(file: ExtraFile) {
    setBusy(file.id);
    setErrors((e) => ({ ...e, [file.id]: "" }));
    try {
      const res = await fetch(`/api/claim-files/${file.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ voucher: vouchers[file.id] || "" }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrors((e) => ({ ...e, [file.id]: data.error || "操作失敗。" }));
        return;
      }
      setFiles((list) => list.filter((f) => f.id !== file.id));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack">
      <section className="panel card-pad">
        <Link href={`/?companyId=${company.id}`} className="back-link">
          ← 單據
        </Link>
        <h1 className="page-title">未對應檔案</h1>
        <p className="page-lead" style={{ margin: "0.2rem 0 0" }}>
          {company.name} · {files.length}
        </p>
      </section>
      <section className="panel card-pad">
        {files.length === 0 ? (
          <p className="field-note" style={{ margin: 0 }}>
            全部已對應
          </p>
        ) : (
          <ul className="txn-list" style={{ marginTop: 0 }}>
            {files.map((file) => (
              <li key={file.id} className="txn txn-unmatched">
                <div className="txn-main">
                  <button type="button" className="file-link txn-desc" onClick={() => setPreview(file)}>
                    {file.file_name || file.file_path}
                  </button>
                </div>
                {file.note ? <p className="txn-date">{file.note}</p> : null}
                <div className="txn-actions">
                  <input
                    aria-label="憑證號"
                    inputMode="numeric"
                    placeholder={`${prefix}0701`}
                    value={vouchers[file.id] || ""}
                    onChange={(e) => setVouchers({ ...vouchers, [file.id]: e.target.value })}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!vouchers[file.id] || busy === file.id}
                    onClick={() => void link(file)}
                  >
                    連結
                  </button>
                  <Link className="btn btn-secondary" href={`/director-ca/new?fileId=${file.id}`}>
                    新增
                  </Link>
                </div>
                {errors[file.id] ? <p className="field-error">{errors[file.id]}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      {preview ? (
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
