/** SPDX-License-Identifier: GPL-3.0-only */
import type { FileOperations, SessionProjection } from "@earendil-works/pi-coding-agent";
import { isRecord } from "../lib/types.ts";

export type HandoffCompactionSettings = {
	enabled: boolean;
	reserveTokens: number;
	keepRecentTokens: number;
};

function tokenSetting(value: unknown): number | undefined {
	return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}

/** Resolve effective compaction settings, including per-model overrides, for `/handoff`. */
export function resolveHandoffCompactionSettings(
	settings: unknown,
	model: { provider?: string; id?: string } | undefined,
	defaults: HandoffCompactionSettings,
): HandoffCompactionSettings {
	const root = isRecord(settings) ? settings : {};
	const compaction = isRecord(root.compaction) ? root.compaction : {};
	const overrides = isRecord(compaction.modelOverrides) ? compaction.modelOverrides : {};
	const key = model && typeof model.provider === "string" && typeof model.id === "string"
		? `${model.provider}/${model.id}`
		: undefined;
	const rawOverride = key ? overrides[key] : undefined;
	const override = isRecord(rawOverride) ? rawOverride : {};
	return {
		enabled: typeof compaction.enabled === "boolean" ? compaction.enabled : defaults.enabled,
		reserveTokens: tokenSetting(override.reserveTokens) ?? tokenSetting(compaction.reserveTokens) ?? defaults.reserveTokens,
		keepRecentTokens: tokenSetting(override.keepRecentTokens) ?? tokenSetting(compaction.keepRecentTokens) ?? defaults.keepRecentTokens,
	};
}

/** Pi-free shape of a handoff preparation; public Pi types keep it structurally compatible with compact(). */
export type HandoffPreparation = {
	messagesToSummarize: AgentMessage[];
	turnPrefixMessages: AgentMessage[];
	isSplitTurn: boolean;
	tokensBefore: number;
	firstKeptEntryId: string;
	previousSummary?: string;
	fileOps: FileOperations;
	settings: HandoffCompactionSettings;
};
type AgentMessage = SessionProjection["messages"][number];
type AssistantMessage = Extract<AgentMessage, { role: "assistant" }>;
type AssistantBlock = AssistantMessage["content"][number];
type TokenCounter = (message: AgentMessage) => number;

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

export function buildHandoffPreparation(
	projection: SessionProjection,
	countTokens: TokenCounter,
	settings: HandoffCompactionSettings,
): {
	messages: AgentMessage[];
	preparation: HandoffPreparation;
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
	const tokensBefore = projectedMessages.reduce((sum, message) => sum + countTokens(message), 0);
	const lastEntry = entries[entries.length - 1];
	const firstKeptEntryId = typeof lastEntry?.sourceEntry.id === "string" ? lastEntry.sourceEntry.id : "handoff";

	const preparation: HandoffPreparation = {
		messagesToSummarize: cleanForHandoff(messages),
		turnPrefixMessages: [],
		isSplitTurn: false,
		tokensBefore,
		firstKeptEntryId,
		...(previousSummary !== undefined ? { previousSummary } : {}),
		fileOps,
		settings,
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
