/**
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * compaction-plus — context hygiene for Pi:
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

// Output pruning thresholds.
const PROTECT_TOKENS = 40_000;
const MIN_SAVING_TOKENS = 20_000;
const MIN_RESULT_TOKENS = 50;
const MAX_EDITS = 120;
const MAX_CAPTURED_INPUTS = 2048;

const HANDOFF_FRAMING =
	"Context replaced. Below is your own working memory from a prior instance; first-person pronouns refer to it. Re-check Next Steps against the latest user message. Do not write another handoff unless asked; rely on previous work.";

const HANDOFF_FORMAT = `Format override — ignore any section layout above and output ONLY a handoff document for another instance of yourself. No preamble, no first person ("I", "me", "my"); address the successor imperatively. It must allow seamless continuation without this conversation: exact file paths, symbol names, commands, test results, observed errors and decisions. No full file listings or line-numbered dumps, but preserve exact signatures, interfaces, constants and short critical snippets (up to 10 lines) needed to edit without re-reading. Never mention writing a handoff or summary as progress or next steps. Keep it concise (aim under 2500 words) so it finishes well within the token budget. Use this EXACT structure:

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

## Failed Attempts
- [Only approaches, commands or edits that did NOT work and their exact error or failure reason; or "None so far."]

## Verified State
- [Commands/tests actually run with observed pass/fail results; what is currently broken or unverified]

## Key Decisions
- **[Decision]**: [Reason]

## Critical Context
[Exact paths, symbols, signatures, short critical snippets, commands, errors, data shapes needed to continue]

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
	/^(?:\[Output truncated - \d+ tokens|\[Output too large \(\d+ tokens\); full result text saved to [^\n]+\. Read that file if needed\.\]|\[Stale read of [^\n]+ omitted: [^\n]+\])/;

type CallSite = { name?: string; path?: string; offset?: number; command?: string };
type Range = { start: number; end: number | null };
type ActiveRead = { targetId: string; range: Range; timestamp: unknown };
type StaleReason = "modified" | "reread" | "modifiedOnDisk" | "spill";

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

function msgsOf(entry: any): any[] {
	if (Array.isArray(entry?.messages)) return entry.messages;
	if (entry?.message) return [entry.message];
	return entry?.role ? [entry] : [];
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

function note(targetId: string, text: string): ContextEditEntryDraft {
	return { type: "context_edit", targetId, replacement: { content: [{ type: "text", text }] } };
}

function callSite(name: string | undefined, args: any): CallSite {
	const command =
		name === "bash" && typeof args?.command === "string"
			? args.command.replace(/\s+/g, " ").trim().slice(0, 100)
			: undefined;
	return {
		name,
		path: toolPath(args),
		offset: typeof args?.offset === "number" ? args.offset : undefined,
		command: command || undefined,
	};
}

/**
 * Precompute one effective toolCallId -> { name, path, offset, command } map so
 * planners do a single Map.get(id) with no fallback resolution inside loops.
 * Precedence (lowest to highest): branch toolCall args, recorded nested arguments,
 * execution-time captured input (handles omitted nested args and tool_call mutation).
 */
function buildCallIndex(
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
	if (reason === "spill") {
		return `[Read of bash spill log ${displayPath} omitted: re-read that path if needed]`;
	}
	return `[Stale read of ${displayPath} omitted: file changed on disk later; re-read before editing]`;
}

// ============================================================================
// Handoff (delegates summarization engine to Pi's compact())
// ============================================================================

function cleanForHandoff(messages: readonly any[]): any[] {
	const badArgs = (b: any) => b?.type === "toolCall" && (!b.arguments || typeof b.arguments !== "object");
	return messages.map((msg) =>
		msg?.role === "assistant" && Array.isArray(msg.content) && msg.content.some(badArgs)
			? { ...msg, content: msg.content.map((b: any) => (badArgs(b) ? { ...b, arguments: {} } : b)) }
			: msg,
	);
}

function retryPolicy(pi: ExtensionAPI): any {
	try {
		return (pi as any).getSettings?.()?.retry;
	} catch {
		return undefined;
	}
}

// ============================================================================
// Stale-read eviction (pure and stateless)
// ============================================================================

function readRange(msg: any, offset?: number): Range {
	const start = typeof offset === "number" && Number.isInteger(offset) && offset > 0 ? offset : 1;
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
			if (msg?.role !== "toolResult") continue;
			for (const m of textOf(msg.content).matchAll(/Full output: ([^\s\]]+)/g)) {
				spills.add(canonicalPath(m[1], cwd));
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

	for (const entry of entries) {
		const source = entry?.sourceEntry;
		if (!source || source.type === "compaction" || blocked.has(source.id)) continue;
		for (const msg of msgsOf(entry)) {
			if (msg?.role !== "toolResult") continue;

			for (const nested of Array.isArray(msg.nestedCalls?.calls) ? msg.nestedCalls.calls : []) {
				if (nested?.status && nested.status !== "ok") continue;
				const c = calls.get(nested.id);
				if (c?.path && (c.name === "edit" || c.name === "write")) evictPath(c.path, "modified");
			}

			if (msg.isError === true) continue;
			const c = calls.get(msg.toolCallId);
			const name = c?.name ?? msg.toolName;
			if (!c?.path) continue;

			if (name === "edit" || name === "write") {
				evictPath(c.path, "modified");
			} else if (name === "read") {
				const range = readRange(msg, c.offset);
				if (range.end !== null && range.end < range.start) continue;
				const key = canonicalPath(c.path, cwd);
				if (spills.has(key)) {
					evict(key, { targetId: source.id, range, timestamp: msg.timestamp }, "spill");
					continue;
				}
				const kept: ActiveRead[] = [];
				for (const prev of active.get(key) ?? []) {
					if (coversRange(range, prev.range)) evict(key, prev, "reread");
					else kept.push(prev);
				}
				kept.push({ targetId: source.id, range, timestamp: msg.timestamp });
				active.set(key, kept);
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
			} catch (err: any) {
				// Only a missing file proves the read no longer reflects disk (ignore EACCES etc.).
				if (err?.code === "ENOENT") evict(key, read, "modifiedOnDisk");
			}
		}
	}

	return edits;
}

// ============================================================================
// Output pruning (pure)
// ============================================================================

function isProtected(msg: any, text: string, calls: ReadonlyMap<string, CallSite>): boolean {
	const own = calls.get(msg.toolCallId);
	if (msg.toolName === "skill" || own?.name === "skill") return true;
	if (own?.path && isProtectedPath(own.path)) return true;
	for (const nested of Array.isArray(msg?.nestedCalls?.calls) ? msg.nestedCalls.calls : []) {
		const c = calls.get(nested.id);
		if (c?.name === "skill" || (c?.path && isProtectedPath(c.path))) return true;
	}
	return text.includes("<skill ") && text.includes("</skill>");
}

const PRUNE_TAIL_CHARS = 800;

function planPrune(
	entries: readonly any[],
	calls: ReadonlyMap<string, CallSite> = new Map(),
	skip: ReadonlySet<string> = new Set(),
): { edits: ContextEditEntryDraft[]; savedTokens: number } {
	let protectedTokens = 0;
	const candidates: Array<{ targetId: string; saved: number; text: string }> = [];
	const blocked = new Set(skip);

	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		const source = entry?.sourceEntry;
		if (!source || source.type === "compaction" || blocked.has(source.id)) continue;
		const msgs = msgsOf(entry);
		for (let j = msgs.length - 1; j >= 0; j--) {
			const msg = msgs[j];
			if (msg?.role !== "toolResult") continue;
			// Leave read lifecycle to stale-read eviction; prune only noisy command outputs.
			const site = calls.get(msg.toolCallId);
			if ((site?.name ?? msg.toolName) === "read") continue;
			const tokens = estimateTokens(msg);
			if (tokens <= 0) continue;
			if (protectedTokens < PROTECT_TOKENS) {
				protectedTokens += tokens;
				continue;
			}
			if (tokens < MIN_RESULT_TOKENS) continue;
			const text = textOf(msg.content);
			if (!text || REPLACED_OUTPUT_NOTICE.test(text.trim())) continue;
			if (isProtected(msg, text, calls)) continue;
			// Pi appends exit-code status and "Full output: <path>" at the very end of
			// bash text, so keeping the tail preserves both and test-failure summaries.
			const tail = text.length > PRUNE_TAIL_CHARS ? text.slice(-PRUNE_TAIL_CHARS).trim() : text.trim();
			const cmd = site?.command;
			const header = `[Output truncated - ${tokens} tokens${cmd ? `; command: "${cmd}"` : ""}]`;
			const replacement = `${header}\n\n${tail}`;
			const saved = tokens - estimateTokens({ role: "toolResult", content: [{ type: "text", text: replacement }] });
			if (saved > 0) candidates.push({ targetId: source.id, saved, text: replacement });
		}
	}
	if (candidates.length === 0) return { edits: [], savedTokens: 0 };

	candidates.sort((a, b) => b.saved - a.saved);
	const edits: ContextEditEntryDraft[] = [];
	let savedTokens = 0;
	for (const c of candidates) {
		if (edits.length >= MAX_EDITS) break;
		if (blocked.has(c.targetId)) continue;
		blocked.add(c.targetId);
		savedTokens += c.saved;
		edits.push(note(c.targetId, c.text));
	}
	return savedTokens < MIN_SAVING_TOKENS ? { edits: [], savedTokens: 0 } : { edits, savedTokens };
}

// ============================================================================
// Extension entry point — stateless except one bounded FIFO of effective inputs
// ============================================================================

export default function compactionPlus(pi: ExtensionAPI): void {
	// Effective `input` at execution time (top-level and nested). Needed because
	// Pi omits nested arguments past size limits and tool_call hooks can mutate
	// input. One bounded map, no parent/root bookkeeping.
	const capturedInputs = new Map<string, CallSite>();

	pi.on("tool_result", (event) => {
		try {
			if (typeof event.toolCallId !== "string") return;
			const name = event.toolName;
			if (name !== "read" && name !== "edit" && name !== "write" && name !== "skill" && name !== "bash") return;
			const input = event.input && typeof event.input === "object" ? event.input : {};
			capturedInputs.delete(event.toolCallId);
			capturedInputs.set(event.toolCallId, callSite(name, input));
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
		const timeout = AbortSignal.timeout(HANDOFF_TIMEOUT_MS);
		const signal = AbortSignal.any([event.signal, timeout]);
		try {
			const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
			if (!auth.ok || signal.aborted) return;
			const prep = {
				...event.preparation,
				messagesToSummarize: cleanForHandoff(event.preparation.messagesToSummarize),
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
						signal,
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
					if (capped && attempt === 0 && !signal.aborted) continue;
					throw err;
				}
			}
		} catch (err) {
			if (event.signal.aborted) return;
			if (event.reason === "manual") {
				const message = timeout.aborted
					? `таймаут ${HANDOFF_TIMEOUT_MS / 1000} с`
					: err instanceof Error ? err.message : String(err);
				ctx.ui.notify(`compaction-plus: handoff failed (${message}); используется штатная компакция Pi`, "warning");
			}
			// Stock Pi compaction runs as fallback. Never cancel or abort.
		}
	});

	pi.on("turn_end", (event, ctx) => {
		try {
			if (event.outcome !== "completed") return;
			const branch =
				typeof ctx.sessionManager.getBranch === "function" ? ctx.sessionManager.getBranch() : [];
			const existing = Array.isArray(event.entries) ? event.entries : [];
			const skip = new Set<string>();
			for (const entry of [...branch, ...existing]) {
				if (entry?.type === "context_edit" && typeof entry.targetId === "string") skip.add(entry.targetId);
			}
			const projection = ctx.sessionManager.buildSessionProjection();
			const entries = Array.isArray(projection.entries) ? projection.entries : [];
			const calls = buildCallIndex(branch, capturedInputs);

			const stale = planStaleReads(entries, ctx.cwd, calls, skip);
			for (const edit of stale) skip.add(edit.targetId);
			const pruned = planPrune(entries, calls, skip).edits;

			if (stale.length === 0 && pruned.length === 0) return;
			return { entries: [...existing, ...stale, ...pruned] };
		} catch {
			// Never interfere with a turn because context hygiene failed.
		}
	});
}

export { buildCallIndex, coversRange, HANDOFF_TIMEOUT_MS, planPrune, planStaleReads, readRange };
