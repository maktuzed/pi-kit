/** SPDX-License-Identifier: GPL-3.0-only */
import { join } from "node:path";

function envPositiveInt(name: string, fallback: number): number {
	const raw = process.env[name];
	if (!raw) return fallback;
	const value = Number(raw);
	return Number.isInteger(value) && value > 0 ? value : fallback;
}

export const DEFAULT_HANDOFF_TIMEOUT_MS = 300_000;
export function handoffTimeoutMs(): number {
	return envPositiveInt("PI_HANDOFF_TIMEOUT_MS", DEFAULT_HANDOFF_TIMEOUT_MS);
}

export const DEFAULT_CONNECT_TIMEOUT_MS = 60_000;
export function connectTimeoutMs(): number {
	return envPositiveInt("PI_CONNECT_TIMEOUT_MS", DEFAULT_CONNECT_TIMEOUT_MS);
}

export const DEFAULT_THINKING_FETCH_TIMEOUT_MS = 10_000;
export function thinkingFetchTimeoutMs(): number {
	return envPositiveInt("PI_THINKING_FETCH_TIMEOUT_MS", DEFAULT_THINKING_FETCH_TIMEOUT_MS);
}

/** Optional comma-separated provider allowlist; undefined means try every provider with a baseUrl. */
export function thinkingProviders(): string[] | undefined {
	const raw = process.env.PI_THINKING_PROVIDERS;
	if (!raw) return undefined;
	const providers = raw.split(",").map((value) => value.trim()).filter(Boolean);
	return providers.length > 0 ? providers : undefined;
}

/** All compaction-plus thresholds live here so its policy is visible in one place. */
export interface PruneLimits {
	protectTokens: number;
	minSavingTokens: number;
	minResultTokens: number;
	maxEdits: number;
	maxCapturedInputs: number;
	tailChars: number;
}

export function pruneLimits(): PruneLimits {
	return {
		protectTokens: envPositiveInt("PI_PRUNE_PROTECT_TOKENS", 40_000),
		minSavingTokens: envPositiveInt("PI_PRUNE_MIN_SAVING_TOKENS", 20_000),
		minResultTokens: envPositiveInt("PI_PRUNE_MIN_RESULT_TOKENS", 50),
		maxEdits: envPositiveInt("PI_PRUNE_MAX_EDITS", 120),
		maxCapturedInputs: envPositiveInt("PI_COMPACTION_MAX_CAPTURED_INPUTS", 2048),
		tailChars: envPositiveInt("PI_PRUNE_TAIL_CHARS", 800),
	};
}

export function roiDir(agentDir: string): string {
	const override = process.env.PI_ROI_DIR?.trim();
	return override || join(agentDir, "roi");
}

export function promptSkillFile(agentDir: string): string {
	return join(agentDir, "cache", "prompt", "SKILL.md");
}
