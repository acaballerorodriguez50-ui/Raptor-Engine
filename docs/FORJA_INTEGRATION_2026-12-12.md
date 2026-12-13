# Integración de la Forja en Raptor Engine (rama de desarrollo)

Alcance: una sola mejora vertical. La creación mediante la Forja usa el espacio de trabajo y los mecanismos existentes
(versiones, revisión y autorización). No se añade pantalla nueva: vive en el panel **Asistente**.

## Qué se reutiliza
- `vcs.commit` con comprobación de versión base (vía `repair-workflow.commitApprovedPatch`, que guarda, verifica y reanaliza).
- Validación de rutas y colisiones de `zip.js` (`checkPath`, `checkCollisions`) y la misma forma de propuesta que `patch.js`
  (`requiresApproval`, huellas, versión base).
- Aprobación explícita del usuario: nada se guarda al preparar; aceptar pide una descripción para el historial.

## Auditoría de `forja.html` original
| Mecanismo | Riesgo | Decisión |
|---|---|---|
| Clave de API en `localStorage` (`fk`) | Credencial legible por cualquier script del origen | **No incorporado** |
| `fetch` directo a `api.anthropic.com` con `anthropic-dangerous-direct-browser-access` | Credencial en el navegador y salida de datos sin pasarela | **No incorporado**. El modo online queda para la pasarela de Raptor Core |
| `iframe` con `srcdoc` y `sandbox="allow-scripts allow-same-origin"` | Con ambos permisos el código del iframe puede quitar el sandbox y acceder al origen de RE (IndexedDB con los proyectos) | **No incorporado**. No hay vista previa ejecutable en esta iteración |
| `localStorage` para historial | Duplica el historial de RE | **No incorporado**. El historial es el de versiones |
| Plantillas offline (carreras, administrativo) | Texto de usuario inyectado en HTML/JS | **Incorporadas** con escape, `replace` con funciones (sin patrones `$`), límites y pruebas |

Correcciones respecto al original: el título tomaba también las comillas en «llamado "Turbo"»; vueltas sin límite (ahora 1–50);
campos limitados a 8 de 40 caracteres.

## Limitaciones
- Solo dos plantillas. Sin plantilla coincidente no se genera nada (no hay IA conectada).
- No hay vista previa ni ejecución. Para probar el resultado, exporta el proyecto con las copias de RE y ábrelo fuera de Raptor.
- El programa administrativo generado guarda sus datos en el almacenamiento de su propio navegador al abrirlo de forma independiente.
- Las pruebas ejecutan la lógica y el bloque real de `app.js` con un DOM simulado; no se ha probado en un navegador ni en Android.
