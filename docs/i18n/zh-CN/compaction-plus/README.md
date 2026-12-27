# compaction-plus

<p align="center">🌐 <b>10 种语言</b></p>
<p align="center">
<a href="../../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

一个扩展内完成 handoff 压缩与活上下文清理。无配置项；在仓库根目录运行 `npm test`。

## 1. Handoff — `session_before_compact`

调用 Pi 的公开 `compact()`，使用我们的 8 段模板：

`Goal` → `Constraints & Preferences` → `Progress` → `Failed Attempts` → `Verified State` → `Key Decisions` → `Critical Context` → `Next Steps`。

模板要求保留精确签名与关键代码片段（最多 10 行，不放完整文件）、失败尝试的准确错误以及真实检查结果 —— 让继任者既不重复错误，也不盲目重读文件。

- **摘要输入：**不按内容过滤消息；Pi 本身会把每个工具输出截断到 2000 字符。插件只将非对象 `toolCall.arguments` 规范为 `{}`（否则 Pi 的 `Object.entries` 会抛错）。
- **调用参数：**`thinkingLevel: "low"`、300 秒超时、来自 `settings.retry` 的重试策略；仅在 `generation hit the token cap` 时重试一次。不使用会话的 `max` 推理级别 —— 它会耗尽 token 预算。
- **结果：**摘要前的交接前言与 `details.method: "handoff"`（以及 Pi 原生的 `readFiles` / `modifiedFiles`）。
- **回退：**任何失败都静默交还给 Pi 默认压缩（手动 `/compact` 时显示 warning）。绝不取消。

## 2. 上下文清理 — `turn_end`

仅在 `outcome === "completed"` 时运行。日志中或传入的 `event.entries` 草稿里已替换的目标不再触碰；每个目标每轮最多一个草稿。

### 清除过期 `read`

在以下情况下，旧的 `read` 结果会被替换为带具体原因的短提示：
- 文件之后被成功的 `edit` 或 `write` 修改（`modified`，包括 `nestedCalls` 中的嵌套调用）；
- 之后被范围涵盖旧读的新 `read` 重读（`reread`；部分读取不会清除完整读取）；
- 读取后文件在磁盘上按 `mtime` 发生变化或被删除（`modifiedOnDisk` —— 仅检查仍处于活跃状态的读取）。

路径通过 `cwd` 的 `realpath` 规范化（相对路径、`~`、符号链接）。范围计算考虑了 Pi 的输出截断。

### 裁剪旧命令输出

- `read` 结果**不参与** —— 只由上方的清除逻辑管理。保护窗口约为日志末尾 **40,000** token 的输出。
- 大于等于 **50** token 的旧输出会被替换为 `[Output truncated - N tokens; command: "..."]` 加上文本**最后约 800 个字符**。对 `bash`，尾部保留测试摘要、`Command exited with code N` 与 `Full output: <文件>`（Pi 对大输出添加）。
- 按**净节省 token** 排序（`原文 − 替换`），无节省的替换会跳过。净节省 ≥ **20,000** token 且每轮不超过 **120** 处时提交。
- 受保护：`skill` 调用、`SKILL.md` / `skills/*` 路径（含嵌套调用）、含 `<skill ...>` 的文本以及已替换的提示。

## 状态与安全

每轮从会话日志推导编辑历史（无状态）。内存中只有一个 `capturedInputs` Map（FIFO，最多 2048 条），保存 `read`/`edit`/`write`/`skill`/`bash` 的有效 `input` —— 用于 Pi 省略大型嵌套参数或 `tool_call` 钩子修改 `input` 的情况。`/reload` 后清空，随工具调用重新填充。

从不返回 `cancel: true`，从不调用 `ctx.abort()`，不写死胡同标记；内部错误被捕获且不会阻塞回合。
