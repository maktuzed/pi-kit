# TZ.md — 技术规格说明

<p align="center">🌐 <b>50 种语言</b></p>
<p align="center">
<a href="../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a> <a href="../hi/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="hi" title="हिन्दी"/></a> <a href="../bn/README.md"><img src="https://flagcdn.com/w80/bd.png" width="42" alt="bn" title="বাংলা"/></a> <a href="../ar/README.md"><img src="https://flagcdn.com/w80/sa.png" width="42" alt="ar" title="العربية"/></a> <a href="../id/README.md"><img src="https://flagcdn.com/w80/id.png" width="42" alt="id" title="Bahasa Indonesia"/></a> <a href="../ur/README.md"><img src="https://flagcdn.com/w80/pk.png" width="42" alt="ur" title="اردو"/></a> <a href="../vi/README.md"><img src="https://flagcdn.com/w80/vn.png" width="42" alt="vi" title="Tiếng Việt"/></a> <a href="../fa/README.md"><img src="https://flagcdn.com/w80/ir.png" width="42" alt="fa" title="فارسی"/></a> <a href="../sw/README.md"><img src="https://flagcdn.com/w80/ke.png" width="42" alt="sw" title="Kiswahili"/></a> <a href="../mr/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="mr" title="मराठी"/></a> <a href="../te/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="te" title="తెలుగు"/></a> <a href="../ta/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="ta" title="தமிழ்"/></a> <a href="../pa/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="pa" title="ਪੰਜਾਬੀ"/></a> <a href="../gu/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="gu" title="ગુજરાતી"/></a> <a href="../th/README.md"><img src="https://flagcdn.com/w80/th.png" width="42" alt="th" title="ไทย"/></a> <a href="../fil/README.md"><img src="https://flagcdn.com/w80/ph.png" width="42" alt="fil" title="Filipino"/></a> <a href="../ms/README.md"><img src="https://flagcdn.com/w80/my.png" width="42" alt="ms" title="Bahasa Melayu"/></a> <a href="../pl/README.md"><img src="https://flagcdn.com/w80/pl.png" width="42" alt="pl" title="Polski"/></a> <a href="../nl/README.md"><img src="https://flagcdn.com/w80/nl.png" width="42" alt="nl" title="Nederlands"/></a> <a href="../it/README.md"><img src="https://flagcdn.com/w80/it.png" width="42" alt="it" title="Italiano"/></a> <a href="../sv/README.md"><img src="https://flagcdn.com/w80/se.png" width="42" alt="sv" title="Svenska"/></a> <a href="../no/README.md"><img src="https://flagcdn.com/w80/no.png" width="42" alt="no" title="Norsk"/></a> <a href="../da/README.md"><img src="https://flagcdn.com/w80/dk.png" width="42" alt="da" title="Dansk"/></a> <a href="../fi/README.md"><img src="https://flagcdn.com/w80/fi.png" width="42" alt="fi" title="Suomi"/></a> <a href="../cs/README.md"><img src="https://flagcdn.com/w80/cz.png" width="42" alt="cs" title="Čeština"/></a> <a href="../sk/README.md"><img src="https://flagcdn.com/w80/sk.png" width="42" alt="sk" title="Slovenčina"/></a> <a href="../hu/README.md"><img src="https://flagcdn.com/w80/hu.png" width="42" alt="hu" title="Magyar"/></a> <a href="../ro/README.md"><img src="https://flagcdn.com/w80/ro.png" width="42" alt="ro" title="Română"/></a> <a href="../bg/README.md"><img src="https://flagcdn.com/w80/bg.png" width="42" alt="bg" title="Български"/></a> <a href="../el/README.md"><img src="https://flagcdn.com/w80/gr.png" width="42" alt="el" title="Ελληνικά"/></a> <a href="../he/README.md"><img src="https://flagcdn.com/w80/il.png" width="42" alt="he" title="עברית"/></a> <a href="../am/README.md"><img src="https://flagcdn.com/w80/et.png" width="42" alt="am" title="አማርኛ"/></a> <a href="../ha/README.md"><img src="https://flagcdn.com/w80/ng.png" width="42" alt="ha" title="Hausa"/></a> <a href="../yo/README.md"><img src="https://flagcdn.com/w80/ng.png" width="42" alt="yo" title="Yorùbá"/></a> <a href="../zu/README.md"><img src="https://flagcdn.com/w80/za.png" width="42" alt="zu" title="isiZulu"/></a> <a href="../af/README.md"><img src="https://flagcdn.com/w80/za.png" width="42" alt="af" title="Afrikaans"/></a> <a href="../ca/README.md"><img src="https://flagcdn.com/w80/ad.png" width="42" alt="ca" title="Català"/></a> <a href="../sr/README.md"><img src="https://flagcdn.com/w80/rs.png" width="42" alt="sr" title="Српски"/></a> <a href="../hr/README.md"><img src="https://flagcdn.com/w80/hr.png" width="42" alt="hr" title="Hrvatski"/></a> <a href="../kn/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="kn" title="ಕನ್ನಡ"/></a> <a href="../my/README.md"><img src="https://flagcdn.com/w80/mm.png" width="42" alt="my" title="မြန်မာဘာသာ"/></a>
</p>

[README](README.md) · [TZ](TZ.md) · [AGENTS](AGENTS.md) · [DIRECTION](DIRECTION.md) · [compaction-plus](compaction-plus/README.md)

本文件仅陈述目标与需求。不包含任务、故事或清单（一旦开启某个阶段，这些会放在 `TODO.md` 中）。

## 1. 目的

用一个极简 harness 替代广泛的内置工具集和冗长的提示词：

- **模型可用的唯一工具：`bash`**（加上我们显式启用的 MCP 服务器）。
- **我们自己的实用工具、MCP 服务器和技能**，用于实现文件操作、搜索、验证、遥测和领域工作流。
- **实现语言：[Blood](https://github.com/anomalyco/blood)**，用于所有新的实用工具和 MCP 服务器。

## 2. 功能需求

### FR-1 — 实用工具契约
每个实用工具都是一个独立可执行文件，具备：
- 单一职责；
- 纯文本 stdin/stdout，仅在显式请求时才输出结构化结果（`--json`）；
- 有文档说明的退出码（0 = 成功，2 = 输入错误，1 = 运行时失败）；
- 确定性行为 —— 相同输入产生相同输出；
- 无隐藏状态；所有状态都存储在文件或会话日志中。

### FR-2 — 必需的实用工具集合（阶段 1）
替代内置的 `read` / `edit` / `write` / 搜索：
- `blk-read <path> [offset] [limit]` — 带显式范围和截断说明的读取；
- `blk-edit <path> --old <text> --new <text>` — 精确、唯一的替换（存在歧义时退出码为 2）；
- `blk-write <path>` — 从 stdin 创建或覆盖；
- `blk-find` / `blk-grep` — 对 `rg`/`find` 的有文档说明的薄封装。

### FR-3 — 技能
新技能遵循“工具/配方”拆分：
- **工具技能：**≥90% 的行是可执行脚本（Blood 二进制或脚本），外加测试和预埋坏构件测试；
- **配方技能：**若足够短且触发优先，允许 0% 脚本。

### FR-4 — MCP 服务器
MCP 服务器是在 Blood 实用工具之上的薄适配器，而非并行实现。服务器暴露与其 CLI 对应物相同的契约。仅启用实际需要的服务器；不要重新引入庞大的工具 schema 表面。

### FR-5 — 提示词
系统提示词仅包含：
- 运行时描述（简短，约 130 词）；
- 可用实用工具/MCP 能力列表；
- 计量行（如果启用）。
工具 schema、指南和规则不会在提示词中重复。

## 3. 非功能需求

### NFR-1 — 可衡量的 ROI
对面向模型表面的任何改动都通过 `bench/` 或 `bench/tb/` 进行 A/B 测试：
- LLM 调用次数、工具调用次数、错误数、总 token 数、缓存命中率、通过率；
- 根据测量数据决定保留或回退，而非凭感觉。

### NFR-2 — 缓存稳定性
历史记录保持仅追加；不进行会破坏提示词缓存的原地记录重写。上下文清理源自会话日志。

### NFR-3 — 兼容性
现有扩展（`compaction-plus`、`connect-timeout`、`thinking-levels`、`roi`）和技能（`rdd`、`ponytail`、`write-a-skill`）继续工作；纯 bash 配置在验证之前保持可选启用。

### NFR-4 — Blood 预 alpha 意识
Blood 处于预 alpha 阶段，在 1.0 之前无向后兼容性。固定编译器版本，保持实用工具小巧且经过充分测试，并按 `THIRD_PARTY_NOTICES.md` 进行上游署名。

## 4. 语言与工具链
- 新增工具和 MCP 服务器：**Blood 0.0.25**（`blood-0.0.25 test`、`blood-0.0.25 check`、`blood-0.0.25 lint`、`blood-0.0.25 build`）。系统 `blood` 0.0.23 保持原样，供其他软件使用。
- 现有扩展/测试框架：TypeScript/Node（`npm test`）——在替换之前保持不变。
- 文档：`README.md`、`AGENTS.md`、`TZ.md`、`DIRECTION.md` + `docs/i18n/`。

## 5. 已实现（阶段 1，首个工具）

- `blk-read` — Blood 包 `blk-read/`，编译后的二进制文件 `bin/blk-read`。
  - 约定：`blk-read <path|-> [--offset N] [--limit N]`，stdout = 文本，退出码 0 = 成功，2 = 参数错误 / 文件缺失，1 = IO 错误。
  - `blood test`（5 个测试）、`blood check`、`blood lint`（0 条发现）、`blood build` 全部通过。
  - 已在**单独的 `pi -p --tools bash --no-extensions` 会话**中验证（未改动工作会话的工具）。

- `blk-edit` — Blood 0.0.25 包 `blk-edit/`，编译后的二进制文件 `bin/blk-edit`。
  - 约定：`blk-edit <path> --old <text> --new <text>`，精确且唯一地替换；退出码 0 = 成功，2 = 参数错误 / 文件缺失 / 旧文本不唯一或缺失，1 = IO 错误。
  - `blood-0.0.25 test`（6 个测试）、`check`、`lint`（0 条发现）、`build` 全部通过。
  - 已在单独的 `pi -p --tools bash --no-extensions` 会话中验证。

- `blk-write` — Blood 0.0.25 包 `blk-write/`，编译后的二进制文件 `bin/blk-write`。
  - 约定：`blk-write <path>` 从 stdin 原样读取并创建/覆盖文件；退出码 0 = 成功，2 = 参数错误，1 = IO / UTF-8 格式错误。
  - `blood-0.0.25 test`（4 个测试）、`check`、`lint`（0 条发现）、`build` 全部通过。
  - 已在单独的 `pi -p --tools bash --no-extensions` 会话中验证。

- `blk-find` — Blood 0.0.25 包 `blk-find/`，二进制文件 `bin/blk-find`。
  - 约定：`blk-find <glob> [root]`（`*`、`prefix*`、`*suffix`），递归，跳过隐藏项；退出码 0 = 成功，2 = 参数错误 / 根目录缺失，1 = IO 错误。
  - `blood-0.0.25 test`（2 个测试）、`check`、`lint`（0 条发现）、`build` 均通过；已在单独的仅使用 bash 的 Pi 中验证。
- `blk-grep` — Blood 0.0.25 包 `blk-grep/`，二进制文件 `bin/blk-grep`。
  - 约定：`blk-grep <pattern> [root]`，递归字面子串搜索，`path:line:text`，跳过隐藏文件和非 UTF-8 文件；退出码 0 = 匹配，1 = 无匹配，2 = 参数错误 / 根目录缺失。
  - `blood-0.0.25 test`（1 个测试，使用 MemFs + Stdio.Capture）、`check`、`lint`（0 条发现）、`build` 均通过；已在单独的仅使用 bash 的 Pi 中验证（发现并修复了错误路径导致的二进制文件崩溃）。

- `blk-toolkit` — 调度全部五个 `blk-*` 二进制文件的工具技能；`blk-toolkit/scripts/blk-toolkit.sh` + `blk-toolkit/scripts/test_blk_toolkit.sh`（17 个预置的错误工件测试，94% 脚本行），`getSkills()` 0 条诊断，已在单独的仅使用 bash 的 Pi 中验证。

## 6. 仅使用 bash 的 `blk` 配置的 A/B 测试（3 个 Terminal-Bench Docker 任务）

`bench/tb/run.mjs --variant blk`（86 个词的提示，`--tools bash`，PATH 中的 `blk-*`）对比 `baseline`：

| metric | baseline | blk |
|---|---:|---:|
| promptTokens | 299 | 186 (-37.8%) |
| calls | 16 | 21 |
| tools | 19 | 19 |
| errors | 2 | 1 |
| totalTokens | 112,970 | 158,778 (+40.5%) |
| cacheHitRate | 40% | 53% |
| pass | 1/3 | 2/3 |
On `farm-16k/deepseek-v4.1-flash-free`, the bash-only profile is slightly more accurate but about 40% more expensive; no production tool set changes were applied.

### blk-read v2（生产契约）

- `--json`（`@derive(std.Json)`）：`{"path","offset","total_lines","lines","truncated","trailing_newline"}`。
- `--max-bytes N`（默认 16 KiB）+ 兼容 Pi 的截断提示 `[Showing lines X-Y of N. Use --offset M to continue.]`。
- `~` 展开、目录 / 二进制 / 错误参数防护、精确的尾随换行符处理。
- 11 个 Blood 单元测试 + 17 个 `blk-toolkit` 异常产物测试；`check`、`lint`（0 条发现）、`build` 均通过；已在单独的纯 bash Pi 中验证。

### 全部五项实用工具的生产升级（v2）

| 实用工具 | 新增内容 |
|---|---|
| `blk-read` | `--json`、`--max-bytes`（16 KiB）、兼容 Pi 的截断提示、`~`、11 项测试 |
| `blk-edit` | `--dry-run`、`--json`、退出码 3 = 未找到 / 4 = 不唯一、`~`、11 项测试 |
| `blk-write` | `--dry-run`、`--json`、`--backup`、父目录防护、`~`、5 项测试 |
| `blk-find` | `--type f\|d`、`--max-depth`、`--hidden`、`**`、4 项测试 |
| `blk-grep` | `-i`、`-l`、`-n`、`--json`、`--max-count`、`--hidden`、5 项测试 |

`blk-toolkit`：25 项预置的异常产物测试（已更新至 v2 退出契约）、94% 脚本行、0 条诊断。所有 `blood-0.0.25 check`/`lint`/`test`/`build` 均通过，lint 发现数为 0；已在单独的纯 bash Pi 中验证。

## 7. 在 10 个中等偏难 Terminal-Bench 任务上对 v2 `blk` 配置进行 A/B 测试

`bench/tb/`（10 个任务，全部 ORACLE OK，无超时，完整完成），`farm-16k/deepseek-v4.1-flash-free`：

| 指标 | 基线 | blk (v2) | 差值 |
|---|---:|---:|---:|
| pass | 7/10 | **10/10** | +3 |
| promptTokens | 299 | 186 | -37.8% |
| calls | 80 | 83 | +3.8% |
| tools | 84 | 74 | -11.9% |
| input | 376,500 | 287,374 | -23.7% |
| totalTokens | 799,695 | 796,047 | -0.5% |
| cacheHitRate | 51% | 62% | +11 pp |
| ms | 689,352 | 762,953 | +10.7% |

v2 实用工具在 token 成本基本持平的情况下于质量上胜出；生产工具集保持不变，等待负责人决定。

### v3 实验（已回退）

`blk-read` v3（`--grep`、`--tail`）和 `blk-grep` v3（`-C/-A/-B`、`--count`）已在同样的 10 个中等偏难任务上测试：通过 6/10，597,150 tokens（相比 v2 为 -25%），672,552 ms（-11.8%）。更低的成本未能弥补 10/10 -> 6/10 的质量下降；两个实用工具均已回退到 v2，`blk-toolkit` 恢复为 25 项测试。

### 测量可靠性

- `bench/tb/run.mjs`：在每个任务后保存 JSON，支持 `--resume` 和 `--repeats N`；`compare.mjs` 根据 `summary.tasks` 打印任务数。
- `roi`：`summarizeRoiLog(text, fallbackSession?)` 会以 `open: true` 包含未关闭的会话（无 `session_shutdown`）；`session_start` 会记录 `promptTokens`，以便未关闭会话的报告显示它；`roi/report.ts` 使用 `*` 标记未关闭的会话。
- 文档：扩展/技能数量已在 README、所有翻译和 `package.json` 中更新为 5/4，`blk-toolkit` 测试数更新为 26。

## 8. 重复 A/B（有效指令解析器）
> **指令解析器 bug 已修复（2026-12-28）：** 之前 `bench/tb/run.mjs` 中的 `instructionOf` 会在第一个无缩进空行处停止，导致 7/10 个任务的指令被截断（`regex-log` 丢失了 `Save your regex in /app/regex.txt`；`classifier-debug` 只收到 7531 个字符中的 68 个）。所有标记为“无效”的数字均是在此修复之前测得的。修复后单次 1×10 运行的结果为：baseline **9/10**、blk **9/10**、lean **9/10**，均只失败于 `dna-insert`。第 6–7 节也是用同样被截断的解析器测得的，因此同样无效。

解析器修复后的有效重复运行：相同的 10 个中等难度任务，各重复两次（`--repeats 2`），`farm-16k/deepseek-v4.1-flash-free`：

| 指标 | baseline | prod-lean | 差值 |
|---|---:|---:|---:|
| pass | 19/20 | 19/20 | 0 |
| promptTokens | 299 | 351 | +17.4% |
| calls | 136 | **134** | -1.5% |
| tools | 131 | 132 | +0.8% |
| errors | 16 | **14** | -12.5% |
| input | 313,519 | **210,360** | -32.9% |
| output | 70,934 | 79,694 | +12.3% |
| cacheRead | 839,552 | 834,816 | -0.6% |
| totalTokens | 1,224,005 | **1,124,870** | **-8.1%** |
| cacheHitRate | 73% | **80%** | +7 pp |
| ms | 1,510,988 | **1,395,395** | -7.7% |

`prod-lean` = 当前生产环境的精简纯 bash 提示词（`prompt/index.ts`，为基准测试剥离了动态的 `<model>`/`<cwd>` 部分：`/tmp/prod-lean-prompt-bench.txt`，1196 个字符），配合 `--tools bash` 且 PATH 中包含 `blk-*`。`prod-lean` 的 `promptTokens` 为 351，而最小化的硬编码基准 baseline 为 299，这是因为精简版的契约中列出了 `blk-*` 的 flag；与之前含 skills 的生产提示词（约 973–1114 tokens）相比，它缩小了约 65%。两个变体都通过了除一次 `dna-insert` 重复之外的所有任务（baseline 失败 `#1`，prod-lean 失败 `#2`，均失败于 primer Tm）；其余所有任务重复两者的通过率均为 2/2。

### 已作废的 2×10 运行（指令被截断）

相同的 10 个中等难度任务，各重复两次（`--repeats 2`），`farm-16k/deepseek-v4.1-flash-free`：

| 指标 | baseline | blk (v2) | 差值 |
|---|---:|---:|---:|
| pass | 13/20 | **19/20** | +6 runs |
| promptTokens | 299 | 186 | -37.8% |
| calls | 145 | 153 | +5.5% |
| tools | 145 | 141 | -2.8% |
| errors | 14 | 19 | +5 |
| input | 594,168 | 383,405 | -35.5% |
| totalTokens | 1,511,033 | **1,336,672** | -11.5% |
| cacheHitRate | 59% | **70%** | +11 pp |
| ms | 1,231,831 | 1,488,388 | +20.8% |

单任务通过情况（baseline vs blk）：`dna-insert` 0/2 vs 2/2，`log-summary-date-ranges` 0/2 vs 2/2，`classifier-debug` 1/2 vs 2/2，`regex-log` 0/2 vs 1/2；其余任务两者均为 2/2。`blk` 在质量上胜出，且 token 少了 11.5%；代价是耗时增加 20.8%。在得到所有者明确批准后已应用于主 Pi：`~/.pi/agent/settings.json` 现在包含 `defaultTools: ["bash"]`（备份位于 `settings.json.bak`）；在相同配置的隔离会话中验证：活动工具为 `["bash"]`，5 个扩展 / 0 个错误，4 个 skills / 0 个诊断信息，`blk-toolkit` 可见。

### 精简纯 bash 提示词与 ROI 提示词测量
- `prompt/index.ts` 现在会在声明的工具集恰好为 `["bash"]` 时切换为精简的仅 bash 契约：单工具契约、`blk-*` 用法/标志、4 条规则、文档路径、无技能列表。多工具会话和 `customPrompt` 保留现有提示词。渲染后的提示词：1,296 字符（约 324 tokens），而之前带 5 个技能的普通提示词约为 877 tokens。
- 针对已安装包的隔离检查确认了活动工具 `["bash"]` 和精简分节；切换在 `/reload` + `/new` 后生效（仅 reload 会保留已经激活的 `read/edit/write`）。
- `roi/index.ts` 在扩展钩子之后，通过 `message_end` 上的 `ctx.getSystemPrompt()` 刷新 `promptTokens`，因此精简会话报告的是有效提示词，而不是钩子前的基础提示词（约 1114）。在 `summarizeRoiLog` 中，以最新的 `promptTokens` 为准。

### ROI 工具归因
- `roi/index.ts` 按每次工具调用记录 `toolName`，从 bash 命令中统计 `blk-*`/`blk-toolkit.sh` 的使用（`blkCounts`），并将与原生 `read` 并列的重复读取计为 `wastedReads`。`blk-*` 解析器与 `compaction-plus` 共享（`shared/blk-command.ts`）；路径会基于 `cwd` 规范化，重复读取会考虑范围（位于之前已读取范围之外的 `blk-read --offset` 不算浪费）。
- `roi/report.ts` 打印每个会话以及 TOTAL 的工具组合（`tools: bash:3 | blk: read:2 grep:1`）。
- `summarizeRoiLog` 处理会重新打开同一会话文件的进程重启：只有最后一个生命周期事件决定 `open`，位于文件中间的旧 `session_shutdown` 不再覆盖较新的有效 `promptTokens`。
- 测试覆盖原生 read + bash `blk-read`/`blk-toolkit.sh read`/`blk-grep`、每条 bash 命令多个 `blk-*` 操作、规范化别名、范围感知重复读取、打开的会话、重启的会话，以及标志值解析。

### Read+bash 精简配置与可移植脚本路径（2026-12-28）
- `~/.pi/agent/settings.json` 保留 `defaultTools: ["read", "bash"]`，使粘贴的图片对模型保持可见。精简契约现在也适用于声明的 `["read", "bash"]` 集合：双工具契约，`read` 仅用于图片文件，所有文本工作通过 bash + `blk-*` 完成；隐藏的 `read` 会回退到仅 bash 契约。多工具集合和 `customPrompt` 保留普通提示词。
- `scripts/build-blk.sh`、`blk-toolkit/scripts/blk-toolkit.sh` 和 `blk-toolkit/scripts/test_blk_toolkit.sh` 通过 `BASH_SOURCE` 解析仓库根目录，而不是硬编码 `/home/anonymous/Projects/pi-plugins`；`blk-toolkit` 测试可从任意工作目录通过。
- 测试覆盖精简的 `["bash"]`、精简的 `["read", "bash"]`、隐藏的 `read`、非精简的 `["bash", "edit"]` 和非精简的 `["read"]`。
