import { EntryComposer } from "@/components/EntryComposer";
import { listCompanies, listNatures } from "@/lib/db";
import { getExtractionStatus } from "@/lib/extract";

export const dynamic = "force-dynamic";

export default function NewEntryPage() {
  const companies = listCompanies();
  const natures = listNatures().map((nature) => nature.label);
  const extraction = getExtractionStatus();

  return (
    <main className="app-shell">
      <section className="panel rise" style={{ padding: "1.2rem", borderRadius: "1rem" }}>
        <h1
          style={{
            margin: "0 0 0.35rem",
            fontFamily: "var(--font-display), serif",
            fontSize: "1.7rem",
          }}
        >
          新增單據
        </h1>
        <p style={{ margin: "0 0 1.1rem", color: "var(--muted)" }}>
          發票日期是單據上印的日期。報銷日是相片拍攝日（香港時間）。報銷日期是你提交或完成報銷的日子，留空代表未報銷。性質只可從設定的清單選擇。
        </p>
        <EntryComposer
          companies={companies}
          natures={natures}
          extractionAvailable={extraction.available}
          extractionReason={extraction.reason}
        />
      </section>
    </main>
  );
}
