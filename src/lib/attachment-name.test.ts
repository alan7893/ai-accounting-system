import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  attachmentExtension,
  buildAttachmentFileName,
  sanitizeFileStem,
  uniqueAttachmentFileName,
} from "./attachment-name";

test("an invoice number becomes the file name and keeps the original extension", () => {
  assert.equal(
    buildAttachmentFileName({
      invoiceNumber: "T3002",
      entryId: 15,
      extension: ".jpg",
    }),
    "T3002.jpg",
  );
  assert.equal(
    buildAttachmentFileName({
      invoiceNumber: "T3002",
      entryId: 15,
      extension: ".JPEG",
    }),
    "T3002.jpeg",
  );
  assert.equal(
    buildAttachmentFileName({
      invoiceNumber: "T3002",
      entryId: 15,
      extension: ".PDF",
    }),
    "T3002.pdf",
  );
  assert.equal(attachmentExtension({ filePath: "image.PNG", fileName: "photo.jpg" }), ".png");
});

test("invoice numbers are sanitized into a single safe path segment", () => {
  const named = buildAttachmentFileName({
    invoiceNumber: "  INV/2026:01*?\"<>|  ",
    entryId: 4,
    extension: ".jpg",
  });
  assert.equal(named.includes("/"), false);
  assert.equal(named.includes("\\"), false);
  assert.equal(named.includes(".."), false);
  assert.equal(path.basename(named), named);
  assert.match(named, /^INV-2026-01.*\.jpg$/);

  assert.equal(sanitizeFileStem("../T3002"), "T3002");
  assert.equal(sanitizeFileStem(".."), "");
  assert.equal(sanitizeFileStem("   "), "");
  assert.equal(
    buildAttachmentFileName({
      invoiceNumber: "T 3002",
      entryId: 4,
      extension: ".jpg",
    }),
    "T_3002.jpg",
  );
  assert.equal(
    buildAttachmentFileName({
      invoiceNumber: "發票T3002",
      entryId: 4,
      extension: ".jpg",
    }),
    "發票T3002.jpg",
  );
});

test("a missing invoice number falls back to document date, vendor, and entry id", () => {
  assert.equal(
    buildAttachmentFileName({
      invoiceNumber: "   ",
      documentDate: "2026-11-12",
      vendorName: "洗車寶寶有限公司",
      entryId: 15,
      extension: ".jpg",
    }),
    "2026-11-12_洗車寶寶有限公司_15.jpg",
  );
  assert.equal(
    buildAttachmentFileName({
      invoiceNumber: "///",
      documentDate: null,
      vendorName: "   ",
      entryId: 15,
      extension: ".png",
    }),
    "15.png",
  );
  assert.equal(
    buildAttachmentFileName({
      documentDate: "2026-11-12",
      vendorName: null,
      entryId: 8,
      extension: attachmentExtension({ mimeType: "image/jpeg" }),
    }),
    "2026-11-12_8.jpg",
  );
});

test("collisions keep the current file and otherwise disambiguate with the entry id", () => {
  assert.equal(
    uniqueAttachmentFileName({
      desired: "T3002.jpg",
      taken: ["T3002.jpg", "other.jpg"],
      current: "image.jpg",
      entryId: 15,
    }),
    "T3002-15.jpg",
  );
  assert.equal(
    uniqueAttachmentFileName({
      desired: "T3002.jpg",
      taken: ["T3002.jpg"],
      current: "T3002.jpg",
      entryId: 15,
    }),
    "T3002.jpg",
  );
  assert.equal(
    uniqueAttachmentFileName({
      desired: "T3002.jpg",
      taken: ["T3002.jpg", "T3002-15.jpg"],
      current: "image.jpg",
      entryId: 15,
    }),
    "T3002-15-2.jpg",
  );
});

test("a staged rename writes the invoice number and does not overwrite a taken file", async () => {
  const { rollbackStagedAttachment, stageAttachmentRename } = await import("./storage");
  const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "attach-"));
  const existing = path.join(uploadsDir, "T3002.jpg");
  const source = path.join(uploadsDir, "image.jpg");
  fs.writeFileSync(existing, "kept");
  fs.writeFileSync(source, "receipt-bytes");

  const staged = stageAttachmentRename({
    entryId: 15,
    invoiceNumber: "T3002",
    filePath: "image.jpg",
    fileName: "image.jpg",
    mimeType: "image/jpeg",
    uploadsDir,
  });

  assert.ok(staged);
  assert.equal(staged.filePath, "T3002-15.jpg");
  assert.equal(staged.fileName, "T3002-15.jpg");
  assert.equal(staged.copied, true);
  assert.equal(fs.readFileSync(existing, "utf8"), "kept");
  assert.equal(fs.readFileSync(path.join(uploadsDir, "T3002-15.jpg"), "utf8"), "receipt-bytes");
  assert.equal(fs.readFileSync(source, "utf8"), "receipt-bytes");

  rollbackStagedAttachment(staged, uploadsDir);
  assert.equal(fs.existsSync(path.join(uploadsDir, "T3002-15.jpg")), false);
  assert.equal(fs.existsSync(source), true);
});

test("creating and updating an entry renames the stored file with the invoice number", async () => {
  const { closeDb, createCompany, createEntry, updateEntry } = await import("./db");
  const { getUploadsDir } = await import("./paths");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-attach-"));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  closeDb();

  try {
    const company = createCompany({ name: "附件公司" });
    const uploads = getUploadsDir();
    fs.writeFileSync(path.join(uploads, "image.jpg"), "first");
    const created = createEntry({
      company_id: company.id,
      amount: 430,
      currency: "HKD",
      document_date: "2026-11-12",
      invoice_number: "T3002",
      vendor_name: "洗車寶寶有限公司",
      file_path: "image.jpg",
      file_name: "image.jpg",
      mime_type: "image/jpeg",
    });
    assert.equal(created.file_path, "T3002.jpg");
    assert.equal(created.file_name, "T3002.jpg");
    assert.equal(fs.existsSync(path.join(uploads, "image.jpg")), false);
    assert.equal(fs.readFileSync(path.join(uploads, "T3002.jpg"), "utf8"), "first");

    const renamed = updateEntry(created.id, {
      company_id: company.id,
      amount: 430,
      currency: "HKD",
      document_date: "2026-11-12",
      invoice_number: "T3003",
      vendor_name: "洗車寶寶有限公司",
    });
    assert.equal(renamed?.file_path, "T3003.jpg");
    assert.equal(renamed?.file_name, "T3003.jpg");
    assert.equal(fs.existsSync(path.join(uploads, "T3002.jpg")), false);
    assert.equal(fs.readFileSync(path.join(uploads, "T3003.jpg"), "utf8"), "first");

    fs.writeFileSync(path.join(uploads, "second.jpg"), "second");
    const other = createEntry({
      company_id: company.id,
      amount: 10,
      currency: "HKD",
      document_date: "2026-11-12",
      invoice_number: "T3003",
      vendor_name: "另一商戶",
      file_path: "second.jpg",
      file_name: "second.jpg",
      mime_type: "image/jpeg",
    });
    assert.equal(other.file_path, `T3003-${other.id}.jpg`);
    assert.equal(fs.readFileSync(path.join(uploads, "T3003.jpg"), "utf8"), "first");
    assert.equal(fs.readFileSync(path.join(uploads, other.file_path!), "utf8"), "second");

    fs.writeFileSync(path.join(uploads, "plain.png"), "plain");
    const fallback = createEntry({
      company_id: company.id,
      amount: 10,
      currency: "HKD",
      document_date: "2026-11-12",
      invoice_number: "",
      vendor_name: "洗車寶寶有限公司",
      file_path: "plain.png",
      file_name: "plain.png",
      mime_type: "image/png",
    });
    assert.equal(fallback.file_path, `2026-11-12_洗車寶寶有限公司_${fallback.id}.png`);
    assert.equal(fallback.file_name, fallback.file_path);
    assert.equal(fs.readFileSync(path.join(uploads, fallback.file_path!), "utf8"), "plain");
  } finally {
    closeDb();
    if (previous === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
  }
});

test("opening the database renames attachments that were stored under the old name", async () => {
  const { closeDb, createCompany, createEntry, getEntry } = await import("./db");
  const { getUploadsDir } = await import("./paths");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-migrate-"));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  closeDb();

  try {
    const company = createCompany({ name: "舊檔公司" });
    const created = createEntry({
      company_id: company.id,
      amount: 20,
      currency: "HKD",
      document_date: "2026-11-12",
      invoice_number: "T3002",
      vendor_name: "商戶",
      file_path: "image.jpg",
      file_name: "image.jpg",
      mime_type: "image/jpeg",
    });
    assert.equal(created.file_path, "image.jpg");
    fs.writeFileSync(path.join(getUploadsDir(), "image.jpg"), "legacy");
    closeDb();

    const migrated = getEntry(created.id);
    assert.equal(migrated?.file_path, "T3002.jpg");
    assert.equal(migrated?.file_name, "T3002.jpg");
    assert.equal(fs.readFileSync(path.join(getUploadsDir(), "T3002.jpg"), "utf8"), "legacy");
    assert.equal(fs.existsSync(path.join(getUploadsDir(), "image.jpg")), false);

    closeDb();
    const again = getEntry(created.id);
    assert.equal(again?.file_path, "T3002.jpg");
    assert.equal(again?.file_name, "T3002.jpg");
    assert.equal(fs.readFileSync(path.join(getUploadsDir(), "T3002.jpg"), "utf8"), "legacy");
  } finally {
    closeDb();
    if (previous === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
  }
});
