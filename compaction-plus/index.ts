/**
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * compaction-plus — context hygiene for Pi:
 * 1. Handoff compaction: replaces Pi's compaction summary with a handoff document.
 * 2. Stale-read eviction: replaces superseded read results with a short notice.
 * 3. Progress guard: rejects handoffs outside the recovery band, spills a single
 *    oversized tool result, and stops repeated automatic compaction on dead-end.
 *
 * Pi owns the scheduler: threshold, cut point and keepRecentTokens come from
 * Pi settings. Zero config: handoff budget is min(8192, model.maxTokens).
 * Disable by removing the extension.
 *
 * Handoff structure, stale-read eviction and recovery-band concepts adapted from omp.
 */

import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readlinkSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, parse, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
	DEFAULT_COMPACTION_SETTINGS,
	convertToLlm,
	estimateTokens,
	getAgentDir,
	serializeConversation,
	type CompactionSettings,
	type ContextEditEntryDraft,
	type ExtensionAPI,
	type ExtensionContext,
	type SessionBeforeCompactEvent,
} from "@earendil-works/pi-coding-agent";

const SUMMARY_MAX_TOKENS = 8192;
const HANDOFF_TIMEOUT_MS = 120_000;
const MAX_TOOL_RESULT_CHARS = 2000;
const MAX_ARG_CHARS = 500;
const MAX_FILES = 20;
const MAX_CAPTURED_NESTED_CALLS = 512;
const RECOVERY_BAND = 0.8;
const DEAD_END_ENTRY = "compaction-plus-dead-end";

const HANDOFF_CONTEXT_FRAMING = `Context replaced. The <handoff> below is your own working memory from a prior instance; first-person pronouns refer to it. Re-check Next Steps against the latest user message. Do not write another handoff unless asked; rely on previous work.`;

const HANDOFF_SYSTEM_PROMPT = `You are a context compaction assistant. Read the conversation and produce a handoff document for another instance of the assistant that will continue the work. Do NOT continue the conversation, do NOT respond to questions, and do NOT call tools. Output ONLY the handoff document.`;

const HANDOFF_INSTRUCTIONS = `Write a handoff document for another instance of yourself. It MUST be sufficient for seamless continuation without access to this conversation. Output ONLY the handoff document. No preamble.

Capture the exact technical state: file paths, symbol names, commands run, test results, observed errors, decisions made, and partial work. Prefer concrete facts over general descriptions. Do not copy file contents or line-numbered listings into the handoff; files may change. Record paths, symbols, commands, results, and errors instead. Address the successor imperatively; never write in the first person (no "I", "me", or "my").

The handoff mechanism is invisible: never write that you are creating, generating, or passing a handoff, summary, or document as progress or a next step. Progress and Next Steps concern only the user's task.

Use this EXACT format:

## Goal
[What the user is trying to accomplish. Can be multiple items if the session covers different items.]

## Constraints & Preferences
- [User constraints, preferences, conventions, or "None."]

## Progress
### Done
- [x] [Completed work with concrete paths, symbols, results.]
### In Progress
- [ ] [Current work and exact state.]
### Pending
- [ ] [Not started yet.]

## Key Decisions
- **[Decision]**: [Reason and tradeoff.]

## Critical Context
[Exact technical state needed to continue: files, symbols, commands, test results, errors, data shapes, environment details.]

## Next Steps
1. [Concrete next action.]`;

const UPDATE_HANDOFF_INSTRUCTIONS = `A previous handoff document is provided in <previous-handoff>. Update it using the new conversation: preserve all still-valid information, fold in progress, move completed work to Done, revise Next Steps, and keep exact paths, symbol names, commands, results, errors, and decisions. Do not drop useful details. Drop stale file contents and line-numbered listings; keep paths, symbols, and conclusions.`;

type FileLists = {
	readFiles: string[];
	modifiedFiles: string[];
};

type Preparation = SessionBeforeCompactEvent["preparation"];
type CompactionReason = SessionBeforeCompactEvent["reason"];
type DeadEndMarker = {
	tokensBefore: number;
	target: number;
	reserveTokens?: number;
	keepRecentTokens?: number;
	modelKey?: string;
	contextWindow?: number;
	reason: CompactionReason;
};

function numberSetting(value: unknown, fallback: number): number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function modelKeyOf(model: any): string | undefined {
	return typeof model?.provider === "string" && typeof model?.id === "string"
		? `${model.provider}/${model.id}`
		: undefined;
}

// Match Pi's effective compaction settings, including project merge and modelOverrides.
function compactionSettings(pi: Pick<ExtensionAPI, "getSettings"> | { getSettings?: () => any }, model: any): CompactionSettings {
	const settings = typeof pi.getSettings === "function" ? pi.getSettings() : undefined;
	const compaction = settings?.compaction ?? {};
	const key = modelKeyOf(model);
	const override = key ? compaction.modelOverrides?.[key] : undefined;
	return {
		enabled: compaction.enabled !== false,
		reserveTokens: numberSetting(override?.reserveTokens ?? compaction.reserveTokens, DEFAULT_COMPACTION_SETTINGS.reserveTokens),
		keepRecentTokens: numberSetting(
			override?.keepRecentTokens ?? compaction.keepRecentTokens,
			DEFAULT_COMPACTION_SETTINGS.keepRecentTokens,
		),
	};
}

// Pi 1.12 virtual models keep the selected definition on ctx.model, whose limits
// may be unset (0) or pre-routing; getContextUsage().contextWindow exposes the
// limits of the physical model that actually answered. Fall back to ctx.model
// for physical models and for mocks/older Pi without getContextUsage.
function effectiveContextWindow(ctx: ExtensionContext | undefined, model: any): number {
	const raw =
		typeof model?.contextWindow === "number" && Number.isFinite(model.contextWindow) && model.contextWindow > 0
			? model.contextWindow
			: 0;
	if (model?.api === "pi-virtual" || raw === 0) {
		try {
			const usage = typeof ctx?.getContextUsage === "function" ? ctx.getContextUsage() : undefined;
			if (typeof usage?.contextWindow === "number" && Number.isFinite(usage.contextWindow) && usage.contextWindow > 0) {
				return usage.contextWindow;
			}
		} catch {
			// Fall back to the selected model's declared limit below.
		}
	}
	return raw > 0 ? raw : 200000;
}

// omp-style hysteresis: threshold compaction must land under 80% of threshold;
// overflow recovery only has to fit the threshold budget; manual keeps the soft check.
function recoveryTarget(
	model: any,
	settings: CompactionSettings,
	reason: CompactionReason,
	contextWindow?: number,
): number {
	const window =
		typeof contextWindow === "number" && Number.isFinite(contextWindow) && contextWindow > 0
			? contextWindow
			: typeof model?.contextWindow === "number" && Number.isFinite(model.contextWindow) && model.contextWindow > 0
				? model.contextWindow
				: 200000;
	const threshold = Math.max(1, Math.floor(window - numberSetting(settings?.reserveTokens, DEFAULT_COMPACTION_SETTINGS.reserveTokens)));
	return reason === "threshold" ? Math.max(1, Math.floor(threshold * RECOVERY_BAND)) : threshold;
}

function withinRecoveryTarget(reason: CompactionReason, tokensBefore: number, after: number, target: number): boolean {
	return after < tokensBefore && after <= target;
}

function findDeadEnd(branchEntries: readonly any[]): DeadEndMarker | undefined {
	for (let i = branchEntries.length - 1; i >= 0; i--) {
		const entry = branchEntries[i];
		if (entry?.type === "compaction") return undefined;
		if (entry?.type === "custom" && entry.customType === DEAD_END_ENTRY && entry.data && typeof entry.data === "object") {
			return entry.data as DeadEndMarker;
		}
	}
	return undefined;
}

function deadEndKey(marker: DeadEndMarker): string {
	return `${marker.reason}|${marker.tokensBefore}|${marker.target}|${marker.reserveTokens ?? ""}|${marker.keepRecentTokens ?? ""}|${marker.modelKey ?? ""}|${marker.contextWindow ?? ""}`;
}

function deadEndBlocks(
	marker: DeadEndMarker,
	model: any,
	tokensBefore: number,
	target: number,
	settings?: CompactionSettings,
	contextWindow?: number,
	reason?: CompactionReason,
): boolean {
	// Different reason or target means a different recovery budget: allow one
	// fresh attempt (overflow recovery has a looser target than threshold).
	if (reason && marker.reason !== reason) return false;
	if (typeof marker.target === "number" && marker.target !== target) return false;
	if (marker.modelKey !== modelKeyOf(model)) return false;
	const window =
		typeof contextWindow === "number" && Number.isFinite(contextWindow) && contextWindow > 0
			? contextWindow
			: model?.contextWindow;
	if (typeof marker.contextWindow === "number" && marker.contextWindow !== window) return false;
	if (
		typeof marker.reserveTokens === "number" &&
		settings &&
		marker.reserveTokens !== settings.reserveTokens
	) {
		return false;
	}
	if (
		typeof marker.keepRecentTokens === "number" &&
		settings &&
		marker.keepRecentTokens !== settings.keepRecentTokens
	) {
		return false;
	}
	// Context got smaller (for example, pruning ran): allow one fresh attempt.
	if (typeof marker.tokensBefore === "number" && tokensBefore < marker.tokensBefore) return false;
	return true;
}

function noticeDeadEnd(
	ctx: ExtensionContext,
	marker: DeadEndMarker,
	warned: Set<string>,
): void {
	const key = deadEndKey(marker);
	if (warned.has(key)) return;
	warned.add(key);
	const failure =
		marker.reason === "overflow" ? "handoff не помещается в окно" : "handoff не дал нужного запаса";
	try {
		ctx.ui.notify(
			`compaction-plus: автоматическая компакция остановлена на этом контексте (${failure}, ${marker.tokensBefore} → цель ≤ ${marker.target}). Уменьшите контекст, смените модель или выполните /compact вручную.`,
			"warning",
		);
	} catch {
		// Notification is best-effort.
	}
}

function abortRun(ctx: ExtensionContext): void {
	try {
		if (typeof ctx.abort === "function") ctx.abort();
	} catch {
		// Abort is best-effort; returning cancel already stops this compaction.
	}
}

function recordDeadEnd(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	marker: DeadEndMarker,
	warning: string,
	warned: Set<string>,
): void {
	const key = deadEndKey(marker);
	const shouldWarn = !warned.has(key);
	warned.add(key);
	try {
		pi.appendEntry(DEAD_END_ENTRY, marker);
	} catch {
		// The warning and abort below still stop the loop even if persistence fails.
	}
	if (shouldWarn) {
		try {
			ctx.ui.notify(warning, "warning");
		} catch {
			// Notification is best-effort.
		}
	}
	abortRun(ctx);
}

// Mirror Pi's getCurrentSystemMessage: multiple system updates replay into one
// current system prompt, with later sections overriding and tools deduplicated.
function currentSystemMessage(messages: readonly any[]): any {
	const content: string[] = [];
	const sections = new Map<string, unknown>();
	let timestamp: number | undefined;
	let hasSystem = false;
	for (const message of messages) {
		if (message?.role !== "system") continue;
		hasSystem = true;
		timestamp ??= message.timestamp;
		const raw = message.content;
		const text =
			typeof raw === "string"
				? raw
				: Array.isArray(raw)
					? raw
							.filter((block: any) => block?.type === "text" && typeof block.text === "string")
							.map((block: any) => block.text)
							.join("\n")
					: "";
		if (text.length > 0) content.push(text);
		for (const [name, value] of Object.entries(message.sections ?? {})) {
			if (value === null) sections.delete(name);
			else sections.set(name, value);
		}
	}
	if (!hasSystem) return undefined;
	const tools = new Map<string, any>();
	for (const message of messages) {
		if (message?.role !== "system") continue;
		for (const tool of message.toolsRemoved ?? []) tools.delete(tool?.name);
		for (const tool of message.toolsAdded ?? []) tools.set(tool?.name, tool);
	}
	const toolList = [...tools.values()];
	if (timestamp === undefined && toolList.length === 0) return undefined;
	return {
		role: "system",
		content: content.join("\n\n"),
		...(sections.size > 0 ? { sections: Object.fromEntries(sections) } : {}),
		...(toolList.length > 0 ? { toolsAdded: toolList } : {}),
		timestamp: timestamp ?? 0,
	};
}

function estimateProjectionTokens(ctx: ExtensionContext): number | undefined {
	try {
		const projection =
			typeof ctx.sessionManager?.buildSessionProjection === "function"
				? ctx.sessionManager.buildSessionProjection()
				: undefined;
		if (!projection || !Array.isArray(projection.messages)) return undefined;
		const messages = projection.messages;
		let tokens = 0;
		const system = currentSystemMessage(messages);
		if (system) tokens += estimateTokens(system);
		for (const message of messages) {
			if (message?.role !== "system") tokens += estimateTokens(message as any);
		}
		return tokens;
	} catch {
		return undefined;
	}
}

function currentContextTokens(ctx: ExtensionContext): number | undefined {
	try {
		const usage =
			typeof (ctx as any).getContextUsage === "function" ? (ctx as any).getContextUsage() : undefined;
		if (typeof usage?.tokens === "number" && Number.isFinite(usage.tokens) && usage.tokens > 0) {
			return Math.floor(usage.tokens);
		}
	} catch {
		// Fall back to the message estimate below.
	}
	return estimateProjectionTokens(ctx);
}

function isProtectedToolResult(event: any, text: string): boolean {
	if (event?.toolName === "skill") return true;
	const path =
		event?.input && typeof event.input.path === "string" ? event.input.path.replace(/\\/g, "/") : "";
	if (path && (/(?:^|\/)SKILL\.md$/i.test(path) || /(?:^|\/)skills\//i.test(path))) return true;
	return text.includes("<skill ") && text.includes("</skill>");
}

function spillFile(text: string): string | undefined {
	try {
		const dir = join(getAgentDir(), "compaction-plus-spills");
		mkdirSync(dir, { recursive: true });
		const file = join(dir, `${Date.now()}-${randomUUID()}.txt`);
		writeFileSync(file, text, { mode: 0o600 });
		return file;
	} catch {
		return undefined;
	}
}

function summaryMaxTokensFor(model: any): number {
	const modelMax =
		typeof model?.maxTokens === "number" && Number.isFinite(model.maxTokens) && model.maxTokens > 0
			? Math.floor(model.maxTokens)
			: SUMMARY_MAX_TOKENS;
	return Math.max(1, Math.min(SUMMARY_MAX_TOKENS, modelMax));
}

// ============================================================================
// Conversation serialization for the handoff request
// ============================================================================

function clipHeadTail(text: string, maxChars: number): string {
	if (text.length <= maxChars) return text;
	const head = Math.floor(maxChars * 0.6);
	const tail = Math.max(0, maxChars - head - 80);
	const omitted = Math.max(0, text.length - head - tail);
	return `${text.slice(0, head)}\n[... ${omitted} chars omitted ...]\n${tail > 0 ? text.slice(-tail) : ""}`;
}

function clipMiddle(text: string, maxChars: number): string {
	if (text.length <= maxChars) return text;
	if (maxChars <= 200) return `${text.slice(0, Math.max(40, maxChars))}\n[... ${text.length} chars truncated]`;
	const usable = Math.max(100, maxChars - 80);
	const head = Math.floor(usable * 0.4);
	const tail = usable - head;
	const omitted = Math.max(0, text.length - head - tail);
	return `${text.slice(0, head)}\n[... ${omitted} chars omitted ...]\n${text.slice(-tail)}`;
}

function truncateArgs(args: unknown): unknown {
	if (!args || typeof args !== "object" || Array.isArray(args)) return args;
	const result: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(args)) {
		let raw: string;
		if (typeof value === "string") raw = value;
		else {
			try {
				raw = JSON.stringify(value) ?? String(value);
			} catch {
				raw = String(value);
			}
		}
		result[key] = raw.length > MAX_ARG_CHARS ? `${raw.slice(0, MAX_ARG_CHARS)}... [${raw.length} chars]` : value;
	}
	return result;
}

function serializeForHandoff(messages: readonly unknown[]): string {
	const prepared = messages.map((raw) => {
		if (!raw || typeof raw !== "object") return raw;
		const msg = raw as Record<string, any>;
		if (msg.role === "assistant" && Array.isArray(msg.content)) {
			return {
				...msg,
				content: msg.content.map((block: any) =>
					block?.type === "toolCall" ? { ...block, arguments: truncateArgs(block.arguments) } : block,
				),
			};
		}
		if (msg.role === "toolResult" && msg.toolName === "read" && msg.isError !== true) {
			return { ...msg, content: [{ type: "text", text: "[read output omitted from handoff: file contents may change]" }] };
		}
		if (msg.role === "toolResult" && Array.isArray(msg.content)) {
			return {
				...msg,
				content: msg.content.map((block: any) =>
					block?.type === "text" && typeof block.text === "string"
						? { ...block, text: clipHeadTail(block.text, MAX_TOOL_RESULT_CHARS) }
						: block,
				),
			};
		}
		if (msg.role === "bashExecution" && typeof msg.output === "string") {
			return { ...msg, output: clipHeadTail(msg.output, MAX_TOOL_RESULT_CHARS) };
		}
		if ((msg.role === "branchSummary" || msg.role === "compactionSummary") && typeof msg.summary === "string") {
			return { ...msg, summary: clipHeadTail(msg.summary, MAX_TOOL_RESULT_CHARS) };
		}
		return raw;
	});
	return serializeConversation(convertToLlm(prepared as any));
}

// ============================================================================
// Handoff format and file list
// ============================================================================

function collectFileLists(
	prep: Preparation,
	branchEntries: readonly any[],
	capturedNestedCalls?: ReadonlyMap<string, ToolCallInfo>,
	capturedByRoot?: ReadonlyMap<string, readonly ToolCallInfo[]>,
	capturedToolInputs?: ReadonlyMap<string, ToolCallInfo>,
): FileLists {
	const read = new Set<string>();
	const modified = new Set<string>();
	for (let i = branchEntries.length - 1; i >= 0; i--) {
		const entry = branchEntries[i];
		if (entry?.type !== "compaction") continue;
		const details = entry.details;
		if (Array.isArray(details?.readFiles)) {
			for (const path of details.readFiles) if (typeof path === "string") read.add(path);
		}
		if (Array.isArray(details?.modifiedFiles)) {
			for (const path of details.modifiedFiles) if (typeof path === "string") modified.add(path);
		}
	}
	const messages = [...prep.messagesToSummarize, ...prep.turnPrefixMessages];
	// The projected messages may carry synthetic tool calls from context_edit
	// replacements. Raw branch calls remain authoritative for real operations.
	const rawCalls = new Map<string, ToolCallInfo>();
	collectToolCallsInto(rawCalls, branchEntries);
	const rawNestedCalls = new Map<string, ToolCallInfo>();
	for (const entry of branchEntries) {
		const entryMessages = Array.isArray(entry?.messages)
			? entry.messages
			: entry?.type === "message" && entry.message
				? [entry.message]
				: [];
		for (const message of entryMessages) {
			if (message?.role !== "toolResult") continue;
			for (const nested of Array.isArray(message.nestedCalls?.calls) ? message.nestedCalls.calls : []) {
				if (typeof nested?.id === "string" && !rawNestedCalls.has(nested.id)) {
					rawNestedCalls.set(nested.id, { name: nested.name, arguments: nested.arguments });
				}
			}
		}
	}
	const rawBranchProvided = branchEntries.length > 0;
	const rawMessageOps = new Set<string>();
	for (const message of messages) {
		const msg: any = message;
		if (msg?.role === "assistant" && Array.isArray(msg.content)) {
			for (const block of msg.content) {
				if (block?.type !== "toolCall") continue;
				const path = toolPath(block.arguments);
				if (!path) continue;
				if (block.name === "read") rawMessageOps.add(`read\0${path}`);
				else if (block.name === "write" || block.name === "edit") rawMessageOps.add(`modified\0${path}`);
			}
		} else if (msg?.role === "toolResult") {
			const nestedCalls = Array.isArray(msg.nestedCalls?.calls) ? msg.nestedCalls.calls : [];
			for (const nested of nestedCalls) {
				const path = toolPath(nested?.arguments);
				if (!path) continue;
				if (nested.name === "read") rawMessageOps.add(`read\0${path}`);
				else if (nested.name === "write" || nested.name === "edit") rawMessageOps.add(`modified\0${path}`);
			}
		}
	}
	// Pi's prep.fileOps mixes previous-compaction details with raw message tool
	// calls. Keep only its non-message contributions; message operations are
	// rebuilt below so actual captured inputs override unmutated call arguments.
	const ops: any = prep.fileOps;
	for (const path of ops?.read ?? []) {
		if (!rawMessageOps.has(`read\0${path}`)) read.add(path);
	}
	for (const path of ops?.written ?? []) {
		if (!rawMessageOps.has(`modified\0${path}`)) modified.add(path);
	}
	for (const path of ops?.edited ?? []) {
		if (!rawMessageOps.has(`modified\0${path}`)) modified.add(path);
	}
	const addOp = (name: unknown, path: string | undefined): void => {
		if (!path) return;
		if (name === "read") read.add(path);
		else if (name === "write" || name === "edit") modified.add(path);
	};
	const addMessageOps = (message: any, rawMessage = false): void => {
		if (message?.role === "assistant" && Array.isArray(message.content)) {
			for (const block of message.content) {
				if (block?.type !== "toolCall") continue;
				const raw = rawMessage
					? block
					: typeof block.id === "string"
						? rawCalls.get(block.id)
						: undefined;
				const captured = typeof block.id === "string" ? capturedToolInputs?.get(block.id) : undefined;
				// When the raw branch is available, an unknown projected toolCall is
				// synthetic (context_edit content), not an operation, even if the raw
				// branch has no real calls at all.
				if (!rawMessage && !raw && !captured && rawBranchProvided) continue;
				const name = captured?.name ?? raw?.name ?? block.name;
				const path = captured
					? toolPath(captured.arguments)
					: raw
						? toolPath(raw.arguments)
						: toolPath(block.arguments);
				addOp(name, path);
			}
		} else if (message?.role === "toolResult") {
			if (typeof message.toolCallId === "string") {
				const raw = rawCalls.get(message.toolCallId);
				const captured = capturedToolInputs?.get(message.toolCallId);
				const call = captured ?? raw;
				if (call) addOp(call.name, toolPath(call.arguments));
			}
			const nestedCalls = Array.isArray(message.nestedCalls?.calls) ? message.nestedCalls.calls : [];
			for (const nested of nestedCalls) {
				const recorded = typeof nested?.id === "string" ? capturedNestedCalls?.get(nested.id) : undefined;
				const rawNested = typeof nested?.id === "string" ? rawNestedCalls.get(nested.id) : undefined;
				if (!rawMessage && rawBranchProvided && !recorded && !rawNested) continue;
				const known = recorded ?? rawNested;
				if (known) addOp(known.name ?? nested?.name, toolPath(known.arguments));
				else addOp(nested?.name, toolPath(nested?.arguments));
			}
			// Calls beyond Pi's nested-call record limit are not in nestedCalls at
			// all; recover them by the root model tool call id.
			if (capturedByRoot && typeof message.toolCallId === "string") {
				for (const captured of capturedByRoot.get(message.toolCallId) ?? []) {
					addOp(captured?.name, toolPath(captured?.arguments));
				}
			}
		}
	};
	for (const message of messages) addMessageOps(message);
	// Context edits can replace or omit the tool calls Pi's projected messages
	// contain. Replay the raw summarized branch range so real operations remain
	// in the handoff file list. Pi projects [latest compaction summary, kept
	// entries from firstKeptEntryId before it, entries after it]; the new kept
	// boundary (prep.firstKeptEntryId) ends the summarized raw stream.
	let latestCompaction = -1;
	for (let i = 0; i < branchEntries.length; i++) {
		if (branchEntries[i]?.type === "compaction") latestCompaction = i;
	}
	let rawEntries: readonly any[];
	if (latestCompaction < 0) {
		rawEntries = branchEntries;
	} else {
		const compaction = branchEntries[latestCompaction];
		const keptStart = branchEntries.findIndex(
			(entry, index) => index < latestCompaction && entry?.id === compaction?.firstKeptEntryId,
		);
		rawEntries = [
			...(keptStart >= 0 ? branchEntries.slice(keptStart, latestCompaction) : []),
			...branchEntries.slice(latestCompaction + 1),
		];
	}
	const rawEnd = rawEntries.findIndex((entry) => entry?.id === prep.firstKeptEntryId);
	const summarizedRaw = rawEnd >= 0 ? rawEntries.slice(0, rawEnd) : rawEntries;
	for (const entry of summarizedRaw) {
		if (entry?.type === "compaction") continue;
		const entryMessages = Array.isArray(entry?.messages)
			? entry.messages
			: entry?.type === "message" && entry.message
				? [entry.message]
				: [];
		for (const message of entryMessages) addMessageOps(message, true);
	}
	return {
		readFiles: [...read].filter((path) => !modified.has(path)).sort(),
		modifiedFiles: [...modified].sort(),
	};
}

function formatFilesBlock(files: FileLists): string {
	const lines: string[] = [];
	for (const path of files.modifiedFiles) {
		lines.push(`${path.replace(/\s+/g, " ").slice(0, 300)} (Write)`);
	}
	for (const path of files.readFiles) {
		lines.push(`${path.replace(/\s+/g, " ").slice(0, 300)} (Read)`);
	}
	if (lines.length === 0) return "";
	const shown = lines.slice(0, MAX_FILES);
	if (lines.length > MAX_FILES) shown.push(`[... ${lines.length - MAX_FILES} files elided ...]`);
	return `<files>\n${shown.join("\n")}\n</files>`;
}

function wrapHandoffDocument(doc: string, filesBlock: string): string {
	const body = doc.trim();
	return `${HANDOFF_CONTEXT_FRAMING}\n\n<handoff>\n${body}\n</handoff>${filesBlock ? `\n\n${filesBlock}` : ""}`;
}

function stripStoredHandoff(summary: string): string {
	let text = String(summary ?? "").trim();
	if (text.startsWith(HANDOFF_CONTEXT_FRAMING)) text = text.slice(HANDOFF_CONTEXT_FRAMING.length).trim();
	let unwrapped = false;
	if (text.startsWith("<handoff>")) {
		const end = text.lastIndexOf("</handoff>");
		if (end >= "<handoff>".length) {
			text = text.slice("<handoff>".length, end).trim();
			unwrapped = true;
		}
	}
	// Only a standalone summary has the files block appended to its text; inside
	// an unwrapped handoff body, literal <files> tags are model content.
	if (!unwrapped) text = text.replace(/\n*<files>[\s\S]*?<\/files>\s*$/, "").trim();
	return text.trim();
}

// ============================================================================
// Handoff request
// ============================================================================

function buildHandoffInstruction(hasPrevious: boolean, focus?: string): string {
	const pieces = [HANDOFF_INSTRUCTIONS];
	if (hasPrevious) pieces.push(UPDATE_HANDOFF_INSTRUCTIONS);
	const focusText = typeof focus === "string" ? focus.trim().slice(0, 2000) : "";
	if (focusText) pieces.push(`Additional focus: ${focusText}`);
	return pieces.join("\n\n");
}

function buildHandoffPrompt(
	serializedConversation: string,
	previousDoc: string,
	focus: string | undefined,
	model: any,
	contextWindow?: number,
): string {
	const window =
		typeof contextWindow === "number" && Number.isFinite(contextWindow) && contextWindow > 0
			? contextWindow
			: typeof model?.contextWindow === "number" && Number.isFinite(model.contextWindow) && model.contextWindow > 0
				? model.contextWindow
				: 200_000;
	const outputTokens = summaryMaxTokensFor(model);
	const instruction = buildHandoffInstruction(previousDoc.length > 0, focus);
	const availableChars = Math.max(
		8000,
		Math.floor((window - outputTokens - 2000) * 3) - HANDOFF_SYSTEM_PROMPT.length - instruction.length - 300,
	);
	let previousSection = "";
	if (previousDoc.length > 0) {
		const previousBudget = Math.max(1500, Math.floor(availableChars * 0.35));
		previousSection = `<previous-handoff>\n${clipMiddle(previousDoc, previousBudget)}\n</previous-handoff>\n\n`;
	}
	const conversationBudget = Math.max(3000, availableChars - previousSection.length);
	const conversation = clipMiddle(serializedConversation, conversationBudget);
	return `${previousSection}<conversation>\n${conversation}\n</conversation>\n\n<instruction>\n${instruction}\n</instruction>`;
}

async function requestHandoffDocument(
	ctx: ExtensionContext,
	model: any,
	prompt: string,
	signal: AbortSignal,
): Promise<{ doc: string; usage: unknown }> {
	const requestOptions: Record<string, unknown> = {
		maxTokens: summaryMaxTokensFor(model),
		signal,
		cacheRetention: "none",
		sessionId: typeof ctx.sessionManager.getSessionId === "function" ? ctx.sessionManager.getSessionId() : undefined,
	};
	if (model?.reasoning) requestOptions.reasoning = "low";

	if (signal.aborted) throw new Error("handoff aborted");
	const context = {
		systemPrompt: HANDOFF_SYSTEM_PROMPT,
		messages: [{ role: "user", content: [{ type: "text", text: prompt }], timestamp: Date.now() }],
	} as any;
	const registry = ctx.modelRegistry as any;
	let request: Promise<any>;
	if (typeof registry.streamSimple === "function") {
		// streamSimple routes virtual models and translates reasoning levels for
		// every provider; complete() bypasses routing and is API-option-specific.
		const stream = registry.streamSimple(model, context, requestOptions);
		if (!stream || typeof stream.result !== "function") throw new Error("handoff stream returned no result");
		request = Promise.resolve(stream.result());
	} else if (typeof registry.complete === "function") {
		if (model?.reasoning) requestOptions.reasoningEffort = "low";
		request = Promise.resolve(registry.complete(model, context, requestOptions));
	} else {
		throw new Error("model registry cannot complete a handoff request");
	}
	const response = await abortable(request, signal);
	if (!response) throw new Error("provider returned no response");
	if (response.stopReason === "error") throw new Error(response.errorMessage || "provider error");
	if (response.stopReason === "aborted") throw new Error("handoff aborted");
	if (response.stopReason === "length") throw new Error("handoff hit maxTokens");
	if (response.stopReason !== "stop") throw new Error(`unexpected stopReason: ${response.stopReason}`);

	const blocks: any[] = Array.isArray(response.content) ? response.content : [];
	if (blocks.some((block) => block?.type === "toolCall")) throw new Error("handoff attempted to call a tool");
	let text = blocks
		.filter((block) => block?.type === "text" && typeof block.text === "string")
		.map((block) => block.text)
		.join("\n")
		.trim();
	const goalIndex = text.indexOf("## Goal");
	if (goalIndex < 0) throw new Error("handoff missing ## Goal heading");
	if (goalIndex > 0) text = text.slice(goalIndex).trim();
	if (text.length < 40) throw new Error("handoff document is empty");
	return { doc: text, usage: response.usage };
}

function estimateSummaryTokens(summary: string): number {
	return estimateTokens({ role: "compactionSummary", summary, tokensBefore: 0, timestamp: 0 } as any);
}

// Local guard: the new summary must be smaller than the context it replaces.
function estimateAfterCompaction(prep: Preparation, summary: string): number {
	const previousTokens = prep.previousSummary ? estimateSummaryTokens(prep.previousSummary) : 0;
	const messageTokens = [...prep.messagesToSummarize, ...prep.turnPrefixMessages].reduce(
		(total, message) => total + estimateTokens(message as any),
		0,
	);
	const summaryTokens = estimateSummaryTokens(summary);
	return prep.tokensBefore - previousTokens - messageTokens + summaryTokens;
}

// ============================================================================
// Stale read eviction
// ============================================================================

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;
const NARROW_NO_BREAK_SPACE = "\u202F";
const STALE_READ_NOTICES = {
	modified: "file was modified later; re-read before editing",
	modifiedOnDisk: "file changed on disk later; re-read before editing",
	reread: "file was read again later; use the newer read",
};

// end === null means the read reached EOF; truncated reads carry a finite end line.
type ReadRange = { start: number; end: number | null };
type ToolCallInfo = { name?: string; arguments?: unknown; startedAt?: number };
type CapturedNestedCall = ToolCallInfo & { rootId?: string };
type ReadState = { targetId: string; displayPath: string; range: ReadRange; readAt?: number };
type StaleReason = keyof typeof STALE_READ_NOTICES;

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

function rememberNestedCall(
	calls: Map<string, CapturedNestedCall>,
	id: string,
	call: CapturedNestedCall,
): void {
	if (!calls.has(id) && calls.size >= MAX_CAPTURED_NESTED_CALLS) {
		// Ordinary nested reads are much more numerous than edits. Evict them
		// before modifications so a long script cannot drop an edit's actual
		// path from the bounded capture and miss stale-read eviction.
		let victim: string | undefined;
		for (const [key, existing] of calls) {
			if (existing?.name === "read") {
				victim = key;
				break;
			}
		}
		if (victim === undefined) {
			if (call.name === "read") return;
			victim = calls.keys().next().value;
		}
		if (victim !== undefined) calls.delete(victim);
	}
	calls.set(id, call);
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

function toolPath(args: unknown): string | undefined {
	if (!args || typeof args !== "object") return undefined;
	const path = (args as { path?: unknown }).path;
	return typeof path === "string" && path.trim() ? path : undefined;
}

// Mirror Pi's read/edit path spelling variants: narrow no-break space before
// AM/PM, NFD decomposition, curly apostrophe, and plain-space forms. Including
// both apostrophe and decomposition forms must cover their combination.
function pathVariants(value: string): string[] {
	const decomposed = value.normalize("NFD");
	return [
		value,
		value.replace(/ (AM|PM)\./gi, `${NARROW_NO_BREAK_SPACE}$1.`),
		decomposed,
		value.replace(/'/g, "\u2019"),
		decomposed.replace(/'/g, "\u2019"),
	];
}

function pathSpellings(value: string): string[] {
	return [...pathVariants(value), ...pathVariants(value.replace(UNICODE_SPACES, " "))];
}

function expandPathSpelling(value: string): string {
	let expanded = value;
	if (
		process.platform === "win32" &&
		expanded.startsWith("/") &&
		!expanded.startsWith("//") &&
		!expanded.includes("\\")
	) {
		// Mirror Pi's Git Bash/MSYS/Cygwin/WSL drive spelling normalization.
		const match = expanded.match(/^\/(?:mnt\/|cygdrive\/)?([a-z])(?:\/(.*))?$/i);
		if (match) {
			const suffix = match[2]?.replaceAll("/", "\\");
			expanded = `${match[1].toUpperCase()}:\\${suffix ?? ""}`;
		}
	}
	if (expanded === "~") return homedir();
	if (expanded.startsWith("~/") || (process.platform === "win32" && expanded.startsWith("~\\"))) {
		return join(homedir(), expanded.slice(2));
	}
	if (/^file:\/\//.test(expanded)) {
		try {
			return fileURLToPath(expanded);
		} catch {
			// Keep the raw value if it is not a valid file URL.
		}
	}
	return expanded;
}

// Resolve like Pi's read/edit (first existing spelling, following symlinks) or
// write (path as written, following an existing symlink target but never
// rewriting the requested spelling to a different existing file).
function normalizeToolPath(raw: string, cwd: string, resolveVariants: boolean): string {
	let value = raw;
	if (resolveVariants && value.startsWith("file://")) {
		try {
			value = fileURLToPath(value);
		} catch {
			// Keep the raw value if it is not a valid file URL.
		}
	}
	const spellings = resolveVariants ? pathSpellings(value) : [value];
	const candidates: string[] = [];
	const seen = new Set<string>();
	for (const spelling of spellings) {
		const absolute = resolve(cwd, expandPathSpelling(spelling));
		if (seen.has(absolute)) continue;
		seen.add(absolute);
		candidates.push(absolute);
	}
	for (const candidate of candidates) {
		try {
			lstatSync(candidate);
		} catch (err: any) {
			if (err?.code === "ENOENT") continue;
			return candidate;
		}
		try {
			return realpathSync(candidate);
		} catch {
			return candidate;
		}
	}
	return candidates[0] ?? resolve(cwd, expandPathSpelling(value));
}

function resultText(msg: any): string {
	const content = msg?.content;
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.filter((block: any) => block?.type === "text" && typeof block.text === "string")
		.map((block: any) => block.text)
		.join("\n");
}

const READ_TRUNCATED_NOTICE =
	/\n\n\[Showing lines (\d+)-(\d+) of \d+(?: \([^)]*\))?\. Use offset=\d+ to continue\.\]\s*$/;
const READ_MORE_LINES_NOTICE = /\n\n\[\d+ more lines in file\. Use offset=(\d+) to continue\.\]\s*$/;
const READ_FIRST_LINE_NOTICE = /^\[Line \d+ is [\s\S]*?exceeds [\s\S]*?limit\. Use bash:/;
const READ_CONTINUATION_NOTICE = /\n\n\[(?:Showing lines |[^\n]* more lines in file\. Use offset=)[^\n]*\]\s*$/;
const SPILLED_OUTPUT_NOTICE =
	/^\[Output too large \(\d+ tokens\); full result text saved to [^\n]+\. Read that file if needed\.\]\s*$/;
// tool-output-prune replaces old read results with this notice. A pruned read
// no longer carries file content, so it must not count as a covering re-read.
const PRUNED_OUTPUT_NOTICE = /^\[Output truncated - \d+ tokens\]\s*$/;

function readRange(args: unknown, msg: any): ReadRange {
	const obj = args && typeof args === "object" ? (args as any) : {};
	const start =
		typeof obj.offset === "number" && Number.isFinite(obj.offset) && obj.offset > 0 ? Math.floor(obj.offset) : 1;
	const empty: ReadRange = { start, end: start - 1 };
	const isInteger = (value: unknown) => value === undefined || (typeof value === "number" && Number.isInteger(value));
	if (!isInteger(obj.offset) || !isInteger(obj.limit)) return empty;
	const text = resultText(msg);
	if (SPILLED_OUTPUT_NOTICE.test(text.trimStart()) || PRUNED_OUTPUT_NOTICE.test(text.trimStart())) return empty;
	// Pi stores the read truncation counts in details. A tool_result handler may
	// rewrite the content notice while preserving details, so prefer structured
	// truncation metadata when it reports a partial range.
	const detailsTruncation = msg?.details?.truncation;
	if (detailsTruncation && typeof detailsTruncation === "object") {
		if (detailsTruncation.firstLineExceedsLimit === true) return empty;
		if (detailsTruncation.truncated === true) {
			const outputLines = detailsTruncation.outputLines;
			if (typeof outputLines === "number" && Number.isInteger(outputLines) && outputLines > 0) {
				return { start, end: start + outputLines - 1 };
			}
			return empty;
		}
	}
	const truncated = text.match(READ_TRUNCATED_NOTICE);
	if (truncated) return { start: Number(truncated[1]), end: Number(truncated[2]) };
	if (READ_FIRST_LINE_NOTICE.test(text.trimStart())) return empty;
	const more = text.match(READ_MORE_LINES_NOTICE);
	if (more) return { start, end: Number(more[1]) - 1 };
	if (READ_CONTINUATION_NOTICE.test(text)) return empty;
	return { start, end: null };
}

// Only evict a re-read when the newer read really covers the older line range.
function coversRange(next: ReadRange, previous: ReadRange): boolean {
	if (next.start > previous.start) return false;
	if (next.end === null) return true;
	if (previous.end === null) return false;
	return next.end >= previous.end;
}

function staleReadNotice(displayPath: string, reason: StaleReason): string {
	const path = displayPath.replace(/\s+/g, " ").trim().slice(0, 300);
	return `[Stale read of ${path} omitted: ${STALE_READ_NOTICES[reason]}]`;
}

function readTimestamp(msg: any, source: any, call?: ToolCallInfo): number | undefined {
	// Parallel tool results are all appended after the batch finishes, so their
	// message timestamps can postdate disk changes made by sibling tools. Prefer
	// the time the read actually started executing.
	if (typeof call?.startedAt === "number" && Number.isFinite(call.startedAt)) return call.startedAt;
	if (typeof msg?.timestamp === "number" && Number.isFinite(msg.timestamp)) return msg.timestamp;
	if (typeof source?.timestamp === "number" && Number.isFinite(source.timestamp)) return source.timestamp;
	if (typeof source?.timestamp === "string") {
		const parsed = Date.parse(source.timestamp);
		if (Number.isFinite(parsed)) return parsed;
	}
	return undefined;
}

function statChangedAfter(mtimeMs: number, ctimeMs: number, timestamp: number): boolean {
	const readAt = Math.floor(timestamp);
	const now = Date.now();
	// Compare whole milliseconds: message timestamps are floored ms while stat
	// mtimeMs/ctimeMs carry fractions. Also ignore timestamps in the future
	// (clock skew or preserved archive mtimes): they did not change after read.
	const changed = (time: number) => {
		if (!Number.isFinite(time)) return false;
		const ms = Math.floor(time);
		return ms > readAt && ms <= now;
	};
	if (changed(ctimeMs)) return true;
	// A pre-existing future-dated mtime (archives or clock skew) must not turn
	// into a fake change once wall clock later passes it. Real modifications
	// after the read update ctime beyond readAt on supported filesystems.
	if (changed(mtimeMs) && !(Number.isFinite(ctimeMs) && Math.floor(ctimeMs) <= readAt)) return true;
	return false;
}

function fileChangedAfter(path: string, timestamp: number | undefined): boolean {
	if (timestamp === undefined) return false;
	try {
		const stat = statSync(path);
		return statChangedAfter(stat.mtimeMs, stat.ctimeMs, timestamp);
	} catch {
		return true;
	}
}

function pathComponents(value: string): string[] {
	const separator = process.platform === "win32" ? /[\\/]+/ : sep;
	return value.split(separator).filter((part) => part.length > 0);
}

// Walk the path component by component like the kernel: expand every symlink,
// including intermediate targets of another symlink, and check each link's
// timestamps. Node's resolve() would collapse "link/.." lexically and skip the
// symlink the kernel actually traverses.
function symlinkChainChangedAfter(path: string, timestamp: number): boolean {
	const root = parse(path).root;
	let current = root;
	const pending = pathComponents(path.slice(root.length));
	let links = 0;
	while (pending.length > 0) {
		const part = pending.shift()!;
		if (part === "." || part === "") continue;
		if (part === "..") {
			current = dirname(current);
			continue;
		}
		const next = join(current, part);
		let stat;
		try {
			stat = lstatSync(next);
		} catch {
			return true;
		}
		if (!stat.isSymbolicLink()) {
			current = next;
			continue;
		}
		if (statChangedAfter(stat.mtimeMs, stat.ctimeMs, timestamp)) return true;
		if (++links > 64) return true;
		let target: string;
		try {
			target = readlinkSync(next);
		} catch {
			return true;
		}
		if (isAbsolute(target)) {
			const targetRoot = parse(target).root;
			current = targetRoot;
			pending.unshift(...pathComponents(target.slice(targetRoot.length)));
		} else {
			pending.unshift(...pathComponents(target));
		}
	}
	return false;
}

// The read path as written may itself be a symlink. normalizeToolPath follows it
// to the target, whose old timestamps cannot reveal that the link was retargeted
// after the read; lstat the spelling the tool actually used as well.
function rawPathChangedAfter(rawPath: string, cwd: string, timestamp: number | undefined): boolean {
	if (timestamp === undefined) return false;
	let value = rawPath;
	if (value.startsWith("file://")) {
		try {
			value = fileURLToPath(value);
		} catch {
			// Keep the raw value if it is not a valid file URL.
		}
	}
	const seen = new Set<string>();
	for (const spelling of pathSpellings(value)) {
		const candidate = resolve(cwd, expandPathSpelling(spelling));
		if (seen.has(candidate)) continue;
		seen.add(candidate);
		try {
			const stat = lstatSync(candidate);
			if (statChangedAfter(stat.mtimeMs, stat.ctimeMs, timestamp)) return true;
			return symlinkChainChangedAfter(candidate, timestamp);
		} catch (err: any) {
			if (err?.code === "ENOENT") continue;
			// ENOTDIR, EACCES, ELOOP and other failures mean the path the read
			// used is no longer usable as it was; keep the conservative eviction.
			return true;
		}
	}
	return true;
}

function collectToolCallsInto(calls: Map<string, ToolCallInfo>, entries: readonly any[], overwrite = true): void {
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

function planStaleReadEvictions(
	entries: readonly any[],
	cwd: string,
	editedTargets: ReadonlySet<string> = new Set(),
	knownCalls: ReadonlyMap<string, ToolCallInfo> = new Map(),
	capturedByRoot: ReadonlyMap<string, readonly ToolCallInfo[]> = new Map(),
	authoritativeCalls = false,
): ContextEditEntryDraft[] {
	const calls = new Map<string, ToolCallInfo>(knownCalls);
	// Projected entries may contain synthetic tool calls from context_edit
	// replacements; historical tool calls from the raw branch and actual tool
	// input captures stay authoritative.
	if (!authoritativeCalls) collectToolCallsInto(calls, entries, false);
	const activeReads = new Map<string, ReadState[]>();
	const edits: ContextEditEntryDraft[] = [];
	const seen = new Set<string>();

	const evict = (read: ReadState, reason: StaleReason): void => {
		if (seen.has(read.targetId)) return;
		seen.add(read.targetId);
		edits.push({
			type: "context_edit",
			targetId: read.targetId,
			replacement: { content: [{ type: "text", text: staleReadNotice(read.displayPath, reason) }] },
		});
	};

	for (const entry of entries) {
		const source = entry?.sourceEntry;
		const messages: any[] = Array.isArray(entry?.messages) ? entry.messages : [];
		for (const msg of messages) {
			if (msg?.role !== "toolResult" || !source?.id) continue;
			// File edits made through nested tool calls (for example in codemode)
			// modify the file even though only the parent result is in the transcript.
			const nestedEdits: Array<{ name?: string; rawPath?: string }> = [];
			const nestedCalls = Array.isArray(msg.nestedCalls?.calls) ? msg.nestedCalls.calls : [];
			for (const nested of nestedCalls) {
				if (nested?.status && nested.status !== "ok") continue;
				const recordedCall = typeof nested?.id === "string" ? calls.get(nested.id) : undefined;
				if (authoritativeCalls && !recordedCall) continue;
				const nestedName = recordedCall?.name ?? nested?.name;
				if (nestedName !== "edit" && nestedName !== "write") continue;
				const nestedRawPath = authoritativeCalls
					? toolPath(recordedCall?.arguments)
					: (toolPath(recordedCall?.arguments) ?? toolPath(nested?.arguments));
				if (nestedRawPath) nestedEdits.push({ name: nestedName, rawPath: nestedRawPath });
			}
			// Nested calls dropped beyond Pi's maxCalls are absent from nestedCalls;
			// the tool_result capture still associates them with the root call.
			if (typeof msg.toolCallId === "string") {
				for (const captured of capturedByRoot.get(msg.toolCallId) ?? []) {
					const capturedName = captured?.name;
					if (capturedName !== "edit" && capturedName !== "write") continue;
					const capturedRawPath = toolPath(captured?.arguments);
					if (capturedRawPath) nestedEdits.push({ name: capturedName, rawPath: capturedRawPath });
				}
			}
			for (const nestedEdit of nestedEdits) {
				const nestedPath = normalizeToolPath(nestedEdit.rawPath!, cwd, nestedEdit.name !== "write");
				for (const old of activeReads.get(nestedPath) ?? []) evict(old, "modified");
				activeReads.delete(nestedPath);
			}
			if (msg.isError === true) continue;
			const call = typeof msg.toolCallId === "string" ? calls.get(msg.toolCallId) : undefined;
			const name = call?.name ?? msg.toolName;
			const edited = editedTargets.has(source.id);
			// A replaced read result no longer carries content and cannot count as a
			// re-read. A replaced edit/write result still records a historical file
			// modification (for example after tool-output-prune shortened it).
			if (name === "read" && edited) continue;
			const rawPath = toolPath(call?.arguments);
			if (!rawPath) continue;
			// Edit resolves spelling variants; write creates the path as written.
			const path = normalizeToolPath(rawPath, cwd, name !== "write");
			if (name === "read") {
				const range = readRange(call?.arguments, msg);
				if (range.end !== null && range.end < range.start) continue;
				const reads = activeReads.get(path) ?? [];
				const remaining: ReadState[] = [];
				for (const old of reads) {
					if (coversRange(range, old.range)) evict(old, "reread");
					else remaining.push(old);
				}
				remaining.push({ targetId: source.id, displayPath: rawPath, range, readAt: readTimestamp(msg, source, call) });
				activeReads.set(path, remaining);
			} else if (name === "edit" || name === "write") {
				for (const old of activeReads.get(path) ?? []) evict(old, "modified");
				activeReads.delete(path);
			}
		}
	}
	for (const [path, reads] of activeReads) {
		for (const read of reads) {
			if (
				fileChangedAfter(path, read.readAt) ||
				rawPathChangedAfter(read.displayPath, cwd, read.readAt)
			) {
				evict(read, "modifiedOnDisk");
			}
		}
	}
	return edits;
}

function timeoutSignal(signal: AbortSignal, timeoutMs: number) {
	const controller = new AbortController();
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		controller.abort();
	}, timeoutMs);
	return {
		signal: AbortSignal.any([signal, controller.signal]),
		timedOut: () => timedOut,
		clear: () => clearTimeout(timer),
	};
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
	if (signal.aborted) return Promise.reject(new Error("handoff aborted"));
	return new Promise<T>((resolvePromise, rejectPromise) => {
		const onAbort = () => rejectPromise(new Error("handoff aborted"));
		signal.addEventListener("abort", onAbort, { once: true });
		promise.then(
			(value) => {
				signal.removeEventListener("abort", onAbort);
				resolvePromise(value);
			},
			(error) => {
				signal.removeEventListener("abort", onAbort);
				rejectPromise(error);
			},
		);
	});
}

// ============================================================================
// Extension entry point
// ============================================================================

export default function compactionPlus(pi: ExtensionAPI): void {
	const warnedDeadEnds = new Set<string>();
	// Pi omits nested-call arguments above its metadata size limits. Capture
	// successful nested file operations through tool_result so stale reads and
	// handoff file lists still see them when the record has only argumentsBytes.
	const capturedNestedCalls = new Map<string, CapturedNestedCall>();
	const capturedNestedParents = new Map<string, string>();
	// Nested call ids are <parent>/<n>; remember the root model call id while
	// the call runs, before bounded parent-link history can evict its ancestry.
	const capturedNestedRoots = new Map<string, string>();
	// A tool_call handler may mutate tool input before execution. The
	// tool_result event carries the input that actually ran, so keep the
	// effective path/range for top-level file tools by call id.
	const capturedToolInputs = new Map<string, ToolCallInfo>();
	const capturedReadStartedAt = new Map<string, number>();
	pi.on("tool_execution_start", async (event) => {
		try {
			if (!event?.parentToolCallId) {
				if (event?.toolName === "read" && typeof event.toolCallId === "string") {
					if (!capturedReadStartedAt.has(event.toolCallId) && capturedReadStartedAt.size >= 4096) {
						const oldest = capturedReadStartedAt.keys().next().value;
						if (oldest !== undefined) capturedReadStartedAt.delete(oldest);
					}
					capturedReadStartedAt.set(event.toolCallId, Date.now());
				}
				return;
			}
			if (typeof event.toolCallId !== "string") return;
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
	pi.on("session_before_compact", async (event, ctx) => {
		const model = ctx.model;
		if (!model) return;

		const prep = event.preparation;
		const settings = prep.settings ?? compactionSettings(pi, model);
		const window = effectiveContextWindow(ctx, model);
		const target = recoveryTarget(model, settings, event.reason, window);
		if (event.reason !== "manual") {
			const marker = findDeadEnd(event.branchEntries);
			if (marker && deadEndBlocks(marker, model, prep.tokensBefore, target, settings, window, event.reason)) {
				noticeDeadEnd(ctx, marker, warnedDeadEnds);
				abortRun(ctx);
				return { cancel: true };
			}
		}

		const messages = [...prep.messagesToSummarize, ...prep.turnPrefixMessages];
		if (messages.length === 0) return;
		const deadline = timeoutSignal(event.signal, HANDOFF_TIMEOUT_MS);
		try {
			const previousDoc = prep.previousSummary ? stripStoredHandoff(prep.previousSummary) : "";
			const serialized = serializeForHandoff(messages);
			if (!serialized.trim() && !previousDoc) return;
			const focus =
				typeof event.customInstructions === "string" ? event.customInstructions.trim().slice(0, 2000) : undefined;
			const prompt = buildHandoffPrompt(serialized, previousDoc, focus, model, window);
			const { doc, usage } = await requestHandoffDocument(ctx, model, prompt, deadline.signal);
			const capturedByRoot = groupCapturedNestedCalls(capturedNestedCalls, capturedNestedParents);
			const files = collectFileLists(
				prep,
				event.branchEntries,
				capturedNestedCalls,
				capturedByRoot,
				capturedToolInputs,
			);
			const summary = wrapHandoffDocument(doc, formatFilesBlock(files));
			const after = estimateAfterCompaction(prep, summary);
			if (!withinRecoveryTarget(event.reason, prep.tokensBefore, after, target)) {
				const failure =
					event.reason === "overflow"
						? "handoff не помещается в окно"
						: event.reason === "threshold"
							? "handoff не дал нужного запаса"
							: "handoff не уменьшил контекст";
				const message = `${failure} (${prep.tokensBefore} → ${after}, цель ≤ ${target})`;
				if (event.reason === "manual") {
					if (!event.signal.aborted) {
						ctx.ui.notify(`compaction-plus: ${message}; используется штатная компакция Pi`, "warning");
					}
					return;
				}
				if (event.signal.aborted) return;
				recordDeadEnd(
					pi,
					ctx,
					{
						tokensBefore: prep.tokensBefore,
						target,
						reserveTokens: settings.reserveTokens,
						keepRecentTokens: settings.keepRecentTokens,
						modelKey: modelKeyOf(model),
						contextWindow: window,
						reason: event.reason,
					},
					`compaction-plus: ${message}; автоматическая компакция остановлена, чтобы не зацикливаться. Уменьшите контекст, смените модель или выполните /compact вручную.`,
					warnedDeadEnds,
				);
				return { cancel: true };
			}
			return {
				compaction: {
					summary,
					firstKeptEntryId: prep.firstKeptEntryId,
					tokensBefore: prep.tokensBefore,
					usage,
					details: {
						version: 1,
						method: "handoff",
						readFiles: files.readFiles,
						modifiedFiles: files.modifiedFiles,
						messages: messages.length,
						reason: event.reason,
						tokensAfter: after,
						target,
					},
				},
			};
		} catch (err) {
			if (!event.signal.aborted) {
				const message = deadline.timedOut()
					? `handoff timed out after ${HANDOFF_TIMEOUT_MS / 1000}s`
					: err instanceof Error
						? err.message || err.name
						: String(err);
				if (event.reason === "manual") {
					ctx.ui.notify(`compaction-plus: ${message}; используется штатная компакция Pi`, "warning");
				}
			}
			return;
		} finally {
			deadline.clear();
		}
	});

	// Stock fallback is not guarded by session_before_compact. If it also fails to
	// create headroom, mark dead-end and stop the automatic loop after commit.
	pi.on("session_compact", async (event, ctx) => {
		try {
			if (event.fromExtension || event.reason === "manual") return;
			const model = ctx.model;
			if (!model) return;
			const before = event.compactionEntry?.tokensBefore;
			if (typeof before !== "number" || !Number.isFinite(before)) return;
			const after = estimateProjectionTokens(ctx);
			if (after === undefined) return;
			const settings = compactionSettings(pi, model);
			const window = effectiveContextWindow(ctx, model);
			const target = recoveryTarget(model, settings, event.reason, window);
			if (withinRecoveryTarget(event.reason, before, after, target)) return;
			const branch =
				typeof ctx.sessionManager.getBranch === "function" ? ctx.sessionManager.getBranch() : [];
			const existing = findDeadEnd(branch);
			if (existing && deadEndBlocks(existing, model, before, target, settings, window, event.reason)) {
				abortRun(ctx);
				return;
			}
			const failure =
				event.reason === "overflow"
					? "штатная компакция Pi не помещается в окно"
					: "штатная компакция Pi не дала нужного запаса";
			recordDeadEnd(
				pi,
				ctx,
				{
					tokensBefore: before,
					target,
					reserveTokens: settings.reserveTokens,
					keepRecentTokens: settings.keepRecentTokens,
					modelKey: modelKeyOf(model),
					contextWindow: window,
					reason: event.reason,
				},
				`compaction-plus: ${failure} (${before} → ${after}, цель ≤ ${target}); автоматическая компакция остановлена, чтобы не зацикливаться. Уменьшите контекст, смените модель или выполните /compact вручную.`,
				warnedDeadEnds,
			);
		} catch {
			// Never interfere with a committed compaction because the fallback check failed.
		}
	});

	// Stock fallback can also fail outright (for example, summarization request
	// errors). Without this guard Pi continues the run with an overfull context
	// and retries auto-compaction on every response.
	pi.on("session_compact_failed", async (event, ctx) => {
		try {
			if (event.aborted || event.willRetry || event.fromExtension || event.reason === "manual") return;
			const model = ctx.model;
			if (!model) return;
			const tokensBefore = currentContextTokens(ctx);
			if (tokensBefore === undefined) return;
			const settings = compactionSettings(pi, model);
			const window = effectiveContextWindow(ctx, model);
			const target = recoveryTarget(model, settings, event.reason, window);
			const branch =
				typeof ctx.sessionManager?.getBranch === "function" ? ctx.sessionManager.getBranch() : [];
			const existing = findDeadEnd(branch);
			if (existing && deadEndBlocks(existing, model, tokensBefore, target, settings, window, event.reason)) {
				abortRun(ctx);
				return;
			}
			const failure =
				event.reason === "overflow"
					? "штатная компакция Pi не помещается в окно"
					: "штатная компакция Pi завершилась ошибкой";
			const error =
				typeof event.errorMessage === "string" && event.errorMessage.trim()
					? ` (${event.errorMessage.trim().slice(0, 300)})`
					: "";
			recordDeadEnd(
				pi,
				ctx,
				{
					tokensBefore,
					target,
					reserveTokens: settings.reserveTokens,
					keepRecentTokens: settings.keepRecentTokens,
					modelKey: modelKeyOf(model),
					contextWindow: window,
					reason: event.reason,
				},
				`compaction-plus: ${failure}${error}; автоматическая компакция остановлена, чтобы не зацикливаться. Уменьшите контекст, смените модель или выполните /compact вручную.`,
				warnedDeadEnds,
			);
		} catch {
			// Never interfere with Pi's compaction error handling because the guard failed.
		}
	});

	// Rescue tier: a single tool result larger than the recovery band can never
	// fit into the next handoff. Spill its full text to a file and keep a notice.
	pi.on("tool_result", async (event, ctx) => {
		try {
			if (!event.parentToolCallId && typeof event.toolCallId === "string") {
				const name = event.toolName;
				const startedAt = name === "read" ? capturedReadStartedAt.get(event.toolCallId) : undefined;
				if (name === "read") capturedReadStartedAt.delete(event.toolCallId);
				if (name === "read" || name === "edit" || name === "write") {
					const input: any = event.input;
					if (input && typeof input === "object" && typeof input.path === "string" && input.path.trim()) {
						if (!capturedToolInputs.has(event.toolCallId) && capturedToolInputs.size >= 4096) {
							const oldest = capturedToolInputs.keys().next().value;
							if (oldest !== undefined) capturedToolInputs.delete(oldest);
						}
						const args: Record<string, unknown> = { path: input.path };
						if (name === "read") {
							if ("offset" in input) args.offset = input.offset;
							if ("limit" in input) args.limit = input.limit;
						}
						capturedToolInputs.set(event.toolCallId, {
							name,
							arguments: args,
							...(startedAt !== undefined ? { startedAt } : {}),
						});
					}
				}
			}
			// Nested calls (for example inside a codemode script) are not transcript
			// results; changing their content could break the calling tool. The
			// parent result is rescued instead when it reaches the transcript.
			if (event.parentToolCallId) {
				if (typeof event.toolCallId === "string") {
					if (!capturedNestedParents.has(event.toolCallId) && capturedNestedParents.size >= 4096) {
						const oldestParent = capturedNestedParents.keys().next().value;
						if (oldestParent !== undefined) capturedNestedParents.delete(oldestParent);
					}
					capturedNestedParents.set(event.toolCallId, event.parentToolCallId);
				}
				if (
					event.isError !== true &&
					(event.toolName === "edit" || event.toolName === "write" || event.toolName === "read") &&
					typeof event.toolCallId === "string" &&
					event.input &&
					typeof event.input === "object" &&
					typeof (event.input as any).path === "string"
				) {
					const rootId = capturedNestedRoots.get(event.toolCallId);
					rememberNestedCall(capturedNestedCalls, event.toolCallId, {
						name: event.toolName,
						arguments: { path: (event.input as any).path },
						...(rootId !== undefined ? { rootId } : {}),
					});
				}
				return;
			}
			const model = ctx.model;
			if (!model) return;
			const settings = compactionSettings(pi, model);
			if (!settings.enabled) return;
			const content = Array.isArray(event.content) ? event.content : [];
			const text = content
				.filter((block: any) => block?.type === "text" && typeof block.text === "string")
				.map((block: any) => block.text)
				.join("\n");
			if (!text || isProtectedToolResult(event, text)) return;
			const tokens = estimateTokens({
				role: "toolResult",
				toolCallId: event.toolCallId,
				toolName: event.toolName,
				content,
				isError: event.isError,
				timestamp: Date.now(),
			} as any);
			if (tokens <= recoveryTarget(model, settings, "threshold", effectiveContextWindow(ctx, model))) return;
			const file = spillFile(text);
			if (!file) return;
			const notice = `[Output too large (${tokens} tokens); full result text saved to ${file}. Read that file if needed.]`;
			const images = content.filter((block: any) => block?.type === "image");
			return { content: [{ type: "text", text: notice }, ...images] };
		} catch {
			// Never break a tool result because spill rescue failed.
		}
	});

	pi.on("turn_end", async (event, ctx) => {
		try {
			const branch =
				typeof ctx.sessionManager.getBranch === "function" ? ctx.sessionManager.getBranch() : [];
			const editedTargets = new Set<string>();
			const knownCalls = new Map<string, ToolCallInfo>();
			let rawBranchAvailable = false;
			for (const entry of branch) {
				if (entry?.type === "context_edit" && typeof entry.targetId === "string") {
					editedTargets.add(entry.targetId);
				}
				const messages = Array.isArray(entry?.messages)
					? entry.messages
					: entry?.type === "message" && entry.message
						? [entry.message]
						: [];
				if (entry?.type === "message" || Array.isArray(entry?.messages)) rawBranchAvailable = true;
				for (const message of messages) {
					if (message?.role !== "toolResult") continue;
					for (const nested of Array.isArray(message.nestedCalls?.calls) ? message.nestedCalls.calls : []) {
						if (typeof nested?.id === "string" && !knownCalls.has(nested.id)) {
							knownCalls.set(nested.id, { name: nested.name, arguments: nested.arguments });
						}
					}
				}
			}
			collectToolCallsInto(knownCalls, branch);
			for (const [id, call] of capturedToolInputs) knownCalls.set(id, call);
			const capturedByRoot = groupCapturedNestedCalls(capturedNestedCalls, capturedNestedParents);
			for (const [id, call] of capturedNestedCalls) knownCalls.set(id, call);

			const existing = Array.isArray(event.entries) ? event.entries : [];
			const taken = new Set(
				existing
					.filter((entry: any) => entry?.type === "context_edit")
					.map((entry: any) => entry.targetId),
			);
			// Drafts from earlier turn_end handlers replace their targets before ours
			// commit: a taken read no longer covers an older read.
			const plannedEdited = new Set([...editedTargets, ...taken]);
			const projection = ctx.sessionManager.buildSessionProjection();
			const entries = Array.isArray(projection.entries) ? projection.entries : [];
			// A null context_edit removes the projected message entirely. Restore the
			// raw tool result only for null-edited edit/write targets so their
			// historical modification still evicts older reads; null-edited reads are
			// skipped below because they remain in plannedEdited.
			const rawResults = new Map<string, any>();
			for (const entry of branch) {
				if (entry?.type === "message" && typeof entry.id === "string" && entry.message?.role === "toolResult") {
					rawResults.set(entry.id, entry.message);
				}
			}
			const history = entries.map((entry: any) => {
				const messages = Array.isArray(entry?.messages) ? entry.messages : [];
				const targetId = entry?.sourceEntry?.id;
				if (messages.length > 0 || typeof targetId !== "string") return entry;
				const raw = rawResults.get(targetId);
				return raw ? { ...entry, messages: [raw] } : entry;
			});
			const edits = planStaleReadEvictions(
				history,
				ctx.cwd,
				plannedEdited,
				knownCalls,
				capturedByRoot,
				rawBranchAvailable,
			);
			if (edits.length === 0) return;
			const fresh = edits.filter((edit) => !taken.has(edit.targetId));
			if (fresh.length === 0) return;
			return { entries: [...existing, ...fresh] };
		} catch {
			// Never interfere with a turn because stale-read cleanup failed.
		}
	});
}

// Exported for unit checks with node --experimental-strip-types.
export {
	DEAD_END_ENTRY,
	HANDOFF_TIMEOUT_MS,
	buildHandoffInstruction,
	buildHandoffPrompt,
	compactionSettings,
	estimateAfterCompaction,
	formatFilesBlock,
	planStaleReadEvictions,
	recoveryTarget,
	requestHandoffDocument,
	serializeForHandoff,
	stripStoredHandoff,
	summaryMaxTokensFor,
	timeoutSignal,
	withinRecoveryTarget,
	wrapHandoffDocument,
};
