import { EntriesBrowser } from "@/components/EntriesBrowser";
import { listCompanies, listEntries, listNatures } from "@/lib/db";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const companies = listCompanies();
  const entries = listEntries();
  const natures = listNatures().map((nature) => nature.label);

  return (
    <main className="app-shell">
      <EntriesBrowser companies={companies} initialEntries={entries} natures={natures} />
    </main>
  );
}
