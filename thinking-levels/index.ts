/* SPDX-License-Identifier: GPL-3.0-only */
import type { ExtensionAPI, ExtensionContext, Model } from "@earendil-works/pi-coding-agent";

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

export default function thinkingLevels(pi: ExtensionAPI): void {
	const cache = new Map<string, Map<string, Record<string, string | null>>>();
	let pending: Promise<void> | undefined;

	const apply = async (_event: unknown, ctx: ExtensionContext): Promise<void> => {
		if (/^(1|true|yes)$/i.test((process.env.PI_THINKING_LEVELS_DISABLE ?? "").trim())) return;
		const model = ctx.model;
		if (!model || !PROVIDERS.includes(model.provider) || model.thinkingLevelMap) return;
		if (!cache.has(model.provider)) {
			pending ??= (async () => {
				const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
				if (!auth.ok || !auth.apiKey) return;
				const baseUrl = (model as any).baseUrl?.replace(/\/$/, "");
				if (!baseUrl) return;
				const res = await fetch(`${baseUrl}/models`, {
					headers: { Authorization: `Bearer ${auth.apiKey}` },
					signal: AbortSignal.timeout(10_000),
				});
				if (!res.ok) return;
				const body = await res.json();
				const entries = Array.isArray(body?.models) ? body.models : [];
				const byId = new Map<string, Record<string, string | null>>();
				for (const m of entries) {
					if (typeof m?.slug !== "string" || !Array.isArray(m.supported_reasoning_levels)) continue;
					byId.set(m.slug, buildThinkingLevelMap(m.supported_reasoning_levels.map((x: any) => x.effort)));
				}
				cache.set(model.provider, byId);
			})().finally(() => { pending = undefined; });
			await pending;
		}
		const map = cache.get(model.provider)?.get(model.id);
		if (!map) return;
		(model as Model<any>).thinkingLevelMap = map;
	};

	pi.on("session_start", apply);
	pi.on("model_select", apply);
}
