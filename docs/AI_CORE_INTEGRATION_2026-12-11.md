# Integración inicial del núcleo inteligente de Raptor Engine

**Fecha:** 2026-12-11  
**Rama:** `work/raptor-ai-core-2026-12-11`  
**Base:** `e105abab7c2819f37054dc7e40fe382b5b3af60b`

## Qué se integra en esta fase

- `raptor-core.js` ofrece una entrada central para el razonamiento local existente y un router de proveedores con orden por tipo de tarea.
- `learning-ui.js` solicita el razonamiento de esa entrada central al preparar las propuestas heurísticas y muestra hechos, hipótesis, alternativas, pasos y límites.
- El razonamiento continúa usando `reasonAboutIssue()` y la memoria de `learning.js`; no se crea otra memoria ni otro almacenamiento.
- El router implementa fallback, timeout, cancelación, validación de respuestas y redacción de secretos.

## Qué no está conectado todavía

- No hay pasarela remota configurada. Las consultas externas fallan de forma cerrada y no transmiten datos.
- No se guardan claves API en localStorage, IndexedDB ni archivos.
- No se ejecuta código generado por modelos ni se aplican cambios sugeridos.
- No se ha probado ninguna clave real ni una llamada de red a proveedores.

## Motivo de la pasarela segura

OpenAI advierte que las claves API no deben exponerse en código de navegador y recomienda cargarlas desde un entorno de servidor. Anthropic recomienda llamar a su API desde un backend; su cabecera de acceso directo desde navegador existe, pero implica exponer la credencial en el cliente. Por tanto, esta PWA no debe pedir ni persistir claves API directamente. La siguiente fase de proveedores necesita un gateway de servidor con secretos protegidos, autenticación y límites de uso.

## Contrato del router

- Tareas: `code`, `analysis`, `general`.
- Rutas: código = DeepSeek → Claude → OpenAI; análisis = Claude → OpenAI → DeepSeek; general = OpenAI → DeepSeek → Claude.
- Un transporte externo se inyecta como función y debe llamar a una pasarela segura. El router no contiene credenciales ni URLs de proveedores.
- Cada envío exige `consent: true`, redacta patrones conocidos y aplica límites de tamaño.
- El resultado es texto no confiable: nunca se ejecuta ni se convierte automáticamente en un parche.

## Validación prevista

Las pruebas cubren orden de rutas, fallback, timeout, cancelación, consentimiento, redacción, límites y reutilización del razonamiento local. CI debe ejecutar la suite completa antes de aceptar esta fase.


## Revisión de consultas externas

La interfaz de aprendizaje prepara una vista previa de colaboración desde una propuesta concreta. Solo selecciona el resumen del hallazgo, evidencia, hipótesis, alternativas, recomendación, riesgos, pruebas y títulos/estado/límites de hasta cinco lecciones por grupo. No incluye identificadores de proyecto o versión, rutas, código fuente, registros ni memoria completa. El contenido se presenta antes de cualquier envío y exige autorización expresa. La consulta preparada queda vinculada a su vista previa inmutable; editar la pregunta o el tipo de tarea invalida la vista previa y obliga a prepararla de nuevo. La pasarela sigue sin configurarse, por lo que el envío permanece bloqueado y no se transmiten datos.


## Estado de integración selectiva · 2026-12-12

**Rama de trabajo:** `work/raptor-ai-integration-2026-12-11`  
**Solicitud de integración:** PR #38 hacia `work/raptor-pages-gateway-v2-2026-12-11`; permanece en borrador y no está fusionada.

### Integrado y comprobado

- La aplicación crea una sola instancia coordinadora con `createRaptorCore({localReasoner: reasonAboutIssue})` y la entrega al panel de aprendizaje. El razonamiento local sigue reutilizando el motor y la memoria existentes.
- La interfaz prepara una vista previa legible en español, muestra campos incluidos y descartados y requiere consentimiento para cada consulta. Cambiar la pregunta o el tipo de tarea invalida la vista previa y retira la autorización anterior.
- La consulta preparada queda ligada a un objeto inmutable creado por Raptor; no se acepta una copia o modificación de la vista previa como autorización válida.
- `createGatewayTransport` admite una ruta relativa same-origin como `/api/consult` o una URL HTTPS válida. No contiene claves.
- El autodiagnóstico comparte una sola función con dos capas: comprobación habitual y ejecución con informe completo.
- El registro de actividad comparte una sola función con dos capas: últimos 10 eventos y registro detallado de hasta 40.
- GitHub Actions comprobó el commit `3eddda84544902b3e641012139aafa01cc582233`: sintaxis, 339 pruebas superadas y compilación Pages sin publicar.

### Todavía bloqueado por seguridad/infraestructura

- La aplicación no inyecta un transporte externo en `createRaptorCore`; por ello `externalReady` sigue siendo falso y el botón de envío permanece bloqueado.
- No hay Pages project ni Cloudflare Access activo. No se han configurado secretos, autenticación, dominio, DNS ni publicación.
- No se han realizado llamadas reales a DeepSeek, Claude u OpenAI.
- No se ha validado la interfaz mediante interacción física en Android.

### Decisión de integración

No fusionar ramas divergentes completas. La rama AI Core está divergida de la candidata Gateway (7 commits por delante y 6 por detrás en la comparación realizada). La rama de integración conserva las mejoras de transporte same-origin y de presentación legible, y reutiliza el núcleo existente. No copiar en bloque la versión alternativa de `learning-ui.js`, que vuelve a presentar JSON crudo.

La siguiente etapa externa solo podrá activarse después de disponer de autenticación funcional y protección de secretos en el servidor. Hasta entonces, el fallo debe seguir siendo cerrado: no se transmite información.


## Actualización tras la auditoría de comandos · 2026-12-12

- Se unificó el análisis estático y la generación de propuestas: la capa avanzada reutiliza el mismo informe, la versión y los archivos ya cargados; no repite la lectura desde almacenamiento ni la llamada al analizador.
- Las preparaciones manuales y las procedentes del aprendizaje comparten una sola función para presentar el diff y activar la revisión previa al guardado.
- El commit `eb3ae4ca5fefa14d11ad73a31ad3e233d6b5a2bd` superó sintaxis, **342/342 pruebas automatizadas**, 0 fallidas y compilación Pages sin publicar en los flujos push y pull request.
- La PR #38 permanece abierta en borrador, dirigida a la rama Gateway candidata; no se ha fusionado. `main` continúa en `e8348998bd54f8ad5435d70110ee390544029c04`.
- La validación visual/táctil en Android y la conexión real de proveedores externos siguen pendientes.
