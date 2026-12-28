/** SPDX-License-Identifier: GPL-3.0-only */
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import type { ContextEditEntryDraft } from "@earendil-works/pi-coding-agent";

export type BlkOp = { kind: "read" | "edit" | "write"; path: string; offset?: number };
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

const BLK_KINDS: Record<string, BlkOp["kind"]> = {
	"blk-read": "read",
	"blk-edit": "edit",
	"blk-write": "write",
};
const BLK_VALUE_FLAGS = new Set(["--offset", "--limit", "--max-bytes", "--old", "--new", "--max-depth", "--max-count", "--type"]);
const SHELL_SEPARATORS = new Set(["&&", "||", ";", "|", "&", "|&", "<", ">", ">>"]);
const COMMAND_SEPARATORS = new Set(["&&", "||", ";", "|", "&", "|&"]);
const SHELL_WRAPPERS = new Set(["env", "sudo", "command", "nohup", "time", "nice"]);

function shellTokens(command: string): string[] {
	const out: string[] = [];
	let cur = "";
	let quote: string | null = null;
	const push = (): void => { if (cur) { out.push(cur); cur = ""; } };
	for (let i = 0; i < command.length; i++) {
		const ch = command[i];
		if (quote) {
			if (ch === quote) quote = null;
			else cur += ch;
			continue;
		}
		if (ch === '"' || ch === "'") { quote = ch; continue; }
		if (ch === " " || ch === "\t" || ch === "\r") { push(); continue; }
		if (ch === "\n") { push(); out.push(";"); continue; }
		if (ch === ";") { push(); out.push(";"); continue; }
		if (ch === "&") {
			push();
			if (command[i + 1] === "&") { out.push("&&"); i++; } else out.push("&");
			continue;
		}
		if (ch === "|") {
			push();
			if (command[i + 1] === "|") { out.push("||"); i++; }
			else if (command[i + 1] === "&") { out.push("|&"); i++; }
			else out.push("|");
			continue;
		}
		if (ch === "<" || ch === ">") {
			push();
			if (command[i + 1] === ch) { out.push(ch + ch); i++; } else out.push(ch);
			continue;
		}
		cur += ch;
	}
	push();
	return out;
}

function tokenBaseName(token: string): string {
	const i = token.lastIndexOf("/");
	return i >= 0 ? token.slice(i + 1) : token;
}

/** Extract blk-read/edit/write operations embedded in a bash command line. */
export function parseBlkOps(command: string): BlkOp[] {
	const tokens = shellTokens(command);
	const ops: BlkOp[] = [];
	let expectCommand = true;
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (COMMAND_SEPARATORS.has(token)) { expectCommand = true; continue; }
		if (token === "<" || token === ">" || token === ">>") continue;
		if (!expectCommand) continue;
		if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) continue;
		const base = tokenBaseName(token);
		if (SHELL_WRAPPERS.has(base)) continue;
		let kind: BlkOp["kind"] | undefined;
		let start = -1;
		if (BLK_KINDS[base]) {
			kind = BLK_KINDS[base];
			start = i + 1;
		} else if (base === "blk-toolkit.sh" || base === "blk-toolkit") {
			const sub = tokens[i + 1];
			if (sub === "read" || sub === "edit" || sub === "write") {
				kind = sub;
				start = i + 2;
			}
		}
		if (!kind || start < 0) { expectCommand = false; continue; }
		expectCommand = false;
		let end = start;
		while (end < tokens.length && !SHELL_SEPARATORS.has(tokens[end])) end++;
		const args = tokens.slice(start, end);
		let path: string | undefined;
		let offset: number | undefined;
		for (let j = 0; j < args.length; j++) {
			const arg = args[j];
			if (arg === "--") {
				if (!path && j + 1 < args.length) path = args[j + 1];
				continue;
			}
			if (arg.startsWith("-")) {
				let flag = arg;
				let value: string | undefined;
				const eq = arg.indexOf("=");
				if (eq > 0) { flag = arg.slice(0, eq); value = arg.slice(eq + 1); }
				if (flag === "--offset") {
					if (value === undefined && j + 1 < args.length) value = args[++j];
					const n = Number(value);
					if (Number.isInteger(n) && n > 0) offset = n;
				} else if (BLK_VALUE_FLAGS.has(flag) && value === undefined && j + 1 < args.length) {
					j++;
				}
				continue;
			}
			if (!path) path = arg;
		}
		if (path) ops.push({ kind, path, ...(kind === "read" && offset !== undefined ? { offset } : {}) });
		i = end - 1;
	}
	return ops;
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

export function canonicalPath(rawPath: string, cwd: string): string {
	const home = homedir();
	const expanded =
		rawPath === "~" ? home : rawPath.startsWith("~/") ? home + rawPath.slice(1) : rawPath;
	const abs = isAbsolute(expanded) ? expanded : resolve(cwd, expanded);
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

