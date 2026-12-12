import { AiModelSelect } from "@/components/AiModelSelect";
import { AutoExtractToggle } from "@/components/AutoExtractToggle";
import { BookkeepingGuide } from "@/components/BookkeepingGuide";
import { aiModelOptions, resolveAiConfig } from "@/lib/ai-model";
import { NaturesManager } from "@/components/NaturesManager";
import { getAiModelChoice, getAutoExtract, listCompanies, listNatures } from "@/lib/db";

export const dynamic = "force-dynamic";

export default function SettingsPage() {
  const natures = listNatures();
  const companies = listCompanies();
  const ai = resolveAiConfig(getAiModelChoice(), process.env);
  return (
    <main className="app-shell stack">
      <AutoExtractToggle initial={getAutoExtract()} />
      <AiModelSelect
        options={aiModelOptions(process.env)}
        initial={ai.ok ? ai.config.id : null}
        serverDefault={ai.ok && ai.config.id === null ? ai.config.model : null}
      />
      <NaturesManager initialNatures={natures} companies={companies} />
      <BookkeepingGuide />
    </main>
  );
}
