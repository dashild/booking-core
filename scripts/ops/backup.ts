import { runOpsCli } from "./cli";
import { runBackupCommand } from "./lib/commands/backup";

void runOpsCli({
  argv: process.argv.slice(2),
  run: (argv) => runBackupCommand({ argv }),
});
