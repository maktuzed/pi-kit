# Архитектура pi-plugins

Одна страница: что чем владеет, какие зависимости разрешены и как устроены тесты, полиглот-конвейер и релизная упаковка.

## Правило изоляции

- Каталог плагина (`compaction-plus/`, `handoff/`, `prompt/`, `connect-timeout/`, `thinking-levels/`, `roi/`) может импортировать только свои файлы, `shared/`, `lib/`, `node:*` и публичный `@earendil-works/pi-coding-agent`.
- Ни один плагин не импортирует другой плагин и не знает его имён.
- `shared/` — доменные модули и контракты, общие для нескольких плагинов; они могут импортировать только `shared/`, `lib/`, `node:*` и публичный API Pi. Новый модуль попадает сюда только если его достижимо используют минимум два разных плагина; это проверяется автоматически по графу импортов.
- `lib/` — общий инфраструктурный слой без привязки к плагину и без runtime-зависимости от Pi; он может импортировать только `lib/` и `node:*`. Compaction-специфика (`context.ts`, `prune.ts`, `stale-read.ts`) в `lib/` не попадает.
- Внешние импорты — deny-by-default: в runtime-зонах разрешены только `@earendil-works/pi-coding-agent` (без подпутей `dist/*`) и встроенные `node:*`. Единственное объявленное исключение — `connect-timeout/dispatcher.ts` импортирует `undici` напрямую (пакет объявлен в `dependencies`). В зонах `test/`, `scripts/`, `bench/` разрешены файлы репозитория, `node:*` и объявленные зависимости пакета. `@earendil-works/pi-ai`, приватные пути Pi и вычисляемые `import()`/`require()` запрещены везде.
- Правило проверяется автоматически: `node scripts/check-boundaries.mjs` (входит в `npm test`). Скрипт разбирает исходники через TypeScript compiler API (`ts.createSourceFile`) в AST и проверяет `ImportDeclaration`, `ExportDeclaration`, `ImportEqualsDeclaration`, `ImportTypeNode`, динамические `import()` и `require()`, а также self-test правил. Дополнительно по графу относительных импортов проверяются циклы и допуск `shared/` из ≥2 плагинных зон.

## Общие слои `shared/` и `lib/`

| Файл | Назначение |
|---|---|
| `shared/tool-output.ts` | Общие помощники для вывода инструментов: `textOfContent`, `REPLACED_OUTPUT_NOTICE`, `TextRange`, `coversRange`; используется `compaction-plus` и `roi`. |
| `shared/handoff-prep.ts` | Чистая подготовка handoff: `cleanForHandoff`, `buildHandoffPreparation(projection, countTokens, settings)` и `resolveHandoffCompactionSettings(settings, model, defaults)` (эффективные `compaction`-настройки и per-model overrides для `/handoff`). `HandoffPreparation`/`HandoffCompactionSettings` — локальные структурные типы; Pi-типы не импортируются как значения, счётчик токенов и настройки внедряет вызывающий код. |
| `shared/handoff-core.ts` | Оркестрация handoff: `createHandoffSignal`, `readSessionId`, `runContextHandoff` (авторизация, stream, session id, учёт результата); не содержит логики `compact()`. |
| `shared/pi-compact.ts` | Единственный адаптер к позиционной сигнатуре `compact()` Pi 1.12 и к `StreamFn`: ретрай политики через `compactWithHandoff`, слияние заголовков через `Object.assign` (без spread), `errorMessage`; один повтор только при generation token cap. |
| `shared/handoff-format.ts` | Data-only константы `HANDOFF_FRAMING` и `HANDOFF_FORMAT` для `/handoff` и `compaction-plus`. |
| `lib/types.ts` | Общие type guards: `isRecord` (не-null, не-массив) и `isEnoent`. |
| `lib/path.ts` | Канонизация путей инструментов (`~`, `cwd`, `realpath`). |
| `lib/config.ts` | Все пути и пороги/таймауты в одном месте (см. таблицу env ниже). |
| `lib/trace.ts` | Опциональная диагностика в stderr при `PI_KIT_TRACE=1` и `errorMessage`. |

## Модули плагинов

| Плагин | Файлы и ответственность | События / команды | Побочные эффекты |
|---|---|---|---|
| `compaction-plus` | `index.ts` — регистрация и lifecycle Map; `handoff.ts` — `session_before_compact` через `cleanForHandoff`, `createHandoffSignal`/`runContextHandoff`; `hygiene.ts` — захват `tool_result` и `turn_end`-план; `context.ts` — локальные типы, `msgsOf`, `buildCallIndex`, `context_edit`-заметки, защита `SKILL.md`/`skills/`; `prune.ts` и `stale-read.ts` — планировщики. | `session_start`, `session_shutdown`, `tool_result`, `session_before_compact`, `turn_end` | Handoff-компакция и гигиена контекста: вытесняет устаревшие чтения, обрезает старые выводы команд. Хранит только bounded `capturedInputs` в памяти; правки идут в `context_edit`. |
| `handoff` | `index.ts` — команда `/handoff` поверх `shared/handoff-prep.ts`, `shared/handoff-core.ts` и `shared/handoff-format.ts`; настройки компакции читаются из `pi.getSettings()` с per-model overrides и safe-fallback на `DEFAULT_COMPACTION_SETTINGS`. | команда `/handoff` | Создаёт новую сессию Pi с handoff-сообщением; своих файлов не пишет. |
| `prompt` | `index.ts` — тонкая регистрация событий; `profiles.ts` — `applyPromptOptions` (baseline-правила и опции промпта) и `renderSkill`. | `before_agent_start`, `resources_discover` | Пишет `<agentDir>/cache/prompt/SKILL.md` только при изменении содержимого. |
| `connect-timeout` | `index.ts` — тонкий entrypoint; `dispatcher.ts` — type guard `isUndiciModule`, `loadUndici(loader?)`, `installConnectTimeout(pi, undici)` и установка/восстановление dispatcher; `http.ts` — чистые `buildHttpAgentOptions` и разбор `httpIdleTimeoutMs`. | `session_start`, `turn_start`, `session_shutdown` | Ставит undici `EnvHttpProxyAgent` с коротким TCP connect timeout через прямой импорт объявленной зависимости `undici` (без `getPackageDir()`); восстанавливает предыдущий dispatcher на `session_shutdown`. |
| `thinking-levels` | `index.ts` — события, кэш и generation guard; provider проверяется по `baseUrl` и опциональному `PI_THINKING_PROVIDERS`, без привязки к имени provider; `client.ts` — `buildThinkingLevelMap`, `parseThinkingMaps`, `loadThinkingLevelMap` с внедряемыми `fetchImpl`/`timeoutMs`. | `session_start`, `model_select`, `session_shutdown` | Сетевой GET к `${baseUrl}/models`; кэш в памяти очищается на `session_shutdown`. |
| `roi` | `index.ts` — регистрация событий и команды `/roi [dir]`; `session.ts` — state machine сессии, JSONL и статус-строка; `session-tools.ts` — `ToolTracker`, `readStringArg`, `readPromptTokens`, `Delta`; `context-edit.ts` — расчёт экономии `context_edit`; `stats.ts` — чистые агрегаты и `summarizeRoiLog` (битые JSONL-строки пропускаются); `report-core.ts` — `loadRoiRows`, `formatRoiReport`, `runReport`; `report.ts` — CLI поверх `report-core.ts`. | `session_start`, `message_end`, `tool_execution_start`, `tool_execution_end`, `turn_end`, `session_compact`, `session_shutdown`, команда `/roi` | Добавляет JSONL в `<agentDir>/roi/<session>.jsonl` (или `PI_ROI_DIR`); статус-строка в UI; `/roi` и CLI показывают сводку без падения на отсутствующем каталоге. |

`compaction-plus/context.ts` — внутренний модуль `compaction-plus`; локальные типы выведены из публичных типов Pi, без `any` и приватных импортов. `roi/session.ts` инкапсулирует изменяемое состояние ROI, а `roi/session-tools.ts` — учёт инструментов и разбор аргументов; `roi/stats.ts` не зависит от Pi-рантайма и используется CLI-отчётом.

## Архитектурные инварианты

- Тестовые швы живут в отдельных модулях (`connect-timeout/dispatcher.ts`, `thinking-levels/client.ts`), а не реэкспортируются entrypoint'ами.
- `null`-заголовки `ProviderHeaders` передаются в `compact()` через обёртку `StreamFn` в `shared/pi-compact.ts`, без type-cast; позиционный вызов `compact()` изолирован в этом адаптере.
- `handoff-prep.ts` не зависит от Pi-рантайма: `DEFAULT_COMPACTION_SETTINGS` и `pi.getSettings()` читает и передаёт только entrypoint/адаптер.
- `bench/run.mjs` использует только публичные экспорты `@earendil-works/pi-coding-agent` (`DefaultResourceLoader`, `estimateTokens`, `session.subscribe` и т.д.); приватные `dist/*` и `getPackageDir()` в bench не используются. `bench/offline-server.mjs` даёт детерминированный локальный OpenAI-compatible сервер для `--offline`; runner сам создаёт `auth.json`/`models.json`, не читая `~/.pi/agent/models.json`.
- Граф импортов ацикличен; новый модуль в `shared/` допустим только при достижимости из ≥2 плагинных зон.
- `roi/report.ts` — тонкий CLI в `tsconfig.json`, делегирующий `runReport` из `roi/report-core.ts`; `report-core.ts` не импортирует Pi и используется `/roi`, тестами и CLI; агрегаты остаются в `roi/stats.ts`.

## Тесты

- `scripts/run-tests.mjs` собирает `test/*.test.mjs` и запускает `node --test --experimental-strip-types`; каждый файл выполняется в отдельном процессе, а кейсы внутри файлов оформлены гранулярными `test(...)` из `node:test`.
- `test/helpers.mjs` — общий harness с mock ExtensionAPI (`mockCtx`, `VALID_HANDOFF`, `toolPair`); это unit-шов для логики, а не подмена публичного контракта.
- `test/compaction-plus-*.test.mjs` — планировщики и хуки `compaction-plus`: handoff, prune и stale-read покрыты отдельными группами кейсов.
- `test/compaction-plus-stale-read.test.mjs` и `test/roi-session.test.mjs` покрывают `textOfContent`, `coversRange`, `REPLACED_OUTPUT_NOTICE` и range-aware учёт повторов `read`.
- `test/pi-integration.test.mjs` — реальный RPC smoke с установленным `@earendil-works/pi-coding-agent@1.12.0`: CLI находится через публичное поле `bin` пакета, запускает `pi --mode rpc --offline --no-session --agent-dir <tmp>` со всеми 6 `-e` entrypoint'ами и временными `models.json`/`auth.json`, поднимает локальный fake OpenAI-compatible сервер (SSE `/chat/completions` и `/models`) без сети и ключей. Проверяет `get_commands` (`/handoff`, `skill:pi`, запись `SKILL.md`), `get_state`, `get_available_thinking_levels`, реальный `prompt` с ответом ассистента и переписанным prompt-расширением системным промптом/списком tools, `compact` с `details.method: "handoff"`, `/handoff` на пустой сессии, статус ROI, trace `connect-timeout`/`thinking-levels` и отсутствие ошибок загрузки расширений.
- `test/handoff.test.mjs`, `test/handoff-core.test.mjs`, `test/handoff-prep.test.mjs`, `test/prompt.test.mjs`, `test/connect-timeout.test.mjs`, `test/thinking-levels.test.mjs`, `test/roi.test.mjs`, `test/roi-context-edit.test.mjs`, `test/roi-session.test.mjs`, `test/roi-report.test.mjs` — плагины, чистые handoff-модули и резолвер настроек, state machine ROI, `context_edit`-экономия и CLI-отчёт.
- `test/lib.test.mjs` — `lib/config.ts`, `lib/path.ts`, `lib/trace.ts`, `lib/types.ts`.
- `npm test` запускает `scripts/check-style.mjs`, `scripts/run-tests.mjs`, `scripts/check-boundaries.mjs` и `scripts/run-polyglot-tests.mjs`.
- `npm run check:style` проверяет tab-индентацию, LF, финальный newline и отсутствие trailing whitespace; self-test — 6 кейсов, JSDoc-строки `*` разрешены.
- `npm run test:coverage` запускает кросс-платформенный `scripts/test-coverage.mjs`: Node собирает `test/*.test.mjs`, запускает `node --test --experimental-strip-types --experimental-test-coverage --test-coverage-exclude=test/**` и проверяет таблицу покрытия: каждый файл обязан иметь 100% lines, 100% branches и 100% functions.
- `python3 scripts/check-i18n.py` проверяет ссылки, структуру заголовков/код-блоков, 50-язычный switcher, счётчики из `package.json` и семантические маркеры (нормализует Unicode-цифры) во всех 50 переводах `README.md`, `TZ.md`, `DIRECTION.md`, `AGENTS.md`, `compaction-plus/README.md`.
- `scripts/run-tests.mjs` и `scripts/test-coverage.mjs` совместимы с гранулярными `node:test` кейсами; оба раннера используют одинаковый список `test/*.test.mjs`.

## Полиглот-конвейер и упаковка

- `scripts/run-polyglot-tests.mjs [all|rdd]` — единая точка входа (`npm run test:polyglot`): валидация `todo.py validate` и Python unittest скилла RDD. `npm run test:rdd` запускает только RDD-конвейер.
- Пакет не содержит исполняемых CLI-утилит и собственных бинарников; skills ограничены `rdd`, `ponytail`, `write-a-skill`.
- `npm run check:package` упаковывает tarball с `--ignore-scripts`, проверяет состав (наличие `CHANGELOG.md`, skills, отсутствие `bin` и Python-кэша) и делает офлайн `pi install`.
- CI workflows (`.github/workflows/ci.yml`, `release.yml`) ставят Node, `npm ci`, затем запускают typecheck, `npm test`, `npm run check:i18n`, `npm run check:package` и офлайн-bench smoke (`npm run bench:offline -- --task explore-and-answer --out /tmp/bench-offline.json`). Release workflow также прогоняет `npm run check:package` и offline bench до создания GitHub release.

## Конфигурация (env)

| Переменная | По умолчанию | Где действует |
|---|---|---|
| `PI_KIT_TRACE` | выкл. | `lib/trace.ts`: `1`/`true`/`yes`/`on` включает stderr-трейс всех плагинов. |
| `PI_HANDOFF_TIMEOUT_MS` | `300000` | `handoff`, `compaction-plus` (handoff). |
| `PI_CONNECT_TIMEOUT_MS` | `60000` | `connect-timeout`. |
| `PI_THINKING_FETCH_TIMEOUT_MS` | `10000` | `thinking-levels`. |
| `PI_THINKING_PROVIDERS` | все provider с `baseUrl` | `thinking-levels`: опциональный comma-separated allowlist имён provider. |
| `PI_ROI_DIR` | `<agentDir>/roi` | `roi`: JSONL, `/roi` без аргумента и CLI без аргумента. |
| `PI_PRUNE_PROTECT_TOKENS` | `40000` | `compaction-plus` (окно защиты от обрезки). |
| `PI_PRUNE_MIN_SAVING_TOKENS` | `20000` | `compaction-plus` (минимальная суммарная экономия за ход). |
| `PI_PRUNE_MIN_RESULT_TOKENS` | `50` | `compaction-plus` (минимальный размер вывода-кандидата). |
| `PI_PRUNE_MAX_EDITS` | `120` | `compaction-plus` (лимит правок за ход). |
| `PI_PRUNE_TAIL_CHARS` | `800` | `compaction-plus` (длина хвоста в пометке). |
| `PI_COMPACTION_MAX_CAPTURED_INPUTS` | `2048` | `compaction-plus` (размер Map входов). |

`PI_CONNECT_TIMEOUT_MS` фиксируется при загрузке `connect-timeout`; остальные таймауты и `PI_PRUNE_*` читаются при вызове.

## Внешние границы

- Публичные импорты Pi: только `@earendil-works/pi-coding-agent` (типы и API); приватные пути `dist/*` и пакет `@earendil-works/pi-ai` запрещены boundary-checker'ом.
- `connect-timeout` реализует разбор `httpIdleTimeoutMs` локально (число/строка/`disabled`, как в settings Pi) и использует объявленную зависимость `undici` напрямую в `dispatcher.ts`; при недоступном/невалидном модуле плагин молча отключается и пишет trace.
- Версия Pi задаётся один раз: `devDependencies["@earendil-works/pi-coding-agent"] = "1.12.0"` в `package.json` и фиксируется в `package-lock.json`; `peerDependencies` — `>=1.12.0 <2`. CI и release ставят зависимости через `npm ci`, без дублирующей `PI_VERSION` в workflow.
- `tsconfig.json` проверяет только TypeScript-исходники расширений, `shared/` и `lib/` с `strict`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `exactOptionalPropertyTypes`; `.mjs`-тесты, скрипты и `bench/` проверяются запуском.
- В исходниках `.ts` используется tab-отступ (включая `prompt/index.ts`), без trailing whitespace.
- Пакетные ресурсы остаются на верхнем уровне: 6 расширений и 3 skills из `package.json` (`pi.extensions`, `pi.skills`). Репозиторий остаётся одним npm-пакетом `pi-kit` с единой версией; независимые npm-пакеты не выделяются, а границы обеспечиваются зонами `shared/`/`lib/` и автоматическими проверками; `files` в `package.json` ограничивает публикацию runtime-ресурсами и документацией.

## Проверка

```bash
npm test                                  # style + granular node:test + boundaries + polyglot
npm run test:coverage                      # per-file 100% lines/branches/functions
npm run check:types                        # tsc --noEmit (strict flags)
npm run check:style                        # tabs/LF/final newline/trailing whitespace + self-test
npm run check:boundaries                   # AST-границы, циклы, допуск shared + self-test
npm run test:polyglot                      # RDD validation + Python unittest
npm run check:i18n                         # ссылки, структура, код-блоки и семантические маркеры 50 переводов
npm run check:package                      # tarball contents and offline pi install
npm run bench:offline                      # детерминированный offline-bench smoke без сети
npm run roi                                # CLI-сводка ROI
```
