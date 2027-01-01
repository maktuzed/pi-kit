# plugins/

Плагины Pi Roam. Сейчас здесь два плагина:

- `compaction/` (`maktuzed.compaction` `0.1.0`) — детерминированная сводка-архив в `beforeCompact` без вызова LLM;
- `interrupt/` (`maktuzed.interrupt`) — web-фасет `web.tsx`: в занятом разговоре обычный Enter в композере прерывает текущий запуск и сразу отправляет сообщение новым запуском.

Правила:

- один плагин = одна вещь, своя папка `plugins/<folder>/` с `plugin.json`, `plugin.ts`, `README.md` (начинается с `# Title` и абзаца), `CHANGELOG.md`, при необходимости `contract.ts`, фасеты `server.ts` / `worker.ts` / `web.tsx`, `test/` и `docs/<topic>.md`;
- имя плагина — `<namespace>.<thing>` (kebab-case, не `pi.*` и не `earendil.*`), папка может называться коротко;
- репозиторий использует Chord layout C: `"chord": { "plugins": ["plugins/compaction", "plugins/interrupt"] }` в корневом `package.json`; одна папка-источник покрывает все плагины из списка, общий код, если появится, — в отдельной папке, исключённой из списка плагинов;
- при нескольких плагинах `pi-roam plugin check .` проверяет каждый `plugin.json` (имя, версия, README, CHANGELOG) и общий корневой пакет (`type: module`, `keywords: ["pi-roam-plugin"]`, peer/dev `@earendil-works/pi-roam`); сверка `version`/`description` корня с `plugin.json` действует только когда плагин один;
- новый плагин появляется только под конкретную вещь и по решению владельца; не дублировать встроенное (сознательные исключения — `plugins/compaction/` и `plugins/interrupt/`);
- каркас и проверки — по `pi:writing-plugins`, `pi:plugins`, `pi:harness`, `pi:testing`.

Что делает `compaction/` сейчас и что дальше — `../plugins/compaction/README.md`, `../plugins/compaction/docs/plan.md` и `../docs/OPEN-QUESTIONS.md`. Что делает `interrupt/` — `../plugins/interrupt/README.md`.
