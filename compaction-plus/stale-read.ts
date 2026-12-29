/** SPDX-License-Identifier: GPL-3.0-only */
import { statSync } from "node:fs";
import type { ContextEditEntryDraft, ProjectedSessionEntry } from "@earendil-works/pi-coding-agent";
import { REPLACED_OUTPUT_NOTICE, blkReadRange, coversRange, textOfContent } from "../shared/blk-command.ts";
import { canonicalPath } from "../lib/path.ts";
import { isEnoent, isRecord } from "../lib/types.ts";
import {
	msgsOf,
	note,
	staleNotice,
	type ActiveRead,
	type CallSite,
	type Range,
	type StaleReason,
	type ToolResultMessage,
} from "./context.ts";

const READ_TRUNCATED_NOTICE =
	/\n\n\[Showing lines (\d+)-(\d+) of \d+(?: \([^)]*\))?\. Use offset=\d+ to continue\.\]\s*$/;
const READ_FIRST_LINE_NOTICE =
	/^\[Line \d+ is [^\n]*exceeds [^\n]*\]\s*$/;
const READ_MORE_LINES_NOTICE =
	/\n\n\[(\d+) more lines in file\. Use offset=(\d+) to continue\.\]\s*$/;

export function readRange(msg: ToolResultMessage, offset?: number): Range {
	const start = typeof offset === "number" && Number.isInteger(offset) && offset > 0 ? offset : 1;
	const empty: Range = { start, end: start - 1 };
	const text = textOfContent(msg.content).trim();
	if (!text || REPLACED_OUTPUT_NOTICE.test(text)) return empty;

	const details = isRecord(msg.details) ? msg.details : undefined;
	const truncation = isRecord(details?.truncation) ? details.truncation : undefined;
	if (truncation) {
		if (truncation.firstLineExceedsLimit === true) return empty;
		if (truncation.truncated === true) {
			const lines = truncation.outputLines;
			if (typeof lines === "number" && Number.isInteger(lines) && lines > 0) {
				return { start, end: start + lines - 1 };
			}
			return empty;
		}
	}

	const shown = text.match(READ_TRUNCATED_NOTICE);
	if (shown) return { start: Number(shown[1]), end: Number(shown[2]) };
	if (READ_FIRST_LINE_NOTICE.test(text)) return empty;
	const more = text.match(READ_MORE_LINES_NOTICE);
	if (more) return { start, end: Number(more[2]) - 1 };
	return { start, end: null };
}

export function planStaleReads(
	entries: readonly ProjectedSessionEntry[],
	cwd: string,
	calls: ReadonlyMap<string, CallSite> = new Map(),
	skip: ReadonlySet<string> = new Set(),
): ContextEditEntryDraft[] {
	const active = new Map<string, ActiveRead[]>();
	const edits: ContextEditEntryDraft[] = [];
	const blocked = new Set(skip);
	// Bash spill logs are recoverable from "Full output: <path>" in the transcript;
	// reading one should not pin a temporary log in context until compaction.
	const spills = new Set<string>();
	for (const entry of entries) {
		for (const msg of msgsOf(entry)) {
			if (msg.role !== "toolResult") continue;
			for (const match of textOfContent(msg.content).matchAll(/Full output: ([^\s\]]+)/g)) {
				const path = match[1];
				if (path) spills.add(canonicalPath(path, cwd));
			}
		}
	}

	const evict = (key: string, read: ActiveRead, reason: StaleReason): void => {
		if (blocked.has(read.targetId)) return;
		blocked.add(read.targetId);
		edits.push(note(read.targetId, staleNotice(reason, key)));
	};
	const evictPath = (path: string, reason: StaleReason): void => {
		const key = canonicalPath(path, cwd);
		for (const read of active.get(key) ?? []) evict(key, read, reason);
		active.delete(key);
	};
	const rememberRead = (path: string, range: Range, targetId: string, timestamp: unknown): void => {
		if (range.end !== null && range.end < range.start) return;
		const key = canonicalPath(path, cwd);
		if (spills.has(key)) {
			evict(key, { targetId, range, timestamp }, "spill");
			return;
		}
		const kept: ActiveRead[] = [];
		for (const prev of active.get(key) ?? []) {
			if (coversRange(range, prev.range)) evict(key, prev, "reread");
			else kept.push(prev);
		}
		kept.push({ targetId, range, timestamp });
		active.set(key, kept);
	};

	for (const entry of entries) {
		const source = entry?.sourceEntry;
		if (!source || source.type === "compaction" || blocked.has(source.id)) continue;
		for (const msg of msgsOf(entry)) {
			if (msg.role !== "toolResult") continue;

			for (const nested of msg.nestedCalls?.calls ?? []) {
				if (nested?.status && nested.status !== "ok") continue;
				const c = calls.get(nested.id);
				if (c?.path && (c.name === "edit" || c.name === "write")) evictPath(c.path, "modified");
			}

			if (msg.isError === true) continue;
			const c = calls.get(msg.toolCallId);
			const name = c?.name ?? msg.toolName;
			if (name === "bash" && c?.blkOps?.length) {
				for (const op of c.blkOps) {
					if (op.kind === "edit" || op.kind === "write") evictPath(op.path, "modified");
					else if (op.kind === "read") rememberRead(op.path, blkReadRange(msg, op.offset), source.id, msg.timestamp);
				}
				continue;
			}
			if (!c?.path) continue;

			if (name === "edit" || name === "write") {
				evictPath(c.path, "modified");
			} else if (name === "read") {
				rememberRead(c.path, readRange(msg, c.offset), source.id, msg.timestamp);
			}
		}
	}

	// Remaining active reads: detect external disk changes by simple mtime check.
	for (const [key, list] of active) {
		for (const read of list) {
			const ts = typeof read.timestamp === "number" ? read.timestamp : undefined;
			if (ts === undefined) continue;
			try {
				if (statSync(key).mtimeMs > ts) evict(key, read, "modifiedOnDisk");
			} catch (err: unknown) {
				// Only a missing file proves the read no longer reflects disk (ignore EACCES etc.).
				if (isEnoent(err)) evict(key, read, "modifiedOnDisk");
			}
		}
	}

	return edits;
}
