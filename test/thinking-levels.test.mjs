import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "node:http";
import thinkingLevels from "../thinking-levels/index.ts";
import { buildThinkingLevelMap, loadThinkingLevelMap, parseThinkingMaps } from "../thinking-levels/client.ts";
import { harness } from "./helpers.mjs";

test("buildThinkingLevelMap derives visible levels from provider efforts", () => {
	assert.deepEqual(buildThinkingLevelMap(["none", "high"]), {
		off: "none", minimal: null, low: null, medium: null, high: "high", xhigh: null, max: null,
	});
	assert.deepEqual(buildThinkingLevelMap(["low", "medium", "high", "xhigh", "max"]), {
		off: null, minimal: null, low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "max",
	});
	assert.deepEqual(buildThinkingLevelMap(["minimal", "low", "medium", "high"]), {
		off: null, minimal: "minimal", low: "low", medium: "medium", high: "high", xhigh: null, max: null,
	});

});

// Pure parsing and failure paths of the /models client.
test("parseThinkingMaps keeps valid models and ignores malformed entries", () => {
	assert.equal(parseThinkingMaps(null).size, 0);
	assert.equal(parseThinkingMaps({ models: "not-an-array" }).size, 0);
	const parsed = parseThinkingMaps({
		models: [
			null,
			{ slug: 42, supported_reasoning_levels: [] },
			{ slug: "bad-levels", supported_reasoning_levels: {} },
			{
				slug: "m1",
				supported_reasoning_levels: [{ effort: "low" }, null, { effort: 42 }, { effort: "xhigh" }],
			},
		],
	});
	assert.equal(parsed.size, 1);
	assert.equal(parsed.get("m1")?.low, "low");
	assert.equal(parsed.get("m1")?.xhigh, "xhigh");
	assert.equal(parsed.get("m1")?.off, null);
});

test("loadThinkingLevelMap fetches models with bearer auth and timeout", async () => {
	let seenUrl = "";
	let seenAuth = "";
	const directOk = await loadThinkingLevelMap("http://example.test", "secret-key", {
		timeoutMs: 1000,
		fetchImpl: async (url, init) => {
			seenUrl = String(url);
			seenAuth = String(init?.headers?.Authorization ?? "");
			return { ok: true, status: 200, json: async () => ({ models: [{ slug: "m1", supported_reasoning_levels: [{ effort: "high" }] }] }) };
		},
	});
	assert.equal(seenUrl, "http://example.test/models");
	assert.equal(seenAuth, "Bearer secret-key");
	assert.equal(directOk?.get("m1")?.high, "high");
});

test("loadThinkingLevelMap returns undefined on HTTP, network, and JSON failures", async () => {
	const httpError = await loadThinkingLevelMap("http://example.test", "k", {
		timeoutMs: 1000,
		fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }),
	});
	assert.equal(httpError, undefined);

	const networkError = await loadThinkingLevelMap("http://example.test", "k", {
		timeoutMs: 1000,
		fetchImpl: async () => { throw new Error("network down"); },
	});
	assert.equal(networkError, undefined);

	const invalidJson = await loadThinkingLevelMap("http://example.test", "k", {
		timeoutMs: 1000,
		fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new Error("bad json"); } }),
	});
	assert.equal(invalidJson, undefined);
});

// Fake provider /v1/models response, live hook through harness.
const models = [{ slug: "test-model", supported_reasoning_levels: [{ effort: "none" }, { effort: "high" }] }];
let requests = 0;
const server = createServer((req, res) => {
	requests++;
	if (req.url === "/models" && req.headers.authorization === "Bearer secret") {
		res.writeHead(200, { "content-type": "application/json" });
		res.end(JSON.stringify({ models }));
	} else {
		res.writeHead(401);
		res.end();
	}
});
let baseUrl = "";
const registry = { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "secret" }) };
before(async () => {
	await new Promise((r) => server.listen(0, "127.0.0.1", r));
	baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
	await new Promise((r) => server.close(r));
});

test("thinkingLevels hook fetches, caches, and clears provider maps", async () => {
		const model = { provider: "openai-compatible", id: "test-model", baseUrl, reasoning: true };
		const h = harness(thinkingLevels, () => ({}), { modelRegistry: registry });
		await h.emit("session_start", { type: "session_start", reason: "startup" }, { model });
		assert.deepEqual(model.thinkingLevelMap, buildThinkingLevelMap(["none", "high"]));
		assert.deepEqual(
			Object.entries(model.thinkingLevelMap).filter(([, effort]) => effort !== null).map(([level]) => level),
			["off", "high"],
		);
		assert.equal(requests, 1);

		// Same provider cache hit for a second model object: no new HTTP request.
		const modelCached = { provider: "openai-compatible", id: "test-model", baseUrl, reasoning: true };
		await h.emit("model_select", { type: "model_select" }, { model: modelCached });
		assert.deepEqual(modelCached.thinkingLevelMap, model.thinkingLevelMap);
		assert.equal(requests, 1, "provider cache is reused across models");

		// session_shutdown clears the cache, and trailing slash in baseUrl is normalized.
		await h.emit("session_shutdown", { type: "session_shutdown" }, {});
		const modelAfterReset = { provider: "openai-compatible", id: "test-model", baseUrl: `${baseUrl}/`, reasoning: true };
		await h.emit("session_start", { type: "session_start", reason: "startup" }, { model: modelAfterReset });
		assert.ok(modelAfterReset.thinkingLevelMap);
		assert.equal(requests, 2, "shutdown clears provider cache");

		// Early exits: no model, no baseUrl, existing thinking map, or an explicit provider exclusion.
		let authCalls = 0;
		const countingRegistry = {
			getApiKeyAndHeaders: async () => { authCalls++; return { ok: true, apiKey: "secret" }; },
		};
		const early = harness(thinkingLevels, () => ({}), { modelRegistry: countingRegistry });
		await early.emit("session_start", {}, { model: undefined });
		await early.emit("session_start", {}, { model: { provider: "openai", id: "x" } });
		const alreadyMapped = { provider: "openai-compatible", id: "test-model", baseUrl, thinkingLevelMap: { high: "high" } };
		await early.emit("session_start", {}, { model: alreadyMapped });
		const prevProviders = process.env.PI_THINKING_PROVIDERS;
		process.env.PI_THINKING_PROVIDERS = "farm-16k";
		try {
			await early.emit("session_start", {}, { model: { provider: "openai-compatible", id: "excluded", baseUrl } });
		} finally {
			if (prevProviders === undefined) delete process.env.PI_THINKING_PROVIDERS;
			else process.env.PI_THINKING_PROVIDERS = prevProviders;
		}
		assert.equal(authCalls, 0);
		assert.deepEqual(alreadyMapped.thinkingLevelMap, { high: "high" });

		// Auth / baseUrl / missing model-id failures keep the model defaults.
		const failAuth = harness(thinkingLevels, () => ({}), {
			modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: false }) },
		});
		const noAuthModel = { provider: "openai-compatible", id: "test-model", baseUrl };
		await failAuth.emit("session_start", {}, { model: noAuthModel });
		assert.equal(noAuthModel.thinkingLevelMap, undefined);

		const emptyKey = harness(thinkingLevels, () => ({}), {
			modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "" }) },
		});
		await emptyKey.emit("session_start", {}, { model: noAuthModel });
		assert.equal(noAuthModel.thinkingLevelMap, undefined);

		const noBaseUrl = harness(thinkingLevels, () => ({}), { modelRegistry: registry });
		const noBaseUrlModel = { provider: "openai-compatible", id: "test-model" };
		await noBaseUrl.emit("session_start", {}, { model: noBaseUrlModel });
		assert.equal(noBaseUrlModel.thinkingLevelMap, undefined);

		const missingId = harness(thinkingLevels, () => ({}), { modelRegistry: registry });
		const missingModel = { provider: "openai-compatible", id: "not-listed", baseUrl };
		await missingId.emit("session_start", {}, { model: missingModel });
		assert.equal(missingModel.thinkingLevelMap, undefined);

		const throws = harness(thinkingLevels, () => ({}), {
			modelRegistry: { getApiKeyAndHeaders: async () => { throw new Error("registry broke"); } },
		});
		const throwModel = { provider: "openai-compatible", id: "test-model", baseUrl };
		await throws.emit("session_start", {}, { model: throwModel });
		assert.equal(throwModel.thinkingLevelMap, undefined, "registry errors are contained");
});

test("thinkingLevels hook skips no-model, no-baseUrl, excluded-provider, and pre-mapped models", async () => {
	const early = harness(thinkingLevels, () => ({}), {
		modelRegistry: { getApiKeyAndHeaders: async () => { assert.fail("auth must not be called"); } },
	});
	await early.emit("session_start", {}, { model: undefined });
	await early.emit("session_start", {}, { model: { provider: "openai", id: "x" } });
	const alreadyMapped = { provider: "openai-compatible", id: "test-model", baseUrl, thinkingLevelMap: { high: "high" } };
	await early.emit("session_start", {}, { model: alreadyMapped });
	const prevProviders = process.env.PI_THINKING_PROVIDERS;
	process.env.PI_THINKING_PROVIDERS = "farm-16k";
	try {
		await early.emit("session_start", {}, { model: { provider: "openai-compatible", id: "excluded", baseUrl } });
	} finally {
		if (prevProviders === undefined) delete process.env.PI_THINKING_PROVIDERS;
		else process.env.PI_THINKING_PROVIDERS = prevProviders;
	}
	assert.deepEqual(alreadyMapped.thinkingLevelMap, { high: "high" });
});

test("thinkingLevels hook works for any provider with a baseUrl and honors PI_THINKING_PROVIDERS", async () => {
	let authCalls = 0;
	const countingRegistry = {
		getApiKeyAndHeaders: async () => { authCalls++; return { ok: true, apiKey: "secret" }; },
	};
	const h = harness(thinkingLevels, () => ({}), { modelRegistry: countingRegistry });
	const customModel = { provider: "my-custom-provider", id: "test-model", baseUrl };
	await h.emit("session_start", {}, { model: customModel });
	assert.ok(customModel.thinkingLevelMap, "non-openai-compatible provider fetches its map");
	assert.deepEqual(customModel.thinkingLevelMap, buildThinkingLevelMap(["none", "high"]));
	assert.equal(authCalls, 1);

	const prevProviders = process.env.PI_THINKING_PROVIDERS;
	process.env.PI_THINKING_PROVIDERS = "farm-16k,openai";
	try {
		const excluded = harness(thinkingLevels, () => ({}), { modelRegistry: countingRegistry });
		const excludedModel = { provider: "my-custom-provider", id: "test-model", baseUrl };
		await excluded.emit("session_start", {}, { model: excludedModel });
		assert.equal(excludedModel.thinkingLevelMap, undefined);
		assert.equal(authCalls, 1, "excluded provider does not call auth");

		process.env.PI_THINKING_PROVIDERS = "openai,my-custom-provider";
		const included = harness(thinkingLevels, () => ({}), { modelRegistry: countingRegistry });
		const includedModel = { provider: "my-custom-provider", id: "test-model", baseUrl };
		await included.emit("session_start", {}, { model: includedModel });
		assert.ok(includedModel.thinkingLevelMap);
		assert.equal(authCalls, 2, "included provider fetches its map");
	} finally {
		if (prevProviders === undefined) delete process.env.PI_THINKING_PROVIDERS;
		else process.env.PI_THINKING_PROVIDERS = prevProviders;
	}
});

test("thinkingLevels hook keeps defaults on auth, baseUrl, model-id, and registry errors", async () => {
	const failAuth = harness(thinkingLevels, () => ({}), {
		modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: false }) },
	});
	const noAuthModel = { provider: "openai-compatible", id: "test-model", baseUrl };
	await failAuth.emit("session_start", {}, { model: noAuthModel });
	assert.equal(noAuthModel.thinkingLevelMap, undefined);

	const emptyKey = harness(thinkingLevels, () => ({}), {
		modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "" }) },
	});
	await emptyKey.emit("session_start", {}, { model: noAuthModel });
	assert.equal(noAuthModel.thinkingLevelMap, undefined);

	const noBaseUrl = harness(thinkingLevels, () => ({}), { modelRegistry: registry });
	const noBaseUrlModel = { provider: "openai-compatible", id: "test-model" };
	await noBaseUrl.emit("session_start", {}, { model: noBaseUrlModel });
	assert.equal(noBaseUrlModel.thinkingLevelMap, undefined);

	const missingId = harness(thinkingLevels, () => ({}), { modelRegistry: registry });
	const missingModel = { provider: "openai-compatible", id: "not-listed", baseUrl };
	await missingId.emit("session_start", {}, { model: missingModel });
	assert.equal(missingModel.thinkingLevelMap, undefined);

	const throws = harness(thinkingLevels, () => ({}), {
		modelRegistry: { getApiKeyAndHeaders: async () => { throw new Error("registry broke"); } },
	});
	const throwModel = { provider: "openai-compatible", id: "test-model", baseUrl };
	await throws.emit("session_start", {}, { model: throwModel });
	assert.equal(throwModel.thinkingLevelMap, undefined, "registry errors are contained");
});

test("in-flight /models requests dedupe and shutdown invalidates stale results", async () => {
	{
		const originalFetch = globalThis.fetch;
		let fetchCalls = 0;
		let release;
		const gate = new Promise((r) => { release = r; });
		globalThis.fetch = async () => {
			fetchCalls++;
			await gate;
			return { ok: true, status: 200, json: async () => ({ models }) };
		};
		try {
			const h = harness(thinkingLevels, () => ({}), { modelRegistry: registry });
			const model = { provider: "openai-compatible", id: "test-model", baseUrl: "http://fake.test" };
			const first = h.emit("session_start", {}, { model });
			const second = h.emit("model_select", {}, { model });
			release();
			await Promise.all([first, second]);
			assert.equal(fetchCalls, 1, "concurrent calls share one pending /models request");
			assert.ok(model.thinkingLevelMap);

			await h.emit("session_shutdown", {}, {});
			let releaseStale;
			const staleGate = new Promise((r) => { releaseStale = r; });
			globalThis.fetch = async () => {
				fetchCalls++;
				await staleGate;
				return { ok: true, status: 200, json: async () => ({ models }) };
			};
			const staleModel = { provider: "openai-compatible", id: "test-model", baseUrl: "http://fake.test" };
			const stale = h.emit("session_start", {}, { model: staleModel });
			// Start the request, then shut the session down before the response arrives.
			await new Promise((r) => setTimeout(r, 5));
			await h.emit("session_shutdown", {}, {});
			releaseStale();
			await stale;
			assert.equal(staleModel.thinkingLevelMap, undefined, "stale in-flight response must not populate the new generation");
		} finally {
			globalThis.fetch = originalFetch;
		}
	}
});
