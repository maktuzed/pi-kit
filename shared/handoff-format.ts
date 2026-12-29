/** SPDX-License-Identifier: GPL-3.0-only */

export const HANDOFF_FRAMING =
	"Context replaced. Below is your own working memory from a prior instance; first-person pronouns refer to it. Re-check Next Steps against the latest user message. Do not write another handoff unless asked; rely on previous work.";

export const HANDOFF_FORMAT = `Format override — ignore any section layout above and output ONLY a handoff document for another instance of yourself. No preamble, no first person ("I", "me", "my"); address the successor imperatively. It must allow seamless continuation without this conversation: exact file paths, symbol names, commands, test results, observed errors and decisions. No full file listings or line-numbered dumps, but preserve exact signatures, interfaces, constants and short critical snippets (up to 10 lines) needed to edit without re-reading. Never mention writing a handoff or summary as progress or next steps. Keep it concise (aim under 2500 words) so it finishes well within the token budget. Use this EXACT structure:

## Goal
[User's goal; multiple items if several]

## Constraints & Preferences
- [Constraints, conventions, or "None."]

## Progress
### Done
- [x] [Completed work with paths/results]
### In Progress
- [ ] [Current state]
### Pending
- [ ] [Remaining work]

## Failed Attempts
- [Only approaches, commands or edits that did NOT work and their exact error or failure reason; or "None so far."]

## Verified State
- [Commands/tests actually run with observed pass/fail results; what is currently broken or unverified]

## Key Decisions
- **[Decision]**: [Reason]

## Critical Context
[Exact paths, symbols, signatures, short critical snippets, commands, errors, data shapes needed to continue]

## Next Steps
1. [Concrete next action]`;
