import { NewBossLedgerPage } from "@/components/NewBossLedgerPage";

export const dynamic = "force-dynamic";

export default function NewBossClaimPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string | string[]; fileId?: string }>;
}) {
  return <NewBossLedgerPage mode="boss" searchParams={searchParams} />;
}
