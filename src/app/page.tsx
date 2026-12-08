import { ClaimsBrowser } from "@/components/ClaimsBrowser";
import { listBossClaims, listCheques, listEmployeeClaims } from "@/lib/claims-db";
import { listCompanies, listNatures } from "@/lib/db";
import type { ClaimKind } from "@/lib/types";

export const dynamic = "force-dynamic";

function parseTab(value: string | undefined): ClaimKind {
  if (value === "boss" || value === "cheque" || value === "employee") return value;
  return "employee";
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[]; companyId?: string | string[] }>;
}) {
  const params = await searchParams;
  const requestedTab = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const requestedCompany = Array.isArray(params.companyId) ? params.companyId[0] : params.companyId;
  const companies = listCompanies();
  const natures = listNatures();
  const initialCompanyId =
    requestedCompany && companies.some((company) => String(company.id) === requestedCompany)
      ? requestedCompany
      : "";

  return (
    <main className="app-shell">
      <ClaimsBrowser
        companies={companies}
        initialEmployeeClaims={listEmployeeClaims()}
        initialBossClaims={listBossClaims()}
        initialCheques={listCheques()}
        natures={natures}
        initialTab={parseTab(requestedTab)}
        initialCompanyId={initialCompanyId}
      />
    </main>
  );
}