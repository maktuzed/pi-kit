#!/usr/bin/env node
// Project style gate: tabs, LF, final newline, no trailing whitespace. Keeps
// extension sources, lib/, scripts and tests consistent without a heavy
// formatter dependency.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const extensionEntries = Array.isArray(pkg.pi?.extensions) ? pkg.pi.extensions : [];
const pluginDirs = extensionEntries
	.map((entry) => String(entry).replace(/^\.\//, "").split(/[\\/]/)[0])
	.filter(Boolean);
const skippedDirs = new Set(["node_modules", ".git"]);
const sourceExtensions = /\.(?:[cm]?[jt]s)$/;

function walk(dir) {
	const files = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (skippedDirs.has(entry.name)) continue;
		const full = join(dir, entry.name);
		if (entry.isDirectory()) files.push(...walk(full));
		else if (entry.isFile() && sourceExtensions.test(entry.name)) files.push(full);
	}
	return files;
}

export function checkStyle(relFile, source) {
	const violations = [];
	if (source.includes("\r")) violations.push(`${relFile}: CRLF line endings (use LF)`);
	if (!source.endsWith("\n")) violations.push(`${relFile}: missing final newline`);
	const lines = source.split("\n");
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const lineNo = i + 1;
		if (/[ \t]+$/.test(line)) {
			violations.push(`${relFile}:${lineNo}: trailing whitespace`);
		}
		const leading = /^[ \t]*/.exec(line)?.[0] ?? "";
		// JSDoc continuation lines are the one allowed place for a leading space.
		const isDocContinuation = /^\s*\*/.test(line);
		if (leading.includes(" ") && !isDocContinuation) {
			violations.push(`${relFile}:${lineNo}: use tabs for indentation`);
		}
	}
	return violations;
}

export function runSelfTest() {
	const cases = [
		["roi/example.ts", "const a = 1;\n", 0],
		["roi/example.ts", "const a = 1; \n", 1],
		["roi/example.ts", "  const a = 1;\n", 1],
		["roi/example.ts", "const a = 1;\r\n", 1],
		["roi/example.ts", "const a = 1;", 1],
		["roi/example.ts", "/**\n * docs\n */\n", 0],
	];
	for (const [relFile, source, maxViolations] of cases) {
		const count = checkStyle(relFile, source).length;
		if (maxViolations === 0 ? count !== 0 : count === 0) {
			throw new Error(`style self-test failed for ${JSON.stringify(source)}: got ${count} violation(s)`);
		}
	}
	return cases.length;
}

function main() {
	const checkedCases = runSelfTest();
	const roots = [...new Set([...pluginDirs, "shared", "lib", "scripts", "test"])];
	const files = [];
	for (const dir of roots) {
		const full = join(root, dir);
		if (existsSync(full)) files.push(...walk(full));
	}
	const rootTest = join(root, "test.mjs");
	if (existsSync(rootTest)) files.push(rootTest);

	const violations = [];
	for (const file of files) {
		const relFile = relative(root, file).split(sep).join("/");
		violations.push(...checkStyle(relFile, readFileSync(file, "utf8")));
	}
	if (violations.length > 0) {
		console.error("Style violations:");
		for (const violation of violations) console.error(`  ${violation}`);
		process.exit(1);
	}
	console.log(`Style self-test OK (${checkedCases} cases)`);
	console.log(`Style OK: ${files.length} files checked`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
