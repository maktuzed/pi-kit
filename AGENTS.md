# AGENTS.md

Правила для агентов, работающих в этом репозитории. Кратко; детали — в `TZ.md` и `docs/ARCHITECTURE.md`.

## Что это за репозиторий

`pi-kit` — личная мастерская для Pi Roam: `plugins/`, `skills/`, `mcp/`, `prompts/`, `instructions/`, `config/`, `bench/`, `scripts/`, `docs/`. Раньше был пакетом для Pi CLI; его код ещё частично лежит в корне и удаляется в ходе миграции.

## Правила

- Новый код — только под Pi Roam (`@earendil-works/pi-roam`, `/v1`): фасеты `server.ts` / `worker.ts` / `web.tsx`, виды и вещи, тесты через `/v1/testing`. Никаких `@earendil-works/pi-coding-agent`, `pi.extensions`, хуков и TUI Pi CLI.
- Не дублировать платформу: `pi.context` (search/read/handoff), компакция — настройка Durable, `pi.prompt` (инструкции, `AGENTS.md`, скиллы, шаблоны), `pi.tools` (переключатели read/write/edit/bash), `pi.debug`, `pi.providers`, `pi.mcp`.
- Плагин = одна вещь. Имя `<namespace>.<thing>`, не `pi.*` и не `earendil.*`; структура — по `pi:writing-plugins` и `pi:plugins` (`plugin.json`, `plugin.ts`, `contract.ts`, фасеты, `test/`, `README.md`, `docs/`). Несколько плагинов — через `"chord": { "plugins": [...] }`.
- Скиллы — `skills/<name>/SKILL.md` (+ скрипты), frontmatter `name` и `description`; в плагин не упаковываются. Ставятся на машину скриптами из `scripts/`.
- MCP — `mcp/<name>/` как самостоятельный запускаемый пакет; конфиги — шаблоны в `config/`; секреты и sign-in не коммитить.
- Legacy-каталоги (`compaction-plus/`, `handoff/`, `prompt/`, `connect-timeout/`, `thinking-levels/`, `roi/`, `lib/`, `shared/`, `test/`, старые `scripts/check-*`) не расширять: они удаляются или переносятся.
- Секреты, токены, OAuth-сессии, транскрипты, данные Pi и `node_modules` в репозиторий не попадают.
- Документация на русском; при изменении архитектуры обновлять `TZ.md`, `docs/ARCHITECTURE.md` и затронутые README каталогов. Открытые решения — в `docs/OPEN-QUESTIONS.md`.

## Проверка

- Плагин: `npm run format`, `npm run check`, `npm test`, `npm run test:page` (когда появятся).
- Скилл: валидный `SKILL.md`; для `rdd` — `todo.py validate` и unittest.
- Документация: ссылки и структура (лёгкая проверка будет в `scripts/`).

Документация Pi Roam доступна агентам через `pi__docs__tools` (`pi:pi-roam`, `pi:writing-plugins`, `pi:plugins`, `pi:harness`, `pi:testing`, `pi:names`).
