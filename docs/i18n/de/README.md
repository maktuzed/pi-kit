# pi-kit

<p align="center">🌐 <b>In 10 Sprachen</b></p>
<p align="center">
<a href="../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

Sechs Erweiterungen und fünf Skills für [Pi](https://github.com/earendil-works/pi) 1.12+ in einem Paket.

| Ressource | Typ | Zweck |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | Erweiterung | Handoff-Kompaktion mit Pis Engine + Entfernung veralteter `read`-Ergebnisse und Kürzung alter Befehlsausgaben. |
| [`handoff`](../../../handoff/index.ts) | Erweiterung | Befehl `/handoff`: erstellt eine neue Sitzung mit einer Handoff-Zusammenfassung im compaction-plus-Format. |
| [`prompt`](../../../prompt/index.ts) | Erweiterung | Kompakter System-Prompt und `pi`-Skill mit Pfaden zur aktuellen Pi-Dokumentation. |
| [`connect-timeout`](../../../connect-timeout/index.ts) | Erweiterung | TCP-Verbindungstimeout 60 s statt 10 s. |
| [`thinking-levels`](../../../thinking-levels/index.ts) | Erweiterung | Zeigt nur die Reasoning-Level, die das gewählte Modell wirklich unterstützt. |
| [`roi`](../../../roi/index.ts) | Erweiterung | Telemetrie aus Pis nativen Ereignissen: Tokens, Cache, Turns, Tool-Calls; JSONL + `npm run roi`. |
| [`rdd`](../../../rdd/SKILL.md) | Skill | Result-Driven Development: Ergebniskarte, Aufgaben, Szenarien, `todo.py`-Tracker. |
| [`ponytail`](../../../ponytail/SKILL.md) | Skill | Minimaler, vollständiger Diff ohne unnötige Abstraktionen. |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | Skill, manuell | Pi-Skills schreiben: ≥90 % Skripte für Werkzeuge, 0 % für Rezepte. |
| [`blk-toolkit`](../../../blk-toolkit/SKILL.md) | Skill, Werkzeug | Dispatcher für `blk-*` mit Argumentprüfung und Exit-Codes; 26 Tests. |
| [`blood`](../../../blood/SKILL.md) | Skill, Referenz | Blood-0.0.25-Referenz zu Sprache, Paketen, Fehlern und Fallstricken mit Referenzen und Beispielen. |

## Installation

```bash
pi install git:github.com/maktuzed/pi-kit
# in Pi: /reload
pi update --extensions        # aktualisieren
pi config                     # nur benötigte Ressourcen aktivieren
```

Keine lokalen Kopien in `~/.pi/agent/extensions/` oder `~/.pi/agent/skills/` parallel zum Paket halten — Pi lädt beide.

## Entwicklung

```bash
npm test                      # Erweiterungstests
(cd rdd && python3 scripts/todo.py validate && python3 -m unittest discover -s scripts -p 'test_todo.py')
```

Lizenz — **GPL-3.0-only**. Quellenangaben in [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md).
