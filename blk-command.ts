/** SPDX-License-Identifier: GPL-3.0-only */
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
const REPLACED_NOTICE = /^(?:\[Output truncated - \d+ tokens|\[Output too large \(\d+ tokens\)|\[Stale read of )/;

function shellTokens(command: string): string[] {
	const out: string[] = [];
	let cur = "";
	let quote: string | null = null;
	const push = (): void => { if (cur) { out.push(cur); cur = ""; } };
	for (let i = 0; i < command.length; i++) {
		const ch = command[i];
		if (quote) {
			if (quote === '"' && ch === "\\" && i + 1 < command.length) { cur += command[++i]; continue; }
			if (ch === quote) quote = null;
			else cur += ch;
			continue;
		}
		if (ch === '"' || ch === "'") { quote = ch; continue; }
		if (ch === "\\" && i + 1 < command.length) { cur += command[++i]; continue; }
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
			if (sub === "read" || sub === "edit" || sub === "write" || sub === "find" || sub === "grep") {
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
		let endOpts = false;
		for (let j = 0; j < args.length; j++) {
			const arg = args[j];
			if (!endOpts && arg === "--") { endOpts = true; continue; }
			if (!endOpts && arg.startsWith("-")) {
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

export function textOfContent(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.filter((block: any) => block?.type === "text" && typeof block.text === "string")
		.map((block: any) => block.text)
		.join("\n");
}

export function blkReadRange(msg: any, offset?: number): TextRange {
	const start = typeof offset === "number" && Number.isInteger(offset) && offset > 0 ? offset : 1;
	const text = (typeof msg === "string" ? msg : msg?.content !== undefined ? textOfContent(msg.content) : textOfContent(msg)).trim();
	if (!text || REPLACED_NOTICE.test(text)) return { start, end: start - 1 };
	if (text.startsWith("{")) {
		try {
			const parsed = JSON.parse(text);
			if (parsed && Array.isArray(parsed.lines)) {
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
