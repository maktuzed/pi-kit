# pi-kit

<p align="center">🌐 <b>На 10 языках</b></p>
<p align="center">
<a href="../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

Шесть расширений и пять скиллов для [Pi](https://github.com/earendil-works/pi) 1.12+ в одном пакете.

| Ресурс | Тип | Зачем |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | расширение | Handoff-компакция на движке Pi + вытеснение устаревших `read` и обрезка старых логов команд. |
| [`handoff`](../../../handoff/index.ts) | расширение | Команда `/handoff`: создаёт новую сессию с handoff-сводкой в формате compaction-plus. |
| [`prompt`](../../../prompt/index.ts) | расширение | Компактный системный промпт и скилл `pi` с путями к живой документации Pi. |
| [`connect-timeout`](../../../connect-timeout/index.ts) | расширение | Таймаут TCP-подключения 60 с вместо 10 с. |
| [`thinking-levels`](../../../thinking-levels/index.ts) | расширение | Показывает в меню только те уровни рассуждения, которые реально поддерживает модель. |
| [`roi`](../../../roi/index.ts) | расширение | Телеметрия из нативных событий Pi: токены, кэш, ходы, вызовы инструментов; JSONL + `npm run roi`. |
| [`rdd`](../../../rdd/SKILL.md) | скилл | Result-Driven Development: карта результата, задачи, сценарии, трекер `todo.py`. |
| [`ponytail`](../../../ponytail/SKILL.md) | скилл | Минимальный полный diff без лишних абстракций. |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | скилл, ручной | Как писать скиллы Pi: ≥90% скриптов для инструментов, 0% для рецептов. |
| [`blk-toolkit`](../../../blk-toolkit/SKILL.md) | скилл, инструмент | Диспетчер `blk-*` с проверкой аргументов и exit-кодами; 26 тестов. |
| [`blood`](../../../blood/SKILL.md) | скилл, справочник | Справочник по языку, пакетам, ошибкам и ловушкам Blood 0.0.25 с `references/` и `examples/`. |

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
(cd rdd && python3 scripts/todo.py validate && python3 -m unittest discover -s scripts -p 'test_todo.py')
```

Лицензия — **GPL-3.0-only**. Заимствования и атрибуция — в [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md).
