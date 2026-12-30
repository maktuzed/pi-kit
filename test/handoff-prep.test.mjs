import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveHandoffCompactionSettings } from "../shared/handoff-prep.ts";

const defaults = { enabled: true, reserveTokens: 16384, keepRecentTokens: 20000 };

test("resolveHandoffCompactionSettings falls back for missing or malformed settings", () => {
	assert.deepEqual(resolveHandoffCompactionSettings(undefined, undefined, defaults), defaults);
	assert.deepEqual(resolveHandoffCompactionSettings("bad", { provider: 1, id: "m" }, defaults), defaults);
	assert.deepEqual(resolveHandoffCompactionSettings({}, { provider: "p", id: 2 }, defaults), defaults);
	assert.deepEqual(
		resolveHandoffCompactionSettings({ compaction: { enabled: "yes", reserveTokens: "bad", keepRecentTokens: 1.5, modelOverrides: "bad" } }, { provider: "p", id: "m" }, defaults),
		defaults,
	);
	assert.deepEqual(
		resolveHandoffCompactionSettings({ compaction: { modelOverrides: { "p/m": "bad" } } }, { provider: "p", id: "m" }, defaults),
		defaults,
	);
});

test("resolveHandoffCompactionSettings applies base values and model overrides", () => {
	assert.deepEqual(
		resolveHandoffCompactionSettings(
			{ compaction: { enabled: false, reserveTokens: 100, keepRecentTokens: 200 } },
			{ provider: "p", id: "m" },
			defaults,
		),
		{ enabled: false, reserveTokens: 100, keepRecentTokens: 200 },
	);
	assert.deepEqual(
		resolveHandoffCompactionSettings(
			{ compaction: { modelOverrides: { "p/m": { reserveTokens: 300, keepRecentTokens: 400 } } } },
			{ provider: "p", id: "m" },
			defaults,
		),
		{ enabled: true, reserveTokens: 300, keepRecentTokens: 400 },
	);
	assert.deepEqual(
		resolveHandoffCompactionSettings(
			{
				compaction: {
					enabled: true,
					reserveTokens: 100,
					keepRecentTokens: 200,
					modelOverrides: { "p/m": { reserveTokens: -1, keepRecentTokens: 1.5 } },
				},
			},
			{ provider: "p", id: "m" },
			defaults,
		),
		{ enabled: true, reserveTokens: 100, keepRecentTokens: 200 },
	);
	assert.deepEqual(
		resolveHandoffCompactionSettings(
			{ compaction: { modelOverrides: { "p/m": { reserveTokens: 0 } } } },
			{ provider: "p", id: "m" },
			defaults,
		),
		{ enabled: true, reserveTokens: 0, keepRecentTokens: 20000 },
	);
	assert.deepEqual(
		resolveHandoffCompactionSettings(
			{ compaction: { reserveTokens: 500 } },
			{ provider: "p" },
			defaults,
		),
		{ enabled: true, reserveTokens: 500, keepRecentTokens: 20000 },
	);
});
