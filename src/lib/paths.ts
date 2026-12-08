import fs from "node:fs";
import path from "node:path";

export function getDataDir(): string {
  const configured = process.env.DATA_DIR?.trim() || "data";
  if (path.isAbsolute(configured)) return configured;
  // Keep data under the project root; ignore for Turbopack tracing.
  return path.join(/* turbopackIgnore: true */ process.cwd(), configured);
}

export function getUploadsDir(): string {
  return path.join(getDataDir(), "uploads");
}

export function getDbPath(): string {
  return path.join(getDataDir(), "ledger.sqlite");
}

export function ensureDataDirs(): void {
  fs.mkdirSync(getDataDir(), { recursive: true });
  fs.mkdirSync(getUploadsDir(), { recursive: true });
}
