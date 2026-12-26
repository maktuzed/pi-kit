/**
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * compaction-plus — context hygiene for Pi in two hooks:
 * 1. Handoff compaction (`session_before_compact`): runs Pi's own `compact()`
 *    with handoff instructions and `thinkingLevel: "low"`, wrapping the result
 *    in brief successor framing. Pi keeps its serialization, file lists,
 *    split-turn handling, transient-error retries and length-stop safety.
 * 2. Context hygiene (`turn_end`): pure, stateless `context_edit` planners that
 *    (a) replace superseded or outdated `read` results with a short notice and
 *    (b) prune old tool outputs outside the protected recent window.
 *
 * Pi owns the scheduler (threshold, cut point, keepRecentTokens). Never cancels
 * compaction and never calls ctx.abort(): on failure stock Pi takes over.
 */

import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import {
	compact,
	estimateTokens,
	type ContextEditEntryDraft,
	type ExtensionAPI,
} from "@earendil-works/pi-coding-agent";

const HANDOFF_TIMEOUT_MS = 300_000;

// Pre-compaction / live output pruning thresholds (from tool-output-prune).
const PROTECT_TOKENS = 40_000;
const MIN_SAVING_TOKENS = 20_000;
const MIN_RESULT_TOKENS = 50;
const MAX_EDITS = 120;
const MAX_CAPTURED_INPUTS = 2048;

const HANDOFF_FRAMING =
	"Context replaced. Below is your own working memory from a prior instance; first-person pronouns refer to it. Re-check Next Steps against the latest user message. Do not write another handoff unless asked; rely on previous work.";

const HANDOFF_FORMAT = `Format override — ignore any section layout above and output ONLY a handoff document for another instance of yourself. No preamble, no first person ("I", "me", "my"); address the successor imperatively. It must allow seamless continuation without this conversation: exact file paths, symbol names, commands, test results, observed errors and decisions, never file contents or line-numbered listings. Never mention writing a handoff or summary as progress or next steps. Keep it concise (aim under 2500 words) so it finishes well within the token budget. Use this EXACT structure:

## Goal
[User's goal; multiple items if several]

## Constraints & Preferences
- [Constraints, conventions, or "None."]

## Progress
### Done
- [x] [Completed work with paths/results]
### In Progress
- [ ] [Current state]
### Pending
- [ ] [Remaining work]

## Key Decisions
- **[Decision]**: [Reason]

## Critical Context
[Exact paths, symbols, commands, errors, data shapes needed to continue]

## Next Steps
1. [Concrete next action]`;

const READ_TRUNCATED_NOTICE =
	/\n\n\[Showing lines (\d+)-(\d+) of \d+(?: \([^)]*\))?\. Use offset=\d+ to continue\.\]\s*$/;
const READ_FIRST_LINE_NOTICE =
	/^\[Line \d+ is [^\n]*exceeds [^\n]*\]\s*$/;
const READ_MORE_LINES_NOTICE =
	/\n\n\[(\d+) more lines in file\. Use offset=(\d+) to continue\.\]\s*$/;

// Outputs already replaced by prune, stale-read eviction or legacy spill rescue.
const REPLACED_OUTPUT_NOTICE =
	/^(?:\[Output truncated - \d+ tokens\]|\[Output too large \(\d+ tokens\); full result text saved to [^\n]+\. Read that file if needed\.\]|\[Stale read of [^\n]+ omitted: [^\n]+\])\s*$/;

type CallInfo = { name?: string; arguments?: any };
type Range = { start: number; end: number | null };
type ActiveRead = { targetId: string; key: string; range: Range; timestamp: unknown };
type StaleReason = "modified" | "reread" | "modifiedOnDisk";
type Candidate = { targetId: string; saved: number; notice: string };

// ============================================================================
// Shared helpers
// ============================================================================

function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.filter((b: any) => b?.type === "text" && typeof b.text === "string")
		.map((b: any) => b.text)
		.join("\n");
}

function toolPath(args: unknown): string | undefined {
	if (!args || typeof args !== "object") return undefined;
	const path = (args as { path?: unknown }).path;
	return typeof path === "string" && path.trim() ? path : undefined;
}

function isProtectedPath(path: string): boolean {
	const normalized = path.replace(/\\/g, "/");
	return /(?:^|\/)SKILL\.md$/i.test(normalized) || /(?:^|\/)skills\//i.test(normalized);
}

function collectToolCallsInto(calls: Map<string, CallInfo>, entries: readonly any[], overwrite: boolean): void {
	for (const entry of entries) {
		const messages = Array.isArray(entry?.messages)
			? entry.messages
			: entry?.type === "message" && entry.message
				? [entry.message]
				: [];
		for (const msg of messages) {
			if (msg?.role !== "assistant" || !Array.isArray(msg.content)) continue;
			for (const block of msg.content) {
				if (block?.type === "toolCall" && typeof block.id === "string") {
					if (!overwrite && calls.has(block.id)) continue;
					calls.set(block.id, { name: block.name, arguments: block.arguments });
				}
			}
		}
	}
}

// Effective tool input captured at execution time wins over branch arguments
// (tool_call hooks may mutate input); recorded branch calls win over projected
// messages (context_edit replacements may contain synthetic toolCall blocks).
function resolveArgs(
	captured: ReadonlyMap<string, CallInfo>,
	calls: ReadonlyMap<string, CallInfo>,
	id: string | undefined,
	fallback?: unknown,
): any {
	if (id && captured.has(id)) return captured.get(id)?.arguments;
	if (id && calls.has(id)) return calls.get(id)?.arguments;
	return fallback;
}

function resolveName(
	captured: ReadonlyMap<string, CallInfo>,
	calls: ReadonlyMap<string, CallInfo>,
	id: string | undefined,
	fallback?: string,
): string | undefined {
	if (id && captured.has(id)) return captured.get(id)?.name ?? fallback;
	if (id && calls.has(id)) return calls.get(id)?.name ?? fallback;
	return fallback;
}

function canonicalPath(rawPath: string, cwd: string): string {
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

function staleNotice(reason: StaleReason, displayPath: string): string {
	if (reason === "reread") {
		return `[Stale read of ${displayPath} omitted: file was read again later; use the newer read]`;
	}
	if (reason === "modified") {
		return `[Stale read of ${displayPath} omitted: file was modified later; re-read before editing]`;
	}
	return `[Stale read of ${displayPath} omitted: file changed on disk later; re-read before editing]`;
}

// ============================================================================
// Handoff (delegates summarization engine to Pi's compact())
// ============================================================================

function omitReadContents(messages: readonly any[]): any[] {
	return messages.map((msg) =>
		msg?.role === "toolResult" && msg.toolName === "read" && msg.isError !== true
			? { ...msg, content: [{ type: "text", text: "[read output omitted: file contents may change]" }] }
			: msg,
	);
}

function timeoutSignal(signal: AbortSignal, ms: number) {
	const controller = new AbortController();
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		controller.abort();
	}, ms);
	return {
		signal: AbortSignal.any([signal, controller.signal]),
		timedOut: () => timedOut,
		clear: () => clearTimeout(timer),
	};
}

function retryPolicy(pi: ExtensionAPI): any {
	try {
		const retry = (pi as any).getSettings?.()?.retry;
		return retry && typeof retry === "object" ? retry : undefined;
	} catch {
		return undefined;
	}
}

// ============================================================================
// Stale-read eviction (pure and stateless)
// ============================================================================

function readRange(msg: any, args: any): Range {
	const start =
		typeof args?.offset === "number" && Number.isInteger(args.offset) && args.offset > 0
			? args.offset
			: 1;
	const empty: Range = { start, end: start - 1 };
	const text = textOf(msg.content).trim();
	if (!text || REPLACED_OUTPUT_NOTICE.test(text)) return empty;

	const truncation = msg.details?.truncation;
	if (truncation && typeof truncation === "object") {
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

function coversRange(next: Range, previous: Range): boolean {
	if (next.start > previous.start) return false;
	if (next.end === null) return true;
	if (previous.end === null) return false;
	return next.end >= previous.end;
}

function planStaleReads(
	entries: readonly any[],
	cwd: string,
	editedTargets: ReadonlySet<string> = new Set(),
	knownCalls: ReadonlyMap<string, CallInfo> = new Map(),
	captured: ReadonlyMap<string, CallInfo> = new Map(),
): ContextEditEntryDraft[] {
	const calls = new Map<string, CallInfo>(knownCalls);
	collectToolCallsInto(calls, entries, false);
	const active = new Map<string, ActiveRead[]>();
	const edits: ContextEditEntryDraft[] = [];
	const seen = new Set<string>();

	const evict = (read: ActiveRead, reason: StaleReason): void => {
		if (seen.has(read.targetId)) return;
		seen.add(read.targetId);
		edits.push({
			type: "context_edit",
			targetId: read.targetId,
			replacement: { content: [{ type: "text", text: staleNotice(reason, read.key) }] },
		});
	};
	const evictKey = (key: string, reason: StaleReason): void => {
		for (const read of active.get(key) ?? []) evict(read, reason);
		active.delete(key);
	};

	for (const entry of entries) {
		const source = entry?.sourceEntry;
		if (!source || source.type === "compaction" || editedTargets.has(source.id)) continue;
		const messages: any[] = Array.isArray(entry.messages) ? entry.messages : [];
		for (const msg of messages) {
			if (msg?.role !== "toolResult") continue;

			// Nested edits/writes recorded on the result (from codemode / ctx.executeTool).
			const handledNested = new Set<string>();
			for (const nested of Array.isArray(msg.nestedCalls?.calls) ? msg.nestedCalls.calls : []) {
				if (nested?.status && nested.status !== "ok") continue;
				const nestedName =
					nested?.id && captured.has(nested.id)
						? captured.get(nested.id)?.name ?? nested?.name
						: nested?.name;
				if (nestedName !== "edit" && nestedName !== "write") continue;
				if (typeof nested?.id === "string") {
					if (handledNested.has(nested.id)) continue;
					handledNested.add(nested.id);
				}
				const path = toolPath(resolveArgs(captured, calls, nested?.id, nested?.arguments));
				if (path) evictKey(canonicalPath(path, cwd), "modified");
			}

			if (msg.isError === true) continue;
			const id = typeof msg.toolCallId === "string" ? msg.toolCallId : undefined;
			const name = resolveName(captured, calls, id, msg.toolName);
			const args = resolveArgs(captured, calls, id);
			const path = toolPath(args);

			if (name === "edit" || name === "write") {
				if (path) evictKey(canonicalPath(path, cwd), "modified");
			} else if (name === "read" && path) {
				const range = readRange(msg, args);
				if (range.end !== null && range.end < range.start) continue;
				const key = canonicalPath(path, cwd);
				const kept: ActiveRead[] = [];
				for (const prev of active.get(key) ?? []) {
					if (coversRange(range, prev.range)) evict(prev, "reread");
					else kept.push(prev);
				}
				kept.push({ targetId: source.id, key, range, timestamp: msg.timestamp });
				active.set(key, kept);
			}
		}
	}

	// Remaining active reads: detect external disk changes by simple mtime check.
	for (const list of active.values()) {
		for (const read of list) {
			const ts = typeof read.timestamp === "number" ? read.timestamp : undefined;
			if (ts === undefined) continue;
			try {
				if (statSync(read.key).mtimeMs > ts) evict(read, "modifiedOnDisk");
			} catch (err: any) {
				// Only a missing file proves the read no longer reflects disk (ignore EACCES etc.).
				if (err?.code === "ENOENT") evict(read, "modifiedOnDisk");
			}
		}
	}

	return edits;
}

// ============================================================================
// Output pruning (from tool-output-prune, pure)
// ============================================================================

function isProtectedToolResult(
	msg: any,
	call: CallInfo | undefined,
	text: string,
	calls: ReadonlyMap<string, CallInfo>,
	captured: ReadonlyMap<string, CallInfo>,
): boolean {
	if (msg?.toolName === "skill" || call?.name === "skill") return true;
	if (toolPath(call?.arguments) && isProtectedPath(toolPath(call?.arguments)!)) return true;
	const nestedCalls = Array.isArray(msg?.nestedCalls?.calls) ? msg.nestedCalls.calls : [];
	for (const nested of nestedCalls) {
		const name =
			nested?.id && captured.has(nested.id)
				? captured.get(nested.id)?.name ?? nested?.name
				: nested?.name;
		if (name === "skill" || nested?.name === "skill") return true;
		const path = toolPath(resolveArgs(captured, calls, nested?.id, nested?.arguments));
		if (path && isProtectedPath(path)) return true;
	}
	return text.includes("<skill ") && text.includes("</skill>");
}

function planPrune(
	entries: readonly any[],
	editedTargets: ReadonlySet<string> = new Set(),
	knownCalls: ReadonlyMap<string, CallInfo> = new Map(),
	captured: ReadonlyMap<string, CallInfo> = new Map(),
): { edits: ContextEditEntryDraft[]; savedTokens: number } {
	const calls = new Map<string, CallInfo>(knownCalls);
	collectToolCallsInto(calls, entries, false);

	let protectedTokens = 0;
	const candidates: Candidate[] = [];
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		const source = entry?.sourceEntry;
		if (!source || source.type === "compaction" || editedTargets.has(source.id)) continue;
		const messages: any[] = Array.isArray(entry.messages) ? entry.messages : [];
		for (let j = messages.length - 1; j >= 0; j--) {
			const msg = messages[j];
			if (msg?.role !== "toolResult") continue;
			const tokens = estimateTokens(msg);
			if (tokens <= 0) continue;
			if (protectedTokens < PROTECT_TOKENS) {
				protectedTokens += tokens;
				continue;
			}
			if (tokens < MIN_RESULT_TOKENS) continue;
			const text = textOf(msg.content);
			if (!text || REPLACED_OUTPUT_NOTICE.test(text.trim())) continue;
			const id = typeof msg.toolCallId === "string" ? msg.toolCallId : undefined;
			const call = id ? { name: resolveName(captured, calls, id), arguments: resolveArgs(captured, calls, id) } : undefined;
			if (isProtectedToolResult(msg, call, text, calls, captured)) continue;
			const notice = `[Output truncated - ${tokens} tokens]`;
			const saved = tokens - Math.ceil(notice.length / 4);
			if (saved > 0) candidates.push({ targetId: source.id, saved, notice });
		}
	}
	if (candidates.length === 0) return { edits: [], savedTokens: 0 };

	candidates.sort((a, b) => b.saved - a.saved);
	const edits: ContextEditEntryDraft[] = [];
	const seen = new Set<string>();
	let savedTokens = 0;
	for (const candidate of candidates.slice(0, MAX_EDITS)) {
		if (seen.has(candidate.targetId)) continue;
		seen.add(candidate.targetId);
		edits.push({
			type: "context_edit",
			targetId: candidate.targetId,
			replacement: { content: [{ type: "text", text: candidate.notice }] },
		});
		savedTokens += candidate.saved;
	}
	return savedTokens < MIN_SAVING_TOKENS ? { edits: [], savedTokens: 0 } : { edits, savedTokens };
}

// ============================================================================
// Extension entry point — stateless except one small LRU of effective inputs
// ============================================================================

export default function compactionPlus(pi: ExtensionAPI): void {
	// Effective `input` at execution time (top-level and nested). Needed because
	// Pi omits nested arguments past size limits and tool_call hooks can mutate
	// input. One bounded map, no parent/root bookkeeping.
	const capturedInputs = new Map<string, CallInfo>();

	pi.on("tool_result", async (event) => {
		try {
			if (typeof event.toolCallId !== "string") return;
			const name = event.toolName;
			if (name !== "read" && name !== "edit" && name !== "write" && name !== "skill") return;
			const input = event.input && typeof event.input === "object" ? event.input : {};
			const args = name === "read" ? { ...input } : { path: (input as any).path };
			capturedInputs.delete(event.toolCallId);
			capturedInputs.set(event.toolCallId, { name, arguments: args });
			if (capturedInputs.size > MAX_CAPTURED_INPUTS) {
				const oldest = capturedInputs.keys().next().value;
				if (oldest !== undefined) capturedInputs.delete(oldest);
			}
		} catch {
			// Capture is best-effort.
		}
	});

	pi.on("session_before_compact", async (event, ctx) => {
		const model = ctx.model;
		if (!model) return;
		const deadline = timeoutSignal(event.signal, HANDOFF_TIMEOUT_MS);
		try {
			const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
			if (!auth.ok || deadline.signal.aborted) return;
			const prep = {
				...event.preparation,
				messagesToSummarize: omitReadContents(event.preparation.messagesToSummarize),
			};
			const customInstructions = [event.customInstructions, HANDOFF_FORMAT]
				.filter(Boolean)
				.join("\n\n");
			const streamFn = (m: any, c: any, o: any) => ctx.modelRegistry.streamSimple(m, c, o);

			for (let attempt = 0; attempt < 2; attempt++) {
				try {
					const result = await compact(
						prep,
						model,
						auth.apiKey,
						auth.headers,
						customInstructions,
						deadline.signal,
						"low",
						streamFn,
						undefined,
						retryPolicy(pi),
						undefined,
						typeof ctx.sessionManager.getSessionId === "function" ? ctx.sessionManager.getSessionId() : undefined,
					);
					if (event.signal.aborted) return;
					return {
						compaction: {
							...result,
							summary: `${HANDOFF_FRAMING}\n\n${result.summary}`,
							details: { ...result.details, method: "handoff" },
						},
					};
				} catch (err) {
					const message = err instanceof Error ? err.message : String(err);
					const capped = message.includes("generation hit the token cap");
					if (capped && attempt === 0 && !deadline.signal.aborted) continue;
					throw err;
				}
			}
		} catch (err) {
			if (event.signal.aborted) return;
			if (event.reason === "manual") {
				const message = deadline.timedOut()
					? `таймаут ${HANDOFF_TIMEOUT_MS / 1000} с`
					: err instanceof Error ? err.message : String(err);
				ctx.ui.notify(`compaction-plus: handoff failed (${message}); используется штатная компакция Pi`, "warning");
			}
			// Stock Pi compaction runs as fallback. Never cancel or abort.
		} finally {
			deadline.clear();
		}
	});

	pi.on("turn_end", async (event, ctx) => {
		try {
			if (event.outcome !== "completed") return;
			const branch =
				typeof ctx.sessionManager.getBranch === "function" ? ctx.sessionManager.getBranch() : [];
			const editedTargets = new Set<string>();
			for (const entry of branch) {
				if (entry?.type === "context_edit" && typeof entry.targetId === "string") {
					editedTargets.add(entry.targetId);
				}
			}
			const knownCalls = new Map<string, CallInfo>();
			collectToolCallsInto(knownCalls, branch, true);

			const projection = ctx.sessionManager.buildSessionProjection();
			const entries = Array.isArray(projection.entries) ? projection.entries : [];
			const existing = Array.isArray(event.entries) ? event.entries : [];
			const taken = new Set(
				existing
					.filter((entry: any) => entry?.type === "context_edit")
					.map((entry: any) => entry.targetId),
			);

			const stale = planStaleReads(entries, ctx.cwd, editedTargets, knownCalls, capturedInputs).filter(
				(edit) => !taken.has(edit.targetId),
			);
			const staleTargets = new Set(stale.map((edit) => edit.targetId));
			const pruned = planPrune(
				entries,
				new Set([...editedTargets, ...staleTargets]),
				knownCalls,
				capturedInputs,
			).edits.filter((edit) => !taken.has(edit.targetId));

			if (stale.length === 0 && pruned.length === 0) return;
			return { entries: [...existing, ...stale, ...pruned] };
		} catch {
			// Never interfere with a turn because context hygiene failed.
		}
	});
}

export { HANDOFF_TIMEOUT_MS, coversRange, planPrune, planStaleReads, readRange, timeoutSignal };
