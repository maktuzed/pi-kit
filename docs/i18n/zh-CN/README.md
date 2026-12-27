# pi-kit

🌐 **Languages:** 🇬🇧 [English](../en/README.md) · 🇨🇳 [简体中文](../../../README.md) · 🇪🇸 [Español](../es/README.md) · 🇯🇵 [日本語](../ja/README.md) · 🇧🇷 [Português (BR)](../pt-BR/README.md) · 🇩🇪 [Deutsch](../de/README.md) · 🇫🇷 [Français](../fr/README.md) · 🇰🇷 [한국어](../ko/README.md) · 🇷🇺 [Русский](../ru/README.md) · 🇹🇷 [Türkçe](../tr/README.md)

一个包内含四个扩展和三个技能，适用于 [Pi](https://github.com/earendil-works/pi) 1.12+。

| 资源 | 类型 | 用途 |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | 扩展 | 基于 Pi 引擎的 handoff 压缩 + 清理过期 `read` 结果与裁剪旧命令输出。 |
| [`prompt`](../../../prompt/index.ts) | 扩展 | 精简系统提示词，以及指向实时 Pi 文档的 `pi` 技能。 |
| [`connect-timeout`](../../../connect-timeout/index.ts) | 扩展 | 将 TCP 连接超时从 10 秒提高到 60 秒。 |
| [`thinking-levels`](../../../thinking-levels/index.ts) | 扩展 | 菜单中只显示当前模型实际支持的推理级别。 |
| [`rdd`](../../../rdd/SKILL.md) | 技能 | 结果驱动开发：结果卡片、任务、场景、`todo.py` 跟踪器。 |
| [`ponytail`](../../../ponytail/SKILL.md) | 技能 | 最小但完整的代码改动，不引入多余抽象。 |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | 技能，手动 | 如何编写 Pi 技能：工具类 ≥90% 脚本，配方类 0% 脚本。 |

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
