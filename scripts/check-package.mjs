#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-only
 * Verify the packed package contents and offline `pi install`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const temp = mkdtempSync(join(tmpdir(), "pi-kit-package-"));

function fail(message) {
	throw new Error(`package smoke failed: ${message}`);
}

function run(command, args, options = {}) {
	const result = spawnSync(command, args, { encoding: "utf8", ...options });
	if (result.status !== 0) {
		fail(`${command} ${args.join(" ")} exited ${result.status}\n${result.stdout}\n${result.stderr}`);
	}
	return result;
}

try {
	const pack = run("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", temp], { cwd: root });
	const packed = JSON.parse(pack.stdout);
	const info = Array.isArray(packed) ? packed[0] : packed;
	if (typeof info?.filename !== "string") fail(`npm pack returned no filename: ${pack.stdout}`);
	for (const file of info.files ?? []) {
		const filePath = typeof file === "string" ? file : file?.path;
		if (typeof filePath === "string" && (/(^|\/)__pycache__\//.test(filePath) || filePath.endsWith(".pyc"))) {
			fail(`unexpected Python cache in tarball: ${filePath}`);
		}
		if (typeof filePath === "string" && /^bin(?:\/|$)/.test(filePath)) {
			fail(`unexpected CLI binary in tarball: ${filePath}`);
		}
	}
	const tarball = join(temp, info.filename);
	run("tar", ["-xzf", tarball, "-C", temp]);
	const pkg = join(temp, "package");
	const manifest = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
	if (!existsSync(join(pkg, "CHANGELOG.md"))) fail("CHANGELOG.md missing from tarball");
	if (manifest.bin !== undefined) fail("manifest should not expose CLI binaries");
	for (const skill of ["rdd", "ponytail", "write-a-skill"]) {
		if (!existsSync(join(pkg, skill, "SKILL.md"))) fail(`skill ${skill}/SKILL.md missing from tarball`);
	}

	const piPackageDir = resolve(root, "node_modules/@earendil-works/pi-coding-agent");
	const piManifest = JSON.parse(readFileSync(join(piPackageDir, "package.json"), "utf8"));
	const binEntry = typeof piManifest.bin === "string" ? piManifest.bin : piManifest.bin?.pi;
	if (typeof binEntry !== "string") fail("Pi package exposes no pi binary");
	const cli = resolve(piPackageDir, binEntry);
	const agentDir = join(temp, "agent");
	mkdirSync(agentDir, { recursive: true });
	run(process.execPath, [cli, "--agent-dir", agentDir, "install", pkg], {
		cwd: temp,
		env: { ...process.env, PI_CODING_AGENT_DIR: agentDir, PI_OFFLINE: "1" },
	});
	const settingsPath = join(agentDir, "settings.json");
	if (!existsSync(settingsPath)) fail("pi install did not write settings.json");
	const installed = JSON.parse(readFileSync(settingsPath, "utf8"));
	const packages = Array.isArray(installed.packages) ? installed.packages : [];
	const hasPackage = packages.some((entry) => {
		const source = typeof entry === "string" ? entry : entry?.source ?? entry?.path;
		return typeof source === "string" && (source.includes("package") || source.includes(temp));
	});
	if (!hasPackage) fail(`pi install did not register the package: ${JSON.stringify(installed.packages)}`);
	console.log(`package smoke ok: ${info.filename} (${info.files?.length ?? "?"} files), pi install verified`);
} finally {
	rmSync(temp, { recursive: true, force: true });
}
