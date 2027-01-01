# Архитектура pi-kit

Одна страница о том, как устроен Pi Roam в объёме, нужном репозиторию; как работает компакция и что делают наши плагины (`maktuzed.compaction`, `maktuzed.interrupt`); что лежит в каждой папке; что удалено из старого pi-kit.

Связанные документы: [`../TZ.md`](../TZ.md), [`OPEN-QUESTIONS.md`](OPEN-QUESTIONS.md), [`../DIRECTION.md`](../DIRECTION.md), [`../plugins/compaction/docs/plan.md`](../plugins/compaction/docs/plan.md), [`../plugins/interrupt/README.md`](../plugins/interrupt/README.md).

## 1. Pi Roam: минимум для репозитория

### 1.1. Места, вещи, роли

Pi Roam — персональная платформа: сервер на своей машине (This device), доступ из браузера, десктопа и телефона. Люди приходят по инвайтам, у людей есть роли и группы.

- **Места** (workspaces) образуют дерево: Global → проекты (например, в приложении Coding) → сессии.
- **Вещь** (thing) — именованный объект своего вида (kind), лежащий в месте. У вида есть тики (Read, Write, Use, Edit, Configure…), которые дают роли: Viewer, Participant, Editor, Admin или None.
- Вещи наследуются вниз. В месте можно сделать **Override here** (своя вещь вместо верхней) или **Disable here** (выключить верхнюю здесь и ниже).
- Конфигурационные вещи (инструкции, кодинг-инструменты, контекст-инструменты, MCP-серверы, дефолты сессий, переключатели скиллов) формируют место и всё под ним; контентные вещи используются там, где лежат.
- Агенты сессии — Editor своей сессии и не выше Participant на том, что приходит сверху.

### 1.2. Сессия и агенты

Сессия — это место со своими агентами: главный агент и субагенты, у каждого свой разговор. Агенты работают на машине (This device, SSH-хост, Radius) в папке, с инструментами `read`, `write`, `edit`, `bash` и терминалами.

- **Code mode.** Большинство инструментов спрятано за code mode: модель пишет JS-скрипт, `api("<namespace>")` описывает инструменты, `tools.<name>()` их вызывает. Включается вещью `pi.harness.codemode` в месте. Прямые инструменты — в основном read/write/edit/bash.
- **Промпт.** Инструкции — вещи `pi.prompt.instructions` (складываются от Global вниз). `AGENTS.md` читаются с машины. Скиллы и шаблоны промптов (`/имя`) — файлы на машине; скилл можно упомянуть через `@`. Документацию плагинов агенты читают через `pi.docs`.
- **Контекст.** `pi.context` даёт инструменты `search` и `read` по своей истории (в том числе после компакции или handoff) и `handoff` — свежий контекст в том же разговоре, транскрипт остаётся и ищется. **Компакция** — встроенная задача Durable, которую наш плагин может настраивать/переопределять (раздел 2).
- **Субагенты** (`pi.subagents`): отдельные разговоры со своим именем, моделью, папкой и allowlist инструментов; умеют `once`, `wait`, `schema`.
- **Наблюдаемость.** Панель Session Info (`pi.debug`, по умолчанию выключена) показывает по сессии Overview, Trace (токены in/cache/out, стоимость, stop reason по каждому вызову), Prompt по секциям, Context, Tasks, Data. В транскрипте под композером — размер контекста и usage последнего запроса с кэшем.
- **Композер сессии.** Пока разговор агента занят, обычный Enter ставит сообщение в очередь как steer (Alt+Enter — Queue/followUp); Stop прерывает запуск. Наш `maktuzed.interrupt` меняет поведение обычного Enter в занятом разговоре (раздел 2.4).

### 1.3. Плагины Pi Roam

Плагин — папка с `plugin.json` (имя, версия, title, description, опционально icon, requires, default) и `plugin.ts` (`plugin("<name>")` — создатель всех имён плагина). Фасеты находятся по имени файла:

| Фасет | Где живёт | Что делает |
|---|---|---|
| `server.ts` | один раз на весь Pi, доверенный код | виды и вещи (`thingServer`), хранилище (`store.ts`), маршруты, реестры |
| `worker.ts` | на каждую сессию, в её worker-процессе | инструменты агентов, секции промпта, хуки, регистры harness |
| `web.tsx` | на каждую вкладку браузера | страницы и виды, настройки, приложения, куски UI |

Рядом лежат `contract.ts` (только данные: виды, интерфейсы, токены, схемы), `messages.ts` (тексты для людей), `test/` (по файлу на исходник), `README.md` и `docs/<topic>.md` (их читают люди и агенты через `pi.docs`).

- **Имена.** Плагин называется `<namespace>.<thing>` (kebab-case через точку; `pi.` и `earendil.` зарезервированы). Один плагин владеет одной вещью. Все имена плагина — `<name>.<short>`; в именах инструментов точка становится `__`, дефис — `_`.
- **Раскладки репозитория** (Chord): A — один плагин плоско; B — один плагин в `src/`; C/D — несколько плагинов в одном репо: в корневом `package.json` `"chord": { "plugins": [...] }`, общий код в отдельной папке; E — npm workspaces.
- **Пакет плагина.** `"type": "module"`; `@earendil-works/pi-roam` — peer (`^` проверенной версии) и dev dependency, никогда не в `dependencies`; `tsconfig.json` и `biome.json` наследуют конфиги Pi Roam; исходники публикуются как есть, без сборки.
- **Инструменты агентов.** Набор инструментов даётся вещью (agent tools kind), чтобы в месте можно было выключить каждый инструмент; для своих видов — через `switchedTools`/`switchesTools` из `/v1/worker/harness`.
- **Тесты.** `kindServer` (вид на сервере), `testHarness` (часть harness в разговоре с faux-моделью: `respond`, `results`, `sections`), `testServer` (end-to-end), `pageStandIns`/`openPage` (страница). Команды и правила — в `pi:testing` и `pi:writing-plugins`.
- **Установка.** Источники: `pi-roam plugin install <source>` (`npm:<pkg>[@<version>]`, `git:<host>/<path>[@<ref>]`, папка), страница Plugins или `pi.control`. Папка-источник наблюдается; изменения применяются через Apply (`pi__control__plugins__apply`), сервер и воркеры перезагружаются.

### 1.4. Три слоя расширяемости

| Слой | Что относится | Где источник правды | Что хранит репозиторий |
|---|---|---|---|
| Плагины | виды, вещи, инструменты агентов, секции промпта, хуки, страницы, приложения | `plugins/<name>/`, установленный в Pi | исходники |
| Файлы на машинах | скиллы, `AGENTS.md`, шаблоны промптов, `mcp.json` | `~/.config/pi/...` и `.pi/...` на машине, где работает сессия | исходники; установка отдельно на машину |
| Вещи в сторе Pi | инструкции, переключатели инструментов, MCP-серверы, роли, места | хранилище Pi | не хранятся |

Важно: платформа не синхронизирует файлы между машинами. Скилл, лежащий в `~/.config/pi/skills` на This device, не виден сессии на SSH-машине или Radius, пока его туда не поставят.

## 2. Компакция и interrupt в Pi Roam

### 2.1. Встроенная задача `CompactionTask`

Встроенная компакция — задача `CompactionTask` из `@earendil-works/pi-durable` (`dist/harness/compaction.js`). Она запускается:

- вручную — `Conversation.compact(instructions, context)` (из UI Pi Roam, в том числе с текстом инструкций);
- по порогу — при подготовке генерации, когда контекст приближается к лимиту модели;
- по переполнению контекста — когда провайдер вернул ошибку переполнения.

Настройки — `CompactionSettings` в `HarnessSettings.compaction` (Durable defaults: `enabled: true`, `reserveTokens: 16384`, `keepRecentTokens: 20000`, `backgroundTokens: 32768`; `modelOverrides` — по ключу `"provider/modelId"`). Фоновая компакция стартует на `backgroundTokens` ниже блокирующего порога; `0` её выключает.

Порядок работы задачи:

1. Выбирается старый префикс, который заменяется сводкой: `selectCut(view, policy.keepRecentTokens)` оставляет хвост `keepRecentTokens` токенов дословно; `firstKept` — первая оставленная запись.
2. Вызываются хуки `beforeCompact` всех установленных расширений по порядку; **первое решение побеждает**:
   - `{ kind: "summary", summary }` — использовать готовую сводку вместо запроса встроенного суммаризатора;
   - `{ kind: "decline" }` — отменить эту компакцию;
   - `undefined` — передать следующему хуку, затем встроенному суммаризатору.
3. Если решения нет, Durable сам просит модель сделать сводку по выделенным `messages` (системный промпт суммаризации, запрос того же harness с учётом расхода; по комментарию `providers/cache-warming.ts` — это запрос той же модели разговора).
4. Сводка записывается в разговор как запись с маркером `head`: старые активные записи заменяются, хвост начиная с `firstKept` остаётся дословно. История транскрипта при этом не теряется — её можно искать через `pi.context`.

Поле `compaction` в `HarnessSettings` — объект, который принадлежит **одному** плагину целиком: вкладки разных плагинов не мержатся, побеждает первый по имени плагина, второй конфликт report'ится (`plugins/harness/compose.ts`). Сейчас его не задаёт никто, действуют дефолты Durable; настройки конкретного разговора (`AgentState.compaction`) могут перекрывать поля.

### 2.2. Хук `beforeCompact` и наши точки входа

`CompactionHooks.beforeCompact`:

```ts
beforeCompact(compaction: {
  readonly reason: "manual" | "threshold" | "overflow";
  readonly entries: readonly EntryRecord[]; // голова-маркер первой, затем заменяемые записи
  readonly messages: readonly Message[];    // модельный контекст — источник для сводки
  readonly firstKept: EntryId;
  readonly instructions?: string;           // текст ручной компакции, если был
}, api: HookApi, context: Context): HookResult<{ readonly kind: "decline" } | { readonly kind: "summary"; readonly summary: string }>`;
```

- `HookResult<T> = T | undefined | Promise<T | undefined>` — хук может быть асинхронным.
- `HookApi` даёт `models` (текущие `Models` harness), `agent(context)`, `entries(...)`, `entry(...)`, `memo(...)`, `now()`, `readSignal(...)` и id задачи/разговора. То есть хук может сам сходить в модель за своей сводкой; как при этом учитывать расход, повторы и отмену — открытый вопрос (см. `OPEN-QUESTIONS.md`).
- Исключение из хука (не гейта `beforeTool`) report'ится и пропускается; гейт `beforeTool` при исключении блокирует вызов.
- Расширения с хуками попадают в каждый разговор как **always-installed**: `self.contribute(HarnessPlugins, [defineExtension({ name, hooks, sections })])` (harness.md, "Hooks while held"). Инструменты туда обычно не кладут: их нельзя выключить в месте.

Наши возможные рычаги:

| Рычаг | Что даёт | Где |
|---|---|---|
| Своя сводка | `{ kind: "summary", summary }` — свой промпт/формат/модель | хук `beforeCompact` |
| Отмена | `{ kind: "decline" }` в выбранных случаях | хук `beforeCompact` |
| Пороги и модель | владение `HarnessSettings.compaction` (объект целиком) | worker-фасет, `HarnessSettings` |
| Ручной запуск/UI | свой инструмент/команда/страница/настройки | свои kind'ы и `web.tsx` |

### 2.3. Плагин `maktuzed.compaction`

```text
plugins/compaction/
  plugin.json          # name maktuzed.compaction, version 0.1.0, title, description
  plugin.ts            # compactionPlugin = plugin("maktuzed.compaction")
  hooks.ts             # детерминированный архив + decideCompaction + hook(CompactionTask, { beforeCompact })
  worker.ts            # defineFacet -> self.contribute(HarnessPlugins, [COMPACTION_EXTENSION])
  test/hooks.test.ts   # архив + реальные компакции синтетических диалогов (testHarness/faux)
  README.md            # # Compaction + описание
  CHANGELOG.md         # ## [Unreleased], ## [0.1.0]
  docs/plan.md         # план, поведение, ограничения
```

- `worker.ts` экспортирует `COMPACTION_EXTENSION = defineExtension({ name: compactionPlugin.id("hooks"), hooks: [beforeCompact] })` — полное имя расширения `maktuzed.compaction.hooks`.
- `hooks.ts`:`decideCompaction(compaction, budgetChars?)` возвращает `{ kind: "summary", summary }` с детерминированным архивом заменяемого префикса; модель не вызывается. Правила архива:
  - заголовок объясняет модели, что это её рабочий контекст, а не новое сообщение пользователя;
  - сообщения `user` сохраняются дословно и защищены: не режутся посередине; при переполнении опускаются самые старые `[User]` с маркером `[... earlier user messages omitted: N blocks, M chars ...]`, пока остаётся больше одного, а самое новое остаётся целиком даже сверх бюджета;
  - текстовые блоки `assistant` сохраняются дословно, пока влезают; при переполнении старые ответы опускаются с маркером `[... earlier assistant replies omitted: ...]` раньше `user`; `thinking` и `system` в архив не копируются, изображения отмечаются `[image]`;
  - вызовы инструментов пишутся как `[Assistant tool call] name(args)`, аргументы сжимаются head+tail до 500 символов;
  - результаты инструментов — `[Tool result: name]` с текстом, сжатым head+tail до 2000 символов с маркером `[... truncated ...]`;
  - прошлая сводка (`entries[0].kind === "pi.compaction"`) разворачивается из Durable-обёртки `<summary>...</summary>`, её заголовок снимается (в том числе от прежней формулировки), архив разбирается обратно на блоки и переносится вперёд без повторного заголовка и вложенности; сводка, сделанная до нашего архива (встроенным суммаризатором), сохраняется дословно и получает метку `[Earlier summary — older, may be outdated; later messages below are newer]` (один раз), чтобы её старые цели не выглядели текущим запросом; при переполнении она может быть опущена с маркером `[... earlier summary omitted: ...]` раньше `user`;
  - весь архив ограничен четвертью окна модели в токенах (4 символа на токен, минимум 4000; запасной предел 160 000) минус символы system prompt (секции и tools, включая `AGENTS.md`, который остаётся в system-секции и в архив не копируется); оставшийся tool-трафик (вызовы и результаты) ограничен 24 000 символами — старые блоки опускаются с маркером `[... earlier tool traffic omitted: N blocks, M chars ...]`, даже если весь архив влезает в общий бюджет; при переполнении порядок пропуска: старые tool-блоки, затем старые ответы `assistant` и старая сводка, затем старые `[User]`; старые маркеры каждого вида сворачиваются в один совокупный; общей head+tail обрезки всего архива нет.
- `beforeCompact` асинхронный: через `api.agent(context)` и `api.models.getModel(...)` берёт `contextWindow` модели, читает активные записи через `api.entries(...)` (от головы активной истории), считает `systemPromptChars(activeSystemMessages(entries))` и передаёт лимит `archiveBudget(contextWindow, systemChars)` в `decideCompaction`. `instructions` ручного `compact` пока не учитываются.
- `Compaction` и `CompactionDecision` выведены из `CompactionHooks` (`Parameters<...>`, `Awaited<ReturnType<...>>`), чтобы типы не разъехались с pi-durable.
- Плагин пока не владеет `HarnessSettings.compaction`, не добавляет kind'ов, настроек, страниц и инструментов.

### 2.4. Плагин `maktuzed.interrupt`

```text
plugins/interrupt/
  plugin.json          # паспорт плагина: name maktuzed.interrupt, version, title, description
  plugin.ts            # interruptPlugin = plugin("maktuzed.interrupt")
  web.tsx              # web-фасет: Enter в занятом композере
  test/                # тесты фасета
  README.md
  CHANGELOG.md
  ...                  # при необходимости: contract.ts, own.ts, messages.ts и т.п.
```

- Плагин `maktuzed.interrupt` — web-фасет `web.tsx` (один фасет, без серверных и worker-фасетов, kind'ов, настроек и инструментов).
- В занятом разговоре агента обычный Enter в композере сессии прерывает текущий запуск (как Stop) и сразу отправляет набранное сообщение новым запуском вместо постановки в очередь как steer.
- Текст, чипы, вложения, упоминания и модель сохраняются; если прерывание не удалось, сообщение уходит обычным путём.
- Не меняются: Alt+Enter (Queue/followUp), Enter в покое, отправка людям и в чат-режиме, Stop и `maktuzed.compaction`.
- Тесты: `test/keys.test.ts` (чистые проверки Enter и busy-view) и `test/browser.test.ts` (`openPage` в реальном Chromium: занятая сессия с faux-моделью и долгим `bash`-вызовом; Enter прерывает и сразу отправляет новое сообщение, idle Enter работает, Alt+Enter ставит в очередь без abort). Браузерный тест пропускается в обычном `npm test`, пока не заданы `PI_ROAM_BROWSER_TESTS=1` и `CHROMIUM_BIN`.

### 2.5. Что дальше с компакцией

Первый шаг сделан: детерминированный архив без LLM уже заменяет встроенную сводку и проверен реальными компакциями на синтетических диалогах (`test/hooks.test.ts`), включая переполнение с выбрасыванием старых tool-блоков, ответов `assistant` и старой сводки, сворачиванием маркеров в один, защиту `[User]` (самое новое сообщение остаётся целиком) и вычитание system prompt с `AGENTS.md` из бюджета архива. Шаги и вопросы — в [`../plugins/compaction/docs/plan.md`](../plugins/compaction/docs/plan.md) и [`OPEN-QUESTIONS.md`](OPEN-QUESTIONS.md). Открыто: нужна ли LLM-сводка поверх/вместо архива, свои пороги (`HarnessSettings.compaction`), `decline` в части случаев, ручной запуск/UI, использование `instructions`, измерения на живых сессиях.

## 3. Раскладка репозитория

```text
pi-kit/
  plugins/
    compaction/            # maktuzed.compaction — плагин компакции
    interrupt/             # maktuzed.interrupt — Enter в занятом композере (web.tsx)
  skills/
    rdd/                   # SKILL.md + 00_index, TZ, TODO, tasks, scenarios, packs, scripts
    write-a-skill/         # SKILL.md
  scripts/
    install.mjs            # установка плагинов и скиллов одной командой (npm run install:pi)
  docs/
    ARCHITECTURE.md
    OPEN-QUESTIONS.md
    README.md
  AGENTS.md
  CHANGELOG.md
  DIRECTION.md
  LICENSE
  README.md
  THIRD_PARTY_NOTICES.md
  TZ.md
  package.json             # chord.plugins: ["plugins/compaction", "plugins/interrupt"]
  package-lock.json
  tsconfig.json            # extends @earendil-works/pi-roam/tsconfig.plugin.json
  biome.json               # extends @earendil-works/pi-roam/biome.plugin.json
  .github/workflows/       # ci.yml, release.yml (Node 26)
```

| Путь | Слой | Что лежит | Чего не лежит |
|---|---|---|---|
| `plugins/` | плагины | исходники плагинов Pi Roam, по папке на плагин | машинный контент, обёртки над встроенным (кроме сознательно выбранных компакции и interrupt) |
| `skills/` | файлы на машинах | `rdd`, `write-a-skill`: `SKILL.md` и материалы | фронтенд-код плагинов, секреты |
| `scripts/` | установка | `install.mjs` — одна команда для плагинов и скиллов | старые `check-*`, бенчмарк, установка Pi CLI |
| `docs/` | документация | архитектура, открытые вопросы | переводы на 50 языков (удалены) |

### 3.1. `plugins/`

- Один плагин — одна папка `plugins/<folder>/` с `plugin.json`, `plugin.ts`, при необходимости `contract.ts`, фасетами, `test/`, `README.md`, `CHANGELOG.md`, `docs/<topic>.md`.
- Несколько плагинов — через `"chord": { "plugins": [...] }` в корневом `package.json`; сейчас в списке `"plugins/compaction"` и `"plugins/interrupt"`. Одна папка-источник покрывает оба плагина.
- При нескольких плагинах `pi-roam plugin check .` проверяет каждый `plugin.json` (имя, версия, README, CHANGELOG) и общий корневой пакет (`type: module`, `keywords: ["pi-roam-plugin"]`, peer/dev `@earendil-works/pi-roam`); сверка `version`/`description` корня с `plugin.json` действует только когда плагин один. Версии плагинов — в их `plugin.json` и `CHANGELOG.md`.

### 3.2. `skills/`

- Скилл — папка `skills/<name>/` с `SKILL.md`: frontmatter `name` (иначе имя папки), `description` (обязателен), при необходимости `disable-model-invocation: true`.
- Рядом лежат скрипты и материалы (`rdd/scripts/`, `rdd/packs/` и т.д.); пути в тексте скилла относительные.
- Pi Roam читает скиллы с машины, где работает разговор: домашние — `~/.config/pi/skills/` и `~/.agents/skills/`; проектные — `.pi/skills/` и `.agents/skills/` от рабочей папки вверх до git-корня; проектные важнее.
- Скиллы не упаковываются в плагин; установка на машину — командой `npm run install:pi` (по умолчанию симлинки в `~/.config/pi/skills/`; `--copy` — копии; `--skills-only` — без плагинов). Каждая машина (This device, SSH, Radius) настраивается отдельно.
- `rdd` перенесён из корня без изменений; `write-a-skill` тоже, но его текст ещё ссылается на старые проверки Pi CLI — адаптация в открытых вопросах.

### 3.3. `docs/` и `AGENTS.md`

- `docs/` — архитектура, открытые вопросы; документация плагинов — внутри их папок (`README.md`, `docs/<topic>.md`).
- `AGENTS.md` в корне — правила для агентов, работающих в этом репозитории; он автоматически читается агентами сессий, чья рабочая папка лежит в репозитории.
- Рабочий язык документации репозитория — русский.

### 3.4. Установка одной командой

- `npm run install:pi` запускает `node scripts/install.mjs` и устанавливает всё содержимое pi-kit на текущую машину.
- Плагины: корень репозитория (Chord layout C) добавляется как одна папка-источник в работающий Pi Roam (`pi-roam plugin install <repo> --yes`); при повторном запуске для `ready`/`deps_changed` выполняется `pi-roam apply`, для остальных — `pi-roam plugin retry` (устаревший failed с «is current already» лечится `apply`). После этого скрипт проверяет `pi-roam plugin list --json`: все плагины из `chord.plugins` (`maktuzed.compaction`, `maktuzed.interrupt`) должны быть в состоянии `loaded`. Список плагинов и их имена скрипт читает из `package.json` и `plugin.json`, поэтому новые плагины в `chord.plugins` подхватываются без правки скрипта.
- Скиллы: папки `skills/<name>` с `SKILL.md` ставятся в `~/.config/pi/skills/` симлинками (по умолчанию) или копиями (`--copy`). Свои симлинки и совпадающие копии распознаются и пропускаются; чужие/изменённые файлы с теми же именами не перезаписываются без `--force`.
- Флаги: `--dry-run`, `--copy`, `--force`, `--skills-only`, `--plugin-only`, `--skills-dir DIR`, `--help`. Для плагинов нужны запущенный Pi Roam и `pi-roam` в `PATH`; `--skills-only` работает без них. Скрипт не использует внешних зависимостей и совместим с Node 22+.
- Скиллы в Pi Roam читаются с машины сессии; на SSH/Radius-машинах команду запускают там отдельно (обычно `--skills-only`), а папка-источник плагинов живёт на машине сервера Pi.

## 4. История: что было и что удалено

Последняя версия для Pi CLI — 0.3.2 (`CHANGELOG.md`); её код остаётся в истории git. В текущем дереве от неё ничего не осталось, кроме перенесённых скиллов `rdd` и `write-a-skill`.

| Компонент | Было в Pi CLI | В Pi Roam | Судьба |
|---|---|---|---|
| `compaction-plus` | handoff-компакция, вытеснение устаревших чтений, обрезка логов | встроенная компакция Durable + хук `beforeCompact` и настройки; наш плагин — `plugins/compaction` | удалён; идеи и план — в `plugins/compaction/docs/plan.md` |
| `handoff` | `/handoff`: новая сессия со сводкой | встроенный `handoff` в `pi.context`: свежий контекст в том же разговоре, транскрипт сохраняется | удалён |
| `prompt` | компактный системный промпт + скилл `pi` | `pi.prompt`: инструкции, `AGENTS.md`, скиллы, шаблоны; секции промпта — плагином | удалён |
| `connect-timeout` | патч undici в процессе Pi | серверный рантайм платформы | удалён |
| `thinking-levels` | фильтр меню уровней рассуждения | провайдеры и `pi.harness` | удалён |
| `roi` | JSONL, статус-строка, отчёт по событиям Pi | `pi.debug` (Session Info), `pi.usage`, транскрипт | удалён |
| `ponytail` | скилл в корне | — | удалён |
| `rdd`, `write-a-skill` | скиллы в корне | скиллы на машине | перенесены в `skills/` |
| `bench/` | раннер на `AgentSession` + офлайн-мок | — | удалён вместе с legacy-скриптами и CI-шагами |
| `mcp/`, `prompts/`, `instructions/`, `config/`, старые `scripts/` | пустые каталоги-заготовки и старые `check-*` скрипты | — | удалены; в `scripts/` остался только новый `install.mjs` |
| `docs/i18n/`, `check:i18n` | 50 переводов и проверка | не нужно | удалены ранее |
| `package.json` (`pi`, `pi-package`), `test/`, `lib/`, `shared/`, старые `scripts/check-*` | обвязка пакета Pi CLI | — | удалены; заменены корневым пакетом репозитория-плагина |

## 5. Проверка

- **Плагины:** `npm run format`; `npm run check` (`tsc -p .`, `biome check --error-on-warnings .`, `pi-roam plugin check .` — должен печатать `no findings`); `npm test`.
- `plugins/compaction/test/hooks.test.ts` — юнит-тесты детерминированного архива (дословный текст, сжатие инструментов, отсутствие thinking, лимит, лимит tool-трафика 24 000 символов, снятие старого заголовка, защита `[User]`, пропуск старых ответов/сводки, бюджет с system prompt, сворачивание маркеров) и реальные компакции синтетических диалогов через `testServer` + `testHarness` с faux-моделью: `Conversation.compact`, проверка summary и сохранённого хвоста, отсутствие вызова суммаризатора, перенос архива во вторую компакцию, переполнение с плотным tool-трафиком и сохранением среднего user-сообщения, компакция с `AGENTS.md` в system prompt. Worker-фасет тестируется копией плагина во временном каталоге вне репозитория с симлинком `node_modules` рядом (обход ограничения Pi Roam 1.12.0, см. `plugins/compaction/docs/plan.md`).
- `plugins/interrupt/` — тесты web-фасета `web.tsx`: `keys.test.ts` и браузерный `browser.test.ts` (`openPage`; запускается с `PI_ROAM_BROWSER_TESTS=1` и `CHROMIUM_BIN`).
- **Скиллы:** валидный frontmatter `SKILL.md`; для `rdd` — unittest (`python3 -m unittest discover -s skills/rdd/scripts -p 'test_*.py'`) и `todo.py validate` на рабочем workspace; не коммитить `__pycache__` (в `.gitignore`).
- **Установка:** `node --check scripts/install.mjs`; `npm run install:pi -- --dry-run`; сценарии симлинк/копия/конфликт/`--force` проверены на временном каталоге скиллов, плагинная часть — на изолированном Pi (`XDG_CONFIG_HOME`/`XDG_DATA_HOME`/`XDG_STATE_HOME`/`XDG_CACHE_HOME` во временном каталоге; свежий клон без `node_modules` ставит плагины и получает `loaded` для каждого из `chord.plugins`).
- **Документация:** отдельного скрипта проверки нет; ссылки и согласованность проверяются вручную.
- **CI:** `.github/workflows/ci.yml` на Node 26: `npm ci --ignore-scripts --include=optional`, `npm run check`, `npm test`.

## 6. Открытые вопросы

Всё нерешённое — в [`OPEN-QUESTIONS.md`](OPEN-QUESTIONS.md).
