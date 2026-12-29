/* SPDX-License-Identifier: GPL-3.0-only */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  getAgentDir,
  getDocsPath,
  getExamplesPath,
  getReadmePath,
  type ExtensionAPI,
} from "@earendil-works/pi-coding-agent";
import { promptSkillFile } from "../lib/config.ts";
import { errorMessage, trace } from "../lib/trace.ts";

/**
 * prompt — lean system prompt and on-demand Pi docs in one plugin.
 * - before_agent_start edits systemPromptOptions directly (no XML regex, never
 *   returns systemPrompt/forceSystemPrompt): <tools> becomes one constant line,
 *   the schema-duplicated edit guideline is dropped (read vs cat/sed and write
 *   scope warnings stay), five short engineering rules are appended, and <docs>
 *   shrinks to a pointer to the `pi` skill. customPrompt is left untouched.
 *   When the declared tool set is exactly `["bash"]` or `["read", "bash"]`, the
 *   lean `blk-*` contract replaces tools/rules/docs and skips the skill list;
 *   `read` is reserved for image files so pasted images keep working.
 * - resources_discover registers a one-line `pi` skill whose SKILL.md lives in
 *   <agentDir>/cache/prompt/SKILL.md (outside git checkouts) and is written only
 *   when content changes.
 */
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
  "Two tools: bash and read. Run the blk-* utilities in PATH from bash for all text file work; never call edit/write/grep/find tools, and never use read for text files. Use read only for image files.",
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

function leanProfile(o: { selectedTools?: string[]; hiddenTools?: string[] }): "bash" | "bash-read" | undefined {
  const hidden = new Set(o.hiddenTools ?? []);
  const declared = (o.selectedTools ?? []).filter((name) => !hidden.has(name));
  if (declared.length === 1 && declared[0] === "bash") return "bash";
  if (declared.length === 2 && declared.includes("bash") && declared.includes("read")) return "bash-read";
  return undefined;
}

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
  });

  pi.on("resources_discover", () => {
    const skillFile = promptSkillFile(getAgentDir());
    const content = renderSkill();
    try {
      if (readFileSync(skillFile, "utf8") === content) return { skillPaths: [skillFile] };
    } catch (error) {
      const missing = typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
      if (!missing) trace("prompt", `pi skill cache read: ${errorMessage(error)}`);
    }
    mkdirSync(dirname(skillFile), { recursive: true });
    writeFileSync(skillFile, content, "utf8");
    trace("prompt", `wrote pi skill cache ${skillFile}`);
    return { skillPaths: [skillFile] };
  });
}
