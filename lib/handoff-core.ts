/** SPDX-License-Identifier: GPL-3.0-only */
import {
	compact,
	DEFAULT_COMPACTION_SETTINGS,
	estimateTokens,
	type CompactionResult,
	type ExtensionAPI,
	type ExtensionContext,
	type SessionProjection,
} from "@earendil-works/pi-coding-agent";
import { isRecord } from "./types.ts";

type Preparation = Parameters<typeof compact>[0];
type CompactModel = Parameters<typeof compact>[1];
type CompactStreamFn = NonNullable<Parameters<typeof compact>[7]>;
type CompactRetryPolicy = Parameters<typeof compact>[9];
type AgentMessage = SessionProjection["messages"][number];
type AssistantMessage = Extract<AgentMessage, { role: "assistant" }>;
type AssistantBlock = AssistantMessage["content"][number];
type FileOperations = Preparation["fileOps"];

const DEFAULT_RETRY_MAX = 3;
const DEFAULT_RETRY_BASE_DELAY_MS = 2000;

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

function isBadToolCall(block: unknown): boolean {
	return isRecord(block) && block.type === "toolCall" && (!block.arguments || typeof block.arguments !== "object");
}

export function cleanForHandoff(messages: readonly AgentMessage[]): AgentMessage[] {
	return messages.map((message) => {
		if (message.role !== "assistant" || !Array.isArray(message.content)) return message;
		if (!message.content.some(isBadToolCall)) return message;
		const content = message.content.map((block): AssistantBlock => {
			if (isBadToolCall(block) && block.type === "toolCall") {
				return { ...block, arguments: {} };
			}
			return block;
		});
		return { ...message, content };
	});
}

export function retryPolicy(pi: ExtensionAPI): CompactRetryPolicy {
	try {
		const retry = pi.getSettings().retry;
		if (!retry) return undefined;
		return {
			enabled: retry.enabled === true,
			maxRetries: retry.maxRetries ?? DEFAULT_RETRY_MAX,
			baseDelayMs: retry.baseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS,
			...(retry.maxAgentDelayMs !== undefined ? { maxAgentDelayMs: retry.maxAgentDelayMs } : {}),
		};
	} catch {
		return undefined;
	}
}

export function buildHandoffPreparation(projection: SessionProjection): {
	messages: AgentMessage[];
	preparation: Preparation;
} {
	const entries = projection.entries;
	const prevCompactionIndex = entries.findIndex((entry) => {
		const source = entry.sourceEntry;
		return source.type === "compaction" && Array.isArray(entry.messages) && entry.messages.length > 0;
	});
	const previousCompaction =
		prevCompactionIndex >= 0 && entries[prevCompactionIndex]?.sourceEntry.type === "compaction"
			? entries[prevCompactionIndex].sourceEntry
			: undefined;
	const previousSummary =
		typeof previousCompaction?.summary === "string" ? previousCompaction.summary : undefined;
	const fileOps: FileOperations = { read: new Set(), written: new Set(), edited: new Set() };

	if (previousCompaction && !previousCompaction.fromHook && isRecord(previousCompaction.details)) {
		const details = previousCompaction.details;
		if (Array.isArray(details.readFiles)) {
			for (const file of details.readFiles) if (typeof file === "string") fileOps.read.add(file);
		}
		if (Array.isArray(details.modifiedFiles)) {
			for (const file of details.modifiedFiles) if (typeof file === "string") fileOps.edited.add(file);
		}
	}

	const messages: AgentMessage[] = [];
	for (let i = prevCompactionIndex >= 0 ? prevCompactionIndex + 1 : 0; i < entries.length; i++) {
		const entry = entries[i];
		if (!entry || entry.sourceEntry.type === "compaction") continue;
		for (const message of entry.messages) {
			if (message.role !== "system") messages.push(message);
		}
	}
	const extracted = fileOpsFromMessages(messages);
	for (const path of extracted.read) fileOps.read.add(path);
	for (const path of extracted.written) fileOps.written.add(path);
	for (const path of extracted.edited) fileOps.edited.add(path);

	const projectedMessages = projection.messages;
	const tokensBefore = projectedMessages.reduce((sum, message) => sum + estimateTokens(message), 0);
	const lastEntry = entries[entries.length - 1];
	const firstKeptEntryId = typeof lastEntry?.sourceEntry.id === "string" ? lastEntry.sourceEntry.id : "handoff";

	const preparation: Preparation = {
		messagesToSummarize: cleanForHandoff(messages),
		turnPrefixMessages: [],
		isSplitTurn: false,
		tokensBefore,
		firstKeptEntryId,
		...(previousSummary !== undefined ? { previousSummary } : {}),
		fileOps,
		settings: DEFAULT_COMPACTION_SETTINGS,
	};

	return { messages, preparation };
}

function fileOpsFromMessages(messages: readonly AgentMessage[]): FileOperations {
	const fileOps: FileOperations = { read: new Set(), written: new Set(), edited: new Set() };
	const addFileOp = (toolName: unknown, args: unknown): void => {
		if (!isRecord(args) || typeof args.path !== "string" || !args.path) return;
		if (toolName === "read") fileOps.read.add(args.path);
		else if (toolName === "write") fileOps.written.add(args.path);
		else if (toolName === "edit") fileOps.edited.add(args.path);
	};

	for (const message of messages) {
		if (message.role === "toolResult") {
			for (const call of message.nestedCalls?.calls ?? []) addFileOp(call?.name, call?.arguments);
		} else if (message.role === "assistant") {
			for (const block of message.content) {
				if (block.type === "toolCall") addFileOp(block.name, block.arguments);
			}
		}
	}
	return fileOps;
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
	for (let attempt = 0; ; attempt++) {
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
}

/** Build the timeout signal and optional parent abort signal shared by both handoff flows. */
export function createHandoffSignal(
	timeoutMs: number,
	parentSignal?: AbortSignal,
): { timeout: AbortSignal; signal: AbortSignal } {
	const timeout = AbortSignal.timeout(timeoutMs);
	return { timeout, signal: parentSignal ? AbortSignal.any([parentSignal, timeout]) : timeout };
}

export function readSessionId(sessionManager: { getSessionId?: () => string }): string | undefined {
	return typeof sessionManager.getSessionId === "function" ? sessionManager.getSessionId() : undefined;
}

export type ContextHandoffResult =
	| { ok: true; result: CompactionResult }
	| { ok: false; reason: "no-auth" };

/** Shared auth/stream/session-id wiring for the /handoff command and compaction-plus hook. */
export async function runContextHandoff(
	pi: ExtensionAPI,
	ctx: Pick<ExtensionContext, "modelRegistry" | "sessionManager">,
	model: CompactModel,
	input: { preparation: Preparation; customInstructions: string; signal: AbortSignal },
): Promise<ContextHandoffResult> {
	const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
	if (!auth?.ok) return { ok: false, reason: "no-auth" };
	const sessionId = readSessionId(ctx.sessionManager);
	const result = await compactWithHandoff({
		pi,
		preparation: input.preparation,
		model,
		auth,
		customInstructions: input.customInstructions,
		signal: input.signal,
		streamFn: (m, c, o) => ctx.modelRegistry.streamSimple(m, c, o),
		...(sessionId !== undefined ? { sessionId } : {}),
	});
	return { ok: true, result };
}
