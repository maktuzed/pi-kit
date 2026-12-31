// The plugin's hook on Durable's built-in compaction task (`CompactionTask`, pi-durable's CompactionHooks).
// `beforeCompact` runs after Durable selected the old prefix and before its summarizer asks a model:
//   - return { kind: "summary", summary } to use our own summary text instead of Durable's;
//   - return { kind: "decline" } to skip this compaction;
//   - return undefined to let the next hook, then Durable's summarizer, run.
//
// Our summary is a deterministic archive of the replaced prefix, with no extra model call. User and assistant text is
// kept verbatim, thinking is dropped, tool calls and results are condensed head+tail, and an earlier summary is carried
// forward without nesting. The archive is capped to a share of the model's context window; if it overflows, head and
// tail are kept with a marker for what was cut.

import { type CompactionHooks, CompactionTask, hook } from "@earendil-works/pi-roam/v1/worker";

/** What Durable hands a `beforeCompact` hook: reason, replaced entries, model messages, first kept entry, instructions. */
export type Compaction = Parameters<CompactionHooks["beforeCompact"]>[0];

/** What our policy may answer; `undefined` leaves the compaction to the next hook and Durable. */
export type CompactionDecision = Awaited<ReturnType<CompactionHooks["beforeCompact"]>>;

type Message = Compaction["messages"][number];
type ContentBlock = { readonly type: string; readonly text?: string };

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

function renderMessage(message: Message): string {
	if (message.role === "system") return "";
	if (message.role === "user") {
		const text = contentText(message.content);
		return text.length === 0 ? "" : `[User]\n${text}`;
	}
	if (message.role === "assistant") {
		const parts: string[] = [];
		for (const block of message.content) {
			if (block.type === "text") {
				if (block.text.trim().length > 0) parts.push(`[Assistant]\n${block.text}`);
			} else if (block.type === "toolCall") {
				const args = JSON.stringify(block.arguments) ?? "{}";
				parts.push(`[Assistant tool call] ${block.name}(${truncate(args, TOOL_ARGS_MAX_CHARS, "args truncated")})`);
			}
		}
		return parts.join("\n\n");
	}
	const header = `[Tool result${message.isError ? " (error)" : ""}: ${message.toolName}]`;
	const text = contentText(message.content);
	return text.length === 0 ? header : `${header}\n${truncate(text, TOOL_RESULT_MAX_CHARS, "truncated")}`;
}

/** Inner text of a summary wrapped by Durable (`<summary>...</summary>`); unwrapped text stays as is. */
function unwrapSummary(text: string): string {
	const start = text.indexOf(PREVIOUS_SUMMARY_START);
	const end = text.lastIndexOf(PREVIOUS_SUMMARY_END);
	if (start === -1 || end <= start) return text;
	return text.slice(start + PREVIOUS_SUMMARY_START.length, end);
}

function buildArchive(compaction: Compaction, budgetChars: number): string {
	const { entries, messages } = compaction;
	const carriesSummary = entries[0]?.kind === "pi.compaction" && messages[0]?.role === "user";
	const parts: string[] = [];
	let first = 0;
	if (carriesSummary) {
		first = 1;
		let earlier = unwrapSummary(contentText(messages[0].content));
		if (earlier.startsWith(ARCHIVE_HEADER)) earlier = earlier.slice(ARCHIVE_HEADER.length).trimStart();
		if (earlier.length > 0) parts.push(earlier);
	}
	for (let index = first; index < messages.length; index++) {
		const rendered = renderMessage(messages[index]!);
		if (rendered.length > 0) parts.push(rendered);
	}
	const text = parts.length === 0 ? ARCHIVE_HEADER : `${ARCHIVE_HEADER}\n\n${parts.join("\n\n")}`;
	return truncate(text, budgetChars, "archive truncated");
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
