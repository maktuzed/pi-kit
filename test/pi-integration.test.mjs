import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test, after } from "node:test";
import { fileURLToPath } from "node:url";
import { getPackageDir } from "@earendil-works/pi-coding-agent";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const agentDir = mkdtempSync(join(tmpdir(), "pi-kit-pi-smoke-"));
const fakeRequests = [];
const fakeServer = createServer((req, res) => {
	let raw = "";
	req.setEncoding("utf8");
	req.on("data", (chunk) => { raw += chunk; });
	req.on("end", () => {
		let body;
		try { body = raw ? JSON.parse(raw) : undefined; } catch { body = raw; }
		fakeRequests.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
		if (req.url?.endsWith("/models")) {
			res.writeHead(200, { "content-type": "application/json" });
			res.end(JSON.stringify({
				data: [{ id: "test-model" }],
				models: [{ slug: "test-model", supported_reasoning_levels: [{ effort: "none" }, { effort: "high" }] }],
			}));
			return;
		}
		if (req.method === "POST" && req.url?.endsWith("/chat/completions")) {
			const model = body?.model ?? "test-model";
			if (body?.stream === false) {
				res.writeHead(200, { "content-type": "application/json" });
				res.end(JSON.stringify({
					id: "chatcmpl-test",
					object: "chat.completion",
					created: 1,
					model,
					choices: [{ index: 0, message: { role: "assistant", content: "fake reply" }, finish_reason: "stop" }],
					usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
				}));
				return;
			}
			res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
			const chunk = (delta, finish = null, usage) => {
				const payload = {
					id: "chatcmpl-test",
					object: "chat.completion.chunk",
					created: 1,
					model,
					choices: [{ index: 0, delta, finish_reason: finish }],
					...(usage ? { usage } : {}),
				};
				res.write(`data: ${JSON.stringify(payload)}\n\n`);
			};
			chunk({ role: "assistant", content: "fake reply" });
			chunk({}, "stop", { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 });
			res.end("data: [DONE]\n\n");
			return;
		}
		res.writeHead(404, { "content-type": "application/json" });
		res.end(JSON.stringify({ error: "not found" }));
	});
});
await new Promise((resolveListen) => fakeServer.listen(0, "127.0.0.1", resolveListen));
const fakeBaseUrl = `http://127.0.0.1:${fakeServer.address().port}/v1`;
writeFileSync(join(agentDir, "models.json"), JSON.stringify({
	providers: {
		"openai-compatible": {
			baseUrl: fakeBaseUrl,
			api: "openai-completions",
			apiKey: "test-key",
			models: [
				{
					id: "test-model",
					name: "Test Model",
					reasoning: true,
					input: ["text"],
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
					contextWindow: 128000,
					maxTokens: 4096,
				},
			],
		},
	},
}, null, "\t"));
writeFileSync(join(agentDir, "auth.json"), JSON.stringify({
	"openai-compatible": { type: "api_key", key: "test-key" },
}, null, "\t"));

// Resolve the executable through the installed package manifest (public `bin` field),
// never through a private dist path.
const piPackageDir = getPackageDir();
const piManifest = JSON.parse(readFileSync(join(piPackageDir, "package.json"), "utf8"));
const binEntry = typeof piManifest.bin === "string" ? piManifest.bin : piManifest.bin?.pi;
assert.equal(typeof binEntry, "string", "Pi package exposes a pi binary");
const cli = resolve(piPackageDir, binEntry);
const extensions = ["compaction-plus", "handoff", "prompt", "connect-timeout", "thinking-levels", "roi"];
const args = [
	"--mode", "rpc",
	"--offline",
	"--no-session",
	"--agent-dir", agentDir,
	"--provider", "openai-compatible",
	"--model", "test-model",
	"--no-extensions",
	"--no-mcp",
	"--no-context-files",
	...extensions.flatMap((name) => ["-e", join(root, name, "index.ts")]),
];
const childEnv = {
	...process.env,
	PI_CODING_AGENT_DIR: agentDir,
	PI_OFFLINE: "1",
	PI_KIT_TRACE: "1",
	NO_COLOR: "1",
	NODE_V8_COVERAGE: join(agentDir, "v8-coverage"),
};
mkdirSync(childEnv.NODE_V8_COVERAGE, { recursive: true });
const child = spawn(process.execPath, [cli, ...args], {
	cwd: root,
	env: childEnv,
	stdio: ["pipe", "pipe", "pipe"],
});

let stderr = "";
let buffer = "";
let seq = 0;
let parseError = null;
const records = [];
const waiters = new Map();
const recordWaiters = [];

child.stderr.setEncoding("utf8");
child.stderr.on("data", (chunk) => { stderr += chunk; });
child.stdout.setEncoding("utf8");
child.stdout.on("data", (chunk) => {
	buffer += chunk;
	for (let nl = buffer.indexOf("\n"); nl >= 0; nl = buffer.indexOf("\n")) {
		const line = buffer.slice(0, nl).trim();
		buffer = buffer.slice(nl + 1);
		if (!line) continue;
		let record;
		try {
			record = JSON.parse(line);
		} catch (error) {
			parseError = error;
			continue;
		}
		records.push(record);
		for (let i = recordWaiters.length - 1; i >= 0; i--) {
			const waiter = recordWaiters[i];
			if (waiter.predicate(record)) {
				clearTimeout(waiter.timer);
				recordWaiters.splice(i, 1);
				waiter.resolve(record);
			}
		}
		if (record.type === "response" && waiters.has(record.id)) {
			waiters.get(record.id)(record);
			waiters.delete(record.id);
		}
	}
});

const failWaiters = (error) => {
	for (const reject of waiters.values()) reject(error);
	waiters.clear();
	for (const waiter of recordWaiters.splice(0)) {
		clearTimeout(waiter.timer);
		waiter.reject(error);
	}
};
let exitCode;
const exited = new Promise((resolveExit) => {
	child.once("exit", (code, signal) => {
		exitCode = { code, signal };
		failWaiters(new Error(`Pi exited early (code=${code}, signal=${signal}): ${stderr}`));
		resolveExit();
	});
});
child.once("error", (error) => failWaiters(error));
child.stdin.on("error", () => {});

const request = (payload, timeoutMs = 15_000) =>
	new Promise((resolveRequest, rejectRequest) => {
		const id = String(++seq);
		const timer = setTimeout(() => {
			waiters.delete(id);
			rejectRequest(new Error(`Pi RPC timeout for ${payload.type}: ${stderr}`));
		}, timeoutMs);
		waiters.set(id, (record) => {
			clearTimeout(timer);
			resolveRequest(record);
		});
		child.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
	});

const waitForRecord = (predicate, label, timeoutMs = 15_000) => {
	const existing = records.find(predicate);
	if (existing) return Promise.resolve(existing);
	return new Promise((resolveWait, rejectWait) => {
		const waiter = {
			predicate,
			resolve: resolveWait,
			reject: rejectWait,
			timer: setTimeout(() => {
				const index = recordWaiters.indexOf(waiter);
				if (index >= 0) recordWaiters.splice(index, 1);
				rejectWait(new Error(`Pi RPC record timeout for ${label}: ${stderr}`));
			}, timeoutMs),
		};
		recordWaiters.push(waiter);
	});
};

const notifications = (method) => records.filter((record) => record.type === "extension_ui_request" && record.method === method);
const waitForStderr = async (pattern, timeoutMs = 5_000) => {
	const started = Date.now();
	while (!pattern.test(stderr)) {
		if (Date.now() - started > timeoutMs) throw new Error(`stderr timeout for ${pattern}: ${stderr}`);
		await new Promise((resolveWait) => setTimeout(resolveWait, 10));
	}
};

test("get_commands registers /handoff and the prompt skill", async () => {
	const commands = await request({ type: "get_commands" });
	assert.equal(commands.success, true, `get_commands failed: ${JSON.stringify(commands)}`);
	const handoff = commands.data.commands.find((command) => command.name === "handoff");
	assert.ok(handoff, "real Pi registers /handoff");
	assert.equal(handoff.source, "extension");
	assert.equal(handoff.sourceInfo?.path, join(root, "handoff/index.ts"));
	const piSkill = commands.data.commands.find((command) => command.name === "skill:pi");
	assert.ok(piSkill, "prompt extension exposes its skill through Pi");
	assert.equal(piSkill.sourceInfo?.baseDir, join(root, "prompt"));
	assert.ok(existsSync(join(agentDir, "cache/prompt/SKILL.md")), "prompt extension writes SKILL.md");
});

test("get_state starts on the fake model with thinking-levels applied", async () => {
	const state = await request({ type: "get_state" });
	assert.equal(state.success, true, `get_state failed: ${JSON.stringify(state)}`);
	assert.ok(typeof state.data.sessionId === "string" && state.data.sessionId.length > 0);
	assert.equal(state.data.model?.provider, "openai-compatible");
	assert.equal(state.data.model?.id, "test-model");
	assert.match(state.data.thinkingLevel, /^(off|minimal|low|medium|high|xhigh|max)$/);
	assert.equal(state.data.messageCount, 0);
	await waitForStderr(/\[pi-kit\] connect-timeout: installed dispatcher/, "connect-timeout trace");
	await waitForStderr(/\[pi-kit\] thinking-levels: openai-compatible\/test-model: applied thinking map/, "thinking-levels trace");
	assert.ok(fakeRequests.some((req) => req.method === "GET" && req.url?.endsWith("/models")), "thinking-levels fetched /models");
	const levels = await request({ type: "get_available_thinking_levels" });
	assert.equal(levels.success, true, `get_available_thinking_levels failed: ${JSON.stringify(levels)}`);
	assert.ok(levels.data.levels.includes("high"), "thinking-levels exposes provider-supported high level");
	assert.ok(!levels.data.levels.includes("xhigh"), "unsupported levels stay hidden");
});

test("prompt runs through the fake OpenAI endpoint and returns assistant text", async () => {
	const prompt = await request({ type: "prompt", message: "ping" });
	assert.equal(prompt.success, true, `prompt failed: ${JSON.stringify(prompt)}`);
	assert.equal(prompt.data?.disposition, "started");
	await waitForRecord(
		(record) => record.type === "message_end" && record.message?.role === "assistant",
		"assistant message_end",
	);
	const assistant = records.filter(
		(record) => record.type === "message_end" && record.message?.role === "assistant",
	).at(-1);
	const text = Array.isArray(assistant.message.content)
		? assistant.message.content.map((part) => part.text ?? "").join("")
		: String(assistant.message.content ?? "");
	assert.match(text, /fake reply/);
	const chat = fakeRequests.find((req) => req.method === "POST" && req.url?.endsWith("/chat/completions"));
	assert.ok(chat, "prompt issued a chat completion request");
	const system = chat.body?.messages?.find((message) => message.role === "system")?.content;
	assert.ok(typeof system === "string" && system.includes("Tools are declared in the request."), "prompt extension rewrote the system prompt");
	assert.ok(Array.isArray(chat.body?.tools) && chat.body.tools.length > 0, "tools are visible in the model request");
	const state = await request({ type: "get_state" });
	assert.ok(state.data.messageCount >= 2, "session recorded user and assistant messages");
});

test("compact uses the compaction-plus handoff and handoff handles an empty session", async () => {
	const largePrompt = await request({ type: "prompt", message: "background " + "a".repeat(120_000) });
	assert.equal(largePrompt.success, true, `large prompt failed: ${JSON.stringify(largePrompt)}`);
	await waitForRecord(
		(record) => record.type === "message_end" && record.message?.role === "assistant",
		"large assistant message_end",
	);
	const compact = await request({ type: "compact" });
	assert.equal(compact.success, true, `compact failed: ${JSON.stringify(compact)}`);
	assert.equal(compact.data?.details?.method, "handoff");
	assert.match(compact.data?.summary ?? "", /^Context replaced\./);

	// Start a new in-memory session and verify /handoff reports its empty state
	// without touching auth or the network.
	const fresh = await request({ type: "new_session" });
	assert.equal(fresh.success, true, `new_session failed: ${JSON.stringify(fresh)}`);
	const handoffPrompt = await request({ type: "prompt", message: "/handoff" });
	assert.equal(handoffPrompt.success, true, `prompt /handoff failed: ${JSON.stringify(handoffPrompt)}`);
	assert.equal(handoffPrompt.data?.disposition, "handled", "Pi dispatches /handoff as an extension command");
	assert.ok(
		notifications("notify").some((record) => typeof record.message === "string" && record.message.includes("нечего переносить")),
		"/handoff handler runs through Pi and reports an empty session",
	);
});

test("roi and extension status stay clean through shutdown", async () => {
	assert.equal(parseError, null, "Pi RPC stdout is JSONL only");
	assert.ok(
		notifications("setStatus").some(
			(record) => record.statusKey === "roi" && typeof record.statusText === "string",
		),
		"ROI extension publishes its status through Pi",
	);
	const cmds = await request({ type: "get_commands" });
	assert.equal(cmds.success, true);
	assert.doesNotMatch(stderr, /Failed to load extension/i);
});

after(async () => {
	try {
		child.stdin.end();
		const stopped = await new Promise((resolveWait) => {
			const timer = setTimeout(() => resolveWait(false), 5_000);
			exited.then(() => {
				clearTimeout(timer);
				resolveWait(true);
			});
		});
		if (!stopped) {
			child.kill("SIGKILL");
			await exited;
		}
	} finally {
		await new Promise((resolveClose) => fakeServer.close(resolveClose));
		rmSync(agentDir, { recursive: true, force: true });
	}
});
