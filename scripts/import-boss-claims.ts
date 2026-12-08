/**
 * Import historical boss claims from a local JSON/CSV manifest.
 *
 * Usage:
 *   DATA_DIR=./data npm run import:boss-claims -- --manifest ./path/to/manifest.json
 *
 * Safe to re-run: rows keyed by voucher_no are skipped when already present.
 * Backs up SQLite before writing. Does not delete rows or uploads.
 * Missing attachments leave file_path null (list shows "—").
 */
import path from "node:path";
import { closeDb, getDb } from "../src/lib/db";
import { importBossClaimsFromManifest } from "../src/lib/import-boss-claims";
import { ensureDataDirs, getDataDir } from "../src/lib/paths";

function readArg(flag: string): string | null {
  const index = process.argv.indexOf(flag);
  if (index < 0) return null;
  return process.argv[index + 1] ?? null;
}

async function main() {
  const manifest = readArg("--manifest") || readArg("-m");
  if (!manifest) {
    console.error("Usage: npm run import:boss-claims -- --manifest <file.json|file.csv>");
    process.exit(1);
  }

  ensureDataDirs();
  getDb();
  const backupDir = path.join(getDataDir(), "backups");
  const report = importBossClaimsFromManifest({
    manifestPath: path.resolve(manifest),
    backupDir,
  });

  console.log(JSON.stringify(report, null, 2));
  console.log(
    `SUMMARY inserted=${report.inserted} skipped=${report.skipped} missing_photos=${report.missingPhotos} inserted_amount=${report.insertedAmount} skipped_amount=${report.skippedAmount}`,
  );
  closeDb();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
