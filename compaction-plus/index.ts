/** SPDX-License-Identifier: GPL-3.0-only */
/**
 * compaction-plus — context hygiene for Pi.
 * 1. Handoff compaction (`session_before_compact`) delegates to Pi's `compact()`.
 * 2. Context hygiene (`turn_end`) evicts stale `read` results and prunes old command outputs.
 * Pi owns the scheduler; never cancels compaction or calls ctx.abort().
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { handoffTimeoutMs, pruneLimits } from "../lib/config.ts";
import {
	HANDOFF_FORMAT,
	HANDOFF_FRAMING,
	HANDOFF_TIMEOUT_MS,
	cleanForHandoff,
	compactWithHandoff,
} from "../lib/handoff-core.ts";
import { blkReadRange, coversRange } from "../lib/blk-command.ts";
import { buildCallIndex, callSite, parseBlkOps, type CallSite } from "../lib/session.ts";
import { errorMessage, trace } from "../lib/trace.ts";
import { planPrune } from "./prune.ts";
import { planStaleReads, readRange } from "./stale-read.ts";

type CompactHandoffInput = Parameters<typeof compactWithHandoff>[0];

interface HandoffEvent {
	signal: AbortSignal;
	reason?: string;
	preparation: {
		messagesToSummarize: readonly unknown[];
		[key: string]: unknown;
	};
	customInstructions?: string;
}

interface HandoffContext {
	model?: CompactHandoffInput["model"];
	modelRegistry: {
		getApiKeyAndHeaders(model: CompactHandoffInput["model"]): Promise<{
			ok: boolean;
			apiKey?: string;
			headers?: Record<string, string>;
		}>;
		streamSimple: CompactHandoffInput["streamFn"];
	};
	sessionManager: {
		getSessionId?: () => string;
	};
	ui: { notify(message: string, level?: string): void };
}

async function runHandoff(pi: ExtensionAPI, event: HandoffEvent, ctx: HandoffContext): Promise<unknown> {
	const model = ctx.model;
	if (!model) return;
	const timeoutMs = handoffTimeoutMs();
	const timeout = AbortSignal.timeout(timeoutMs);
	const signal = AbortSignal.any([event.signal, timeout]);
	try {
		const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
		if (!auth.ok || signal.aborted) return;
		const messagesToSummarize = cleanForHandoff(event.preparation.messagesToSummarize);
		const preparation = {
			...event.preparation,
			messagesToSummarize,
		} as unknown as CompactHandoffInput["preparation"];
		const customInstructions = [event.customInstructions, HANDOFF_FORMAT].filter(Boolean).join("\n\n");
		const streamFn: CompactHandoffInput["streamFn"] = (m, c, o) => ctx.modelRegistry.streamSimple(m, c, o);
		const result = await compactWithHandoff({
			pi,
			preparation,
			model,
			auth,
			customInstructions,
			signal,
			streamFn,
			sessionId:
				typeof ctx.sessionManager.getSessionId === "function" ? ctx.sessionManager.getSessionId() : undefined,
		});
		if (event.signal.aborted) return;
		return {
			compaction: {
				...result,
				summary: `${HANDOFF_FRAMING}\n\n${result.summary}`,
				details: { ...result.details, method: "handoff" },
			},
		};
	} catch (error) {
		if (event.signal.aborted) return;
		if (event.reason === "manual") {
			const message = timeout.aborted
				? `таймаут ${timeoutMs / 1000} с`
				: error instanceof Error
					? error.message
					: String(error);
			ctx.ui.notify(`compaction-plus: handoff failed (${message}); используется штатная компакция Pi`, "warning");
		}
		// Stock Pi compaction runs as fallback. Never cancel or abort.
	}
}

export default function compactionPlus(pi: ExtensionAPI): void {
	// Effective `input` at execution time (top-level and nested). Needed because
	// Pi omits nested arguments past size limits and tool_call hooks can mutate
	// input. One bounded map, no parent/root bookkeeping.
	const capturedInputs = new Map<string, CallSite>();

	pi.on("session_start", () => {
		capturedInputs.clear();
		trace("compaction-plus", "session_start: reset captured inputs");
	});

	pi.on("session_shutdown", () => {
		capturedInputs.clear();
		trace("compaction-plus", "session_shutdown: cleared captured inputs");
	});

	pi.on("tool_result", (event) => {
		try {
			if (typeof event.toolCallId !== "string") return;
			const name = event.toolName;
			if (name !== "read" && name !== "edit" && name !== "write" && name !== "skill" && name !== "bash") return;
			const input = event.input && typeof event.input === "object" ? event.input : {};
			capturedInputs.delete(event.toolCallId);
			capturedInputs.set(event.toolCallId, callSite(name, input));
			if (capturedInputs.size > pruneLimits().maxCapturedInputs) {
				const oldest = capturedInputs.keys().next().value;
				if (oldest !== undefined) capturedInputs.delete(oldest);
			}
		} catch (error) {
			trace("compaction-plus", `tool_result capture skipped: ${errorMessage(error)}`);
		}
	});

	pi.on("session_before_compact", (event, ctx) => runHandoff(pi, event, ctx));

	pi.on("turn_end", (event, ctx) => {
		try {
			if (event.outcome !== "completed") return;
			const branch =
				typeof ctx.sessionManager.getBranch === "function" ? ctx.sessionManager.getBranch() : [];
			const existing = Array.isArray(event.entries) ? event.entries : [];
			const skip = new Set<string>();
			for (const entry of [...branch, ...existing]) {
				if (entry?.type === "context_edit" && typeof entry.targetId === "string") skip.add(entry.targetId);
			}
			const projection = ctx.sessionManager.buildSessionProjection();
			const entries = Array.isArray(projection.entries) ? projection.entries : [];
			const calls = buildCallIndex(branch, capturedInputs);

			const stale = planStaleReads(entries, ctx.cwd, calls, skip);
			for (const edit of stale) skip.add(edit.targetId);
			const pruned = planPrune(entries, calls, skip).edits;

			if (stale.length === 0 && pruned.length === 0) return;
			trace("compaction-plus", `turn_end: stale=${stale.length} pruned=${pruned.length}`);
			return { entries: [...existing, ...stale, ...pruned] };
		} catch (error) {
			trace("compaction-plus", `turn_end skipped: ${errorMessage(error)}`);
			// Never interfere with a turn because context hygiene failed.
		}
	});
}

export { blkReadRange, buildCallIndex, coversRange, HANDOFF_TIMEOUT_MS, parseBlkOps, planPrune, planStaleReads, readRange };
