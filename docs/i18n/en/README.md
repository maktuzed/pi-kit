# pi-kit

<p align="center">🌐 <b>In 10 languages</b></p>
<p align="center">
<a href="../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

Six extensions and five skills for [Pi](https://github.com/earendil-works/pi) 1.12+ in one package.

| Resource | Type | Purpose |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | extension | Handoff compaction on Pi's engine + eviction of stale `read` results and pruning of old command outputs. |
| [`handoff`](../../../handoff/index.ts) | extension | Command `/handoff`: creates a new session seeded with a compaction-plus-style handoff summary. |
| [`prompt`](../../../prompt/index.ts) | extension | Compact system prompt and `pi` skill pointing to live Pi docs. |
| [`connect-timeout`](../../../connect-timeout/index.ts) | extension | TCP connect timeout of 60s instead of 10s. |
| [`thinking-levels`](../../../thinking-levels/index.ts) | extension | Shows only the reasoning levels the selected model actually supports. |
| [`roi`](../../../roi/index.ts) | extension | Telemetry from Pi's native events: tokens, cache, turns, tool calls; JSONL + `npm run roi`. |
| [`rdd`](../../../rdd/SKILL.md) | skill | Result-Driven Development: result card, tasks, scenarios, `todo.py` tracker. |
| [`ponytail`](../../../ponytail/SKILL.md) | skill | Minimal complete diff without unnecessary abstractions. |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | skill, manual | How to write Pi skills: >=90% scripts for tool skills, 0% for recipes. |
| [`blk-toolkit`](../../../blk-toolkit/SKILL.md) | skill, tool | Dispatcher for `blk-*` with argument validation and exit codes; 26 tests. |
| [`blood`](../../../blood/SKILL.md) | skill, reference | Blood 0.0.25 language, packages, errors and traps, with references and examples. |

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
