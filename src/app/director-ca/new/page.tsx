import { NewBossLedgerPage } from "@/components/NewBossLedgerPage";

export const dynamic = "force-dynamic";

export default function NewDirectorCaPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string | string[]; fileId?: string }>;
}) {
  return <NewBossLedgerPage mode="director_ca" searchParams={searchParams} />;
}
