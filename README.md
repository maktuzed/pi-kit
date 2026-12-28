# pi-kit

<p align="center">🌐 <b>In 10 languages</b></p>
<p align="center">
<a href="docs/i18n/en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="en"/></a> <a href="docs/i18n/zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="zh-CN"/></a> <a href="docs/i18n/es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="es"/></a> <a href="docs/i18n/ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="ja"/></a> <a href="docs/i18n/pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="pt-BR"/></a> <a href="docs/i18n/de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="de"/></a> <a href="docs/i18n/fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="fr"/></a> <a href="docs/i18n/ko/README.md"><img src="https://flagcdn.com/w80/ko.png" width="42" alt="ko" title="ko"/></a> <a href="docs/i18n/ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="ru"/></a> <a href="docs/i18n/tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="tr"/></a>
</p>

Личный пакет для [Pi](https://github.com/earendil-works/pi) 1.12+: 6 расширений и 5 скиллов.

## Направление

Мы переходим к минимальному harness: **один инструмент `bash` + собственные компактные CLI/MCP-утилиты и скриптовые скиллы на языке [Blood](https://github.com/anomalyco/blood)**. Вместо того чтобы учить модель работать с десятком встроенных инструментов и длинным промптом, мы даём ей проверенные утилиты с простым текстовым контрактом (stdin/stdout, exit-коды) и короткий промпт.

Подробнее: [`TZ.md`](TZ.md) (цели и требования), [`AGENTS.md`](AGENTS.md) (правила работы в репозитории), [`DIRECTION.md`](DIRECTION.md) (измерения ROI).

## Ресурсы

| Ресурс | Тип | Зачем |
|---|---|---|
| [`compaction-plus`](compaction-plus/README.md) | расширение | Handoff-компакция на движке Pi + вытеснение устаревших `read` и обрезка старых логов команд. |
| [`handoff`](handoff/index.ts) | расширение | Команда `/handoff`: создаёт новую сессию с handoff-сводкой в формате compaction-plus. |
| [`prompt`](prompt/index.ts) | расширение | Компактный системный промпт и скилл `pi` с путями к живой документации Pi. |
| [`connect-timeout`](connect-timeout/index.ts) | расширение | Таймаут TCP-подключения 60 с вместо 10 с. |
| [`thinking-levels`](thinking-levels/index.ts) | расширение | Показывает в меню только те уровни рассуждения, которые реально поддерживает модель. |
| [`roi`](roi/index.ts) | расширение | Телеметрия сессии из нативных событий Pi: токены, кэш, ходы, вызовы инструментов, повторы чтений с учётом диапазонов и сэкономленные `context_edit` токены; JSONL + `npm run roi`. |
| [`rdd`](rdd/SKILL.md) | скилл | Result-Driven Development: карта результата, задачи, сценарии, трекер `todo.py`. |
| [`ponytail`](ponytail/SKILL.md) | скилл | Минимальный полный diff без лишних абстракций. |
| [`write-a-skill`](write-a-skill/SKILL.md) | скилл, ручной | Как писать скиллы Pi: ≥90% скриптов для инструментов, 0% для рецептов. |
| [`blk-toolkit`](blk-toolkit/SKILL.md) | скилл, инструмент | Диспетчер `blk-*` с проверкой аргументов и exit-кодами; 26 тестов. |
| [`blood`](blood/SKILL.md) | скилл, справочник | Язык Blood 0.0.25, пакеты, ошибки и ловушки; `references/` и `examples/`. |

## Установка

```bash
pi install git:github.com/maktuzed/pi-kit
# в Pi: /reload
pi update --extensions        # обновление
pi config                     # включить только нужные ресурсы
```

Не держите локальные копии этих модулей в `~/.pi/agent/extensions/` или `~/.pi/agent/skills/` одновременно с пакетом — Pi загрузит их дважды.

## Разработка

```bash
npm test                      # тесты расширений
npm run roi                   # сводка телеметрии по сессиям
(cd rdd && python3 scripts/todo.py validate && python3 -m unittest discover -s scripts -p 'test_todo.py')
python3 scripts/check-i18n.py # проверка ссылок переводов
```

Для новых утилит и MCP-серверов: **язык Blood**, `blood test` в inner loop, `blood check` + `blood lint` перед финалом.

Лицензия — **GPL-3.0-only**. Заимствования и атрибуция — в [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
