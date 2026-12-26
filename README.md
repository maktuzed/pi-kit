# pi-plugins

Четыре расширения и скилл [`rdd`](rdd/SKILL.md) для [Pi](https://github.com/earendil-works/pi) 1.12+ в одном pi package (`pi.extensions` + `pi.skills`).

## Расширения

| Модуль | Назначение |
|---|---|
| [`compaction-plus`](compaction-plus/README.md) | Handoff-компакция на движке Pi (`session_before_compact`) и гигиена контекста через штатные `context_edit`: вытеснение устаревших `read` и обрезка старых логов команд с сохранением хвоста ошибок. |
| [`prompt`](prompt/index.ts) | Компактный системный промпт через нативные `systemPromptOptions` (однострочный `<tools>`, без тройного дубля правила `edit` из схемы, при сохранённых защитах `read` и `write`, 5 коротких инженерных правил для точности и скорости) и скилл `pi`, указывающий на живую документацию Pi по путям `getDocsPath()` / `getReadmePath()`. |
| [`connect-timeout`](connect-timeout/index.ts) | Поднимает таймаут TCP-подключения undici (`connect.timeout`) с дефолтных 10 с до **60 с**. Параметры `httpIdleTimeoutMs` и прокси совпадают со штатным HTTP-диспетчером Pi. |
| [`thinking-levels`](thinking-levels/index.ts) | Подтягивает `supported_reasoning_levels` от провайдера (`/v1/models`) и проставляет `thinkingLevelMap` каждой модели, чтобы меню `Thinking Level` показывало только реально поддерживаемые ею уровни. |

Модули правят разные слои (лог контекста, системный промпт, HTTP-диспетчер, карта уровней рассуждения) и не пересекаются. Ни один не возвращает `cancel: true` и не вызывает `ctx.abort()`.

## Скилл

[`rdd/`](rdd/SKILL.md) — Result-Driven Development: карта результата до начала работы, конвейер задач, Gherkin-сценарии, трекер/валидатор `scripts/todo.py` и ретроспективы.В составе: `TZ.md`, `TODO.md`, `tasks/`, `scenarios/`, `docs/contracts/`, 16 `packs/`, `grill-me.md`, `card.json`, `ledger.jsonl`. Установлен как ресурс `pi.skills` — **видим модели** (без `disable-model-invocation`), вызывается по описанию или `/skill:rdd`.

## Установка

```bash
pi install git:github.com/maktuzed/pi-plugins
# затем внутри Pi: /reload
```

Обновление до свежего `main`:

```bash
pi update --extensions
```

> Не кладите копии модулей в `~/.pi/agent/extensions/` одновременно с установленным пакетом — Pi загрузит оба расширения и обработчики отработают дважды. Аналогично `~/.pi/agent/skills/rdd/` даст дубль скилла в списке доступных.

Чтобы включить только часть ресурсов, укажите пакет объектом в `~/.pi/agent/settings.json`:

```json
{
  "packages": [
    {
      "source": "git:github.com/maktuzed/pi-plugins",
      "extensions": ["compaction-plus/index.ts"],
      "skills": []
    }
  ]
}
```

## Разработка

```bash
npm test                        # тесты расширений (node --experimental-strip-types)
(cd rdd && python3 scripts/todo.py validate && python3 -m unittest discover -s scripts -p 'test_todo.py')
pi install /path/to/pi-plugins  # локальная проверка клона (после правок — /reload)
```

Лицензия — **GPL-3.0-only**. Идеи механизмов handoff и гигиены контекста адаптированы из [omp](https://github.com/can1357/oh-my-pi) (MIT); скилл [`rdd/`](rdd/SKILL.md) перенесён из [veschin/skilliosis](https://github.com/veschin/skilliosis) — см. [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
