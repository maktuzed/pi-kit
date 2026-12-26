/* SPDX-License-Identifier: GPL-3.0-only */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  getAgentDir,
  getDocsPath,
  getExamplesPath,
  getReadmePath,
  type ExtensionAPI,
} from "@earendil-works/pi-coding-agent";

/**
 * prompt — lean system prompt and on-demand Pi docs in one plugin.
 * - before_agent_start edits systemPromptOptions directly (no XML regex, never
 *   returns systemPrompt/forceSystemPrompt): <tools> becomes one constant line,
 *   schema-duplicated read/edit/write guidelines go away, four engineering rules
 *   are appended, and <docs> shrinks to a pointer to the `pi` skill. customPrompt
 *   and foreign rules are left untouched.
 * - resources_discover registers a one-line `pi` skill whose SKILL.md lives in
 *   <agentDir>/cache/prompt/SKILL.md (outside git checkouts) and is written only
 *   when content changes.
 */
const QUALITY_RULES = [
  "Verify done with observed output; name what is unverified.",
  "After two failures or a missed instruction, diagnose the root cause.",
  "Stay in scope and match conventions; propose extras, don't start them.",
  "No stubs or hidden errors as done; if blocked, name concrete options.",
];

function renderSkill(): string {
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

export default function prompt(pi: ExtensionAPI): void {
  pi.on("before_agent_start", (event) => {
    const o = event.systemPromptOptions;
    if (o.customPrompt) return;
    o.sections.tools = "Tools are declared in the request.";
    o.sections.docs = 'Pi docs: use the "pi" skill before working on Pi itself.';
    for (const name of ["read", "edit", "write"]) delete o.toolGuidelines[name];
    o.promptGuidelines = [...o.promptGuidelines, ...QUALITY_RULES];
  });

  pi.on("resources_discover", () => {
    const skillFile = join(getAgentDir(), "cache", "prompt", "SKILL.md");
    const content = renderSkill();
    try {
      if (readFileSync(skillFile, "utf8") === content) return { skillPaths: [skillFile] };
    } catch {
      // Not cached yet.
    }
    mkdirSync(dirname(skillFile), { recursive: true });
    writeFileSync(skillFile, content, "utf8");
    return { skillPaths: [skillFile] };
  });
}
