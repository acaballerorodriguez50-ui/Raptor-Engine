# RaptorCore — Fase 1: coordinación local

**Estado:** primera implementación aislada; pendiente de revisión e integración.  
**Rama base:** `work/raptor-ai-integration-2026-12-11`

## Alcance implementado

Se añadió un coordinador de tareas interno a `createRaptorCore()` con estas operaciones:

- `executeTask({type, run, signal, onTaskCreated})`: ejecuta una tarea local y devuelve su resultado. `onTaskCreated` recibe una instantánea no sensible justo al iniciar la tarea.
- `cancelTask(id)`: solicita cancelar una tarea activa.
- `getTaskStatus(id)`: devuelve un resumen del estado.
- `getExecutionTrace()`: devuelve los eventos técnicos recientes.

El razonamiento local existente (`reasonAboutIssue`) pasa ahora por el coordinador. La función original de aprendizaje sigue siendo responsable del razonamiento y de su memoria; no se ha duplicado.

La importación de repositorios públicos desde GitHub también se ejecuta como tarea `github-import` mediante `executeTask`. La interfaz usa el identificador del coordinador para cancelar; el `AbortSignal` se propaga al importador y a las descargas concurrentes. La fase de guardado atómico desactiva la cancelación, porque no es seguro interrumpir una transacción ya iniciada. Si el commit remoto ya estaba importado, Raptor comprueba primero la integridad local y después entra en una fase breve de cierre del registro; también desactiva la cancelación en esa fase y permite interrumpir antes de cerrarla.

El análisis estático del proyecto también se ejecuta como tarea `local-analysis` mediante `executeTask`. El analizador comprueba la señal de cancelación durante el recorrido y cede el control al navegador cada 16 archivos para que la cancelación pueda procesarse. La interfaz permite solicitar la cancelación y muestra el resultado como cancelado sin modificar archivos. La generación de propuestas también se ejecuta como tarea `proposal-generation`; su señal se propaga a las tareas hijas `local-reasoning`, de modo que cancelar la operación principal interrumpe el razonamiento cooperativo pendiente. Las propuestas completadas antes de cancelar se conservan en la memoria de aprendizaje; no se modifica el proyecto.

## Estados

- `running`: ejecución activa.
- `cancelling`: se solicitó cancelar; el servicio todavía puede estar terminando.
- `completed`: ejecución finalizada correctamente.
- `failed`: ejecución fallida.
- `cancelled`: ejecución interrumpida por cancelación.

La cancelación es cooperativa: la función ejecutada debe respetar la señal `AbortSignal`. No se promete detener código que ignore esa señal.

## Límites de recursos

- Máximo de 8 tareas activas por instancia.
- Historial de hasta 50 tareas; se eliminan primero los registros terminados más antiguos.
- Registro de hasta 100 eventos recientes.
- No se guardan automáticamente argumentos, archivos ni resultados de las tareas en el historial.
- Los mensajes de error se reducen y pasan por la redacción de secretos existente.

## Límites de seguridad

- RaptorCore coordina el ciclo de la importación GitHub, pero el servicio de importación conserva la propiedad de la operación de almacenamiento.
- La importación GitHub verifica y descarga antes de entrar en la fase atómica de guardado; durante esa fase la interfaz deshabilita la cancelación.
- El coordinador no escribe archivos ni acepta propuestas.
- La interfaz comprueba que el proyecto y la versión analizada sigan siendo los actuales antes de mostrar el resultado o iniciar propuestas.
- La generación de cada propuesta vuelve a comprobar la vigencia después del razonamiento y antes de persistirla; si el proyecto cambió, se detiene y no guarda una propuesta obsoleta.
- La generación de propuestas es una tarea coordinada cancelable; la cancelación se propaga a los razonamientos locales hijos. Los registros de propuestas ya completados se conservan, pero no se escriben archivos del proyecto.
- La importación GitHub es cancelable durante la resolución, el inventario y la descarga; al comenzar el guardado atómico, la interfaz deshabilita la cancelación y deja terminar la operación.
- No transmite información por sí mismo: la consulta externa solo envía la vista previa aprobada y mantiene la autorización explícita existente.
- La cancelación de consultas externas se propaga al enrutador y al transporte mediante `AbortSignal`; el proveedor debe respetar la señal para detener el trabajo remoto.
- No reemplaza IndexedDB, el sistema de versiones ni el motor de aprendizaje.
- No persiste tareas después de cerrar la aplicación.
- No se conectó ni activó ningún proveedor; la pasarela continúa sin configurarse.

## Pruebas añadidas

Se añadieron pruebas para:
1. Ejecución y estados de una tarea local.
2. Ausencia de resultados privados en la trazabilidad.
3. Solicitud y resultado de cancelación.
4. Integración del razonamiento local con el coordinador.
5. Rechazo de tareas ya canceladas antes de comenzar.
6. Registro de consultas externas en el coordinador común y devolución de su identificador.
7. Cancelación de una consulta externa sin continuar con el proveedor de respaldo.
8. Disponibilidad del identificador de tarea antes de que termine el transporte.
9. Cancelación cooperativa del análisis estático durante el recorrido de archivos.
10. Rechazo de una propuesta si la versión de origen deja de estar vigente durante el razonamiento.
11. Propagación de cancelación desde la generación de propuestas a su razonamiento local hijo.
12. Rechazo inmediato del razonamiento local cuando recibe una señal ya cancelada.
13. Cancelación de una importación GitHub coordinada sin crear proyecto ni versión parcial.
14. Cancelación de una importación GitHub sin cambios antes de cerrar el registro, conservando el historial intacto.

La suite y la compilación Pages sin publicar deben pasar en CI antes de considerar aceptable esta pieza.

## Copias y recuperación: primera integración coordinada

Se incorporaron fases observables a la generación y carga de copias completas y de versión:

- La preparación de copias completas permite cancelación cooperativa entre lectura, comprobación de historial, comprobación de archivos y verificación.
- El empaquetado ZIP y la lectura/verificación ZIP síncronos se tratan como tramos no interrumpibles; la interfaz desactiva temporalmente la cancelación para no dejar al coordinador en un estado engañoso.
- La carga unificada sigue identificando automáticamente copias de versión y copias completas; no se duplicaron botones ni verificadores.
- La restauración completa valida la copia antes de entrar en la transacción. Justo antes de la escritura atómica, comunica la fase y desactiva la cancelación. La transacción conserva la propiedad de escribir los registros y blobs de forma conjunta.
- La incorporación de datos faltantes sigue exigiendo confirmación explícita. Si el usuario acepta, se repite la operación con autorización; no se sobrescribe el historial divergente.
- Guardar y cargar siguen siendo acciones distintas; comparar y restaurar también conservan sus responsabilidades.

La interfaz utiliza una sola zona de progreso y un único control de cancelación para ambas operaciones. Los comandos habituales siguen siendo «Guardar copia» y «Cargar copia»; la coordinación se realiza automáticamente en segundo plano.

**Límite conocido:** ZIP se procesa de forma síncrona por la implementación actual. La cancelación no interrumpe el empaquetado ni el análisis ZIP en mitad del proceso; se habilita de nuevo en los puntos seguros posteriores. No se afirma que el porcentaje de progreso sea exacto.

Pruebas añadidas en esta pieza: cancelación durante preparación sin modificar el proyecto; cancelación antes de la transacción de restauración; bloqueo de cancelación antes de la escritura atómica; y comprobación de que la interfaz utiliza el coordinador común. La suite completa quedó en 360 pruebas superadas.

## Validación de esta actualización

- GitHub Actions #1305: sintaxis correcta en 49 archivos JavaScript.
- Pruebas automatizadas: 360 superadas, 0 fallidas y 0 omitidas.
- Preparación Cloudflare Pages: superada, sin publicar.
- La PR sigue en borrador y `main` no se modificó.

## Próximo paso

Continuar auditando las operaciones de copia y recuperación. Por ahora, `makeProjectBackup`, `loadAnyBackup` y `restoreProjectBackup` permanecen como servicios independientes: generan y validan ZIP de forma síncrona y la restauración escribe varias tablas dentro de una transacción; todavía no ofrecen puntos de cancelación seguros antes de la fase de escritura. No se debe presentar como cancelable una tarea que pueda seguir escribiendo después de que el coordinador la marque como cancelada. La próxima mejora, si las pruebas justifican el coste, será dividir esas operaciones en fases verificables y cancelables antes de la transacción final. La consulta externa está integrada a nivel de coordinación, pero no se ha conectado a un proveedor real.
