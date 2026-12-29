/* SPDX-License-Identifier: GPL-3.0-only */
import {
	estimateTokens,
	type ExtensionContext,
	type SessionEntry,
	type SessionProjection,
	type TurnEndEvent,
} from "@earendil-works/pi-coding-agent";
import { isRecord } from "../lib/types.ts";

type AgentMessage = SessionProjection["messages"][number];
type ToolResultContent = Extract<AgentMessage, { role: "toolResult" }>["content"];

function toolResultContent(value: unknown): ToolResultContent {
	const content: ToolResultContent = [];
	if (!Array.isArray(value)) return content;
	for (const block of value) {
		if (!isRecord(block)) continue;
		if (block.type === "text" && typeof block.text === "string") {
			content.push({ type: "text", text: block.text });
		} else if (
			block.type === "image" &&
			typeof block.data === "string" &&
			typeof block.mimeType === "string"
		) {
			content.push({ type: "image", data: block.data, mimeType: block.mimeType });
		}
	}
	return content;
}

/** Estimate tokens saved by context_edit drafts in a turn against the branch state. */
export function contextEditSavings(entries: TurnEndEvent["entries"], ctx: ExtensionContext): number {
	if (!Array.isArray(entries) || entries.length === 0) return 0;
	let branch: readonly SessionEntry[] = [];
	try {
		branch = ctx.sessionManager.getBranch();
	} catch {
		return 0;
	}
	if (!Array.isArray(branch)) return 0;
	const originals = new Map<string, SessionEntry>();
	for (const entry of branch) if (typeof entry.id === "string") originals.set(entry.id, entry);
	let saved = 0;
	const seen = new Set<string>();
	for (const draft of entries) {
		if (draft?.type !== "context_edit" || typeof draft.targetId !== "string" || seen.has(draft.targetId)) continue;
		seen.add(draft.targetId);
		const original = originals.get(draft.targetId);
		if (!original) continue;
		const before = original.type === "message" ? estimateTokens(original.message) : 0;
		const content = toolResultContent(draft.replacement?.content);
		const after = estimateTokens({
			role: "toolResult",
			toolCallId: "context-edit",
			toolName: "edit",
			content,
			isError: false,
			timestamp: 0,
		});
		if (before > after) saved += before - after;
	}
	return saved;
}
