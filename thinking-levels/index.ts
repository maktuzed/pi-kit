/* SPDX-License-Identifier: GPL-3.0-only */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { thinkingFetchTimeoutMs } from "../lib/config.ts";
import { errorMessage, trace } from "../lib/trace.ts";

const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
const PROVIDERS = ["openai-compatible"];

/** Map provider effort names to Pi's canonical thinking levels. */
export function buildThinkingLevelMap(efforts: readonly string[]): Record<string, string | null> {
	const set = new Set(efforts);
	const map: Record<string, string | null> = {};
	for (const level of LEVELS) {
		const effort = level === "off" ? "none" : level;
		map[level] = set.has(effort) || set.has(level) ? effort : null;
	}
	return map;
}

type ReasoningLevel = { effort?: unknown };
type ModelsBody = { models?: Array<{ slug?: unknown; supported_reasoning_levels?: unknown }> };
type SessionModel = NonNullable<ExtensionContext["model"]>;
type ModelWithBaseUrl = SessionModel & { baseUrl?: string };
type MutableThinkingModel = { thinkingLevelMap?: Record<string, string | null> };

export default function thinkingLevels(pi: ExtensionAPI): void {
	const cache = new Map<string, Map<string, Record<string, string | null>>>();
	let pending: Promise<void> | undefined;
	let generation = 0;

	const apply = async (_event: unknown, ctx: ExtensionContext): Promise<void> => {
		const model = ctx.model;
		if (!model || !PROVIDERS.includes(model.provider) || model.thinkingLevelMap) return;
		const provider = model.provider;
		const currentGeneration = generation;
		try {
			if (!cache.has(provider)) {
				pending ??= (async () => {
					const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
					if (!auth.ok || !auth.apiKey) {
						trace("thinking-levels", `${provider}: no API key; keeping model defaults`);
						return;
					}
					const baseUrl = (model as ModelWithBaseUrl).baseUrl?.replace(/\/$/, "");
					if (!baseUrl) {
						trace("thinking-levels", `${provider}: model has no baseUrl; keeping model defaults`);
						return;
					}
					let res: Response;
					try {
						res = await fetch(`${baseUrl}/models`, {
							headers: { Authorization: `Bearer ${auth.apiKey}` },
							signal: AbortSignal.timeout(thinkingFetchTimeoutMs()),
						});
					} catch (error) {
						trace("thinking-levels", `${provider}: /models request failed: ${errorMessage(error)}`);
						return;
					}
					if (!res.ok) {
						trace("thinking-levels", `${provider}: /models returned HTTP ${res.status}`);
						return;
					}
					let body: ModelsBody;
					try {
						body = (await res.json()) as ModelsBody;
					} catch (error) {
						trace("thinking-levels", `${provider}: invalid /models JSON: ${errorMessage(error)}`);
						return;
					}
					const entries = Array.isArray(body?.models) ? body.models : [];
					const byId = new Map<string, Record<string, string | null>>();
					for (const entry of entries) {
						if (typeof entry?.slug !== "string" || !Array.isArray(entry.supported_reasoning_levels)) continue;
						const efforts = entry.supported_reasoning_levels
							.map((level: unknown) =>
								typeof level === "object" && level !== null && "effort" in level && typeof level.effort === "string"
									? level.effort
									: undefined,
							)
							.filter((effort): effort is string => typeof effort === "string");
						byId.set(entry.slug, buildThinkingLevelMap(efforts));
					}
					if (currentGeneration === generation) cache.set(provider, byId);
				})().finally(() => {
					if (currentGeneration === generation) pending = undefined;
				});
				await pending;
			}
			const map = cache.get(provider)?.get(model.id);
			if (!map) {
				trace("thinking-levels", `${provider}/${model.id}: no thinking map in /models response`);
				return;
			}
			const target = model as MutableThinkingModel;
			target.thinkingLevelMap = map;
			trace("thinking-levels", `${provider}/${model.id}: applied thinking map`);
		} catch (error) {
			trace("thinking-levels", `${provider}: setup failed: ${errorMessage(error)}`);
		}
	};

	pi.on("session_start", apply);
	pi.on("model_select", apply);
	pi.on("session_shutdown", () => {
		generation += 1;
		cache.clear();
		pending = undefined;
		trace("thinking-levels", "session_shutdown: cleared thinking map cache");
	});
}
