#!/usr/bin/env node
// Enforces the plugin boundary rule: each extension may import only its own
// files, shared/ domain modules, lib/ infrastructure, node:* builtins, and the
// public Pi API. shared/ may import only shared/ and lib/; lib/ may import only
// lib/. External packages are deny-by-default; private dist/* paths and
// @earendil-works/pi-ai are rejected. Source files are parsed with the
// TypeScript compiler API, so comments and strings cannot fool the checker and
// computed dynamic imports are rejected.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const extensionEntries = Array.isArray(pkg.pi?.extensions) ? pkg.pi.extensions : [];
const plugins = extensionEntries
	.map((entry) => String(entry).replace(/^\.\//, "").split(/[\\/]/)[0])
	.filter(Boolean);
if (plugins.length === 0) {
	console.error("boundaries: package.json has no pi.extensions entries");
	process.exit(1);
}

const pluginSet = new Set(plugins);
const sourceExtensions = /\.(?:[cm]?[jt]s)$/;
const skippedDirs = new Set(["node_modules", ".git"]);
const ALLOWED_EXTERNAL = new Set(["@earendil-works/pi-coding-agent"]);
const ALLOWED_NODE_PREFIX = "node:";
const COMPUTED_MESSAGE = "computed import/require — static boundary checker cannot verify it";

const scriptKinds = {
	".ts": ts.ScriptKind.TS,
	".mts": ts.ScriptKind.TS,
	".cts": ts.ScriptKind.TS,
	".tsx": ts.ScriptKind.TSX,
	".js": ts.ScriptKind.JS,
	".mjs": ts.ScriptKind.JS,
	".cjs": ts.ScriptKind.JS,
	".jsx": ts.ScriptKind.JSX,
};

function scriptKindFor(relFile) {
	return scriptKinds[extname(relFile)] ?? ts.ScriptKind.TS;
}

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

export function externalSpecifierAllowed(spec) {
	if (spec.startsWith(ALLOWED_NODE_PREFIX)) return spec.length > ALLOWED_NODE_PREFIX.length;
	return ALLOWED_EXTERNAL.has(spec);
}

function analyzeSource(relFile, source) {
	const sourceFile = ts.createSourceFile(
		relFile,
		source,
		ts.ScriptTarget.Latest,
		true,
		scriptKindFor(relFile),
	);
	const specs = [];
	const computedLines = new Set();

	const lineOf = (node) => sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
	const addSpec = (spec, node) => {
		specs.push({ spec, line: lineOf(node) });
	};
	const addLiteralOrComputed = (expression, node) => {
		if (expression && ts.isStringLiteralLike(expression)) addSpec(expression.text, node);
		else computedLines.add(lineOf(node));
	};

	const visit = (node) => {
		if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
			if (node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
				addSpec(node.moduleSpecifier.text, node);
			}
		} else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
			addLiteralOrComputed(node.moduleReference.expression, node);
		} else if (ts.isImportTypeNode(node)) {
			const argument = node.argument;
			if (ts.isLiteralTypeNode(argument)) addLiteralOrComputed(argument.literal, node);
			else computedLines.add(lineOf(node));
		} else if (ts.isCallExpression(node)) {
			const callsDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
			const callsRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
			if (callsDynamicImport || callsRequire) {
				addLiteralOrComputed(node.arguments[0], node);
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(sourceFile);
	return { specs, computedLines: [...computedLines] };
}

export function extractSpecifiers(source) {
	return analyzeSource("source.ts", source).specs;
}

export function checkSource(relFile, source) {
	const zone = relFile.split("/")[0];
	const isSharedZone = zone === "shared";
	if (zone !== "lib" && !isSharedZone && !pluginSet.has(zone)) return [];
	const violations = [];
	const { specs, computedLines } = analyzeSource(relFile, source);
	for (const { spec, line } of specs) {
		const isRelative = spec.startsWith(".") || spec.startsWith("/");
		if (!isRelative) {
			if (!externalSpecifierAllowed(spec)) {
				violations.push(
					`${relFile}:${line}: ${spec} — external import not in allowlist (allowed: ${ALLOWED_EXTERNAL.size ? [...ALLOWED_EXTERNAL].join(", ") : "none"}, node:*)`,
				);
			}
			continue;
		}
		const target = relative(root, resolve(dirname(resolve(root, relFile)), spec)).split(sep).join("/");
		const targetZone = target.split("/")[0];
		const outsideRepo = target.startsWith("..");
		const allowed =
			!outsideRepo &&
			(zone === "lib"
				? targetZone === "lib"
				: isSharedZone
					? targetZone === "shared" || targetZone === "lib"
					: targetZone === zone || targetZone === "shared" || targetZone === "lib");
		if (allowed) continue;
		const allowedLabel =
			zone === "lib" ? "lib" : isSharedZone ? "shared or lib" : `${zone}, shared, or lib`;
		const reason = outsideRepo
			? "escapes repository"
			: pluginSet.has(targetZone) && targetZone !== zone
				? `crosses extension boundary ${zone} -> ${targetZone}`
				: `targets ${targetZone || "repository root"} instead of ${allowedLabel}`;
		violations.push(`${relFile}:${line}: ${spec} — ${reason}`);
	}
	for (const line of computedLines) {
		violations.push(`${relFile}:${line}: ${COMPUTED_MESSAGE}`);
	}
	return violations;
}

export function runSelfTest() {
	const cases = [
		["roi/example.ts", 'import "node:fs";', 0],
		["roi/example.ts", 'import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";', 0],
		["roi/example.ts", 'import { x } from "@earendil-works/pi-ai";', 1],
		["roi/example.ts", 'import { x } from "@earendil-works/pi-coding-agent/dist/core/x.js";', 1],
		["roi/example.ts", 'import { x } from "undici";', 1],
		["roi/example.ts", 'import "../lib/config.ts";', 0],
		["roi/example.ts", 'import "../shared/blk-command.ts";', 0],
		["handoff/example.ts", 'import "../shared/handoff-format.ts";', 0],
		["shared/example.ts", 'import "./blk-command.ts";', 0],
		["shared/example.ts", 'import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";', 0],
		["shared/example.ts", 'import { x } from "@earendil-works/pi-ai";', 1],
		["shared/example.ts", 'import "../../outside.ts";', 1],
		["shared/example.ts", 'import "../lib/config.ts";', 0],
		["shared/example.ts", 'import "../roi/stats.ts";', 1],
		["lib/example.ts", 'import "../shared/blk-command.ts";', 1],
		["roi/example.ts", 'import "../handoff/index.ts";', 1],
		["compaction-plus/example.ts", 'import "../roi/index.ts";', 1],
		["lib/example.ts", 'import "../roi/stats.ts";', 1],
		["lib/example.ts", 'import "./config.ts";', 0],
		["roi/example.ts", 'import "../../outside.ts";', 1],
		["roi/example.ts", 'export * from "@earendil-works/pi-ai";', 1],
		["roi/example.ts", 'import x = require("undici");', 1],
		["roi/example.ts", 'const m = await import("@earendil-works/pi-ai");', 1],
		["roi/example.ts", 'const m = await import("node:path");', 0],
		["roi/example.ts", 'const m = await import(`node:path`);', 0],
		["roi/example.ts", 'const fs = require("fs");', 1],
		["roi/example.ts", 'const fs = require("node:fs");', 0],
		["roi/example.ts", 'const mod = await import(spec);', 1],
		["roi/example.ts", 'const mod = require(name);', 1],
		["roi/example.ts", 'const mod = await import(`./${name}.ts`);', 1],
		["roi/example.ts", 'const mod = await import("./" + name);', 1],
		["roi/example.ts", 'type X = import("@earendil-works/pi-ai").X;', 1],
		["roi/example.ts", 'type Y = import("node:fs").Stats;', 0],
		["roi/example.ts", '// import "undici"\nconst s = \'require("undici")\';\n', 0],
	];
	for (const [relFile, source, expected] of cases) {
		const actual = checkSource(relFile, source).length;
		if (actual !== expected) {
			throw new Error(`boundary self-test failed for ${relFile}: ${JSON.stringify(source)} expected ${expected} violation(s), got ${actual}`);
		}
	}
	return cases.length;
}

function main() {
	const checked = runSelfTest();
	const files = [];
	for (const plugin of plugins) files.push(...walk(join(root, plugin)));
	files.push(...walk(join(root, "shared")));
	files.push(...walk(join(root, "lib")));

	const violations = [];
	for (const file of files) {
		const relFile = relative(root, file).split(sep).join("/");
		violations.push(...checkSource(relFile, readFileSync(file, "utf8")));
	}

	if (violations.length > 0) {
		console.error("Plugin boundary violations:");
		for (const violation of violations) console.error(`  ${violation}`);
		process.exit(1);
	}

	console.log(`Boundary self-test OK (${checked} cases)`);
	console.log(`Plugin boundaries OK: ${files.length} files checked (${plugins.join(", ")}, shared, lib)`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
