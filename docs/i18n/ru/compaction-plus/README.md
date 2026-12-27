# compaction-plus

<p align="center">🌐 <b>На 10 языках</b></p>
<p align="center">
<a href="../../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

Handoff-компакция и гигиена живого контекста в одном расширении. Настроек нет; тесты — `npm test` из корня репозитория.

## 1. Handoff — `session_before_compact`

Вызывает публичный `compact()` из Pi с нашим шаблоном из 8 секций:

`Goal` → `Constraints & Preferences` → `Progress` → `Failed Attempts` → `Verified State` → `Key Decisions` → `Critical Context` → `Next Steps`.

Шаблон требует переносить сигнатуры и короткие критичные фрагменты кода (до 10 строк, без полных листингов), точные ошибки провалившихся попыток и реальные результаты проверок — чтобы преемник не повторял ошибки и не перечитывал файлы вслепую.

- **Вход суммаризатора:** сообщения не фильтруются по содержимому; Pi сам режет каждый вывод инструмента до 2000 символов. Плагин лишь заменяет не-объектные `toolCall.arguments` на `{}` (иначе `Object.entries` в Pi упадёт).
- **Параметры вызова:** `thinkingLevel: "low"`, таймаут 300 с, политика ретраев из `settings.retry`, один повтор только при ошибке `generation hit the token cap`. Размышления на `"max"` сессии не используются — они съедали лимит токенов.
- **Результат:** префикс передачи дел перед текстом сводки и `details.method: "handoff"` (плюс штатные `readFiles` / `modifiedFiles`).
- **Fallback:** любая неудача тихо отдаёт компакцию стандартному Pi (для ручной `/compact` — warning в UI). Отмены нет.

## 2. Гигиена контекста — `turn_end`

Работает только на ходах с `outcome === "completed"`. Цели уже заменённые в логе и во входящих черновиках `event.entries` не трогаются; одна цель получает максимум один драфт за ход.

### Вытеснение устаревших `read`

Старый результат `read` заменяется короткой пометкой с конкретной причиной, если:
- файл позже успешно изменили `edit` или `write` (`modified`, включая вложенные вызовы в `nestedCalls`);
- его перечитали позже с диапазоном, покрывающим старый (`reread`; частичный `read` полный не вытесняет);
- файл на диске изменился позже чтения по `mtime` или удалён (`modifiedOnDisk` — проверка только для оставшихся активными чтений).

Пути приводятся к каноническому `realpath` от `cwd` (относительные пути, `~`, симлинки). Диапазоны учитывают усечение вывода Pi.

### Обрезка старых выводов команд

- `read` сюда **не попадают** — ими управляет только вытеснение выше. Окно защиты — **~40 000** токенов выводов с конца лога.
- Старые выводы ≥ **50** токенов заменяются на пометку `[Output truncated - N tokens; command: "..."]` и **последние ~800 символов** текста. Для `bash` в хвосте остаются итоги тестов, строка `Command exited with code N` и путь `Full output: <файл>` (его Pi добавляет при большом выводе).
- Порядок правок — по **чистой экономии токенов** (`исходник − замена`), замены без экономии пропускаются. Пакет коммитится при суммарной чистой экономии ≥ **20 000** токенов и не больше **120** правок за ход.
- Защищены вызовы `skill`, пути `SKILL.md` / `skills/*` (включая вложенные вызовы), тексты со `<skill ...>` и уже заменённые пометки.

## Состояние и безопасность

История правок выводится из лога сессии на каждом ходе (stateless). В памяти одна Map `capturedInputs` (FIFO, максимум 2048 записей) с эффективным `input` вызовов `read`/`edit`/`write`/`skill`/`bash` — на случай, когда Pi опускает крупные аргументы в `nestedCalls` или хук `tool_call` меняет `input` до выполнения. После `/reload` Map пуста и снова наполняется по мере вызовов инструментов.

Никогда не возвращает `cancel: true`, не вызывает `ctx.abort()` и не пишет служебных маркеров; внутренние ошибки перехватываются и не мешают ходу.
