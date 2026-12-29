import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import compactionPlus from "../compaction-plus/index.ts";
import { buildCallIndex } from "../compaction-plus/context.ts";
import { captureToolResult, planTurnHygiene } from "../compaction-plus/hygiene.ts";
import { planPrune } from "../compaction-plus/prune.ts";
import { planStaleReads } from "../compaction-plus/stale-read.ts";
import { harness, mockCtx, toolPair } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "cp-prune-test-"));

const entry = (id, text, extra = {}) => ({
	sourceEntry: { id, type: "message" },
	messages: [{ role: "toolResult", toolName: "bash", toolCallId: "tc-" + id, content: [{ type: "text", text }], timestamp: 1, ...extra }],
});

const entries = [
	entry("old-big", "y".repeat(120000)),
	entry("old-skill", "z".repeat(200000), { toolName: "skill", content: [{ type: "text", text: '<skill name="x">' + "z".repeat(200000) + "</skill>" }] }),
	entry("old-small", "small"),
	entry("old-pruned", "[Output truncated - 99999 tokens]"),
	entry("recent-big", "x".repeat(180000)),
];

test("planPrune prunes old large bash output and saves tokens", () => {
	const plan = planPrune(entries);
	assert.equal(plan.edits.length, 1);
	assert.equal(plan.edits[0].targetId, "old-big");
	assert.ok(plan.edits[0].replacement.content[0].text.startsWith("[Output truncated - 30000 tokens]\n\n"));
	assert.ok(plan.savedTokens > 29000 && plan.savedTokens < 30000);
});

test("planPrune preserves command preview, failure lines, spill path, and exit code", () => {
	// Command preview and tail failure summary / full-output path survive pruning.
	{
		const log = "info line detail\n".repeat(8000) +
			"\nFAILED test_a.py::test_x - AssertionError: 1 != 2\n[Showing lines 1-100 of 999. Full output: /tmp/pi-bash-abc.log]\n\nCommand exited with code 1";
		const e = [
			{ sourceEntry: { id: "b1", type: "message" }, messages: [{ role: "toolResult", toolCallId: "call-bash-1", toolName: "bash", content: [{ type: "text", text: log }], timestamp: 1 }] },
			entry("recent", "x".repeat(180000)),
		];
		const calls = buildCallIndex([{ message: { role: "assistant", content: [{ type: "toolCall", id: "call-bash-1", name: "bash", arguments: { command: "pytest -q tests/\n test_a.py" } }] } }], new Map());
		assert.equal(calls.get("call-bash-1").command, "pytest -q tests/ test_a.py", "callSite normalizes whitespace");
		const r = planPrune(e, calls);
		assert.equal(r.edits.length, 1);
		const out = r.edits[0].replacement.content[0].text;
		assert.ok(out.startsWith("[Output truncated - ") && out.includes('command: "pytest -q tests/ test_a.py"]'), "command preview sanitized into header");
		assert.ok(out.includes("FAILED test_a.py::test_x - AssertionError: 1 != 2"), "failure line kept in tail");
		assert.ok(out.includes("Full output: /tmp/pi-bash-abc.log") && out.includes("Command exited with code 1"), "full log path and exit code kept");
		// Already-replaced new-format notice is never pruned again.
		const again = [{ sourceEntry: { id: "b1", type: "message" }, messages: [{ role: "toolResult", toolCallId: "call-bash-1", toolName: "bash", content: [{ type: "text", text: out }], timestamp: 2 }] }, entry("recent2", "x".repeat(180000))];
		assert.equal(planPrune(again, calls).edits.length, 0, "new prune format idempotent");
	}
});

test("planPrune leaves bash spill log reads owned by stale-read", () => {
	// Bash spill log read is not pinned as active: planPrune may reclaim it.
	{
		const spill = "/tmp/pi-bash-spill.log";
		const bashOut = [{ sourceEntry: { id: "b-sh", type: "message" }, messages: [{ role: "toolResult", toolCallId: "c-bash-sh", toolName: "bash", content: [{ type: "text", text: "[Showing lines 1-100 of 999. Full output: " + spill + "]" }] }] }];
		const spillRead = [{ sourceEntry: { id: "r-sh", type: "message" }, messages: [{ role: "toolResult", toolCallId: "c-read-sh", toolName: "read", content: [{ type: "text", text: "z".repeat(120000) }] }] }];
		const calls = new Map([
			["c-read-sh", { name: "read", path: spill }],
			["c-bash-sh", { name: "bash" }],
		]);
		const stale = planStaleReads([...spillRead, ...bashOut], "/tmp", calls);
		assert.deepEqual(stale.map(e => e.targetId), ["r-sh"], "spill read is evicted via stale-read");
		assert.match(stale[0].replacement.content[0].text, /bash spill log.*re-read that path/);
		assert.equal(planPrune([...spillRead, ...bashOut], calls).edits.length, 0, "read stays owned by stale-read");
	}
});

test("planPrune enforces minimum savings, protected window, and edited targets", () => {
	assert.equal(planPrune([entry("old", "y".repeat(60000)), entry("recent", "x".repeat(180000))]).edits.length, 0, "below minimum savings");
	assert.equal(planPrune([entry("recent", "x".repeat(180000))]).edits.length, 0, "protected window");
	assert.deepEqual(planPrune(entries, new Map(), new Set(["old-big"])).edits, [], "already edited target skipped");
	assert.deepEqual(
		planPrune([entry("old-long-spill", `[Output too large (123 tokens); full result text saved to /tmp/${"x".repeat(120000)}. Read that file if needed.]`), entry("recent", "x".repeat(180000))]).edits,
		[],
	);
	assert.deepEqual(planPrune([entry("old-space", " ".repeat(120000)), entry("recent", "x".repeat(180000))]).edits.map(e => e.targetId), ["old-space"]);
});

test("planPrune protects skill paths and leaves native reads to stale-read", () => {
	// Skill path protection via calls map (single precomputed lookup map).
	const skillOut = [entry("skill-out", "s".repeat(120000), { toolName: "grep", toolCallId: "c-skill" }), entry("recent-big", "x".repeat(180000))];
	assert.deepEqual(planPrune(skillOut).edits.map(e => e.targetId), ["skill-out"]);
	const callMap = (path) => new Map([["c-skill", { name: "grep", path }]]);
	assert.deepEqual(planPrune(skillOut, callMap("C:\\repo\\.pi\\Skills\\SKILL.md")).edits, []);
	assert.deepEqual(planPrune(skillOut, callMap("skills/foo/reference.md")).edits, []);
	assert.deepEqual(planPrune(skillOut, callMap("/repo/NOT_SKILL.md")).edits.map(e => e.targetId), ["skill-out"]);

	// read results are owned by stale-read planner and never cut by prune.
	const readEntry = [entry("old-read", "r".repeat(120000), { toolName: "read", toolCallId: "c-read" }), entry("recent-big", "x".repeat(180000))];
	assert.deepEqual(planPrune(readEntry).edits, []);
	assert.deepEqual(planPrune(readEntry, new Map([["c-read", { name: "read", path: "/repo/src/app.ts" }]])).edits, []);
});

test("planPrune leaves bash blk-read outputs to stale-read and protects bash SKILL.md", () => {
	// bash blk-read results are owned by stale-read too; bash SKILL.md paths are protected from prune.
	const bashCall = (id, command) => ({ message: { role: "assistant", content: [{ type: "toolCall", id, name: "bash", arguments: { command } }] } });
	{
		const oldBlkRead = [entry("old-blk-read", "r".repeat(120000), { toolName: "bash", toolCallId: "c-blk-read" }), entry("recent-big2", "x".repeat(180000))];
		const calls = buildCallIndex([bashCall("c-blk-read", "blk-read /repo/src/app.ts")], new Map());
		assert.deepEqual(planPrune(oldBlkRead, calls).edits, []);
		const oldBlkSkill = [entry("old-blk-skill", "s".repeat(120000), { toolName: "bash", toolCallId: "c-blk-skill" }), entry("recent-big3", "x".repeat(180000))];
		const skillCalls = buildCallIndex([bashCall("c-blk-skill", "blk-read /repo/skills/foo/SKILL.md")], new Map());
		assert.deepEqual(planPrune(oldBlkSkill, skillCalls).edits, []);
		const oldBlkBash = [entry("old-blk-bash", "b".repeat(120000), { toolName: "bash", toolCallId: "c-blk-bash" }), entry("recent-big4", "x".repeat(180000))];
		const bashCalls = buildCallIndex([bashCall("c-blk-bash", "blk-edit /repo/src/app.ts --old a --new b")], new Map());
		assert.deepEqual(planPrune(oldBlkBash, bashCalls).edits.map(e => e.targetId), ["old-blk-bash"]);
	}
});

test("planPrune protects nested skill reads and resolves omitted arguments via captures", () => {
	// Nested skill protection and omitted arguments (pre-resolved into calls map).
	const nestedSkill = entry("old-nested", "z".repeat(120000), { toolName: "codemode", nestedCalls: { calls: [{ id: "n/1", name: "read", status: "ok", arguments: { path: "/repo/.pi/skills/foo/SKILL.md" } }] } });
	const recent = entry("recent", "x".repeat(180000));
	const nestedCalls = buildCallIndex([nestedSkill, recent], new Map());
	assert.equal(planPrune([nestedSkill, recent], nestedCalls).edits.length, 0);
	const omitted = entry("old-omitted", "z".repeat(120000), { toolName: "codemode", nestedCalls: { calls: [{ id: "n-big/1", name: "read", status: "ok", argumentsBytes: 9000 }] } });
	assert.deepEqual(planPrune([omitted, recent]).edits.map(e => e.targetId), ["old-omitted"]);
	const omittedProtected = buildCallIndex([omitted, recent], new Map([["n-big/1", { name: "read", path: "/repo/.pi/skills/foo/SKILL.md" }]]));
	assert.deepEqual(planPrune([omitted, recent], omittedProtected).edits, []);
});

test("planPrune uses hook-effective read paths to cancel skill protection", async () => {
	// Hook mutation cancels protection via captured effective path, not raw branch path.
	const hMut = harness(compactionPlus);
	const ctxMut = mockCtx();
	await hMut.emit("tool_result", { toolName: "read", toolCallId: "c-mut", input: { path: "/repo/src/ordinary.ts" }, content: [] }, ctxMut);
	const rawBranch = [{
		type: "message", id: "a-mut",
		message: { role: "assistant", content: [{ type: "toolCall", id: "c-mut", name: "read", arguments: { path: "/repo/skills/foo/SKILL.md" } }] },
	}];
	const projected = [
		{ sourceEntry: { id: "a-mut", type: "message" }, messages: [rawBranch[0].message] },
		entry("old-mut", "z".repeat(120000), { toolName: "read", toolCallId: "c-mut" }),
		entry("recent-mut", "x".repeat(180000)),
	];
	const resMut = await hMut.emit("turn_end", { outcome: "completed", entries: [] }, mockCtx({
		sessionManager: { getBranch: () => rawBranch, buildSessionProjection: () => ({ entries: projected }) },
	}));
	assert.ok(resMut?.entries.some(e => e.targetId === "old-mut"), "hook-mutated path should cancel skill protection");
});

test("planPrune uses captured bash commands for command previews", async () => {
	// Effective bash input captured in tool_result supplies command preview for prune.
	const hBash = harness(compactionPlus);
	await hBash.emit("tool_result", { toolName: "bash", toolCallId: "c-bash-eff", input: { command: "actual --effective-flag" } }, mockCtx());
	const rawB = [{
		type: "message", id: "a-b",
		message: { role: "assistant", content: [{ type: "toolCall", id: "c-bash-eff", name: "bash", arguments: {} }] },
	}];
	const projB = [
		{ sourceEntry: { id: "a-b", type: "message" }, messages: [rawB[0].message] },
		entry("old-b", "z".repeat(120000), { toolName: "bash", toolCallId: "c-bash-eff" }),
		entry("recent-b", "x".repeat(180000)),
	];
	const resB = await hBash.emit("turn_end", { outcome: "completed", entries: [] }, mockCtx({
		sessionManager: { getBranch: () => rawB, buildSessionProjection: () => ({ entries: projB }) },
	}));
	assert.ok(resB?.entries.some(e => e.targetId === "old-b" && e.replacement.content[0].text.includes('command: "actual --effective-flag"')));
});

test("turn_end cooperation respects outcome, existing drafts, and sibling drafts", async () => {
	// turn_end cooperation: existing drafts respected, max edits bounded, outcome gate.
	const h = harness(compactionPlus);
	const hCtx = mockCtx({ sessionManager: { getBranch: () => [], buildSessionProjection: () => ({ entries }) } });
	const r1 = await h.emit("turn_end", { outcome: "completed", entries: [] }, hCtx);
	assert.deepEqual(r1.entries.map(e => e.targetId), ["old-big"]);
	assert.equal(await h.emit("turn_end", { outcome: "aborted", entries: [] }, hCtx), undefined);
	const keptDraft = { type: "context_edit", targetId: "old-big", replacement: { content: [{ type: "text", text: "kept" }] } };
	assert.equal(await h.emit("turn_end", { outcome: "completed", entries: [keptDraft] }, hCtx), undefined);

	// Sibling turn_end drafts (event.entries) are excluded BEFORE savings/window math and stale plans.
	{
		const sibling = { type: "context_edit", targetId: "old-big", replacement: { content: [{ type: "text", text: "sibling note" }] } };
		const onlyOther = await h.emit("turn_end", { outcome: "completed", entries: [sibling] }, mockCtx({
			sessionManager: { getBranch: () => [], buildSessionProjection: () => ({ entries }) },
		}));
		assert.equal(onlyOther, undefined, "no leftover candidates once sibling draft removed the big output");
		const rDrafts = await h.emit("turn_end", { outcome: "completed", entries: [sibling] }, mockCtx({
			sessionManager: { getBranch: () => [], buildSessionProjection: () => ({ entries }) },
		}));
		assert.equal(rDrafts, undefined);
	}
});

test("turn_end combines stale-read and prune without duplicate target ids", async () => {
	// Combined stale-read + prune in one turn_end never emit same targetId twice.
	const h = harness(compactionPlus);
	const f = join(tmp, "combo.txt");
	writeFileSync(f, "old\n");
	const comboEntries = [
		...toolPair("cr1", "cc1", "read", { path: f }, "x".repeat(120000), Date.now() - 60000),
		entry("old-bash", "y".repeat(120000)),
		entry("recent-bash", "z".repeat(180000)),
	];
	// Add later edit so read is stale, then check no duplicate targets.
	comboEntries.push(...toolPair("ce1", "cc2", "edit", { path: f }, "ok", Date.now() - 30000));
	const combined = await h.emit("turn_end", { outcome: "completed", entries: [] }, mockCtx({
		sessionManager: { getBranch: () => [], buildSessionProjection: () => ({ entries: comboEntries }) },
	}));
	const ids = (combined?.entries ?? []).map(e => e.targetId);
	assert.equal(ids.length, new Set(ids).size, "stale and prune target sets must be disjoint");
});

test("hygiene capture and planTurnHygiene contain bounded maps and bad events", async () => {
	// Hygiene direct unit coverage: bounded capture map, throwing event, invalid projections.
	{
		const cap = new Map();
		const prevCap = process.env.PI_COMPACTION_MAX_CAPTURED_INPUTS;
		process.env.PI_COMPACTION_MAX_CAPTURED_INPUTS = "1";
		try {
			captureToolResult(cap, { toolCallId: "c1", toolName: "read", input: { path: "a" } });
			captureToolResult(cap, { toolCallId: "c2", toolName: "write", input: undefined });
			assert.equal(cap.size, 1);
			assert.equal(cap.has("c1"), false);
			assert.equal(cap.has("c2"), true);
			captureToolResult(cap, { toolCallId: "ignored", toolName: "unknown", input: {} });
			captureToolResult(cap, { get toolName() { throw new Error("bad event"); } });
		} finally {
			if (prevCap === undefined) delete process.env.PI_COMPACTION_MAX_CAPTURED_INPUTS;
			else process.env.PI_COMPACTION_MAX_CAPTURED_INPUTS = prevCap;
		}
		assert.equal(
			await planTurnHygiene({ outcome: "completed", entries: [] }, mockCtx({
				sessionManager: { getBranch() { throw new Error("branch failed"); }, buildSessionProjection: () => ({ entries: [] }) },
			}), new Map()),
			undefined,
		);
		assert.equal(
			await planTurnHygiene({ outcome: "completed" }, mockCtx({
				sessionManager: { getBranch: () => [], buildSessionProjection: () => ({ entries: "not-an-array" }) },
			}), new Map()),
			undefined,
		);
		assert.equal(
			await planTurnHygiene({ outcome: "completed", entries: [{ type: "context_edit", targetId: 7 }] }, mockCtx({
				sessionManager: { getBranch: () => [{ type: "context_edit", targetId: 42 }, null], buildSessionProjection: () => ({ entries: [] }) },
			}), new Map()),
			undefined,
		);
	}
});

test("planPrune covers protected calls, short tails, sorting limits, and duplicate targets", () => {
	// Coverage for protected call sites, empty token messages, short tails, sorting limits and duplicate target ids.
	{
		const recentFor = (id) => entry(id, "x".repeat(180000));
		const skillCall = new Map([["tc-skill-call", { name: "skill" }]]);
		assert.deepEqual(
			planPrune(
				[
					entry("skill-call", "s".repeat(120000), { toolName: "bash", toolCallId: "tc-skill-call" }),
					recentFor("recent-skill"),
				],
				skillCall,
			).edits,
			[],
		);
		const makeBashCall = (id, command) => ({
			message: { role: "assistant", content: [{ type: "toolCall", id, name: "bash", arguments: { command } }] },
		});
		const protectedBlkCalls = buildCallIndex(
			[makeBashCall("c-blk-prot", "blk-edit /repo/skills/foo/SKILL.md --old a --new b")],
			new Map(),
		);
		assert.deepEqual(
			planPrune(
				[
					entry("blk-protected", "z".repeat(120000), { toolName: "bash", toolCallId: "c-blk-prot" }),
					recentFor("recent-blk-prot"),
				],
				protectedBlkCalls,
			).edits,
			[],
		);
		const emptyTokens = {
			sourceEntry: { id: "empty-tokens", type: "message" },
			messages: [{ role: "toolResult", toolName: "bash", toolCallId: "c-empty-tokens", content: [], timestamp: 1 }],
		};
		assert.deepEqual(planPrune([emptyTokens, recentFor("recent-empty")]).edits, []);

		const prevTail = process.env.PI_PRUNE_TAIL_CHARS;
		const prevMaxEdits = process.env.PI_PRUNE_MAX_EDITS;
		try {
			process.env.PI_PRUNE_TAIL_CHARS = "1000000";
			assert.deepEqual(planPrune([entry("short-tail", "y".repeat(60000)), recentFor("recent-tail")]).edits, []);
			process.env.PI_PRUNE_TAIL_CHARS = "800";
			process.env.PI_PRUNE_MAX_EDITS = "2";
			const many = [
				entry("old-a", "a".repeat(60000)),
				entry("old-b", "b".repeat(70000)),
				entry("old-c", "c".repeat(80000)),
				recentFor("recent-many"),
			];
			const sorted = planPrune(many);
			assert.deepEqual(sorted.edits.map((e) => e.targetId), ["old-c", "old-b"]);
		} finally {
			if (prevTail === undefined) delete process.env.PI_PRUNE_TAIL_CHARS;
			else process.env.PI_PRUNE_TAIL_CHARS = prevTail;
			if (prevMaxEdits === undefined) delete process.env.PI_PRUNE_MAX_EDITS;
			else process.env.PI_PRUNE_MAX_EDITS = prevMaxEdits;
		}

		const duplicateTarget = [
			{
				sourceEntry: { id: "same-target", type: "message" },
				messages: [
					{
						role: "toolResult",
						toolName: "bash",
						toolCallId: "c-dup1",
						content: [{ type: "text", text: "a".repeat(200000) }],
						timestamp: 1,
					},
				],
			},
			{
				sourceEntry: { id: "same-target", type: "message" },
				messages: [
					{
						role: "toolResult",
						toolName: "bash",
						toolCallId: "c-dup2",
						content: [{ type: "text", text: "b".repeat(210000) }],
						timestamp: 2,
					},
				],
			},
			recentFor("recent-dup"),
		];
		const deduped = planPrune(duplicateTarget);
		assert.deepEqual(deduped.edits.map((e) => e.targetId), ["same-target"]);
	}
});

after(() => {
	rmSync(tmp, { recursive: true, force: true });
});
