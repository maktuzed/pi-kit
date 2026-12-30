import { fileURLToPath } from "node:url";
import { join } from "node:path";

export const root = fileURLToPath(new URL("..", import.meta.url));

export const model = { provider: "farm-16k", id: "m1", contextWindow: 200000, maxTokens: 32000, reasoning: true };

export function harness(extensionFactory, settings, extraCtx) {
	const handlers = {};
	const commands = {};
	const state = { activeTools: [] };
	const pi = {
		on: (name, fn) => {
			(handlers[name] ??= []).push(fn);
		},
		registerCommand: (name, definition) => {
			commands[name] = definition;
		},
		setActiveTools: (tools) => {
			state.activeTools = [...tools];
		},
		getSettings: () => (settings ? settings() : { retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 } }),
	};
	extensionFactory(pi);
	return {
		handlers,
		commands,
		state,
		emit: async (name, event, ctx) => {
			let result;
			for (const fn of handlers[name] ?? []) result = (await fn(event, { ...ctx, ...extraCtx })) ?? result;
			return result;
		},
	};
}

export function mockCtx(overrides = {}) {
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

export const VALID_HANDOFF = `## Goal
Ship feature X.

## Progress
### Done
- [x] Edited src/a.ts
### Pending
- [ ] Run tests`;

export function toolPair(entryId, callId, name, args, resultText, time, extraResult = {}) {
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

export const here = (path) => join(root, path);
