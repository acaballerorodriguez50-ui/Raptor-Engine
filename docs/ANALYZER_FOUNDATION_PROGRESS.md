# Avance de la base fiable del analizador

Fecha: 2026-12-14
Rama: `work/raptor-analyzer-foundation-2026-12-14`
Estado: primera corrección de fiabilidad implementada y validada en CI; etapa 1 todavía abierta.

## Cambios realizados

1. Decodificación UTF-8 estricta en `analyzer.js`: se dejó de sustituir silenciosamente contenido inválido.
2. Los archivos con bytes que no forman UTF-8 válido se clasifican como `encoding-invalid`, se omiten del análisis textual y generan el hallazgo `Codificación inválida`.
3. Se agregó el contador `invalidEncodingCount` al informe global.
4. Se explicitó el límite de análisis textual en 1 MiB mediante `MAX_TEXT_BYTES`.
5. Se separó la captura de errores de decodificación del análisis del texto: un fallo interno de `inspectText` ya no se confunde con un problema de codificación.
6. Se agregó una prueba que verifica que el archivo inválido se omite y que otro archivo UTF-8 válido del mismo proyecto continúa analizándose.
7. Se actualizó la revisión de caché del Service Worker a `oc-dev-0.3.3-r46` y se recalculó su huella.
8. Se corrigió una prueba de interfaz que fijaba la revisión de caché en `r44`; ahora admite cualquier revisión `rN`.

## Validación

Workflow de GitHub Actions: [Raptor Engine checks](https://github.com/acaballerorodriguez50-ui/oc-developer-assistant/actions/runs/49296241444)

- Sintaxis JavaScript: superada.
- Pruebas automatizadas: 542 superadas, 0 fallidas.
- Construcción de salida Pages: superada; no se publicó ni desplegó.
- Huella de recursos del Service Worker: validada.
- Prueba real en Android: pendiente.

## Límites y pendientes

- Esta mejora no añade parsing sintáctico ni resolución de dependencias.
- La detección de binarios sigue usando el indicador NUL en los primeros 4096 bytes; no es una identificación universal de formatos binarios.
- Los archivos de más de 1 MiB siguen excluidos del análisis textual, de forma explícita.
- La ejecución en CI no sustituye las pruebas reales de uso en el teléfono Android.
- No se modificaron `main`, producción, almacenamiento, coordinador de proyectos ni flujo de reparación.

## Próximo paso

Continuar con la etapa 1 de la especificación: revisar la forma común de los hallazgos, las ubicaciones y los límites/cancelación, sin cambiar el comportamiento existente sin pruebas. Después iniciar el parser local de JavaScript como etapa separada.
