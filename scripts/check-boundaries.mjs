#!/usr/bin/env node
// Enforces the plugin boundary rule: each extension may import only its own
// files and the shared lib/ layer; lib/ may import only lib/.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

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

const files = [];
for (const plugin of plugins) files.push(...walk(join(root, plugin)));
files.push(...walk(join(root, "lib")));

const fromPattern = /\b(?:import|export)\s+(?:type\s+)?(?:[^;"']|\n)*?\bfrom\s*["']([^"']+)["']/g;
const sideEffectPattern = /\bimport\s+["']([^"']+)["']/g;
const dynamicPattern = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
const dynamicTemplatePattern = /\bimport\s*\(\s*`([^`$\\]*)`\s*\)/g;
const requirePattern = /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;

function lineAt(source, index) {
	return source.slice(0, index).split("\n").length;
}

function relativeSpecs(source) {
	const specs = [];
	for (const pattern of [
		fromPattern,
		sideEffectPattern,
		dynamicPattern,
		dynamicTemplatePattern,
		requirePattern,
	]) {
		pattern.lastIndex = 0;
		for (const match of source.matchAll(pattern)) {
			const spec = match[1];
			if (typeof spec === "string" && (spec.startsWith(".") || spec.startsWith("/"))) {
				specs.push({ spec, line: lineAt(source, match.index ?? 0) });
			}
		}
	}
	return specs;
}

const violations = [];
for (const file of files) {
	const relFile = relative(root, file).split(sep).join("/");
	const zone = relFile.split("/")[0];
	if (zone !== "lib" && !pluginSet.has(zone)) continue;
	const source = readFileSync(file, "utf8");
	for (const { spec, line } of relativeSpecs(source)) {
		const target = relative(root, resolve(dirname(file), spec)).split(sep).join("/");
		const targetZone = target.split("/")[0];
		const outsideRepo = target.startsWith("..");
		const allowed =
			!outsideRepo &&
			(zone === "lib" ? targetZone === "lib" : targetZone === zone || targetZone === "lib");
		if (allowed) continue;
		const reason = outsideRepo
			? "escapes repository"
			: pluginSet.has(targetZone) && targetZone !== zone
				? `crosses extension boundary ${zone} -> ${targetZone}`
				: `targets ${targetZone || "repository root"} instead of ${zone === "lib" ? "lib" : `${zone} or lib`}`;
		violations.push(`${relFile}:${line}: ${spec} — ${reason}`);
	}
}

if (violations.length > 0) {
	console.error("Plugin boundary violations:");
	for (const violation of violations) console.error(`  ${violation}`);
	process.exit(1);
}

console.log(`Plugin boundaries OK: ${files.length} files checked (${plugins.join(", ")}, lib)`);
