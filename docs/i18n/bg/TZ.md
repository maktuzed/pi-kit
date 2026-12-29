# TZ.md — Техническа спецификация

<p align="center">🌐 <b>На 50 езика</b></p>
<p align="center">
<a href="../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a> <a href="../hi/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="hi" title="हिन्दी"/></a> <a href="../bn/README.md"><img src="https://flagcdn.com/w80/bd.png" width="42" alt="bn" title="বাংলা"/></a> <a href="../ar/README.md"><img src="https://flagcdn.com/w80/sa.png" width="42" alt="ar" title="العربية"/></a> <a href="../id/README.md"><img src="https://flagcdn.com/w80/id.png" width="42" alt="id" title="Bahasa Indonesia"/></a> <a href="../ur/README.md"><img src="https://flagcdn.com/w80/pk.png" width="42" alt="ur" title="اردو"/></a> <a href="../vi/README.md"><img src="https://flagcdn.com/w80/vn.png" width="42" alt="vi" title="Tiếng Việt"/></a> <a href="../fa/README.md"><img src="https://flagcdn.com/w80/ir.png" width="42" alt="fa" title="فارسی"/></a> <a href="../sw/README.md"><img src="https://flagcdn.com/w80/ke.png" width="42" alt="sw" title="Kiswahili"/></a> <a href="../mr/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="mr" title="मराठी"/></a> <a href="../te/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="te" title="తెలుగు"/></a> <a href="../ta/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="ta" title="தமிழ்"/></a> <a href="../pa/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="pa" title="ਪੰਜਾਬੀ"/></a> <a href="../gu/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="gu" title="ગુજરાતી"/></a> <a href="../th/README.md"><img src="https://flagcdn.com/w80/th.png" width="42" alt="th" title="ไทย"/></a> <a href="../fil/README.md"><img src="https://flagcdn.com/w80/ph.png" width="42" alt="fil" title="Filipino"/></a> <a href="../ms/README.md"><img src="https://flagcdn.com/w80/my.png" width="42" alt="ms" title="Bahasa Melayu"/></a> <a href="../pl/README.md"><img src="https://flagcdn.com/w80/pl.png" width="42" alt="pl" title="Polski"/></a> <a href="../nl/README.md"><img src="https://flagcdn.com/w80/nl.png" width="42" alt="nl" title="Nederlands"/></a> <a href="../it/README.md"><img src="https://flagcdn.com/w80/it.png" width="42" alt="it" title="Italiano"/></a> <a href="../sv/README.md"><img src="https://flagcdn.com/w80/se.png" width="42" alt="sv" title="Svenska"/></a> <a href="../no/README.md"><img src="https://flagcdn.com/w80/no.png" width="42" alt="no" title="Norsk"/></a> <a href="../da/README.md"><img src="https://flagcdn.com/w80/dk.png" width="42" alt="da" title="Dansk"/></a> <a href="../fi/README.md"><img src="https://flagcdn.com/w80/fi.png" width="42" alt="fi" title="Suomi"/></a> <a href="../cs/README.md"><img src="https://flagcdn.com/w80/cz.png" width="42" alt="cs" title="Čeština"/></a> <a href="../sk/README.md"><img src="https://flagcdn.com/w80/sk.png" width="42" alt="sk" title="Slovenčina"/></a> <a href="../hu/README.md"><img src="https://flagcdn.com/w80/hu.png" width="42" alt="hu" title="Magyar"/></a> <a href="../ro/README.md"><img src="https://flagcdn.com/w80/ro.png" width="42" alt="ro" title="Română"/></a> <a href="../bg/README.md"><img src="https://flagcdn.com/w80/bg.png" width="42" alt="bg" title="Български"/></a> <a href="../el/README.md"><img src="https://flagcdn.com/w80/gr.png" width="42" alt="el" title="Ελληνικά"/></a> <a href="../he/README.md"><img src="https://flagcdn.com/w80/il.png" width="42" alt="he" title="עברית"/></a> <a href="../am/README.md"><img src="https://flagcdn.com/w80/et.png" width="42" alt="am" title="አማርኛ"/></a> <a href="../ha/README.md"><img src="https://flagcdn.com/w80/ng.png" width="42" alt="ha" title="Hausa"/></a> <a href="../yo/README.md"><img src="https://flagcdn.com/w80/ng.png" width="42" alt="yo" title="Yorùbá"/></a> <a href="../zu/README.md"><img src="https://flagcdn.com/w80/za.png" width="42" alt="zu" title="isiZulu"/></a> <a href="../af/README.md"><img src="https://flagcdn.com/w80/za.png" width="42" alt="af" title="Afrikaans"/></a> <a href="../ca/README.md"><img src="https://flagcdn.com/w80/ad.png" width="42" alt="ca" title="Català"/></a> <a href="../sr/README.md"><img src="https://flagcdn.com/w80/rs.png" width="42" alt="sr" title="Српски"/></a> <a href="../hr/README.md"><img src="https://flagcdn.com/w80/hr.png" width="42" alt="hr" title="Hrvatski"/></a> <a href="../kn/README.md"><img src="https://flagcdn.com/w80/in.png" width="42" alt="kn" title="ಕನ್ನಡ"/></a> <a href="../my/README.md"><img src="https://flagcdn.com/w80/mm.png" width="42" alt="my" title="မြန်မာဘာသာ"/></a>
</p>

[README](README.md) · [TZ](TZ.md) · [AGENTS](AGENTS.md) · [DIRECTION](DIRECTION.md) · [compaction-plus](compaction-plus/README.md)

Този файл посочва само цели и изисквания. Без задачи, потребителски истории или контролни списъци (те се намират в `TODO.md`, след като отворим етап).

## 1. Цел

Да се заменят широк набор от вградени инструменти и дълъг промпт с минимална среда за изпълнение:

- **Един инструмент за модела: `bash`** (+ MCP сървъри, които изрично разрешаваме).
- **Собствени помощни програми, MCP сървъри и умения**, реализиращи файлови операции, търсене, валидация, телеметрия и домейн работни потоци.
- **Език за реализация: [Blood](https://github.com/anomalyco/blood)** за всички нови помощни програми и MCP сървъри.

## 2. Функционални изисквания

### FR-1 — Договор за помощните програми
Всяка помощна програма е самостоятелен изпълним файл с:
- една отговорност;
- обикновен текст stdin/stdout, структуриран изход само когато е изрично поискан (`--json`);
- документирани кодове за изход (0 = успех, 2 = невалидни входни данни, 1 = грешка по време на изпълнение);
- детерминирано поведение — еднаквите входни данни дават еднакъв изход;
- без скрито състояние; цялото състояние е във файлове или в сесийния лог.

### FR-2 — Задължителен набор от помощни програми (фаза 1)
Заместване на вградените `read` / `edit` / `write` / търсене:
- `blk-read <path> [offset] [limit]` — четене с явен диапазон и бележка за отрязване;
- `blk-edit <path> --old <text> --new <text>` — точно, уникално заместване (изход 2 при двусмислие);
- `blk-write <path>` — създаване или презаписване от stdin;
- `blk-find` / `blk-grep` — тънки, документирани обвивки над `rg`/`find`.

### FR-3 — Умения
Новите умения следват разделението инструмент/рецепта:
- **умения-инструменти:** ≥90% от редовете са изпълними скриптове (двоични файлове на Blood или скриптове), плюс тестове и тестове с внедрени лоши артефакти;
- **умения-рецепти:** 0% скриптове са разрешени, ако са кратки и започват със задействащото условие.

### FR-4 — MCP сървъри
MCP сървърите са тънки адаптери над Blood помощни програми, а не паралелни реализации. Сървърът предоставя същия договор като съответната си CLI помощна програма. Разрешавайте само сървъри, които действително са необходими; не въвеждайте отново голяма повърхност от схеми на инструменти.

### FR-5 — Промпт
Системният промпт съдържа само:
- описанието на средата за изпълнение (кратко, ~130 думи);
- списъка с наличните помощни програми/MCP възможности;
- реда на измервателя (ако е включен).
Схемите на инструментите, насоките и правилата не се дублират в промпта.

## 3. Нефункционални изисквания

### NFR-1 — Измерима ROI
Всяка промяна във видимата за модела повърхност се тества A/B чрез `bench/` или `bench/tb/`:
- LLM извиквания, извиквания на инструменти, грешки, общ брой токени, процент на попадения в кеша, процент на преминаване;
- запазване или връщане назад въз основа на измерените числа, а не на усещания.

### NFR-2 — Стабилност на кеша
Историята остава само с добавяне; без пренаписване на транскрипта на място, което да нарушава кеша на промпта. Хигиената на контекста произтича от сесийния лог.

### NFR-3 — Съвместимост
Съществуващите разширения (`compaction-plus`, `connect-timeout`, `thinking-levels`, `roi`) и умения (`rdd`, `ponytail`, `write-a-skill`) продължават да работят; профилът само с bash е по избор, докато не бъде проверен.

### NFR-4 — Осведоменост за пред-алфа Blood
Blood е пред-алфа без обратна съвместимост преди 1.0. Фиксирайте версията на компилатора, поддържайте помощните програми малки и добре тествани и посочвайте произхода на upstream според `THIRD_PARTY_NOTICES.md`.

## 4. Език и верига от инструменти
Нови помощни програми и MCP сървъри: **Blood 0.0.25** (`blood-0.0.25 test`, `blood-0.0.25 check`, `blood-0.0.25 lint`, `blood-0.0.25 build`). Системният `blood` 0.0.23 е оставен недокоснат за друг софтуер.
- Съществуващ харнес за разширението/тестовете: TypeScript/Node (`npm test`) — без промени до замяна.
- Документация: `README.md`, `AGENTS.md`, `TZ.md`, `DIRECTION.md` + `docs/i18n/`.

## 5. Реализирано (фаза 1, първа помощна програма)

- `blk-read` — пакет на Blood `blk-read/`, компилиран двоичен файл `bin/blk-read`.
  - Спецификация: `blk-read <path|-> [--offset N] [--limit N]`, stdout = текст, изход 0 = успех, 2 = невалидни аргументи / липсващ файл, 1 = IO грешка.
  - `blood test` (5 теста), `blood check`, `blood lint` (0 находки), `blood build` — всички преминават.
  - Проверено в **отделна сесия `pi -p --tools bash --no-extensions`** (без докосване на инструментите на работната сесия).

- `blk-edit` — пакет на Blood 0.0.25 `blk-edit/`, компилиран двоичен файл `bin/blk-edit`.
  - Спецификация: `blk-edit <path> --old <text> --new <text>`, точно уникално заместване; изход 0 = успех, 2 = невалидни аргументи / липсващ файл / старият текст не е уникален или липсва, 1 = IO грешка.
  - `blood-0.0.25 test` (6 теста), `check`, `lint` (0 находки), `build` — всички преминават.
  - Проверено в отделна сесия `pi -p --tools bash --no-extensions`.

- `blk-write` — пакет на Blood 0.0.25 `blk-write/`, компилиран двоичен файл `bin/blk-write`.
  - Спецификация: `blk-write <path>` чете stdin дословно и създава/презаписва файла; изход 0 = успех, 2 = невалидни аргументи, 1 = IO / грешка при невалиден UTF-8.
  - `blood-0.0.25 test` (4 теста), `check`, `lint` (0 находки), `build` — всички преминават.
  - Проверено в отделна сесия `pi -p --tools bash --no-extensions`.

- `blk-find` — пакет на Blood 0.0.25 `blk-find/`, двоичен файл `bin/blk-find`.
  - Спецификация: `blk-find <glob> [root]` (`*`, `prefix*`, `*suffix`), рекурсивно, пропуска скритите; изход 0 = успех, 2 = невалидни аргументи / липсващ root, 1 = IO грешка.
  - `blood-0.0.25 test` (2 теста), `check`, `lint` (0 находки), `build` преминават; проверено в отделна Pi сесия само с bash.
- `blk-grep` — пакет на Blood 0.0.25 `blk-grep/`, двоичен файл `bin/blk-grep`.
  - Спецификация: `blk-grep <pattern> [root]`, рекурсивно литерално търсене на подниз, `path:line:text`, пропуска скрити и не-UTF-8 файлове; изход 0 = има съвпадения, 1 = няма съвпадения, 2 = невалидни аргументи / липсващ root.
  - `blood-0.0.25 test` (1 тест с MemFs + Stdio.Capture), `check`, `lint` (0 находки), `build` преминават; проверено в отделна Pi сесия само с bash (открит е невалиден път и е поправен срив с двоичен файл).

- `blk-toolkit` — skill за инструменти, който насочва към всичките пет `blk-*` двоични файла; `blk-toolkit/scripts/blk-toolkit.sh` + `blk-toolkit/scripts/test_blk_toolkit.sh` (17 теста с умишлено внедрени невалидни артефакти, 94% покритие на редовете на скрипта), `getSkills()` 0 диагностики, проверено в отделна Pi сесия само с bash.

## 6. A/B сравнение на профила `blk` само с bash (3 Docker задачи на Terminal-Bench)

`bench/tb/run.mjs --variant blk` (промпт от 86 думи, `--tools bash`, `blk-*` в PATH) срещу `baseline`:

| metric | baseline | blk |
|---|---:|---:|
| promptTokens | 299 | 186 (-37.8%) |
| calls | 16 | 21 |
| tools | 19 | 19 |
| errors | 2 | 1 |
| totalTokens | 112,970 | 158,778 (+40.5%) |
| cacheHitRate | 40% | 53% |
| pass | 1/3 | 2/3 |
На `farm-16k/deepseek-v4.1-flash-free` профилът само с bash е малко по-точен, но ~40% по-скъп; не е приложена промяна на производствения набор от инструменти.

### blk-read v2 (производствен договор)

- `--json` (`@derive(std.Json)`): `{"path","offset","total_lines","lines","truncated","trailing_newline"}`.
- `--max-bytes N` (по подразбиране 16 KiB) + съвместимо с Pi съобщение за съкращаване `[Showing lines X-Y of N. Use --offset M to continue.]`.
- Разгъване на `~`, проверки за директория / двоичен файл / лош аргумент, точно обработване на крайния нов ред.
- 11 unit теста на Blood + 17 теста за лоши артефакти на `blk-toolkit`; `check`, `lint` (0 находки), `build` минават; проверено в отделен Pi само с bash.

### Производствено обновление на всички пет помощни програми (v2)

| Помощна програма | Добавено |
|---|---|
| `blk-read` | `--json`, `--max-bytes` (16 KiB), съвместимо с Pi съобщение за съкращаване, `~`, 11 теста |
| `blk-edit` | `--dry-run`, `--json`, код за изход 3 = не е намерено / 4 = не е уникално, `~`, 11 теста |
| `blk-write` | `--dry-run`, `--json`, `--backup`, проверка за родителска директория, `~`, 5 теста |
| `blk-find` | `--type f\|d`, `--max-depth`, `--hidden`, `**`, 4 теста |
| `blk-grep` | `-i`, `-l`, `-n`, `--json`, `--max-count`, `--hidden`, 5 теста |

`blk-toolkit`: 25 вградени теста за лоши артефакти (обновени към договора за изходни кодове на v2), 94% покритие на редовете на скриптовете, 0 диагностики. Всички `blood-0.0.25 check`/`lint`/`test`/`build` минават с 0 находки от lint; проверено в отделен Pi само с bash.

## 7. A/B на профила `blk` v2 върху 10 задачи със средна до висока трудност от Terminal-Bench

`bench/tb/` (10 задачи, всички ORACLE OK, без изчаквания, пълно завършване), `farm-16k/deepseek-v4.1-flash-free`:

| метрика | базово | blk (v2) | разлика |
|---|---:|---:|---:|
| pass | 7/10 | **10/10** | +3 |
| promptTokens | 299 | 186 | -37.8% |
| calls | 80 | 83 | +3.8% |
| tools | 84 | 74 | -11.9% |
| input | 376,500 | 287,374 | -23.7% |
| totalTokens | 799,695 | 796,047 | -0.5% |
| cacheHitRate | 51% | 62% | +11 pp |
| ms | 689,352 | 762,953 | +10.7% |

Помощните програми v2 победиха по качество при практически равен разход на токени; производственият набор от инструменти остава непроменен до решение на собственика.

### Експеримент v3 (отменен)

`blk-read` v3 (`--grep`, `--tail`) и `blk-grep` v3 (`-C/-A/-B`, `--count`) бяха тествани върху същите 10 задачи със средна до висока трудност: 6/10 pass, 597,150 токена (-25% спрямо v2), 672,552 ms (-11.8%). По-ниският разход не компенсира регресията в качеството от 10/10 -> 6/10; и двете помощни програми бяха върнати към v2, а `blk-toolkit` обратно към 25 теста.

### Надеждност на измерването
- `bench/tb/run.mjs`: записва JSON след всяка задача, поддържа `--resume` и `--repeats N`; `compare.mjs` отпечатва броя задачи от `summary.tasks`.
- `roi`: `summarizeRoiLog(text, fallbackSession?)` включва отворени сесии (без `session_shutdown`) с `open: true`; `session_start` записва `promptTokens`, така че отворените отчети го показват; `roi/report.ts` отбелязва отворените сесии с `*`.
- Документация: броят на разширенията/уменията е обновен на 5/4, а тестовете на `blk-toolkit` на 26 в README, всички преводи и `package.json`.

## 8. Повторено A/B (валиден парсер на инструкции)
> **Поправена грешка в парсера на инструкциите (2026-12-28):** `instructionOf` в `bench/tb/run.mjs` преди спираше на първия празен ред без отстъп, като отрязваше 7/10 инструкции за задачи (`regex-log` губеше `Save your regex in /app/regex.txt`; `classifier-debug` получаваше 68 от 7531 знака). Всички числа, обозначени като "невалидни", са измерени преди тази поправка. Едно единично пускане 1×10 след поправката даде baseline **9/10**, blk **9/10**, lean **9/10**, като всички се проваляха само на `dna-insert`. Раздели 6–7 бяха измерени със същия съкратен парсер и също са невалидни.

Валидно повторно пускане след поправката на парсера: същите 10 средно трудни задачи, по две повторения всяка (`--repeats 2`), `farm-16k/deepseek-v4.1-flash-free`:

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

`prod-lean` = текущият производствен lean промпт само за bash (`prompt/index.ts`, от който за бенчмарка са премахнати динамичните секции `<model>`/`<cwd>`: `/tmp/prod-lean-prompt-bench.txt`, 1,196 знака) с `--tools bash` и `blk-*` в PATH. `promptTokens` е 351 за `prod-lean` срещу 299 за минималния вграден baseline на бенчмарка, защото lean контрактът изброява флаговете `blk-*`; в сравнение с предишния производствен промпт със skills (~973–1114 токена) той е с ~65% по-малък. И двата варианта преминаха всяка задача с изключение на по едно повторение на `dna-insert` (baseline `#1`, prod-lean `#2`, като и двете се проваляха на primer Tm); всички останали повторения на задачи бяха 2/2 за двата варианта.

### Невалидно пускане 2×10 (съкратени инструкции)

Същите 10 средно трудни задачи, по две повторения всяка (`--repeats 2`), `farm-16k/deepseek-v4.1-flash-free`:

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

Преминаване по задачи (baseline срещу blk): `dna-insert` 0/2 срещу 2/2, `log-summary-date-ranges` 0/2 срещу 2/2, `classifier-debug` 1/2 срещу 2/2, `regex-log` 0/2 срещу 1/2; всички останали са 2/2 за двата варианта. `blk` печели по качество с 11.5% по-малко токени; компромисът е +20.8% време за изпълнение. Приложено към main Pi след изрично одобрение от собственика: `~/.pi/agent/settings.json` вече съдържа `defaultTools: ["bash"]` (резервно копие в `settings.json.bak`); проверено в изолирана сесия със същата конфигурация: активни инструменти `["bash"]`, 5 разширения / 0 грешки, 4 skills / 0 диагностики, `blk-toolkit` видим.

### Lean промпт само за bash и измерване на ROI на промпта
- `prompt/index.ts` вече преминава към олекотен контракт само с bash, когато декларираният набор от инструменти е точно `["bash"]`: контракт за един инструмент, използване/флагове на `blk-*`, 4 правила, път до документацията, без списък с умения. Сесиите с няколко инструмента и `customPrompt` запазват съществуващия промпт. Генерираният промпт: 1,296 знака (~324 токена) срещу ~877 токена за предишния обикновен промпт с 5 умения.
- Изолирана проверка срещу инсталирания пакет потвърди активни инструменти `["bash"]` и олекотени секции; превключването влиза в сила след `/reload` + `/new` (само `/reload` запазва вече активните `read/edit/write`).
- `roi/index.ts` обновява `promptTokens` при `message_end` от `ctx.getSystemPrompt()` след hook-овете на разширението, така че сесиите в олекотен режим отчитат ефективния промпт, а не базовия промпт преди hook-овете (~1114). Най-новият `promptTokens` надделява в `summarizeRoiLog`.

### Атрибуция на инструментите в ROI
- `roi/index.ts` записва `toolName` за всяко извикване на инструмент, брои използването на `blk-*`/`blk-toolkit.sh` от bash команди (`blkCounts`) и брои повторните четения като `wastedReads` наред с нативното `read`. Парсерът за `blk-*` е споделен с `compaction-plus` (`shared/blk-command.ts`); пътищата се канонизират спрямо `cwd`, а повторните четения отчитат диапазона (`blk-read --offset` извън предварително прочетен диапазон не се брои за излишно).
- `roi/report.ts` отпечатва разпределението на инструментите за сесия и ОБЩО (`tools: bash:3 | blk: read:2 grep:1`).
- `summarizeRoiLog` обработва рестарти на процеса, които отварят отново същия файл на сесия: само последното събитие от жизнения цикъл определя `open`, а старо `session_shutdown` в средата на файла вече не замества по-новия ефективен `promptTokens`.
- Тестовете покриват нативно read + bash `blk-read`/`blk-toolkit.sh read`/`blk-grep`, множество `blk-*` операции на bash команда, канонични псевдоними, повторения, съобразени с диапазона, отворени сесии, рестартирани сесии и парсване на стойности на флагове.

### Олекотен профил Read+bash и преносими пътища на скриптове (2026-12-28)
- `~/.pi/agent/settings.json` пази `defaultTools: ["read", "bash"]`, така че поставените изображения остават видими за модела. Олекотеният контракт вече важи и за деклариран набор `["read", "bash"]`: контракт за два инструмента, `read` само за файлове с изображения, цялата текстова работа през bash + `blk-*`; скрит `read` се връща към контракта само с bash. Наборите с няколко инструмента и `customPrompt` запазват обикновения промпт.
- `scripts/build-blk.sh`, `blk-toolkit/scripts/blk-toolkit.sh` и `blk-toolkit/scripts/test_blk_toolkit.sh` определят корена на репозиторито от `BASH_SOURCE` вместо да кодират твърдо `/home/anonymous/Projects/pi-plugins`; тестовете на `blk-toolkit` минават от всяка работна директория.
- Тестовете покриват олекотен `["bash"]`, олекотен `["read", "bash"]`, скрит `read`, неолекотен `["bash", "edit"]` и неолекотен `["read"]`.
