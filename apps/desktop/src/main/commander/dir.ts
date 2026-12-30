import { join } from "node:path";
import { EXEGOL_HOME } from "../lib/data-dir";

/** The Commander's home: Exegol makes it and writes its brief */
export const COMMANDER_DIR = join(EXEGOL_HOME, "commander");
