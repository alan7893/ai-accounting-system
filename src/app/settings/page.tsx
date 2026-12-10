import { NaturesManager } from "@/components/NaturesManager";
import { listCompanies, listNatures } from "@/lib/db";

export const dynamic = "force-dynamic";

export default function SettingsPage() {
  const natures = listNatures();
  const companies = listCompanies();
  return (
    <main className="app-shell">
      <NaturesManager initialNatures={natures} companies={companies} />
    </main>
  );
}
