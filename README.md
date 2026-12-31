# pi-kit

Личная мастерская для [Pi Roam](https://github.com/earendil-works/pi): свой плагин компакции и два скилла. Всё остальное из прежней Pi CLI-версии удалено из текущего дерева и лежит в истории git (последняя версия для Pi CLI — 0.3.2).

## Состав

```text
pi-kit/
  plugins/compaction/     # maktuzed.compaction — заготовка своего плагина компакции
  skills/rdd/             # скилл rdd (SKILL.md, скрипты, паки, задачи)
  skills/write-a-skill/   # скилл write-a-skill
  docs/                   # архитектура и открытые вопросы
  AGENTS.md               # правила для агентов в этом репозитории
  package.json            # корень репозитория-плагина (chord.plugins)
```

## Плагин компакции

`plugins/compaction/` — плагин `maktuzed.compaction` `0.1.0`, стадия «каркас». Worker-фасет добавляет always-installed расширение `maktuzed.compaction.hooks` с `beforeCompact`-хуком на встроенную задачу `CompactionTask` (Durable). Сейчас `decideCompaction` возвращает `undefined`, поэтому встроенная компакция Pi Roam работает без изменений.

- Устройство компакции в Pi Roam и точки входа — [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), раздел 2.
- План — [plugins/compaction/docs/plan.md](plugins/compaction/docs/plan.md).
- Что решаем дальше — [docs/OPEN-QUESTIONS.md](docs/OPEN-QUESTIONS.md).

## Разработка

Нужен Node >= 26.15.1 (как у Pi Roam 1.12.0; версия зафиксирована в `package.json` и `package-lock.json`).

```sh
npm install --ignore-scripts --include=optional
npm run format
npm run check   # tsc, Biome, pi-roam plugin check .
npm test        # node --import @earendil-works/pi-roam/v1/testing/register --test
```

`--include=optional` нужен, если npm не поставил платформенный бинарь Biome (`@biomejs/cli-*`).

Pi Roam 1.12.0 уже установлен на машине как `@earendil-works/pi-roam` в devDependencies; плагин проверен на этой версии.

## Скиллы

В репозитории два скилла: `skills/rdd/` и `skills/write-a-skill/`. Pi Roam читает скиллы с машины, где работает разговор: `~/.config/pi/skills/` и `~/.agents/skills/` (домашние), `.pi/skills/` и `.agents/skills/` (проектные). Установка — копированием или симлинком на каждую машину отдельно (This device, SSH, Radius); скриптов установки пока нет.

`write-a-skill` перенесён из старого репозитория и ещё ссылается на пути проверки Pi CLI; адаптация под Pi Roam — в [docs/OPEN-QUESTIONS.md](docs/OPEN-QUESTIONS.md).

## Документация

- [TZ.md](TZ.md) — техническое задание и границы текущего репозитория.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Pi Roam в нужном объёме, компакция и наш плагин, раскладка репозитория, история удалённого.
- [docs/OPEN-QUESTIONS.md](docs/OPEN-QUESTIONS.md) — что ещё не решено.
- [DIRECTION.md](DIRECTION.md) — направление и принципы (ROI, границы, измерения).
- [AGENTS.md](AGENTS.md) — правила работы агентов в репозитории.
- [plugins/compaction/README.md](plugins/compaction/README.md) — документация плагина (её же читают агенты через `pi.docs`).

## Лицензия

GPL-3.0-only; уведомления о сторонних материалах — [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
