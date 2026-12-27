#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-only
 * Deterministic A/B runner: real AgentSession + real tools + configurable system prompt loadout.
 * Usage: node bench/run.mjs --out /tmp/bench-baseline.json [--variant baseline|omp-lite|custom] [--model id] [--repeats N]
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { estimateTokens, getPackageDir } from "@earendil-works/pi-coding-agent";
const PI = getPackageDir();
const { createAgentSession } = await import(pathToFileURL(join(PI, "dist", "core", "sdk.js")).href);
const { SettingsManager } = await import(pathToFileURL(join(PI, "dist", "core", "settings-manager.js")).href);
const { DefaultResourceLoader } = await import(pathToFileURL(join(PI, "dist", "core", "resource-loader.js")).href);
const { buildSystemPrompt } = await import(pathToFileURL(join(PI, "dist", "core", "system-prompt.js")).href);
import { TASKS } from "./tasks.mjs";

const args = Object.fromEntries(process.argv.slice(2).map((a, i, arr) =>
	a.startsWith("--") ? [a.slice(2), arr[i + 1]?.startsWith("--") ? true : arr[i + 1]] : [null, null],
).filter(([k]) => k));

const out = args.out ?? "bench/last.json";
const variant = args.variant ?? "baseline";
const repeats = Math.max(1, Number(args.repeats ?? 1));
const modelId = args.model ?? process.env.BENCH_MODEL ?? "deepseek-v4.1-flash-free";
const provider = args.provider ?? process.env.BENCH_PROVIDER ?? "farm-16k";
const baseUrl = args.baseUrl ?? process.env.BENCH_BASE_URL ?? "http://127.0.0.1:16000/v1";
const root = fileURLToPath(new URL("..", import.meta.url));

const agentDir = mkdtemp(join(tmpdir(), "pi-bench-agent-"));
const workspace = mkdtemp(join(tmpdir(), "pi-bench-work-"));
const MODEL = {
	provider, id: modelId, api: "openai-completions", baseUrl, reasoning: true,
	input: ["text"], contextWindow: 200000, maxTokens: 4096,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
};
process.env.PI_CODING_AGENT_DIR = agentDir;
writeFileSync(join(agentDir, "auth.json"), JSON.stringify({ [provider]: { type: "api_key", key: "***" } }));
writeFileSync(join(agentDir, "models.json"), readFileSync(join(process.env.HOME, ".pi/agent/models.json")));

function mkdtemp(prefix) {
	const dir = join(tmpdir(), `${prefix.split("/").pop()}-${Math.random().toString(36).slice(2)}`);
	mkdirSync(dir, { recursive: true });
	return dir;
}

function applyVariant(options, name) {
	const o = structuredClone(options);
	if (name === "baseline") return o;
	if (name === "omp-lite") {
		o.sections.tools = (o.selectedTools ?? [])
			.filter((t) => !(o.hiddenTools ?? []).includes(t) && o.toolSnippets?.[t])
			.map((t) => `- ${t}: ${o.toolSnippets[t]}`).join("\n");
		delete o.toolGuidelines.edit;
		o.promptGuidelines.push(
			"Every turn costs: batch independent calls; named file -> read on turn 1 (no ls/cat/git log); never re-read content in context.",
			"Single-pass edits: batch all known edits once; read before editing, never re-read to confirm.",
			"Verify once after last edit with the cheapest covering check; no full suite when a narrow test covers it.",
			"After two failures, diagnose the root cause before retrying.",
			"Verify done with observed output; never pass off stubs or hidden errors as done. Stay in scope; propose extras, don't start them.",
		);
		return o;
	}
	if (name.startsWith("file:")) {
		const text = readFileSync(name.slice(5), "utf8");
		o.customPrompt = text;
		return o;
	}
	throw new Error(`unknown variant: ${name}`);
}

const settings = await SettingsManager.create(workspace, agentDir);
const loader = new DefaultResourceLoader({ cwd: workspace, agentDir, settingsManager: settings });
await loader.reload();
const rows = [];

try {
	for (let rep = 0; rep < repeats; rep++) {
		for (const task of TASKS) {
			for (const [name, content] of Object.entries(task.setup())) {
				const full = join(workspace, name);
				mkdirSync(join(full, ".."), { recursive: true });
				writeFileSync(full, content);
			}
			const { session } = await createAgentSession({
				resourceLoader: loader, settingsManager: settings, model: MODEL, thinkingLevel: "off", cwd: workspace,
			});
			const opts = applyVariant(session._baseSystemPromptOptions, variant);
			session._runSystemPromptOptions = opts;
			const promptTokens = estimateTokens({ role: "system", content: buildSystemPrompt(opts) });

			let calls = 0, tools = 0, errors = 0, input = 0, output = 0, cacheRead = 0, cacheWrite = 0;
			const results = [];
			const activeBash = new Map();
			const unsub = session.agent.subscribe((e) => {
				if (e.type === "message_end" && e.message.role === "assistant" && e.message.usage) {
					const u = e.message.usage;
					calls++; input += u.input ?? 0; output += u.output ?? 0;
					cacheRead += u.cacheRead ?? 0; cacheWrite += u.cacheWrite ?? 0;
				}
				if (e.type === "tool_execution_start" && e.toolName === "bash") {
					activeBash.set(e.toolCallId, String(e.args?.command ?? ""));
				}
				if (e.type === "tool_execution_end") {
					tools++; if (e.isError) errors++;
					if (e.toolName === "bash") {
						const cmd = activeBash.get(e.toolCallId) ?? "";
						activeBash.delete(e.toolCallId);
						const out = typeof e.result?.content === "string" ? e.result.content : "";
						const m = out.match(/Command exited with code (\d+)/);
						results.push({ cmd, code: e.isError ? 1 : (m ? Number(m[1]) : 0) });
					}
				}
			});
			const t0 = Date.now();
			let finalText = "", runError = null;
			try {
				await session.prompt(task.prompt);
				finalText = session.messages.filter((m) => m.role === "assistant").at(-1)?.content?.filter((b) => b?.type === "text").map((b) => b.text).join("\n") ?? "";
			} catch (err) {
				runError = String(err).slice(0, 200);
			} finally {
				unsub();
			}
			const ms = Date.now() - t0;
			const entries = readdirSync(workspace, { withFileTypes: true, recursive: true });
			const files = Object.fromEntries(entries.filter((d) => d.isFile())
				.map((d) => {
					const dir = d.parentPath ?? d.path ?? workspace;
					const rel = dir === workspace ? d.name : dir.slice(workspace.length + 1) + "/" + d.name;
					return [rel, readFileSync(join(dir, d.name), "utf8")];
				}));
			const verdict = runError ? { ok: false, reason: runError } : task.check(files, finalText, results, workspace);
			const fail = verdict.ok ? null : verdict.reason;
			rows.push({
				task: task.id, repeat: rep, pass: fail === null, fail, promptTokens,
				calls, tools, errors, input, output, cacheRead, cacheWrite,
				total: input + output + cacheRead, ms,
			});
			console.log(`${task.id.padEnd(13)} ${fail ? "FAIL" : "PASS"}  calls=${calls} tools=${tools} tok=${input + output + cacheRead} ${ms}ms`);
			await session.dispose();
		}
	}
} finally {
	rmSync(agentDir, { recursive: true, force: true });
	rmSync(workspace, { recursive: true, force: true });
}

const sum = (k) => rows.reduce((a, r) => a + (r[k] ?? 0), 0);
const report = {
	variant, provider, model: modelId, repeats, generatedAt: new Date().toISOString(),
	summary: {
		passed: rows.filter((r) => r.pass).length, total: rows.length,
		promptTokens: rows[0]?.promptTokens ?? 0,
		calls: sum("calls"), tools: sum("tools"), errors: sum("errors"),
		input: sum("input"), output: sum("output"), cacheRead: sum("cacheRead"),
		totalTokens: sum("total"), ms: sum("ms"),
		cacheHitRate: sum("cacheRead") + sum("input") > 0
			? Math.round(sum("cacheRead") / (sum("cacheRead") + sum("input")) * 100) : 0,
	},
	rows,
};
mkdirSync(join(root, "bench"), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
console.log("\nSUMMARY", report.summary);
console.log("Saved", out);
