import { CompaniesManager } from "@/components/CompaniesManager";
import { listCompanies, listNatures } from "@/lib/db";

export const dynamic = "force-dynamic";

export default function CompaniesPage() {
  const companies = listCompanies();
  return (
    <main className="app-shell">
      <CompaniesManager initialCompanies={companies} natures={listNatures()} />
    </main>
  );
}
