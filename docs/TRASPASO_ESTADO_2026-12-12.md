# Raptor Engine — estado de traspaso (Fase 0 completada)

Rama aislada: `work/raptor-chat-principal-2026-12-12` (creada desde `cc29d955e11947e80d8f82dd69d086be4d250fb0`).
`main` no se ha tocado: `e8348998bd54f8ad5435d70110ee390544029c04` (verificado al clonar). Sin push, sin PR, sin despliegue.

## Verificado (ejecutado en esta sesión)
- Base exacta `cc29d95` recuperada con git clone + checkout.
- `git apply --check` del parche: sin conflictos. `git am` aplicó los 2 commits (311caf0 Forja, 856d63b chat).
- Archivos extraídos de `claude_original/` idénticos (cmp) a los del repo tras aplicar el parche (9 de 9).
- `npm install` (no hay package-lock.json), `npm run check`: 67 archivos OK. `npm test`: 464 pasan, 0 fallan.
- `npm run pages:build`: 34 recursos, sin publicar.
- Reproducido: `classify("Quiero cambiar el juego de carreras")` y `("Quiero modificar el programa de inventario")` y `("necesito editar el programa de gestion")` -> `create` (debería ser `change`).
- Reproducido: `classify("lee src/mi archivo.js")` -> ruta `archivo.js` (pierde `src/mi `): lectura de archivo equivocado/silenciosa.
- Confirmado en código: `chat-engine.js` líneas 168-169 llaman `need('openClassic')(...)` sin `await`; `app.js:563` `openClassic('changes')` navega al panel antiguo (`openProject` + `RaptorWorkspace.activate('changes')`) y `goHome()` para proyectos. La revisión de cambios vive en la UI antigua.
- Confirmado: `listFiles` (app.js:537) lee con `V.read(head.id)` TODOS los blobs de la versión.
- Confirmado: `externalReady` viene de `raptorAI.externalReady===true`; el chat no finge proveedor.

## No comprobado
- Android real (teclado, atrás, scroll). Preview aislada. Estado actual de PRs #41-#44. Tests de la base sin parche (número de pruebas comparativo).
- Sin lockfile: instalación no reproducible bit a bit (CI usa `npm install`).

## Riesgos principales
1. Clasificador de intenciones: cambios -> `create`; rutas con espacios mal reconocidas.
2. Cambios seguros solo en la UI antigua: contradice la decisión (chat como interfaz principal).
3. `openClassic` sin `await` + navegación fuera del chat.
4. `listFiles`/`readFile` leen toda la versión: riesgo de memoria en Galaxy A05 (4 GB) con proyectos grandes.
5. Parche toca `deploy-pages.yml` y `sw.js` (caché r23): un merge a `main` publicaría. No fusionar; revalidar SW/cache en cada cambio de recursos.

## Siguiente paso exacto
Fase 1, paso 1: añadir regresiones de `classify` (cambiar/modificar/editar + juego/programa/inventario; rutas con espacios), corregirlas y volver a ejecutar check/test/pages:build. Después integrar Cambios seguros en el chat (reutilizar `preparePatch` y `commitApprovedPatch`).
Paleta: NO elegida. Pendiente Fase 2 (tres direcciones sobre la misma pantalla). Tokens actuales en `raptor.css` líneas 6-12.
