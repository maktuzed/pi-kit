/** SPDX-License-Identifier: GPL-3.0-only */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	compact,
	DEFAULT_COMPACTION_SETTINGS,
	estimateTokens,
	type CompactionResult,
} from "@earendil-works/pi-coding-agent";
import { DEFAULT_HANDOFF_TIMEOUT_MS } from "./config.ts";

type Preparation = Parameters<typeof compact>[0];
type CompactModel = Parameters<typeof compact>[1];
type CompactStreamFn = NonNullable<Parameters<typeof compact>[7]>;

export const HANDOFF_TIMEOUT_MS = DEFAULT_HANDOFF_TIMEOUT_MS;

export const HANDOFF_FRAMING =
	"Context replaced. Below is your own working memory from a prior instance; first-person pronouns refer to it. Re-check Next Steps against the latest user message. Do not write another handoff unless asked; rely on previous work.";

export const HANDOFF_FORMAT = `Format override — ignore any section layout above and output ONLY a handoff document for another instance of yourself. No preamble, no first person ("I", "me", "my"); address the successor imperatively. It must allow seamless continuation without this conversation: exact file paths, symbol names, commands, test results, observed errors and decisions. No full file listings or line-numbered dumps, but preserve exact signatures, interfaces, constants and short critical snippets (up to 10 lines) needed to edit without re-reading. Never mention writing a handoff or summary as progress or next steps. Keep it concise (aim under 2500 words) so it finishes well within the token budget. Use this EXACT structure:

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

type ToolCallBlock = { type?: unknown; name?: unknown; arguments?: unknown };
type HandoffMessage = {
	role?: unknown;
	content?: unknown;
	nestedCalls?: { calls?: ReadonlyArray<{ name?: unknown; arguments?: unknown }> };
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function isBadToolCall(block: unknown): block is ToolCallBlock & { arguments?: unknown } {
	return isRecord(block) && block.type === "toolCall" && (!block.arguments || typeof block.arguments !== "object");
}

export function cleanForHandoff<T>(messages: readonly T[]): T[] {
	return messages.map((message) => {
		if (!isRecord(message) || message.role !== "assistant" || !Array.isArray(message.content)) return message;
		const content: unknown[] = message.content;
		if (!content.some(isBadToolCall)) return message;
		return {
			...message,
			content: content.map((block) => (isBadToolCall(block) ? { ...block, arguments: {} } : block)),
		} as T;
	});
}

type CompactRetryPolicy = Parameters<typeof compact>[9];

export function retryPolicy(pi: ExtensionAPI): CompactRetryPolicy {
	try {
		const getSettings = (pi as { getSettings?: () => { retry?: CompactRetryPolicy } | undefined }).getSettings;
		return typeof getSettings === "function" ? getSettings.call(pi)?.retry : undefined;
	} catch {
		return undefined;
	}
}

function fileOpsFromMessages(messages: readonly HandoffMessage[]): {
	read: Set<string>;
	written: Set<string>;
	edited: Set<string>;
} {
	const fileOps = { read: new Set<string>(), written: new Set<string>(), edited: new Set<string>() };
	const addFileOp = (toolName: unknown, args: unknown): void => {
		if (!isRecord(args) || typeof args.path !== "string" || !args.path) return;
		if (toolName === "read") fileOps.read.add(args.path);
		else if (toolName === "write") fileOps.written.add(args.path);
		else if (toolName === "edit") fileOps.edited.add(args.path);
	};

	for (const message of messages) {
		if (message?.role === "toolResult") {
			for (const call of message.nestedCalls?.calls ?? []) addFileOp(call?.name, call?.arguments);
		} else if (message?.role === "assistant" && Array.isArray(message.content)) {
			for (const block of message.content) {
				if (isRecord(block) && block.type === "toolCall") addFileOp(block.name, block.arguments);
			}
		}
	}
	return fileOps;
}

export function buildHandoffPreparation(projection: unknown): {
	messages: HandoffMessage[];
	preparation: Preparation;
} {
	const projectionRecord = isRecord(projection) ? projection : {};
	const entries = Array.isArray(projectionRecord.entries)
		? (projectionRecord.entries as ReadonlyArray<Record<string, unknown>>)
		: [];
	const prevCompactionIndex = entries.findIndex((entry) => {
		const source = entry?.sourceEntry;
		return isRecord(source) && source.type === "compaction" && Array.isArray(entry.messages) && entry.messages.length > 0;
	});
	const previousCompaction = prevCompactionIndex >= 0 ? entries[prevCompactionIndex]?.sourceEntry : undefined;
	const previousCompactionRecord = isRecord(previousCompaction) ? previousCompaction : undefined;
	const previousSummary =
		typeof previousCompactionRecord?.summary === "string" ? previousCompactionRecord.summary : undefined;
	const fileOps = { read: new Set<string>(), written: new Set<string>(), edited: new Set<string>() };

	if (previousCompactionRecord && !previousCompactionRecord.fromHook && isRecord(previousCompactionRecord.details)) {
		const details = previousCompactionRecord.details;
		if (Array.isArray(details.readFiles)) {
			for (const file of details.readFiles) if (typeof file === "string") fileOps.read.add(file);
		}
		if (Array.isArray(details.modifiedFiles)) {
			for (const file of details.modifiedFiles) if (typeof file === "string") fileOps.edited.add(file);
		}
	}

	const messages: HandoffMessage[] = [];
	for (let i = prevCompactionIndex >= 0 ? prevCompactionIndex + 1 : 0; i < entries.length; i++) {
		const entry = entries[i];
		const source = isRecord(entry?.sourceEntry) ? entry.sourceEntry : undefined;
		if (source?.type === "compaction") continue;
		const entryMessages = Array.isArray(entry?.messages) ? (entry.messages as HandoffMessage[]) : [];
		for (const message of entryMessages) {
			if (message?.role !== "system") messages.push(message);
		}
	}
	const extracted = fileOpsFromMessages(messages);
	for (const path of extracted.read) fileOps.read.add(path);
	for (const path of extracted.written) fileOps.written.add(path);
	for (const path of extracted.edited) fileOps.edited.add(path);

	const projectedMessages = Array.isArray(projectionRecord.messages) ? projectionRecord.messages : [];
	const tokensBefore = projectedMessages.reduce(
		(sum: number, message) => sum + estimateTokens(message as Parameters<typeof estimateTokens>[0]),
		0,
	);
	const lastEntry = entries[entries.length - 1];
	const lastSource = isRecord(lastEntry?.sourceEntry) ? lastEntry.sourceEntry : undefined;
	const firstKeptEntryId = typeof lastSource?.id === "string" ? lastSource.id : "handoff";

	// The object is built from Pi's CompactionPreparation fields; the cast only bridges our loose projection input.
	const preparation = {
		messagesToSummarize: cleanForHandoff(messages),
		turnPrefixMessages: [],
		isSplitTurn: false,
		tokensBefore,
		firstKeptEntryId,
		previousSummary,
		fileOps,
		settings: DEFAULT_COMPACTION_SETTINGS,
	} as unknown as Preparation;

	return { messages, preparation };
}

export async function compactWithHandoff(input: {
	pi: ExtensionAPI;
	preparation: Preparation;
	model: CompactModel;
	auth: { apiKey?: string; headers?: Record<string, string | null> };
	customInstructions: string;
	signal: AbortSignal;
	streamFn: CompactStreamFn;
	sessionId?: string;
}): Promise<CompactionResult> {
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			return await compact(
				input.preparation,
				input.model,
				input.auth.apiKey,
				// ProviderHeaders permits null to suppress a header; compact's public type only says string.
				input.auth.headers as Record<string, string> | undefined,
				input.customInstructions,
				input.signal,
				"low",
				input.streamFn,
				undefined,
				retryPolicy(input.pi),
				undefined,
				input.sessionId,
			);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			const capped = message.includes("generation hit the token cap");
			if (capped && attempt === 0 && !input.signal.aborted) continue;
			throw error;
		}
	}
	throw new Error("handoff compaction failed without an error");
}
