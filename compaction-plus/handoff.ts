/** SPDX-License-Identifier: GPL-3.0-only */
import type {
	ExtensionAPI,
	ExtensionContext,
	SessionBeforeCompactEvent,
	SessionBeforeCompactResult,
} from "@earendil-works/pi-coding-agent";
import { handoffTimeoutMs } from "../lib/config.ts";
import { createHandoffSignal, runContextHandoff } from "../shared/handoff-core.ts";
import { cleanForHandoff } from "../shared/handoff-prep.ts";
import { HANDOFF_FORMAT, HANDOFF_FRAMING } from "../shared/handoff-format.ts";
import { errorMessage, trace } from "../lib/trace.ts";

export async function runHandoff(
	pi: ExtensionAPI,
	event: SessionBeforeCompactEvent,
	ctx: ExtensionContext,
): Promise<SessionBeforeCompactResult | undefined> {
	const model = ctx.model;
	if (!model) return;
	const timeoutMs = handoffTimeoutMs();
	const { timeout, signal } = createHandoffSignal(timeoutMs, event.signal);
	try {
		const preparation = {
			...event.preparation,
			messagesToSummarize: cleanForHandoff(event.preparation.messagesToSummarize),
		};
		const customInstructions = [event.customInstructions, HANDOFF_FORMAT].filter(Boolean).join("\n\n");
		const outcome = await runContextHandoff(pi, ctx, model, { preparation, customInstructions, signal });
		if (!outcome.ok || signal.aborted) return;
		const result = outcome.result;
		return {
			compaction: {
				...result,
				summary: `${HANDOFF_FRAMING}\n\n${result.summary}`,
				details: Object.assign({}, result.details, { method: "handoff" }),
			},
		};
	} catch (error) {
		if (event.signal.aborted) return;
		if (event.reason === "manual") {
			const message = timeout.aborted
				? `таймаут ${timeoutMs / 1000} с`
				: errorMessage(error);
			ctx.ui.notify(`compaction-plus: handoff failed (${message}); используется штатная компакция Pi`, "warning");
		}
		trace("compaction-plus", "handoff failed; stock Pi compaction will run");
		// Stock Pi compaction runs as fallback. Never cancel or abort.
		return undefined;
	}
}
