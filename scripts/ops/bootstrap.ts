import { runOpsCli } from "./cli";
import { runBootstrap } from "./lib/commands/bootstrap";

void runOpsCli({
  argv: process.argv.slice(2),
  run: (argv) => runBootstrap({ argv }),
});
