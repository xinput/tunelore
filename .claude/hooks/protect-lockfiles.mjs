// PreToolUse hook (Edit|Write|MultiEdit): lockfiles are written by the package manager, never by hand.
// Exit code 2 blocks the edit and shows the message to Claude.
import { readFileSync } from "node:fs";
import path from "node:path";

const LOCKFILES = new Set(["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "uv.lock"]);

const input = JSON.parse(readFileSync(0, "utf8"));
const file = input.tool_input?.file_path ?? "";
const name = path.basename(file);

if (LOCKFILES.has(name)) {
  process.stderr.write(
    `${name} is generated: change the manifest and run the package manager (npm install / pnpm install / uv lock) instead of editing it.\n`,
  );
  process.exit(2);
}
