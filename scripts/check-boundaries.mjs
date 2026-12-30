#!/usr/bin/env node
// Enforces module boundaries and the import graph:
// - plugin -> own files, shared/, lib/, node:* builtins, public Pi API
// - shared/ -> shared/, lib/, node:* builtins, public Pi API
// - lib/ -> lib/ and node:* builtins only (no runtime Pi dependency)
// - test/, scripts/, bench/ -> repository files, node:*, declared package deps
// - connect-timeout/dispatcher.ts -> the one declared runtime exception: undici
// External packages are deny-by-default; private dist/* paths and
// @earendil-works/pi-ai are rejected. Source files are parsed with the
// TypeScript compiler API, so comments and strings cannot fool the checker.
// Computed dynamic imports are rejected everywhere.
// The graph checks reject import cycles and require every shared/ module to
// be reachable from at least two different plugin zones.
import { existsSync, readdirSync, readFileSync } from "node:fs";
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
const TOOLING_ZONES = new Set(["test", "scripts", "bench"]);
const sourceExtensions = /\.(?:[cm]?[jt]s)$/;
const skippedDirs = new Set(["node_modules", ".git"]);
const ALLOWED_EXTERNAL = new Set(["@earendil-works/pi-coding-agent"]);
const ALLOWED_RUNTIME_EXCEPTIONS = new Map([["connect-timeout/dispatcher.ts", new Set(["undici"])]]);
const DECLARED_DEPENDENCIES = new Set([
	...Object.keys(pkg.dependencies ?? {}),
	...Object.keys(pkg.devDependencies ?? {}),
	...Object.keys(pkg.peerDependencies ?? {}),
]);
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

function normalizeRel(path) {
	return path.split(sep).join("/");
}

function isOutsideRepo(targetRel) {
	return targetRel === ".." || targetRel.startsWith("../");
}

function resolveRelativeTarget(relFile, spec) {
	return normalizeRel(relative(root, resolve(dirname(resolve(root, relFile)), spec)));
}

function externalAllowedLabel(zone, relFile = "") {
	if (zone === "lib") return "node:*";
	if (TOOLING_ZONES.has(zone)) return "declared package dependencies, node:*";
	const exceptions = ALLOWED_RUNTIME_EXCEPTIONS.get(normalizeRel(relFile));
	if (exceptions) return `public Pi API (${ALLOWED_EXTERNAL.values().next().value}), ${[...exceptions].join(", ")}, node:*`;
	return "@earendil-works/pi-coding-agent, node:*";
}

export function externalSpecifierAllowed(spec, zone = "roi", relFile = "") {
	if (spec.startsWith(ALLOWED_NODE_PREFIX)) return spec.length > ALLOWED_NODE_PREFIX.length;
	if (zone === "lib") return false;
	if (TOOLING_ZONES.has(zone)) return DECLARED_DEPENDENCIES.has(spec);
	if (ALLOWED_RUNTIME_EXCEPTIONS.get(normalizeRel(relFile))?.has(spec)) return true;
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
	const zone = normalizeRel(relFile).split("/")[0];
	const isSharedZone = zone === "shared";
	const isTooling = TOOLING_ZONES.has(zone);
	if (zone !== "lib" && !isSharedZone && !isTooling && !pluginSet.has(zone)) return [];
	const violations = [];
	const { specs, computedLines } = analyzeSource(relFile, source);
	for (const { spec, line } of specs) {
		const isRelative = spec.startsWith(".") || spec.startsWith("/");
		if (!isRelative) {
			if (!externalSpecifierAllowed(spec, zone, relFile)) {
				violations.push(
					`${relFile}:${line}: ${spec} — external import not in allowlist for ${zone} (allowed: ${externalAllowedLabel(zone, relFile)})`,
				);
			}
			continue;
		}
		const target = resolveRelativeTarget(relFile, spec);
		const targetZone = target.split("/")[0];
		const outsideRepo = isOutsideRepo(target);
		const allowed =
			!outsideRepo &&
			(isTooling ||
				(zone === "lib"
					? targetZone === "lib"
					: isSharedZone
						? targetZone === "shared" || targetZone === "lib"
						: targetZone === zone || targetZone === "shared" || targetZone === "lib"));
		if (allowed) continue;
		const allowedLabel =
			isTooling ? "repository files" : zone === "lib" ? "lib" : isSharedZone ? "shared or lib" : `${zone}, shared, or lib`;
		const reason = outsideRepo
			? "escapes repository"
			: pluginSet.has(targetZone) && targetZone !== zone && !isTooling
				? `crosses extension boundary ${zone} -> ${targetZone}`
				: `targets ${targetZone || "repository root"} instead of ${allowedLabel}`;
		violations.push(`${relFile}:${line}: ${spec} — ${reason}`);
	}
	for (const line of computedLines) {
		violations.push(`${relFile}:${line}: ${COMPUTED_MESSAGE}`);
	}
	return violations;
}

/**
 * Build the relative-import graph for the given source entries and return:
 * - cycles: back-edge cycles (including plugin/shared/lib)
 * - sharedIssues: shared/ modules reachable from fewer than two plugin zones
 */
export function analyzeGraph(entries) {
	const fileZones = new Map(entries.map(({ relFile }) => [normalizeRel(relFile), normalizeRel(relFile).split("/")[0]]));
	const edges = new Map();
	for (const { relFile, source } of entries) {
		const from = normalizeRel(relFile);
		const { specs } = analyzeSource(from, source);
		const targets = [];
		for (const { spec } of specs) {
			if (!spec.startsWith(".")) continue;
			const target = resolveRelativeTarget(from, spec);
			if (fileZones.has(target)) targets.push(target);
		}
		edges.set(from, targets);
	}

	const cycles = [];
	const state = new Map();
	const stack = [];
	const dfs = (node) => {
		state.set(node, 1);
		stack.push(node);
		for (const next of edges.get(node) ?? []) {
			const nextState = state.get(next) ?? 0;
			if (nextState === 0) {
				dfs(next);
			} else if (nextState === 1) {
				const start = stack.indexOf(next);
				cycles.push([...stack.slice(start), next].join(" -> "));
			}
		}
		stack.pop();
		state.set(node, 2);
	};
	for (const node of fileZones.keys()) {
		if ((state.get(node) ?? 0) === 0) dfs(node);
	}

	const graphPlugins = [...new Set([...fileZones.values()].filter((zone) => pluginSet.has(zone)))];
	const reachableByPlugin = new Map();
	for (const pluginZone of graphPlugins) {
		const start = [...fileZones.keys()].filter((file) => fileZones.get(file) === pluginZone);
		const reachable = new Set(start);
		const queue = [...start];
		while (queue.length > 0) {
			const current = queue.pop();
			for (const next of edges.get(current) ?? []) {
				if (reachable.has(next)) continue;
				reachable.add(next);
				queue.push(next);
			}
		}
		reachableByPlugin.set(pluginZone, reachable);
	}

	const sharedIssues = [];
	for (const [file, zone] of fileZones) {
		if (zone !== "shared") continue;
		const consumers = graphPlugins.filter((pluginZone) => reachableByPlugin.get(pluginZone)?.has(file));
		if (consumers.length < 2) sharedIssues.push({ relFile: file, consumers });
	}
	return { cycles, sharedIssues };
}

export function runSelfTest() {
	const cases = [
		["roi/example.ts", 'import "node:fs";', 0],
		["roi/example.ts", 'import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";', 0],
		["roi/example.ts", 'import { x } from "@earendil-works/pi-ai";', 1],
		["roi/example.ts", 'import { x } from "@earendil-works/pi-coding-agent/dist/core/x.js";', 1],
		["roi/example.ts", 'import { x } from "undici";', 1],
	["connect-timeout/dispatcher.ts", 'import * as undici from "undici";', 0],
	["connect-timeout/http.ts", 'import * as undici from "undici";', 1],
		["roi/example.ts", 'import "../lib/config.ts";', 0],
		["roi/example.ts", 'import "../shared/tool-output.ts";', 0],
		["handoff/example.ts", 'import "../shared/handoff-format.ts";', 0],
		["shared/example.ts", 'import "./tool-output.ts";', 0],
		["shared/example.ts", 'import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";', 0],
		["shared/example.ts", 'import { x } from "@earendil-works/pi-ai";', 1],
		["shared/example.ts", 'import "../../outside.ts";', 1],
		["shared/example.ts", 'import "../lib/config.ts";', 0],
		["shared/example.ts", 'import "../roi/stats.ts";', 1],
		["shared/example.ts", 'import "../test/helper.mjs";', 1],
		["lib/example.ts", 'import "../shared/tool-output.ts";', 1],
		["lib/example.ts", 'import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";', 1],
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
		["test/example.test.mjs", 'import { getPackageDir } from "@earendil-works/pi-coding-agent";', 0],
		["test/example.test.mjs", 'import { x } from "undici";', 0],
	["test/example.test.mjs", 'import { x } from "left-pad";', 1],
		["test/example.test.mjs", 'import "../shared/tool-output.ts";', 0],
		["test/example.test.mjs", 'import "../../outside.ts";', 1],
		["test/example.test.mjs", 'const mod = await import(spec);', 1],
		["scripts/example.mjs", 'import ts from "typescript";', 0],
		["scripts/example.mjs", 'import { x } from "undici";', 0],
	["scripts/example.mjs", 'import { x } from "left-pad";', 1],
		["scripts/example.mjs", 'const mod = await import(spec);', 1],
		["bench/run.mjs", 'import { estimateTokens } from "@earendil-works/pi-coding-agent";', 0],
		["bench/run.mjs", 'import { x } from "@earendil-works/pi-ai";', 1],
		["bench/run.mjs", 'const mod = await import(computedUrl);', 1],
		["bench/run.mjs", 'import "./tasks.mjs";', 0],
		["bench/run.mjs", 'import "../../outside.ts";', 1],
	];
	for (const [relFile, source, expected] of cases) {
		const actual = checkSource(relFile, source).length;
		if (actual !== expected) {
			throw new Error(`boundary self-test failed for ${relFile}: ${JSON.stringify(source)} expected ${expected} violation(s), got ${actual}`);
		}
	}

	const graphCases = [
		{
			name: "shared module used by two plugin zones",
			entries: {
				"roi/a.ts": 'import "../shared/s.ts";',
				"handoff/a.ts": 'import "../shared/s.ts";',
				"shared/s.ts": 'import "../lib/l.ts";',
				"lib/l.ts": "",
			},
			cycles: 0,
			sharedIssues: 0,
		},
		{
			name: "shared module reached transitively",
			entries: {
				"roi/a.ts": 'import "../shared/outer.ts";',
				"handoff/a.ts": 'import "../shared/outer.ts";',
				"shared/outer.ts": 'import "./inner.ts";',
				"shared/inner.ts": "",
			},
			cycles: 0,
			sharedIssues: 0,
		},
		{
			name: "shared module with one plugin zone",
			entries: {
				"roi/a.ts": 'import "../shared/s.ts";',
				"handoff/a.ts": "",
				"shared/s.ts": "",
			},
			cycles: 0,
			sharedIssues: 1,
		},
		{
			name: "shared module with no plugin zone",
			entries: { "shared/s.ts": "", "roi/a.ts": "" },
			cycles: 0,
			sharedIssues: 1,
		},
		{
			name: "cycle inside a plugin",
			entries: {
				"roi/a.ts": 'import "./b.ts";',
				"roi/b.ts": 'import "./a.ts";',
			},
			cycles: 1,
			sharedIssues: 0,
		},
		{
			name: "cycle across shared and lib",
			entries: {
				"roi/a.ts": 'import "../shared/s.ts";',
				"handoff/a.ts": 'import "../shared/s.ts";',
				"shared/s.ts": 'import "../lib/l.ts";',
				"lib/l.ts": 'import "../shared/s.ts";',
			},
			cycles: 1,
			sharedIssues: 0,
		},
	];
	for (const graphCase of graphCases) {
		const entries = Object.entries(graphCase.entries).map(([relFile, source]) => ({ relFile, source }));
		const result = analyzeGraph(entries);
		if (result.cycles.length !== graphCase.cycles || result.sharedIssues.length !== graphCase.sharedIssues) {
			throw new Error(
				`graph self-test failed (${graphCase.name}): expected ${graphCase.cycles} cycle(s) and ${graphCase.sharedIssues} shared issue(s), got ${result.cycles.length} and ${result.sharedIssues.length}`,
			);
		}
	}
	return cases.length + graphCases.length;
}

function main() {
	const checked = runSelfTest();
	const zones = [...new Set([...plugins, "shared", "lib", "test", "scripts", "bench"])];
	const files = [];
	for (const zone of zones) {
		const dir = join(root, zone);
		if (existsSync(dir)) files.push(...walk(dir));
	}

	const violations = [];
	const sourceEntries = [];
	const zoneCounts = new Map();
	for (const file of files) {
		const relFile = normalizeRel(relative(root, file));
		const source = readFileSync(file, "utf8");
		const zone = relFile.split("/")[0];
		zoneCounts.set(zone, (zoneCounts.get(zone) ?? 0) + 1);
		violations.push(...checkSource(relFile, source));
		if (pluginSet.has(zone) || zone === "shared" || zone === "lib") {
			sourceEntries.push({ relFile, source });
		}
	}

	const graph = analyzeGraph(sourceEntries);
	for (const cycle of graph.cycles) violations.push(`dependency cycle: ${cycle}`);
	for (const issue of graph.sharedIssues) {
		violations.push(
			`${issue.relFile}: shared module reachable from fewer than 2 plugin zones (${issue.consumers.length > 0 ? issue.consumers.join(", ") : "none"})`,
		);
	}

	if (violations.length > 0) {
		console.error("Plugin boundary violations:");
		for (const violation of violations) console.error(`  ${violation}`);
		process.exit(1);
	}

	const summary = zones.map((zone) => `${zone}:${zoneCounts.get(zone) ?? 0}`).join(", ");
	console.log(`Boundary self-test OK (${checked} cases)`);
	console.log(`Boundaries OK: ${files.length} files checked (${summary})`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
