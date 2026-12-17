import {
  ensureDatabase,
  node,
  prepareEnvironment,
  run,
  start,
  stop,
  withStartupLock,
} from "./local-services.mjs";

const [command, ...args] = process.argv.slice(2);
const startup = new Set([
  "start",
  "ensure",
  "refresh-web-proxy",
  "restart-web",
  "restart-ai",
  "restart-mail-jobs",
]);

prepareEnvironment();
try {
  if (command === "build") {
    await ensureDatabase();
    run(node, ["scripts/local-openrouter/release-build.mjs", ...args], {
      timeout: 1_800_000,
    });
  } else if (command === "stop") {
    await withStartupLock(stop);
  } else if (startup.has(command)) {
    await withStartupLock(() => start(command));
  } else {
    throw new Error("Usage: local.mjs build|start|stop");
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
