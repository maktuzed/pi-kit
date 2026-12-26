/* SPDX-License-Identifier: GPL-3.0-only */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/**
 * prompt-compact keeps Pi's default system prompt lean without replacing it wholesale:
 * - collapses <tools> to one line generated from the active tools;
 * - replaces Pi's default rule bullets that duplicate tool JSON schemas with compact
 *   equivalents, preserving any custom tool / prompt guidelines and adding delivery
 *   verification rules.
 *
 * Docs stripping and the `pi` skill live in pi-docs. The two extensions touch disjoint
 * sections, so their before_agent_start rewrites commute and work in either load order.
 */

/** Default Pi 1.11 rule bullets duplicated by tool schemas or replaced by compact variants. */
const PI_DEFAULT_RULES = new Set([
  "Use bash for file operations like ls, rg, find",
  "Use PowerShell for file operations like listing, searching, and finding files",
  "Use bash or PowerShell for file operations like listing, searching, and finding files",
  "Use read to examine files instead of cat or sed.",
  "You can inspect PI_* environment variables for current model and session details.",
  "Use edit for targeted changes. Batch changes to one file in a single call.",
  "Each edits[].oldText must exactly and uniquely match the original file. Keep matches short and non-overlapping; merge nearby changes without including large unchanged regions.",
  "Use write only for new files or complete rewrites.",
  "Be concise in your responses",
  "Show file paths clearly when working with files",
]);

/** Engineering discipline borrowed from veschin/pi-hifi and opencode-agents/_coder. */
const QUALITY_RULES = [
  "Verify before claiming done: cite observed output that tests the claim; name what is unverified.",
  "After two failures of one check or a missed instruction, diagnose the root cause and fix it.",
  "Keep changes within the request; follow existing conventions; handle error paths/edge cases; propose extras, don't start them.",
  "Never pass off stubs, TODOs, or hidden errors as done; if blocked, name concrete options.",
];

interface PromptOptions {
  customPrompt?: string;
  selectedTools?: string[];
  hiddenTools?: string[];
  toolSnippets?: Record<string, string>;
}

function buildCompactRules(tools: string[]): string[] {
  const has = (name: string) => tools.includes(name);
  const hasBash = has("bash");
  const hasPowerShell = has("powershell");
  const hasShell = hasBash || hasPowerShell;
  const hasDedicatedSearch = has("grep") || has("find") || has("ls");
  const shell = hasBash ? "bash" : hasPowerShell ? "PowerShell" : "";
  const rules: string[] = [];

  if (has("read")) {
    if (hasShell && !hasDedicatedSearch) {
      rules.push(
        shell === "bash"
          ? "Use read instead of cat/sed; bash for ls/rg/find."
          : `Use read instead of cat/sed; ${shell} for file operations.`,
      );
    } else {
      rules.push("Use read instead of cat/sed.");
    }
  } else if (hasShell && !hasDedicatedSearch) {
    rules.push(shell === "bash" ? "Use bash for ls/rg/find." : `Use ${shell} for file operations.`);
  }

  const hasEdit = has("edit");
  const hasWrite = has("write");
  if (hasEdit && hasWrite) {
    rules.push("Use edit for targeted changes; write only new files or complete rewrites.");
  } else if (hasEdit) {
    rules.push("Use edit for targeted changes.");
  } else if (hasWrite) {
    rules.push("Use write only new files or complete rewrites.");
  }

  if (hasShell) rules.push("Use PI_* env vars for model/session details.");
  rules.push("Be concise; show file paths.");
  return rules;
}

function compactSystemPrompt(prompt: string, options: PromptOptions): string {
  // A user-supplied custom prompt opts out of Pi's default sections.
  if (options.customPrompt) return prompt;

  const selectedTools = Array.isArray(options.selectedTools) ? options.selectedTools : [];
  const hiddenTools = new Set(Array.isArray(options.hiddenTools) ? options.hiddenTools : []);
  const declaredTools = selectedTools.filter((name) => !hiddenTools.has(name));
  const toolSnippets = options.toolSnippets ?? {};
  const visibleTools = declaredTools.filter((name) => Boolean(toolSnippets[name]));

  if (prompt.includes("<tools>")) {
    const toolsBody = `Tools: ${visibleTools.length > 0 ? visibleTools.join(", ") : "(none)"}.`;
    prompt = prompt.replace(/<tools>\n[\s\S]*?\n<\/tools>/, `<tools>\n${toolsBody}\n</tools>`);
  }

  const rulesMatch = prompt.match(/<rules>\n([\s\S]*?)\n<\/rules>/);
  if (rulesMatch) {
    const routingRules = buildCompactRules(declaredTools);
    const ownedRules = new Set([...routingRules, ...QUALITY_RULES]);
    const existingRules = rulesMatch[1]
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => (line.startsWith("- ") ? line.slice(2).trim() : line))
      .filter(Boolean);
    const extras = existingRules.filter((rule) => !PI_DEFAULT_RULES.has(rule) && !ownedRules.has(rule));

    const seen = new Set<string>();
    const lines: string[] = [];
    for (const rule of [...routingRules, ...extras, ...QUALITY_RULES]) {
      if (seen.has(rule)) continue;
      seen.add(rule);
      lines.push(`- ${rule}`);
    }
    prompt = prompt.replace(rulesMatch[0], `<rules>\n${lines.join("\n")}\n</rules>`);
  }

  return prompt;
}

export default function (pi: ExtensionAPI) {
  pi.on("before_agent_start", (event) => {
    const next = compactSystemPrompt(event.systemPrompt, event.systemPromptOptions);
    if (next !== event.systemPrompt) {
      return { systemPrompt: next };
    }
  });
}
