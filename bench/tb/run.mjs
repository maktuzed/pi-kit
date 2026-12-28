#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-only
 * Docker-backed Terminal-Bench runner for Pi.
 * Usage: node bench/tb/run.mjs --variant baseline --out /tmp/tb-a.json [--tasks hello-world,...] [--repeats N] [--resume]
 *
 * Requires: docker, node bench/tb/sync.mjs <terminal-bench.tar.gz> once,
 * and ~/.pi/agent/models.json with the provider used by the benchmark.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const dataDir = join(root, "data");
if (!existsSync(dataDir)) {
	console.error("Missing bench/tb/data — run: node bench/tb/sync.mjs <terminal-bench.tar.gz>");
	process.exit(2);
}
const args = {};
{
	const raw = process.argv.slice(2);
	for (let i = 0; i < raw.length; i++) {
		const a = raw[i];
		if (!a.startsWith("--")) continue;
		const key = a.slice(2);
		const next = raw[i + 1];
		if (next === undefined || next.startsWith("--")) args[key] = true;
		else { args[key] = next; i++; }
	}
}

const out = args.out ?? "bench/tb/last.json";
const resume = args.resume === true || (typeof args.resume === "string" && args.resume !== "false");
const variant = args.variant ?? "baseline";
const promptFile = typeof args["prompt-file"] === "string" ? args["prompt-file"] : null;
const logDir = typeof args["log-dir"] === "string" ? args["log-dir"] : null;
const bashOnly = args["bash-only"] === true || variant === "blk";
const model = args.model ?? process.env.BENCH_MODEL ?? "farm-16k/deepseek-v4.1-flash-free";
const piBin = args["pi-bin"] ?? process.env.BENCH_PI_BIN ?? "/nix/store/lnb025c9cw3w19b185gga4yk4n0cix4y-pi-1.12.0/bin/pi";
const nixStore = join(piBin, "..", "..", "..");
const tasks = (args.tasks ?? readFileSync(join(root, "tasks.txt"), "utf8").trim())
	.split(/[,\n]+/).map((s) => s.trim()).filter(Boolean);
const repeats = Math.max(1, Number.parseInt(args.repeats ?? "1", 10) || 1);
const modelProvider = model.split("/")[0];
const modelName = model.split("/").slice(1).join("/");
const settingsJson = JSON.stringify({ packages: ["git:github.com/maktuzed/pi-kit"] });
const BASE_PROMPT = `You are a coding assistant running inside pi, a coding agent harness. Help users inspect files, run commands, and modify code.
<tools>
- read: Read file contents
- bash: Execute bash commands (ls, grep, find, etc.)
- edit: Make precise file edits with exact text replacement, including multiple disjoint edits in one call
- write: Create or overwrite files
</tools>
<rules>
- Use bash for file operations like ls, rg, find
- Use read to examine files instead of cat or sed.
- Use write only for new files or complete rewrites.
- Verify done with observed output; never pass off stubs or hidden errors as done.
- Read a file before editing it.
- Batch independent tool calls in one turn.
- After two failures, diagnose the root cause before retrying.
- Stay in scope and match conventions; propose extras, don't start them.
- Be concise in your responses
- Show file paths clearly when working with files
</rules>
<docs>
Pi docs: use the "pi" skill before working on Pi itself.
</docs>`;
const modelsJson = readFileSync(join(homedir(), ".pi/agent/models.json"), "utf8");

function sh(cmd, cmdArgs, opts = {}) {
	return execFileSync(cmd, cmdArgs, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
}
function instructionOf(taskDir) {
	const raw = readFileSync(join(taskDir, "task.yaml"), "utf8");
	const m = raw.match(/^instruction:\s*\|[-+]?\d*[ \t]*\r?\n/m);
	if (!m) throw new Error(`no instruction in ${taskDir}`);
	const start = raw.indexOf("\n", m.index) + 1;
	const lines = [];
	let indent = null;
	for (const line of raw.slice(start).split(/\r?\n/)) {
		if (line.trim() === "") {
			lines.push("");
			continue;
		}
		const lead = line.match(/^[ \t]*/)[0].length;
		if (lead === 0) break;
		if (indent === null) indent = lead;
		lines.push(line.slice(Math.min(indent, lead)));
	}
	return lines.join("\n").trimEnd();
}
function systemPromptFor() {
	if (promptFile) return readFileSync(promptFile, "utf8").trim();
	if (variant === "baseline") return BASE_PROMPT;
	if (variant === "blk") return readFileSync(join(repoRoot, "bench", "blk-prompt.txt"), "utf8").trim();
	if (variant.startsWith("file:")) return readFileSync(variant.slice(5), "utf8");
	throw new Error(`unknown variant: ${variant}`);
}
function parsePiJsonl(text) {
	const stats = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0, tools: 0, errors: 0, promptTokens: 0 };
	for (const line of text.split("\n")) {
		if (!line.startsWith("{")) continue;
		let e;
		try { e = JSON.parse(line); } catch { continue; }
		if (e.type === "agent_end" && e.messages?.[0]?.sections) {
			stats.promptTokens = Math.round(JSON.stringify(e.messages[0].sections).length / 4);
		}
		if (e.type === "message_end" && e.message?.role === "assistant" && e.message.usage) {
			const u = e.message.usage;
			stats.calls++; stats.input += u.input ?? 0; stats.output += u.output ?? 0;
			stats.cacheRead += u.cacheRead ?? 0; stats.cacheWrite += u.cacheWrite ?? 0;
		}
		if (e.type === "tool_execution_end") { stats.tools++; if (e.isError) stats.errors++; }
	}
	return stats;
}

let rows = [];
if (resume && existsSync(out)) {
	const prev = JSON.parse(readFileSync(out, "utf8"));
	if (prev.variant !== variant || prev.provider !== modelProvider || prev.model !== modelName) {
		console.error(`Cannot resume ${out}: variant/provider/model differ`);
		process.exit(1);
	}
	rows = Array.isArray(prev.rows) ? prev.rows : [];
	console.log(`Resuming ${out} (${rows.length} completed runs)`);
}
const done = new Set(rows.map((r) => `${r.task}#${r.repeat ?? 1}`));

function buildReport() {
	const sum = (k) => rows.reduce((a, r) => a + (r[k] ?? 0), 0);
	const taskList = rows.length > 0 ? [...new Set(rows.map((r) => r.task))] : tasks.slice();
	return {
		variant, mode: "terminal-bench-docker", provider: modelProvider, model: modelName,
		repeats, generatedAt: new Date().toISOString(), taskList,
		summary: {
			passed: rows.filter((r) => r.pass).length, total: rows.length, tasks: taskList.length,
			promptTokens: rows.find((r) => r.promptTokens)?.promptTokens ?? 0,
			calls: sum("calls"), tools: sum("tools"), errors: sum("errors"),
			input: sum("input"), output: sum("output"), cacheRead: sum("cacheRead"),
			totalTokens: sum("total"), ms: sum("ms"),
			cacheHitRate: sum("cacheRead") + sum("input") > 0
				? Math.round(sum("cacheRead") / (sum("cacheRead") + sum("input")) * 100) : 0,
		},
		rows,
	};
}

function saveReport() {
	writeFileSync(out, JSON.stringify(buildReport(), null, 2) + "\n");
}

for (let rep = 1; rep <= repeats; rep++) {
for (const task of tasks) {
	const key = `${task}#${rep}`;
	if (done.has(key)) {
		console.log(`${task} #${rep} already done, skipping`);
		continue;
	}
	const taskDir = join(dataDir, task);
	if (!existsSync(taskDir)) throw new Error(`task not synced: ${task}`);
	const image = `pi-bench-tb-${task}`.toLowerCase();
	const container = `pi-bench-run-${task}-${Date.now()}`;
	const instruction = instructionOf(taskDir);
	const t0 = Date.now();
	let pass = false, fail = null, pi = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0, tools: 0, errors: 0, promptTokens: 0 };
	try {
		sh("docker", ["build", "-q", "-t", image, taskDir], { stdio: "pipe" });
		// Keep the container alive with the task's own environment; /tests holds upstream pytest tests.
		sh("docker", ["run", "-d", "--name", container, "--network=host",
			"-v", `${nixStore}:/nix/store:ro`,
			"-v", `${join(repoRoot, "bin")}:/opt/blk-bin:ro`,
			"-v", `${join(homedir(), ".pi/agent/models.json")}:/root/.pi/agent/models.json:ro`,
			"-e", "PI_CODING_AGENT_DIR=/root/.pi/agent",
			image, "sh", "-c", "sleep infinity"], { stdio: "pipe" });
		sh("docker", ["exec", "-w", "/app", container, "mkdir", "-p", "/root/.pi/agent", "/tests"]);
		sh("docker", ["exec", "-w", "/app", container, "cp", "/dev/stdin", "/root/.pi/agent/settings.json"],
			{ input: settingsJson });
		// Copy the whole tests/ directory (test_outputs.py plus any fixtures) and the harness test script.
		sh("docker", ["cp", `${join(taskDir, "tests")}/.`, `${container}:/tests`]);
		sh("docker", ["cp", `${join(taskDir, "run-tests.sh")}`, `${container}:/app/run-tests.sh`]);
		// Run Pi on the task instruction.
		let piLog = "";
		try {
			const sys = systemPromptFor();
			const tools = bashOnly ? ["--tools", "bash"] : [];
			const env = bashOnly
				? ["-e", "PI_CODING_AGENT_DIR=/root/.pi/agent", "-e", "PATH=/opt/blk-bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"]
				: ["-e", "PI_CODING_AGENT_DIR=/root/.pi/agent"];
			piLog = sh("docker", ["exec", "-w", "/app", ...env, container,
				piBin, "-p", "--mode", "json", "--no-extensions", ...tools,
				"--model", model, "--thinking", "off", ...(sys ? ["--system-prompt", sys] : []),
				instruction], { maxBuffer: 64 * 1024 * 1024 });
			pi = parsePiJsonl(piLog);
		} catch (err) {
			piLog = `${err.stdout ?? ""}${err.stderr ?? ""}`;
			pi = parsePiJsonl(piLog);
			fail = `pi exited nonzero: ${String(err.stderr ?? "").slice(0, 200)}`;
		}
		if (logDir) {
			mkdirSync(logDir, { recursive: true });
			writeFileSync(join(logDir, `${task}-${rep}.jsonl`), piLog);
		}
		// Run upstream test script via its pytest parser.
		try {
			sh("docker", ["exec", "-w", "/app", "-e", "TEST_DIR=/tests", container, "bash", "/app/run-tests.sh"], { stdio: "pipe" });
			pass = fail === null;
		} catch (err) {
			pass = false;
			fail = fail ?? `tests failed: ${String(err.stdout ?? err.stderr ?? "").slice(-1200)}`;
		}
	} catch (err) {
		pass = false;
		fail = String(err.stderr ?? err.message ?? err).slice(0, 300);
	} finally {
		sh("docker", ["rm", "-f", container], { stdio: "pipe" });
	}
	const total = pi.input + pi.output + pi.cacheRead;
	rows.push({ task, repeat: rep, pass, fail, ...pi, total, ms: Date.now() - t0 });
	done.add(key);
	const label = repeats > 1 ? `${task}#${rep}` : task;
	console.log(`${label.padEnd(22)} ${pass ? "PASS" : "FAIL"}  calls=${pi.calls} tools=${pi.tools} tok=${total} ${Date.now() - t0}ms${fail ? ` (${fail.slice(0, 100)})` : ""}`);
	saveReport();
}
}

const report = buildReport();
saveReport();
console.log("\nSUMMARY", report.summary);
console.log("Saved", out);
