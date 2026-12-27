/* SPDX-License-Identifier: GPL-3.0-only */
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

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

	const log = (event: string): void => {
		if (!dir) return;
		try {
			appendFileSync(
				join(dir, `${stats.session}.jsonl`),
				JSON.stringify({ ts: Date.now(), event, ...stats, cacheHitRate: cacheHitRate(stats) }) + "\n",
			);
		} catch {
			// Telemetry must never break a turn.
		}
	};

	const publish = (event: string, ctx?: { setStatus?: (key: string, text: string | undefined) => void }): void => {
		try { ctx?.setStatus?.("roi", statusLine(stats)); } catch { /* ignore */ }
		log(event);
	};

	pi.on("session_start", (_event, ctx) => {
		try {
			const id = typeof ctx.sessionManager.getSessionId === "function"
				? ctx.sessionManager.getSessionId() : "unknown";
			stats = emptyStats(id || "unknown");
			seenReads = new Set();
			dir = join(getAgentDir(), "roi");
			mkdirSync(dir, { recursive: true });
			stats.promptTokens = typeof ctx.getSystemPrompt === "function"
				? Math.ceil(ctx.getSystemPrompt().length / 4) : null;
		} catch {
			dir = undefined;
		}
		publish("session_start", ctx);
	});

	pi.on("message_end", (event, ctx) => {
		const u: Usage | undefined = (event.message as any)?.usage;
		if (event.message?.role !== "assistant" || !u) return;
		stats.llmCalls += 1;
		stats.input += u.input ?? 0;
		stats.output += u.output ?? 0;
		stats.cacheRead += u.cacheRead ?? 0;
		stats.cacheWrite += u.cacheWrite ?? 0;
		publish("message_end", ctx);
	});

	pi.on("tool_execution_end", (event, ctx) => {
		stats.toolCalls += 1;
		if (event.isError) stats.toolErrors += 1;
		if (typeof event.durationMs === "number") stats.toolMs += event.durationMs;
		if (event.toolName === "read" && !event.isError) {
			const p = (event.result as any)?.path ?? (event.result as any)?.content;
			const key = typeof p === "string" ? p : "";
			if (key && seenReads.has(key)) stats.wastedReads += 1;
			if (key) seenReads.add(key);
		}
		publish("tool_execution_end", ctx);
	});

	pi.on("turn_end", (event, ctx) => {
		stats.turns += 1;
		publish("turn_end", ctx);
	});

	pi.on("session_compact", (event, ctx) => {
		stats.compactions += 1;
		publish("session_compact", ctx);
	});

	pi.on("session_shutdown", (_event, ctx) => {
		publish("session_shutdown", ctx);
		try { ctx?.setStatus?.("roi", undefined); } catch { /* ignore */ }
	});
}

export { cacheHitRate, emptyStats, statusLine };
