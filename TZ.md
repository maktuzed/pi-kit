# TZ.md — техническое задание

Файл фиксирует цель и требования к репозиторию `pi-kit`. Задач, историй и чек-листов здесь нет.

## 1. Назначение

`pi-kit` — личная мастерская для Pi Roam. В репозитории сейчас только то, что нужно для работы над своими плагинами и двумя скиллами:

- `plugins/compaction/` — плагин компакции `maktuzed.compaction`;
- `plugins/interrupt/` — плагин `maktuzed.interrupt` (web-фасет `web.tsx`: Enter в занятом разговоре прерывает запуск и отправляет сообщение);
- `skills/rdd/` и `skills/write-a-skill/` — два скилла;
- `scripts/install.mjs` — установка плагинов и скиллов одной командой;
- документация репозитория и плагинов.

Цель плагина компакции — своя компакция контекста в Pi Roam: свои сводки и/или своя политика компакции поверх встроенной задачи Durable `CompactionTask`. Это сознательное исключение из правила «не дублировать платформу»: так решил владелец.

`maktuzed.interrupt` — согласованное изменение поведения композера сессии: в занятом разговоре обычный Enter прерывает текущий запуск (как Stop) и сразу отправляет набранное сообщение новым запуском вместо постановки в очередь как steer. Остальные встроенные возможности Pi Roam не дублируются.

Репозиторий не является пакетом Pi CLI. Код Pi CLI-версии (0.3.2) удалён из текущего дерева и остаётся в истории git; возвращать его в текущее дерево не нужно. MCP-серверы, шаблоны промптов и инструкций, конфиги и бенчмарк в текущую область не входят: если понадобятся, сначала меняется это ТЗ. Единственный скрипт в репозитории — `scripts/install.mjs` для установки содержимого pi-kit (FR-6).

## 2. Три слоя Pi Roam

Каждый артефакт репозитория относится к одному из слоёв и не подменяет другой.

| Слой | Что это | Где живёт | В репозитории |
|---|---|---|---|
| Плагины | код, виды вещей, UI, инструменты агентов, хуки | Pi Roam, `plugins/<name>/` | исходники |
| Файлы на машинах | скиллы, `AGENTS.md`, шаблоны промптов, `mcp.json` | `~/.config/pi/...` или `.pi/...` на машине сессии | исходники; установка на каждую машину отдельно |
| Вещи в сторе Pi | инструкции, переключатели инструментов, MCP-серверы, роли и места | хранилище Pi | не хранятся в репозитории |

## 3. Функциональные требования

### FR-1 — Раскладка

Корень репозитория содержит:

- `plugins/compaction/` и `plugins/interrupt/` — два плагина;
- `skills/rdd/`, `skills/write-a-skill/` — два скилла;
- `docs/` — `ARCHITECTURE.md`, `OPEN-QUESTIONS.md`, `README.md`;
- `scripts/install.mjs` — установка всего содержимого одной командой;
- `README.md`, `TZ.md`, `AGENTS.md`, `DIRECTION.md`, `CHANGELOG.md`, `THIRD_PARTY_NOTICES.md`, `LICENSE`;
- корневые `package.json`, `package-lock.json`, `tsconfig.json`, `biome.json`, `.gitignore`;
- `.github/workflows/` — CI и release.

Корневой `package.json` — пакет репозитория-плагина (Chord layout C): `"chord": { "plugins": ["plugins/compaction", "plugins/interrupt"] }`; одна папка-источник покрывает оба плагина. `pi-roam plugin check .` проверяет каждый `plugin.json` (имя, версия, README, CHANGELOG) и общий корневой `package.json` (`type: module`, `keywords: ["pi-roam-plugin"]`, peer/dev `@earendil-works/pi-roam`, exports, tsconfig); сверка `version`/`description` корня с `plugin.json` действует только при одном плагине. Версии плагинов — в их `plugin.json` и `CHANGELOG.md`.

### FR-2 — Плагин компакции `maktuzed.compaction`

- Имя `maktuzed.compaction`, версия `0.1.0`; неймспейс `maktuzed.*` (не `pi.*` и не `earendil.*`).
- Назначение: своя компакция контекста в сессиях Pi Roam — свои сводки и/или своя политика порогов, ручного запуска и настроек. Использовать штатную задачу Durable `CompactionTask` (её хуки и настройки) или, если понадобится, собственный механизм; не ломать встроенную компакцию, пока новое поведение не готово и не проверено.
- Текущая стадия:
  - worker-фасет `worker.ts` добавляет always-installed расширение через `self.contribute(HarnessPlugins, [COMPACTION_EXTENSION])`;
  - расширение `maktuzed.compaction.hooks` несёт `beforeCompact`-хук на `CompactionTask` (из `@earendil-works/pi-roam/v1/worker`);
  - `decideCompaction` в `hooks.ts` возвращает `{ kind: "summary", summary }` с детерминированным архивом заменяемого префикса без вызова LLM: `user` сохраняется дословно и защищён (не режется посередине, при переполнении опускаются только самые старые `[User]`, самое новое остаётся целиком), текст `assistant` дословно, пока влезает, thinking выбрасывается, вызовы инструментов и результаты сжимаются head+tail, оставшийся tool-трафик ограничен 24 000 символами (старые блоки опускаются с маркером, даже если весь архив влезает в общий бюджет), прошлая сводка разбирается на блоки и заголовок снимается (в том числе от прежней формулировки), переносится без вложенности, сводка до нашего архива сохраняется дословно с меткой `[Earlier summary — older, may be outdated; later messages below are newer]`; размер ограничен четвертью окна модели в токенах (4 символа на токен, минимум 4000; запасной предел 160 000) минус символы system prompt (секции и tools, включая `AGENTS.md`, который остаётся в system prompt и в архив не копируется); при переполнении порядок пропуска: старые tool-блоки, затем старые ответы `assistant` и старая сводка, затем старые `user` (пока остаётся больше одного), старые маркеры каждого вида сворачиваются в один совокупный; общей head+tail обрезки архива нет;
  - `test/hooks.test.ts` проверяет архив и реальные компакции `Conversation.compact` на синтетических диалогах через `testServer` + `testHarness` с faux-моделью (включая отсутствие вызова суммаризатора, перенос архива во вторую компакцию, переполнение с сохранением среднего user-сообщения, защиту `[User]`, лимит tool-трафика 24 000 символов, снятие старого заголовка, повторное переполнение со сворачиванием маркеров в один, расчёт бюджета с system prompt и компакцию с `AGENTS.md`);
  - `README.md` (начинается с `# Title` и абзаца), `CHANGELOG.md` с `## [0.1.0]`, `docs/plan.md`.
- Требования к развитию:
  - своя логика решений — в `decideCompaction` / `beforeCompact` (`summary`, `decline`, `undefined`) и/или через владение полем `compaction` в `HarnessSettings`;
  - изменения поведения покрываются тестами Pi Roam (`testHarness` с faux-моделью и/или `testServer`), а не только юнит-тестом;
  - расход модели, повторы, отмена и кэш при своей сводке должны быть понятны и по возможности учтены; текущий детерминированный архив модель не зовёт, поэтому этих вопросов пока не касается;
  - инструменты агентов и UI (если появятся) — по правилам Pi Roam: инструменты через kind с переключателями, UI через `web.tsx`, без дублирования `pi.context`, `pi.prompt`, `pi.tools`, `pi.debug`, `pi.providers`, `pi.mcp`;
  - структура и проверки — по `pi:writing-plugins`, `pi:plugins`, `pi:harness`, `pi:testing`.

### FR-3 — Плагин interrupt `maktuzed.interrupt`

- Имя `maktuzed.interrupt`; версия — в `plugin.json` и `CHANGELOG.md`; неймспейс `maktuzed.*` (не `pi.*` и не `earendil.*`).
- Назначение: web-фасет `web.tsx` меняет поведение композера сессии в занятом разговоре агента. Обычный Enter прерывает текущий запуск (как Stop) и сразу отправляет набранное сообщение новым запуском вместо постановки в очередь как steer. Текст, чипы, вложения, упоминания и модель сохраняются; если прерывание не удалось, сообщение уходит обычным путём.
- Не меняются: Alt+Enter (Queue/followUp), Enter в покое, отправка людям и в чат-режиме, Stop и `maktuzed.compaction`.
- Текущая стадия: фасет `web.tsx`, `plugin.json`, `plugin.ts`, тесты в `test/`, `README.md`, `CHANGELOG.md`.
- Изменения поведения покрываются тестами Pi Roam: юнит-тесты чистых проверок (`test/keys.test.ts`) и браузерный тест `openPage` (`test/browser.test.ts`, запускается при `PI_ROAM_BROWSER_TESTS=1` и заданном `CHROMIUM_BIN`); структура и проверки — по `pi:writing-plugins`, `pi:plugins`, `pi:testing`.

### FR-4 — Скиллы

- В репозитории ровно два скилла: `skills/rdd/` и `skills/write-a-skill/`; `ponytail` и остальные удалены.
- Скилл — папка `skills/<name>/` с `SKILL.md` (frontmatter: `name`, `description`; при необходимости `disable-model-invocation: true`) и, если нужно, скриптами и материалами.
- Скиллы — машинный контент: на машину ставятся копией или симлинком (по умолчанию командой установки — симлинками в `~/.config/pi/skills/`; `--copy`, `--skills-dir` для других вариантов); каждая машина (This device, SSH, Radius) настраивается отдельно. В плагин скиллы не упаковываются.
- `rdd` перенесён вместе со скриптами; его проверки (`todo.py validate`, unittest) должны проходить.
- `write-a-skill` перенесён как есть; его текст ещё ссылается на пути и проверки Pi CLI. Адаптация под Pi Roam — задача в `docs/OPEN-QUESTIONS.md`; до неё скилл не считается приведённым к Pi Roam.

### FR-5 — Документация

- Рабочий язык документации репозитория — русский; публичные README плагинов могут дублироваться на английском.
- `docs/ARCHITECTURE.md` описывает Pi Roam в нужном объёме, устройство компакции и плагинов, раскладку и историю удалённого.
- `docs/OPEN-QUESTIONS.md` содержит только открытые вопросы; решённое переносится в `TZ.md` и `ARCHITECTURE.md`.
- Документация плагинов (`plugins/compaction/README.md`, `plugins/interrupt/README.md`, `docs/<topic>.md` внутри плагинов) читается людьми и агентами через `pi.docs`.
- Изменение архитектуры, состава репозитория или поведения плагинов отражается в `TZ.md`, `docs/ARCHITECTURE.md`, `CHANGELOG.md` и README затронутых папок в том же изменении.

### FR-6 — Установка одной командой

- `npm run install:pi` (он же `node scripts/install.mjs`) устанавливает всё содержимое pi-kit на текущую машину:
  - плагины `plugins/compaction` и `plugins/interrupt` — корнем репозитория как одной папкой-источником в работающий Pi Roam через `pi-roam plugin install <repo> --yes`; повторный запуск применяет изменения через `pi-roam apply` для состояний `ready`/`deps_changed`, а для остальных (кроме устаревшего failed «is current already») — через `plugin retry`; после установки проверяется, что все имена из `chord.plugins` (`maktuzed.compaction`, `maktuzed.interrupt`) есть в `pi-roam plugin list` в состоянии `loaded`; список плагинов и их имена скрипт читает из `package.json` и `plugin.json`, поэтому новые плагины в `chord.plugins` подхватываются без правки скрипта;
  - скиллы `skills/*` — симлинками в `~/.config/pi/skills/` по умолчанию, копиями с `--copy`.
- Скрипт идемпотентен: уже установленные свои симлинки/копии распознаются; существующие чужие файлы с теми же именами не перезаписываются без `--force`.
- Флаги: `--dry-run`, `--copy`, `--force`, `--skills-only`, `--plugin-only`, `--skills-dir DIR`, `--help`. `--skills-only` не требует `pi-roam` и работающего Pi.
- Скрипт написан на Node без внешних зависимостей (совместим с Node 22+); установка плагинов требует запущенного Pi Roam и `pi-roam` в `PATH`. Скиллы на SSH/Radius-машинах ставятся отдельным запуском там.

## 4. Нефункциональные требования

### NFR-1 — Границы платформы

Новый код пишется только под Pi Roam (`@earendil-works/pi-roam`, импорт из `/v1`, `/v1/worker`, `/v1/web`, `/v1/testing`; фасеты плагина). Код и API Pi CLI (`@earendil-works/pi-coding-agent`, `pi.extensions`, TUI-хуки, старые хуки и пути) не используются и не возвращаются.

### NFR-2 — Границы дублирования

Кроме собственных компакции (FR-2) и interrupt (FR-3), не переписывать то, что уже даёт Pi Roam: `pi.context` (поиск/чтение истории, handoff), `pi.prompt` (инструкции, `AGENTS.md`, скиллы, шаблоны), `pi.tools`, `pi.debug` (Session Info), `pi.providers`, `pi.mcp`.

### NFR-3 — Воспроизводимость

- Node >= 26.15.1; `@earendil-works/pi-roam` `1.12.0` — peer `^1.12.0` и dev-зависимость; версия зафиксирована в `package-lock.json`.
- `tsconfig.json` и `biome.json` наследуют конфиги Pi Roam (`@earendil-works/pi-roam/tsconfig.plugin.json`, `biome.plugin.json`).
- `package.json` репозитория и плагинов не перечисляет host-пакеты (React, React DOM, Elanor и т.п.) в `dependencies`; `@earendil-works/pi-roam` никогда не в `dependencies`.
- `npm run format`, `npm run check`, `npm test` проходят на чистом клоне после `npm ci --ignore-scripts --include=optional`.

### NFR-4 — Безопасность

В репозитории нет секретов, токенов, ключей, OAuth-сессий, транскриптов, данных Pi и `node_modules`; `package-lock.json` — можно и нужно.

### NFR-5 — Измеряемость

Изменения компакции, влияющие на модель (сводка, пороги, набор инструментов), проверяются измерениями Pi Roam (`pi.debug` Session Info: Trace, токены/кэш/стоимость, Prompt, Context; `pi.usage`; транскрипт) и тестами на faux-модели; решение принимается по цифрам и явно фиксируется.

### NFR-6 — История

0.3.2 — последняя версия пакета для Pi CLI; её код и артефакты сохраняются в истории git. Из текущего дерева legacy-код Pi CLI удалён; `THIRD_PARTY_NOTICES.md` содержит только актуальные уведомления (`skills/rdd`, `skills/write-a-skill`).

## 5. Проверка

- Плагины: `npm run format`; `npm run check` (`tsc -p .`, `biome check --error-on-warnings .`, `pi-roam plugin check .`); `npm test` (`node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=120000 "plugins/*/test/*.test.ts"`); браузерный тест interrupt — `PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/path/to/chromium node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=120000 "plugins/interrupt/test/browser.test.ts"` (без этих переменных тест пропускается в `npm test`).
- Скиллы: валидный frontmatter `SKILL.md`; `rdd` — `python3 -m unittest discover -s skills/rdd/scripts -p 'test_*.py'` и `todo.py --root skills/rdd validate` (проверять на копии/не загрязнять дерево; см. AGENTS.md).
- Установка: `node --check scripts/install.mjs`; `npm run install:pi -- --dry-run`; `--skills-only --dry-run`; сценарии симлинк/копия/конфликт/`--force` — на временном каталоге скиллов; плагинная часть — на изолированном Pi (`XDG_*` во временном каталоге) или на рабочем Pi после явного решения; после установки все плагины из `chord.plugins` в состоянии `loaded`.
- Документация: ссылки и структура проверяются вручную; отдельного скрипта проверки документации сейчас нет.
- Релиз: `.github/workflows/ci.yml` на Node 26 выполняет те же проверки; `release.yml` создаёт GitHub release по тегу `v*`.

## 6. Архитектура

Детали — в `docs/ARCHITECTURE.md`. Границы ответственности зафиксированы в FR-1–FR-6; открытые вопросы — в `docs/OPEN-QUESTIONS.md`.
