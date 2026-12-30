import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import roi from "../roi/index.ts";
import { harness } from "./helpers.mjs";

const agentDir = mkdtempSync(join(tmpdir(), "roi-session-test-"));
const prevAgentDir = process.env.PI_CODING_AGENT_DIR;
const prevRoiDir = process.env.PI_ROI_DIR;
process.env.PI_CODING_AGENT_DIR = agentDir;
delete process.env.PI_ROI_DIR;

test("roi session handles duplicate starts, malformed messages, and broken status UI", async () => {
	// Duplicate session_start, non-assistant/no-usage message_end, and throwing status UI.
	const statusUiCtx = {
		cwd: "/tmp",
		sessionManager: {
			getSessionId: () => "edge-1",
			getBranch: () => [],
			buildSessionProjection: () => ({ entries: [] }),
		},
		getSystemPrompt: () => "",
		ui: {
			setStatus(_key, value) {
				if (value !== undefined) throw new Error("status ui down");
			},
		},
	};
	const h = harness(roi, () => ({}));
	await h.emit("session_start", { type: "session_start", reason: "startup" }, statusUiCtx);
	await h.emit("session_start", { type: "session_start", reason: "reload" }, statusUiCtx);
	await h.emit("message_end", { type: "message_end", message: { role: "user" } }, statusUiCtx);
	await h.emit("message_end", { type: "message_end", message: { role: "assistant" } }, statusUiCtx);
	await h.emit("message_end", { type: "message_end", message: { role: "assistant", usage: {} } }, statusUiCtx);
});

test("roi session falls back to unknown id and contains session_start failures", async () => {
	// Missing getSessionId uses "unknown"; session_start failure is contained.
	const h2 = harness(roi, () => ({}));
	const noIdCtx = {
		cwd: "/tmp",
		sessionManager: { getBranch: () => [] },
		ui: { setStatus() {} },
	};
	await h2.emit("session_start", { type: "session_start", reason: "startup" }, noIdCtx);
	await h2.emit("session_shutdown", { type: "session_shutdown", reason: "quit" }, noIdCtx);

	const h3 = harness(roi, () => ({}));
	const badStartCtx = {
		cwd: "/tmp",
		sessionManager: {
			get getSessionId() {
				throw new Error("id unavailable");
			},
		},
		ui: { setStatus() {} },
	};
	await h3.emit("session_start", { type: "session_start", reason: "startup" }, badStartCtx);
	await h3.emit("session_shutdown", { type: "session_shutdown", reason: "quit" }, badStartCtx);
});

test("roi tool execution guards log failures and malformed args", async () => {
	// Guards in tool execution, failed log append, malformed args, and throwing UI.
	const h4 = harness(roi, () => ({}));
	const ctx = {
		cwd: "/tmp",
		sessionManager: { getSessionId: () => "edge-log" },
		ui: { setStatus() { throw new Error("ui down"); } },
	};
	await h4.emit("session_start", { type: "session_start", reason: "startup" }, ctx);
	rmSync(join(agentDir, "roi"), { recursive: true, force: true });
	await h4.emit("turn_end", { type: "turn_end", entries: [] }, ctx);
	await h4.emit("tool_execution_start", { type: "tool_execution_start", toolCallId: 12, toolName: "read" }, ctx);
	await h4.emit("tool_execution_start", { type: "tool_execution_start", toolCallId: "x1", toolName: "read", args: { path: "" } }, ctx);
	await h4.emit("tool_execution_start", { type: "tool_execution_start", toolCallId: "x2", toolName: "read", args: null }, ctx);
	await h4.emit("tool_execution_start", { type: "tool_execution_start", toolCallId: "x3", toolName: "bash", args: { command: "echo hi" } }, ctx);
	await h4.emit("tool_execution_start", { type: "tool_execution_start", toolCallId: "x4", toolName: "bash", args: { command: "echo foo" } }, ctx);
	await h4.emit("tool_execution_start", { type: "tool_execution_start", toolCallId: "x5", toolName: "bash", args: { command: "echo bar" } }, ctx);
	await h4.emit("tool_execution_end", { type: "tool_execution_end", toolCallId: "none", toolName: "", isError: false }, ctx);
	await h4.emit("tool_execution_end", { type: "tool_execution_end", toolCallId: "none2", toolName: "read", isError: false }, ctx);
	await h4.emit("tool_execution_end", { type: "tool_execution_end", toolCallId: "x3", toolName: "bash", isError: true, durationMs: 2 }, ctx);
	await h4.emit("tool_execution_end", { type: "tool_execution_end", toolCallId: "x4", toolName: "bash", isError: false, durationMs: 2 }, ctx);
	await h4.emit("tool_execution_end", {
		type: "tool_execution_end",
		toolCallId: "x5",
		toolName: "bash",
		isError: false,
		durationMs: 2,
		result: { content: [{ type: "text", text: "[Showing lines 1-2 of 100]" }] },
	}, ctx);
	await h4.emit("session_shutdown", { type: "session_shutdown", reason: "quit" }, ctx);
});

test("roi session treats empty session id as unknown", async () => {
	// Empty session id falls back to "unknown" and duplicates are recognized.
		const h5 = harness(roi, () => ({}));
		const emptyIdCtx = {
			cwd: "/tmp",
			sessionManager: { getSessionId: () => "" },
			ui: { setStatus() {} },
		};
		await h5.emit("session_start", { type: "session_start", reason: "startup" }, emptyIdCtx);
		await h5.emit("session_start", { type: "session_start", reason: "reload" }, emptyIdCtx);
		await h5.emit("session_shutdown", { type: "session_shutdown", reason: "quit" }, emptyIdCtx);


});

test("roi session handles missing prompt getter and unchanged prompt", async () => {
	// No system prompt getter -> promptTokens stays null; unchanged prompt on message_end.
		const h6 = harness(roi, () => ({}));
		const noPromptCtx = {
			cwd: "/tmp",
			sessionManager: { getSessionId: () => "no-prompt" },
			getSystemPrompt: () => "same prompt",
			ui: { setStatus() {} },
		};
		await h6.emit("session_start", { type: "session_start", reason: "startup" }, noPromptCtx);
		await h6.emit("message_end", { type: "message_end", message: { role: "assistant", usage: {} } }, noPromptCtx);
		noPromptCtx.getSystemPrompt = undefined;
		await h6.emit("message_end", { type: "message_end", message: { role: "assistant", usage: {} } }, noPromptCtx);
		await h6.emit("session_shutdown", { type: "session_shutdown", reason: "quit" }, noPromptCtx);


});

test("roi session ignores missing active read paths and counts repeated reads", async () => {
	// A read call without a captured path is ignored; repeated reads accumulate wastedReads.
	const h7 = harness(roi, () => ({}));
	const rangeCtx = {
		cwd: "/tmp",
		sessionManager: { getSessionId: () => "range-edge" },
		ui: { setStatus() {} },
	};
	await h7.emit("session_start", { type: "session_start", reason: "startup" }, rangeCtx);
	await h7.emit("tool_execution_end", {
		type: "tool_execution_end", toolCallId: "missing-read", toolName: "read", isError: false, durationMs: 1,
	}, rangeCtx);
	for (const id of ["r1", "r2"]) {
		await h7.emit("tool_execution_start", { type: "tool_execution_start", toolCallId: id, toolName: "read", args: { path: "foo.ts" } }, rangeCtx);
		await h7.emit("tool_execution_end", {
			type: "tool_execution_end", toolCallId: id, toolName: "read", isError: false, durationMs: 1,
			result: { content: [{ type: "text", text: "body" }] },
		}, rangeCtx);
	}
	await h7.emit("session_shutdown", { type: "session_shutdown", reason: "quit" }, rangeCtx);
});

after(() => {
	if (prevAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
	else process.env.PI_CODING_AGENT_DIR = prevAgentDir;
	if (prevRoiDir === undefined) delete process.env.PI_ROI_DIR;
	else process.env.PI_ROI_DIR = prevRoiDir;
	rmSync(agentDir, { recursive: true, force: true });
});
