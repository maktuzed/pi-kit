# compaction-plus

<p align="center">🌐 <b>En 10 idiomas</b></p>
<p align="center">
<a href="../../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

Compacción handoff e higiene de contexto vivo en una extensión. Sin ajustes; pruebas con `npm test` desde la raíz.

## 1. Handoff — `session_before_compact`

Llama al `compact()` público de Pi con nuestra plantilla de 8 secciones:

`Goal` -> `Constraints & Preferences` -> `Progress` -> `Failed Attempts` -> `Verified State` -> `Key Decisions` -> `Critical Context` -> `Next Steps`.

La plantilla conserva firmas exactas y fragmentos críticos cortos (hasta 10 líneas, sin listados completos), errores exactos de intentos fallidos y resultados reales de verificación — para que el sucesor no repita errores ni relea archivos a ciegas.

- **Entrada del resumidor:** los mensajes no se filtran por contenido; Pi recorta cada salida a 2000 caracteres. El plugin solo normaliza `toolCall.arguments` no objeto a `{}` (si no, `Object.entries` de Pi falla).
- **Parámetros:** `thinkingLevel: "low"`, timeout de 300 s, política de reintentos de `settings.retry`, un reintento solo en `generation hit the token cap`. No se usa el razonamiento `max` de la sesión: agotaba el presupuesto de tokens.
- **Resultado:** encabezado de traspaso antes del resumen y `details.method: "handoff"` (más `readFiles` / `modifiedFiles` nativos).
- **Fallback:** cualquier fallo delega silenciosamente la compacción a Pi estándar (aviso en UI para `/compact` manual). Nunca cancela.

## 2. Higiene de contexto — `turn_end`

Solo corre con `outcome === "completed"`. No toca destinos ya editados en el log ni en borradores entrantes `event.entries`; un destino recibe como máximo un borrador por turno.

### Expulsión de `read` obsoletos

Un resultado `read` antiguo se sustituye por un aviso corto con motivo concreto cuando:
- el archivo fue modificado después por un `edit` o `write` exitoso (`modified`, incluidas llamadas anidadas en `nestedCalls`);
- se releó después con un rango que cubre el anterior (`reread`; una lectura parcial nunca expulsa a una completa);
- el archivo cambió en disco según `mtime` o se eliminó (`modifiedOnDisk` — solo para lecturas aún activas).

Las rutas se canonicalizan con `realpath` desde `cwd` (rutas relativas, `~`, symlinks). Los rangos tienen en cuenta el truncado de Pi.

### Poda de salidas antiguas de comandos

- Los `read` **quedan excluidos**: solo los gestiona la expulsión anterior. Ventana de protección: ~40 000 tokens de salidas desde el final del log.
- Salidas antiguas >= **50** tokens se sustituyen por `[Output truncated - N tokens; command: "..."]` más los **últimos ~800 caracteres**. Para `bash`, la cola conserva resúmenes de tests, `Command exited with code N` y `Full output: <archivo>` (añadido por Pi).
- Se ordena por **ahorro neto de tokens** (`original − reemplazo`); se omiten reemplazos sin ahorro. El lote se aplica con ahorro neto >= **20 000** tokens y máximo **120** ediciones por turno.
- Protegidos: llamadas `skill`, rutas `SKILL.md` / `skills/*` (incluidas anidadas), texto con `<skill ...>` y avisos ya reemplazados.

## Estado y seguridad

El historial de ediciones se deriva del log de sesión en cada turno (sin estado). Una única Map en memoria `capturedInputs` (FIFO, máx. 2048) guarda el `input` efectivo de `read`/`edit`/`write`/`skill`/`bash` — por si Pi omite argumentos anidados grandes o un hook `tool_call` muta `input`. Tras `/reload` queda vacía y se rellena al llamar herramientas.

Nunca devuelve `cancel: true`, nunca llama a `ctx.abort()`, nunca escribe marcadores de callejón sin salida; los errores internos se capturan y no bloquean el turno.
