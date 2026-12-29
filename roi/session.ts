/* SPDX-License-Identifier: GPL-3.0-only */
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
	estimateTokens,
	getAgentDir,
	type ExtensionContext,
	type MessageEndEvent,
	type SessionCompactEvent,
	type SessionStartEvent,
	type SessionShutdownEvent,
	type ToolExecutionEndEvent,
	type ToolExecutionStartEvent,
	type TurnEndEvent,
} from "@earendil-works/pi-coding-agent";
import { type BlkOp, type TextRange, blkReadRange, coversRange, parseBlkOps } from "../shared/blk-command.ts";
import { roiDir } from "../lib/config.ts";
import { canonicalPath } from "../lib/path.ts";
import { errorMessage, trace } from "../lib/trace.ts";
import { isRecord } from "../lib/types.ts";
import { contextEditSavings } from "./context-edit.ts";
import {
	applyStatDelta,
	cacheHitRate,
	emptyStats,
	statusLine,
	type NumericStatKey,
} from "./stats.ts";

/**
 * roi — measure what the model actually sees and pays for.
 * Native Pi events only; no prompt changes, no forceSystemPrompt, no abort.
 * One JSONL file per session in <agentDir>/roi/, plus a compact status line.
 */
type Usage = { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; totalTokens?: number };
type Delta = Partial<Record<NumericStatKey | "promptTokens", number>> & { toolName?: string; blkTools?: string };

function readStringArg(value: unknown, key: string): string | undefined {
	if (!isRecord(value)) return undefined;
	const field = value[key];
	return typeof field === "string" && field ? field : undefined;
}

function readPromptTokens(ctx: ExtensionContext): number | null {
	const prompt = typeof ctx.getSystemPrompt === "function" ? ctx.getSystemPrompt() : "";
	return prompt ? estimateTokens({ role: "system", content: prompt, timestamp: 0 }) : null;
}

export class RoiSession {
	private stats = emptyStats("unknown");
	private dir: string | undefined;
	private seenReads = new Map<string, TextRange[]>();
	private activeReadPaths = new Map<string, string>();
	private activeBashBlk = new Map<string, BlkOp[]>();
	private started = false;

	private isWastedRead(key: string, range: TextRange): boolean {
		return (this.seenReads.get(key) ?? []).some((prev) => coversRange(prev, range));
	}

	private rememberRead(key: string, range: TextRange): void {
		const spans = this.seenReads.get(key) ?? [];
		spans.push(range);
		this.seenReads.set(key, spans);
	}

	private log(event: string, delta: Delta, final = false): void {
		if (!this.dir) return;
		try {
			appendFileSync(
				join(this.dir, `${this.stats.session}.jsonl`),
				JSON.stringify({
					ts: Date.now(),
					event,
					...delta,
					...(final ? { ...this.stats, cacheHitRate: cacheHitRate(this.stats) } : { session: undefined }),
				}) + "\n",
			);
		} catch (error) {
			trace("roi", `log append failed: ${errorMessage(error)}`);
		}
	}

	private publish(event: string, delta: Delta, ctx?: ExtensionContext, final = false): void {
		try {
			ctx?.ui.setStatus("roi", statusLine(this.stats));
		} catch (error) {
			trace("roi", `status update failed: ${errorMessage(error)}`);
		}
		this.log(event, delta, final);
	}

	sessionStart(_event: SessionStartEvent, ctx: ExtensionContext): void {
		try {
			const id = typeof ctx.sessionManager.getSessionId === "function"
				? ctx.sessionManager.getSessionId() : "unknown";
			if (this.started && this.stats.session === (id || "unknown")) {
				this.publish("session_start", {}, ctx);
				return;
			}
			this.started = true;
			this.stats = emptyStats(id || "unknown");
			this.seenReads = new Map();
			this.activeReadPaths.clear();
			this.activeBashBlk.clear();
			this.dir = roiDir(getAgentDir());
			mkdirSync(this.dir, { recursive: true });
			trace("roi", `session ${this.stats.session}: logging to ${this.dir}`);
			this.stats.promptTokens = readPromptTokens(ctx);
		} catch (error) {
			trace("roi", `session_start failed: ${errorMessage(error)}`);
			this.dir = undefined;
		}
		this.publish("session_start", this.stats.promptTokens !== null ? { promptTokens: this.stats.promptTokens } : {}, ctx);
	}

	messageEnd(event: MessageEndEvent, ctx: ExtensionContext): void {
		const u: Usage | undefined = event.message.role === "assistant" ? event.message.usage : undefined;
		if (event.message.role !== "assistant" || !u) return;
		const delta: Delta = {
			llmCalls: 1,
			input: u.input ?? 0,
			output: u.output ?? 0,
			cacheRead: u.cacheRead ?? 0,
			cacheWrite: u.cacheWrite ?? 0,
		};
		const prompt = readPromptTokens(ctx);
		if (prompt !== null && prompt !== this.stats.promptTokens) {
			delta.promptTokens = prompt;
			this.stats.promptTokens = prompt;
		}
		applyStatDelta(this.stats, delta);
		this.publish("message_end", delta, ctx);
	}

	toolStart(event: ToolExecutionStartEvent): void {
		if (typeof event.toolCallId !== "string") return;
		if (event.toolName === "read") {
			const path = readStringArg(event.args, "path");
			if (path) this.activeReadPaths.set(event.toolCallId, path);
		} else if (event.toolName === "bash") {
			const command = readStringArg(event.args, "command");
			if (command) {
				const ops = parseBlkOps(command);
				if (ops.length > 0) this.activeBashBlk.set(event.toolCallId, ops);
			}
		}
	}

	toolEnd(event: ToolExecutionEndEvent, ctx: ExtensionContext): void {
		const delta: Delta = { toolCalls: 1, toolErrors: event.isError ? 1 : 0 };
		if (typeof event.durationMs === "number") delta.toolMs = event.durationMs;
		if (typeof event.toolName === "string" && event.toolName) {
			delta.toolName = event.toolName;
			this.stats.toolCounts[event.toolName] = (this.stats.toolCounts[event.toolName] ?? 0) + 1;
		}
		if (event.toolName === "read" && !event.isError) {
			const raw = this.activeReadPaths.get(event.toolCallId) ?? "";
			this.activeReadPaths.delete(event.toolCallId);
			if (raw) {
				const key = canonicalPath(raw, ctx.cwd);
				const range: TextRange = { start: 1, end: null };
				if (this.isWastedRead(key, range)) delta.wastedReads = 1;
				this.rememberRead(key, range);
			}
		}
		if (event.toolName === "bash") {
			const ops = this.activeBashBlk.get(event.toolCallId);
			this.activeBashBlk.delete(event.toolCallId);
			if (ops?.length) {
				delta.blkTools = ops.map((op) => op.kind).join(",");
				for (const op of ops) this.stats.blkCounts[op.kind] = (this.stats.blkCounts[op.kind] ?? 0) + 1;
			}
			if (ops?.length && !event.isError) {
				const readOps = ops.filter((op) => op.kind === "read");
				for (const op of readOps) {
					const range = readOps.length === 1 && event.result !== undefined
						? blkReadRange(event.result, op.offset)
						: { start: op.offset ?? 1, end: null };
					if (range.end !== null && range.end < range.start) continue;
					const key = canonicalPath(op.path, ctx.cwd);
					if (this.isWastedRead(key, range)) delta.wastedReads = (delta.wastedReads ?? 0) + 1;
					this.rememberRead(key, range);
				}
			}
		}
		applyStatDelta(this.stats, delta);
		this.publish("tool_execution_end", delta, ctx);
	}

	turnEnd(event: TurnEndEvent, ctx: ExtensionContext): void {
		this.stats.turns += 1;
		const delta: Delta = { turns: 1 };
		const saved = contextEditSavings(event.entries, ctx);
		if (saved > 0) {
			this.stats.savedTokens += saved;
			delta.savedTokens = saved;
		}
		this.publish("turn_end", delta, ctx);
	}

	compact(_event: SessionCompactEvent, ctx: ExtensionContext): void {
		this.stats.compactions += 1;
		this.publish("session_compact", { compactions: 1 }, ctx);
	}

	shutdown(_event: SessionShutdownEvent, ctx: ExtensionContext): void {
		this.publish("session_shutdown", {}, ctx, true);
		try {
			ctx.ui.setStatus("roi", undefined);
		} catch (error) {
			trace("roi", `status clear failed: ${errorMessage(error)}`);
		}
		this.started = false;
		this.dir = undefined;
		this.stats = emptyStats("unknown");
		this.seenReads = new Map();
		this.activeReadPaths.clear();
		this.activeBashBlk.clear();
		trace("roi", "session_shutdown: cleared session state");
	}
}

