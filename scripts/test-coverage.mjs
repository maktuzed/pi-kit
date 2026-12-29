#!/usr/bin/env node
// Cross-platform Node test coverage runner. Discovers test files in JS instead
// of relying on a POSIX shell glob, so `npm run test:coverage` also works from
// Windows cmd/PowerShell. Enforces per-file 100% line/branch/function coverage.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const testDir = join(root, "test");
const files = readdirSync(testDir)
	.filter((name) => name.endsWith(".test.mjs"))
	.sort()
	.map((name) => join("test", name));

const args = [
	"--test",
	"--experimental-strip-types",
	"--experimental-test-coverage",
	"--test-coverage-exclude=test/**",
	"--test-coverage-lines=100",
	"--test-coverage-functions=100",
	"--test-coverage-branches=100",
	...files,
];

const result = spawnSync(process.execPath, args, {
	cwd: root,
	encoding: "utf8",
	maxBuffer: 64 * 1024 * 1024,
});
if (result.error) throw result.error;
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);

const report = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
const rows = [];
let group = "";
const groupRe = /^\s*#?\s*([A-Za-z0-9._-]+)\s*\|\s*\|\s*\|\s*\|\s*$/;
const rowRe = /^\s*#?\s*([A-Za-z0-9._-]+\.(?:ts|mjs))\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*$/;
for (const line of report.split(/\r?\n/)) {
	const groupMatch = line.match(groupRe);
	if (groupMatch) {
		group = groupMatch[1];
		continue;
	}
	const rowMatch = line.match(rowRe);
	if (!rowMatch) continue;
	if (rowMatch[1] === "all files") continue;
	rows.push({
		file: group ? `${group}/${rowMatch[1]}` : rowMatch[1],
		lines: Number(rowMatch[2]),
		branches: Number(rowMatch[3]),
		funcs: Number(rowMatch[4]),
	});
}
const failing = rows.filter((row) => row.lines < 100 || row.branches < 100 || row.funcs < 100);
if (rows.length === 0) {
	console.error("coverage: no per-file coverage rows parsed");
	process.exit(1);
}
if (failing.length > 0) {
	console.error(
		`coverage: per-file 100% gate failed for ${failing.length} file(s): ${failing
			.map((row) => `${row.file} (lines ${row.lines.toFixed(2)}, branches ${row.branches.toFixed(2)}, funcs ${row.funcs.toFixed(2)})`)
			.join("; ")}`,
	);
	process.exit(1);
}
process.exit(result.status ?? 1);
