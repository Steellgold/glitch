import { execFileSync } from "node:child_process";
import { chmodSync, existsSync } from "node:fs";

try {
  execFileSync("git", ["rev-parse", "--git-dir"], { stdio: "ignore" });
}
catch {
  // Not a Git checkout (for example a Docker build): nothing to configure.
  process.exit(0);
}

execFileSync("git", ["config", "core.hooksPath", ".githooks"], { stdio: "inherit" });

// Git on Unix requires executable hook files; keep them executable after a fresh clone:
if (process.platform !== "win32") {
  for (const hook of ["pre-commit", "commit-msg", "pre-push"]) {
    const path = `.githooks/${hook}`;
    if (existsSync(path)) chmodSync(path, 0o755);
  }
}

process.stdout.write("Git hooks installed from .githooks\n");
