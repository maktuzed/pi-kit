import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import roi from "../roi/index.ts";
import { cacheHitRate, emptyStats, statusLine, summarizeRoiLog } from "../roi/stats.ts";
import { harness } from "./helpers.mjs";



test("stats helpers compute cache hit rate, status line, and legacy blk counts", () => {
	assert.equal(cacheHitRate(emptyStats("s")), 0);
	const s = emptyStats("s");
	s.input = 40; s.cacheRead = 60;
	assert.equal(cacheHitRate(s), 60);
	assert.match(statusLine(s), /0t · 0k tok · 60% cache/);
	const legacyBlk = summarizeRoiLog(
		[1, 2].map((ts) => JSON.stringify({ ts, event: "tool_execution_end", blkTool: "read" })).join("\n") + "\n",
	);
	assert.equal(legacyBlk.blkCounts.read, 2);
});

const agentDir = mkdtempSync(join(tmpdir(), "roi-test-"));
const prevEnv = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = agentDir;

test("roi lifecycle records messages, tools, wasted reads, edits, compaction, and summaries", async () => {
	const statuses = [];
	let sysPrompt = "x".repeat(400);
	let branch = [];
	const ctx = {
		cwd: "/tmp",
		sessionManager: { getSessionId: () => "sess-1", getBranch: () => branch },
		getSystemPrompt: () => sysPrompt,
		ui: { setStatus: (key, text) => statuses.push([key, text]) },
	};
	const h = harness(roi, () => ({}), ctx);
	await h.emit("session_start", { type: "session_start", reason: "startup" }, {});
	sysPrompt = "z".repeat(120); // effective prompt after before_agent_start
	await h.emit("message_end", { type: "message_end", message: { role: "assistant", usage: { input: 1000, output: 200, cacheRead: 3000 } } }, {});
	await h.emit("tool_execution_start", { type: "tool_execution_start", toolCallId: "c1", toolName: "read", args: { path: "/a.ts" } }, {});
	await h.emit("tool_execution_end", { type: "tool_execution_end", toolCallId: "c1", toolName: "read", isError: false, durationMs: 12, result: { content: [{ type: "text", text: "file body" }] } }, {});
	await h.emit("tool_execution_start", { type: "tool_execution_start", toolCallId: "c2", toolName: "read", args: { path: "/a.ts" } }, {});
	await h.emit("tool_execution_end", { type: "tool_execution_end", toolCallId: "c2", toolName: "read", isError: false, durationMs: 5, result: { content: [{ type: "text", text: "file body" }] } }, {});
	await h.emit("tool_execution_end", { type: "tool_execution_end", toolName: "bash", isError: true, durationMs: 3 }, {});
	branch = [{ id: "ctx-1", type: "message", message: { role: "toolResult", content: [{ type: "text", text: "x".repeat(4000) }] } }];
	await h.emit("turn_end", {
		type: "turn_end",
		entries: [{ type: "context_edit", targetId: "ctx-1", replacement: { content: [{ type: "text", text: "short" }] } }],
	}, {});
	await h.emit("session_compact", { type: "session_compact" }, {});
	await h.emit("session_shutdown", { type: "session_shutdown", reason: "quit" }, {});

	const lines = readFileSync(join(agentDir, "roi", "sess-1.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
	const last = lines.at(-1);
	assert.equal(last.event, "session_shutdown");
	assert.equal(last.llmCalls, 1);
	assert.equal(last.input, 1000);
	assert.equal(last.output, 200);
	assert.equal(last.cacheRead, 3000);
	assert.equal(last.cacheHitRate, 75);
	assert.equal(last.toolCalls, 3);
	assert.equal(last.toolErrors, 1);
	assert.equal(last.wastedReads, 1);
	assert.equal(last.turns, 1);
	assert.ok(last.savedTokens > 900, "context_edit savings tracked in turn_end");
	assert.equal(last.compactions, 1);
	assert.equal(last.toolMs, 20);
	assert.equal(last.promptTokens, 30, "message_end updates promptTokens after extension hooks");
	assert.ok(statuses.some(([k, v]) => k === "roi" && typeof v === "string" && v.includes("75% cache")));
	assert.equal(statuses.at(-1)[1], undefined);
	const openSummary = summarizeRoiLog(lines.slice(0, -1).map((l) => JSON.stringify(l)).join("\n") + "\n", "fallback");
	assert.equal(openSummary.open, true);
	assert.equal(openSummary.session, "fallback");
	assert.equal(openSummary.input, 1000);
	assert.equal(openSummary.promptTokens, 30);
	assert.equal(openSummary.savedTokens, last.savedTokens);
	const closedSummary = summarizeRoiLog(readFileSync(join(agentDir, "roi", "sess-1.jsonl"), "utf8"));
	assert.equal(closedSummary.open, false);
	assert.equal(closedSummary.session, "sess-1");
	assert.equal(closedSummary.input, 1000);
	assert.equal(closedSummary.savedTokens, last.savedTokens);
	assert.equal(closedSummary.cacheHitRate, 75);
	assert.equal(closedSummary.toolCounts.read, 2);
	assert.equal(closedSummary.toolCounts.bash, 1);
});

test("summarizeRoiLog keeps reopened sessions open and uses latest segment prompt tokens", async () => {
	// Pi can restart and reopen the same session file: a stale mid-file shutdown must not close or override it.
	const reopened = readFileSync(join(agentDir, "roi", "sess-1.jsonl"), "utf8") + [
		{ ts: 1, event: "session_start", promptTokens: 973 },
		{ ts: 2, event: "message_end", input: 10, cacheRead: 0, promptTokens: 333 },
	].map((l) => JSON.stringify(l)).join("\n") + "\n";
	const reopenedSummary = summarizeRoiLog(reopened);
	assert.equal(reopenedSummary.open, true, "session reopened after shutdown is open");
	assert.equal(reopenedSummary.promptTokens, 333, "latest segment prompt wins after restart");
});

test("roi tracks blk-* commands in bash and prompt tokens for a second session", async () => {
	const ctx2 = {
		cwd: "/tmp",
		sessionManager: { getSessionId: () => "sess-2" },
		getSystemPrompt: () => "y".repeat(80),
		ui: { setStatus: () => {} },
	};
	const h2 = harness(roi, () => ({}), ctx2);
	await h2.emit("session_start", { type: "session_start", reason: "startup" }, {});
	for (const [id, command] of [["b1", "blk-read /a.ts --json"], ["b2", "blk-toolkit.sh read /a.ts"], ["b3", "blk-grep foo /tmp --json"]]) {
		await h2.emit("tool_execution_start", { type: "tool_execution_start", toolCallId: id, toolName: "bash", args: { command } }, {});
		await h2.emit("tool_execution_end", { type: "tool_execution_end", toolCallId: id, toolName: "bash", isError: false, durationMs: 4 }, {});
	}
	await h2.emit("turn_end", { type: "turn_end" }, {});
	const open2 = summarizeRoiLog(readFileSync(join(agentDir, "roi", "sess-2.jsonl"), "utf8"), "sess-2");
	assert.equal(open2.open, true);
	assert.equal(open2.session, "sess-2");
	assert.equal(open2.toolCounts.bash, 3);
	assert.equal(open2.blkCounts.read, 2);
	assert.equal(open2.blkCounts.grep, 1);
	assert.equal(open2.wastedReads, 1);
	assert.equal(open2.promptTokens, 20);
});

test("roi deduplicates range-aware blk-read calls with canonical paths", async () => {
	const ctx3 = {
		cwd: join(agentDir, "work"),
		sessionManager: { getSessionId: () => "sess-3", getBranch: () => [] },
		getSystemPrompt: () => "z".repeat(80),
		ui: { setStatus: () => {} },
	};
	const h3 = harness(roi, () => ({}), ctx3);
	await h3.emit("session_start", { type: "session_start", reason: "startup" }, {});
	const runs = [
		["r1", "blk-read foo.txt --max-bytes 10", "1-4"],
		["r2", "blk-read foo.txt --offset 5 --max-bytes 10", "5-8"],
		["r3", "blk-read foo.txt --offset 5 --max-bytes 10", "5-8"],
		["r4", "blk-read ./foo.txt --max-bytes 10", "1-4"],
		["r5", "blk-read foo.txt --offset 20 --max-bytes 10 && blk-edit foo.txt --old a --new b", "20-23"],
	];
	for (const [id, command, span] of runs) {
		await h3.emit("tool_execution_start", { type: "tool_execution_start", toolCallId: id, toolName: "bash", args: { command } }, {});
		await h3.emit("tool_execution_end", {
			type: "tool_execution_end",
			toolCallId: id,
			toolName: "bash",
			isError: false,
			durationMs: 2,
			result: { content: [{ type: "text", text: `[Showing lines ${span} of 100. Use --offset 24 to continue.]` }] },
		}, {});
	}
	await h3.emit("session_shutdown", { type: "session_shutdown", reason: "quit" }, {});
	const closed3 = summarizeRoiLog(readFileSync(join(agentDir, "roi", "sess-3.jsonl"), "utf8"));
	assert.equal(closed3.wastedReads, 2, "range-aware blk-read dedup with canonical paths");
	assert.equal(closed3.blkCounts.read, 5);
	assert.equal(closed3.blkCounts.edit, 1);
});

test("summarizeRoiLog skips non-record JSONL lines and falls back to unknown session", async () => {
	// Non-record JSONL lines are skipped; missing sessions fall back through to "unknown".
	const oddLog = summarizeRoiLog(
		[
			"null",
			"[]",
			JSON.stringify({ ts: 1, event: "tool_execution_end", toolName: "read", blkTool: "grep", blkTools: "read,,edit" }),
			JSON.stringify({ ts: 2, event: "session_shutdown", toolCounts: "not-a-record", blkCounts: null }),
		].join("\n"),
	);
	assert.equal(oddLog.session, "unknown");
	assert.equal(oddLog.toolCounts.read, 1);
	assert.equal(oddLog.blkCounts.grep, 1);
	assert.equal(oddLog.blkCounts.read, 1);
	assert.equal(oddLog.blkCounts.edit, 1);
	assert.equal(oddLog.open, false);
	assert.equal(oddLog.promptTokens, null);
});

after(() => {
	if (prevEnv === undefined) delete process.env.PI_CODING_AGENT_DIR;
	else process.env.PI_CODING_AGENT_DIR = prevEnv;
	rmSync(agentDir, { recursive: true, force: true });
});
