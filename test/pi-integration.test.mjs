import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getPackageDir } from "@earendil-works/pi-coding-agent";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const agentDir = mkdtempSync(join(tmpdir(), "pi-kit-pi-smoke-"));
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
	"--no-extensions",
	"--no-mcp",
	"--no-context-files",
	...extensions.flatMap((name) => ["-e", join(root, name, "index.ts")]),
];
const childEnv = {
	...process.env,
	PI_CODING_AGENT_DIR: agentDir,
	PI_OFFLINE: "1",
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
		if (record.type === "response" && waiters.has(record.id)) {
			waiters.get(record.id)(record);
			waiters.delete(record.id);
		}
	}
});

const failWaiters = (error) => {
	for (const reject of waiters.values()) reject(error);
	waiters.clear();
};
const exited = new Promise((resolveExit) => {
	child.once("exit", (code, signal) => {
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

let failure;
try {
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

	const state = await request({ type: "get_state" });
	assert.equal(state.success, true, `get_state failed: ${JSON.stringify(state)}`);
	assert.ok(typeof state.data.sessionId === "string" && state.data.sessionId.length > 0);
	assert.equal(state.data.thinkingLevel, "off");
	assert.equal(state.data.messageCount, 0);

	// Execute a real extension command through Pi's RPC prompt path: an empty
	// session must be handled by /handoff without touching auth or the network.
	const handoffPrompt = await request({ type: "prompt", message: "/handoff" });
	assert.equal(handoffPrompt.success, true, `prompt /handoff failed: ${JSON.stringify(handoffPrompt)}`);
	assert.equal(handoffPrompt.data?.disposition, "handled", "Pi dispatches /handoff as an extension command");
	assert.ok(
		records.some((record) =>
			record.type === "extension_ui_request"
			&& record.method === "notify"
			&& typeof record.message === "string"
			&& record.message.includes("нечего переносить")
		),
		"/handoff handler runs through Pi and reports an empty session",
	);

	assert.equal(parseError, null, "Pi RPC stdout is JSONL only");
	assert.ok(
		records.some((record) =>
			record.type === "extension_ui_request"
			&& record.method === "setStatus"
			&& record.statusKey === "roi"
			&& typeof record.statusText === "string"
		),
		"ROI extension publishes its status through Pi",
	);
	assert.doesNotMatch(stderr, /Failed to load extension/i);
} catch (error) {
	failure = error;
} finally {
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
	rmSync(agentDir, { recursive: true, force: true });
}
if (failure) throw failure;
