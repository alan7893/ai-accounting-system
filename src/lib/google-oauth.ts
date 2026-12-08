import http from "node:http";

/**
 * User-OAuth helpers for the personal Drive backup.
 * The setup CLI calls these. Nothing here runs on server boot.
 */

export const GOOGLE_BACKUP_SCOPES = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/spreadsheets",
] as const;

export const DEFAULT_OAUTH_LOOPBACK_PORT = 42813;
export const OAUTH_CALLBACK_PATH = "/oauth2callback";
export const OAUTH_OOB_REDIRECT = "urn:ietf:wg:oauth:2.0:oob";

export const OAUTH_SETUP_USAGE = `Usage: npm run google:oauth-setup -- [options]

One-shot helper. Does not run on server boot.
Reads the OAuth client from GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET,
or from --client-id and --client-secret. Prints an authorization URL, exchanges
the code, and prints the refresh token for GOOGLE_OAUTH_REFRESH_TOKEN.

Options:
  --client-id <id>
  --client-secret <secret>
  --code <code>       exchange this code instead of waiting for a browser
  --out <path>        write client_id, client_secret, refresh_token JSON
  --port <n>          loopback port (default ${DEFAULT_OAUTH_LOOPBACK_PORT})
  --redirect <uri>    override the redirect URI
  --oob               use ${OAUTH_OOB_REDIRECT} and read the code from stdin
  --help
`;

export type OAuthSetupArgs = {
  clientId?: string;
  clientSecret?: string;
  code?: string;
  outPath?: string;
  port: number;
  oob: boolean;
  redirectUri?: string;
  help: boolean;
};

export function oauthLoopbackRedirectUri(port: number): string {
  return `http://localhost:${port}${OAUTH_CALLBACK_PATH}`;
}

export function parseOAuthSetupArgs(argv: readonly string[]): OAuthSetupArgs {
  const result: OAuthSetupArgs = {
    port: DEFAULT_OAUTH_LOOPBACK_PORT,
    oob: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? "";
    const eq = arg.indexOf("=");
    const flag = eq === -1 || !arg.startsWith("--") ? arg : arg.slice(0, eq);
    const inline = eq === -1 || !arg.startsWith("--") ? undefined : arg.slice(eq + 1);
    const valueOf = () => {
      if (inline !== undefined) return inline;
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error(`Missing value for ${flag}.`);
      index += 1;
      return value;
    };
    switch (flag) {
      case "--client-id":
        result.clientId = valueOf();
        break;
      case "--client-secret":
        result.clientSecret = valueOf();
        break;
      case "--code":
        result.code = valueOf();
        break;
      case "--out":
        result.outPath = valueOf();
        break;
      case "--port": {
        const raw = valueOf();
        const port = Number(raw);
        if (!Number.isInteger(port) || port < 0 || port > 65535) {
          throw new Error(`Invalid port: ${raw}`);
        }
        result.port = port;
        break;
      }
      case "--redirect":
        result.redirectUri = valueOf();
        break;
      case "--oob":
        result.oob = true;
        break;
      case "--help":
      case "-h":
        result.help = true;
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return result;
}

export function oauthTokenDocument(input: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  accessToken?: string | null;
  expiryDate?: number | null;
}): Record<string, string | number> {
  const document: Record<string, string | number> = {
    client_id: input.clientId,
    client_secret: input.clientSecret,
    refresh_token: input.refreshToken,
  };
  if (input.accessToken) document.access_token = input.accessToken;
  if (input.expiryDate != null && Number.isFinite(input.expiryDate)) document.expiry = input.expiryDate;
  return document;
}

export function redactGoogleSecrets(message: string): string {
  if (/BEGIN PRIVATE|BEGIN RSA/i.test(message)) return "Google API request failed.";
  return message.replace(
    /(refresh_token|client_secret|access_token|private_key)(["']?\s*[:=]\s*["']?)[^"'&\s,}]+/gi,
    "$1$2[redacted]",
  );
}

type TokenClient = {
  getToken(code: string): Promise<{
    tokens: {
      refresh_token?: string | null;
      access_token?: string | null;
      expiry_date?: number | null;
    };
  }>;
};

export async function exchangeGoogleOAuthCode(
  client: TokenClient,
  code: string,
): Promise<{ refreshToken: string; accessToken?: string; expiryDate?: number }> {
  const trimmed = code.trim();
  if (!trimmed) throw new Error("Authorization code is empty.");
  const { tokens } = await client.getToken(trimmed);
  const refreshToken = tokens.refresh_token?.trim() ?? "";
  if (!refreshToken) {
    throw new Error(
      "Google did not return a refresh_token. Approve the consent screen again so offline access is granted.",
    );
  }
  const accessToken = tokens.access_token?.trim() || undefined;
  const expiryDate = typeof tokens.expiry_date === "number" ? tokens.expiry_date : undefined;
  return { refreshToken, accessToken, expiryDate };
}

export async function openInstalledAppOAuth(input: {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}): Promise<{
  authorizationUrl: string;
  exchangeCode(code: string): Promise<{ refreshToken: string; accessToken?: string; expiryDate?: number }>;
}> {
  const { google } = await import("googleapis");
  const client = new google.auth.OAuth2({
    clientId: input.clientId,
    clientSecret: input.clientSecret,
    redirectUri: input.redirectUri,
  });
  const authorizationUrl = client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [...GOOGLE_BACKUP_SCOPES],
    include_granted_scopes: true,
  });
  return {
    authorizationUrl,
    exchangeCode(code: string) {
      return exchangeGoogleOAuthCode(client, code);
    },
  };
}

export type OAuthLoopback = {
  port: number;
  redirectUri: string;
  waitForCode(timeoutMs: number): Promise<string>;
  close(): Promise<void>;
};

export function startOAuthLoopback(port: number): Promise<OAuthLoopback> {
  let resolveCode: ((code: string) => void) | null = null;
  let rejectCode: ((error: Error) => void) | null = null;
  let settled = false;
  const pending = new Promise<string>((resolve, reject) => {
    resolveCode = resolve;
    rejectCode = reject;
  });
  pending.catch(() => undefined);
  const finish = (code: string) => {
    if (settled) return;
    settled = true;
    resolveCode?.(code);
  };
  const fail = (error: Error) => {
    if (settled) return;
    settled = true;
    rejectCode?.(error);
  };

  const server = http.createServer((request, response) => {
    let url: URL;
    try {
      url = new URL(request.url ?? "/", "http://127.0.0.1");
    } catch {
      response.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
      response.end("Bad request");
      return;
    }
    if (url.pathname !== OAUTH_CALLBACK_PATH) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("Not found");
      return;
    }
    const error = url.searchParams.get("error");
    if (error) {
      const safe = /^[A-Za-z0-9_]+$/.test(error) ? error : "unknown";
      response.writeHead(400, { "content-type": "text/html; charset=utf-8" });
      response.end("<!doctype html><p>Authorization failed. You can close this window.</p>");
      fail(new Error(`Google authorization was denied (${safe}).`));
      return;
    }
    const code = url.searchParams.get("code")?.trim() ?? "";
    if (!code) {
      response.writeHead(400, { "content-type": "text/html; charset=utf-8" });
      response.end("<!doctype html><p>Missing authorization code.</p>");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end("<!doctype html><p>Authorization received. You can close this window.</p>");
    finish(code);
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Could not bind the OAuth callback port."));
        return;
      }
      const bound = address.port;
      resolve({
        port: bound,
        redirectUri: oauthLoopbackRedirectUri(bound),
        waitForCode(timeoutMs: number) {
          return new Promise((resolveWait, rejectWait) => {
            const timer = setTimeout(() => {
              fail(new Error("Timed out waiting for the Google authorization callback."));
            }, timeoutMs);
            pending.then(
              (code) => {
                clearTimeout(timer);
                resolveWait(code);
              },
              (error: unknown) => {
                clearTimeout(timer);
                rejectWait(error);
              },
            );
          });
        },
        close() {
          return new Promise((resolveClose) => {
            server.close(() => resolveClose());
            server.closeAllConnections?.();
          });
        },
      });
    });
  });
}
