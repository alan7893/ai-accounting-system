import { NewBossLedgerPage } from "@/components/NewBossLedgerPage";

export const dynamic = "force-dynamic";

export default function NewBankExpensePage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string | string[]; fileId?: string }>;
}) {
  return <NewBossLedgerPage mode="bank" searchParams={searchParams} />;
}
