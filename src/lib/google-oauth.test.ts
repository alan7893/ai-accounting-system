import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { describeGoogleBackupConfig } from "./google-backup";
import {
  DEFAULT_OAUTH_LOOPBACK_PORT,
  GOOGLE_BACKUP_SCOPES,
  OAUTH_OOB_REDIRECT,
  OAUTH_SETUP_USAGE,
  exchangeGoogleOAuthCode,
  oauthLoopbackRedirectUri,
  oauthTokenDocument,
  openInstalledAppOAuth,
  parseOAuthSetupArgs,
  startOAuthLoopback,
} from "./google-oauth";

test("parseOAuthSetupArgs reads flags and env-style client values", () => {
  const parsed = parseOAuthSetupArgs([
    "--client-id",
    "id-from-argv",
    "--client-secret=secret-from-argv",
    "--out",
    "/tmp/google-oauth.json",
    "--port",
    "0",
    "--redirect",
    "http://localhost:9/oauth2callback",
  ]);
  assert.equal(parsed.clientId, "id-from-argv");
  assert.equal(parsed.clientSecret, "secret-from-argv");
  assert.equal(parsed.outPath, "/tmp/google-oauth.json");
  assert.equal(parsed.port, 0);
  assert.equal(parsed.redirectUri, "http://localhost:9/oauth2callback");
  assert.equal(parsed.oob, false);
  assert.equal(parsed.help, false);

  const oob = parseOAuthSetupArgs(["--oob", "--code", "4/abc"]);
  assert.equal(oob.oob, true);
  assert.equal(oob.code, "4/abc");
  assert.equal(oob.port, DEFAULT_OAUTH_LOOPBACK_PORT);
  assert.match(OAUTH_SETUP_USAGE, /GOOGLE_OAUTH_CLIENT_ID/);
  assert.match(OAUTH_SETUP_USAGE, /GOOGLE_OAUTH_CLIENT_SECRET/);
  assert.match(OAUTH_SETUP_USAGE, /does not run on server boot/i);
});

test("authorization URL asks for offline drive and spreadsheet access", async () => {
  const secret = "super-secret-value";
  const redirectUri = oauthLoopbackRedirectUri(DEFAULT_OAUTH_LOOPBACK_PORT);
  const session = await openInstalledAppOAuth({
    clientId: "client-id",
    clientSecret: secret,
    redirectUri,
  });
  const url = new URL(session.authorizationUrl);
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(url.searchParams.get("client_id"), "client-id");
  assert.equal(url.searchParams.get("redirect_uri"), redirectUri);
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(url.searchParams.get("prompt"), "consent");
  const scope = url.searchParams.get("scope") ?? "";
  for (const item of GOOGLE_BACKUP_SCOPES) assert.ok(scope.includes(item));
  assert.equal(scope.includes("auth/drive.file"), false);
  assert.equal(session.authorizationUrl.includes(secret), false);
  assert.equal(OAUTH_OOB_REDIRECT, "urn:ietf:wg:oauth:2.0:oob");
});

test("oauth token document round-trips the fields the backup reader expects", () => {
  const doc = oauthTokenDocument({
    clientId: "client-id",
    clientSecret: "client-secret",
    refreshToken: "refresh-token",
    accessToken: "access-token",
    expiryDate: 1733616000000,
  });
  assert.deepEqual(doc, {
    client_id: "client-id",
    client_secret: "client-secret",
    refresh_token: "refresh-token",
    access_token: "access-token",
    expiry: 1733616000000,
  });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "goauth-doc-"));
  const file = path.join(dir, "tokens.json");
  fs.writeFileSync(file, JSON.stringify(doc));
  const loaded = describeGoogleBackupConfig({ GOOGLE_OAUTH_TOKEN_FILE: file });
  assert.equal(loaded.configured, true);
  if (!loaded.configured || loaded.mode !== "oauth") return;
  assert.equal(loaded.oauth.client_id, "client-id");
  assert.equal(loaded.oauth.client_secret, "client-secret");
  assert.equal(loaded.oauth.refresh_token, "refresh-token");
  assert.equal(loaded.oauth.access_token, "access-token");
  assert.equal(loaded.oauth.expiry_date, 1733616000000);
});

test("exchangeGoogleOAuthCode returns the refresh token and rejects an empty one", async () => {
  const exchanged = await exchangeGoogleOAuthCode(
    {
      async getToken(code: string) {
        assert.equal(code, "auth-code");
        return {
          tokens: {
            refresh_token: "refresh-token",
            access_token: "access-token",
            expiry_date: 1733616000000,
          },
        };
      },
    },
    " auth-code ",
  );
  assert.deepEqual(exchanged, {
    refreshToken: "refresh-token",
    accessToken: "access-token",
    expiryDate: 1733616000000,
  });

  await assert.rejects(
    () =>
      exchangeGoogleOAuthCode(
        {
          async getToken() {
            return { tokens: { access_token: "only-access" } };
          },
        },
        "code",
      ),
    /refresh_token/,
  );
});

test("loopback callback captures the authorization code", async () => {
  const loop = await startOAuthLoopback(0);
  try {
    assert.match(loop.redirectUri, /^http:\/\/localhost:\d+\/oauth2callback$/);
    const response = await fetch(`${loop.redirectUri.replace("localhost", "127.0.0.1")}?code=${encodeURIComponent("abc/123")}`);
    assert.equal(response.status, 200);
    const body = await response.text();
    assert.match(body, /Authorization received/);
    assert.equal(await loop.waitForCode(1000), "abc/123");
  } finally {
    await loop.close();
  }
});
