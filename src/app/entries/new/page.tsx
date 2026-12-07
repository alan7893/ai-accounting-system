import { EntryComposer } from "@/components/EntryComposer";
import { listCompanies, listNatures } from "@/lib/db";
import { getExtractionStatus } from "@/lib/extract";

export const dynamic = "force-dynamic";

export default async function NewEntryPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string | string[]; companyId?: string | string[] }>;
}) {
  const params = await searchParams;
  const requested = Array.isArray(params.source) ? params.source[0] : params.source;
  const requestedCompany = Array.isArray(params.companyId) ? params.companyId[0] : params.companyId;
  const companies = listCompanies();
  const natures = listNatures();
  const extraction = getExtractionStatus();
  const initialCompanyId =
    requestedCompany && companies.some((company) => String(company.id) === requestedCompany)
      ? requestedCompany
      : "";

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
          先選支付方式：銀行支付或董事墊支。發票日期是單據上印的日期。報銷日是相片拍攝日（香港時間）。已報銷日期留空代表未報銷。性質只可從設定的清單選擇。
        </p>
        <EntryComposer
          companies={companies}
          natures={natures}
          extractionAvailable={extraction.available}
          extractionReason={extraction.reason}
          initialPaymentSource={requested === "director" ? "director" : "bank"}
          initialCompanyId={initialCompanyId}
        />
      </section>
    </main>
  );
}
