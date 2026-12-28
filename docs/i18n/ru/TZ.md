# TZ.md — Техническая спецификация

<p align="center">🌐 <b>На 50 языках</b></p>
<p align="center">
<a href="../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a> <a href="../hi/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="hi" title="हिन्दी"/></a> <a href="../bn/README.md"><img src="https://flagcdn.com/w80/bd.png" width="42" alt="bn" title="বাংলা"/></a> <a href="../ar/README.md"><img src="https://flagcdn.com/w80/sa.png" width="42" alt="ar" title="العربية"/></a> <a href="../id/README.md"><img src="https://flagcdn.com/w80/id.png" width="42" alt="id" title="Bahasa Indonesia"/></a> <a href="../ur/README.md"><img src="https://flagcdn.com/w80/pk.png" width="42" alt="ur" title="اردو"/></a> <a href="../vi/README.md"><img src="https://flagcdn.com/w80/vn.png" width="42" alt="vi" title="Tiếng Việt"/></a> <a href="../fa/README.md"><img src="https://flagcdn.com/w80/ir.png" width="42" alt="fa" title="فارسی"/></a> <a href="../sw/README.md"><img src="https://flagcdn.com/w80/ke.png" width="42" alt="sw" title="Kiswahili"/></a> <a href="../mr/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="mr" title="मराठी"/></a> <a href="../te/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="te" title="తెలుగు"/></a> <a href="../ta/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="ta" title="தமிழ்"/></a> <a href="../pa/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="pa" title="ਪੰਜਾਬੀ"/></a> <a href="../gu/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="gu" title="ગુજરાતી"/></a> <a href="../th/README.md"><img src="https://flagcdn.com/w80/th.png" width="42" alt="th" title="ไทย"/></a> <a href="../fil/README.md"><img src="https://flagcdn.com/w80/ph.png" width="42" alt="fil" title="Filipino"/></a> <a href="../ms/README.md"><img src="https://flagcdn.com/w80/my.png" width="42" alt="ms" title="Bahasa Melayu"/></a> <a href="../pl/README.md"><img src="https://flagcdn.com/w80/pl.png" width="42" alt="pl" title="Polski"/></a> <a href="../nl/README.md"><img src="https://flagcdn.com/w80/nl.png" width="42" alt="nl" title="Nederlands"/></a> <a href="../it/README.md"><img src="https://flagcdn.com/w80/it.png" width="42" alt="it" title="Italiano"/></a> <a href="../sv/README.md"><img src="https://flagcdn.com/w80/se.png" width="42" alt="sv" title="Svenska"/></a> <a href="../no/README.md"><img src="https://flagcdn.com/w80/no.png" width="42" alt="no" title="Norsk"/></a> <a href="../da/README.md"><img src="https://flagcdn.com/w80/dk.png" width="42" alt="da" title="Dansk"/></a> <a href="../fi/README.md"><img src="https://flagcdn.com/w80/fi.png" width="42" alt="fi" title="Suomi"/></a> <a href="../cs/README.md"><img src="https://flagcdn.com/w80/cz.png" width="42" alt="cs" title="Čeština"/></a> <a href="../sk/README.md"><img src="https://flagcdn.com/w80/sk.png" width="42" alt="sk" title="Slovenčina"/></a> <a href="../hu/README.md"><img src="https://flagcdn.com/w80/hu.png" width="42" alt="hu" title="Magyar"/></a> <a href="../ro/README.md"><img src="https://flagcdn.com/w80/ro.png" width="42" alt="ro" title="Română"/></a> <a href="../bg/README.md"><img src="https://flagcdn.com/w80/bg.png" width="42" alt="bg" title="Български"/></a> <a href="../el/README.md"><img src="https://flagcdn.com/w80/gr.png" width="42" alt="el" title="Ελληνικά"/></a> <a href="../he/README.md"><img src="https://flagcdn.com/w80/il.png" width="42" alt="he" title="עברית"/></a> <a href="../am/README.md"><img src="https://flagcdn.com/w80/et.png" width="42" alt="am" title="አማርኛ"/></a> <a href="../ha/README.md"><img src="https://flagcdn.com/w80/ng.png" width="42" alt="ha" title="Hausa"/></a> <a href="../yo/README.md"><img src="https://flagcdn.com/w80/ng.png" width="42" alt="yo" title="Yorùbá"/></a> <a href="../zu/README.md"><img src="https://flagcdn.com/w80/za.png" width="42" alt="zu" title="isiZulu"/></a> <a href="../af/README.md"><img src="https://flagcdn.com/w80/za.png" width="42" alt="af" title="Afrikaans"/></a> <a href="../ca/README.md"><img src="https://flagcdn.com/w80/ad.png" width="42" alt="ca" title="Català"/></a> <a href="../sr/README.md"><img src="https://flagcdn.com/w80/rs.png" width="42" alt="sr" title="Српски"/></a> <a href="../hr/README.md"><img src="https://flagcdn.com/w80/hr.png" width="42" alt="hr" title="Hrvatski"/></a> <a href="../kn/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="kn" title="ಕನ್ನಡ"/></a> <a href="../my/README.md"><img src="https://flagcdn.com/w80/mm.png" width="42" alt="my" title="မြန်မာဘာသာ"/></a>
</p>

[README](README.md) · [TZ](TZ.md) · [AGENTS](AGENTS.md) · [DIRECTION](DIRECTION.md) · [compaction-plus](compaction-plus/README.md)

В этом файле приведены только цели и требования. Задач, пользовательских историй и чек-листов здесь нет (они появляются в `TODO.md`, когда мы открываем этап).

## 1. Назначение

Заменить широкий набор встроенных инструментов и длинный промпт на минимальный харнесс:

- **Один инструмент для модели: `bash`** (+ MCP-серверы, которые мы явно включаем).
- **Наши собственные утилиты, MCP-серверы и навыки**, реализующие файловые операции, поиск, валидацию, телеметрию и прикладные рабочие процессы.
- **Язык реализации: [Blood](https://github.com/anomalyco/blood)** для всех новых утилит и MCP-серверов.

## 2. Функциональные требования

### FR-1 — Контракт утилит
Каждая утилита — автономный исполняемый файл, который:
- имеет одну ответственность;
- использует обычный текст через stdin/stdout и структурированный вывод только по явному запросу (`--json`);
- имеет документированные коды выхода (0 = успех, 2 = неверные входные данные, 1 = ошибка выполнения);
- детерминирован — одинаковый ввод даёт одинаковый вывод;
- не имеет скрытого состояния; всё состояние хранится в файлах или журнале сессии.

### FR-2 — Обязательный набор утилит (этап 1)
Замена встроенных `read` / `edit` / `write` / поиска:
- `blk-read <path> [offset] [limit]` — чтение с явным диапазоном и примечанием об усечении;
- `blk-edit <path> --old <text> --new <text>` — точная замена уникального вхождения (код выхода 2 при неоднозначности);
- `blk-write <path>` — создание или перезапись из stdin;
- `blk-find` / `blk-grep` — тонкие документированные обёртки над `rg`/`find`.

### FR-3 — Навыки
Новые навыки следуют разделению «инструмент/рецепт»:
- **навыки-инструменты:** ≥90% строк — исполняемые скрипты (бинарные файлы или скрипты Blood), плюс тесты и тесты с подложенными дефектными артефактами;
- **навыки-рецепты:** допускается 0% скриптов, если навык короткий и ориентирован на триггеры.

### FR-4 — MCP-серверы
MCP-серверы — это тонкие адаптеры над утилитами Blood, а не параллельные реализации. Сервер предоставляет тот же контракт, что и его аналог в CLI. Включайте только действительно необходимые серверы; не возвращайте обширную поверхность схем инструментов.

### FR-5 — Промпт
Системный промпт содержит только:
- краткое описание среды выполнения (~130 слов);
- список доступных возможностей утилит/MCP;
- строку измерителя (если включена).
Схемы инструментов, рекомендации и правила не дублируются в промпте.

## 3. Нефункциональные требования

### NFR-1 — Измеримая ROI
Любое изменение поверхности, обращённой к модели, проходит A/B-тестирование через `bench/` или `bench/tb/`:
- вызовы LLM, вызовы инструментов, ошибки, общее число токенов, доля попаданий в кэш, доля успешных прохождений;
- оставлять или откатывать по измеренным числам, а не по ощущениям.

### NFR-2 — Стабильность кэша
История остаётся доступной только для добавления; никакой перезаписи журнала на месте, ломающей кэш промпта. Гигиена контекста основывается на журнале сессии.

### NFR-3 — Совместимость
Существующие расширения (`compaction-plus`, `connect-timeout`, `thinking-levels`, `roi`) и навыки (`rdd`, `ponytail`, `write-a-skill`) продолжают работать; профиль только с bash является опциональным до подтверждения.

### NFR-4 — Учёт статуса pre-alpha Blood
Blood находится в стадии pre-alpha и не обеспечивает обратной совместимости до версии 1.0. Фиксируйте версию компилятора, поддерживайте утилиты небольшими и хорошо протестированными и указывайте происхождение исходного кода согласно `THIRD_PARTY_NOTICES.md`.

## 4. Язык и инструментарий
- Новые утилиты и MCP-серверы: **Blood 0.0.25** (`blood-0.0.25 test`, `blood-0.0.25 check`, `blood-0.0.25 lint`, `blood-0.0.25 build`). Системный `blood` 0.0.23 оставлен без изменений для другого ПО.
- Существующая обвязка расширения/тестов: TypeScript/Node (`npm test`) — без изменений до замены.
- Документация: `README.md`, `AGENTS.md`, `TZ.md`, `DIRECTION.md` + `docs/i18n/`.

## 5. Реализовано (этап 1, первая утилита)

- `blk-read` — пакет Blood `blk-read/`, скомпилированный бинарный файл `bin/blk-read`.
  - Контракт: `blk-read <path> [--offset N] [--limit N]`, stdout = текст, код выхода 0 = ok, 2 = неверные аргументы / отсутствующий файл, 1 = ошибка IO.
  - `blood test` (5 тестов), `blood check`, `blood lint` (0 замечаний), `blood build` — все проходят.
  - Проверено в **отдельной сессии `pi -p --tools bash --no-extensions`** (без изменения инструментов рабочей сессии).

- `blk-edit` — пакет Blood 0.0.25 `blk-edit/`, скомпилированный бинарный файл `bin/blk-edit`.
  - Контракт: `blk-edit <path> --old <text> --new <text>`, точная уникальная замена; код выхода 0 = ok, 2 = неверные аргументы / отсутствующий файл / старый текст не уникален или отсутствует, 1 = ошибка IO.
  - `blood-0.0.25 test` (6 тестов), `check`, `lint` (0 замечаний), `build` — все проходят.
  - Проверено в отдельной сессии `pi -p --tools bash --no-extensions`.

- `blk-write` — пакет Blood 0.0.25 `blk-write/`, скомпилированный бинарный файл `bin/blk-write`.
  - Контракт: `blk-write <path>` читает stdin дословно и создаёт/перезаписывает файл; код выхода 0 = ok, 2 = неверные аргументы, 1 = ошибка IO / некорректный UTF-8.
  - `blood-0.0.25 test` (4 теста), `check`, `lint` (0 замечаний), `build` — все проходят.
  - Проверено в отдельной сессии `pi -p --tools bash --no-extensions`.

- `blk-find` — пакет Blood 0.0.25 `blk-find/`, бинарный файл `bin/blk-find`.
  - Контракт: `blk-find <glob> [root]` (`*`, `prefix*`, `*suffix`), рекурсивный, пропускает скрытые; код выхода 0 = ok, 2 = неверные аргументы / отсутствующий корень, 1 = ошибка IO.
  - `blood-0.0.25 test` (2 теста), `check`, `lint` (0 замечаний), `build` проходят; проверено в отдельной сессии Pi только с bash.
- `blk-grep` — пакет Blood 0.0.25 `blk-grep/`, бинарный файл `bin/blk-grep`.
  - Контракт: `blk-grep <pattern> [root]`, рекурсивный буквальный поиск подстроки, `path:line:text`, пропускает скрытые и не-UTF-8 файлы; код выхода 0 = совпадения, 1 = совпадений нет, 2 = неверные аргументы / отсутствующий корень.
  - `blood-0.0.25 test` (1 тест с MemFs + Stdio.Capture), `check`, `lint` (0 замечаний), `build` проходят; проверено в отдельной сессии Pi только с bash (в ходе проверки некорректного пути обнаружен и исправлен сбой при обработке бинарного файла).

- `blk-toolkit` — навык инструмента, диспетчеризующий все пять бинарных файлов `blk-*`; `blk-toolkit/scripts/blk-toolkit.sh` + `blk-toolkit/scripts/test_blk_toolkit.sh` (17 тестов с намеренно некорректными артефактами, 94% строк скрипта), `getSkills()` 0 диагностических сообщений, проверено в отдельной сессии Pi только с bash.

## 6. A/B профиля `blk` только с bash (3 задачи Terminal-Bench в Docker)

`bench/tb/run.mjs --variant blk` (промпт из 86 слов, `--tools bash`, `blk-*` в PATH) против `baseline`:

| metric | baseline | blk |
|---|---:|---:|
| promptTokens | 299 | 186 (-37.8%) |
| calls | 16 | 21 |
| tools | 19 | 19 |
| errors | 2 | 1 |
| totalTokens | 112,970 | 158,778 (+40.5%) |
| cacheHitRate | 40% | 53% |
| pass | 1/3 | 2/3 |
На `farm-16k/deepseek-v4.1-flash-free` профиль только с bash немного точнее, но примерно на 40% дороже; изменения производственного набора инструментов не применялись.

### blk-read v2 (производственный контракт)

- `--json` (`@derive(std.Json)`): `{"path","offset","total_lines","lines","truncated","full_output"}`.
- `--max-bytes N` (по умолчанию 16 KiB) + Pi-совместимое уведомление об усечении `[Showing lines X-Y of N. Use --offset M to continue.]`.
- раскрытие `~`, защитные проверки для каталогов / бинарных файлов / неверных аргументов, точная обработка завершающего перевода строки.
- 11 модульных тестов Blood + 17 тестов `blk-toolkit` на некорректные артефакты; `check`, `lint` (0 замечаний), `build` проходят; проверено в отдельном Pi только с bash.

### Производственное обновление всех пяти утилит (v2)

| Utility | Added |
|---|---|
| `blk-read` | `--json`, `--max-bytes` (16 KiB), Pi-compatible truncation notice, `~`, 11 tests |
| `blk-edit` | `--dry-run`, `--json`, exit 3 = not found / 4 = not unique, `~`, 11 tests |
| `blk-write` | `--dry-run`, `--json`, `--backup`, parent-dir guard, `~`, 5 tests |
| `blk-find` | `--type f\|d`, `--max-depth`, `--hidden`, `--sort`, `**`, 4 tests |
| `blk-grep` | `-i`, `-l`, `-n`, `--json`, `--max-count`, `--hidden`, 5 tests |

`blk-toolkit`: 25 тестов с внедрёнными некорректными артефактами (обновлены под контракт кодов завершения v2), 94% строк скриптов, 0 диагностических сообщений. Все `blood-0.0.25 check`/`lint`/`test`/`build` проходят с 0 замечаний линтера; проверено в отдельном Pi только с bash.

## 7. A/B-тест профиля `blk` v2 на 10 задачах Terminal-Bench средней сложности

`bench/tb/` (10 задач, все ORACLE OK, без таймаутов, полное завершение), `farm-16k/deepseek-v4.1-flash-free`:

| metric | baseline | blk (v2) | delta |
|---|---:|---:|---:|
| pass | 7/10 | **10/10** | +3 |
| promptTokens | 299 | 186 | -37.8% |
| calls | 80 | 83 | +3.8% |
| tools | 84 | 74 | -11.9% |
| input | 376,500 | 287,374 | -23.7% |
| totalTokens | 799,695 | 796,047 | -0.5% |
| cacheHitRate | 51% | 62% | +11 pp |
| ms | 689,352 | 762,953 | +10.7% |

Утилиты v2 выиграли по качеству при практически равной стоимости в токенах; производственный набор инструментов не изменён до решения владельца.

### Эксперимент v3 (откачен)

`blk-read` v3 (`--grep`, `--tail`) и `blk-grep` v3 (`-C/-A/-B`, `--count`) тестировались на тех же 10 задачах средней сложности: 6/10 пройдено, 597,150 токенов (-25% относительно v2), 672,552 мс (-11.8%). Меньшая стоимость не компенсировала регрессию качества с 10/10 -> 6/10; обе утилиты были откачены до v2, `blk-toolkit` — обратно к 25 тестам.

### Надёжность измерений
- `bench/tb/run.mjs`: сохраняет JSON после каждой задачи, поддерживает `--resume` и `--repeats N`; `compare.mjs` выводит количество задач из `summary.tasks`.
- `roi`: `summarizeRoiLog(text, fallbackSession?)` включает открытые сессии (без `session_shutdown`) с `open: true`; `session_start` записывает `promptTokens`, поэтому отчёты по открытым сессиям показывают его; `roi/report.mjs` помечает открытые сессии символом `*`.
- Документация: количество расширений/навыков обновлено до 5/4, а число тестов `blk-toolkit` — до 26 в README, всех переводах и `package.json`.

## 8. Повторный A/B-тест (корректный парсер инструкций)
> **Исправлена ошибка парсера инструкций (2026-12-28):** `instructionOf` в `bench/tb/run.mjs` ранее останавливался на первой пустой строке без отступа, усекая 7/10 инструкций задач (`regex-log` потерял `Save your regex in /app/regex.txt`; `classifier-debug` получил 68 из 7531 символов). Все числа с пометкой «invalid» были измерены до этого исправления. Один прогон 1×10 после исправления дал baseline **9/10**, blk **9/10**, lean **9/10**, причём все провалились только на `dna-insert`. Разделы 6–7 были измерены тем же усечённым парсером и тоже недействительны.

Корректный повторный прогон после исправления парсера: те же 10 задач средней и высокой сложности, по два повтора каждой (`--repeats 2`), `farm-16k/deepseek-v4.1-flash-free`:

| metric | baseline | prod-lean | delta |
|---|---:|---:|---:|
| pass | 19/20 | 19/20 | 0 |
| promptTokens | 299 | 351 | +17.4% |
| calls | 136 | **134** | -1.5% |
| tools | 131 | 132 | +0.8% |
| errors | 16 | **14** | -12.5% |
| input | 313,519 | **210,360** | -32.9% |
| output | 70,934 | 79,694 | +12.3% |
| cacheRead | 839,552 | 834,816 | -0.6% |
| totalTokens | 1,224,005 | **1,124,870** | **-8.1%** |
| cacheHitRate | 73% | **80%** | +7 pp |
| ms | 1,510,988 | **1,395,395** | -7.7% |

`prod-lean` = текущий продакшн lean-промпт только для bash (`prompt/index.ts`, из которого для бенчмарка удалены динамические секции `<model>`/`<cwd>`: `/tmp/prod-lean-prompt-bench.txt`, 1,196 символов) с `--tools bash` и `blk-*` в PATH. `promptTokens` 351 для `prod-lean` против 299 для минимального захардкоженного baseline бенчмарка, потому что lean-контракт перечисляет флаги `blk-*`; по сравнению с предыдущим продакшн-промптом со skills (~973–1114 токенов) он примерно на 65% меньше. Оба варианта прошли все задачи, кроме одного повтора `dna-insert` в каждом (baseline `#1`, prod-lean `#2`, оба с провалом по primer Tm); все остальные повторы задач были 2/2 у обоих.

### Недействительный прогон 2×10 (усечённые инструкции)

Те же 10 задач средней и высокой сложности, по два повтора каждой (`--repeats 2`), `farm-16k/deepseek-v4.1-flash-free`:

| metric | baseline | blk (v2) | delta |
|---|---:|---:|---:|
| pass | 13/20 | **19/20** | +6 runs |
| promptTokens | 299 | 186 | -37.8% |
| calls | 145 | 153 | +5.5% |
| tools | 145 | 141 | -2.8% |
| errors | 14 | 19 | +5 |
| input | 594,168 | 383,405 | -35.5% |
| totalTokens | 1,511,033 | **1,336,672** | -11.5% |
| cacheHitRate | 59% | **70%** | +11 pp |
| ms | 1,231,831 | 1,488,388 | +20.8% |

Прохождение задач (baseline vs blk): `dna-insert` 0/2 vs 2/2, `log-summary-date-ranges` 0/2 vs 2/2, `classifier-debug` 1/2 vs 2/2, `regex-log` 0/2 vs 1/2; все остальные — 2/2 у обоих. `blk` выигрывает по качеству с 11.5% меньшим числом токенов; компромисс — +20.8% времени выполнения. Применено в основном Pi после явного одобрения владельца: `~/.pi/agent/settings.json` теперь содержит `defaultTools: ["bash"]` (резервная копия в `settings.json.bak`); проверено в изолированной сессии с той же конфигурацией: активные инструменты `["bash"]`, 5 расширений / 0 ошибок, 4 skills / 0 диагностических сообщений, `blk-toolkit` отображается.

### Измерение облегчённого промпта только для bash и ROI-промпта
- `prompt/index.ts` теперь переключается на облегчённый контракт только для bash, когда объявленный набор инструментов в точности равен `["bash"]`: контракт с одним инструментом, использование/флаги `blk-*`, 4 правила, путь к документации, без списка навыков. Сессии с несколькими инструментами и `customPrompt` сохраняют существующий промпт. Отрендеренный промпт: 1,296 символов (~324 токена) против ~877 токенов для предыдущего обычного промпта с 5 навыками.
- Изолированная проверка установленного пакета подтвердила активные инструменты `["bash"]` и облегчённые разделы; переключение вступает в силу после `/reload` + `/new` (одна перезагрузка сохраняет уже активные `read/edit/write`).
- `roi/index.ts` обновляет `promptTokens` при `message_end` из `ctx.getSystemPrompt()` после хуков расширения, поэтому облегчённые сессии сообщают эффективный промпт, а не базовый промпт до хука (~1114). Последнее значение `promptTokens` имеет приоритет в `summarizeRoiLog`.

### Атрибуция инструментов ROI
- `roi/index.ts` записывает `toolName` для каждого вызова инструмента, подсчитывает использование `blk-*`/`blk-toolkit.sh` в bash-командах (`blkCounts`) и учитывает повторные чтения как `wastedReads` наряду с нативным `read`. Парсер `blk-*` общий с `compaction-plus` (`blk-command.ts`); пути приводятся к каноническому виду относительно `cwd`, а повторные чтения учитывают диапазоны (чтение `blk-read --offset` вне ранее прочитанного диапазона не считается напрасным).
- `roi/report.mjs` выводит распределение инструментов по сессиям и в TOTAL (`tools: bash:3 | blk: read:2 grep:1`).
- `summarizeRoiLog` обрабатывает перезапуски процесса, которые заново открывают тот же файл сессии: только последнее событие жизненного цикла определяет `open`, и старый `session_shutdown` в середине файла больше не переопределяет более новое эффективное значение `promptTokens`.
- Тесты покрывают нативное чтение + bash `blk-read`/`blk-toolkit.sh read`/`blk-grep`, несколько операций `blk-*` в одной bash-команде, канонические псевдонимы, повторные чтения с учётом диапазонов, открытые сессии, перезапущенные сессии и разбор значений флагов.

### Облегчённый профиль Read+bash и переносимые пути к скриптам (2026-12-28)
- `~/.pi/agent/settings.json` сохраняет `defaultTools: ["read", "bash"]`, чтобы вставленные изображения оставались видимыми для модели. Облегчённый контракт теперь также применяется к объявленному набору `["read", "bash"]`: контракт с двумя инструментами, `read` только для файлов изображений, вся текстовая работа через bash + `blk-*`; скрытый `read` откатывается к контракту только для bash. Наборы с несколькими инструментами и `customPrompt` сохраняют обычный промпт.
- `scripts/build-blk.sh`, `blk-toolkit/scripts/blk-toolkit.sh` и `blk-toolkit/scripts/test_blk_toolkit.sh` определяют корень репозитория из `BASH_SOURCE` вместо жёсткого прописывания `/home/anonymous/Projects/pi-plugins`; тесты `blk-toolkit` проходят из любого рабочего каталога.
- Тесты покрывают облегчённый `["bash"]`, облегчённый `["read", "bash"]`, скрытый `read`, необлегчённый `["bash", "edit"]` и необлегчённый `["read"]`.
