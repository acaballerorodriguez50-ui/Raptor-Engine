# Mejoras de estructura, rendimiento y consumo — 13 de diciembre de 2026

## Alcance

Cambios incrementales sobre la rama de auditoría, sin reescritura general, sin alterar el formato de las instantáneas y sin tocar `main` ni producción.

## Cambios aplicados

### 1. Asistente de Código: lectura acotada del proyecto
- Antes: `getWorkspace()` llamaba a `summaries()` y `snaps()`, que recorrían todos los proyectos y todas sus versiones, y después leía todos los blobs del proyecto.
- Ahora: `workspaceHead()` obtiene la ficha del proyecto y la versión actual directamente por sus claves. Si el contador es legado/cero, recurre al historial de ese proyecto solamente.
- El inventario `inspectFiles()` procesa un blob por vez y devuelve metadatos; no mantiene todos los contenidos en memoria.
- El contexto `readSelectedContext()` usa `readMany()`: lee únicamente los archivos elegidos, valida el árbol una vez y verifica los blobs seleccionados.
- Límites del contexto: máximo 4 archivos, 1 MiB por archivo y 4 MiB de contenido seleccionado. Los límites de caracteres de contexto existentes se mantienen.
- Los archivos mayores de 1 MiB se identifican como no editables para el asistente; el inventario no los decodifica ni calcula SHA-256. Se informa internamente como `not-verified-large`, porque esta operación solo prepara metadatos y no sustituye una lectura/verificación íntegra.

### 2. VCS: menos trabajo criptográfico innecesario
- `mergeFiles()` compara los bytes directamente para detectar archivos idénticos, en vez de calcular dos SHA-256 por cada archivo coincidente.
- `readMany()` verifica una sola vez el árbol y cada blob único. Cuenta el tamaño de las copias de salida cuando varios archivos comparten el mismo blob.
- `readOne()` conserva su comportamiento de lectura individual y sus límites originales.

### 3. Analizador: menos asignaciones temporales
- El análisis de anotaciones pendientes reutiliza la lista de líneas que ya creó el analizador, evitando dividir el mismo texto dos veces.
- Los cinco archivos más grandes se mantienen en una lista acotada durante el recorrido; ya no se clona y ordena toda la lista de archivos al final.
- El conteo de formatos desconocidos se acumula durante el análisis, sin crear otra lista temporal.

## Pruebas nuevas

- `tests/vcs-lightweight-reads.test.js`: versión actual, inventario secuencial, UTF-8 inválido, binarios, archivos grandes, lectura de selección, límites y blobs compartidos.
- `tests/coding-assistant-adapter.test.js`: comprueba que el asistente no carga el proyecto completo para preparar el contexto.
- `tests/efficiency-benchmark.test.js`: agrega mediciones comparativas de lectura completa frente a contexto seleccionado y del inventario ligero.

## Qué mejora y qué no se afirma

- Se reduce el volumen de datos de proyecto que el Asistente de Código mantiene simultáneamente: de todo el proyecto a los archivos elegidos (hasta 4 MiB).
- Se evita recorrer historiales de otros proyectos para localizar el espacio de trabajo actual.
- Se reduce trabajo de SHA-256 en combinaciones de archivos sin cambios.
- El inventario conserva como máximo un blob de proyecto a la vez, pero IndexedDB todavía debe entregar ese blob completo; no se promete memoria constante frente a un archivo individual de hasta 50 MB.
- No se cambia la arquitectura de almacenamiento ni se reescribe el motor de versiones.
- Los benchmarks de CI corren en Node/fake-indexeddb: sirven para comparar rutas y detectar regresiones, no para afirmar una mejora porcentual en un Galaxy A05.
- No se ha medido todavía el consumo real de RAM, batería o tiempo en Android. Esa medición requiere la prueba física en el teléfono.

## Seguridad y compatibilidad

- Las instantáneas siguen siendo inmutables y se valida su integridad antes de usar sus árboles.
- No se altera el esquema IndexedDB ni el formato ZIP.
- El asistente sigue sin enviar archivos a proveedores externos por defecto.
- La pasarela externa sigue deshabilitada.
- No se cambia la política de aprobación de parches ni el guardado.


## Resultado de CI y benchmark reproducible

GitHub Actions run `49176229400`: sintaxis superada, **541/541 pruebas**, 0 fallidas y 0 omitidas; preparación de Cloudflare Pages superada sin publicar.

En Node.js 22.23.5 sobre Linux x64 con fake-indexeddb (no es una medición del teléfono):

| Caso | Bytes consultados | Mediana |
|---|---:|---:|
| Leer snapshot completo, 24 archivos × 4 KiB | 98.304 | 2,927 ms |
| Leer contexto seleccionado, 4 archivos × 4 KiB | 16.384 | 1,070 ms |
| Inventario de 24 archivos (metadatos, blob por vez) | 0 bytes de contenido retenidos al terminar | 7,870 ms |
| Combinar 20 archivos (5 iguales, 10 reemplazos, 5 nuevos) | comparación directa | 0,330 ms |

En este fixture, el contexto seleccionado consulta una sexta parte de los bytes y su mediana fue aproximadamente un 63 % menor que la lectura completa. Es un resultado de Node/fake-indexeddb y no debe extrapolarse como porcentaje de mejora en Android. El inventario prioriza reducir memoria retenida, no velocidad.
