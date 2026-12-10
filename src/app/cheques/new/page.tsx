import { ClaimComposer } from "@/components/ClaimComposer";
import { getAutoExtract, listCompanies, listNatures } from "@/lib/db";
import { getExtractionStatus } from "@/lib/extract";

export const dynamic = "force-dynamic";

export default async function NewChequePage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string | string[] }>;
}) {
  const params = await searchParams;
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
      <section className="panel rise card-pad">
        <h1 className="page-title">新增支票單據</h1>
        <p className="page-lead" style={{ marginBottom: "1.1rem" }}>
          先登錄收據或發票與金額；支票號碼與支票日期可在開票後再補，建立時不必填。
        </p>
        <ClaimComposer
          autoExtract={getAutoExtract()}
          mode="cheque"
          companies={companies}
          natures={natures}
          extractionAvailable={extraction.available}
          extractionReason={extraction.reason}
          initialCompanyId={initialCompanyId}
        />
      </section>
    </main>
  );
}