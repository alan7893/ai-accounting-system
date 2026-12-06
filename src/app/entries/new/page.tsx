import { EntryComposer } from "@/components/EntryComposer";
import { listCompanies } from "@/lib/db";
import { getExtractionStatus } from "@/lib/extract";

export const dynamic = "force-dynamic";

export default function NewEntryPage() {
  const companies = listCompanies();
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
          發票日期是單據上印的日期。報銷日是相片拍攝日（香港時間）。性質要自己填。沒有自動辨識時可全部手動填寫，有的話也要先核對再儲存。
        </p>
        <EntryComposer
          companies={companies}
          extractionAvailable={extraction.available}
          extractionReason={extraction.reason}
        />
      </section>
    </main>
  );
}
