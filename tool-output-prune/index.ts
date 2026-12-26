/**
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * tool-output-prune — optional Pi extension: replaces old tool outputs with a
 * short notice via context_edit. Keeps the most recent PROTECT_TOKENS of tool
 * results, skips tiny results, skill output, and already-pruned results.
 *
 * Runs on every completed turn, including the turn before compaction, so it acts
 * as omp-style pre-compaction pruning. Independent from compaction-plus: enable
 * by installing this extension, disable by removing it.
 */

import { estimateTokens, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

const PROTECT_TOKENS = 40_000;
const MIN_SAVING_TOKENS = 20_000;
const MIN_RESULT_TOKENS = 50;
const MAX_EDITS = 120;
// Outputs already replaced by prune, stale-read eviction, or spill rescue
// carry no original content and must keep their notice/path.
const REPLACED_OUTPUT_NOTICE =
	/^(?:\[Output truncated - \d+ tokens\]|\[Output too large \(\d+ tokens\); full result text saved to [^\n]+\. Read that file if needed\.\]|\[Stale read of [^\n]+ omitted: [^\n]+\])\s*$/;

type ToolCallRef = { name?: string; arguments?: any };
type CapturedNestedCall = ToolCallRef & { rootId?: string };
type Candidate = { targetId: string; saved: number; notice: string };

function resolveNestedRoot(id: string, parents: ReadonlyMap<string, string>): string {
	let current = id;
	const seen = new Set<string>();
	while (parents.has(current) && !seen.has(current) && seen.size < 1024) {
		seen.add(current);
		const parent = parents.get(current);
		if (typeof parent !== "string" || !parent) break;
		current = parent;
	}
	return current;
}

function groupCapturedNestedCalls(
	calls: ReadonlyMap<string, CapturedNestedCall>,
	parents: ReadonlyMap<string, string>,
): Map<string, CapturedNestedCall[]> {
	const groups = new Map<string, CapturedNestedCall[]>();
	for (const [id, call] of calls) {
		// Prefer the root recorded at call time so bounded parent-link eviction
		// cannot reattach an older nested call to the wrong result.
		const rootId = resolveNestedRoot(call.rootId ?? id, parents);
		const group = groups.get(rootId) ?? [];
		group.push(call);
		groups.set(rootId, group);
	}
	return groups;
}

function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	const parts: string[] = [];
	for (const block of content) {
		if (!block || typeof block !== "object") continue;
		const item = block as { type?: unknown; text?: unknown };
		if (item.type === "text" && typeof item.text === "string") parts.push(item.text);
	}
	return parts.join("\n");
}

function isProtectedPath(path: string): boolean {
	const normalized = path.replace(/\\/g, "/");
	return /(?:^|\/)SKILL\.md$/i.test(normalized) || /(?:^|\/)skills\//i.test(normalized);
}

function isProtectedToolResult(
	msg: any,
	call: ToolCallRef | undefined,
	text: string,
	toolCalls: ReadonlyMap<string, ToolCallRef>,
	capturedByRoot: ReadonlyMap<string, readonly ToolCallRef[]> = new Map(),
): boolean {
	if (msg?.toolName === "skill" || call?.name === "skill") return true;
	const protectedPath = (args: unknown): boolean => {
		if (!args || typeof args !== "object") return false;
		const path = (args as { path?: unknown }).path;
		return typeof path === "string" && isProtectedPath(path);
	};
	if (protectedPath(call?.arguments)) return true;
	const nestedCalls = Array.isArray(msg?.nestedCalls?.calls) ? msg.nestedCalls.calls : [];
	for (const nested of nestedCalls) {
		const recordedCall = typeof nested?.id === "string" ? toolCalls.get(nested.id) : undefined;
		if (nested?.name === "skill" || recordedCall?.name === "skill") return true;
		if (protectedPath(recordedCall?.arguments ?? nested?.arguments)) return true;
	}
	if (typeof msg?.toolCallId === "string") {
		for (const captured of capturedByRoot.get(msg.toolCallId) ?? []) {
			if (captured?.name === "skill" || protectedPath(captured?.arguments)) return true;
		}
	}
	return text.includes("<skill ") && text.includes("</skill>");
}

function collectToolCallsInto(calls: Map<string, ToolCallRef>, entries: readonly any[], overwrite = true): void {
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

function planPrune(
	entries: readonly any[],
	editedTargets: ReadonlySet<string> = new Set(),
	knownCalls: ReadonlyMap<string, ToolCallRef> = new Map(),
	capturedByRoot: ReadonlyMap<string, readonly ToolCallRef[]> = new Map(),
): { edits: any[]; savedTokens: number } {
	const toolCalls = new Map<string, ToolCallRef>(knownCalls);
	// Projected entries may hold synthetic tool calls from context_edit; keep
	// recorded/raw calls and actual tool input captures authoritative.
	collectToolCallsInto(toolCalls, entries, false);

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
			if (!text) continue;
			if (REPLACED_OUTPUT_NOTICE.test(text.trim())) continue;
			const call = typeof msg.toolCallId === "string" ? toolCalls.get(msg.toolCallId) : undefined;
			if (isProtectedToolResult(msg, call, text, toolCalls, capturedByRoot)) continue;
			const notice = `[Output truncated - ${tokens} tokens]`;
			const saved = tokens - Math.ceil(notice.length / 4);
			if (saved > 0) candidates.push({ targetId: source.id, saved, notice });
		}
	}
	if (candidates.length === 0) return { edits: [], savedTokens: 0 };

	candidates.sort((a, b) => b.saved - a.saved);
	const edits: any[] = [];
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

export default function toolOutputPrune(pi: ExtensionAPI): void {
	const capturedNestedCalls = new Map<string, CapturedNestedCall>();
	// Actual non-protected paths for nested file calls, kept separately so a
	// hook mutating a protected path to an ordinary one cancels protection
	// without ordinary nested reads evicting protected evidence from the map above.
	const capturedNestedUnprotected = new Map<string, ToolCallRef>();
	const capturedNestedParents = new Map<string, string>();
	// Nested call ids are <parent>/<n>; remember the root model call id while
	// the call runs, before bounded parent-link history can evict its ancestry.
	const capturedNestedRoots = new Map<string, string>();
	// tool_call handlers can mutate tool input before execution. Keep the
	// effective top-level path from tool_result for protection decisions.
	const capturedToolCalls = new Map<string, ToolCallRef>();
	pi.on("tool_execution_start", async (event) => {
		try {
			if (!event?.parentToolCallId || typeof event.toolCallId !== "string") return;
			if (!capturedNestedRoots.has(event.toolCallId) && capturedNestedRoots.size >= 8192) {
				const oldestRoot = capturedNestedRoots.keys().next().value;
				if (oldestRoot !== undefined) capturedNestedRoots.delete(oldestRoot);
			}
			const rootId = capturedNestedRoots.get(event.parentToolCallId) ?? event.parentToolCallId;
			capturedNestedRoots.set(event.toolCallId, rootId);
		} catch {
			// Root tracking is best-effort and never affects tool execution.
		}
	});
	// Pi omits nested-call arguments above its metadata size limits. Capture
	// nested skill/read paths through tool_result so protected outputs remain
	// recognizable when the persisted record only has argumentsBytes.
	pi.on("tool_result", async (event) => {
		try {
			if (typeof event.toolCallId !== "string") return;
			if (!event.parentToolCallId) {
				const name = event.toolName;
				const input: any = event.input;
				const path = input && typeof input === "object" && typeof input.path === "string" ? input.path : undefined;
				if ((name === "read" || name === "edit" || name === "write") && path !== undefined && path.trim()) {
					if (!capturedToolCalls.has(event.toolCallId) && capturedToolCalls.size >= 4096) {
						const oldest = capturedToolCalls.keys().next().value;
						if (oldest !== undefined) capturedToolCalls.delete(oldest);
					}
					capturedToolCalls.set(event.toolCallId, { name, arguments: { path } });
				}
				return;
			}
			if (!capturedNestedParents.has(event.toolCallId) && capturedNestedParents.size >= 4096) {
				const oldestParent = capturedNestedParents.keys().next().value;
				if (oldestParent !== undefined) capturedNestedParents.delete(oldestParent);
			}
			capturedNestedParents.set(event.toolCallId, event.parentToolCallId);
			const name = event.toolName;
			if (name !== "skill" && name !== "read" && name !== "edit" && name !== "write") return;
			const input: any = event.input;
			const path = input && typeof input === "object" && typeof input.path === "string" ? input.path : undefined;
			if (name !== "skill" && (path === undefined || !isProtectedPath(path))) {
				if (!capturedNestedUnprotected.has(event.toolCallId) && capturedNestedUnprotected.size >= 4096) {
					const oldest = capturedNestedUnprotected.keys().next().value;
					if (oldest !== undefined) capturedNestedUnprotected.delete(oldest);
				}
				capturedNestedUnprotected.set(event.toolCallId, {
					name,
					arguments: path === undefined ? {} : { path },
				});
				return;
			}
			if (!capturedNestedCalls.has(event.toolCallId) && capturedNestedCalls.size >= 512) {
				const oldest = capturedNestedCalls.keys().next().value;
				if (oldest !== undefined) capturedNestedCalls.delete(oldest);
			}
			const rootId = capturedNestedRoots.get(event.toolCallId);
			capturedNestedCalls.set(event.toolCallId, {
				name,
				arguments: path === undefined ? undefined : { path },
				...(rootId !== undefined ? { rootId } : {}),
			});
		} catch {
			// Metadata capture is best-effort and never affects tool output.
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
			const knownCalls = new Map<string, ToolCallRef>();
			collectToolCallsInto(knownCalls, branch);
			for (const [id, call] of capturedToolCalls) knownCalls.set(id, call);
			const capturedByRoot = groupCapturedNestedCalls(capturedNestedCalls, capturedNestedParents);
			for (const [id, call] of capturedNestedCalls) {
				if (!knownCalls.has(id)) knownCalls.set(id, call);
			}
			for (const [id, call] of capturedNestedUnprotected) {
				if (!knownCalls.has(id)) knownCalls.set(id, call);
			}

			const projection = ctx.sessionManager.buildSessionProjection();
			const entries = Array.isArray(projection.entries) ? projection.entries : [];
			const existing = Array.isArray(event.entries) ? event.entries : [];
			const taken = new Set(
				existing
					.filter((entry: any) => entry?.type === "context_edit")
					.map((entry: any) => entry.targetId),
			);
			// Treat targets already drafted by another turn_end handler as edited:
			// they must not count toward the protected window or the minimum net saving.
			const alreadyEdited = new Set([...editedTargets, ...taken]);
			const edits = planPrune(entries, alreadyEdited, knownCalls, capturedByRoot).edits.filter(
				(edit: any) => !taken.has(edit.targetId),
			);
			if (edits.length === 0) return;
			return { entries: [...existing, ...edits] };
		} catch {
			// Never interfere with a turn because pruning failed.
		}
	});
}

export { planPrune };
