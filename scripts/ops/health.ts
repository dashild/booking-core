import { runOpsCli } from "./cli";
import { runHealthCommand } from "./lib/commands/health";

void runOpsCli({
  argv: process.argv.slice(2),
  run: (argv) => runHealthCommand({ argv }),
});
