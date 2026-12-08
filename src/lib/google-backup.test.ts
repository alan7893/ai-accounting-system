import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { buildAttachmentFileName } from "./attachment-name";
import {
  SHEET_HEADERS,
  describeGoogleBackupConfig,
  enqueueEntryBackup,
  entryToSheetCells,
  syncEntryBackup,
  valuesForHeaders,
  type DrivePort,
  type SheetsPort,
} from "./google-backup";
import type { Entry } from "./types";

const UPDATED_AT = "2026-12-08T10:49:00+08:00";

function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    id: 42,
    company_id: 3,
    company_name: "星巴克咖啡（香港）",
    amount: 88.5,
    currency: "HKD",
    document_date: "2026-03-01",
    claim_day: "2026-03-02",
    nature: "Transportation",
    payment_source: "director",
    counter_account_code: "3001-0001",
    counter_account_name: "Director C/A - A",
    reimbursement_date: "2026-03-04",
    claim_status: "claimed",
    claimed_at: "2026-03-04T10:00:00+08:00",
    invoice_number: "T3002",
    vendor_name: "洗車寶寶",
    description: "車資",
    file_path: "T3002.jpg",
    file_name: "T3002.jpg",
    mime_type: "image/jpeg",
    extraction_status: "manual",
    created_at: "2026-03-02 01:00:00",
    updated_at: "2026-03-04 02:00:00",
    ...overrides,
  };
}

test("entryToSheetCells maps an entry onto the backup headers", () => {
  const cells = entryToSheetCells(entry(), {
    photoLink: "https://drive.google.com/file/d/abc/view",
    updatedAt: UPDATED_AT,
  });

  assert.deepEqual(Object.keys(cells), [...SHEET_HEADERS]);
  assert.equal(cells["單據ID"], "42");
  assert.equal(cells["發票日期"], "2026-03-01");
  assert.equal(cells["發票號碼"], "T3002");
  assert.equal(cells["金額"], "88.5");
  assert.equal(cells["貨幣"], "HKD");
  assert.equal(cells["性質"], "Transportation");
  assert.equal(cells["商戶"], "洗車寶寶");
  assert.equal(cells["公司"], "星巴克咖啡（香港）");
  assert.equal(cells["報銷日"], "2026-03-02");
  assert.equal(cells["已報銷日期"], "2026-03-04");
  assert.equal(cells["支付"], "董事墊支");
  assert.equal(cells["支付帳戶"], "3001-0001 Director C/A - A");
  assert.equal(cells["說明"], "車資");
  assert.equal(cells["相片連結"], "https://drive.google.com/file/d/abc/view");
  assert.equal(cells["更新時間"], UPDATED_AT);
  assert.notEqual(cells["更新時間"], entry().updated_at);
});

test("entryToSheetCells leaves unknown fields empty and labels bank payment", () => {
  const cells = entryToSheetCells(
    entry({
      company_name: undefined,
      document_date: null,
      claim_day: null,
      nature: null,
      payment_source: "bank",
      counter_account_code: "2000-0001",
      counter_account_name: "BOC Bank Account",
      reimbursement_date: null,
      invoice_number: null,
      vendor_name: "  ",
      description: null,
      amount: 0,
    }),
    { photoLink: "  ", updatedAt: UPDATED_AT },
  );

  assert.equal(cells["支付"], "銀行支付");
  assert.equal(cells["支付帳戶"], "2000-0001 BOC Bank Account");
  assert.equal(cells["金額"], "0");
  assert.equal(cells["公司"], "");
  assert.equal(cells["發票日期"], "");
  assert.equal(cells["發票號碼"], "");
  assert.equal(cells["性質"], "");
  assert.equal(cells["商戶"], "");
  assert.equal(cells["報銷日"], "");
  assert.equal(cells["已報銷日期"], "");
  assert.equal(cells["說明"], "");
  assert.equal(cells["相片連結"], "");
});

test("valuesForHeaders keeps columns outside the backup mapping", () => {
  const aligned = valuesForHeaders(
    ["備註", "單據ID", "金額"],
    { 單據ID: "7", 金額: "10" },
    ["keep-me", "1", "1"],
  );
  assert.equal(aligned.ok, true);
  if (!aligned.ok) return;
  assert.deepEqual(aligned.values, ["keep-me", "7", "10"]);

  const missing = valuesForHeaders(["金額"], { 單據ID: "7", 金額: "10" });
  assert.equal(missing.ok, false);
  if (missing.ok) return;
  assert.match(missing.reason, /單據ID/);
});

test("describeGoogleBackupConfig skips when no credentials are configured", () => {
  const result = describeGoogleBackupConfig({});
  assert.equal(result.configured, false);
  if (result.configured) return;
  assert.match(result.reason, /GOOGLE_OAUTH_CLIENT_ID/);
  assert.match(result.reason, /GOOGLE_OAUTH_CLIENT_SECRET/);
  assert.match(result.reason, /GOOGLE_OAUTH_REFRESH_TOKEN/);
  assert.match(result.reason, /GOOGLE_OAUTH_TOKEN_FILE/);
  assert.match(result.reason, /GOOGLE_SERVICE_ACCOUNT_JSON/);
  assert.match(result.reason, /GOOGLE_SERVICE_ACCOUNT_FILE/);
  assert.match(result.reason, /GOOGLE_APPLICATION_CREDENTIALS/);
  assert.match(result.reason, /skipped/i);
});

test("describeGoogleBackupConfig prefers OAuth env over a service account", () => {
  const result = describeGoogleBackupConfig({
    GOOGLE_OAUTH_CLIENT_ID: " env-client ",
    GOOGLE_OAUTH_CLIENT_SECRET: " env-secret ",
    GOOGLE_OAUTH_REFRESH_TOKEN: " env-refresh ",
    GOOGLE_OAUTH_TOKEN_FILE: path.join(os.tmpdir(), "missing-oauth-token.json"),
    GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: "sa-should-not-win@example.com",
      private_key: "test-only",
    }),
    GOOGLE_DRIVE_FOLDER_ID: " folder-from-env ",
    GOOGLE_SHEETS_BACKUP_ID: " sheet-from-env ",
    GOOGLE_SHEETS_TAB: " 備份 ",
  });

  assert.equal(result.configured, true);
  if (!result.configured) return;
  assert.equal(result.mode, "oauth");
  if (result.mode !== "oauth") return;
  assert.equal(result.oauth.client_id, "env-client");
  assert.equal(result.oauth.client_secret, "env-secret");
  assert.equal(result.oauth.refresh_token, "env-refresh");
  assert.equal(result.oauth.access_token, undefined);
  assert.equal(result.folderId, "folder-from-env");
  assert.equal(result.spreadsheetId, "sheet-from-env");
  assert.equal(result.sheetTab, "備份");
  assert.equal(JSON.stringify(result).includes("sa-should-not-win"), false);
});

test("describeGoogleBackupConfig reads an OAuth token file and lets env fields override it", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "goauth-"));
  const file = path.join(dir, "tokens.json");
  fs.writeFileSync(
    file,
    JSON.stringify({
      client_id: "file-client",
      client_secret: "file-secret",
      refresh_token: "file-refresh",
      access_token: "file-access",
      expiry: "2026-12-08T03:00:00.000Z",
    }),
  );

  const fromFile = describeGoogleBackupConfig({ GOOGLE_OAUTH_TOKEN_FILE: file });
  assert.equal(fromFile.configured, true);
  if (!fromFile.configured || fromFile.mode !== "oauth") return;
  assert.equal(fromFile.oauth.client_id, "file-client");
  assert.equal(fromFile.oauth.client_secret, "file-secret");
  assert.equal(fromFile.oauth.refresh_token, "file-refresh");
  assert.equal(fromFile.oauth.access_token, "file-access");
  assert.equal(fromFile.oauth.expiry_date, Date.parse("2026-12-08T03:00:00.000Z"));
  assert.equal(fromFile.folderId, "19huwvs5NaNCGRVrPbgCVvUde59V93snt");
  assert.equal(fromFile.spreadsheetId, "1R1VXKUEcX4MXNL5ZXAMg2SwU1Lpdj-X0LPk2oa0WlLQ");

  const numeric = path.join(dir, "numeric.json");
  fs.writeFileSync(
    numeric,
    JSON.stringify({
      client_id: "num-client",
      client_secret: "num-secret",
      refresh_token: "num-refresh",
      expiry_date: 1733616000000,
    }),
  );
  const fromNumeric = describeGoogleBackupConfig({ GOOGLE_OAUTH_TOKEN_FILE: numeric });
  assert.equal(fromNumeric.configured, true);
  if (!fromNumeric.configured || fromNumeric.mode !== "oauth") return;
  assert.equal(fromNumeric.oauth.expiry_date, 1733616000000);
  assert.equal(fromNumeric.oauth.access_token, undefined);

  const overridden = describeGoogleBackupConfig({
    GOOGLE_OAUTH_TOKEN_FILE: file,
    GOOGLE_OAUTH_CLIENT_ID: "override-client",
    GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: "sa-should-not-win@example.com",
      private_key: "test-only",
    }),
  });
  assert.equal(overridden.configured, true);
  if (!overridden.configured || overridden.mode !== "oauth") return;
  assert.equal(overridden.oauth.client_id, "override-client");
  assert.equal(overridden.oauth.client_secret, "file-secret");
  assert.equal(overridden.oauth.refresh_token, "file-refresh");
  assert.equal(overridden.oauth.access_token, "file-access");
});

test("describeGoogleBackupConfig does not fall back to a service account when OAuth is incomplete", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "goauth-bad-"));
  const secret = "do-not-echo-oauth-secret";
  const serviceAccount = JSON.stringify({
    client_email: "fallback@example.com",
    private_key: "test-only",
  });

  const partial = describeGoogleBackupConfig({
    GOOGLE_OAUTH_CLIENT_ID: "only-id",
    GOOGLE_OAUTH_CLIENT_SECRET: ` ${secret} `,
    GOOGLE_SERVICE_ACCOUNT_JSON: serviceAccount,
  });
  assert.equal(partial.configured, false);
  if (!partial.configured) {
    assert.match(partial.reason, /GOOGLE_OAUTH_REFRESH_TOKEN|refresh_token/);
    assert.equal(partial.reason.includes(secret), false);
    assert.equal(partial.reason.includes("only-id"), false);
    assert.equal(partial.reason.includes("fallback@example.com"), false);
  }

  const missingFile = describeGoogleBackupConfig({
    GOOGLE_OAUTH_TOKEN_FILE: path.join(dir, "missing.json"),
    GOOGLE_SERVICE_ACCOUNT_JSON: serviceAccount,
  });
  assert.equal(missingFile.configured, false);
  if (!missingFile.configured) {
    assert.match(missingFile.reason, /could not read/i);
    assert.equal(missingFile.reason.includes("fallback@example.com"), false);
  }

  const invalidFile = path.join(dir, "bad.json");
  fs.writeFileSync(invalidFile, `{ not json ${secret}`);
  const invalid = describeGoogleBackupConfig({
    GOOGLE_OAUTH_TOKEN_FILE: invalidFile,
    GOOGLE_SERVICE_ACCOUNT_JSON: serviceAccount,
  });
  assert.equal(invalid.configured, false);
  if (!invalid.configured) {
    assert.match(invalid.reason, /not valid JSON/i);
    assert.equal(invalid.reason.includes(secret), false);
    assert.equal(invalid.reason.includes("{"), false);
  }

  const incompleteFile = path.join(dir, "incomplete.json");
  fs.writeFileSync(
    incompleteFile,
    JSON.stringify({ client_id: "file-client", client_secret: secret }),
  );
  const incomplete = describeGoogleBackupConfig({
    GOOGLE_OAUTH_TOKEN_FILE: incompleteFile,
    GOOGLE_SERVICE_ACCOUNT_JSON: serviceAccount,
  });
  assert.equal(incomplete.configured, false);
  if (!incomplete.configured) {
    assert.match(incomplete.reason, /refresh_token/);
    assert.equal(incomplete.reason.includes(secret), false);
  }

  const blankOAuthStillUsesServiceAccount = describeGoogleBackupConfig({
    GOOGLE_OAUTH_CLIENT_ID: " ",
    GOOGLE_OAUTH_CLIENT_SECRET: "",
    GOOGLE_OAUTH_REFRESH_TOKEN: "  ",
    GOOGLE_OAUTH_TOKEN_FILE: " ",
    GOOGLE_SERVICE_ACCOUNT_JSON: serviceAccount,
  });
  assert.equal(blankOAuthStillUsesServiceAccount.configured, true);
  if (!blankOAuthStillUsesServiceAccount.configured) return;
  assert.equal(blankOAuthStillUsesServiceAccount.mode, "service_account");
});

test("describeGoogleBackupConfig skips invalid JSON without echoing the value", () => {
  const secretLooking = '{"client_email":"x@example.com","private_key":"do-not-echo-this"}';
  const invalid = describeGoogleBackupConfig({
    GOOGLE_SERVICE_ACCOUNT_JSON: "{",
  });
  assert.equal(invalid.configured, false);
  if (!invalid.configured) {
    assert.match(invalid.reason, /GOOGLE_SERVICE_ACCOUNT_JSON/);
    assert.equal(invalid.reason.includes("{"), false);
  }

  const incomplete = describeGoogleBackupConfig({
    GOOGLE_SERVICE_ACCOUNT_JSON: secretLooking.replace("private_key", "nope"),
  });
  assert.equal(incomplete.configured, false);
  if (!incomplete.configured) {
    assert.match(incomplete.reason, /client_email|private_key/);
    assert.equal(incomplete.reason.includes("do-not-echo-this"), false);
    assert.equal(incomplete.reason.includes("x@example.com"), false);
  }
});

test("describeGoogleBackupConfig uses the fixed folder and spreadsheet ids by default", () => {
  const result = describeGoogleBackupConfig({
    GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: "backup-test@example.com",
      private_key: "test-only",
    }),
  });
  assert.equal(result.configured, true);
  if (!result.configured) return;
  assert.equal(result.mode, "service_account");
  if (result.mode !== "service_account") return;
  assert.equal(result.folderId, "19huwvs5NaNCGRVrPbgCVvUde59V93snt");
  assert.equal(result.spreadsheetId, "1R1VXKUEcX4MXNL5ZXAMg2SwU1Lpdj-X0LPk2oa0WlLQ");
  assert.equal(result.sheetTab, null);
  assert.equal(result.credentials.client_email, "backup-test@example.com");
});

test("syncEntryBackup skips and does not touch Drive or Sheets when unconfigured", async () => {
  let driveCalls = 0;
  let sheetCalls = 0;
  const logs: string[] = [];
  const drive: DrivePort = {
    async findByEntryId() {
      driveCalls += 1;
      return null;
    },
    async create() {
      driveCalls += 1;
      return { id: "should-not-run" };
    },
    async update() {
      driveCalls += 1;
      return { id: "should-not-run" };
    },
  };
  const sheets: SheetsPort = {
    async load() {
      sheetCalls += 1;
      return { headers: [...SHEET_HEADERS], rows: [] };
    },
    async writeRow() {
      sheetCalls += 1;
    },
    async appendRow() {
      sheetCalls += 1;
    },
  };

  const result = await syncEntryBackup(entry(), {
    env: {},
    drive,
    sheets,
    log: (message) => logs.push(message),
  });

  assert.equal(result.status, "skipped");
  assert.match(result.reason ?? "", /credentials/i);
  assert.equal(driveCalls, 0);
  assert.equal(sheetCalls, 0);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /skipped/i);
});

test("syncEntryBackup appends a row and uploads using the final local file name", async () => {
  const fileName = buildAttachmentFileName({
    invoiceNumber: "T3002",
    entryId: 42,
    extension: ".jpg",
  });
  const created: { name?: string; entryId?: number }[] = [];
  const sheets = memorySheets([]);
  const remembered: { id: number; fileId: string }[] = [];

  const result = await syncEntryBackup(entry({ file_name: fileName, file_path: fileName }), {
    config: configured(),
    now: new Date("2026-12-08T02:49:00Z"),
    readLocalFile: () => ({
      fileName,
      mimeType: "image/jpeg",
      body: Buffer.from("image"),
    }),
    recallDriveFileId: () => null,
    rememberDriveFileId: (id, fileId) => remembered.push({ id, fileId }),
    drive: {
      async findByEntryId() {
        return null;
      },
      async create(input) {
        created.push({ name: input.name, entryId: input.entryId });
        return {
          id: "drv-1",
          webViewLink: "https://drive.google.com/file/d/drv-1/view",
          webContentLink: "https://drive.google.com/uc?id=drv-1",
        };
      },
      async update() {
        throw new Error("update should not run when there is no Drive file yet");
      },
    },
    sheets,
    log: () => {},
  });

  assert.equal(result.status, "synced");
  assert.equal(result.photoLink, "https://drive.google.com/file/d/drv-1/view");
  assert.deepEqual(created, [{ name: "T3002.jpg", entryId: 42 }]);
  assert.deepEqual(remembered, [{ id: 42, fileId: "drv-1" }]);
  assert.equal(sheets.rows.length, 1);
  assert.equal(sheets.rows[0][0], "42");
  assert.equal(sheets.rows[0][SHEET_HEADERS.indexOf("相片連結")], result.photoLink);
  assert.equal(sheets.rows[0][SHEET_HEADERS.indexOf("更新時間")], "2026-12-08T10:49:00+08:00");
  assert.equal(sheets.rows[0][SHEET_HEADERS.indexOf("支付")], "董事墊支");
});

test("describeGoogleBackupConfig reads a service account file and keeps blank ids on the defaults", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gbackup-"));
  const file = path.join(dir, "sa.json");
  fs.writeFileSync(
    file,
    JSON.stringify({
      client_email: "file-test@example.com",
      private_key: "test-only",
    }),
  );

  const fromFile = describeGoogleBackupConfig({ GOOGLE_SERVICE_ACCOUNT_FILE: file });
  assert.equal(fromFile.configured, true);
  if (fromFile.configured && fromFile.mode === "service_account") {
    assert.equal(fromFile.credentials.client_email, "file-test@example.com");
    assert.equal(fromFile.folderId, "19huwvs5NaNCGRVrPbgCVvUde59V93snt");
  } else {
    assert.fail("expected a service account config");
  }

  const fromDefaultPath = describeGoogleBackupConfig({ GOOGLE_APPLICATION_CREDENTIALS: file });
  assert.equal(fromDefaultPath.configured, true);

  const jsonWins = describeGoogleBackupConfig({
    GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: "json-test@example.com",
      private_key: "test-only",
    }),
    GOOGLE_SERVICE_ACCOUNT_FILE: path.join(dir, "missing.json"),
  });
  assert.equal(jsonWins.configured, true);
  if (jsonWins.configured && jsonWins.mode === "service_account") {
    assert.equal(jsonWins.credentials.client_email, "json-test@example.com");
  } else {
    assert.fail("expected a service account config");
  }

  const missing = describeGoogleBackupConfig({
    GOOGLE_SERVICE_ACCOUNT_FILE: path.join(dir, "missing.json"),
  });
  assert.equal(missing.configured, false);
  if (!missing.configured) {
    assert.match(missing.reason, /could not read/i);
    assert.equal(missing.reason.includes("private_key"), false);
  }

  const blanks = describeGoogleBackupConfig({
    GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: "blank-test@example.com",
      private_key: "test-only",
    }),
    GOOGLE_DRIVE_FOLDER_ID: "  ",
    GOOGLE_SHEETS_BACKUP_ID: "",
    GOOGLE_SHEETS_TAB: "  ",
  });
  assert.equal(blanks.configured, true);
  if (!blanks.configured) return;
  assert.equal(blanks.folderId, "19huwvs5NaNCGRVrPbgCVvUde59V93snt");
  assert.equal(blanks.spreadsheetId, "1R1VXKUEcX4MXNL5ZXAMg2SwU1Lpdj-X0LPk2oa0WlLQ");
  assert.equal(blanks.sheetTab, null);
});

test("syncEntryBackup updates the existing 單據ID row and replaces the Drive file", async () => {
  const sheets = memorySheets([
    rowFor({ 單據ID: "42", 金額: "1", 相片連結: "https://old.example/file" }),
    rowFor({ 單據ID: "7", 金額: "9" }),
  ]);
  const updates: { fileId: string; name: string }[] = [];
  let creates = 0;

  const result = await syncEntryBackup(
    entry({ amount: 120, file_name: "T3002-42.jpg", file_path: "T3002-42.jpg" }),
    {
      config: configured(),
      now: new Date("2026-12-08T02:49:00Z"),
      readLocalFile: () => ({
        fileName: "T3002-42.jpg",
        mimeType: "image/jpeg",
        body: Buffer.from("renamed"),
      }),
      recallDriveFileId: () => "drv-old",
      rememberDriveFileId: () => {},
      drive: {
        async findByEntryId() {
          return null;
        },
        async create() {
          creates += 1;
          return { id: "new" };
        },
        async update(input) {
          updates.push({ fileId: input.fileId, name: input.name });
          return {
            id: input.fileId,
            webContentLink: "https://drive.google.com/uc?id=drv-old",
          };
        },
      },
      sheets,
      log: () => {},
    },
  );

  assert.equal(result.status, "synced");
  assert.equal(result.photoLink, "https://drive.google.com/uc?id=drv-old");
  assert.equal(creates, 0);
  assert.deepEqual(updates, [{ fileId: "drv-old", name: "T3002-42.jpg" }]);
  assert.equal(sheets.rows.length, 2);
  assert.equal(sheets.rows[0][SHEET_HEADERS.indexOf("金額")], "120");
  assert.equal(sheets.rows[0][SHEET_HEADERS.indexOf("相片連結")], result.photoLink);
  assert.equal(sheets.rows[1][0], "7");
  assert.equal(sheets.rows[1][SHEET_HEADERS.indexOf("金額")], "9");
});

test("syncEntryBackup creates a Drive file when the stored id is gone", async () => {
  let lookedUp = 0;
  const result = await syncEntryBackup(entry(), {
    config: configured(),
    now: new Date("2026-12-08T02:49:00Z"),
    readLocalFile: () => ({
      fileName: "T3002.jpg",
      mimeType: "image/jpeg",
      body: Buffer.from("image"),
    }),
    recallDriveFileId: () => "missing-id",
    rememberDriveFileId: () => {},
    drive: {
      async findByEntryId(entryId) {
        lookedUp += 1;
        assert.equal(entryId, 42);
        return null;
      },
      async update() {
        const error = new Error("File not found") as Error & { code?: number };
        error.code = 404;
        throw error;
      },
      async create() {
        return { id: "drv-new", webViewLink: "https://drive.google.com/file/d/drv-new/view" };
      },
    },
    sheets: memorySheets([]),
    log: () => {},
  });

  assert.equal(result.status, "synced");
  assert.equal(lookedUp, 1);
  assert.equal(result.photoLink, "https://drive.google.com/file/d/drv-new/view");
});

test("syncEntryBackup reports a Drive failure and leaves the sheet unchanged", async () => {
  const sheets = memorySheets([rowFor({ 單據ID: "42", 金額: "88.5", 相片連結: "https://keep" })]);
  const logs: string[] = [];

  const result = await syncEntryBackup(entry(), {
    config: configured(),
    readLocalFile: () => ({
      fileName: "T3002.jpg",
      mimeType: "image/jpeg",
      body: Buffer.from("image"),
    }),
    recallDriveFileId: () => null,
    drive: {
      async findByEntryId() {
        return null;
      },
      async create() {
        throw new Error("drive quota");
      },
      async update() {
        return { id: "nope" };
      },
    },
    sheets,
    log: (message) => logs.push(message),
  });

  assert.equal(result.status, "failed");
  assert.match(result.reason ?? "", /drive quota/);
  assert.equal(sheets.rows[0][SHEET_HEADERS.indexOf("相片連結")], "https://keep");
  assert.equal(sheets.rows[0][SHEET_HEADERS.indexOf("金額")], "88.5");
  assert.match(logs.join("\n"), /drive quota/);
});

test("syncEntryBackup writes a sheet row without a photo when the entry has no file", async () => {
  const sheets = memorySheets([]);
  let driveCalls = 0;
  const result = await syncEntryBackup(
    entry({
      file_path: null,
      file_name: null,
      mime_type: null,
    }),
    {
      config: configured(),
      now: new Date("2026-12-08T02:49:00Z"),
      drive: {
        async findByEntryId() {
          driveCalls += 1;
          return null;
        },
        async create() {
          driveCalls += 1;
          return { id: "x" };
        },
        async update() {
          driveCalls += 1;
          return { id: "x" };
        },
      },
      sheets,
      log: () => {},
    },
  );

  assert.equal(result.status, "synced");
  assert.equal(result.photoLink, "");
  assert.equal(driveCalls, 0);
  assert.equal(sheets.rows.length, 1);
  assert.equal(sheets.rows[0][SHEET_HEADERS.indexOf("相片連結")], "");
  assert.equal(sheets.rows[0][SHEET_HEADERS.indexOf("發票號碼")], "T3002");
});

test("enqueueEntryBackup returns before the upload finishes and keeps one entry in order", async () => {
  let releaseFirst: () => void = () => {};
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const order: string[] = [];

  enqueueEntryBackup(entry({ id: 1 }), async () => {
    order.push("start-1");
    await firstGate;
    order.push("end-1");
  });
  enqueueEntryBackup(entry({ id: 1 }), async () => {
    order.push("start-2");
  });
  enqueueEntryBackup(entry({ id: 2 }), async () => {
    order.push("start-other");
  });

  await delay(20);
  assert.deepEqual(order, ["start-1", "start-other"]);
  releaseFirst();
  await delay(20);
  assert.deepEqual(order, ["start-1", "start-other", "end-1", "start-2"]);
});

test("googleAuth builds Drive and Sheets ports from a mocked OAuth2 client", async () => {
  const mod = await import("./google-backup");
  assert.equal(typeof mod.googleAuth, "function");
  assert.equal(typeof mod.createDrivePort, "function");
  assert.equal(typeof mod.createSheetsPort, "function");

  const constructed: { clientId?: string; clientSecret?: string; credentials?: unknown }[] = [];
  const used: unknown[] = [];
  class OAuth2 {
    options?: { clientId?: string; clientSecret?: string };
    constructor(options?: { clientId?: string; clientSecret?: string }) {
      this.options = options;
    }
    setCredentials(credentials: unknown) {
      constructed.push({
        clientId: this.options?.clientId,
        clientSecret: this.options?.clientSecret,
        credentials,
      });
    }
  }
  class GoogleAuth {
    constructor() {
      throw new Error("service account auth should not run for OAuth config");
    }
  }
  const google = {
    auth: { OAuth2, GoogleAuth },
    drive(options: { version: string; auth: unknown }) {
      assert.equal(options.version, "v3");
      used.push(options.auth);
      return { files: {} };
    },
    sheets(options: { version: string; auth: unknown }) {
      assert.equal(options.version, "v4");
      used.push(options.auth);
      return { spreadsheets: {} };
    },
  };

  const config = oauthConfigured();
  const auth = mod.googleAuth(config, google as never);
  const drive = await mod.createDrivePort(config, google as never);
  const sheets = await mod.createSheetsPort(config, google as never);
  assert.ok(auth instanceof OAuth2);
  assert.equal(typeof drive.create, "function");
  assert.equal(typeof drive.update, "function");
  assert.equal(typeof drive.findByEntryId, "function");
  assert.equal(typeof sheets.load, "function");
  assert.equal(typeof sheets.writeRow, "function");
  assert.equal(typeof sheets.appendRow, "function");
  assert.deepEqual(constructed[0], {
    clientId: "client-id",
    clientSecret: "client-secret",
    credentials: {
      refresh_token: "refresh-token",
      access_token: "access-token",
      expiry_date: 1733616000000,
    },
  });
  assert.equal(constructed.length, 3);
  assert.equal(used.length, 2);
  assert.ok(used[0] instanceof OAuth2);
  assert.ok(used[1] instanceof OAuth2);
});

test("googleAuth still builds a service-account GoogleAuth client", async () => {
  const mod = await import("./google-backup");
  const seen: unknown[] = [];
  class GoogleAuth {
    constructor(options: unknown) {
      seen.push(options);
    }
  }
  class OAuth2 {
    constructor() {
      throw new Error("OAuth2 should not run for a service account");
    }
  }
  const google = {
    auth: { OAuth2, GoogleAuth },
    drive(options: { version: string; auth: unknown }) {
      assert.equal(options.version, "v3");
      assert.ok(options.auth instanceof GoogleAuth);
      return { files: {} };
    },
    sheets() {
      return { spreadsheets: {} };
    },
  };

  const config = configured();
  const auth = mod.googleAuth(config, google as never);
  const drive = await mod.createDrivePort(config, google as never);
  assert.ok(auth instanceof GoogleAuth);
  assert.equal(typeof drive.update, "function");
  assert.deepEqual(seen[0], {
    credentials: {
      client_email: "backup-test@example.com",
      private_key: "test-only",
    },
    scopes: [
      "https://www.googleapis.com/auth/drive",
      "https://www.googleapis.com/auth/spreadsheets",
    ],
  });
});

test("googleAuth stores a refresh token on the real OAuth2 client", async () => {
  const mod = await import("./google-backup");
  const { google } = await import("googleapis");
  const config = oauthConfigured();
  const auth = mod.googleAuth(config, google);
  assert.ok(auth instanceof google.auth.OAuth2);
  assert.equal(auth.credentials.refresh_token, "refresh-token");
  assert.equal(auth.credentials.access_token, "access-token");
  assert.equal(auth.credentials.expiry_date, 1733616000000);
  const drive = await mod.createDrivePort(config, google);
  const sheets = await mod.createSheetsPort(config, google);
  assert.equal(typeof drive.create, "function");
  assert.equal(typeof sheets.appendRow, "function");
});

test("syncEntryBackup redacts OAuth secrets in failure logs", async () => {
  const logs: string[] = [];
  const result = await syncEntryBackup(
    entry({ file_path: null, file_name: null, mime_type: null }),
    {
      config: oauthConfigured(),
      sheets: {
        async load() {
          throw new Error("bad refresh_token=1//secret-value client_secret=shh-secret");
        },
        async writeRow() {},
        async appendRow() {},
      },
      log: (message) => logs.push(message),
    },
  );

  assert.equal(result.status, "failed");
  const text = `${result.reason ?? ""}\n${logs.join("\n")}`;
  assert.equal(text.includes("secret-value"), false);
  assert.equal(text.includes("shh-secret"), false);
  assert.match(text, /failed/i);
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function configured() {
  return {
    configured: true as const,
    mode: "service_account" as const,
    folderId: "19huwvs5NaNCGRVrPbgCVvUde59V93snt",
    spreadsheetId: "1R1VXKUEcX4MXNL5ZXAMg2SwU1Lpdj-X0LPk2oa0WlLQ",
    sheetTab: "單據備份",
    credentials: {
      client_email: "backup-test@example.com",
      private_key: "test-only",
    },
  };
}

function oauthConfigured() {
  return {
    configured: true as const,
    mode: "oauth" as const,
    folderId: "19huwvs5NaNCGRVrPbgCVvUde59V93snt",
    spreadsheetId: "1R1VXKUEcX4MXNL5ZXAMg2SwU1Lpdj-X0LPk2oa0WlLQ",
    sheetTab: "單據備份",
    oauth: {
      client_id: "client-id",
      client_secret: "client-secret",
      refresh_token: "refresh-token",
      access_token: "access-token",
      expiry_date: 1733616000000,
    },
  };
}

function memorySheets(initial: string[][]): SheetsPort & { rows: string[][] } {
  const rows = initial.map((row) => [...row]);
  return {
    rows,
    async load() {
      return { headers: [...SHEET_HEADERS], rows: rows.map((row) => [...row]) };
    },
    async writeRow(index, values) {
      rows[index] = [...values];
    },
    async appendRow(values) {
      rows.push([...values]);
    },
  };
}

function rowFor(cells: Record<string, string>): string[] {
  return SHEET_HEADERS.map((header) => cells[header] ?? "");
}
