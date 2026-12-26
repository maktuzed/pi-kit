# pi-plugins

Три расширения для [Pi](https://github.com/earendil-works/pi) 1.12+, упакованные в один pi package.
Лицензия — **GPL-3.0-only** (`LICENSE`).

## Модули

| Модуль | Назначение |
|---|---|
| [`compaction-plus`](compaction-plus/README.md) | Handoff вместо summary при компакции (на движке самого Pi) и чистка живого контекста: вытеснение устаревших `read` и обрезка старых выводов инструментов. Поглощает `tool-output-prune`. |
| `prompt` | Лёгкий системный промпт через нативные `systemPromptOptions` (однострочный `<tools>`, без дублирующих схем правил `read`/`edit`/`write`, 4 коротких правила верификации) и скилл `pi` одной строкой вместо блока `<docs>`: пути к докам и правило «читать доки, а не память» грузятся только при вопросах о Pi. Поглощает `prompt-compact` и `pi-docs`. |

| `connect-timeout` | Поднимает таймаут установки TCP-соединения undici с дефолтных 10 с до **60 с** (`connect.timeout`) — для сетей, где рукопожатие с провайдером иногда занимает больше 10 с. Остальные параметры (`httpIdleTimeoutMs`, прокси `EnvHttpProxyAgent`) повторяют штатный HTTP-диспетчер Pi. |

Модули правят разные слои (`context_edit`, системный промпт со скиллами и глобальный HTTP-диспетчер) и работают вместе без взаимных пересечений.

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
