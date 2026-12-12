import { ClaimComposer } from "@/components/ClaimComposer";
import { getAutoExtract, listCompanies, listNatures } from "@/lib/db";
import { getExtractionStatus } from "@/lib/extract";

export const dynamic = "force-dynamic";

export default async function NewEmployeeClaimPage({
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
        <h1 className="page-title">新增員工 claim</h1>
        <p className="page-lead" style={{ marginBottom: "1.1rem" }}>
          上傳收據或發票，填寫員工姓名與報銷日（相片拍攝日，香港時間）。已付日期留空代表未付。
        </p>
        <ClaimComposer
          autoExtract={getAutoExtract()}
          mode="employee"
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