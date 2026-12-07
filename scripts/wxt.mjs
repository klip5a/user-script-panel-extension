import { spawnSync } from "node:child_process";
import { delimiter, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const miseNode = spawnSync("mise", ["which", "node"], { encoding: "utf8" });
const installedNode = miseNode.status === 0 ? miseNode.stdout.trim() : undefined;
const node = installedNode || process.execPath;
const cli = fileURLToPath(new URL("../node_modules/wxt/bin/wxt.mjs", import.meta.url));
const env = installedNode
  ? { ...process.env, PATH: [dirname(installedNode), process.env.PATH].filter(Boolean).join(delimiter) }
  : process.env;

const result = spawnSync(node, [cli, ...process.argv.slice(2)], { env, stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? (result.signal === "SIGINT" ? 130 : 1);
