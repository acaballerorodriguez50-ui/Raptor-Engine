# Integración de Asistente de Código con Raptor Engine

**Fecha:** 2026-12-12  
**Archivo de origen:** `Asistente de Codigo3.html` (Library, versión 1, 23 687 bytes; modificado el 2026-12-11).  
**Rama de trabajo:** `work/raptor-core-local-coordination-2026-12-12`  
**Estado:** auditoría técnica y primera pieza de integración (adaptador de solo lectura); el archivo original aún no se modifica ni se habilita transmisión externa.

## 1. Hallazgos comprobados en el archivo original

La aplicación de Claude es una interfaz HTML autónoma. No contiene un modelo propio: obtiene la capacidad generativa mediante `claude.use("sample")` y las descargas mediante `claude.use("downloads")`.

Funciones presentes:
- Programar, analizar, reparar y explicar código.
- Editor con pestañas para varios archivos; crear, renombrar, quitar, abrir y guardar.
- Revisión local de llaves/paréntesis y análisis JavaScript mediante Acorn.
- Prueba conjunta HTML/CSS/JavaScript en un `iframe` con `sandbox="allow-scripts"`, captura de errores y FPS.
- Propuestas de código con diff rojo/verde y botones Aceptar/Rechazar.
- Historial local limitado a 20 entradas.
- Lecciones locales limitadas a 40.
- Copia JSON completa con `files`, `cur`, `hist` y `lessons`; la importación suma archivos/historial/lecciones y renombra conflictos.
- Reparación automática opcional, con un máximo de tres intentos y aprobación humana.

Persistencia original: `localStorage` bajo las claves `proj`, `hist` y `lessons`. No comparte automáticamente datos con la IndexedDB de Raptor Engine. La copia JSON es el único formato de migración comprobado en el código fuente.

## 2. Servicios equivalentes que ya existen en Raptor Engine

| Necesidad de la aplicación | Servicio que debe reutilizarse |
|---|---|
| Archivos del proyecto y pestañas | `assistant-editor.js` + instantánea actual de `vcs.js` |
| Guardar una versión | `V.commit()`, con cabeza esperada y verificación |
| Historial y restauración | Instantáneas, comparación y recuperación de `vcs.js` |
| Memoria de lecciones | `learning.js` (`saveLesson`, `listLessons`) |
| Análisis local | `analyzer.js` / `analyzeSnapshot()` |
| Propuestas de mejora | `learning.js` y `learning-ui.js` |
| Diff y validación de cambios | `patch.js` (`preparePatch`) y el flujo existente de Aceptar/Rechazar |
| Copias completas | `makeProjectBackup()`, `verifyProjectBackup()`, `restoreProjectBackup()` |
| Coordinación de tareas | `raptor-core.js` (`executeTask`, cancelación y trazabilidad) |

Raptor usa IndexedDB con almacenes `projects`, `snaps`, `blobs`, `lessons` y `proposals`. El editor integrado ya carga la última instantánea y guarda con `V.commit()`; no necesita un segundo almacén de archivos.

## 3. Funciones que no se pueden sustituir fingiendo equivalencia

El núcleo actual de Raptor Engine no es un LLM. Su razonamiento local es determinista: analizador, reglas y recuperación de lecciones. Puede explicar señales conocidas y producir propuestas locales acotadas, pero no genera código libre ni puede realizar por sí solo las funciones generativas de Programar/Explicar/Reparar general.

Por tanto:
- **Análisis:** sí puede conectarse al analizador y al razonamiento local existentes.
- **Reparación:** puede aprovechar propuestas locales y el flujo seguro de parches para casos reconocidos; no equivale a reparación generativa general.
- **Programar y Explicar:** requieren un modelo lingüístico generativo. No deben presentarse como disponibles offline hasta que exista un modelo real.
- **Colaboración externa:** RaptorCore ya tiene preparación, vista previa, consentimiento de un solo uso y rutas simple/avanzada, pero `externalReady=false`; no hay transporte de proveedor activo ni se envían datos.

No se debe reemplazar `claude.use("sample")` por `reasonAboutIssue()` fingiendo que ambas funciones tienen el mismo contrato. El adaptador debe distinguir capacidades locales de capacidades generativas externas.

## 4. Privacidad y contexto de código

La aplicación original envía el código actual y, en proyectos multarchivo, hasta 6 000 caracteres de cada archivo adicional en el contexto. También envía pregunta, errores y revisión local. Eso no debe conservarse como envío silencioso.

El contrato externo actual de Raptor excluye código, archivos completos, rutas, identificadores, logs, credenciales y memoria completa. Para una futura tarea de programación será necesario:
1. seleccionar explícitamente qué archivo(s) o fragmento(s) se comparten;
2. limitar cantidad y tamaño;
3. redactar secretos;
4. mostrar pregunta, contexto exacto y todos los proveedores posibles;
5. pedir consentimiento específico antes de cada envío;
6. invalidar vista previa y consentimiento si cambia pregunta, contenido o ruta de proveedores.

Hasta completar esa ampliación segura y configurar una pasarela protegida, no conectar modelos externos ni transmitir código.

## 5. Migración de datos anteriores

La copia JSON original contiene el estado actual de los archivos, el índice de pestaña, historial y lecciones. No es equivalente a una copia completa de Raptor.

- Los archivos actuales pueden convertirse en una primera versión de un proyecto RE, tras validar rutas, colisiones, tamaño y contenido.
- Las lecciones antiguas (`{t, lang}`) pueden importarse como registros con autoría `imported`, procedencia explícita y estado `experimental`; nunca como verificadas.
- El historial antiguo contiene entradas de texto de un archivo a la vez, no instantáneas completas del proyecto. No debe convertirse en versiones completas falsas ni sobrescribir el historial RE. Se debe conservar como historial legado identificable o dentro de la copia original.
- Los conflictos de nombre y contenido necesitan vista previa. La migración debe ser aditiva y no borrar ni reemplazar datos existentes.
- Una vez migrados los datos, las operaciones normales deben usar los servicios de Raptor. Las funciones JSON antiguas no deben convertirse en un segundo sistema permanente de copias o memoria.

## 6. Interfaz y arquitectura de integración

Se conserva la interfaz de Claude como referencia visual aprobada. No se rediseña ni se cambia su distribución sin autorización. La adaptación debe sustituir servicios, no imponer un rediseño.

Arquitectura objetivo:

```text
Interfaz aprobada de Asistente de Código
              |
       Adaptador de Raptor
              |
       RaptorCore (coordinador)
       /       |        \
  análisis   aprendizaje  consulta externa (cuando esté protegida)
     |          |                 |
 analyzer.js  learning.js       Gateway
     |
 assistant-editor.js / patch.js / vcs.js
     |
 IndexedDB de Raptor Engine
```

El adaptador no mantiene una copia persistente paralela. El editor, las versiones, las lecciones y las copias se delegan a los servicios existentes. Las respuestas de IA son datos no confiables: solo pueden convertirse en propuestas estructuradas; nunca se ejecutan ni se guardan automáticamente.

## 7. Secuencia de implementación propuesta

**Etapa A — Contrato y puente de proyecto**
- Adaptador que recibe el proyecto y la versión activa de RE.
- Lectura de archivos desde la instantánea actual.
- Escrituras solo mediante el editor/flujo de parches y `V.commit()`.
- Sin nueva persistencia ni funciones de IA generativa.

**Etapa B — Funciones locales**
- Conectar análisis y razonamiento local a la interfaz conservada.
- Conectar propuestas al diff y a la aceptación existentes.
- Conectar lecciones a `learning.js`.
- Conectar historial y copias a `vcs.js`.
- No duplicar pestañas de proyecto, historial, memoria o backup.

**Etapa C — Migración**
- Importador específico para la copia JSON antigua.
- Vista previa de archivos y lecciones que se añadirán.
- Conservación explícita del historial legado, sin inventar instantáneas completas.
- Pruebas de no sobrescritura, idempotencia y conservación de la copia original.

**Etapa D — Modelo generativo opcional**
- Solo después de tener Gateway protegido y el contrato de selección explícita de código.
- Reutilizar vista previa, minimización, consentimiento, rutas simple/avanzada y cancelación de RaptorCore.
- Programar, Explicar y Reparar generativo se habilitan solo cuando haya un proveedor realmente conectado.

**Etapa E — Pruebas**
- Compatibilidad de la interfaz en móvil.
- Abrir/editar varios archivos y cambiar de proyecto sin mezclar estado.
- Guardar versión, comparar, rechazar y restaurar.
- Importar dos veces la misma copia sin duplicar ni sobrescribir.
- Conservar lecciones importadas como experimentales.
- Comprobar que no hay claves, código o archivos enviados sin consentimiento.
- Pruebas de regresión completas y, cuando corresponda, validación manual en Android.

## 8. Archivos RE que probablemente se verán afectados

- `index.html`: punto de montaje de la interfaz conservada.
- `app.js`: ciclo de vida del proyecto activo y conexión del adaptador.
- `assistant-editor.js`: reutilización del editor/archivos existentes, evitando un segundo almacén.
- `raptor-core.js`: contrato de tareas y consultas; no convertirlo en un LLM.
- `learning-ui.js` / `learning.js`: propuestas y lecciones.
- `patch.js` / `vcs.js`: cambios revisables, versiones, historial y copias.
- Nuevo módulo pequeño de integración (nombre definitivo pendiente de implementar).
- Pruebas específicas de adaptador y migración.

## 9. Riesgos que deben bloquear una integración apresurada

1. Presentar razonamiento local determinista como generación de código.
2. Mantener dos fuentes de verdad para archivos, versiones, lecciones o copias.
3. Convertir el historial por archivo antiguo en instantáneas de proyecto falsas.
4. enviar código a un proveedor sin selección visible y consentimiento específico.
5. Ejecutar automáticamente código devuelto por una IA.
6. Romper el diseño aprobado al trasladar controles.
7. Migrar datos sin vista previa, verificación y conservación del archivo original.

**Conclusión:** la aplicación Claude es reutilizable como interfaz, pero no como motor ni como sistema de almacenamiento. El primer paso de código debe ser un adaptador fino hacia el proyecto y los servicios RE existentes; la generación libre queda pendiente de un modelo real. Esta auditoría no habilita proveedores, no publica la aplicación y no modifica `main`.

## 10. Estado real de la primera pieza · 2026-12-12

Se creó `coding-assistant-adapter.js` como puente de solo lectura hacia Raptor:

- obtiene proyecto y última versión desde `vcs.js`;
- enumera archivos con tamaño y disponibilidad de edición, sin guardar una copia;
- permite leer solo los archivos seleccionados para contexto, con un máximo de 4 archivos y 12 000 caracteres por solicitud;
- rechaza versiones obsoletas, rutas inexistentes, archivos binarios y archivos de texto mayores de 1 MiB;
- delega el razonamiento local y la preparación/consulta externa a RaptorCore;
- no agrega código al contexto externo automáticamente;
- informa honestamente que generación de código y explicación general no están disponibles con el razonamiento local actual.

Se añadieron seis pruebas en `tests/coding-assistant-adapter.test.js` para lectura de versión actual, selección y límites de contexto, rechazo de datos obsoletos/no válidos, delegación al núcleo y declaración honesta de capacidades.

**Validación CI de esta pieza:** push run 1362 y pull request run 1363, ambos correctos; 383 pruebas superadas, 0 fallidas, 0 canceladas y 0 omitidas. La compilación de Pages se preparó, sin publicar.

**Límite de esta entrega:** el adaptador todavía no está montado en la interfaz HTML de Claude. No se ha migrado la copia JSON anterior, ni se ha cambiado la persistencia de la aplicación original. Esas son las siguientes tareas, y requieren integrar la interfaz mediante el puente sin duplicar el editor, las versiones, las lecciones ni las copias.

## 11. Primera integración de interfaz · 2026-12-12

Se montó una sección «Asistente» en la pantalla de trabajo de Raptor, con composición compacta inspirada en la aplicación Claude y controles conectados a los servicios RE existentes.

- La lista de archivos se obtiene desde la última instantánea guardada. El usuario puede seleccionar explícitamente hasta 4 archivos editables.
- «Preparar contexto» muestra una vista previa local acotada a 12 000 caracteres; no envía datos.
- «Analizar proyecto» utiliza el analizador estático actual sobre la última versión guardada y ejecuta la operación mediante RaptorCore.
- «Explicar hallazgo» delega al razonamiento local determinista y la memoria existente. La pregunta del usuario se añade como orientación, no como instrucción ejecutable.
- «Abrir hallazgo en el editor» selecciona el archivo en el editor de Raptor. El editor existente sigue siendo la única vía de edición y guardado.
- El panel se sincroniza tras guardar una nueva versión y permite actualizar manualmente la lista.
- Los módulos `coding-assistant-adapter.js` y `coding-assistant-ui.js` se añadieron a la lista de recursos del Service Worker (caché `oc-dev-0.3.3-r11`), al paquete `scripts/build-pages.mjs` y al flujo de copia de Pages.

**Validación CI #1405:** 385 pruebas superadas, 0 fallidas, 0 canceladas y 0 omitidas; sintaxis correcta en 52 archivos JavaScript; preparación de 27 recursos de Pages sin publicar.

**Límites de esta primera interfaz:** todavía no reproduce todos los controles de Programar/Reparar/Explicar de la aplicación original. La generación libre necesita un LLM generativo real. No se ha realizado prueba visual/táctil en Android ni se ha migrado la copia JSON, historial y lecciones antiguas. La aplicación original permanece intacta y no se borra ningún dato.
