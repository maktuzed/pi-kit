/** SPDX-License-Identifier: GPL-3.0-only */
/**
 * compaction-plus — context hygiene for Pi.
 * 1. Handoff compaction (`session_before_compact`) delegates to Pi's `compact()`.
 * 2. Context hygiene (`turn_end`) evicts stale `read` results and prunes old command outputs.
 * Pi owns the scheduler; never cancels compaction or calls ctx.abort().
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { HANDOFF_TIMEOUT_MS, runHandoff } from "./handoff.ts";
import { planPrune } from "./prune.ts";
import { buildCallIndex, callSite, parseBlkOps, type CallSite } from "./shared.ts";
import { blkReadRange, coversRange, planStaleReads, readRange } from "./stale-read.ts";

const MAX_CAPTURED_INPUTS = 2048;

export default function compactionPlus(pi: ExtensionAPI): void {
	// Effective `input` at execution time (top-level and nested). Needed because
	// Pi omits nested arguments past size limits and tool_call hooks can mutate
	// input. One bounded map, no parent/root bookkeeping.
	const capturedInputs = new Map<string, CallSite>();

	pi.on("tool_result", (event) => {
		try {
			if (typeof event.toolCallId !== "string") return;
			const name = event.toolName;
			if (name !== "read" && name !== "edit" && name !== "write" && name !== "skill" && name !== "bash") return;
			const input = event.input && typeof event.input === "object" ? event.input : {};
			capturedInputs.delete(event.toolCallId);
			capturedInputs.set(event.toolCallId, callSite(name, input));
			if (capturedInputs.size > MAX_CAPTURED_INPUTS) {
				const oldest = capturedInputs.keys().next().value;
				if (oldest !== undefined) capturedInputs.delete(oldest);
			}
		} catch {
			// Capture is best-effort.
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
			return { entries: [...existing, ...stale, ...pruned] };
		} catch {
			// Never interfere with a turn because context hygiene failed.
		}
	});
}

export { blkReadRange, buildCallIndex, coversRange, HANDOFF_TIMEOUT_MS, parseBlkOps, planPrune, planStaleReads, readRange };
