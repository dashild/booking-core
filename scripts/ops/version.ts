import { runOpsCli } from "./cli";
import { runVersionCommand } from "./lib/commands/version";

void runOpsCli({
  argv: process.argv.slice(2),
  run: (argv) => runVersionCommand({ argv }),
});
