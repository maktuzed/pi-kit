import assert from "node:assert/strict";
import { test } from "node:test";
import handoffExtension from "../handoff/index.ts";
import { VALID_HANDOFF, harness, model } from "./helpers.mjs";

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
test("Success: waits for idle, asks compact() for the compaction-plus handoff format, creates on", async () => {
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
	assert.ok(ctx.state.notices.some((n) => n.level === "info" && /новая сессия/i.test(n.m)));
	assert.equal(ctx.state.aborts, 0);
});

// ProviderHeaders null suppressions flow through StreamFn options without casting.
test("ProviderHeaders null suppressions flow through StreamFn options without casting.", async () => {
	let seenHeaders;
	const h = harness(handoffExtension);
	const ctx = baseCtx({
		modelRegistry: {
			getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "k", headers: { "x-test": "1", "x-suppress": null } }),
			streamSimple(_m, _c, o) {
				seenHeaders = o.headers;
				return { async result() { return goodResponse; } };
			},
		},
	});
	await h.commands.handoff.handler("", ctx);
	assert.deepEqual(seenHeaders, { "x-test": "1", "x-suppress": null });
	assert.equal(ctx.state.newSessions.length, 1);
});

// Bad path: no model -> warning, no new session.
test("Bad path: no model -> warning, no new session.", async () => {
	const h = harness(handoffExtension);
	const ctx = baseCtx({ model: undefined });
	await h.commands.handoff.handler("", ctx);
	assert.equal(ctx.state.newSessions.length, 0);
	assert.ok(ctx.state.notices.some((n) => n.level === "warning" && /модел/i.test(n.m)));
});

// Bad path: nothing to summarize -> warning, no new session.
test("Bad path: nothing to summarize -> warning, no new session.", async () => {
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
	assert.ok(ctx.state.notices.some((n) => n.level === "warning" && /нечего/i.test(n.m)));
});

// Bad path: auth failure -> warning, no model call, no new session.
test("Bad path: auth failure -> warning, no model call, no new session.", async () => {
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
});

// Bad path: length cap retried once, then succeeds.
test("Bad path: length cap retried once, then succeeds.", async () => {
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
});

// Bad path: persistent summarizer failure -> warning, no new session, no abort.
test("Bad path: persistent summarizer failure -> warning, no new session, no abort.", async () => {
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
});

// Bad path: newSession cancelled -> warning, no crash.
test("Bad path: newSession cancelled -> warning, no crash.", async () => {
	const h = harness(handoffExtension);
	const ctx = baseCtx({ async newSession() { return { cancelled: true }; } });
	await h.commands.handoff.handler("", ctx);
	assert.ok(ctx.state.notices.some((n) => n.level === "warning" && /отмен/i.test(n.m)));
});

// Bad path: malformed historical toolCall.arguments undefined must not crash.
test("Bad path: malformed historical toolCall.arguments undefined must not crash.", async () => {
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
});

// Bad path: context signal already aborted -> warning, no summary/new session.
test("Bad path: context signal already aborted -> warning, no summary/new session.", async () => {
	const ac = new AbortController();
	ac.abort();
	const h = harness(handoffExtension);
	const ctx = baseCtx({ signal: ac.signal });
	await h.commands.handoff.handler("", ctx);
	assert.equal(ctx.state.newSessions.length, 0);
	assert.ok(ctx.state.notices.some((n) => n.level === "warning" && /отмен/i.test(n.m)));
});

// Bad path: signal aborts during summarization -> warning, no new session.
test("Bad path: signal aborts during summarization -> warning, no new session.", async () => {
	const ac = new AbortController();
	const h = harness(handoffExtension);
	const ctx = baseCtx({
		signal: ac.signal,
		modelRegistry: {
			getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "k" }),
			streamSimple() {
				ac.abort();
				return { async result() { return goodResponse; } };
			},
		},
	});
	await h.commands.handoff.handler("", ctx);
	assert.equal(ctx.state.newSessions.length, 0);
	assert.ok(ctx.state.notices.some((n) => n.level === "warning" && /отмен/i.test(n.m)));
});

// Non-string args (runtime callers) and session manager without getSessionFile.
test("Non-string args (runtime callers) and session manager without getSessionFile.", async () => {
	const h = harness(handoffExtension);
	const ctx = baseCtx({
		sessionManager: {
			getSessionId: () => "no-parent",
			buildSessionProjection: () => projection,
		},
	});
	await h.commands.handoff.handler(undefined, ctx);
	assert.equal(ctx.state.newSessions.length, 1);
	assert.equal("parentSession" in ctx.state.newSessions[0].options, false);
});

// Settings read failure falls back to default compaction settings without blocking handoff.
test("Settings read failure falls back to default compaction settings.", async () => {
	let settingsCalls = 0;
	const h = harness(handoffExtension, () => {
		settingsCalls++;
		throw new Error("settings unavailable");
	});
	const ctx = baseCtx();
	await h.commands.handoff.handler("", ctx);
	assert.ok(settingsCalls >= 1, "settings read is attempted");
	assert.equal(ctx.state.newSessions.length, 1);
});

// Timeout path: timeout abort is reported as таймаут, not generic error.
test("Timeout path: timeout abort is reported as таймаут, not generic error.", async () => {
	const prev = process.env.PI_HANDOFF_TIMEOUT_MS;
	process.env.PI_HANDOFF_TIMEOUT_MS = "1";
	try {
		const h = harness(handoffExtension);
		const ctx = baseCtx({
			modelRegistry: {
				getApiKeyAndHeaders: async () => {
					await new Promise((r) => setTimeout(r, 20));
					throw new Error("late failure");
				},
				streamSimple() { return { async result() { return goodResponse; } }; },
			},
		});
		await h.commands.handoff.handler("", ctx);
		assert.equal(ctx.state.newSessions.length, 0);
		assert.ok(ctx.state.notices.some((n) => n.level === "warning" && /таймаут/.test(n.m)));
	} finally {
		if (prev === undefined) delete process.env.PI_HANDOFF_TIMEOUT_MS;
		else process.env.PI_HANDOFF_TIMEOUT_MS = prev;
	}
});


// Session manager without getSessionId still logs/traces and completes handoff.
test("Session manager without getSessionId still logs/traces and completes handoff.", async () => {
	const h = harness(handoffExtension);
	const ctx = baseCtx({
		sessionManager: {
			getSessionFile: () => parentSession,
			buildSessionProjection: () => projection,
		},
	});
	await h.commands.handoff.handler("", ctx);
	assert.equal(ctx.state.newSessions.length, 1);
});
