/* SPDX-License-Identifier: GPL-3.0-only */
import { isRecord } from "../lib/types.ts";

/** Pure ROI aggregates, shared by the extension hooks and roi/report.mjs. */
export type Stats = {
	session: string;
	turns: number;
	llmCalls: number;
	toolCalls: number;
	toolErrors: number;
	wastedReads: number;
	savedTokens: number;
	compactions: number;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	toolMs: number;
	promptTokens: number | null;
	open: boolean;
	toolCounts: Record<string, number>;
	blkCounts: Record<string, number>;
};

export type RoiSummary = Stats & { cacheHitRate: number };

export const NUMERIC_STAT_KEYS = [
	"turns",
	"llmCalls",
	"toolCalls",
	"toolErrors",
	"wastedReads",
	"savedTokens",
	"compactions",
	"input",
	"output",
	"cacheRead",
	"cacheWrite",
	"toolMs",
] as const;

export type NumericStatKey = (typeof NUMERIC_STAT_KEYS)[number];

export function emptyStats(session: string): Stats {
	return {
		session,
		turns: 0,
		llmCalls: 0,
		toolCalls: 0,
		toolErrors: 0,
		wastedReads: 0,
		savedTokens: 0,
		compactions: 0,
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		toolMs: 0,
		promptTokens: null,
		open: false,
		toolCounts: {},
		blkCounts: {},
	};
}

export function cacheHitRate(stats: Stats): number {
	const total = stats.cacheRead + stats.input;
	return total > 0 ? Math.round((stats.cacheRead / total) * 100) : 0;
}

export function statusLine(stats: Stats): string {
	return `${stats.turns}t · ${Math.round((stats.input + stats.output) / 1000)}k tok · ${cacheHitRate(stats)}% cache`;
}

export function applyStatDelta(stats: Stats, delta: Partial<Record<NumericStatKey, number>>): void {
	for (const key of NUMERIC_STAT_KEYS) {
		const value = delta[key];
		if (typeof value === "number") stats[key] += value;
	}
}

function readCountMap(value: unknown): Record<string, number> {
	const counts: Record<string, number> = {};
	if (!isRecord(value)) return counts;
	for (const [key, count] of Object.entries(value)) {
		if (typeof count === "number") counts[key] = count;
	}
	return counts;
}

/** Aggregate a session JSONL log into comparable per-session metrics. Open sessions (no session_shutdown) are included and marked open. */
export function summarizeRoiLog(text: string, fallbackSession?: string): RoiSummary | undefined {
	const lines = text
		.trim()
		.split("\n")
		.filter(Boolean)
		.map((line) => {
			const parsed: unknown = JSON.parse(line);
			return isRecord(parsed) ? parsed : {};
		});
	if (lines.length === 0) return undefined;

	const final = lines.findLast((line) => line.event === "session_shutdown");
	const lastLifecycle = lines.findLast((line) => line.event === "session_start" || line.event === "session_shutdown");
	const sessionLine = lines.findLast((line) => typeof line.session === "string" && line.session.length > 0);
	const finalSession = final && typeof final.session === "string" ? final.session : undefined;
	const sessionLineSession = sessionLine && typeof sessionLine.session === "string" ? sessionLine.session : undefined;
	const stats = emptyStats(finalSession ?? sessionLineSession ?? fallbackSession ?? "unknown");

	for (const line of lines) {
		if (line.event === "session_shutdown") continue;
		for (const key of NUMERIC_STAT_KEYS) {
			const value = line[key];
			if (typeof value === "number") stats[key] += value;
		}
		if (typeof line.promptTokens === "number") stats.promptTokens = line.promptTokens;
		if (typeof line.toolName === "string" && line.toolName) {
			stats.toolCounts[line.toolName] = (stats.toolCounts[line.toolName] ?? 0) + 1;
		}
		if (typeof line.blkTool === "string" && line.blkTool) {
			stats.blkCounts[line.blkTool] = (stats.blkCounts[line.blkTool] ?? 0) + 1;
		}
		if (typeof line.blkTools === "string" && line.blkTools) {
			for (const tool of line.blkTools.split(",")) {
				if (tool) stats.blkCounts[tool] = (stats.blkCounts[tool] ?? 0) + 1;
			}
		}
	}
	if (stats.promptTokens === null && typeof final?.promptTokens === "number") stats.promptTokens = final.promptTokens;
	if (final && Object.keys(stats.toolCounts).length === 0) stats.toolCounts = readCountMap(final.toolCounts);
	if (final && Object.keys(stats.blkCounts).length === 0) stats.blkCounts = readCountMap(final.blkCounts);
	stats.open = lastLifecycle?.event !== "session_shutdown";
	return { ...stats, cacheHitRate: cacheHitRate(stats) };
}
