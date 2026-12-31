# Compaction

Свой плагин компакции для Pi Roam: `maktuzed.compaction` перехватывает `beforeCompact` встроенной задачи `CompactionTask` и со временем будет задавать свою политику и свои сводки. Сейчас это заготовка: worker-фасет ставит always-installed расширение с хуком, который возвращает `undefined` и оставляет встроенную компакцию Durable без изменений.

## Что уже есть

- `plugin.json` — манифест `maktuzed.compaction` `0.1.0`.
- `plugin.ts` — `compactionPlugin` (создатель имён).
- `hooks.ts` — `beforeCompact` на `CompactionTask` и `decideCompaction`: пока pass-through (`undefined`); точки решений — `{ kind: "summary", summary }` и `{ kind: "decline" }`.
- `worker.ts` — фасет воркера: `self.contribute(HarnessPlugins, [COMPACTION_EXTENSION])`, расширение `maktuzed.compaction.hooks`.
- `test/hooks.test.ts` — тест pass-through поведения.

## Что дальше

План и открытые вопросы — в [docs/plan.md](docs/plan.md) и `docs/OPEN-QUESTIONS.md` корня репозитория. Коротко: решить, что именно кастомная компакция должна делать иначе (сводка, пороги, ручной запуск, настройки), затем добавить это в `decideCompaction` / `HarnessSettings` / собственные инструменты.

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
