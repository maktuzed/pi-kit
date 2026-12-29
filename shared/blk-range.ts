/** SPDX-License-Identifier: GPL-3.0-only */
import { isRecord } from "../lib/types.ts";

export type TextRange = { start: number; end: number | null };

const BLK_SHOWING_NOTICE =
	/\[Showing lines (\d+)-(\d+) of \d+[^\]]*Use --offset \d+ to continue\.?\]\s*$/;

/** Outputs already replaced by prune, stale-read eviction, or Pi truncation. */
export const REPLACED_OUTPUT_NOTICE =
	/^(?:\[Output truncated - \d+ tokens|\[Output too large \(\d+ tokens\); full result text saved to [^\n]+\. Read that file if needed\.\]|\[Stale read of [^\n]+ omitted: [^\n]+\])/;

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
