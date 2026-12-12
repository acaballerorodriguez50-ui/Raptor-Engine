# Contrato de rediseño de interfaz y automatización — Raptor Engine

**Fecha:** 2026-12-11  
**Base de trabajo:** `main` en `e8348998bd54f8ad5435d70110ee390544029c04` (Raptor Engine v0.3.3).  
**Rama aislada:** `work/raptor-ui-redesign-2026-12-11`.  
**Estado:** implementación inicial en la rama aislada; comprobaciones estáticas parciales superadas; pruebas completas y validación real en Android pendientes.

Este documento conserva las decisiones expresadas y confirmadas por el usuario. Una propuesta del asistente no se convierte en requisito aprobado por aparecer aquí: los puntos no confirmados se identifican como pendientes.

## 1. Principios obligatorios

- La interfaz debe facilitar la creación, no convertirse en una carga.
- No añadir funciones por añadirlas; cada función debe resolver una necesidad real.
- Conservar los sistemas existentes que funcionan. No reconstruirlos sin una razón demostrada.
- Priorizar Android, legibilidad, controles táctiles, simplicidad, estabilidad, seguridad y funcionamiento sin conexión.
- La IA puede analizar y preparar propuestas; el núcleo controla integridad, persistencia y permisos. RE puede ejecutar automáticamente actuaciones seguras y reparaciones expresamente permitidas, reversibles y verificables, notificando cada intervención.
- Aplicar autonomía por niveles: actuaciones seguras automáticas; cambios locales, limitados, reversibles y verificables sin autorización puntual cuando estén expresamente permitidos; y autorización explícita para acciones críticas o irreversibles.
- No declarar una operación exitosa hasta verificar que realmente terminó.
- Toda automatización debe tener límites, registro de resultado y pruebas; si falla, debe informar sin ocultarlo.

## 2. Identidad visual aprobada

Nombre de dirección visual: **Depredador Tecnológico**.

Paleta elegida para la nueva línea visual:
- Obsidiana: fondo principal.
- Grafito: superficies y tarjetas.
- Rojo reactor: acciones primarias y alertas.
- Cian eléctrico: información, navegación técnica y foco.
- Blanco frío: texto principal.

La paleta debe usarse con moderación, no como iluminación decorativa constante. Los colores deben comunicar jerarquía y estado.

Iconografía:
- Una única familia de iconos lineales.
- Grosor de trazo, proporciones y estilo uniformes.
- No mezclar emojis con iconos de interfaz.
- Iconos claros y legibles en pantallas pequeñas.

## 3. Estructura de navegación

### Cabecera general
- Marca/nombre Raptor Engine.
- Botón de menú general `☰`.
- En el espacio de trabajo, mostrar el nombre del proyecto actual.

### Barra inferior general
- Dos destinos: **Inicio** y **Proyectos**.
- Configuración no ocupa un destino fijo en esta barra.
- La barra general debe mantenerse coherente entre secciones.

> Pendiente de concretar: contenido exacto de la pantalla Inicio. No duplicar Proyectos ni inventar una segunda pantalla de proyectos sin resolverlo.

### Pantalla «Mis proyectos»
Esta estructura fue proporcionada directamente por el usuario y debe respetarse:

- Cabecera «Raptor Engine» y menú general.
- Subtítulo «Mis proyectos».
- Título central «MIS PROYECTOS».
- Sección «ÚLTIMO PROYECTO TRABAJADO».
- Tarjetas de proyectos en galería horizontal desplazable.
- Tarjeta con nombre del proyecto, última actividad y botón «Abrir».
- Indicadores de posición de la galería.
- Botón «+ Crear proyecto» debajo de la galería.
- Barra inferior general con Inicio y Proyectos.

No convertir la galería en una lista vertical. No añadir instrucciones textuales como «Deslizar»; el gesto y los indicadores deben bastar.

### Espacio de trabajo del proyecto
- Mantener cabecera general y mostrar el nombre del proyecto.
- Reservar el área central para la operación activa.
- Acceso a programas/herramientas mediante un menú contextual inferior que se desplaza horizontalmente.
- Archivos y Analizar son accesos acordados.
- Las demás capacidades existentes deben seguir accesibles; su orden y agrupación se ajustarán sin eliminar funciones.
- El registro de actividad se genera automáticamente y no necesita un botón permanente.
- No mantener cuatro destinos de navegación como pantallas independientes; el área central cambia según la operación.

### Configuración
- Tiene identidad y composición visual propias; no copia el menú contextual del espacio de trabajo.
- Utiliza la familia de iconos lineales aprobada.
- Se accede desde el menú general, no desde la barra inferior.
- Las categorías propuestas para organizarla son Apariencia, Almacenamiento, Seguridad y Motor. El contenido exacto de cada categoría debe corresponder a capacidades reales; no presentar controles ficticios.

## 4. Automatización: criterio obligatorio

Automatizar las tareas repetitivas que sean seguras, verificables y útiles. Como mínimo, evaluar:

- Registro automático de operaciones relevantes y errores.
- Detección de cambios y estado del proyecto.
- Análisis estático y comprobaciones disponibles.
- Verificación de integridad de archivos, versiones y copias.
- Comparación de versiones.
- Comprobaciones posteriores a guardar o recuperar.
- Conciliación de operaciones interrumpidas.
- Preparación de informes claros con cobertura y limitaciones.

Separar siempre:
1. **Automático y de solo lectura:** puede ejecutarse sin pedir permiso cada vez.
2. **Automático con resultado verificable:** puede guardar metadatos de operación y resultado, siempre que no sobrescriba ni elimine datos.
3. **Requiere autorización:** aplicar reparaciones, modificar archivos, reemplazar versiones, eliminar proyectos/datos o realizar acciones irreversibles.

Una copia de seguridad puede prepararse automáticamente cuando exista una política clara, pero no debe afirmarse que está guardada fuera del navegador o descargada si no se verificó.

## 5. Salvaguardas de desarrollo

- Esta rama parte de la versión estable publicada; no modificar `main` durante el rediseño.
- No fusionar ni publicar esta rama sin revisión y autorización separadas.
- Antes de cambiar la interfaz, inventariar identificadores DOM, controladores, módulos, caché del Service Worker y pruebas que dependen de la navegación.
- Cada cambio de interfaz debe conservar el acceso a las funciones existentes.
- Añadir pruebas para navegación, accesibilidad básica, galería, menús y ausencia de desbordamiento horizontal.
- Ejecutar CI y revisar resultados. Las pruebas automatizadas no sustituyen la prueba real en Android.
- Incrementar la versión de caché del Service Worker cuando cambien recursos precargados.
- No realizar pruebas destructivas con proyectos reales.

## 6. Estado inicial observado en main

En la auditoría inicial del 2026-12-11:
- `main` está en v0.3.3 y el commit `e8348998bd54f8ad5435d70110ee390544029c04`.
- La interfaz actual tiene tres destinos inferiores: Proyectos, Trabajo y Herramientas.
- El espacio de trabajo usa cuatro pestañas superiores: Archivos, Análisis, Cambios e Historial.
- No existe todavía una pantalla general de Configuración con las categorías acordadas.
- La pantalla de proyectos muestra tarjetas en flujo vertical, no la galería horizontal solicitada.
- Ya existe un registro interno `V.log` en IndexedDB y se generan eventos para varias operaciones y errores; falta auditar su cobertura para determinar qué eventos relevantes aún no se registran.
- El Service Worker v0.3.3 usa la caché `oc-dev-0.3.3-r1` y una lista explícita de recursos precargados.

Estos hechos describen el código inspeccionado; no implican que cada función haya sido validada en el dispositivo.

## 7. Fuera de alcance sin nueva decisión

- Cambiar la arquitectura de almacenamiento o el esquema de IndexedDB.
- Reemplazar la bienvenida o su comportamiento.
- Eliminar capacidades actuales para simplificar visualmente.
- Añadir ejecución automática de código de proyectos.
- Fusionar, publicar o desplegar desde esta rama.


## 8. Implementación y validación de la rama (2026-12-11)

Los cambios siguientes se encuentran en `work/raptor-ui-redesign-2026-12-11`. No se modificó `main`, no se fusionó la rama y no se publicó una nueva versión estable.

### Interfaz implementada

- La pantalla «Mis proyectos» conserva la galería horizontal, el proyecto más reciente destacado, los indicadores de posición y la acción «Crear proyecto».
- La cabecera muestra el contexto de la pantalla: «Mis proyectos», «Inicio», «Configuración» o el nombre del proyecto abierto.
- La navegación general inferior mantiene únicamente **Inicio** y **Proyectos**.
- El espacio de trabajo conserva sus cuatro áreas: Archivos, Análisis, Cambios e Historial. El menú contextual ahora permanece fijado sobre la barra general, permite desplazamiento horizontal y no reemplaza ni elimina herramientas.
- Configuración mantiene composición propia y utiliza iconos lineales de una sola familia para Apariencia, Almacenamiento, Seguridad y Motor.
- Seguridad describe la redacción automática de patrones conocidos de credenciales. Se explican sus límites; no se inventó un interruptor ni se afirma que detecte todos los secretos.
- Se corrigió la expectativa rígida de la prueba de caché: ahora acepta cualquier revisión numérica, en lugar de exigir `r1`.

### Automatización y registro

- Se amplió el registro existente para guardar resultados de análisis estático, comparaciones de versiones, autodiagnóstico y solicitudes de protección del almacenamiento.
- Se registra la generación de copias de versión y copias completas.
- Se registra por separado el inicio de una descarga. Repetir la transición no crea eventos duplicados.
- El registro distingue explícitamente «generada», «descarga iniciada» y «verificada». No afirma que Chrome haya confirmado el guardado externo del ZIP.
- Se conserva el registro previo de creación, guardado, restauración, importación, recuperación de operaciones interrumpidas y errores.
- No se añadieron una segunda base de datos, otro motor de eventos ni automatizaciones destructivas.

### Caché PWA

La caché del Service Worker se actualizó a `oc-dev-0.3.3-r5` para evitar reutilizar recursos anteriores a estos cambios. La lista de recursos precargados mantiene los módulos actuales.

### Evidencia de pruebas automatizadas

El flujo de GitHub Actions **Raptor Engine checks**, ejecución **#1036**, sobre el commit `2dd508e31927b119c9d145842b6982e10eebf242`, terminó correctamente:

- Preparación del entorno y dependencias: superadas.
- Comprobación de sintaxis JavaScript: superada.
- Pruebas automatizadas: **213 superadas, 0 fallidas, 0 omitidas**.
- Incluye pruebas estáticas para la cabecera contextual, el menú inferior fijo y desplazable, los iconos y la descripción de seguridad, el registro de copias y la revisión dinámica del identificador de caché.

La rama continúa separada de `main`; la comparación confirma que parte del commit base `e8348998bd54f8ad5435d70110ee390544029c04` y no está detrás de `main`.

### Límites pendientes

Las pruebas de CI no equivalen a una prueba visual ni táctil en el teléfono. Todavía falta:

1. Abrir esta rama en Chrome Android y comprobar la composición en pantalla pequeña.
2. Probar el menú contextual fijo, los gestos horizontales y que no tape controles ni contenido.
3. Recorrer Inicio, Mis proyectos, un proyecto abierto, Configuración y el regreso mediante los controles y el botón Atrás de Android.
4. Ejecutar el autodiagnóstico de la aplicación y comprobar el resultado en el navegador.
5. Probar instalación/actualización de la caché `r5` y reapertura real en modo avión.
6. Revisar que los registros de copias distingan correctamente la descarga iniciada de la verificación posterior.

Por tanto, el estado actual es **CI superada; validación manual en Android pendiente**. No se considera certificada para publicación hasta completar esas comprobaciones.

## 9. Autodiagnóstico periódico y aprendizaje supervisado (2026-12-11)

### Funcionamiento implementado en la rama

- Raptor conserva el resultado del último diagnóstico en IndexedDB, en la base principal, sin crear otra base de datos.
- Si no hay un resultado reciente, programa una primera comprobación después del arranque. El intervalo configurado es de 24 horas.
- Mientras la aplicación permanece abierta, revisa si el intervalo venció cada 15 minutos; también vuelve a comprobar al recuperar visibilidad o conexión.
- La comprobación se aplaza si hay una operación activa, un borrador sin guardar, una operación de aprendizaje en curso, si el documento está oculto o si el usuario está dentro de un proyecto.
- El inicio muestra el último estado, recuento de superadas/fallidas/avisos/no comprobadas y un botón para ejecutar el diagnóstico manualmente.
- Los fallos se registran en el historial de actividad y se muestran como alerta en la pantalla principal.
- El diagnóstico automático ejecuta la batería existente de autodiagnóstico y añade comprobaciones de estructura de interfaz y desbordamiento horizontal.

### Integración con el aprendizaje

- Cada fallo nuevo se compara con lecciones reutilizables actuales e históricas mediante `findRelevantLessons` y `findHistoricalLessons`.
- Si no existe ya una observación para esa comprobación, se registra una lección reutilizable con estado **experimental** y confianza baja.
- Se conserva el detalle, la fecha, las lecciones relacionadas y los antecedentes fallidos/sustituidos encontrados.
- Los registros duplicados se evitan mediante una referencia estable por comprobación.
- El sistema no declara causas confirmadas, no verifica sus propias soluciones y no aplica reparaciones. Las lecciones solo pueden pasar a verificadas con pruebas y evidencia de verificación conforme a las reglas existentes.

### Límites deliberados

- Un navegador PWA no garantiza ejecución periódica cuando la aplicación está cerrada. El intervalo se comprueba mientras RE está abierto y se recupera al volver a abrirlo; no es un servicio de fondo permanente ni una alarma del sistema operativo.
- Las comprobaciones periódicas se posponen mientras el usuario trabaja dentro de un proyecto para no interferir con operaciones o borradores.
- Los resultados de diagnóstico no equivalen a pruebas físicas de Android, apertura en frío sin conexión, almacenamiento realmente lleno ni funcionamiento de proyectos ejecutados.
- La integración actual registra y relaciona observaciones. No genera ni aplica parches automáticamente.

### Validación automatizada

GitHub Actions, flujo **Raptor Engine checks**, ejecución **#1043**: sintaxis JavaScript superada y **217/217 pruebas superadas**. La comparación explícita con lecciones previas también quedó incluida en la ejecución #1046.

Estado: implementación inicial en rama de trabajo; pendiente nueva ejecución CI tras el último ajuste, y prueba real en Chrome Android.


## 10. Autonomía operativa aprobada (2026-12-11)

El usuario confirmó que Raptor Engine debe actuar automáticamente cuando sea necesario dentro de límites seguros y notificar lo realizado; no debe pedir autorización para cada operación rutinaria. Esta decisión sustituye la restricción anterior que exigía autorización explícita para cualquier reparación.

La política completa y los límites de cada nivel se documentan en [RAPTOR_AUTONOMY_POLICY_2026-12-11.md](./RAPTOR_AUTONOMY_POLICY_2026-12-11.md).

Resumen vinculante:
- Nivel 1: diagnósticos, investigación, comparación de lecciones, registro y otras acciones seguras de solo lectura, automáticas.
- Nivel 2: reparaciones locales expresamente permitidas, limitadas, con punto de recuperación comprobado, pruebas posteriores y reversión automática si fallan. Notificar al usuario.
- Nivel 3: autorización explícita para borrados/sobrescrituras, migraciones riesgosas, cambios de seguridad o permisos, acciones externas, publicaciones, despliegues, costes o efectos irreversibles.
- El aprendizaje no puede elevar sus permisos, modificar sus propias reglas de seguridad ni borrar auditorías.
- Una reparación aplicada no se convierte por ello en conocimiento verificado: hacen falta pruebas y evidencia independiente.
- La PWA no garantiza ejecución en segundo plano cuando está cerrada; los resultados deben persistirse y mostrarse al volver a abrirla.

**Estado real:** la rama ya contiene autodiagnóstico periódico y registro de observaciones experimentales, pero todavía no implementa un motor general de reparación autónoma. La primera implementación debe ser gradual y limitada a una reparación regenerable/reversible elegida tras auditar un problema real. No se autoriza modificar automáticamente el código de los proyectos del usuario.


## 11. Informe de recuperación preciso y consolidación (2026-12-11)

- Se añadió `V.recoverDetailed()`, que informa cuántas operaciones examinó, cuántas importaciones GitHub pudo confirmar como completadas y cuántas operaciones vencidas quedaron marcadas como interrumpidas.
- Cada resultado incluye tipo de operación, proyecto relacionado, estado y explicación. Una operación marcada como interrumpida no se presenta como reparada ni como si sus archivos hubieran sido reconstruidos.
- La reconciliación de GitHub solo confirma una importación cuando los metadatos del proyecto y su versión coinciden con la operación registrada. La confirmación no vuelve a descargar ni reescribe archivos.
- Se conserva `V.recover()` como interfaz compatible: sigue devolviendo el número de operaciones interrumpidas. El inicio de la aplicación utiliza el informe detallado para notificar resultados diferenciados.
- Se unificó la lógica transaccional compartida por `updateGitHubImport` y `heartbeatGitHubImport` en una función interna `touchGitHubImport`; las dos funciones públicas mantienen sus contratos y diferencias de error.
- Se añadieron pruebas para el informe, la idempotencia del segundo examen y la compatibilidad de la API anterior.

**Límite importante:** la recuperación general todavía no reconstruye operaciones ni repara archivos. Para operaciones no GitHub, detecta que vencieron y registra el estado interrumpido. No se debe describir esto como una reparación automática.

**Validación:** ejecución CI del commit de estos cambios pendiente al redactar esta sección. Prueba real en Chrome Android también pendiente.


## 12. Primera reparación automática delimitada

La primera reparación automática implementada en la rama es la reconciliación de un contador de versiones entero y atrasado con el historial existente. Su alcance, condiciones de bloqueo, registro de auditoría, reversión condicionada y pruebas están descritos en `docs/RAPTOR_AUTONOMY_POLICY_2026-12-11.md`.

No se reparan automáticamente contadores de tipo inválido ni historiales con metadatos ambiguos. No se modifican archivos del proyecto, blobs o instantáneas existentes. La corrección se comunica en la interfaz. La implementación no se considera validada hasta superar CI y las pruebas posteriores en Android.


## 13. Cierre técnico de la etapa y validación de la primera reparación

- Se revisó la reparación del contador de versiones y sus límites. La reparación solo eleva un contador entero atrasado hasta el máximo número de versión que puede justificarse con metadatos coherentes; nunca reduce ni reutiliza números.
- Se comprobó que la reparación se registra en IndexedDB y que un fallo del guardado posterior intenta revertirla únicamente si el historial no avanzó.
- Se completó la propagación del resultado de reparación en las restauraciones: si la corrección ocurre al crear el punto de protección previo, el resultado final de restauración conserva esa evidencia.
- La interfaz comunica la reparación al usuario en los flujos de añadir archivos, aceptar un cambio preparado, restaurar una versión y cargar una copia de versión.
- Se añadió una prueba automatizada que verifica la propagación de la reparación a través de una restauración completa.
- Los avisos de reparación no vistos se conservan en IndexedDB y se muestran al volver a abrir RE. La interfaz marca el aviso como presentado después de mostrarlo; tanto las reparaciones confirmadas como las revertidas quedan notificables.
- La CI #1078, sobre el commit `5e69da775b1d8d223a0ff25f893001939e23fc14`, terminó correctamente: sintaxis de 37 archivos JavaScript superada y **224/224 pruebas superadas, 0 fallidas y 0 omitidas**. Se añadió además un bloqueo explícito: un historial con huecos no permite reconstruir el contador automáticamente.

**Pendiente fuera de CI:** abrir la rama candidata en Chrome Android y comprobar navegación táctil, diseño, restauración, notificación de reparación, persistencia y funcionamiento sin conexión. Esta comprobación requiere ejecutar la PWA en el teléfono; CI no la sustituye. No se puede declarar cerrada la validación del dispositivo hasta ejecutar esas comprobaciones reales.

La rama permanece aislada. No se ha fusionado con `main`, publicado ni desplegado.
