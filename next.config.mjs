import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

/** @type {import("next").NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Shared-server builds: keep file tracing inside this project (avoids the
  // multi-lockfile workspace-root inference on hosts with parent package-lock files).
  outputFileTracingRoot: dirname(fileURLToPath(import.meta.url)),
};

export default nextConfig;
