#!/usr/bin/env node
// Unified polyglot test pipeline: Blood blk-* packages, blk-toolkit contract
// tests, and RDD Python validation/unittest. Uses BLOOD_BIN (default
// blood-0.0.25) and builds bin/blk-* from source before contract tests.
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2] ?? "all";
const bloodBin = process.env.BLOOD_BIN ?? "blood-0.0.25";

function run(command, args, options = {}) {
	console.log(`+ ${command} ${args.join(" ")}`.trim());
	const result = spawnSync(command, args, {
		cwd: options.cwd ?? root,
		stdio: "inherit",
		env: { ...process.env, BLOOD_BIN: bloodBin, ...options.env },
	});
	if (result.error) throw result.error;
	if (result.status !== 0) {
		console.error(`polyglot: step failed (${result.status}): ${command} ${args.join(" ")}`);
		process.exit(result.status ?? 1);
	}
}

function findBlood() {
	if (bloodBin.includes("/") || bloodBin.includes("\\")) {
		if (!existsSync(bloodBin)) throw new Error(`BLOOD_BIN not found: ${bloodBin}`);
		return bloodBin;
	}
	const which = spawnSync("which", [bloodBin], { encoding: "utf8" });
	if (which.status !== 0) {
		throw new Error(
			`Blood toolchain not found (${bloodBin}). Install Blood 0.0.25 or set BLOOD_BIN. See scripts/install-blood-ci.sh.`,
		);
	}
	return which.stdout.trim();
}

function ensureBinaries() {
	const names = ["blk-read", "blk-edit", "blk-write", "blk-find", "blk-grep"];
	const missing = names.filter((name) => {
		try {
			accessSync(join(root, "bin", name), constants.X_OK);
			return false;
		} catch {
			return true;
		}
	});
	if (missing.length === 0) return;
	findBlood();
	run("bash", ["scripts/build-blk.sh"]);
}

const wantBlood = mode === "all" || mode === "blood";
const wantBlk = mode === "all" || mode === "blk";
const wantRdd = mode === "all" || mode === "rdd";
if (!wantBlood && !wantBlk && !wantRdd) {
	console.error(`polyglot: unknown mode ${mode} (expected all|blood|blk|rdd)`);
	process.exit(2);
}

if (wantBlood) {
	findBlood();
	run("bash", ["scripts/build-blk.sh"]);
} else if (wantBlk) {
	ensureBinaries();
}

if (wantBlk) {
	run("bash", ["blk-toolkit/scripts/test_blk_toolkit.sh"]);
}

if (wantRdd) {
	run("python3", ["scripts/todo.py", "validate"], { cwd: join(root, "rdd") });
	run("python3", ["-m", "unittest", "discover", "-s", "scripts", "-p", "test_todo.py"], { cwd: join(root, "rdd") });
}
