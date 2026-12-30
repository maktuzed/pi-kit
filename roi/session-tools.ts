/* SPDX-License-Identifier: GPL-3.0-only */
import {
	estimateTokens,
	type ExtensionContext,
	type ToolExecutionEndEvent,
	type ToolExecutionStartEvent,
} from "@earendil-works/pi-coding-agent";
import { type TextRange, coversRange } from "../shared/tool-output.ts";
import { canonicalPath } from "../lib/path.ts";
import { isRecord } from "../lib/types.ts";
import type { NumericStatKey, Stats } from "./stats.ts";

export type Delta = Partial<Record<NumericStatKey | "promptTokens", number>> & { toolName?: string };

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

	reset(): void {
		this.seenReads = new Map();
		this.activeReadPaths.clear();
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
		return delta;
	}
}
