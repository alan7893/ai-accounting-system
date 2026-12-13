/**
 * Backup ledger.sqlite, then migrate entries → boss_claims / cheques.
 *
 * Usage:
 *   DATA_DIR=./data npm run migrate:claims
 *
 * Safe to re-run: rows already copied (matched by legacy_entry_id) are skipped.
 * Does not delete entries rows or uploaded files.
 */
import path from "node:path";
import { closeDb, getDb } from "../src/lib/db";
import { migrateEntriesToClaims } from "../src/lib/claims-db";
import { ensureDataDirs, getDataDir } from "../src/lib/paths";

async function main() {
  ensureDataDirs();
  // Ensure schema (including new tables) exists before migrate.
  getDb();
  const backupDir = path.join(getDataDir(), "backups");
  const report = migrateEntriesToClaims({ backupDir });
  console.log(JSON.stringify(report, null, 2));
  if (!report.verified) {
    console.error("MIGRATION_VERIFY_FAILED");
    process.exitCode = 1;
  } else {
    console.log("MIGRATION_OK");
  }
  closeDb();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
