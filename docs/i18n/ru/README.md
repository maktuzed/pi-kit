# pi-kit

🌐 **Languages:** 🇬🇧 [English](../en/README.md) · 🇨🇳 [简体中文](../zh-CN/README.md) · 🇪🇸 [Español](../es/README.md) · 🇯🇵 [日本語](../ja/README.md) · 🇧🇷 [Português (BR)](../pt-BR/README.md) · 🇩🇪 [Deutsch](../de/README.md) · 🇫🇷 [Français](../fr/README.md) · 🇰🇷 [한국어](../ko/README.md) · 🇷🇺 [Русский](../../../README.md) · 🇹🇷 [Türkçe](../tr/README.md)

Четыре расширения и три скилла для [Pi](https://github.com/earendil-works/pi) 1.12+ в одном пакете.

| Ресурс | Тип | Зачем |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | расширение | Handoff-компакция на движке Pi + вытеснение устаревших `read` и обрезка старых логов команд. |
| [`prompt`](../../../prompt/index.ts) | расширение | Компактный системный промпт и скилл `pi` с путями к живой документации Pi. |
| [`connect-timeout`](../../../connect-timeout/index.ts) | расширение | Таймаут TCP-подключения 60 с вместо 10 с. |
| [`thinking-levels`](../../../thinking-levels/index.ts) | расширение | Показывает в меню только те уровни рассуждения, которые реально поддерживает модель. |
| [`rdd`](../../../rdd/SKILL.md) | скилл | Result-Driven Development: карта результата, задачи, сценарии, трекер `todo.py`. |
| [`ponytail`](../../../ponytail/SKILL.md) | скилл | Минимальный полный diff без лишних абстракций. |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | скилл, ручной | Как писать скиллы Pi: ≥90% скриптов для инструментов, 0% для рецептов. |

## Установка

```bash
pi install git:github.com/maktuzed/pi-kit
# в Pi: /reload
pi update --extensions        # обновление
pi config                     # включить только нужные ресурсы
```

Не держите локальные копии этих модулей в `~/.pi/agent/extensions/` или `~/.pi/agent/skills/` одновременно с пакетом — Pi загрузит их дважды.

## Разработка

```bash
npm test                      # тесты расширений
(cd rdd && python3 scripts/todo.py validate && python3 -m unittest discover -s scripts -p 'test_todo.py')
```

Лицензия — **GPL-3.0-only**. Заимствования и атрибуция — в [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md).
