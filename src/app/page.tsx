import { EntriesBrowser } from "@/components/EntriesBrowser";
import { listCompanies, listEntries, listNatures } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string | string[] }>;
}) {
  const params = await searchParams;
  const requested = Array.isArray(params.source) ? params.source[0] : params.source;
  const companies = listCompanies();
  const entries = listEntries();
  const natures = listNatures();

  return (
    <main className="app-shell">
      <EntriesBrowser
        companies={companies}
        initialEntries={entries}
        natures={natures}
        initialPaymentSource={requested === "director" ? "director" : "bank"}
      />
    </main>
  );
}
