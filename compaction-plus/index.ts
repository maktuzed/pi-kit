/** SPDX-License-Identifier: GPL-3.0-only */
/**
 * compaction-plus — context hygiene for Pi.
 * 1. Handoff compaction (`session_before_compact`) delegates to Pi's `compact()`.
 * 2. Context hygiene (`turn_end`) evicts stale `read` results and prunes old command outputs.
 * Pi owns the scheduler; never cancels compaction or calls ctx.abort().
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { trace } from "../lib/trace.ts";
import { type CallSite } from "./context.ts";
import { runHandoff } from "./handoff.ts";
import { captureToolResult, planTurnHygiene } from "./hygiene.ts";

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

	pi.on("tool_result", (event) => captureToolResult(capturedInputs, event));
	pi.on("session_before_compact", (event, ctx) => runHandoff(pi, event, ctx));
	pi.on("turn_end", (event, ctx) => planTurnHygiene(event, ctx, capturedInputs));
}
