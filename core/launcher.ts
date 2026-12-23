import { spawn } from "node:child_process";
import "dotenv/config";

// Entry points by bot family, selected with BOTS (comma separated, glitch alone by default):
const ENTRIES: Record<string, string> = {
  glitch: "glitch/main.ts",
  school: "school/supervisor.ts",
};
const RESTART_DELAY_MS = 5000;

const requested = (process.env.BOTS ?? "glitch").split(",").map((name) => name.trim()).filter((name) => name !== "");
const unknown = requested.filter((name) => ENTRIES[name] === undefined);
if (unknown.length > 0 || requested.length === 0) {
  process.stderr.write(`Unknown or empty BOTS value "${process.env.BOTS ?? ""}" (expected: ${Object.keys(ENTRIES).join(", ")})\n`);
  process.exit(1);
}

// A token belongs to one bot: Glitch never receives the school tokens (they all end with _BOT_TOKEN), and the school receives no Glitch token:
const isSchoolToken = (key: string) => key.endsWith("_BOT_TOKEN") && key !== "DISCORD_BOT_TOKEN";
const envFor = (name: string) => Object.fromEntries(Object.entries(process.env).filter(([key]) => {
  if (name === "glitch") return !isSchoolToken(key);
  return key !== "DISCORD_BOT_TOKEN";
}));

let stopping = false;
const children = new Map<string, ReturnType<typeof spawn>>();

const start = (name: string) => {
  const entry = ENTRIES[name];
  if (entry === undefined) return;
  const child = spawn(process.execPath, ["--import", "@swc-node/register/esm-register", entry], { env: envFor(name), stdio: "inherit" });
  children.set(name, child);
  child.on("exit", (code, signal) => {
    children.delete(name);
    if (stopping) {
      if (children.size === 0) process.exit(0);
      return;
    }
    process.stderr.write(`[launcher] ${name} stopped (code ${String(code)}, signal ${String(signal)}), restarting in ${String(RESTART_DELAY_MS / 1000)}s\n`);
    setTimeout(() => start(name), RESTART_DELAY_MS);
  });
};

// Forward the stop signal so each bot drains its running work before the container stops:
const stop = (signal: "SIGINT" | "SIGTERM") => {
  stopping = true;
  for (const child of children.values()) child.kill(signal);
  if (children.size === 0) process.exit(0);
};
process.on("SIGTERM", () => stop("SIGTERM"));
process.on("SIGINT", () => stop("SIGINT"));

for (const name of requested) start(name);
