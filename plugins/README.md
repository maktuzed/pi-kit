# plugins/

Плагины Pi Roam. Сейчас здесь один плагин — `compaction/` (`maktuzed.compaction` `0.1.0`): детерминированная сводка-архив в `beforeCompact` без вызова LLM.

Правила:

- один плагин = одна вещь, своя папка `plugins/<folder>/` с `plugin.json`, `plugin.ts`, `README.md` (начинается с `# Title` и абзаца), `CHANGELOG.md`, при необходимости `contract.ts`, фасеты `server.ts` / `worker.ts` / `web.tsx`, `test/` и `docs/<topic>.md`;
- имя плагина — `<namespace>.<thing>` (kebab-case, не `pi.*` и не `earendil.*`), папка может называться коротко;
- репозиторий использует Chord layout C: `"chord": { "plugins": ["plugins/compaction"] }` в корневом `package.json`; общий код, если появится, — в отдельной папке, исключённой из списка плагинов;
- пока плагин один, `pi-roam plugin check .` сверяет корневой `package.json` с `plugins/compaction/plugin.json` (версия, description, keywords `pi-roam-plugin`); при добавлении второго плагина это правило нужно пересмотреть;
- новый плагин появляется только под конкретную вещь; не дублировать встроенное, кроме сознательно выбранной компакции (`plugins/compaction/`);
- каркас и проверки — по `pi:writing-plugins`, `pi:plugins`, `pi:harness`, `pi:testing`.

Что делает `compaction/` сейчас и что дальше — `../plugins/compaction/README.md`, `../plugins/compaction/docs/plan.md` и `../docs/OPEN-QUESTIONS.md`.
