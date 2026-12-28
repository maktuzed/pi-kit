# pi-kit

<p align="center">🌐 <b>En 10 langues</b></p>
<p align="center">
<a href="../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

Six extensions et cinq skills pour [Pi](https://github.com/earendil-works/pi) 1.12+ dans un seul paquet.

| Ressource | Type | Rôle |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | extension | Compaction handoff par le moteur de Pi + éviction des `read` obsolètes et élagage des sorties anciennes. |
| [`handoff`](../../../handoff/index.ts) | extension | Commande `/handoff` : crée une nouvelle session préchargée avec un résumé handoff au format compaction-plus. |
| [`prompt`](../../../prompt/index.ts) | extension | Prompt système compact et skill `pi` vers la documentation Pi en direct. |
| [`connect-timeout`](../../../connect-timeout/index.ts) | extension | Délai de connexion TCP de 60 s au lieu de 10 s. |
| [`thinking-levels`](../../../thinking-levels/index.ts) | extension | Affiche uniquement les niveaux de raisonnement réellement pris en charge par le modèle. |
| [`roi`](../../../roi/index.ts) | extension | Télémétrie des événements natifs de Pi : tokens, cache, tours, appels ; JSONL + `npm run roi`. |
| [`rdd`](../../../rdd/SKILL.md) | skill | Développement piloté par le résultat : carte, tâches, scénarios, suivi `todo.py`. |
| [`ponytail`](../../../ponytail/SKILL.md) | skill | Diff minimal et complet sans abstractions superflues. |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | skill, manuel | Écrire des skills Pi : ≥90 % de scripts pour les outils, 0 % pour les recettes. |
| [`blk-toolkit`](../../../blk-toolkit/SKILL.md) | skill, outil | Dispatcher `blk-*` avec validation et codes de sortie ; 26 tests. |
| [`blood`](../../../blood/SKILL.md) | skill, référence | Référence Blood 0.0.25 : langage, paquets, erreurs et pièges, avec références et exemples. |

## Installation

```bash
pi install git:github.com/maktuzed/pi-kit
# dans Pi : /reload
pi update --extensions        # mise à jour
pi config                     # activer uniquement les ressources nécessaires
```

Ne gardez pas de copies locales dans `~/.pi/agent/extensions/` ou `~/.pi/agent/skills/` en parallèle du paquet — Pi chargerait les deux.

## Développement

```bash
npm test                      # tests des extensions
(cd rdd && python3 scripts/todo.py validate && python3 -m unittest discover -s scripts -p 'test_todo.py')
```

Licence — **GPL-3.0-only**. Attributions dans [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md).
