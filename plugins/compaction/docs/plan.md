# План плагина компакции

Короткий рабочий план `maktuzed.compaction`. Большие вопросы и варианты — в `docs/OPEN-QUESTIONS.md` корня.

## Как устроена компакция в Pi Roam сейчас

- Встроенная задача `CompactionTask` (`@earendil-works/pi-durable`) запускается вручную (`Conversation.compact`), по порогу или по переполнению контекста.
- Настройки — `HarnessSettings.compaction` (`enabled`, `reserveTokens`, `keepRecentTokens`, `backgroundTokens`, `modelOverrides`); объект принадлежит одному плагину целиком (поля не мержатся).
- Сначала выбирается старый префикс (по `keepRecentTokens`), затем вызываются хуки `beforeCompact` (первое решение побеждает):
  - `{ kind: "summary", summary }` — использовать готовую сводку;
  - `{ kind: "decline" }` — отменить компакцию;
  - `undefined` — идти дальше, к встроенному суммаризатору.
- В `HookApi` есть `models`, `agent(context)`, `entries(...)`, `entry(...)`, так что хук может сам сходить в модель за своей сводкой. Как при этом считать расход и повторы — открытый вопрос.

## Шаги

1. [x] Каркас: манифест, `plugin.ts`, worker-фасет, hook `beforeCompact`, pass-through `decideCompaction`, тест pass-through.
2. [ ] Решить, что делает наш плагин (`docs/OPEN-QUESTIONS.md`): своя сводка, свои пороги/настройки, отмена компакции в части случаев, ручной инструмент/UI.
3. [ ] Реализовать выбранное в `hooks.ts` и/или через `HarnessSettings.compaction`; проверить тестом на `testHarness` с faux-моделью и реальной компакцией.
4. [ ] Настройки: возможно, собственный kind или вкладка настроек; решить, конфликтует ли владение `compaction` в `HarnessSettings`.
5. [ ] Установить в живой Pi одной командой (`npm run install:pi` из корня репозитория: плагин — папкой-источником, скиллы — симлинками) и проверить на живых сессиях.

## Ограничения стартера

- Хук синхронно возвращает `undefined`; `beforeCompact` может быть асинхронным (`HookResult` допускает `Promise`).
- Пока плагин ничего не настраивает в `pi.json` и не добавляет kind/страницу/инструменты.

## Проверка worker-фасета

Worker-фасет импортирует `HarnessPlugins` из `@earendil-works/pi-roam/v1/worker/harness` (контракт встроенного плагина `harness`). В Pi Roam `1.12.0` такой импорт встраивается копией из каталога API (`api.files`), но сборка `testHarness`/Chord отклоняет его, если сам пакет `@earendil-works/pi-roam` лежит внутри корня репозитория плагина — то есть при обычном локальном `npm install` (`node_modules/@earendil-works/pi-roam`):

- в локальном `npm test` сборка падает на `worker.ts`: `"@earendil-works/pi-roam/v1/worker/harness": outside the plugin's root` (или `a package's file, imported by path`);
- если API Pi Roam лежит вне корня репозитория (рабочий Pi Roam из `/nix/store`, либо симлинк `node_modules/@earendil-works/pi-roam` на него), тот же `testHarness` проходит: worker-фасет собирается, расширение ставится, ход агента завершается `done`.

Поэтому автоматический тест worker-фасета в репозиторий не включён (в CI с `npm ci` он бы падал); сейчас `npm test` проверяет только `decideCompaction`. Проверка в живом Pi или с API вне корня — вручную; когда Pi Roam обновят или тестовая сборка научится обходить это, добавить `test/worker.test.ts` с `testHarness` и faux-ответом.
