/* SPDX-License-Identifier: GPL-3.0-only */
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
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
import { roiDir } from "../lib/config.ts";
import { errorMessage, trace } from "../lib/trace.ts";
import { contextEditSavings } from "./context-edit.ts";
import { type Delta, ToolTracker, readPromptTokens } from "./session-tools.ts";
import {
	applyStatDelta,
	cacheHitRate,
	emptyStats,
	statusLine,
} from "./stats.ts";

/**
 * roi — measure what the model actually sees and pays for.
 * Native Pi events only; no prompt changes, no forceSystemPrompt, no abort.
 * One JSONL file per session in <agentDir>/roi/, plus a compact status line.
 */
type Usage = { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; totalTokens?: number };

export class RoiSession {
	private stats = emptyStats("unknown");
	private dir: string | undefined;
	private started = false;
	private tools = new ToolTracker();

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
			this.tools.reset();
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
		this.tools.start(event);
	}

	toolEnd(event: ToolExecutionEndEvent, ctx: ExtensionContext): void {
		const delta = this.tools.end(event, ctx, this.stats);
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
		this.tools.reset();
		trace("roi", "session_shutdown: cleared session state");
	}
}
