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

/** Mutate Pi's structured prompt options for the default tool set. */
export function applyPromptOptions(o: PromptOptions): void {
	if (o.customPrompt) return;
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
