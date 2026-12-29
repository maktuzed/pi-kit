/* SPDX-License-Identifier: GPL-3.0-only */
import { appendFileSync, mkdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { estimateTokens, getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { blkReadRange, coversRange, parseBlkOps, type BlkOp, type TextRange } from "../blk-command.ts";

function canonicalPath(rawPath: string, cwd: string | undefined): string {
	let p = rawPath.trim();
	if (p === "~" || p.startsWith("~/")) p = join(homedir(), p.slice(1));
	const abs = isAbsolute(p) ? p : resolve(cwd || process.cwd(), p);
	try {
		return realpathSync(abs);
	} catch {
		return abs;
	}
}

/**
 * roi — measure what the model actually sees and pays for.
 * Native Pi events only; no prompt changes, no forceSystemPrompt, no abort.
 * One JSONL file per session in `<agentDir>/roi/` (override `PI_ROI_DIR`,
 * disable with `PI_ROI_DISABLED=1`), plus a compact status line.
 */
type Usage = { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; totalTokens?: number };

type Stats = {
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

function emptyStats(session: string): Stats {
	return {
		session, turns: 0, llmCalls: 0, toolCalls: 0, toolErrors: 0, wastedReads: 0, savedTokens: 0,
		compactions: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, toolMs: 0,
		promptTokens: null, open: false, toolCounts: {}, blkCounts: {},
	};
}

const cacheHitRate = (s: Stats): number => {
	const total = s.cacheRead + s.input;
	return total > 0 ? Math.round((s.cacheRead / total) * 100) : 0;
};

function contextEditSavings(entries: unknown, ctx: any): number {
	if (!Array.isArray(entries) || entries.length === 0) return 0;
	let branch: any[] = [];
	try {
		branch = typeof ctx?.sessionManager?.getBranch === "function" ? ctx.sessionManager.getBranch() : [];
	} catch {
		return 0;
	}
	if (!Array.isArray(branch)) return 0;
	const originals = new Map<string, any>();
	for (const e of branch) if (typeof e?.id === "string") originals.set(e.id, e);
	let saved = 0;
	const seen = new Set<string>();
	for (const draft of entries) {
		if (draft?.type !== "context_edit" || typeof draft.targetId !== "string" || seen.has(draft.targetId)) continue;
		seen.add(draft.targetId);
		const original = originals.get(draft.targetId);
		if (!original) continue;
		const before = estimateTokens(original.message ?? original);
		const after = estimateTokens({ role: "toolResult", content: draft.replacement?.content ?? [] });
		if (before > after) saved += before - after;
	}
	return saved;
}

function statusLine(s: Stats): string {
	return `${s.turns}t · ${Math.round((s.input + s.output) / 1000)}k tok · ${cacheHitRate(s)}% cache`;
}

export default function roi(pi: ExtensionAPI): void {
	let stats = emptyStats("unknown");
	let dir: string | undefined;
	let seenReads = new Map<string, TextRange[]>();
	const activeReadPaths = new Map<string, string>();
	const activeBashBlk = new Map<string, BlkOp[]>();
	let started = false;
	const isWastedRead = (key: string, range: TextRange): boolean =>
		(seenReads.get(key) ?? []).some((prev) => coversRange(prev, range));
	const rememberRead = (key: string, range: TextRange): void => {
		const spans = seenReads.get(key) ?? [];
		spans.push(range);
		seenReads.set(key, spans);
	};

	const log = (event: string, delta: Record<string, number | string>, final = false): void => {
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
		delta: Record<string, number | string>,
		ctx?: { setStatus?: (key: string, text: string | undefined) => void },
		final = false,
	): void => {
		if (/^(1|true|yes)$/i.test((process.env.PI_ROI_DISABLED ?? "").trim())) return;
		try { ctx?.setStatus?.("roi", statusLine(stats)); } catch { /* ignore */ }
		log(event, delta, final);
	};

	pi.on("session_start", (_event, ctx) => {
		try {
			const id = typeof ctx.sessionManager.getSessionId === "function"
				? ctx.sessionManager.getSessionId() : "unknown";
			if (/^(1|true|yes)$/i.test((process.env.PI_ROI_DISABLED ?? "").trim())) {
				started = false;
				dir = undefined;
				stats = emptyStats(id || "unknown");
				try { ctx.setStatus?.("roi", undefined); } catch { /* ignore */ }
				return;
			}
			if (started && stats.session === (id || "unknown")) { publish("session_start", {}, ctx); return; }
			started = true;
			stats = emptyStats(id || "unknown");
			seenReads = new Map();
			activeReadPaths.clear();
			activeBashBlk.clear();
			dir = (process.env.PI_ROI_DIR ?? "").trim() || join(getAgentDir(), "roi");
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
		const delta: Record<string, number | string> = {
			llmCalls: 1,
			input: u.input ?? 0,
			output: u.output ?? 0,
			cacheRead: u.cacheRead ?? 0,
			cacheWrite: u.cacheWrite ?? 0,
		};
		const prompt = typeof ctx.getSystemPrompt === "function" ? ctx.getSystemPrompt() : "";
		if (prompt) {
			const tokens = estimateTokens({ role: "system", content: prompt });
			if (tokens !== stats.promptTokens) {
				delta.promptTokens = tokens;
				stats.promptTokens = tokens;
			}
		}
		for (const [k, v] of Object.entries(delta)) {
			if (k !== "promptTokens" && typeof v === "number") (stats as any)[k] += v;
		}
		publish("message_end", delta, ctx);
	});

	pi.on("tool_execution_start", (event) => {
		if (typeof event.toolCallId !== "string") return;
		if (event.toolName === "read") {
			const p = (event.args as any)?.path;
			if (typeof p === "string" && p) activeReadPaths.set(event.toolCallId, p);
		} else if (event.toolName === "bash") {
			const cmd = (event.args as any)?.command;
			if (typeof cmd === "string" && cmd) {
				const ops = parseBlkOps(cmd);
				if (ops.length > 0) activeBashBlk.set(event.toolCallId, ops);
			}
		}
	});

	pi.on("tool_execution_end", (event, ctx) => {
		const delta: Record<string, number | string> = { toolCalls: 1, toolErrors: event.isError ? 1 : 0 };
		if (typeof event.durationMs === "number") delta.toolMs = event.durationMs;
		if (typeof event.toolName === "string" && event.toolName) {
			delta.toolName = event.toolName;
			stats.toolCounts[event.toolName] = (stats.toolCounts[event.toolName] ?? 0) + 1;
		}
		if (event.toolName === "read" && !event.isError) {
			const raw = activeReadPaths.get(event.toolCallId) ?? "";
			activeReadPaths.delete(event.toolCallId);
			if (raw) {
				const key = canonicalPath(raw, (ctx as any)?.cwd);
				const range: TextRange = { start: 1, end: null };
				if (isWastedRead(key, range)) delta.wastedReads = 1;
				rememberRead(key, range);
			}
		}
		if (event.toolName === "bash") {
			const ops = activeBashBlk.get(event.toolCallId);
			activeBashBlk.delete(event.toolCallId);
			if (ops?.length) {
				delta.blkTools = ops.map((op) => op.kind).join(",");
				for (const op of ops) stats.blkCounts[op.kind] = (stats.blkCounts[op.kind] ?? 0) + 1;
			}
			if (ops?.length && !event.isError) {
				const readOps = ops.filter((op) => op.kind === "read");
				for (const op of readOps) {
					const range = readOps.length === 1 && event.result !== undefined
						? blkReadRange(event.result, op.offset)
						: { start: op.offset ?? 1, end: null };
					if (range.end !== null && range.end < range.start) continue;
					const key = canonicalPath(op.path, (ctx as any)?.cwd);
					if (isWastedRead(key, range)) delta.wastedReads = ((delta.wastedReads as number) ?? 0) + 1;
					rememberRead(key, range);
				}
			}
		}
		for (const [k, v] of Object.entries(delta)) {
			if (typeof v === "number") (stats as any)[k] += v;
		}
		publish("tool_execution_end", delta, ctx);
	});

	pi.on("turn_end", (event, ctx) => {
		stats.turns += 1;
		const delta: Record<string, number | string> = { turns: 1 };
		const saved = contextEditSavings((event as any)?.entries, ctx);
		if (saved > 0) {
			stats.savedTokens += saved;
			delta.savedTokens = saved;
		}
		publish("turn_end", delta, ctx);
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
	const lastLifecycle = lines.findLast((l: any) => l.event === "session_start" || l.event === "session_shutdown");
	const sessionLine = lines.findLast((l: any) => typeof l.session === "string" && l.session.length > 0);
	const stats = emptyStats(final?.session ?? sessionLine?.session ?? fallbackSession ?? "unknown");
	for (const line of lines) {
		if (line.event === "session_shutdown") continue;
		for (const key of Object.keys(stats) as Array<keyof Stats>) {
			if (key === "session" || key === "open" || key === "promptTokens" || typeof line[key] !== "number") continue;
			(stats as any)[key] += line[key];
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
	if (final && final.toolCounts && Object.keys(stats.toolCounts).length === 0) stats.toolCounts = { ...final.toolCounts };
	if (final && final.blkCounts && Object.keys(stats.blkCounts).length === 0) stats.blkCounts = { ...final.blkCounts };
	stats.open = lastLifecycle?.event !== "session_shutdown";
	(stats as any).cacheHitRate = cacheHitRate(stats);
	return stats;
}
