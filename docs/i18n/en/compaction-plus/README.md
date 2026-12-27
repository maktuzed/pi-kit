# compaction-plus

<p align="center">🌐 <b>In 10 languages</b></p>
<p align="center">
<a href="../../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

Handoff compaction and live-context hygiene in one extension. No settings; tests via `npm test` from the repo root.

## 1. Handoff — `session_before_compact`

Calls Pi's public `compact()` with our 8-section template:

`Goal` -> `Constraints & Preferences` -> `Progress` -> `Failed Attempts` -> `Verified State` -> `Key Decisions` -> `Critical Context` -> `Next Steps`.

The template preserves exact signatures and short critical code fragments (up to 10 lines, no full listings), exact errors from failed attempts, and real verification results — so the successor neither repeats mistakes nor re-reads files blindly.

- **Summarizer input:** messages are not filtered by content; Pi clips each tool output to 2000 chars. The plugin only normalizes non-object `toolCall.arguments` to `{}` (otherwise `Object.entries` in Pi throws).
- **Call parameters:** `thinkingLevel: "low"`, 300s timeout, retry policy from `settings.retry`, one retry only on `generation hit the token cap`. Session `max` reasoning is not used — it consumed the token budget.
- **Result:** handoff framing before the summary text and `details.method: "handoff"` (plus native `readFiles` / `modifiedFiles`).
- **Fallback:** any failure quietly hands compaction to stock Pi (warning UI for manual `/compact`). Never cancels.

## 2. Context hygiene — `turn_end`

Runs only on `outcome === "completed"`. Targets already edited in the log or in incoming `event.entries` drafts are untouched; one target gets at most one draft per turn.

### Eviction of stale `read`

An old `read` result is replaced by a short notice with a specific reason when:
- the file was later changed by a successful `edit` or `write` (`modified`, including nested calls in `nestedCalls`);
- it was re-read later with a range covering the old one (`reread`; a partial `read` never evicts a full one);
- the file changed on disk after the read by `mtime`, or was deleted (`modifiedOnDisk` — checked only for reads still active).

Paths are canonicalized via `realpath` from `cwd` (relative paths, `~`, symlinks). Ranges account for Pi's output truncation.

### Pruning old command outputs

- `read` results are **excluded** — they are owned solely by eviction above. Protection window: ~40,000 tokens of outputs from the end of the log.
- Old outputs >= **50** tokens are replaced with `[Output truncated - N tokens; command: "..."]` plus the **last ~800 chars** of text. For `bash`, the tail keeps test summaries, `Command exited with code N`, and `Full output: <file>` (added by Pi for large outputs).
- Edits are ordered by **net token savings** (`source - replacement`); non-saving replacements are skipped. A batch commits at >= **20,000** net tokens saved and at most **120** edits per turn.
- Protected: `skill` calls, `SKILL.md` / `skills/*` paths (including nested calls), text with `<skill ...>`, and already-replaced notices.

## State and safety

Edit history is derived from the session log on every turn (stateless). One in-memory Map `capturedInputs` (FIFO, max 2048) holds effective `input` for `read`/`edit`/`write`/`skill`/`bash` — for when Pi omits large nested arguments or a `tool_call` hook mutates `input`. After `/reload` it is empty and refills as tools are called.

Never returns `cancel: true`, never calls `ctx.abort()`, never writes dead-end markers; internal errors are caught and never block a turn.
