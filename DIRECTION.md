# Direction

We optimize what the model actually sees and pays for, not plugin code size.

Goal: higher ROI — faster, cheaper, smarter. Fewer turns, fewer wasted calls, higher cache hit rate, lower total input/output tokens, verified results.

## Approach

- Never duplicate in the system prompt what the model already receives in tool schemas / the request (e.g. listing tool names or descriptions in `<tools>`).
- Keep the current baseline prompt: 715 prompt tokens, `Tools are declared in the request.`, 5 short engineering rules.
- Any prompt candidate must be A/B-tested via `bench/` or `bench/tb/` before touching production, and applied only on explicit approval.

## Measurement

- `roi` telemetry: native Pi events -> per-session JSONL in `<agentDir>/roi/`, status line, `npm run roi` report.
- `bench/` — 10 deterministic behavioral tasks in fresh `AgentSession`s.
- `bench/tb/` — real Terminal-Bench tasks in Docker with upstream pytest.

## History

- 10 task A/B (`farm-16k/deepseek-v4.1-flash-free`): baseline 5/10, 99 calls, 2,469,978 tokens, 74% cache; candidate 4/10, 96 calls, 1,625,734 tokens (-34.2%), 65% cache. Candidate reverted at user request; `prompt/index.ts` stays at baseline.

- [x] 10 medium-hard Terminal-Bench tasks (v2 `blk` utilities, no timeouts): baseline 7/10, 799,695 tokens, 51% cache vs `blk` 10/10, 796,047 tokens (-0.5%), 62% cache, 186 vs 299 prompt tokens. Production tool set unchanged pending owner approval.
