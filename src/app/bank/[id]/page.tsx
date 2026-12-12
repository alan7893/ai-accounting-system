import { notFound } from "next/navigation";
import { BankStatementView } from "@/components/BankStatementView";
import { getBankStatement, listBankLines } from "@/lib/bank-statements";
import { listNatures } from "@/lib/db";
import { getExtractionStatus } from "@/lib/extract";

export const dynamic = "force-dynamic";

export default async function BankStatementPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const statement = Number.isInteger(id) ? getBankStatement(id) : undefined;
  if (!statement) notFound();
  return (
    <main className="app-shell">
      <BankStatementView
        initialStatement={statement}
        initialLines={listBankLines(id)}
        natures={listNatures(statement.company_id)}
        aiAvailable={getExtractionStatus().available}
      />
    </main>
  );
}
