#!/usr/bin/env node
// Python pipeline for the RDD skill: validation + unittest.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function run(command, args, options = {}) {
	console.log(`+ ${command} ${args.join(" ")}`.trim());
	const result = spawnSync(command, args, {
		cwd: options.cwd ?? root,
		stdio: "inherit",
	});
	if (result.error) throw result.error;
	if (result.status !== 0) {
		console.error(`polyglot: step failed (${result.status}): ${command} ${args.join(" ")}`);
		process.exit(result.status ?? 1);
	}
}

run("python3", ["scripts/todo.py", "validate"], { cwd: join(root, "rdd") });
run("python3", ["-m", "unittest", "discover", "-s", "scripts", "-p", "test_todo.py"], { cwd: join(root, "rdd") });
