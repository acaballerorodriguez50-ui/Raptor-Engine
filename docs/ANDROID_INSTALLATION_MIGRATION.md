# Diseño de migración integral de instalación: PWA → APK

Estado: diseño previo a implementación. No modifica ni exporta datos reales. La migración no debe ejecutarse hasta que el formato y sus pruebas estén implementados.

## Objetivo

Trasladar la instalación de Raptor Engine desde Chrome/PWA al almacenamiento de la APK sin perder proyectos, versiones, archivos, historial, memoria, propuestas, registros ni metadatos. El origen PWA debe permanecer intacto hasta que el usuario confirme que el destino está completo y utilizable.

No se debe usar una copia de proyecto como migración integral: esa copia tiene un alcance deliberadamente menor.

## Almacén que debe conservarse

La base actual es `oc-assistant`, esquema IndexedDB v4. La migración debe abarcar los nueve almacenes:

| Almacén | Contenido que se debe preservar |
|---|---|
| `projects` | Fichas, identidad, secuencia e información de procedencia |
| `snaps` | Todas las versiones inmutables, metadatos y árboles de archivos |
| `blobs` | Contenido binario direccionado por SHA-256 |
| `log` | Registro general y sus claves/orden |
| `marks` | Marcas de estabilidad |
| `backups` | Estado de las copias de versión |
| `meta` | Memoria técnica, marcadores, operaciones y metadatos |
| `lessons` | Aprendizaje global y aprendizaje de proyecto |
| `proposals` | Propuestas y su estado |

No filtrar solo los registros asociados al proyecto abierto. La instalación completa es la unidad de migración.

## Formato propuesto

Crear un formato nuevo e independiente, por ejemplo `raptor-installation-backup`, con versión propia.

- Un manifiesto `INSTALLATION.json` contiene: aplicación, formato, versión del formato, versión del esquema IndexedDB, fecha, nombre lógico de la base, inventario de almacenes, cantidades, claves originales, metadatos serializables y huella del manifiesto.
- Los valores binarios del almacén `blobs` se guardan como entradas binarias independientes, nombradas por su hash SHA-256. No convertirlos a texto ni base64.
- Para conservar claves, cada registro se exporta como par explícito `key` + `value`. Esto es especialmente importante para `log`, que usa claves numéricas autoincrementales.
- El manifiesto declara el número de registros por almacén y la lista exacta de blobs con tamaño y hash.
- La copia se verifica completa antes de permitir la importación.

## Validaciones obligatorias

Antes de generar la copia:

1. Abrir y leer los nueve almacenes sin modificarlos.
2. Rechazar una exportación si hay operaciones activas sin resolver.
3. Comprobar que cada proyecto coincide con su contador e historial.
4. Comprobar secuencia, identidad y pertenencia de cada versión.
5. Verificar cada blob con SHA-256 y comprobar que no falte ningún hash referenciado.
6. Verificar marcas, lecciones y propuestas contra sus identidades y proyectos.
7. Conservar las claves originales, incluidas las claves numéricas del registro.
8. Rechazar estructuras no serializables o entradas desconocidas; no omitirlas silenciosamente.

Antes de importar:

1. Comprobar formato, versión y huella del manifiesto.
2. Comprobar que los nueve almacenes están declarados y que no faltan registros.
3. Verificar tamaños y SHA-256 de todos los blobs.
4. Validar todas las referencias entre proyectos, versiones, árboles, blobs, marcas, lecciones y propuestas.
5. Confirmar que el destino está vacío o que ya contiene exactamente esta misma migración. Si tiene datos distintos, detenerse; no mezclar ni sobrescribir.
6. Ejecutar la escritura de los nueve almacenes en una transacción IndexedDB atómica. Si falla una escritura, abortar todo.
7. Releer desde el destino y repetir las comprobaciones de integridad antes de declarar la migración verificada.

## Protocolo de seguridad del usuario

1. La PWA genera el archivo de migración completo y lo descarga.
2. El usuario instala y abre la APK sin conexión.
3. La APK importa el archivo y verifica los nueve almacenes.
4. La APK muestra un resumen comprobable: proyectos, versiones, archivos, memoria, propuestas y registros importados.
5. Se cierran y vuelven a abrir la APK; se repite la comprobación desde una sesión nueva.
6. Solo después de esa verificación se considera completada la migración.

La aplicación no debe borrar ni modificar la base PWA como parte del proceso. No se debe presentar una descarga iniciada como una copia guardada: el usuario debe seleccionar el archivo y la APK debe verificarlo.

## Compatibilidad y actualizaciones

- Mantener estables el identificador de aplicación Android, el origen WebView, el nombre de la base IndexedDB y el esquema.
- Una actualización normal de APK no ejecuta la migración ni reinicializa datos.
- Las futuras migraciones de esquema IndexedDB deben ser compatibles con los datos existentes y probadas con una copia restaurable.
- Si cambia el origen local WebView o la identidad del almacenamiento, tratarlo como una migración de datos explícita; nunca como un cambio visual inocuo.

## Decisiones aún abiertas

- La implementación debe confirmar cómo obtener y conservar las claves de todos los almacenes con la API IndexedDB real.
- Definir límite razonable del archivo de migración según la memoria disponible del Galaxy A05; no duplicar innecesariamente buffers grandes en RAM.
- Probar el selector de archivos y la descarga/compartición dentro de Android WebView.
- Confirmar si el formato ZIP sin compresión actual es adecuado para el tamaño total de la instalación o si se necesita una estrategia por bloques.
- Verificar IndexedDB y su comportamiento de persistencia en el WebView elegido.

## Criterio de aceptación

La instalación Android contiene los mismos datos lógicos que la PWA, incluidos todos los almacenes y sus claves, cada relación y blob pasa la verificación, los datos sobreviven a cierre y reinicio, y la instalación web original permanece disponible como respaldo. Ningún dato se elimina para completar la migración.
