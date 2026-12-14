#!/usr/bin/env node
// Runs the Next.js app together with the local Python Trends service.
//
//   node scripts/app.mjs dev    -> next dev   + python-trends (uvicorn)
//   node scripts/app.mjs start  -> next start + python-trends (uvicorn)
//
// The Trends service is optional: if its virtualenv is missing, disabled, or it
// fails to start, the Next.js app still runs and Trends features report the
// honest "unreachable" state. Set TRENDS_AUTOSTART=0 to skip it entirely.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const mode = process.argv[2] === "start" ? "start" : "dev";
const root = process.cwd();
const host = (process.env.TRENDS_HOST || "127.0.0.1").trim();
const port = Number(process.env.TRENDS_PORT || 8001);
const healthUrl = `http://${host}:${port}/health`;
const children = [];
let shuttingDown = false;

function log(message) {
  process.stdout.write(`[app] ${message}\n`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function isTrendsHealthy(timeoutMs = 800) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(healthUrl, { signal: controller.signal });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function waitForTrends(timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isTrendsHealthy(800)) return true;
    await sleep(250);
  }
  return false;
}

function prefixOutput(child, label) {
  for (const stream of [child.stdout, child.stderr]) {
    if (!stream) continue;
    let buffer = "";
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) process.stdout.write(`[${label}] ${line}\n`);
    });
    stream.on("end", () => {
      if (buffer) process.stdout.write(`[${label}] ${buffer}\n`);
    });
  }
}

function trendsPythonPath() {
  return process.platform === "win32"
    ? path.join(root, "python-trends", ".venv", "Scripts", "python.exe")
    : path.join(root, "python-trends", ".venv", "bin", "python");
}

async function startTrends() {
  if (process.env.TRENDS_AUTOSTART === "0" || process.env.TRENDS_DISABLE === "1") {
    log("Trends autostart disabled (TRENDS_AUTOSTART=0).");
    return;
  }

  if (await isTrendsHealthy()) {
    log(`Trends already running at http://${host}:${port}; reusing it.`);
    return;
  }

  const python = trendsPythonPath();
  if (!existsSync(python)) {
    log("Trends virtualenv not found — skipping autostart. Run `npm run trends:setup` once to install it.");
    return;
  }

  const child = spawn(
    python,
    ["-m", "uvicorn", "app.main:app", "--app-dir", "python-trends", "--host", host, "--port", String(port)],
    { cwd: root, env: process.env, stdio: ["ignore", "pipe", "pipe"] },
  );
  children.push(child);
  prefixOutput(child, "trends");
  child.on("error", (error) => log(`Could not start Trends: ${error.message}`));
  child.on("exit", (code, signal) => {
    if (!shuttingDown) {
      log(`Trends service stopped (${signal || `code ${code}`}). Trends features will be unavailable.`);
    }
  });

  log(`Starting Trends service at http://${host}:${port} …`);
  if (await waitForTrends()) {
    log("Trends service is healthy.");
  } else {
    log("Trends service did not respond in time; the app will start anyway.");
  }
}

function startNext() {
  const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
  if (!existsSync(nextBin)) {
    log("Next.js is not installed. Run `npm install` first.");
    process.exit(1);
  }

  const child = spawn(process.execPath, [nextBin, mode], {
    cwd: root,
    env: process.env,
    stdio: "inherit",
  });
  children.push(child);
  child.on("error", (error) => {
    log(`Could not start Next.js: ${error.message}`);
    shutdown(1);
  });
  child.on("exit", (code, signal) => {
    if (!shuttingDown) log(`Next.js stopped (${signal || `code ${code}`}).`);
    shutdown(code ?? 0);
  });
}

async function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill("SIGTERM");
  }
  await sleep(1500);
  for (const child of children) {
    if (!child.killed) child.kill("SIGKILL");
  }
  process.exit(code);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

await startTrends();
startNext();
