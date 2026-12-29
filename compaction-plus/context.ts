/** SPDX-License-Identifier: GPL-3.0-only */
import type {
	ContextEditEntryDraft,
	ProjectedSessionEntry,
	SessionEntry,
	SessionProjection,
} from "@earendil-works/pi-coding-agent";
import { parseBlkOps, type BlkOp } from "../shared/blk-command.ts";
import { isRecord } from "../lib/types.ts";

export type AgentMessage = SessionProjection["messages"][number];
export type ToolResultMessage = Extract<AgentMessage, { role: "toolResult" }>;
export type EntryLike = ProjectedSessionEntry | SessionEntry | AgentMessage;
export type CallSite = {
	name?: string | undefined;
	path?: string | undefined;
	offset?: number | undefined;
	command?: string | undefined;
	blkOps?: BlkOp[] | undefined;
};
export type Range = { start: number; end: number | null };
export type StaleReason = "modified" | "reread" | "modifiedOnDisk" | "spill";
export type ActiveRead = { targetId: string; range: Range; timestamp: unknown };

export function msgsOf(entry: EntryLike): AgentMessage[] {
	if ("messages" in entry && Array.isArray(entry.messages)) return entry.messages;
	if ("message" in entry && entry.message) return [entry.message];
	if ("role" in entry) return [entry];
	return [];
}

export function toolPath(args: unknown): string | undefined {
	if (!isRecord(args)) return undefined;
	const path = args.path;
	return typeof path === "string" && path.trim() ? path : undefined;
}

export function isProtectedPath(path: string): boolean {
	const normalized = path.replace(/\\/g, "/");
	return /(?:^|\/)SKILL\.md$/i.test(normalized) || /(?:^|\/)skills\//i.test(normalized);
}

export function note(targetId: string, text: string): ContextEditEntryDraft {
	return { type: "context_edit", targetId, replacement: { content: [{ type: "text", text }] } };
}

export function callSite(name: string | undefined, args: unknown): CallSite {
	const rawCommand = name === "bash" && isRecord(args) && typeof args.command === "string" ? args.command : undefined;
	const command = rawCommand ? rawCommand.replace(/\s+/g, " ").trim().slice(0, 100) : undefined;
	const blkOps = rawCommand ? parseBlkOps(rawCommand) : [];
	const offset = isRecord(args) && typeof args.offset === "number" ? args.offset : undefined;
	return {
		name,
		path: toolPath(args),
		offset,
		command: command || undefined,
		...(blkOps.length > 0 ? { blkOps } : {}),
	};
}

/**
 * Precompute one effective toolCallId -> { name, path, offset, command } map so
 * planners do a single Map.get(id) with no fallback resolution inside loops.
 * Precedence (lowest to highest): branch toolCall args, recorded nested arguments,
 * execution-time captured input (handles omitted nested args and tool_call mutation).
 */
export function buildCallIndex(
	branch: readonly EntryLike[],
	captured: ReadonlyMap<string, CallSite>,
): Map<string, CallSite> {
	const calls = new Map<string, CallSite>();
	for (const entry of branch) {
		for (const msg of msgsOf(entry)) {
			if (msg.role === "assistant") {
				for (const block of msg.content) {
					if (block.type === "toolCall" && typeof block.id === "string") {
						calls.set(block.id, callSite(block.name, block.arguments));
					}
				}
			} else if (msg.role === "toolResult") {
				for (const nested of msg.nestedCalls?.calls ?? []) {
					if (typeof nested.id === "string") calls.set(nested.id, callSite(nested.name, nested.arguments));
				}
			}
		}
	}
	for (const [id, site] of captured) calls.set(id, site);
	return calls;
}

export function staleNotice(reason: StaleReason, displayPath: string): string {
	if (reason === "reread") {
		return `[Stale read of ${displayPath} omitted: file was read again later; use the newer read]`;
	}
	if (reason === "modified") {
		return `[Stale read of ${displayPath} omitted: file was modified later; re-read before editing]`;
	}
	if (reason === "spill") {
		return `[Read of bash spill log ${displayPath} omitted: re-read that path if needed]`;
	}
	return `[Stale read of ${displayPath} omitted: file changed on disk later; re-read before editing]`;
}
