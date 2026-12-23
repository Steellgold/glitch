import { spawn } from "node:child_process";
import "dotenv/config";

// Entry points by bot family, selected with BOTS (comma separated, glitch alone by default):
const ENTRIES: Record<string, string> = {
  glitch: "src/bots/glitch/main.ts",
  school: "src/bots/school/supervisor.ts"
};
const FAMILY_PREFIXES: Record<string, string> = {
  glitch: "GLITCH_",
  school: "SCHOOL_"
};
const RESTART_DELAY_MS = 5000;

const requested = (process.env.BOTS ?? "glitch")
  .split(",")
  .map((name) => name.trim())
  .filter((name) => name !== "");
const unknown = requested.filter((name) => ENTRIES[name] === undefined);

if (unknown.length > 0 || requested.length === 0) {
  process.stderr.write(`Unknown or empty BOTS value "${process.env.BOTS ?? ""}" (expected: ${Object.keys(ENTRIES).join(", ")})\n`);
  process.exit(1);
}

// Each family receives its own prefixed variables plus the shared ones, never another family's configuration:
const envFor = (name: string) =>
  Object.fromEntries(
    Object.entries(process.env).filter(([key]) => {
      const owner = Object.keys(FAMILY_PREFIXES).find((family) => key.startsWith(FAMILY_PREFIXES[family] ?? ""));
      return owner === undefined || owner === name;
    })
  );

let stopping = false;
const children = new Map<string, ReturnType<typeof spawn>>();

const start = (name: string) => {
  const entry = ENTRIES[name];

  if (entry === undefined) return;

  const child = spawn(process.execPath, ["--no-deprecation", "--import", "@swc-node/register/esm-register", entry], {
    env: envFor(name),
    stdio: "inherit"
  });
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
