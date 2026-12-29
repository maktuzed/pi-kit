/** SPDX-License-Identifier: GPL-3.0-only */
import type { CompactionResult, ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { HandoffPreparation } from "./handoff-prep.ts";
import { compactWithHandoff } from "./pi-compact.ts";

type CompactModel = Parameters<ExtensionContext["modelRegistry"]["getApiKeyAndHeaders"]>[0];

/** Build the timeout signal and optional parent abort signal shared by both handoff flows. */
export function createHandoffSignal(
	timeoutMs: number,
	parentSignal?: AbortSignal,
): { timeout: AbortSignal; signal: AbortSignal } {
	const timeout = AbortSignal.timeout(timeoutMs);
	return { timeout, signal: parentSignal ? AbortSignal.any([parentSignal, timeout]) : timeout };
}

export function readSessionId(sessionManager: { getSessionId?: () => string }): string | undefined {
	return typeof sessionManager.getSessionId === "function" ? sessionManager.getSessionId() : undefined;
}

export type ContextHandoffResult =
	| { ok: true; result: CompactionResult }
	| { ok: false; reason: "no-auth" };

/** Shared auth/stream/session-id wiring for the /handoff command and compaction-plus hook. */
export async function runContextHandoff(
	pi: ExtensionAPI,
	ctx: Pick<ExtensionContext, "modelRegistry" | "sessionManager">,
	model: CompactModel,
	input: { preparation: HandoffPreparation; customInstructions: string; signal: AbortSignal },
): Promise<ContextHandoffResult> {
	const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
	if (!auth?.ok) return { ok: false, reason: "no-auth" };
	const sessionId = readSessionId(ctx.sessionManager);
	const result = await compactWithHandoff({
		pi,
		preparation: input.preparation,
		model,
		auth,
		customInstructions: input.customInstructions,
		signal: input.signal,
		streamFn: (m, c, o) => ctx.modelRegistry.streamSimple(m, c, o),
		...(sessionId !== undefined ? { sessionId } : {}),
	});
	return { ok: true, result };
}
