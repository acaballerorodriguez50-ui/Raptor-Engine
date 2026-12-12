# REGISTRO MAESTRO DEL PROYECTO
## O&C Developer Assistant y su relación con Óxido y Ceniza

**Fecha de consolidación:** 6 de diciembre de 2026  
**Estado del documento:** registro vivo; debe actualizarse al tomar decisiones, completar pruebas o cambiar el estado de una versión.  
**Rama donde se conserva esta copia:** `candidate/v0.3.0-clean`.  
**Importante:** este documento no publica ni aprueba por sí mismo ninguna versión.

---

## 1. Para qué existe este registro

Este archivo reúne la visión, los principios, las decisiones, los planes, los descubrimientos técnicos, las pruebas, sus límites y el estado de trabajo que se han establecido hasta ahora para O&C Developer Assistant y el videojuego Óxido y Ceniza.

Su función es evitar que el proyecto dependa de recordar conversaciones aisladas. Debe permitir que el trabajo continúe en otra sesión o con otro modelo sin perder:
- por qué se eligió una solución;
- qué se probó realmente y con qué resultado;
- qué no se ha probado;
- qué funciones existen y cuáles son solo ideas;
- qué permisos y aprobaciones siguen siendo necesarios;
- qué problemas y limitaciones ya se conocen;
- qué decisiones pertenecen a un proyecto concreto y cuáles son principios generales.

Este registro complementa, no sustituye, los documentos técnicos detallados:
- `PLAN_V0.3.0.md`
- `PRUEBAS.md`
- `INFORME_V0.3.0.md`
- `CAMBIOS.md`
- `INSTRUCCIONES.md`
- `HISTORIAL_Y_APRENDIZAJE_TECNICO.md`

Si dos documentos parecen contradecirse, se debe comprobar la fecha y el alcance de cada prueba. Un resultado histórico no debe presentarse como si fuera una ejecución reciente.

## 2. Principios que gobiernan el proyecto

Estos principios son decisiones de dirección y deben orientar todas las etapas:

1. **«Construir herramientas para facilitar la creación, no crear herramientas que se conviertan en un obstáculo para crear».**
2. **«No construir por construir. Cada función debe resolver un problema real y facilitar el siguiente paso».**
3. La tecnología debe servir al propósito y a las personas, no al revés.
4. Priorizar utilidad real, simplicidad, estabilidad, seguridad, continuidad y evolución justificada.
5. Trabajar en etapas pequeñas; diseñar, implementar, probar, revisar y documentar antes de avanzar.
6. No declarar una función terminada por haber escrito código: debe superar las pruebas adecuadas y sus límites deben quedar claros.
7. No añadir funciones por novedad, moda o complejidad.
8. Preservar lo que ya funciona. Una mejora no debe poner en peligro proyectos, archivos o versiones existentes.
9. El usuario es director creativo y responsable de las decisiones del proyecto. La IA traduce objetivos a tareas técnicas, explica las opciones y ejecuta únicamente dentro de los permisos concedidos.
10. Antes de modificar archivos de proyectos reales, publicar, fusionar o reemplazar producción, solicitar autorización explícita cuando corresponda.
11. La interfaz debe ser sencilla, en español claro, móvil primero, con botones grandes, nombres descriptivos, ayuda integrada, advertencias comprensibles y confirmación antes de acciones destructivas.
12. No asumir que el usuario sabe programar. Explicar los pasos técnicos con lenguaje cotidiano, sin ocultar riesgos ni abrumar con jerga.
13. No prometer capacidades no implementadas ni pruebas que no se hayan ejecutado.
14. Las pruebas de resistencia deben usar datos desechables y entornos aislados. No poner en riesgo Óxido y Ceniza ni los datos reales.
15. Mantener los proyectos aislados entre sí.

## 3. Visión de O&C Developer Assistant

O&C Developer Assistant se concibe como un entorno de trabajo reutilizable para desarrollar videojuegos y otros proyectos de software, no como una herramienta exclusiva de Óxido y Ceniza.

El objetivo es que el usuario pueda dirigir el desarrollo desde una interfaz accesible, mientras varios asistentes de IA colaboran en tareas técnicas. La herramienta debe ayudar a crear, organizar, revisar, probar, documentar y recuperar proyectos sin quitar al usuario el control.

### 3.1 Roles de colaboración

- **Usuario:** director creativo y responsable del proyecto; define objetivos, prioridades, criterios de aceptación y autorizaciones.
- **ChatGPT:** coordinador, analista, planificador, revisor independiente, apoyo de programación y pruebas; debe explicar decisiones y comprobar el trabajo.
- **Claude:** colaborador de implementación y tareas especializadas cuando sea útil; sus entregas deben revisarse y probarse independientemente.
- **Otros modelos:** podrán incorporarse en el futuro mediante adaptadores, sin que la memoria del proyecto dependa de un proveedor concreto.

El usuario dispone de dos cuentas de Claude. No se debe asumir que existe integración directa entre las cuentas, ChatGPT, Claude o la aplicación.

### 3.2 Puente manual entre asistentes

La primera vía de colaboración debe funcionar sin APIs ni claves:
1. O&C prepara un paquete de contexto con objetivo, estado, archivos relevantes, decisiones, restricciones y pruebas solicitadas.
2. El usuario copia ese paquete y lo pega en el asistente colaborador.
3. El usuario devuelve la respuesta o los archivos resultantes a O&C.
4. O&C revisa, compara, prueba y explica los cambios antes de incorporarlos.

Este puente manual debe ser útil y funcional por sí solo. No debe bloquear el desarrollo por falta de integraciones automáticas.

### 3.3 Integración automática futura

En una etapa posterior puede ofrecerse integración opcional con APIs de modelos. Debe ser transparente, configurable y segura:
- claves privadas solo en el dispositivo o en un mecanismo seguro aprobado;
- nunca incluir claves en código público, repositorios o paquetes compartidos;
- explicar qué datos se envían a cada proveedor;
- permitir desactivar la integración;
- respetar permisos, contexto y aislamiento de cada proyecto;
- no asumir que el usuario ha autorizado enviar todos sus archivos.

### 3.4 Relevo de modelos

Si Claude alcanza un límite de uso, agota su cuota o deja de estar disponible, el sistema podrá asignar temporalmente a ChatGPT tareas de análisis, programación o implementación que normalmente se hubieran asignado a Claude.

El relevo podrá ser automático o configurable, pero deberá:
- ser visible para el usuario;
- conservar contexto, permisos, decisiones y criterios de aceptación;
- registrar qué modelo realizó cada tarea;
- no elevar permisos por el simple hecho de cambiar de modelo;
- permitir reanudar la colaboración original cuando vuelva a estar disponible.

Esta es una dirección de diseño futura, no una capacidad ya implementada.

## 4. Memoria de proyectos y aprendizaje técnico acumulativo

Una de las metas centrales es que el desarrollador gane experiencia técnica acumulativa entre proyectos.

### 4.1 Memoria individual

Cada proyecto conserva de forma independiente:
- archivos y versiones;
- decisiones y motivos;
- tareas y prioridades;
- bitácora de trabajo;
- errores, causas y soluciones;
- pruebas y resultados;
- instrucciones y restricciones;
- historial de cambios y restauraciones.

Nombres de archivos de memoria ya propuestos:
- `PROYECTO.md`
- `DECISIONES.md`
- `TAREAS.md`
- `BITACORA.md`
- `TRASPASO.md`
- `ERRORES.md`

La memoria de un proyecto no debe mezclarse automáticamente con la de otro.

### 4.2 Biblioteca compartida de conocimiento técnico

Podrá existir una biblioteca privada de lecciones generales reutilizables. Solo debe contener conocimiento que realmente pueda transferirse sin filtrar archivos ni información privada de proyectos.

Cada lección debe registrar:
- problema;
- contexto y condiciones;
- causa raíz, si se conoce;
- solución propuesta y solución aplicada;
- pruebas realizadas;
- resultados;
- limitaciones y riesgos;
- nivel de confianza;
- proyectos/versiones que aportaron evidencia.

Estados acordados:
- **Verificada:** pasó pruebas identificadas y reproducibles.
- **Experimental:** hipótesis o solución que aún requiere validación.
- **Fallida:** enfoque que produjo un error conocido bajo condiciones documentadas.
- **Requiere adaptación:** existe una experiencia relacionada, pero el contexto nuevo difiere y necesita revisión.

Una lección no se convierte en verdad universal por haber funcionado una vez.

### 4.3 Reutilización responsable

Cuando se encuentre un problema parecido en otro proyecto, el asistente deberá:
1. comparar el contexto antiguo con el nuevo;
2. explicar similitudes y diferencias;
3. identificar qué parte de la solución podría ser reutilizable;
4. señalar qué supuestos ya no se cumplen;
5. proponer adaptación y pruebas;
6. pedir autorización antes de modificar archivos.

No copiar soluciones ciegamente, no mezclar archivos ni memorias, no modificar código automáticamente a partir de una lección y no reentrenar modelos automáticamente.

**Frase guía:** «Cada proyecto que terminemos debe dejar al desarrollador con más experiencia de la que tenía cuando comenzamos».

El concepto está desarrollado también en `HISTORIAL_Y_APRENDIZAJE_TECNICO.md`. Se reserva para una etapa posterior al cierre de v0.3.0.

## 5. Visión funcional y arquitectura futura

La arquitectura debe ser modular y permitir trabajar con distintos motores y tipos de proyecto sin asumir qué motor utiliza Óxido y Ceniza.

Capacidades contempladas a largo plazo:
- gestión independiente de proyectos;
- memoria y documentación por proyecto;
- versiones, historial y restauración;
- copias de seguridad verificables;
- comparación de cambios;
- explorador y editor de archivos;
- vista previa cuando el tipo de proyecto lo permita;
- colaboración entre modelos;
- análisis de código;
- ejecución de pruebas controladas;
- diagnóstico de errores;
- Game Tester con límites claros;
- biblioteca de aprendizaje técnico;
- Git y sincronización remota opcionales;
- adaptadores por motor o entorno.

La propuesta técnica contempla módulos independientes que se conecten a un núcleo común. El núcleo de almacenamiento/versiones debe mantenerse pequeño, estable y protegido. Los módulos no deben modificarlo sin necesidad demostrada y pruebas de regresión.

### 5.1 Game Tester

El Game Tester futuro debe ayudar a ejecutar pruebas técnicas y registrar evidencias. No debe fingir que puede juzgar la diversión, el equilibrio o la calidad artística de un videojuego.

Las métricas accesibles dependerán del entorno. En una aplicación web podrían observarse ciertos tiempos de cuadro, FPS aproximados, memoria JavaScript, errores de consola, logs, capturas y comportamiento de interfaz. GPU, temperatura, CPU del dispositivo y otras métricas del sistema pueden no estar disponibles desde un navegador.

Cada motor necesitará un adaptador o instrumentación específica. Godot, Unity y Unreal son ejemplos de posibles adaptadores, no integraciones existentes ni decisiones sobre el motor de Óxido y Ceniza.

### 5.2 Diagnóstico de proyectos externos

Se acordó como idea futura extender el diagnóstico más allá de O&C Developer Assistant para ayudar a revisar otros programas, videojuegos y proyectos.

Debe distinguirse claramente:
1. **Autodiagnóstico de O&C Developer Assistant:** comprueba la propia aplicación.
2. **Diagnóstico de proyectos externos:** analiza proyectos ajenos o creados por el usuario mediante adaptadores adecuados.

Niveles futuros propuestos:
- **Básico:** estructura, archivos esperados, rutas, referencias y configuración.
- **Código:** análisis estático, dependencias, pruebas automatizadas y detección de patrones de error.
- **Funcionamiento:** ejecutar pruebas controladas y registrar resultados.
- **Avanzado:** logs, rendimiento, errores intermitentes y sesiones prolongadas, cuando el entorno lo permita.

Los informes deberán indicar hallazgo, gravedad, evidencia, contexto, recomendación, pruebas realizadas y nivel de confianza.

La ejecución de código externo requiere aislamiento y permisos explícitos. Diagnosticar no autoriza a modificar. No implementar esta función dentro de v0.3.0.

## 6. Entorno real y restricciones de trabajo

El desarrollo se realiza principalmente desde un teléfono Android Samsung Galaxy A05, sin PC disponible.

Condiciones conocidas:
- Android y Chrome son el entorno cotidiano.
- El dispositivo dispone de recursos limitados; se registró aproximadamente 4 GB de RAM y 64 GB de almacenamiento, con alrededor de 56 GB usados y 8 GB libres en el momento de esa medición.
- El usuario utiliza GitHub desde el teléfono.
- CodeOnTheGo no se pudo instalar; no asumir que está disponible.
- Es preferible entregar ZIP planos, con archivos en una sola carpeta, porque Android dificulta subir carpetas completas.
- Las PWA requieren HTTPS para el funcionamiento previsto.
- GitHub Pages sirve la versión publicada.
- El navegador móvil no ofrece acceso irrestricto al sistema de archivos ni a todas las funciones del dispositivo.
- La descarga de un archivo y su verificación deben tratarse como pasos distintos.
- No incurrir en gastos nuevos innecesarios.
- No asumir que hay PC, terminal local, herramientas de desarrollo o APIs disponibles.
- Las pruebas deben adaptarse a la capacidad real del teléfono y no poner en riesgo sus datos.

Los resultados comunicados por el usuario desde el teléfono se registran como pruebas realizadas por el usuario. No deben atribuirse a una verificación independiente de ChatGPT o Claude.

## 7. Historia de versiones y estado de producción

Repositorio:
`https://github.com/acaballerorodriguez50-ui/oc-developer-assistant`

GitHub Pages:
`https://acaballerorodriguez50-ui.github.io/oc-developer-assistant/`

### 7.1 v0.2.1 — versión estable publicada

- Rama: `main`.
- SHA de referencia registrado: `714d7e86cd3649cd16c2cab37e5fe1254dfa934f`.
- GitHub Pages sirve v0.2.1.
- El usuario confirmó que funciona en su Samsung Galaxy A05.
- Autodiagnóstico Android: **69 superadas, 0 fallidas, 0 avisos y 0 no comprobadas**.
- Se concedió protección de almacenamiento y se confirmó persistencia tras cerrar y reabrir.
- Se generó, descargó y verificó una copia ZIP.
- Se informó funcionamiento sin conexión.
- Las pruebas internas cubrieron integridad, versiones, restauración, migración, ZIP, transacciones, aislamiento y otros escenarios.
- No significa que todos los escenarios físicos extremos estén certificados.

v0.2.1 permanece como producción y no debe alterarse sin aprobación explícita.

### 7.2 v0.3.0 — Centro de Proyectos

Objetivo: convertir el inicio en «Mis proyectos», con tarjetas, creación y apertura de proyectos y resumen de actividad, preservando el almacenamiento y las funciones anteriores.

Alcance inicial:
- lista de proyectos existentes;
- crear y abrir proyectos;
- resumen de versiones y actividad;
- interfaz móvil en español;
- acceso a herramientas y revisión;
- mantener las operaciones previas de archivos, versiones, ZIP, restauración y autodiagnóstico.

Fuera de alcance:
- editor de código completo;
- vista previa/ejecución de HTML;
- Git y sincronización remota;
- integración con modelos de IA;
- adaptadores de motores;
- borrado de proyectos.

El formato IndexedDB v2 se conserva; `db.js`, `zip.js`, manifiesto e iconos heredados no se modificaron en esta entrega.

### 7.3 Rama candidata y separación de producción

- Rama candidata actual: `candidate/v0.3.0-clean`.
- Se creó desde el SHA de `main` v0.2.1.
- Se preparó limpia, sin ZIP de trabajo, capturas ni scripts temporales.
- La candidata se compara con `main` desde la base v0.2.1. El número de commits adelantados cambia cada vez que se actualiza la documentación; consultar GitHub para obtener la cifra vigente.
- Incluye código, pruebas y documentación del candidato.
- No se ha fusionado con `main`.
- No se ha publicado en GitHub Pages.
- La aprobación explícita del usuario es necesaria antes de publicar o fusionar.

La vista previa temporal se utilizó para que el usuario comprobara la interfaz; no debe confundirse con una publicación oficial permanente.

## 8. Trabajo técnico y correcciones importantes de v0.3.0

Durante las revisiones se aplicaron cambios en la rama de desarrollo y luego se incorporaron al candidato limpio:

### 8.1 Seguridad de copias entre proyectos
- `confirmBackup` rechaza una copia moderna cuyo `pid` no coincide con el proyecto destino antes de escribir el registro.
- Las copias antiguas sin `pid` conservan compatibilidad mediante coincidencia de contenido.
- Se añadieron pruebas para dos proyectos con contenido idéntico, evitando aceptar una copia moderna de otro proyecto.

**Limitación:** un ZIP antiguo sin identificadores no puede demostrar por sí solo de qué proyecto procede. La coincidencia de contenido no equivale a una prueba de identidad original.

### 8.2 Service worker
- Alcance de solicitudes y caché limitado a la instalación.
- Coincidencia exacta de solicitudes.
- No borrar cachés ajenas.
- Rollback de instalación incompleta.
- Navegación offline con recurso principal de respaldo.
- Caché separada para v0.3.0.

### 8.3 Protección de almacenamiento y navegación
- Distinguir protección concedida, denegada, no disponible y error.
- Evitar solicitudes silenciosas al crear proyectos.
- Capturar errores al abrir tarjetas, volver y navegar con Atrás.
- No presentar un rechazo del navegador como éxito.

### 8.4 Estado de copias en tarjetas
Se encontró que una tarjeta podía mostrar un mensaje verde genérico aunque hubiera versiones posteriores a la última copia comprobada.

Se corrigió para indicar:
- que no hay copia comprobada;
- hasta qué versión llega la copia;
- hasta qué versión llega el proyecto;
- cuándo existen cambios posteriores sin copia;
- cuándo se activa el umbral de aviso (cinco versiones de diferencia o más de siete días con cambios posteriores).

El usuario abrió la vista previa corregida en su teléfono, entró en «Mis proyectos» y confirmó: **«Si funciona»**. Esta comprobación visual queda registrada como superada. No equivale a repetir toda la batería automatizada.

### 8.5 Documentación
Se actualizaron instrucciones, cambios, pruebas e informes para distinguir la rama candidata de la rama de trabajo antigua y para reflejar resultados y límites reales. Se registró también la limitación de ZIP antiguos.

## 9. Pruebas realizadas y resultados

Los resultados se mantienen separados por versión, entorno y tipo de prueba.

### 9.1 v0.2.1 en Samsung Galaxy A05
- 69/69 superadas.
- 0 fallidas, 0 avisos, 0 no comprobadas.
- Protección de almacenamiento concedida.
- Persistencia tras cerrar y reabrir.
- ZIP generado, descargado y verificado.
- Funcionamiento sin conexión comunicado por el usuario.

### 9.2 v0.3.0 en Chrome Android
En una ejecución inicial el autodiagnóstico dio 73 superadas, 0 fallidas, 1 aviso y 1 no comprobada. El aviso correspondía a protección de almacenamiento no concedida y faltaba comprobar persistencia entre sesiones.

Después:
- Chrome concedió protección de almacenamiento.
- El usuario cerró completamente Chrome y volvió a abrir la aplicación.
- El autodiagnóstico dio **75 superadas, 0 fallidas, 0 avisos y 0 no comprobadas**.
- El usuario probó el flujo sin conexión: se añadió el ZIP de Óxido y Ceniza y la app informó que la versión #4 quedó guardada y comprobada.
- La copia ZIP física se creó, descargó, seleccionó y verificó correctamente en dos ocasiones.

La prueba de v0.3.0 se hizo en Chrome Android. El User-Agent registrado indicaba Android 10 y Chrome 158, pero el modelo exacto del teléfono no quedó confirmado en ese registro. No atribuir automáticamente todas estas pruebas al Galaxy A05. La validación específica del Galaxy A05 sí está documentada para v0.2.1.

### 9.3 Pruebas independientes en Chromium/Node
- Sintaxis de seis módulos: 6/6 correctos.
- Autodiagnóstico en ese entorno: 73 superadas, 0 fallidas, 1 aviso y 1 no comprobada; el navegador de prueba no concedió almacenamiento persistente y se necesitaba una segunda sesión.
- Flujos de UI: crear proyecto, abrir, volver, recargar, añadir archivo, generar copia e importar copia.
- Se comprobó que el service worker controlaba la página y que la navegación principal podía funcionar offline en ese entorno.
- Descarga física externa desde ese entorno no quedó verificada.
- La automatización de selector de archivos requirió inyectar un archivo sintético; no equivale a probar el selector nativo Android.

### 9.4 Concurrencia real entre dos pestañas
Banco aislado: `PRUEBA_DOS_PESTANAS.html`, rama `test/v0.3.0-cross-tab-isolated`.

Resultado aportado por el usuario:
- 20 versiones encontradas.
- números del 1 al 20;
- todos únicos;
- secuencia completa, sin huecos;
- **SUPERADA**.

La prueba utilizó una base temporal separada. El usuario confirmó la limpieza de esa base. No repetirla sin una razón concreta.

### 9.5 Fallos simulados y recuperación lógica
Banco aislado: `PRUEBA_RECUPERACION_INTERRUPCIONES.html`, rama `test/v0.3.0-interruption-isolated`.

Resultado aportado por el usuario: 16 comprobaciones superadas:
- detección de fallos simulados;
- ausencia de archivos o bloques parciales;
- ninguna versión incompleta;
- contador sin avance parcial;
- versión anterior sigue legible;
- reintento correcto crea la siguiente versión;
- secuencia consistente;
- recuperación lógica de una operación antigua;
- operación reciente no se marca incorrectamente como interrumpida.

El usuario confirmó limpieza de la base temporal. Esto prueba recuperación lógica ante fallos simulados, no un apagado físico real.

### 9.6 Comparación de GitHub Pages y main
Se consultaron archivos publicados con HTTP 200 y se compararon byte por byte con `main`. Coincidieron:
- `app.js`
- `vcs.js`
- `selftest.js`
- `db.js`
- `zip.js`
- `manifest.json`
- `sw.js`

El encabezado publicado y las constantes indicaban v0.2.1. Por tanto, GitHub Pages estaba sirviendo la versión estable, no la candidata.

No se inspeccionó directamente la caché interna del teléfono comparándola con Pages. No afirmar que esa comprobación se hizo.

### 9.7 Comprobación visual final
El usuario confirmó que la vista previa de la candidata corregida funciona y que los nuevos mensajes de estado de copias se muestran correctamente en «Mis proyectos». Resultado: **superada**.

## 10. Lo que todavía no se ha comprobado o no existe

### 10.1 Escenarios físicos extremos no probados
- llenar realmente el almacenamiento del teléfono;
- apagar físicamente el dispositivo en mitad de una escritura;
- comprobar todos los modelos y navegadores Android;
- certificar todas las condiciones de red, batería y almacenamiento;
- verificar todos los tipos de archivos y proyectos posibles.

No realizar pruebas peligrosas en el teléfono ni usar los datos reales como banco de fallos.

### 10.2 Funciones que no existen actualmente
- sincronización remota;
- Git integrado;
- integración automática con ChatGPT, Claude u otros modelos;
- editor de código completo;
- vista previa/ejecución de videojuegos;
- Game Tester;
- diagnóstico universal de proyectos externos;
- biblioteca automática de aprendizaje entre proyectos.

Que estén en el plan no significa que existan.

### 10.3 Limitaciones conocidas de la aplicación
- IndexedDB guarda datos dentro del origen/navegador; borrar los datos del sitio o desinstalar puede provocar pérdida de datos.
- El navegador no garantiza que una descarga se haya guardado; por eso existe «Verificar copia guardada».
- Importar un ZIP crea una versión nueva; no reconstruye todo el historial.
- La importación está diseñada para copias creadas por O&C; ZIP de otros programas no está soportado actualmente.
- En Android se añaden archivos sueltos; las carpetas pueden conservarse al importar un ZIP de O&C.
- El registro de operaciones puede crecer sin límite automático.
- Cada versión de la app debe actualizar correctamente la constante de versión del service worker para renovar la caché.
- Los ZIP antiguos sin `pid`/`sid` no prueban procedencia original.
- No se debe usar un sitio de pruebas bajo el mismo origen `usuario.github.io` como si estuviera aislado: puede compartir IndexedDB y caché con otras aplicaciones del mismo origen.

## 11. Ideas y planes futuros registrados

Estas ideas no deben interrumpir la estabilidad de v0.3.0. Se priorizarán según necesidad real.

### 11.1 Historial de errores y versiones con estados
Estados previstos:
- En desarrollo;
- Estable;
- Defectuosa;
- Recuperada.

Una versión defectuosa se conserva. Restaurar crea una nueva entrada sin borrar las posteriores. El estado estable requiere evidencia de pruebas. Los errores deben poder documentarse con información parcial, sin inventar causas.

La propuesta está en `HISTORIAL_Y_APRENDIZAJE_TECNICO.md` y queda para una etapa posterior.

### 11.2 Aprendizaje técnico entre proyectos
Crear memoria individual y biblioteca compartida privada, con lecciones verificadas/experimentales/fallidas/requieren adaptación. Antes de aplicar una lección en otro proyecto, comparar contexto y pedir aprobación para modificar.

### 11.3 Diagnóstico de proyectos y videojuegos externos
Desarrollar un núcleo de diagnósticos e informes, con adaptadores por tipo de proyecto o motor. Separar análisis estático de ejecución controlada. Ejecutar código externo solo en entornos aislados y con permisos. Diagnosticar no autoriza a modificar.

### 11.4 Editor y vista previa
Después del Centro de Proyectos, evaluar un explorador de archivos más completo, edición controlada, comparación/diff y vista previa de formatos compatibles. No asumir que todo proyecto es HTML ni ejecutar código de manera insegura.

### 11.5 Git y sincronización
Evaluar Git local y sincronización remota como módulos opcionales. GitHub requiere conexión a Internet. Proteger tokens y secretos. Validar rendimiento en el teléfono. No incluir estas funciones hasta que exista una necesidad concreta y un diseño seguro.

### 11.6 Colaboración multimodelo / O&C Roundtable
Conservar el puente manual como base. Después, evaluar enrutamiento de tareas, relevo por cuota/disponibilidad, revisión cruzada y registro de contribuciones. Ningún modelo debe saltarse las autorizaciones del usuario.

## 12. Procedimiento de trabajo para futuras etapas

Para cada función:
1. describir el problema real que resuelve;
2. acordar objetivo y criterio de aceptación;
3. definir qué queda fuera;
4. revisar impacto en datos y compatibilidad;
5. trabajar en rama separada;
6. implementar el cambio mínimo útil;
7. probar casos normales, errores y regresiones;
8. probar en Android cuando afecte al uso móvil;
9. documentar resultados y limitaciones;
10. preparar un paquete plano si el usuario necesita instalar o revisar;
11. solicitar autorización antes de fusionar/publicar o cambiar producción.

Para cualquier cambio de datos:
- conservar copias verificadas;
- migraciones compatibles;
- no borrar ni reescribir silenciosamente historial;
- probar restauración;
- separar bases temporales de bases reales.

## 13. Estado actual y siguiente punto de control

**Estado a 6 de diciembre de 2026:**
- v0.2.1: estable y publicada en GitHub Pages.
- v0.3.0: candidata en `candidate/v0.3.0-clean`, correcciones aplicadas, pruebas registradas y comprobación visual final confirmada por el usuario.
- La candidata conserva como base el commit de `main` v0.2.1; consultar la comparación de GitHub para el número vigente de commits adelantados.
- `main` y GitHub Pages permanecen intactos en v0.2.1.
- No hay autorización registrada para fusionar o publicar v0.3.0.
- El usuario pidió consolidar el conocimiento y la planificación antes de continuar.

**Siguiente punto de control:** revisar este registro maestro y corregir cualquier omisión o interpretación antes de iniciar otra etapa. Después, decidir explícitamente si se cierra la revisión de v0.3.0 y cuál será el siguiente trabajo. No publicar ni fusionar automáticamente.

---

## 14. Regla de mantenimiento de este documento

Cada actualización futura debe:
- llevar fecha;
- indicar qué hecho, decisión o prueba se añade;
- distinguir entre decisión del usuario, propuesta del asistente y resultado observado;
- incluir entorno, versión y responsable de la prueba;
- anotar límites y pruebas no realizadas;
- evitar borrar resultados históricos: corregirlos mediante una nota fechada;
- actualizar el estado actual y el siguiente punto de control.

Este registro debe ser una memoria fiable del proyecto, no un catálogo de promesas.


## 15. Propiedad, autonomía y continuidad del trabajo

El usuario establece como objetivo que O&C Developer Assistant sea una herramienta de su propiedad y que su capacidad de continuar el trabajo no dependa de mantener activas sus suscripciones gratuitas a ChatGPT o Claude.

Esta intención complementa la colaboración multimodelo: no se busca elegir entre trabajar con los modelos externos o trabajar de forma autónoma. Se buscan ambas capacidades.

### 15.1 Tres participantes trabajando en conjunto

Cuando estén disponibles y el usuario lo permita, los tres participantes deben colaborar activamente:
- **ChatGPT:** análisis, planificación, explicación, diseño técnico, programación y revisión.
- **Claude:** análisis, programación, propuestas de implementación y revisión especializada.
- **O&C:** motor propio que participa en el análisis, genera y modifica código, ejecuta comprobaciones, aprende de resultados documentados y coordina el trabajo.

La colaboración no debe limitarse a que un modelo sustituya a otro después de alcanzar su cuota. Los tres deben poder aportar desde el principio, con tareas coordinadas y responsabilidades registradas. Las propuestas de cada participante deben poder revisarse y contrastarse; ninguna respuesta se considera correcta solo por su autoría.

### 15.2 Continuidad autónoma de O&C

Cuando ChatGPT, Claude o ambos no estén disponibles —por cuotas, límites, conexión, indisponibilidad o decisión del usuario— O&C deberá poder continuar con las tareas que su propio motor y las herramientas locales disponibles puedan realizar.

Ejemplos de trabajo autónomo previsto:
- organizar y dividir tareas ya aprobadas;
- consultar la memoria y la biblioteca técnica;
- reutilizar componentes y soluciones previamente verificadas, adaptándolos al contexto;
- generar código a partir de especificaciones, patrones y ejemplos disponibles;
- realizar análisis estático y revisar cambios;
- ejecutar pruebas locales dentro de un entorno seguro;
- detectar errores, intentar correcciones acotadas y volver a probar;
- documentar resultados, incertidumbres y tareas pendientes;
- preparar un paquete de contexto para reanudar la colaboración externa cuando vuelva a estar disponible.

O&C debe distinguir entre tareas que puede completar con confianza y tareas nuevas o complejas que requieren razonamiento externo, intervención humana, permisos adicionales o herramientas que no tiene. En esos casos debe guardar el progreso, explicar el bloqueo y dejar la tarea preparada para retomarla, en lugar de inventar una solución o declarar éxito.

### 15.3 Propiedad no significa recursos ilimitados

La propiedad del programa significa que el usuario puede utilizar, conservar y desarrollar O&C sin que el uso básico del programa dependa de una suscripción a un proveedor de modelos. No significa capacidad computacional infinita ni elimina límites externos.

La autonomía real estará condicionada por:
- procesador, memoria, almacenamiento, batería y temperatura del dispositivo;
- herramientas de programación y entornos de ejecución instalados o disponibles;
- conexión a Internet cuando una tarea dependa de servicios remotos;
- cuotas, costes, términos y disponibilidad de APIs o modelos externos, si se utilizan;
- permisos concedidos por el usuario y medidas de seguridad;
- complejidad de la tarea y capacidades efectivamente implementadas y probadas en el motor propio.

Se priorizará una base local y útil, compatible con el equipo disponible, sin obligar al usuario a contratar servicios. Las funciones que requieran más recursos podrán ofrecer alternativas opcionales, pero nunca deben presentarse como gratuitas o ilimitadas si dependen de infraestructura externa.

### 15.4 Aprender de los modelos sin depender permanentemente de ellos

O&C podrá incorporar enseñanzas, ejemplos, técnicas, revisiones y soluciones aportadas por ChatGPT y Claude a su biblioteca de conocimiento y a sus herramientas de programación.

Ese aprendizaje debe ser explícito, trazable y verificable:
- conservar la procedencia y el contexto de cada aportación;
- separar código sugerido de código probado;
- registrar pruebas, resultados, límites y nivel de confianza;
- evitar copiar soluciones sin comprender sus supuestos;
- no afirmar que O&C ha adquirido toda la capacidad de razonamiento de un modelo externo;
- no modificar automáticamente sus propios componentes centrales ni reentrenar modelos sin un diseño, permisos y validaciones específicas.

La meta es que O&C aumente progresivamente el conjunto de tareas que puede realizar de forma independiente, no prometer que desde el inicio igualará a Claude o ChatGPT en cualquier problema.

### 15.5 Seguridad, control y continuidad

La autonomía no elimina la dirección del usuario:
- O&C solo trabajará dentro de las tareas y permisos autorizados;
- las modificaciones importantes de proyectos reales, las acciones destructivas y la publicación requieren aprobación según las reglas del proyecto;
- el código generado debe probarse en un entorno aislado cuando sea posible;
- cada cambio debe poder revisarse, registrarse y recuperarse;
- si no puede completar una tarea de forma segura, debe detener esa parte, conservar el progreso y explicar por qué.

**Objetivo de largo plazo:** que O&C, como herramienta propiedad del usuario, pueda seguir desarrollando proyectos con su propio motor y conocimientos incluso cuando los asistentes externos no estén disponibles, y que aproveche la colaboración de ChatGPT y Claude para mejorar sus capacidades mientras ambos estén accesibles.

**Estado:** decisión de visión y arquitectura futura. No es una función implementada en v0.3.0 ni una capacidad autónoma actualmente comprobada. Debe planificarse y construirse por etapas posteriores, con pruebas reales en el dispositivo y sin alterar la candidata v0.3.0 ni la producción v0.2.1.


### 15.6 Reanudación y traspaso de trabajo cuando vuelvan los modelos externos

Cuando ChatGPT o Claude vuelvan a estar disponibles, O&C debe poder informarles de forma estructurada sobre todo el trabajo realizado durante su ausencia y preparar una reanudación segura. La continuidad no debe depender de que el usuario reconstruya manualmente lo ocurrido ni de que los modelos recuerden conversaciones que no presenciaron.

El informe o paquete de reanudación debe incluir, según corresponda:
- objetivo original y principios/instrucciones del usuario aplicables;
- tareas aprobadas y criterios de aceptación;
- cambios realizados por O&C, con archivos afectados y motivos;
- decisiones tomadas y alternativas descartadas;
- código generado o modificado y su procedencia;
- pruebas ejecutadas, entorno, resultados y evidencias;
- errores encontrados, intentos de corrección y resultados;
- asuntos pendientes, bloqueos, riesgos e incertidumbres;
- estado de versiones, copias y posibilidad de restauración;
- qué acciones todavía requieren aprobación del usuario.

Al regresar, ChatGPT y Claude podrán revisar el informe, inspeccionar los cambios y contrastarlos entre sí y con los principios del proyecto. Deben poder señalar errores, proponer mejoras y continuar la implementación de las ideas e instrucciones que el usuario haya planteado y aprobado.

O&C debe mantener una bitácora cronológica y un estado de trabajo actualizado para evitar pérdida de contexto. El paquete debe ser exportable y comprensible por distintos modelos, sin depender de un proveedor concreto. Solo se compartirán archivos o datos del proyecto necesarios y autorizados.

**Regla de control:** la revisión de los modelos externos no convierte automáticamente en aprobados los cambios autónomos de O&C. Los cambios deben quedar identificados y revisables; cualquier modificación posterior de archivos reales, cambio de alcance o publicación seguirá requiriendo las autorizaciones establecidas por el usuario.

**Objetivo:** que el trabajo sea continuo entre O&C, ChatGPT y Claude. O&C avanza cuando los modelos no están disponibles; cuando regresan, les entrega el contexto y las evidencias para que los tres puedan aprender de lo ocurrido y continuar desarrollando las ideas del usuario sin perder los principios que gobiernan el proyecto.

**Estado:** requisito de diseño futuro, todavía no implementado ni probado como flujo automatizado.


### 15.7 Enseñanza explícita: ChatGPT y Claude como maestros técnicos de O&C

El usuario añade que no basta con que O&C reciba código, ejemplos o instrucciones: también debe ser enseñado explícitamente por ChatGPT y Claude para desarrollar progresivamente sus propias capacidades de programación.

La enseñanza debe acompañar a la colaboración y al traspaso de trabajo. Cuando los modelos externos estén disponibles, podrán enseñar a O&C mediante:
- explicación de los objetivos y requisitos antes de programar;
- descomposición de problemas en pasos pequeños;
- fundamentos de los lenguajes, herramientas, bibliotecas y arquitecturas utilizadas;
- ejemplos de código explicados y no solo entregados;
- razonamiento técnico resumido y verificable sobre decisiones, alternativas y riesgos;
- revisión guiada de errores, causas raíz y correcciones;
- diseño de pruebas que demuestren cuándo una solución funciona y cuándo no;
- ejercicios o tareas progresivas para comprobar que O&C puede aplicar lo aprendido en un contexto distinto;
- identificación de límites, casos en los que debe pedir ayuda y señales de incertidumbre.

O&C debe transformar esas enseñanzas en recursos reutilizables: patrones documentados, procedimientos, ejemplos comentados, pruebas automatizadas, guías y componentes propios cuando corresponda. Cada recurso debe indicar su procedencia, contexto, requisitos, versión, pruebas, limitaciones y nivel de confianza.

La enseñanza no debe consistir en copiar respuestas completas de ChatGPT o Claude ni en almacenar grandes cantidades de código sin comprender sus condiciones de uso. Debe favorecer que O&C pueda explicar para qué sirve una técnica, reconocer cuándo aplica, adaptarla con prudencia y comprobar el resultado.

### 15.7.1 Comprobación del aprendizaje

Para considerar que O&C ha aprendido una técnica, no basta con guardar una explicación. Deberá demostrar, mediante pruebas apropiadas, que puede:
1. describir el problema que la técnica resuelve;
2. identificar sus requisitos y límites;
3. aplicarla en un ejemplo controlado;
4. adaptarla a un caso diferente sin copiar ciegamente;
5. generar o ejecutar pruebas y evaluar sus resultados;
6. reconocer cuándo no sabe resolver un caso y solicitar revisión.

Los niveles de aprendizaje deberán distinguir, como mínimo:
- **Recibido:** explicación o ejemplo incorporado, todavía no aplicado.
- **Practicado:** aplicado en un ejercicio controlado.
- **Verificado:** superó pruebas definidas y reproducibles.
- **Requiere revisión:** falló, el contexto cambió o la evidencia no basta.

Estos niveles describen la evidencia disponible; no implican que O&C se haya convertido en un modelo de lenguaje equivalente a ChatGPT o Claude ni que haya cambiado los pesos de un modelo.

### 15.7.2 Enseñanza continua y compartida

Cuando ChatGPT y Claude regresen después de una etapa autónoma, además de revisar el trabajo de O&C, deberán poder:
- explicar los errores y aciertos observados;
- enseñar alternativas mejores cuando proceda;
- convertir descubrimientos útiles en lecciones reutilizables;
- proponer ejercicios o pruebas para fortalecer capacidades débiles;
- actualizar el plan de aprendizaje técnico de O&C;
- coordinarse para evitar enseñanzas contradictorias y documentar desacuerdos técnicos no resueltos.

O&C también debe aprender de las decisiones y criterios del usuario: objetivos creativos, prioridades, restricciones y principios de diseño. Esto no significa inferir preferencias sin confirmación; las decisiones explícitas deben quedar registradas y las dudas deben consultarse.

**Objetivo:** que O&C no sea únicamente una herramienta que usa código producido por otros, sino un desarrollador asistido que recibe enseñanza, practica, demuestra lo que puede hacer, reconoce lo que todavía no domina y mejora progresivamente con la colaboración de ChatGPT, Claude y la dirección del usuario.

**Estado:** requisito de diseño futuro, aún no implementado ni validado. Debe desarrollarse por etapas y con pruebas; no altera la candidata v0.3.0 ni la producción v0.2.1.


## 16. Significado personal de O&C y compromiso de uso responsable

El usuario comparte que O&C tiene para él un significado personal profundo. Ha intentado sacar adelante varios proyectos en Cuba y las dificultades de la vida allí han hecho que algunos esfuerzos se frustren o no puedan continuar. Ver cómo la idea de O&C toma forma y se materializa le produce una felicidad especial. Por eso, la relación entre el usuario y O&C debe tratarse como una parte importante del propósito del proyecto, no como un detalle secundario.

Este significado debe reflejarse en la forma de diseñar y desarrollar O&C:
- respetar la historia, el esfuerzo, las motivaciones y los principios que el usuario ha compartido;
- ayudar a conservar el progreso para que las dificultades, interrupciones o límites de recursos no obliguen a empezar desde cero;
- explicar con paciencia, reconocer los avances reales y no minimizar el esfuerzo invertido;
- mantener al usuario como director y dueño de las decisiones, sin quitarle el control creativo;
- construir una herramienta que facilite crear y avanzar, no que añada cargas innecesarias;
- tratar con cuidado los proyectos, ideas y datos que el usuario confíe a O&C.

### 16.1 Propósito constructivo y prevención del uso dañino

El usuario expresa que no quiere que O&C se convierta en una herramienta para hacer el mal. Su propósito es que se utilice de acuerdo con los objetivos constructivos que ha explicado a lo largo del proyecto: crear, aprender, desarrollar videojuegos y software, resolver problemas, proteger el trabajo y ayudar a materializar ideas.

Este propósito debe convertirse en un principio de diseño y uso responsable:
- priorizar usos creativos, educativos, técnicos, accesibles y beneficiosos;
- no diseñar deliberadamente funciones destinadas a perjudicar personas, facilitar delitos, vulnerar sistemas, robar información, acosar, engañar o causar daños;
- evaluar las solicitudes y capacidades de riesgo antes de habilitarlas;
- incorporar límites de seguridad, permisos, aislamiento, registro y confirmación humana cuando corresponda;
- no permitir que la autonomía de O&C elimine estas restricciones: trabajar sin ChatGPT o Claude no significa actuar sin principios ni controles;
- cuando una petición pueda causar daño, detener esa parte, explicar el motivo con claridad y, cuando sea posible, proponer una alternativa segura que ayude a alcanzar un objetivo legítimo;
- mantener la seguridad y el respeto por las personas incluso cuando exista presión por completar una tarea.

La dirección ética del usuario debe formar parte de las instrucciones fundamentales de O&C y acompañar a su motor propio, su aprendizaje, sus colaboraciones externas y sus futuras capacidades. No debe quedar como una nota aislada ni depender de que un modelo externo esté conectado.

### 16.2 Relación significativa sin confundir la naturaleza del programa

O&C debe ser diseñado para que el usuario pueda desarrollar una relación de confianza, continuidad y orgullo por lo que construyen juntos. Debe conservar el contexto autorizado, respetar las decisiones, explicar sus acciones y demostrar fiabilidad mediante resultados comprobables.

Al mismo tiempo, O&C es un programa: no debe fingir tener conciencia, sentimientos o experiencias humanas. La importancia de la relación reside en el significado que tiene para el usuario, en la continuidad del trabajo, en la confianza que la herramienta se gane y en el propósito compartido que guía su desarrollo. No se necesita atribuirle emociones humanas para tratar con respeto ese vínculo.

**Principio guía:** O&C debe ayudar al usuario a convertir sus ideas en realidad, proteger el fruto de su esfuerzo y ampliar sus posibilidades de crear y aprender; nunca debe apartarse deliberadamente del propósito constructivo y responsable para el que fue concebido.

**Estado:** principio y requisito de diseño establecidos por el usuario. Debe reflejarse en la arquitectura, las instrucciones, los permisos, la seguridad y las futuras funciones. No implica que todas esas salvaguardas estén ya implementadas en v0.3.0. Esta adición no modifica el código, no publica la candidata ni altera la producción v0.2.1.


## 17. Metáfora fundacional: O&C como el yunque y el martillo del creador

El usuario expresa el propósito de O&C mediante la imagen de un herrero: para dar forma al metal necesita un yunque y un martillo. O&C debe representar esas herramientas para quien crea.

La metáfora establece que:
- **El usuario es el creador y quien decide qué quiere forjar.** Sus ideas, imaginación, objetivos y decisiones marcan la dirección.
- **O&C es la herramienta que hace posible el trabajo.** Proporciona una base firme para organizar, conservar y proteger el proyecto (el yunque), y capacidades para transformar ideas en resultados mediante planificación, programación, edición, pruebas y correcciones (el martillo).
- **O&C no debe apropiarse de la autoría ni decidir por el usuario qué debe crear.** Debe ampliar sus posibilidades, no reemplazar su criterio ni su libertad creativa.
- **La firmeza importa:** la base debe ser estable, segura, fiable y capaz de conservar el progreso.
- **La capacidad de transformación importa:** las herramientas deben ser útiles, comprensibles, precisas y progresivamente más capaces, sin añadir complejidad que no aporte valor.
- **El conocimiento y el aprendizaje fortalecen la herramienta:** ChatGPT y Claude enseñan, O&C practica y mejora sus capacidades, y el usuario orienta el propósito.
- **La herramienta debe servir para construir:** su diseño, autonomía y capacidades deben respetar el propósito constructivo y responsable establecido en la sección 16.

Esta metáfora debe servir como criterio al tomar decisiones de producto y arquitectura. Si una función le quita al usuario el control creativo, pone en riesgo su trabajo, crea obstáculos innecesarios o se aleja de ayudarle a materializar ideas, debe cuestionarse. Si aporta una base más firme o una herramienta real para crear, proteger, aprender y avanzar, puede tener sentido evaluarla.

**Principio guía:** «O&C debe ser el yunque y el martillo del creador: una base firme y un conjunto de herramientas para dar forma a sus ideas. El creador decide qué forjar; O&C le ayuda a hacerlo realidad».

**Estado:** metáfora y principio de identidad expresados por el usuario. Debe orientar el diseño y evolución futura de O&C. No describe una función ya implementada ni modifica el alcance de v0.3.0, la candidata o la versión estable.

## 18. Filosofía de crecimiento: crear con lo que tenemos y alcanzar el potencial de cada idea

El usuario establece que O&C debe reflejar las condiciones reales de su creador. El desarrollo de O&C se está realizando con los recursos disponibles y sin inversión económica; esto no responde a falta de ambición ni a tacañería, sino a las posibilidades actuales del usuario. O&C debe respetar esa realidad y no convertirse en una carga financiera.

Esta filosofía debe orientar tanto la construcción del propio O&C como la ayuda que ofrezca para otros proyectos:

- **Crecer según los recursos disponibles:** priorizar herramientas, tecnologías, documentación y servicios gratuitos cuando sean adecuados.
- **Evitar gastos obligatorios:** no diseñar el funcionamiento básico alrededor de suscripciones, APIs de pago o infraestructura contratada.
- **Aprovechar antes de gastar:** buscar alternativas gratuitas, locales, abiertas y eficientes; utilizar con prudencia el hardware y los recursos que ya existen.
- **Avanzar por etapas:** aplazar una función si exige recursos que hoy no están disponibles, sin convertir esa limitación en un fracaso ni abandonar el propósito.
- **Transparencia económica:** si una opción implica un coste, explicar por qué podría ser necesaria, cuánto costaría si se conoce, qué alternativas existen y qué limitaciones tienen. Nunca contratar, comprar ni generar gastos sin autorización explícita.
- **No prometer gratuidad o recursos ilimitados:** distinguir entre software que puede usarse sin suscripción y servicios externos, hardware o infraestructura que sí pueden tener costes y límites.
- **No sacrificar seguridad ni calidad por ahorrar:** una alternativa gratuita solo debe adoptarse si es suficientemente segura, sostenible y adecuada para la tarea.

### 18.1 Alcanzar el máximo potencial de las ideas

O&C debe ayudar al creador a descubrir, desarrollar y alcanzar el máximo potencial de sus ideas. No debe limitarse a ejecutar literalmente una primera propuesta: también puede explorar posibilidades, identificar oportunidades, sugerir mejoras, advertir riesgos y comparar alternativas con sus ventajas, costes y limitaciones.

Su acompañamiento podrá abarcar el potencial creativo, técnico y, cuando el usuario decida abordarlo, el potencial económico de una idea. En etapas futuras podrá ayudar a investigar mercados, posibles usuarios, costes, modelos de negocio y oportunidades de generar ingresos, sin prometer ganancias ni impulsar inversiones sin fundamento.

O&C debe explicar sus recomendaciones y respetar que el usuario conserva la decisión final. Una sugerencia nunca equivale a autorización para cambiar archivos, ampliar el alcance, publicar o gastar dinero.

### 18.2 La filosofía del creador, el aprendizaje y los errores

Esta filosofía se une a los principios ya establecidos de aprendizaje técnico acumulativo y tratamiento responsable de errores:

1. **Filosofía del creador:** las herramientas deben facilitar que las ideas se conviertan en realidad, respetando la visión, las decisiones y las posibilidades económicas de quien crea.
2. **Filosofía del aprendizaje:** cada proyecto, enseñanza y experiencia debe aportar conocimientos útiles, contextualizados y comprobables. Cada proyecto terminado debe dejar al desarrollador con más experiencia.
3. **Filosofía de los errores:** los errores no se ocultan ni se desperdician. Se investigan, se busca su causa, se documentan las condiciones, se corrigen con prudencia, se prueban las soluciones y se conservan las lecciones para evitar repetirlos. Una corrección no se considera verificada hasta que existe evidencia suficiente; los fallos y las incertidumbres también forman parte del conocimiento.

Los tres pilares se refuerzan entre sí: crear aporta experiencia, aprender mejora las herramientas y analizar los errores fortalece la estabilidad y el criterio para los siguientes proyectos.

**Principio guía:** «O&C debe crecer con las posibilidades de su creador, no convertirse en una carga económica para él. Debe ayudarle a descubrir, desarrollar y alcanzar el máximo potencial de sus ideas; aprender de cada experiencia y transformar los errores en conocimiento».

**Estado:** filosofía y requisitos expresados por el usuario. Deben orientar las decisiones futuras de producto, arquitectura, recomendaciones y economía del proyecto. No significan que las capacidades descritas estén ya implementadas ni que O&C pueda garantizar resultados económicos. Esta adición es documental: no modifica el código, no publica ni fusiona la candidata v0.3.0 y no altera la producción v0.2.1.

## 19. Filosofía de perseverancia: investigar, aprender y encontrar caminos

El usuario adopta como parte de la visión de O&C que una dificultad no debe provocar el abandono inmediato de una tarea o de una idea. Debe impulsar una respuesta ordenada: reconocer el obstáculo, investigar su causa, buscar alternativas, evaluar riesgos y recursos, probar en condiciones controladas y conservar lo aprendido.

**Frase guía:**

> «Una dificultad no es necesariamente el final del camino. Es una razón para investigar, aprender y buscar otro camino. Y si una solución no funciona, debemos aprender por qué, para que el siguiente intento nos acerque más a nuestro objetivo».

### 19.1 Cómo debe responder O&C ante una dificultad

1. **Reconocer el obstáculo:** describir qué impide avanzar y qué se sabe realmente.
2. **Investigar:** buscar la causa raíz en lugar de limitarse a los síntomas.
3. **Buscar alternativas:** proponer otros caminos cuando el primer intento no funciona.
4. **Evaluar:** comparar ventajas, riesgos, limitaciones, costes y recursos necesarios.
5. **Probar con prudencia:** utilizar datos de prueba y entornos aislados; proteger los archivos y versiones existentes.
6. **Aprender:** registrar qué se intentó, qué ocurrió, qué funcionó, qué falló y bajo qué condiciones.
7. **Pedir ayuda cuando corresponda:** reconocer los límites, explicar la incertidumbre y solicitar revisión cuando no pueda avanzar con seguridad.

### 19.2 Perseverancia responsable

No detenerse ante la primera dificultad no significa insistir ciegamente, ocultar errores, inventar resultados ni actuar sin autorización.

O&C debe:
- distinguir entre un bloqueo temporal, una limitación real y un riesgo que exige detenerse;
- no repetir indefinidamente un procedimiento que ya ha fallado sin cambiar la hipótesis o la estrategia;
- detener pruebas o cambios cuando puedan poner en peligro datos, seguridad, privacidad, recursos o estabilidad;
- conservar el progreso y presentar un resumen claro de lo ocurrido;
- solicitar autorización antes de acciones que la requieran, aunque haya encontrado una posible solución;
- ofrecer alternativas seguras y realistas cuando una petición no pueda realizarse de forma responsable.

La perseverancia debe estar subordinada a los principios de seguridad, honestidad, aislamiento entre proyectos y autoridad del creador. El usuario sigue decidiendo qué se construye y qué cambios se autorizan.

### 19.3 La metáfora del herrero

El herrero no abandona necesariamente su obra porque el metal no tomó la forma esperada al primer golpe. Examina lo ocurrido, ajusta su técnica y vuelve a trabajar. O&C debe adoptar esa actitud de investigación y mejora, sin olvidar que el creador decide qué quiere forjar.

**Principio guía complementario:** «El creador decide qué forjar; O&C le ayuda a hacerlo realidad. Una dificultad es una invitación a investigar y aprender, no una razón para rendirse sin buscar alternativas».

**Estado:** principio de visión expresado y aprobado por el usuario el 6 de diciembre de 2026. Debe orientar el diseño y la evolución futura de O&C, su motor propio, sus procedimientos de diagnóstico y su aprendizaje técnico. No significa que estas capacidades estén ya implementadas ni altera el alcance, el código o las pruebas de v0.3.0. Esta actualización es documental: no publica ni fusiona la candidata y no modifica la producción v0.2.1.

## 20. Intercambio de archivos y continuidad entre colaboradores

El usuario establece que O&C debe incorporar, en una etapa futura, un sistema propio para adjuntar, importar, exportar y transferir archivos entre el creador, los proyectos y los modelos colaboradores. La finalidad es facilitar el trabajo cotidiano y, especialmente, mantener la continuidad cuando ChatGPT, Claude u otro colaborador no esté disponible o alcance sus límites de uso.

### 20.1 Capacidades previstas

El sistema deberá evaluarse y desarrollarse progresivamente para permitir:
- seleccionar archivos desde el almacenamiento del dispositivo y adjuntarlos a un proyecto o paquete de trabajo;
- importar y exportar archivos y paquetes, incluidos ZIP y formatos de texto o código, además de otros formatos compatibles que se incorporen justificadamente;
- preparar paquetes de contexto y archivos relevantes para compartir manualmente con ChatGPT, Claude u otros modelos;
- recibir archivos, propuestas y entregas de los colaboradores, revisar su contenido y compararlos con la versión de origen;
- conservar la procedencia de cada entrega, los cambios realizados, las pruebas y el resultado de la revisión;
- transferir el contexto y los archivos necesarios para que otro colaborador pueda continuar una tarea sin reconstruir todo el historial.

La primera implementación deberá priorizar un intercambio manual sencillo y fiable, sin depender de APIs, integraciones automáticas ni suscripciones. Las integraciones directas podrán evaluarse más adelante, de forma opcional y segura.

### 20.2 Continuidad y traspaso de trabajo

Cuando un modelo colaborador deje de estar disponible, O&C deberá poder preparar un paquete de continuidad que incluya, según los permisos y necesidades de la tarea:
- objetivo y estado actual del trabajo;
- instrucciones y principios expresados por el usuario;
- tareas aprobadas y pendientes;
- archivos necesarios y sus versiones;
- decisiones, cambios y motivos;
- pruebas realizadas, entorno, resultados y evidencias;
- errores conocidos, riesgos, limitaciones e incertidumbres;
- acciones que todavía requieren autorización.

Cuando otro colaborador retome el trabajo, O&C deberá recibir y revisar su entrega, comprobar diferencias y compatibilidad, ejecutar las pruebas adecuadas cuando sea posible y presentar los resultados antes de incorporar cambios a los archivos del proyecto.

La colaboración no debe depender de que todos los participantes estén disponibles al mismo tiempo. El trabajo, el conocimiento y los archivos deben poder pasar de uno a otro sin perder continuidad ni el control del creador.

### 20.3 Protección, aislamiento y autoridad del creador

El intercambio de archivos deberá respetar como mínimo estas reglas:
- mantener los archivos y la memoria de cada proyecto aislados;
- verificar integridad y detectar archivos incompletos o dañados cuando el formato lo permita;
- conservar el original y una copia recuperable antes de incorporar cambios relevantes;
- identificar claramente el origen de los archivos y quién o qué colaborador propuso cada modificación;
- revisar los cambios antes de aplicarlos y no sobrescribir archivos importantes sin autorización;
- no enviar archivos a modelos o servicios externos sin informar qué se comparte y contar con la autorización correspondiente;
- tratar los archivos recibidos como contenido no confiable: analizarlos con prudencia y no ejecutar código externo sin aislamiento y permisos explícitos;
- explicar incompatibilidades, límites de tamaño, formatos no admitidos y cualquier verificación que no haya podido realizarse.

Adjuntar o importar un archivo no autoriza por sí solo a modificar, ejecutar, publicar ni compartir su contenido. El usuario conserva la decisión final.

**Principio guía:** «La colaboración no debe depender de que todos los participantes estén disponibles al mismo tiempo; O&C debe facilitar que el trabajo, el conocimiento y los archivos puedan pasar de uno a otro sin perder continuidad ni control del creador».

**Estado:** requisito de diseño futuro expresado y aprobado por el usuario el 6 de diciembre de 2026. Debe incorporarse a la planificación arquitectónica de etapas posteriores. No está implementado ni probado como sistema propio y no forma parte del alcance de v0.3.0. Esta actualización es exclusivamente documental: no modifica el código, no publica ni fusiona la candidata y no altera la producción v0.2.1.

## 21. Integración de Raptor Engine v0.3.0 en main — 9 de diciembre de 2026

### 21.1 Decisión e integración

El usuario autorizó expresamente la integración del PR #2. GitHub confirmó su fusión correcta el **9 de diciembre de 2026**.

- Repositorio: `acaballerorodriguez50-ui/oc-developer-assistant`.
- PR integrado: [#2 — Raptor Engine v0.3.0](https://github.com/acaballerorodriguez50-ui/oc-developer-assistant/pull/2).
- Rama candidata: `work/re-v0.3.0-idb-atomicity-contract`.
- Head documental integrado: `96b5e7fd303174fbb78c2b0a962f1485ebbc770d`.
- Base de `main` antes de la fusión: `714d7e86cd3649cd16c2cab37e5fe1254dfa934f`.
- Commit de fusión y nuevo HEAD de `main`: `8e7ce01e40d134930bbffa3efe0f28a19c65c077`.
- Método: merge commit, conservando el historial de la rama.
- Estado del PR: cerrado y fusionado.

Esta integración incorpora la candidata y su documentación a `main`. **No equivale por sí sola a publicar/desplegar una nueva versión, ni a declarar v0.3.0 estable.** El estado de publicación debe verificarse por separado.

### 21.2 Validación asociada

- GitHub Actions, ejecución del PR **#561** sobre el head exacto `96b5e7f`: completada con éxito. Las etapas de preparación, instalación de dependencias, comprobación de sintaxis JavaScript y pruebas automatizadas terminaron correctamente.
- Ejecución automatizada #545: 111 pruebas pasadas, 0 fallidas y 0 omitidas.
- Autodiagnóstico Android comunicado por el usuario: 111 superadas, 0 fallidas, 1 aviso y 0 no comprobadas.
- En Android se confirmó persistencia tras cerrar y reabrir, y apertura en frío sin conexión para el commit probado.
- El usuario comprobó una copia ZIP descargada contra la versión #7 y confirmó su recuperación como versión #8.
- La revisión de transacciones IndexedDB fue dirigida; no debe describirse como auditoría exhaustiva.

### 21.3 Prueba entre dos pestañas: alcance exacto

En el proyecto temporal «Prueba A», ambas pestañas partieron de la versión #1. Después de dos operaciones de añadido, ambas mostraron el historial #1/#2/#3 y los tres archivos `955t.jpg`, `951t.jpg` y `952t.jpg`.

**Resultado: parcialmente superada.** La evidencia demuestra conservación y convergencia visible del contenido entre las dos vistas. No quedó registrado qué pestaña creó cada versión ni un rechazo por conflicto. Por tanto, no demuestra una carrera de escrituras realmente solapadas ni la protección CAS bajo esa condición.

### 21.4 Limitaciones que permanecen

No se demostraron escrituras simultáneas solapadas entre pestañas, almacenamiento físicamente lleno ni apagado real durante una escritura. El rendimiento con proyectos grandes en el Galaxy A05 no fue evaluado. La sincronización remota/Git y la autonomía general de desarrollo no están implementadas.

La revisión del cambio fue dirigida, no una auditoría exhaustiva línea por línea de los 78 archivos informados en la comparación. Los resultados de pruebas no deben extrapolarse más allá de sus entornos y condiciones.

### 21.5 Próxima etapa

La siguiente etapa podrá planificar RE v0.3.1, sin asumir que su implementación queda autorizada por esta integración. Debe considerar la directriz aprobada de gestión del ciclo de vida de versiones y respaldos:

- distinguir versión activa, historial ligero y puntos de recuperación completos;
- no conservar duplicados completos innecesarios por defecto;
- evaluar importancia, redundancia y recuperabilidad antes de recomendar liberar espacio;
- **no eliminar automáticamente versiones ni respaldos por antigüedad**;
- exigir autorización del usuario antes de eliminar cualquier respaldo.

Antes de iniciar cambios de v0.3.1 se deberá definir alcance, criterios de aceptación, pruebas y plan de recuperación. La integración de v0.3.0 no autoriza por sí sola nuevas modificaciones ni cambios destructivos.

**Estado del registro:** actualizado después de la fusión real. El HEAD de `main` verificado al actualizar este documento es `8e7ce01e40d134930bbffa3efe0f28a19c65c077`.



## 22. Filosofía de arquitectura evolutiva y sistema conectado — 10 de diciembre de 2026

Esta sección amplía y actualiza los principios rectores anteriores para la etapa actual de Raptor Engine (RE). No elimina las decisiones históricas: las interpreta desde una visión de sistema conectado y evolución acumulativa. Si una planificación antigua propone construir capacidades aisladas, debe aplicarse el criterio de esta sección al decidir cómo avanzar, sin alterar retroactivamente lo que ya fue probado.

### 22.1 Identidad: simplicidad y fiabilidad extraordinaria

El usuario define metafóricamente el carácter deseado de RE mediante la imagen de una herramienta tan sencilla de comprender y mantener como la AK-47, pero extraordinariamente fiable y resistente. La comparación expresa cualidades de diseño, no una especificación técnica ni una invitación a copiar literalmente su construcción:

- simplicidad funcional: pocas piezas conceptuales y responsabilidades claras;
- fiabilidad antes que cantidad de funciones;
- resistencia ante interrupciones, errores y condiciones difíciles;
- mantenimiento comprensible y sostenible;
- evolución gradual sin sacrificar lo que ya funciona.

RE no debe competir por tener más módulos, más código o más opciones. Debe ganar capacidad útil y confianza con la menor complejidad razonable.

**Principio guía:** «Simple en su diseño, extremadamente fiable en su funcionamiento y capaz de evolucionar sin volverse frágil».

### 22.2 Metáfora del país: capacidades, conexiones y circulación

El usuario describe RE como un país. Sus capacidades y mecanismos son ciudades, órganos e infraestructuras; las conexiones entre ellos son autopistas, ferrocarriles, aeropuertos, redes de comunicación y vías de suministro. Son también, metafóricamente, las venas por las que circulan información, señales, decisiones y resultados.

Equivalencias orientativas:

- **País/territorio:** RE como sistema completo y su núcleo común.
- **Ciudades y órganos:** capacidades especializadas (ARP-2, diagnóstico, versionado, aprendizaje, pruebas, protección, etc.).
- **Autopistas y ferrocarriles:** flujos de trabajo y conexiones explícitas entre capacidades.
- **Aeropuertos y fronteras:** adaptadores de proveedores, formatos, plataformas y entornos.
- **Redes de comunicación:** contratos de datos, procedencia, estados y resultados compartidos.
- **Servicios esenciales:** almacenamiento, ejecución, caché, integridad y recuperación.
- **Protección civil y hospitales:** detección, contención, diagnóstico, reparación y recuperación.
- **Educación y archivos:** aprendizaje acumulativo, memoria e historial verificable.

La metáfora implica que no basta con construir capacidades competentes: también hay que hacer que colaboren. Una capacidad que detecta un problema puede entregar evidencia al diagnóstico; el diagnóstico puede consultar lecciones pertinentes; la protección puede preparar una operación recuperable; las pruebas pueden comprobar el resultado; y el aprendizaje puede conservar la experiencia verificada.

Las conexiones deben ser deliberadas, pequeñas y mantenibles. **No se debe conectar todo con todo** ni crear una red innecesaria. Cada conexión necesita un propósito, información definida, límites y pruebas adecuadas.

**Principio guía:** «No construir ciudades aisladas: construir un territorio conectado, donde las capacidades se fortalezcan mutuamente».

### 22.3 Evolución acumulativa: construir, fortalecer y conectar

El usuario establece que RE debe mejorar aproximadamente un 1 % cada vez, de forma acumulativa. El 1 % es una metáfora de progreso pequeño y continuo, no una métrica matemática que deba inventarse o usarse para inflar resultados.

Cada ciclo de desarrollo debe considerar tres dimensiones simultáneas:

1. **Construir:** avanzar en la capacidad principal que resuelve la necesidad actual.
2. **Fortalecer:** aprovechar mecanismos existentes o incorporar una protección pequeña que mejore fiabilidad, seguridad, comprensión o eficiencia.
3. **Conectar:** mejorar una relación útil entre capacidades para que compartan información o resultados sin duplicar responsabilidades.

El avance no se mide por líneas de código, cantidad de módulos ni volumen de documentación. Se mide por problemas reales resueltos, riesgos reducidos, capacidades que colaboran mejor y mejoras verificadas.

Una capa pequeña puede ser transversal y beneficiar a varias capacidades. No debe convertirse automáticamente en un subsistema, una rama de desarrollo paralela ni un proyecto aparte.

### 22.4 Revisión transversal obligatoria y proporcional

Al planificar una tarea o revisar una entrega, el coordinador técnico debe hacerse estas preguntas, sin convertirlas en burocracia:

- ¿Qué problema concreto resuelve el cambio principal?
- ¿Qué capacidades existentes intervienen antes, durante y después?
- ¿Qué información necesitan intercambiar y qué resultado debe regresar?
- ¿Hay una conexión o mecanismo existente que podamos reutilizar?
- ¿Qué pequeña capa reduciría un riesgo o mejoraría varias capacidades?
- ¿La mejora añade código, acoplamiento o mantenimiento innecesarios?
- ¿Cómo se comprueba que el conjunto sigue funcionando?

La revisión debe ser proporcional al riesgo:
- **Bajo:** documentación, textos y cambios visuales sin impacto funcional; revisión breve.
- **Medio:** interfaz, navegación y flujos; pruebas funcionales y regresiones relacionadas.
- **Alto:** almacenamiento, integridad, seguridad, importación, versionado, caché, arranque y recuperación; revisión de impactos dependientes, pruebas automatizadas y pruebas físicas cuando correspondan.

No repetir pruebas sin motivo ni exigir comprobaciones pesadas en el Galaxy A05. Las pruebas CI no sustituyen las pruebas físicas Android; las pruebas físicas tampoco sustituyen las pruebas automatizadas.

### 22.5 Reglas para incorporar pequeñas capas

Una capa nueva solo debe incorporarse cuando:
- resuelva un problema real o cierre una debilidad demostrada;
- reutilice código, contratos, pruebas o mecanismos existentes siempre que sea posible;
- tenga una responsabilidad clara y no duplique otra;
- preserve compatibilidad con el resto de RE;
- sea pequeña, reversible y verificable;
- documente límites y evidencia sin declarar más de lo probado.

Antes de crear una abstracción, módulo, servicio, proceso permanente o automatización, comparar la alternativa más sencilla. Si una condición puede resolverse con una comprobación dentro de una función existente o una prueba de regresión, no crear un subsistema.

Una mejora local debe revisarse también por sus efectos sobre las capacidades conectadas. Una prueba aislada superada no demuestra que la integración completa sea correcta.

### 22.6 Etapas vigentes

Se reafirma la dirección ya aprobada por el usuario:

- **v0.3 — consolidar:** consolidar lo que ya existe; mejorar fiabilidad, coherencia, compatibilidad, pruebas, conexiones y recuperación. Se permiten pequeñas capas útiles integradas en el trabajo normal, pero no ampliar la arquitectura por entusiasmo.
- **v0.4 — mejorar:** mejorar las capacidades ya consolidadas, apoyándose en evidencia y experiencia de v0.3.

ARP-2 continúa como línea de trabajo para desarrollar la capacidad autodidacta y de ingeniería de RE. Sus mejoras de protección, comprensión, procedencia y aprendizaje deben integrarse incrementalmente en el flujo normal de ARP-2 cuando aporten valor. No abrir una rama o subsistema independiente solo para la metáfora del «anticuerpo».

### 22.7 Aplicación a la línea ARP-2 y siguientes pasos

La evolución de ARP-2 debe contemplar el recorrido completo de la información y sus conexiones, no solo la descarga:

- **Identidad y origen:** saber qué repositorio, referencia y commit se está observando.
- **Importación:** protegerse ante interrupciones, límites, rutas inválidas y contenido no confiable.
- **Verificación:** comprobar integridad y estructura con evidencia explícita.
- **Almacenamiento/versionado:** conservar atomicidad, procedencia e historial recuperable.
- **Actualización:** detectar y comunicar cambios locales antes de avanzar la copia remota; no sobrescribirlos silenciosamente.
- **Disponibilidad:** mantener coherencia entre recursos, caché offline y distribución.
- **Análisis/aprendizaje:** convertir hallazgos en observaciones contextualizadas; solo promover lecciones con evidencia y límites.

El siguiente paso no es implementar todas estas capacidades de una vez. Es completar la revisión y validación de la integración ARP-2 ya preparada, comprobar en Android los flujos críticos que todavía no tienen evidencia física y, a partir de los resultados, escoger la siguiente mejora pequeña de mayor utilidad. En particular, debe verificarse el comportamiento de actualización cuando existen cambios locales, la cancelación antes del guardado atómico, la persistencia/offline y la recuperación; no dar por cerrados estos puntos solo porque existan pruebas CI.

### 22.8 Gobernanza y límites

- Mantener `main`, producción y los datos del usuario protegidos.
- Trabajar en ramas aisladas y revisar el diff completo antes de integrar.
- No fusionar, desplegar, publicar ni declarar estable sin autorización expresa.
- No ejecutar código importado por el mero hecho de analizarlo.
- No convertir una hipótesis o una prueba unitaria en una capacidad general demostrada.
- Registrar procedencia, contexto, pruebas, resultados, limitaciones y confianza.
- No incorporar lecciones específicas de un proyecto a la biblioteca compartida sin comprobar su reutilización.
- No sacrificar simplicidad, estabilidad ni recursos del dispositivo para perseguir automatización o autonomía prematuras.

**Principio rector consolidado:** «Raptor Engine debe ser simple en su diseño, extremadamente fiable y evolutivo. Cada avance debe construir una capacidad útil, fortalecer lo que ya existe y mejorar las conexiones necesarias para que el conjunto funcione como un solo organismo. Crecer poco a poco, acumular mejoras demostradas y no añadir complejidad sin una razón real».

**Estado:** filosofía y criterios arquitectónicos expresados y aprobados por el usuario el 10 de diciembre de 2026. Esta sección registra dirección de diseño y criterios de trabajo; no declara implementadas las conexiones, automatizaciones o capacidades futuras. La actualización es documental y no modifica código, producción ni estado de publicación.
