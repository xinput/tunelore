// PostToolUse hook (Edit|Write|MultiEdit): lint and format the file Claude just edited, the way CI does.
// - oxfmt and oxlint --fix on every JS/TS file in apps/server and apps/client.
// Both run from the app directory with the shared config in apps/dev (root runs report false passes).
// Problems that remain go to stderr with exit code 2, so Claude sees them and fixes them.
// Silent when the file is elsewhere or node_modules is not installed.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const input = JSON.parse(readFileSync(0, "utf8"));
const file = input.tool_input?.file_path;
const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();

if (!file || !/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(file)) process.exit(0);
const rel = path.relative(root, path.resolve(root, file)).split(path.sep).join("/");
const match = /^apps\/(server|client)\/(.+)$/.exec(rel);
if (!match || /(^|\/)(node_modules|build|dist)\//.test(match[2])) process.exit(0);
const [, app, inApp] = match;
const appDir = path.join(root, "apps", app);

const win = process.platform === "win32";
const run = (tool, args) => {
  const bin = path.join(appDir, "node_modules", ".bin", win ? `${tool}.cmd` : tool);
  if (!existsSync(bin)) return null;
  return spawnSync(bin, args, { cwd: appDir, encoding: "utf8", shell: win });
};

const problems = [];
const fmt = run("oxfmt", ["-c", "../dev/.oxfmtrc.json", inApp]);
if (fmt && fmt.status !== 0) problems.push(`oxfmt:\n${fmt.stdout}${fmt.stderr}`);
const lint = run("oxlint", ["-c", "../dev/.oxlintrc.json", "--fix", inApp]);
if (lint && lint.status !== 0) problems.push(`oxlint:\n${lint.stdout}${lint.stderr}`);

if (problems.length > 0) {
  process.stderr.write(`Problems in ${rel}:\n${problems.join("\n")}`);
  process.exit(2);
}
