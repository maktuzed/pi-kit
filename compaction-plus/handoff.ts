/** SPDX-License-Identifier: GPL-3.0-only */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { compact } from "@earendil-works/pi-coding-agent";

export const HANDOFF_TIMEOUT_MS = 300_000;

export const HANDOFF_FRAMING =
	"Context replaced. Below is your own working memory from a prior instance; first-person pronouns refer to it. Re-check Next Steps against the latest user message. Do not write another handoff unless asked; rely on previous work.";

export const HANDOFF_FORMAT = `Format override — ignore any section layout above and output ONLY a handoff document for another instance of yourself. No preamble, no first person ("I", "me", "my"); address the successor imperatively. It must allow seamless continuation without this conversation: exact file paths, symbol names, commands, test results, observed errors and decisions. No full file listings or line-numbered dumps, but preserve exact signatures, interfaces, constants and short critical snippets (up to 10 lines) needed to edit without re-reading. Never mention writing a handoff or summary as progress or next steps. Keep it concise (aim under 2500 words) so it finishes well within the token budget. Use this EXACT structure:

## Goal
[User's goal; multiple items if several]

## Constraints & Preferences
- [Constraints, conventions, or "None."]

## Progress
### Done
- [x] [Completed work with paths/results]
### In Progress
- [ ] [Current state]
### Pending
- [ ] [Remaining work]

## Failed Attempts
- [Only approaches, commands or edits that did NOT work and their exact error or failure reason; or "None so far."]

## Verified State
- [Commands/tests actually run with observed pass/fail results; what is currently broken or unverified]

## Key Decisions
- **[Decision]**: [Reason]

## Critical Context
[Exact paths, symbols, signatures, short critical snippets, commands, errors, data shapes needed to continue]

## Next Steps
1. [Concrete next action]`;

export function cleanForHandoff(messages: readonly any[]): any[] {
	const badArgs = (b: any) => b?.type === "toolCall" && (!b.arguments || typeof b.arguments !== "object");
	return messages.map((msg) =>
		msg?.role === "assistant" && Array.isArray(msg.content) && msg.content.some(badArgs)
			? { ...msg, content: msg.content.map((b: any) => (badArgs(b) ? { ...b, arguments: {} } : b)) }
			: msg,
	);
}

export function retryPolicy(pi: ExtensionAPI): any {
	try {
		return (pi as any).getSettings?.()?.retry;
	} catch {
		return undefined;
	}
}

export async function runHandoff(pi: ExtensionAPI, event: any, ctx: any): Promise<any> {
	const model = ctx.model;
	if (!model) return;
	const timeout = AbortSignal.timeout(HANDOFF_TIMEOUT_MS);
	const signal = AbortSignal.any([event.signal, timeout]);
	try {
		const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
		if (!auth.ok || signal.aborted) return;
		const prep = {
			...event.preparation,
			messagesToSummarize: cleanForHandoff(event.preparation.messagesToSummarize),
		};
		const customInstructions = [event.customInstructions, HANDOFF_FORMAT]
			.filter(Boolean)
			.join("\n\n");
		const streamFn = (m: any, c: any, o: any) => ctx.modelRegistry.streamSimple(m, c, o);

		for (let attempt = 0; attempt < 2; attempt++) {
			try {
				const result = await compact(
					prep,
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
					typeof ctx.sessionManager.getSessionId === "function" ? ctx.sessionManager.getSessionId() : undefined,
				);
				if (event.signal.aborted) return;
				return {
					compaction: {
						...result,
						summary: `${HANDOFF_FRAMING}\n\n${result.summary}`,
						details: { ...result.details, method: "handoff" },
					},
				};
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				const capped = message.includes("generation hit the token cap");
				if (capped && attempt === 0 && !signal.aborted) continue;
				throw err;
			}
		}
	} catch (err) {
		if (event.signal.aborted) return;
		if (event.reason === "manual") {
			const message = timeout.aborted
				? `таймаут ${HANDOFF_TIMEOUT_MS / 1000} с`
				: err instanceof Error ? err.message : String(err);
			ctx.ui.notify(`compaction-plus: handoff failed (${message}); используется штатная компакция Pi`, "warning");
		}
		// Stock Pi compaction runs as fallback. Never cancel or abort.
	}
}
