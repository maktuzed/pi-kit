# pi-kit

🌐 **Languages:** 🇬🇧 [English](../en/README.md) · 🇨🇳 [简体中文](../zh-CN/README.md) · 🇪🇸 [Español](../es/README.md) · 🇯🇵 [日本語](../ja/README.md) · 🇧🇷 [Português (BR)](../pt-BR/README.md) · 🇩🇪 [Deutsch](../../../README.md) · 🇫🇷 [Français](../fr/README.md) · 🇰🇷 [한국어](../ko/README.md) · 🇷🇺 [Русский](../ru/README.md) · 🇹🇷 [Türkçe](../tr/README.md)

Vier Erweiterungen und drei Skills für [Pi](https://github.com/earendil-works/pi) 1.12+ in einem Paket.

| Ressource | Typ | Zweck |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | Erweiterung | Handoff-Kompaktion mit Pis Engine + Entfernung veralteter `read`-Ergebnisse und Kürzung alter Befehlsausgaben. |
| [`prompt`](../../../prompt/index.ts) | Erweiterung | Kompakter System-Prompt und `pi`-Skill mit Pfaden zur aktuellen Pi-Dokumentation. |
| [`connect-timeout`](../../../connect-timeout/index.ts) | Erweiterung | TCP-Verbindungstimeout 60 s statt 10 s. |
| [`thinking-levels`](../../../thinking-levels/index.ts) | Erweiterung | Zeigt nur die Reasoning-Level, die das gewählte Modell wirklich unterstützt. |
| [`rdd`](../../../rdd/SKILL.md) | Skill | Result-Driven Development: Ergebniskarte, Aufgaben, Szenarien, `todo.py`-Tracker. |
| [`ponytail`](../../../ponytail/SKILL.md) | Skill | Minimaler, vollständiger Diff ohne unnötige Abstraktionen. |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | Skill, manuell | Pi-Skills schreiben: ≥90 % Skripte für Werkzeuge, 0 % für Rezepte. |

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
