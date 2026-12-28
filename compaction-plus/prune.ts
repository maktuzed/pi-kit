/** SPDX-License-Identifier: GPL-3.0-only */
import { estimateTokens, type ContextEditEntryDraft } from "@earendil-works/pi-coding-agent";
import { isProtectedPath, msgsOf, note, REPLACED_OUTPUT_NOTICE, textOf, type CallSite } from "./shared.ts";

const PROTECT_TOKENS = 40_000;
const MIN_SAVING_TOKENS = 20_000;
const MIN_RESULT_TOKENS = 50;
const MAX_EDITS = 120;
const MAX_CAPTURED_INPUTS = 2048;

const READ_TRUNCATED_NOTICE =
	/\n\n\[Showing lines (\d+)-(\d+) of \d+(?: \([^)]*\))?\. Use offset=\d+ to continue\.\]\s*$/;
const READ_FIRST_LINE_NOTICE =
	/^\[Line \d+ is [^\n]*exceeds [^\n]*\]\s*$/;
const READ_MORE_LINES_NOTICE =
	/\n\n\[(\d+) more lines in file\. Use offset=(\d+) to continue\.\]\s*$/;


function hasProtectedBlk(site: CallSite | undefined): boolean {
	return Array.isArray(site?.blkOps) && site.blkOps.some((op) => isProtectedPath(op.path));
}

function isProtected(msg: any, text: string, calls: ReadonlyMap<string, CallSite>): boolean {
	const own = calls.get(msg.toolCallId);
	if (msg.toolName === "skill" || own?.name === "skill") return true;
	if (own?.path && isProtectedPath(own.path)) return true;
	if (hasProtectedBlk(own)) return true;
	for (const nested of Array.isArray(msg?.nestedCalls?.calls) ? msg.nestedCalls.calls : []) {
		const c = calls.get(nested.id);
		if (c?.name === "skill" || (c?.path && isProtectedPath(c.path)) || hasProtectedBlk(c)) return true;
	}
	return text.includes("<skill ") && text.includes("</skill>");
}

const PRUNE_TAIL_CHARS = 800;

export function planPrune(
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
			if (msg.isError !== true && Array.isArray(site?.blkOps) && site.blkOps.some((op) => op.kind === "read")) continue;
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
