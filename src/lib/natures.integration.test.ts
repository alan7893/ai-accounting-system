import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { closeDb, createCompany, createEntry, createNature, deleteNature, getEntry, listNatures, renameNature } from "./db";

describe("nature list", { concurrency: 1 }, () => {
  test("creates, lists, renames in use, and blocks delete while entries keep the label", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "natures-"));
    const previous = process.env.DATA_DIR;
    process.env.DATA_DIR = dir;
    closeDb();
    try {
      const first = createNature({ account_code: "9000-0001", label: "  交通 " });
      assert.equal(first.ok, true);
      if (!first.ok) return;
      assert.equal(first.nature.account_code, "9000-0001");
      assert.equal(first.nature.label, "交通");

      const second = createNature({ account_code: "9000-0002", label: "餐飲" });
      assert.equal(second.ok, true);

      const duplicate = createNature({ account_code: "9000-0003", label: "交通" });
      assert.equal(duplicate.ok, false);
      const duplicateCode = createNature({ account_code: "9000-0001", label: "其他" });
      assert.equal(duplicateCode.ok, false);
      const blank = createNature({ account_code: "9000-0004", label: "   " });
      assert.equal(blank.ok, false);

      assert.equal(listNatures().some((nature) => nature.label === "交通"), true);
      assert.equal(listNatures().some((nature) => nature.label === "餐飲"), true);
      assert.equal(listNatures().some((nature) => nature.account_code === "6000-0011"), true);

      const company = createCompany({ name: "性質公司" });
      const entry = createEntry({
        company_id: company.id,
        amount: 40,
        currency: "HKD",
        nature: "交通",
      });
      assert.equal(listNatures().some((nature) => nature.label === "臨時"), false);

      const blocked = deleteNature(first.nature.id);
      assert.equal(blocked.ok, false);
      if (!blocked.ok) assert.match(blocked.reason, /無法刪除/);
      assert.equal(getEntry(entry.id)?.nature, "交通");
      assert.equal(listNatures().some((nature) => nature.label === "交通"), true);

      const renamed = renameNature(first.nature.id, "車費");
      assert.equal(renamed.ok, true);
      if (!renamed.ok) return;
      assert.equal(renamed.nature.label, "車費");
      assert.equal(getEntry(entry.id)?.nature, "車費");

      const removed = deleteNature(second.ok ? second.nature.id : -1);
      assert.equal(removed.ok, true);
      assert.equal(listNatures().some((nature) => nature.label === "餐飲"), false);
      assert.equal(listNatures().some((nature) => nature.label === "車費"), true);
      assert.equal(listNatures().some((nature) => nature.account_code === "6000-0001"), true);

      const stray = createEntry({
        company_id: company.id,
        amount: 8,
        currency: "HKD",
        nature: "未入清單",
      });
      assert.equal(stray.nature, "未入清單");
      assert.equal(listNatures().some((nature) => nature.label === "未入清單"), false);
    } finally {
      closeDb();
      process.env.DATA_DIR = previous;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
