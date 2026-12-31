# plugins/

Плагины Pi Roam. Сейчас пусто: ни одного плагина ещё нет.

Правила:

- один плагин = одна вещь, своя папка `plugins/<folder>/` с `plugin.json`, `plugin.ts`, `contract.ts`, фасетами `server.ts` / `worker.ts` / `web.tsx`, `test/`, `README.md` и `docs/<topic>.md` по необходимости;
- имя плагина — `<namespace>.<thing>` (kebab-case, не `pi.*` и не `earendil.*`), папка может называться коротко;
- несколько плагинов в одном репо оформляются через `"chord": { "plugins": [...] }` в корневом `package.json`; общий код — в отдельной папке, исключённой из списка плагинов;
- новый плагин появляется только под конкретную вещь; не дублировать встроенное (`pi.context`, `pi.prompt`, `pi.tools`, `pi.debug`, `pi.providers`, `pi.mcp`);
- каркас и проверки — по `pi:writing-plugins`, `pi:plugins`, `pi:testing`.

Кандидат: бенчмарк (см. `../docs/OPEN-QUESTIONS.md`), решение не принято.
