#!/usr/bin/env node
// Generates a fresh Google Ads OAuth refresh token using the installed app's
// client ID/secret. Requires http://127.0.0.1:53682/oauth2callback to be listed
// as an authorised redirect URI on the OAuth client.
import { createServer } from "node:http";
import { exec } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const ENV_PATH = ".env";
const PORT = Number(process.env.ADS_AUTH_PORT || 53682);
const SCOPE = "https://www.googleapis.com/auth/adwords";
const redirectUri = `http://127.0.0.1:${PORT}/oauth2callback`;

function parseEnv(text) {
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

function writeRefreshToken(text, token) {
  const line = `GOOGLE_ADS_REFRESH_TOKEN="${token}"`;
  if (/^GOOGLE_ADS_REFRESH_TOKEN=/m.test(text)) {
    return text.replace(/^GOOGLE_ADS_REFRESH_TOKEN=.*$/m, line);
  }
  return `${text.replace(/\s*$/, "")}\n${line}\n`;
}

if (!existsSync(ENV_PATH)) {
  console.error(`No ${ENV_PATH} file found. Run this from the project root.`);
  process.exit(1);
}
const envText = readFileSync(ENV_PATH, "utf8");
const env = parseEnv(envText);
const clientId = env.GOOGLE_ADS_CLIENT_ID;
const clientSecret = env.GOOGLE_ADS_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error("Set GOOGLE_ADS_CLIENT_ID and GOOGLE_ADS_CLIENT_SECRET in .env first.");
  process.exit(1);
}

const state = randomBytes(16).toString("hex");
const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
authUrl.searchParams.set("client_id", clientId);
authUrl.searchParams.set("redirect_uri", redirectUri);
authUrl.searchParams.set("response_type", "code");
authUrl.searchParams.set("scope", SCOPE);
authUrl.searchParams.set("access_type", "offline");
authUrl.searchParams.set("prompt", "consent");
authUrl.searchParams.set("state", state);

let finished = false;
const server = createServer(async (request, response) => {
  const url = new URL(request.url, redirectUri);
  if (url.pathname !== "/oauth2callback") {
    response.writeHead(404, { "content-type": "text/plain" });
    response.end("Not found.");
    return;
  }
  if (url.searchParams.get("state") !== state) {
    response.writeHead(400, { "content-type": "text/plain" });
    response.end("State mismatch. Close this tab and run the command again.");
    return;
  }
  const error = url.searchParams.get("error");
  const code = url.searchParams.get("code");
  if (error || !code) {
    response.writeHead(400, { "content-type": "text/plain" });
    response.end(`Google returned ${error || "no authorization code"}.`);
    console.error(`Authorization failed: ${error || "no code"}`);
    server.close(() => process.exit(1));
    return;
  }

  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    const body = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !body.refresh_token) {
      const detail = body.error_description || body.error || `HTTP ${tokenResponse.status}`;
      throw new Error(`${detail}. If no refresh token was returned, revoke the app's access at https://myaccount.google.com/permissions and retry.`);
    }
    writeFileSync(ENV_PATH, writeRefreshToken(envText, body.refresh_token));
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("Google Ads authorization complete. You can close this tab and return to the terminal.");
    console.log("");
    console.log("Saved a new GOOGLE_ADS_REFRESH_TOKEN to .env (value not printed).");
    console.log("Restart `npm run dev`, then run metrics for a keyword to verify.");
    finished = true;
    server.close(() => process.exit(0));
  } catch (exchangeError) {
    response.writeHead(500, { "content-type": "text/plain" });
    response.end(`Token exchange failed: ${exchangeError.message}`);
    console.error(`Token exchange failed: ${exchangeError.message}`);
    server.close(() => process.exit(1));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Listening on ${redirectUri}`);
  console.log("Add this exact redirect URI to your OAuth client if Google rejects the request:");
  console.log(`  ${redirectUri}`);
  console.log("");
  console.log("Open this URL in your browser and approve Google Ads access:");
  console.log("");
  console.log(authUrl.toString());
  console.log("");
  if (process.platform === "darwin" && process.env.ADS_AUTH_NO_OPEN !== "1") {
    exec(`open "${authUrl.toString()}"`);
  }
});

setTimeout(() => {
  if (!finished) {
    console.error("Timed out after 5 minutes waiting for Google's redirect.");
    server.close(() => process.exit(1));
  }
}, 5 * 60 * 1000).unref();
