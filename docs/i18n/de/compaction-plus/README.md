# compaction-plus

<p align="center">🌐 <b>In 10 Sprachen</b></p>
<p align="center">
<a href="../../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

Handoff-Kompaktion und Live-Kontext-Hygiene in einer Erweiterung. Keine Einstellungen; Tests via `npm test` im Repo-Root.

## 1. Handoff — `session_before_compact`

Ruft Pis öffentliches `compact()` mit unserem 8-Sektionen-Template auf:

`Goal` -> `Constraints & Preferences` -> `Progress` -> `Failed Attempts` -> `Verified State` -> `Key Decisions` -> `Critical Context` -> `Next Steps`.

Das Template bewahrt exakte Signaturen und kurze kritische Codefragmente (bis 10 Zeilen, keine vollständigen Listings), exakte Fehler gescheiterter Versuche und echte Prüfergebnisse — damit der Nachfolger weder Fehler wiederholt noch Dateien blind erneut liest.

- **Summarizer-Eingabe:** Nachrichten werden nicht nach Inhalt gefiltert; Pi kürzt jede Tool-Ausgabe auf 2000 Zeichen. Das Plugin normalisiert nur nicht-objektive `toolCall.arguments` zu `{}` (sonst wirft `Object.entries` in Pi).
- **Aufrufparameter:** `thinkingLevel: "low"`, 300 s Timeout, Retry-Richtlinie aus `settings.retry`, ein Retry nur bei `generation hit the token cap`. Das `max`-Reasoning der Sitzung wird nicht genutzt — es fraß das Token-Budget.
- **Ergebnis:** Übergabe-Präamble vor dem Summary und `details.method: "handoff"` (plus native `readFiles` / `modifiedFiles`).
- **Fallback:** jeder Fehler übergibt die Kompaktion still an Standard-Pi (UI-Warnung bei manuellem `/compact`). Nie Abbruch.

## 2. Kontext-Hygiene — `turn_end`

Läuft nur bei `outcome === "completed"`. Bereits im Log oder in eingehenden `event.entries`-Entwürfen ersetzte Ziele bleiben unberührt; ein Ziel erhält höchstens einen Entwurf pro Turn.

### Entfernung veralteter `read`

Ein altes `read`-Ergebnis wird durch einen kurzen Hinweis mit konkretem Grund ersetzt, wenn:
- die Datei später durch erfolgreiches `edit` oder `write` geändert wurde (`modified`, einschließlich verschachtelter Aufrufe in `nestedCalls`);
- sie später mit einem Bereich erneut gelesen wurde, der den alten abdeckt (`reread`; teilweises `read` entfernt niemals ein vollständiges);
- die Datei auf der Platte per `mtime` geändert oder gelöscht wurde (`modifiedOnDisk` — nur für noch aktive Reads geprüft).

Pfade werden via `realpath` ab `cwd` kanonisiert (relative Pfade, `~`, Symlinks). Bereiche berücksichtigen Pis Ausgabekürzung.

### Beschneidung alter Befehlsausgaben

- `read` ist **ausgeschlossen** — ausschließlich die obige Entfernung verwaltet es. Schutzfenster: ~40.000 Tokens Ausgaben vom Ende des Logs.
- Alte Ausgaben >= **50** Tokens werden durch `[Output truncated - N tokens; command: "..."]` plus die **letzten ~800 Zeichen** ersetzt. Bei `bash` bleiben Testzusammenfassungen, `Command exited with code N` und `Full output: <Datei>` (von Pi bei großer Ausgabe) im Schwanz.
- Sortierung nach **Netto-Token-Ersparnis** (`Original − Ersatz`); Ersetzungen ohne Ersparnis werden übersprungen. Batch ab >= **20.000** netto gesparten Tokens und maximal **120** Edits pro Turn.
- Geschützt: `skill`-Aufrufe, `SKILL.md` / `skills/*`-Pfade (inkl. verschachtelt), Text mit `<skill ...>` und bereits ersetzte Hinweise.

## Zustand und Sicherheit

Die Edit-Historie wird pro Turn aus dem Session-Log abgeleitet (stateless). Eine einzige In-Memory-Map `capturedInputs` (FIFO, max. 2048) hält das effektive `input` für `read`/`edit`/`write`/`skill`/`bash` — falls Pi große verschachtelte Argumente weglässt oder ein `tool_call`-Hook `input` verändert. Nach `/reload` leer und füllt sich beim Tool-Aufruf wieder.

Gibt nie `cancel: true` zurück, ruft nie `ctx.abort()` auf, schreibt keine Sackgassen-Marker; interne Fehler werden gefangen und blockieren den Turn nicht.
