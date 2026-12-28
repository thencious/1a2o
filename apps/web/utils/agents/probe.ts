import "server-only";
import { localWorkspaceRoot } from "@/utils/local-workspace";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

// The status and context readers run without provider credentials. They
// inspect the authorized local daemon without attaching to a terminal.
export function readAgentProbe<T>(
  script: "attention_probe.py" | "context_probe.py" | "action_bridge.py",
  input: unknown,
  timeoutMs = 45_000,
) {
  const root = localWorkspaceRoot();
  const allowed = new Set([
    "systemroot",
    "windir",
    "path",
    "pathext",
    "temp",
    "tmp",
    "userprofile",
    "appdata",
    "localappdata",
    "programfiles",
    "programfiles(x86)",
    "comspec",
    "codex_home",
    "local_agents_timer_root",
    "local_agents_codex_path",
  ]);
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: process.env.NODE_ENV,
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) =>
        allowed.has(key.toLowerCase()),
      ),
    ),
  };
  return new Promise<T>((resolveResult, reject) => {
    const child = spawn(
      /* turbopackIgnore: true */
      process.env.LOCAL_AGENTS_PYTHON || "python",
      [resolve(root, "scripts/local-agents", script)],
      { windowsHide: true, env, stdio: ["pipe", "pipe", "pipe"] },
    );
    let output = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Agent lookup timed out"));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.resume();
    child.on("error", () => {
      clearTimeout(timer);
      reject(new Error("Agent helper is unavailable"));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error("Agent helper failed"));
      try {
        resolveResult(JSON.parse(output));
      } catch {
        reject(new Error("Invalid agent response"));
      }
    });
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(input));
  });
}
