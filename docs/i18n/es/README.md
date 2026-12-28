# pi-kit

<p align="center">🌐 <b>En 10 idiomas</b></p>
<p align="center">
<a href="../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

Seis extensiones y cinco skills para [Pi](https://github.com/earendil-works/pi) 1.12+ en un solo paquete.

| Recurso | Tipo | Para qué sirve |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | extensión | Compacción handoff en el motor de Pi + expulsión de `read` obsoletos y recorte de salidas antiguas. |
| [`handoff`](../../../handoff/index.ts) | extensión | Comando `/handoff`: crea una nueva sesión con un resumen handoff al estilo de compaction-plus. |
| [`prompt`](../../../prompt/index.ts) | extensión | System prompt compacto y skill `pi` apuntando a la documentación viva de Pi. |
| [`connect-timeout`](../../../connect-timeout/index.ts) | extensión | Timeout de conexión TCP de 60 s en vez de 10 s. |
| [`thinking-levels`](../../../thinking-levels/index.ts) | extensión | Muestra solo los niveles de razonamiento que el modelo admite realmente. |
| [`roi`](../../../roi/index.ts) | extensión | Telemetría de eventos nativos de Pi: tokens, caché, turnos, llamadas; JSONL + `npm run roi`. |
| [`rdd`](../../../rdd/SKILL.md) | skill | Desarrollo guiado por resultados: tarjeta, tareas, escenarios, tracker `todo.py`. |
| [`ponytail`](../../../ponytail/SKILL.md) | skill | Diff mínimo y completo sin abstracciones innecesarias. |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | skill, manual | Cómo escribir skills de Pi: ≥90 % scripts para herramientas, 0 % para recetas. |
| [`blk-toolkit`](../../../blk-toolkit/SKILL.md) | skill, herramienta | Despachador de `blk-*` con validación y códigos de salida; 26 pruebas. |
| [`blood`](../../../blood/SKILL.md) | skill, referencia | Referencia de lenguaje, paquetes, errores y trampas de Blood 0.0.25 con referencias y ejemplos. |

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
