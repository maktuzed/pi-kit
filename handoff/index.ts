/** SPDX-License-Identifier: GPL-3.0-only */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { compact, DEFAULT_COMPACTION_SETTINGS, estimateTokens } from "@earendil-works/pi-coding-agent";
import {
	HANDOFF_FORMAT,
	HANDOFF_FRAMING,
	HANDOFF_TIMEOUT_MS,
	cleanForHandoff,
	retryPolicy,
} from "../compaction-plus/handoff.ts";

function addFileOp(toolName: string, args: any, fileOps: any): void {
	const path = typeof args?.path === "string" ? args.path : undefined;
	if (!path) return;
	if (toolName === "read") fileOps.read.add(path);
	else if (toolName === "write") fileOps.written.add(path);
	else if (toolName === "edit") fileOps.edited.add(path);
}

function extractFileOps(messages: readonly any[], fileOps: any): void {
	for (const message of messages) {
		if (message?.role === "toolResult") {
			for (const call of message.nestedCalls?.calls ?? []) addFileOp(call.name, call.arguments, fileOps);
		} else if (message?.role === "assistant" && Array.isArray(message.content)) {
			for (const block of message.content) {
				if (block?.type === "toolCall") addFileOp(block.name, block.arguments, fileOps);
			}
		}
	}
}

function buildPreparation(projection: any) {
	const entries = Array.isArray(projection?.entries) ? projection.entries : [];
	const prevCompactionIndex = entries.findIndex(
		(entry: any) => entry?.sourceEntry?.type === "compaction" && Array.isArray(entry.messages) && entry.messages.length > 0,
	);
	const previousCompaction = prevCompactionIndex >= 0 ? entries[prevCompactionIndex].sourceEntry : undefined;
	const previousSummary = previousCompaction?.summary;
	const fileOps = { read: new Set<string>(), written: new Set<string>(), edited: new Set<string>() };

	if (previousCompaction && !previousCompaction.fromHook && previousCompaction.details) {
		const details = previousCompaction.details;
		if (Array.isArray(details.readFiles)) for (const f of details.readFiles) fileOps.read.add(f);
		if (Array.isArray(details.modifiedFiles)) for (const f of details.modifiedFiles) fileOps.edited.add(f);
	}

	const messages: any[] = [];
	for (let i = prevCompactionIndex >= 0 ? prevCompactionIndex + 1 : 0; i < entries.length; i++) {
		const entry = entries[i];
		if (entry?.sourceEntry?.type === "compaction") continue;
		for (const message of entry?.messages ?? []) {
			if (message?.role !== "system") messages.push(message);
		}
	}
	extractFileOps(messages, fileOps);

	const projectedMessages = Array.isArray(projection?.messages) ? projection.messages : [];
	const tokensBefore = projectedMessages.reduce((sum: number, message: any) => sum + estimateTokens(message), 0);
	const firstKeptEntryId = entries[entries.length - 1]?.sourceEntry?.id ?? "handoff";

	return {
		messages,
		preparation: {
			messagesToSummarize: cleanForHandoff(messages),
			turnPrefixMessages: [],
			isSplitTurn: false,
			tokensBefore,
			firstKeptEntryId,
			previousSummary,
			fileOps,
			settings: DEFAULT_COMPACTION_SETTINGS,
		},
	};
}

export default function handoff(pi: ExtensionAPI): void {
	pi.registerCommand("handoff", {
		description: "Create a new session from a handoff summary of the current one",
		handler: async (args, ctx) => {
			await ctx.waitForIdle();

			const model = ctx.model;
			if (!model) {
				ctx.ui.notify("handoff: no model selected", "warning");
				return;
			}

			const timeout = AbortSignal.timeout(HANDOFF_TIMEOUT_MS);
			const signal = (ctx as any).signal ? AbortSignal.any([(ctx as any).signal, timeout]) : timeout;
			try {
				const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
				if (!auth?.ok) {
					ctx.ui.notify("handoff: no authorization for model", "warning");
					return;
				}
				if (signal.aborted) {
					ctx.ui.notify("handoff: cancelled", "warning");
					return;
				}

				const { messages, preparation } = buildPreparation(ctx.sessionManager.buildSessionProjection());
				if (messages.length === 0) {
					ctx.ui.notify("handoff: nothing to transfer — session has no messages", "warning");
					return;
				}

				const focus = typeof args === "string" ? args.trim() : "";
				const customInstructions = [focus, HANDOFF_FORMAT].filter(Boolean).join("\n\n");
				const streamFn = (m: any, c: any, o: any) => ctx.modelRegistry.streamSimple(m, c, o);
				const sessionId =
					typeof ctx.sessionManager.getSessionId === "function" ? ctx.sessionManager.getSessionId() : undefined;

				let result: any;
				for (let attempt = 0; attempt < 2; attempt++) {
					try {
						result = await compact(
							preparation,
							model,
							auth.apiKey,
							auth.headers,
							customInstructions,
							signal,
							"low",
							streamFn,
							undefined,
							retryPolicy(pi),
							undefined,
							sessionId,
						);
						break;
					} catch (err) {
						const message = err instanceof Error ? err.message : String(err);
						const capped = message.includes("generation hit the token cap");
						if (capped && attempt === 0 && !signal.aborted) continue;
						throw err;
					}
				}
				if (!result) throw new Error("пустая сводка");
				if (signal.aborted) {
					ctx.ui.notify("handoff: cancelled", "warning");
					return;
				}

				const handoffText = `${HANDOFF_FRAMING}\n\n${result.summary}`;
				const parentSession =
					typeof ctx.sessionManager.getSessionFile === "function" ? ctx.sessionManager.getSessionFile() : undefined;

				const newResult = await ctx.newSession({
					...(parentSession ? { parentSession } : {}),
					setup: async (sessionManager: any) => {
						sessionManager.appendMessage({
							role: "user",
							content: [{ type: "text", text: handoffText }],
							timestamp: Date.now(),
						});
					},
					withSession: async (newCtx: any) => {
						newCtx.ui.notify("handoff: new session created", "info");
					},
				});
				if (newResult?.cancelled) {
					ctx.ui.notify("handoff: new session creation cancelled", "warning");
				}
			} catch (err) {
				const message = timeout.aborted
					? `таймаут ${HANDOFF_TIMEOUT_MS / 1000} с`
					: err instanceof Error
						? err.message
						: String(err);
				ctx.ui.notify(`handoff: could not create new session (${message})`, "warning");
			}
		},
	});
}
