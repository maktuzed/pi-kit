#!/usr/bin/env node
// Cross-platform Node test coverage runner. Discovers test files in JS instead
// of relying on a POSIX shell glob, so `npm run test:coverage` also works from
// Windows cmd/PowerShell.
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
	"--test-coverage-branches=98",
	...files,
];

const result = spawnSync(process.execPath, args, { cwd: root, stdio: "inherit" });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
