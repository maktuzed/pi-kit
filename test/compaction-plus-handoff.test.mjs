import assert from "node:assert/strict";
import { test } from "node:test";
import compactionPlus from "../compaction-plus/index.ts";
import { runHandoff } from "../compaction-plus/handoff.ts";
import { VALID_HANDOFF, harness, mockCtx } from "./helpers.mjs";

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

const goodResponse = {
	stopReason: "stop",
	content: [{ type: "text", text: VALID_HANDOFF }],
	usage: { input: 100, output: 80, totalTokens: 180, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
};

// 1. Success: delegates to Pi compact(), passes thinkingLevel low, omits read bodies, keeps native file lists.
test("1. Success: delegates to Pi compact(), passes thinkingLevel low, omits read bodies, keeps ", async () => {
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
});

// 2. Length stop retried once, then succeeds.
test("2. Length stop retried once, then succeeds.", async () => {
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
});

// 3. Persistent failure: falls back to stock without cancel/abort, warns only for manual.
test("3. Persistent failure: falls back to stock without cancel/abort, warns only for manual.", async () => {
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
});

// 4. Robust when pi.getSettings() throws (uninitialized runtime) or auth missing.
test("4. Robust when pi.getSettings() throws (uninitialized runtime) or auth missing.", async () => {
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
});

// 5. Aborted event signal: never notifies.
test("5. Aborted event signal: never notifies.", async () => {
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
});

// Malformed historical toolCall with undefined arguments never crashes compact() serialization.
test("Malformed historical toolCall with undefined arguments never crashes compact() serializati", async () => {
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
});

// Handlers registered: three content hooks plus per-session state lifecycle, no session_compact* interference.
const handlersHarness = harness(compactionPlus);
assert.deepEqual(Object.keys(handlersHarness.handlers).sort(), [
	"session_before_compact",
	"session_shutdown",
	"session_start",
	"tool_result",
	"turn_end",
]);
await handlersHarness.emit("session_start", { type: "session_start" }, {});
await handlersHarness.emit("session_shutdown", { type: "session_shutdown" }, {});

// Direct hook guards: no model returns undefined; auth failure/abort after summary returns undefined.
test("Direct hook guards: no model returns undefined; auth failure/abort after summary returns u", async () => {
	const pi = { getSettings: () => ({ retry: {} }) };
	const prep = prepFixture();
	const event = { reason: "threshold", preparation: prep, branchEntries: [], signal: new AbortController().signal };
	assert.equal(await runHandoff(pi, event, mockCtx({ model: undefined })), undefined);

	let calls = 0;
	const noAuthRes = await runHandoff(
		pi,
		event,
		mockCtx({
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: false }),
				streamSimple() { calls++; return { async result() { return goodResponse; } }; },
			},
		}),
	);
	assert.equal(noAuthRes, undefined);
	assert.equal(calls, 0);

	const abortController = new AbortController();
	const abortedRes = await runHandoff(
		pi,
		{ ...event, signal: abortController.signal },
		mockCtx({
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "k" }),
				streamSimple() {
					abortController.abort();
					return { async result() { return goodResponse; } };
				},
			},
		}),
	);
	assert.equal(abortedRes, undefined);
});

// Manual timeout failure reports таймаут.
test("Manual timeout failure reports таймаут.", async () => {
	const prev = process.env.PI_HANDOFF_TIMEOUT_MS;
	process.env.PI_HANDOFF_TIMEOUT_MS = "1";
	try {
		const notices = [];
		const pi = { getSettings: () => ({ retry: {} }) };
		const event = {
			reason: "manual",
			preparation: prepFixture(),
			branchEntries: [],
			signal: new AbortController().signal,
		};
		const res = await runHandoff(
			pi,
			event,
			mockCtx({
				ui: { notify(m, level) { notices.push({ m, level }); } },
				modelRegistry: {
					getApiKeyAndHeaders: async () => {
						await new Promise((r) => setTimeout(r, 20));
						throw new Error("late failure");
					},
					streamSimple: () => ({ async result() { return goodResponse; } }),
				},
			}),
		);
		assert.equal(res, undefined);
		assert.ok(notices.some((n) => n.level === "warning" && /таймаут/.test(n.m)));
	} finally {
		if (prev === undefined) delete process.env.PI_HANDOFF_TIMEOUT_MS;
		else process.env.PI_HANDOFF_TIMEOUT_MS = prev;
	}
});
