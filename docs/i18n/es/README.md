# pi-kit

🌐 **Languages:** 🇬🇧 [English](../en/README.md) · 🇨🇳 [简体中文](../zh-CN/README.md) · 🇪🇸 [Español](../../../README.md) · 🇯🇵 [日本語](../ja/README.md) · 🇧🇷 [Português (BR)](../pt-BR/README.md) · 🇩🇪 [Deutsch](../de/README.md) · 🇫🇷 [Français](../fr/README.md) · 🇰🇷 [한국어](../ko/README.md) · 🇷🇺 [Русский](../ru/README.md) · 🇹🇷 [Türkçe](../tr/README.md)

Cuatro extensiones y tres skills para [Pi](https://github.com/earendil-works/pi) 1.12+ en un solo paquete.

| Recurso | Tipo | Para qué sirve |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | extensión | Compacción handoff en el motor de Pi + expulsión de `read` obsoletos y recorte de salidas antiguas. |
| [`prompt`](../../../prompt/index.ts) | extensión | System prompt compacto y skill `pi` apuntando a la documentación viva de Pi. |
| [`connect-timeout`](../../../connect-timeout/index.ts) | extensión | Timeout de conexión TCP de 60 s en vez de 10 s. |
| [`thinking-levels`](../../../thinking-levels/index.ts) | extensión | Muestra solo los niveles de razonamiento que el modelo admite realmente. |
| [`rdd`](../../../rdd/SKILL.md) | skill | Desarrollo guiado por resultados: tarjeta, tareas, escenarios, tracker `todo.py`. |
| [`ponytail`](../../../ponytail/SKILL.md) | skill | Diff mínimo y completo sin abstracciones innecesarias. |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | skill, manual | Cómo escribir skills de Pi: ≥90 % scripts para herramientas, 0 % para recetas. |

## Instalación

```bash
pi install git:github.com/maktuzed/pi-kit
# en Pi: /reload
pi update --extensions        # actualizar
pi config                     # activar solo los recursos necesarios
```

No mantengas copias locales en `~/.pi/agent/extensions/` o `~/.pi/agent/skills/` junto al paquete: Pi las cargaría dos veces.

## Desarrollo

```bash
npm test                      # pruebas de extensiones
(cd rdd && python3 scripts/todo.py validate && python3 -m unittest discover -s scripts -p 'test_todo.py')
```

Licencia — **GPL-3.0-only**. Atribuciones en [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md).
