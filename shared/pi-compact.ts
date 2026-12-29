/** SPDX-License-Identifier: GPL-3.0-only */
import { compact, type CompactionResult, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

type Preparation = Parameters<typeof compact>[0];
type CompactModel = Parameters<typeof compact>[1];
type CompactStreamFn = NonNullable<Parameters<typeof compact>[7]>;
type CompactRetryPolicy = Parameters<typeof compact>[9];

const DEFAULT_RETRY_MAX = 3;
const DEFAULT_RETRY_BASE_DELAY_MS = 2000;

export function retryPolicy(pi: ExtensionAPI): CompactRetryPolicy {
	try {
		const retry = pi.getSettings().retry;
		if (!retry) return undefined;
		return {
			enabled: retry.enabled === true,
			maxRetries: retry.maxRetries ?? DEFAULT_RETRY_MAX,
			baseDelayMs: retry.baseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS,
			...(retry.maxAgentDelayMs !== undefined ? { maxAgentDelayMs: retry.maxAgentDelayMs } : {}),
		};
	} catch {
		return undefined;
	}
}

/**
 * Thin adapter over Pi's positional compact() signature.
 *
 * Keeps the only coupling to compact()'s 12-argument order in one place, routes
 * ProviderHeaders through StreamFn (compact's public headers parameter accepts
 * strings only, while stream options accept null), and retries once when the
 * model hits its generation token cap.
 */
export async function compactWithHandoff(input: {
	pi: ExtensionAPI;
	preparation: Preparation;
	model: CompactModel;
	auth: { apiKey?: string; headers?: Record<string, string | null> };
	customInstructions: string;
	signal: AbortSignal;
	streamFn: CompactStreamFn;
	sessionId?: string;
}): Promise<CompactionResult> {
	const authHeaders = input.auth.headers;
	const streamFn: CompactStreamFn = (model, context, options) =>
		authHeaders
			? input.streamFn(model, context, { ...(options ?? {}), headers: authHeaders })
			: input.streamFn(model, context, options);
	for (let attempt = 0; ; attempt++) {
		try {
			return await compact(
				input.preparation,
				input.model,
				input.auth.apiKey,
				undefined,
				input.customInstructions,
				input.signal,
				"low",
				streamFn,
				undefined,
				retryPolicy(input.pi),
				undefined,
				input.sessionId,
			);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			const capped = message.includes("generation hit the token cap");
			if (capped && attempt === 0 && !input.signal.aborted) continue;
			throw error;
		}
	}
}
