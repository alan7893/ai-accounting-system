/**
 * One-shot Google OAuth setup for the personal Drive backup.
 * Does not run on server boot. Run on a machine with a browser, then put the
 * printed refresh token on the VPS. Never commit the token.
 *
 *   npm run google:oauth-setup
 *   npm run google:oauth-setup -- --out /path/to/google-oauth.json
 *   npm run google:oauth-setup -- --oob
 *
 * Client id and secret come from GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET
 * or from --client-id / --client-secret. The default redirect is
 * http://localhost:42813/oauth2callback. A Desktop OAuth client usually allows
 * that loopback address; otherwise add the printed redirect URI to the client.
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import {
  OAUTH_OOB_REDIRECT,
  OAUTH_SETUP_USAGE,
  oauthLoopbackRedirectUri,
  oauthTokenDocument,
  openInstalledAppOAuth,
  parseOAuthSetupArgs,
  redactGoogleSecrets,
  startOAuthLoopback,
  type OAuthLoopback,
} from "../src/lib/google-oauth";

async function main() {
  let args;
  try {
    args = parseOAuthSetupArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Invalid arguments.");
    console.error(OAUTH_SETUP_USAGE);
    process.exitCode = 1;
    return;
  }
  if (args.help) {
    console.log(OAUTH_SETUP_USAGE);
    return;
  }

  const clientId = args.clientId?.trim() || process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() || "";
  const clientSecret =
    args.clientSecret?.trim() || process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() || "";
  if (!clientId || !clientSecret) {
    console.error(
      "Set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET, or pass --client-id and --client-secret.",
    );
    console.error(OAUTH_SETUP_USAGE);
    process.exitCode = 1;
    return;
  }

  let redirectUri = args.redirectUri?.trim() || "";
  let loopback: OAuthLoopback | null = null;
  if (!redirectUri) {
    if (args.oob) redirectUri = OAUTH_OOB_REDIRECT;
    else if (args.code?.trim()) redirectUri = oauthLoopbackRedirectUri(args.port);
    else {
      loopback = await startOAuthLoopback(args.port);
      redirectUri = loopback.redirectUri;
    }
  }

  const session = await openInstalledAppOAuth({ clientId, clientSecret, redirectUri });
  let code = args.code?.trim() || "";
  if (!code) {
    console.log("Open this URL in a browser signed in as the Drive owner:\n");
    console.log(session.authorizationUrl);
    console.log("");
    if (loopback) {
      console.log(`Waiting for ${redirectUri}`);
      code = await loopback.waitForCode(5 * 60 * 1000);
    } else {
      const prompt = readline.createInterface({ input, output });
      try {
        code = (await prompt.question("Paste the authorization code: ")).trim();
      } finally {
        prompt.close();
      }
    }
  }
  if (loopback) await loopback.close();
  if (!code) throw new Error("Authorization code is empty.");

  const tokens = await session.exchangeCode(code);
  console.log("refresh_token:");
  console.log(tokens.refreshToken);
  console.log("");
  if (args.outPath?.trim()) {
    const outPath = path.resolve(args.outPath.trim());
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(
      outPath,
      `${JSON.stringify(
        oauthTokenDocument({
          clientId,
          clientSecret,
          refreshToken: tokens.refreshToken,
          accessToken: tokens.accessToken,
          expiryDate: tokens.expiryDate,
        }),
        null,
        2,
      )}\n`,
      { mode: 0o600 },
    );
    fs.chmodSync(outPath, 0o600);
    console.log(`Wrote ${outPath}`);
    console.log("Point GOOGLE_OAUTH_TOKEN_FILE at that file, or set the env vars below.");
    console.log("");
  }
  console.log("Put these on the server. Do not commit them.");
  console.log(`GOOGLE_OAUTH_CLIENT_ID=${clientId}`);
  console.log("GOOGLE_OAUTH_CLIENT_SECRET=<the client secret you passed in>");
  console.log(`GOOGLE_OAUTH_REFRESH_TOKEN=${tokens.refreshToken}`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Google OAuth setup failed.";
  console.error(redactGoogleSecrets(message));
  process.exitCode = 1;
});
