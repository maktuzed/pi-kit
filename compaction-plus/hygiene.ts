/** SPDX-License-Identifier: GPL-3.0-only */
import type {
	ExtensionContext,
	ProjectedSessionEntry,
	SessionBoundaryDraft,
	ToolResultEvent,
	TurnEndEvent,
	TurnEndEventResult,
} from "@earendil-works/pi-coding-agent";
import { pruneLimits } from "../lib/config.ts";
import { errorMessage, trace } from "../lib/trace.ts";
import { buildCallIndex, callSite, type CallSite } from "./context.ts";
import { planPrune } from "./prune.ts";
import { planStaleReads } from "./stale-read.ts";

export function captureToolResult(capturedInputs: Map<string, CallSite>, event: ToolResultEvent): void {
	try {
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
}

export function planTurnHygiene(
	event: TurnEndEvent,
	ctx: ExtensionContext,
	capturedInputs: ReadonlyMap<string, CallSite>,
): TurnEndEventResult | undefined {
	try {
		if (event.outcome !== "completed") return;
		const branch = ctx.sessionManager.getBranch();
		const existing: SessionBoundaryDraft[] = Array.isArray(event.entries) ? event.entries : [];
		const skip = new Set<string>();
		for (const entry of [...branch, ...existing]) {
			if (entry && "type" in entry && entry.type === "context_edit" && "targetId" in entry && typeof entry.targetId === "string") {
				skip.add(entry.targetId);
			}
		}
		const projection = ctx.sessionManager.buildSessionProjection();
		const entries: ProjectedSessionEntry[] = Array.isArray(projection.entries) ? projection.entries : [];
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
	return undefined;
}
