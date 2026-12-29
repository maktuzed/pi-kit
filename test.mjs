import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, symlinkSync, unlinkSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { getPackageDir } from "@earendil-works/pi-coding-agent";
const { getSupportedThinkingLevels } = await import(pathToFileURL(join(getPackageDir(), "..", "pi-ai", "dist", "models.js")).href);

const root = fileURLToPath(new URL(".", import.meta.url));
const cp = await import(pathToFileURL(join(root, "compaction-plus", "index.ts")).href);
const compactionPlus = cp.default;

const model = { provider: "farm-16k", id: "m1", contextWindow: 200000, maxTokens: 32000, reasoning: true };

function harness(extensionFactory, settings, extraCtx) {
	const handlers = {};
	const commands = {};
	const pi = {
		on: (name, fn) => {
			(handlers[name] ??= []).push(fn);
		},
		registerCommand: (name, definition) => {
			commands[name] = definition;
		},
		getSettings: () => (settings ? settings() : { retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 } }),
	};
	extensionFactory(pi);
	return {
		handlers,
		commands,
		emit: async (name, event, ctx) => {
			let result;
			for (const fn of handlers[name] ?? []) result = (await fn(event, { ...ctx, ...extraCtx })) ?? result;
			return result;
		},
	};
}

function mockCtx(overrides = {}) {
	return {
		cwd: "/tmp",
		model,
		ui: { notify() {} },
		sessionManager: {
			getSessionId: () => "test-session",
			getBranch: () => [],
			buildSessionProjection: () => ({ entries: [] }),
		},
		...overrides,
	};
}

// ============================================================================
// Handoff via Pi's compact()
// ============================================================================

function prepFixture(overrides = {}) {
	return {
		firstKeptEntryId: "kept-1",
		messagesToSummarize: [
			{ role: "user", content: "Implement feature X in src/a.ts", timestamp: 1 },
			{ role: "assistant", content: [{ type: "toolCall", id: "r1", name: "read", arguments: { path: "src/secret.ts" } }], timestamp: 2 },
			{ role: "toolResult", toolCallId: "r1", toolName: "read", content: [{ type: "text", text: "SECRET_RAW_FILE_BODY".repeat(100) + "TAIL_AFTER_2000_CHARS" + "x".repeat(1000) }], isError: false, timestamp: 3 },
			{ role: "assistant", content: [{ type: "toolCall", id: "e1", name: "edit", arguments: { path: "src/a.ts", edits: [{ oldText: "a", newText: "b" }] } }], timestamp: 4 },
		],
		turnPrefixMessages: [],
		isSplitTurn: false,
		tokensBefore: 170000,
		previousSummary: undefined,
		fileOps: { read: new Set(["src/secret.ts"]), written: new Set(), edited: new Set(["src/a.ts"]) },
		settings: { enabled: true, reserveTokens: 30000, keepRecentTokens: 20000 },
		...overrides,
	};
}

const VALID_HANDOFF = `## Goal
Ship feature X.

## Progress
### Done
- [x] Edited src/a.ts
### Pending
- [ ] Run tests`;

async function testHandoff() {
	const goodResponse = {
		stopReason: "stop",
		content: [{ type: "text", text: VALID_HANDOFF }],
		usage: { input: 100, output: 80, totalTokens: 180, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	};

	// 1. Success: delegates to Pi compact(), passes thinkingLevel low, omits read bodies, keeps native file lists.
	{
		let seenReasoning;
		let seenPrompt = "";
		const h = harness(compactionPlus);
		const ctx = mockCtx({
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "k" }),
				streamSimple(m, context, opts) {
					seenReasoning = opts.reasoning;
					seenPrompt = JSON.stringify(context.messages ?? []) + (context.systemPrompt || "");
					return { async result() { return goodResponse; } };
				},
			},
		});
		const res = await h.emit("session_before_compact", { reason: "threshold", preparation: prepFixture(), branchEntries: [], signal: new AbortController().signal }, ctx);
		assert.ok(res?.compaction);
		assert.equal(res.cancel, undefined);
		assert.equal(res.compaction.firstKeptEntryId, "kept-1");
		assert.equal(res.compaction.tokensBefore, 170000);
		assert.equal(res.compaction.details.method, "handoff");
		assert.ok(res.compaction.summary.includes(VALID_HANDOFF));
		assert.match(res.compaction.summary, /<read-files>[\s\S]*src\/secret\.ts[\s\S]*<\/read-files>/);
		assert.match(res.compaction.summary, /<modified-files>[\s\S]*src\/a\.ts[\s\S]*<\/modified-files>/);
		assert.equal(seenReasoning, "low", "handoff must request low reasoning regardless of session thinking level");
		assert.ok(seenPrompt.includes("## Failed Attempts") && seenPrompt.includes("## Verified State"));
		assert.ok(seenPrompt.includes("SECRET_RAW_FILE_BODY"), "read bodies reach summarizer so summary can capture code context");
		assert.ok(seenPrompt.includes("TAIL_AFTER_2000_CHARS") === false, "Pi's native 2000-char per-tool-result clip applies");
	}

	// 2. Length stop retried once, then succeeds.
	{
		let calls = 0;
		const h = harness(compactionPlus);
		const ctx = mockCtx({
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "k" }),
				streamSimple() {
					calls++;
					const r = calls === 1
						? { stopReason: "length", content: [{ type: "text", text: "partial" }] }
						: goodResponse;
					return { async result() { return r; } };
				},
			},
		});
		const res = await h.emit("session_before_compact", { reason: "threshold", preparation: prepFixture(), branchEntries: [], signal: new AbortController().signal }, ctx);
		assert.ok(res?.compaction, "second attempt should produce handoff");
		assert.equal(calls, 2);
	}

	// 3. Persistent failure: falls back to stock without cancel/abort, warns only for manual.
	{
		let calls = 0;
		let aborts = 0;
		const notices = [];
		const h = harness(compactionPlus);
		const ctx = mockCtx({
			abort() { aborts++; },
			ui: { notify(m, level) { notices.push({ m, level }); } },
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "k" }),
				streamSimple() {
					calls++;
					return { async result() { return { stopReason: "length", content: [] }; } };
				},
			},
		});
		const sig = new AbortController().signal;
		const autoRes = await h.emit("session_before_compact", { reason: "threshold", preparation: prepFixture(), branchEntries: [], signal: sig }, ctx);
		assert.equal(autoRes, undefined);
		assert.equal(aborts, 0);
		assert.equal(notices.length, 0, "auto failure stays silent, Pi shows its own error");
		const manualRes = await h.emit("session_before_compact", { reason: "manual", preparation: prepFixture(), branchEntries: [], signal: sig }, ctx);
		assert.equal(manualRes, undefined);
		assert.equal(aborts, 0);
		assert.equal(notices.length, 1);
		assert.match(notices[0].m, /using default Pi compaction/);
	}

	// 4. Robust when pi.getSettings() throws (uninitialized runtime) or auth missing.
	{
		let hook;
		const pi = { on: (n, f) => { if (n === "session_before_compact") hook = f; }, getSettings() { throw new Error("Extension runtime not initialized"); } };
		compactionPlus(pi);
		const ctx = mockCtx({
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "k" }),
				streamSimple: () => ({ async result() { return goodResponse; } }),
			},
		});
		const res = await hook({ reason: "threshold", preparation: prepFixture(), branchEntries: [], signal: new AbortController().signal }, ctx);
		assert.ok(res?.compaction, "handoff should still work with default retry policy");
	}

	// 5. Aborted event signal: never notifies.
	{
		const notices = [];
		const ac = new AbortController();
		ac.abort();
		const h = harness(compactionPlus);
		const ctx = mockCtx({
			ui: { notify(m) { notices.push(m); } },
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "k" }),
				streamSimple: () => { throw new Error("network should not run on aborted signal"); },
			},
		});
		const res = await h.emit("session_before_compact", { reason: "manual", preparation: prepFixture(), branchEntries: [], signal: ac.signal }, ctx);
		assert.equal(res, undefined);
		assert.equal(notices.length, 0);
	}

	// Malformed historical toolCall with undefined arguments never crashes compact() serialization.
	{
		let sawArgs;
		const h = harness(compactionPlus);
		const prep = prepFixture();
		prep.messagesToSummarize = [
			{ role: "assistant", content: [{ type: "toolCall", id: "broken", name: "bash", arguments: undefined }], timestamp: 1 },
		];
		const ctx = mockCtx({
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "k" }),
				streamSimple(m, c) {
					sawArgs = JSON.stringify(c);
					return { async result() { return { stopReason: "stop", content: [{ type: "text", text: VALID_HANDOFF }], usage: goodResponse.usage }; } };
				},
			},
		});
		const res = await h.emit("session_before_compact", { reason: "threshold", preparation: prep, branchEntries: [], signal: new AbortController().signal }, ctx);
		assert.ok(res?.compaction, "handoff should survive undefined toolCall arguments");
		assert.ok(!sawArgs.includes('bash(undefined)'), "undefined args normalized to {}");
	}

	// Handlers registered: only three lightweight hooks, no session_compact* interference.
	assert.deepEqual(Object.keys(harness(compactionPlus).handlers).sort(), ["session_before_compact", "tool_result", "turn_end"]);
}

// ============================================================================
// Stale-read eviction
// ============================================================================

const tmp = mkdtempSync(join(tmpdir(), "cp-stale-test-"));

function toolPair(entryId, callId, name, args, resultText, time, extraResult = {}) {
	return [
		{
			sourceEntry: { type: "message", id: "a" + entryId, message: { role: "assistant", timestamp: time, content: [{ type: "toolCall", id: callId, name, arguments: args }] } },
			messages: [{ role: "assistant", timestamp: time, content: [{ type: "toolCall", id: callId, name, arguments: args }] }],
		},
		{
			sourceEntry: { type: "message", id: entryId, message: { role: "toolResult", toolCallId: callId, toolName: name, timestamp: time + 1, content: [{ type: "text", text: resultText }], ...extraResult } },
			messages: [{ role: "toolResult", toolCallId: callId, toolName: name, timestamp: time + 1, content: [{ type: "text", text: resultText }], isError: false, ...extraResult }],
		},
	];
}

function testStaleReads() {
	const run = (entries, skip = new Set(), cap = new Map()) => cp.planStaleReads(entries, tmp, cp.buildCallIndex(entries, cap), skip);
	const f = join(tmp, "file.txt");
	writeFileSync(f, "one\ntwo\nthree\n");
	const now = Date.now();
	const t = now + 60_000; // strictly after file mtime so disk check does not fire

	// 1. Edit evicts earlier read with "modified"; failed edit does not.
	{
		const entries = [
			...toolPair("r1", "c1", "read", { path: f }, "one\ntwo\nthree\n", t),
			...toolPair("e1", "c2", "edit", { path: f, edits: [{ oldText: "one", newText: "1" }] }, "ok", t + 10),
			...toolPair("e2", "c3", "edit", { path: f, edits: [{ oldText: "zz", newText: "z" }] }, "not found", t + 20, { isError: true }),
		];
		const edits = run(entries);
		assert.deepEqual(edits.map(e => e.targetId), ["r1"]);
		assert.match(edits[0].replacement.content[0].text, /file was modified later/);
	}

	// 2. Full read is not evicted by partial read; partial read IS evicted by covering full read; re-read marks "reread".
	{
		const partialText = "line\n".repeat(10) + "\n\n[Showing lines 1-10 of 100. Use offset=11 to continue.]";
		const partialArgs = { path: f, limit: 10 };
		const fullFirst = [
			...toolPair("rFull", "c1", "read", { path: f }, "line\n".repeat(50), t),
			...toolPair("rPart", "c2", "read", partialArgs, partialText, t + 100),
		];
		assert.equal(run(fullFirst).length, 0, "partial re-read must not evict full read");

		const partFirst = [
			...toolPair("rPart", "c1", "read", partialArgs, partialText, t),
			...toolPair("rFull", "c2", "read", { path: f }, "line\n".repeat(50), t + 100),
		];
		const ev = run(partFirst);
		assert.deepEqual(ev.map(e => e.targetId), ["rPart"]);
		assert.match(ev[0].replacement.content[0].text, /read again later/);
	}

	// 3. Two non-overlapping partial reads coexist; covering overlap evicts.
	{
		const p1 = "a\n".repeat(10) + "\n\n[Showing lines 1-10 of 100. Use offset=11 to continue.]";
		const p2 = "b\n".repeat(10) + "\n\n[Showing lines 20-29 of 100. Use offset=30 to continue.]";
		const entries = [
			...toolPair("p1", "c1", "read", { path: f, offset: 1, limit: 10 }, p1, t),
			...toolPair("p2", "c2", "read", { path: f, offset: 20, limit: 10 }, p2, t + 50),
		];
		assert.equal(run(entries).length, 0);
	}

	// 4. External disk modification (mtime later) evicts remaining active read; ENOENT evicts.
	{
		const f4 = join(tmp, "external.txt");
		writeFileSync(f4, "body");
		const readTime = Date.now() - 30_000;
		const beforeDate = new Date(readTime - 10_000);
		utimesSync(f4, beforeDate, beforeDate);
		const entries = [...toolPair("r1", "c1", "read", { path: f4 }, "body", readTime)];
		assert.equal(run(entries).length, 0, "mtime older than read is kept");
		const afterDate = new Date(readTime + 10_000);
		utimesSync(f4, afterDate, afterDate);
		const ev = run(entries);
		assert.equal(ev.length, 1);
		assert.match(ev[0].replacement.content[0].text, /file changed on disk later/);
		const ghost = join(tmp, "does-not-exist.txt");
		const ev2 = run([...toolPair("g1", "cg", "read", { path: ghost }, "old", readTime)]);
		assert.equal(ev2.length, 1);
	}

	// 5. Relative path + symlink alias resolve to the same file.
	{
		const realF = join(tmp, "real.txt");
		writeFileSync(realF, "content");
		const linkF = join(tmp, "alias-link.txt");
		symlinkSync(realF, linkF);
		const entries = [
			...toolPair("r1", "c1", "read", { path: linkF }, "content", t),
			...toolPair("w1", "c2", "write", { path: realF, content: "new" }, "ok", t + 10),
		];
		const ev = run(entries);
		assert.deepEqual(ev.map(e => e.targetId), ["r1"]);
	}

	// 6. Nested edit with omitted arguments resolves via captured map.
	{
		const resMsg = { role: "toolResult", toolCallId: "root1", toolName: "codemode", timestamp: t + 10, content: [{ type: "text", text: "done" }], isError: false, nestedCalls: { calls: [{ id: "n1", name: "edit", status: "ok", argumentsBytes: 9000 }] } };
		const entries = [
			...toolPair("r1", "c1", "read", { path: f }, "body", t),
			{ sourceEntry: { type: "message", id: "root1" }, messages: [resMsg] },
		];
		assert.equal(run(entries).length, 0, "without capture, omitted args are skipped safely");
		const cap = new Map([["n1", { name: "edit", path: f }]]);
		const ev = run(entries, new Set(), cap);
		assert.deepEqual(ev.map(e => e.targetId), ["r1"]);
	}

	// 7. editedTargets skips already replaced entries and compaction boundaries.
	{
		const entries = [
			{ sourceEntry: { id: "comp1", type: "compaction" }, messages: [] },
			...toolPair("r1", "c1", "read", { path: f }, "body", t),
			...toolPair("r2", "c2", "read", { path: f }, "body", t + 10),
		];
		assert.deepEqual(run(entries, new Set(["r1"])).map(e => e.targetId), []);
	}

	// 8. bash-embedded blk-* operations: parser, stale eviction, ranges and spill.
	{
		const ops = cp.parseBlkOps("cd /x && blk-read 'a b.txt' --offset 10 --limit 5 && blk-edit a.txt --old 'blk-read nope' --new x ; blk-toolkit.sh write /tmp/out");
		assert.deepEqual(ops, [
			{ kind: "read", path: "a b.txt", offset: 10 },
			{ kind: "edit", path: "a.txt" },
			{ kind: "write", path: "/tmp/out" },
		]);
		assert.deepEqual(cp.parseBlkOps("blk-read /x --offset=7 --json").map(op => op.kind + ":" + op.path + ":" + (op.offset ?? "")), ["read:/x:7"]);
		assert.deepEqual(cp.parseBlkOps("echo 'blk-edit nope' && grep blk-read /tmp"), []);
		assert.deepEqual(cp.parseBlkOps("blk-read foo\\ bar.txt --offset 3").map(op => op.kind + ":" + op.path + ":" + (op.offset ?? "")), ["read:foo bar.txt:3"]);
		assert.deepEqual(cp.parseBlkOps("blk-edit --old A --new B -- -f.txt").map(op => op.kind + ":" + op.path), ["edit:-f.txt"]);
		assert.deepEqual(cp.parseBlkOps("blk-read -- --offset").map(op => op.kind + ":" + op.path + ":" + (op.offset ?? "")), ["read:--offset:"]);
		assert.deepEqual(cp.blkReadRange({ content: [{ type: "text", text: "line\n" + "[Showing lines 1-4 of 100. Use --offset 5 to continue.]" }] }), { start: 1, end: 4 });
		assert.deepEqual(cp.blkReadRange({ content: [{ type: "text", text: JSON.stringify({ offset: 5, lines: ["a", "b"], total_lines: 20 }) }] }), { start: 5, end: 6 });

		const fBlk = join(tmp, "blk.txt");
		writeFileSync(fBlk, "one\ntwo\nthree\n");
		const evEdit = run([
			...toolPair("br1", "bc1", "bash", { command: `blk-read ${fBlk}` }, "one\ntwo\nthree\n", t),
			...toolPair("be1", "bc2", "bash", { command: `blk-edit ${fBlk} --old one --new 1` }, "ok", t + 10),
		]);
		assert.deepEqual(evEdit.map(e => e.targetId), ["br1"]);
		assert.match(evEdit[0].replacement.content[0].text, /file was modified later/);

		const evWrite = run([
			...toolPair("bw1", "bcw1", "bash", { command: `blk-toolkit.sh read ${fBlk}` }, "one\ntwo\nthree\n", t),
			...toolPair("bw2", "bcw2", "bash", { command: `blk-toolkit.sh write ${fBlk}` }, "ok", t + 10),
		]);
		assert.deepEqual(evWrite.map(e => e.targetId), ["bw1"]);

		const partialText = "a\nb\nc\nd\n\n[Showing lines 1-4 of 100. Use --offset 5 to continue.]";
		const fullText = Array.from({ length: 60 }, (_, i) => "line " + i).join("\n");
		assert.equal(run([
			...toolPair("bf", "bcf", "bash", { command: `blk-read ${fBlk}` }, fullText, t),
			...toolPair("bp", "bcp", "bash", { command: `blk-read ${fBlk} --max-bytes 100` }, partialText, t + 10),
		]).length, 0, "partial blk-read does not evict full blk-read");
		const evCover = run([
			...toolPair("bp1", "bcp1", "bash", { command: `blk-read ${fBlk} --max-bytes 100` }, partialText, t),
			...toolPair("bf1", "bcf1", "bash", { command: `blk-read ${fBlk}` }, fullText, t + 10),
		]);
		assert.deepEqual(evCover.map(e => e.targetId), ["bp1"]);
		assert.match(evCover[0].replacement.content[0].text, /read again later/);
		const evReread = run([
			...toolPair("bp2", "bcp2", "bash", { command: `blk-read ${fBlk} --max-bytes 100` }, partialText, t),
			...toolPair("bp3", "bcp3", "bash", { command: `blk-read ${fBlk} --max-bytes 100` }, partialText, t + 10),
		]);
		assert.deepEqual(evReread.map(e => e.targetId), ["bp2"]);

		const spillPath = "/tmp/pi-bash-spill-blk.log";
		const spillOut = toolPair("bspill", "cbspill", "bash", { command: "pytest" }, `[Showing lines 1-100 of 999. Full output: ${spillPath}]`, t);
		const spillRead = toolPair("bsr", "cbsr", "bash", { command: `blk-read ${spillPath}` }, "z".repeat(1000), t + 10);
		const evSpill = run([...spillRead, ...spillOut]);
		assert.deepEqual(evSpill.map(e => e.targetId), ["bsr"]);
		assert.match(evSpill[0].replacement.content[0].text, /bash spill log.*re-read that path/);
	}
}

// ============================================================================
// Output pruning (merged from tool-output-prune)
// ============================================================================

const entry = (id, text, extra = {}) => ({
	sourceEntry: { id, type: "message" },
	messages: [{ role: "toolResult", toolName: "bash", toolCallId: "tc-" + id, content: [{ type: "text", text }], timestamp: 1, ...extra }],
});

async function testPrune() {
	const entries = [
		entry("old-big", "y".repeat(120000)),
		entry("old-skill", "z".repeat(200000), { toolName: "skill", content: [{ type: "text", text: '<skill name="x">' + "z".repeat(200000) + "</skill>" }] }),
		entry("old-small", "small"),
		entry("old-pruned", "[Output truncated - 99999 tokens]"),
		entry("recent-big", "x".repeat(180000)),
	];
	const plan = cp.planPrune(entries);
	assert.equal(plan.edits.length, 1);
	assert.equal(plan.edits[0].targetId, "old-big");
	assert.ok(plan.edits[0].replacement.content[0].text.startsWith("[Output truncated - 30000 tokens]\n\n"));
	assert.ok(plan.savedTokens > 29000 && plan.savedTokens < 30000);


	// Command preview and tail failure summary / full-output path survive pruning.
	{
		const log = "info line detail\n".repeat(8000) +
			"\nFAILED test_a.py::test_x - AssertionError: 1 != 2\n[Showing lines 1-100 of 999. Full output: /tmp/pi-bash-abc.log]\n\nCommand exited with code 1";
		const e = [
			{ sourceEntry: { id: "b1", type: "message" }, messages: [{ role: "toolResult", toolCallId: "call-bash-1", toolName: "bash", content: [{ type: "text", text: log }], timestamp: 1 }] },
			entry("recent", "x".repeat(180000)),
		];
		const calls = cp.buildCallIndex([{ message: { role: "assistant", content: [{ type: "toolCall", id: "call-bash-1", name: "bash", arguments: { command: "pytest -q tests/\n test_a.py" } }] } }], new Map());
		assert.equal(calls.get("call-bash-1").command, "pytest -q tests/ test_a.py", "callSite normalizes whitespace");
		const r = cp.planPrune(e, calls);
		assert.equal(r.edits.length, 1);
		const out = r.edits[0].replacement.content[0].text;
		assert.ok(out.startsWith("[Output truncated - ") && out.includes('command: "pytest -q tests/ test_a.py"]'), "command preview sanitized into header");
		assert.ok(out.includes("FAILED test_a.py::test_x - AssertionError: 1 != 2"), "failure line kept in tail");
		assert.ok(out.includes("Full output: /tmp/pi-bash-abc.log") && out.includes("Command exited with code 1"), "full log path and exit code kept");
		// Already-replaced new-format notice is never pruned again.
		const again = [{ sourceEntry: { id: "b1", type: "message" }, messages: [{ role: "toolResult", toolCallId: "call-bash-1", toolName: "bash", content: [{ type: "text", text: out }], timestamp: 2 }] }, entry("recent2", "x".repeat(180000))];
		assert.equal(cp.planPrune(again, calls).edits.length, 0, "new prune format idempotent");
	}

	// Bash spill log read is not pinned as active: planPrune may reclaim it.
	{
		const spill = "/tmp/pi-bash-spill.log";
		const bashOut = [{ sourceEntry: { id: "b-sh", type: "message" }, messages: [{ role: "toolResult", toolCallId: "c-bash-sh", toolName: "bash", content: [{ type: "text", text: "[Showing lines 1-100 of 999. Full output: " + spill + "]" }] }] }];
		const spillRead = [{ sourceEntry: { id: "r-sh", type: "message" }, messages: [{ role: "toolResult", toolCallId: "c-read-sh", toolName: "read", content: [{ type: "text", text: "z".repeat(120000) }] }] }];
		const calls = new Map([
			["c-read-sh", { name: "read", path: spill }],
			["c-bash-sh", { name: "bash" }],
		]);
		const stale = cp.planStaleReads([...spillRead, ...bashOut], "/tmp", calls);
		assert.deepEqual(stale.map(e => e.targetId), ["r-sh"], "spill read is evicted via stale-read");
		assert.match(stale[0].replacement.content[0].text, /bash spill log.*re-read that path/);
		assert.equal(cp.planPrune([...spillRead, ...bashOut], calls).edits.length, 0, "read stays owned by stale-read");
	}

	assert.equal(cp.planPrune([entry("old", "y".repeat(60000)), entry("recent", "x".repeat(180000))]).edits.length, 0, "below minimum savings");
	assert.equal(cp.planPrune([entry("recent", "x".repeat(180000))]).edits.length, 0, "protected window");
	assert.deepEqual(cp.planPrune(entries, new Map(), new Set(["old-big"])).edits, [], "already edited target skipped");
	assert.deepEqual(
		cp.planPrune([entry("old-long-spill", `[Output too large (123 tokens); full result text saved to /tmp/${"x".repeat(120000)}. Read that file if needed.]`), entry("recent", "x".repeat(180000))]).edits,
		[],
	);
	assert.deepEqual(cp.planPrune([entry("old-space", " ".repeat(120000)), entry("recent", "x".repeat(180000))]).edits.map(e => e.targetId), ["old-space"]);

	// Skill path protection via calls map (single precomputed lookup map).
	const skillOut = [entry("skill-out", "s".repeat(120000), { toolName: "grep", toolCallId: "c-skill" }), entry("recent-big", "x".repeat(180000))];
	assert.deepEqual(cp.planPrune(skillOut).edits.map(e => e.targetId), ["skill-out"]);
	const callMap = (path) => new Map([["c-skill", { name: "grep", path }]]);
	assert.deepEqual(cp.planPrune(skillOut, callMap("C:\\repo\\.pi\\Skills\\SKILL.md")).edits, []);
	assert.deepEqual(cp.planPrune(skillOut, callMap("skills/foo/reference.md")).edits, []);
	assert.deepEqual(cp.planPrune(skillOut, callMap("/repo/NOT_SKILL.md")).edits.map(e => e.targetId), ["skill-out"]);

	// read results are owned by stale-read planner and never cut by prune.
	const readEntry = [entry("old-read", "r".repeat(120000), { toolName: "read", toolCallId: "c-read" }), entry("recent-big", "x".repeat(180000))];
	assert.deepEqual(cp.planPrune(readEntry).edits, []);
	assert.deepEqual(cp.planPrune(readEntry, new Map([["c-read", { name: "read", path: "/repo/src/app.ts" }]])).edits, []);

	// bash blk-read results are owned by stale-read too; bash SKILL.md paths are protected from prune.
	const bashCall = (id, command) => ({ message: { role: "assistant", content: [{ type: "toolCall", id, name: "bash", arguments: { command } }] } });
	{
		const oldBlkRead = [entry("old-blk-read", "r".repeat(120000), { toolName: "bash", toolCallId: "c-blk-read" }), entry("recent-big2", "x".repeat(180000))];
		const calls = cp.buildCallIndex([bashCall("c-blk-read", "blk-read /repo/src/app.ts")], new Map());
		assert.deepEqual(cp.planPrune(oldBlkRead, calls).edits, []);
		const oldBlkSkill = [entry("old-blk-skill", "s".repeat(120000), { toolName: "bash", toolCallId: "c-blk-skill" }), entry("recent-big3", "x".repeat(180000))];
		const skillCalls = cp.buildCallIndex([bashCall("c-blk-skill", "blk-read /repo/skills/foo/SKILL.md")], new Map());
		assert.deepEqual(cp.planPrune(oldBlkSkill, skillCalls).edits, []);
		const oldBlkBash = [entry("old-blk-bash", "b".repeat(120000), { toolName: "bash", toolCallId: "c-blk-bash" }), entry("recent-big4", "x".repeat(180000))];
		const bashCalls = cp.buildCallIndex([bashCall("c-blk-bash", "blk-edit /repo/src/app.ts --old a --new b")], new Map());
		assert.deepEqual(cp.planPrune(oldBlkBash, bashCalls).edits.map(e => e.targetId), ["old-blk-bash"]);
	}

	// Nested skill protection and omitted arguments (pre-resolved into calls map).
	const nestedSkill = entry("old-nested", "z".repeat(120000), { toolName: "codemode", nestedCalls: { calls: [{ id: "n/1", name: "read", status: "ok", arguments: { path: "/repo/.pi/skills/foo/SKILL.md" } }] } });
	const recent = entry("recent", "x".repeat(180000));
	const nestedCalls = cp.buildCallIndex([nestedSkill, recent], new Map());
	assert.equal(cp.planPrune([nestedSkill, recent], nestedCalls).edits.length, 0);
	const omitted = entry("old-omitted", "z".repeat(120000), { toolName: "codemode", nestedCalls: { calls: [{ id: "n-big/1", name: "read", status: "ok", argumentsBytes: 9000 }] } });
	assert.deepEqual(cp.planPrune([omitted, recent]).edits.map(e => e.targetId), ["old-omitted"]);
	const omittedProtected = cp.buildCallIndex([omitted, recent], new Map([["n-big/1", { name: "read", path: "/repo/.pi/skills/foo/SKILL.md" }]]));
	assert.deepEqual(cp.planPrune([omitted, recent], omittedProtected).edits, []);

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

	// Combined stale-read + prune in one turn_end never emit same targetId twice.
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
}


async function testNewHandoff() {
	const handoffExtension = (await import(pathToFileURL(join(root, "handoff", "index.ts")).href)).default;
	const goodResponse = {
		stopReason: "stop",
		content: [{ type: "text", text: VALID_HANDOFF }],
		usage: { input: 100, output: 80, totalTokens: 180, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	};
	const parentSession = "/tmp/parent-session.jsonl";
	const projection = {
		entries: [
			{ sourceEntry: { id: "u1", type: "message" }, messages: [{ role: "user", content: "Do feature X" }] },
			{ sourceEntry: { id: "a1", type: "message" }, messages: [{ role: "assistant", content: [{ type: "toolCall", id: "e1", name: "edit", arguments: { path: "src/a.ts" } }] }] },
			{ sourceEntry: { id: "r1", type: "message" }, messages: [{ role: "toolResult", toolCallId: "e1", content: [{ type: "text", text: "ok" }] }] },
		],
		messages: [
			{ role: "user", content: "Do feature X" },
			{ role: "assistant", content: [{ type: "toolCall", id: "e1", name: "edit", arguments: { path: "src/a.ts" } }] },
		],
	};
	function baseCtx(overrides = {}) {
		const state = { waited: 0, newSessions: [], notices: [], sentUser: 0, aborts: 0 };
		const ctx = {
			model,
			state,
			ui: { notify(m, level) { state.notices.push({ m, level }); } },
			abort() { state.aborts++; },
			async waitForIdle() { state.waited++; },
			sessionManager: {
				getSessionId: () => "handoff-session",
				getSessionFile: () => parentSession,
				buildSessionProjection: () => projection,
			},
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "k" }),
				streamSimple() { return { async result() { return goodResponse; } }; },
			},
			async newSession(options) {
				const messages = [];
				await options.setup?.({ appendMessage(message) { messages.push(message); return "m1"; } });
				const newCtx = { ui: { notify(m, level) { state.notices.push({ m, level }); } }, async sendUserMessage() { state.sentUser++; } };
				await options.withSession?.(newCtx);
				state.newSessions.push({ options, messages });
				return { cancelled: false };
			},
			...overrides,
		};
		return ctx;
	}

	// Success: waits for idle, asks compact() for the compaction-plus handoff format, creates one seeded session, never auto-sends.
	{
		let seenPrompt = "";
		let seenReasoning;
		const h = harness(handoffExtension);
		assert.ok(h.commands.handoff, "registers /handoff command");
		assert.equal(Object.keys(h.handlers).length, 0, "command extension registers no event hooks");
		const ctx = baseCtx({
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "k" }),
				streamSimple(m, c, o) {
					seenPrompt = JSON.stringify(c);
					seenReasoning = o.reasoning;
					return { async result() { return goodResponse; } };
				},
			},
		});
		await h.commands.handoff.handler("focus on tests", ctx);
		assert.equal(ctx.state.waited, 1, "waits for the current run to settle before reading the session");
		assert.equal(seenReasoning, "low");
		assert.ok(seenPrompt.includes("## Failed Attempts") && seenPrompt.includes("## Verified State"), "uses compaction-plus handoff structure");
		assert.ok(seenPrompt.includes("focus on tests"), "passes optional focus to summarizer");
		assert.equal(ctx.state.newSessions.length, 1);
		const { options, messages } = ctx.state.newSessions[0];
		assert.equal(options.parentSession, parentSession);
		assert.equal(messages.length, 1);
		assert.equal(messages[0].role, "user");
		const text = messages[0].content[0].text;
		assert.ok(text.startsWith("Context replaced."), "keeps compaction-plus framing");
		assert.ok(text.includes(VALID_HANDOFF));
		assert.match(text, /<modified-files>[\s\S]*src\/a\.ts[\s\S]*<\/modified-files>/);
		assert.equal(ctx.state.sentUser, 0, "does not auto-send a user prompt");
		assert.ok(ctx.state.notices.some((n) => n.level === "info" && /new session created/i.test(n.m)));
		assert.equal(ctx.state.aborts, 0);
	}

	// Bad path: no model -> warning, no new session.
	{
		const h = harness(handoffExtension);
		const ctx = baseCtx({ model: undefined });
		await h.commands.handoff.handler("", ctx);
		assert.equal(ctx.state.newSessions.length, 0);
		assert.ok(ctx.state.notices.some((n) => n.level === "warning" && /no model selected/i.test(n.m)));
	}

	// Bad path: nothing to summarize -> warning, no new session.
	{
		const h = harness(handoffExtension);
		const ctx = baseCtx({
			sessionManager: {
				getSessionId: () => "empty",
				getSessionFile: () => parentSession,
				buildSessionProjection: () => ({ entries: [], messages: [] }),
			},
		});
		await h.commands.handoff.handler("", ctx);
		assert.equal(ctx.state.newSessions.length, 0);
		assert.ok(ctx.state.notices.some((n) => n.level === "warning" && /nothing to transfer/i.test(n.m)));
	}

	// Bad path: auth failure -> warning, no model call, no new session.
	{
		let calls = 0;
		const h = harness(handoffExtension);
		const ctx = baseCtx({
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: false }),
				streamSimple() { calls++; return { async result() { return goodResponse; } }; },
			},
		});
		await h.commands.handoff.handler("", ctx);
		assert.equal(calls, 0);
		assert.equal(ctx.state.newSessions.length, 0);
		assert.ok(ctx.state.notices.some((n) => n.level === "warning"));
	}

	// Bad path: length cap retried once, then succeeds.
	{
		let calls = 0;
		const h = harness(handoffExtension);
		const ctx = baseCtx({
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "k" }),
				streamSimple() {
					calls++;
					const r = calls === 1 ? { stopReason: "length", content: [{ type: "text", text: "partial" }] } : goodResponse;
					return { async result() { return r; } };
				},
			},
		});
		await h.commands.handoff.handler("", ctx);
		assert.equal(calls, 2);
		assert.equal(ctx.state.newSessions.length, 1);
	}

	// Bad path: persistent summarizer failure -> warning, no new session, no abort.
	{
		const h = harness(handoffExtension);
		const ctx = baseCtx({
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "k" }),
				streamSimple() { return { async result() { return { stopReason: "length", content: [] }; } }; },
			},
		});
		await h.commands.handoff.handler("", ctx);
		assert.equal(ctx.state.newSessions.length, 0);
		assert.equal(ctx.state.aborts, 0);
		assert.ok(ctx.state.notices.some((n) => n.level === "warning"));
	}

	// Bad path: newSession cancelled -> warning, no crash.
	{
		const h = harness(handoffExtension);
		const ctx = baseCtx({ async newSession() { return { cancelled: true }; } });
		await h.commands.handoff.handler("", ctx);
		assert.ok(ctx.state.notices.some((n) => n.level === "warning" && /cancelled/i.test(n.m)));
	}

	// Bad path: malformed historical toolCall.arguments undefined must not crash.
	{
		const h = harness(handoffExtension);
		const badProjection = {
			entries: [{ sourceEntry: { id: "b1", type: "message" }, messages: [
				{ role: "assistant", content: [{ type: "toolCall", id: "bad", name: "bash", arguments: undefined }] },
			] }],
			messages: [],
		};
		const ctx = baseCtx({
			sessionManager: {
				getSessionId: () => "bad",
				getSessionFile: () => parentSession,
				buildSessionProjection: () => badProjection,
			},
		});
		await h.commands.handoff.handler("", ctx);
		assert.equal(ctx.state.newSessions.length, 1);
	}
}

await testNewHandoff();
await testHandoff();
testStaleReads();
await testPrune();

// ============================================================================
// prompt (merged prompt-compact + pi-docs)
// ============================================================================

async function testPrompt() {
  const promptPlugin = (await import(pathToFileURL(join(root, "prompt", "index.ts")).href)).default;

  // before_agent_start: native fields only, constant <tools>, pointer in <docs>, short rules.
  const baseOptions = () => ({
    customPrompt: undefined,
    sections: { docs: "old", tools: "old" },
    toolGuidelines: { read: ["r"], bash: ["PI_* hint"], edit: ["e"], write: ["w"], customTool: ["keep me"] },
    promptGuidelines: ["User rule"],
  });
  {
    const h = harness(promptPlugin);
    assert.deepEqual(Object.keys(h.handlers).sort(), ["before_agent_start", "resources_discover"]);
    const o = baseOptions();
    assert.equal(await h.emit("before_agent_start", { systemPromptOptions: o }, mockCtx()), undefined);
    assert.equal(o.sections.tools, "Tools are declared in the request.");
    assert.ok(o.sections.docs.includes('"pi" skill'));
    assert.deepEqual(o.toolGuidelines, { read: ["r"], bash: ["PI_* hint"], write: ["w"], customTool: ["keep me"] });
    assert.equal(o.promptGuidelines[0], "User rule");
    assert.equal(o.promptGuidelines.length, 6, "5 compact engineering rules appended");
    assert.ok(o.promptGuidelines.slice(1).every(r => r.length < 85), "rules are compact");

    const custom = { ...baseOptions(), customPrompt: "mine" };
    await h.emit("before_agent_start", { systemPromptOptions: custom }, mockCtx());
    assert.equal(custom.sections.tools, "old");
    assert.equal(custom.sections.docs, "old");
    assert.ok(custom.toolGuidelines.edit);

    const lean = {
      ...baseOptions(),
      selectedTools: ["bash"],
      hiddenTools: [],
      skills: [{ name: "x" }],
    };
    await h.emit("before_agent_start", { systemPromptOptions: lean }, mockCtx());
    assert.ok(lean.sections.tools.includes("blk-read") && lean.sections.tools.includes("blk-grep"));
    assert.ok(lean.sections.tools.includes("Exit: 0 ok"));
    assert.ok(!lean.sections.tools.includes("Tools are declared in the request."));
    assert.ok(lean.sections.rules.includes("blk-* replace"));
    assert.ok(lean.sections.tools.includes("never call read/edit/write/grep/find tools"));
    assert.ok(lean.sections.docs.includes("docs"));
    assert.deepEqual(lean.skills, [], "bash-only profile drops skill list");
    assert.equal(lean.promptGuidelines.length, 1, "bash-only rules replace normal rules");

    const leanRead = {
      ...baseOptions(),
      selectedTools: ["read", "bash"],
      hiddenTools: [],
      skills: [{ name: "x" }],
    };
    await h.emit("before_agent_start", { systemPromptOptions: leanRead }, mockCtx());
    assert.ok(leanRead.sections.tools.includes("Two tools: bash and read"));
    assert.ok(leanRead.sections.tools.includes("Use read only for image files"));
    assert.ok(leanRead.sections.tools.includes("never use read for text files"));
    assert.ok(leanRead.sections.tools.includes("blk-read") && leanRead.sections.tools.includes("blk-grep"));
    assert.ok(!leanRead.sections.tools.includes("Only one tool: bash"));
    assert.ok(leanRead.sections.rules.includes("read only shows image files, never text"));
    assert.ok(!leanRead.sections.rules.includes("Use bash for everything;"));
    assert.ok(leanRead.sections.docs.includes("docs"));
    assert.deepEqual(leanRead.skills, [], "read+bash profile drops skill list");
    assert.equal(leanRead.promptGuidelines.length, 1, "read+bash rules replace normal rules");

    const hiddenRead = { ...baseOptions(), selectedTools: ["read", "bash"], hiddenTools: ["read"] };
    await h.emit("before_agent_start", { systemPromptOptions: hiddenRead }, mockCtx());
    assert.ok(hiddenRead.sections.tools.includes("Only one tool: bash"), "hidden read falls back to bash-only contract");

    const multi = { ...baseOptions(), selectedTools: ["bash", "edit"], hiddenTools: [] };
    await h.emit("before_agent_start", { systemPromptOptions: multi }, mockCtx());
    assert.equal(multi.sections.tools, "Tools are declared in the request.");
    assert.equal(multi.promptGuidelines.length, 6);

    const readOnly = { ...baseOptions(), selectedTools: ["read"], hiddenTools: [] };
    await h.emit("before_agent_start", { systemPromptOptions: readOnly }, mockCtx());
    assert.equal(readOnly.sections.tools, "Tools are declared in the request.");
    assert.equal(readOnly.promptGuidelines.length, 6);
  }

  // resources_discover: cache outside repo, idempotent write.
  const prevEnv = process.env.PI_CODING_AGENT_DIR;
  const agentDir = mkdtempSync(join(tmpdir(), "prompt-test-"));
  process.env.PI_CODING_AGENT_DIR = agentDir;
  try {
    const h = harness(promptPlugin);
    const r1 = await h.emit("resources_discover", { cwd: tmp, reason: "startup" }, mockCtx());
    const skillFile = join(agentDir, "cache", "prompt", "SKILL.md");
    assert.deepEqual(r1.skillPaths, [skillFile]);
    const text = readFileSync(skillFile, "utf8");
    assert.ok(text.includes("name: pi") && text.includes("description:"));
    assert.ok(!text.includes("Session mistakes") && !existsSync(join(root, "prompt", "skill")));
    const past = new Date(Math.floor((Date.now() - 60_000) / 1000) * 1000);
    utimesSync(skillFile, past, past);
    await h.emit("resources_discover", { cwd: tmp, reason: "reload" }, mockCtx());
    assert.ok(Math.abs(statSync(skillFile).mtimeMs - past.getTime()) < 1);

    const customCache = join(agentDir, "custom-cache");
    process.env.PI_PROMPT_CACHE_DIR = customCache;
    const r2 = await h.emit("resources_discover", { cwd: tmp, reason: "startup" }, mockCtx());
    assert.deepEqual(r2.skillPaths, [join(customCache, "SKILL.md")]);
    assert.ok(existsSync(join(customCache, "SKILL.md")), "PI_PROMPT_CACHE_DIR overrides cache location");
  } finally {
    delete process.env.PI_PROMPT_CACHE_DIR;
    if (prevEnv === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = prevEnv;
    rmSync(agentDir, { recursive: true, force: true });
  }
}

await testPrompt();
rmSync(tmp, { recursive: true, force: true });
console.log("ALL TESTS PASSED");

async function testConnectTimeout() {
  const ct = await import(pathToFileURL(join(root, "connect-timeout", "index.ts")).href);
  assert.equal(ct.CONNECT_TIMEOUT_MS, 60_000);
  const opts = ct.buildHttpAgentOptions(300_000);
  assert.equal(opts.connect.timeout, 60_000);
  assert.equal(opts.bodyTimeout, 300_000);
  assert.equal(opts.headersTimeout, 300_000);
  assert.equal(ct.buildHttpAgentOptions(0).bodyTimeout, 0, "0 passed through to undici like Pi");

  const pkgDir = getPackageDir();
  const req = createRequire(join(pkgDir, "package.json"));
  const undici = req("undici");
  const prevDispatcher = undici.getGlobalDispatcher();
  try {
    let idleSetting = 300_000;
    const h = harness(ct.default, () => ({ httpIdleTimeoutMs: idleSetting }));
    await h.emit("session_start", { type: "session_start", reason: "startup" }, {});
    const ours = undici.getGlobalDispatcher();
    assert.notEqual(ours, prevDispatcher, "session_start installs custom dispatcher");
    assert.equal(ours.constructor, undici.EnvHttpProxyAgent, "uses undici EnvHttpProxyAgent");

    // Real local HTTP round-trip through global fetch and our dispatcher.
    const { createServer } = await import("node:http");
    const server = createServer((_req, res) => { res.writeHead(200, { "content-type": "text/plain" }); res.end("ok"); });
    await new Promise(r => server.listen(0, "127.0.0.1", r));
    try {
      const port = server.address().port;
      const res = await fetch(`http://127.0.0.1:${port}/`);
      assert.equal(res.status, 200);
      assert.equal(await res.text(), "ok");
    } finally {
      await new Promise(r => server.close(r));
    }

    // Pi resets global dispatcher (e.g. on /reload or changing httpIdleTimeoutMs in /settings).
    const httpDispPath = join(pkgDir, "dist", "core", "http-dispatcher.js");
    const { configureHttpDispatcher, DEFAULT_HTTP_IDLE_TIMEOUT_MS } = await import(pathToFileURL(httpDispPath).href);
    configureHttpDispatcher(idleSetting);
    assert.notEqual(undici.getGlobalDispatcher(), ours);
    await h.emit("turn_start", { type: "turn_start" }, {});
    assert.equal(undici.getGlobalDispatcher(), ours, "turn_start re-asserts cached agent after Pi reset");

    // Pi-native timeout strings ("disabled", numeric strings, invalid -> Pi default) apply cleanly.
    idleSetting = "disabled";
    await h.emit("turn_start", { type: "turn_start" }, {});
    assert.notEqual(undici.getGlobalDispatcher(), ours);
    idleSetting = 45_000;
    await h.emit("turn_start", { type: "turn_start" }, {});
    idleSetting = -5; // invalid -> falls back to Pi default
    await h.emit("turn_start", { type: "turn_start" }, {});
    assert.equal(undici.getGlobalDispatcher().constructor, undici.EnvHttpProxyAgent);
    await undici.getGlobalDispatcher().close();
    await h.emit("session_shutdown", { type: "session_shutdown", reason: "quit" }, {});
    assert.equal(undici.getGlobalDispatcher(), prevDispatcher, "session_shutdown restores dispatcher");
  } finally {
    undici.setGlobalDispatcher(prevDispatcher);
  }
}

await testConnectTimeout();

async function testThinkingLevels() {
  const tl = await import(pathToFileURL(join(root, "thinking-levels", "index.ts")).href);
  assert.deepEqual(tl.buildThinkingLevelMap(["none", "high"]), {
    off: "none", minimal: null, low: null, medium: null, high: "high", xhigh: null, max: null,
  });
  assert.deepEqual(tl.buildThinkingLevelMap(["low", "medium", "high", "xhigh", "max"]), {
    off: null, minimal: null, low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "max",
  });
  assert.deepEqual(tl.buildThinkingLevelMap(["minimal", "low", "medium", "high"]), {
    off: null, minimal: "minimal", low: "low", medium: "medium", high: "high", xhigh: null, max: null,
  });

  // Fake provider /v1/models response, live hook through harness.
  const { createServer } = await import("node:http");
  const models = [{ slug: "test-model", supported_reasoning_levels: [{ effort: "none" }, { effort: "high" }] }];
  const server = createServer((req, res) => {
    if (req.url === "/models" && req.headers.authorization === "Bearer secret") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ models }));
    } else { res.writeHead(401); res.end(); }
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  try {
    const model = { provider: "openai-compatible", id: "test-model", baseUrl: `http://127.0.0.1:${server.address().port}`, reasoning: true };
    const h = harness(tl.default, () => ({}), { model, modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "secret" }) } });
    await h.emit("session_start", { type: "session_start", reason: "startup" }, {});
    assert.deepEqual(model.thinkingLevelMap, tl.buildThinkingLevelMap(["none", "high"]));
    assert.deepEqual(getSupportedThinkingLevels(model), ["off", "high"]);

    process.env.PI_THINKING_LEVELS_DISABLE = "1";
    try {
      const disabledModel = { provider: "openai-compatible", id: "test-model", baseUrl: `http://127.0.0.1:${server.address().port}`, reasoning: true };
      const h2 = harness(tl.default, () => ({}), { model: disabledModel, modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "secret" }) } });
      await h2.emit("session_start", { type: "session_start", reason: "startup" }, {});
      assert.equal(disabledModel.thinkingLevelMap, undefined, "PI_THINKING_LEVELS_DISABLE skips model mutation");
    } finally {
      delete process.env.PI_THINKING_LEVELS_DISABLE;
    }
  } finally {
    await new Promise(r => server.close(r));
  }
}

await testThinkingLevels();

async function testRoi() {
  const roi = await import(pathToFileURL(join(root, "roi", "index.ts")).href);
  assert.equal(roi.cacheHitRate(roi.emptyStats("s")), 0);
  const s = roi.emptyStats("s");
  s.input = 40; s.cacheRead = 60;
  assert.equal(roi.cacheHitRate(s), 60);
  assert.match(roi.statusLine(s), /0t · 0k tok · 60% cache/);

  const agentDir = mkdtempSync(join(tmpdir(), "roi-test-"));
  const prevEnv = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  try {
    const statuses = [];
    let sysPrompt = "x".repeat(400);
    let branch = [];
    const ctx = {
      sessionManager: { getSessionId: () => "sess-1", getBranch: () => branch },
      getSystemPrompt: () => sysPrompt,
      setStatus: (key, text) => statuses.push([key, text]),
    };
    const h = harness(roi.default, () => ({}), ctx);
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
    const openSummary = roi.summarizeRoiLog(lines.slice(0, -1).map((l) => JSON.stringify(l)).join("\n") + "\n", "fallback");
    assert.equal(openSummary.open, true);
    assert.equal(openSummary.session, "fallback");
    assert.equal(openSummary.input, 1000);
    assert.equal(openSummary.promptTokens, 30);
    assert.equal(openSummary.savedTokens, last.savedTokens);
    const closedSummary = roi.summarizeRoiLog(readFileSync(join(agentDir, "roi", "sess-1.jsonl"), "utf8"));
    assert.equal(closedSummary.open, false);
    assert.equal(closedSummary.session, "sess-1");
    assert.equal(closedSummary.input, 1000);
    assert.equal(closedSummary.savedTokens, last.savedTokens);
    assert.equal(closedSummary.cacheHitRate, 75);
    assert.equal(closedSummary.toolCounts.read, 2);
    assert.equal(closedSummary.toolCounts.bash, 1);

    // Pi can restart and reopen the same session file: a stale mid-file shutdown must not close or override it.
    const reopened = readFileSync(join(agentDir, "roi", "sess-1.jsonl"), "utf8") + [
      { ts: 1, event: "session_start", promptTokens: 973 },
      { ts: 2, event: "message_end", input: 10, cacheRead: 0, promptTokens: 333 },
    ].map((l) => JSON.stringify(l)).join("\n") + "\n";
    const reopenedSummary = roi.summarizeRoiLog(reopened);
    assert.equal(reopenedSummary.open, true, "session reopened after shutdown is open");
    assert.equal(reopenedSummary.promptTokens, 333, "latest segment prompt wins after restart");

    const ctx2 = {
      sessionManager: { getSessionId: () => "sess-2" },
      getSystemPrompt: () => "y".repeat(80),
      setStatus: () => {},
    };
    const h2 = harness(roi.default, () => ({}), ctx2);
    await h2.emit("session_start", { type: "session_start", reason: "startup" }, {});
    for (const [id, command] of [["b1", "blk-read /a.ts --json"], ["b2", "blk-toolkit.sh read /a.ts"], ["b3", "blk-grep foo /tmp --json"]]) {
      await h2.emit("tool_execution_start", { type: "tool_execution_start", toolCallId: id, toolName: "bash", args: { command } }, {});
      await h2.emit("tool_execution_end", { type: "tool_execution_end", toolCallId: id, toolName: "bash", isError: false, durationMs: 4 }, {});
    }
    await h2.emit("turn_end", { type: "turn_end" }, {});
    const open2 = roi.summarizeRoiLog(readFileSync(join(agentDir, "roi", "sess-2.jsonl"), "utf8"), "sess-2");
    assert.equal(open2.open, true);
    assert.equal(open2.session, "sess-2");
    assert.equal(open2.toolCounts.bash, 3);
    assert.equal(open2.blkCounts.read, 2);
    assert.equal(open2.blkCounts.grep, 1);
    assert.equal(open2.wastedReads, 1);
    assert.equal(open2.promptTokens, 20);

    const ctx3 = {
      cwd: join(agentDir, "work"),
      sessionManager: { getSessionId: () => "sess-3", getBranch: () => [] },
      getSystemPrompt: () => "z".repeat(80),
      setStatus: () => {},
    };
    const h3 = harness(roi.default, () => ({}), ctx3);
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
    const closed3 = roi.summarizeRoiLog(readFileSync(join(agentDir, "roi", "sess-3.jsonl"), "utf8"));
    assert.equal(closed3.wastedReads, 2, "range-aware blk-read dedup with canonical paths");
    assert.equal(closed3.blkCounts.read, 5);
    assert.equal(closed3.blkCounts.edit, 1);

    const customDir = join(agentDir, "custom-roi");
    process.env.PI_ROI_DIR = customDir;
    process.env.PI_ROI_DISABLED = "1";
    const h4 = harness(roi.default, () => ({}), ctx3);
    await h4.emit("session_start", { type: "session_start", reason: "startup" }, {});
    await h4.emit("session_shutdown", { type: "session_shutdown", reason: "quit" }, {});
    assert.ok(!existsSync(customDir), "PI_ROI_DISABLED suppresses all ROI output");
    delete process.env.PI_ROI_DISABLED;
    const ctx5 = { ...ctx3, sessionManager: { getSessionId: () => "sess-4", getBranch: () => [] } };
    const h5 = harness(roi.default, () => ({}), ctx5);
    await h5.emit("session_start", { type: "session_start", reason: "startup" }, {});
    await h5.emit("session_shutdown", { type: "session_shutdown", reason: "quit" }, {});
    assert.ok(existsSync(join(customDir, "sess-4.jsonl")), "PI_ROI_DIR overrides output directory");
    delete process.env.PI_ROI_DIR;
  } finally {
    delete process.env.PI_ROI_DISABLED;
    delete process.env.PI_ROI_DIR;
    if (prevEnv === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = prevEnv;
    rmSync(agentDir, { recursive: true, force: true });
  }
}

await testRoi();
