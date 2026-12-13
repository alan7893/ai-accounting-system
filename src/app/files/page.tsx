import { LooseFiles } from "@/components/LooseFiles";
import { listLooseFiles } from "@/lib/claims-db";
import { getCompany } from "@/lib/db";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function FilesPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string }>;
}) {
  const id = Number((await searchParams).companyId);
  const company = Number.isInteger(id) ? getCompany(id) : undefined;
  if (!company) notFound();
  return (
    <main className="app-shell">
      <LooseFiles company={company} initialFiles={listLooseFiles(company.id)} />
    </main>
  );
}
