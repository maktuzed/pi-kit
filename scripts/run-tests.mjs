#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const files = readdirSync(join(root, "test"))
	.filter((name) => name.endsWith(".test.mjs"))
	.sort()
	.map((name) => join("test", name));
if (files.length === 0) throw new Error("no test files found");
const result = spawnSync(process.execPath, ["--test", "--experimental-strip-types", ...files], {
	cwd: root,
	stdio: "inherit",
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
