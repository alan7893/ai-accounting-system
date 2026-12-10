import { AutoExtractToggle } from "@/components/AutoExtractToggle";
import { NaturesManager } from "@/components/NaturesManager";
import { getAutoExtract, listCompanies, listNatures } from "@/lib/db";

export const dynamic = "force-dynamic";

export default function SettingsPage() {
  const natures = listNatures();
  const companies = listCompanies();
  return (
    <main className="app-shell stack">
      <AutoExtractToggle initial={getAutoExtract()} />
      <NaturesManager initialNatures={natures} companies={companies} />
    </main>
  );
}
