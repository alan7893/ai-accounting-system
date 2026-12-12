/**
 * Re-apply the checked Alan claim voucher_no → sheet_row map onto boss_claims.
 *
 * Usage: npm run map:boss-sheet-rows
 */
import { applyAlanClaimSheetRows } from "@/lib/claims-db";
import { closeDb, getDb } from "@/lib/db";

getDb();
const report = applyAlanClaimSheetRows();
console.log(
  `Alan claim sheet rows: mapped ${report.mapped} vouchers; updated ${report.updated} claim row(s).`,
);
closeDb();
