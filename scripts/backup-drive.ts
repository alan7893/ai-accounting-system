/**
 * One-shot Google Drive + Sheets backfill.
 * Does not run on server boot. Run once after deploy, with the live DATA_DIR
 * and Google OAuth env vars set (service account is only a fallback):
 *
 *   npm run backup:drive
 *
 * Walks saved entries that already have an attachment, uploads or replaces
 * the Drive file, and upserts the spreadsheet row. Local files are not deleted.
 */
import { listEntries } from "../src/lib/db";
import { describeGoogleBackupConfig, syncEntryBackup } from "../src/lib/google-backup";

async function main() {
  const config = describeGoogleBackupConfig(process.env);
  if (!config.configured) {
    console.error(config.reason);
    process.exitCode = 1;
    return;
  }

  const entries = listEntries({})
    .filter((entry) => Boolean(entry.file_path?.trim()))
    .sort((left, right) => left.id - right.id);

  if (entries.length === 0) {
    console.log("google-backup: no entries with attachments.");
    return;
  }

  let synced = 0;
  let failed = 0;
  for (const entry of entries) {
    const result = await syncEntryBackup(entry, { log: () => {} });
    if (result.status === "synced") {
      synced += 1;
      const link = result.photoLink ? ` ${result.photoLink}` : "";
      console.log(`#${entry.id} synced${link}`);
    } else {
      failed += 1;
      console.error(`#${entry.id} ${result.status}: ${result.reason ?? ""}`);
    }
  }

  console.log(
    `google-backup: ${synced} synced, ${failed} failed, ${entries.length} entries with files.`,
  );
  if (failed > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "unknown error";
  const safe = /private_key|BEGIN PRIVATE|BEGIN RSA/i.test(message)
    ? "Google API request failed."
    : message;
  console.error(`Google backup failed: ${safe}`);
  process.exitCode = 1;
});
