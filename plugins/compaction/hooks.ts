// The plugin's hook on Durable's built-in compaction task (`CompactionTask`, pi-durable's CompactionHooks).
// `beforeCompact` runs after Durable selected the old prefix and before its summarizer asks a model:
//   - return { kind: "summary", summary } to use our own summary text instead of Durable's;
//   - return { kind: "decline" } to skip this compaction;
//   - return undefined to let the next hook, then Durable's summarizer, run.
//
// Our summary is a deterministic archive of the replaced prefix, with no extra model call. User and assistant text is
// kept verbatim, thinking is dropped, tool calls and results are condensed head+tail, and an earlier archive is carried
// forward without nesting. The archive is capped to a share of the model's context window. When it overflows, the
// oldest tool blocks are omitted (old omission markers fold into one cumulative marker) while user and assistant
// messages stay; only if those alone overflow are head and tail kept with a marker for what was cut.

import { type CompactionHooks, CompactionTask, hook } from "@earendil-works/pi-roam/v1/worker";

/** What Durable hands a `beforeCompact` hook: reason, replaced entries, model messages, first kept entry, instructions. */
export type Compaction = Parameters<CompactionHooks["beforeCompact"]>[0];

/** What our policy may answer; `undefined` leaves the compaction to the next hook and Durable. */
export type CompactionDecision = Awaited<ReturnType<CompactionHooks["beforeCompact"]>>;

type Message = Compaction["messages"][number];
type ContentBlock = { readonly type: string; readonly text?: string };
type ArchiveBlock = { readonly text: string; readonly tool: boolean };

/** Header of the archive; also recognized when an earlier archive is carried into the next compaction. */
const ARCHIVE_HEADER =
	"Earlier conversation archive: your own working context, not new user input. Build on prior work; " +
	"user and assistant messages below are verbatim, tool output is condensed.";

/** Fallback cap for the archive text when the model's context window is unknown. */
const DEFAULT_ARCHIVE_CHARS = 160_000;
const ARCHIVE_TOKENS_SHARE = 0.25;
const CHARS_PER_TOKEN = 4;
const TOOL_RESULT_MAX_CHARS = 2000;
const TOOL_ARGS_MAX_CHARS = 500;
/** Share of the kept room that stays at the start when condensing head+tail. */
const HEAD_SHARE = 0.6;

const PREVIOUS_SUMMARY_START = "<summary>\n";
const PREVIOUS_SUMMARY_END = "\n</summary>";
const OMISSION_PREFIX = "[... earlier tool traffic omitted: ";
const OMISSION_PATTERN = /^\[\.\.\. earlier tool traffic omitted: (\d+) blocks, (\d+) chars \.\.\.\]$/;
/** Label for a summary made before our archive (Durable's summarizer or another format), which has no blocks. */
const EARLIER_SUMMARY_LABEL = "[Earlier summary — older, may be outdated; later messages below are newer]";
/** Boundaries between blocks in a carried archive. */
const BLOCK_BOUNDARY =
	/\n\n(?=\[(?:User|Assistant)\]\n|\[Assistant tool call\] |\[Tool result(?: \(error\))?: |\[\.\.\. earlier tool traffic omitted: |\[Earlier summary\b)/;
/** Start of a block our archive already recognizes (so a carried earlier summary is labeled only once). */
const ARCHIVE_BLOCK_START =
	/^(?:\[(?:User|Assistant)\]\n|\[Assistant tool call\] |\[Tool result(?: \(error\))?: |\[\.\.\. earlier tool traffic omitted: |\[Earlier summary\b)/;

/** Archive cap for a model window: about a quarter of its tokens, at 4 characters per token. */
function archiveBudget(contextWindow: number | undefined): number {
	if (contextWindow === undefined) return DEFAULT_ARCHIVE_CHARS;
	return Math.max(4_000, Math.floor(contextWindow * ARCHIVE_TOKENS_SHARE * CHARS_PER_TOKEN));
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

/** Head+tail condense; the result is at most `maxChars`, marker included. */
function truncate(text: string, maxChars: number, label: string): string {
	if (text.length <= maxChars) return text;
	const marker = `\n[... ${label}: ${text.length} chars total ...]\n`;
	if (maxChars <= marker.length) return text.slice(0, maxChars);
	const room = maxChars - marker.length;
	const head = Math.ceil(room * HEAD_SHARE);
	return text.slice(0, head) + marker + text.slice(text.length - (room - head));
}

function isToolBlock(text: string): boolean {
	return text.startsWith("[Assistant tool call]") || text.startsWith("[Tool result");
}

function renderMessage(message: Message): ArchiveBlock[] {
	if (message.role === "system") return [];
	if (message.role === "user") {
		const text = contentText(message.content);
		return text.length === 0 ? [] : [{ text: `[User]\n${text}`, tool: false }];
	}
	if (message.role === "assistant") {
		const blocks: ArchiveBlock[] = [];
		for (const block of message.content) {
			if (block.type === "text") {
				if (block.text.trim().length > 0) blocks.push({ text: `[Assistant]\n${block.text}`, tool: false });
			} else if (block.type === "toolCall") {
				const args = JSON.stringify(block.arguments) ?? "{}";
				blocks.push({
					text: `[Assistant tool call] ${block.name}(${truncate(args, TOOL_ARGS_MAX_CHARS, "args truncated")})`,
					tool: true,
				});
			}
		}
		return blocks;
	}
	const header = `[Tool result${message.isError ? " (error)" : ""}: ${message.toolName}]`;
	const text = contentText(message.content);
	return [
		{
			text: text.length === 0 ? header : `${header}\n${truncate(text, TOOL_RESULT_MAX_CHARS, "truncated")}`,
			tool: true,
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

/** A carried archive split back into blocks, so overflow can drop old tool traffic without freezing the rest. */
function archivedBlocks(text: string): ArchiveBlock[] {
	const blocks: ArchiveBlock[] = [];
	for (const block of text.split(BLOCK_BOUNDARY)) {
		if (block.length === 0) continue;
		const labeled = ARCHIVE_BLOCK_START.test(block) ? block : `${EARLIER_SUMMARY_LABEL}\n${block}`;
		blocks.push({ text: labeled, tool: isToolBlock(labeled) });
	}
	return blocks;
}

function joinArchive(blocks: readonly ArchiveBlock[]): string {
	if (blocks.length === 0) return ARCHIVE_HEADER;
	return `${ARCHIVE_HEADER}\n\n${blocks.map((block) => block.text).join("\n\n")}`;
}

function archiveLength(blocks: readonly ArchiveBlock[]): number {
	let length = ARCHIVE_HEADER.length + 2 * blocks.length;
	for (const block of blocks) length += block.text.length;
	return length;
}

function parseOmission(text: string): { blocks: number; chars: number } | undefined {
	const match = OMISSION_PATTERN.exec(text);
	if (match === null) return undefined;
	return { blocks: Number(match[1]), chars: Number(match[2]) };
}

function omissionMarker(blocks: number, chars: number): ArchiveBlock {
	return { text: `${OMISSION_PREFIX}${blocks} blocks, ${chars} chars ...]`, tool: false };
}

/**
 * Fit the archive to budget: drop oldest tool blocks first and fold old omission markers into one;
 * truncate head+tail only if dialogue alone overflows.
 */
function fitArchive(blocks: readonly ArchiveBlock[], budgetChars: number): string {
	const full = joinArchive(blocks);
	if (full.length <= budgetChars) return full;
	const kept: ArchiveBlock[] = [];
	let markerIndex = -1;
	let droppedBlocks = 0;
	let droppedChars = 0;
	for (const block of blocks) {
		const omitted = parseOmission(block.text);
		if (omitted === undefined) {
			kept.push(block);
			continue;
		}
		if (markerIndex === -1) markerIndex = kept.length;
		droppedBlocks += omitted.blocks;
		droppedChars += omitted.chars;
	}
	const current = (): ArchiveBlock[] => {
		if (droppedBlocks === 0) return kept;
		const out = kept.slice();
		out.splice(Math.min(markerIndex, out.length), 0, omissionMarker(droppedBlocks, droppedChars));
		return out;
	};
	while (archiveLength(current()) > budgetChars) {
		const index = kept.findIndex((block) => block.tool);
		if (index === -1) break;
		const removed = kept.splice(index, 1)[0]!;
		if (markerIndex === -1) markerIndex = index;
		else if (index < markerIndex) markerIndex--;
		droppedBlocks++;
		droppedChars += removed.text.length;
	}
	return truncate(joinArchive(current()), budgetChars, "archive truncated");
}

function buildArchive(compaction: Compaction, budgetChars: number): string {
	const { entries, messages } = compaction;
	const carriesSummary = entries[0]?.kind === "pi.compaction" && messages[0]?.role === "user";
	const blocks: ArchiveBlock[] = [];
	let first = 0;
	if (carriesSummary) {
		first = 1;
		let earlier = unwrapSummary(contentText(messages[0].content));
		if (earlier.startsWith(ARCHIVE_HEADER)) earlier = earlier.slice(ARCHIVE_HEADER.length).trimStart();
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

/** The `beforeCompact` hook registered on Durable's `CompactionTask`. */
export const beforeCompact = hook(CompactionTask, {
	beforeCompact: async (compaction, api, context) => {
		const agent = await api.agent(context);
		const model =
			agent.model === undefined ? undefined : api.models.getModel(agent.model.provider, agent.model.modelId);
		return decideCompaction(compaction, archiveBudget(model?.contextWindow));
	},
});
