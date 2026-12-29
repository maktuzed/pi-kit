/* SPDX-License-Identifier: GPL-3.0-only */
import {
	estimateTokens,
	type ExtensionContext,
	type ToolExecutionEndEvent,
	type ToolExecutionStartEvent,
} from "@earendil-works/pi-coding-agent";
import { type BlkOp, type TextRange, blkReadRange, coversRange, parseBlkOps } from "../shared/blk-command.ts";
import { canonicalPath } from "../lib/path.ts";
import { isRecord } from "../lib/types.ts";
import type { NumericStatKey, Stats } from "./stats.ts";

export type Delta = Partial<Record<NumericStatKey | "promptTokens", number>> & { toolName?: string; blkTools?: string };

export function readStringArg(value: unknown, key: string): string | undefined {
	if (!isRecord(value)) return undefined;
	const field = value[key];
	return typeof field === "string" && field ? field : undefined;
}

export function readPromptTokens(ctx: ExtensionContext): number | null {
	const prompt = typeof ctx.getSystemPrompt === "function" ? ctx.getSystemPrompt() : "";
	return prompt ? estimateTokens({ role: "system", content: prompt, timestamp: 0 }) : null;
}

export class ToolTracker {
	private seenReads = new Map<string, TextRange[]>();
	private activeReadPaths = new Map<string, string>();
	private activeBashBlk = new Map<string, BlkOp[]>();

	reset(): void {
		this.seenReads = new Map();
		this.activeReadPaths.clear();
		this.activeBashBlk.clear();
	}

	private isWastedRead(key: string, range: TextRange): boolean {
		return (this.seenReads.get(key) ?? []).some((prev) => coversRange(prev, range));
	}

	private rememberRead(key: string, range: TextRange): void {
		const spans = this.seenReads.get(key) ?? [];
		spans.push(range);
		this.seenReads.set(key, spans);
	}

	start(event: ToolExecutionStartEvent): void {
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

	end(event: ToolExecutionEndEvent, ctx: ExtensionContext, stats: Stats): Delta {
		const delta: Delta = { toolCalls: 1, toolErrors: event.isError ? 1 : 0 };
		if (typeof event.durationMs === "number") delta.toolMs = event.durationMs;
		if (typeof event.toolName === "string" && event.toolName) {
			delta.toolName = event.toolName;
			stats.toolCounts[event.toolName] = (stats.toolCounts[event.toolName] ?? 0) + 1;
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
				for (const op of ops) stats.blkCounts[op.kind] = (stats.blkCounts[op.kind] ?? 0) + 1;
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
		return delta;
	}
}
