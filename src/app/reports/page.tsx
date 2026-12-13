import { ReportsView } from "@/components/ReportsView";
import { hongKongToday } from "@/lib/claims-db";
import { listCompanies } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string | string[]; companyId?: string | string[] }>;
}) {
  const params = await searchParams;
  const monthParam = Array.isArray(params.month) ? params.month[0] : params.month;
  const companyParam = Array.isArray(params.companyId) ? params.companyId[0] : params.companyId;
  const companies = listCompanies();
  const today = hongKongToday();
  const initialMonth = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : today.slice(0, 7);
  const initialCompanyId =
    companyParam && companies.some((company) => String(company.id) === companyParam)
      ? companyParam
      : "";

  return (
    <main className="app-shell">
      <ReportsView
        companies={companies}
        initialMonth={initialMonth}
        initialCompanyId={initialCompanyId}
      />
    </main>
  );
}