import { runOpsCli } from "./cli";
import { runUpgradeCommand } from "./lib/commands/upgrade";

void runOpsCli({
  argv: process.argv.slice(2),
  run: (argv) => runUpgradeCommand({ argv }),
});
