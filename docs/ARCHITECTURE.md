# Архитектура pi-plugins

Одна страница: что чем владеет, какие зависимости разрешены и какие побочные эффекты есть у плагинов.

## Правило изоляции

- Каталог плагина (`compaction-plus/`, `handoff/`, `prompt/`, `connect-timeout/`, `thinking-levels/`, `roi/`) может импортировать только свои файлы, `shared/`, `lib/`, `node:*` и публичный `@earendil-works/pi-coding-agent`.
- Ни один плагин не импортирует другой плагин и не знает его имён.
- `shared/` — доменные модули и контракты, общие для нескольких плагинов (`blk-command.ts`, `handoff-prep.ts`, `handoff-core.ts`, `pi-compact.ts`, `handoff-format.ts`); они могут импортировать только `shared/`, `lib/`, `node:*` и публичный API Pi. Новый модуль попадает сюда только если его достижимо используют минимум два разных плагина; это проверяется автоматически по графу импортов.
- `lib/` — общий инфраструктурный слой без привязки к плагину и без runtime-зависимости от Pi; он может импортировать только `lib/` и `node:*`. Compaction-специфика (`context.ts`, `prune.ts`, `stale-read.ts`) в `lib/` не попадает.
- Внешние импорты — deny-by-default: в runtime-зонах разрешены только `@earendil-works/pi-coding-agent` (без подпутей `dist/*`) и встроенные модули `node:*`. В `test/`, `scripts/`, `bench/` дополнительно разрешены файлы репозитория и локальный `typescript` (только в `scripts/`). `@earendil-works/pi-ai`, `undici` и прочие пакеты статически импортировать нельзя. `bench/run.mjs` — единственное исключение для вычисляемых динамических импортов: он намеренно загружает внутренности Pi по пути из `getPackageDir()`.
- Правило проверяется автоматически: `node scripts/check-boundaries.mjs` (входит в `npm test`). Скрипт разбирает исходники через TypeScript compiler API (`ts.createSourceFile`) в AST и проверяет `ImportDeclaration`, `ExportDeclaration`, `ImportEqualsDeclaration`, `ImportTypeNode`, динамические `import()` и `require()`. Вычисляемые specifier'ы запрещаются вне `bench/`, комментарии и строки не дают ложных срабатываний; allowlist внешних импортов проверяется отдельно. Дополнительно по графу относительных импортов проверяются отсутствие циклов (включая `shared/` и `lib/`) и допуск каждого модуля `shared/` минимум из двух плагинных зон. Self-test покрывает позитивные/негативные кейсы границ и графа.

## Общие слои `shared/` и `lib/`

| Файл | Назначение |
|---|---|
| `shared/blk-command.ts` | Разбор `blk-*`/`blk-toolkit.sh` из bash-команд, `textOfContent`, `REPLACED_OUTPUT_NOTICE`, `blkReadRange`, `coversRange`; используется `compaction-plus` и `roi`. |
| `shared/handoff-prep.ts` | Чистая подготовка handoff: `cleanForHandoff` и `buildHandoffPreparation(projection, countTokens)`; Pi-типы импортируются только как типы, счётчик токенов внедряется вызывающим кодом. |
| `shared/handoff-core.ts` | Оркестрация handoff: `createHandoffSignal`, `readSessionId`, `runContextHandoff` (авторизация, stream и session id); не содержит логики `compact()`. |
| `shared/pi-compact.ts` | Единственный адаптер к позиционной сигнатуре `compact()` Pi 1.12: ретрай политики, обёртка `StreamFn` для `null`-заголовков и один повтор при generation token cap. |
| `shared/handoff-format.ts` | Data-only константы `HANDOFF_FRAMING` и `HANDOFF_FORMAT` для `/handoff` и `compaction-plus`. |
| `lib/types.ts` | Общие type guards: `isRecord` (не-null, не-массив) и `isEnoent`. |
| `lib/path.ts` | Канонизация путей инструментов (`~`, `cwd`, `realpath`). |
| `lib/config.ts` | Все пути и пороги/таймауты в одном месте (см. таблицу env ниже). |
| `lib/trace.ts` | Опциональная диагностика в stderr при `PI_KIT_TRACE=1`. |

## Модули плагинов

| Плагин | Файлы и ответственность | События / команды | Побочные эффекты |
|---|---|---|---|
| `compaction-plus` | `index.ts` — только регистрация и lifecycle Map; `handoff.ts` — `session_before_compact` через `cleanForHandoff`, `createHandoffSignal`/`runContextHandoff`; `hygiene.ts` — захват `tool_result` и `turn_end`-план; `context.ts` — локальные типы, `msgsOf`, `buildCallIndex`, `context_edit`-заметки, защита `SKILL.md`/`skills/`; `prune.ts` и `stale-read.ts` — планировщики. | `session_start`, `session_shutdown`, `tool_result`, `session_before_compact`, `turn_end` | Handoff-компакция и гигиена контекста: вытесняет устаревшие чтения, обрезает старые выводы команд. Хранит ограниченную Map входов на сессию; сбрасывает её на старте/завершении. Диск не пишет. |
| `handoff` | `index.ts` — команда `/handoff` поверх `shared/handoff-prep.ts`, `shared/handoff-core.ts` и `shared/handoff-format.ts`, использует тот же `buildHandoffPreparation`/`createHandoffSignal`/`runContextHandoff`. | команда `/handoff` | Создаёт новую сессию Pi с handoff-сообщением; своих файлов не пишет. |
| `prompt` | `index.ts` — тонкая регистрация событий; `profiles.ts` — `PromptProfile`, `leanProfile`, `applyPromptOptions`, `renderSkill` и константы контрактов. | `before_agent_start`, `resources_discover` | Пишет `<agentDir>/cache/prompt/SKILL.md` только при изменении содержимого. |
| `connect-timeout` | `index.ts` — тонкий entrypoint; `dispatcher.ts` — type guard `isUndiciModule`, `loadUndici(loader?)`, `installConnectTimeout(pi, undici)` и установка/восстановление dispatcher; `http.ts` — чистые `buildHttpAgentOptions` и разбор `httpIdleTimeoutMs`. | `session_start`, `turn_start`, `session_shutdown` | Ставит undici `EnvHttpProxyAgent` с коротким TCP connect timeout; достаёт `undici` через `getPackageDir()` без приватных импортов Pi; восстанавливает предыдущий dispatcher на `session_shutdown`. |
| `thinking-levels` | `index.ts` — события, кэш и generation guard; `client.ts` — `buildThinkingLevelMap`, `parseThinkingMaps`, `loadThinkingLevelMap` с внедряемыми `fetchImpl`/`timeoutMs`. | `session_start`, `model_select`, `session_shutdown` | Сетевой GET к `${baseUrl}/models`; кэш в памяти очищается на `session_shutdown`. |
| `roi` | `index.ts` (18 строк) — только регистрация событий; `session.ts` — state machine сессии, JSONL и статус-строка; `context-edit.ts` — расчёт экономии `context_edit`; `stats.ts` — чистые агрегаты и `summarizeRoiLog`; `report.ts` — типизированный CLI-сводка. | `session_start`, `message_end`, `tool_execution_start`, `tool_execution_end`, `turn_end`, `session_compact`, `session_shutdown` | Добавляет JSONL в `<agentDir>/roi/<session>.jsonl` (или `PI_ROI_DIR`); статус-строка в UI. |

`compaction-plus/context.ts` — внутренний модуль `compaction-plus`; локальные типы выведены из публичных типов Pi, без `any` и приватных импортов. `roi/session.ts` инкапсулирует всё изменяемое состояние ROI; `roi/stats.ts` не зависит от Pi-рантайма и используется CLI-отчётом.

## Архитектурные инварианты

- Тестовые швы живут в отдельных модулях (`connect-timeout/dispatcher.ts`, `thinking-levels/client.ts`), а не реэкспортируются entrypoint'ами.
- `null`-заголовки `ProviderHeaders` передаются в `compact()` через обёртку `StreamFn` в `shared/pi-compact.ts`, без type-cast; позиционный вызов `compact()` изолирован в этом адаптере.
- Граф импортов ацикличен; новый модуль в `shared/` допустим только при достижимости из ≥2 плагинных зон.
- `roi/report.ts` — типизированный CLI в `tsconfig.json`, проверяемый тестами и style gate; агрегаты остаются в `roi/stats.ts`.

## Тесты

- `scripts/run-tests.mjs` — тонкий раннер: собирает `test/*.test.mjs` и запускает встроенный `node --test --experimental-strip-types`; каждый файл получает отдельный процесс.
- `test/helpers.mjs` — общий harness с mock ExtensionAPI (`mockCtx`, `VALID_HANDOFF`, `toolPair`); это unit-шов для логики, а не подмена публичного контракта.
- `test/compaction-plus-*.test.mjs` — планировщики и хуки `compaction-plus` напрямую через их модули.
- `test/blk-command.test.mjs` — разбор bash-подмножества для `blk-*` (`pipes`, redirections, escapes, флаги, обёртки), `textOfContent`, `blkReadRange`, `coversRange`.
- `test/pi-integration.test.mjs` — контрактный smoke с установленным `@earendil-works/pi-coding-agent@1.12.0`: CLI находится через публичное поле `bin` пакета (`getPackageDir()` + `package.json`), запускает `pi --mode rpc --offline --no-session --agent-dir <tmp>` со всеми 6 `-e` entrypoint'ами; проверяет `/handoff`, `skill:pi`/`SKILL.md`, `get_state`, реальное выполнение `/handoff` через RPC `prompt` на пустой сессии (уведомление «нечего переносить»), статус ROI и отсутствие ошибок загрузки расширений без сети и API-ключей. Дочерний процесс получает отдельный `NODE_V8_COVERAGE`, чтобы не смешивать замер покрытия.
- `test/handoff.test.mjs`, `test/handoff-core.test.mjs`, `test/prompt.test.mjs`, `test/connect-timeout.test.mjs`, `test/thinking-levels.test.mjs`, `test/roi.test.mjs`, `test/roi-context-edit.test.mjs`, `test/roi-session.test.mjs`, `test/roi-report.test.mjs` — плагины, чистые handoff-модули и адаптер, state machine ROI, `context_edit`-экономия и CLI-отчёт.
- `test/lib.test.mjs` — `lib/config.ts`, `lib/path.ts`, `lib/trace.ts`, `lib/types.ts`.
- `npm test` запускает `scripts/check-style.mjs`, `scripts/run-tests.mjs` (Node test runner, файлы изолированы) и `scripts/check-boundaries.mjs` (self-test + граф).
- `npm run check:style` проверяет tab-индентацию, LF, финальный newline и отсутствие trailing whitespace; self-test — 6 кейсов, JSDoc-строки `*` разрешены.
- `npm run test:coverage` запускает кросс-платформенный `scripts/test-coverage.mjs`: Node сам собирает `test/*.test.mjs` (работает в Windows cmd/PowerShell и POSIX), запускает `node --test --experimental-strip-types --experimental-test-coverage --test-coverage-exclude=test/**` с порогами line 100 / functions 100 / branches 98.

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

- Публичные импорты Pi: только `@earendil-works/pi-coding-agent` (типы и API); приватные пути `dist/*` и пакет `@earendil-works/pi-ai` запрещены boundary-checker'ом.
- `connect-timeout` реализует разбор `httpIdleTimeoutMs` локально (число/строка/`disabled`, как в settings Pi) и достаёт `undici` из установленного пакета Pi через `getPackageDir()`; если `undici` недоступен или не проходит type guard, плагин молча отключается и пишет trace.
- Версия Pi задаётся один раз: `devDependencies["@earendil-works/pi-coding-agent"] = "1.12.0"` в `package.json` и фиксируется в `package-lock.json`; `peerDependencies` — `>=1.12.0 <2`. CI и release ставят зависимости через `npm ci`, без дублирующей `PI_VERSION` в workflow.
- `tsconfig.json` проверяет только TypeScript-исходники расширений, `shared/` и `lib/` с `strict`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `exactOptionalPropertyTypes`; `.mjs`-тесты, скрипты и `bench/` проверяются запуском.
- В исходниках `.ts` используется tab-отступ (включая `prompt/index.ts`), без trailing whitespace.

## Проверка

```bash
npm test                                  # check-style + node --test test/*.test.mjs + AST/граф boundary-checker
npm run test:coverage                     # test-coverage.mjs: line 100 / functions 100 / branches 98
npm run check:style                       # tabs/LF/final newline/trailing whitespace + self-test
npm run check:types                       # tsc --noEmit (strict flags)
npm run check:boundaries                  # AST-границы, циклы, допуск shared + self-test
python3 scripts/check-i18n.py             # ссылки и структурная синхронность 50 переводов
rm -rf /tmp/pi-clean-check && mkdir -p /tmp/pi-clean-check
git archive HEAD | tar -x -C /tmp/pi-clean-check  # после коммита всех новых файлов
test -x /tmp/pi-clean-check/bin/blk-edit && test -x /tmp/pi-clean-check/bin/blk-read
```

Пакетные ресурсы остаются на верхнем уровне: 6 расширений и 5 skills из `package.json` (`pi.extensions`, `pi.skills`). Репозиторий остаётся одним npm-пакетом `pi-kit` с единой версией: независимые npm-пакеты не выделяются, а границы обеспечиваются зонами `shared/`/`lib/` и автоматическими проверками; `files` в `package.json` ограничивает публикацию runtime-ресурсами и документацией.
