import assert from "node:assert/strict";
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

try {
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

	// Guards in tool execution, failed log append, invalid blk-read ranges, and throwing UI.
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
	await h4.emit("tool_execution_start", { type: "tool_execution_start", toolCallId: "x4", toolName: "bash", args: { command: "blk-read foo --offset 5 --max-bytes 10" } }, ctx);
	await h4.emit("tool_execution_start", { type: "tool_execution_start", toolCallId: "x5", toolName: "bash", args: { command: "blk-read foo && blk-read bar" } }, ctx);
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
} finally {
	if (prevAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
	else process.env.PI_CODING_AGENT_DIR = prevAgentDir;
	if (prevRoiDir === undefined) delete process.env.PI_ROI_DIR;
	else process.env.PI_ROI_DIR = prevRoiDir;
	rmSync(agentDir, { recursive: true, force: true });
}

