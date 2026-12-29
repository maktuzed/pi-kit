import assert from "node:assert/strict";
import { test } from "node:test";
import { createHandoffSignal, readSessionId, runContextHandoff } from "../shared/handoff-core.ts";
import { model, mockCtx, VALID_HANDOFF } from "./helpers.mjs";
import { DEFAULT_COMPACTION_SETTINGS } from "@earendil-works/pi-coding-agent";
import { buildHandoffPreparation, cleanForHandoff } from "../shared/handoff-prep.ts";
import { compactWithHandoff, retryPolicy } from "../shared/pi-compact.ts";

test("createHandoffSignal links parent aborts without leaking signals", () => {
	const plain = createHandoffSignal(60_000);
	assert.equal(plain.timeout.aborted, false);
	assert.equal(plain.signal.aborted, false);

	const parent = new AbortController();
	const linked = createHandoffSignal(60_000, parent.signal);
	assert.equal(linked.signal.aborted, false);
	parent.abort();
	assert.equal(linked.signal.aborted, true, "parent abort propagates");
	assert.equal(linked.timeout.aborted, false, "own timeout remains independent");
	assert.equal(plain.signal.aborted, false, "signals do not leak between calls");
});

test("readSessionId reads optional, empty, and missing ids", () => {
	assert.equal(readSessionId({ getSessionId: () => "sid" }), "sid");
	assert.equal(readSessionId({ getSessionId: () => "" }), "");
	assert.equal(readSessionId({}), undefined);
});

test("runContextHandoff returns no-auth without API key", async () => {
	const noAuth = await runContextHandoff(
		{ getSettings: () => ({}), on() {}, registerCommand() {} },
		{ modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: false }) }, sessionManager: {} },
		model,
		{ preparation: {}, customInstructions: "", signal: new AbortController().signal },
	);
	assert.deepEqual(noAuth, { ok: false, reason: "no-auth" });
});


test("retryPolicy reads settings, applies defaults, and tolerates errors", () => {
	assert.equal(retryPolicy({ getSettings: () => ({}) }), undefined);
	assert.deepEqual(
		retryPolicy({ getSettings: () => ({ retry: { enabled: true, maxRetries: 2, baseDelayMs: 5, maxAgentDelayMs: 100 } }) }),
		{ enabled: true, maxRetries: 2, baseDelayMs: 5, maxAgentDelayMs: 100 },
	);
	assert.deepEqual(
		retryPolicy({ getSettings: () => ({ retry: { enabled: false } }) }),
		{ enabled: false, maxRetries: 3, baseDelayMs: 2000 },
	);
	assert.equal(
		retryPolicy({ getSettings: () => { throw new Error("settings unavailable"); } }),
		undefined,
	);
});

test("cleanForHandoff preserves valid messages and normalizes malformed tool arguments", () => {
	const plainUser = { role: "user", content: "hi" };
	assert.equal(cleanForHandoff([plainUser])[0], plainUser);
	const cleanAssistant = { role: "assistant", content: [{ type: "text", text: "ok" }] };
	assert.equal(cleanForHandoff([cleanAssistant])[0], cleanAssistant);
	const nonArrayContent = { role: "assistant", content: "not-an-array" };
	assert.equal(cleanForHandoff([nonArrayContent])[0], nonArrayContent);
	const mixedAssistant = {
		role: "assistant",
		content: [
			{ type: "text", text: "keep" },
			{ type: "toolCall", id: "a", name: "bash", arguments: undefined },
			{ type: "toolCall", id: "b", name: "read", arguments: { path: "ok.ts" } },
			{ type: "toolCall", id: "c", name: "edit", arguments: "bad" },
		],
	};
	const cleaned = cleanForHandoff([mixedAssistant])[0];
	assert.equal(cleaned.content[0], mixedAssistant.content[0]);
	assert.deepEqual(cleaned.content[1].arguments, {});
	assert.equal(cleaned.content[2], mixedAssistant.content[2]);
	assert.deepEqual(cleaned.content[3].arguments, {});
});

test("buildHandoffPreparation merges file ops and handles hook/no-compaction projections", () => {
	// buildHandoffPreparation carries previous file ops/lists, skips system messages,
	// normalizes nested tool calls, and handles no-compaction/fromHook projections.
	const entries = [
		{ sourceEntry: { id: "pre", type: "message" }, messages: [{ role: "user", content: "old" }] },
		{
			sourceEntry: {
				id: "comp",
				type: "compaction",
				summary: "prior summary",
				fromHook: false,
				details: { readFiles: ["src/a.ts", 7], modifiedFiles: ["src/b.ts", null] },
			},
			messages: [{ role: "assistant", content: [] }],
		},
		{
			sourceEntry: { id: "u1", type: "message" },
			messages: [{ role: "system", content: "sys" }, { role: "user", content: "new" }],
		},
		{ sourceEntry: { type: "compaction", summary: "empty compaction" }, messages: [] },
		{
			sourceEntry: { id: "a1", type: "message" },
			messages: [
				{
					role: "assistant",
					content: [
						{ type: "toolCall", name: "write", arguments: { path: "src/new.ts" } },
						{ type: "toolCall", name: "edit", arguments: { path: "src/edited.ts" } },
						{ type: "toolCall", name: "read", arguments: { path: "src/read.ts" } },
						{ type: "toolCall", name: "read", arguments: { path: "" } },
						{ type: "toolCall", name: "other", arguments: { path: "src/other.ts" } },
						{ type: "toolCall", name: "read", arguments: null },
					],
				},
				{
					role: "toolResult",
					nestedCalls: {
						calls: [
							{ name: "read", arguments: { path: "nested/read.ts" } },
							{ name: "write", arguments: { path: "nested/write.ts" } },
							{ name: "edit", arguments: null },
							{ name: "other", arguments: { path: "x" } },
						],
					},
				},
			],
		},
		{ sourceEntry: { type: "message" }, messages: [] },
	];
	const prepared = buildHandoffPreparation({
		entries,
		messages: [
			{ role: "user", content: "new", timestamp: 1 },
			{ role: "assistant", content: [], timestamp: 2 },
		],
	}, () => 1, DEFAULT_COMPACTION_SETTINGS);
	assert.equal(prepared.messages.length, 3);
	assert.ok(prepared.messages.some((m) => m.role === "user" && m.content === "new"));
	assert.ok(!prepared.messages.some((m) => m.role === "system"));
	assert.deepEqual([...prepared.preparation.fileOps.read].sort(), ["nested/read.ts", "src/a.ts", "src/read.ts"]);
	assert.deepEqual([...prepared.preparation.fileOps.written].sort(), ["nested/write.ts", "src/new.ts"]);
	assert.deepEqual([...prepared.preparation.fileOps.edited].sort(), ["src/b.ts", "src/edited.ts"]);
	assert.equal(prepared.preparation.previousSummary, "prior summary");
	assert.equal(prepared.preparation.firstKeptEntryId, "handoff");

	const hookPrep = buildHandoffPreparation({
		entries: [
			{
				sourceEntry: { id: "c", type: "compaction", summary: undefined, fromHook: true, details: { readFiles: ["ignored"] } },
				messages: [{ role: "user", content: "from hook" }],
			},
			{ sourceEntry: { id: "u", type: "message" }, messages: [{ role: "user", content: "next" }] },
		],
		messages: [{ role: "user", content: "next" }],
	}, () => 1, DEFAULT_COMPACTION_SETTINGS);
	assert.equal(hookPrep.preparation.previousSummary, undefined);
	assert.ok(!hookPrep.preparation.fileOps.read.has("ignored"));
	assert.equal(hookPrep.preparation.firstKeptEntryId, "u");

	const noCompaction = buildHandoffPreparation({
		entries: [{ sourceEntry: { id: "x", type: "message" }, messages: [{ role: "user", content: "u" }] }],
		messages: [{ role: "user", content: "u" }],
	}, () => 1, DEFAULT_COMPACTION_SETTINGS);
	assert.equal(noCompaction.messages.length, 1);
	assert.equal(noCompaction.preparation.firstKeptEntryId, "x");

});

test("runContextHandoff succeeds without session id and rejects missing auth", async () => {
	// Success path without getSessionId and with header-bearing auth.
	const goodResponse = {
		stopReason: "stop",
		content: [{ type: "text", text: VALID_HANDOFF }],
		usage: { input: 10, output: 5, totalTokens: 15, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	};
	const preparation = {
		messagesToSummarize: [{ role: "user", content: "hello" }],
		turnPrefixMessages: [],
		isSplitTurn: false,
		tokensBefore: 1,
		firstKeptEntryId: "u1",
		fileOps: { read: new Set(), written: new Set(), edited: new Set() },
		settings: DEFAULT_COMPACTION_SETTINGS,
	};
	const ok = await runContextHandoff(
		{ getSettings: () => ({}), on() {}, registerCommand() {} },
		{
			modelRegistry: {
				getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "k" }),
				streamSimple: () => ({ async result() { return goodResponse; } }),
			},
			sessionManager: {},
		},
		model,
		{ preparation, customInstructions: "", signal: new AbortController().signal },
	);
	assert.equal(ok.ok, true);
	assert.ok(ok.result.summary.includes("Goal"));

	const missingAuth = await runContextHandoff(
		{ getSettings: () => ({}), on() {}, registerCommand() {} },
		{ modelRegistry: { getApiKeyAndHeaders: async () => undefined }, sessionManager: {} },
		model,
		{ preparation, customInstructions: "", signal: new AbortController().signal },
	);
	assert.deepEqual(missingAuth, { ok: false, reason: "no-auth" });
	assert.deepEqual(
		retryPolicy({ getSettings: () => ({ retry: { maxRetries: 0, baseDelayMs: 0 } }) }),
		{ enabled: false, maxRetries: 0, baseDelayMs: 0 },
	);
});


test("compactWithHandoff does not retry non-capped or aborted capped errors", async () => {
	// Non-capped summarizer error is not retried; aborted capped error is not retried either.
	const preparation = {
		messagesToSummarize: [{ role: "user", content: "hello" }],
		turnPrefixMessages: [],
		isSplitTurn: false,
		tokensBefore: 1,
		firstKeptEntryId: "u1",
		fileOps: { read: new Set(), written: new Set(), edited: new Set() },
		settings: DEFAULT_COMPACTION_SETTINGS,
	};
	const input = (streamFn, signal = new AbortController().signal) => ({
		pi: { getSettings: () => ({}) },
		preparation,
		model,
		auth: { apiKey: "k" },
		customInstructions: "",
		signal,
		streamFn,
	});
	await assert.rejects(
		compactWithHandoff(input(() => ({
			async result() { return { stopReason: "error", errorMessage: "network down", content: [] }; },
		}))),
		/Summarization failed: network down/,
	);
	const ac = new AbortController();
	await assert.rejects(
		compactWithHandoff(input(() => ({
			async result() {
				ac.abort();
				return { stopReason: "length", content: [] };
			},
		}), ac.signal)),
		/generation hit the token cap/,
	);
});
