# pi-kit

🌐 **Languages:** 🇬🇧 [English](../../../README.md) · 🇨🇳 [简体中文](../zh-CN/README.md) · 🇪🇸 [Español](../es/README.md) · 🇯🇵 [日本語](../ja/README.md) · 🇧🇷 [Português (BR)](../pt-BR/README.md) · 🇩🇪 [Deutsch](../de/README.md) · 🇫🇷 [Français](../fr/README.md) · 🇰🇷 [한국어](../ko/README.md) · 🇷🇺 [Русский](../ru/README.md) · 🇹🇷 [Türkçe](../tr/README.md)

Four extensions and three skills for [Pi](https://github.com/earendil-works/pi) 1.12+ in one package.

| Resource | Type | Purpose |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | extension | Handoff compaction on Pi's engine + eviction of stale `read` results and pruning of old command outputs. |
| [`prompt`](../../../prompt/index.ts) | extension | Compact system prompt and `pi` skill pointing to live Pi docs. |
| [`connect-timeout`](../../../connect-timeout/index.ts) | extension | TCP connect timeout of 60s instead of 10s. |
| [`thinking-levels`](../../../thinking-levels/index.ts) | extension | Shows only the reasoning levels the selected model actually supports. |
| [`rdd`](../../../rdd/SKILL.md) | skill | Result-Driven Development: result card, tasks, scenarios, `todo.py` tracker. |
| [`ponytail`](../../../ponytail/SKILL.md) | skill | Minimal complete diff without unnecessary abstractions. |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | skill, manual | How to write Pi skills: >=90% scripts for tool skills, 0% for recipes. |

## Installation

```bash
pi install git:github.com/maktuzed/pi-kit
# in Pi: /reload
pi update --extensions        # update
pi config                     # enable only the resources you need
```

Do not keep local copies of these modules in `~/.pi/agent/extensions/` or `~/.pi/agent/skills/` alongside the package — Pi will load both.

## Development

```bash
npm test                      # extension tests
(cd rdd && python3 scripts/todo.py validate && python3 -m unittest discover -s scripts -p 'test_todo.py')
```

License — **GPL-3.0-only**. Attributions — in [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md).
