import { defineConfig } from "vitest/config";
import { readFileSync } from "node:fs";
import path from "node:path";

// Vitest does not load .env automatically (Next.js does), so parse it here
// without adding a dotenv dependency. Real environment variables win.
function loadDotEnv() {
  const env = {};
  try {
    for (const line of readFileSync(path.resolve(process.cwd(), ".env"), "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const separator = trimmed.indexOf("=");
      if (separator === -1) continue;
      const key = trimmed.slice(0, separator).trim();
      const value = trimmed.slice(separator + 1).trim().replace(/^["']|["']$/g, "");
      env[key] = value;
    }
  } catch {
    // No .env file present; tests that need the database will skip.
  }
  return env;
}

export default defineConfig({
  test: {
    environment: "node",
    env: loadDotEnv(),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname),
    },
  },
});
