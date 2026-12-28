/* SPDX-License-Identifier: GPL-3.0-only */
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { estimateTokens, getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

/**
 * roi — measure what the model actually sees and pays for.
 * Native Pi events only; no prompt changes, no forceSystemPrompt, no abort.
 * One JSONL file per session in <agentDir>/roi/, plus a compact status line.
 */
type Usage = { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; totalTokens?: number };

type Stats = {
	session: string;
	turns: number;
	llmCalls: number;
	toolCalls: number;
	toolErrors: number;
	wastedReads: number;
	compactions: number;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	toolMs: number;
	promptTokens: number | null;
	open: boolean;
};

function emptyStats(session: string): Stats {
	return {
		session, turns: 0, llmCalls: 0, toolCalls: 0, toolErrors: 0, wastedReads: 0,
		compactions: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, toolMs: 0,
		promptTokens: null,
	};
}

const cacheHitRate = (s: Stats): number => {
	const total = s.cacheRead + s.input;
	return total > 0 ? Math.round((s.cacheRead / total) * 100) : 0;
};

function statusLine(s: Stats): string {
	return `${s.turns}t · ${Math.round((s.input + s.output) / 1000)}k tok · ${cacheHitRate(s)}% cache`;
}

export default function roi(pi: ExtensionAPI): void {
	let stats = emptyStats("unknown");
	let dir: string | undefined;
	let seenReads = new Set<string>();
	const activeReadPaths = new Map<string, string>();
	let started = false;

	const log = (event: string, delta: Record<string, number>, final = false): void => {
		if (!dir) return;
		try {
			appendFileSync(
				join(dir, `${stats.session}.jsonl`),
				JSON.stringify({ ts: Date.now(), event, ...delta, ...(final ? { ...stats, cacheHitRate: cacheHitRate(stats) } : { session: undefined }) }) + "\n",
			);
		} catch {
			// Telemetry must never break a turn.
		}
	};

	const publish = (
		event: string,
		delta: Record<string, number>,
		ctx?: { setStatus?: (key: string, text: string | undefined) => void },
		final = false,
	): void => {
		try { ctx?.setStatus?.("roi", statusLine(stats)); } catch { /* ignore */ }
		log(event, delta, final);
	};

	pi.on("session_start", (_event, ctx) => {
		try {
			const id = typeof ctx.sessionManager.getSessionId === "function"
				? ctx.sessionManager.getSessionId() : "unknown";
			if (started && stats.session === (id || "unknown")) { publish("session_start", {}, ctx); return; }
			started = true;
			stats = emptyStats(id || "unknown");
			seenReads = new Set();
			activeReadPaths.clear();
			dir = join(getAgentDir(), "roi");
			mkdirSync(dir, { recursive: true });
			const prompt = typeof ctx.getSystemPrompt === "function" ? ctx.getSystemPrompt() : "";
			stats.promptTokens = prompt ? estimateTokens({ role: "system", content: prompt }) : null;
		} catch {
			dir = undefined;
		}
		publish("session_start", stats.promptTokens !== null ? { promptTokens: stats.promptTokens } : {}, ctx);
	});

	pi.on("message_end", (event, ctx) => {
		const u: Usage | undefined = (event.message as any)?.usage;
		if (event.message?.role !== "assistant" || !u) return;
		const delta = {
			llmCalls: 1,
			input: u.input ?? 0,
			output: u.output ?? 0,
			cacheRead: u.cacheRead ?? 0,
			cacheWrite: u.cacheWrite ?? 0,
		};
		for (const [k, v] of Object.entries(delta)) (stats as any)[k] += v;
		publish("message_end", delta, ctx);
	});

	pi.on("tool_execution_start", (event) => {
		if (event.toolName === "read" && typeof event.toolCallId === "string") {
			const p = (event.args as any)?.path;
			if (typeof p === "string" && p) activeReadPaths.set(event.toolCallId, p);
		}
	});

	pi.on("tool_execution_end", (event, ctx) => {
		const delta: Record<string, number> = { toolCalls: 1, toolErrors: event.isError ? 1 : 0 };
		if (typeof event.durationMs === "number") delta.toolMs = event.durationMs;
		if (event.toolName === "read" && !event.isError) {
			const key = activeReadPaths.get(event.toolCallId) ?? "";
			activeReadPaths.delete(event.toolCallId);
			if (key && seenReads.has(key)) delta.wastedReads = 1;
			if (key) seenReads.add(key);
		}
		for (const [k, v] of Object.entries(delta)) (stats as any)[k] += v;
		publish("tool_execution_end", delta, ctx);
	});

	pi.on("turn_end", (event, ctx) => {
		stats.turns += 1;
		publish("turn_end", { turns: 1 }, ctx);
	});

	pi.on("session_compact", (event, ctx) => {
		stats.compactions += 1;
		publish("session_compact", { compactions: 1 }, ctx);
	});

	pi.on("session_shutdown", (_event, ctx) => {
		publish("session_shutdown", {}, ctx, true);
		try { ctx?.setStatus?.("roi", undefined); } catch { /* ignore */ }
	});
}

export { cacheHitRate, emptyStats, statusLine };

/** Aggregate a session JSONL log into comparable per-session metrics. Open sessions (no session_shutdown) are included and marked open. */
export function summarizeRoiLog(text: string, fallbackSession?: string): Stats | undefined {
	const lines = text.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
	if (lines.length === 0) return undefined;
	const final = lines.findLast((l: any) => l.event === "session_shutdown");
	const sessionLine = lines.findLast((l: any) => typeof l.session === "string" && l.session.length > 0);
	const stats = emptyStats(final?.session ?? sessionLine?.session ?? fallbackSession ?? "unknown");
	for (const line of lines) {
		if (line.event === "session_shutdown") continue;
		for (const key of Object.keys(stats) as Array<keyof Stats>) {
			if (key === "session" || key === "open" || key === "promptTokens" || typeof line[key] !== "number") continue;
			(stats as any)[key] += line[key];
		}
		if (typeof line.promptTokens === "number" && stats.promptTokens === null) stats.promptTokens = line.promptTokens;
	}
	if (final && typeof final.promptTokens === "number") stats.promptTokens = final.promptTokens;
	stats.open = !final;
	(stats as any).cacheHitRate = cacheHitRate(stats);
	return stats;
}
