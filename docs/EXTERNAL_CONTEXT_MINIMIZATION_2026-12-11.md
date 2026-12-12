# Contexto mínimo para colaboración externa

**Fecha:** 2026-12-11  
**Rama:** `work/raptor-ai-core-2026-12-11`

## Hallazgo de auditoría

El constructor anterior aceptaba cualquier objeto o texto como contexto. La redacción de secretos no equivale a minimización: podía ocultar patrones conocidos, pero no impedía enviar identificadores de proyecto, rutas, código fuente, registros o documentación innecesaria.

## Contrato de contexto de la primera fase

El núcleo ahora acepta únicamente estos campos explícitos:

- `issueSummary`
- `evidence`
- `hypotheses`
- `alternatives`
- `recommendation`
- `risks`
- `tests`
- `relatedLessons` y `historicalLessons`, limitadas a título, estado y limitaciones.

Cada campo textual tiene un límite propio. Las listas se limitan a cinco elementos. Se redactan patrones conocidos de secretos y se descartan campos no permitidos.

## Datos excluidos por defecto

No se envían identificadores de proyecto o versión, rutas de archivos, código fuente, archivos completos, registros, memoria completa, credenciales ni metadatos arbitrarios. Tampoco se incluyen automáticamente adjuntos o el repositorio.

## Revisión y consentimiento

`prepareExternalConsultation()` devuelve los mensajes que se enviarían y una vista previa con campos incluidos y descartados. La interfaz actual muestra esa vista previa en español, con campos incluidos y descartados, y pide autorización para esa consulta concreta antes de llamar a `consultExternal()`. Cambiar la pregunta o el tipo de tarea invalida la vista previa y retira la autorización anterior. La autorización no puede convertirse en permiso permanente.

La interfaz permite preparar la consulta, pero el envío continúa bloqueado porque no se ha inyectado un transporte externo ni existe una pasarela con Access configurado. No hay solicitudes reales a proveedores ni transmisión de datos en esta fase.

## Límites

La redacción reconoce patrones conocidos y no puede garantizar detectar todos los secretos. La lista permitida reduce la superficie, pero no sustituye la revisión humana. El código fuente queda excluido en esta primera fase; si más adelante se necesita, deberá ser una selección explícita, acotada y visible antes del envío.

## Refuerzo de autorización y destinos · 2026-12-12

- La vista previa incluye el orden completo de proveedores habilitados para la tarea. El consentimiento abarca solo esos destinos posibles, incluidos los respaldos, y se presenta antes de cualquier envío.
- La lista de destinos queda congelada en la consulta preparada. El router recibe esa ruta aprobada y no amplía silenciosamente los destinatarios.
- La autorización es de un solo uso. Una consulta ya enviada, fallida o cancelada no puede volver a enviarse con el mismo objeto preparado. Para reintentar, se genera una vista previa nueva y se solicita consentimiento otra vez.
- Una llamada sin consentimiento no consume la autorización. La consulta preparada sigue sin poder modificarse o sustituirse por una copia externa.
- La interfaz mantiene la vista previa visible durante el intento, pero al terminar borra la autorización, desmarca el consentimiento y bloquea el reenvío hasta preparar otra consulta.
- Los destinos se muestran como orden de intento, no como garantía de que todos recibirán los datos: se intenta el siguiente únicamente si el anterior falla.


## Selección explícita de proveedores · 2026-12-12

La preparación admite una ruta explícita, validada contra los proveedores habilitados y permitidos para el tipo de tarea. La ruta queda congelada dentro de la autorización de un solo uso.

- **Modo simple:** se elige un proveedor principal y no existe fallback.
- **Modo avanzado:** se elige el proveedor principal y, opcionalmente, los proveedores de respaldo. La vista previa muestra el orden exacto: principal primero y respaldos seleccionados después.
- El router solo puede intentar los destinos incluidos en esa ruta aprobada; no añade proveedores por su cuenta.
- Cambiar pregunta, tipo de consulta, modo, proveedor principal o selección de respaldos invalida la vista previa y desmarca el consentimiento. Hay que preparar y revisar una vista previa nueva.
- El servidor y el transporte siguen sin estar conectados. Esta selección solo define el contrato y la vista previa; no habilita envíos externos.

La pasarela continúa deshabilitada en la aplicación actual; esta mejora refuerza el contrato antes de conectar proveedores reales. No se ha transmitido información externa.

## Cancelación extremo a extremo · 2026-12-12

El Gateway propaga ahora la señal de cancelación de la solicitud HTTP al controlador de la llamada al proveedor. Si el usuario cancela o la conexión del cliente se interrumpe, la petición en curso al proveedor recibe abort y el listener se retira al finalizar. El límite de tiempo del Gateway continúa activo como protección independiente. Esto evita mantener una llamada externa innecesaria después de que el cliente haya abandonado la consulta.

La prueba automatizada usa un proveedor simulado y confirma que la señal ascendente se aborta cuando se cancela la solicitud. No requiere credenciales ni conexión real a un proveedor.

## Corrección de minimización desde propuestas · 2026-12-12

Una revisión del flujo real encontró que el constructor externo tomaba `proposal.problem` y `proposal.evidence` directamente. En las propuestas generadas localmente esos campos podían contener rutas, números de línea y fragmentos de código obtenidos del archivo. Esto contradecía la regla de exclusión predeterminada.

Se corrigió el adaptador de propuestas: el resumen externo utiliza únicamente categorías conocidas del analizador; la evidencia es una explicación genérica de que se trata de una señal estática. No se copian `problem`, `evidence`, `patchHint.path`, líneas ni fragmentos de código. Las hipótesis, recomendaciones, riesgos, pruebas y lecciones acotadas siguen pasando por la lista permitida y se muestran en la vista previa para revisión.

Se añadieron pruebas específicas que comprueban que rutas, líneas y texto de código no aparecen en el contexto externo, incluso cuando existen en la propuesta local.
