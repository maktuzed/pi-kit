# pi-kit

Личная мастерская для [Pi Roam](https://github.com/earendil-works/pi): два своих плагина (компакция и прерывание занятой сессии по Enter) и два скилла. Всё остальное из прежней Pi CLI-версии удалено из текущего дерева и лежит в истории git (последняя версия для Pi CLI — 0.3.2).

## Состав

```text
pi-kit/
  plugins/compaction/     # maktuzed.compaction — свой плагин компакции
  plugins/interrupt/      # maktuzed.interrupt — Enter в занятом композере (web.tsx)
  skills/rdd/             # скилл rdd (SKILL.md, скрипты, паки, задачи)
  skills/write-a-skill/   # скилл write-a-skill
  scripts/install.mjs     # установка всего содержимого в Pi Roam одной командой
  docs/                   # архитектура и открытые вопросы
  AGENTS.md               # правила для агентов в этом репозитории
  package.json            # корень репозитория-плагина (chord.plugins)
```

## Установка

Одна команда из корня репозитория устанавливает всё, что есть в pi-kit, в Pi Roam на этой машине:

```sh
npm run install:pi
```

- **Плагины:** корень репозитория (Chord layout C, `chord.plugins` в `package.json`) добавляется папкой-источником в работающий Pi Roam (`pi-roam plugin install <repo> --yes`), затем проверяется, что загружены все плагины из `chord.plugins` — сейчас `maktuzed.compaction` и `maktuzed.interrupt`. Повторный запуск применяет изменения уже добавленного источника через `pi-roam apply`.
- **Скиллы:** `rdd` и `write-a-skill` ставятся симлинками в `~/.config/pi/skills/`.
- Повторный запуск безопасен: свои симлинки и копии распознаются, существующие файлы с теми же именами не перезаписываются без `--force`.

Флаги передаются после `--` (`npm run install:pi -- <флаги>`) или скрипту напрямую (`node scripts/install.mjs <флаги>`):

- `--dry-run` — показать план и ничего не менять;
- `--copy` — копировать скиллы вместо симлинков;
- `--force` — заменить существующие скиллы с теми же именами;
- `--skills-only` — установить только скиллы, не трогать плагины и Pi Roam;
- `--plugin-only` — установить только плагины;
- `--skills-dir DIR` — другой каталог скиллов (по умолчанию `~/.config/pi/skills`).

Для плагинов нужны запущенный Pi Roam и `pi-roam` в `PATH`; `--skills-only` работает без них. Скиллы читаются с машины сессии, поэтому на SSH/Radius-машинах команду (обычно с `--skills-only`) запускают отдельно на каждой машине.

## Плагины

### Компакция — `maktuzed.compaction`

`plugins/compaction/` — плагин `maktuzed.compaction` `0.1.0`. Worker-фасет добавляет always-installed расширение `maktuzed.compaction.hooks` с `beforeCompact`-хуком на встроенную задачу `CompactionTask` (Durable). Хук возвращает детерминированную сводку-архив без вызова модели: пользовательские сообщения сохраняются дословно и защищены от обрезки (при переполнении опускаются только самые старые, с маркером; новое остаётся целиком), старые ответы ассистента и старая сводка опускаются раньше них, thinking выбрасывается, вызовы инструментов и результаты сжимаются, а оставшийся tool-трафик ограничен 24 000 символами (старое сворачивается в маркер), прошлая сводка переносится без вложенности (заголовок любой формулировки снимается; сделанная до нашего архива — сохраняется дословно с пометкой, что она старше), размер ограничен долей окна модели минус system prompt (включая `AGENTS.md`, который остаётся в system-секции и в архив не копируется). Реальная компакция проверяется в `npm test` на синтетических диалогах через `testHarness`, в том числе с `AGENTS.md`.

- Устройство компакции в Pi Roam и точки входа — [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), раздел 2.
- План — [plugins/compaction/docs/plan.md](plugins/compaction/docs/plan.md).
- Что решаем дальше — [docs/OPEN-QUESTIONS.md](docs/OPEN-QUESTIONS.md).

### Interrupt — `maktuzed.interrupt`

`plugins/interrupt/` — плагин `maktuzed.interrupt` с web-фасетом `web.tsx`. Когда разговор агента занят, обычный Enter в композере сессии прерывает текущий запуск (как Stop) и сразу отправляет набранное сообщение новым запуском вместо постановки в очередь как steer. Текст, чипы, вложения, упоминания и модель сохраняются; если прерывание не удалось, сообщение уходит обычным путём. Alt+Enter (Queue/followUp), Enter в покое, отправка людям и в чат-режиме, Stop и `maktuzed.compaction` не меняются.

- Устройство и границы — [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), раздел 2.4.
- Документация плагина — [plugins/interrupt/README.md](plugins/interrupt/README.md).

## Разработка

Нужен Node >= 26.15.1 (как у Pi Roam 1.12.0; версия зафиксирована в `package.json` и `package-lock.json`).

```sh
npm install --ignore-scripts --include=optional
npm run format
npm run check   # tsc, Biome, pi-roam plugin check .
npm test        # node --import @earendil-works/pi-roam/v1/testing/register --test
```

Браузерный тест `maktuzed.interrupt` (`plugins/interrupt/test/browser.test.ts`, Chromium) по умолчанию пропускается; чтобы прогнать его вместе с остальными:

```sh
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/path/to/chromium npm test
```

`--include=optional` нужен, если npm не поставил платформенный бинарь Biome (`@biomejs/cli-*`).

Pi Roam 1.12.0 уже установлен на машине как `@earendil-works/pi-roam` в devDependencies; плагины проверены на этой версии.

## Скиллы

В репозитории два скилла: `skills/rdd/` и `skills/write-a-skill/`. Pi Roam читает скиллы с машины, где работает разговор: `~/.config/pi/skills/` и `~/.agents/skills/` (домашние), `.pi/skills/` и `.agents/skills/` (проектные). Установка — `npm run install:pi` (симлинки в `~/.config/pi/skills/`; `--copy` — копии; `--skills-only` — без плагинов) на каждую машину отдельно (This device, SSH, Radius).

`write-a-skill` перенесён из старого репозитория и ещё ссылается на пути проверки Pi CLI; адаптация под Pi Roam — в [docs/OPEN-QUESTIONS.md](docs/OPEN-QUESTIONS.md).

## Документация

- [TZ.md](TZ.md) — техническое задание и границы текущего репозитория.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Pi Roam в нужном объёме, компакция, плагины `maktuzed.compaction` и `maktuzed.interrupt`, раскладка репозитория, история удалённого.
- [docs/OPEN-QUESTIONS.md](docs/OPEN-QUESTIONS.md) — что ещё не решено.
- [DIRECTION.md](DIRECTION.md) — направление и принципы (ROI, границы, измерения).
- [AGENTS.md](AGENTS.md) — правила работы агентов в репозитории.
- [plugins/compaction/README.md](plugins/compaction/README.md) и [plugins/interrupt/README.md](plugins/interrupt/README.md) — документация плагинов (её же читают агенты через `pi.docs`).

## Лицензия

GPL-3.0-only; уведомления о сторонних материалах — [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
