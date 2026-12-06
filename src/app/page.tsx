import { EntriesBrowser } from "@/components/EntriesBrowser";
import { listCompanies, listEntries } from "@/lib/db";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const companies = listCompanies();
  const entries = listEntries();

  return (
    <main className="app-shell">
      <EntriesBrowser companies={companies} initialEntries={entries} />
    </main>
  );
}
