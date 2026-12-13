# Identidad visual Safyr — adaptación del chat (sin cambios de arquitectura)

Rama `work/raptor-chat-principal-2026-12-12`. Sin push, PR, merge ni despliegue. `raptor-core`, herramientas y lógica del chat NO modificados.

## Qué se cambió
- `safyr-identity.css` (nuevo, se carga después de `raptor.css` y `raptor-predator-core.css`): solo sobrescribe color y presentación. Todos los colores salen de tokens `--safyr-*`; los tokens `--raptor-*` se reasignan a ellos.
  - Fondos grafito / azul noche; plata perlada para texto y estructura; titanio satinado solo en bordes; zafiro eléctrico solo en acciones primarias, selección, foco e información.
  - Semánticos separados de la marca: éxito verde (`--safyr-ok`, incluido `.learning-success`), advertencia ámbar, error rojo-rosado; todos con texto además del color.
- `safyr-emblem-192.webp` y `safyr-avatar-128.webp`: derivados de la imagen oficial proporcionada (misma baldosa completa, esquinas transparentes, sin recolorear ni recortar). 13,5 KB y 7,8 KB.
- `safyr-wings.svg` (3 KB): marca de agua de alas al 7 % de opacidad.
- `chat-ui.js`: calcula el estado visual a partir de la operación REAL pedida y lo pone en `data-safyr`; añade un destello único al completar. No cambia el motor ni las herramientas.
- `index.html`: enlaza la hoja nueva y usa el emblema oficial en la bienvenida y la portada.
- `sw.js` (r25), `scripts/build-pages.mjs`, `deploy-pages.yml`: cuatro recursos nuevos en la caché offline, el build y los disparadores.

## Estados de Safyr (solo mientras el sistema espera una operación real)
| Estado | Cuándo | Indicador |
|---|---|---|
| Reposo | Siempre | Emblema con brillo azul tenue (estático) |
| Escribiendo | Consulta simple pendiente | Tres puntos bajo el emblema + texto «Safyr está preparando su respuesta…» |
| Analizando | Intención «analizar» | Anillo azul de giro lento + texto |
| Procesando | Crear, preparar/guardar cambio, restaurar | Anillo punteado discreto + texto |
| Completado | La respuesta llega sin error | Un destello de 0,9 s y regreso al reposo |

No hay temporizadores ni esperas artificiales. Con `prefers-reduced-motion` no se anima nada: el estado sigue visible por el texto y los indicadores estáticos. Los errores no reciben destello.

## Limitaciones / pendientes
- **Alas:** `safyr-wings.svg` es una interpretación dibujada a partir de la referencia, no el arte oficial. Conviene reemplazarla por el símbolo oficial de las alas (SVG o PNG con transparencia).
- **Iconos instalables:** `manifest.json`, `icon-192/512.png` y el favicon siguen siendo los anteriores. Cambiarlos afecta al icono de la app instalada y debe probarse en el teléfono.
- **No añadido a propósito:** lema «Construye. Mejora. Crea.», pestañas y las tres franjas inferiores de la maqueta (no son funciones existentes).
- **No verificado en dispositivo:** Galaxy A05, rendimiento real de la animación, legibilidad en exteriores. Las capturas de esta sesión usaron un WebKit antiguo y son solo orientativas; no hay navegador moderno en el entorno.
- La pantalla de proyectos y otras pantallas clásicas heredan la paleta por los tokens; no se rediseñaron.
