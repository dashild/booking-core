import { runOpsCli } from "./cli";
import { runRestoreCommand } from "./lib/commands/restore";

void runOpsCli({
  argv: process.argv.slice(2),
  run: (argv) => runRestoreCommand({ argv }),
});
