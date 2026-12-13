# Prueba de la identidad Safyr en el Galaxy A05 (sin publicar nada)

Se entregan dos archivos HTML independientes. No se sube nada a internet: se abren desde la memoria del teléfono.

| Archivo | Para qué sirve |
|---|---|
| `Safyr_estados_PREVIEW.html` | Maqueta con el CSS real: ver el emblema, los estados y la marca de agua. No ejecuta la app ni guarda nada. |
| `Raptor_Safyr_PRUEBA.html` | La app real (mismos módulos, empaquetados en un archivo). Muestra arriba una franja «PRUEBA» con el número de versión. |

## Cómo abrirlos
1. Descarga los dos archivos desde el chat (toca el archivo y elige guardar/descargar; deben quedar en **Descargas**).
2. Abre **Mis archivos → Descargas** y toca el archivo. Si Android pregunta con qué abrirlo, elige **Chrome** (o Samsung Internet).
3. Empieza por `Safyr_estados_PREVIEW.html`: es la prueba más segura.

## Qué comprobar en la maqueta (Safyr_estados_PREVIEW)
- El emblema se ve nítido y completo (baldosa con marco metálico), junto a cada mensaje.
- Los anillos de «Analizando» y «Procesando» giran con suavidad, sin saltos.
- Los tres puntos de «Escribiendo» se ven bajo el emblema.
- El botón «Repetir destello» da un destello breve, una sola vez.
- El texto se lee bien sobre las alas del fondo (casi invisibles a propósito).
- Opcional: Ajustes de Android → Accesibilidad → «Eliminar animaciones». Al recargar, nada debe moverse.

## Qué comprobar en la app (Raptor_Safyr_PRUEBA)
1. Debe abrirse, mostrar la bienvenida y llegar al **Chat**.
2. Escribe `ayuda`: debes ver el emblema de Safyr junto a la respuesta y un único destello.
3. Si la app te deja crear o importar un proyecto pequeño desde **Proyectos**, vuelve al Chat y prueba `analiza el proyecto` (anillo azul), `muestra los archivos` y `quiero modificar index.html` (formulario de cambio con diferencia y aprobación).
4. Mira si algo va lento, se traba o se corta al escribir con el teclado.

## Esperado en esta prueba (no es un fallo)
- En **Registro** aparecerá una línea de error del tipo «SW: …». Un archivo local no puede registrar el service worker; no hay modo sin conexión ni instalación en esta prueba.
- Los datos de la prueba son independientes de la app instalada: no se mezclan con tus proyectos reales. Para borrarlos: ajustes del navegador → borrar datos del sitio.

## Si algo falla
Anota el mensaje exacto o haz una captura. Los casos probables:
- El archivo se abre como texto o en blanco → el visor no ejecutó la página. Pruébalo con otro navegador.
- La app arranca pero no puede guardar proyectos (error de base de datos) → el navegador no permite almacenamiento en archivos locales. La maqueta seguirá sirviendo para juzgar el aspecto.

## Alternativas si no funciona (requieren tu autorización; no se ha hecho ninguna)
1. **Enlace privado en claude.ai** (Artifact): la página queda alojada en servidores de Anthropic, visible solo para ti hasta que decidas compartirla, y tú apruebas cada publicación. Es lo más simple, pero técnicamente es publicar algo.
2. **Servidor local en el teléfono con Termux**: no publica nada, pero exige instalar Termux (desde F-Droid) y escribir unos comandos.
3. **Rama de vista previa en GitHub Pages**: implica push y despliegue. No lo recomiendo; no lo haré sin tu autorización explícita.

## Cómo se generaron (reproducible)
```
npm install --no-save esbuild@0.24.2     # no modifica package.json
node scripts/build-android-preview.mjs <carpeta>
```
Empaqueta `welcome.js`, `workspace-ui.js` y `app.js` con esbuild (sin minificar), incrusta CSS e imágenes como `data:`, quita el manifest y no copia `sw.js`. No modifica ningún archivo de la app.

## Verificación realizada y límites
- Probado en jsdom con IndexedDB simulado: el archivo arranca, monta el chat, responde a «ayuda», retira el mensaje de espera, da un único destello y no lanza errores.
- **No probado** en un navegador ni en un teléfono reales (no hay ninguno en el entorno). No se ha comprobado el almacenamiento en archivos locales de Android, el rendimiento de las animaciones ni la legibilidad.
