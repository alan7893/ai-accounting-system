"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  filePath: string;
  fileName: string;
  mimeType: string | null;
  onClose: () => void;
};

function extensionOf(name: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(name);
  return match ? match[1].toLowerCase() : "";
}

export function FilePreview({ filePath, fileName, mimeType, onClose }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const url = `/api/files/${encodeURIComponent(filePath)}`;
  const extension = extensionOf(fileName) || extensionOf(filePath);
  const mime = (mimeType || "").toLowerCase();
  const isHeic =
    mime === "image/heic" || mime === "image/heif" || extension === "heic" || extension === "heif";
  const isPdf = mime === "application/pdf" || extension === "pdf";
  const isImage =
    !isHeic &&
    !imageFailed &&
    (mime.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "gif"].includes(extension));

  useEffect(() => {
    closeRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onCloseRef.current();
    }
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  return (
    <div className="lightbox" onClick={() => onCloseRef.current()}>
      <div
        className="lightbox-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="file-preview-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="lightbox-bar">
          <strong id="file-preview-title" className="lightbox-title">
            {fileName}
          </strong>
          <div className="lightbox-actions">
            <a className="btn btn-secondary" href={url} download={fileName}>
              下載
            </a>
            <button ref={closeRef} type="button" className="btn btn-secondary" onClick={() => onCloseRef.current()}>
              關閉
            </button>
          </div>
        </div>
        {isImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className="lightbox-image"
            src={url}
            alt={fileName}
            onError={() => setImageFailed(true)}
          />
        ) : isPdf ? (
          <iframe className="lightbox-frame" title={fileName} src={url} />
        ) : (
          <div className="lightbox-fallback">
            <p>此檔案未能在頁面內預覽，可下載後查看。</p>
          </div>
        )}
      </div>
    </div>
  );
}
