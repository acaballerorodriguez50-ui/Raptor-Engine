# Auditoría técnica previa a la APK de Raptor Engine

Estado: inspección estática de la rama `work/raptor-engine-android-apk`, basada en la línea v0.3.3. No se han añadido dependencias ni modificado el código funcional.

## Resultado ejecutivo

La arquitectura actual permite preparar una APK reutilizando el mismo código web. No hay indicios de que sea necesario reconstruir la interfaz ni reescribir el núcleo. La aplicación es una web estática de módulos ES, sin framework ni proceso de empaquetado.

La ruta de menor cambio es probar un contenedor Android que incluya los archivos web existentes dentro de la APK. El trabajo pendiente más delicado no es la interfaz: es conservar todos los datos al pasar del origen de Chrome/PWA al origen local de la aplicación Android.

## Hallazgos confirmados

### 1. Estructura y construcción

- `index.html` carga directamente `welcome.js`, `workspace-ui.js` y `app.js` como módulos.
- `app.js` importa los módulos locales mediante rutas relativas, por ejemplo `./vcs.js`, `./github-import.js`, `./selftest.js`, `./analyzer.js`, `./patch.js`, `./learning-ui.js`, `./learning.js` y `./security.js`.
- CSS, iconos, imágenes, manifiesto y Service Worker son archivos estáticos en la raíz.
- No hay `vite.config`, `webpack`, `rollup` ni otro empaquetador en la raíz. El despliegue web copia explícitamente los archivos requeridos a `site/`.
- `package.json` solo declara `fake-indexeddb` como dependencia de desarrollo para pruebas. No existe un lockfile en la raíz inspeccionada.
- El workflow de pruebas usa Node 22 y ejecuta comprobación de sintaxis y `npm test`.

**Consecuencia:** no hace falta introducir un bundler para producir la primera APK. Se puede copiar el conjunto de recursos web a la carpeta que use el contenedor Android, manteniendo los módulos y rutas relativos. Esto evita cambios innecesarios en la salida web.

### 2. Almacenamiento actual

- `db.js` abre una base IndexedDB llamada `oc-assistant`, versión de esquema 4.
- La base contiene los almacenes `projects`, `snaps`, `blobs`, `log`, `marks`, `backups`, `meta`, `lessons` y `proposals`.
- Los módulos de almacenamiento y versiones no dependen de una ruta del servidor; usan IndexedDB y Web Crypto.
- La aplicación consulta `navigator.storage.estimate()`, `navigator.storage.persisted()` y solicita persistencia mediante `navigator.storage.persist()`, con manejo de errores.
- El nombre de la base y el esquema son constantes en el módulo actual.

**Consecuencia:** IndexedDB puede seguir siendo el almacén principal en una primera prueba Android, pero todavía no se ha demostrado su comportamiento real en el WebView de Capacitor ni la conservación de datos tras actualizar la APK. La prueba de persistencia en Chrome no demuestra la persistencia en Android WebView.

### 3. Copias disponibles y límite de la migración

Raptor ya dispone de dos formatos distintos:

- Copia de versión: `MANIFEST.json`, archivos de una versión y verificación de SHA-256.
- Copia completa de un proyecto: `PROJECT.json`, historial, archivos/blobs, marcas de estabilidad, memoria de alcance proyecto y propuestas. El manifiesto y cada blob se verifican antes de restaurar.

La restauración de proyecto evita sobrescrituras silenciosas: comprueba identidad e historial, conserva datos locales divergentes y solo incorpora registros compatibles.

**Límite confirmado:** la copia completa de un proyecto no es una exportación integral de la base de datos. No incluye, entre otros, el registro general `log`, las lecciones de alcance global ni todos los registros auxiliares de `meta` y `backups`. Por tanto, no debe presentarse como migración completa de la instalación.

**Decisión necesaria antes de migrar:** crear un formato de migración de instalación separado, versionado y verificable, que enumere explícitamente todos los almacenes y los datos que deben conservarse. Debe validar relaciones e integridad, importar de forma atómica o recuperable, y no borrar la base PWA original. La migración debe ser repetible sin duplicar registros y debe informar qué datos no se transfieren.

### 4. Service Worker y recursos offline

- La aplicación registra `sw.js` desde `app.js` y depende de él para el modo offline web.
- El Service Worker guarda una lista explícita de recursos locales y sirve `index.html` como navegación alternativa cuando no hay red.
- La primera navegación sin conexión sigue siendo un problema reportado por el usuario; una caché completa no equivale a una primera instalación offline.
- En APK, los recursos deben venir dentro del paquete y el arranque no debe depender del Service Worker ni de GitHub Pages.

**Consecuencia:** conservar el Service Worker para la PWA, pero evaluar que el contenedor Android cargue los recursos empaquetados localmente y no dependa de Pages. Evitar que la APK tenga dos mecanismos de arranque que compitan.

### 5. Capacidades web y posibles puntos de adaptación

- La aplicación usa APIs web estándar: IndexedDB, Web Crypto, DOM, historial, eventos, Service Worker, Cache Storage, Blob, URL.createObjectURL, descarga mediante enlace, selector de archivos y solicitudes fetch para importar repositorios públicos.
- La importación GitHub es una función online opcional y está aislada en `github-import.js`; las operaciones locales de proyectos no necesitan GitHub.
- La descarga y selección de ZIP usan capacidades del navegador. Deben probarse dentro del WebView real: el comportamiento de descargas, selector de archivos y permisos no debe darse por garantizado.
- La consulta y solicitud de persistencia del navegador están protegidas con manejo de errores, pero no constituyen una garantía de que Android no pueda borrar datos.

**Consecuencia:** no añadir plugins nativos por anticipado. Primero probar el WebView puro. Añadir una integración nativa solo si una función esencial falla en el dispositivo y no existe una solución web fiable.

## Decisiones técnicas para la siguiente implementación

1. Mantener un solo repositorio, módulos y reglas de negocio. No crear un segundo Raptor Engine.
2. Preparar la APK con los recursos estáticos actuales empaquetados localmente; no cargar la interfaz desde Pages.
3. Mantener un identificador de aplicación Android y un origen local WebView estables desde la primera APK. No cambiarlos en futuras actualizaciones, porque el origen forma parte de la identidad del almacenamiento web.
4. Mantener el nombre de base IndexedDB y el esquema actual al inicio, salvo que las pruebas demuestren una limitación concreta.
5. Diseñar y probar primero la migración integral PWA → APK; no confiar en la copia de proyecto como sustituto.
6. No borrar, reinicializar ni sobrescribir la base PWA tras importar. La fuente original se conserva hasta verificar los datos en el destino.
7. Construir APK de prueba mediante GitHub Actions. No exigir Android Studio ni compilación local al usuario.
8. Probar instalación limpia, arranque en modo avión, cierre forzado, reinicio, escritura, actualización sobre datos existentes, copia/restauración y uso de archivos en el Galaxy A05.
9. No publicar, fusionar ni desplegar a producción desde esta rama.

## Lo que todavía no se ha hecho

- No se ha instalado Capacitor ni seleccionado su versión.
- No se han añadido archivos Android, Gradle, plugins ni dependencias.
- No se ha generado una APK.
- No se ha validado IndexedDB en WebView ni la migración PWA → APK.
- No se han modificado `main`, Cloudflare Pages ni la salida web funcional.

## Siguiente paso recomendado

Preparar una prueba mínima de empaquetado con Capacitor, sin cambiar el almacenamiento ni el código funcional: incluir los recursos actuales, compilar una APK de diagnóstico en CI y comprobar en el Galaxy A05 el arranque local sin red y el comportamiento real de IndexedDB. La migración integral seguirá siendo un requisito separado antes de trasladar los datos de uso diario.
