import { BankStatementsHome } from "@/components/BankStatementsHome";
import { listBankStatements } from "@/lib/bank-statements";
import { listCompanies, listNatures } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function BankPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string | string[] }>;
}) {
  const params = await searchParams;
  const raw = Array.isArray(params.companyId) ? params.companyId[0] : params.companyId;
  const companies = listCompanies();
  const companyId = companies.some((c) => String(c.id) === raw) ? String(raw) : String(companies[0]?.id ?? "");
  return (
    <main className="app-shell">
      <BankStatementsHome
        companies={companies}
        natures={listNatures()}
        statements={listBankStatements()}
        initialCompanyId={companyId}
      />
    </main>
  );
}
