import { ClaimComposer, type ComposerPrefill } from "@/components/ClaimComposer";
import { getExtraFile } from "@/lib/claims-db";
import { getAutoExtract, listCompanies, listNatures } from "@/lib/db";
import { getExtractionStatus } from "@/lib/extract";

type Mode = "boss" | "director_ca" | "bank";

const TITLES: Record<Mode, { title: string; lead: string }> = {
  boss: { title: "新增老闆 claim", lead: "公司付現金畀董事。已付日期留空 = 未付。" },
  director_ca: { title: "新增 Director C/A", lead: "Cr：董事代付公司開支；Dr：公司銀行過數俾董事。" },
  bank: { title: "新增銀行支出", lead: "銀行直接付，例如薪金、董事袍金、銀行收費。" },
};

/** Shared page for 老闆 claim / Director C/A / 銀行支出; ?fileId= starts from a loose file. */
export async function NewBossLedgerPage({
  mode,
  searchParams,
}: {
  mode: Mode;
  searchParams: Promise<{ companyId?: string | string[]; fileId?: string }>;
}) {
  const params = await searchParams;
  const requestedCompany = Array.isArray(params.companyId) ? params.companyId[0] : params.companyId;
  const companies = listCompanies();
  const natures = listNatures();
  const extraction = getExtractionStatus();
  const prefill = loosePrefill(Number(params.fileId));
  const initialCompanyId =
    requestedCompany && companies.some((company) => String(company.id) === requestedCompany)
      ? requestedCompany
      : "";

  return (
    <main className="app-shell">
      <section className="panel rise card-pad">
        <h1 className="page-title">{TITLES[mode].title}</h1>
        <p className="page-lead" style={{ marginBottom: "1.1rem" }}>
          {TITLES[mode].lead}
        </p>
        <ClaimComposer
          autoExtract={getAutoExtract()}
          mode={mode}
          companies={companies}
          natures={natures}
          extractionAvailable={extraction.available}
          extractionReason={extraction.reason}
          initialCompanyId={prefill ? String(getExtraFile(prefill.claimFileId)!.company_id) : initialCompanyId}
          prefill={prefill}
        />
      </section>
    </main>
  );
}

function loosePrefill(id: number): ComposerPrefill | null {
  if (!Number.isInteger(id) || id <= 0) return null;
  const file = getExtraFile(id);
  if (!file || file.claim_id != null) return null;
  let ai: Partial<ComposerPrefill> = {};
  try {
    ai = file.ai_json ? (JSON.parse(file.ai_json) as Partial<ComposerPrefill>) : {};
  } catch {
    ai = {};
  }
  return {
    claimFileId: file.id,
    file: {
      path: file.file_path,
      name: file.file_name || file.file_path,
      mimeType: file.mime_type || "application/octet-stream",
    },
    amount: typeof ai.amount === "number" ? ai.amount : null,
    document_date: typeof ai.document_date === "string" ? ai.document_date : null,
    vendor_name: typeof ai.vendor_name === "string" ? ai.vendor_name : null,
    description: typeof ai.description === "string" ? ai.description : null,
    nature: typeof ai.nature === "string" ? ai.nature : null,
  };
}
