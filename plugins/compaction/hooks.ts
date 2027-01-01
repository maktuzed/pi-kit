// The plugin's hook on Durable's built-in compaction task (`CompactionTask`, pi-durable's CompactionHooks).
// `beforeCompact` runs after Durable selected the old prefix and before its summarizer asks a model:
//   - return { kind: "summary", summary } to use our own summary text instead of Durable's;
//   - return { kind: "decline" } to skip this compaction;
//   - return undefined to let the next hook, then Durable's summarizer, run.
//
// Our summary is a deterministic archive of the replaced prefix, with no extra model call. User text is kept verbatim
// and protected: user messages are never cut and are the last thing omitted when the archive cannot fit. Assistant
// text stays verbatim while it fits; on overflow old tool traffic, then older summaries and assistant replies are
// omitted before any user message. Kept tool traffic is capped so old calls and results do not crowd out the dialogue.
// Thinking is dropped, tool calls and results are condensed head+tail, and an earlier archive is carried forward
// without nesting. The archive is capped to a share of the model's context window minus the system prompt (sections
// and tools, including AGENTS.md), which stays in the system prompt and is never copied into the archive.

import { type CompactionHooks, CompactionTask, hook } from "@earendil-works/pi-roam/v1/worker";

/** What Durable hands a `beforeCompact` hook: reason, replaced entries, model messages, first kept entry, instructions. */
export type Compaction = Parameters<CompactionHooks["beforeCompact"]>[0];

/** What our policy may answer; `undefined` leaves the compaction to the next hook and Durable. */
export type CompactionDecision = Awaited<ReturnType<CompactionHooks["beforeCompact"]>>;

type Message = Compaction["messages"][number];
type ContentBlock = { readonly type: string; readonly text?: string };
type BlockKind = "user" | "assistant" | "tool" | "summary";
type KeptBlock = { readonly kind: BlockKind; readonly text: string };
type OmittedBlock = { readonly kind: "omitted"; readonly of: BlockKind; blocks: number; chars: number };
type ArchiveBlock = KeptBlock | OmittedBlock;

/** Header of the archive; also recognized when an earlier archive is carried into the next compaction. */
const ARCHIVE_HEADER =
	"Earlier conversation archive: your own working context, not new user input. Build on prior work; " +
	"user messages below are verbatim, tool output and older replies may be condensed or omitted.";

/** Fallback cap for the archive text when the model's context window is unknown. */
const DEFAULT_ARCHIVE_CHARS = 160_000;
const ARCHIVE_MIN_CHARS = 4_000;
const ARCHIVE_TOKENS_SHARE = 0.25;
const CHARS_PER_TOKEN = 4;
const TOOL_TRAFFIC_MAX_CHARS = 24_000;
const TOOL_RESULT_MAX_CHARS = 2000;
const TOOL_ARGS_MAX_CHARS = 500;
/** Share of the kept room that stays at the start when condensing head+tail. */
const HEAD_SHARE = 0.6;

const PREVIOUS_SUMMARY_START = "<summary>\n";
const PREVIOUS_SUMMARY_END = "\n</summary>";
const OMISSION_LABELS: Readonly<Record<BlockKind, string>> = {
	user: "user messages",
	assistant: "assistant replies",
	tool: "tool traffic",
	summary: "summary",
};
const OMISSION_KINDS: Readonly<Record<string, BlockKind>> = {
	"user messages": "user",
	"assistant replies": "assistant",
	"tool traffic": "tool",
	summary: "summary",
};
const OMISSION_LABEL_PATTERN = "tool traffic|assistant replies|summary|user messages";
const OMISSION_PATTERN = new RegExp(
	`^\\[\\.\\.\\. earlier (${OMISSION_LABEL_PATTERN}) omitted: (\\d+) blocks, (\\d+) chars \\.\\.\\.\\]$`,
);
/** Label for a summary made before our archive (Durable's summarizer or another format), which has no blocks. */
const EARLIER_SUMMARY_LABEL = "[Earlier summary — older, may be outdated; later messages below are newer]";
/** Boundaries between blocks in a carried archive. */
const BLOCK_BOUNDARY = new RegExp(
	`\\n\\n(?=\\[(?:User|Assistant)\\]\\n|\\[Assistant tool call\\] |\\[Tool result(?: \\(error\\))?: ` +
		`|\\[\\.\\.\\. earlier (?:${OMISSION_LABEL_PATTERN}) omitted: |\\[Earlier summary\\b)`,
);
/** Start of a block our archive already recognizes (so a carried earlier summary is labeled only once). */
const ARCHIVE_BLOCK_START = new RegExp(
	`^(?:\\[(?:User|Assistant)\\]\\n|\\[Assistant tool call\\] |\\[Tool result(?: \\(error\\))?: ` +
		`|\\[\\.\\.\\. earlier (?:${OMISSION_LABEL_PATTERN}) omitted: |\\[Earlier summary\\b)`,
);

/**
 * Archive cap for a model window: about a quarter of its tokens at 4 characters per token, minus the system prompt's
 * characters (sections and tools), so the archive plus the live system prompt stay within that share of the window.
 */
export function archiveBudget(contextWindow: number | undefined, systemChars = 0): number {
	const base =
		contextWindow === undefined
			? DEFAULT_ARCHIVE_CHARS
			: Math.floor(contextWindow * ARCHIVE_TOKENS_SHARE * CHARS_PER_TOKEN);
	return Math.max(ARCHIVE_MIN_CHARS, base - Math.max(0, systemChars));
}

function contentText(content: string | readonly ContentBlock[]): string {
	if (typeof content === "string") return content;
	const parts: string[] = [];
	for (const block of content) {
		if (block.type === "text") {
			if (block.text !== undefined) parts.push(block.text);
		} else if (block.type === "image") {
			parts.push("[image]");
		}
	}
	return parts.join("\n");
}

/** Characters of the current system prompt: replayed section texts plus serialized tools, as Pi Roam estimates it. */
export function systemPromptChars(messages: readonly Message[]): number {
	const content: string[] = [];
	const sections = new Map<string, string>();
	const tools = new Map<string, { name: string }>();
	for (const message of messages) {
		if (message.role !== "system") continue;
		const text = contentText(message.content);
		if (text.length > 0) content.push(text);
		for (const [key, value] of Object.entries(message.sections ?? {})) {
			if (value === null) sections.delete(key);
			else sections.set(key, value);
		}
		for (const tool of message.toolsRemoved ?? []) tools.delete(tool.name);
		for (const tool of message.toolsAdded ?? []) tools.set(tool.name, tool);
	}
	let chars = [...content, ...sections.values()].filter((part) => part.length > 0).join("\n\n").length;
	if (tools.size > 0) {
		const declarations = JSON.stringify([...tools.values()]);
		if (declarations !== undefined) chars += declarations.length;
	}
	return chars;
}

/** Head+tail condense; the result is at most `maxChars`, marker included. */
function truncate(text: string, maxChars: number, label: string): string {
	if (text.length <= maxChars) return text;
	const marker = `\n[... ${label}: ${text.length} chars total ...]\n`;
	if (maxChars <= marker.length) return text.slice(0, maxChars);
	const room = maxChars - marker.length;
	const head = Math.ceil(room * HEAD_SHARE);
	return text.slice(0, head) + marker + text.slice(text.length - (room - head));
}

function renderMessage(message: Message): ArchiveBlock[] {
	if (message.role === "system") return [];
	if (message.role === "user") {
		const text = contentText(message.content);
		return text.length === 0 ? [] : [{ kind: "user", text: `[User]\n${text}` }];
	}
	if (message.role === "assistant") {
		const blocks: ArchiveBlock[] = [];
		for (const block of message.content) {
			if (block.type === "text") {
				if (block.text.trim().length > 0) blocks.push({ kind: "assistant", text: `[Assistant]\n${block.text}` });
			} else if (block.type === "toolCall") {
				const args = JSON.stringify(block.arguments) ?? "{}";
				blocks.push({
					kind: "tool",
					text: `[Assistant tool call] ${block.name}(${truncate(args, TOOL_ARGS_MAX_CHARS, "args truncated")})`,
				});
			}
		}
		return blocks;
	}
	const header = `[Tool result${message.isError ? " (error)" : ""}: ${message.toolName}]`;
	const text = contentText(message.content);
	return [
		{
			kind: "tool",
			text: text.length === 0 ? header : `${header}\n${truncate(text, TOOL_RESULT_MAX_CHARS, "truncated")}`,
		},
	];
}

/** Inner text of a summary wrapped by Durable (`<summary>...</summary>`); unwrapped text stays as is. */
function unwrapSummary(text: string): string {
	const start = text.indexOf(PREVIOUS_SUMMARY_START);
	const end = text.lastIndexOf(PREVIOUS_SUMMARY_END);
	if (start === -1 || end <= start) return text;
	return text.slice(start + PREVIOUS_SUMMARY_START.length, end);
}

/** Drop the header of a carried archive, including a header from an earlier wording. */
function stripArchiveHeader(text: string): string {
	const newline = text.indexOf("\n");
	const firstLine = newline === -1 ? text : text.slice(0, newline);
	if (!firstLine.startsWith("Earlier conversation archive:")) return text;
	return newline === -1 ? "" : text.slice(newline + 1).trimStart();
}

function archivedBlock(raw: string): ArchiveBlock {
	const omitted = OMISSION_PATTERN.exec(raw);
	if (omitted !== null) {
		const of = OMISSION_KINDS[omitted[1]!];
		if (of !== undefined) {
			return { kind: "omitted", of, blocks: Number(omitted[2]), chars: Number(omitted[3]) };
		}
	}
	if (raw.startsWith("[User]\n")) return { kind: "user", text: raw };
	if (raw.startsWith("[Assistant]\n")) return { kind: "assistant", text: raw };
	if (raw.startsWith("[Assistant tool call] ") || raw.startsWith("[Tool result")) return { kind: "tool", text: raw };
	return {
		kind: "summary",
		text: ARCHIVE_BLOCK_START.test(raw) ? raw : `${EARLIER_SUMMARY_LABEL}\n${raw}`,
	};
}

/** A carried archive split back into blocks, so overflow can omit old traffic without freezing the rest. */
function archivedBlocks(text: string): ArchiveBlock[] {
	const blocks: ArchiveBlock[] = [];
	for (const block of text.split(BLOCK_BOUNDARY)) {
		if (block.length > 0) blocks.push(archivedBlock(block));
	}
	return blocks;
}

function blockText(block: ArchiveBlock): string {
	if (block.kind !== "omitted") return block.text;
	return `[... earlier ${OMISSION_LABELS[block.of]} omitted: ${block.blocks} blocks, ${block.chars} chars ...]`;
}

function joinArchive(blocks: readonly ArchiveBlock[]): string {
	if (blocks.length === 0) return ARCHIVE_HEADER;
	return `${ARCHIVE_HEADER}\n\n${blocks.map(blockText).join("\n\n")}`;
}

function archiveLength(blocks: readonly ArchiveBlock[]): number {
	let length = ARCHIVE_HEADER.length + 2 * blocks.length;
	for (const block of blocks) length += blockText(block).length;
	return length;
}

/** Characters of kept tool call and result blocks, omission markers excluded. */
function toolTrafficChars(blocks: readonly ArchiveBlock[]): number {
	let chars = 0;
	for (const block of blocks) if (block.kind === "tool") chars += block.text.length;
	return chars;
}

/** Fold all omission markers of each kind into its earliest marker, adding up their counters. */
function foldMarkers(blocks: readonly ArchiveBlock[]): ArchiveBlock[] {
	const folded: ArchiveBlock[] = [];
	const markers = new Map<BlockKind, OmittedBlock>();
	for (const block of blocks) {
		if (block.kind !== "omitted") {
			folded.push(block);
			continue;
		}
		const existing = markers.get(block.of);
		if (existing !== undefined) {
			existing.blocks += block.blocks;
			existing.chars += block.chars;
			continue;
		}
		const marker: OmittedBlock = { ...block };
		markers.set(block.of, marker);
		folded.push(marker);
	}
	return folded;
}

/** Omit the oldest kept block of `kind` and record it in that kind's omission marker. */
function dropOldest(kept: ArchiveBlock[], kind: BlockKind): boolean {
	const index = kept.findIndex((block) => block.kind === kind);
	if (index === -1) return false;
	const removed = kept[index]!;
	if (removed.kind === "omitted") return false;
	const markerAt = kept.findIndex((block) => block.kind === "omitted" && block.of === kind);
	if (markerAt === -1) {
		kept.splice(index, 1, { kind: "omitted", of: kind, blocks: 1, chars: removed.text.length });
		return true;
	}
	const marker = kept[markerAt] as OmittedBlock;
	marker.blocks += 1;
	marker.chars += removed.text.length;
	if (markerAt > index) {
		kept.splice(markerAt, 1);
		kept.splice(index, 1, marker);
	} else {
		kept.splice(index, 1);
	}
	return true;
}

/**
 * Fit the archive to budget without ever cutting a user message: omit oldest tool traffic above its cap and then for
 * the budget, then older summaries and assistant replies, then oldest user messages (with a marker) only while more
 * than one user message is left. The newest user message always stays whole, even if it alone exceeds the budget.
 */
function fitArchive(blocks: readonly ArchiveBlock[], budgetChars: number): string {
	const kept = foldMarkers(blocks);
	while (toolTrafficChars(kept) > TOOL_TRAFFIC_MAX_CHARS) {
		if (!dropOldest(kept, "tool")) break;
	}
	while (archiveLength(kept) > budgetChars) {
		if (dropOldest(kept, "tool")) continue;
		const disposable = kept.findIndex((block) => block.kind === "summary" || block.kind === "assistant");
		if (disposable !== -1) {
			const block = kept[disposable]!;
			if (block.kind !== "omitted") dropOldest(kept, block.kind);
			continue;
		}
		let users = 0;
		for (const block of kept) if (block.kind === "user") users++;
		if (users <= 1) break;
		dropOldest(kept, "user");
	}
	return joinArchive(kept);
}

function buildArchive(compaction: Compaction, budgetChars: number): string {
	const { entries, messages } = compaction;
	const carriesSummary = entries[0]?.kind === "pi.compaction" && messages[0]?.role === "user";
	const blocks: ArchiveBlock[] = [];
	let first = 0;
	if (carriesSummary) {
		first = 1;
		const earlier = stripArchiveHeader(unwrapSummary(contentText(messages[0].content)));
		if (earlier.length > 0) blocks.push(...archivedBlocks(earlier));
	}
	for (let index = first; index < messages.length; index++) {
		blocks.push(...renderMessage(messages[index]!));
	}
	return fitArchive(blocks, budgetChars);
}

/**
 * Our compaction decision: a deterministic archive of the replaced prefix. `budgetChars` caps the archive text
 * (default used when the model window is unknown).
 */
export function decideCompaction(compaction: Compaction, budgetChars = DEFAULT_ARCHIVE_CHARS): CompactionDecision {
	return { kind: "summary", summary: buildArchive(compaction, budgetChars) };
}

/** System messages of the active history, applying the newest edit of each entry (the baseline omits old ones). */
function activeSystemMessages(entries: readonly Compaction["entries"][number][]): Message[] {
	const edits = new Map(entries.flatMap((entry) => entry.edits ?? []).map((edit) => [edit.target, edit] as const));
	const messages: Message[] = [];
	for (const entry of entries) {
		const edit = edits.get(entry.id);
		if (edit?.action === "omit") continue;
		const model = edit?.action === "replace" ? edit.messages : entry.model;
		for (const message of model ?? []) if (message.role === "system") messages.push(message);
	}
	return messages;
}

/** The `beforeCompact` hook registered on Durable's `CompactionTask`. */
export const beforeCompact = hook(CompactionTask, {
	beforeCompact: async (compaction, api, context) => {
		const agent = await api.agent(context);
		const model =
			agent.model === undefined ? undefined : api.models.getModel(agent.model.provider, agent.model.modelId);
		// Durable passes the replaced prefix, not the kept tail; scan the active history for the system prompt in effect.
		const head = compaction.entries[0];
		const query =
			head?.head === undefined
				? ({ order: "ascending" } as const)
				: ({ order: "ascending", minEntryId: head.head } as const);
		let page = await api.entries(query, 256, undefined, context);
		const entries = [...page.items];
		while (page.next !== undefined) {
			page = await api.entries(query, 256, page.next, context);
			entries.push(...page.items);
		}
		const systemChars = systemPromptChars(activeSystemMessages(entries));
		return decideCompaction(compaction, archiveBudget(model?.contextWindow, systemChars));
	},
});
