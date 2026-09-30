import { CliOperationError, CliUsageError } from "./cli/command.js";
import { printHelp, runCliCommand } from "./cli/index.js";
import { createHubContext } from "./context.js";
import { logError } from "./logger.js";
import { startServer } from "./server.js";

async function main(): Promise<void> {
  const [command = "serve", ...args] = process.argv.slice(2);
  if (command === "help" || command === "--help" || command === "-h") {
    printHelp();
    return;
  }

  const hub = createHubContext();
  if (command === "serve") {
    await startServer(hub);
    return;
  }
  try {
    await runCliCommand(command, args, hub);
  } finally {
    hub.db.close();
  }
}

main().catch((error: unknown) => {
  if (error instanceof CliUsageError) {
    console.error(`${error.message}\n`);
    printHelp();
  } else if (error instanceof CliOperationError) {
    console.error(error.message);
  } else {
    logError("执行失败", error);
  }
  process.exit(1);
});
