import { ClaimsBrowser } from "@/components/ClaimsBrowser";
import { parseVoucherQueryParam } from "@/lib/boss-sheet-links";
import { countLooseFiles, listBossClaims, listCheques, listEmployeeClaims } from "@/lib/claims-db";
import { listCaReference } from "@/lib/ca-reference";
import { listCompanies, listNatures } from "@/lib/db";
import type { DocumentsTab } from "@/lib/types";

export const dynamic = "force-dynamic";

function parseTab(value: string | undefined): DocumentsTab {
  if (value === "boss" || value === "cheque" || value === "employee" || value === "director_ca" || value === "bank") {
    return value;
  }
  return "boss";
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string | string[];
    companyId?: string | string[];
    voucher?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const requestedTab = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const requestedCompany = Array.isArray(params.companyId) ? params.companyId[0] : params.companyId;
  const requestedVoucher = Array.isArray(params.voucher) ? params.voucher[0] : params.voucher;
  const companies = listCompanies();
  const natures = listNatures();
  const initialCompanyId =
    requestedCompany && companies.some((company) => String(company.id) === requestedCompany)
      ? requestedCompany
      : "";
  const initialVoucher = parseVoucherQueryParam(requestedVoucher);
  const tab = parseTab(requestedTab);

  return (
    <main className="app-shell">
      <ClaimsBrowser
        companies={companies}
        initialEmployeeClaims={listEmployeeClaims()}
        initialBossClaims={listBossClaims({ ledgerKind: "reimbursement" })}
        initialDirectorClaims={listBossClaims({ ledgerKind: "director_ca" })}
        initialBankClaims={listBossClaims({ ledgerKind: "debit_card" })}
        initialCheques={listCheques()}
        natures={natures}
        caReference={listCaReference()}
        initialTab={tab}
        initialCompanyId={initialCompanyId}
        initialVoucher={initialVoucher}
        looseCounts={Object.fromEntries(companies.map((c) => [String(c.id), countLooseFiles(c.id)]))}
      />
    </main>
  );
}