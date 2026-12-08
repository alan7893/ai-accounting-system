import { ClaimComposer } from "@/components/ClaimComposer";
import { listCompanies, listNatures } from "@/lib/db";
import { getExtractionStatus } from "@/lib/extract";

export const dynamic = "force-dynamic";

export default async function NewDirectorCaPage({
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
        <h1 className="page-title">新增 Director C/A</h1>
        <p className="page-lead" style={{ marginBottom: "1.1rem" }}>
          董事往來結算：科目固定為 3001-0001 Director C/A - A。上傳單據並核對欄位；已付日期留空代表未付。
        </p>
        <ClaimComposer
          mode="director_ca"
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
