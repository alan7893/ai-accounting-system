import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  consumeLooseFile,
  countLooseFiles,
  createBossClaim,
  deleteBossClaim,
  getBossClaim,
  linkExtraFile,
  listBossClaims,
  listLooseFiles,
} from "@/lib/claims-db";
import { closeDb, createCompany, getDb } from "@/lib/db";

describe("extra and loose files", () => {
  let dataDir: string;
  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "files-"));
    process.env.DATA_DIR = dataDir;
    closeDb();
    getDb();
  });
  afterEach(() => {
    closeDb();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  function addFile(companyId: number, name: string) {
    const r = getDb()
      .prepare(`INSERT INTO claim_files (company_id, file_path, file_name, mime_type) VALUES (?, ?, ?, 'application/pdf')`)
      .run(companyId, name, name);
    return Number(r.lastInsertRowid);
  }

  it("links a loose file by voucher label, shows it on the claim, frees it on delete", () => {
    const sa = createCompany({ name: "SA", voucher_prefix: "SA" });
    const claim = createBossClaim({ boss_name: "A", company_id: sa.id, amount: 5 });
    const id = addFile(sa.id, "scan.pdf");
    assert.equal(countLooseFiles(sa.id), 1);
    linkExtraFile(id, "SA-0001");
    assert.equal(countLooseFiles(sa.id), 0);
    assert.equal(getBossClaim(claim.id)!.extra_files![0].file_path, "scan.pdf");
    assert.equal(listBossClaims({ companyId: sa.id })[0].extra_files!.length, 1);
    assert.throws(() => linkExtraFile(id, "SA-0099"), /沒有這張憑證/);
    deleteBossClaim(claim.id);
    assert.equal(listLooseFiles(sa.id).length, 1);
  });

  it("drops the loose row once its file becomes a claim's main file", () => {
    const sa = createCompany({ name: "SA", voucher_prefix: "SA" });
    const id = addFile(sa.id, "x.pdf");
    consumeLooseFile(id, "other.pdf");
    assert.equal(countLooseFiles(sa.id), 1);
    consumeLooseFile(id, "x.pdf");
    assert.equal(countLooseFiles(sa.id), 0);
  });
});
