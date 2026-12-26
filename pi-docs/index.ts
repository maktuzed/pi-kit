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
 * pi-docs replaces Pi's <docs> prompt body with a blank stub and a one-line `pi`
 * skill listing. Using sections.docs (instead of a full systemPrompt override)
 * keeps Pi's native section diffs and composes with other prompt hooks in any order.
 * SKILL.md is cached outside the repo/agent extensions tree (never dirties a git
 * checkout) and rewritten only when content changes. Paths are resolved for the
 * running Pi, so a version update refreshes them on startup or /reload.
 */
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

export default function (pi: ExtensionAPI) {
  pi.on("resources_discover", () => {
    const skillFile = join(getAgentDir(), "cache", "pi-docs", "SKILL.md");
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

  pi.on("before_agent_start", (event) => {
    if (event.systemPromptOptions.customPrompt) return;
    event.systemPromptOptions.sections.docs = " ";
  });
}
