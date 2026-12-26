# pi-plugins

Три расширения для [Pi](https://github.com/earendil-works/pi) 1.12+, упакованные в один pi package.
Лицензия — **GPL-3.0-only** (`LICENSE`).

## Модули

| Модуль | Назначение |
|---|---|
| [`compaction-plus`](compaction-plus/README.md) | Handoff вместо summary при компакции (на движке самого Pi) и чистка живого контекста: вытеснение устаревших `read` и обрезка старых выводов инструментов. Поглощает `tool-output-prune`. |
| `prompt-compact` | Сжимает системный промпт Pi через нативные `systemPromptOptions` (одна строка `<tools>`, удаление дублирующих схем правил `read`/`edit`/`write`) и добавляет правила инженерной проверки. Без `forceSystemPrompt`, кастомные промпты и чужие правила не трогает. |
| `pi-docs` | Схлопывает текст `<docs>` (~342 токена → ~6) в системном промпте через `sections.docs` и регистрирует скилл `pi` одной строкой (~120 токенов): пути к локальным докам Pi и правило «читать доки, а не память» загружаются, только когда модель открывает скилл. |

Модули независимы, учитывают `context_edit` друг друга и могут работать вместе.

## Установка

```bash
pi install git:github.com/maktuzed/pi-plugins
# затем внутри Pi: /reload
```

Обновление до свежего `main`:

```bash
pi update --extensions
```

> Pi загружает и пакет, и отдельные папки из `~/.pi/agent/extensions/`. Не держите копии этих модулей
> там же, где установлен пакет, иначе их обработчики выполнятся дважды.

### Выборочные модули

В `~/.pi/agent/settings.json` можно указать пакет объектом с явным списком модулей (пути от корня репозитория):

```json
{
  "packages": [
    {
      "source": "git:github.com/maktuzed/pi-plugins",
      "extensions": ["compaction-plus/index.ts"]
    }
  ]
}
```

## Разработка

```bash
npm test                        # юнит-тесты всех модулей
pi install /path/to/pi-plugins  # подключить локальный клон без копирования (после правок — /reload)
```

Механизмы handoff, stale-read и обрезки выводов адаптированы по идеям [omp](https://github.com/can1357/oh-my-pi) (MIT) — см. [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
