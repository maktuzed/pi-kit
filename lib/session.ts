/** SPDX-License-Identifier: GPL-3.0-only */
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import type { ContextEditEntryDraft } from "@earendil-works/pi-coding-agent";
import { parseBlkOps, type BlkOp } from "./blk-command.ts";

export { parseBlkOps, type BlkOp };
export type CallSite = { name?: string; path?: string; offset?: number; command?: string; blkOps?: BlkOp[] };
export type Range = { start: number; end: number | null };
export type StaleReason = "modified" | "reread" | "modifiedOnDisk" | "spill";
export type ActiveRead = { targetId: string; range: Range; timestamp: unknown };

// Outputs already replaced by prune, stale-read eviction or legacy spill rescue.
export const REPLACED_OUTPUT_NOTICE =
	/^(?:\[Output truncated - \d+ tokens|\[Output too large \(\d+ tokens\); full result text saved to [^\n]+\. Read that file if needed\.\]|\[Stale read of [^\n]+ omitted: [^\n]+\])/;

export function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.filter((b: any) => b?.type === "text" && typeof b.text === "string")
		.map((b: any) => b.text)
		.join("\n");
}

export function msgsOf(entry: any): any[] {
	if (Array.isArray(entry?.messages)) return entry.messages;
	if (entry?.message) return [entry.message];
	return entry?.role ? [entry] : [];
}

export function toolPath(args: unknown): string | undefined {
	if (!args || typeof args !== "object") return undefined;
	const path = (args as { path?: unknown }).path;
	return typeof path === "string" && path.trim() ? path : undefined;
}

export function isProtectedPath(path: string): boolean {
	const normalized = path.replace(/\\/g, "/");
	return /(?:^|\/)SKILL\.md$/i.test(normalized) || /(?:^|\/)skills\//i.test(normalized);
}

export function note(targetId: string, text: string): ContextEditEntryDraft {
	return { type: "context_edit", targetId, replacement: { content: [{ type: "text", text }] } };
}

export function callSite(name: string | undefined, args: any): CallSite {
	const rawCommand = name === "bash" && typeof args?.command === "string" ? args.command : undefined;
	const command = rawCommand ? rawCommand.replace(/\s+/g, " ").trim().slice(0, 100) : undefined;
	const blkOps = rawCommand ? parseBlkOps(rawCommand) : [];
	return {
		name,
		path: toolPath(args),
		offset: typeof args?.offset === "number" ? args.offset : undefined,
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
	branch: readonly any[],
	captured: ReadonlyMap<string, CallSite>,
): Map<string, CallSite> {
	const calls = new Map<string, CallSite>();
	for (const entry of branch) {
		for (const msg of msgsOf(entry)) {
			if (msg?.role === "assistant" && Array.isArray(msg.content)) {
				for (const b of msg.content) {
					if (b?.type === "toolCall" && typeof b.id === "string") calls.set(b.id, callSite(b.name, b.arguments));
				}
			} else if (msg?.role === "toolResult" && Array.isArray(msg.nestedCalls?.calls)) {
				for (const n of msg.nestedCalls.calls) {
					if (typeof n?.id === "string") calls.set(n.id, callSite(n.name, n.arguments));
				}
			}
		}
	}
	for (const [id, site] of captured) calls.set(id, site);
	return calls;
}

export function canonicalPath(rawPath: string, cwd?: string): string {
	const path = rawPath.trim();
	const home = homedir();
	const expanded = path === "~" ? home : path.startsWith("~/") ? home + path.slice(1) : path;
	const abs = isAbsolute(expanded) ? expanded : resolve(cwd || process.cwd(), expanded);
	try {
		return realpathSync(abs);
	} catch {
		return abs;
	}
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
