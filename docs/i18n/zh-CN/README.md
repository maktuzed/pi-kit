# pi-kit

<p align="center">🌐 <b>10 种语言</b></p>
<p align="center">
<a href="../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

一个包内含六个扩展和五个技能，适用于 [Pi](https://github.com/earendil-works/pi) 1.12+。

| 资源 | 类型 | 用途 |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | 扩展 | 基于 Pi 引擎的 handoff 压缩 + 清理过期 `read` 结果与裁剪旧命令输出。 |
| [`handoff`](../../../handoff/index.ts) | 扩展 | 命令 `/handoff`：创建新会话并预填 compaction-plus 风格的 handoff 摘要。 |
| [`prompt`](../../../prompt/index.ts) | 扩展 | 精简系统提示词，以及指向实时 Pi 文档的 `pi` 技能。 |
| [`connect-timeout`](../../../connect-timeout/index.ts) | 扩展 | 将 TCP 连接超时从 10 秒提高到 60 秒。 |
| [`thinking-levels`](../../../thinking-levels/index.ts) | 扩展 | 菜单中只显示当前模型实际支持的推理级别。 |
| [`roi`](../../../roi/index.ts) | 扩展 | 来自 Pi 原生事件的遥测：token、缓存、回合、工具调用；JSONL + `npm run roi`。 |
| [`rdd`](../../../rdd/SKILL.md) | 技能 | 结果驱动开发：结果卡片、任务、场景、`todo.py` 跟踪器。 |
| [`ponytail`](../../../ponytail/SKILL.md) | 技能 | 最小但完整的代码改动，不引入多余抽象。 |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | 技能，手动 | 如何编写 Pi 技能：工具类 ≥90% 脚本，配方类 0% 脚本。 |
| [`blk-toolkit`](../../../blk-toolkit/SKILL.md) | 技能，工具 | `blk-*` 调度器，带参数校验与退出码；26 个测试。 |
| [`blood`](../../../blood/SKILL.md) | 技能，参考 | Blood 0.0.25 语言、包、错误与陷阱参考，含参考文档和示例。 |

## 安装

```bash
pi install git:github.com/maktuzed/pi-kit
# 在 Pi 中：/reload
pi update --extensions        # 更新
pi config                     # 只启用需要的资源
```

不要同时保留 `~/.pi/agent/extensions/` 或 `~/.pi/agent/skills/` 中的本地副本与该包 —— Pi 会加载两份。

## 开发

```bash
npm test                      # 扩展测试
(cd rdd && python3 scripts/todo.py validate && python3 -m unittest discover -s scripts -p 'test_todo.py')
```

许可证 — **GPL-3.0-only**。来源署名见 [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md)。
