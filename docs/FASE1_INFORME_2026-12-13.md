# Fase 1 — chat como interfaz principal (informe de implementación)

Rama: `work/raptor-chat-principal-2026-12-12`. Sin push, PR, merge ni despliegue. Paleta NO tocada.

## Cambios
1. `chat-engine.js` — clasificador: «quiero/necesito/dame» ya no deciden por sí solos «crear»; manda el verbo que sigue (`CHANGE_REQUEST`). Órdenes con verbo fuerte (crea, genera, hazme…) siguen siendo creación. «cambiar de proyecto» es navegación.
2. `chat-engine.js` — `resolveFileRequest`: el archivo se resuelve contra las rutas REALES de la versión. Si el nombre es dudoso (varios candidatos, o palabras pegadas que podrían formar parte del nombre) NO se abre nada y se ofrecen candidatos como botones.
3. `chat-engine.js` / `app.js` — `openClassic` se espera con `await`; ya solo admite «projects». Se eliminó la acción `open-changes`.
4. `change-flow.js` (nuevo) — flujo de Cambios seguros dentro del chat, contraparte de `forge-flow.js`. Usa `preparePatch` y `commitApprovedPatch` sin reimplementarlos. Comprueba base vigente antes de guardar; informa por separado guardado verificado / no verificado / reanálisis fallido; no reintenta.
5. `chat-ui.js` / `raptor.css` — formulario de cambio y vista de diferencia (+/−) en el espacio de trabajo del chat. Solo se añadieron reglas CSS mínimas con los tokens existentes.
6. `vcs.js` — `readPaths` (lista rutas sin leer blobs) y `readOne` (lee y verifica UN blob); `read` mantiene su comportamiento y comparte validación con ellas.
7. `sw.js`, `scripts/build-pages.mjs`, `deploy-pages.yml` — se añade `change-flow.js` a caché, build y lista de disparadores; revisión de caché incrementada.

## Límites conocidos
- Preparar un cambio lee la versión completa (necesario para `preparePatch`/`commitApprovedPatch`).
- «Mis proyectos» sigue abriendo la pantalla de proyectos existente; no es revisión ni aprobación de cambios.
- El motor sigue siendo determinista: el usuario indica el fragmento exacto; no se inventan ediciones.
- Android físico: NO comprobado.

## Resultados (ejecutados, en árbol limpio del commit final)
- `npm run check`: 69 archivos JavaScript correctos.
- `npm test`: 497 pruebas, 497 superadas, 0 fallidas, 0 canceladas, 0 omitidas (Fase 0: 464).
- `npm run pages:build`: 35 recursos preparados; no se publicó nada.
- Pruebas de mutación (se rompió el código a propósito y las pruebas lo detectaron): sin `await` en navegación (2 fallan), listado que lee todos los blobs (2 fallan), guardar sin comprobar la base vigente (2 fallan).
- Sin lockfile: `npm install` no es reproducible byte a byte (sin cambios respecto a Fase 0).

## Pendiente / No comprobado
- Android real (teclado, botón atrás, scroll, formulario de cambio con teclado).
- Memoria al PREPARAR un cambio en un proyecto grande (lee la versión completa).
- Los tests de interfaz usan un DOM simulado; no hay navegador real.
- El usuario debe escribir el fragmento exacto a cambiar: usabilidad en móvil sin medir.
- Estado actual de los PR #41–#44 sin revisar. `main` sin tocar.
