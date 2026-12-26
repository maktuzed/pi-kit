import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, symlinkSync, unlinkSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const cp = await import(pathToFileURL(join(root, "compaction-plus", "index.ts")).href);
const compactionPlus = cp.default;

const model = { provider: "farm-16k", id: "m1", contextWindow: 200000, maxTokens: 32000, reasoning: true };

function harness(extensionFactory, settings) {
	const handlers = {};
	const pi = {
		on: (name, fn) => {
			(handlers[name] ??= []).push(fn);
		},
		getSettings: () => (settings ? settings() : { retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 } }),
	};
	extensionFactory(pi);
	return {
		handlers,
		emit: async (name, event, ctx) => {
			let result;
			for (const fn of handlers[name] ?? []) result = (await fn(event, ctx)) ?? result;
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
			{ role: "toolResult", toolCallId: "r1", toolName: "read", content: [{ type: "text", text: "SECRET_RAW_FILE_BODY".repeat(100) }], isError: false, timestamp: 3 },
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
		assert.ok(!seenPrompt.includes("SECRET_RAW_FILE_BODY"), "read file contents must be omitted from handoff prompt");
		assert.ok(seenPrompt.includes("[read output omitted"), "read placeholder expected");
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
		assert.match(notices[0].m, /используется штатная компакция Pi/);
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
		const edits = cp.planStaleReads(entries, tmp);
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
		assert.equal(cp.planStaleReads(fullFirst, tmp).length, 0, "partial re-read must not evict full read");

		const partFirst = [
			...toolPair("rPart", "c1", "read", partialArgs, partialText, t),
			...toolPair("rFull", "c2", "read", { path: f }, "line\n".repeat(50), t + 100),
		];
		const ev = cp.planStaleReads(partFirst, tmp);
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
		assert.equal(cp.planStaleReads(entries, tmp).length, 0);
	}

	// 4. External disk modification (mtime later) evicts remaining active read; ENOENT evicts.
	{
		const f4 = join(tmp, "external.txt");
		writeFileSync(f4, "body");
		const readTime = Date.now() - 30_000;
		const beforeDate = new Date(readTime - 10_000);
		utimesSync(f4, beforeDate, beforeDate);
		const entries = [...toolPair("r1", "c1", "read", { path: f4 }, "body", readTime)];
		assert.equal(cp.planStaleReads(entries, tmp).length, 0, "mtime older than read is kept");
		const afterDate = new Date(readTime + 10_000);
		utimesSync(f4, afterDate, afterDate);
		const ev = cp.planStaleReads(entries, tmp);
		assert.equal(ev.length, 1);
		assert.match(ev[0].replacement.content[0].text, /file changed on disk later/);
		const ghost = join(tmp, "does-not-exist.txt");
		const ev2 = cp.planStaleReads([...toolPair("g1", "cg", "read", { path: ghost }, "old", readTime)], tmp);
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
		const ev = cp.planStaleReads(entries, tmp);
		assert.deepEqual(ev.map(e => e.targetId), ["r1"]);
	}

	// 6. Nested edit with omitted arguments resolves via captured map.
	{
		const resMsg = { role: "toolResult", toolCallId: "root1", toolName: "codemode", timestamp: t + 10, content: [{ type: "text", text: "done" }], isError: false, nestedCalls: { calls: [{ id: "n1", name: "edit", status: "ok", argumentsBytes: 9000 }] } };
		const entries = [
			...toolPair("r1", "c1", "read", { path: f }, "body", t),
			{ sourceEntry: { type: "message", id: "root1" }, messages: [resMsg] },
		];
		assert.equal(cp.planStaleReads(entries, tmp).length, 0, "without capture, omitted args are skipped safely");
		const cap = new Map([["n1", { name: "edit", arguments: { path: f } }]]);
		const ev = cp.planStaleReads(entries, tmp, new Set(), new Map(), cap);
		assert.deepEqual(ev.map(e => e.targetId), ["r1"]);
	}

	// 7. editedTargets skips already replaced entries and compaction boundaries.
	{
		const entries = [
			{ sourceEntry: { id: "comp1", type: "compaction" }, messages: [] },
			...toolPair("r1", "c1", "read", { path: f }, "body", t),
			...toolPair("r2", "c2", "read", { path: f }, "body", t + 10),
		];
		assert.deepEqual(cp.planStaleReads(entries, tmp, new Set(["r1"])).map(e => e.targetId), []);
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
	assert.equal(plan.edits[0].replacement.content[0].text, "[Output truncated - 30000 tokens]");
	assert.ok(plan.savedTokens > 29000 && plan.savedTokens < 30000);

	assert.equal(cp.planPrune([entry("old", "y".repeat(60000)), entry("recent", "x".repeat(180000))]).edits.length, 0, "below minimum savings");
	assert.equal(cp.planPrune([entry("recent", "x".repeat(180000))]).edits.length, 0, "protected window");
	assert.deepEqual(cp.planPrune(entries, new Set(["old-big"])).edits, [], "already edited target skipped");
	assert.deepEqual(
		cp.planPrune([entry("old-long-spill", `[Output too large (123 tokens); full result text saved to /tmp/${"x".repeat(120000)}. Read that file if needed.]`), entry("recent", "x".repeat(180000))]).edits,
		[],
	);
	assert.deepEqual(cp.planPrune([entry("old-space", " ".repeat(120000)), entry("recent", "x".repeat(180000))]).edits.map(e => e.targetId), ["old-space"]);

	// Skill path protection via knownCalls, windows paths, non-skill lookalikes.
	const skillRead = [entry("skill-read", "s".repeat(120000), { toolName: "read", toolCallId: "c-skill" }), entry("recent-big", "x".repeat(180000))];
	assert.deepEqual(cp.planPrune(skillRead).edits.map(e => e.targetId), ["skill-read"]);
	assert.deepEqual(cp.planPrune(skillRead, new Set(), new Map([["c-skill", { name: "read", arguments: { path: "C:\\repo\\.pi\\Skills\\SKILL.md" } }]])).edits, []);
	assert.deepEqual(cp.planPrune(skillRead, new Set(), new Map([["c-skill", { name: "read", arguments: { path: "skills/foo/reference.md" } }]])).edits, []);
	assert.deepEqual(cp.planPrune(skillRead, new Set(), new Map([["c-skill", { name: "read", arguments: { path: "/repo/NOT_SKILL.md" } }]])).edits.map(e => e.targetId), ["skill-read"]);

	// Nested skill protection and omitted arguments via captured map (4th argument).
	const nestedSkill = entry("old-nested", "z".repeat(120000), { toolName: "codemode", nestedCalls: { calls: [{ id: "n/1", name: "read", status: "ok", arguments: { path: "/repo/.pi/skills/foo/SKILL.md" } }] } });
	assert.equal(cp.planPrune([nestedSkill, entry("recent", "x".repeat(180000))]).edits.length, 0);
	const omitted = entry("old-omitted", "z".repeat(120000), { toolName: "codemode", nestedCalls: { calls: [{ id: "n-big/1", name: "read", status: "ok", argumentsBytes: 9000 }] } });
	const recent = entry("recent", "x".repeat(180000));
	assert.deepEqual(cp.planPrune([omitted, recent]).edits.map(e => e.targetId), ["old-omitted"]);
	assert.deepEqual(cp.planPrune([omitted, recent], new Set(), new Map(), new Map([["n-big/1", { name: "read", arguments: { path: "/repo/.pi/skills/foo/SKILL.md" } }]])).edits, []);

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

	// turn_end cooperation: existing drafts respected, max edits bounded, outcome gate.
	const h = harness(compactionPlus);
	const hCtx = mockCtx({ sessionManager: { getBranch: () => [], buildSessionProjection: () => ({ entries }) } });
	const r1 = await h.emit("turn_end", { outcome: "completed", entries: [] }, hCtx);
	assert.deepEqual(r1.entries.map(e => e.targetId), ["old-big"]);
	assert.equal(await h.emit("turn_end", { outcome: "aborted", entries: [] }, hCtx), undefined);
	const keptDraft = { type: "context_edit", targetId: "old-big", replacement: { content: [{ type: "text", text: "kept" }] } };
	assert.equal(await h.emit("turn_end", { outcome: "completed", entries: [keptDraft] }, hCtx), undefined);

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

await testHandoff();
testStaleReads();
await testPrune();

// ============================================================================
// pi-docs
// ============================================================================

async function testPiDocs() {
  const prevEnv = process.env.PI_CODING_AGENT_DIR;
  const agentDir = mkdtempSync(join(tmpdir(), "pi-docs-test-"));
  process.env.PI_CODING_AGENT_DIR = agentDir;
  try {
    const piDocs = (await import(pathToFileURL(join(root, "pi-docs", "index.ts")).href)).default;
    const h = harness(piDocs);
    assert.deepEqual(Object.keys(h.handlers).sort(), ["before_agent_start", "resources_discover"]);

    const r1 = await h.emit("resources_discover", { cwd: tmp, reason: "startup" }, mockCtx());
    const skillFile = join(agentDir, "cache", "pi-docs", "SKILL.md");
    assert.deepEqual(r1.skillPaths, [skillFile]);
    const text = readFileSync(skillFile, "utf8");
    assert.ok(text.includes("name: pi") && text.includes("description:"));
    assert.ok(text.includes("Skipped docs: live state answered this"));
    assert.ok(!text.includes("Session mistakes") && !text.includes("Current state"), "no template filler");
    assert.ok(!existsSync(join(root, "pi-docs", "skill")), "skill is not written into extension folder");

    // Unchanged content must not be rewritten (mtime preserved).
    const past = new Date(Date.now() - 60_000);
    utimesSync(skillFile, past, past);
    await h.emit("resources_discover", { cwd: tmp, reason: "reload" }, mockCtx());
    assert.equal(statSync(skillFile).mtimeMs, past.getTime(), "idempotent cache write skips unchanged file");

    // Clears <docs> via native section override (no forceSystemPrompt), respects customPrompt.
    const opts = { customPrompt: undefined, sections: { docs: "original docs" } };
    assert.equal(await h.emit("before_agent_start", { systemPromptOptions: opts }, mockCtx()), undefined);
    assert.equal(opts.sections.docs, " ");
    const customOpts = { customPrompt: "mine", sections: { docs: "keep" } };
    await h.emit("before_agent_start", { systemPromptOptions: customOpts }, mockCtx());
    assert.equal(customOpts.sections.docs, "keep");
  } finally {
    if (prevEnv === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = prevEnv;
    rmSync(agentDir, { recursive: true, force: true });
  }
}

await testPiDocs();

// ============================================================================
// prompt-compact + ordering independence with pi-docs
// ============================================================================

async function testPromptCompact() {
  const promptCompact = (await import(pathToFileURL(join(root, "prompt-compact", "index.ts")).href)).default;
  const piDocs = (await import(pathToFileURL(join(root, "pi-docs", "index.ts")).href)).default;

  const baseOptions = () => ({
    customPrompt: undefined,
    selectedTools: ["read", "bash", "edit", "write", "grep"],
    hiddenTools: ["grep"],
    sections: { docs: "docs", tools: "old" },
    toolGuidelines: {
      read: ["Use read..."],
      bash: ["You can inspect PI_* environment variables..."],
      edit: ["Use edit...", "Each edits[].oldText..."],
      write: ["Use write..."],
      customTool: ["Custom tool rule"],
    },
    promptGuidelines: ["User custom rule"],
  });

  // Pure unit behavior.
  {
    const h = harness(promptCompact);
    const o = baseOptions();
    assert.equal(await h.emit("before_agent_start", { systemPromptOptions: o }, mockCtx()), undefined);
    assert.equal(o.sections.tools, "Tools: read, bash, edit, write.");
    assert.deepEqual(o.toolGuidelines, {
      bash: ["You can inspect PI_* environment variables..."],
      customTool: ["Custom tool rule"],
    });
    assert.equal(o.promptGuidelines[0], "User custom rule");
    assert.equal(o.promptGuidelines.length, 5, "4 quality rules appended");

    o.selectedTools = [];
    await h.emit("before_agent_start", { systemPromptOptions: o }, mockCtx());
    assert.equal(o.sections.tools, "Tools: (none).");

    const custom = { ...baseOptions(), customPrompt: "custom system prompt" };
    await h.emit("before_agent_start", { systemPromptOptions: custom }, mockCtx());
    assert.equal(custom.sections.tools, "old");
    assert.ok(custom.toolGuidelines.edit);
  }

  // Commutes with pi-docs in BOTH handler orders (no forceSystemPrompt mask).
  for (const factories of [[promptCompact, piDocs], [piDocs, promptCompact]]) {
    const h = harness((pi) => factories.forEach((f) => f(pi)));
    const o = baseOptions();
    await h.emit("before_agent_start", { systemPromptOptions: o }, mockCtx());
    assert.equal(o.sections.docs, " ");
    assert.equal(o.sections.tools, "Tools: read, bash, edit, write.");
    assert.equal(o.toolGuidelines.edit, undefined);
  }
}

await testPromptCompact();
rmSync(tmp, { recursive: true, force: true });
console.log("ALL TESTS PASSED");
