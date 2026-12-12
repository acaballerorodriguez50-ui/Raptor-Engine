# Política de autonomía operativa — Raptor Engine

**Fecha:** 2026-12-11  
**Ámbito:** Raptor Engine; rama de trabajo `work/raptor-ui-redesign-2026-12-11`.  
**Estado:** política aprobada; implementación parcial en la rama de trabajo. La primera reparación automática delimitada está implementada y cuenta con pruebas automatizadas; la validación real en Chrome Android sigue pendiente.

## Objetivo

Raptor Engine debe resolver automáticamente los problemas que pueda tratar con seguridad y verificar, sin convertir al usuario en aprobador de cada operación rutinaria. Debe notificar lo que detectó, lo que hizo, el resultado de las pruebas y cualquier límite o intervención necesaria.

La autonomía existe para facilitar el desarrollo, no para quitar al usuario el control de sus proyectos.

## Niveles de actuación

### Nivel 1 — Automático y seguro

Puede ejecutarse sin pedir permiso en cada ocasión:
- Diagnósticos y análisis de solo lectura.
- Investigación local de errores y comparación con lecciones actuales e históricas.
- Detección de incoherencias, archivos ausentes y operaciones interrumpidas.
- Registro de observaciones, resultados, evidencias y notificaciones.
- Reintentos limitados de operaciones idempotentes que no alteren datos del usuario.
- Preparación de informes y propuestas de reparación.

Cada acción debe quedar registrada con su inicio, resultado y evidencia. Un intento no equivale a un éxito.

### Nivel 2 — Automático, reversible y verificable

Puede actuar sin autorización puntual solo cuando se cumplan todas estas condiciones:
1. La acción está dentro de una lista explícita de operaciones permitidas.
2. El alcance y los archivos afectados están identificados.
3. Existe un punto de recuperación suficiente y comprobado antes del cambio.
4. La operación es limitada, local y no destructiva respecto de los datos originales.
5. Se puede comprobar objetivamente el resultado.
6. Si falla la verificación, RE puede revertir el cambio sin depender de una red o servicio externo.
7. El usuario recibe una notificación clara de lo detectado, aplicado, probado y recuperado.

Ejemplos potenciales, sujetos a pruebas específicas: reconstruir metadatos derivados que puedan regenerarse desde datos íntegros, reparar índices internos regenerables y conciliar estados temporales de operaciones interrumpidas. Ninguna de estas capacidades se considera autorizada para ejecución real hasta que esté implementada y probada.

Si no se puede crear o verificar el punto de recuperación, RE no aplica el cambio: conserva los datos, registra el bloqueo y solicita intervención.

### Nivel 3 — Requiere autorización explícita

No se ejecuta automáticamente:
- Borrar, sobrescribir o reemplazar archivos, proyectos, versiones o copias del usuario.
- Ejecutar migraciones que puedan perder o hacer inaccesibles datos.
- Cambiar reglas de seguridad, permisos, límites de autonomía o mecanismos de recuperación.
- Publicar, fusionar, desplegar, compartir o enviar datos a servicios externos.
- Acciones con costes, compras, exposición de datos privados o efectos fuera del dispositivo.
- Cambios cuyo impacto no pueda delimitarse o revertirse con garantías.

## Ciclo obligatorio de una reparación automática

1. Detectar y describir el problema.
2. Investigar evidencias y comparar el contexto con lecciones vigentes e históricas.
3. Clasificar el riesgo y determinar si la acción está permitida.
4. Comprobar que existe un punto de recuperación utilizable.
5. Aplicar un cambio mínimo y limitado.
6. Ejecutar pruebas pertinentes, independientes del mero hecho de haber aplicado el cambio.
7. Si las pruebas fallan, revertir y verificar la recuperación.
8. Registrar el resultado real y notificarlo.

Si no hay evidencia suficiente para identificar una solución, RE no improvisa una reparación. Puede investigar más, preparar una propuesta o pedir ayuda.

## Aprendizaje y confianza

- Una observación automática nueva comienza como experimental y con confianza baja.
- Una reparación aplicada no convierte por sí sola la lección en verificada.
- Para verificar una solución hacen falta pruebas ejecutadas, resultado satisfactorio, entorno, fecha y evidencia.
- Los fallos y las soluciones sustituidas se conservan como antecedentes; no se borran para aparentar éxito.
- Las lecciones de otros proyectos se comparan y adaptan; no se copian ciegamente.
- El motor de aprendizaje no puede modificar su propia política de seguridad, elevar sus permisos ni borrar auditorías.

## Notificaciones

Cada intervención debe indicar:
- Qué problema se detectó y en qué contexto.
- Qué decisión tomó RE y por qué estaba permitida.
- Qué archivos o elementos afectó.
- Qué pruebas ejecutó y sus resultados.
- Si la acción quedó aplicada, falló o fue revertida.
- Qué limitaciones siguen pendientes y si hace falta intervención humana.

No se notificará como «reparado» hasta que las verificaciones pertinentes terminen satisfactoriamente. Si la aplicación no puede notificar en segundo plano porque el navegador está cerrado, el resultado debe quedar persistido para mostrarse al volver a abrir RE.

## Restricciones técnicas y de plataforma

- Una PWA no garantiza ejecución cuando está cerrada; no prometer vigilancia ni reparación permanente en segundo plano.
- Las operaciones automáticas deben respetar borradores, operaciones activas y bloqueos entre pestañas.
- No crear otra base de datos o subsistema paralelo si el almacenamiento y registro actuales pueden cubrir la necesidad.
- No introducir IA local pesada ni procesos que perjudiquen el rendimiento del teléfono.
- Las operaciones externas y las que dependen de conectividad no se consideran automáticas por defecto.

## Implementación gradual

La primera entrega debe limitarse a:
1. Formalizar la clasificación de riesgo y la lista permitida.
2. Añadir un registro auditable de intervenciones y estados.
3. Implementar una sola reparación de bajo riesgo, regenerable y reversible, elegida tras auditar un fallo real.
4. Probar éxito, fallo, interrupción, recuperación y ausencia de duplicados.
5. Ampliar la lista únicamente cuando exista evidencia de que la nueva acción es segura.

La política no autoriza una reparación genérica de cualquier error ni una modificación automática del código de proyectos del usuario.


## Primera reparación automática implementada — contador de versiones

**Alcance:** metadato interno del proyecto; no modifica archivos del proyecto, blobs ni instantáneas existentes.

- Se activa al intentar guardar cuando el contador `seq` es un entero no negativo pero está por debajo del número de versión más alto ya presente en el historial.
- Solo se corrige si los metadatos de todas las instantáneas del proyecto permiten identificar sin ambigüedad su número e identificador y el historial contiene exactamente una versión por cada número desde #1 hasta la última. Si hay huecos o duplicados, la reparación se bloquea.
- El nuevo valor se reconstruye desde el máximo número ya utilizado. Nunca reduce el contador ni reutiliza números.
- El registro de auditoría conserva el valor anterior, el nuevo valor y la última versión que justificó la corrección.
- La corrección y su auditoría se escriben en una transacción IndexedDB y se leen de nuevo antes de confirmarla.
- Si el guardado que provocó la comprobación falla, RE intenta revertir el contador únicamente si no apareció una versión posterior. La reversión también se verifica y queda registrada.
- Un contador de tipo inválido, negativo, no entero o un historial con metadatos ambiguos no se repara automáticamente: el guardado sigue bloqueado para proteger los datos.
- La interfaz informa al usuario cuando se aplica la corrección.

**Validación automatizada:** reparación correcta, reversión cuando falla el guardado posterior, rechazo de contadores de tipo inválido y bloqueo de historiales con huecos. En CI #1078 (commit `5e69da775b1d8d223a0ff25f893001939e23fc14`) pasaron la comprobación de sintaxis de 37 archivos JavaScript y **224/224 pruebas**, con 0 fallidas y 0 omitidas. No se ha probado todavía en Chrome Android real.

Esta capacidad repara un metadato derivable del historial; no constituye autorización para reparar archivos o contenido de proyectos.
