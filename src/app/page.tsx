import { EntriesBrowser } from "@/components/EntriesBrowser";
import { listCompanies, listEntries, listNatures } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string | string[]; companyId?: string | string[] }>;
}) {
  const params = await searchParams;
  const requested = Array.isArray(params.source) ? params.source[0] : params.source;
  const requestedCompany = Array.isArray(params.companyId) ? params.companyId[0] : params.companyId;
  const companies = listCompanies();
  const entries = listEntries();
  const natures = listNatures();
  const initialCompanyId =
    requestedCompany && companies.some((company) => String(company.id) === requestedCompany)
      ? requestedCompany
      : "";

  return (
    <main className="app-shell">
      <EntriesBrowser
        companies={companies}
        initialEntries={entries}
        natures={natures}
        initialPaymentSource={requested === "director" ? "director" : "bank"}
        initialCompanyId={initialCompanyId}
      />
    </main>
  );
}
