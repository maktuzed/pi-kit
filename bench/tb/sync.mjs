#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-only
 * Extract the pinned Terminal-Bench task subset from an upstream tarball.
 * Usage: node bench/tb/sync.mjs /path/to/terminal-bench.tar.gz
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const tarball = process.argv[2];
if (!tarball) {
	console.error("Usage: node bench/tb/sync.mjs <terminal-bench.tar.gz>");
	process.exit(2);
}
const tasks = readTasks(join(root, "tasks.txt"));
const list = execFileSync("tar", ["-tzf", tarball], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
	.trim().split("\n");
const prefix = list[0].split("/")[0] + "/original-tasks/";
const dataDir = join(root, "data");
rmSync(dataDir, { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });

for (const task of tasks) {
	const members = list.filter((p) => p.startsWith(prefix + task + "/"));
	if (members.length === 0) throw new Error(`task not found in tarball: ${task}`);
	const target = join(dataDir, task);
	mkdirSync(target, { recursive: true });
	execFileSync("tar", ["-xzf", tarball, "-C", target, "--strip-components=3", prefix + task], { stdio: "pipe" });
	console.log(task, members.length, "files");
}
writeFileSync(join(dataDir, "source.txt"), `terminal-bench main / original-tasks/ (${tasks.length} tasks)\n`);

function readTasks(p) {
	return readFileSync(p, "utf8").split("\n").map((s) => s.trim()).filter(Boolean);
}
