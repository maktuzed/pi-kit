/* SPDX-License-Identifier: GPL-3.0-only */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { thinkingProviders } from "../lib/config.ts";
import { errorMessage, trace } from "../lib/trace.ts";
import { loadThinkingLevelMap, type ProviderThinkingMaps } from "./client.ts";

export default function thinkingLevels(pi: ExtensionAPI): void {
	const cache = new Map<string, ProviderThinkingMaps>();
	let pending: Promise<void> | undefined;
	let generation = 0;

	const apply = async (_event: unknown, ctx: ExtensionContext): Promise<void> => {
		const model = ctx.model;
		if (!model || model.thinkingLevelMap) return;
		const provider = model.provider;
		const rawBaseUrl = "baseUrl" in model && typeof model.baseUrl === "string" ? model.baseUrl : undefined;
		const baseUrl = rawBaseUrl?.replace(/\/$/, "");
		if (!baseUrl) return;
		const allowedProviders = thinkingProviders();
		if (allowedProviders && !allowedProviders.includes(provider)) {
			trace("thinking-levels", `${provider}: excluded by PI_THINKING_PROVIDERS; keeping model defaults`);
			return;
		}
		const currentGeneration = generation;
		try {
			if (!cache.has(provider)) {
				pending ??= (async () => {
					const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
					if (!auth.ok || !auth.apiKey) {
						trace("thinking-levels", `${provider}: no API key; keeping model defaults`);
						return;
					}
					const byId = await loadThinkingLevelMap(baseUrl, auth.apiKey);
					if (byId && currentGeneration === generation) cache.set(provider, byId);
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
			Object.assign(model, { thinkingLevelMap: map });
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
