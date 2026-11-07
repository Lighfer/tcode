import { CliOperationError, CliUsageError } from "./cli/command.js";
import { describeCliFailure } from "./cli/failureOutput.js";
import { printHelp, runCliCommand } from "./cli/index.js";
import { createHubContext } from "./context.js";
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
    console.error(describeCliFailure(error, process.env.HUB_DEBUG === "1"));
  }
  process.exit(1);
});
