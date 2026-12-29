/* SPDX-License-Identifier: GPL-3.0-only */
import {
	getDocsPath,
	getExamplesPath,
	getReadmePath,
	type BeforeAgentStartEvent,
} from "@earendil-works/pi-coding-agent";

type PromptOptions = BeforeAgentStartEvent["systemPromptOptions"];

const RULES = [
	"Verify done with observed output; never pass off stubs or hidden errors as done.",
	"Read a file before editing it.",
	"Batch independent tool calls in one turn.",
	"After two failures, diagnose the root cause before retrying.",
	"Stay in scope and match conventions; propose extras, don't start them.",
];

const BLK_COMMANDS = [
	"blk-read <path|-> [--offset N --limit N --max-bytes N --json] (stdin with -; stdout=data; notice on stderr)",
	"blk-edit <path> --old <text> --new <text> [--dry-run] [--json]",
	"blk-write <path> (stdin; --backup)",
	"blk-find <glob> [root] [--type f|d] [--hidden] (sorted)",
	"blk-grep <pattern> [root] [-i -l -n --json --max-count N --hidden]",
	"`blk-toolkit.sh help` lists all flags; commands accept --help. Exit: 0 ok, 1 no match or runtime/IO error, 2 bad args/missing or ambiguous target (all grep errors).",
	"Work efficiently; report the result and its path.",
];

const BLK_CONTRACT = [
	"Only one tool: bash. Run the blk-* utilities in PATH from it; never call read/edit/write/grep/find tools.",
	...BLK_COMMANDS,
].join("\n");

const BLK_READ_CONTRACT = [
	"Two tools: bash and read. Run the blk-* utilities in PATH from bash for all text file work; never call read/edit/write/grep/find tools, and never use read for text files. Use read only for image files.",
	...BLK_COMMANDS,
].join("\n");

const BASH_RULES = [
	"- Use bash for everything; blk-* replace cat/sed/rg/edit/write.",
	"- Verify with observed output; blk-read before blk-edit; batch independent calls.",
	"- Follow the task literally: write every requested file to its stated path and verify it.",
	"- After two failures, diagnose the root cause; stay in scope, propose extras.",
].join("\n");

const BASH_READ_RULES = [
	"- Use bash for everything except images: read only shows image files, never text; blk-* replace cat/sed/rg/edit/write.",
	"- Verify with observed output; blk-read before blk-edit; batch independent calls.",
	"- Follow the task literally: write every requested file to its stated path and verify it.",
	"- After two failures, diagnose the root cause; stay in scope, propose extras.",
].join("\n");

export type PromptProfile = "bash" | "bash-read";

export function leanProfile(o: { selectedTools?: string[]; hiddenTools?: string[] }): PromptProfile | undefined {
	const hidden = new Set(o.hiddenTools ?? []);
	const declared = (o.selectedTools ?? []).filter((name) => !hidden.has(name));
	if (declared.length === 1 && declared[0] === "bash") return "bash";
	if (declared.length === 2 && declared.includes("bash") && declared.includes("read")) return "bash-read";
	return undefined;
}

/** Mutate Pi's structured prompt options for the selected profile. */
export function applyPromptOptions(o: PromptOptions): void {
	if (o.customPrompt) return;
	const lean = leanProfile(o);
	if (lean) {
		o.sections.tools = lean === "bash-read" ? BLK_READ_CONTRACT : BLK_CONTRACT;
		o.sections.rules = lean === "bash-read" ? BASH_READ_RULES : BASH_RULES;
		o.sections.docs = `Pi docs: ${getDocsPath()} (read only for harness questions).`;
		o.skills = [];
		return;
	}
	o.sections.tools = "Tools are declared in the request.";
	o.sections.docs = 'Pi docs: use the "pi" skill before working on Pi itself.';
	delete o.toolGuidelines.edit;
	o.promptGuidelines = [...o.promptGuidelines, ...RULES];
}

export function renderSkill(): string {
	return `---
name: pi
description: Use when the user asks about pi itself or how to customize it — config, models, extensions, skills, themes, TUI, SDK, providers, MCP, codemode.
---
# Pi docs
Never answer about pi or change its harness from memory: first read the relevant installed doc and follow task-relevant cross-links. Exception: a live check alone answers a question about current state (then say: \`Skipped docs: live state answered this\`).

- Main doc: ${getReadmePath()}
- Docs dir (resolve \`docs/...\` here, not cwd): ${getDocsPath()}
- Examples dir (resolve \`examples/...\` here): ${getExamplesPath()}

Map: extensions → extensions.md (+ examples/extensions/), config/settings → settings.md + configuration.md, models/providers → models.md + custom-provider.md, skills → skills.md, themes → themes.md, TUI/keys → tui.md + keybindings.md, SDK → sdk.md, packages → packages.md, env vars → environment-variables.md, MCP → mcp.md, compaction → compaction.md, codemode → codemode.md.
Before editing pi config/extensions, read the matching doc and verify the result live.
`;
}
