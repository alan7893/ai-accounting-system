import { NaturesManager } from "@/components/NaturesManager";
import { listNatures } from "@/lib/db";

export const dynamic = "force-dynamic";

export default function SettingsPage() {
  const natures = listNatures();
  return (
    <main className="app-shell">
      <NaturesManager initialNatures={natures} />
    </main>
  );
}
