import { runOpsCli } from "./cli";
import { runDoctorCommand } from "./lib/commands/doctor";

void runOpsCli({
  argv: process.argv.slice(2),
  run: (argv) => runDoctorCommand({ argv }),
});
