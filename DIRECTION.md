# Direction

We optimize what the model actually sees and pays for, not plugin code size.

Goal: higher ROI — faster, cheaper, smarter. Fewer turns, fewer wasted calls, higher cache hit rate, lower total input/output tokens, verified results.

## Approach

1. **Measure first.** Add lightweight telemetry from Pi's native events (`message_end`, `turn_end`, `tool_result`, `session_before_compact`): tokens (input/output/cacheRead/cacheWrite), cache hit rate, turns, LLM calls, tool calls/errors, wasted reads, compactions. Log per session to `<agentDir>/roi/` and optionally show a compact status line.
2. **Change `prompt` based on data.** Candidate: omp-lite rules that save turns (direct entry, single-pass edits, cheapest covering verification) + tool-aware `<tools>` from `o.toolSnippets`. Keep native `systemPromptOptions`, no `forceSystemPrompt`, respect `customPrompt`.
3. **Compare before/after on real tasks.** Keep or revert by metrics, not by feel.

## Tasks

- [x] Telemetry module: `roi/index.ts` (per-session JSONL + `setStatus` summary).
- [x] Baseline: 715 prompt tokens (rules 158, tools 13, docs 18) + 221 tokens of 4 visible skill descriptions.
- [x] omp-lite `prompt` candidate: 819 tokens (+104), tool-aware `<tools>`, fewer-turns rules.
- [x] Before/after: +104 tokens per call vs ~2.5k–20k tokens saved per avoided turn; kept if it removes >=1 turn/task (verify via `roi` telemetry).
