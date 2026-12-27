# pi-kit

🌐 **Languages:** 🇬🇧 [English](../en/README.md) · 🇨🇳 [简体中文](../zh-CN/README.md) · 🇪🇸 [Español](../es/README.md) · 🇯🇵 [日本語](../ja/README.md) · 🇧🇷 [Português (BR)](../pt-BR/README.md) · 🇩🇪 [Deutsch](../de/README.md) · 🇫🇷 [Français](../../../README.md) · 🇰🇷 [한국어](../ko/README.md) · 🇷🇺 [Русский](../ru/README.md) · 🇹🇷 [Türkçe](../tr/README.md)

Quatre extensions et trois skills pour [Pi](https://github.com/earendil-works/pi) 1.12+ dans un seul paquet.

| Ressource | Type | Rôle |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | extension | Compaction handoff par le moteur de Pi + éviction des `read` obsolètes et élagage des sorties anciennes. |
| [`prompt`](../../../prompt/index.ts) | extension | Prompt système compact et skill `pi` vers la documentation Pi en direct. |
| [`connect-timeout`](../../../connect-timeout/index.ts) | extension | Délai de connexion TCP de 60 s au lieu de 10 s. |
| [`thinking-levels`](../../../thinking-levels/index.ts) | extension | Affiche uniquement les niveaux de raisonnement réellement pris en charge par le modèle. |
| [`rdd`](../../../rdd/SKILL.md) | skill | Développement piloté par le résultat : carte, tâches, scénarios, suivi `todo.py`. |
| [`ponytail`](../../../ponytail/SKILL.md) | skill | Diff minimal et complet sans abstractions superflues. |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | skill, manuel | Écrire des skills Pi : ≥90 % de scripts pour les outils, 0 % pour les recettes. |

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
