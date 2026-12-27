# compaction-plus

<p align="center">🌐 <b>En 10 langues</b></p>
<p align="center">
<a href="../../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

Compaction handoff et hygiène du contexte vivant dans une extension. Aucun réglage ; tests avec `npm test` à la racine.

## 1. Handoff — `session_before_compact`

Appelle le `compact()` public de Pi avec notre modèle à 8 sections :

`Goal` -> `Constraints & Preferences` -> `Progress` -> `Failed Attempts` -> `Verified State` -> `Key Decisions` -> `Critical Context` -> `Next Steps`.

Le modèle conserve les signatures exactes et de courts fragments critiques (jusqu'à 10 lignes, pas de listages complets), les erreurs exactes des tentatives échouées et les résultats réels de vérification — pour que le successeur ne répète pas les erreurs ni ne relise aveuglément les fichiers.

- **Entrée du résumateur :** les messages ne sont pas filtrés par contenu ; Pi tronque chaque sortie d'outil à 2000 caractères. Le plugin normalise uniquement les `toolCall.arguments` non-objets en `{}` (sinon `Object.entries` de Pi lève une erreur).
- **Paramètres :** `thinkingLevel: "low"`, délai de 300 s, politique de reprise de `settings.retry`, un seul essai sur `generation hit the token cap`. Le raisonnement `max` de la session n'est pas utilisé — il épuisait le budget de tokens.
- **Résultat :** préambule de transmission avant le résumé et `details.method: "handoff"` (plus `readFiles` / `modifiedFiles` natifs).
- **Repli :** tout échec confie silencieusement la compaction à Pi standard (avertissement UI pour `/compact` manuel). N'annule jamais.

## 2. Hygiène du contexte — `turn_end`

S'exécute uniquement sur `outcome === "completed"`. Les cibles déjà remplacées dans le journal ou dans les brouillons `event.entries` entrants ne sont pas touchées ; une cible reçoit au plus un brouillon par tour.

### Éviction des `read` obsolètes

Un ancien résultat `read` est remplacé par une courte notice motivée lorsque :
- le fichier a été modifié ensuite par un `edit` ou `write` réussi (`modified`, y compris les appels imbriqués dans `nestedCalls`) ;
- il a été relu ensuite avec une plage couvrant l'ancienne (`reread` ; une lecture partielle n'évince jamais une lecture complète) ;
- le fichier a changé sur disque selon `mtime` ou a été supprimé (`modifiedOnDisk` — vérifié uniquement pour les lectures encore actives).

Les chemins sont canoniques via `realpath` depuis `cwd` (relatifs, `~`, liens symboliques). Les plages tiennent compte de la troncature de Pi.

### Élagage des anciennes sorties de commandes

- Les `read` sont **exclus** — gérés uniquement par l'éviction ci-dessus. Fenêtre de protection : ~40 000 tokens de sorties depuis la fin du journal.
- Les anciennes sorties >= **50** tokens sont remplacées par `[Output truncated - N tokens; command: "..."]` plus les **~800 derniers caractères**. Pour `bash`, la queue conserve les résumés de tests, `Command exited with code N` et `Full output: <fichier>` (ajouté par Pi).
- Tri par **économie nette de tokens** (`source − remplacement`) ; les remplacements sans économie sont ignorés. Lot appliqué à partir de **20 000** tokens netts économisés et au maximum **120** éditions par tour.
- Protégés : appels `skill`, chemins `SKILL.md` / `skills/*` (y compris imbriqués), texte contenant `<skill ...>` et notices déjà remplacées.

## État et sécurité

L'historique d'éditions est dérivé du journal de session à chaque tour (stateless). Une seule Map en mémoire `capturedInputs` (FIFO, max. 2048) conserve l'`input` effectif de `read`/`edit`/`write`/`skill`/`bash` — au cas où Pi omet de grands arguments imbriqués ou un hook `tool_call` modifie `input`. Après `/reload`, elle est vide et se remplit à mesure des appels d'outils.

Ne retourne jamais `cancel: true`, n'appelle jamais `ctx.abort()`, n'écrit aucun marqueur sans issue ; les erreurs internes sont capturées et ne bloquent pas le tour.
