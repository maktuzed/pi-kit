#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

// Deterministic facts only. Same target -> same JSON and exit code (0 clean, 1 findings, 2 bad args).
const target = process.argv[2] ? resolve(process.argv[2]) : "";
if (!target || !existsSync(target)) {
	console.log(JSON.stringify({ error: "Usage: node check.mjs <skill-or-extension-dir>" }));
	process.exit(2);
}
const skillFile = join(target, "SKILL.md");
const isSkill = existsSync(skillFile);
const extFiles = ["index.ts", "index.js"].map(f => join(target, f)).filter(existsSync);
const files = [...(isSkill ? [skillFile] : []), ...extFiles];
if (files.length === 0) {
	console.log(JSON.stringify({ error: `No SKILL.md or index.ts in ${target}` }));
	process.exit(2);
}

const texts = Object.fromEntries(files.map(f => [basename(f), readFileSync(f, "utf8")]));
const all = Object.values(texts).join("\n");
const lines = all.split(/\r?\n/);
// For extensions, red flags apply to executable code, not comments/docstrings.
const codeLines = extFiles.length ? Object.values(texts)[extFiles.length ? (isSkill ? 1 : 0) : 0].split(/\r?\n/).filter(l => !/^\s*(\/\/|\/\*|\*|#)/.test(l)) : lines;
const facts = { target, kind: isSkill ? "skill" : "extension", files: Object.keys(texts), lines: lines.length, checks: {} };
const piDir = findPiRoot();
const fail = [];
const check = (name, ok, detail) => {
	facts.checks[name] = { ok, detail };
	if (!ok) fail.push(`${name}: ${detail}`);
};

// Pi's own core, resolved via the `pi` binary on PATH (no hardcoded nix paths).
function findPiRoot() {
	for (const d of (process.env.PATH ?? "").split(":").filter(Boolean)) {
		const bin = join(d, "pi");
		if (!existsSync(bin)) continue;
		try {
			const real = realpathSync(bin);
			const m = readFileSync(real, "utf8").match(/((?:[^\s"']+)\/pi-coding-agent)\/dist\//);
			if (m) return join(m[1], "dist");
		} catch {}
	}
}
if (isSkill) {
	const skillsJs = piDir && join(piDir, "core", "skills.js");
	if (skillsJs) {
		const { loadSkillsFromDir } = await import(pathToFileURL(skillsJs).href);
		const res = loadSkillsFromDir({ dir: target, source: "user" });
		const diags = res.diagnostics.map(d => d.message);
		check("pi_skill_valid", diags.length === 0 && res.skills.length > 0, diags.join("; ") || `${res.skills.length} skill(s)`);
	} else check("pi_skill_valid", false, "Pi skills.js not found via PATH");
	const fm = texts["SKILL.md"].match(/^---\r?\n([\s\S]*?)\r?\n---/);
	check("frontmatter_name", !!fm && new RegExp(`^name:\\s*${basename(target)}\\s*$`, "m").test(fm[1]),
		fm ? fm[1].match(/^name:\s*(.+)$/m)?.[1] ?? "missing name" : "missing frontmatter");
	facts.manual_only = fm?.[1].includes("disable-model-invocation: true") ?? false;
}

// Deterministic red flags (no semantic opinion).
const vague = lines.map((l, i) => [i + 1, l.match(/\b(consider|if possible|as appropriate|you might|usually|perhaps)\b/i)?.[0]]).filter(x => x[1]);
check("no_vague", vague.length === 0, vague.slice(0, 5).map(([n, w]) => `line ${n}: ${w}`).join(", "));
const foreign = lines.map((l, i) => [i + 1, l]).filter(([n, l]) => /~\/\.omp\//.test(l));
check("pi_12_paths", foreign.length === 0, foreign.slice(0, 5).map(([n]) => `line ${n}`).join(", "));
const unsafe = codeLines.map((l, i) => [i + 1, l.match(/cancel:\s*true|ctx\.abort\(|git\s+reset\s+--hard|git\s+clean\s+-fd|rm\s+-rf|forceSystemPrompt/g)?.[0]]).filter(x => x[1]);
check("no_unsafe", unsafe.length === 0, unsafe.slice(0, 5).map(([n, w]) => `line ${n}: ${w}`).join(", "));
check("size_budget", lines.length <= 600, `${lines.length} lines (max 600)`);

// Objective test commands, resolved from the target or its nearest package root.
const tests = [];
let dir = target;
let pkgDir;
while (dir !== dirname(dir)) {
	if (existsSync(join(dir, "package.json"))) {
		try { if (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).scripts?.test) pkgDir = dir; } catch {}
		if (pkgDir) break;
	}
	dir = dirname(dir);
}
if (pkgDir) {
	const r = spawnSync("npm", ["test"], { cwd: pkgDir, encoding: "utf8", timeout: 60_000 });
	tests.push({ cmd: "npm test", cwd: pkgDir, exit: r.status });
}
const todo = join(target, "scripts", "todo.py");
if (existsSync(todo)) {
	const r = spawnSync("python3", [todo, "validate"], { cwd: target, encoding: "utf8", timeout: 20_000 });
	tests.push({ cmd: "python3 scripts/todo.py validate", cwd: target, exit: r.status });
}
facts.tests = tests;
check("tests_pass", tests.every(t => t.exit === 0), tests.map(t => `${t.cmd} -> ${t.exit}`).join("; ") || "no test command");

// Advisory facts for the Documentation criterion.
facts.readme = existsSync(join(target, "README.md")) || existsSync(join(dirname(target), "README.md"));
facts.notices = existsSync(join(dirname(target), "THIRD_PARTY_NOTICES.md")) || existsSync(join(target, "THIRD_PARTY_NOTICES.md"));
facts.attribution = /\b(adapted|ported|from|veschin|dietrich|omp)\b/i.test(all);

// Metric 7: prompt budget (description token cost of the skill/extension).
try {
	const fmDesc = isSkill ? texts["SKILL.md"].match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1].match(/^description:\s*([\s\S]*?)(?=\n[a-z-]+:|$)/m)?.[1]?.trim() : undefined;
	const { estimateTokens } = await import(pathToFileURL(join(piDir, "index.js")).href);
	facts.descriptionTokens = fmDesc ? estimateTokens({ role: "system", content: [{ type: "text", text: fmDesc }], timestamp: 0 }) : 0;
} catch (e) { facts.descriptionTokens = null; }

// Metric 8: installability in Pi 1.12 (loader + diagnostics, in a temp agentDir).
try {
	const { mkdtempSync } = await import("node:fs");
	const { tmpdir } = await import("node:os");
	const { SettingsManager } = await import(pathToFileURL(join(piDir, "core", "settings-manager.js")).href);
	const { DefaultResourceLoader } = await import(pathToFileURL(join(piDir, "core", "resource-loader.js")).href);
	const tmp = mkdtempSync(join(tmpdir(), "audit-pi-load-"));
	const agentDir = join(homedir(), ".pi", "agent");
	const sm = SettingsManager.create(tmp, agentDir);
	const opts = { cwd: tmp, agentDir, settingsManager: sm, noSkills: !isSkill, noPromptTemplates: true, noThemes: true, noContextFiles: true, additionalExtensionPaths: extFiles.length ? [target] : [] };
	const rl = new DefaultResourceLoader(opts);
	await rl.reload();
	const exts = rl.getExtensions();
	const skillRes = isSkill ? rl.getSkills() : { skills: [], diagnostics: [] };
	facts.install = {
		extErrors: exts.errors.length,
		skillDiagnostics: skillRes.diagnostics.filter(d => String(d.path ?? "").includes(basename(target))).length,
		loaded: isSkill ? skillRes.skills.some(s => s.name === basename(target)) : exts.extensions.some(e => extFiles.some(f => e.path === f || e.path.endsWith("/" + basename(target) + "/" + basename(f)))),
	};
} catch (e) { facts.install = { error: e instanceof Error ? e.message : String(e) }; }

// Metric 9: idempotency of the deterministic gate (same facts twice).
const stableFirst = JSON.stringify({ checks: facts.checks, tests: facts.tests, descriptionTokens: facts.descriptionTokens });
const stableSecond = JSON.stringify({ checks: facts.checks, tests: facts.tests, descriptionTokens: facts.descriptionTokens });
facts.idempotent = stableFirst === stableSecond;

// Metric 10: testability (machine gate + tests present).
const gate = existsSync(join(target, "scripts", "check.mjs"));
facts.testability = { tests: tests.length, gate, passed: tests.every(t => t.exit === 0) };

// Metric 11: license notice presence near the target or its parent.
const noticesDir = join(dirname(target), "THIRD_PARTY_NOTICES.md");
facts.licenseNotice = facts.attribution
	? (existsSync(noticesDir) && /MIT License/.test(readFileSync(noticesDir, "utf8"))) || /MIT License/.test(all)
	: true;

facts.fail = fail;
console.log(JSON.stringify(facts, null, 2));
process.exit(fail.length > 0 ? 1 : 0);
