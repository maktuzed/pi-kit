/* SPDX-License-Identifier: GPL-3.0-only */
import { thinkingFetchTimeoutMs } from "../lib/config.ts";
import { errorMessage, trace } from "../lib/trace.ts";
import { isRecord } from "../lib/types.ts";

export type ThinkingLevelMap = Record<string, string | null>;
export type ProviderThinkingMaps = Map<string, ThinkingLevelMap>;

const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/** Map provider effort names to Pi's canonical thinking levels. */
export function buildThinkingLevelMap(efforts: readonly string[]): ThinkingLevelMap {
	const set = new Set(efforts);
	const map: ThinkingLevelMap = {};
	for (const level of LEVELS) {
		const effort = level === "off" ? "none" : level;
		map[level] = set.has(effort) || set.has(level) ? effort : null;
	}
	return map;
}

/** Parse the provider's /models payload into per-model thinking level maps. */
export function parseThinkingMaps(body: unknown): ProviderThinkingMaps {
	const entries = isRecord(body) && Array.isArray(body.models) ? body.models : [];
	const byId: ProviderThinkingMaps = new Map();
	for (const entry of entries) {
		if (!isRecord(entry) || typeof entry.slug !== "string" || !Array.isArray(entry.supported_reasoning_levels)) {
			continue;
		}
		const efforts = entry.supported_reasoning_levels
			.map((level: unknown) => (isRecord(level) && typeof level.effort === "string" ? level.effort : undefined))
			.filter((effort): effort is string => typeof effort === "string");
		byId.set(entry.slug, buildThinkingLevelMap(efforts));
	}
	return byId;
}

/** Fetch and parse /models for a provider. Network or JSON failures return undefined. */
export async function loadThinkingLevelMap(
	baseUrl: string,
	apiKey: string,
	options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<ProviderThinkingMaps | undefined> {
	const fetchImpl = options.fetchImpl ?? fetch;
	const timeoutMs = options.timeoutMs ?? thinkingFetchTimeoutMs();
	let res: Response;
	try {
		res = await fetchImpl(`${baseUrl}/models`, {
			headers: { Authorization: `Bearer ${apiKey}` },
			signal: AbortSignal.timeout(timeoutMs),
		});
	} catch (error) {
		trace("thinking-levels", `/models request failed: ${errorMessage(error)}`);
		return undefined;
	}
	if (!res.ok) {
		trace("thinking-levels", `/models returned HTTP ${res.status}`);
		return undefined;
	}
	let body: unknown;
	try {
		body = await res.json();
	} catch (error) {
		trace("thinking-levels", `invalid /models JSON: ${errorMessage(error)}`);
		return undefined;
	}
	return parseThinkingMaps(body);
}
