# Direction

We optimize what the model actually sees and pays for, not plugin code size.

Goal: higher ROI — faster, cheaper, smarter. Fewer turns, fewer wasted calls, higher cache hit rate, lower total input/output tokens, verified results.

## Approach
- Never duplicate in the system prompt what the model already receives in tool schemas / the request (e.g. listing tool names or descriptions in `<tools>`).

1. **Measure first.** Add lightweight telemetry from Pi's native events (`message_end`, `turn_end`, `tool_result`, `session_before_compact`): tokens (input/output/cacheRead/cacheWrite), cache hit rate, turns, LLM calls, tool calls/errors, wasted reads, compactions. Log per session to `<agentDir>/roi/` and optionally show a compact status line.
2. **Change `prompt` based on data.** Candidate: omp-lite rules that save turns (direct entry, single-pass edits, cheapest covering verification) + tool-aware `<tools>` from `o.toolSnippets`. Keep native `systemPromptOptions`, no `forceSystemPrompt`, respect `customPrompt`.
3. **Compare before/after on real tasks.** Keep or revert by metrics, not by feel.

## Tasks

- [x] Telemetry module: `roi/index.ts` (per-session JSONL + `setStatus` summary).
- [x] Baseline: 715 prompt tokens (rules 158, tools 13, docs 18) + 221 tokens of 4 visible skill descriptions.
- [x] omp-lite `prompt` candidate tested A/B on `farm-16k/deepseek-v4.1-flash-free` (4 tasks): 12 vs 14 LLM calls, 34,297 vs 41,598 tokens, 4.7s vs 5.6s, cache hit 81% vs 89%. Reverted: +104 prompt tokens did not save turns.

- [x] Docker-backed Terminal-Bench mode (`bench/tb/`, 5 real tasks, upstream pytest): baseline 5/5, 20 calls, 81,504 tokens, 57% cache vs omp-lite 5/5, 22 calls, 96,521 tokens (+18.4%), 51% cache. Baseline kept.

- [x] 10 hard Terminal-Bench Docker tasks (no timeouts, full finish): baseline 5/10, 99 calls, 2,469,978 tokens, 74% cache; omp-lite 4/10, 96 calls, 1,625,734 tokens (-34.2%), 65% cache. omp-lite restored: large token savings at comparable pass rate.
