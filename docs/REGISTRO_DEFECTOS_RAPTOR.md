# Registro histórico de defectos — Raptor Engine

Fecha de consolidación: 13 de diciembre de 2026. Base examinada: commit `4ca2b69f210ba537baf0fee4a81c9ae8da319af6`.

Los defectos corregidos se conservan en este registro. «Pendiente de validar» no significa que el defecto siga presente. La auditoría no afirma cubrir cualquier defecto futuro.

## Defectos históricos

| ID | Área | Defecto histórico | Estado conocido |
|---|---|---|---|
| HIST-ARP1-01 | ARP-1 | El manifiesto no conservaba Content-Length de metadatos de commit/árbol. | Corregido en rama histórica; verificar si se reutiliza esa métrica. |
| HIST-ARP2-01 | GitHub | Primera descarga materializaba respuestas completas antes de aplicar límites. | Corregido para blobs mediante lectura por bloques. |
| HIST-ARP2-02 | GitHub | Comparación incorrecta entre Content-Length comprimido y tamaño descomprimido. | Corregido: límite sobre bytes reales del flujo. |
| HIST-ARP2-03 | GitHub | Reintentos podían duplicar proyectos. | Mitigado con clave idempotente y pruebas. |
| HIST-ARP2-04 | GitHub | Importaciones simultáneas podían competir por identidad. | Mitigado con registro de operación; uso previsto individual. |
| HIST-ARP2-05 | GitHub | Registros antiguos podían quedar sin limpiar o producir falsos avisos de interrupción. | Corregido en seguimiento histórico. |
| HIST-H01-01 | Seguridad | Redacción no uniforme en logs y mensajes de versiones/ZIP. | Corregido e integrado históricamente; cobertura de patrones aún limitada. |
| HIST-DB-01 | IndexedDB | Transacción podía cerrar antes de que terminara una función que esperaba trabajo ajeno a IndexedDB. | Corregido; ahora falla explícitamente. |
| HIST-DB-02 | IndexedDB | Apertura bloqueada podía completarse tarde y dejar conexión viva. | Corregido por revisión; prueba física específica pendiente. |
| HIST-VCS-01 | VCS | Restauración podía aceptar versión de otro proyecto y crear punto de seguridad antes de validar destino. | Corregido con validación previa. |
| HIST-ZIP-01 | ZIP | Cabeceras, CRC, flags, tamaños, solapamientos y manifiesto tenían validaciones incompletas. | Corregido con validación estricta. |
| HIST-SW-01 | Service Worker | SW podía consultar cachés ajenas o eliminar cachés de otra aplicación. | Corregido históricamente; mantener pruebas de aislamiento. |
| HIST-SW-02 | Service Worker | Primera visita podía recargar; actualización/recuperación no eran fiables. | Corregido históricamente; apertura offline en frío pendiente de evidencia. |
| HIST-UI-01 | Interfaz | Selectores no se reiniciaban tras error; mismo archivo no disparaba evento. | Corregido históricamente. |
| HIST-UI-02 | ZIP | Descarga se liberaba pronto y nombre de archivo no se saneaba. | Corregido históricamente. |
| HIST-CHAT-01 | Chat | Clasificador confundía modificación con creación. | Corregido en Fase 1. |
| HIST-CHAT-02 | Chat | Resolución ambigua podía abrir archivo incorrecto. | Corregido: exige ruta inequívoca. |
| HIST-CHAT-03 | Chat | Navegación podía responder antes de terminar. | Corregido con await y pruebas. |
| HIST-CHAT-04 | Chat | Guardado podía usar versión base obsoleta. | Corregido con CAS. |
| HIST-SAFYR-01 | UI | Mensajes largos se superponían y ayuda tenía error tipográfico. | Corregido y probado por el usuario en Android el 13/12/2026. |

## Hallazgos confirmados en la auditoría actual

| ID | Prioridad | Archivo | Defecto | Estado en esta rama |
|---|---|---|---|---|
| AUD-LOW-01 | Baja | `vcs.js` | `logs(0)` devolvía todos los registros por `slice(-0)`. | Corregido; cubierto por CI 535/535. |
| AUD-MED-01 | Media | `db.js`, `vcs.js` | Consultar últimos 10/40 logs cargaba todo el almacén. | Corregido con cursor descendente limitado; CI 535/535. |
| AUD-MED-02 | Media | `app.js` | Borrador de chat se excluía de la guarda; autodiagnóstico podía ocupar busy durante el envío. | Corregido y con regresión en CI 535/535; falta validación física de esta interacción en Android. |
| AUD-HIGH-01 | Alta | `github-import.js` | JSON de commit/árbol se parseaba sin límite de lectura. | Corregido con streaming de 5 MiB; CI 535/535. |
| AUD-HIGH-02 | Alta | Pasarela | Cuerpo entrante se leía completo antes del límite. | Corregido con streaming de 32.000 bytes; CI 535/535. |
| AUD-HIGH-03 | Alta | Pasarela | JSON del proveedor se parseaba completo antes de validar tamaño. | Corregido con streaming de 256 KiB; CI 535/535. |
| AUD-HIGH-04 | Alta | `vcs.js` | Copia podía exceder límites de aprendizaje; restauración no comprobaba capacidad global/por proyecto. | Corregido con validación y límites 150 por proyecto/500 globales; CI 535/535. |

## Riesgos no declarados como corregidos

- La redacción de secretos no reconoce todos los formatos posibles (algunos JWT, identificadores AWS sueltos o cadenas de conexión); no es garantía universal.
- VCS repite lecturas de blobs y carga historial completo en algunos recorridos. Optimización pendiente de medición comparable para no debilitar integridad/CAS.
- Navegación Atrás, teclado virtual y scroll requieren validación real en Android; no se reprodujo un defecto nuevo concluyente en esta revisión estática.
- La pasarela externa sigue deshabilitada en la aplicación; los cambios no equivalen a una prueba con proveedor real.
- DOM simulado no sustituye prueba visual/táctil en Android.

## Política de cierre

Un defecto solo se cierra con corrección identificable y prueba de regresión. Los hallazgos históricos nunca se eliminan. Esta auditoría no modifica `main` ni producción.

## Validación de la rama de auditoría

- GitHub Actions run: `49174286486` — éxito.
- Sintaxis JavaScript: superada.
- Pruebas automatizadas: **535/535**, 0 fallidas, 0 omitidas.
- Preparación de salida Cloudflare Pages: superada; no se publicó producción.
- Prueba física Android de los cambios nuevos: pendiente.
