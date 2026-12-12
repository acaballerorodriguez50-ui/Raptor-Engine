# Auditoría de comandos y capas — Raptor Engine

**Fecha:** 2026-12-12  
**Rama:** `work/raptor-ai-integration-2026-12-11`  
**Estado:** cambios preparados; pendientes de CI y revisión visual/táctil en Android.

## Criterio rector

Cada responsabilidad debe tener una sola entrada principal. Cuando existan dos niveles útiles, se presentan como capas de una misma función:
- **Capa sencilla:** acción habitual, con pocas decisiones.
- **Capa avanzada:** controles o resultados adicionales, ocultos hasta que se necesiten.

Las operaciones repetitivas y las comprobaciones seguras se automatizan cuando es razonable. La autorización sigue siendo obligatoria para modificar proyectos, reemplazar datos, publicar o enviar información fuera del dispositivo.

## Unificaciones realizadas en esta rama

| Responsabilidad | Entrada única | Capa sencilla | Capa avanzada |
|---|---|---|---|
| Autodiagnóstico | Una función `runDiagnostic()` | Comprobación automática o manual con resumen | Informe completo y copiable |
| Registro de actividad | Una función `showActivityLog()` | Últimos 10 eventos desde el menú general | Hasta 40 eventos desde Inicio |
| Análisis del proyecto | Un botón `Analizar proyecto` | Informe estático del proyecto | Opción «Añadir razonamiento local y propuestas» |
| Revisión de cambios | Una función `showPreparedPatch()` | Cambio manual de texto | Cambio preparado desde una propuesta de aprendizaje |
| Copias | Un botón `Guardar copia` y un botón `Cargar copia` | Copia de una versión seleccionada | Copia completa del proyecto; la carga identifica el formato automáticamente |

### Reutilización del análisis

La capa avanzada recibe el mismo objeto de análisis, archivos y versión que produjo la capa sencilla. El panel de aprendizaje ya no vuelve a cargar los archivos desde el almacenamiento ni llama otra vez al analizador al generar propuestas; usa el informe y los archivos ya cargados en memoria. Las propuestas se derivan de las señales del informe ya calculado.

### Revisión de cambios

Los cambios manuales y los preparados a partir de propuestas utilizan el mismo punto de presentación del diff y la misma revisión previa al guardado. La versión base se comprueba antes de aceptar; el guardado sigue siendo una acción explícita del usuario.

### Copias y estabilidad

Marcar una versión como «Estable» solo cambia su clasificación. Ya no inicia además una exportación ZIP. La descarga se realiza exclusivamente mediante «Guardar copia», que permite elegir entre una versión y el proyecto completo. «Cargar copia» detecta automáticamente si el ZIP contiene una versión o un proyecto.

## Comandos que se mantienen separados

No son duplicados porque resuelven trabajos diferentes:

- **Explorar archivos / Editor de código:** consulta de solo lectura frente a edición.
- **Importar desde GitHub / Cargar copia:** traer una revisión remota frente a recuperar un archivo ZIP local.
- **Comparar versiones / Volver a una versión:** inspeccionar diferencias frente a restaurar un estado.
- **Analizar localmente / Consultar proveedor externo:** inspección local frente a compartir una consulta autorizada con un servicio externo.
- **Registrar experiencia / Consultar lecciones:** incorporar conocimiento frente a recuperarlo.
- **Guardar copia / Cargar copia:** exportar frente a importar.
- **Preparar cambio / Aceptar o rechazar:** preparar una propuesta no modifica nada; aceptar crea una nueva versión.

No se fusionan estas responsabilidades solo porque compartan archivos, datos o componentes internos.

## Automatizaciones y límites

- El análisis avanzado reutiliza el análisis ya realizado.
- La carga de copias determina el formato y selecciona el verificador correspondiente.
- Las comprobaciones automáticas se aplazan cuando hay operaciones activas, borradores o un proyecto abierto.
- La selección de proveedor se resuelve mediante rutas predefinidas por tipo de tarea; no se obliga al usuario a elegir manualmente un proveedor en cada consulta.
- La preparación de una consulta externa no implica su envío. El usuario debe revisar y autorizar el contenido.
- La preparación de un cambio no modifica el proyecto. El usuario debe revisar y aceptar el diff.
- No se automatizan publicación, fusión, eliminación, sustitución de archivos ni envío externo sin autorización.

## Validación automatizada

- Commit validado: `eb3ae4ca5fefa14d11ad73a31ad3e233d6b5a2bd`.
- GitHub Actions: comprobación de sintaxis, **342/342 pruebas superadas**, 0 fallidas y compilación Pages sin publicar; tanto el evento push como el de pull request terminaron correctamente.

## Validación pendiente
- Revisar que la opción avanzada de análisis sea comprensible y cómoda en pantalla móvil.
- Probar en Android que el informe básico y las propuestas avanzadas se muestran correctamente.
- Probar los flujos de cambios manuales y propuestas para confirmar que ambos llegan al mismo panel de revisión.
- No se considera terminada la integración externa de IA: no hay proveedor conectado ni pasarela autenticada activa.
