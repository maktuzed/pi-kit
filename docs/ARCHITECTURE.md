# Архитектура pi-plugins

Одна страница: что чем владеет, какие зависимости разрешены и какие побочные эффекты есть у плагинов.

## Правило изоляции

- Каталог плагина (`compaction-plus/`, `handoff/`, `prompt/`, `connect-timeout/`, `thinking-levels/`, `roi/`) может импортировать только свои файлы и `lib/`.
- Ни один плагин не импортирует другой плагин и не знает его имён.
- `lib/` — общий слой без привязки к плагину; он может импортировать только `lib/` и внешние пакеты.
- Правило проверяется автоматически: `node scripts/check-boundaries.mjs` (также входит в `npm test`). Скрипт ловит статические `import`/`export`, литеральные `import()`/`require()`; вычисляемые динамические импорты требуют ревью.

## Общий слой `lib/`

| Файл | Назначение |
|---|---|
| `lib/blk-command.ts` | Разбор `blk-*`/`blk-toolkit.sh` из bash-команд и диапазонов строк; используется `compaction-plus` и `roi`. |
| `lib/path.ts` | Канонизация путей инструментов (`~`, `cwd`, `realpath`). |
| `lib/handoff-core.ts` | Общий handoff: формат, очистка аргументов, подготовка проекции, вызов `compact()` с ретраем. |
| `lib/config.ts` | Все пути и пороги/таймауты в одном месте (см. таблицу env ниже). |
| `lib/trace.ts` | Опциональная диагностика в stderr при `PI_KIT_TRACE=1`. |

`compaction-plus/context.ts` — внутренний модуль `compaction-plus` (нормализация сообщений/вызовов, `buildCallIndex`, `context_edit`-заметки, защита `SKILL.md`/`skills/`). В `lib/` не входит: общий слой не должен зависеть от логики компакции.

## Плагины

| Плагин | События / команды | Что делает | Побочные эффекты |
|---|---|---|---|
| `compaction-plus` | `session_start`, `session_shutdown`, `tool_result`, `session_before_compact`, `turn_end` | Handoff-компакция (локальная обвязка над `lib/handoff-core.ts`) и гигиена контекста: вытесняет устаревшие чтения, обрезает старые выводы команд. | Хранит ограниченную Map входов на сессию; сбрасывает её на старте/завершении сессии. Диск не пишет. |
| `handoff` | команда `/handoff` | Собирает сводку через `lib/handoff-core.ts` и создаёт новую сессию с handoff-сообщением. | Создаёт новую сессию Pi; своих файлов не пишет. |
| `prompt` | `before_agent_start`, `resources_discover` | Сокращает системный промпт и регистрирует skill `pi` с доками Pi. | Пишет `<agentDir>/cache/prompt/SKILL.md` только при изменении содержимого. |
| `connect-timeout` | `session_start`, `turn_start`, `session_shutdown` | Ставит undici `EnvHttpProxyAgent` с коротким TCP connect timeout; парсит `httpIdleTimeoutMs` локально, без импорта приватных `dist/*` Pi. | Меняет глобальный dispatcher undici; восстанавливает предыдущий на `session_shutdown`. |
| `thinking-levels` | `session_start`, `model_select`, `session_shutdown` | Для `openai-compatible` запрашивает `/models` и выставляет `model.thinkingLevelMap`. | Сетевой GET к `${baseUrl}/models`; кэш в памяти очищается на `session_shutdown`. |
| `roi` | `session_start`, `message_end`, `tool_execution_start`, `tool_execution_end`, `turn_end`, `session_compact`, `session_shutdown` | Считает токены/кэш/потери и пишет телеметрию. | Добавляет JSONL в `<agentDir>/roi/<session>.jsonl` (или `PI_ROI_DIR`); статус-строка в UI. |

## Конфигурация (env)

| Переменная | По умолчанию | Где действует |
|---|---|---|
| `PI_KIT_TRACE` | выкл. | `lib/trace.ts`: `1`/`true`/`yes`/`on` включает stderr-трейс всех плагинов. |
| `PI_HANDOFF_TIMEOUT_MS` | `300000` | `handoff`, `compaction-plus` (handoff). |
| `PI_CONNECT_TIMEOUT_MS` | `60000` | `connect-timeout`. |
| `PI_THINKING_FETCH_TIMEOUT_MS` | `10000` | `thinking-levels`. |
| `PI_ROI_DIR` | `<agentDir>/roi` | `roi`. |
| `PI_PRUNE_PROTECT_TOKENS` | `40000` | `compaction-plus` (окно защиты от обрезки). |
| `PI_PRUNE_MIN_SAVING_TOKENS` | `20000` | `compaction-plus` (минимальная суммарная экономия за ход). |
| `PI_PRUNE_MIN_RESULT_TOKENS` | `50` | `compaction-plus` (минимальный размер вывода-кандидата). |
| `PI_PRUNE_MAX_EDITS` | `120` | `compaction-plus` (лимит правок за ход). |
| `PI_PRUNE_TAIL_CHARS` | `800` | `compaction-plus` (длина хвоста в пометке). |
| `PI_COMPACTION_MAX_CAPTURED_INPUTS` | `2048` | `compaction-plus` (размер Map входов). |

`PI_CONNECT_TIMEOUT_MS` фиксируется при загрузке `connect-timeout`; остальные таймауты и `PI_PRUNE_*` читаются при вызове.

## Внешние границы

- Публичные импорты Pi: только `@earendil-works/pi-coding-agent` (типы и API); приватные пути `dist/*` не используются.
- `connect-timeout` реализует разбор `httpIdleTimeoutMs` локально (число/строка/`disabled`, как в settings Pi) и достаёт `undici` из установленного пакета Pi через `getPackageDir()`; если `undici` недоступен, плагин молча отключается и пишет trace. `thinking-levels` не импортирует типы из `pi-ai` напрямую, а выводит модель из `ExtensionContext["model"]`.
- `tsconfig.json` включает только TypeScript-исходники расширений и `lib/` (`strict`, `noEmit`, `allowImportingTsExtensions`); `.mjs`-тесты и `bench/` проверяются запуском.

## Проверка

```bash
npm test                                  # test.mjs + check-boundaries.mjs
npm run check:types                       # tsc --noEmit (strict)
node scripts/check-boundaries.mjs         # только границы импортов
rm -rf /tmp/pi-clean-check && mkdir -p /tmp/pi-clean-check
git archive HEAD | tar -x -C /tmp/pi-clean-check  # после коммита всех новых файлов
test -x /tmp/pi-clean-check/bin/blk-edit && test -x /tmp/pi-clean-check/bin/blk-read
```

Пакетные ресурсы остаются на верхнем уровне: 6 расширений и 5 skills из `package.json` (`pi.extensions`, `pi.skills`).
