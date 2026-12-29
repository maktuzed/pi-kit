/** SPDX-License-Identifier: GPL-3.0-only */
import {
	estimateTokens,
	type ContextEditEntryDraft,
	type ProjectedSessionEntry,
} from "@earendil-works/pi-coding-agent";
import { REPLACED_OUTPUT_NOTICE, textOfContent } from "../shared/blk-command.ts";
import { pruneLimits } from "../lib/config.ts";
import {
	isProtectedPath,
	msgsOf,
	note,
	type CallSite,
	type ToolResultMessage,
} from "./context.ts";

function hasProtectedBlk(site: CallSite | undefined): boolean {
	return Array.isArray(site?.blkOps) && site.blkOps.some((op) => isProtectedPath(op.path));
}

function isProtected(msg: ToolResultMessage, text: string, calls: ReadonlyMap<string, CallSite>): boolean {
	const own = calls.get(msg.toolCallId);
	if (own?.name === "skill") return true;
	if (own?.path && isProtectedPath(own.path)) return true;
	if (hasProtectedBlk(own)) return true;
	for (const nested of msg.nestedCalls?.calls ?? []) {
		const c = calls.get(nested.id);
		if (c?.name === "skill" || (c?.path && isProtectedPath(c.path)) || hasProtectedBlk(c)) return true;
	}
	return text.includes("<skill ") && text.includes("</skill>");
}

export function planPrune(
	entries: readonly ProjectedSessionEntry[],
	calls: ReadonlyMap<string, CallSite> = new Map(),
	skip: ReadonlySet<string> = new Set(),
): { edits: ContextEditEntryDraft[]; savedTokens: number } {
	let protectedTokens = 0;
	const candidates: Array<{ targetId: string; saved: number; text: string }> = [];
	const blocked = new Set(skip);
	const limits = pruneLimits();

	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		const source = entry?.sourceEntry;
		if (!source || source.type === "compaction" || blocked.has(source.id)) continue;
		const msgs = msgsOf(entry);
		for (let j = msgs.length - 1; j >= 0; j--) {
			const msg = msgs[j];
			if (!msg || msg.role !== "toolResult") continue;
			// Leave read lifecycle to stale-read eviction; prune only noisy command outputs.
			const site = calls.get(msg.toolCallId);
			if ((site?.name ?? msg.toolName) === "read") continue;
			if (msg.isError !== true && Array.isArray(site?.blkOps) && site.blkOps.some((op) => op.kind === "read")) continue;
			const tokens = estimateTokens(msg);
			if (tokens <= 0) continue;
			if (protectedTokens < limits.protectTokens) {
				protectedTokens += tokens;
				continue;
			}
			if (tokens < limits.minResultTokens) continue;
			const text = textOfContent(msg.content);
			if (!text || REPLACED_OUTPUT_NOTICE.test(text.trim())) continue;
			if (isProtected(msg, text, calls)) continue;
			// Pi appends exit-code status and "Full output: <path>" at the very end of
			// bash text, so keeping the tail preserves both and test-failure summaries.
			const tail = text.length > limits.tailChars ? text.slice(-limits.tailChars).trim() : text.trim();
			const cmd = site?.command;
			const header = `[Output truncated - ${tokens} tokens${cmd ? `; command: "${cmd}"` : ""}]`;
			const replacement = `${header}\n\n${tail}`;
			const estimatedReplacementTokens = estimateTokens({
				role: "toolResult",
				toolCallId: "prune-probe",
				toolName: "bash",
				content: [{ type: "text", text: replacement }],
				isError: false,
				timestamp: 0,
			});
			const saved = tokens - estimatedReplacementTokens;
			if (saved > 0) candidates.push({ targetId: source.id, saved, text: replacement });
		}
	}
	if (candidates.length === 0) return { edits: [], savedTokens: 0 };

	candidates.sort((a, b) => b.saved - a.saved);
	const edits: ContextEditEntryDraft[] = [];
	let savedTokens = 0;
	for (const candidate of candidates) {
		if (edits.length >= limits.maxEdits) break;
		if (blocked.has(candidate.targetId)) continue;
		blocked.add(candidate.targetId);
		savedTokens += candidate.saved;
		edits.push(note(candidate.targetId, candidate.text));
	}
	return savedTokens < limits.minSavingTokens ? { edits: [], savedTokens: 0 } : { edits, savedTokens };
}
