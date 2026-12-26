/* SPDX-License-Identifier: GPL-3.0-only */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/**
 * prompt-compact leans Pi's system prompt at its native inputs
 * (`systemPromptOptions`) rather than rewriting rendered XML:
 * - <tools> collapses to one line of active tool names;
 * - read/edit/write guidelines are dropped because they repeat what the tool
 *   JSON schemas already state (shell routing and PI_* hints stay native, so
 *   Pi's own grep/find/PowerShell conditionals keep working);
 * - engineering rules are appended to promptGuidelines (Pi formats and dedups).
 *
 * Never returns `systemPrompt` (forceSystemPrompt), so Pi keeps structured
 * sections and diffing, and other prompt hooks compose in any order.
 */
const QUALITY_RULES = [
  "Verify before claiming done: cite observed output that tests the claim; name what is unverified.",
  "After two failures of one check or a missed instruction, diagnose the root cause and fix it.",
  "Keep changes within the request; follow existing conventions; handle error paths/edge cases; propose extras, don't start them.",
  "Never pass off stubs, TODOs, or hidden errors as done; if blocked, name concrete options.",
];

export default function promptCompact(pi: ExtensionAPI): void {
  pi.on("before_agent_start", (event) => {
    const o = event.systemPromptOptions;
    if (o.customPrompt) return;
    const declared = o.selectedTools.filter((name: string) => !o.hiddenTools.includes(name));
    o.sections.tools = `Tools: ${declared.length ? declared.join(", ") : "(none)"}.`;
    for (const name of ["read", "edit", "write"]) delete o.toolGuidelines[name];
    o.promptGuidelines = [...o.promptGuidelines, ...QUALITY_RULES];
  });
}
