# Avance de la base fiable del analizador

Fecha: 2026-12-14
Rama: `work/raptor-analyzer-foundation-2026-12-14`
Estado: dos mejoras de la base implementadas y validadas en CI; etapa 1 todavía abierta.

## Cambios realizados

1. Decodificación UTF-8 estricta en `analyzer.js`: se dejó de sustituir silenciosamente contenido inválido.
2. Los archivos con bytes que no forman UTF-8 válido se clasifican como `encoding-invalid`, se omiten del análisis textual y generan el hallazgo `Codificación inválida`.
3. Se agregó el contador `invalidEncodingCount` al informe global.
4. Se explicitó el límite de análisis textual en 1 MiB mediante `MAX_TEXT_BYTES`.
5. Se separó la captura de errores de decodificación del análisis del texto: un fallo interno de `inspectText` ya no se confunde con un problema de codificación.
6. Se agregó una prueba que verifica que el archivo inválido se omite y que otro archivo UTF-8 válido del mismo proyecto continúa analizándose.
7. Se actualizó la revisión de caché del Service Worker a `oc-dev-0.3.3-r46` y se recalculó su huella.
8. Se corrigió una prueba de interfaz que fijaba la revisión de caché en `r44`; ahora admite cualquier revisión `rN`.
9. Se normalizaron los hallazgos sin retirar los campos anteriores que consumen la interfaz y el motor de aprendizaje: `ruleId`, `category`, `severity`, `location`, `evidence`, `explanation`, `confidence` y `method`.
10. La evidencia conserva una línea del archivo, limitada a 240 caracteres; se indica cuando se recorta. Los hallazgos sin línea conservan evidencia nula.
11. Se añadieron pruebas de metadatos y compatibilidad de hallazgos, y se actualizó la caché del Service Worker a `oc-dev-0.3.3-r47` con su huella recalculada.
12. Se verificó que el límite de 1 MiB sea inclusivo y que la evidencia de líneas extensas se recorte a 240 caracteres sin perder la indicación de recorte.
13. Se añadió una prueba para confirmar que una señal ya cancelada detiene el análisis antes de comenzar el recorrido.

## Validación

Workflow de GitHub Actions: [Raptor Engine checks](https://github.com/acaballerorodriguez50-ui/oc-developer-assistant/actions/runs/49297728304)

- Sintaxis JavaScript: superada.
- Pruebas automatizadas: 545 superadas, 0 fallidas.
- Construcción de salida Pages: superada; no se publicó ni desplegó.
- Huella de recursos del Service Worker: validada.
- Prueba real en Android: pendiente.

## Límites y pendientes

- Esta mejora no añade parsing sintáctico ni resolución de dependencias.
- La detección de binarios sigue usando el indicador NUL en los primeros 4096 bytes; no es una identificación universal de formatos binarios.
- Los archivos de más de 1 MiB siguen excluidos del análisis textual, de forma explícita.
- La ejecución en CI no sustituye las pruebas reales de uso en el teléfono Android.
- No se modificaron `main`, producción, almacenamiento, coordinador de proyectos ni flujo de reparación.

## Límites y decisiones del formato común

- Se conservan `code`, `level`, `detail`, `path` y `line` para no romper los consumidores actuales.
- `location` expresa por ahora líneas, no columnas ni rangos sintácticos precisos; esos datos requieren parsers que aún no están integrados.
- La confianza es orientativa: `high` solo para el error confirmado por el parser JSON; las reglas heurísticas usan `medium`.
- `security-review` significa que merece revisión, no que se haya demostrado una vulnerabilidad.
- `method` diferencia el parser JSON de las reglas heurísticas actuales; no implica soporte de parser para otros lenguajes.

## Próximo paso

Continuar con la etapa 1: revisar límites de tamaño, clasificación binaria, cancelación y falsos positivos con pruebas dirigidas. Después iniciar el parser local de JavaScript como etapa separada.


## Complementos: primer componente integrado en la rama de trabajo

- Se incorporó un registro interno explícito de complementos; no descarga ni ejecuta código externo.
- Primer complemento: Acorn 8.15.0, parser JavaScript local y MIT, cargado de forma diferida únicamente al analizar archivos `.js`, `.mjs` o `.cjs`.
- La copia vendorizada procede de la distribución de Acorn incluida en Node.js v24.13.1; su módulo declara versión 8.15.0. Se conserva la licencia MIT y el aviso de procedencia.
- El complemento no ejecuta proyectos, no resuelve imports ni modifica archivos. Los errores de sintaxis se normalizan como hallazgos de parser con línea y columna.
- JSX y TypeScript quedan expresamente fuera de la cobertura de este primer complemento.
- El módulo se incluye en la salida estática y en la caché offline del Service Worker r48; la carga del parser es diferida.
- La CI debe validar la integración antes de considerar esta etapa terminada. La prueba real en Android sigue pendiente.


## Validación CI del primer complemento

- Workflow de validación: [Raptor Engine checks](https://github.com/acaballerorodriguez50-ui/oc-developer-assistant/actions/runs/49300628781).
- Commit de código validado: `5a487e9d4cd0764aae935eb20677e17ad238ca40`.
- Sintaxis JavaScript: 77 archivos comprobados, sin errores.
- Pruebas automatizadas: 550 superadas, 0 fallidas.
- Construcción de salida Cloudflare Pages: 44 recursos preparados; no se publicó ni desplegó.
- Caché offline: revisión r48; las 43 claves declaradas y la huella fueron verificadas por las pruebas.
- Prueba real en Android: pendiente. La integración sigue en una solicitud de revisión en borrador y no se ha fusionado.
