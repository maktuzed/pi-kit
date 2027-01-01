# AGENTS.md

Правила для агентов, работающих в этом репозитории. Кратко; детали — в `TZ.md` и `docs/ARCHITECTURE.md`.

## Что это за репозиторий

`pi-kit` — личная мастерская для Pi Roam. Сейчас в репозитории только:

- `plugins/compaction/` — плагин компакции `maktuzed.compaction` (Pi Roam);
- `plugins/interrupt/` — плагин `maktuzed.interrupt` (web-фасет `web.tsx`: Enter в занятом композере);
- `skills/rdd/` и `skills/write-a-skill/` — два скилла (машинный контент);
- `scripts/install.mjs` — установка всего содержимого в Pi Roam одной командой (`npm run install:pi`);
- `docs/` и документация репозитория.

Pi CLI-версия (0.3.2) удалена из текущего дерева и осталась в истории git. Не возвращать старые каталоги и скрипты (`compaction-plus/`, `handoff/`, `prompt/`, `connect-timeout/`, `thinking-levels/`, `roi/`, `ponytail/`, `lib/`, `shared/`, `test/`, `bench/`, старые `scripts/check-*`, `mcp/`, `prompts/`, `instructions/`, `config/`) без явного решения владельца и обновления `TZ.md`; в `scripts/` сейчас только `install.mjs`.

## Правила

- Новый код — только под Pi Roam (`@earendil-works/pi-roam`, импорт из `/v1`): фасеты `server.ts` / `worker.ts` / `web.tsx`, тесты через `/v1/testing`. Никаких `@earendil-works/pi-coding-agent`, `pi.extensions`, хуков и TUI Pi CLI.
- Сознательные исключения из правила «не дублировать встроенное» — своя компакция и `maktuzed.interrupt` (решения владельца). Остальное встроенное не дублировать: `pi.context` (search/read/handoff), `pi.prompt`, `pi.tools`, `pi.debug`, `pi.providers`, `pi.mcp`.
- Плагин = одна вещь; имена `maktuzed.compaction` и `maktuzed.interrupt` (неймспейс `maktuzed.*`, не `pi.*` и не `earendil.*`). Структура — по `pi:writing-plugins` и `pi:plugins`.
- Worker-фасет `maktuzed.compaction` добавляет always-installed расширение через `self.contribute(HarnessPlugins, [COMPACTION_EXTENSION])`; `beforeCompact`-хук на `CompactionTask` возвращает детерминированный архив-сводку без вызова LLM (`{ kind: "summary", summary }`). `[User]` защищены от обрезки (самое новое остаётся целиком, старые опускаются маркером только после tool-блоков, старых ответов `assistant` и старой сводки), оставшийся tool-трафик ограничен 24 000 символами, system prompt и `AGENTS.md` в архив не копируются и вычитаются из его бюджета. Не менять его поведение, не добавив тест на `testHarness`/реальную компакцию и не описав решение в `docs/`.
- `maktuzed.interrupt` — web-фасет `web.tsx`: в занятом разговоре агента обычный Enter в композере сессии прерывает текущий запуск (как Stop) и сразу отправляет набранное сообщение новым запуском вместо постановки в очередь как steer; текст, чипы, вложения, упоминания и модель сохраняются, при неудачном прерывании сообщение уходит обычным путём. Alt+Enter (Queue/followUp), Enter в покое, отправка людям и в чат-режиме, Stop и `maktuzed.compaction` не меняются. Не менять поведение без теста и описания в `docs/`.
- Корневой `package.json` — пакет репозитория (Chord layout C: `"chord": { "plugins": ["plugins/compaction", "plugins/interrupt"] }`; одна папка-источник покрывает все плагины). `@earendil-works/pi-roam` — peer и dev, никогда не `dependencies`; `keywords: ["pi-roam-plugin"]`. `version`/`description` корня сверяются с `plugin.json` только когда плагин один; при нескольких `pi-roam plugin check .` проверяет каждый `plugin.json` отдельно.
- Скиллы — только `skills/rdd/` и `skills/write-a-skill/`; новые скиллы — только по явному решению. `SKILL.md` с frontmatter `name`, `description`; в плагин скиллы не упаковываются, ставятся на машину отдельно командой `npm run install:pi` (`--skills-only` — только скиллы, `--copy` — копиями; по умолчанию симлинки в `~/.config/pi/skills/`).
- `write-a-skill/SKILL.md` пока ссылается на старые пути Pi CLI — это известный открытый вопрос, а не образец для новых правил.
- Секреты, токены, OAuth-сессии, транскрипты, данные Pi и `node_modules` в репозиторий не попадают.
- Документация на русском; при изменении архитектуры, состава репозитория или поведения плагинов обновлять `TZ.md`, `docs/ARCHITECTURE.md`, `docs/OPEN-QUESTIONS.md`, `CHANGELOG.md` и документацию затронутых плагинов (`plugins/compaction/`, `plugins/interrupt/`). Открытые решения — в `docs/OPEN-QUESTIONS.md`.

## Проверка

Нужен Node >= 26.15.1 (как у Pi Roam 1.12.0).

```sh
npm install --ignore-scripts --include=optional
npm run format
npm run check   # tsc, Biome, pi-roam plugin check .
npm test
```

- Плагины: `npm run check` должен заканчиваться `no findings`; `npm test` — зелёный; браузерный тест web-фасета interrupt (`plugins/interrupt/test/browser.test.ts`, `openPage`) запускается при `PI_ROAM_BROWSER_TESTS=1` и `CHROMIUM_BIN`, иначе пропускается в `npm test`.
- Скилл `rdd`: `python3 -m unittest discover -s skills/rdd/scripts -p 'test_*.py'` (запускать из корня или с копией; не коммитить `__pycache__`). `todo.py validate` проверяет рабочий workspace, а не сам скилл; если запускаете на `skills/rdd`, не оставляйте изменений в файлах скилла.
- Документация: отдельного скрипта проверки нет; проверяйте ссылки и согласованность вручную.
- Установка: `node --check scripts/install.mjs`; `npm run install:pi -- --dry-run`; `--skills-only --dry-run`. При изменении `scripts/install.mjs` проверяйте симлинк/копию/конфликт на временном каталоге скиллов, а плагины — на изолированном Pi (`XDG_*` во временном каталоге); в живой Pi без явного решения владельца не устанавливать.

Документация Pi Roam доступна агентам через `pi__docs__tools`: `pi:pi-roam`, `pi:writing-plugins`, `pi:plugins`, `pi:harness`, `pi:testing`, `pi:names`, `pi:target-api`. Исходники Pi Roam и сиблингов лежат в `node_modules/@earendil-works/` после `npm install`.
