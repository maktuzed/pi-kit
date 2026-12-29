/** SPDX-License-Identifier: GPL-3.0-only */
import { isRecord } from "../lib/types.ts";

export type BlkOp = { kind: "read" | "edit" | "write" | "find" | "grep"; path: string; offset?: number };
export type TextRange = { start: number; end: number | null };

const BLK_KINDS: Record<string, BlkOp["kind"]> = {
	"blk-read": "read",
	"blk-edit": "edit",
	"blk-write": "write",
	"blk-find": "find",
	"blk-grep": "grep",
};
const BLK_VALUE_FLAGS = new Set(["--offset", "--limit", "--max-bytes", "--old", "--new", "--max-depth", "--max-count", "--type"]);
const SHELL_SEPARATORS = new Set(["&&", "||", ";", "|", "&", "|&", "<", ">", ">>"]);
const COMMAND_SEPARATORS = new Set(["&&", "||", ";", "|", "&", "|&"]);
const SHELL_WRAPPERS = new Set(["env", "sudo", "command", "nohup", "time", "nice"]);
const BLK_SHOWING_NOTICE =
	/\[Showing lines (\d+)-(\d+) of \d+[^\]]*Use --offset \d+ to continue\.?\]\s*$/;

/** Outputs already replaced by prune, stale-read eviction, or Pi truncation. */
export const REPLACED_OUTPUT_NOTICE =
	/^(?:\[Output truncated - \d+ tokens|\[Output too large \(\d+ tokens\); full result text saved to [^\n]+\. Read that file if needed\.\]|\[Stale read of [^\n]+ omitted: [^\n]+\])/;

const ESCAPABLE_IN_DOUBLE = new Set(['"', "\\", "$", "`"]);

/**
 * Lexical splitter for the bash subset used by blk commands: quoting,
 * backslash escapes, line continuations, separators, and redirections.
 * It deliberately does not expand variables or command substitutions,
 * handle subshells/heredocs, or execute anything.
 */
function shellTokens(command: string): string[] {
	const out: string[] = [];
	let cur = "";
	let quote: string | null = null;
	const push = (): void => { if (cur) { out.push(cur); cur = ""; } };
	for (let i = 0; i < command.length; i++) {
		const ch = command[i];
		if (quote === "'") {
			if (ch === "'") quote = null;
			else cur += ch;
			continue;
		}
		if (ch === "\\") {
			const next = command[i + 1];
			if (next === undefined) { cur += ch; continue; }
			if (next === "\n") { i++; continue; }
			if (quote === '"' && !ESCAPABLE_IN_DOUBLE.has(next)) { cur += ch + next; i++; continue; }
			cur += next;
			i++;
			continue;
		}
		if (quote === '"') {
			if (ch === '"') quote = null;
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
	let resumeAt = 0;
	for (const [i, token] of tokens.entries()) {
		if (i < resumeAt) continue;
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
			if (sub === "read" || sub === "edit" || sub === "write" || sub === "find" || sub === "grep") {
				kind = sub;
				start = i + 2;
			}
		}
		if (!kind || start < 0) { expectCommand = false; continue; }
		expectCommand = false;
		let end = start;
		while (end < tokens.length) {
			const sep = tokens[end];
			if (sep === undefined || SHELL_SEPARATORS.has(sep)) break;
			end++;
		}
		const args = tokens.slice(start, end);
		let path: string | undefined;
		let offset: number | undefined;
		let skipNext = false;
		for (const [j, arg] of args.entries()) {
			if (skipNext) { skipNext = false; continue; }
			if (arg === "--") {
				const next = args[j + 1];
				if (!path && next !== undefined) path = next;
				continue;
			}
			if (arg.startsWith("-")) {
				let flag = arg;
				let value: string | undefined;
				const eq = arg.indexOf("=");
				if (eq > 0) { flag = arg.slice(0, eq); value = arg.slice(eq + 1); }
				if (flag === "--offset") {
					if (value === undefined && j + 1 < args.length) {
						value = args[j + 1];
						skipNext = true;
					}
					const n = Number(value);
					if (Number.isInteger(n) && n > 0) offset = n;
				} else if (BLK_VALUE_FLAGS.has(flag) && value === undefined && j + 1 < args.length) {
					skipNext = true;
				}
				continue;
			}
			if (!path) path = arg;
		}
		if (path) ops.push({ kind, path, ...(kind === "read" && offset !== undefined ? { offset } : {}) });
		resumeAt = end;
	}
	return ops;
}

export function textOfContent(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	const parts: string[] = [];
	for (const block of content) {
		if (isRecord(block) && block.type === "text" && typeof block.text === "string") parts.push(block.text);
	}
	return parts.join("\n");
}

export function blkReadRange(msg: unknown, offset?: number): TextRange {
	const start = typeof offset === "number" && Number.isInteger(offset) && offset > 0 ? offset : 1;
	const content = isRecord(msg) && "content" in msg ? msg.content : msg;
	const text = textOfContent(content).trim();
	if (!text || REPLACED_OUTPUT_NOTICE.test(text)) return { start, end: start - 1 };
	if (text.startsWith("{")) {
		try {
			const parsed: unknown = JSON.parse(text);
			if (isRecord(parsed) && Array.isArray(parsed.lines)) {
				const s = typeof parsed.offset === "number" && Number.isInteger(parsed.offset) && parsed.offset > 0 ? parsed.offset : start;
				return { start: s, end: s + parsed.lines.length - 1 };
			}
		} catch {
			// Not a blk-read --json payload; fall through to plain-text parsing.
		}
	}
	const shown = text.match(BLK_SHOWING_NOTICE);
	if (shown) return { start: Number(shown[1]), end: Number(shown[2]) };
	const lines = text.split("\n");
	return { start, end: start + lines.length - 1 };
}

export function coversRange(next: TextRange, previous: TextRange): boolean {
	if (next.start > previous.start) return false;
	if (next.end === null) return true;
	if (previous.end === null) return false;
	return next.end >= previous.end;
}
