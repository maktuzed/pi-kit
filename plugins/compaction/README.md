# Compaction

Свой плагин компакции для Pi Roam: `maktuzed.compaction` перехватывает `beforeCompact` встроенной задачи `CompactionTask` и возвращает собственную детерминированную сводку-архив без вызова модели. Worker-фасет ставит always-installed расширение с хуком; выбор диапазона и запись записи-маркера остаются за Durable.

## Как работает

- Durable выбирает старый префикс по `keepRecentTokens` и вызывает `beforeCompact` до обращения к встроенному суммаризатору.
- `decideCompaction` собирает архив заменяемого префикса:
  - заголовок объясняет модели, что это её рабочий контекст, а не новое сообщение пользователя;
  - сообщения `user` и текст `assistant` сохраняются дословно;
  - `thinking` выбрасывается, `system` пропускается, изображения отмечаются `[image]`;
  - вызовы инструментов пишутся как `[Assistant tool call] name(args)` (аргументы сжимаются head+tail до 500 символов);
  - результаты инструментов — `[Tool result: name]` с текстом, сжатым head+tail до 2000 символов с маркером `[... truncated ...]`;
  - прошлая сводка-архив разворачивается из обёртки Durable `<summary>...</summary>`, разбирается на блоки и переносится вперёд без повторного заголовка и вложенности; сводка, сделанная до нашего архива (встроенным суммаризатором), сохраняется дословно, но получает метку `[Earlier summary — older, may be outdated; later messages below are newer]`, чтобы её старые цели не выглядели текущим запросом;
  - размер архива ограничен примерно четвертью окна модели в токенах (при 4 символах на токен; запасной предел 160 000 символов); при переполнении сначала выбрасываются самые старые tool-блоки (вызовы и результаты инструментов) с маркером `[... earlier tool traffic omitted: N blocks, M chars ...]`, а старые маркеры сворачиваются в один совокупный; user/assistant сообщения остаются дословно; только если сам диалог не влезает в бюджет, архив режется head+tail 60/40 с маркером `[... archive truncated ...]`.
- Хук возвращает `{ kind: "summary", summary }`; модель-суммаризатор не вызывается, расход/повторы/отмена не затрагиваются.
- `instructions` ручного `compact(instructions)` пока не влияет на архив.

## Файлы

- `plugin.json` — манифест `maktuzed.compaction` `0.1.0`.
- `plugin.ts` — `compactionPlugin` (создатель имён).
- `hooks.ts` — `decideCompaction`, сборка детерминированного архива и `beforeCompact` на `CompactionTask`.
- `worker.ts` — фасет воркера: `self.contribute(HarnessPlugins, [COMPACTION_EXTENSION])`, расширение `maktuzed.compaction.hooks`.
- `test/hooks.test.ts` — юнит-тесты архива (включая метку старой сводки и два переполнения подряд со сворачиванием маркеров в один) и реальные компакции синтетических диалогов через `testServer` + `testHarness` с faux-моделью и `Conversation.compact` (обычная и с переполнением, в том числе повторным).

## Что дальше

План и открытые вопросы — в [docs/plan.md](docs/plan.md) и `docs/OPEN-QUESTIONS.md` корня репозитория. Коротко: решить, нужны ли LLM-сводка поверх архива, свои пороги (`HarnessSettings.compaction`), `decline` в части случаев, ручной запуск/UI и как использовать `instructions`.

## Сборка и проверки

Установка в Pi Roam — из корня репозитория: `npm run install:pi` (см. README корня).

Из корня репозитория:

```sh
npm install --ignore-scripts
npm run format
npm run check    # tsc, Biome, pi-roam plugin check .
npm test
```

Нужен Node >= 26.15.1.
